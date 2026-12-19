-- Owner-run, rollback-only. Never enable comments to run this test. The
-- attachment metadata and domain records are synthetic; there are no objects.
begin;
set local lock_timeout='4s';
do $test$
declare
  editor uuid; author uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
  post uuid:=gen_random_uuid(); spot uuid:=gen_random_uuid(); hidden uuid:=gen_random_uuid();
  existing uuid:=gen_random_uuid(); video uuid:=gen_random_uuid(); image uuid:=gen_random_uuid();
  stolen uuid:=gen_random_uuid(); attached uuid:=gen_random_uuid(); staged uuid:=gen_random_uuid();
  second uuid:=gen_random_uuid();
  comment_key uuid:=gen_random_uuid(); discussion_id uuid:=gen_random_uuid();
  discussion_image uuid:=gen_random_uuid();
  form jsonb; cmd jsonb; outcome jsonb; changed jsonb; decision jsonb; candidate jsonb;
  today date:=(now() at time zone 'Asia/Shanghai')::date;
begin
  select user_id into strict editor from fishing_private.site_owners;
  insert into auth.users(id) values(author),(reviewer);
  insert into fishing_private.moderators(user_id) values(reviewer);
  if has_table_privilege('authenticated','fishing_private.console_media_uploads','select,insert,update,delete')
    or has_table_privilege('authenticated','fishing_private.console_content_media_edits','select,insert,update,delete')
    or has_function_privilege('authenticated','fishing_private.apply_console_media(text,uuid,uuid,boolean,integer,jsonb,jsonb)','execute')
    then raise exception 'Private media helpers accessible'; end if;

  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    values(post,author,'动态','原有正文','experience',today,'public','pending'),
          (hidden,author,'私人','私有正文','experience',today,'private','published');
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status)
    values(spot,author,'回滚钓位','杭州市','自然水域','测试',today,'public','published');
  update public.posts set status='published' where id=post;
  insert into public.media_assets(id,owner_id,path,kind,size,width,height,post_id)
    values(existing,author,author::text||'/'||existing::text||'.jpg','image',300,200,300,post);
  insert into public.media_assets(id,owner_id,path,kind,size,width,height)
    select id,who,who::text||'/'||id::text||suffix,k,300,200,300
    from (values (video,editor,'video','.mp4'),(second,editor,'video','.mp4'),
      (image,editor,'image','.jpg'),(staged,editor,'image','.jpg'),(discussion_image,editor,'image','.jpg'),
      (stolen,author,'image','.jpg'),(attached,editor,'image','.jpg')) t(id,who,k,suffix);
  -- A once-bound upload stays ineligible even when detached later.
  update public.media_assets set post_id=post where id=attached;
  update public.media_assets set post_id=null where id=attached;
  perform set_config('request.jwt.claim.sub',editor::text,true);
  begin
    perform public.fishing_admin('content_form',jsonb_build_object('section','posts','id',hidden));
    raise exception 'Private post editable';
  exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  form:=public.fishing_admin('content_form',jsonb_build_object('section','posts','id',post));
  if form#>>'{media,0,id}' is distinct from existing::text or not form @> '{"mediaLimit":9,"allowVideo":true}'
    then raise exception 'Could not load post media'; end if;
  cmd:=jsonb_build_object('section','posts','id',post,'fields',form->'fields','token',form->'token',
    'reason','回滚测试替换附件','request_id',gen_random_uuid(),'media',jsonb_build_array(
      jsonb_build_object('id',video),jsonb_build_object('id',existing)));
  for candidate in select value from jsonb_array_elements(jsonb_build_array(
      jsonb_build_array(jsonb_build_object('id',stolen)),jsonb_build_array(jsonb_build_object('id',attached)),
      jsonb_build_array(jsonb_build_object('id',video),jsonb_build_object('id',video)),
      jsonb_build_array(jsonb_build_object('id',video,'path','invalid'))))
  loop
    begin
      perform public.fishing_admin('edit_content',cmd||jsonb_build_object('media',candidate));
      raise exception 'Foreign, reused, duplicate or forged media accepted';
    exception when others then if sqlerrm not in ('FORBIDDEN','INVALID_INPUT') then raise; end if; end;
  end loop;
  outcome:=public.fishing_admin('edit_content',cmd);
  changed:=public.fishing_admin('edit_content',cmd);
  if outcome is distinct from changed or not outcome @> '{"ok":true,"status":"pending"}'
    or not exists(select from public.media_assets where id=video and post_id=post and owner_id=author and sort_order=0)
    or not exists(select from public.media_assets where id=existing and post_id=post and sort_order=1)
    or not exists(select from public.posts where id=post and author_id=author and audience='public' and status='pending')
    then raise exception 'Editor changed original ownership or did not enforce moderation'; end if;
  begin
    perform public.fishing_admin('edit_content',cmd||'{"media":[]}'::jsonb);
    raise exception 'Reused request with different media';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_admin('edit_content',cmd||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'Stale form accepted';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  decision:=jsonb_build_object('id',post,'type','post','revision',(select review_revision from public.posts where id=post),
    'reason','人工核对','request_id',gen_random_uuid(),'decision','published');
  begin
    perform public.fishing_moderation('decide',decision);
    raise exception 'Editor approved own upload';
  exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform public.fishing_moderation('decide',decision);
  if not exists(select from public.posts where id=post and status='published') then raise exception 'Review failed'; end if;

  -- A subsequent mobile edit retains the transferred asset using the original
  -- author identity; editing the staged version leaves the live one untouched.
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform fishing_private.content_update_media(post,cmd->'media',true);
  insert into fishing_private.content_updates(target_type,target_id,owner_id,fields)
    values('post',post,author,jsonb_build_object('title','编辑稿','body','修改正文','kind','experience',
        'occurred_on',today,'audience','public','species','','method','','bait','','location_label','','media',cmd->'media'));
  update public.posts set audience=audience where id=post;
  perform set_config('request.jwt.claim.sub',editor::text,true);
  form:=public.fishing_admin('content_form',jsonb_build_object('section','updates','id',post));
  cmd:=jsonb_build_object('section','updates','id',post,'fields',form->'fields','token',form->'token',
    'reason','测试修改稿','request_id',gen_random_uuid(),'media',jsonb_build_array(jsonb_build_object('id',staged)));
  perform public.fishing_admin('edit_content',cmd);
  if not exists(select from public.media_assets where id=staged and post_id=post and owner_id=author and is_staged)
    or (select count(*) from public.media_assets where post_id=post and not is_staged)<>2 then
    raise exception 'Proposal changed effective attachments'; end if;
  decision:=decision||jsonb_build_object('revision',(select review_revision from public.posts where id=post),
     'request_id',gen_random_uuid());
  begin
    perform public.fishing_moderation('proposal_decide',decision);
    raise exception 'Editor approved proposal';
  exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform public.fishing_moderation('proposal_decide',decision);
  if not exists(select from public.media_assets where post_id=post and id=staged and not is_staged)
    then raise exception 'Proposal not installed'; end if;

  perform set_config('request.jwt.claim.sub',editor::text,true);
  form:=public.fishing_admin('content_form',jsonb_build_object('section','posts','id',post));
  cmd:=jsonb_build_object('section','posts','id',post,'fields',form->'fields','token',form->'token',
    'reason','回滚移除','request_id',gen_random_uuid(),'media','[]'::jsonb);
  perform public.fishing_admin('edit_content',cmd);
  if not exists(select from fishing_private.media_deletions where id=staged and owner_id=editor and state='pending')
    then raise exception 'Original Storage uploader lost during deletion'; end if;
  form:=public.fishing_admin('content_form',jsonb_build_object('section','spots','id',spot));
  if not form @> '{"mediaLimit":9,"allowVideo":false}' or form->'fields' ?| array['longitude','latitude','access_note','precision']
    then raise exception 'Invalid spot form or location leak'; end if;
  cmd:=jsonb_build_object('section','spots','id',spot,'fields',form->'fields','token',form->'token',
    'reason','回滚钓位图片','request_id',gen_random_uuid(),'media',jsonb_build_array(jsonb_build_object('id',image)));
  begin
    perform public.fishing_admin('edit_content',cmd||jsonb_build_object('media',jsonb_build_array(jsonb_build_object('id',second))));
    raise exception 'Spot accepted a video';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  outcome:=public.fishing_admin('edit_content',cmd);
  if outcome->>'status' is distinct from 'pending' then raise exception 'Spot not pending'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  update public.fishing_spots set status='published' where id=spot;
  if not exists(select from public.fishing_spots where id=spot and status='pending') then
    raise exception 'Spot edit bypassed manual review'; end if;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform public.fishing_moderation('decide',jsonb_build_object('id',spot,'type','spot',
    'revision',(select review_revision from public.fishing_spots where id=spot),
    'reason','核对钓位照片','request_id',gen_random_uuid(),'decision','published'));
  if not exists(select from public.fishing_spots where id=spot and status='published') then
    raise exception 'Spot review failed'; end if;

  -- No channel changes. Test inbox and discussion edits only if site settings
  -- already permit insertion of new synthetic comments.
  perform set_config('request.jwt.claim.sub',author::text,true);
  if (fishing_private.comment_access('posts')->>'write')::boolean
    and (fishing_private.comment_access('spots')->>'write')::boolean then
    update public.posts set status='published' where id=post;
    insert into public.comments(id,author_id,post_id,body) values(comment_key,author,post,'回滚评论');
    insert into fishing_private.spot_discussions(id,author_id,target,body)
      values(discussion_id,author,'spot:'||spot::text,'回滚讨论');
    perform set_config('request.jwt.claim.sub',editor::text,true);
    form:=public.fishing_admin('content_form',jsonb_build_object('section','comments','id',comment_key));
    if not form @> '{"mediaLimit":6,"allowVideo":true}' then raise exception 'Incorrect comment limits'; end if;
    cmd:=jsonb_build_object('section','comments','id',comment_key,'fields',jsonb_build_object('body',''),
      'token',form->'token','reason','回滚评论视频','request_id',gen_random_uuid(),
      'media',jsonb_build_array(jsonb_build_object('id',second)));
    outcome:=public.fishing_admin('edit_content',cmd);
    if outcome->>'status' is distinct from 'pending'
      or not exists(select from public.media_assets m where m.id=second and m.comment_id=comment_key and m.owner_id=author)
      then raise exception 'Video comment not gated'; end if;
    form:=public.fishing_admin('content_form',jsonb_build_object('section','discussions','id',discussion_id));
    if not form @> '{"mediaLimit":6,"allowVideo":false}' then raise exception 'Incorrect discussion limits'; end if;
    cmd:=jsonb_build_object('section','discussions','id',discussion_id,'fields',jsonb_build_object('body',''),
      'token',form->'token','reason','回滚讨论图片','request_id',gen_random_uuid(),
      'media',jsonb_build_array(jsonb_build_object('id',discussion_image)));
    outcome:=public.fishing_admin('edit_content',cmd);
    if outcome->>'status' is distinct from 'pending' or not exists(select from public.media_assets m
      where m.id=discussion_image and m.spot_discussion_id=discussion_id and m.owner_id=author)
      then raise exception 'Image discussion not gated'; end if;
    form:=public.fishing_admin('content_form',jsonb_build_object('section','comments','id',comment_key));
    if form#>>'{media,0,id}' is distinct from second::text then raise exception 'Missing historical comment video'; end if;
    form:=public.fishing_admin('content_form',jsonb_build_object('section','discussions','id',discussion_id));
    if form#>>'{media,0,id}' is distinct from discussion_image::text then raise exception 'Missing historical discussion image'; end if;
    begin
      perform public.fishing_moderation('decide',jsonb_build_object('id',comment_key,'type','comment',
        'revision',(select review_revision from public.comments where id=comment_key),'decision','published',
        'reason','自审测试','request_id',gen_random_uuid()));
      raise exception 'Comment self review accepted';
    exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
    begin
      perform fishing_private.console_change(jsonb_build_object('id',discussion_id,'section','discussions',
        'token',fishing_private.console_token('discussions',discussion_id::text,'pending',
          (select review_revision from fishing_private.spot_discussions where id=discussion_id)),
        'decision','published','reason','自审测试','request_id',gen_random_uuid()),true);
      raise exception 'Discussion self review accepted';
    exception when others then if sqlerrm<>'SELF_REVIEW' then raise; end if; end;
    if fishing_private.review_enabled() and
      (select count(*) from fishing_private.review_jobs j where j.target_id in (comment_key,discussion_id)
        and j.state='manual' and j.reason='包含图片或视频，请人工审核')<>2 then
      raise exception 'Media not routed to manual review'; end if;
  end if;
  set constraints fishing_private.classify_review_job immediate;
end $test$;
rollback;
