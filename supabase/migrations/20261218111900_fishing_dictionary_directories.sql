-- Fishing owns the shared codes. Clients render the same group tree and labels.
set local lock_timeout = '5s';
alter table fishing_private.dict_type add column directory text not null default '系统选项';
update fishing_private.dict_type set directory=case
  when code in ('fishingMethod','fishSpecies','fishingBait','fishingAdditive','weightUnit') then '垂钓资料'
  when code in ('experienceTopic','audience','postKind') then '钓鱼圈'
  when code in ('fishingCity','waterType','spotFee','waterReportCategory','fishingStatus') then '钓位与水域'
  else '社区审核' end;
insert into fishing_private.dict_type(code,name,directory,sort) values
  ('feedFilter','鱼情筛选','钓鱼圈',210),
  ('mapSearchScope','地图搜索范围','钓位与水域',220),
  ('reportSection','水域上报入口','钓位与水域',230),
  ('reviewComparison','修改稿对比','社区审核',240),
  ('notificationSection','消息分类','消息提醒',250),
  ('notificationReminder','提醒类型','消息提醒',260),
  ('status','字典状态','系统选项',270),
  ('i18nScope','国际化范围','系统选项',280);
insert into fishing_private.dictionary(code,value,label,sort) values
  ('feedFilter','recommended','推荐',10),
  ('feedFilter','following','关注',20),
  ('feedFilter','city','同城',30),
  ('mapSearchScope','water','水域',10),
  ('mapSearchScope','all','全部地点',20),
  ('reportSection','publish','举报指引',10),
  ('reportSection','records','我的上报记录',20),
  ('reviewComparison','proposal','本次修改',10),
  ('reviewComparison','current','当前版本',20),
  ('notificationSection','interaction','互动',10),
  ('notificationSection','system','系统',20),
  ('notificationReminder','likes','点赞提醒',10),
  ('notificationReminder','comments','评论与回复',20),
  ('status','1','启用',10),
  ('status','0','停用',20),
  ('i18nScope','1','简体中文',10),
  ('fishingKind','posts','钓鱼圈',180),('fishingKind','spots','钓位管理',190),
  ('fishingKind','updates','修改稿',200),('fishingKind','comments','评论管理',210),
  ('fishingKind','reports','举报与纠错',220),('fishingKind','zones','禁钓提醒',230),
  ('fishingDecision','edit_content','编辑内容',240),('fishingDecision','delete_content','删除内容',250);

-- Fixed codes may be relabelled and reordered, never created, disabled or reassigned.
create function fishing_private.update_fixed_option(input jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare k text:=input->>'code'; v text:=input->>'value'; title text:=btrim(input->>'label');
  pos int:=(input->>'sort')::int; rev int:=(input->>'version')::int;
  rid uuid:=(input->>'request_id')::uuid; note text:=btrim(input->>'reason');
begin
  if not exists(select from fishing_private.site_owners where user_id=auth.uid())
    or not exists(select from fishing_private.dict_type t join fishing_private.dictionary d using(code)
      where t.code=k and d.value=v and not t.editable and k<>'fishingCity')
    then raise exception 'FORBIDDEN'; end if;
  if rid is null or coalesce(pos,-1) not between 0 and 9999
    or coalesce(length(note),0) not between 1 and 500 or coalesce(length(title),0) not between 1 and 30
    or title~'[[:cntrl:]]' or input->>'status' is distinct from '1' then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dict:'||k,0));
  if exists(select from fishing_private.console_actions where request_id=rid and actor=auth.uid()
      and section='dictionaries' and target=k||':'||v and decision='save_option' and reason=note)
    then return jsonb_build_object('ok',true);end if;
  if exists(select from fishing_private.dictionary where code=k and value<>v and label=title)
    then raise exception 'INVALID_INPUT'; end if;
  update fishing_private.dictionary set label=title,sort=pos,version=version+1
    where code=k and value=v and version=rev;
  if not found then raise exception 'REVIEW_CONFLICT'; end if;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(rid,auth.uid(),'dictionaries',k||':'||v,'save_option',note,'enabled');
  return jsonb_build_object('ok',true);
end $$;
revoke all on function fishing_private.update_fixed_option(jsonb) from public,anon,authenticated;

-- Keep old water names valid for edits. New values must exist in Fishing.
alter table public.fishing_spots drop constraint fishing_spots_water_type_check,
  add constraint fishing_spots_water_type_length check(length(btrim(water_type)) between 1 and 30);
create function fishing_private.check_water_type() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.water_type=new.water_type then return new;end if;
  if not exists(select from fishing_private.dictionary where code='waterType' and value=new.water_type and status='1')
    then raise exception 'INVALID_INPUT';end if;
  return new;
end $$;
revoke all on function fishing_private.check_water_type() from public,anon,authenticated;
create trigger check_water_type before insert or update of water_type on public.fishing_spots
  for each row execute function fishing_private.check_water_type();

do $dictionary$
declare body text; updated text;
begin
  body:=pg_get_functiondef('fishing_private.dictionary_list()'::regprocedure);
  updated:=replace(body,$a$'editable',t.editable$a$,$b$'directory',t.directory,'editable',t.editable$b$);
  if body=updated then raise exception 'dictionary contract changed';end if;execute updated;
  body:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  updated:=replace(body,$a$return fishing_private.save_option(payload);$a$,
    $b$if exists(select from fishing_private.dict_type where code=payload->>'code' and not editable) then
      return fishing_private.update_fixed_option(payload);
    end if;
    return fishing_private.save_option(payload);$b$);
  if body=updated then raise exception 'save gate changed';end if;execute updated;
  body:=pg_get_functiondef('fishing_private.content_update_fields(text,jsonb)'::regprocedure);
  updated:=replace(body,$a$coalesce(payload->>'water_type','') not in ('自然水域','水库','钓场','其他')$a$,
    $b$not exists(select from fishing_private.dictionary where code='waterType' and value=payload->>'water_type')$b$);
  if body=updated then raise exception 'spot validation changed';end if;execute updated;
end $dictionary$;
