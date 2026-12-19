-- Both callers authorize the session, section and console_catalog row first.
-- The closed-site exception is for review only. Preserve personal restrictions
-- and discussion blocks. No changes to can_view_media, Storage or mobile reads.
create function fishing_private.console_thread_visible(area text, author uuid, asset uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select case when public.fishing_comments_enabled() then fishing_private.can_view_media(asset)
    else (area='comments' or not fishing_private.is_blocked(author,auth.uid())) and exists(
      select from fishing_private.comment_settings c
      left join fishing_private.comment_limits l on l.user_id=auth.uid()
      cross join (select case area when 'comments' then 'posts' when 'discussions' then 'spots' end as scope) x
      where c.singleton and (c.rules->x.scope->>'enabled')::boolean
        and coalesce((l.rules->x.scope->>'enabled')::boolean,true)
        and (author=auth.uid() or ((c.rules->x.scope->>'read')::boolean
          and coalesce((l.rules->x.scope->>'read')::boolean,true)))
    ) end
$$;
revoke all on function fishing_private.console_thread_visible(text,uuid,uuid)
  from public,anon,authenticated,service_role;

create function fishing_private.console_thread_payload(section text, entry_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with entry as (
    select 'post:'||c.post_id as topic,c.body,c.author_id
      from public.comments c where section='comments' and c.id=entry_id and c.deleted_at is null
    union all
    select d.target,d.body,d.author_id from fishing_private.spot_discussions d
      where section='discussions' and d.id=entry_id
  ), attachments as materialized (
    select m as asset, fishing_private.console_thread_visible(section,e.author_id,m.id) as visible
    from entry e cross join public.media_assets m
    where not m.is_staged and ((section='comments' and m.comment_id=entry_id)
       or (section='discussions' and m.spot_discussion_id=entry_id))
  )
  select jsonb_build_object(
    'topic',entry.topic,'body',entry.body,
    'media',coalesce((
      select jsonb_agg(fishing_private.asset_json(a.asset) order by (a.asset).sort_order,
        case when section='comments' then (a.asset).created_at end,(a.asset).id)
      from attachments a where a.visible
    ),'[]'::jsonb),
    'media_unavailable',exists(select from attachments where visible is not true)
  )
  from entry
$$;
revoke all on function fishing_private.console_thread_payload(text,uuid)
  from public,anon,authenticated,service_role;

-- Keep the contact and moderation boundaries of console_api. Resolve only the
-- requested page, stripping the internal profile key before creating the response.
do $migration$
declare
  definition text:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  change record;
begin
  for change in select * from (values
    ('author',
      $old$p.nickname author,p.handle,coalesce(c.author_id=uid,false) own,$old$,
      $new$p.id as catalog_actor,p.nickname author,p.handle,coalesce(c.author_id=uid,false) own,$new$),
    ('page',
      $old$jsonb_agg(to_jsonb(t) ||
        case
          when s='comments' then jsonb_build_object('topic',(select 'post:'||cm.post_id from public.comments cm where cm.id=t.id::uuid))
          when s='discussions' then jsonb_build_object('topic',(select d.target from fishing_private.spot_discussions d where d.id=t.id::uuid))$old$,
      $new$jsonb_agg((to_jsonb(t)-'catalog_actor') ||
        case when s in ('posts','spots','comments','discussions','updates','zones','history') then
          jsonb_build_object('author_avatar_path',(
            select a.path from public.media_assets a
            where a.avatar_profile_id=t.catalog_actor and fishing_private.can_view_media(a.id)
          ))
        else '{}'::jsonb end ||
        case
          when s in ('comments','discussions') then fishing_private.console_thread_payload(s,t.id::uuid)$new$),
    ('comment item',
      $old$else 'comment' end,k::uuid)||fishing_private.review_detail(item); end if;$old$,
      $new$else 'comment' end,k::uuid)||fishing_private.review_detail(item)
      ||case when s='comments' then fishing_private.console_thread_payload(s,k::uuid) else '{}'::jsonb end;
  end if;$new$),
    ('discussion item',
      $old$output:=output||jsonb_build_object('media',coalesce((select jsonb_agg(fishing_private.asset_json(m) order by m.sort_order,m.id)
      from public.media_assets m where m.spot_discussion_id=k::uuid and public.fishing_comments_enabled()),'[]'::jsonb))$old$,
      $new$output:=output||fishing_private.console_thread_payload(s,k::uuid)
      ||jsonb_build_object('details',jsonb_build_object('所在钓位',item.summary))$new$),
    ('history label',
      $old$when a.section='dictionaries' then a.target when a.section='settings' then '社区评论'$old$,
      $new$when a.section='comments' then '动态评论' when a.section='discussions' then '钓位讨论'
       when a.section='dictionaries' then a.target when a.section='settings' then '社区评论'$new$)
  ) as patches(name,anchor,replacement) loop
    if array_length(string_to_array(definition,change.anchor),1) is distinct from 2 then
      raise exception 'Catalog people: unexpected console_api contract (%)',change.name;
    end if;
    definition:=replace(definition,change.anchor,change.replacement);
  end loop;
  execute definition;
end
$migration$;

-- The Edge signer forwards the caller's JWT and accepts IDs only. Do not
-- trust caller-supplied section, path, owner status or author ID. Include
-- only objects still attached to the authorized rows at signing time.
create function fishing_private.console_media_paths(ids uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pages jsonb;
begin
  pages:=fishing_private.console_api('session','{}'::jsonb)->'pages';
  if ids is null or cardinality(ids)>600 or array_ndims(ids)>1 then
    raise exception 'INVALID_INPUT';
  end if;
  return (
    with requested as materialized (
      select m.id,m.path,
        case when m.comment_id is not null then 'comments' else 'discussions' end as section,
        coalesce(m.comment_id,m.spot_discussion_id)::text as target
      from public.media_assets m
      where m.id=any(ids) and not m.is_staged
        and (m.comment_id is not null or m.spot_discussion_id is not null)
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'path',r.path) order by r.id),'[]'::jsonb)
    from requested r join fishing_private.console_catalog c on c.section=r.section and c.id=r.target
    where c.section in ('comments','discussions') and pages ? c.section
      and fishing_private.console_thread_visible(c.section,c.author_id,r.id)
  );
end $$;
create function public.fishing_admin_media_paths(ids uuid[]) returns jsonb
language sql security invoker set search_path='' as $$
  select fishing_private.console_media_paths(ids)
$$;
revoke all on function public.fishing_admin_media_paths(uuid[]), fishing_private.console_media_paths(uuid[])
  from public,anon,authenticated,service_role;
grant execute on function public.fishing_admin_media_paths(uuid[]), fishing_private.console_media_paths(uuid[])
  to authenticated;
