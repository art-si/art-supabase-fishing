-- Entirely synthetic. No changes to users, comments settings or real queues survive this test.
begin;
do $test$
declare
  writer uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); voter uuid:=gen_random_uuid();
  tag text:='筛选'||left(writer::text,8); lead_name text:=tag||'线索';
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  d uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
  water_id uuid:=gen_random_uuid(); w_case uuid; result jsonb; opts jsonb; r jsonb; p uuid:=gen_random_uuid();
begin
  insert into auth.users(id,phone,phone_confirmed_at)
    select x,'test-'||x::text,now() from unnest(array[writer,reviewer,voter]) x;
  insert into fishing_private.moderators(user_id) values(reviewer);
  insert into fishing_private.site_owners(user_id) values(reviewer);
  perform set_config('request.jwt.claim.sub',writer::text,true);
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status,precision,fishing_status,created_at)
    select x,writer,tag||i,'杭州市','自然水域',case when x=b then '水质很好，停车方便' else '测试说明' end,current_date,
      case when x=f then 'private' else 'public' end,'published',case when x=e then 'hidden' else 'exact' end,
      case when x=d then 'prohibited' else 'allowed' end,now()+i*interval '1 minute'
    from unnest(array[a,b,c,d,e,f]) with ordinality as spots(x,i);
  insert into public.spot_locations(spot_id,longitude,latitude,access_note)
    select x,120+case when x=a then 0.00022 when x=b then 0.00021 else 0.0002 end,30,''
    from unnest(array[a,b,c,d,e,f]) x;
  insert into public.fishing_spot_leads(city,name,card,catalog_status,verified_at,valid_until)
    values('杭州市',lead_name,jsonb_build_object('name',lead_name,'city','杭州市','labels','{}'::jsonb,
      'sourcePosition','{"longitude":120,"latitude":30}'::jsonb,'source','{}'::jsonb,'waterType','自然水域'),'published',now(),now()+interval '1 day');
  insert into fishing_private.spot_reactions(target,kind,user_id)
    select 'spot:'||x,'like',voter from unnest(array[a,b,c,d,e,f]) x;
  insert into fishing_private.spot_reactions(target,kind,user_id)
    values('lead:杭州市|'||lead_name,'like',writer),('lead:杭州市|'||lead_name,'like',voter),('spot:'||a,'like',writer);
  insert into public.water_reports(id,owner_id,category,province,city,district,observed_at,
    location_label,description,longitude,latitude,consent_version,signature)
    values(water_id,writer,'electric','浙江省','杭州市','西湖区',now(),'个人位置','不共享的描述',120.14,30.24,'2026-11-19-water-v1','fixture');
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    values(p,writer,tag,'正文','experience',current_date,'public','published');
  update public.posts set status='published' where id=p and status='pending';
  insert into public.content_reports(reporter_id,target_type,target_id,reason) values(voter,'post',p,tag);
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  opts:=jsonb_build_object('section','spots','include_leads',true,'include_related',true,'keyword',tag,
    'origin',jsonb_build_object('longitude',120,'latitude',30,'city','杭州市','crs','GCJ-02'));
  result:=public.fishing_admin('list',opts);
  r:=result->'records';
  if (result->>'total')::int<>6 or r#>>'{0,kind}' is distinct from 'lead' or r#>>'{1,id}' is distinct from c::text
    or r#>>'{2,id}' is distinct from b::text or r#>>'{3,id}' is distinct from a::text or r#>>'{4,id}' is distinct from e::text
    or r#>>'{5,id}' is distinct from d::text or r#>>'{5,water,rank_likes}' is distinct from '0'
    or r#>>'{4,water,distance_m}' is not null or r#>>'{2,water,rank}' is distinct from '3' or r#>>'{3,water,rank}' is not null
    or r::text ~ 'longitude|latitude|board_order|catalog_actor' then raise exception 'Mixed order: %',r; end if;
  result:=public.fishing_admin('list',opts||'{"kind":"spot","current":2,"size":1}');
  if result#>>'{records,0,id}' is distinct from b::text or result#>>'{records,0,water,rank}' is distinct from '2'
    or result->>'total'<>'5' then raise exception 'Filtered pagination';end if;
  if public.fishing_admin('list',opts||'{"kind":"lead"}')->>'total'<>'1'
    or public.fishing_admin('list',opts-'include_leads')->>'total'<>'5' then raise exception 'Kind filter';end if;
  if fishing_private.spot_label_count('水质很好，停车方便')<>2 or fishing_private.spot_label_count('听说停车方便？水质不好')<>0
    then raise exception 'Local label rules';end if;
  update public.spot_locations set longitude=120.00020 where spot_id=b;
  if public.fishing_admin('list',opts)#>>'{records,1,id}' is distinct from b::text then raise exception 'Recommendation tiebreaker';end if;
  opts:=jsonb_build_object('section','reports','include_water',true,'keyword',tag);
  if public.fishing_admin('list',opts)->>'total'<>'1' then raise exception 'Private report leaked';end if;
  insert into fishing_private.water_cases(report_id,category,province,city,district,observed_at,summary)
    values(water_id,'electric','浙江省','杭州市','西湖区',now(),tag) returning id into w_case;
  result:=public.fishing_admin('list',opts);
  if result->>'total'<>'2' or not exists(select 1 from jsonb_array_elements(result->'records') it
      where it->>'kind'='water_case' and it#>>'{water_case,id}'=w_case::text)
    or result::text ~ '个人位置|不共享的描述|longitude|latitude|report_id|reporter_id|owner_id'
    or result::text like '%'||voter::text||'%' or public.fishing_admin('list',opts-'include_water')->>'total'<>'1'
    or public.fishing_admin('list',opts||'{"kind":"post"}')->>'total'<>'1' then raise exception 'Shared case scope'; end if;
  perform public.fishing_admin('overview','{}');
end $test$;
rollback;
