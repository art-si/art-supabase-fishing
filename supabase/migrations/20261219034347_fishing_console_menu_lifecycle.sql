-- Fishing Web menu structure: create custom directories, move eligible pages, delete empty custom directories.
-- Registration components, canonical paths, access scopes, and built-in directories remain fixed.
set local lock_timeout = '4s';

alter table fishing_private.console_menu
  add column custom boolean not null default false,
  add constraint console_menu_custom_directory check (
    not custom or (
      parent_id is null and component='/index/index' and scope='staff' and not protected
      and section is null and id ~ '^dir[a-z]{2,30}$'
      and path='/fishingmenu/'||substr(id,4) and name='FishingDirectory_'||substr(id,4)
    )
  );

-- Audits are historical records, not live menu references. Preserve old edits on custom directory deletion.
alter table fishing_private.console_menu_audit drop constraint console_menu_audit_menu_id_fkey;

create table fishing_private.console_menu_lifecycle_audit (
  request_id uuid primary key,
  actor uuid not null,
  action text not null check (action in ('create_directory','move','delete')),
  menu_id text not null,
  arguments jsonb not null,
  before_state jsonb,
  created_at timestamptz not null default now()
);
create index console_menu_lifecycle_audit_action_menu_idx
  on fishing_private.console_menu_lifecycle_audit(action,menu_id);
alter table fishing_private.console_menu_lifecycle_audit enable row level security;
revoke all on fishing_private.console_menu_lifecycle_audit from public, anon, authenticated;

create function fishing_private.console_menu_sibling_versions(directory_id text) returns jsonb
language sql stable set search_path = '' as $fn$
  select coalesce(jsonb_object_agg(m.id,m.version),'{}'::jsonb)
  from fishing_private.console_menu m where m.parent_id is not distinct from directory_id;
$fn$;

create function fishing_private.manage_console_menu_lifecycle(operation text, input jsonb) returns jsonb
language plpgsql set search_path = '' as $fn$
declare
  actor_id uuid := auth.uid();
  request_key uuid;
  previous fishing_private.console_menu;
  receipt fishing_private.console_menu_lifecycle_audit;
  allowed_keys text[];
  menu_key text;
  slug_value text;
  title_value text;
  icon_value text;
  sort_value int;
  reason_value text;
  expected int;
  destination text;
  before_value jsonb;
  arguments_value jsonb;
begin
  -- The public gateway has already checked account/owner and acquired the common write lock.
  perform fishing_private.require_configuration_admin();
  if operation not in ('create_directory','move','delete') or operation is null
    or jsonb_typeof(input) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;

  allowed_keys := case operation
    when 'create_directory' then array['title','slug','icon','sort','reason','request_id']
    when 'move' then array['id','version','parent_id','source_versions','target_versions','reason','request_id']
    else array['id','version','reason','request_id']
  end;
  if exists(select from jsonb_object_keys(input) k where not (k=any(allowed_keys)))
    or jsonb_typeof(input->'request_id') is distinct from 'string'
    or (input->>'request_id') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    or jsonb_typeof(input->'reason') is distinct from 'string'
    or length(btrim(input->>'reason')) not between 1 and 500 then raise exception 'INVALID_INPUT'; end if;
  request_key := (input->>'request_id')::uuid;
  reason_value := btrim(input->>'reason');
  arguments_value := (input-'request_id')||jsonb_build_object('reason',reason_value);

  if operation='create_directory' then
    if jsonb_typeof(input->'slug') is distinct from 'string'
      or jsonb_typeof(input->'title') is distinct from 'string'
      or jsonb_typeof(input->'icon') is distinct from 'string'
      or jsonb_typeof(input->'sort') is distinct from 'number'
      or (input->>'sort') !~ '^[0-9]{1,4}$'
      then raise exception 'INVALID_INPUT'; end if;
    slug_value := input->>'slug';
    title_value := btrim(input->>'title');
    icon_value := btrim(input->>'icon');
    sort_value := (input->>'sort')::int;
    if slug_value !~ '^[a-z]{2,30}$' or length(title_value) not between 1 and 30
      or title_value ~ '[[:cntrl:]]' or icon_value !~ '^ri:[a-z0-9-]{1,64}$'
      then raise exception 'INVALID_INPUT'; end if;
    menu_key := 'dir'||slug_value;
    arguments_value := arguments_value||jsonb_build_object('title',title_value,'icon',icon_value);
  else
    if jsonb_typeof(input->'id') is distinct from 'string' or (input->>'id') !~ '^[a-z]{1,64}$'
      or jsonb_typeof(input->'version') is distinct from 'number'
      or (input->>'version') !~ '^[1-9][0-9]{0,8}$' then raise exception 'INVALID_INPUT'; end if;
    menu_key := input->>'id';
    expected := (input->>'version')::int;
    if operation='move' then
      if not (input ? 'parent_id') or jsonb_typeof(input->'parent_id') not in ('null','string')
        or jsonb_typeof(input->'source_versions') is distinct from 'object'
        or jsonb_typeof(input->'target_versions') is distinct from 'object'
        then raise exception 'INVALID_INPUT'; end if;
      destination := input->>'parent_id';
      if destination is not null and destination !~ '^dir[a-z]{2,30}$' then raise exception 'MENU_PROTECTED'; end if;
    end if;
  end if;

  -- The existing edit and reorder receipts use the same request key namespace.
  perform pg_advisory_xact_lock(hashtextextended('fishing-menu:'||request_key::text,0));
  if exists(select from fishing_private.console_menu_audit where request_id=request_key)
    then raise exception 'EDIT_REQUEST_REUSED'; end if;
  select * into receipt from fishing_private.console_menu_lifecycle_audit where request_id=request_key;
  if found then
    if receipt.actor=actor_id and receipt.action=operation and receipt.menu_id=menu_key
      and receipt.arguments=arguments_value then return jsonb_build_object('ok',true,'id',menu_key); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;

  if operation='create_directory' then
    if exists(select from fishing_private.console_menu where id=menu_key)
      or exists(select from fishing_private.console_menu_lifecycle_audit where action='delete' and menu_id=menu_key)
      then raise exception 'MENU_EXISTS'; end if;
    insert into fishing_private.console_menu(id,name,path,component,scope,title,icon,sort,custom,updated_at)
    values(menu_key,'FishingDirectory_'||slug_value,'/fishingmenu/'||slug_value,'/index/index',
      'staff',title_value,icon_value,sort_value,true,now());
  else
    select * into previous from fishing_private.console_menu where id=menu_key for update;
    if not found or previous.version<>expected then raise exception 'MENU_CONFLICT'; end if;
    before_value := to_jsonb(previous);
    if operation='move' then
      if previous.id not in ('posts','spots') or previous.protected or previous.custom
        or (previous.parent_id is not null and not exists (
          select from fishing_private.console_menu where id=previous.parent_id and custom
        ))
        then raise exception 'MENU_PROTECTED'; end if;
      if previous.parent_id is not distinct from destination then raise exception 'NO_CHANGES'; end if;
      if destination is not null and not exists (
        select from fishing_private.console_menu where id=destination and custom
      ) then raise exception 'MENU_CONFLICT'; end if;
      if input->'source_versions' is distinct from fishing_private.console_menu_sibling_versions(previous.parent_id)
        or input->'target_versions' is distinct from fishing_private.console_menu_sibling_versions(destination)
        then raise exception 'MENU_CONFLICT'; end if;

      -- Absolute path, component and permission inputs are not editable through this action.
      update fishing_private.console_menu set parent_id=destination, version=version+1, updated_at=now()
      where id=menu_key;
      update fishing_private.console_menu set version=version+1, updated_at=now()
      where id in (previous.parent_id,destination);
    else
      if not previous.custom or previous.protected then raise exception 'MENU_PROTECTED'; end if;
      if exists(select from fishing_private.console_menu where parent_id=menu_key)
        then raise exception 'MENU_NOT_EMPTY'; end if;
      begin
        delete from fishing_private.console_menu where id=menu_key;
      exception when foreign_key_violation then
        raise exception 'MENU_REFERENCED';
      end;
    end if;
  end if;

  insert into fishing_private.console_menu_lifecycle_audit(request_id,actor,action,menu_id,arguments,before_state)
  values(request_key,actor_id,operation,menu_key,arguments_value,before_value);
  return jsonb_build_object('ok',true,'id',menu_key);
end;
$fn$;

revoke all on function fishing_private.console_menu_sibling_versions(text),
  fishing_private.manage_console_menu_lifecycle(text,jsonb) from public, anon, authenticated;

do $extend$
declare
  body text;
  patched text;
begin
  body := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$jsonb_build_object('menuOrdering',true,$old$,
    $new$jsonb_build_object('menuLifecycle',true,'menuOrdering',true,$new$);
  if body=patched then raise exception 'Fishing menu ordering capability changed'; end if;
  execute patched;

  body := pg_get_functiondef('fishing_private.console_menu_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$if action in ('manage','save','reorder') then$old$,
    $new$if action in ('manage','save','reorder','create_directory','move','delete') then$new$);
  if body=patched then raise exception 'Fishing menu owner gate changed'; end if;
  body := patched;
  patched := replace(body, $old$  if action = 'save' then perform fishing_private.require_configuration_admin(); end if;
  if action = 'reorder' then return fishing_private.reorder_console_menu(payload); end if;$old$,
    $new$  if action in ('save','reorder','create_directory','move','delete') then
    perform fishing_private.require_configuration_admin();
    -- Serialize structural changes with existing single and sibling writes.
    perform pg_advisory_xact_lock(hashtextextended('fishing-console-menu-write',0));
  end if;
  if action = 'reorder' then return fishing_private.reorder_console_menu(payload); end if;
  if action in ('create_directory','move','delete') then
    return fishing_private.manage_console_menu_lifecycle(action,payload);
  end if;$new$);
  if body=patched then raise exception 'Fishing menu write gate changed'; end if;
  body := patched;
  patched := replace(body, $old$'enabled',m.enabled,'hidden',m.hidden,'protected',m.protected,'version',m.version
    ) || case when action='manage' then jsonb_build_object('updatedAt',m.updated_at)$old$,
    $new$'enabled',m.enabled,'hidden',m.hidden,'protected',m.protected,'version',m.version,'custom',m.custom
    ) || case when action='manage' then jsonb_build_object('updatedAt',m.updated_at,
      'movable',m.id in ('posts','spots'),'originalParentId',null)$new$);
  if body=patched then raise exception 'Fishing menu read contract changed'; end if;
  body := patched;
  patched := replace(body, $old$  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;$old$,
    $new$  if exists(select from fishing_private.console_menu_lifecycle_audit where request_id=request_key)
    then raise exception 'EDIT_REQUEST_REUSED'; end if;
  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;$new$);
  if body=patched then raise exception 'Fishing menu receipt contract changed'; end if;
  execute patched;

  body := pg_get_functiondef('fishing_private.reorder_console_menu(jsonb)'::regprocedure);
  patched := replace(body, $old$  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;$old$,
    $new$  if exists(select from fishing_private.console_menu_lifecycle_audit where request_id=request_key)
    then raise exception 'EDIT_REQUEST_REUSED'; end if;
  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;$new$);
  if body=patched then raise exception 'Fishing reorder receipt contract changed'; end if;
  execute patched;
end
$extend$;
