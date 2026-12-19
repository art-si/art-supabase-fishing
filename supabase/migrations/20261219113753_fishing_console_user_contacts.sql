-- Only the existing owner-only users list and detail may include login information.
-- Do not add it to profile_json, public profiles, history, or reviewer assignment.
set local lock_timeout = '4s';

create function fishing_private.console_user_contact(person uuid) returns jsonb
language sql stable security invoker set search_path='' as $contact$
  select jsonb_build_object(
    'phone', nullif(u.phone,''), 'phone_confirmed_at', u.phone_confirmed_at,
    'email', nullif(u.email,''), 'email_confirmed_at', u.email_confirmed_at,
    'last_sign_in_at', u.last_sign_in_at, 'registered_at', u.created_at,
    'suspended_until', case when u.banned_until>now() then u.banned_until end,
    'role', case when o.user_id is not null then 'owner'
        when m.user_id is not null then 'moderator' else 'member' end,
    'role_name', case when m.user_id is not null and o.user_id is null then r.name end,
    'comment_limited',exists(select from fishing_private.comment_limits l
      where l.user_id=u.id and l.rules<>fishing_private.default_comment_policy())
  )
  from auth.users u
  left join fishing_private.site_owners o on o.user_id=u.id
  left join fishing_private.moderators m on m.user_id=u.id
  left join fishing_private.console_custom_reviewer_member cm on cm.user_id=u.id
  left join fishing_private.console_custom_reviewer_role r on r.id=cm.role_id
  where u.id=person and u.deleted_at is null
    and exists(select from fishing_private.site_owners a where a.user_id=auth.uid())
$contact$;
revoke all on function fishing_private.console_user_contact(uuid) from public,anon,authenticated,service_role;

do $migration$
declare
  definition text := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  anchor text;
begin
  anchor := $old$when owner_access and s='users' then jsonb_build_object('avatar_path', ($old$;
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected users list contract';
  end if;
  definition := replace(definition,anchor,$new$when owner_access and s='users' then jsonb_build_object(
          'contact',fishing_private.console_user_contact(t.id::uuid),'avatar_path', ($new$);
  anchor := $old$  elsif s='users' then
    select output||jsonb_build_object('body',p.bio,$old$;
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected users detail contract';
  end if;
  execute replace(definition,anchor,$new$  elsif s='users' then
    if not owner_access then raise exception 'FORBIDDEN'; end if;
    select output||jsonb_build_object('contact',fishing_private.console_user_contact(p.id),'body',p.bio,$new$);
end
$migration$;
