-- Synthetic smoke test for the real mobile write path and console projections. Never commit these records.
begin;
do $test$
declare
  actor_id uuid; other_id uuid:=gen_random_uuid(); spot_id uuid:=gen_random_uuid();
  marker text:='回滚水域'||left(spot_id::text,8);
  ticket jsonb:=jsonb_build_object('section','spots','id',spot_id);
  draft jsonb:=ticket||jsonb_build_object('name',marker,'city','杭州市','longitude',120.14,'latitude',30.24,
    'observed_on',current_date,'audience','public','precision','exact','location_label','西湖',
    'water_type','自然水域','species','鲫鱼','fee_note','免费','fishing_status','allowed','media','[]'::jsonb);
  origin jsonb:='{"crs":"GCJ-02","longitude":120.16,"latitude":30.26}';
  page jsonb; entry jsonb; form jsonb; cmd jsonb;
begin
  select user_id into strict actor_id from fishing_private.site_owners;
  insert into auth.users(id,phone,phone_confirmed_at) values(other_id,'test-'||other_id::text,now());
  insert into fishing_private.moderators(user_id) values(other_id);
  perform set_config('request.jwt.claim.sub',other_id::text,true);
  begin
    perform public.fishing_admin('create_spot',draft);
    raise exception 'moderator should not create';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  perform set_config('request.jwt.claim.sub',actor_id::text,true);
  begin
    perform public.fishing_admin('create_spot',draft||'{"water_type":"不存在的类别"}');
    raise exception 'invalid dictionary option accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise;end if;end;
  perform public.fishing_admin('create_spot',draft);
  perform public.fishing_admin('create_spot',draft);
  set constraints all immediate;
  if not exists(select from public.fishing_spots where id=spot_id and author_id=actor_id and status='published')
    or (select count(*) from fishing_private.console_actions where request_id=spot_id)<>1
    then raise exception 'save or idempotency failed';end if;
  if fishing_private.spot_json(spot_id)->>'name' is distinct from marker then raise exception 'mobile read failed';end if;
  page:=public.fishing_admin('list',jsonb_build_object('section','spots','keyword',marker,'origin',origin,'water_type','自然水域','fishing_status','allowed'));
  if page->>'total' is distinct from '1' or page#>>'{records,0,water,distance_m}' is null or page::text ~ 'longitude|latitude|access_note' then raise exception 'list projection';end if;
  entry:=public.fishing_admin('item',ticket);
  if entry#>>'{water,distance_m}' is not null or entry#>>'{water,fee_note}' is distinct from '免费' or entry::text ~ 'longitude|latitude|access_note' then raise exception 'detail projection';end if;
  update public.fishing_spots set precision='hidden' where id=spot_id;
  if public.fishing_admin('item',ticket||jsonb_build_object('origin',origin))#>>'{water,distance_m}' is not null then raise exception 'hidden location distance';end if;
  form:=public.fishing_admin('content_form',ticket);
  cmd:=ticket||jsonb_build_object('reason','回滚验收','request_id',gen_random_uuid(),'token',form->>'token',
    'fields',(form->'fields')||'{"fishing_status":"prohibited","species":""}');
  perform public.fishing_admin('edit_content',cmd);
  if fishing_private.spot_json(spot_id)->>'fishing_status' is distinct from 'prohibited' then raise exception 'mobile edit failed';end if;
  begin
    perform public.fishing_admin('delete_content',cmd||jsonb_build_object('request_id',gen_random_uuid(),'confirmation','删除'));
    raise exception 'obsolete deletion accepted';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
  form:=public.fishing_admin('content_form',ticket);
  perform public.fishing_admin('delete_content',ticket||jsonb_build_object('request_id',gen_random_uuid(),'confirmation','删除','reason','回滚验收','token',form->>'token'));
  if exists(select from fishing_private.console_catalog where section='spots' and id=spot_id::text) then raise exception 'deleted spot visible';end if;
end $test$;
rollback;
