-- Run only as database owner. All target accounts, sessions and content are synthetic.
begin;
do $test$
<<fixture>>
declare
  admin_id uuid; target uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  asset uuid:=gen_random_uuid(); post_id uuid:=gen_random_uuid();
  handle text; ticket jsonb; info jsonb; original text; result jsonb; mode text;
  row_count_before int; comments_before boolean;
begin
  select user_id into strict admin_id from fishing_private.site_owners;
  select count(*) into row_count_before from public.profiles;
  comments_before:=public.fishing_comments_enabled();
  insert into auth.users(id,phone,phone_confirmed_at) values(target,'test-'||target::text,now());
  insert into auth.sessions(id,user_id,created_at) values(sid,target,now());
  select p.handle into strict handle from public.profiles p where p.id=target;
  insert into public.posts(id,author_id,title,body,kind,occurred_on)
    values(post_id,target,'回滚测试','临时钓友分享','experience',current_date);
  insert into public.media_assets(id,owner_id,path,width,height,kind,size,avatar_profile_id)
    values(asset,target,target::text||'/'||asset::text||'.jpg',120,120,'image',100,target);
  perform set_config('request.jwt.claim.sub',target::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',target,'session_id',sid)::text,true);
  perform public.fishing_write('update_profile','{"nickname":"测试钓友","city":"杭州"}');
  perform public.fishing_read('feed','{}');
  begin
    perform public.fishing_admin('session');
    raise exception 'member was allowed';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  info:=public.fishing_admin('item',jsonb_build_object('section','users','id',admin_id));
  foreach mode in array array['disable_account','delete_account','edit_profile','revoke'] loop
    begin
      perform public.fishing_admin('change',jsonb_build_object('section','users','id',admin_id,
        'token',info->>'token','decision',mode,'reason','测试保护','request_id',gen_random_uuid()));
      raise exception 'unprotected admin';
    exception when others then if sqlerrm<>'SELF_REVIEW' then raise;end if;end;
  end loop;
  ticket:=jsonb_build_object('section','users','id',target,'reason','回滚验证');
  info:=public.fishing_admin('item',ticket);
  if info->>'can_delete' is distinct from 'true' then raise exception 'unexpected storage block';end if;
  original:=info->>'token';
  update public.profiles set method='手竿' where id=target;
  begin
    perform public.fishing_admin('change',ticket||jsonb_build_object('token',original,'decision','disable_account','request_id',gen_random_uuid()));
    raise exception 'stale version was allowed';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;

  foreach mode in array array['edit_profile','grant','disable_account','enable_account','revoke','mute1','unmute','delete_account'] loop
    info:=public.fishing_admin('item',ticket);
    ticket:=ticket||jsonb_build_object('token',info->>'token','decision',mode,'request_id',gen_random_uuid());
    if mode='edit_profile' then
      begin
        perform public.fishing_admin('change',ticket||'{"profile":{"nickname":" "}}'::jsonb);
        raise exception 'invalid edit allowed';
      exception when others then if sqlerrm<>'INVALID_INPUT' then raise;end if;end;
      ticket:=ticket||'{"profile":{"nickname":"新昵称","city":"湖州","bio":"周末","method":"路亚"}}'::jsonb;
    elsif mode='delete_account' then
      begin
        perform public.fishing_admin('change',ticket||'{"confirmation":"wrong"}'::jsonb);
        raise exception 'wrong handle accepted';
      exception when others then if sqlerrm<>'HANDLE_MISMATCH' then raise;end if;end;
      ticket:=ticket||jsonb_build_object('confirmation',handle);
    end if;
    result:=public.fishing_admin('change',ticket);
    if (result->>'ok') is distinct from 'true' or public.fishing_admin('change',ticket) is distinct from result
      then raise exception 'idempotency failed for %',mode; end if;
    if mode='edit_profile' then
      if not exists(select from public.profiles p where p.id=target and p.nickname='新昵称'
        and p.city='湖州' and p.method='路亚' and p.bio='周末') then raise exception 'profile fields'; end if;
    elsif mode='grant' then
      perform set_config('request.jwt.claim.sub',target::text,true);
      if public.fishing_admin('session')->'pages' ? 'users' then raise exception 'moderator scope';end if;
      begin
        perform public.fishing_admin('change',ticket);
        raise exception 'moderator mutation';
      exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
      perform set_config('request.jwt.claim.sub',admin_id::text,true);
    elsif mode='disable_account' then
      if exists(select from auth.sessions where user_id=target) or
          not exists(select from auth.users where id=target and banned_until>now()) then raise exception 'user not suspended';end if;
      result:=public.fishing_admin('list',jsonb_build_object('section','users','keyword',handle,'state','suspended'));
      if (result#>>'{records,0,role}') is distinct from 'moderator' then raise exception 'role lost';end if;
      perform set_config('request.jwt.claim.sub',target::text,true);
      begin perform public.fishing_admin('session'); raise exception 'suspended moderator allowed';
      exception when others then if sqlerrm<>'ACCOUNT_DISABLED' then raise;end if;end;
      begin perform public.fishing_write('update_profile','{"nickname":"不允许"}'); raise exception 'suspended write';
      exception when others then if sqlerrm<>'ACCOUNT_DISABLED' then raise;end if;end;
      begin perform public.fishing_read('feed','{}'); raise exception 'suspended read';
      exception when others then if sqlerrm<>'ACCOUNT_DISABLED' then raise;end if;end;
      execute 'set local role authenticated';
      if exists(select from public.profiles where id=target) then raise exception 'suspended RLS access';end if;
      execute 'reset role';
      perform set_config('request.jwt.claim.sub',admin_id::text,true);
    elsif mode='enable_account' then
      perform set_config('request.jwt.claim.sub',target::text,true);
      if fishing_private.account_active() then raise exception 'old token restored';end if;
      sid:=gen_random_uuid();
      insert into auth.sessions(id,user_id,created_at) values(sid,target,now());
      perform set_config('request.jwt.claims',jsonb_build_object('sub',target,'session_id',sid)::text,true);
      perform public.fishing_read('feed','{}');
      perform public.fishing_write('update_profile','{"city":"宁波"}');
      perform public.fishing_admin('session');
      perform set_config('request.jwt.claim.sub',admin_id::text,true);
    end if;
  end loop;
  if exists(select from auth.users where id=target) or exists(select from auth.sessions where user_id=target)
    or exists(select from public.profiles where id=target) or exists(select from public.posts where id=post_id)
    or exists(select from public.media_assets where id=asset)
    or not exists(select from fishing_private.media_deletions where id=asset and state='pending')
    or (select count(*) from fishing_private.console_actions a where a.section='users' and a.target=fixture.target::text)<>8
    then raise exception 'incomplete deletion, cleanup or audit';end if;
  if (select count(*) from public.profiles)<>row_count_before or public.fishing_comments_enabled()<>comments_before
    then raise exception 'unexpected collateral change';end if;
  perform set_config('request.jwt.claim.sub',target::text,true);
  if fishing_private.account_active() then raise exception 'deleted account active';end if;
  if has_function_privilege('authenticated','fishing_private.manage_account(uuid,text,jsonb)','execute') or
     has_function_privilege('anon','fishing_private.can_delete_account(uuid)','execute')
    then raise exception 'unsafe grant';end if;
end $test$;
rollback;
