-- Fishing only. Project the same public spot facts as H5, never return a location or an access note.
insert into fishing_private.dict_type(code,name,editable,sort,directory) values
 ('spotTag','钓位标签',false,240,'钓位与水域'),
 ('zoneFeedback','禁钓反馈',false,250,'钓位与水域');
insert into fishing_private.dictionary(code,value,label,sort) values
 ('spotTag','catch','鱼情好',10),('spotTag','quiet','人少',20),('spotTag','setting','环境好',30),
 ('spotTag','parking','停车方便',40),('spotTag','family','适合亲子',50),
 ('zoneFeedback','can_fish','可以垂钓',10),('zoneFeedback','cannot_fish','仍需禁钓',20),
 ('fishingDecision','create_spot','新增钓位',280);

create function fishing_private.console_waters(scope text, origin jsonb)
returns table(entity text, facts jsonb) language plpgsql stable set search_path='' as $$
declare lng float8; lat float8;
begin
  if scope not in ('spots','leads') then return; end if;
  if origin is not null and origin <> 'null'::jsonb then
    if origin->>'crs' is distinct from 'GCJ-02' or jsonb_typeof(origin->'longitude') is distinct from 'number'
      or jsonb_typeof(origin->'latitude') is distinct from 'number' then raise exception 'INVALID_INPUT';end if;
    lng:=(origin->>'longitude')::float8;lat:=(origin->>'latitude')::float8;
    if not(lng between -180 and 180 and lat between -85 and 85) then raise exception 'INVALID_INPUT';end if;
  end if;
  return query
    with entries as (
      select s.id::text k,'spot:'||s.id target,s.name,s.city,s.water_type,s.species,s.fee_note,s.observed_on::text observed,
        s.fishing_status recorded,s.status='published' active,s.created_at,
        case when s.precision='exact' then l.longitude when s.precision='area' then round(l.longitude::numeric/.02)*.02 end x,
        case when s.precision='exact' then l.latitude when s.precision='area' then round(l.latitude::numeric/.02)*.02 end y,
        null::jsonb tags,null::text source_name
      from public.fishing_spots s left join public.spot_locations l on l.spot_id=s.id and lng is not null
        and s.status='published' and s.precision<>'hidden' and fishing_private.can_view_spot(s.id)
      where scope='spots' and s.audience='public' and s.status<>'deleted'
      union all
      select jsonb_build_array(a.city,a.name)::text,'lead:'||a.city||'|'||a.name,
        coalesce(nullif(a.card->>'displayName',''),a.name),a.city,a.card->>'waterType','','',a.card->>'sourceDate',
        null,a.catalog_status='published' and a.valid_until>now(),a.verified_at,b.longitude,b.latitude,
        a.card->'labels',a.card#>>'{source,title}'
      from public.fishing_spot_leads a left join fishing_private.spot_lead_points b
        on b.city=a.city and b.name=a.name and lng is not null and a.catalog_status='published' and a.valid_until>now()
      where scope='leads'
    ), stats as materialized (
      select e.*,fishing_private.community_spot_summary(target,auth.uid()) info,
        case when x is not null and y is not null and lat is not null then
          round((12742000*asin(sqrt(least(1,power(sin(radians(y-lat)/2),2)
            +cos(radians(lat))*cos(radians(y))*power(sin(radians(x-lng)/2),2))))/100)::numeric)*100 end meters
      from entries e
    ), ranked as (
      select t.*,case when info->>'status'='prohibited' then 'prohibited'
        when info->>'status'='open' then 'allowed' else recorded end effective from stats t
    ), scored as (
      select r.*,case when active and effective is distinct from 'prohibited'
          then (info->>'rank_likes')::int else 0 end score from ranked r
    ), board as (
      select a.*,row_number() over(order by score desc, meters asc nulls last,created_at desc nulls last,k) pos from scored a
    )
    select k,jsonb_strip_nulls(jsonb_build_object(
      'name',name,'city',city,'water_type',water_type,'species',species,'fee_note',fee_note,
      'observed_on',observed,'fishing_status',effective,'recorded',recorded,'feedback',info->>'status',
      'liked',info->'liked','saved',info->'saved','target',target,'likes',info->'likes','rank_likes',score,'comments',info->'comments',
      'rank',case when score>0 then pos end,'distance_m',meters,
      'tags',tags,'source_name',source_name))
    from board;
end $$;
revoke all on function fishing_private.console_waters(text,jsonb) from public,anon,authenticated;

-- The existing write path owns phone verification, media, idempotency, location and prohibited-area checks.
create function fishing_private.console_create_spot(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare saved jsonb; spot_key uuid:=(p->>'id')::uuid; actor_id uuid:=auth.uid();
begin
  perform 1 from fishing_private.site_owners where user_id=actor_id for key share;
  if not found then raise exception 'FORBIDDEN';end if;
  if p->>'audience' is distinct from 'public' or p->>'precision' is distinct from 'exact'
     or p->>'fishing_status' is distinct from 'allowed' or spot_key is null
     or jsonb_typeof(p->'latitude') is distinct from 'number' or jsonb_typeof(p->'longitude') is distinct from 'number'
     or not ((p->>'longitude')::float8 between 72 and 137 and (p->>'latitude')::float8 between 3 and 55)
     or not exists(select from fishing_private.dictionary where code='waterType' and status='1' and value=p->>'water_type')
     or (coalesce(p->>'fee_note','')<>'' and not exists(select from fishing_private.dictionary
       where code='spotFee' and status='1' and value=p->>'fee_note'))
     or exists(select from unnest(string_to_array(p->>'species','、')) as fish(v) where not exists(
       select from fishing_private.dictionary where code='fishSpecies' and status='1' and value=fish.v))
     then raise exception 'INVALID_INPUT';end if;
  saved:=fishing_private.write_api('save_spot',p);
  if saved->>'id' is distinct from spot_key::text then raise exception 'REVIEW_CONFLICT';end if;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(spot_key,actor_id,'spots',spot_key::text,'create_spot','通过水域地图新增共享钓位','new')
    on conflict(request_id) do nothing;
  if not exists(select from fishing_private.console_actions where request_id=spot_key and actor=actor_id
     and decision='create_spot' and section='spots' and console_actions.target=spot_key::text)
     then raise exception 'REVIEW_CONFLICT';end if;
  return jsonb_build_object('id',spot_key,'ok',true);
end $$;
revoke all on function fishing_private.console_create_spot(jsonb) from public,anon,authenticated;

-- Patch only the dispatch/projection points. Fail closed if a concurrent migration changed an anchor.
do $migration$
declare body text:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure); next_body text;
begin
  next_body:=replace(body,$old$  if action='list' then$old$,$new$  if action='create_spot' and s='spots' then
    if not owner_access then raise exception 'FORBIDDEN';end if;
    return fishing_private.console_create_spot(payload-'section');
  end if;
  if action='list' then$new$);
  if body=next_body then raise exception 'console_api anchor 1 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$select c.id,c.kind,left(c.title,200) title,$old$,$new$select c.id,c.kind,w.facts water,left(coalesce(w.facts->>'name',c.title),200) title,$new$);
  if body=next_body then raise exception 'console_api anchor 2 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$      where c.section=s and (states$old$,$new$      left join fishing_private.console_waters(s,payload->'origin') w on w.entity=c.id
      where c.section=s
        and (s not in ('spots','leads') or (
          (nullif(payload->>'water_type','') is null or w.facts->>'water_type'=payload->>'water_type')
          and (nullif(payload->>'fishing_status','') is null or w.facts->>'fishing_status'=payload->>'fishing_status')))
        and (s<>'comments' or nullif(payload->>'topic','') is null or exists(
           select from public.comments cm where cm.id::text=c.id and 'post:'||cm.post_id=payload->>'topic'))
        and (s<>'discussions' or nullif(payload->>'topic','') is null or exists(
           select from fishing_private.spot_discussions d where d.id::text=c.id and d.target=payload->>'topic'))
        and (states$new$);
  if body=next_body then raise exception 'console_api anchor 3 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$c.title,c.summary,p.nickname,p.handle$old$,$new$c.title,c.summary,p.nickname,p.handle,w.facts->>'name',w.facts->>'species'$new$);
  if body=next_body then raise exception 'console_api anchor 4 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$  if s in ('posts','spots','comments') then$old$,$new$  if s='spots' then
    return fishing_private.review_item('spot',k::uuid)||jsonb_build_object('water',
      (select w.facts from fishing_private.console_waters(s,payload->'origin') w where w.entity=k));
  end if;
  if s in ('posts','comments') then$new$);
  if body=next_body then raise exception 'console_api anchor 5 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$    select output||jsonb_build_object('source',l.card$old$,$new$    select output||jsonb_build_object('water',
      (select w.facts from fishing_private.console_waters(s,payload->'origin') w where w.entity=k),
      'title',coalesce(nullif(l.card->>'displayName',''),l.name),'body',l.card->>'evidence','source',l.card$new$);
  if body=next_body then raise exception 'console_api anchor 6 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$case when owner_access and s='users' then jsonb_build_object('avatar_path'$old$,$new$case
          when s='comments' then jsonb_build_object('topic',(select 'post:'||cm.post_id from public.comments cm where cm.id=t.id::uuid))
          when s='discussions' then jsonb_build_object('topic',(select d.target from fishing_private.spot_discussions d where d.id=t.id::uuid))
          when s='posts' then (select jsonb_build_object(
            'topic','post:'||t.id,'species',p.species,'method',p.method,'post_topic',p.topic,
            'likes',(select count(*) from public.post_likes x where x.post_id=p.id),
            'liked',exists(select from public.post_likes x where x.post_id=p.id and x.user_id=uid),
            'saved',exists(select from public.post_bookmarks x where x.post_id=p.id and x.user_id=uid),
            'comments',(select count(*) from public.comments x where x.post_id=p.id and x.deleted_at is null and x.status='published'),
            'photos',(select count(*) from public.media_assets m where m.post_id=p.id and not m.is_staged and m.kind='image'),
            'videos',(select count(*) from public.media_assets m where m.post_id=p.id and not m.is_staged and m.kind='video')
          ) from public.posts p where p.id=t.id::uuid)
          when owner_access and s='users' then jsonb_build_object('avatar_path'$new$);
  if body=next_body then raise exception 'console activity anchor changed'; end if;
  body:=next_body;
  execute body;
end $migration$;

-- Patch only the dispatch/projection points. Fail closed if a concurrent migration changed an anchor.
do $migration$
declare body text:=pg_get_functiondef('fishing_private.manage_content(text,jsonb)'::regprocedure); next_body text;
begin
  next_body:=replace(body,$old$'fee_note',coalesce(fields->>'fee_note',''));$old$,$new$'fee_note',coalesce(fields->>'fee_note',''));
      if s='spots' then
        fields:=fields||jsonb_build_object('fishing_status',original->>'fishing_status','species',original->>'species');
      end if;$new$);
  if body=next_body then raise exception 'manage_content anchor 1 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$when 'fee_note' then 0$old$,$new$when 'species' then 0 when 'fee_note' then 0$new$);
  if body=next_body then raise exception 'manage_content anchor 2 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$when 'fee_note' then 200$old$,$new$when 'species' then 60 when 'fee_note' then 200$new$);
  if body=next_body then raise exception 'manage_content anchor 3 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$    if submitted ? 'water_type'$old$,$new$    if (submitted ? 'fishing_status' and submitted->>'fishing_status' not in ('allowed','prohibited'))
      or (submitted ? 'fee_note' and submitted->>'fee_note'<>'' and submitted->>'fee_note' is distinct from fields->>'fee_note'
        and not exists(select from fishing_private.dictionary where code='spotFee' and status='1' and value=submitted->>'fee_note'))
      or (submitted ? 'species' and submitted->>'species' is distinct from fields->>'species'
        and exists(select from unnest(string_to_array(submitted->>'species','、')) fish(v)
        where not (fish.v=any(string_to_array(fields->>'species','、')))
          and not exists(select from fishing_private.dictionary where code='fishSpecies' and status='1' and value=fish.v)))
      then raise exception 'INVALID_INPUT';end if;
    if submitted ? 'water_type'$new$);
  if body=next_body then raise exception 'manage_content anchor 4 changed';end if;
  body:=next_body;
  next_body:=replace(body,$old$water_type=submitted->>'water_type',fee_note=submitted->>'fee_note' where id=target_id_value;$old$,$new$water_type=submitted->>'water_type',fee_note=submitted->>'fee_note',species=submitted->>'species',
          fishing_status=submitted->>'fishing_status' where id=target_id_value;$new$);
  if body=next_body then raise exception 'manage_content anchor 5 changed';end if;
  body:=next_body;
  execute body;
end $migration$;
