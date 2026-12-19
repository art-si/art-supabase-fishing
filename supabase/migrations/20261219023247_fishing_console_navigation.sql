-- Standalone Fishing Web navigation. Business authorization remains with Fishing RPCs.
set local lock_timeout = '4s';

create table fishing_private.console_menu (
  id text primary key check (id ~ '^[a-z]+$'),
  parent_id text references fishing_private.console_menu(id),
  name text not null unique,
  path text not null unique check (path ~ '^/[a-z]+(/[a-z]+)*$'),
  component text not null check (component in ('/index/index','/fishing/overview','/fishing/catalog','/fishing/dictionaries','/fishing/security','/fishing/menu')),
  section text,
  scope text not null check (scope in ('staff','owner','moderator')),
  required_pages text[] not null default '{}',
  title text not null check (length(btrim(title)) between 1 and 30 and title !~ '[[:cntrl:]]'),
  icon text not null check (icon ~ '^ri:[a-z0-9-]{1,64}$'),
  sort integer not null check (sort between 0 and 9999),
  enabled boolean not null default true,
  hidden boolean not null default false,
  protected boolean not null default false,
  version integer not null default 1 check (version > 0),
  check (parent_id is distinct from id),
  check (not protected or (enabled and not hidden))
);

create table fishing_private.console_menu_audit (
  request_id uuid primary key,
  actor uuid not null,
  menu_id text not null references fishing_private.console_menu(id),
  old_version integer not null,
  change jsonb not null,
  before_state jsonb not null,
  created_at timestamptz not null default now()
);
alter table fishing_private.console_menu enable row level security;
alter table fishing_private.console_menu_audit enable row level security;
revoke all on fishing_private.console_menu, fishing_private.console_menu_audit from public, anon, authenticated;

insert into fishing_private.console_menu
  (id,parent_id,name,path,component,section,scope,required_pages,title,icon,sort,protected)
values
  ('overview',null,'Overview','/overview','/fishing/overview',null,'staff','{}','工作台','ri:dashboard-line',10,true),
  ('posts',null,'Fishing_posts','/community/posts','/fishing/catalog','posts','staff','{posts,comments,reports,updates}','钓友圈','ri:chat-1-line',20,false),
  ('spots',null,'Fishing_spots','/waters/spots','/fishing/catalog','spots','staff','{spots,discussions,leads,zones,official}','钓位管理','ri:map-pin-line',30,false),
  ('system',null,'Group_system','/system','/index/index',null,'staff','{}','管理与安全','ri:settings-3-line',40,true);
insert into fishing_private.console_menu
  (id,parent_id,name,path,component,section,scope,required_pages,title,icon,sort,protected)
values
  ('users','system','Fishing_users','/system/users','/fishing/catalog','users','owner','{users}','钓友管理','ri:group-line',10,false),
  ('history','system','Fishing_history','/system/history','/fishing/catalog','history','staff','{history}','操作记录','ri:history-line',20,false),
  ('dictionaries','system','FishingDictionaries','/system/dictionaries','/fishing/dictionaries','dictionaries','owner','{}','业务字典','ri:book-2-line',30,false),
  ('security','system','Security','/system/security','/fishing/security','security','moderator','{}','账号与安全','ri:shield-check-line',40,true),
  ('menus','system','FishingMenus','/system/menus','/fishing/menu','menus','owner','{}','菜单管理','ri:route-line',50,true);

create function fishing_private.console_menu_api(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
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
begin
  -- Reuse the console's active account and database moderator checks.
  capability := fishing_private.console_api('session','{}'::jsonb);
  owner_access := capability->'owner' = 'true'::jsonb;
  if action = 'manage' or action = 'save' then
    perform 1 from fishing_private.site_owners where user_id=actor_id for key share;
    if not found or owner_access is distinct from true then raise exception 'MENU_FORBIDDEN'; end if;
  end if;

  if action in ('navigation','manage') then
    allowed_pages := array(select jsonb_array_elements_text(capability->'pages'));
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',m.id,'parentId',m.parent_id,'name',m.name,'path',m.path,'component',m.component,
      'section',m.section,'scope',m.scope,'title',m.title,'icon',m.icon,'sort',m.sort,
      'enabled',m.enabled,'hidden',m.hidden,'protected',m.protected,'version',m.version
    ) order by m.sort,m.id),'[]'::jsonb)
    from fishing_private.console_menu m
    where action='manage' or (
      m.enabled
      and (m.scope='staff' or (m.scope='owner' and owner_access) or (m.scope='moderator' and not owner_access))
      and (cardinality(m.required_pages)=0 or m.required_pages && allowed_pages)
    ));
  end if;

  if action is distinct from 'save' or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'INVALID_INPUT';
  end if;
  if exists (select from jsonb_object_keys(payload) k where k not in
    ('id','version','title','icon','sort','enabled','hidden','reason','request_id'))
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
  perform pg_advisory_xact_lock(hashtextextended('fishing-menu:'||request_key::text,0));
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
  if (previous.title,previous.icon,previous.sort,previous.enabled,previous.hidden)
    is not distinct from (title_value,icon_value,sort_value,enabled_value,hidden_value)
    then raise exception 'NO_CHANGES'; end if;

  update fishing_private.console_menu set title=title_value,icon=icon_value,sort=sort_value,
    enabled=enabled_value,hidden=hidden_value,version=version+1 where id=id_value;
  insert into fishing_private.console_menu_audit(request_id,actor,menu_id,old_version,change,before_state)
    values(request_key,actor_id,id_value,expected,change_value,to_jsonb(previous));
  return jsonb_build_object('ok',true);
end;
$$;

create function public.fishing_console_menus(action text,payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select fishing_private.console_menu_api(action,payload);
$$;
revoke all on function fishing_private.console_menu_api(text,jsonb), public.fishing_console_menus(text,jsonb)
  from public, anon, authenticated;
grant execute on function fishing_private.console_menu_api(text,jsonb), public.fishing_console_menus(text,jsonb)
  to authenticated;
