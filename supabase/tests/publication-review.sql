-- Run as database owner against an empty review queue. All users, files and
-- publications below are synthetic. Never enable site comments for this test.
begin isolation level repeatable read;
do $test$
declare
  author uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid(); private_id uuid:=gen_random_uuid(); media_post uuid:=gen_random_uuid();
  picture uuid:=gen_random_uuid(); clip uuid:=gen_random_uuid(); temp_id uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); spot uuid:=gen_random_uuid();
  visitor uuid:=gen_random_uuid(); comment_pic uuid:=gen_random_uuid(); discussion_pic uuid:=gen_random_uuid();
  draft jsonb; response jsonb; job jsonb; previous jsonb; request jsonb; snapshot jsonb;
  approve constant jsonb:='{"decision":"published","reason":"文本审核通过"}'::jsonb;
  today date:=(now() at time zone 'Asia/Shanghai')::date;
begin
  if exists(select from fishing_private.review_jobs where state in ('leased','queued','applying')) then
    raise exception 'Run this test only with an idle review queue';
  end if;
  if has_function_privilege('anon','public.fishing_review_jobs(text,jsonb)','execute')
    or has_function_privilege('authenticated','public.fishing_review_jobs(text,jsonb)','execute')
    or has_function_privilege('authenticated','fishing_private.review_jobs_api(text,jsonb)','execute')
    or not has_function_privilege('service_role','public.fishing_review_jobs(text,jsonb)','execute')
    or has_table_privilege('service_role','fishing_private.review_jobs','update')
    or has_table_privilege('authenticated','fishing_private.review_settings','update')
    then raise exception 'Review queue permission error'; end if;

  insert into auth.users(id,phone,phone_confirmed_at)
    select uid,'test-'||uid::text,now() from unnest(array[author,reviewer,viewer,visitor]) uid;
  insert into fishing_private.moderators(user_id) values(author),(reviewer);
  insert into public.media_assets(id,owner_id,path,kind,size,width,height)
    select f,author,author::text||'/'||f::text||suffix,k,300,200,300
      from (values (picture,'image','.jpg'),(clip,'video','.mp4')) files(f,k,suffix);

  perform set_config('request.jwt.claim.sub',author::text,true);
  draft:=jsonb_build_object('id',p,'title','回滚测试','body','仅这段文字需要审核','kind','experience',
    'audience','public','occurred_on',today,'occurred_at',null,'location_label','不得向模型发送的地点',
    'location_longitude',120.14,'location_latitude',30.24,'media','[]'::jsonb);
  update fishing_private.review_settings set enabled=false;
  if public.fishing_comment_access('posts')->>'review' is distinct from 'false' then
    raise exception 'Existing comment access did not report the disabled review switch'; end if;
  response:=public.fishing_write('save_post',draft||jsonb_build_object('id',temp_id));
  if response->>'status' is distinct from 'published' then raise exception 'Disabled rollout changed old RPC'; end if;
  update fishing_private.review_settings set enabled=true;
  if public.fishing_comment_access('spots')->>'review' is distinct from 'true' then
    raise exception 'Discussion access did not report the enabled review switch'; end if;
  response:=public.fishing_write('save_post',draft||jsonb_build_object('id',private_id,'audience','private'));
  if response->>'status' is distinct from 'published'
    or exists(select from fishing_private.review_jobs where target_id in (temp_id,private_id))
    then raise exception 'Private or pre-rollout content queued'; end if;
  response:=public.fishing_write('save_post',draft);
  if response->>'status' is distinct from 'pending' then raise exception 'Shared post was not gated'; end if;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if fishing_private.can_view_post(p) or fishing_private.post_json(p) is not null then
    raise exception 'Pending post visible'; end if;

  perform set_config('request.jwt.claim.sub','',true);
  job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
  response:=public.fishing_review_jobs('claim');
  if job->>'type' is distinct from 'post' or job->'media' is distinct from '[]'::jsonb
    or job->>'text' not like '%仅这段文字需要审核%' or job::text like '%不得向模型发送%'
    or job::text like '%120.14%' or job::text like '%'||author::text||'%'
    or response->'jobs' is distinct from '[]'::jsonb then
    raise exception 'Worker data or lease error'; end if;
  previous:=job;
  update fishing_private.review_jobs set available_at=clock_timestamp()-interval '1 second' where id=(job->>'jobId')::uuid;
  job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
  response:=public.fishing_review_jobs('finish',previous||approve);
  if job->>'lease' is not distinct from previous->>'lease'
    or response->>'status' is distinct from 'stale'
    then raise exception 'Old lease accepted'; end if;
  response:=public.fishing_review_jobs('finish',job||approve);
  previous:=public.fishing_review_jobs('finish',job||approve);
  if response->>'status' is distinct from 'published' or previous is distinct from response
    or not exists(select from public.posts where id=p and status='published' and review_revision=2)
    then raise exception 'Automated release not idempotent: % / %, revision %',response,previous,
      (select review_revision from public.posts where id=p); end if;

  -- Staged text and media edits never overwrite the public version before approval.
  perform set_config('request.jwt.claim.sub',author::text,true);
  request:=draft||jsonb_build_object('type','post','body','修改稿','revision',2,'request_id',gen_random_uuid());
  perform public.fishing_write('update_content',request);
  if not exists(select from public.posts where id=p and body='仅这段文字需要审核' and status='published')
    then raise exception 'Edit replaced the public version'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
  response:=public.fishing_review_jobs('finish',job||approve);
  if job->>'type' is distinct from 'post_update' or job->>'text' not like '%修改稿%'
    or response->>'status' is distinct from 'published'
    or not exists(select from public.posts where id=p and body='修改稿' and status='published')
    then raise exception 'Reviewed edit not installed'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  request:=request||jsonb_build_object('body','带图修改稿','revision',4,'request_id',gen_random_uuid(),
    'media',jsonb_build_array(jsonb_build_object('id',picture)));
  perform public.fishing_write('update_content',request);
  response:=public.fishing_write('save_post',draft||jsonb_build_object('id',media_post,
    'media',jsonb_build_array(jsonb_build_object('id',clip))));
  set constraints fishing_private.classify_review_job immediate;
  set constraints fishing_private.classify_review_job deferred;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if fishing_private.can_view_media(picture) or fishing_private.can_view_media(clip)
    or fishing_private.can_view_post(media_post)
    or fishing_private.post_json(p)->>'body' is distinct from '修改稿'
    or fishing_private.post_json(p)->'media' is distinct from '[]'::jsonb
    or (select count(*) from fishing_private.review_jobs where target_id in (p,media_post)
      and state='manual' and reason='包含图片或视频，请人工审核')<>2
    then raise exception 'Staged photo or video not isolated'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  response:=public.fishing_review_jobs('claim');
  if response->'jobs' is distinct from '[]'::jsonb then
    raise exception 'Media sent for automated review'; end if;

  request:=jsonb_build_object('type','post','id',p,'request_id',gen_random_uuid(),
    'revision',5,'decision','published','reason','人工核对修改稿');
  perform set_config('request.jwt.claim.sub',author::text,true);
  begin
    perform public.fishing_moderation('proposal_decide',request);
    raise exception 'Self review accepted';
  exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  select public.fishing_moderation('proposal_item',request)||fishing_private.review_detail(t)
    into snapshot from fishing_private.console_catalog t where t.section='updates' and t.id=p::text;
  if snapshot->>'review_reason' is distinct from '包含图片或视频，请人工审核'
    or snapshot#>>'{media,0,id}' is distinct from picture::text or not fishing_private.can_view_media(picture)
    then raise exception 'Manual review details or media missing'; end if;
  perform public.fishing_moderation('proposal_decide',request);
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if not fishing_private.can_view_media(picture) or fishing_private.post_json(p)->>'body' is distinct from '带图修改稿'
    then raise exception 'Manual release failed'; end if;

  -- A manual rejection takes precedence even when the text worker holds a lease.
  perform set_config('request.jwt.claim.sub',author::text,true);
  temp_id:=gen_random_uuid();
  perform public.fishing_write('save_post',draft||jsonb_build_object('id',temp_id));
  perform set_config('request.jwt.claim.sub','',true);
  job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform public.fishing_moderation('decide',jsonb_build_object('type','post','id',temp_id,
    'request_id',gen_random_uuid(),'revision',1,'decision','rejected','reason','人工拒绝'));
  perform set_config('request.jwt.claim.sub','',true);
  response:=public.fishing_review_jobs('finish',job||approve);
  if response->>'status' is distinct from 'stale'
    or not exists(select from public.posts where id=temp_id and status='rejected') then
    raise exception 'Late approval replaced a manual rejection'; end if;

  -- Do not retry a timed-out worker forever. Its last token is no longer valid.
  perform set_config('request.jwt.claim.sub',author::text,true);
  temp_id:=gen_random_uuid();
  perform public.fishing_write('save_post',draft||jsonb_build_object('id',temp_id));
  perform set_config('request.jwt.claim.sub','',true);
  for attempt in 1..3 loop
    job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
    update fishing_private.review_jobs set available_at=clock_timestamp()-interval '1 second'
      where id=(job->>'jobId')::uuid and target_id=temp_id and attempts=attempt;
    if not found then raise exception 'Lease retry lost'; end if;
  end loop;
  perform public.fishing_review_jobs('claim');
  response:=public.fishing_review_jobs('finish',job||approve);
  if response->>'status' is distinct from 'stale'
    or not exists(select from fishing_private.review_jobs where target_id=temp_id and state='manual')
    or not exists(select from public.posts where id=temp_id and status='pending')
    then raise exception 'Timeout did not preserve pending content'; end if;

  -- Keep the existing per-scope comment switches. Exercise full write and
  -- delayed notification paths only on installations where already enabled.
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if (fishing_private.comment_access('posts')->>'write')::boolean then
    perform set_config('request.jwt.claim.sub',author::text,true);
    begin
      perform public.fishing_write('comment',jsonb_build_object('id',gen_random_uuid(),'post_id',private_id,'body','私密动态'));
      raise exception 'Private comments would enter a queue with no public parent';
    exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
    perform set_config('request.jwt.claim.sub',viewer::text,true);
    perform public.fishing_write('comment',jsonb_build_object('id',c,'post_id',p,'body','测试评论'));
    if not exists(select from public.comments where id=c and status='pending')
      or exists(select from fishing_private.notifications where comment_id=c)
      then raise exception 'Pending comment emitted an inbox preview'; end if;
    perform set_config('request.jwt.claim.sub','',true);
    job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
    response:=public.fishing_review_jobs('finish',job||approve);
    if response->>'status' is distinct from 'published'
      or not exists(select from fishing_private.notifications where comment_id=c and recipient_id=author)
      then raise exception 'Approved comment missing notification'; end if;
    c:=gen_random_uuid();
    perform set_config('request.jwt.claim.sub',viewer::text,true);
    insert into public.media_assets(id,owner_id,path,kind,size,width,height)
      values(comment_pic,viewer,viewer::text||'/'||comment_pic::text||'.jpg','image',300,200,300);
    perform public.fishing_write('comment',jsonb_build_object('id',c,'post_id',p,'body','',
      'media',jsonb_build_array(jsonb_build_object('id',comment_pic))));
    set constraints fishing_private.classify_review_job immediate;
    set constraints fishing_private.classify_review_job deferred;
    perform set_config('request.jwt.claim.sub',visitor::text,true);
    if fishing_private.can_view_media(comment_pic) or exists(select from fishing_private.notifications where comment_id=c)
      or not exists(select from fishing_private.review_jobs where target_id=c and state='manual')
      then raise exception 'Comment photo visible before manual review'; end if;
    perform set_config('request.jwt.claim.sub',reviewer::text,true);
    if not fishing_private.can_view_media(comment_pic) then raise exception 'Reviewer cannot inspect comment photo'; end if;
    perform public.fishing_moderation('decide',jsonb_build_object('type','comment','id',c,
      'request_id',gen_random_uuid(),'revision',1,'decision','published','reason','核对图片'));
    perform set_config('request.jwt.claim.sub',visitor::text,true);
    if not fishing_private.can_view_media(comment_pic) then raise exception 'Approved comment photo missing'; end if;
  elsif not public.fishing_comments_enabled() then
    begin
      perform public.fishing_write('comment',jsonb_build_object('id',c,'post_id',p,'body','开关检查'));
      raise exception 'Disabled comments unexpectedly allowed';
    exception when others then if sqlerrm<>'COMMENTS_DISABLED' then raise; end if; end;
  end if;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  if (fishing_private.comment_access('spots')->>'write')::boolean then
    insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status)
      values(spot,author,'钓位','杭州市','自然水域','回滚测试',today,'public','published');
    perform public.fishing_spot_community('comment',jsonb_build_object('id',d,'target','spot:'||spot,'body','测试讨论'));
    if not exists(select from fishing_private.spot_discussions where id=d and review_hidden and publication_state='pending')
      then raise exception 'Spot discussion was not gated'; end if;
    perform set_config('request.jwt.claim.sub','',true);
    job:=public.fishing_review_jobs('claim')#>'{jobs,0}';
    response:=public.fishing_review_jobs('finish',job||approve);
    if response->>'status' is distinct from 'published'
      or not exists(select from fishing_private.spot_discussions where id=d and not review_hidden and publication_state is null)
      then raise exception 'Approved discussion not released'; end if;
    d:=gen_random_uuid();
    perform set_config('request.jwt.claim.sub',viewer::text,true);
    insert into public.media_assets(id,owner_id,path,kind,size,width,height)
      values(discussion_pic,viewer,viewer::text||'/'||discussion_pic::text||'.jpg','image',300,200,300);
    perform public.fishing_spot_community('comment',jsonb_build_object('id',d,'target','spot:'||spot,'body','',
      'media',jsonb_build_array(jsonb_build_object('id',discussion_pic))));
    set constraints fishing_private.classify_review_job immediate;
    perform set_config('request.jwt.claim.sub',visitor::text,true);
    if fishing_private.can_view_media(discussion_pic)
      or not exists(select from fishing_private.review_jobs where target_id=d and state='manual')
      then raise exception 'Discussion photo visible before manual review'; end if;
    perform set_config('request.jwt.claim.sub',reviewer::text,true);
    if not fishing_private.can_view_media(discussion_pic) then raise exception 'Reviewer cannot inspect discussion photo'; end if;
    perform fishing_private.console_change(jsonb_build_object('request_id',gen_random_uuid(),'id',d,'section','discussions',
      'token',fishing_private.console_token('discussions',d::text,'pending',1),'decision','published','reason','核对图片'),false);
    perform set_config('request.jwt.claim.sub',visitor::text,true);
    if not fishing_private.can_view_media(discussion_pic) then raise exception 'Approved discussion photo missing'; end if;
  end if;
  set constraints fishing_private.classify_review_job immediate;
end $test$;
rollback;
