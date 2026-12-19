-- Keep the user directory's avatar visibility check. Only the guarded console
-- functions below may resolve a profile, never a caller-supplied user ID.
create function fishing_private.console_member_profile(person uuid) returns jsonb
language sql stable security invoker set search_path='' as $profile$
  select jsonb_build_object('nickname',p.nickname,'handle',p.handle,'avatar',(
    select jsonb_build_object('path',a.path) from public.media_assets a
    where a.avatar_profile_id=p.id and fishing_private.can_view_media(a.id)
  )) from public.profiles p where p.id=person
$profile$;
revoke all on function fishing_private.console_member_profile(uuid)
  from public,anon,authenticated,service_role;

do $migration$
declare
  definition text:=pg_get_functiondef('fishing_private.console_roles_api(text,jsonb)'::regprocedure);
  anchor text:='    return fishing_private.console_custom_reviewer_api(action,payload);';
begin
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected role dispatch';
  end if;
  -- Run after the owner guard. Resolve only the IDs already present in the
  -- picker for this role. Preserve the original lightweight role-list response.
  execute replace(definition,anchor,$new$
    if action='custom_list' and capability->'pages' ? 'users' and payload->>'memberRoleId' is not null then
      catalog:=fishing_private.console_custom_reviewer_api(action,payload);
      return catalog||jsonb_build_object('moderatorProfiles',coalesce((
        select jsonb_object_agg(person,fishing_private.console_member_profile(person::uuid))
        from (
          select distinct person from jsonb_array_elements(catalog->'roles') r
          cross join lateral jsonb_array_elements_text((catalog->'eligibleModeratorIds')||(r->'members')) ids(person)
          where r->>'id'=payload->>'memberRoleId'
        ) candidates
      ),'{}'::jsonb));
    end if;
$new$||anchor);

  definition:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  anchor:=$old$  elsif s='history' then
    select output||jsonb_build_object('details',$old$;
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected history detail contract';
  end if;
  -- Keep the existing 操作对象 label for older clients and for deleted users.
  -- Never attach the target identity to reports, ordinary history or lists.
  execute replace(definition,anchor,$new$  elsif s='history' then
    select output||case when owner_access and 'users'=any(pages)
        and (a.section='users' or a.decision='comment_access')
        and a.target~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then jsonb_build_object('target_profile',fishing_private.console_member_profile(a.target::uuid))
      else '{}'::jsonb end||jsonb_build_object('details',$new$);
end
$migration$;
