-- Fishing only. Public RPC is an invoker. No client grants on new tables/views.
set local lock_timeout = '4s';

create table fishing_private.site_owners (
  user_id uuid primary key references fishing_private.moderators(user_id) on delete cascade,
  added_at timestamptz not null default now()
);
create table fishing_private.posting_limits (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  until_at timestamptz not null, reason text not null check (length(reason) between 1 and 500)
);
create table fishing_private.console_actions (
  request_id uuid primary key, actor uuid not null, section text not null, target text not null,
  decision text not null, reason text not null check(length(reason) between 1 and 500),
  before_state text not null, created_at timestamptz not null default now()
);
create index console_actions_target_idx on fishing_private.console_actions(section,target,created_at desc);
alter table fishing_private.site_owners enable row level security;
alter table fishing_private.posting_limits enable row level security;
alter table fishing_private.console_actions enable row level security;
revoke all on fishing_private.site_owners, fishing_private.posting_limits, fishing_private.console_actions from public,anon,authenticated;
create policy no_direct_access on fishing_private.site_owners for all using(false) with check(false);
create policy no_direct_access on fishing_private.posting_limits for all using(false) with check(false);
create policy no_direct_access on fishing_private.console_actions for all using(false) with check(false);

-- Publication limits apply to the same entry points as the app, never to private logs,
-- author withdrawal, a moderator's decision, reading or reporting abuse.
create function fishing_private.guard_community_publication() returns trigger
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or not exists(select from fishing_private.posting_limits where user_id=u and until_at>now()) then return new; end if;
  if tg_table_name in ('posts','fishing_spots') then
    if new.author_id<>u or new.audience='private' or new.status='deleted' then return new; end if;
  elsif tg_table_name='content_updates' then
    if new.owner_id<>u or new.status<>'pending' then return new; end if;
  end if;
  raise exception '此账号暂时不能发布社区内容' using errcode='42501';
end $$;
revoke all on function fishing_private.guard_community_publication() from public,anon,authenticated;
create trigger guard_community_publication before insert or update of audience,body,title on public.posts
  for each row execute function fishing_private.guard_community_publication();
create trigger guard_community_publication before insert or update of audience,name,description on public.fishing_spots
  for each row execute function fishing_private.guard_community_publication();
create trigger guard_community_publication before insert or update on fishing_private.content_updates
  for each row execute function fishing_private.guard_community_publication();
create trigger guard_community_publication before insert on public.comments
  for each row execute function fishing_private.guard_community_publication();
create trigger guard_community_publication before insert on fishing_private.spot_discussions
  for each row execute function fishing_private.guard_community_publication();
create trigger guard_community_publication before insert on public.fishing_zone_reports
  for each row execute function fishing_private.guard_community_publication();

-- Hide a discussion without deleting the original, its media, or other people's replies.
alter table fishing_private.spot_discussions add column review_hidden boolean not null default false,
  add column review_revision integer not null default 1;
do $discussion$
declare change record; body text;
begin
  for change in select * from (values
    ('fishing_private.spot_discussion_list(text,uuid,text,integer)','and d.target=p_target','and not d.review_hidden and d.target=p_target'),
    ('fishing_private.spot_discussion_list(text,uuid,text,integer)','q.target=d.target','q.target=d.target and not q.review_hidden'),
    ('fishing_private.write_spot_discussion(text,uuid,jsonb)','d.id=parent and d.target=k','d.id=parent and d.target=k and not d.review_hidden'),
    ('fishing_private.community_spot_summary(text,uuid)','and target=p_target','and not review_hidden and target=p_target'),
    ('fishing_private.community_spot_state(text)','where target=p_target','where not review_hidden and target=p_target'),
    ('fishing_private.can_view_media(uuid)','where d.id=m.spot_discussion_id','where d.id=m.spot_discussion_id and (not d.review_hidden or fishing_private.is_moderator())'),
    ('public.fishing_claim_spot_comments(text)','where c.target=p_target','where not c.review_hidden and c.target=p_target')
  ) as x(signature,anchor,replacement) loop
    body:=pg_get_functiondef(change.signature::regprocedure);
    if position(change.anchor in body)=0 then raise exception 'Discussion contract changed %',change.signature; end if;
    execute replace(body,change.anchor,change.replacement);
  end loop;
end $discussion$;

-- Compact, private catalogue. Report titles are resolved afresh by the original detail RPC.
create view fishing_private.console_catalog(section,id,kind,title,summary,author_id,state,created_at,revision) as
select 'posts',p.id::text,p.kind,fishing_private.post_caption(p),p.body,p.author_id,p.status,p.created_at,p.review_revision
  from public.posts p where p.audience<>'private' and p.status<>'deleted'
union all
select 'spots',s.id::text,'spot',s.name,concat_ws(' · ',s.city,s.water_type,nullif(s.description,'')),s.author_id,s.status,s.created_at,s.review_revision
  from public.fishing_spots s where s.audience<>'private' and s.status<>'deleted'
union all
select 'comments',c.id::text,case when c.reply_to_id is null then 'comment' else 'reply' end,coalesce(nullif(c.body,''),'图片评论'),fishing_private.post_caption(p),c.author_id,c.status,c.created_at,c.review_revision
  from public.comments c join public.posts p on p.id=c.post_id
  where c.deleted_at is null and p.status<>'deleted' and p.audience<>'private'
union all
select 'discussions',d.id::text,case when d.reply_to_id is null then 'discussion' else 'reply' end,
  coalesce(nullif(d.body,''),'图片讨论'),coalesce(s.name,replace(substr(d.target,6),'|',' · ')),d.author_id,
  case when d.review_hidden then 'hidden' else 'published' end,d.created_at,d.review_revision
  from fishing_private.spot_discussions d left join public.fishing_spots s on s.id=fishing_private.community_spot_id(d.target)
  where fishing_private.community_target_visible(d.target)
union all
select 'updates',u.target_id::text,u.target_type,coalesce(nullif(u.fields->>'title',''),u.fields->>'name','动态修改稿'),
  coalesce(u.fields->>'body',u.fields->>'description'),u.owner_id,u.status,u.submitted_at,coalesce(p.review_revision,s.review_revision)
  from fishing_private.content_updates u left join public.posts p on p.id=u.post_id left join public.fishing_spots s on s.id=u.spot_id
  where u.status='pending' and coalesce(p.status,s.status)='published' and coalesce(p.audience,s.audience)<>'private'
union all
select 'reports',r.id::text,r.target_type,r.reason,r.resolution,null,r.status,r.created_at,r.revision from public.content_reports r
union all
select 'zones',z.id::text,'zone',z.title,z.location_label,z.author_id,z.status,z.created_at,z.revision
  from public.fishing_zone_reports z where z.status<>'withdrawn'
union all
select 'official',o.id,'official',o.title,o.issuer,null,case when o.published then 'published' else 'hidden' end,o.created_at,1
  from public.fishing_official_zones o
union all
select 'leads',jsonb_build_array(l.city,l.name)::text,'lead',l.name,l.city,null,l.catalog_status,l.verified_at,1
  from public.fishing_spot_leads l
union all
select 'users',p.id::text,'profile',p.nickname,concat_ws(' · ',p.handle,nullif(p.city,'')),p.id,
  case when o.user_id is not null then 'owner' when m.user_id is not null then 'moderator' when b.until_at>now() then 'muted' else 'member' end,
  p.created_at,1 from public.profiles p left join fishing_private.moderators m on m.user_id=p.id
  left join fishing_private.site_owners o on o.user_id=p.id left join fishing_private.posting_limits b on b.user_id=p.id
union all
select 'history','m-'||m.id,m.target_type,case when m.is_content_update then '修改稿审核' else '内容审核' end,m.reason,m.moderator_id,m.decision,m.created_at,1
  from fishing_private.moderation_actions m
union all
select 'history','r-'||a.id,'report','社区举报',a.reason,a.moderator_id,a.decision,a.created_at,1 from fishing_private.content_report_actions a
union all
select 'history','z-'||a.request_id,'zone','禁钓提醒',a.payload->>'reason',a.actor_id,a.payload->>'decision',a.created_at,1
  from fishing_private.zone_actions a where a.action='decide'
union all
select 'history','a-'||a.request_id,a.section,case a.section when 'users' then '钓友权限' when 'settings' then '评论设置'
  when 'leads' then '钓位线索' when 'official' then '官方禁钓区' else '钓位讨论' end,a.reason,a.actor,a.decision,a.created_at,1
  from fishing_private.console_actions a
union all
select 'settings','comments','settings','社区评论总开关','同时控制动态评论、钓位讨论、回复及其展示。',null,
  case when c.enabled then 'enabled' else 'disabled' end,coalesce((select max(created_at) from fishing_private.console_actions where section='settings'),now()),1
  from fishing_private.comment_settings c;
revoke all on fishing_private.console_catalog from public,anon,authenticated;

-- Optimistic tokens for privileged actions. A change followed by a reversal invalidates old tabs too.
create function fishing_private.console_token(s text,k text,state text,rev integer) returns text
language sql stable security invoker set search_path='' as $$
  select concat_ws(':',state,rev,(select a.request_id from fishing_private.console_actions a
    where a.section=s and a.target=k order by a.created_at desc limit 1))
$$;
revoke all on function fishing_private.console_token(text,text,text,integer) from public,anon,authenticated;

create function fishing_private.console_change(input jsonb,owner_access boolean) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  uid uuid:=auth.uid(); s text:=input->>'section'; k text:=input->>'id'; choice text:=input->>'decision';
  note text:=btrim(input->>'reason'); rid uuid:=(input->>'request_id')::uuid;
  old fishing_private.console_catalog; receipt fishing_private.console_actions;
begin
  if s is null or s not in ('discussions','users','settings','leads','official') or
    k is null or length(k)>320 or rid is null or choice is null or note is null or length(note) not between 1 and 500
    then raise exception 'INVALID_INPUT'; end if;
  if s<>'discussions' and not owner_access then raise exception 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended('console:'||s||':'||k,0));
  select * into receipt from fishing_private.console_actions where request_id=rid;
  if found then
    if receipt.actor<>uid or receipt.section<>s or receipt.target<>k or receipt.decision<>choice or receipt.reason<>note
      then raise exception 'REVIEW_CONFLICT'; end if;
    return jsonb_build_object('ok',true);
  end if;
  case s
    when 'users' then perform 1 from public.profiles where id=k::uuid for update;
    when 'settings' then perform 1 from fishing_private.comment_settings for update;
    when 'leads' then perform 1 from public.fishing_spot_leads where city=(k::jsonb->>0) and name=(k::jsonb->>1) for update;
    when 'official' then perform 1 from public.fishing_official_zones where id=k for update;
    when 'discussions' then perform 1 from fishing_private.spot_discussions where id=k::uuid for update;
  end case;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into old from fishing_private.console_catalog c where c.section=s and c.id=k;
  if not found or fishing_private.console_token(s,k,old.state,old.revision) is distinct from input->>'token'
    then raise exception 'REVIEW_CONFLICT'; end if;
  if old.author_id=uid or old.state='owner' then raise exception 'SELF_REVIEW'; end if;
  if s='users' then
    if choice='grant' and old.state='member' then
      insert into fishing_private.moderators(user_id) values(k::uuid);
    elsif choice='revoke' and old.state='moderator' then
      delete from fishing_private.moderators where user_id=k::uuid;
    elsif choice in ('mute1','mute7','mute30') and old.state='member' then
      insert into fishing_private.posting_limits(user_id,until_at,reason) values(k::uuid,
        now()+case choice when 'mute1' then interval '1 day' when 'mute7' then interval '7 days' else interval '30 days' end,note)
        on conflict(user_id) do update set until_at=excluded.until_at,reason=excluded.reason;
    elsif choice='unmute' and old.state='muted' then
      delete from fishing_private.posting_limits where user_id=k::uuid;
    else raise exception 'INVALID_TRANSITION'; end if;
  elsif s='settings' and ((choice='enable' and old.state='disabled') or (choice='disable' and old.state='enabled')) then
    update fishing_private.comment_settings set enabled=choice='enable' where singleton;
  elsif s='leads' and ((choice='withdraw' and old.state in ('published','review')) or (choice='recheck' and old.state='withdrawn')) then
    update public.fishing_spot_leads set catalog_status=case when choice='withdraw' then 'withdrawn' else 'review' end
      where city=(k::jsonb->>0) and name=(k::jsonb->>1);
  elsif s in ('official','discussions') and
        ((choice='hidden' and old.state='published') or (choice='published' and old.state='hidden')) then
    if s='discussions' then
      update fishing_private.spot_discussions set review_hidden=choice='hidden',review_revision=review_revision+1 where id=k::uuid;
    else
      update public.fishing_official_zones set published=choice='published' where id=k
        and (choice='hidden' or valid_until is null or valid_until>=current_date);
      if not found then raise exception 'ZONE_EXPIRED'; end if;
    end if;
  else raise exception 'INVALID_TRANSITION'; end if;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(rid,uid,s,k,choice,note,old.state);
  return jsonb_build_object('ok',true);
end $$;
revoke all on function fishing_private.console_change(jsonb,boolean) from public,anon,authenticated;

create function fishing_private.console_api(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); owner_access boolean; s text:=payload->>'section'; k text:=payload->>'id';
  states text:=nullif(payload->>'state',''); category text:=nullif(payload->>'kind','');
  term text:=lower(btrim(coalesce(payload->>'keyword','')));
  pg integer; lim integer; output jsonb; item fishing_private.console_catalog;
  pages text[]:=array['posts','comments','spots','reports','updates','discussions','zones','official','leads','history'];
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  perform 1 from fishing_private.moderators where user_id=uid for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  owner_access:=exists(select from fishing_private.site_owners where user_id=uid);
  if owner_access then pages:=pages||array['users','settings']; end if;
  if action='session' then
    return jsonb_build_object('profile',fishing_private.profile_json(uid),'owner',owner_access,'pages',pages,
      'comments',public.fishing_comments_enabled());
  elsif action='overview' then
    return jsonb_build_object('comments',public.fishing_comments_enabled(),
      'stats',(select jsonb_object_agg(x.section,jsonb_build_object('total',x.cnt,'waiting',x.waiting,'today',x.today))
        from (select c.section,count(*) cnt,count(*) filter(where c.state='pending') waiting,
          count(*) filter(where c.created_at>=date_trunc('day',now(),'Asia/Shanghai')) today
          from fishing_private.console_catalog c where c.section=any(pages) and c.section not in ('settings','history')
          group by c.section) x));
  end if;
  if s is null or not s=any(pages) then raise exception 'FORBIDDEN'; end if;
  if action='change' then return fishing_private.console_change(payload,owner_access); end if;
  if action='list' then
    pg:=greatest(1,least(1000000,coalesce((payload->>'current')::int,1)));
    lim:=greatest(1,least(100,coalesce((payload->>'size')::int,20)));
    if length(term)>100 then raise exception 'INVALID_INPUT'; end if;
    with filtered as materialized (
      select c.id,c.kind,left(c.title,200) title,left(c.summary,160) summary,c.state,c.created_at,c.revision,
        p.nickname author,p.handle,coalesce(c.author_id=uid,false) own
      from fishing_private.console_catalog c left join public.profiles p on p.id=c.author_id
      where c.section=s and (states is null or states=c.state) and (category is null or category=c.kind)
      and (s<>'history' or owner_access or c.kind not in ('users','settings'))
      and (term='' or strpos(lower(concat_ws(' ',c.title,c.summary,p.nickname,p.handle)),term)>0 or
        (s='users' and owner_access and exists(select from auth.users u where u.id=c.author_id and
          (lower(u.email)=term or u.phone=regexp_replace(term,'^\+','') or u.phone='86'||term))))
    ), page as (
      select * from filtered order by created_at desc nulls last,id desc limit lim offset (pg-1)*lim
    )
    select jsonb_build_object('total',(select count(*) from filtered),'current',pg,'size',lim,
      'records',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc nulls last,t.id desc) from page t),'[]'::jsonb)) into output;
    return output;
  end if;
  if action is distinct from 'item' or k is null then raise exception 'INVALID_INPUT'; end if;
  select * into item from fishing_private.console_catalog c where c.section=s and c.id=k;
  if not found or (s='history' and not owner_access and item.kind in ('users','settings')) then raise exception 'NOT_FOUND'; end if;
  if s='reports' then return fishing_private.content_reports_api('item',jsonb_build_object('id',k)); end if;
  if s in ('posts','spots','comments') then return fishing_private.review_item(
    case s when 'posts' then 'post' when 'spots' then 'spot' else 'comment' end,k::uuid); end if;
  if s='updates' then return fishing_private.content_update_review(item.kind,k::uuid); end if;

  output:=jsonb_build_object('id',k,'type',item.kind,'title',item.title,'body',item.summary,
    'status',item.state,'revision',item.revision,'created_at',item.created_at,'media','[]'::jsonb,
    'author',fishing_private.profile_json(item.author_id),'token',fishing_private.console_token(s,k,item.state,item.revision));
  if s='discussions' then
    output:=output||jsonb_build_object('media',coalesce((select jsonb_agg(fishing_private.asset_json(m) order by m.sort_order,m.id)
      from public.media_assets m where m.spot_discussion_id=k::uuid and public.fishing_comments_enabled()),'[]'::jsonb));
  elsif s='zones' then
    select output||jsonb_build_object('body',z.description,'source',z.source_url,'details',jsonb_build_object(
      '地点',z.location_label,'观察日期',z.observed_on,'有效期至',z.expires_on,'半径（米）',z.radius_m,
      '最近处理说明',(select a.payload->>'reason' from fishing_private.zone_actions a where a.zone_id=z.id and a.action='decide' order by a.created_at desc limit 1)))
      into output from public.fishing_zone_reports z where z.id=k::uuid;
  elsif s='official' then
    select output||jsonb_build_object('body',o.description,'source',o.source_url,'details',jsonb_build_object(
      '发布单位',o.issuer,'地点',o.location_label,'有效期自',o.valid_from,'有效期至',o.valid_until,
      '最近核验',o.checked_on,'范围说明',o.boundary_note))
      into output from public.fishing_official_zones o where o.id=k;
  elsif s='leads' then
    select output||jsonb_build_object('source',l.card->'source'->>'url','details',jsonb_build_object(
      '城市',l.city,'核验时间',l.verified_at,'有效期至',l.valid_until,'来源',l.card->'source'->>'title'))
      into output from public.fishing_spot_leads l where l.city=(k::jsonb->>0) and l.name=(k::jsonb->>1);
  elsif s='users' then
    select output||jsonb_build_object('body',p.bio,'details',jsonb_build_object(
      '钓友号',p.handle,'城市',p.city,'常用钓法',p.method,'限制发言至',b.until_at,'限制原因',b.reason,
      '社区动态',(select count(*) from public.posts x where x.author_id=p.id and x.status<>'deleted' and x.audience<>'private'),
      '共享钓位',(select count(*) from public.fishing_spots x where x.author_id=p.id and x.status<>'deleted' and x.audience<>'private')))
      into output from public.profiles p left join fishing_private.posting_limits b on b.user_id=p.id and b.until_at>now() where p.id=k::uuid;
  elsif s='history' then
    select output||jsonb_build_object('details',jsonb_build_object('此前状态',a.before_state,
      '操作对象',case when a.section='users' then (select concat_ws(' · ',p.nickname,p.handle) from public.profiles p where p.id::text=a.target)
       when a.section='settings' then '社区评论' else (select left(c.title,100) from fishing_private.console_catalog c where c.id=a.target and c.section=a.section) end))
      into output from fishing_private.console_actions a where 'a-'||a.request_id=k;
    if not found then return jsonb_build_object('title',item.title,'type',item.kind,'body',item.summary,'created_at',item.created_at,
      'author',fishing_private.profile_json(item.author_id),'id',k,'status',item.state,'media','[]'::jsonb); end if;
  end if;
  if s in ('zones','official') then
    output:=output||jsonb_build_object('details',(output->'details')||(
      select jsonb_build_object('反馈可钓',count(*) filter(where v.vote='can_fish'),'反馈禁钓',count(*) filter(where v.vote='cannot_fish'))
      from fishing_private.zone_feedback_rounds r join fishing_private.zone_feedback_votes v using(source,target_id,version)
      where r.target_id=k and r.source=case when s='zones' then 'community' else 'official' end));
  end if;
  return output;
end $$;
revoke all on function fishing_private.console_api(text,jsonb) from public,anon,authenticated;
grant execute on function fishing_private.console_api(text,jsonb) to authenticated;

create function public.fishing_admin(action text,payload jsonb default '{}'::jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select fishing_private.console_api(action,payload)
$$;
revoke all on function public.fishing_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.fishing_admin(text,jsonb) to authenticated;
