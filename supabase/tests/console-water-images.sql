-- Only synthetic metadata. No Storage writes or real accounts.
begin;
do $test$
declare
  author uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
  spot uuid:=gen_random_uuid(); hidden uuid:=gen_random_uuid();
  cover uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); staged uuid:=gen_random_uuid();
  tag text:='图测'||left(spot::text,8); frame text:=repeat('a',64)||'.jpg';
  opts jsonb:=jsonb_build_object('section','spots','include_leads',true,'keyword',tag);
  lead_id text:=jsonb_build_array('杭州市',tag)::text;
  rows jsonb; detail jsonb;
begin
  insert into auth.users(id) values(author),(reviewer);
  insert into fishing_private.moderators(user_id) values(reviewer);
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status,precision)
    values(spot,author,tag,'杭州市','自然水域','测试',current_date,'public','published','exact'),
      (hidden,author,tag||'私密','杭州市','自然水域','测试',current_date,'private','published','hidden');
  insert into public.spot_locations(spot_id,longitude,latitude,access_note) values(spot,120.01,30,'');
  insert into public.media_assets(id,owner_id,path,kind,size,width,height,spot_id,sort_order,is_staged)
    select id,author,author::text||'/'||id::text||'.jpg','image',300,200,300,spot,ord,id=staged
    from (values(second,1),(cover,0),(staged,2)) photos(id,ord);
  insert into public.fishing_spot_leads(city,name,card,catalog_status,verified_at,valid_until)
    values('杭州市',tag,jsonb_build_object('name',tag,'city','杭州市','labels','{}'::jsonb,
      'sourcePosition','{"longitude":120.1,"latitude":30}'::jsonb,
      'source','{"url":"https://example.org/video"}'::jsonb,'waterType','自然水域',
      'catchFrame',jsonb_build_object('key',frame,'sourceUrl','https://example.org/video','seconds',30)),
      'published',now(),now()+interval '1 day');
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  rows:=public.fishing_admin('list',opts)->'records';
  if jsonb_array_length(rows)<>2 or rows::text ~ 'distance_m|longitude|latitude|sourceUrl' or
    not exists(select from jsonb_array_elements(rows) r where r->>'kind'='lead' and r#>>'{water,frame_key}'=frame) or
    not exists(select from jsonb_array_elements(rows) r where r->>'kind'='spot' and jsonb_array_length(r->'media')=2
      and r#>>'{media,0,path}'=author::text||'/'||cover::text||'.jpg'
      and r#>>'{media,1,path}'=author::text||'/'||second::text||'.jpg') then
    raise exception 'Wrong list visibility or photo order';
  end if;
  detail:=public.fishing_admin('item',jsonb_build_object('section','leads','id',lead_id));
  if detail#>>'{water,frame_key}' is distinct from frame then raise exception 'Missing lead frame'; end if;
  update public.fishing_spot_leads set card=jsonb_set(card,'{source,url}','"https://example.org/changed"')
    where city='杭州市' and name=tag;
  rows:=public.fishing_admin('list',opts||'{"origin":{"longitude":120,"latitude":30,"crs":"GCJ-02"}}')->'records';
  if rows::text ~ 'frame_key|longitude|latitude' or rows#>>'{0,water,distance_m}' is distinct from '1000'
    then raise exception 'Unexpected frame or distance'; end if;
end $test$;
rollback;
