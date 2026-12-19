-- Only used by the isolated test. Reproduce production splice anchors with synthetic business data.
create or replace function fishing_private.console_api(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $fixture$
declare
  actor uuid:=auth.uid();
  owner_access boolean;
  s text:=payload->>'section';
  pages text[]:=array['posts','comments','reports','updates','spots','history'];
begin
  if actor is null then raise exception 'NOT_AUTHENTICATED'; end if;
  perform 1 from fishing_private.moderators where user_id=actor for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  owner_access:=exists(select from fishing_private.site_owners where user_id=actor);
  if owner_access then pages:=pages||array['users','settings']; end if;
  if action='session' then
    return jsonb_build_object('owner',owner_access,'pages',pages);
  elsif action='overview' then
    return jsonb_build_object('sections',pages);
  end if;
  if s is null or not s=any(pages) then raise exception 'FORBIDDEN'; end if;
  return '{"allowed":true}'::jsonb;
end;
$fixture$;
