-- Only use fixture records. Exercise the same attachment IDs, public RPCs and moderation views as Web.
begin;
do $test$
declare
  a uuid; u uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); q uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); z uuid:=gen_random_uuid();
  pic uuid:=gen_random_uuid(); clip uuid:=gen_random_uuid(); reply_clip uuid:=gen_random_uuid();
  spot_pic uuid:=gen_random_uuid(); discuss_pic uuid:=gen_random_uuid();
  today date:=(now() at time zone 'Asia/Shanghai')::date;
  topic text:='spot:'||q; x jsonb; marker text:='回滚测试'||left(p::text,8);
begin
  select user_id into strict a from fishing_private.site_owners;
  insert into auth.users(id,phone,phone_confirmed_at) values(u,'test-'||u::text,now());
  perform set_config('request.jwt.claim.sub',a::text,true);
  insert into public.media_assets(id,owner_id,path,kind,size,width,height)
    select k,a,a::text||'/'||k::text||case when v='video' then '.mp4' else '.jpg' end,v,300,200,300
      from (values (pic,'image'),(clip,'video'),(reply_clip,'video'),(spot_pic,'image'),(discuss_pic,'image')) vals(k,v);
  perform public.fishing_write('save_post', jsonb_build_object(
    'id',p,'title',marker,'body','测试内容','kind','catch','audience','public','occurred_on',today,
    'occurred_at',today||'T00:00:00+08:00','location_label','西湖','location_longitude',120.14,
    'location_latitude',30.24,'count','','length','','weight','',
    'media',jsonb_build_array(jsonb_build_object('id',pic),jsonb_build_object('id',clip))));
  perform public.fishing_admin('create_spot',jsonb_build_object('section','spots','id',q,'city','杭州市',
    'name',marker,'longitude',120.14,'latitude',30.24,'observed_on',today,'audience','public',
    'precision','exact','location_label','西湖','water_type','自然水域','species','鲫鱼',
    'fee_note','免费','fishing_status','allowed','media',jsonb_build_array(jsonb_build_object('id',spot_pic))));
  update fishing_private.comment_settings set enabled=true,rules=fishing_private.default_comment_policy();
  perform public.fishing_write('comment',jsonb_build_object('id',c,'post_id',p,'body','',
    'media',jsonb_build_array(jsonb_build_object('id',reply_clip))));
  perform public.fishing_write('comment',jsonb_build_object('id',gen_random_uuid(),'post_id',p,'reply_to_id',c,'body','测试回复'));
  perform public.fishing_spot_community('comment',jsonb_build_object('id',d,'target',topic,'body','',
    'media',jsonb_build_array(jsonb_build_object('id',discuss_pic))));
  perform public.fishing_write('reaction', jsonb_build_object('id',p,'kind','like','enabled',true));
  perform public.fishing_spot_community('react',jsonb_build_object('target',topic,'kind','bookmark','enabled',true));
  x:=public.fishing_admin('list',jsonb_build_object('section','posts','keyword',marker))#>'{records,0}';
  if not coalesce(x @> '{"photos":1,"videos":1,"comments":2,"liked":true}',false) then raise exception 'missing media facts';end if;
  x:=public.fishing_admin('list',jsonb_build_object('section','comments','topic','post:'||p));
  if (x->>'total')::integer is distinct from 2 then raise exception 'missing comment thread';end if;
  x:=public.fishing_admin('list',jsonb_build_object('section','discussions','topic',topic));
  if x#>>'{records,0,topic}' is distinct from topic or x->>'total'<>'1' then raise exception 'missing discussion';end if;
  perform public.fishing_zones_write('submit', jsonb_build_object('id',z,'request_id',z,'crs','GCJ-02','consent',true,
    'title',marker,'description','该提醒只存在于回滚测试中','location_label','测试水域','longitude',120.1,
    'latitude',30.1,'radius_m',200,'observed_on',today,'expires_on',today+7,'source_url',''));

  -- The current mobile author workflow updates immediately and retains the selected attachments.
  x:=public.fishing_read('edit_content',jsonb_build_object('type','post','id',p));
  if x#>>'{publication,audience}' is distinct from 'public' or x#>>'{item,media,0,kind}' is distinct from 'image' then raise exception 'post draft media unavailable';end if;
  perform public.fishing_write('update_content',jsonb_build_object(
    'id',p,'type','post','revision',x->'revision','request_id',gen_random_uuid(),'title',marker,'body','测试修改','kind','catch',
    'audience','public','occurred_on',today,'occurred_at',today||'T00:00:00+08:00',
    'location_label','西湖','location_longitude',120.14,'location_latitude',30.24,'count','','length','','weight','',
    'media',jsonb_build_array(jsonb_build_object('id',pic),jsonb_build_object('id',clip))));
  x:=public.fishing_read('edit_content',jsonb_build_object('type','spot','id',q));
  if x#>>'{publication,status}' is distinct from 'published' or x#>>'{item,media,0,kind}' is distinct from 'image' then raise exception 'spot draft media unavailable';end if;
  perform public.fishing_write('update_content',jsonb_build_object(
    'id',q,'type','spot','revision',x->'revision','request_id',gen_random_uuid(),
    'city','杭州市','name',marker,'description','测试钓位修改','longitude',120.14,'latitude',30.24,
    'observed_on',today,'audience','public','precision','exact','location_label','西湖','water_type','自然水域',
    'species','鲫鱼','fee_note','免费','fishing_status','allowed','media',jsonb_build_array(jsonb_build_object('id',spot_pic))));
  if (select body from public.posts where id=p) is distinct from '测试修改'
    or (select description from public.fishing_spots where id=q) is distinct from '测试钓位修改'
    or (select count(*) from public.media_assets where post_id=p or spot_id=q)<>3 then raise exception 'edit or media mismatch';end if;
  x:=public.fishing_write('save_post', jsonb_build_object(
    'id',gen_random_uuid(),'title',marker,'body','我的私密心得','kind','experience','audience','private','occurred_on',today,
    'occurred_at',null,'location_label','西湖','location_longitude',120.14,'location_latitude',30.24,'media','[]'::jsonb));
  if x->>'audience' is distinct from 'private' or exists(select from fishing_private.console_catalog t where t.id=x->>'id')
    then raise exception 'private publication in shared catalog';end if;
  x:=public.fishing_admin('list',jsonb_build_object('section','zones','keyword',marker));
  if x#>>'{records,0,own}' is distinct from 'true' or x#>>'{records,0,state}' is distinct from 'published'
    then raise exception 'missing published notice';end if;
  perform public.fishing_zones_write('withdraw',jsonb_build_object(
    'id',z,'request_id',gen_random_uuid(),'revision',x#>'{records,0,revision}'));
  if exists(select from fishing_private.console_catalog where section='zones' and id=z::text)
    then raise exception 'withdrawal still visible';end if;
  perform set_config('request.jwt.claim.sub',u::text,true);
  begin
    perform public.fishing_read('edit_content',jsonb_build_object('type','post','id',p));
    raise exception 'wrong author read editable source';
  exception when others then if sqlerrm not in ('NOT_FOUND','FORBIDDEN') then raise;end if;end;
  perform public.fishing_reports('submit',jsonb_build_object('type','post','id',p,'reason','回滚测试'));
end $test$;
rollback;
