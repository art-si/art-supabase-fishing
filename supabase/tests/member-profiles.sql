-- Isolated, synthetic Fishing accounts only. No Storage objects or remote calls.
begin;
do $test$
declare
  admin_id uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); member uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid(); avatar uuid:=gen_random_uuid(); role_key uuid:=gen_random_uuid();
  user_event uuid:=gen_random_uuid(); limit_event uuid:=gen_random_uuid(); other_event uuid:=gen_random_uuid();
  deleted_event uuid:=gen_random_uuid(); arg jsonb:=jsonb_build_object('memberRoleId',role_key);
  expected jsonb; result jsonb; entry uuid;
begin
  if has_function_privilege('anon','fishing_private.console_member_profile(uuid)','execute')
    or has_function_privilege('authenticated','fishing_private.console_member_profile(uuid)','execute')
    or has_function_privilege('service_role','fishing_private.console_member_profile(uuid)','execute')
    then raise exception 'Unexpected direct profile access'; end if;
  insert into auth.users(id,phone,phone_confirmed_at)
    select i,'test-'||i::text,now() from unnest(array[admin_id,reviewer,member,outsider]) i;
  insert into fishing_private.moderators(user_id) values(admin_id),(reviewer),(member);
  insert into fishing_private.site_owners(user_id) values(admin_id);
  insert into fishing_private.console_custom_reviewer_role(id,name,menu_ids)
    values(role_key,left(role_key::text,24),array['posts']);
  insert into fishing_private.console_custom_reviewer_member(role_id,user_id) values(role_key,member);
  update auth.users set banned_until=now()+interval '1 day' where id=member;
  insert into public.media_assets(id,owner_id,avatar_profile_id,path,kind,size,width,height)
    values(avatar,reviewer,reviewer,reviewer||'/'||avatar||'.jpg','image',300,200,300);
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(user_event,admin_id,'users',reviewer::text,'grant','测试','member'),
      (limit_event,admin_id,'settings',reviewer::text,'comment_access','测试','before'),
      (other_event,admin_id,'comments',reviewer::text,'hidden','测试','published'),
      (deleted_event,admin_id,'users',gen_random_uuid()::text,'delete_account','测试','member');
  select jsonb_build_object('nickname',p.nickname,'handle',p.handle,'avatar',
    jsonb_build_object('path',reviewer||'/'||avatar||'.jpg'))
    into strict expected from public.profiles p where p.id=reviewer;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  if public.fishing_console_roles('custom_list') ? 'moderatorProfiles'
    then raise exception 'Default role listing unexpectedly expanded'; end if;
  result:=public.fishing_console_roles('custom_list',arg||jsonb_build_object('user_id',outsider));
  if result->'moderatorProfiles'->reviewer::text is distinct from expected
    or result->'moderatorProfiles'->member::text->'avatar' is distinct from 'null'::jsonb
    or result->'moderatorProfiles' ?| array[admin_id::text,outsider::text]
    or result->'eligibleModeratorIds' ? member::text then raise exception 'Picker scope mismatch';end if;
  if public.fishing_console_roles('custom_list',jsonb_build_object('memberRoleId',outsider))->'moderatorProfiles'
    is distinct from '{}'::jsonb then raise exception 'Unknown role included profiles';end if;
  foreach entry in array array[user_event,limit_event] loop
    result:=public.fishing_admin('item',jsonb_build_object('section','history','id','a-'||entry));
    if result->'target_profile' is distinct from expected or result#>>'{details,操作对象}' is distinct from
      concat_ws(' · ',expected->>'nickname',expected->>'handle') then raise exception 'History identity mismatch';end if;
  end loop;
  result:=public.fishing_admin('item',jsonb_build_object('section','history','id','a-'||deleted_event));
  if result->>'target_profile' is not null or result#>>'{details,操作对象}' is distinct from '已删除账号'
    then raise exception 'Unexpected deleted identity';end if;
  result:=public.fishing_admin('item',jsonb_build_object('section','history','id','a-'||other_event));
  if result ? 'target_profile' then raise exception 'Unrelated event exposed a profile';end if;

  insert into public.blocks(blocker_id,blocked_id) values(reviewer,admin_id);
  result:=public.fishing_console_roles('custom_list',arg);
  if result->'moderatorProfiles'->reviewer::text->'avatar' is distinct from 'null'::jsonb
    or public.fishing_admin('item',jsonb_build_object('section','history','id','a-'||user_event))
      #>>'{target_profile,avatar,path}' is not null then raise exception 'Blocked photo exposed'; end if;
  delete from fishing_private.site_owners where user_id=admin_id;
  begin
    perform public.fishing_console_roles('custom_list',arg);
    raise exception 'Former owner accessed moderator profiles';
  exception when others then if sqlerrm<>'ROLE_FORBIDDEN' then raise; end if; end;
  begin
    perform public.fishing_admin('item',jsonb_build_object('section','history','id','a-'||user_event));
    raise exception 'Former owner accessed a user event';
  exception when others then if sqlerrm not in ('NOT_FOUND','FORBIDDEN') then raise; end if; end;
end
$test$;
rollback;
