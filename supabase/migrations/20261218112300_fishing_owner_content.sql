-- Only shared catalog entries may be edited. Never return personal coordinates,
-- reporter IDs or draft attachment paths through the owner form.
set local lock_timeout='5s';
create function fishing_private.manage_content(op text, input jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  uid uuid:=auth.uid(); s text:=input->>'section'; k text:=input->>'id'; target_id_value uuid;
  item fishing_private.console_catalog; original jsonb; fields jsonb; submitted jsonb:=input->'fields';
  note text:=btrim(input->>'reason'); rid uuid:=(input->>'request_id')::uuid;
  stamp text; key_name text; min_len integer; max_len integer; is_post boolean;
  object_kind text; prior fishing_private.console_actions; topic_key text;
begin
  perform 1 from fishing_private.site_owners where user_id=uid for key share;
  if not found or not fishing_private.account_active() then raise exception 'FORBIDDEN';end if;
  if s is null or s not in ('posts','comments','reports','spots','updates','discussions','zones','official','leads')
    or op is null or op not in ('content_form','edit_content','delete_content')
    or coalesce(length(k),0) not between 1 and 350 then raise exception 'INVALID_INPUT';end if;
  if op<>'content_form' then
    if rid is null or coalesce(length(note),0) not between 1 and 500 or
      (op='delete_content' and input->>'confirmation' is distinct from '删除') then raise exception 'INVALID_INPUT';end if;
    perform pg_advisory_xact_lock(hashtextextended('content:'||rid,0));
    select * into prior from fishing_private.console_actions where request_id=rid;
    if found then
      if prior.actor=uid and prior.section=s and prior.target=k and prior.decision=op and prior.reason=note
        then return jsonb_build_object('ok',true);end if;
      raise exception 'REVIEW_CONFLICT';
    end if;
  end if;

  -- The catalog is also the visibility boundary for hidden, private and withdrawn material.
  select * into item from fishing_private.console_catalog c where c.section=s and c.id=k;
  if not found then raise exception 'NOT_FOUND';end if;
  if s not in ('official','leads') then target_id_value:=k::uuid;end if;
  object_kind:=item.kind;
  is_post:=s='posts' or (s='updates' and item.kind='post');
  if s in ('posts','spots','updates') then
    if is_post then
      select to_jsonb(p) into original from public.posts p where p.id=target_id_value and p.audience='public' and p.status<>'deleted' for update;
    else
      select to_jsonb(f) into original from public.fishing_spots f where f.id=target_id_value and f.audience='public' and f.status<>'deleted' for update;
    end if;
    if s='updates' then
      if original->>'status' is distinct from 'published' then raise exception 'NOT_FOUND';end if;
      select to_jsonb(u) into original from fishing_private.content_updates u
        where u.target_id=target_id_value and u.target_type=item.kind and u.status='pending' for update;
      fields:=original->'fields';
    else fields:=original;
    end if;
    if is_post then
      fields:=jsonb_build_object('title',coalesce(fields->>'title',''),'body',coalesce(fields->>'body',''));
    else
      fields:=jsonb_build_object('name',fields->>'name','description',coalesce(fields->>'description',''),
        'water_type',fields->>'water_type','fee_note',coalesce(fields->>'fee_note',''));
    end if;
  elsif s='comments' then
    select to_jsonb(c) into original from public.comments c join public.posts p on p.id=c.post_id
      where c.id=target_id_value and c.deleted_at is null and p.status<>'deleted' and p.audience='public' for update of c;
    fields:=jsonb_build_object('body',original->>'body');
  elsif s='discussions' then
    select to_jsonb(d) into original from fishing_private.spot_discussions d
      where d.id=target_id_value and fishing_private.community_target_visible(d.target) for update;
    fields:=jsonb_build_object('body',original->>'body');
  elsif s='reports' then
    select to_jsonb(r) into original from public.content_reports r where r.id=target_id_value for update;
    fields:=jsonb_build_object('report_reason',original->>'reason');
    if original->>'status'<>'pending' then fields:=fields||jsonb_build_object('resolution',original->>'resolution');end if;
  elsif s='zones' then
    select to_jsonb(z) into original from public.fishing_zone_reports z where z.id=target_id_value and z.status<>'withdrawn' for update;
    fields:=jsonb_build_object('zone_title',original->>'title','zone_description',original->>'description');
  elsif s='official' then
    select to_jsonb(z) into original from public.fishing_official_zones z where z.id=k for update;
    fields:=jsonb_build_object('notice_title',original->>'title','notice_description',original->>'description');
  elsif s='leads' then
    select to_jsonb(l) into original from public.fishing_spot_leads l where l.city=(k::jsonb->>0) and l.name=(k::jsonb->>1) for update;
    fields:=jsonb_build_object('display_name',coalesce(nullif(original#>>'{card,displayName}',''),original->>'name'),
      'setting',coalesce(original#>>'{card,labels,setting}',''));
  end if;
  if original is null then raise exception 'NOT_FOUND';end if;
  select * into item from fishing_private.console_catalog c where c.section=s and c.id=k and c.kind=object_kind;
  if not found then raise exception 'REVIEW_CONFLICT';end if;
  stamp:=md5(jsonb_build_array(s,k,original,fishing_private.console_token(s,k,item.state,item.revision))::text);
  if op='content_form' then
    return jsonb_build_object('id',k,'section',s,'token',stamp,'fields',fields,'status',item.state,'kind',item.kind);
  end if;
  if input->>'token' is distinct from stamp then raise exception 'REVIEW_CONFLICT';end if;

  if op='edit_content' then
    if jsonb_typeof(submitted) is distinct from 'object' or not (submitted ?& array(select jsonb_object_keys(fields)))
      or submitted - array(select jsonb_object_keys(fields)) <> '{}'::jsonb then raise exception 'INVALID_INPUT';end if;
    for key_name in select jsonb_object_keys(fields) loop
      min_len:=case key_name
        when 'zone_title' then 2 when 'notice_title' then 2 when 'zone_description' then 10 when 'notice_description' then 10
        when 'body' then case when s in ('comments','discussions') then 1 else 0 end
        when 'title' then 0 when 'description' then 0 when 'fee_note' then 0 when 'setting' then 0 else 1 end;
      max_len:=case key_name
        when 'body' then case when s in ('comments','discussions') then 500 else 2000 end
        when 'title' then 60 when 'name' then 60 when 'description' then 1000 when 'water_type' then 30
        when 'fee_note' then 200 when 'zone_title' then 80 when 'notice_title' then 160
        when 'zone_description' then 1000 when 'notice_description' then 3000 when 'display_name' then 120 else 500 end;
      if jsonb_typeof(submitted->key_name) is distinct from 'string' or length(btrim(submitted->>key_name)) not between min_len and max_len
        or length(submitted->>key_name)>max_len then raise exception 'INVALID_INPUT';end if;
    end loop;
    if submitted=fields then raise exception 'NO_CHANGES'; end if;
    if submitted ? 'water_type' and submitted->>'water_type' is distinct from fields->>'water_type'
      and not exists(select from fishing_private.dictionary where code='waterType' and status='1' and dictionary.value=submitted->>'water_type')
      then raise exception 'INVALID_INPUT';end if;
    case s
      when 'posts' then
        update public.posts set title=submitted->>'title',body=submitted->>'body' where id=target_id_value;
      when 'spots' then
        update public.fishing_spots set name=submitted->>'name',description=submitted->>'description',
          water_type=submitted->>'water_type',fee_note=submitted->>'fee_note' where id=target_id_value;
      when 'updates' then
        update fishing_private.content_updates u set fields=u.fields||submitted,submitted_at=clock_timestamp()
          where target_type=object_kind and target_id=target_id_value;
        if is_post then update public.posts set review_revision=review_revision+1 where id=target_id_value;
        else update public.fishing_spots set review_revision=review_revision+1 where id=target_id_value;end if;
      when 'comments' then update public.comments set body=submitted->>'body' where id=target_id_value;
      when 'discussions' then update fishing_private.spot_discussions set body=submitted->>'body',review_revision=review_revision+1 where id=target_id_value;
      when 'reports' then update public.content_reports set reason=submitted->>'report_reason',resolution=coalesce(submitted->>'resolution',''),revision=revision+1 where id=target_id_value;
      when 'zones' then update public.fishing_zone_reports set title=submitted->>'zone_title',description=submitted->>'zone_description',
        updated_at=clock_timestamp(),revision=revision+1 where id=target_id_value;
      when 'official' then update public.fishing_official_zones set title=submitted->>'notice_title',description=submitted->>'notice_description' where id=k;
      when 'leads' then update public.fishing_spot_leads set card=jsonb_set(jsonb_set(card,'{displayName}',submitted->'display_name'),'{labels,setting}',submitted->'setting')
        where city=original->>'city' and name=original->>'name';
    end case;
  else
    -- Use the same deletion markers and attachment triggers as the mobile client.
    case s
      when 'posts' then
        update public.posts set status='deleted' where id=target_id_value;
        delete from public.media_assets where post_id=target_id_value;
      when 'spots' then
        topic_key:='spot:'||k;
        update public.fishing_spots set status='deleted' where id=target_id_value;
      when 'comments' then update public.comments set deleted_at=now(),body='' where id=target_id_value;
      when 'discussions' then delete from fishing_private.spot_discussions where id=target_id_value;
      when 'reports' then delete from public.content_reports where id=target_id_value;
      when 'updates' then
        perform fishing_private.clear_content_update(object_kind,target_id_value);
        if is_post then update public.posts set review_revision=review_revision+1 where id=target_id_value;
        else update public.fishing_spots set review_revision=review_revision+1 where id=target_id_value;end if;
      when 'zones' then update public.fishing_zone_reports set status='withdrawn',updated_at=now(),revision=revision+1 where id=target_id_value;
      when 'official' then delete from public.fishing_official_zones where id=k;
      when 'leads' then
        topic_key:='lead:'||(original->>'city')||'|'||(original->>'name');
        delete from public.fishing_spot_leads where city=original->>'city' and name=original->>'name';
    end case;
    if topic_key is not null then delete from fishing_private.spot_discussions where target=topic_key;end if;
  end if;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(rid,uid,s,k,op,note,item.state);
  return jsonb_build_object('ok',true);
end $$;
revoke all on function fishing_private.manage_content(text,jsonb) from public,anon,authenticated;

do $upgrade$
declare body text; updated text;
begin
  body:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  updated:=replace(body,$a$if action='session' then$a$,
    $b$if action in ('content_form','edit_content','delete_content') then
      if not owner_access then raise exception 'FORBIDDEN';end if;
      return fishing_private.manage_content(action,payload);
    end if;
    if action='session' then$b$);
  if updated=body then raise exception 'console gate changed';end if;execute updated;
  body:=pg_get_viewdef('fishing_private.console_catalog'::regclass,true);
  updated:=replace(body,$a$WHEN 'dictionaries'::text THEN '业务字典'::text$a$,
    $b$WHEN 'posts'::text THEN '钓鱼圈'::text
       WHEN 'spots'::text THEN '钓位管理'::text
       WHEN 'comments'::text THEN '评论管理'::text
       WHEN 'reports'::text THEN '举报与纠错'::text
       WHEN 'updates'::text THEN '修改稿'::text
       WHEN 'zones'::text THEN '禁钓提醒'::text
       WHEN 'dictionaries'::text THEN '业务字典'::text$b$);
  if updated=body then raise exception 'history view changed';end if;
  execute 'create or replace view fishing_private.console_catalog as '||updated;
end $upgrade$;
