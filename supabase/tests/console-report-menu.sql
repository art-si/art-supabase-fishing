-- Run immediately after the report-menu migration as the migration owner.
-- Only synthetic role fixtures and temporary edits to the report route; no report data.
begin;
set local lock_timeout='4s';
do $permissions$
declare
  actor uuid;
  member uuid:=gen_random_uuid();
  role_key uuid:=gen_random_uuid();
  flags jsonb:='{"supportsRouteEditing":true,"supportsRoleManagement":true,"supportsReportMenu":true}';
  visible boolean;
  expected boolean;
begin
  select user_id into strict actor from fishing_private.platform_configuration_admin;
  if not exists(select from fishing_private.console_menu where id='reports' and parent_id is null
      and scope='staff' and section='reports' and required_pages=array['reports'] and not protected and not custom)
    or (select count(*) from fishing_private.console_menu where section='reports')<>1
    or not exists(select from fishing_private.console_menu where id='posts' and 'reports'=any(required_pages))
    then raise exception 'Missing, duplicate or broadened report menu'; end if;
  if exists(select from fishing_private.console_menu s join fishing_private.console_menu g on g.id='system'
      join fishing_private.console_menu r on r.id='reports'
      where s.id='spots' and s.parent_id is null and s.sort<g.sort
        and not ((s.sort,s.id)<(r.sort,r.id) and (r.sort,r.id)<(g.sort,g.id)))
    then raise exception 'Unexpected report menu ordering'; end if;

  -- A custom role without the existing posts grant cannot opt itself into reports.
  insert into auth.users(id) values(member);
  insert into fishing_private.moderators(user_id) values(member);
  insert into fishing_private.console_custom_reviewer_role(id,name,menu_ids)
    values(role_key,'fixture-'||left(role_key::text,12),'{}');
  insert into fishing_private.console_custom_reviewer_member(user_id,role_id) values(member,role_key);
  perform set_config('request.jwt.claim.sub',member::text,true);
  if public.fishing_console_menus('navigation',flags) @> '[{"id":"reports"}]' then
    raise exception 'Capability flag bypassed an empty reviewer role'; end if;
  update fishing_private.console_custom_reviewer_role set menu_ids=array['posts'] where id=role_key;
  expected:='reports'=any(fishing_private.console_reviewer_pages(array['reports']));
  visible:=public.fishing_console_menus('navigation',flags) @> '[{"id":"reports"}]';
  if visible is distinct from expected then raise exception 'Existing reviewer permission was not preserved'; end if;
  begin
    perform public.fishing_console_menus('manage',flags);
    raise exception 'Reviewer gained menu management access';
  exception when others then if sqlerrm<>'MENU_FORBIDDEN' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',actor::text,true);
end $permissions$;

set local role authenticated;
do $read_write$
declare
  previous jsonb:='{"supportsRouteEditing":true,"supportsRoleManagement":true}';
  flags jsonb:=previous||'{"supportsReportMenu":true}';
  original jsonb; modern jsonb; entry jsonb; change jsonb; restored jsonb;
  alternate text:='/community/fixture'||translate(left(gen_random_uuid()::text,8),'0123456789','ghijklmnop');
begin
  original:=public.fishing_console_menus('manage',previous);
  modern:=public.fishing_console_menus('manage',flags);
  if original @> '[{"id":"reports"}]' or public.fishing_console_menus('navigation',previous) @> '[{"id":"reports"}]'
    or not original @> '[{"id":"posts"}]' or jsonb_array_length(modern)<>jsonb_array_length(original)+1
    or not modern @> original then raise exception 'Incompatible legacy menu result'; end if;
  select m into strict entry from jsonb_array_elements(modern) m where m->>'id'='reports';
  if not entry @> '{"name":"Fishing_reports","section":"reports","canonicalPath":"/community/reports",
        "routeEditable":true,"movable":true,"scope":"staff","viewOptions":["/fishing/community/reports","/fishing/community/reports/index"]}'
    or not public.fishing_console_menus('navigation',flags) @> '[{"id":"reports","name":"Fishing_reports"}]'
    then raise exception 'Missing report navigation or component options'; end if;
  change:=jsonb_build_object('id','reports','version',entry->'version','title',entry->'title',
    'icon',entry->'icon','sort',entry->'sort','enabled',true,'hidden',false,'reason','回滚验证举报菜单',
    'request_id',gen_random_uuid(),'path',alternate,'component','/fishing/community/reports/index');
  begin
    perform public.fishing_console_menus('save',change||'{"component":"/fishing/community/posts"}');
    raise exception 'Accepted a different workspace component';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  perform public.fishing_console_menus('save',change);
  perform public.fishing_console_menus('save',change);
  if not public.fishing_console_menus('navigation',flags) @> jsonb_build_array(
      jsonb_build_object('id','reports','path',alternate,'canonicalPath','/community/reports'))
    then raise exception 'Custom report address failed'; end if;
  perform public.fishing_console_menus('save',change||jsonb_build_object('request_id',gen_random_uuid(),
    'version',(entry->>'version')::integer+1,'path','/community/reports','component','/fishing/community/reports'));
  restored:=public.fishing_console_menus('manage',flags);
  if not restored @> original or not restored @> '[{"id":"reports","path":"/community/reports",
      "component":"/fishing/community/reports"}]' then raise exception 'Restoring the route affected other menus'; end if;
end $read_write$;
rollback;
