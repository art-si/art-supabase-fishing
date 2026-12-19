-- Empty local fixture only; never run on a deployed Supabase project.
begin;
insert into fishing_private.site_owners values ('00000000-0000-4000-8000-000000000002');

do $$
begin
  if has_function_privilege('anon','fishing_private.manage_console_menu_lifecycle(text,jsonb)','execute')
    or has_function_privilege('authenticated','fishing_private.manage_console_menu_lifecycle(text,jsonb)','execute')
    or has_function_privilege('authenticated','fishing_private.console_menu_sibling_versions(text)','execute')
    or has_table_privilege('authenticated','fishing_private.console_menu_lifecycle_audit','select')
    then raise exception 'private grant leaked'; end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  begin
    perform public.fishing_console_menus('create_directory','{}');
    raise exception 'non-designated owner created a directory';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  create_request jsonb := '{"slug":"community","title":"Synthetic menu folder","icon":"ri:history-line",
    "sort":31,"reason":"synthetic create","request_id":"00000000-0000-4000-8000-000000000701"}';
  move_request jsonb := '{"id":"posts","version":1,"parent_id":"dircommunity",
    "source_versions":{"overview":1,"posts":1,"spots":1,"system":1,"dircommunity":1},
    "target_versions":{},"reason":"synthetic move","request_id":"00000000-0000-4000-8000-000000000702"}';
  restore_request jsonb := '{"id":"posts","version":2,"parent_id":null,
    "source_versions":{"posts":2},"target_versions":{"overview":1,"spots":1,"system":1,"dircommunity":2},
    "reason":"restore top-level","request_id":"00000000-0000-4000-8000-000000000703"}';
  delete_request jsonb := '{"id":"dircommunity","version":4,"reason":"remove empty",
    "request_id":"00000000-0000-4000-8000-000000000704"}';
  save_request jsonb := '{"id":"dircommunity","version":3,"title":"Edited custom folder","icon":"ri:history-line",
    "sort":31,"reason":"audit should survive","enabled":true,"hidden":false,
    "request_id":"00000000-0000-4000-8000-000000000705"}';
begin
  if not public.fishing_admin('session') @> '{"menuLifecycle":true,"canManageConfiguration":true}' then
    raise exception 'new capability missing'; end if;
  begin
    perform public.fishing_console_menus('create_directory',create_request||'{"component":"/fishing/catalog"}');
    raise exception 'arbitrary component accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  if not public.fishing_console_menus('create_directory',create_request) @> '{"ok":true,"id":"dircommunity"}'
    or not public.fishing_console_menus('create_directory',create_request) @> '{"ok":true,"id":"dircommunity"}'
    then raise exception 'create/replay failed'; end if;
  if not public.fishing_console_menus('manage') @>
    '[{"id":"dircommunity","custom":true,"component":"/index/index","movable":false,"path":"/fishingmenu/community"},
      {"id":"posts","custom":false,"movable":true,"originalParentId":null}]'
    then raise exception 'manage record metadata missing'; end if;

  begin
    perform public.fishing_console_menus('move',move_request||'{"source_versions":{"posts":1}}');
    raise exception 'incomplete source snapshot accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('move',move_request||'{"target_versions":{"posts":1}}');
    raise exception 'stale target snapshot accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('move',move_request||'{"id":"overview"}');
    raise exception 'protected page moved';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('move',move_request||'{"parent_id":"system"}');
    raise exception 'built-in destination accepted';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  if not public.fishing_console_menus('move',move_request) @> '{"ok":true,"id":"posts"}'
    or not public.fishing_console_menus('move',move_request) @> '{"ok":true,"id":"posts"}'
    then raise exception 'atomic move/replay failed'; end if;
  if not public.fishing_console_menus('navigation') @>
    '[{"id":"posts","parentId":"dircommunity","name":"Fishing_posts","path":"/community/posts","version":2,
      "scope":"staff","enabled":true,"hidden":false},{"id":"dircommunity","version":2,"custom":true}]'
    then raise exception 'canonical path, scope or folder revision lost'; end if;
  begin
    perform public.fishing_console_menus('delete',delete_request||'{"version":2}');
    raise exception 'nonempty directory was deleted';
  exception when others then if sqlerrm<>'MENU_NOT_EMPTY' then raise; end if; end;
  begin
    perform public.fishing_console_menus('delete',delete_request||'{"id":"posts","version":2}');
    raise exception 'built-in page was deleted';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  if not public.fishing_console_menus('move',restore_request) @> '{"ok":true,"id":"posts"}'
    or not public.fishing_console_menus('navigation') @> '[{"id":"posts","parentId":null,"path":"/community/posts","version":3}]'
    then raise exception 'return to root failed'; end if;
  if not public.fishing_console_menus('save',save_request) @> '{"ok":true}' then
    raise exception 'old save incompatible with custom directories'; end if;
  begin
    perform public.fishing_console_menus('save',save_request||'{"request_id":"00000000-0000-4000-8000-000000000701"}');
    raise exception 'old save accepted lifecycle request UUID reuse';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('delete',delete_request||'{"request_id":"00000000-0000-4000-8000-000000000705"}');
    raise exception 'lifecycle accepted old save request UUID reuse';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('delete',delete_request||'{"version":3}');
    raise exception 'stale deletion accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  if not public.fishing_console_menus('delete',delete_request) @> '{"ok":true,"id":"dircommunity"}'
    or not public.fishing_console_menus('delete',delete_request) @> '{"ok":true,"id":"dircommunity"}'
    then raise exception 'delete/replay failed'; end if;
  if public.fishing_console_menus('manage') @> '[{"id":"dircommunity"}]' then raise exception 'delete not persisted'; end if;
  begin
    perform public.fishing_console_menus('create_directory',create_request||
      '{"request_id":"00000000-0000-4000-8000-000000000706"}');
    raise exception 'archived identity reused';
  exception when others then if sqlerrm<>'MENU_EXISTS' then raise; end if; end;
end $$;

reset role;
do $$
begin
  if (select count(*) from fishing_private.console_menu_lifecycle_audit) <> 4
    or not exists(select from fishing_private.console_menu_audit where menu_id='dircommunity')
    or not exists(select from fishing_private.console_menu_lifecycle_audit
      where action='delete' and before_state->>'title'='Edited custom folder')
    then raise exception 'directory audits lost or duplicated'; end if;
end $$;

rollback;
