-- Isolate locally authored Web dictionaries from shared Fishing business codes.
set local lock_timeout = '4s';

create table fishing_private.console_dictionary_type (
  code text primary key check (code ~ '^custom_[a-z][a-z0-9_]{1,30}$'),
  name text not null check (length(name) between 1 and 30),
  sort int not null check (sort between 0 and 9999),
  version int not null default 1 check (version > 0)
);
create table fishing_private.console_dictionary_option (
  code text not null references fishing_private.console_dictionary_type(code),
  value text not null check (length(value) between 1 and 30),
  label text not null check (length(label) between 1 and 30),
  status text not null check (status in ('0','1')),
  sort int not null check (sort between 0 and 9999),
  version int not null default 1 check (version > 0),
  primary key (code,value)
);
alter table fishing_private.console_dictionary_type enable row level security;
alter table fishing_private.console_dictionary_option enable row level security;
revoke all on fishing_private.console_dictionary_type,fishing_private.console_dictionary_option from public, anon, authenticated;

create table fishing_private.console_dictionary_receipt (
  request_id uuid primary key,
  actor uuid not null,
  input jsonb not null,
  before_change jsonb,
  created_at timestamptz not null default now()
);
alter table fishing_private.console_dictionary_receipt enable row level security;
revoke all on fishing_private.console_dictionary_receipt from public, anon, authenticated;

create function fishing_private.custom_dictionary(action text, payload jsonb) returns jsonb
language plpgsql set search_path='' as $body$
declare
  target text;
  option_value text;
  title text;
  reason text;
  request_key uuid;
  position int;
  expected int;
  option_status text;
  prior_group fishing_private.console_dictionary_type;
  prior_option fishing_private.console_dictionary_option;
  receipt fishing_private.console_dictionary_receipt;
  request_data jsonb;
  before_change jsonb;
begin
  if not coalesce(fishing_private.account_active(),false) or not exists
    (select from fishing_private.site_owners where user_id=auth.uid()) then
    raise exception 'CONFIGURATION_FORBIDDEN';
  end if;
  if action='custom_dictionary_list' then
    return (select coalesce(jsonb_agg(jsonb_build_object(
      'code', t.code, 'name', t.name, 'directory','自定义字典','sort', t.sort,
      'version',t.version,'editable',true,'custom',true,'options',(
        select coalesce(jsonb_agg(jsonb_build_object('value',o.value,'label',o.label,
          'sort',o.sort,'status',o.status,'version',o.version) order by o.sort,o.value),'[]')
        from fishing_private.console_dictionary_option o where o.code=t.code
      )) order by t.sort,t.code),'[]') from fishing_private.console_dictionary_type t);
  end if;

  perform fishing_private.require_configuration_admin();
  if jsonb_typeof(payload) is distinct from 'object'
    or action not in ('custom_dictionary_save_type','custom_dictionary_delete_type',
      'custom_dictionary_save_option','custom_dictionary_delete_option')
    or coalesce(payload->>'code','') !~ '^custom_[a-z][a-z0-9_]{1,30}$'
    or coalesce(payload->>'version','') !~ '^(0|[1-9][0-9]{0,8})$'
    or coalesce(payload->>'request_id','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    or coalesce(length(btrim(payload->>'reason')),0) not between 1 and 500 then
    raise exception 'INVALID_INPUT';
  end if;
  target := payload->>'code'; expected := (payload->>'version')::int;
  reason := btrim(payload->>'reason'); request_key := (payload->>'request_id')::uuid;
  option_value := btrim(payload->>'value'); title := btrim(payload->>'label');
  option_status := payload->>'status';
  if action in ('custom_dictionary_save_type','custom_dictionary_save_option') then
    if coalesce(payload->>'sort','') !~ '^(0|[1-9][0-9]{0,3})$'
      or coalesce(length(title),0) not between 1 and 30
      or title ~ '[[:cntrl:]]' then raise exception 'INVALID_INPUT'; end if;
    position := (payload->>'sort')::int;
  end if;
  if action in ('custom_dictionary_save_option','custom_dictionary_delete_option') and
    (coalesce(length(option_value),0) not between 1 and 30 or option_value ~ '[[:cntrl:]]')
    then raise exception 'INVALID_INPUT'; end if;
  if action='custom_dictionary_save_option' and coalesce(option_status,'') not in ('0','1')
    then raise exception 'INVALID_INPUT'; end if;

  request_data := jsonb_strip_nulls(jsonb_build_object('action',action,'code',target,
    'version',expected,'reason',reason,'sort',position,
    'value',case when action in ('custom_dictionary_save_option','custom_dictionary_delete_option') then option_value end,
    'label',case when action in ('custom_dictionary_save_type','custom_dictionary_save_option') then title end,
    'status',case when action='custom_dictionary_save_option' then option_status end));
  perform pg_advisory_xact_lock(hashtextextended('dict-custom-request:'||request_key::text,0));
  select * into receipt from fishing_private.console_dictionary_receipt where request_id=request_key;
  if found then
    if receipt.actor=auth.uid() and receipt.input=request_data then return jsonb_build_object('ok',true); end if;
    raise exception 'EDIT_REQUEST_REUSED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('dict-custom:'||target,0));
  select * into prior_group from fishing_private.console_dictionary_type where code=target for update;

  if action in ('custom_dictionary_save_type','custom_dictionary_delete_type') then
    if coalesce(prior_group.version,0)<>expected then raise exception 'REVIEW_CONFLICT'; end if;
    before_change := case when prior_group.code is not null then to_jsonb(prior_group) end;
    if action='custom_dictionary_delete_type' then
      if prior_group.code is null then raise exception 'REVIEW_CONFLICT'; end if;
      if exists(select from fishing_private.console_dictionary_option where code=target)
        then raise exception 'DELETE_BLOCKED'; end if;
      delete from fishing_private.console_dictionary_type where code=target;
    else
      insert into fishing_private.console_dictionary_type(code,name,sort)
      values(target,title,position)
      on conflict(code) do update set name=excluded.name,sort=excluded.sort,version=prior_group.version+1;
    end if;
  else
    if prior_group.code is null then raise exception 'REVIEW_CONFLICT'; end if;
    select * into prior_option from fishing_private.console_dictionary_option
    where code=target and value=option_value for update;
    if coalesce(prior_option.version,0)<>expected then raise exception 'REVIEW_CONFLICT'; end if;
    before_change := case when prior_option.code is not null then to_jsonb(prior_option) end;
    if action='custom_dictionary_delete_option' then
      if prior_option.code is null then raise exception 'REVIEW_CONFLICT'; end if;
      delete from fishing_private.console_dictionary_option where code=target and value=option_value;
    else
      insert into fishing_private.console_dictionary_option(code,value,label,status,sort)
      values(target,option_value,title,option_status,position)
      on conflict(code,value) do update
      set label=excluded.label,status=excluded.status,sort=excluded.sort,version=prior_option.version+1;
    end if;
  end if;
  insert into fishing_private.console_dictionary_receipt(request_id,actor,input,before_change)
  values(request_key,auth.uid(),request_data,before_change);
  return jsonb_build_object('ok',true);
end;
$body$;
revoke all on function fishing_private.custom_dictionary(text,jsonb) from public, anon, authenticated;

-- Keep the mobile dictionary feed unchanged and announce the feature in the Web session only.
do $integration$
declare body text; patched text;
begin
  body:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched:=replace(body, $old$if action='session' then$old$,
    $new$if action in ('custom_dictionary_list','custom_dictionary_save_type','custom_dictionary_delete_type',
      'custom_dictionary_save_option','custom_dictionary_delete_option') then
      return fishing_private.custom_dictionary(action,payload);
    end if;
    if action='session' then$new$);
  if patched=body then raise exception 'Fishing console source changed'; end if;
  body:=patched;
  patched:=replace(body,$old$'canManageConfiguration',fishing_private.can_manage_configuration(),$old$,
    $new$'dictionaryManagement',true,'canManageConfiguration',fishing_private.can_manage_configuration(),$new$);
  if patched=body then raise exception 'Fishing configuration capability changed'; end if;
  execute patched;
end
$integration$;
