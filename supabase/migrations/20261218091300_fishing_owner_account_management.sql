-- Only Fishing. Reuse the existing owner gate, transaction locks, moderation
-- receipts and mobile data lifecycle. No Auth privileges go to the browser.
set local lock_timeout = '5s';

-- Revoking refresh tokens alone does not retire an already issued access token.
-- After a suspension, only a new, live Auth session may access Fishing data.
create function fishing_private.account_active() returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is null or exists (
    select from auth.users u
    where u.id=auth.uid() and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and (not exists (
        select from fishing_private.console_actions a
        where a.section='users' and a.target=u.id::text and a.decision='disable_account'
      ) or exists (
        select from auth.sessions s
        where s.id=nullif(auth.jwt()->>'session_id','')::uuid and s.user_id=u.id
      ))
  )
$$;
revoke all on function fishing_private.account_active() from public,anon,authenticated;
grant execute on function fishing_private.account_active() to authenticated;

-- Keep every existing policy. Restrictive policies only narrow authenticated
-- reads; guest map and community browsing continue to use the same contracts.
do $policies$
declare rel text;
begin
  foreach rel in array array['profiles','posts','comments','blocks','follows','content_reports',
    'media_assets','post_bookmarks','post_likes','fishing_spots','spot_locations','spot_bookmarks',
    'fishing_spot_leads','trips','water_reports'] loop
    execute format('create policy fishing_active_account on public.%I as restrictive for select to authenticated
      using ((select fishing_private.account_active()))',rel);
  end loop;
end $policies$;
create policy fishing_active_account on storage.objects as restrictive for select to authenticated
  using (bucket_id<>'fishing-media' or (select fishing_private.account_active()));

-- The definer RPCs bypass RLS. Guard just their named entry points without
-- duplicating mobile SQL or replacing its grants, signatures or validation.
do $entrypoints$
declare signature text; body text; updated text;
begin
  foreach signature in array array[
    'read_api(text,jsonb)','write_api(text,jsonb)','moderation_api(text,jsonb)',
    'content_reports_api(text,jsonb)','notifications_api(text,jsonb)','password_configured()',
    'reserve_map_request()','map_spots(jsonb)','spot_community(text,jsonb)',
    'zone_feedback_api(text,jsonb)','zones_read(text,jsonb)','zones_write(text,jsonb)'
  ] loop
    body:=pg_get_functiondef(('fishing_private.'||signature)::regprocedure);
    updated:=regexp_replace(body,'\mbegin\M',$guard$begin
  if not fishing_private.account_active() then raise exception 'ACCOUNT_DISABLED'; end if;$guard$,'i');
    if updated=body then raise exception 'Missing entry point %',signature; end if;
    execute updated;
  end loop;
end $entrypoints$;

-- Keep role and posting limits when the account is suspended.
do $catalog$
declare body text; anchor text:=$case$WHEN m.user_id IS NOT NULL THEN 'moderator'::text$case$;
begin
  body:=pg_get_viewdef('fishing_private.console_catalog'::regclass,true);
  if position(anchor in body)=0 then raise exception 'Missing users catalogue'; end if;
  body:=replace(body,anchor,
    $case$WHEN exists(select from auth.users u where u.id=p.id and u.banned_until>now()) THEN 'suspended'::text
            $case$||anchor);
  execute 'create or replace view fishing_private.console_catalog as '||replace(body,'钓友权限','钓友管理');
end $catalog$;

-- A profile can change in the mobile app without a console receipt.
create or replace function fishing_private.console_token(s text, k text, state text, rev integer)
returns text language sql stable set search_path='' as $$
  select concat_ws(':',state,rev,
    (select a.request_id from fishing_private.console_actions a
     where a.section=s and a.target=k order by a.created_at desc,a.request_id desc limit 1),
    case when s='users' then (
      select md5(jsonb_build_array(p.handle,p.nickname,p.city,p.method,p.bio,u.banned_until,
        m.user_id,b.until_at)::text)
      from public.profiles p join auth.users u on u.id=p.id
      left join fishing_private.moderators m on m.user_id=p.id
      left join fishing_private.posting_limits b on b.user_id=p.id where p.id=k::uuid
    ) end)
$$;

-- The registered media rows already enqueue file cleanup on deletion. Reject
-- any account that still owns Storage objects directly.
create function fishing_private.can_delete_account(target uuid) returns boolean
language sql stable set search_path='' as $$
  select not exists(select from storage.objects where owner_id=target::text or owner=target)
$$;
revoke all on function fishing_private.can_delete_account(uuid) from public,anon,authenticated;

create function fishing_private.manage_account(target uuid, prior text, input jsonb)
returns void language plpgsql set search_path='' as $$
declare
  choice text:=input->>'decision';
  p jsonb:=input->'profile';
begin
  if not exists(select from fishing_private.site_owners where user_id=auth.uid()) then
    raise exception 'FORBIDDEN';
  end if;
  if target=auth.uid() or exists(select from fishing_private.site_owners where user_id=target) then
    raise exception 'SELF_REVIEW';
  end if;
  if choice='edit_profile' then
    if jsonb_typeof(p) is distinct from 'object' or
       exists (select from unnest(array['nickname','city','bio','method']) f
               where jsonb_typeof(p->f) is distinct from 'string') or
       length(btrim(p->>'nickname')) not between 1 and 30 or length(p->>'bio')>200 or
       length(p->>'city')>40 or length(p->>'method')>40 then
      raise exception 'INVALID_INPUT';
    end if;
    update public.profiles set nickname=btrim(p->>'nickname'),city=btrim(p->>'city'),
      method=btrim(p->>'method'),bio=btrim(p->>'bio') where id=target;
  elsif choice='disable_account' and prior<>'suspended' then
    update auth.users set banned_until='9999-12-31 00:00:00+00',updated_at=now() where id=target;
    delete from auth.refresh_tokens where user_id=target::text and session_id is null;
    delete from auth.sessions where user_id=target;
  elsif choice='enable_account' and prior='suspended' then
    update auth.users set banned_until=null,updated_at=now() where id=target;
  elsif choice='delete_account' then
    if not exists(select from public.profiles where id=target and handle=input->>'confirmation') then
      raise exception 'HANDLE_MISMATCH';
    end if;
    if not fishing_private.can_delete_account(target) then raise exception 'DELETE_BLOCKED'; end if;
    delete from auth.refresh_tokens where user_id=target::text and session_id is null;
    delete from auth.users where id=target;
    if not found then raise exception 'NOT_FOUND'; end if;
  else
    raise exception 'INVALID_TRANSITION';
  end if;
end $$;
revoke all on function fishing_private.manage_account(uuid,text,jsonb) from public,anon,authenticated;

-- Extend just the users branch. Fail the migration if the shared contract drifts.
do $console$
declare body text; change record;
begin
  for change in select * from (values
    ('console_change(jsonb,boolean)', $find$when 'users' then perform 1 from public.profiles where id=k::uuid for update;$find$,
      $new$when 'users' then
        perform 1 from auth.users where id=k::uuid for update;
        perform 1 from public.profiles where id=k::uuid for update;$new$),
    ('console_change(jsonb,boolean)', $find$if choice='grant' and old.state='member' then$find$,
      $new$if choice in ('edit_profile','disable_account','enable_account','delete_account') then
      perform fishing_private.manage_account(k::uuid,old.state,input);
    elsif choice='grant' and old.state='member' then$new$),
    ('console_api(text,jsonb)', 'owner_access:=exists(',
      $new$if not fishing_private.account_active() then raise exception 'ACCOUNT_DISABLED'; end if;
  owner_access:=exists($new$),
    ('console_api(text,jsonb)', 'p.nickname author,p.handle,coalesce(c.author_id=uid,false) own',
      $new$p.nickname author,p.handle,coalesce(c.author_id=uid,false) own,
        case when s='users' then p.city end city, case when s='users' then p.method end method,
        case when s='users' then case when c.state='owner' then 'owner'
          when m.user_id is not null then 'moderator' else 'member' end end role,
        b.user_id is not null muted$new$),
    ('console_api(text,jsonb)', 'where c.section=s and (states is null or states=c.state)',
      $new$left join fishing_private.moderators m on s='users' and m.user_id=p.id
      left join fishing_private.posting_limits b on s='users' and b.user_id=p.id and b.until_at>now()
      where c.section=s and (states is null or states=c.state or (s='users' and (
        (states='active' and c.state<>'suspended') or (states='muted' and b.user_id is not null)
        or (states='member' and m.user_id is null)
        or (states='moderator' and m.user_id is not null and c.state<>'owner'))))$new$),
    ('console_api(text,jsonb)', $find$'body',p.bio,'details'$find$,
      $new$'body',p.bio,'can_delete',fishing_private.can_delete_account(p.id),'details'$new$),
    ('console_api(text,jsonb)', $find$then (select concat_ws(' · ',p.nickname,p.handle) from public.profiles p where p.id::text=a.target)$find$,
      $new$then coalesce((select concat_ws(' · ',p.nickname,p.handle) from public.profiles p where p.id::text=a.target),'已删除账号')$new$)
  ) as x(signature,anchor,replacement) loop
    body:=pg_get_functiondef(('fishing_private.'||change.signature)::regprocedure);
    if position(change.anchor in body)=0 then raise exception 'Console contract changed %',change.signature; end if;
    execute replace(body,change.anchor,change.replacement);
  end loop;
end $console$;
