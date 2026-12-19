-- Apply after fishing_catalog_people. Extend Fishing's owner-only
-- content_form/edit_content transaction using the signer's visibility checks.
-- No import of old drafts, Storage moves, public-bucket grants or content rewrites.
set local lock_timeout='4s';

-- Only fresh, never-bound uploads from a current owner are candidates. Once
-- attached by the admin editor the logical asset belongs to the original author,
-- while the immutable object path stays under the uploader for Storage cleanup.
create table fishing_private.console_media_uploads (
  asset_id uuid primary key,
  uploader uuid not null,
  target_kind text check(target_kind in ('post','spot','comment','discussion')),
  target_id uuid,
  approved boolean not null default false,
  check ((target_id is null)=(target_kind is null))
);
create index console_media_pending on fishing_private.console_media_uploads(target_kind,target_id)
  where target_id is not null and not approved;

-- Supplement the original console_actions receipt (actor/reason/action) with
-- exact ordered attachment changes. Do not store media URLs or hidden locations.
create table fishing_private.console_content_media_edits (
  request_id uuid primary key,
  editor uuid not null,
  target_kind text not null,
  target_id uuid not null,
  proposal boolean not null,
  revision integer not null,
  before_ids uuid[] not null,
  after_ids uuid[] not null,
  fingerprint bytea not null
);
create index console_media_revision on fishing_private.console_content_media_edits
  (target_kind,target_id,proposal,revision);
alter table fishing_private.console_media_uploads enable row level security;
alter table fishing_private.console_content_media_edits enable row level security;
revoke all on fishing_private.console_media_uploads,fishing_private.console_content_media_edits
  from public,anon,authenticated,service_role;

create function fishing_private.track_console_upload() returns trigger
language plpgsql security definer set search_path='' as $$
declare mapping fishing_private.console_media_uploads;
begin
  if tg_op='INSERT' then
    if not new.is_staged and new.size>0
      and num_nonnulls(new.post_id,new.spot_id,new.comment_id,new.spot_discussion_id,
        new.trip_id,new.report_id,new.avatar_profile_id)=0
      and new.path=new.owner_id::text||'/'||new.id::text||(case new.kind when 'image' then '.jpg' else '.mp4' end)
      and exists(select from fishing_private.site_owners where user_id=new.owner_id)
    then
      insert into fishing_private.console_media_uploads(asset_id,uploader) values(new.id,new.owner_id);
    end if;
  else
    select * into mapping from fishing_private.console_media_uploads where asset_id=new.id;
    if not found then return new; end if;
    if mapping.target_id is null then
      -- A regular author workflow claimed this file. It can never be used as
      -- a fresh admin upload even if later detached from its first parent.
      delete from fishing_private.console_media_uploads where asset_id=new.id;
    elsif num_nonnulls(new.post_id,new.spot_id,new.comment_id,new.spot_discussion_id,
        new.trip_id,new.report_id,new.avatar_profile_id)>0
      and mapping.target_id is distinct from (case mapping.target_kind when 'post' then new.post_id
        when 'spot' then new.spot_id when 'comment' then new.comment_id else new.spot_discussion_id end)
      then raise exception 'FORBIDDEN';
    end if;
  end if;
  return new;
end $$;
revoke all on function fishing_private.track_console_upload() from public,anon,authenticated,service_role;
create trigger track_console_upload after insert or update of post_id,spot_id,comment_id,
  spot_discussion_id,trip_id,report_id,avatar_profile_id on public.media_assets
  for each row execute function fishing_private.track_console_upload();

-- No FK to media_assets: the original uploader must remain available to this
-- AFTER DELETE trigger. The existing deletion worker validates owner/id.ext.
create or replace function fishing_private.enqueue_deleted_media() returns trigger
language plpgsql security definer set search_path='' as $$
declare valid boolean; storage_owner uuid;
begin
  delete from fishing_private.console_media_uploads where asset_id=old.id returning uploader into storage_owner;
  storage_owner:=coalesce(storage_owner,old.owner_id);
  valid:=fishing_private.valid_cleanup_path(storage_owner,old.id,old.path);
  perform pg_advisory_xact_lock(hashtextextended(old.path,68009));
  insert into fishing_private.media_deletions(id,path_hash,owner_id,path,state,failure_code)
  values(old.id,sha256(convert_to(old.path,'UTF8')),storage_owner,old.path,
    case when valid then 'pending' else 'failed' end,case when valid then null else 'PATH_INVALID' end)
  on conflict(path_hash) do nothing;
  return old;
end $$;

create function fishing_private.console_media_form(kind text,target uuid,proposal jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare
  photos jsonb; capacity integer:=case when kind in ('post','spot') then 9 else 6 end;
  area text; author uuid; access_flags jsonb; allowed boolean; thread jsonb;
begin
  if kind='post' then
    if proposal is null then
      select jsonb_agg(fishing_private.asset_json(m) order by m.sort_order,m.created_at,m.id)
        into photos from public.media_assets m where m.post_id=target and not m.is_staged;
    else photos:=fishing_private.content_update_photos(target,proposal); end if;
  elsif kind='spot' then
    photos:=fishing_private.spot_photos(target,proposal->'media');
  elsif kind in ('comment','discussion') then
    if kind='comment' then
      area:='comments';
      select c.author_id into author from public.comments c where c.id=target and c.deleted_at is null;
    else
      area:='discussions';
      select d.author_id into author from fishing_private.spot_discussions d where d.id=console_media_form.target;
    end if;
    -- An empty thread must not be used to bypass read restrictions when adding
    -- its first attachment. The closed-site exception is identical to signing.
    if public.fishing_comments_enabled() then
      access_flags:=fishing_private.comment_access(case when kind='comment' then 'posts' else 'spots' end);
      allowed:=(access_flags->>'enabled')::boolean and (author=auth.uid() or (access_flags->>'read')::boolean)
        and (kind='comment' or not fishing_private.is_blocked(author,auth.uid()));
    else
      allowed:=fishing_private.console_thread_visible(area,author,null);
    end if;
    if allowed and author is not null then thread:=fishing_private.console_thread_payload(area,target); end if;
    if thread->'media_unavailable' is distinct from 'false'::jsonb then
      -- A partial selection is unsafe: a save could delete files the editor
      -- never saw. Preserve the previous text-only contract for such accounts.
      return '{"media":[],"mediaLimit":0,"allowVideo":false,"media_unavailable":true}'::jsonb;
    end if;
    photos:=thread->'media';
  else raise exception 'INVALID_INPUT'; end if;
  if proposal ? 'media' and (jsonb_typeof(proposal->'media') is distinct from 'array'
      or jsonb_array_length(proposal->'media')<>jsonb_array_length(coalesce(photos,'[]'::jsonb)))
    then raise exception 'REVIEW_CONFLICT'; end if;
  return jsonb_build_object('media',coalesce(photos,'[]'::jsonb),'mediaLimit',capacity,
    'allowVideo',kind in ('post','comment'));
end $$;
revoke all on function fishing_private.console_media_form(text,uuid,jsonb) from public,anon,authenticated,service_role;

create function fishing_private.apply_console_media(
  entity_kind text,target uuid,author uuid,staging boolean,revision_value integer,form jsonb,command jsonb
) returns boolean language plpgsql set search_path='' as $$
declare
  actor uuid:=auth.uid();
  selected jsonb:=command->'media';
  ids uuid[]; prior_ids uuid[]; fresh uuid[];
  capacity integer:=(form->>'mediaLimit')::integer;
  changed boolean;
begin
  select array(select (v->>'id')::uuid from jsonb_array_elements(form->'media') with ordinality t(v,n) order by n)
    into prior_ids;
  if selected is null then ids:=prior_ids;
  else
    if capacity=0 then raise exception 'FORBIDDEN'; end if;
    if jsonb_typeof(selected) is distinct from 'array' or jsonb_array_length(selected)>capacity
      then raise exception 'INVALID_INPUT'; end if;
    if exists(select from jsonb_array_elements(selected) v where jsonb_typeof(v) is distinct from 'object'
      or v-'id'<>'{}'::jsonb or coalesce(v->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
      then raise exception 'INVALID_INPUT'; end if;
    select array(select (v->>'id')::uuid from jsonb_array_elements(selected) with ordinality t(v,n) order by n)
      into ids;
    if cardinality(ids)<>(select count(distinct id) from unnest(ids) id) then raise exception 'INVALID_INPUT'; end if;
  end if;
  changed:=ids<>prior_ids;
  if entity_kind<>'spot' and cardinality(ids)=0
    and btrim(coalesce(command#>>'{fields,body}',''),E' \n\t\r　')='' then raise exception 'COMPOSITION_EMPTY'; end if;

  if changed then
    if not staging and entity_kind in ('post','spot') and exists(select from fishing_private.content_updates
      where target_id=target and target_type=entity_kind and status='pending') then raise exception 'REVIEW_CONFLICT'; end if;
    perform m.id from public.media_assets m where m.id=any(ids||prior_ids) order by m.id for update;
    if cardinality(prior_ids)<>(select count(*) from public.media_assets m where m.id=any(prior_ids)
      and m.owner_id=author and (staging or not m.is_staged)
      and target=case entity_kind when 'post' then m.post_id when 'spot' then m.spot_id
        when 'comment' then m.comment_id when 'discussion' then m.spot_discussion_id end)
      then raise exception 'REVIEW_CONFLICT'; end if;
    fresh:=array(select id from unnest(ids) id where not id=any(prior_ids));
    if cardinality(fresh)<>(select count(*) from public.media_assets m
      join fishing_private.console_media_uploads u on u.asset_id=m.id
      where m.id=any(fresh) and u.target_id is null and u.uploader=actor and m.owner_id=actor
        and not m.is_staged and num_nonnulls(m.post_id,m.spot_id,m.comment_id,m.spot_discussion_id,
          m.trip_id,m.report_id,m.avatar_profile_id)=0) then raise exception 'FORBIDDEN'; end if;
    if entity_kind in ('spot','discussion') and exists(select from public.media_assets m where m.id=any(ids) and m.kind<>'image')
      then raise exception 'INVALID_INPUT'; end if;

    -- A proposal can omit a live photo without removing it from the public version.
    delete from public.media_assets m where m.id=any(prior_ids) and not m.id=any(ids)
      and (not staging or m.is_staged);
    update fishing_private.console_media_uploads set target_kind=entity_kind,target_id=target where asset_id=any(fresh);
    update public.media_assets m set owner_id=author,
      post_id=case when entity_kind='post' then target end,spot_id=case when entity_kind='spot' then target end,
      comment_id=case when entity_kind='comment' then target end,spot_discussion_id=case when entity_kind='discussion' then target end,
      is_staged=staging and (m.is_staged or m.id=any(fresh)),
      sort_order=case when staging and not m.is_staged and not m.id=any(fresh) then m.sort_order else (t.n-1)::integer end
      from unnest(ids) with ordinality t(id,n) where m.id=t.id;
  end if;
  insert into fishing_private.console_content_media_edits
    (request_id,editor,target_kind,target_id,proposal,revision,before_ids,after_ids,fingerprint)
    values((command->>'request_id')::uuid,actor,entity_kind,target,staging,revision_value+1,prior_ids,ids,
      sha256(convert_to(command::text,'UTF8')));
  return changed;
end $$;
revoke all on function fishing_private.apply_console_media(text,uuid,uuid,boolean,integer,jsonb,jsonb)
  from public,anon,authenticated,service_role;

-- The original author is still checked by each moderation RPC. Also reject
-- the editor of this version, or the uploader of an unreviewed retained asset.
create function fishing_private.review_console_media(entity_kind text,target uuid,version_value integer,
    proposal boolean,choice text) returns void language plpgsql set search_path='' as $$
declare uploads uuid[];
begin
  if exists(select from fishing_private.console_content_media_edits e where e.target_kind=entity_kind
      and e.target_id=target and e.proposal=review_console_media.proposal and e.revision=version_value
      and e.editor=auth.uid() and (e.after_ids<>e.before_ids or cardinality(e.after_ids)>0)) then
    raise exception 'SELF_REVIEW';
  end if;
  select array_agg(u.asset_id) into uploads from fishing_private.console_media_uploads u
    join public.media_assets m on m.id=u.asset_id
    where u.target_kind=entity_kind and u.target_id=target and not u.approved
      and target=case entity_kind when 'post' then m.post_id when 'spot' then m.spot_id
        when 'comment' then m.comment_id when 'discussion' then m.spot_discussion_id end
      and (case when proposal then exists(select from fishing_private.content_updates p
        where p.target_type=entity_kind and p.target_id=target and p.status='pending'
          and p.fields->'media' @> jsonb_build_array(jsonb_build_object('id',m.id)))
        else not m.is_staged end);
  if uploads is null then return; end if;
  if exists(select from fishing_private.console_media_uploads
      where asset_id=any(uploads) and uploader=auth.uid()) then raise exception 'SELF_REVIEW'; end if;
  if entity_kind in ('comment','discussion') then
    if (fishing_private.console_api('session','{}'::jsonb)->'pages'
      ? (case when entity_kind='comment' then 'comments' else 'discussions' end)) is not true
      or fishing_private.console_media_form(entity_kind,target,null)->'media_unavailable'='true'::jsonb
      then raise exception 'FORBIDDEN'; end if;
  end if;
  if choice='published' then
    update fishing_private.console_media_uploads set approved=true where asset_id=any(uploads);
  end if;
end $$;
revoke all on function fishing_private.review_console_media(text,uuid,integer,boolean,text)
  from public,anon,authenticated,service_role;

-- The mobile spot edit flow normally publishes immediately. Withdrawing and
-- re-sharing a parent must not publish a pending administrator upload.
create function fishing_private.guard_console_upload_release() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists(select from fishing_private.console_media_uploads u join public.media_assets m on m.id=u.asset_id
    where u.target_kind=tg_argv[0] and u.target_id=new.id and not u.approved and not m.is_staged
      and (m.post_id=new.id or m.spot_id=new.id)) then new.status:='pending'; end if;
  return new;
end $$;
revoke all on function fishing_private.guard_console_upload_release() from public,anon,authenticated,service_role;
create trigger guard_console_upload_release before update of audience,status on public.posts
  for each row when (new.audience='public' and new.status='published')
  execute function fishing_private.guard_console_upload_release('post');
create trigger guard_console_upload_release before update of audience,status on public.fishing_spots
  for each row when (new.audience='public' and new.status='published')
  execute function fishing_private.guard_console_upload_release('spot');

-- Patch the live contracts narrowly and fail closed if the source changed.
-- All ownership, field validation, token, reason and audit checks remain in the
-- original RPC. Parent locks are acquired before any attachment mutation.
do $patch$
declare src text; old_part text; replacement text;
begin
  src:=pg_get_functiondef('fishing_private.manage_content(text,jsonb)'::regprocedure);
  for old_part,replacement in values
    ($old$object_kind text; prior fishing_private.console_actions; topic_key text;$old$,
     $new$object_kind text; prior fishing_private.console_actions; topic_key text;
  media_kind text; media_form jsonb:='{}'::jsonb; media_changed boolean:=false;$new$),
    ($old$if prior.actor=uid and prior.section=s and prior.target=k and prior.decision=op and prior.reason=note
        then return jsonb_build_object('ok',true);end if;$old$,
     $new$if prior.actor=uid and prior.section=s and prior.target=k and prior.decision=op and prior.reason=note then
        if exists(select from fishing_private.console_content_media_edits e where e.request_id=rid) then
          if not exists(select from fishing_private.console_content_media_edits e where e.request_id=rid
              and e.fingerprint=sha256(convert_to(input::text,'UTF8'))) then raise exception 'REVIEW_CONFLICT'; end if;
        elsif input ? 'media' then raise exception 'REVIEW_CONFLICT'; end if;
        return jsonb_build_object('ok',true,'status',
          (select c.state from fishing_private.console_catalog c where c.section=s and c.id=k));
      end if;$new$),
    ($old$if op='content_form' then
    return jsonb_build_object('id',k,'section',s,'token',stamp,'fields',fields,'status',item.state,'kind',item.kind);$old$,
     $new$media_kind:=case s when 'posts' then 'post' when 'spots' then 'spot' when 'comments' then 'comment'
    when 'discussions' then 'discussion' when 'updates' then item.kind end;
  if input ? 'media' and (media_kind is null or op<>'edit_content') then raise exception 'INVALID_INPUT'; end if;
  if media_kind is not null then
    media_form:=fishing_private.console_media_form(media_kind,target_id_value,
      case when s='updates' then original->'fields' end);
    stamp:=md5(stamp||(media_form->'media')::text);
  end if;
  if op='content_form' then
    return jsonb_build_object('id',k,'section',s,'token',stamp,'fields',fields,'status',item.state,'kind',item.kind)
      ||media_form;$new$),
    ($old$when 'body' then case when s in ('comments','discussions') then 1 else 0 end$old$,
     $new$when 'body' then 0$new$),
    ($old$if submitted=fields then raise exception 'NO_CHANGES'; end if;$old$,
     $new$if media_kind is not null then
      media_changed:=fishing_private.apply_console_media(media_kind,target_id_value,item.author_id,s='updates',
        item.revision,media_form,input);
      if s='updates' and media_changed then submitted:=submitted||jsonb_build_object('media',input->'media'); end if;
    end if;
    if submitted=fields and not media_changed then raise exception 'NO_CHANGES'; end if;$new$),
    ($old$status=case when status='published' and audience='public' and fishing_private.review_enabled()$old$,
     $new$status=case when status='published' and audience='public' and (media_changed or fishing_private.review_enabled())$new$),
    ($old$fishing_status=submitted->>'fishing_status' where id=target_id_value;$old$,
     $new$fishing_status=submitted->>'fishing_status',
          status=case when media_changed and status='published' then 'pending' else status end where id=target_id_value;$new$),
    ($old$when 'comments' then update public.comments set body=submitted->>'body' where id=target_id_value;$old$,
     $new$when 'comments' then update public.comments set body=submitted->>'body',
        status=case when media_changed and status='published' then 'pending' else status end where id=target_id_value;$new$),
    ($old$when 'discussions' then update fishing_private.spot_discussions set body=submitted->>'body',review_revision=review_revision+1 where id=target_id_value;$old$,
     $new$when 'discussions' then update fishing_private.spot_discussions set body=submitted->>'body',
        publication_state=case when media_changed and not review_hidden then 'pending' else publication_state end,
        review_hidden=review_hidden or media_changed,review_revision=review_revision+1 where id=target_id_value;$new$),
    ($old$insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)$old$,
     $new$if op='edit_content' and media_kind in ('comment','discussion')
      and jsonb_array_length(coalesce(input->'media',media_form->'media'))>0 then
    -- Closed comment channels must not dispatch AI or open mobile access.
    update fishing_private.review_jobs set state='manual',reason='包含图片或视频，请人工审核',
      finished_at=clock_timestamp() where task_type=media_kind and target_id=target_id_value
        and revision=item.revision+1 and state='queued';
  end if;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)$new$),
    ($old$values(rid,uid,s,k,op,note,item.state);
  return jsonb_build_object('ok',true);$old$,
     $new$values(rid,uid,s,k,op,note,item.state);
  if op='edit_content' and media_kind is not null then
    return jsonb_build_object('ok',true,'status',
      (select c.state from fishing_private.console_catalog c where c.section=s and c.id=k));
  end if;
  return jsonb_build_object('ok',true);$new$)
  loop
    if strpos(src,old_part)=0 then raise exception 'Content form contract changed: %',left(old_part,50); end if;
    src:=replace(src,old_part,replacement);
  end loop;
  execute src;
  for src,old_part,replacement in values
    (pg_get_functiondef('fishing_private.moderation_api(text,jsonb)'::regprocedure),
     $old$if kind='post' then update public.posts set status=decision where id=target;$old$,
     $new$perform fishing_private.review_console_media(kind,target,revision,false,decision);
  if kind='post' then update public.posts set status=decision where id=target;$new$),
    (pg_get_functiondef('fishing_private.content_update_decide(jsonb)'::regprocedure),
     $old$if decision='published' then perform fishing_private.install_content_update(kind,target,proposal.fields);$old$,
     $new$perform fishing_private.review_console_media(kind,target,revision,true,decision);
  if decision='published' then perform fishing_private.install_content_update(kind,target,proposal.fields);$new$),
    (pg_get_functiondef('fishing_private.console_change(jsonb,boolean)'::regprocedure),
     $old$update fishing_private.spot_discussions set review_hidden=choice<>'published',$old$,
     $new$perform fishing_private.review_console_media('discussion',k::uuid,old.revision,false,choice);
      update fishing_private.spot_discussions set review_hidden=choice<>'published',$new$)
  loop
    if strpos(src,old_part)=0 then raise exception 'Review contract changed: %',left(old_part,50); end if;
    execute replace(src,old_part,replacement);
  end loop;
end $patch$;
