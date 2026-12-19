-- Migration owner, rollback only. No historical water reports are submitted.
begin;
set local lock_timeout='4s';
do $tests$
declare
  sender uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid();
  reviewer uuid;
  source_id uuid:=gen_random_uuid();
  file_id uuid:=gen_random_uuid();
  marker text:='共享回滚测试'||gen_random_uuid()::text;
  secret text:='仅本人可见'||gen_random_uuid()::text;
  submission jsonb;
  original jsonb;
  response jsonb;
  change jsonb;
  decision jsonb;
  item jsonb;
  listing jsonb;
  wanted jsonb:=jsonb_build_object('keyword',marker,'state','pending','page',1,'size',10);
begin
  if has_function_privilege('anon','public.fishing_water_cases(text,jsonb)','execute')
    or has_function_privilege('anon','fishing_private.water_cases_api(text,jsonb)','execute')
    or not has_function_privilege('authenticated','public.fishing_water_cases(text,jsonb)','execute')
    or has_table_privilege('authenticated','fishing_private.water_cases','select,insert,update,delete')
    or has_table_privilege('authenticated','fishing_private.water_case_receipts','select,insert,update,delete')
    then raise exception 'Water case privilege leak'; end if;
  select user_id into strict reviewer from fishing_private.platform_configuration_admin;
  insert into auth.users(id) values(sender),(other_user);
  insert into public.water_reports(id,owner_id,category,province,city,district,observed_at,
    location_label,description,longitude,latitude,consent_version,signature)
  values(source_id,sender,'electric','浙江省','杭州市','西湖区',now(),
    secret,secret,120.14029,30.24198,'2026-11-19-water-v1','fixture');
  insert into public.media_assets(id,owner_id,report_id,path,kind,size,width,height)
    values(file_id,sender,source_id,sender::text||'/'||file_id::text||'.jpg','image',300,200,300);

  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  listing:=public.fishing_water_cases('queue',jsonb_build_object('keyword',secret));
  if listing->>'total'<>'0' or exists(select from fishing_private.water_cases where report_id=source_id)
    then raise exception 'Private water report auto-submitted'; end if;
  submission:=jsonb_build_object('report_id',source_id,'revision',1,'summary',marker,'request_id',gen_random_uuid());
  begin
    perform public.fishing_water_cases('submit',submission);
    raise exception 'Admin could submit another account material';
  exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',sender::text,true);
  if public.fishing_water_cases('mine',jsonb_build_object('report_id',source_id))<>'{"case":null}'::jsonb
    then raise exception 'Private save turned into a case'; end if;
  begin
    perform public.fishing_water_cases('submit',submission||'{"revision":2}');
    raise exception 'Stale source revision accepted';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_water_cases('submit',submission||jsonb_build_object('description',secret));
    raise exception 'Private payload accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  original:=public.fishing_water_cases('submit',submission);
  response:=public.fishing_water_cases('submit',submission);
  if original is distinct from response or not original @> '{"case":{"revision":1,"self":true,"status":"pending"}}'
    or original#>>'{case,summary}' is distinct from marker
    then raise exception 'Submit or idempotency failure'; end if;
  begin
    perform public.fishing_water_cases('submit',submission||'{"summary":"重复请求修改说明"}');
    raise exception 'Request id reused with changed data';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  begin
    perform public.fishing_water_cases('submit',submission||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'Duplicate case accepted';
  exception when others then if sqlerrm<>'REPORT_ALREADY_SUBMITTED' then raise; end if; end;

  change:=jsonb_build_object('id',original#>>'{case,id}','revision',1,'request_id',gen_random_uuid());
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  begin
    perform public.fishing_water_cases('mine',jsonb_build_object('report_id',source_id));
    raise exception 'Owner results visible to another account';
  exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  begin
    perform public.fishing_water_cases('withdraw',change);
    raise exception 'Non-owner withdrawal';
  exception when others then if sqlerrm<>'NOT_FOUND' then raise; end if; end;
  begin
    perform public.fishing_water_cases('queue',wanted);
    raise exception 'Member accessed queue';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',sender::text,true);
  response:=public.fishing_water_cases('withdraw',change);
  if response is distinct from '{"case":null}'::jsonb then raise exception 'Withdrawal did not remove case'; end if;
  perform public.fishing_water_cases('withdraw',change);
  response:=public.fishing_water_cases('submit',submission);
  if response is distinct from '{"case":null}'::jsonb
    or exists(select from fishing_private.water_cases where report_id=source_id)
    then raise exception 'Replayed submission restored withdrawn material'; end if;
  submission:=submission||jsonb_build_object('request_id',gen_random_uuid());
  response:=public.fishing_water_cases('submit',submission);
  if response#>>'{case,id}' is not distinct from original#>>'{case,id}' then raise exception 'Reused withdrawn case'; end if;
  update public.water_reports set city='宁波市',district='海曙区',revision=2 where id=source_id;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  listing:=public.fishing_water_cases('queue',wanted);
  item:=listing#>'{records,0}';
  if listing->>'total' is distinct from '1'
    or not item @> '{"category":"electric","city":"杭州市","district":"西湖区","status":"pending","self":false}'
    or item-array['id','category','province','city','district','observed_at','created_at','summary',
      'status','self','revision','resolution','resolved_at']<>'{}'::jsonb
    or strpos(listing::text,secret)>0 or strpos(listing::text,source_id::text)>0
    or strpos(listing::text,sender::text)>0 or strpos(listing::text,file_id::text)>0
    or strpos(listing::text,'120.14029')>0 or fishing_private.can_view_media(file_id)
    then raise exception 'Hidden data disclosed, or private edit changed the shared snapshot'; end if;

  decision:=jsonb_build_object('id',item->'id','revision',1,'request_id',gen_random_uuid(),
    'decision','actioned','reason','平台已核对');
  begin
    perform public.fishing_water_cases('decide',decision||'{"reason":" "}'::jsonb);
    raise exception 'Empty decision reason accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  begin
    perform public.fishing_water_cases('decide',decision||'{"revision":2}'::jsonb);
    raise exception 'Stale decision accepted';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise; end if; end;
  -- A reviewer with the reports grant still cannot decide their own submission.
  insert into fishing_private.moderators(user_id) values(sender);
  perform set_config('request.jwt.claim.sub',sender::text,true);
  if 'reports'=any(fishing_private.console_reviewer_pages(array['reports'])) then
    begin
      perform public.fishing_water_cases('decide',decision);
      raise exception 'Self review allowed';
    exception when others then if sqlerrm<>'SELF_REPORT_REVIEW' then raise; end if; end;
  end if;
  delete from fishing_private.moderators where user_id=sender;
  begin
    perform public.fishing_water_cases('decide',decision);
    raise exception 'Revoked reviewer still authorized';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  original:=public.fishing_water_cases('decide',decision);
  response:=public.fishing_water_cases('decide',decision);
  if response is distinct from original or not response @> '{"case":{"status":"actioned","revision":2,"self":false}}'
    then raise exception 'Decision replay changed case'; end if;
  perform set_config('request.jwt.claim.sub',sender::text,true);
  response:=public.fishing_water_cases('mine',jsonb_build_object('report_id',source_id));
  if not response @> '{"case":{"status":"actioned","self":true,"revision":2,"resolution":"平台已核对"}}'
    or not exists(select from public.water_reports where id=source_id and description=secret and location_label=secret)
    then raise exception 'Owner reply or source privacy failure'; end if;
  update public.water_reports set status='deleted' where id=source_id;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  listing:=public.fishing_water_cases('queue',wanted-'state');
  if listing->>'total' is distinct from '0' then raise exception 'Deleted source still visible'; end if;
end $tests$;
rollback;
