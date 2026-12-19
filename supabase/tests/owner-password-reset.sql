-- Synthetic identities only. Neither the password nor its hash leaves this transaction.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
  member uuid:=gen_random_uuid(); owner_sid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  ticket jsonb; reply jsonb; fresh jsonb; secret text; stored text; actor_id uuid; invalid text;
begin
  if has_function_privilege('authenticated','fishing_private.reset_account_password(uuid,jsonb)','execute')
    or has_function_privilege('anon','fishing_private.reset_account_password(uuid,jsonb)','execute')
    then raise exception 'Unsafe direct grants'; end if;
  insert into auth.users(id,phone,phone_confirmed_at) values
    (owner_id,'test-'||owner_id,now()),(reviewer,'test-'||reviewer,now()),(member,'test-'||member,null);
  insert into fishing_private.moderators(user_id) values(owner_id),(reviewer);
  insert into fishing_private.site_owners(user_id) values(owner_id);
  insert into auth.sessions(id,user_id,created_at) values(owner_sid,owner_id,now()),(sid,member,now());
  insert into auth.refresh_tokens(user_id,session_id,token) values(member::text,sid,gen_random_uuid()::text);
  insert into auth.one_time_tokens(id,user_id,token_type,token_hash,relates_to) values
    (gen_random_uuid(),member,'recovery_token',gen_random_uuid()::text,member::text),
    (gen_random_uuid(),member,'reauthentication_token',gen_random_uuid()::text,member::text);
  ticket:=jsonb_build_object('section','users','id',member,'decision','reset_password',
    'request_id',gen_random_uuid(),'reason','测试账号重置');
  foreach actor_id in array array[reviewer,member] loop
    perform set_config('request.jwt.claim.sub',actor_id::text,true);
    begin
      perform public.fishing_admin('change',ticket); raise exception 'Unexpected non-owner reset';
    exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
  end loop;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'session_id',owner_sid)::text,true);
  fresh:=public.fishing_admin('item',ticket||jsonb_build_object('id',owner_id));
  begin
    perform public.fishing_admin('change',ticket||jsonb_build_object('id',owner_id,'token',fresh->>'token'));
    raise exception 'Unexpected self reset';
  exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
  ticket:=ticket||jsonb_build_object('token',public.fishing_admin('item',ticket)->>'token');
  begin
    perform public.fishing_admin('change',ticket); raise exception 'Unverified account reset';
  exception when others then if sqlerrm<>'PASSWORD_RESET_UNAVAILABLE' then raise; end if; end;
  update auth.users set phone_confirmed_at=now(),updated_at=clock_timestamp() where id=member;
  begin
    perform public.fishing_admin('change',ticket); raise exception 'Stale token allowed';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  update auth.users set banned_until=now()+interval '1 day' where id=member;
  ticket:=ticket||jsonb_build_object('token',public.fishing_admin('item',ticket)->>'token');
  begin
    perform public.fishing_admin('change',ticket); raise exception 'Suspended account reset';
  exception when others then if sqlerrm<>'PASSWORD_RESET_UNAVAILABLE' then raise; end if; end;
  update auth.users set banned_until=null where id=member;
  ticket:=ticket||jsonb_build_object('token',public.fishing_admin('item',ticket)->>'token');
  begin
    delete from fishing_private.site_owners where user_id=owner_id;
    perform public.fishing_admin('change',ticket); raise exception 'Revoked owner allowed';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
  begin
    perform public.fishing_admin('change',ticket||'{"reason":" \n\t "}'::jsonb); raise exception 'Blank reason';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  begin
    perform public.fishing_admin('change',ticket||'{"password":"ignored"}'::jsonb); raise exception 'Unexpected password field';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'session_id',sid)::text,true);
  begin
    perform public.fishing_admin('change',ticket); raise exception 'Wrong owner session';
  exception when others then if sqlerrm<>'NOT_AUTHENTICATED' then raise; end if; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'session_id',owner_sid)::text,true);
  execute 'set local role authenticated';
  reply:=public.fishing_admin('change',ticket);
  execute 'reset role';
  secret:=reply->>'password';
  select encrypted_password into strict stored from auth.users where id=member and phone_confirmed_at=now()
    and email_confirmed_at is null and phone='test-'||member;
  if stored is null or secret is null or length(secret)<>24 or secret!~'[0-9]' or secret!~'[a-z]' or secret!~'[A-Z]'
    or extensions.crypt(secret,stored) is distinct from stored
    or exists(select from auth.sessions where user_id=member)
    or exists(select from auth.refresh_tokens where user_id=member::text)
    or exists(select from auth.one_time_tokens where user_id=member and token_type in ('recovery_token','reauthentication_token'))
    or not exists(select from auth.sessions where id=owner_sid and user_id=owner_id)
    then raise exception 'Password or session mismatch'; end if;
  if public.fishing_admin('change',ticket) is distinct from '{"ok":true}'::jsonb
    or (select encrypted_password from auth.users where id=member) is distinct from stored
    or (select count(*) from fishing_private.console_actions a where a.target=member::text
      and a.decision='reset_password' and a.reason=ticket->>'reason' and a.actor=owner_id
      and position(secret in to_jsonb(a)::text)=0)<>1
    then raise exception 'Unsafe replay or receipt'; end if;
  begin
    perform public.fishing_admin('change',ticket||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'Old dialog reset twice';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  ticket:=ticket||jsonb_build_object('request_id',gen_random_uuid(),'token',public.fishing_admin('item',ticket)->>'token',
    'password_mode','random');
  reply:=public.fishing_admin('change',ticket);
  if reply->>'password' is null or reply->>'password'=secret then raise exception 'Missing rotation'; end if;
  ticket:=ticket||jsonb_build_object('request_id',gen_random_uuid(),'token',public.fishing_admin('item',ticket)->>'token');
  begin
    perform public.fishing_admin('change',ticket||jsonb_build_object('password_mode','random','new_password',secret));
    raise exception 'Ambiguous mode';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  fresh:=public.fishing_admin('item',jsonb_build_object('id',member,'section','users'));
  ticket:=ticket||jsonb_build_object('password_mode','custom','reason','ok','revision',fresh->'revision','token',fresh->>'token');
  foreach invalid in array array[null,'','12345',repeat('😀',5),repeat('1',73),repeat('钓',25)] loop
    begin
      perform public.fishing_admin('change',ticket||jsonb_build_object('new_password',invalid));
      raise exception 'Invalid password accepted';
    exception when others then if sqlerrm<>'INVALID_RESET_PASSWORD' then raise; end if; end;
  end loop;
  secret:='123456';
  ticket:=ticket||jsonb_build_object('new_password',secret);
  begin
    perform public.fishing_admin('change',ticket||jsonb_build_object('reason','test '||secret));
    raise exception 'Password in audit reason';
  exception when others then if sqlerrm<>'PASSWORD_IN_REASON' then raise; end if; end;
  sid:=gen_random_uuid();
  insert into auth.sessions(id,user_id,created_at) values(sid,member,now());
  execute 'set local role authenticated';
  reply:=public.fishing_admin('change',ticket);
  execute 'reset role';
  select encrypted_password into strict stored from auth.users where id=member;
  if reply is distinct from '{"ok":true,"password_mode":"custom"}'::jsonb
    or stored is null or extensions.crypt(secret,stored) is distinct from stored
    or exists(select from auth.sessions where user_id=member)
    or not exists(select from fishing_private.console_actions a where a.target=member::text
      and a.request_id=(ticket->>'request_id')::uuid and a.decision='reset_password' and a.reason='ok')
    or public.fishing_admin('change',ticket) is distinct from '{"ok":true}'::jsonb
    then raise exception 'Custom reset failed or echoed password'; end if;
  perform set_config('request.jwt.claim.sub',member::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member,'session_id',sid)::text,true);
  if fishing_private.account_active() then raise exception 'Stale access token'; end if;
  begin
    perform public.fishing_read('feed','{}'); raise exception 'Stale mobile read';
  exception when others then if sqlerrm<>'ACCOUNT_DISABLED' then raise; end if; end;
  sid:=gen_random_uuid();
  insert into auth.sessions(id,user_id,created_at) values(sid,member,now());
  perform set_config('request.jwt.claims',jsonb_build_object('sub',member,'session_id',sid)::text,true);
  if public.fishing_password_configured() is not true then raise exception 'Mobile setup still pending'; end if;
  perform public.fishing_read('feed','{}');
  perform public.fishing_write('update_profile','{"city":"测试城市"}');
end
$test$;
rollback;
