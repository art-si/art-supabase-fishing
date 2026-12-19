-- Rollback-only assertions. Run as a migration owner after the route migration.
-- The actor is the current configuration administrator. No identities are inserted or returned.
begin;
set local lock_timeout = '4s';
do $check$
declare
  actor uuid;
begin
  select user_id into strict actor from fishing_private.platform_configuration_admin;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  if has_table_privilege('authenticated','fishing_private.console_menu_view','select,insert,update,delete')
    or has_table_privilege('anon','fishing_private.console_menu_view','select,insert,update,delete')
    or has_function_privilege('anon','public.fishing_console_menus(text,jsonb)','execute')
    then raise exception 'route registry grants leaked'; end if;
  if exists (
    select from fishing_private.console_menu m where m.canonical_path is not null
      and not exists (select from fishing_private.console_menu_view v
        where v.menu_id=m.id and v.component=m.component)
  ) then raise exception 'unregistered page in console_menu'; end if;
end;
$check$;
set local role authenticated;

do $test$
declare
  flags jsonb := '{"supportsRouteEditing":true,"supportsRoleManagement":true}';
  catalog jsonb;
  old_client jsonb;
  entry jsonb;
  props jsonb;
  edit jsonb;
  candidate jsonb;
  after_edit jsonb;
  path_value text;
  version_value int;
  new_view text;
  slug text := 'fixture'||translate(substr(gen_random_uuid()::text,1,8),'0123456789','ghijklmnop');
  new_path text := '/community/'||slug;
  request_key uuid := gen_random_uuid();
begin
  catalog := public.fishing_console_menus('manage',flags);
  old_client := public.fishing_console_menus('manage','{"supportsRoleManagement":true}');
  if not catalog @> '[
      {"id":"roles","name":"FishingRoles","path":"/system/roles","canonicalPath":"/system/roles",
       "component":"/fishing/system/roles","routeEditable":false,"scope":"owner","protected":true},
      {"id":"system","component":"/index/index","routeEditable":false},
      {"id":"menus","component":"/fishing/system/menus","routeEditable":false},
      {"id":"security","component":"/fishing/system/security","routeEditable":false},
      {"id":"overview","component":"/fishing/overview","routeEditable":false},
      {"id":"users","canonicalPath":"/system/users","routeEditable":true},
      {"id":"history","canonicalPath":"/system/history","routeEditable":true},
      {"id":"dictionaries","canonicalPath":"/system/dictionaries","routeEditable":true},
      {"id":"spots","canonicalPath":"/waters/spots","routeEditable":true},
      {"id":"posts","canonicalPath":"/community/posts","routeEditable":true,
       "viewOptions":["/fishing/community/posts","/fishing/community/posts/index"]}]'::jsonb
    or not old_client @> '[
      {"id":"roles","component":"/fishing/roles"},{"id":"posts","component":"/fishing/catalog"},
      {"id":"dictionaries","component":"/fishing/dictionaries"},{"id":"menus","component":"/fishing/menu"}]'
    or exists (select from jsonb_array_elements(old_client) m
      where m ?| array['canonicalPath','routeEditable','viewOptions'])
    or public.fishing_console_menus('manage') @> '[{"id":"roles"}]'
    then raise exception 'menu route read contracts diverged'; end if;

  select m into strict entry from jsonb_array_elements(catalog) m where m->>'id'='posts';
  version_value := (entry->>'version')::integer;
  new_view := case when entry->>'component'='/fishing/community/posts/index'
    then '/fishing/community/posts' else '/fishing/community/posts/index' end;
  props := jsonb_build_object(
    'title',entry->>'title','icon',entry->>'icon','sort',entry->'sort',
    'enabled',entry->'enabled','hidden',entry->'hidden','reason','route contract test','request_id',request_key);
  edit := props || jsonb_build_object('id','posts','version',version_value,'path',new_path,'component',new_view);
  foreach path_value in array array[
    '','/','//external','/a/../b','/Auth','/foo?x','/foo/','/foo#bar','/'||repeat('a',128),
    '/auth/login','/auth/account','/404','/500','/exception','/outside/iframe','/index/index',
    '/fishing/system/menus','/fishingmenu/new','/system/settings','/community','/waters',
    '/community/comments','/community/reports','/community/updates',
    '/waters/discussions','/waters/leads','/waters/zones','/waters/official'
  ] loop
    begin
      perform public.fishing_console_menus('save',edit||jsonb_build_object('path',path_value));
      raise exception 'reserved or invalid path accepted';
    exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  end loop;
  for candidate in select value from jsonb_array_elements('[
      {"component":"/fishing/system/roles"},{"component":"/fishing/waters/spots"},
      {"component":"/fishing/community/unpublished"},{"component":"/fishing/catalog"},
      {"component":null},{"path":null},{"name":"ChangeName"},{"scope":"owner"},
      {"section":"users"},{"required_pages":[]},{"reason":"  "}]'::jsonb)
  loop
    begin
      perform public.fishing_console_menus('save',edit||candidate);
      raise exception 'unregistered view or invalid field accepted';
    exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  end loop;
  for entry in select m from jsonb_array_elements(catalog) m where m->>'id' in ('roles','system','overview')
  loop
    begin
      perform public.fishing_console_menus('save',props||jsonb_build_object(
        'id',entry->>'id','version',entry->'version','path',new_path,'enabled',true,'hidden',false));
      raise exception 'protected route was changed';
    exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  end loop;

  if not public.fishing_console_menus('save',edit) @> '{"ok":true}'
    or not public.fishing_console_menus('save',edit) @> '{"ok":true}'
    then raise exception 'save/replay failed'; end if;
  perform set_config('fishing.route_test_receipt',request_key::text,true);
  select m into strict after_edit from jsonb_array_elements(public.fishing_console_menus('manage',flags)) m
    where m->>'id'='posts';
  if not after_edit @> jsonb_build_object('version',version_value+1,'name','Fishing_posts','path',new_path,
      'component',new_view,'canonicalPath','/community/posts','section','posts','scope','staff')
    or not public.fishing_console_menus('manage') @> '[{"id":"posts","path":"/community/posts","component":"/fishing/catalog"}]'
    then raise exception 'old and new clients did not resolve the same page'; end if;
  if after_edit->'enabled'='true'::jsonb and (
    not public.fishing_console_menus('navigation',flags) @> jsonb_build_array(
      jsonb_build_object('id','posts','path',new_path,'component',new_view,'canonicalPath','/community/posts'))
    or not public.fishing_console_menus('navigation') @> '[{"id":"posts","path":"/community/posts","component":"/fishing/catalog"}]'
  ) then raise exception 'navigation lost the current or canonical address'; end if;
  begin
    perform public.fishing_console_menus('save',edit||'{"path":"/different/path"}');
    raise exception 'changed request replay accepted';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save',edit||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'stale version accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;

  select m into strict entry from jsonb_array_elements(catalog) m where m->>'id'='spots';
  foreach path_value in array array[new_path,'/community/posts'] loop
    begin
      perform public.fishing_console_menus('save',props||jsonb_build_object(
        'id','spots','version',entry->'version','path',path_value,'request_id',gen_random_uuid()));
      raise exception 'address in use or reserved by another page accepted';
    exception when others then if sqlerrm<>'MENU_EXISTS' then raise; end if; end;
  end loop;
  -- A client with no route fields still edits labels without undoing the new path or view.
  edit := (edit-'path'-'component')||jsonb_build_object(
    'version',version_value+1,'title',slug,'request_id',gen_random_uuid());
  perform public.fishing_console_menus('save',edit);
  if not public.fishing_console_menus('manage',flags) @> jsonb_build_array(
    jsonb_build_object('id','posts','title',slug,'path',new_path,'component',new_view,'version',version_value+2)
  ) then raise exception 'legacy edit reset route fields'; end if;

  perform public.fishing_console_menus('create_directory',jsonb_build_object(
    'slug',slug,'title',slug,'icon','ri:folder-line','sort',10,'reason','test','request_id',gen_random_uuid()));
  edit := props||jsonb_build_object('id','dir'||slug,'version',1,'enabled',true,'hidden',false,'request_id',gen_random_uuid());
  begin
    perform public.fishing_console_menus('save',edit||'{"enabled":false}');
    raise exception 'custom folder disabled';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save',edit||'{"path":"/changed/folder"}');
    raise exception 'custom folder route changed';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.fishing_console_menus('save',edit);
    raise exception 'non-staff actor saved a menu';
  exception when others then if sqlerrm not in ('FORBIDDEN','MENU_FORBIDDEN') then raise; end if; end;
end;
$test$;
reset role;
do $audit$
begin
  if not exists (
    select from fishing_private.console_menu_audit a
    where a.request_id=current_setting('fishing.route_test_receipt')::uuid and a.menu_id='posts'
      and a.change ?& array['reason','component','path']
      and a.before_state->>'path'<>a.change->>'path'
      and a.before_state->>'component'<>a.change->>'component'
      and (a.before_state->>'version')::integer=a.old_version
  ) then raise exception 'route change audit missing'; end if;
end;
$audit$;
rollback;
