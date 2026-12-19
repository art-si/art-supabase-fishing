-- Configuration rights are narrower than site moderation rights.
-- Production deployment must preflight the sole owner against the approved verified identity
-- and pass its UUID as fishing.approved_configuration_admin in this migration transaction.
set local lock_timeout = '4s';

create table fishing_private.platform_configuration_admin (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references fishing_private.site_owners(user_id) on delete cascade
);
alter table fishing_private.platform_configuration_admin enable row level security;
revoke all on fishing_private.platform_configuration_admin from public, anon, authenticated;

lock table fishing_private.site_owners in share mode;
do $seed$
declare
  approved uuid := nullif(current_setting('fishing.approved_configuration_admin', true), '')::uuid;
begin
  if (select count(*) from fishing_private.site_owners) <> 1 then
    raise exception 'Expected one preflight-verified Fishing site owner';
  end if;
  if approved is not null and not exists (
    select from fishing_private.site_owners where user_id = approved
  ) then
    raise exception 'Approved Fishing configuration administrator no longer matches the sole site owner';
  end if;
  insert into fishing_private.platform_configuration_admin(user_id)
  select user_id from fishing_private.site_owners;
end
$seed$;

-- These invoker helpers are private and are reached only from the existing checked console functions.
create function fishing_private.can_manage_configuration() returns boolean
language sql stable set search_path = '' as $$
  select exists (select from fishing_private.platform_configuration_admin where user_id = auth.uid());
$$;

create function fishing_private.require_configuration_admin() returns void
language plpgsql set search_path = '' as $$
begin
  -- Lock the binding until the completed write, so revocation and writes serialize.
  perform 1 from fishing_private.platform_configuration_admin where user_id = auth.uid() for share;
  if not found then raise exception 'CONFIGURATION_FORBIDDEN'; end if;
end
$$;

revoke all on function fishing_private.can_manage_configuration(), fishing_private.require_configuration_admin()
  from public, anon, authenticated;

-- Retain the existing moderation/session implementation and mobile dictionary protocol.
-- Fail closed rather than silently shipping against a changed function layout.
do $gate$
declare
  target regprocedure;
  body text;
  patched text;
begin
  foreach target in array array[
    'fishing_private.save_option(jsonb)'::regprocedure,
    'fishing_private.update_fixed_option(jsonb)'::regprocedure
  ] loop
    body := pg_get_functiondef(target);
    patched := replace(body, $old$begin
  if not exists(select from fishing_private.site_owners where user_id=auth.uid())$old$,
      $new$begin
  perform fishing_private.require_configuration_admin();
  if not exists(select from fishing_private.site_owners where user_id=auth.uid())$new$);
    if body = patched then raise exception 'Dictionary write gate changed: %', target; end if;
    execute patched;
  end loop;

  body := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$if action='session' then
    return jsonb_build_object($old$,
    $new$if action='session' then
    return jsonb_build_object('canManageConfiguration',fishing_private.can_manage_configuration(),$new$);
  if body = patched then raise exception 'Fishing session contract changed'; end if;
  execute patched;

  body := pg_get_functiondef('fishing_private.console_menu_api(text,jsonb)'::regprocedure);
  patched := replace(body, $old$  if action in ('navigation','manage') then$old$,
    $new$  if action = 'save' then perform fishing_private.require_configuration_admin(); end if;

  if action in ('navigation','manage') then$new$);
  if body = patched then raise exception 'Fishing menu write gate changed'; end if;
  execute patched;
end
$gate$;
