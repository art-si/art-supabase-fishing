-- Optional Fishing Web reviewer roles only. The existing reviewer policy remains the maximum.
set local lock_timeout='4s';

create table fishing_private.console_custom_reviewer_role (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 32 and name !~ '[[:cntrl:]]'),
  menu_ids text[] not null check (menu_ids <@ array['history','posts','spots']::text[]),
  version integer not null default 1 check(version>0)
);
create unique index console_custom_reviewer_name on fishing_private.console_custom_reviewer_role (lower(name));
create table fishing_private.console_custom_reviewer_member (
  user_id uuid primary key references fishing_private.moderators(user_id) on delete cascade,
  role_id uuid not null references fishing_private.console_custom_reviewer_role(id) on delete restrict
);
create index console_custom_reviewer_member_role on fishing_private.console_custom_reviewer_member(role_id);
create table fishing_private.console_custom_reviewer_audit (
  request_id uuid primary key,
  actor uuid not null,
  role_id uuid not null,
  action text not null,
  payload jsonb not null,
  before_state jsonb not null,
  created_at timestamptz not null default now()
);
alter table fishing_private.console_custom_reviewer_role enable row level security;
alter table fishing_private.console_custom_reviewer_member enable row level security;
alter table fishing_private.console_custom_reviewer_audit enable row level security;
revoke all on fishing_private.console_custom_reviewer_role,fishing_private.console_custom_reviewer_member,
  fishing_private.console_custom_reviewer_audit from public,anon,authenticated;

create or replace function fishing_private.console_reviewer_pages(base_pages text[]) returns text[]
language sql stable set search_path='' as $scope$
  select array(
    select p from unnest(base_pages) with ordinality as x(p,ordinal)
    where exists (
      select 1 from fishing_private.console_reviewer_role a
      join fishing_private.console_menu m on m.id=any(a.menu_ids)
      left join fishing_private.console_custom_reviewer_member b on b.user_id=auth.uid()
      left join fishing_private.console_custom_reviewer_role r on r.id=b.role_id
      where m.id in ('posts','spots','history') and m.enabled and m.scope='staff'
        and p=any(m.required_pages) and (b.user_id is null or m.id=any(r.menu_ids))
    )
    order by ordinal
  );
$scope$;
revoke all on function fishing_private.console_reviewer_pages(text[]) from public,anon,authenticated;

-- Reached through console_roles_api after its existing owner guard.
create function fishing_private.console_custom_reviewer_api(action text,payload jsonb) returns jsonb
language plpgsql set search_path='' as $custom$
declare
  actor_id uuid:=auth.uid();
  target_id uuid;
  request_key uuid;
  expected int;
  role_name text;
  proposed text[];
  prior fishing_private.console_custom_reviewer_role%rowtype;
  receipt fishing_private.console_custom_reviewer_audit%rowtype;
  selected uuid[];
  existing uuid[];
  requested uuid;
  global_ids text[];
  before_state jsonb:='{}'::jsonb;
  allowed_keys text[]:=array['reason','request_id'];
  uuid_pattern constant text := '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$';
begin
  if action='custom_list' then
    return jsonb_build_object(
      'roles',coalesce((select jsonb_agg(jsonb_build_object(
        'id',r.id,'name',r.name,'menuIds',r.menu_ids,'version',r.version,
        'members',array(select b.user_id from fishing_private.console_custom_reviewer_member b
          where b.role_id=r.id order by b.user_id)
      ) order by r.name,r.id) from fishing_private.console_custom_reviewer_role r),'[]'::jsonb),
      'eligibleModeratorIds',array(
        select m.user_id from fishing_private.moderators m join auth.users u on u.id=m.user_id
        where u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
          and not exists(select from fishing_private.site_owners o where o.user_id=m.user_id)
        order by m.user_id
      )
    );
  end if;
  perform fishing_private.require_configuration_admin();
  if action not in ('custom_create','custom_update','custom_members','custom_delete')
    or action is null or jsonb_typeof(payload) is distinct from 'object'
    or jsonb_typeof(payload->'reason') is distinct from 'string'
    or length(btrim(payload->>'reason')) not between 1 and 500
    or btrim(payload->>'reason') ~ '[[:cntrl:]]'
    or coalesce(payload->>'request_id','') !~ uuid_pattern
    then raise exception 'INVALID_INPUT'; end if;

  if action in ('custom_create','custom_update') then
    allowed_keys:=allowed_keys||array['name','menuIds'];
    role_name:=btrim(payload->>'name');
    if jsonb_typeof(payload->'name') is distinct from 'string'
      or length(role_name) not between 1 and 32 or role_name ~ '[[:cntrl:]]'
      or role_name in ('平台管理员','审核员')
      or jsonb_typeof(payload->'menuIds') is distinct from 'array'
      then raise exception 'INVALID_INPUT'; end if;
    if jsonb_array_length(payload->'menuIds')>3 or exists(
      select from jsonb_array_elements(payload->'menuIds') v
      where jsonb_typeof(v) is distinct from 'string' or (v#>>'{}') not in ('posts','spots','history')
    ) then raise exception 'INVALID_INPUT'; end if;
    select array(select jsonb_array_elements_text(payload->'menuIds') order by 1) into proposed;
    if (select count(distinct x) from unnest(proposed) x)<>cardinality(proposed)
      then raise exception 'INVALID_INPUT'; end if;
  end if;

  if action<>'custom_create' then
    allowed_keys:=allowed_keys||array['id','version'];
    if coalesce(payload->>'id','') !~ uuid_pattern
      or jsonb_typeof(payload->'version') is distinct from 'number'
      or coalesce(payload->>'version','') !~ '^[1-9][0-9]{0,8}$'
      then raise exception 'INVALID_INPUT'; end if;
    target_id:=(payload->>'id')::uuid;
    expected:=(payload->>'version')::int;
  end if;

  if action='custom_members' then
    allowed_keys:=allowed_keys||array['members'];
    if jsonb_typeof(payload->'members') is distinct from 'array'
      then raise exception 'INVALID_INPUT'; end if;
    if jsonb_array_length(payload->'members')>100 or exists (
      select from jsonb_array_elements(payload->'members') v
      where jsonb_typeof(v) is distinct from 'string' or (v#>>'{}') !~ uuid_pattern
    ) then raise exception 'INVALID_INPUT'; end if;
    select array(select value::uuid from jsonb_array_elements_text(payload->'members') order by value::uuid)
      into selected;
    if (select count(distinct x) from unnest(selected) x)<>cardinality(selected)
      then raise exception 'INVALID_INPUT'; end if;
  end if;

  if exists(select from jsonb_object_keys(payload) k where not k=any(allowed_keys))
    then raise exception 'INVALID_INPUT'; end if;
  request_key:=(payload->>'request_id')::uuid;
  perform pg_advisory_xact_lock(hashtextextended('fishing-custom-reviewer:'||request_key::text,0));
  select * into receipt from fishing_private.console_custom_reviewer_audit where request_id=request_key;
  if found then
    if receipt.actor=actor_id and receipt.action=action and receipt.payload=payload
      then return jsonb_build_object('ok',true,'id',receipt.role_id); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;

  if action<>'custom_create' then
    select * into prior from fishing_private.console_custom_reviewer_role where id=target_id for update;
    if not found or prior.version is distinct from expected then raise exception 'ROLE_CONFLICT'; end if;
    select array(select b.user_id from fishing_private.console_custom_reviewer_member b
      where b.role_id=target_id order by b.user_id) into existing;
    before_state:=to_jsonb(prior)||jsonb_build_object('members',existing);
  end if;

  if action in ('custom_create','custom_update') then
    select menu_ids into strict global_ids from fishing_private.console_reviewer_role for share;
    if not proposed <@ global_ids then raise exception 'ROLE_MENU_OUTSIDE_BASE'; end if;
    if action='custom_create' then
      begin
        insert into fishing_private.console_custom_reviewer_role(name,menu_ids)
          values(role_name,proposed) returning id into target_id;
      exception when unique_violation then raise exception 'ROLE_NAME_EXISTS'; end;
    else
      if prior.name=role_name and prior.menu_ids=proposed then raise exception 'NO_CHANGES'; end if;
      begin
        update fishing_private.console_custom_reviewer_role
          set name=role_name,menu_ids=proposed,version=version+1 where id=target_id;
      exception when unique_violation then raise exception 'ROLE_NAME_EXISTS'; end;
    end if;

  elsif action='custom_members' then
    if selected=existing then raise exception 'NO_CHANGES'; end if;
    foreach requested in array selected loop
      if requested=any(existing) then continue; end if;
      perform 1 from auth.users u where u.id=requested and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=now()) for share;
      if not found then raise exception 'ROLE_MEMBER_UNAVAILABLE'; end if;
      perform 1 from fishing_private.moderators m where m.user_id=requested for key share;
      if not found or exists(select from fishing_private.site_owners o where o.user_id=requested)
        then raise exception 'ROLE_MEMBER_UNAVAILABLE'; end if;
      begin
        insert into fishing_private.console_custom_reviewer_member(user_id,role_id)
          values(requested,target_id);
      exception when unique_violation then raise exception 'ROLE_MEMBER_CONFLICT'; end;
    end loop;
    delete from fishing_private.console_custom_reviewer_member
      where role_id=target_id and not user_id=any(selected);
    update fishing_private.console_custom_reviewer_role set version=version+1 where id=target_id;

  else
    if cardinality(existing)>0 then raise exception 'ROLE_IN_USE'; end if;
    delete from fishing_private.console_custom_reviewer_role where id=target_id;
  end if;

  insert into fishing_private.console_custom_reviewer_audit(request_id,actor,role_id,action,payload,before_state)
    values(request_key,actor_id,target_id,action,payload,before_state);
  return jsonb_build_object('ok',true,'id',target_id);
end;
$custom$;
revoke all on function fishing_private.console_custom_reviewer_api(text,jsonb) from public,anon,authenticated;

do $patch$
declare body text; patched text;
begin
  body:=pg_get_functiondef('fishing_private.console_roles_api(text,jsonb)'::regprocedure);
  patched:=replace(body,$old$  if action not in ('list','assign')$old$,
    $new$  if action in ('custom_list','custom_create','custom_update','custom_members','custom_delete') then
    return fishing_private.console_custom_reviewer_api(action,payload);
  end if;
  if action not in ('list','assign')$new$);
  if body=patched then raise exception 'Fishing custom role dispatch anchor changed'; end if;
  body:=patched;
  patched:=replace(body,$old$      'reviewerVersion',role_state.version$old$,
    $new$      'reviewerVersion',role_state.version,'supportsCustomReviewerRoles',true$new$);
  if body=patched then raise exception 'Fishing custom role capability anchor changed'; end if;
  execute patched;
end;
$patch$;
