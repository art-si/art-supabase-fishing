-- EMPTY local PostgreSQL only. Load both fixtures, the real dictionary write
-- functions (save_option and update_fixed_option), and the two menu/role migrations.
begin;

insert into fishing_private.site_owners values ('00000000-0000-4000-8000-000000000002');
do $$
begin
  if has_table_privilege('authenticated','fishing_private.platform_configuration_admin','select')
    or has_function_privilege('authenticated','fishing_private.require_configuration_admin()','execute')
    or has_function_privilege('anon','fishing_private.can_manage_configuration()','execute') then
    raise exception 'private role grant leaked';
  end if;
end
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  if not public.fishing_admin('session') @> '{"owner":true,"canManageConfiguration":false}'
    or not public.fishing_admin('moderation_fixture') @> '{"ok":true}'
    or not public.fishing_console_menus('manage') @> '[{"id":"menus"}]' then
    raise exception 'other owner lost read or moderation access';
  end if;

  begin
    perform public.fishing_console_menus('save','{}');
    raise exception 'second owner can write menu';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
  begin
    perform public.fishing_admin('save_option','{"code":"fishingMethod"}');
    raise exception 'second owner can write regular option';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
  begin
    perform public.fishing_admin('save_option','{"code":"fixedStatus"}');
    raise exception 'second owner can write fixed option';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
end
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  menu jsonb := '{"id":"posts","version":1,"title":"Synthetic menu","icon":"ri:history-line","sort":30,
    "enabled":true,"hidden":false,"reason":"synthetic test","request_id":"00000000-0000-4000-8000-000000000401"}';
  first_write jsonb := '{"code":"fishingMethod","value":"new","status":"1","sort":3,"version":0,
    "reason":"synthetic test","request_id":"00000000-0000-4000-8000-000000000402"}';
  fixed_write jsonb := '{"code":"fixedStatus","value":"active","label":"Synthetic active","status":"1","sort":3,"version":1,
    "reason":"synthetic test","request_id":"00000000-0000-4000-8000-000000000403"}';
begin
  if not public.fishing_admin('session') @> '{"owner":true,"canManageConfiguration":true}'
    or not public.fishing_console_menus('save',menu) @> '{"ok":true}'
    or not public.fishing_admin('save_option',first_write) @> '{"ok":true}'
    or not public.fishing_admin('save_option',fixed_write) @> '{"ok":true}' then
    raise exception 'platform administrator could not manage configuration';
  end if;
end
$$;

reset role;
delete from fishing_private.site_owners where user_id='00000000-0000-4000-8000-000000000001';
insert into fishing_private.site_owners values ('00000000-0000-4000-8000-000000000001');
set local role authenticated;
do $$
begin
  if not public.fishing_admin('session') @> '{"owner":true,"canManageConfiguration":false}' then
    raise exception 'restoring owner automatically restored configuration writes';
  end if;
  begin
    perform public.fishing_console_menus('save','{}');
    raise exception 'revoked binding can still write menu';
  exception when others then if sqlerrm<>'CONFIGURATION_FORBIDDEN' then raise; end if; end;
end
$$;

rollback;
