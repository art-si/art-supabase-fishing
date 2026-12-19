-- Keep the existing queue permissions, distance projection and sort order.
set local lock_timeout='5s';
do $migration$
declare
  waters text:=pg_get_functiondef('fishing_private.console_waters(text,jsonb)'::regprocedure);
  catalog text:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  change text[];
  anchor text:=$old$when s='spots' and t.kind in ('discussion','reply') then$old$;
begin
  -- Both lead list and detail consume these facts. Only pass the public object key,
  -- never the full discovery card, an arbitrary URL or its location metadata.
  foreach change slice 1 in array array[
    [$old$null::jsonb tags,null::text source_name,$old$,
     $new$null::jsonb tags,null::text source_name,null::text frame_key,$new$],
    [$old$a.card->'labels',a.card#>>'{source,title}',$old$,
     $new$a.card->'labels',a.card#>>'{source,title}',
        case when a.catalog_status='published' and a.valid_until>now()
          and a.card#>>'{catchFrame,sourceUrl}'=a.card#>>'{source,url}'
          and a.card#>>'{source,url}' like 'https://%'
          and a.card#>>'{catchFrame,key}' ~ '^[a-f0-9]{64}[.]jpg$'
          and jsonb_typeof(a.card#>'{catchFrame,seconds}')='number'
          and a.card#>>'{catchFrame,seconds}' ~ '^[0-9]{1,5}$'
          and a.card#>'{catchFrame,seconds}' <= '86400'::jsonb
          then a.card#>>'{catchFrame,key}' end,$new$],
    [$old$'tags',tags,'source_name',source_name$old$,
     $new$'tags',tags,'source_name',source_name,'frame_key',frame_key$new$]
  ] loop
    if array_length(string_to_array(waters,change[1]),1) is distinct from 2 then
      raise exception 'Unexpected console_waters definition';
    end if;
    waters:=replace(waters,change[1],change[2]);
  end loop;
  execute waters;

  -- Fetch only the visible page's ordered photos. The client signs them together
  -- with the avatars under the current session's Storage permissions.
  if array_length(string_to_array(catalog,anchor),1) is distinct from 2 then
    raise exception 'Unexpected console_api definition';
  end if;
  execute replace(catalog,anchor,$new$when s='spots' and t.kind='spot' then jsonb_build_object('media',coalesce((
            select jsonb_agg(jsonb_build_object('kind',a.kind,'path',a.path) order by a.sort_order,a.created_at,a.id)
            from public.media_assets a where a.spot_id=t.id::uuid and not a.is_staged
              and a.kind='image' and fishing_private.can_view_media(a.id)
          ),'[]'::jsonb))
          $new$||anchor);
end $migration$;
