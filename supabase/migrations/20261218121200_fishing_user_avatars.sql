-- Attach only visible avatar paths to the owner-only user page, after pagination.
do $migration$
declare
  body text := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  before_sql text := 'jsonb_agg(to_jsonb(t) order by t.created_at desc nulls last,t.id desc) from page t';
  after_sql text := $patch$jsonb_agg(to_jsonb(t) ||
        case when owner_access and s='users' then jsonb_build_object('avatar_path', (
          select a.path from public.media_assets a
          where a.avatar_profile_id=t.id::uuid and fishing_private.can_view_media(a.id)
        )) else '{}'::jsonb end
        order by t.created_at desc nulls last,t.id desc) from page t$patch$;
begin
  if strpos(body, before_sql) = 0 then raise exception 'USER_LIST_CONTRACT_CHANGED'; end if;
  execute replace(body, before_sql, after_sql);
end
$migration$;
