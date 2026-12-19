-- Synthetic H5 submit, console decide, H5 mine. No real objects are uploaded, changed or reviewed.
begin;
do $test$
declare
  author_id_test uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); reporter uuid:=gen_random_uuid();
  witness uuid:=gen_random_uuid(); person uuid; third uuid:=gen_random_uuid(); fourth uuid:=gen_random_uuid();
  post_key uuid:=gen_random_uuid(); duplicate_key uuid:=gen_random_uuid(); ordinary_key uuid:=gen_random_uuid();
  bad uuid:=gen_random_uuid(); good uuid:=gen_random_uuid(); copy_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  test_marker text:=left(gen_random_uuid()::text,10); image_path text; picked uuid; content_version integer;
  req jsonb; decision jsonb; r jsonb; ticket uuid; hid uuid; declined uuid; agreed uuid; proof text:=replace(gen_random_uuid()::text,'-','');
begin
  if has_table_privilege('authenticated','fishing_private.blocked_images','select')
    or has_function_privilege('authenticated','fishing_private.image_signature(text)','execute')
    or has_function_privilege('anon','fishing_private.confirm_images(text,uuid,boolean,text,jsonb,uuid)','execute')
    then raise exception 'Unexpected fingerprint privileges';end if;
  insert into auth.users(id,phone,phone_confirmed_at)
    select x,'test-'||x::text,now() from unnest(array[author_id_test,admin_id,reporter,witness,third,fourth]) x;
  insert into fishing_private.moderators(user_id) values(admin_id),(reporter),(author_id_test);
  insert into fishing_private.site_owners(user_id) values(admin_id),(reporter);
  perform set_config('request.jwt.claim.sub',author_id_test::text,true);
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    select x,author_id_test,test_marker,'合成的公开动态','experience',current_date,'public','pending'
    from unnest(array[post_key,duplicate_key,ordinary_key]) x;
  foreach picked in array array[bad,good,copy_id,other_id] loop
    image_path:=author_id_test||'/'||picked||'.jpg';
    insert into storage.objects(bucket_id,name,metadata)
      values('fishing-media',image_path,jsonb_build_object('mimetype','image/jpeg','size',300,
        'eTag','"'||case when picked in (bad,copy_id) then proof else replace(picked::text,'-','') end||'"'));
    insert into public.media_assets(id,owner_id,post_id,path,kind,size,width,height)
      values(picked,author_id_test,case when picked=copy_id then duplicate_key when picked=other_id then ordinary_key else post_key end,
        image_path,'image',300,200,300);
  end loop;
  update public.posts set status='published' where id=post_key;
  perform set_config('request.jwt.claim.sub',witness::text,true);
  if fishing_private.can_view_post(duplicate_key) or fishing_private.can_view_media(copy_id) then raise exception 'Pending visible';end if;
  req:=jsonb_build_object('type','post','id',post_key,'reason',test_marker);
  ticket:=(public.fishing_reports('submit',req)->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',reporter::text,true);
  hid:=(public.fishing_reports('submit',req)->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',third::text,true);
  declined:=(public.fishing_reports('submit',req)->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',fourth::text,true);
  agreed:=(public.fishing_reports('submit',req)->>'id')::uuid;
  if not fishing_private.can_view_post(post_key) then raise exception 'A report hid content';end if;
  select review_revision into content_version from public.posts where id=post_key;
  decision:=jsonb_build_object('id',hid,'request_id',gen_random_uuid(),'revision',1,
    'content_revision',content_version,'decision','hide','reason','已核对图片','blocked_images',jsonb_build_array(bad));
  foreach person in array array[reporter,author_id_test] loop
    perform set_config('request.jwt.claim.sub',person::text,true);
    if public.fishing_reports('item',jsonb_build_object('id',hid))->>'needs_other_reviewer' is distinct from 'true'
      then raise exception 'Self review not identified';end if;
    begin
      perform public.fishing_reports('decide',decision);
      raise exception 'Self review accepted';
    exception when raise_exception then if sqlerrm<>'SELF_REPORT_REVIEW' then raise;end if;end;
  end loop;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  begin
    perform public.fishing_reports('decide',decision||jsonb_build_object('blocked_images',jsonb_build_array(other_id)));
    raise exception 'Unrelated file accepted';
  exception when raise_exception then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
  r:=public.fishing_reports('decide',(decision-'blocked_images')||jsonb_build_object('id',ticket,'decision','dismiss','request_id',gen_random_uuid()));
  if r->>'status' is distinct from 'dismissed' or (select status from public.posts where id=post_key)<>'published'
    then raise exception 'Dismissal changed content';end if;
  r:=public.fishing_reports('decide',decision);
  if r->>'status' is distinct from 'actioned' or (select status from public.posts where id=post_key)<>'hidden'
     or public.fishing_reports('decide',decision)->>'status' is distinct from 'actioned'
     then raise exception 'Report confirmation failed';end if;
  if not fishing_private.has_blocked_image('post',duplicate_key,false) or fishing_private.has_blocked_image('post',ordinary_key,false)
    or (select count(*) from fishing_private.blocked_images where request_id=(decision->>'request_id')::uuid)<>1
    then raise exception 'Image match was not selective';end if;
  r:=public.fishing_admin('item',jsonb_build_object('section','reports','id',declined));
  if r->>'can_confirm_hidden' is distinct from 'true' or r::text like '%'||third::text||'%' then raise exception 'Hidden review unavailable';end if;
  begin
    perform public.fishing_reports('decide',decision||jsonb_build_object('id',declined,'request_id',gen_random_uuid()));
    raise exception 'Stale moderation accepted';
  exception when raise_exception then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
  decision:=(decision-'blocked_images')||jsonb_build_object('content_revision',r->'content_revision');
  r:=public.fishing_reports('decide',decision||jsonb_build_object('id',declined,'request_id',gen_random_uuid(),'decision','dismiss'));
  if r->>'status' is distinct from 'dismissed' then raise exception 'Hidden dismissal failed';end if;
  r:=public.fishing_reports('decide',decision||jsonb_build_object('id',agreed,'request_id',gen_random_uuid()));
  if r->>'status' is distinct from 'actioned' or (select status from public.posts where id=post_key)<>'hidden'
     or (select review_revision from public.posts where id=post_key)<>(decision->>'content_revision')::int
     then raise exception 'Hidden target was rewritten';end if;
  set constraints all immediate;
  if not exists(select from fishing_private.review_jobs where target_id=duplicate_key and state='manual' and reason like '%系统已拦截%')
    then raise exception 'Blocked attachment not identified at submission';end if;
  select review_revision into content_version from public.posts where id=duplicate_key;
  begin
    perform public.fishing_moderation('decide',jsonb_build_object('type','post','id',duplicate_key,'revision',content_version,
      'decision','published','request_id',gen_random_uuid(),'reason','测试'));
    raise exception 'Blocked image approved';
  exception when raise_exception then if sqlerrm<>'BLOCKED_IMAGE' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',third::text,true);
  r:=public.fishing_reports('mine','{"section":"closed"}');
  if r::text not like '%dismissed%' or fishing_private.can_view_post(post_key) or fishing_private.can_view_media(bad)
     or fishing_private.can_view_post(ordinary_key) or fishing_private.can_view_media(other_id)
     or fishing_private.can_view_post(duplicate_key) or fishing_private.can_view_media(copy_id)
    then raise exception 'H5 feedback or visibility mismatch';end if;
end $test$;
rollback;
