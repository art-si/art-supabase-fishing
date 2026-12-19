-- EMPTY local PostgreSQL only. Load console-navigation-fixture.sql first.
-- This stand-in exercises the capability splice without modeling moderation payloads.
create or replace function fishing_private.console_api(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  is_owner boolean;
begin
  if actor is null then raise exception 'NOT_AUTHENTICATED'; end if;
  perform 1 from fishing_private.moderators where user_id=actor for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  is_owner := exists(select from fishing_private.site_owners where user_id=actor);
  if action='save_option' and is_owner then
    if exists(select from fishing_private.dict_type where code=payload->>'code' and not editable) then
      return fishing_private.update_fixed_option(payload);
    end if;
    return fishing_private.save_option(payload);
  end if;
  if action='session' then
    return jsonb_build_object('owner',is_owner,'pages',
      case when is_owner then '["posts","spots","history","users"]'::jsonb
        else '["posts","spots","history"]'::jsonb end);
  end if;
  if action='moderation_fixture' then return '{"ok":true}'::jsonb; end if;
  raise exception 'FORBIDDEN';
end
$$;

create function public.fishing_admin(action text,payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select fishing_private.console_api(action,payload);
$$;
revoke all on function public.fishing_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.fishing_admin(text,jsonb) to authenticated;

create table fishing_private.dict_type(code text primary key, editable boolean not null);
create table fishing_private.dictionary(
  code text not null references fishing_private.dict_type(code),
  value text not null, label text not null, status text not null, sort int not null,
  version int not null default 1, primary key(code,value)
);
create table fishing_private.console_actions(
  request_id uuid primary key, actor uuid not null, section text not null,
  target text not null, decision text not null, reason text not null, before_state text not null
);
insert into fishing_private.dict_type values ('fishingMethod',true),('fixedStatus',false);
insert into fishing_private.dictionary(code,value,label,status,sort)
values ('fishingMethod','example','Example','1',10),('fixedStatus','active','Active','1',10);
