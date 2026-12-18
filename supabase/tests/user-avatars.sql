begin;
do $test$
declare
  actor uuid := (select user_id from fishing_private.site_owners limit 1);
  page jsonb;
begin
  assert actor is not null;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  page := public.fishing_admin('list','{"section":"users","current":1,"size":100}');
  assert jsonb_array_length(page->'records') > 0;
  assert not exists (
    select from jsonb_array_elements(page->'records') r
    where not (r ? 'avatar_path') or r->>'avatar_path' is distinct from (
      select a.path from public.media_assets a where a.avatar_profile_id=(r->>'id')::uuid
      and fishing_private.can_view_media(a.id)
    )
  );
  page := public.fishing_admin('list','{"section":"comments","size":10}');
  assert not exists (select from jsonb_array_elements(page->'records') r where r ? 'avatar_path');
end
$test$;
rollback;
