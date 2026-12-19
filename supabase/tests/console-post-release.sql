-- Web owner creation, mobile submission and independent review.
-- Synthetic records only. Do not touch site settings, Storage or existing posts.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';
do $test$
declare
  writer uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  reader uuid := gen_random_uuid();
  post_id uuid := gen_random_uuid();
  photo uuid := gen_random_uuid();
  web_id uuid := gen_random_uuid();
  web_picture uuid := gen_random_uuid();
  draft jsonb;
  web_draft jsonb;
  detail jsonb;
  decision jsonb;
  receipt jsonb;
begin
  if not fishing_private.review_enabled() then
    raise exception 'This test requires publication review to be enabled';
  end if;
  insert into auth.users(id,phone,phone_confirmed_at)
    select u, 'test-' || u::text, now() from unnest(array[writer,reviewer,reader]) u;
  insert into fishing_private.moderators(user_id) values (writer),(reviewer);
  insert into fishing_private.site_owners(user_id) values(writer);
  insert into public.media_assets(id,owner_id,path,kind,size,width,height)
    select u,writer,writer::text || '/' || u::text || '.jpg','image',300,200,300
    from unnest(array[photo,web_picture]) u;

  draft := jsonb_build_object(
    'id',post_id,'audience','public','kind','catch','title','','body','',
    'occurred_on',(now() at time zone 'Asia/Shanghai')::date,'occurred_at',now(),
    'location_label','回滚测试水域','location_longitude',120.14,'location_latitude',30.24,
    'media',jsonb_build_array(jsonb_build_object('id',photo)));
  web_draft := draft || jsonb_build_object('id',web_id,'section','posts',
    'media',jsonb_build_array(jsonb_build_object('id',web_picture)));
  if has_function_privilege('authenticated','fishing_private.console_create_post(jsonb)','execute')
     or has_function_privilege('anon','fishing_private.console_create_post(jsonb)','execute')
    then raise exception 'Private writer exposed'; end if;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  begin
    perform public.fishing_admin('create_post',web_draft);
    raise exception 'Ordinary moderator got direct publication';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',writer::text,true);
  begin
    perform public.fishing_admin('create_post',web_draft || '{"audience":"private"}'::jsonb);
    raise exception 'Console received a private post';
  exception when others then if sqlerrm <> 'INVALID_INPUT' then raise; end if; end;
  receipt := public.fishing_admin('create_post',web_draft);
  if receipt->>'status' is distinct from 'published' or receipt->>'id' is distinct from web_id::text
     or public.fishing_admin('create_post',web_draft)->>'status' is distinct from 'published'
     or exists(select from fishing_private.review_jobs where target_id=web_id)
     or (select count(*) from fishing_private.console_actions a where request_id=web_id
       and actor=writer and a.decision='create_post' and before_state='new') <> 1
    then raise exception 'Owner publish or its retry failed'; end if;
  perform set_config('request.jwt.claim.sub',reader::text,true);
  if fishing_private.post_json(web_id)#>>'{media,0,id}' is distinct from web_picture::text
     or not fishing_private.can_view_media(web_picture)
    then raise exception 'Web photo unavailable on mobile'; end if;
  perform set_config('request.jwt.claim.sub',writer::text,true);
  perform public.fishing_write('update_content',(web_draft-'section')||jsonb_build_object(
    'type','post','body','修改稿','revision',1,'request_id',gen_random_uuid()));
  if not exists(select from public.posts where id=web_id and status='published' and body is distinct from '修改稿')
     or not exists(select from fishing_private.review_jobs where target_id=web_id and task_type='post_update')
    then raise exception 'Web publication edit skipped review'; end if;
  receipt := public.fishing_write('save_post',draft);
  set constraints fishing_private.classify_review_job immediate;
  set constraints fishing_private.classify_review_job deferred;
  if receipt->>'status' is distinct from 'pending' then raise exception 'Post skipped review'; end if;
  begin
    perform public.fishing_admin('create_post',draft||'{"section":"posts"}'::jsonb);
    raise exception 'Existing post bypassed review';
  exception when others then if sqlerrm <> 'REVIEW_CONFLICT' then raise; end if; end;
  detail := public.fishing_admin('item',jsonb_build_object('section','posts','id',post_id));
  if detail#>>'{author,id}' is distinct from writer::text or detail->>'status' is distinct from 'pending'
    then raise exception 'Author cannot see own review status'; end if;
  decision := jsonb_build_object('type','post','id',post_id,'revision',detail->'revision',
    'request_id',gen_random_uuid(),'decision','published','reason','核对回滚测试附件');
  begin
    perform public.fishing_moderation('decide',decision);
    raise exception 'Author approved own post';
  exception when others then if sqlerrm <> 'SELF_REVIEW' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',reader::text,true);
  if fishing_private.can_view_post(post_id) or fishing_private.can_view_media(photo)
    then raise exception 'Unreviewed post visible'; end if;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  detail := public.fishing_admin('item',jsonb_build_object('section','posts','id',post_id));
  if detail->>'review_reason' is distinct from '包含图片或视频，请人工审核'
     or detail#>>'{media,0,id}' is distinct from photo::text
     or not fishing_private.can_view_media(photo)
    then raise exception 'Missing review evidence'; end if;
  receipt := public.fishing_moderation('decide',decision);
  if receipt->>'status' is distinct from 'published'
    or public.fishing_moderation('decide',decision) is distinct from receipt
    then raise exception 'Review or its retry failed'; end if;
  perform set_config('request.jwt.claim.sub',reader::text,true);
  if fishing_private.post_json(post_id)->>'status' is distinct from 'published'
    or not fishing_private.can_view_media(photo)
    then raise exception 'Mobile reader cannot see approved post and photo'; end if;
end $test$;
rollback;
