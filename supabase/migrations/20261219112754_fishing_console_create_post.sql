-- Only the authenticated console may initiate an owner publication. Keep the
-- mobile save_post contract, validation and media binding in write_api.
set local lock_timeout = '4s';

insert into fishing_private.dictionary(code,value,label,sort)
values ('fishingDecision','create_post','发布动态',290);

create function fishing_private.console_create_post(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $body$
declare
  actor_id uuid := auth.uid();
  post_key uuid := nullif(p->>'id','')::uuid;
  saved jsonb;
begin
  perform 1 from fishing_private.site_owners where user_id=actor_id for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  if post_key is null or p->>'audience' is distinct from 'public'
     or p ?| array['status','author_id','revision','decision','request_id']
    then raise exception 'INVALID_INPUT'; end if;

  -- Serialize with the mobile writer before checking for a reused post ID.
  perform pg_advisory_xact_lock(hashtextextended('fishing-user:'||actor_id::text,0));
  if exists(select from public.posts where id=post_key) then
    -- A retry can read the same publication. It cannot revive a hidden post,
    -- promote an existing mobile draft or re-apply content to any version.
    if not exists(select from fishing_private.console_actions a join public.posts p0 on p0.id=a.request_id
        where a.request_id=post_key and a.actor=actor_id and a.section='posts'
          and a.target=post_key::text and a.decision='create_post' and a.before_state='new'
          and p0.author_id=actor_id and p0.audience='public' and p0.status='published')
      then raise exception 'REVIEW_CONFLICT'; end if;
    return fishing_private.post_json(post_key);
  end if;

  -- Only this uncommitted receipt can authorize the INSERT. It is finalized
  -- before returning and rolls back with validation, media or write failures.
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(post_key,actor_id,'posts',post_key::text,'create_post','站点管理员在 Web 新建公开动态','creating')
    on conflict(request_id) do nothing;
  if not found then raise exception 'REVIEW_CONFLICT'; end if;
  saved := fishing_private.write_api('save_post',p);
  if saved->>'id' is distinct from post_key::text or saved->>'status' is distinct from 'published'
    then raise exception 'REVIEW_CONFLICT'; end if;
  update fishing_private.console_actions set before_state='new' where request_id=post_key;
  return saved;
end
$body$;
revoke all on function fishing_private.console_create_post(jsonb) from public,anon,authenticated,service_role;

do $migration$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
  anchor := $old$  if action='create_spot' and s='spots' then$old$;
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected console create contract';
  end if;
  execute replace(definition,anchor,$new$  if action='create_post' and s='posts' then
    if not owner_access then raise exception 'FORBIDDEN'; end if;
    return fishing_private.console_create_post(payload-'section');
  end if;
$new$||anchor);

  -- No change to the review RPC, updates, comments, or the dispatch queue.
  definition := pg_get_functiondef('fishing_private.gate_shared_publication()'::regprocedure);
  anchor := $old$      and (tg_op='INSERT' or new.author_id=auth.uid()) then
      new.status:='pending';$old$;
  if array_length(string_to_array(definition,anchor),1) is distinct from 2 then
    raise exception 'Unexpected publication gate contract';
  end if;
  execute replace(definition,anchor,$new$      and (tg_op='INSERT' or new.author_id=auth.uid()) then
      if tg_op='INSERT' and new.author_id=auth.uid() and exists(
          select from fishing_private.console_actions a where a.request_id=new.id and a.actor=new.author_id
            and a.section='posts' and a.target=new.id::text and a.decision='create_post'
            and a.before_state='creating'
        ) then return new; end if;
      new.status:='pending';$new$);
end
$migration$;
