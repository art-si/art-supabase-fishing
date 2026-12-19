-- Fishing Web menu routing. Apply transactionally after the reviewer-role migration.
-- The stable menu id remains the authorization key. Paths and view options never grant pages.
set local lock_timeout = '4s';
select pg_advisory_xact_lock(hashtextextended('fishing-console-menu-write',0));

-- Directories, including those subsequently created by the lifecycle RPC, have no page binding.
alter table fishing_private.console_menu
  add column canonical_path text,
  add column legacy_component text,
  drop constraint console_menu_component_check;

-- Only these pages ship with this release. An unexpected page or legacy binding stays
-- unconverted and fails the constraint below, instead of publishing an arbitrary path.
update fishing_private.console_menu m
set canonical_path=m.path, legacy_component=m.component, component='/fishing'||m.path
from (values
  ('overview','/overview','/fishing/overview'),
  ('posts','/community/posts','/fishing/catalog'),
  ('spots','/waters/spots','/fishing/catalog'),
  ('users','/system/users','/fishing/catalog'),
  ('history','/system/history','/fishing/catalog'),
  ('dictionaries','/system/dictionaries','/fishing/dictionaries'),
  ('security','/system/security','/fishing/security'),
  ('menus','/system/menus','/fishing/menu'),
  ('roles','/system/roles','/fishing/roles')
) as published(id,path,component)
where (m.id,m.path,m.component)=(published.id,published.path,published.component);

alter table fishing_private.console_menu
  add constraint console_menu_component_check check (
    (canonical_path is null and legacy_component is null and component='/index/index') or
    (canonical_path is not null and canonical_path ~ '^/[a-z]+(/[a-z]+)*$'
      and legacy_component is not null and legacy_component ~ '^/fishing/[a-z]+$'
      and component ~ '^/fishing/[a-z]+(/[a-z]+)*$' and not custom)
  ),
  add constraint console_menu_custom_enabled check (not custom or enabled),
  add constraint console_menu_canonical_path_key unique(canonical_path);

-- Add an option only in a reviewed release that ships that page for the same business scope.
-- Pro resolves both the directory and its explicit index to the same compiled Vue module.
create table fishing_private.console_menu_view (
  menu_id text not null references fishing_private.console_menu(id),
  component text primary key check (component ~ '^/fishing/[a-z]+(/[a-z]+)*$')
);
create index console_menu_view_menu_idx on fishing_private.console_menu_view(menu_id);
alter table fishing_private.console_menu_view enable row level security;
revoke all on fishing_private.console_menu_view from public,anon,authenticated;
insert into fishing_private.console_menu_view(menu_id,component)
  select m.id,m.component||v.suffix from fishing_private.console_menu m
  cross join (values (''),('/index')) v(suffix)
  where m.canonical_path is not null;

CREATE OR REPLACE FUNCTION fishing_private.console_menu_api(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := auth.uid();
  capability jsonb;
  owner_access boolean;
  allowed_pages text[];
  id_value text;
  expected integer;
  title_value text;
  icon_value text;
  sort_value integer;
  enabled_value boolean;
  hidden_value boolean;
  reason_value text;
  request_key uuid;
  previous fishing_private.console_menu;
  receipt fishing_private.console_menu_audit;
  change_value jsonb;
  route_client boolean := coalesce(payload->'supportsRouteEditing'='true'::jsonb,false);
  route_path text;
  route_component text;
begin
  -- Reuse the console's active account and database moderator checks.
  capability := fishing_private.console_api('session','{}'::jsonb);
  owner_access := capability->'owner' = 'true'::jsonb;
  if action in ('manage','save','reorder','create_directory','move','delete') then
    perform 1 from fishing_private.site_owners where user_id=actor_id for key share;
    if not found or owner_access is distinct from true then raise exception 'MENU_FORBIDDEN'; end if;
  end if;

  if action in ('save','reorder','create_directory','move','delete') then
    perform fishing_private.require_configuration_admin();
    -- Serialize structural changes with existing single and sibling writes.
    perform pg_advisory_xact_lock(hashtextextended('fishing-console-menu-write',0));
  end if;
  if action = 'reorder' then return fishing_private.reorder_console_menu(payload); end if;
  if action in ('create_directory','move','delete') then
    return fishing_private.manage_console_menu_lifecycle(action,payload);
  end if;

  if action in ('navigation','manage') then
    allowed_pages := array(select jsonb_array_elements_text(capability->'pages'));
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',m.id,'parentId',m.parent_id,'name',m.name,
      'path',case when route_client then m.path else coalesce(m.canonical_path,m.path) end,
      'component',case when route_client then m.component else coalesce(m.legacy_component,m.component) end,
      'section',m.section,'scope',m.scope,'title',m.title,'icon',m.icon,'sort',m.sort,
      'enabled',m.enabled,'hidden',m.hidden,'protected',m.protected,'version',m.version,'custom',m.custom
    ) || case when route_client then jsonb_build_object(
      'canonicalPath',coalesce(m.canonical_path,m.path),
      'routeEditable',m.canonical_path is not null and not m.protected
    ) else '{}'::jsonb end
    || case when route_client and action='manage' and m.canonical_path is not null and not m.protected
      then jsonb_build_object('viewOptions',array(
        select v.component from fishing_private.console_menu_view v where v.menu_id=m.id order by v.component
      )) else '{}'::jsonb end
    || case when action='manage' then jsonb_build_object('updatedAt',m.updated_at,
      'movable',m.id in ('posts','spots'),'originalParentId',null)
      else '{}'::jsonb end order by m.sort,m.id),'[]'::jsonb)
    from fishing_private.console_menu m
    where (m.id<>'roles' or payload->'supportsRoleManagement'='true'::jsonb)
      and (action='manage' or (
      m.enabled
      and (m.scope='staff' or (m.scope='owner' and owner_access) or (m.scope='moderator' and not owner_access))
      and (cardinality(m.required_pages)=0 or m.required_pages && allowed_pages)
    )));
  end if;

  if action is distinct from 'save' or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'INVALID_INPUT';
  end if;
  if exists (select from jsonb_object_keys(payload) k where k not in
    ('id','version','title','icon','sort','enabled','hidden','reason','request_id','path','component'))
    or (payload ? 'path' and jsonb_typeof(payload->'path') is distinct from 'string')
    or (payload ? 'component' and jsonb_typeof(payload->'component') is distinct from 'string')
    or jsonb_typeof(payload->'enabled') is distinct from 'boolean'
    or jsonb_typeof(payload->'hidden') is distinct from 'boolean'
    or jsonb_typeof(payload->'sort') is distinct from 'number'
    or jsonb_typeof(payload->'version') is distinct from 'number'
    or (payload->>'sort') !~ '^[0-9]{1,4}$'
    or (payload->>'version') !~ '^[1-9][0-9]{0,8}$'
    or jsonb_typeof(payload->'title') is distinct from 'string'
    or jsonb_typeof(payload->'icon') is distinct from 'string'
    or jsonb_typeof(payload->'reason') is distinct from 'string'
    or coalesce(payload->>'id','') !~ '^[a-z]+$'
    or coalesce(payload->>'request_id','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    then raise exception 'INVALID_INPUT'; end if;

  id_value := payload->>'id';
  expected := (payload->>'version')::int;
  title_value := btrim(payload->>'title');
  icon_value := btrim(payload->>'icon');
  sort_value := (payload->>'sort')::int;
  enabled_value := (payload->>'enabled')::boolean;
  hidden_value := (payload->>'hidden')::boolean;
  reason_value := btrim(payload->>'reason');
  request_key := (payload->>'request_id')::uuid;
  if length(title_value) not between 1 and 30 or title_value ~ '[[:cntrl:]]'
    or icon_value !~ '^ri:[a-z0-9-]{1,64}$'
    or length(reason_value) not between 1 and 500 then raise exception 'INVALID_INPUT'; end if;

  change_value := jsonb_build_object('title',title_value,'icon',icon_value,'sort',sort_value,
    'enabled',enabled_value,'hidden',hidden_value,'reason',reason_value);
  -- Preserve the old receipt shape when a caller edits only display fields.
  if payload ? 'path' then
    route_path := payload->>'path';
    if length(route_path)>128 or route_path !~ '^/[a-z]+(/[a-z]+)*$'
      or route_path ~ '^/(auth|index|exception|outside|fishing|fishingmenu)(/|$)'
      or route_path in ('/community','/waters','/system/settings',
        '/community/comments','/community/reports','/community/updates',
        '/waters/discussions','/waters/leads','/waters/zones','/waters/official')
      then raise exception 'INVALID_INPUT'; end if;
    change_value := change_value || jsonb_build_object('path',route_path);
  end if;
  if payload ? 'component' then
    route_component := payload->>'component';
    if not exists (select from fishing_private.console_menu_view v
      where v.menu_id=id_value and v.component=route_component)
      then raise exception 'INVALID_INPUT'; end if;
    change_value := change_value || jsonb_build_object('component',route_component);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('fishing-menu:'||request_key::text,0));
  if exists(select from fishing_private.console_menu_lifecycle_audit where request_id=request_key)
    then raise exception 'EDIT_REQUEST_REUSED'; end if;
  select * into receipt from fishing_private.console_menu_audit where request_id=request_key;
  if found then
    if receipt.actor=actor_id and receipt.menu_id=id_value and receipt.old_version=expected
      and receipt.change=change_value then return jsonb_build_object('ok',true); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;

  select * into previous from fishing_private.console_menu where id=id_value for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if previous.version<>expected then raise exception 'MENU_CONFLICT'; end if;
  if previous.protected and (not enabled_value or hidden_value) then raise exception 'MENU_PROTECTED'; end if;
  if previous.custom and not enabled_value then raise exception 'MENU_PROTECTED'; end if;
  if (previous.protected or previous.canonical_path is null) and (payload ?| array['path','component'])
    then raise exception 'MENU_PROTECTED'; end if;
  -- Reserve every shipped path even after it moves. Disabled entries keep their addresses too.
  if route_path is not null and exists (
    select from fishing_private.console_menu m
    where m.id<>id_value and route_path in (m.path,m.canonical_path)
  ) then raise exception 'MENU_EXISTS'; end if;

  route_path := coalesce(route_path,previous.path);
  route_component := coalesce(route_component,previous.component);
  if (previous.title,previous.icon,previous.sort,previous.enabled,previous.hidden,previous.path,previous.component)
    is not distinct from (title_value,icon_value,sort_value,enabled_value,hidden_value,route_path,route_component)
    then raise exception 'NO_CHANGES'; end if;

  update fishing_private.console_menu set title=title_value,icon=icon_value,sort=sort_value,
    enabled=enabled_value,hidden=hidden_value,path=route_path,component=route_component,
    version=version+1,updated_at=now() where id=id_value;
  insert into fishing_private.console_menu_audit(request_id,actor,menu_id,old_version,change,before_state)
    values(request_key,actor_id,id_value,expected,change_value,to_jsonb(previous));
  return jsonb_build_object('ok',true);
end;
$function$;
