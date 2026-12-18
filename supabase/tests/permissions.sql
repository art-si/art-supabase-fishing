-- Run as the database owner in a rolled-back transaction. No identity constants.
begin;
do $test$
declare s text; pg jsonb; k text; q jsonb;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
  begin perform public.fishing_admin('list','{"section":"posts"}');raise exception 'non moderator read'; exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',(select user_id::text from fishing_private.site_owners limit 1),true);
  q:=public.fishing_admin('session');
  if (q->>'owner')::boolean is not true then raise exception 'owner expected'; end if;
  perform public.fishing_admin('overview');
  for s in select jsonb_array_elements_text(q->'pages') loop
    pg:=public.fishing_admin('list',jsonb_build_object('section',s,'size',2));
    k:=pg->'records'->0->>'id';
    if k is not null then
      perform public.fishing_admin('item',jsonb_build_object('section',s,'id',k));
    end if;
  end loop;
  begin perform public.fishing_admin('change',jsonb_build_object('section','settings','id','comments','token','wrong','reason','test','request_id',gen_random_uuid(),'decision','enable'));raise exception 'stale allowed';exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
end $test$;
do $verify$
declare rec jsonb;decision jsonb;key text;init boolean; st text;
begin
  perform set_config('request.jwt.claim.sub',(select user_id::text from fishing_private.site_owners limit 1),true);
  init:=public.fishing_comments_enabled();
  rec:=public.fishing_admin('item','{"section":"settings","id":"comments"}');
  decision:=jsonb_build_object('section','settings','id','comments','token',rec->>'token','reason','回滚验证',
    'decision',case when init then 'disable' else 'enable' end,'request_id',gen_random_uuid());
  perform public.fishing_admin('change',decision);
  perform public.fishing_admin('change',decision);
  if public.fishing_comments_enabled()=init then raise exception 'No transition';end if;
  rec:=public.fishing_admin('item',jsonb_build_object('section','users','id',auth.uid()));
  begin perform public.fishing_admin('change',jsonb_build_object('section','users','id',auth.uid(),'token',rec->>'token',
    'decision','revoke','reason','测试','request_id',gen_random_uuid()));
    raise exception 'unprotected owner'; exception when others then if sqlerrm<>'SELF_REVIEW' then raise;end if;end;
  if has_function_privilege('anon','public.fishing_admin(text,jsonb)','execute') or
    has_function_privilege('authenticated','fishing_private.console_change(jsonb,boolean)','execute') or
    has_table_privilege('authenticated','fishing_private.console_catalog','select') then raise exception 'direct grant';end if;
end $verify$;
rollback;
