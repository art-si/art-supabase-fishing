-- Exercise the installed SQL on session-local fixtures, even when live comments are switched off.
-- Feed normal submissions through the installed publication and queue triggers. All fixture
-- rows, including the pending media in the classifier snapshot, live only in pg_temp.
begin;
create temporary table comments as select * from public.comments with no data;
create temporary table posts as select * from public.posts with no data;
create temporary table spot_discussions as select * from fishing_private.spot_discussions with no data;
create temporary table comment_settings as select * from fishing_private.comment_settings with no data;
create temporary table review_jobs(like fishing_private.review_jobs including defaults including constraints including indexes);
create temporary table media_assets as select * from public.media_assets with no data;
create function pg_temp.review_enabled() returns boolean language sql as $$select true$$;
create function pg_temp.community_target_visible(text) returns boolean language sql as $$select true$$;

do $fixtures$
declare r text; body text; fn regprocedure;
begin
  foreach fn in array array[
    'fishing_private.gate_shared_publication()'::regprocedure,
    'fishing_private.queue_shared_publication()'::regprocedure,
    'fishing_private.review_snapshot(fishing_private.review_jobs)'::regprocedure,
    'fishing_private.classify_review_job()'::regprocedure,
    'fishing_private.claim_review_job()'::regprocedure,
    'fishing_private.finish_review_job(jsonb)'::regprocedure,
    'fishing_private.console_thread_payload(text,uuid)'::regprocedure
  ] loop
    body:=pg_get_functiondef(fn);
    if fn='fishing_private.review_snapshot(fishing_private.review_jobs)'::regprocedure then
      body:=replace(body,'public.media_assets','pg_temp.media_assets');
    end if;
    foreach r in array array['fishing_private.gate_shared_publication','fishing_private.queue_shared_publication',
      'fishing_private.classify_review_job','fishing_private.review_enabled','public.comments','public.posts','fishing_private.spot_discussions',
      'fishing_private.comment_settings','fishing_private.review_jobs','fishing_private.community_target_visible',
      'fishing_private.review_snapshot','fishing_private.claim_review_job','fishing_private.finish_review_job',
      'fishing_private.console_thread_payload']
    loop
      body:=replace(body,r,'pg_temp.'||split_part(r,'.',2));
    end loop;
    if body not like 'CREATE OR REPLACE FUNCTION pg_temp.%' then raise exception 'Missing temp schema';end if;
    execute body;
  end loop;
end $fixtures$;

create trigger gate_shared_publication before insert or update of body on pg_temp.comments
  for each row execute function pg_temp.gate_shared_publication();
create trigger gate_shared_publication before insert or update of body on pg_temp.spot_discussions
  for each row execute function pg_temp.gate_shared_publication();
create trigger queue_shared_publication after insert or update on pg_temp.comments
  for each row execute function pg_temp.queue_shared_publication();
create trigger queue_shared_publication after insert or update on pg_temp.spot_discussions
  for each row execute function pg_temp.queue_shared_publication();
create constraint trigger classify_fixture after insert on pg_temp.review_jobs
  deferrable initially deferred for each row execute function pg_temp.classify_review_job();

do $test$
declare
  parent_key uuid:=gen_random_uuid(); msg uuid; job jsonb; result jsonb; section_key text; task text; safe boolean;
begin
  insert into pg_temp.comment_settings(singleton,enabled,rules)
    values(true,true,'{"posts":{"enabled":true},"spots":{"enabled":true}}');
  insert into pg_temp.posts(id,status,audience) values(parent_key,'published','public');
  foreach task in array array['comment','discussion'] loop
    section_key:=case when task='comment' then 'comments' else 'discussions' end;
    foreach safe in array array[true,false] loop
      msg:=gen_random_uuid();
      if task='comment' then
        insert into pg_temp.comments(id,body,post_id,status,review_revision,created_at)
          values(msg,'合成评论',parent_key,'published',1,now());
        if (select status from pg_temp.comments where id=msg) is distinct from 'pending'
          then raise exception 'Comment visible before classification';end if;
      else
        insert into pg_temp.spot_discussions(id,body,target,review_hidden,publication_state,review_revision,created_at)
          values(msg,'合成讨论','spot:'||parent_key,false,null,1,now());
        if not exists(select from pg_temp.spot_discussions where id=msg and review_hidden and publication_state='pending')
          then raise exception 'Discussion visible before classification';end if;
      end if;
      set constraints pg_temp.classify_fixture immediate;
      set constraints pg_temp.classify_fixture deferred;
      if pg_temp.console_thread_payload(section_key,msg)->>'review_phase' is distinct from 'automatic'
        then raise exception 'Queued phase missing';end if;
      job:=pg_temp.claim_review_job()#>'{jobs,0}';
      if job->>'type' is distinct from task or job->'media'<>'[]'::jsonb then raise exception 'Missing job'; end if;
      result:=pg_temp.finish_review_job(job||case when safe
        then '{"decision":"published","reason":"文本审核通过"}'::jsonb
        else '{"decision":"manual","reason":"内容可能违规，请人工复核"}'::jsonb end);
      if result->>'status' is distinct from (case when safe then 'published' else 'manual' end)
        or pg_temp.console_thread_payload(section_key,msg)->>'review_phase' is distinct from (case when not safe then 'manual' end)
        then raise exception 'Wrong transition % %',task,result;end if;
      if task='comment' and (select status from pg_temp.comments where id=msg) is distinct from
           (case when safe then 'published' else 'pending' end)
        or task='discussion' and (select review_hidden from pg_temp.spot_discussions where id=msg) is distinct from not safe
        then raise exception 'Incorrect visibility';end if;
    end loop;
    -- Mobile attaches media after the message insert but before commit.
    msg:=gen_random_uuid();
    if task='comment' then
      insert into pg_temp.comments(id,body,post_id,status,review_revision,created_at)
        values(msg,'合成带图评论',parent_key,'published',1,now());
      insert into pg_temp.media_assets(id,kind,comment_id,is_staged) values(gen_random_uuid(),'image',msg,false);
    else
      insert into pg_temp.spot_discussions(id,body,target,review_hidden,review_revision,created_at)
        values(msg,'合成带图讨论','spot:'||parent_key,false,1,now());
      insert into pg_temp.media_assets(id,kind,spot_discussion_id,is_staged) values(gen_random_uuid(),'image',msg,false);
    end if;
    set constraints pg_temp.classify_fixture immediate;
    set constraints pg_temp.classify_fixture deferred;
    if not exists(select from pg_temp.review_jobs where target_id=msg and state='manual')
       or pg_temp.claim_review_job()->'jobs' is distinct from '[]'::jsonb
      then raise exception 'Attached media must wait for staff';end if;
  end loop;
end $test$;
rollback;
