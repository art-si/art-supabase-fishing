-- Isolated synthetic accounts only; never point this fixture at a deployed database.
begin;

do $$
begin
  if has_function_privilege('anon','fishing_private.reorder_console_menu(jsonb)','execute')
    or has_function_privilege('authenticated','fishing_private.reorder_console_menu(jsonb)','execute')
    or has_table_privilege('authenticated','fishing_private.console_menu','update')
    then raise exception 'new permission leaked'; end if;
end
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  begin
    perform public.fishing_console_menus('reorder','{}');
    raise exception 'moderator reordered menus';
  exception when others then if sqlerrm<>'MENU_FORBIDDEN' then raise; end if; end;
end
$$;

reset role;
insert into fishing_private.site_owners values ('00000000-0000-4000-8000-000000000002');
set local role authenticated;
do $$
begin
  if not public.fishing_admin('session') @> '{"menuOrdering":true,"canManageConfiguration":false}' then
    raise exception 'capability should not grant writing';
  end if;
  begin
    perform public.fishing_console_menus('reorder','{}');
    raise exception 'non-designated owner reordered menus';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
end
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  initial jsonb := '{"ids":["spots","overview","posts","system"],
    "versions":{"overview":1,"posts":1,"spots":1,"system":1},"reason":"synthetic sort",
    "request_id":"00000000-0000-4000-8000-000000000601"}';
  args jsonb;
  result jsonb;
  actual_ids text[];
begin
  if not public.fishing_admin('session') @> '{"menuOrdering":true,"canManageConfiguration":true}' then
    raise exception 'designated owner missing permission';
  end if;
  if not public.fishing_console_menus('manage') @> '[{"id":"spots","updatedAt":null}]' then
    raise exception 'untouched menus should have no last edit';
  end if;
  begin
    perform public.fishing_console_menus('reorder',initial||
      '{"ids":["spots","overview"],"versions":{"overview":1,"spots":1}}');
    raise exception 'incomplete sibling group accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('reorder',initial||
      '{"ids":["spots","overview","history","system"],"versions":{"overview":1,"history":1,"spots":1,"system":1}}');
    raise exception 'cross-parent reordering accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('reorder',initial||'{"hidden":true}');
    raise exception 'non-order mutation accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('reorder',initial||'{"ids":["spots","spots","posts","system"]}');
    raise exception 'duplicate menu accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('reorder',initial||
      '{"versions":{"overview":1,"posts":1,"spots":1.2,"system":1}}');
    raise exception 'fractional revision accepted';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  if not public.fishing_console_menus('reorder',initial) @> '{"ok":true}'
    or not public.fishing_console_menus('reorder',initial) @> '{"ok":true}'
    then raise exception 'reorder/retry failed'; end if;

  result := public.fishing_console_menus('manage');
  select array_agg(row->>'id' order by ord) into actual_ids
    from jsonb_array_elements(result) with ordinality x(row,ord)
    where row->'parentId'='null';
  if actual_ids is distinct from array['spots','overview','posts','system']
    or not result @> '[{"id":"overview","version":2,"protected":true,"path":"/overview","enabled":true,"hidden":false},
      {"id":"system","version":1,"updatedAt":null},{"id":"users","parentId":"system","version":1,"updatedAt":null}]'
    or exists (
      select from jsonb_array_elements(result) r
      where r->>'id' in ('spots','overview','posts') and r->>'updatedAt' is null
    )
    then raise exception 'order, revisions, last edit or protected metadata mismatch: %',result; end if;
  if exists (select from jsonb_array_elements(public.fishing_console_menus('navigation')) r where r ? 'updatedAt')
    then raise exception 'navigation contract unexpectedly changed'; end if;

  begin
    perform public.fishing_console_menus('reorder',initial||'{"reason":"different retry"}');
    raise exception 'incompatible retry accepted';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;

  args := initial||'{"ids":["overview","posts","spots","system"],
    "request_id":"00000000-0000-4000-8000-000000000602"}';
  begin
    perform public.fishing_console_menus('reorder',args);
    raise exception 'stale sibling versions accepted';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;

  begin
    perform public.fishing_console_menus('reorder',initial||'{"versions":{"overview":2,"posts":2,"spots":2,"system":1},
      "request_id":"00000000-0000-4000-8000-000000000603"}');
    raise exception 'unchanged order written';
  exception when others then if sqlerrm<>'NO_CHANGES' then raise; end if; end;

  args := '{"id":"posts","version":2,"title":"Synthetic name","icon":"ri:history-line","sort":30,
    "enabled":true,"hidden":false,"reason":"synthetic action",
    "request_id":"00000000-0000-4000-8000-000000000601"}';
  begin
    perform public.fishing_console_menus('save',args);
    raise exception 'save ignored a batch request id';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  if not public.fishing_console_menus('save',args||
    '{"request_id":"00000000-0000-4000-8000-000000000604"}') @> '{"ok":true}'
    or not public.fishing_console_menus('manage') @> '[{"id":"posts","title":"Synthetic name","version":3}]'
    then raise exception 'single edit compatibility lost'; end if;
end
$$;

reset role;
do $$
begin
  if (select count(*) from fishing_private.console_menu_audit) <> 2
    or (select jsonb_array_length(before_state->'rows') from fishing_private.console_menu_audit
      where request_id='00000000-0000-4000-8000-000000000601') is distinct from 4
    then raise exception 'batch and individual audits are incomplete or duplicated'; end if;
end
$$;
rollback;
