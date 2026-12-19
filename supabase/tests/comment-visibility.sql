-- Run on Fishing in one transaction. No writes to live comment settings, no real recipients.
-- Use current trigger, RPC and SELECT policy definitions on temporary tables, so both sides
-- of visibility can be exercised without changing the site's closed comments switch.
begin isolation level repeatable read;
set local lock_timeout='4s';
set local jit=off;
set local search_path='';
create temp table actors as
  select gen_random_uuid() author,gen_random_uuid() reader,gen_random_uuid() staff,gen_random_uuid() stranger,
    gen_random_uuid() post,gen_random_uuid() spot;
create temp table comments (like public.comments including all);
create temp table spot_discussions (like fishing_private.spot_discussions including all);
create temp table media_assets (like public.media_assets including all);
create temp table objects (bucket_id text,name text,metadata jsonb);
create temp table review_jobs (like fishing_private.review_jobs including all);
create temp table comment_settings (like fishing_private.comment_settings including all);
create temp table notifications (like fishing_private.notifications including all);
create temp table moderation_actions (like fishing_private.moderation_actions including all);
create temp table console_actions (like fishing_private.console_actions including all);
create temp table blocked_images (like fishing_private.blocked_images including all);
create temp table rate_events (like fishing_private.rate_events including all);
insert into pg_temp.comment_settings(enabled) values(true);

-- Bind the exact same SQL to test relations. Keep user/session, account restrictions,
-- shared parents and role checks real. Avoid external notification delivery.
create temporary table functions_to_copy as select unnest(array[
  'fishing_comments_enabled','comment_access','enforce_comment_access','reject_new_comment',
  'gate_shared_publication','queue_shared_publication','review_snapshot','classify_review_job',
  'claim_review_job','finish_review_job','comment_write','write_spot_discussion',
  'write_api','spot_community','comment_excerpt','comment_json','comment_media','comments_page',
  'asset_json','can_view_comment_media','can_view_media','post_json','read_api',
  'spot_discussion_list','community_spot_state','community_spot_summary',
  'enqueue_notification','capture_notification','notification_json',
  'console_thread_visible','console_thread_payload','review_detail','review_item',
  'console_media_paths','console_api','console_change','moderation_api','review_console_media',
  'image_signature','has_blocked_image','review_images','confirm_images','guard_attached_image'
]) name;

create function pg_temp.bind_fixture(source text) returns text language sql as $fn$
  select regexp_replace(source,
    '\m(public|fishing_private|storage)\.(comments|spot_discussions|media_assets|objects|review_jobs|comment_settings|notifications|moderation_actions|console_actions|blocked_images|rate_events|console_catalog|'||
    (select string_agg(name,'|') from pg_temp.functions_to_copy)||')\M','pg_temp.\2','g')
$fn$;
-- The view has union branches unrelated to testing. Exclude them from the fixture.
do $setup$
declare txt text; entry record; func text;
begin
  select string_agg(b,' union all ') into txt
    from regexp_split_to_table(pg_get_viewdef('fishing_private.console_catalog'::regclass,true),'\s+UNION ALL\s+') b
    where b ~ '^\s*SELECT ''(comments|discussions)''::text AS section';
  execute 'create temporary view console_catalog as '||pg_temp.bind_fixture(txt);
  if not exists(select from pg_class where relnamespace=pg_my_temp_schema() and relname='console_catalog')
    then raise exception 'Missing fixture catalog';end if;
  -- Cross-references are checked at execution, once every copy is in place.
  set local check_function_bodies=off;
  for entry in
    select p.proname,pg_get_functiondef(p.oid) def from pg_proc p join pg_temp.functions_to_copy f on p.proname=f.name
      where p.pronamespace in ('public'::regnamespace,'fishing_private'::regnamespace)
  loop
    func:=pg_temp.bind_fixture(entry.def);
    if func not like 'CREATE OR REPLACE FUNCTION pg_temp.%' then raise exception 'Function not isolated';end if;
    if entry.proname='capture_notification' then
      func:=replace(func,'TG_TABLE_SCHEMA=''public'' and TG_TABLE_NAME=''comments''','TG_TABLE_NAME=''comments''');
    elsif entry.proname='enqueue_notification' then
      func:=replace(func,'perform fishing_private.notify_social_user(recipient);','null;');
      if func like '%notify_social_user%' then raise exception 'Unexpected notification path';end if;
    end if;
    execute func;
  end loop;
  set local check_function_bodies=on;
  for entry in select pg_get_triggerdef(oid) def from pg_trigger
    where not tgisinternal and (tgrelid in ('public.comments'::regclass,'fishing_private.spot_discussions'::regclass)
       and tgname<>'comments_cleanup_media' or tgrelid='fishing_private.review_jobs'::regclass
       and tgname='classify_review_job' or tgrelid='public.media_assets'::regclass and tgname='guard_attached_image')
  loop
    txt:=pg_temp.bind_fixture(entry.def);
    if txt not like '% ON pg_temp.%' then raise exception 'Trigger not isolated';end if;
    execute txt;
  end loop;
  for entry in select * from pg_policies
    where ((schemaname='public' and tablename in ('comments','media_assets'))
      or (schemaname='storage' and tablename='objects')) and cmd in ('SELECT','ALL')
  loop
    execute format('create policy %I on pg_temp.%I as %s for select to %s using (%s)',
      entry.policyname,entry.tablename,entry.permissive,array_to_string(entry.roles,','),
      pg_temp.bind_fixture(entry.qual));
  end loop;
end $setup$;
alter table pg_temp.comments enable row level security;
alter table pg_temp.objects enable row level security;
alter table pg_temp.media_assets enable row level security;
grant select on table pg_temp.comments,pg_temp.media_assets,pg_temp.objects to anon,authenticated;
do $parents$
declare a pg_temp.actors;
begin
  if not fishing_private.review_enabled() then raise exception 'Review must be enabled';end if;
  if (select public from storage.buckets where id='fishing-media') is distinct from false
    then raise exception 'Expected private media bucket';end if;
  select * into a from pg_temp.actors;
  insert into auth.users(id,phone,phone_confirmed_at)
    select uid,'test-'||uid::text,now() from unnest(array[a.author,a.reader,a.staff,a.stranger]) uid;
  insert into fishing_private.moderators(user_id) values(a.staff);
  perform set_config('request.jwt.claim.sub',a.reader::text,true);
  perform public.fishing_write('save_post',jsonb_build_object('id',a.post,'title','回滚测试',
    'body','合成动态','kind','experience','audience','public','occurred_on',(now() at time zone 'Asia/Shanghai')::date,
    'location_label','合成水域','location_longitude',120.14,'location_latitude',30.24,'media','[]'::jsonb));
  update public.posts set status='published' where id=a.post and status='pending';
  insert into public.fishing_spots(id,author_id,name,city,water_type,description,observed_on,audience,status)
    values(a.spot,a.reader,'钓位','杭州市','自然水域','回滚测试',current_date,'public','published');
  perform set_config('request.jwt.claim.sub',a.author::text,true);
end $parents$;

-- Execute the actual mobile projections and the installed read policies as both API roles.
create function pg_temp.check_public(area text, msg uuid, marker text, pic uuid, visible boolean, expected int)
returns void language plpgsql as $check$
declare a pg_temp.actors; r text; topic text; feed jsonb; detail jsonb; n jsonb; seen boolean;
begin
  select * into a from pg_temp.actors;
  topic:='spot:'||a.spot;
  perform set_config('request.jwt.claim.sub',a.reader::text,true);
  if area='comments' then
    select pg_temp.notification_json(i) into n from pg_temp.notifications i
      where i.comment_id=msg and i.recipient_id=a.reader and i.kind in ('comment','reply');
    if coalesce((n->>'available')::boolean,false)<>visible or
       (not visible and position(marker in coalesce(n::text,''))>0) then
      raise exception 'Incorrect inbox visibility %',visible;
    end if;
  end if;
  foreach r in array array['reader','stranger','anon'] loop
    perform set_config('request.jwt.claim.sub',case r when 'anon' then '' when 'reader' then a.reader::text else a.stranger::text end,true);
    if r='anon' then set local role anon;
    else set local role authenticated; end if;
    if area='comments' then
      feed:=pg_temp.read_api('comments',jsonb_build_object('id',a.post));
      detail:=pg_temp.read_api('post',jsonb_build_object('id',a.post));
      if (feed->>'total')::int is distinct from expected or
         (detail#>>'{post,comment_count}')::int is distinct from expected or
         (position(marker in detail::text)>0) is distinct from visible or
         exists(select 1 from pg_temp.comments where id=msg)<>visible
        then raise exception 'Incorrect detail/count/RLS, % / % / %',r,visible,expected;end if;
    else
      feed:=pg_temp.spot_community('comments',jsonb_build_object('target',topic,'cursor',null));
      if (feed#>>'{summary,comments}')::int is distinct from expected then
        raise exception 'Incorrect discussion count % / %',r,expected;end if;
    end if;
    seen:=feed->'items' @> jsonb_build_array(jsonb_build_object('id',msg));
    if seen is distinct from visible or (position(marker in feed::text)>0) is distinct from visible
      then raise exception 'Incorrect list or quoted text % / % / %',area,r,visible;end if;
    if pic is not null then
      if (position(pic::text in feed::text)>0) is distinct from visible or
         exists(select 1 from pg_temp.media_assets where id=pic)<>visible or
         exists(select 1 from pg_temp.objects where name=a.author::text||'/'||pic||'.jpg')<>visible then
        raise exception 'Incorrect file projection or storage policy % / % / %',area,r,visible;end if;
      if r='stranger' then
        begin
          perform pg_temp.console_media_paths(array[pic]);
          raise exception 'Non-staff requested staff media';
        exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
      end if;
    end if;
    reset role;
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
end $check$;

create function pg_temp.decide(area text, msg uuid, choice text, note text, marked uuid default null)
returns void language plpgsql as $decide$
declare item jsonb; req jsonb;
begin
  item:=pg_temp.console_api('item',jsonb_build_object('section',area,'id',msg));
  req:=jsonb_build_object('section',area,'id',msg,'decision',choice,'reason',note,'request_id',gen_random_uuid());
  if marked is not null then req:=req||jsonb_build_object('blocked_images',jsonb_build_array(marked));end if;
  if area='comments' then
    perform pg_temp.moderation_api('decide',req||jsonb_build_object('type','comment','revision',item->'revision'));
  else
    perform pg_temp.console_api('change',req||jsonb_build_object('token',item->'token'));
  end if;
end $decide$;

do $cases$
declare
  a pg_temp.actors; area text; scenario text; total int; msg uuid; pic uuid; marker text; tag text;
  original uuid; root_marker text; payload jsonb; item jsonb; job jsonb; note text; positive boolean;
begin
  select * into a from pg_temp.actors;
  if has_table_privilege('anon','fishing_private.spot_discussions','select')
    or has_table_privilege('authenticated','fishing_private.spot_discussions','select')
    or has_function_privilege('anon','public.fishing_admin_media_paths(uuid[])','execute')
    then raise exception 'Unexpected direct access';end if;
  foreach area in array array['comments','discussions'] loop
    total:=0;
    foreach scenario in array array['safe','risk','uncertain','outage','flag_file','duplicate','text_only','allow_file','reply'] loop
      msg:=gen_random_uuid(); marker:='合成测试-'||msg; pic:=null; note:=null;
      perform set_config('request.jwt.claim.sub',a.author::text,true);
      payload:=jsonb_build_object('id',msg,'body',marker,'post_id',a.post,'target','spot:'||a.spot);
      if scenario='safe' then original:=msg;root_marker:=marker;end if;
      if scenario in ('reply','risk') then payload:=payload||jsonb_build_object('reply_to_id',original);end if;
      if scenario in ('flag_file','duplicate','text_only','allow_file') then
        pic:=gen_random_uuid();
        -- Re-upload an explicitly blocked file, then separately a file whose text alone was rejected.
        if scenario not in ('duplicate','allow_file') then tag:=replace(gen_random_uuid()::text,'-','');end if;
        insert into pg_temp.media_assets(id,owner_id,path,kind,size,width,height)
          values(pic,a.author,a.author::text||'/'||pic||'.jpg','image',300,200,300);
        insert into pg_temp.objects values('fishing-media',a.author::text||'/'||pic||'.jpg',
          jsonb_build_object('size',300,'eTag',tag,'mimetype','image/jpeg'));
        payload:=payload||jsonb_build_object('media',jsonb_build_array(jsonb_build_object('id',pic)));
      end if;
      set constraints pg_temp.classify_review_job deferred;
      set local role authenticated;
      if area='comments' then perform pg_temp.write_api('comment',payload);
      else perform pg_temp.spot_community('comment',payload);end if;
      reset role;
      set constraints pg_temp.classify_review_job immediate;
      if area='comments' and pg_temp.comment_json(msg)->>'body' is distinct from marker
        then raise exception 'Owner lost own pending comment'; end if;
      if area='discussions' and exists(select from pg_temp.spot_discussions where id=msg and not review_hidden)
        then raise exception 'Discussion published prematurely';end if;
      perform pg_temp.check_public(area,msg,marker,pic,false,total);
      if exists(select from pg_temp.notifications where comment_id=msg) then raise exception 'Premature notification';end if;
      if scenario in ('risk','flag_file') then
        -- A reader cannot make the pending submission visible through a quoted reply.
        perform set_config('request.jwt.claim.sub',a.stranger::text,true);
        begin
          payload:=jsonb_build_object('id',gen_random_uuid(),'reply_to_id',msg,'body','合成引用',
            'post_id',a.post,'target','spot:'||a.spot);
          if area='comments' then perform pg_temp.write_api('comment',payload);
          else perform pg_temp.spot_community('comment',payload);end if;
          raise exception 'Reply quoting a pending entry accepted';
        exception when others then if sqlerrm<>'COMMENT_REPLY_UNAVAILABLE' then raise;end if;end;
      end if;
      if pic is null then
        perform set_config('request.jwt.claim.sub',a.staff::text,true);
        item:=pg_temp.console_api('item',jsonb_build_object('section',area,'id',msg));
        if item->>'review_phase' is distinct from 'automatic' then raise exception 'No automatic phase';end if;
        perform set_config('request.jwt.claim.sub','',true);
        job:=pg_temp.claim_review_job()#>'{jobs,0}';
        if job->>'text' is distinct from marker or job->'media' is distinct from '[]'::jsonb then
          raise exception 'Unexpected review job';end if;
        note:=case scenario when 'safe' then null when 'risk' then '内容可能违规，请人工复核'
          when 'outage' then '自动审核暂不可用，请人工复核' else '内容需要人工确认' end;
        perform pg_temp.finish_review_job(job||case when note is null
          then '{"decision":"published","reason":"文本审核通过"}'::jsonb
          else jsonb_build_object('decision','manual','reason',note) end);
      elsif pg_temp.claim_review_job()->'jobs' is distinct from '[]'::jsonb then
        raise exception 'Image submission reached the text classifier';
      end if;
      positive:=scenario in ('safe','uncertain','allow_file','reply');
      if scenario<>'safe' then
        perform pg_temp.check_public(area,msg,marker,pic,false,total);
        perform set_config('request.jwt.claim.sub',a.reader::text,true);
        begin
          perform pg_temp.decide(area,msg,'published','无权限测试');
          raise exception 'Ordinary user approved a submission';
        exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
        if scenario='risk' then
          perform set_config('request.jwt.claim.sub',a.author::text,true);
          insert into fishing_private.moderators(user_id) values(a.author);
          begin
            perform pg_temp.decide(area,msg,'published','自审测试');
            raise exception 'Self review accepted';
          exception when others then if sqlerrm<>'SELF_REVIEW' then raise;end if;end;
          delete from fishing_private.moderators where user_id=a.author;
        end if;
        perform set_config('request.jwt.claim.sub',a.staff::text,true);
        set local role authenticated;
        item:=pg_temp.console_api('item',jsonb_build_object('section',area,'id',msg));
        if item->>'review_phase' is distinct from 'manual' or item->>'body' is distinct from marker
          or nullif(item->>'review_reason','') is null or (note is not null and item->>'review_reason'<>note)
          then raise exception 'Cannot review flagged % / %',area,scenario;end if;
        if pic is not null and (jsonb_array_length(pg_temp.console_media_paths(array[pic]))<>1
             or (item#>>'{media,0,id}')::uuid is distinct from pic) then
          raise exception 'No authorized preview %',area;end if;
        if scenario in ('risk','allow_file') then
          if not exists(select 1 from jsonb_array_elements(pg_temp.console_api('list',
               jsonb_build_object('section',area,'state','pending','keyword',marker))->'records') x
               where x->>'id'=msg::text and x->>'review_phase'='manual')
            then raise exception 'Manual decision missing from pending list %',area;end if;
          begin
            perform pg_temp.decide(area,msg,'published','  ');
            raise exception 'Blank explanation accepted';
          exception when others then if sqlerrm<>'INVALID_INPUT' then raise;end if;end;
        end if;
        if scenario='allow_file' then
          reset role;
          delete from fishing_private.moderators where user_id=a.staff;
          begin
            perform pg_temp.console_media_paths(array[pic]);
            raise exception 'Role revocation did not close preview';
          exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
          begin
            perform pg_temp.decide(area,msg,'published','撤销权限后操作');
            raise exception 'Former reviewer authorized';
          exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
          insert into fishing_private.moderators(user_id) values(a.staff);
          set local role authenticated;
        end if;
        if scenario='duplicate' then
          begin
            perform pg_temp.decide(area,msg,'published','合成重复图片');
            raise exception 'Previously confirmed file approved';
          exception when others then if sqlerrm<>'BLOCKED_IMAGE' then raise;end if;end;
        end if;
        perform pg_temp.decide(area,msg,case when positive then 'published' else 'rejected' end,
          '合成人工复核',case when scenario='flag_file' then pic end);
        reset role;
      end if;
      if scenario='risk' then
        perform set_config('request.jwt.claim.sub','',true);
        perform pg_temp.finish_review_job(job||'{"decision":"published","reason":"文本审核通过"}'::jsonb);
        if not exists(select from pg_temp.console_catalog where id=msg::text and state='rejected') then
          raise exception 'Late worker result changed a manual rejection';end if;
      end if;
      if positive then total:=total+1;end if;
      perform pg_temp.check_public(area,msg,marker,pic,positive,total);
      if scenario='text_only' and pg_temp.has_blocked_image(
           case area when 'comments' then 'comment' else 'discussion' end,msg,false)
        then raise exception 'Text rejection incorrectly flagged a photo';end if;
      if scenario='allow_file' then
        -- After removal, the next list/read/sign request must not serve the old asset.
        perform set_config('request.jwt.claim.sub',a.staff::text,true);
        perform pg_temp.decide(area,msg,'hidden','合成图片转隐藏');
        total:=total-1;
        perform pg_temp.check_public(area,msg,marker,pic,false,total);
      end if;
    end loop;
    -- An approved reply must not disclose a parent after a later hide decision.
    perform set_config('request.jwt.claim.sub',a.staff::text,true);
    perform pg_temp.decide(area,original,'hidden','合成隐藏测试');
    perform pg_temp.check_public(area,original,root_marker,null,false,total-1);
  end loop;
end $cases$;
select task_type, count(*) as cases_checked,
  count(*) filter(where state='manual') as routed_to_staff,
  count(*) filter(where state='published') as auto_published
from pg_temp.review_jobs group by task_type order by task_type;
rollback;
