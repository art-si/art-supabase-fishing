-- One moderator decision. A report alone has no effect on publication.
-- The block list is private to Fishing. Store no media paths, content, user information or raw ETags.
set local lock_timeout='5s';

create table fishing_private.blocked_images (
  fingerprint bytea primary key check(octet_length(fingerprint)=32),
  request_id uuid not null,
  added_at timestamptz not null default now()
);
alter table fishing_private.blocked_images enable row level security;
revoke all on fishing_private.blocked_images from public,anon,authenticated,service_role;

-- Fishing image uploads are single-part. A missing/unsupported validator is never an approval.
-- Match on the storage server's exact object validator AND byte count, never any client-provided digest.
create function fishing_private.image_signature(object_name text) returns bytea
language sql stable set search_path='' as $$
  select sha256(convert_to(trim(both '"' from o.metadata->>'eTag')||':'||(o.metadata->>'size'),'UTF8'))
    from storage.objects o where o.bucket_id='fishing-media' and o.name=object_name
    and trim(both '"' from o.metadata->>'eTag') ~ '^[a-f0-9]{32}$'
    and o.metadata->>'size' ~ '^[1-9][0-9]*$' and o.metadata->>'mimetype' like 'image/%'
$$;

-- An update may reuse some current files and omit others. Only include the proposed set.
create function fishing_private.review_images(subject text,target uuid,proposal boolean)
returns table(asset uuid,fingerprint bytea)
language sql stable set search_path='' as $$
  select m.id,fishing_private.image_signature(m.path)
  from public.media_assets m where m.kind='image' and (
    (subject='post' and m.post_id=target) or (subject='spot' and m.spot_id=target) or
    (subject='comment' and m.comment_id=target) or (subject='discussion' and m.spot_discussion_id=target)
  ) and (case when proposal then exists(select 1 from fishing_private.content_updates u
        where u.target_type=subject and u.target_id=target and u.status='pending'
          and u.fields->'media' @> jsonb_build_array(jsonb_build_object('id',m.id)))
      else not m.is_staged end)
$$;

create function fishing_private.has_blocked_image(subject text,target uuid,proposal boolean) returns boolean
language sql stable set search_path='' as $$
  select exists (select 1 from fishing_private.review_images(subject,target,proposal) i
    join fishing_private.blocked_images b using(fingerprint))
$$;

-- Called only after authorization, author/editor exclusion and optimistic locking.
-- A text violation must never mark all attachments by implication.
create function fishing_private.confirm_images(subject text,target uuid,proposal boolean,
  choice text,selected jsonb,receipt uuid) returns void language plpgsql set search_path='' as $$
declare picked uuid[]; file record; matched integer:=0;
begin
  if selected is null or selected='[]'::jsonb then return; end if;
  if choice not in ('hidden','rejected') or jsonb_typeof(selected)<>'array' or
     jsonb_array_length(selected)>20 then raise exception 'INVALID_INPUT'; end if;
  select array_agg(v::uuid) into picked from jsonb_array_elements_text(selected) v;
  for file in select i.* from fishing_private.review_images(subject,target,proposal) i
      where i.asset=any(picked) order by i.fingerprint
  loop
    if not fishing_private.can_view_media(file.asset) then raise exception 'FORBIDDEN'; end if;
    if file.fingerprint is null then raise exception 'IMAGE_CHECK_UNAVAILABLE'; end if;
    insert into fishing_private.blocked_images(fingerprint,request_id) values(file.fingerprint,receipt)
      on conflict(fingerprint) do nothing;
    matched:=matched+1;
  end loop;
  if matched<>cardinality(picked) then raise exception 'REVIEW_CONFLICT';end if;
end $$;

-- Direct publication (including Web site-owner creation) must not publish an already blocked file.
-- Pending attachments remain available to authorized reviewers and authors, never to the public.
create function fishing_private.guard_attached_image() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.kind<>'image' or new.is_staged or not exists(select 1 from fishing_private.blocked_images)
    then return new;end if;
  if (exists(select from public.posts p where p.id=new.post_id and p.audience='public' and p.status='published')
      or exists(select from public.fishing_spots s where s.id=new.spot_id and s.audience='public' and s.status='published')
      or exists(select from public.comments c join public.posts p on c.post_id=p.id where c.id=new.comment_id
        and c.status='published' and p.audience='public' and c.deleted_at is null)
      or exists(select from fishing_private.spot_discussions d where d.id=new.spot_discussion_id and not d.review_hidden))
    and exists(select from fishing_private.blocked_images b where b.fingerprint=fishing_private.image_signature(new.path))
    then raise exception 'BLOCKED_IMAGE'; end if;
  return new;
end $$;
create trigger guard_attached_image before insert or update of post_id,spot_id,comment_id,spot_discussion_id,is_staged,path
  on public.media_assets for each row execute function fishing_private.guard_attached_image();

revoke all on function fishing_private.image_signature(text),
  fishing_private.review_images(text,uuid,boolean),
  fishing_private.has_blocked_image(text,uuid,boolean),
  fishing_private.confirm_images(text,uuid,boolean,text,jsonb,uuid),
  fishing_private.guard_attached_image() from public,anon,authenticated,service_role;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.content_reports_api(text,jsonb)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$      'can_hide',coalesce(content->>'status'='published' and report.target_type in ('post','spot','comment'),false));$old$,$new$      'can_confirm_hidden',coalesce(content->>'status'='hidden' and report.target_type in ('post','spot','comment'),false),
      'can_hide',coalesce(content->>'status'='published' and report.target_type in ('post','spot','comment'),false));$new$],
    [$old$  if decision='hide' then
    if content is null or content->>'status'<>'published' or report.target_type not in ('post','spot','comment') then raise exception 'INVALID_TRANSITION';end if;
    perform fishing_private.moderation_api('decide',jsonb_build_object('id',report.target_id,'type',report.target_type,
      'revision',target_revision,'decision','hidden','reason',v_reason,'request_id',v_request_id));$old$,$new$  if payload ? 'blocked_images' and decision<>'hide' then raise exception 'INVALID_INPUT'; end if;
  if decision='hide' then
    if content is null or content->>'status' not in ('published','hidden') or report.target_type not in ('post','spot','comment')
      then raise exception 'INVALID_TRANSITION';end if;
    if content->>'status'='published' then
      perform fishing_private.moderation_api('decide',jsonb_build_object('id',report.target_id,'type',report.target_type,
        'revision',target_revision,'decision','hidden','reason',v_reason,'request_id',v_request_id,
        'blocked_images',coalesce(payload->'blocked_images','[]'::jsonb)));
    else
      -- This report is independent of the action that previously hid the target.
      perform fishing_private.review_console_media(report.target_type,report.target_id,target_revision,false,'hidden');
      perform fishing_private.confirm_images(report.target_type,report.target_id,false,'hidden',payload->'blocked_images',v_request_id);
    end if;$new$],
    [$old$  elsif content is null or content->>'status'<>'published' then raise exception 'INVALID_TRANSITION';$old$,$new$  elsif content is null or content->>'status' not in ('published','hidden') then raise exception 'INVALID_TRANSITION';$new$],
    [$old$if decision<>'hide' then insert into fishing_private.rate_events$old$,$new$if decision<>'hide' or content->>'status'='hidden' then insert into fishing_private.rate_events$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected content_reports_api definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.review_console_media(text,uuid,integer,boolean,text)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$  select array_agg(u.asset_id) into uploads$old$,$new$  if choice='published' and fishing_private.has_blocked_image(entity_kind,target,proposal)
    then raise exception 'BLOCKED_IMAGE'; end if;
  select array_agg(u.asset_id) into uploads$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected review_console_media definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.moderation_api(text,jsonb)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$  perform fishing_private.review_console_media(kind,target,revision,false,decision);$old$,$new$  perform fishing_private.review_console_media(kind,target,revision,false,decision);
  perform fishing_private.confirm_images(kind,target,false,decision,payload->'blocked_images',review_request_id);$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected moderation_api definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.content_update_decide(jsonb)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$  perform fishing_private.review_console_media(kind,target,revision,true,decision);$old$,$new$  perform fishing_private.review_console_media(kind,target,revision,true,decision);
  perform fishing_private.confirm_images(kind,target,true,decision,payload->'blocked_images',review_request_id);$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected content_update_decide definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.console_change(jsonb,boolean)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$      perform fishing_private.review_console_media('discussion',k::uuid,old.revision,false,choice);$old$,$new$      perform fishing_private.review_console_media('discussion',k::uuid,old.revision,false,choice);
      perform fishing_private.confirm_images('discussion',k::uuid,false,choice,input->'blocked_images',rid);$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected console_change definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;

do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.classify_review_job()'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$  note:=fishing_private.manual_review_reason(snapshot);$old$,$new$  note:=fishing_private.manual_review_reason(snapshot);
  if snapshot->'has_media'='true'::jsonb and fishing_private.has_blocked_image(
      case when new.task_type='post_update' then 'post' else new.task_type end,
      new.target_id,new.task_type='post_update') then
    note:='含已确认违规的相同图片，系统已拦截，请退回修改。';
  end if;$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected classify_review_job definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;
