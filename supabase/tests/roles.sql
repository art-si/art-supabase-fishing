-- Exercise role gates as database assertions only. All changes roll back.
begin;
do $test$
declare me uuid; test_user uuid; info jsonb; cmd text; newstate text; ack jsonb;
begin
 select user_id into strict me from fishing_private.site_owners;
 select p.id into test_user from public.profiles p where not exists(select from fishing_private.moderators m where m.user_id=p.id)
  and not exists(select from fishing_private.posting_limits b where b.user_id=p.id) limit 1;
 if test_user is null then raise exception 'A non-staff profile is required for this test';end if;
 foreach cmd in array array['grant','revoke','mute1','unmute'] loop
  perform set_config('request.jwt.claim.sub',me::text,true);
  info:=public.fishing_admin('item',jsonb_build_object('section','users','id',test_user));
  ack:=public.fishing_admin('change',jsonb_build_object('section','users','id',test_user,'token',info->>'token',
   'decision',cmd,'request_id',gen_random_uuid(),'reason','权限隔离回滚验证'));
  if not ((ack->>'ok')::boolean) then raise exception 'Failed to change';end if;
  newstate:=public.fishing_admin('item',jsonb_build_object('section','users','id',test_user))->>'status';
  if newstate is distinct from (case when cmd='grant' then 'moderator' when cmd='mute1' then 'muted' else 'member' end) then raise exception 'Unexpected state';end if;
  perform set_config('request.jwt.claim.sub',test_user::text,true);
  if cmd='grant' then
   if public.fishing_admin('session')->'pages' ? 'users' then raise exception 'Application page leaked';end if;
   begin perform public.fishing_admin('list','{"section":"users"}');raise exception 'Unexpected list privilege';
   exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
   begin perform public.fishing_admin('change',jsonb_build_object('section','official','decision','hidden','id','test','request_id',gen_random_uuid(),'reason','test'));raise exception 'Unexpected privilege';
   exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  else
   begin perform public.fishing_admin('session');raise exception 'Unauthorized user';
   exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  end if;
 end loop;
end $test$;
rollback;
