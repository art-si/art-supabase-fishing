-- Run as project owner only. Synthetic records and switch changes are transaction-local.
begin;
do $test$
declare a uuid; u uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); q uuid:=gen_random_uuid();
  r uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); z uuid:=gen_random_uuid();
  hidden_id uuid:=gen_random_uuid(); s text; k text; ticket jsonb; snapshot jsonb; cmd jsonb;
  updated jsonb; name_key text; post_ref uuid; entry jsonb; option jsonb; item jsonb;
  city text:='测试市'; lead text:='测试线索'||left(p::text,6); official_id text:='fixture-'||z::text;
begin
  select user_id into strict a from fishing_private.site_owners;
  insert into auth.users(id,phone,phone_confirmed_at) values(u,'test-'||u::text,now()),(m,'test-'||m::text,now());
  insert into fishing_private.moderators(user_id) values(m);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.fishing_admin('save_option',jsonb_build_object('code','waterType','value','测试水域','version',0,
    'reason','测试','status','1','request_id',gen_random_uuid(),'sort',501));
  select x into option from jsonb_array_elements(public.fishing_dictionaries()) x where x->>'code'='feedFilter';
  perform public.fishing_admin('save_option',jsonb_build_object('code','feedFilter','value','city',
    'label','测试同城','version',1,'status','1','reason','同步测试','request_id',gen_random_uuid(),'sort',55));
  if not exists(select from fishing_private.dictionary where code='feedFilter' and label='测试同城' and value='city')
    then raise exception 'missing updated label';end if;
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    values (p,u,'动态','测试正文','experience',current_date,'public','published'),
    (hidden_id,u,'私人记录','测试正文','experience',current_date,'private','published');
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status)
    values(q,u,'钓位','杭州市','测试水域','水域说明',current_date,'public','published');
  perform fishing_private.content_update_fields('spot',jsonb_build_object('name','钓位','city','杭州市','water_type','测试水域',
    'observed_on',current_date,'precision','hidden','audience','private'));
  insert into fishing_private.content_updates(target_id,target_type,owner_id,fields)
    values(p,'post',u,'{"title":"修改稿","body":"草稿正文"}');
  update fishing_private.comment_settings set enabled=true;
  insert into public.comments(id,post_id,author_id,body) values(c,p,a,'管理员的评论');
  insert into fishing_private.spot_discussions(id,target,author_id,body) values(d,'spot:'||q::text,u,'讨论');
  update fishing_private.comment_settings set enabled=false;
  insert into public.content_reports(id,reporter_id,target_type,target_id,reason) values(r,u,'comment',c,'举报说明');
  insert into public.fishing_zone_reports(id,author_id,title,description,location_label,longitude,latitude,radius_m,observed_on,expires_on)
    values(z,u,'禁钓提醒','测试禁钓说明请勿在此垂钓','测试地点',114,23,100,current_date,current_date+6);
  insert into public.fishing_spot_leads(city,name,card) values(city,lead,
    jsonb_build_object('city',city,'name',lead,'source','{}'::jsonb,'labels','{"setting":"池塘"}'::jsonb));
  insert into public.fishing_official_zones(id,title,description,location_label,region_adcode,longitude,latitude,boundary,issuer,
    source_url,boundary_source_url,boundary_note,issued_on,checked_on,valid_from,valid_until,water_attribution,water_source_url,published)
    select official_id,title,description,location_label,region_adcode,longitude,latitude,boundary,issuer,
      source_url,boundary_source_url,boundary_note,issued_on,checked_on,valid_from,valid_until,water_attribution,water_source_url,false
      from public.fishing_official_zones limit 1;
  if not found then raise exception 'missing zone fixture';end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  begin
    perform public.fishing_admin('content_form',jsonb_build_object('section','posts','id',p));
    raise exception 'moderator read privileged form';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin
    perform public.fishing_admin('content_form',jsonb_build_object('section','posts','id',hidden_id));
    raise exception 'private content exposed';
  exception when others then if sqlerrm<>'NOT_FOUND' then raise;end if;end;
  for s,k,name_key in select * from (values ('reports',r::text,'report_reason'),('comments',c::text,'body'),
    ('discussions',d::text,'body'),('updates',p::text,'title'),('zones',z::text,'zone_title'),
    ('official',official_id,'notice_title'),('leads',jsonb_build_array(city,lead)::text,'display_name'),
    ('spots',q::text,'name'),('posts',p::text,'title')) x loop
    ticket:=jsonb_build_object('section',s,'id',k);
    snapshot:=public.fishing_admin('content_form',ticket);
    if snapshot->'fields' ?| array['reporter_id','longitude','latitude','author_id'] then raise exception 'private data %',s;end if;
    updated:=(snapshot->'fields')||jsonb_build_object(name_key,'修改标题或说明');
    cmd:=ticket||jsonb_build_object('token',snapshot->>'token','fields',updated,'request_id',gen_random_uuid(),'reason','回滚验收');
    begin
      perform public.fishing_admin('edit_content',cmd||jsonb_build_object('fields',updated||'{"status":"published"}'::jsonb));
      raise exception 'unauthorized field %',s;
    exception when others then if sqlerrm<>'INVALID_INPUT' then raise;end if;end;
    perform public.fishing_admin('edit_content',cmd);
    perform public.fishing_admin('edit_content',cmd);
    entry:=public.fishing_admin('content_form',ticket);
    if entry->'fields'->>name_key is distinct from '修改标题或说明' then raise exception 'save failed %',s;end if;
    cmd:=ticket||jsonb_build_object('token',snapshot->>'token','confirmation','删除','request_id',gen_random_uuid(),'reason','测试移除');
    begin
      perform public.fishing_admin('delete_content',cmd);
      raise exception 'stale write %',s;
    exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
    cmd:=cmd||jsonb_build_object('token',entry->>'token');
    begin
      perform public.fishing_admin('delete_content',cmd-'confirmation');
      raise exception 'confirmation missing %',s;
    exception when others then if sqlerrm<>'INVALID_INPUT' then raise;end if;end;
    perform set_config('request.jwt.claim.sub',m::text,true);
    begin
      perform public.fishing_admin('delete_content',cmd);
      raise exception 'moderator removal %',s;
    exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
    perform set_config('request.jwt.claim.sub',a::text,true);
    perform public.fishing_admin('delete_content',cmd);
    perform public.fishing_admin('delete_content',cmd);
    if exists(select from fishing_private.console_catalog x where x.section=s and x.id=k)
      or not exists(select from fishing_private.console_actions x where x.request_id=(cmd->>'request_id')::uuid and x.actor=a and x.section=s)
      then raise exception 'delete/audit missing %',s;end if;
    if s='reports' and not exists(select from public.comments where id=c and deleted_at is null)
      then raise exception 'target affected';end if;
  end loop;
  perform public.fishing_read('feed','{}');
end $test$;
rollback;
