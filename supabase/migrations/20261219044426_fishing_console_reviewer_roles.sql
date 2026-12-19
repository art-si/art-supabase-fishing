-- Fishing Web roles: server-side reviewer navigation and console capability intersection.
set local lock_timeout='4s';

create table fishing_private.console_reviewer_role (
  singleton boolean primary key default true check(singleton),
  menu_ids text[] not null,
  version integer not null default 1 check(version>0)
);
insert into fishing_private.console_reviewer_role(menu_ids) values(array['history','posts','spots']);
create table fishing_private.console_reviewer_role_audit (
  request_id uuid primary key,
  actor uuid not null,
  before_ids text[] not null,
  after_ids text[] not null,
  expected_version integer not null,
  expected_catalog jsonb not null,
  reason text not null,
  created_at timestamptz not null default now()
);
alter table fishing_private.console_reviewer_role enable row level security;
alter table fishing_private.console_reviewer_role_audit enable row level security;
revoke all on fishing_private.console_reviewer_role,fishing_private.console_reviewer_role_audit from public,anon,authenticated;

-- Only stable, existing reviewer workspaces can receive the grant. Never infer privilege from custom routes.
create function fishing_private.console_reviewer_pages(base_pages text[]) returns text[]
language sql stable set search_path='' as $scope$
  select array(
    select p
    from unnest(base_pages) with ordinality as x(p,ordinal)
    where exists (
      select 1 from fishing_private.console_reviewer_role a
      join fishing_private.console_menu m on m.id=any(a.menu_ids)
      where m.id in ('posts','spots','history') and m.enabled and m.scope='staff' and p=any(m.required_pages)
    )
    order by ordinal
  );
$scope$;
revoke all on function fishing_private.console_reviewer_pages(text[]) from public,anon,authenticated;

-- Stable roles/menu trees and write actions use the same authenticated owner guard as menu configuration.
create function fishing_private.console_roles_api(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $roles$
declare
  actor_id uuid:=auth.uid();
  capability jsonb;
  role_state fishing_private.console_reviewer_role%rowtype;
  catalog jsonb;
  proposed text[];
  request_key uuid;
  reason_text text;
  expected integer;
  receipt fishing_private.console_reviewer_role_audit%rowtype;
begin
  capability:=fishing_private.console_api('session','{}'::jsonb);
  if capability->'owner' is distinct from 'true'::jsonb then raise exception 'ROLE_FORBIDDEN'; end if;
  if action not in ('list','assign') or action is null then raise exception 'INVALID_INPUT'; end if;

  if action='assign' then
    perform fishing_private.require_configuration_admin();
    -- Prevent a catalog change between the optimistic comparison and grant save.
    lock table fishing_private.console_menu in share mode;
    select * into strict role_state from fishing_private.console_reviewer_role for update;
  else
    select * into strict role_state from fishing_private.console_reviewer_role;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'title',m.title,'path',m.path,'parentId',case when m.id in ('history','security') then 'system' else null end,
    'version',m.version,'mandatory',m.id in ('overview','security'),
    'enabled',m.enabled
  ) order by m.sort,m.id),'[]'::jsonb) into catalog
  from fishing_private.console_menu m
  where m.id in ('overview','posts','spots','system','history','security');

  if action='list' then
    return jsonb_build_object(
      'canAssign',capability->'canManageConfiguration'='true'::jsonb,
      'menuCatalog',catalog,'reviewerMenuIds',role_state.menu_ids,
      'reviewerVersion',role_state.version
    );
  end if;

  if jsonb_typeof(payload) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;
  if exists (select from jsonb_object_keys(payload) k where k not in
      ('role','menuIds','version','menuCatalog','reason','request_id'))
    or payload->>'role' is distinct from 'reviewer'
    or jsonb_typeof(payload->'version') is distinct from 'number'
    or coalesce(payload->>'version','') !~ '^[1-9][0-9]{0,8}$'
    or jsonb_typeof(payload->'menuIds') is distinct from 'array'
    or jsonb_typeof(payload->'menuCatalog') is distinct from 'array'
    or jsonb_typeof(payload->'reason') is distinct from 'string'
    or coalesce(payload->>'request_id','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    then raise exception 'INVALID_INPUT'; end if;

  reason_text:=btrim(payload->>'reason');
  expected:=(payload->>'version')::integer;
  request_key:=(payload->>'request_id')::uuid;
  if length(reason_text) not between 1 and 500
    or jsonb_array_length(payload->'menuIds')>3
    or jsonb_array_length(payload->'menuCatalog')>6
    or exists (
      select from jsonb_array_elements(payload->'menuIds') value
      where jsonb_typeof(value) is distinct from 'string'
        or (value#>>'{}') not in ('posts','spots','history')
    )
    then raise exception 'INVALID_INPUT'; end if;
  select array(select jsonb_array_elements_text(payload->'menuIds') order by 1) into proposed;
  if (select count(distinct id) from unnest(proposed) id)<>cardinality(proposed) then
    raise exception 'INVALID_INPUT';
  end if;

  select * into receipt from fishing_private.console_reviewer_role_audit where request_id=request_key;
  if found then
    if receipt.actor=actor_id and receipt.expected_version=expected
      and receipt.expected_catalog=payload->'menuCatalog'
      and receipt.after_ids=proposed and receipt.reason=reason_text
    then return jsonb_build_object('ok',true); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;

  if role_state.version<>expected or catalog is distinct from payload->'menuCatalog' then
    raise exception 'ROLE_CONFLICT';
  end if;
  if proposed=role_state.menu_ids then raise exception 'NO_CHANGES'; end if;

  update fishing_private.console_reviewer_role
    set menu_ids=proposed,version=version+1
    where singleton;
  insert into fishing_private.console_reviewer_role_audit
    (request_id,actor,before_ids,after_ids,expected_version,expected_catalog,reason)
    values(request_key,actor_id,role_state.menu_ids,proposed,expected,catalog,reason_text);
  return jsonb_build_object('ok',true);
end;
$roles$;

create function public.fishing_console_roles(action text,payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $rpc$
  select fishing_private.console_roles_api(action,payload);
$rpc$;
revoke all on function fishing_private.console_roles_api(text,jsonb),public.fishing_console_roles(text,jsonb)
  from public,anon,authenticated;
grant execute on function fishing_private.console_roles_api(text,jsonb),public.fishing_console_roles(text,jsonb)
  to authenticated;

alter table fishing_private.console_menu drop constraint console_menu_component_check,
  add constraint console_menu_component_check check(component in
  ('/index/index','/fishing/overview','/fishing/catalog','/fishing/dictionaries','/fishing/security','/fishing/menu','/fishing/roles'));
insert into fishing_private.console_menu
  (id,parent_id,name,path,component,section,scope,required_pages,title,icon,sort,protected)
values
  ('roles','system','FishingRoles','/system/roles','/fishing/roles','roles','owner','{}','角色管理','ri:group-line',60,true);

-- Apply the existing Fishing permission intersection before session, overview and console list/item/change.
-- Protect old frontend decoders until the new client explicitly opts in to the component.
do $patch$
declare body text; patched text;
begin
  body:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched:=replace(body,$old$  if action='session' then
    return jsonb_build_object($old$,$new$  if not owner_access then pages:=fishing_private.console_reviewer_pages(pages); end if;
  if action='session' then
    return jsonb_build_object('reviewerMenuRevision',
      case when owner_access then null else (select version from fishing_private.console_reviewer_role) end,$new$);
  if body=patched then raise exception 'Fishing role session anchor changed'; end if;
  execute patched;

  body:=pg_get_functiondef('fishing_private.console_menu_api(text,jsonb)'::regprocedure);
  patched:=replace(body,$old$    where action='manage' or (
      m.enabled$old$,$new$    where (m.id<>'roles' or payload->'supportsRoleManagement'='true'::jsonb)
      and (action='manage' or (
      m.enabled$new$);
  if body=patched then raise exception 'Fishing role navigation compatibility anchor changed'; end if;
  body:=patched;
  patched:=replace(body,$old$      and (cardinality(m.required_pages)=0 or m.required_pages && allowed_pages)
    ));$old$,$new$      and (cardinality(m.required_pages)=0 or m.required_pages && allowed_pages)
    )));$new$);
  if body=patched then raise exception 'Fishing role navigation permissions anchor changed'; end if;
  execute patched;
end;
$patch$;
