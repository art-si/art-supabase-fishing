begin;
do $test$
declare data jsonb; kind jsonb; req jsonb:=jsonb_build_object('code','fishingMethod','value','回滚钓法',
  'status','1','sort',29,'version',0,'request_id',gen_random_uuid(),'reason','同步测试');
begin
  execute 'set local role anon';
  data:=public.fishing_dictionaries();
  execute 'reset role';
  select x into kind from jsonb_array_elements(data) x where x->>'code'='fishingCity';
  if jsonb_array_length(kind->'options') is distinct from 393 then raise exception 'invalid city count';end if;
  if exists(select from fishing_private.dictionary where code='fishingCity' group by code having count(distinct parent_id)<>34)
    then raise exception 'invalid province count';end if;
  perform set_config('request.jwt.claim.sub',(select user_id::text from fishing_private.site_owners limit 1),true);
  begin perform public.fishing_admin('save_option',req||'{"code":"audience"}'::jsonb);raise exception 'unsafe option';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  perform public.fishing_admin('save_option',req);
  perform public.fishing_admin('save_option',req);
  if not exists(select from fishing_private.console_catalog c where c.kind='dictionaries' and c.title='业务字典')
    then raise exception 'audit missing';end if;
  begin perform public.fishing_admin('save_option',req||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'stale dictionary edit';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
  perform set_config('request.jwt.claim.sub','',true);
  if position('回滚钓法' in public.fishing_dictionaries()::text)=0 then raise exception 'new choice missing';end if;
  perform set_config('request.jwt.claim.sub',(select user_id::text from fishing_private.site_owners limit 1),true);
  perform public.fishing_admin('save_option',req||jsonb_build_object('request_id',gen_random_uuid(),'version',1,'status','0'));
  perform set_config('request.jwt.claim.sub','',true);
  if position('回滚钓法' in public.fishing_dictionaries()::text)>0 then raise exception 'inactive choice exposed';end if;
  if has_function_privilege('authenticated','fishing_private.save_option(jsonb)','execute')
    then raise exception 'unsafe grant';end if;
end $test$;
rollback;
