-- Synthetic transaction. Run on an isolated Fishing test database with both
-- comment scopes already writable to exercise the full closed-site branch.
-- Never enable comments, publish files to Storage or commit these fixtures.
begin;
do $test$
declare
  author_id_test uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); reviewer_id uuid:=gen_random_uuid();
  reporter uuid:=gen_random_uuid(); avatar uuid:=gen_random_uuid(); admin_avatar uuid:=gen_random_uuid();
  reporter_avatar uuid:=gen_random_uuid(); unused uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid(); sp uuid:=gen_random_uuid(); cm uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
  photo uuid:=gen_random_uuid(); video uuid:=gen_random_uuid(); discussion_photo uuid:=gen_random_uuid();
  receipt uuid:=gen_random_uuid(); report uuid:=gen_random_uuid();
  tag text:='测试'||left(p::text,8); full_body text:=tag||repeat('仅在对应评论工作区可见',30);
  opts jsonb; page jsonb; detail jsonb; row_data jsonb; paths jsonb; topic text; section_key text; object_id text;
  can_comment boolean; expected_path text:=author_id_test||'/'||avatar||'.jpg';
begin
  if has_function_privilege('anon','public.fishing_admin_media_paths(uuid[])','execute')
    or has_function_privilege('service_role','public.fishing_admin_media_paths(uuid[])','execute')
    or not has_function_privilege('authenticated','public.fishing_admin_media_paths(uuid[])','execute')
    or has_function_privilege('authenticated','fishing_private.console_thread_payload(text,uuid)','execute')
    or has_function_privilege('authenticated','fishing_private.console_thread_visible(text,uuid,uuid)','execute')
    then raise exception 'Unexpected direct attachment privileges'; end if;
  insert into auth.users(id,phone,phone_confirmed_at)
    select actor,'test-'||actor::text,now() from unnest(array[author_id_test,admin_id,reviewer_id,reporter]) actor;
  insert into fishing_private.moderators(user_id) values(admin_id),(reviewer_id);
  insert into fishing_private.site_owners(user_id) values(admin_id);
  insert into public.media_assets(id,owner_id,avatar_profile_id,path,kind,size,width,height)
    select asset,person,person,person||'/'||asset||'.jpg','image',300,200,300
    from (values (avatar,author_id_test),(admin_avatar,admin_id),(reporter_avatar,reporter)) v(asset,person);
  insert into public.media_assets(id,owner_id,path,kind,size,width,height)
    values(unused,author_id_test,author_id_test||'/'||unused||'.jpg','image',300,200,300);

  perform set_config('request.jwt.claim.sub',author_id_test::text,true);
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    values(p,author_id_test,tag,'动态正文','experience',current_date,'public','published');
  update public.posts set status='published' where id=p and status='pending';
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status,precision)
    values(sp,author_id_test,tag,'杭州市','自然水域','钓位说明',current_date,'public','published','hidden');
  insert into public.content_reports(id,reporter_id,target_type,target_id,reason)
    values(report,reporter,'post',p,tag);
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(receipt,admin_id,'comments',cm::text,'hidden',tag,'published');
  can_comment:=(fishing_private.comment_access('posts')->>'write')::boolean
    and (fishing_private.comment_access('spots')->>'write')::boolean;
  if can_comment then
    insert into public.comments(id,post_id,author_id,body) values(cm,p,author_id_test,full_body);
    insert into fishing_private.spot_discussions(id,target,author_id,body)
      values(d,'spot:'||sp,author_id_test,full_body);
    insert into public.media_assets(id,owner_id,path,kind,size,width,height,sort_order,comment_id,spot_discussion_id)
      select asset,author_id_test,author_id_test||'/'||asset||suffix,kind,300,200,300,ord,comment_ref,discussion_ref
      from (values (video,'video','.mp4',1,cm,null::uuid),(photo,'image','.jpg',0,cm,null::uuid),
        (discussion_photo,'image','.jpg',0,null::uuid,d)) v(asset,kind,suffix,ord,comment_ref,discussion_ref);
  end if;
  begin
    perform public.fishing_admin_media_paths(array[photo]);
    raise exception 'Non-staff member received the admin attachment endpoint';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  for section_key,object_id in values ('posts',p::text),('spots',sp::text),
      ('history','a-'||receipt),('reports',report::text) loop
    opts:=jsonb_build_object('section',section_key,'id',object_id,'keyword',tag);
    page:=public.fishing_admin('list',opts);
    select x into strict row_data from jsonb_array_elements(page->'records') x where x->>'id'=object_id;
    if row_data ?| array['body','media','media_unavailable','catalog_actor','author_id','reporter_id']
      or row_data::text like '%'||reporter_avatar||'%' then raise exception 'Unrelated list leaked thread data'; end if;
    if section_key='reports' then
      if row_data ? 'author_avatar_path' then raise exception 'Reporter avatar attached'; end if;
      continue;
    end if;
    detail:=public.fishing_admin('item',opts);
    if row_data->>'author_avatar_path' is distinct from detail#>>'{author,avatar,path}'
      or row_data->>'author_avatar_path' is distinct from
        (case when section_key='history' then admin_id||'/'||admin_avatar||'.jpg' else expected_path end)
      then raise exception 'Author or actor avatar mismatch for %',section_key;end if;
    if section_key='history' and (detail#>>'{details,操作对象}' is distinct from '动态评论'
      or detail::text like '%'||left(full_body,90)||'%' or detail::text like '%'||photo||'%')
      then raise exception 'History disclosed discussion text or attachments'; end if;
  end loop;
  if public.fishing_admin_media_paths(array[avatar,unused,reporter_avatar])<>'[]'::jsonb then
    raise exception 'Avatar or unattached upload in comment signer'; end if;
  begin
    perform public.fishing_admin_media_paths(array_fill(photo,array[601]));
    raise exception 'Unbounded signer input';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  if not can_comment then
    raise notice 'Closed-site fixture skipped: a scope already forbids new comments';
    return;
  end if;
  if jsonb_array_length(public.fishing_admin_media_paths(array[photo,video,discussion_photo]))<>3
    then raise exception 'Original attachment visibility lost'; end if;
  update fishing_private.comment_settings set enabled=false where singleton;
  if public.fishing_comments_enabled() or fishing_private.can_view_media(photo)
    or fishing_private.can_view_media(discussion_photo) then raise exception 'Storage policy was broadened'; end if;
  for section_key,object_id,topic in values ('comments',cm::text,'post:'||p),('discussions',d::text,'spot:'||sp) loop
    opts:=jsonb_build_object('section',section_key,'id',object_id,'topic',topic);
    page:=public.fishing_admin('list',opts);
    select x into strict row_data from jsonb_array_elements(page->'records') x where x->>'id'=object_id;
    detail:=public.fishing_admin('item',opts);
    if row_data->>'body' is distinct from full_body or detail->>'body' is distinct from full_body
       or row_data->>'topic' is distinct from topic or detail->>'topic' is distinct from topic
       or row_data->>'author_avatar_path' is distinct from expected_path or row_data ? 'catalog_actor'
       or detail#>>'{author,avatar,path}' is distinct from expected_path
       or row_data->'media' is distinct from detail->'media' or row_data->>'media_unavailable' is distinct from 'false'
       or row_data#>>'{media,0,id}' is distinct from (case when section_key='comments' then photo else discussion_photo end)::text
       or (section_key='comments' and row_data#>>'{media,1,kind}' is distinct from 'video')
       then raise exception 'Unreadable or incomplete %',section_key; end if;
  end loop;
  paths:=public.fishing_admin_media_paths(array[photo,video,discussion_photo,photo,avatar,unused]);
  if jsonb_array_length(paths)<>3 or exists(select from jsonb_array_elements(paths) x
    where x-array['id','path']<>'{}'::jsonb or x->>'path' is distinct from (
      select path from public.media_assets where id=(x->>'id')::uuid))
    then raise exception 'Invalid signing batch'; end if;
  insert into fishing_private.comment_limits(user_id,rules,revision)
    values(admin_id,jsonb_set(fishing_private.default_comment_policy(),'{posts,read}','false'::jsonb),1);
  detail:=public.fishing_admin('item',jsonb_build_object('section','comments','id',cm));
  if detail->'media' is distinct from '[]'::jsonb or detail->>'media_unavailable' is distinct from 'true'
    or detail->>'body' is distinct from full_body or public.fishing_admin_media_paths(array[photo])<>'[]'::jsonb
    then raise exception 'Personal media restriction was ignored'; end if;
  delete from fishing_private.comment_limits where user_id=admin_id;

  perform set_config('request.jwt.claim.sub',reviewer_id::text,true);
  update auth.users set banned_until=now()+interval '1 minute' where id=reviewer_id;
  begin
    perform public.fishing_admin_media_paths(array[photo]);
    raise exception 'Suspended reviewer received a media path';
  exception when others then if sqlerrm<>'ACCOUNT_DISABLED' then raise; end if; end;
  update auth.users set banned_until=null where id=reviewer_id;
  update fishing_private.console_reviewer_role set menu_ids=array['posts'] where singleton;
  paths:=public.fishing_admin_media_paths(array[photo,discussion_photo]);
  if jsonb_array_length(paths)<>1 or paths#>>'{0,id}' is distinct from photo::text
    then raise exception 'Reviewer workspace boundary failed'; end if;
  update fishing_private.console_reviewer_role set menu_ids=array['history'] where singleton;
  if public.fishing_admin_media_paths(array[photo,discussion_photo])<>'[]'::jsonb
    then raise exception 'Revoked reviewer access retained'; end if;
  begin
    perform public.fishing_admin('list',jsonb_build_object('section','comments','topic','post:'||p));
    raise exception 'History access allowed a thread';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
  delete from fishing_private.moderators where user_id=reviewer_id;
  begin
    perform public.fishing_admin_media_paths(array[photo]);
    raise exception 'Revoked reviewer could still sign attachments';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  update public.posts set audience='private' where id=p;
  update public.fishing_spots set audience='private' where id=sp;
  if public.fishing_admin_media_paths(array[photo,video,discussion_photo])<>'[]'::jsonb
    then raise exception 'Private parents still authorized'; end if;
  for section_key,object_id in values ('comments',cm::text),('discussions',d::text) loop
    begin
      perform public.fishing_admin('item',jsonb_build_object('section',section_key,'id',object_id));
      raise exception 'Private parent still visible';
    exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  end loop;
end
$test$;
rollback;
