-- Give the existing reports page its own route. Its grant still comes from
-- console_reviewer_pages and the posts workspace, including custom roles.
-- No new content source or moderator privilege is introduced.
set local lock_timeout = '4s';
select pg_advisory_xact_lock(hashtextextended('fishing-console-menu-write',0));

do $menu$
declare
  anchor_sort integer;
  upper_sort integer;
  next_sort integer;
  report_sort integer;
begin
  -- Never take over a custom binding or replace an existing administrator edit.
  if exists(select from fishing_private.console_menu
      where id='reports' or section='reports' or name='Fishing_reports'
        or '/community/reports' in (path,canonical_path)) then
    if not exists(select from fishing_private.console_menu
        where id='reports' and name='Fishing_reports' and section='reports' and scope='staff'
          and required_pages=array['reports'] and canonical_path='/community/reports'
          and component in ('/fishing/community/reports','/fishing/community/reports/index'))
      then raise exception 'Conflicting report menu or route'; end if;
  else
    -- Use the gap after spots (or its configured directory). If administrators
    -- reordered the two anchors, keep their order and insert before system.
    select coalesce(d.sort,s.sort) into strict anchor_sort from fishing_private.console_menu s
      left join fishing_private.console_menu d on d.id=s.parent_id where s.id='spots';
    select sort into strict upper_sort from fishing_private.console_menu where id='system';
    select min(sort) into next_sort from fishing_private.console_menu
      where parent_id is null and sort>anchor_sort;
    report_sort:=case when anchor_sort<upper_sort
      then anchor_sort+greatest(1,(next_sort-anchor_sort)/2)
      else upper_sort end;
    insert into fishing_private.console_menu
      (id,parent_id,name,path,component,canonical_path,legacy_component,section,scope,required_pages,title,icon,sort)
    values ('reports',null,'Fishing_reports','/community/reports','/fishing/community/reports',
      '/community/reports','/fishing/catalog','reports','staff','{reports}','举报','ri:alarm-warning-line',report_sort);
  end if;
  insert into fishing_private.console_menu_view(menu_id,component)
    values ('reports','/fishing/community/reports'),('reports','/fishing/community/reports/index')
    on conflict (component) do nothing;
  if (select count(*) from fishing_private.console_menu_view where menu_id='reports'
      and component in ('/fishing/community/reports','/fishing/community/reports/index'))<>2
    then raise exception 'Conflicting report view binding'; end if;
end $menu$;

-- Older clients reserve /community/reports as a tab redirect and reject a
-- standalone menu at that address. Only advertise it to compatible readers.
do $rpc$
declare
  source text;
  patched text;
begin
  source:=pg_get_functiondef('fishing_private.console_menu_api(text,jsonb)'::regprocedure);
  if strpos(source,'supportsReportMenu')=0 then
    patched:=replace(source,
      $old$where (m.id<>'roles' or payload->'supportsRoleManagement'='true'::jsonb)$old$,
      $new$where (m.id<>'roles' or payload->'supportsRoleManagement'='true'::jsonb)
      and (m.id<>'reports' or payload->'supportsReportMenu'='true'::jsonb)$new$);
    if patched=source then raise exception 'Menu capability contract changed'; end if;
    source:=patched;
    patched:=replace(source,
      $old$or route_path in ('/community','/waters','/system/settings',
        '/community/comments','/community/reports','/community/updates',$old$,
      $new$or (route_path='/community/reports' and id_value<>'reports')
      or route_path in ('/community','/waters','/system/settings',
        '/community/comments','/community/updates',$new$);
    if patched=source then raise exception 'Menu route validation changed'; end if;
    source:=patched;
    patched:=replace(source,$old$'movable',m.id in ('posts','spots')$old$,
      $new$'movable',m.id in ('posts','spots','reports')$new$);
    if patched=source then raise exception 'Menu move capability changed'; end if;
    execute patched;

    source:=pg_get_functiondef('fishing_private.manage_console_menu_lifecycle(text,jsonb)'::regprocedure);
    patched:=replace(source,$old$previous.id not in ('posts','spots')$old$,
      $new$previous.id not in ('posts','spots','reports')$new$);
    if patched=source then raise exception 'Menu move validation changed'; end if;
    execute patched;
  end if;
end $rpc$;
