-- The mobile order is applied before paging. Do not expose precise distances or hidden coordinates.
set local lock_timeout='5s';
-- Mirror the deterministic H5 spot-label rules. No external requests and no derived labels in the response.
create function fishing_private.spot_label_count(description text) returns integer
language sql immutable set search_path='' as $$
  with source as (
    select left(btrim(regexp_replace(coalesce(description,''),'https?://[^\s，。；！？、（）【】“”<>]+','','g')),700) body
  ), patterns(positive,negative) as (values
    ('鱼(?:情|口|获)(?:很|挺|真|比较)?(?:好|不错)|连[竿杆]|上鱼(?:真|特别|很|挺)?多|鱼(?:真|特别|很|挺)?多',
     '鱼(?:情|口|获)(?:不好|不佳|不多|很少|很差|差|慢|一般)|鱼(?:不好钓|不多|很少)|没(?:有)?口|没上鱼|空军|小(?:杂)?鱼多'),
    ('(?:人|钓友)(?:很|挺|比较|较|特别|非常)?少|没(?:有)?多少人|几乎(?:没(?:有)?人|无人)|不拥挤|空位不少',
     '(?:人|钓友)(?:不算少|不少|很多|挺多|特别多|太多|多)|(?:很多|好多人|许多)(?:人|钓友)|坐满|爆满|拥挤'),
    ('环境(?:很|挺|真|比较)?(?:好|不错)|(?:水|岸|岸边|岸上)(?:很|挺|真|比较)?干净|水(?:质)?(?:很|挺|真|比较)?(?:清澈|清亮)|水清(?:岸净|[，。！、\s]|$)|水质(?:很|挺)?(?:好|不错)|风景(?:很|挺)?(?:好|不错|优美)',
     '环境(?:不太|不|很差|差)|水(?:质)?(?:很脏|发臭|浑浊|太浑)|垃圾(?:很多|多|遍地)|遍地垃圾|岸边(?:很脏|脏乱)'),
    ('停车(?:很|挺)?(?:方便|便利)|有(?:专用|免费)?停车场|车位(?:很多|充足)',
     '停车难|停车(?:不便|不方便|受限)|无法停车|没有停车场|没有车位'),
    ('适合(?:亲子|带娃|遛娃)|亲子(?:活动|设施|游乐|体验|钓鱼|垂钓)|儿童游乐区',
     '不适合(?:儿童|亲子|带娃)|儿童(?:禁止|不得)入内|谢绝儿童')
  )
  select count(*)::int from patterns,source
    where replace(body,'不拥挤','') !~ negative
      and exists(select 1 from regexp_matches(body,'[^。！？?！；;\n\r]+[。！？?!；;]?','g') m
        where length(btrim(m[1]))<=90 and m[1] !~ '[?？]|听说|据说|希望|要是|如果|想找|不知道|不确定|有没有|有无|是否'
        and m[1] ~ positive
        and left(m[1],regexp_instr(m[1],positive)-1) !~ '(没有|并不|不太|不是|不算|不|未|没)[一-鿿]{0,3}$')
$$;
revoke all on function fishing_private.spot_label_count(text) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION fishing_private.console_waters(scope text, origin jsonb)
 RETURNS TABLE(entity text, facts jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare lng float8; lat float8;
begin
  if scope not in ('spots','leads','board') then return; end if;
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
        null::jsonb tags,null::text source_name,
        case when s.status='published' and s.precision<>'hidden' and s.fishing_status is distinct from 'prohibited'
          and coalesce(s.description,'') !~ '禁止(在此|下竿|钓鱼|垂钓|靠近)|谢绝垂钓|不让钓|(?<![非解])禁钓'
          then 1+fishing_private.spot_label_count(s.description)+
            case when regexp_replace(s.city,'市$','')=regexp_replace(nullif(origin->>'city',''),'市$','') then 4 else 0 end
          else 0 end recommendation
      from public.fishing_spots s left join public.spot_locations l on l.spot_id=s.id and lng is not null
        and s.status='published' and s.precision<>'hidden' and fishing_private.can_view_spot(s.id)
      where scope in ('spots','board') and s.audience='public' and s.status<>'deleted'
      union all
      select jsonb_build_array(a.city,a.name)::text,'lead:'||a.city||'|'||a.name,
        coalesce(nullif(a.card->>'displayName',''),a.name),a.city,a.card->>'waterType','','',a.card->>'sourceDate',
        null,a.catalog_status='published' and a.valid_until>now(),a.verified_at,b.longitude,b.latitude,
        a.card->'labels',a.card#>>'{source,title}',
        case when a.catalog_status='published' and a.valid_until>now() then
          6+(select count(*)::int from jsonb_object_keys(a.card->'labels')) else 0 end
      from public.fishing_spot_leads a left join fishing_private.spot_lead_points b
        on b.city=a.city and b.name=a.name and lng is not null and a.catalog_status='published' and a.valid_until>now()
      where scope in ('leads','board')
    ), stats as materialized (
      select e.*,fishing_private.community_spot_summary(target,auth.uid()) info,
        case when x is not null and y is not null and lat is not null then
          12742017.6*asin(sqrt(least(1,power(sin(radians(y-lat)/2),2)
            +cos(radians(lat))*cos(radians(y))*power(sin(radians(x-lng)/2),2)))) end meters
      from entries e
    ), ranked as (
      select t.*,case when info->>'status'='prohibited' then 'prohibited'
        when info->>'status'='open' then 'allowed' else recorded end effective from stats t
    ), scored as (
      select r.*,case when active and effective is distinct from 'prohibited'
          then (info->>'rank_likes')::int else 0 end score from ranked r
    ), board as (
      select a.*,row_number() over(order by score desc, meters asc nulls last,recommendation desc,created_at desc nulls last,k desc) pos from scored a
    )
    select k,jsonb_strip_nulls(jsonb_build_object(
      'name',name,'city',city,'water_type',water_type,'species',species,'fee_note',fee_note,
      'observed_on',observed,'fishing_status',effective,'recorded',recorded,'feedback',info->>'status',
      'liked',info->'liked','saved',info->'saved','target',target,'likes',info->'likes','rank_likes',score,'comments',info->'comments',
      'board_order',pos,'rank',case when score>0 and pos<=3 then pos end,'distance_m',round(meters::numeric/100)*100,
      'tags',tags,'source_name',source_name))
    from board;
end $function$;
revoke all on function fishing_private.console_waters(text,jsonb) from public,anon,authenticated,service_role;

-- Keep the original permission checks, column redaction and single-queue defaults for old clients.
do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$pg integer; lim integer;$old$,$new$water_scope text:=s;
  pg integer; lim integer;$new$],
    [$old$from fishing_private.console_catalog c where c.section=any(pages)$old$,$new$from (select section,state,created_at from fishing_private.console_catalog
              union all select 'reports',wc.status,wc.created_at
                from fishing_private.water_cases wc join public.water_reports wr on wr.id=wc.report_id
                where wr.status='saved' and 'reports'=any(pages)) c where c.section=any(pages)$new$],
    [$old$  if action='list' then$old$,$new$  if s in ('spots','leads') and 'spots'=any(pages) and 'leads'=any(pages) then water_scope:='board'; end if;
  if action='list' then$new$],
    [$old$select c.id,c.kind,w.facts water,$old$,$new$select c.id,c.kind,c.water_case,w.facts water,$new$],
    [$old$from fishing_private.console_catalog c left join public.profiles p on p.id=c.author_id$old$,$new$from (select cc.*,null::jsonb water_case from fishing_private.console_catalog cc
        union all
        select 'reports',wc.id::text,'water_case',wc.summary,
          concat_ws(' ',wc.category,wc.province,wc.city,wc.district,wc.resolution),
          null::uuid,wc.status,wc.created_at,wc.revision,fishing_private.water_case_json(wc,wr.owner_id=uid)
        from fishing_private.water_cases wc join public.water_reports wr on wr.id=wc.report_id
        where s='reports' and payload->'include_water'='true'::jsonb and wr.status='saved'
          and nullif(payload->>'kind','') is null
      ) c left join public.profiles p on p.id=c.author_id$new$],
    [$old$left join fishing_private.console_waters(s,payload->'origin') w on w.entity=c.id
      where c.section=s$old$,$new$left join fishing_private.console_waters(water_scope,payload->'origin') w on w.entity=c.id and c.section in ('spots','leads')
      where (c.section=s or (s='spots' and c.section=any(pages) and (
        (payload->'include_leads'='true'::jsonb and c.section='leads') or
        (payload->'include_related'='true'::jsonb and c.section in ('discussions','zones','official')))))$new$],
    [$old$select * from filtered order by created_at desc nulls last,id desc limit lim offset (pg-1)*lim$old$,$new$select x.*, row_number() over(sorted) slot from filtered x
      window sorted as (order by (x.water->>'board_order')::bigint nulls last,x.created_at desc nulls last,x.id desc,x.kind)
      order by slot limit lim offset (pg-1)*lim$new$],
    [$old$(to_jsonb(t)-'catalog_actor') ||$old$,$new$(to_jsonb(t)-'catalog_actor'-'slot'-'water_case') ||
        case when t.water_case is not null then jsonb_build_object('water_case',t.water_case)
          when t.water is not null then jsonb_build_object('water',(t.water-'rank'-'board_order')||
            case when t.slot<=3 and (t.water->>'rank_likes')::int>0 then jsonb_build_object('rank',t.slot)
              else '{}'::jsonb end)
          else '{}'::jsonb end ||$new$],
    [$old$when s in ('comments','discussions') then fishing_private.console_thread_payload(s,t.id::uuid)$old$,$new$when s='spots' and t.kind in ('discussion','reply') then fishing_private.console_thread_payload('discussions',t.id::uuid)
          when s in ('comments','discussions') then fishing_private.console_thread_payload(s,t.id::uuid)$new$],
    [$old$order by t.created_at desc nulls last,t.id desc) from page t$old$,$new$order by t.slot) from page t$new$],
    [$old$select w.facts from fishing_private.console_waters(s,payload->'origin') w where w.entity=k));$old$,$new$select w.facts-'board_order' from fishing_private.console_waters(water_scope,payload->'origin') w where w.entity=k));$new$],
    [$old$select w.facts from fishing_private.console_waters(s,payload->'origin') w where w.entity=k),$old$,$new$select w.facts-'board_order' from fishing_private.console_waters(water_scope,payload->'origin') w where w.entity=k),$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected console_api definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;
