-- Atomic sibling-only ordering for the Fishing Web menu console.
-- The route registry, visibility flags and protected entries do not change.
set local lock_timeout = '4s';

alter table fishing_private.console_menu add column updated_at timestamptz;

update fishing_private.console_menu m
set updated_at = a.last_edit
from (
  select menu_id, max(created_at) as last_edit
  from fishing_private.console_menu_audit
  group by menu_id
) a
where a.menu_id = m.id;

create function fishing_private.reorder_console_menu(input jsonb) returns jsonb
language plpgsql set search_path = '' as $order$
declare
  actor_id uuid := auth.uid();
  request_key uuid;
  ids text[];
  versions jsonb;
  reason_value text;
  sibling_parent text;
  current_ids text[];
  previous_rows jsonb;
  change_value jsonb;
  receipt fishing_private.console_menu_audit;
begin
  -- Called only through console_menu_api's validated account/owner branch.
  perform fishing_private.require_configuration_admin();

  if jsonb_typeof(input) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;
  if jsonb_typeof(input->'ids') is distinct from 'array'
    or jsonb_typeof(input->'versions') is distinct from 'object'
    or jsonb_typeof(input->'reason') is distinct from 'string'
    or jsonb_typeof(input->'request_id') is distinct from 'string'
    or (input->>'request_id') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    or exists (select from jsonb_object_keys(input) k where k not in ('ids','versions','reason','request_id'))
    then raise exception 'INVALID_INPUT'; end if;

  if jsonb_array_length(input->'ids') not between 2 and 100
    or exists (
      select from jsonb_array_elements(input->'ids') v
      where jsonb_typeof(v) is distinct from 'string' or (v #>> '{}') !~ '^[a-z]{1,64}$'
    )
    then raise exception 'INVALID_INPUT'; end if;
  select array_agg(v order by ord) into ids
  from jsonb_array_elements_text(input->'ids') with ordinality as x(v,ord);
  versions := input->'versions';
  reason_value := btrim(input->>'reason');
  request_key := (input->>'request_id')::uuid;

  if length(reason_value) not between 1 and 500
    or (select count(distinct v) from unnest(ids) v) <> cardinality(ids)
    or (select count(*) from jsonb_object_keys(versions)) <> cardinality(ids)
    or exists (
      select from unnest(ids) id
      where jsonb_typeof(versions->id) is distinct from 'number'
        or (versions->>id) !~ '^[1-9][0-9]{0,8}$'
    )
    then raise exception 'INVALID_INPUT'; end if;

  change_value := jsonb_build_object(
    'action','reorder','ids',to_jsonb(ids),'versions',versions,'reason',reason_value
  );
  -- Use the same request namespace and audit as a single menu edit.
  perform pg_advisory_xact_lock(hashtextextended('fishing-menu:'||request_key::text,0));
  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;
  if found then
    if receipt.actor=actor_id and receipt.change=change_value then return jsonb_build_object('ok',true); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;

  select m.parent_id into sibling_parent from fishing_private.console_menu m where m.id=ids[1];
  if not found then raise exception 'MENU_CONFLICT'; end if;

  -- Lock the entire group in deterministic order. Other writes only update existing rows.
  perform 1 from fishing_private.console_menu m
  where m.parent_id is not distinct from sibling_parent order by m.id for update;

  select array_agg(m.id order by m.sort,m.id), jsonb_agg(to_jsonb(m) order by m.sort,m.id)
  into current_ids, previous_rows
  from fishing_private.console_menu m
  where m.parent_id is not distinct from sibling_parent;

  if cardinality(current_ids) is distinct from cardinality(ids)
    or not (current_ids @> ids)
    or exists (
      select from fishing_private.console_menu m
      where m.id=any(ids) and m.version<>(versions->>m.id)::int
    )
    then raise exception 'MENU_CONFLICT'; end if;
  if current_ids=ids then raise exception 'NO_CHANGES'; end if;

  update fishing_private.console_menu m
  set sort=(x.ordinal*10)::int, version=m.version+1, updated_at=now()
  from unnest(ids) with ordinality x(id,ordinal)
  where m.id=x.id and m.sort<>(x.ordinal*10)::int;
  insert into fishing_private.console_menu_audit(request_id,actor,menu_id,old_version,change,before_state)
  values(request_key,actor_id,ids[1],(versions->>ids[1])::int,change_value,jsonb_build_object('rows',previous_rows));
  return jsonb_build_object('ok',true);
end
$order$;
revoke all on function fishing_private.reorder_console_menu(jsonb) from public, anon, authenticated;

-- Extend the existing protected endpoints without creating a new publicly callable helper.
-- Abort rather than accidentally loosening policy if the installed function definition differs.
do $extend$
declare
  body text;
  patched text;
begin
  body := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$return jsonb_build_object('canManageConfiguration',fishing_private.can_manage_configuration(),$old$,
    $new$return jsonb_build_object('menuOrdering',true,'canManageConfiguration',fishing_private.can_manage_configuration(),$new$);
  if body=patched then raise exception 'Fishing configuration session contract changed'; end if;
  execute patched;

  body := pg_get_functiondef('fishing_private.console_menu_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$if action = 'manage' or action = 'save' then$old$,
    $new$if action in ('manage','save','reorder') then$new$);
  if body=patched then raise exception 'Fishing menu owner gate changed'; end if;
  body := patched;
  patched := replace(body, $old$  if action = 'save' then perform fishing_private.require_configuration_admin(); end if;$old$,
    $new$  if action = 'save' then perform fishing_private.require_configuration_admin(); end if;
  if action = 'reorder' then return fishing_private.reorder_console_menu(payload); end if;$new$);
  if body=patched then raise exception 'Fishing menu configuration gate changed'; end if;
  body := patched;
  patched := replace(body, $old$    ) order by m.sort,m.id),'[]'::jsonb)$old$,
    $new$    ) || case when action='manage' then jsonb_build_object('updatedAt',m.updated_at)
      else '{}'::jsonb end order by m.sort,m.id),'[]'::jsonb)$new$);
  if body=patched then raise exception 'Fishing menu read contract changed'; end if;
  body := patched;
  patched := replace(body, $old$enabled=enabled_value,hidden=hidden_value,version=version+1 where id=id_value;$old$,
    $new$enabled=enabled_value,hidden=hidden_value,version=version+1,updated_at=now() where id=id_value;$new$);
  if body=patched then raise exception 'Fishing menu write contract changed'; end if;
  execute patched;
end
$extend$;
