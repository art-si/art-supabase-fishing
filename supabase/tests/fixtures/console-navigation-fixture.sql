-- Only an EMPTY local Postgres test database. Never apply to a Supabase project.
-- A minimal stand-in for existing Fishing session plumbing; the menu migration itself is real.
create role anon;
create role authenticated;
create schema auth;
create schema fishing_private;
grant usage on schema fishing_private to authenticated;

create function auth.uid() returns uuid language sql stable set search_path='' as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table fishing_private.moderators(user_id uuid primary key);
create table fishing_private.site_owners(
  user_id uuid primary key references fishing_private.moderators(user_id)
);
insert into fishing_private.moderators values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
insert into fishing_private.site_owners values ('00000000-0000-4000-8000-000000000001');

create function fishing_private.console_api(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  is_owner boolean;
begin
  if action is distinct from 'session' then raise exception 'NO_FIXTURE'; end if;
  if actor is null then raise exception 'NOT_AUTHENTICATED'; end if;
  perform 1 from fishing_private.moderators where user_id=actor for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  is_owner := exists(select from fishing_private.site_owners where user_id=actor);
  return jsonb_build_object('owner',is_owner,'pages',
    case when is_owner then '["posts","spots","history","users"]'::jsonb
      else '["posts","spots","history"]'::jsonb end);
end;
$$;
