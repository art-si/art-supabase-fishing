-- Run only in an isolated database whose test fixture provides these three synthetic accounts:
-- owner ...001, moderator ...002 and member ...003. Never run against a deployed database.
begin;

do $$
begin
  if has_function_privilege('anon','public.fishing_console_menus(text,jsonb)','execute') then
    raise exception 'anonymous execute grant leaked';
  end if;
  if has_table_privilege('authenticated','fishing_private.console_menu','select')
    or has_table_privilege('authenticated','fishing_private.console_menu','update')
    or has_table_privilege('authenticated','fishing_private.console_menu_audit','select') then
    raise exception 'private table grant leaked';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
do $$
begin
  begin
    perform public.fishing_console_menus('navigation');
    raise exception 'member received a navigation tree';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
declare response jsonb;
begin
  response := public.fishing_console_menus('navigation');
  if not response @> '[{"id":"posts"},{"id":"security"},{"id":"overview"}]'::jsonb
    or exists(select from jsonb_array_elements(response) r where r->>'id' in ('menus','users','dictionaries'))
    then raise exception 'moderator scope mismatch: %',response; end if;
  begin
    perform public.fishing_console_menus('manage');
    raise exception 'moderator can manage menus';
  exception when others then if sqlerrm<>'MENU_FORBIDDEN' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save','{}');
    raise exception 'moderator can write menus';
  exception when others then if sqlerrm<>'MENU_FORBIDDEN' then raise; end if; end;
  begin
    update fishing_private.console_menu set hidden=true;
    raise exception 'direct mutation is possible';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  edit jsonb := '{"id":"posts","version":1,"title":"社区审核","icon":"ri:history-line","sort":3,
    "enabled":true,"hidden":true,"reason":"synthetic audit check","request_id":"00000000-0000-4000-8000-000000000101"}';
  outcome jsonb;
begin
  if not public.fishing_console_menus('navigation') @> '[{"id":"menus"},{"id":"users"}]'::jsonb
    or public.fishing_console_menus('navigation') @> '[{"id":"security"}]'::jsonb
    then raise exception 'owner scope mismatch'; end if;
  if not public.fishing_console_menus('manage') @> '[{"id":"security"}]'::jsonb
    then raise exception 'owner cannot manage moderator navigation'; end if;
  if not (public.fishing_console_menus('save',edit)->>'ok')::boolean
    or not (public.fishing_console_menus('save',edit)->>'ok')::boolean
    then raise exception 'write/replay failed'; end if;
  outcome := public.fishing_console_menus('navigation');
  if not outcome @> '[{"id":"posts","title":"社区审核","icon":"ri:history-line","hidden":true,"sort":3,"version":2}]'
    then raise exception 'saved navigation did not round-trip'; end if;
  begin
    perform public.fishing_console_menus('save',edit||'{"title":"Changed replay"}');
    raise exception 'accepted incompatible retry';
  exception when others then if sqlerrm<>'EDIT_REQUEST_REUSED' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save',edit||'{"request_id":"00000000-0000-4000-8000-000000000102"}');
    raise exception 'accepted a stale version';
  exception when others then if sqlerrm<>'MENU_CONFLICT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save',edit||'{"component":"/fishing/menu"}');
    raise exception 'accepted a foreign component';
  exception when others then if sqlerrm<>'INVALID_INPUT' then raise; end if; end;
  begin
    perform public.fishing_console_menus('save',edit||'{"id":"menus","enabled":false,"request_id":"00000000-0000-4000-8000-000000000103"}');
    raise exception 'disabled a protected entry';
  exception when others then if sqlerrm<>'MENU_PROTECTED' then raise; end if; end;
  perform public.fishing_console_menus('save',edit||'{"enabled":false,"version":2,"request_id":"00000000-0000-4000-8000-000000000104"}');
  if public.fishing_console_menus('navigation') @> '[{"id":"posts"}]'::jsonb
    or not public.fishing_console_menus('manage') @> '[{"id":"posts","enabled":false,"version":3}]'::jsonb
    then raise exception 'a disabled entry leaked or became unrestorable'; end if;
end $$;

reset role;
do $$
begin
  if (select count(*) from fishing_private.console_menu_audit) <> 2 then
    raise exception 'writes were not audited exactly once';
  end if;
end $$;

rollback;
