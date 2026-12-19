-- Shared content only. Rollout is explicit, with no write to comment_settings, no
-- automatic review of existing data, and no client-accessible settings or queue.
set local lock_timeout = '5s';

create table fishing_private.review_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into fishing_private.review_settings default values;
alter table fishing_private.review_settings enable row level security;
revoke all on fishing_private.review_settings from public, anon, authenticated, service_role;

create table fishing_private.review_jobs (
  id uuid primary key default gen_random_uuid(),
  task_type text not null check (task_type in ('post','post_update','comment','discussion')),
  target_id uuid not null,
  revision integer not null,
  submitted_at timestamptz not null,
  state text not null default 'queued' check (state in ('queued','leased','manual','applying','stale','published')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  lease uuid,
  available_at timestamptz not null default clock_timestamp(),
  fingerprint bytea,
  reason text,
  finished_at timestamptz,
  unique (task_type, target_id, revision, submitted_at)
);
create index review_jobs_ready on fishing_private.review_jobs(available_at,id)
  where state in ('queued','leased');
alter table fishing_private.review_jobs enable row level security;
revoke all on fishing_private.review_jobs from public, anon, authenticated, service_role;

alter table public.comments drop constraint comments_status_check,
  add constraint comments_status_check check (status in ('pending','published','rejected','hidden')) not valid;
alter table public.comments validate constraint comments_status_check;
-- Preserve review_hidden as the single visibility predicate used by existing
-- mobile lists, quotes, votes, storage authorization and analysis routines.
alter table fishing_private.spot_discussions add column publication_state text
  check (publication_state is null or (publication_state in ('pending','rejected') and review_hidden));

create function fishing_private.review_enabled() returns boolean
language sql stable set search_path='' as $$
  select coalesce((select enabled from fishing_private.review_settings where singleton),false)
$$;
revoke all on function fishing_private.review_enabled() from public, anon, authenticated, service_role;

create function fishing_private.has_pending_review_jobs() returns boolean
language sql stable set search_path='' as $$
  select fishing_private.review_enabled() and exists(
    select from fishing_private.review_jobs where state in ('queued','leased') and available_at<=now()
  )
$$;
revoke all on function fishing_private.has_pending_review_jobs() from public, anon, authenticated, service_role;

create function fishing_private.gate_shared_publication() returns trigger
language plpgsql set search_path='' as $$
begin
  if not fishing_private.review_enabled() then return new; end if;
  if tg_table_name='posts' then
    -- The author edits a pending/private post in place. An already public
    -- version is retained until the independent content_update is approved.
    if new.audience='public' and new.status='published'
      and (tg_op='INSERT' or new.author_id=auth.uid()) then
      new.status:='pending';
    end if;
  elsif tg_table_name='comments' then
    -- can_view_post also admits authors on their own drafts/private posts.
    -- Only a released, shared parent has a safe moderation and inbox path.
    -- Existing retries and deletes do not reach this INSERT check.
    if tg_op='INSERT' and not exists(select from public.posts p where p.id=new.post_id
        and p.status='published' and p.audience='public') then raise exception 'NOT_FOUND'; end if;
    if new.deleted_at is null and new.status='published' then new.status:='pending'; end if;
  else
    if tg_op='INSERT' or not new.review_hidden then
      new.review_hidden:=true;
      new.publication_state:='pending';
    end if;
    if tg_op='UPDATE' then new.review_revision:=old.review_revision+1; end if;
  end if;
  return new;
end $$;
revoke all on function fishing_private.gate_shared_publication() from public, anon, authenticated, service_role;

create trigger gate_shared_publication before insert or update of title,body on public.posts
  for each row execute function fishing_private.gate_shared_publication();
create trigger gate_shared_publication before insert or update of body on public.comments
  for each row execute function fishing_private.gate_shared_publication();
create trigger gate_shared_publication before insert or update of body on fishing_private.spot_discussions
  for each row execute function fishing_private.gate_shared_publication();
-- The existing INSERT trigger skips pending comments. Notify only on release.
create trigger fishing_comment_released after update of status on public.comments
  for each row when (old.status='pending' and new.status='published' and new.deleted_at is null)
  execute function fishing_private.capture_notification();

-- Persist only the domain version. The worker re-reads text and attachment IDs
-- after commit, so no private text, URLs or AI transcripts are kept in the queue.
create function fishing_private.queue_shared_publication() returns trigger
language plpgsql set search_path='' as $$
declare task text; submitted timestamptz:=new.created_at;
begin
  if not fishing_private.review_enabled() then return null; end if;
  if tg_table_name='posts' then
    if new.audience<>'public' then return null; end if;
    if new.status='pending' then task:='post';
    elsif new.status='published' then
      select u.submitted_at into submitted from fishing_private.content_updates u
        where u.target_type='post' and u.target_id=new.id and u.owner_id=new.author_id
          and u.status='pending' and u.fields->>'audience'='public';
      -- install_content_update clears its proposal just after updating
      -- posts. Do not queue that now-approved proposal a second time.
      if found and not exists(select from fishing_private.review_jobs j
          where j.task_type='post_update' and j.target_id=new.id and j.submitted_at=submitted)
        then task:='post_update'; end if;
    end if;
  elsif tg_table_name='comments' then
    if new.deleted_at is null and new.status='pending' and exists(
      select from public.posts p where p.id=new.post_id and p.audience='public' and p.status='published'
    ) then task:='comment'; end if;
  elsif new.publication_state='pending' then task:='discussion';
  end if;
  if task is not null then
    insert into fishing_private.review_jobs(task_type,target_id,revision,submitted_at)
      values(task,new.id,new.review_revision,submitted) on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function fishing_private.queue_shared_publication() from public, anon, authenticated, service_role;
create trigger queue_shared_publication after insert or update on public.posts
  for each row execute function fishing_private.queue_shared_publication();
create trigger queue_shared_publication after insert or update on public.comments
  for each row execute function fishing_private.queue_shared_publication();
create trigger queue_shared_publication after insert or update on fishing_private.spot_discussions
  for each row execute function fishing_private.queue_shared_publication();

-- This is the only exception to the installer's signed-in user requirement.
-- 'applying' is transaction-local to finish, after a lease and exact version
-- have been checked. Neither clients nor service_role can set a job state.
create function fishing_private.applying_post_update(target uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(
    select from fishing_private.review_jobs j
      join public.posts p on p.id=j.target_id and p.review_revision=j.revision
      join fishing_private.content_updates u on u.target_type='post' and u.target_id=p.id
        and u.owner_id=p.author_id and u.submitted_at=j.submitted_at
    where j.task_type='post_update' and j.target_id=target and j.state='applying'
      and p.audience='public' and p.status='published' and u.status='pending' and u.fields->>'audience'='public'
  )
$$;
revoke all on function fishing_private.applying_post_update(uuid) from public, anon, authenticated, service_role;

-- Never send media paths, author identity, location columns, linked resources
-- or serialized application payloads to the worker. NULL means obsolete.
create function fishing_private.review_snapshot(j fishing_private.review_jobs) returns jsonb
language plpgsql stable set search_path='' as $$
declare body_text text; has_media boolean;
begin
  case j.task_type
    when 'post' then
      select concat_ws(E'\n',p.title,p.body,p.topic,p.species,p.method,p.bait,p.additives),
        exists(select from public.media_assets m where m.post_id=p.id and not m.is_staged)
      into body_text,has_media from public.posts p
      where p.id=j.target_id and p.review_revision=j.revision and p.created_at=j.submitted_at
        and p.status='pending' and p.audience='public';
    when 'post_update' then
      select concat_ws(E'\n',u.fields->>'title',u.fields->>'body',u.fields->>'topic',
          u.fields->>'species',u.fields->>'method',u.fields->>'bait',u.fields->>'additives'),
        (u.fields->'media') is distinct from '[]'::jsonb
      into body_text,has_media from fishing_private.content_updates u
        join public.posts p on p.id=u.target_id and u.owner_id=p.author_id
      where u.target_type='post' and u.target_id=j.target_id and u.submitted_at=j.submitted_at
        and u.status='pending' and u.fields->>'audience'='public'
        and p.status='published' and p.audience='public' and p.review_revision=j.revision;
    when 'comment' then
      select c.body,exists(select from public.media_assets m where m.comment_id=c.id)
      into body_text,has_media from public.comments c join public.posts p on p.id=c.post_id
      where c.id=j.target_id and c.review_revision=j.revision and c.created_at=j.submitted_at
        and c.deleted_at is null and c.status='pending' and p.status='published' and p.audience='public'
        and exists(select from fishing_private.comment_settings s
          where s.singleton and s.enabled and (s.rules->'posts'->>'enabled')::boolean);
    when 'discussion' then
      select d.body,exists(select from public.media_assets m where m.spot_discussion_id=d.id)
      into body_text,has_media from fishing_private.spot_discussions d
      where d.id=j.target_id and d.review_revision=j.revision and d.created_at=j.submitted_at
        and d.publication_state='pending' and d.review_hidden and fishing_private.community_target_visible(d.target)
        and exists(select from fishing_private.comment_settings s
          where s.singleton and s.enabled and (s.rules->'spots'->>'enabled')::boolean);
  end case;
  if not found then return null; end if;
  return jsonb_build_object('text',btrim(coalesce(body_text,''),E' \r\n\t'),'has_media',has_media);
end $$;
revoke all on function fishing_private.review_snapshot(fishing_private.review_jobs) from public, anon, authenticated, service_role;

create function fishing_private.manual_review_reason(snapshot jsonb) returns text
language sql immutable set search_path='' as $$
  select case when (snapshot->>'has_media')::boolean then '包含图片或视频，请人工审核'
              when snapshot->>'text'='' then '内容需要人工确认' end
$$;
revoke all on function fishing_private.manual_review_reason(jsonb) from public, anon, authenticated, service_role;

-- save_post and comment both bind media *after* inserting the domain row.
-- Classify at the end of that same transaction, then re-check at claim and finish.
create function fishing_private.classify_review_job() returns trigger
language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; note text;
begin
  snapshot:=fishing_private.review_snapshot(new);
  note:=fishing_private.manual_review_reason(snapshot);
  if snapshot is null or note is not null then
    update fishing_private.review_jobs set state=case when snapshot is null then 'stale' else 'manual' end,
      reason=note,finished_at=clock_timestamp() where id=new.id and state='queued';
  end if;
  return null;
end $$;
revoke all on function fishing_private.classify_review_job() from public, anon, authenticated, service_role;
create constraint trigger classify_review_job after insert on fishing_private.review_jobs
  deferrable initially deferred for each row execute function fishing_private.classify_review_job();

create function fishing_private.claim_review_job() returns jsonb
language plpgsql set search_path='' as $$
declare j fishing_private.review_jobs; snapshot jsonb; note text;
begin
  -- One live lease per request. Limit cleanup so stale records cannot turn a
  -- worker call into an unbounded scan. Never wait for another worker's row.
  for j in select * from fishing_private.review_jobs
      where state in ('queued','leased') and available_at<=clock_timestamp()
      order by available_at,id limit 16 for update skip locked
  loop
    snapshot:=fishing_private.review_snapshot(j);
    note:=fishing_private.manual_review_reason(snapshot);
    if j.attempts>=3 then note:='自动审核暂不可用，请人工复核'; end if;
    if snapshot is null or note is not null then
      update fishing_private.review_jobs set state=case when snapshot is null then 'stale' else 'manual' end,
        reason=note,lease=null,finished_at=clock_timestamp() where id=j.id;
      continue;
    end if;
    j.lease:=gen_random_uuid();
    update fishing_private.review_jobs set state='leased',lease=j.lease,attempts=j.attempts+1,
      available_at=clock_timestamp()+interval '180 seconds',
      fingerprint=sha256(convert_to(snapshot::text,'UTF8')) where id=j.id;
    return jsonb_build_object('jobs',jsonb_build_array(jsonb_build_object(
      'jobId',j.id,'lease',j.lease,'type',j.task_type,'revision',j.revision,
      'text',snapshot->>'text','media','[]'::jsonb)));
  end loop;
  return '{"jobs":[]}'::jsonb;
end $$;
revoke all on function fishing_private.claim_review_job() from public, anon, authenticated, service_role;

create function fishing_private.finish_review_job(payload jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  j fishing_private.review_jobs;
  verdict text:=payload->>'decision';
  note text:=btrim(payload->>'reason');
  snapshot jsonb; fields jsonb; choice text;
  obsolete constant jsonb:='{"ok":true,"status":"stale"}'::jsonb;
begin
  if verdict is null or verdict not in ('published','manual') or note is null or
    length(note) not between 1 and 500 or (verdict='published' and note<>'文本审核通过')
    then raise exception 'INVALID_INPUT'; end if;
  if verdict='manual' and note not in ('包含图片或视频，请人工审核','内容可能违规，请人工复核',
      '自动审核暂不可用，请人工复核','内容需要人工确认') then note:='内容需要人工确认'; end if;

  select * into j from fishing_private.review_jobs
    where id=(payload->>'jobId')::uuid and lease=(payload->>'lease')::uuid for update;
  if not found or j.state='stale' then return obsolete; end if;
  if j.state in ('manual','published') then
    return jsonb_build_object('ok',true,'status',j.state);
  end if;
  if j.state<>'leased' or j.available_at<=clock_timestamp() then return obsolete; end if;

  -- Same lock order as the author and moderator RPCs. Manual review can happen
  -- at any point while the worker is outside this short transaction.
  case j.task_type
    when 'post','post_update' then
      perform 1 from public.posts where id=j.target_id for update;
      if j.task_type='post_update' then
        select u.fields into fields from fishing_private.content_updates u
          where u.target_type='post' and u.target_id=j.target_id for update;
      end if;
      perform 1 from public.media_assets where post_id=j.target_id order by id for update;
    when 'comment' then
      perform 1 from public.posts where id=(select post_id from public.comments where id=j.target_id) for update;
      perform 1 from public.comments where id=j.target_id for update;
      perform 1 from public.media_assets where comment_id=j.target_id order by id for update;
    when 'discussion' then
      perform 1 from public.fishing_spots where id=(select fishing_private.community_spot_id(d.target)
        from fishing_private.spot_discussions d where d.id=j.target_id) for share;
      perform 1 from fishing_private.spot_discussions where id=j.target_id for update;
      perform 1 from public.media_assets where spot_discussion_id=j.target_id order by id for update;
  end case;
  if j.task_type in ('comment','discussion') then
    perform 1 from fishing_private.comment_settings where singleton for share;
  end if;
  snapshot:=fishing_private.review_snapshot(j);
  if j.available_at<=clock_timestamp() then return obsolete; end if;
  if snapshot is null then
    choice:='stale'; note:=null;
  elsif fishing_private.manual_review_reason(snapshot) is not null
    or sha256(convert_to(snapshot::text,'UTF8')) is distinct from j.fingerprint then
    choice:='manual'; note:=coalesce(fishing_private.manual_review_reason(snapshot),'内容需要人工确认');
  else
    choice:=verdict;
  end if;
  if choice='published' then
    case j.task_type
      when 'post' then update public.posts set status='published' where id=j.target_id;
      when 'post_update' then
        update fishing_private.review_jobs set state='applying' where id=j.id;
        perform fishing_private.install_content_update('post',j.target_id,fields);
      when 'comment' then update public.comments set status='published' where id=j.target_id;
      when 'discussion' then
        update fishing_private.spot_discussions set review_hidden=false,publication_state=null,
          review_revision=review_revision+1 where id=j.target_id;
    end case;
  end if;
  update fishing_private.review_jobs set state=choice,reason=note,finished_at=clock_timestamp() where id=j.id;
  return jsonb_build_object('ok',true,'status',choice);
end $$;
revoke all on function fishing_private.finish_review_job(jsonb) from public, anon, authenticated, service_role;

create function fishing_private.review_jobs_api(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null then raise exception 'FORBIDDEN'; end if;
  perform 1 from fishing_private.review_settings where singleton and enabled for share;
  if action='claim' then
    if not found then return '{"jobs":[]}'::jsonb; end if;
    return fishing_private.claim_review_job();
  elsif action='finish' then
    if not found then return '{"ok":true,"status":"stale"}'::jsonb; end if;
    return fishing_private.finish_review_job(payload);
  end if;
  raise exception 'INVALID_INPUT';
end $$;
create function public.fishing_review_jobs(action text,payload jsonb default '{}'::jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select fishing_private.review_jobs_api(action,payload)
$$;
revoke all on function public.fishing_review_jobs(text,jsonb), fishing_private.review_jobs_api(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.fishing_review_jobs(text,jsonb), fishing_private.review_jobs_api(text,jsonb)
  to service_role;

-- Only after console_api has authorized the item. Never attach a reason from
-- another version or expose worker metadata to public content/read endpoints.
create function fishing_private.review_detail(item fishing_private.console_catalog) returns jsonb
language sql stable set search_path='' as $$
  select coalesce((
    select jsonb_build_object('review_reason',j.reason) from fishing_private.review_jobs j
    where item.state='pending' and j.target_id=item.id::uuid and j.revision=item.revision
      and j.submitted_at=item.created_at and j.state='manual'
      and j.task_type=case item.section when 'posts' then 'post' when 'comments' then 'comment'
        when 'discussions' then 'discussion' when 'updates' then
          case when item.kind='post' then 'post_update' end end
  ),'{}'::jsonb)
$$;
revoke all on function fishing_private.review_detail(fishing_private.console_catalog) from public, anon, authenticated, service_role;

-- Narrow, checked changes to the existing write and moderation RPCs. Stop the
-- migration if a mobile release has changed an anchor; never install half a gate.
do $migration$
declare
  original text; patched text; fn regprocedure; condition text;
begin
  original:=pg_get_viewdef('fishing_private.console_catalog'::regclass,true);
  patched:=regexp_replace(original,
    $re$CASE\s+WHEN d\.review_hidden THEN 'hidden'::text\s+ELSE 'published'::text\s+END AS state$re$,
    $new$coalesce(d.publication_state,case when d.review_hidden then 'hidden'::text else 'published'::text end) as state$new$,'i');
  if patched=original then raise exception 'Publication review: console_catalog changed'; end if;
  execute 'create or replace view fishing_private.console_catalog as '||patched;

  -- The public fishing_comment_access RPC already forwards this payload.
  -- Clients learn whether a successful write is awaiting moderation without
  -- gaining permission to read the private settings or change comment access.
  original:=pg_get_functiondef('fishing_private.comment_access(text)'::regprocedure);
  patched:=replace(original,
    $old$jsonb_build_object('enabled',live,'read',live and see,$old$,
    $new$jsonb_build_object('review',fishing_private.review_enabled(),'enabled',live,'read',live and see,$new$);
  if patched=original then raise exception 'Publication review: comment access changed'; end if;
  execute patched;

  original:=pg_get_functiondef('fishing_private.handle_content_update(text,jsonb)'::regprocedure);
  patched:=replace(original,
    $old$if kind in ('post','spot') and command='update_content' then$old$,
    $new$if command='update_content' and (kind='spot' or current_status<>'published' or scope<>'public'
      or coalesce(payload->>'audience','private')<>'public' or not fishing_private.review_enabled()) then$new$);
  if patched=original or strpos(patched,'fishing_private.content_update_media(target,fields->''media'',true)')=0 then
    raise exception 'Publication review: author staging changed'; end if;
  execute patched;

  -- The existing installer and attachment validation remain the only way to
  -- promote a proposal. Approval cannot grant access to spots or private data.
  for fn,condition in values
    ('fishing_private.install_content_update(text,uuid,jsonb)'::regprocedure, $guard$kind='post'$guard$),
    ('fishing_private.content_update_media(uuid,jsonb,boolean)'::regprocedure, 'not staging')
  loop
    original:=pg_get_functiondef(fn);
    patched:=replace(original,
      $old$if owner is null or auth.uid() is null then raise exception 'NOT_FOUND';end if;$old$,
      'if owner is null or (auth.uid() is null and (('||condition||') and fishing_private.applying_post_update(target)) is not true)
        then raise exception ''NOT_FOUND'';end if;');
    if patched=original then raise exception 'Publication review: installer changed %',fn; end if;
    execute patched;
  end loop;

  original:=pg_get_functiondef('fishing_private.manage_content(text,jsonb)'::regprocedure);
  patched:=replace(original,
    $old$update public.posts set title=submitted->>'title',body=submitted->>'body' where id=target_id_value;$old$,
    $new$if fishing_private.review_enabled() and exists(select from fishing_private.content_updates
            where target_type='post' and target_id=target_id_value and status='pending') then
          raise exception 'REVIEW_CONFLICT';
        end if;
        update public.posts set title=submitted->>'title',body=submitted->>'body',
          status=case when status='published' and audience='public' and fishing_private.review_enabled()
            then 'pending' else status end where id=target_id_value;$new$);
  if patched=original then raise exception 'Publication review: web edit changed'; end if;
  execute patched;

  original:=pg_get_functiondef('fishing_private.console_change(jsonb,boolean)'::regprocedure);
  patched:=replace(original,
    $old$((choice='hidden' and old.state='published') or (choice='published' and old.state='hidden')) then
    if s='discussions' then
      update fishing_private.spot_discussions set review_hidden=choice='hidden',review_revision=review_revision+1 where id=k::uuid;$old$,
    $new$((choice='hidden' and old.state='published') or (choice='published' and old.state='hidden')
        or (s='discussions' and old.state='pending' and choice in ('published','rejected'))
        or (s='discussions' and old.state='rejected' and choice='published')) then
    if s='discussions' then
      update fishing_private.spot_discussions set review_hidden=choice<>'published',
        publication_state=case when choice='rejected' then 'rejected' end,
        review_revision=review_revision+1 where id=k::uuid;$new$);
  if patched=original then raise exception 'Publication review: discussion moderation changed'; end if;
  execute patched;

  original:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  patched:=replace(original,
    $old$else 'comment' end,k::uuid); end if;$old$,
    $new$else 'comment' end,k::uuid)||fishing_private.review_detail(item); end if;$new$);
  patched:=replace(patched,
    $old$return fishing_private.content_update_review(item.kind,k::uuid);$old$,
    $new$return fishing_private.content_update_review(item.kind,k::uuid)||fishing_private.review_detail(item);$new$);
  patched:=replace(patched,
    $old$from public.media_assets m where m.spot_discussion_id=k::uuid and public.fishing_comments_enabled()),'[]'::jsonb));$old$,
    $new$from public.media_assets m where m.spot_discussion_id=k::uuid and public.fishing_comments_enabled()),'[]'::jsonb))
      ||fishing_private.review_detail(item);$new$);
  if array_length(string_to_array(patched,'fishing_private.review_detail(item)'),1)<>4 then
    raise exception 'Publication review: admin detail changed'; end if;
  execute patched;
end $migration$;
