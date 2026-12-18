-- Fishing profiles store the city name. These are unmodified seed rows only.
set local lock_timeout='5s';
do $regions$
begin
  if exists(select from fishing_private.dictionary where code='fishingCity' and version<>1)
    or (select count(*) from fishing_private.dictionary where code='fishingCity')<>393
    then raise exception 'Unexpected city data';end if;
  delete from fishing_private.dictionary where code='fishingCity';
  delete from fishing_private.dict_type where code='fishingCity';
end $regions$;

insert into fishing_private.dictionary(code,value,label,sort) values
  ('fishingDecision','comment_policy','修改评论设置',270),
  ('fishingDecision','comment_access','调整个人评论权限',280);
update fishing_private.dictionary set label='评论设置',version=version+1 where code='fishingKind' and value='settings';

-- A per-account switch can only restrict the site. Keep the existing master switch.
create function fishing_private.default_comment_policy() returns jsonb
language sql immutable set search_path='' as $$
  select '{"posts":{"enabled":true,"read":true,"write":true,"reply":true},"spots":{"enabled":true,"read":true,"write":true,"reply":true}}'::jsonb
$$;
revoke all on function fishing_private.default_comment_policy() from public,anon,authenticated;
alter table fishing_private.comment_settings
  add column rules jsonb not null default fishing_private.default_comment_policy(),
  add column revision bigint not null default 1;
create table fishing_private.comment_limits(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  rules jsonb not null, revision bigint not null
);
alter table fishing_private.comment_limits enable row level security;
revoke all on fishing_private.comment_limits from public,anon,authenticated;
create policy no_direct_access on fishing_private.comment_limits for all using(false) with check(false);

create function fishing_private.comment_access(scope text) returns jsonb
language sql stable security definer set search_path='' as $$
  with flags as (
    select c.enabled and (c.rules->scope->>'enabled')::boolean and
      coalesce((l.rules->scope->>'enabled')::boolean,true) and fishing_private.account_active() live,
      (c.rules->scope->>'read')::boolean and coalesce((l.rules->scope->>'read')::boolean,true) see,
      (c.rules->scope->>'write')::boolean and coalesce((l.rules->scope->>'write')::boolean,true)
        and not exists(select from fishing_private.posting_limits where user_id=auth.uid() and until_at>now()) post,
      (c.rules->scope->>'reply')::boolean and coalesce((l.rules->scope->>'reply')::boolean,true) respond
    from fishing_private.comment_settings c
    left join fishing_private.comment_limits l on l.user_id=auth.uid()
    where c.singleton and scope in ('posts','spots')
  )
  select jsonb_build_object('enabled',live,'read',live and see,'write',live and post,
    'reply',live and see and post and respond) from flags
$$;
create function public.fishing_comment_access(scope text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select fishing_private.comment_access(scope)
$$;
revoke all on function fishing_private.comment_access(text),public.fishing_comment_access(text) from public;
grant execute on function fishing_private.comment_access(text),public.fishing_comment_access(text) to anon,authenticated;
alter policy comments_switch_read on public.comments using (
  (select (fishing_private.comment_access('posts')->>'enabled')::boolean)
  and (author_id=(select auth.uid()) or (select (fishing_private.comment_access('posts')->>'read')::boolean))
);

-- Enforce both creation and replies even on older versions of the app.
create function fishing_private.enforce_comment_access() returns trigger
language plpgsql set search_path='' as $$
declare flags jsonb:=fishing_private.comment_access(case when tg_table_name='comments' then 'posts' else 'spots' end);
begin
  if (flags->>'write')::boolean is not true then raise exception 'COMMENTS_DISABLED' using errcode='42501';end if;
  if new.reply_to_id is not null and (flags->>'reply')::boolean is not true
    then raise exception 'COMMENT_REPLIES_DISABLED' using errcode='42501';end if;
  return new;
end $$;
revoke all on function fishing_private.enforce_comment_access() from public,anon,authenticated;
create trigger enforce_comment_access before insert on public.comments for each row execute function fishing_private.enforce_comment_access();
create trigger enforce_comment_access before insert on fishing_private.spot_discussions for each row execute function fishing_private.enforce_comment_access();

-- Only the existing owner gate can call this. A missing account id never means a global update.
create function fishing_private.configure_comments(op text, input jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  actor_id uuid:=auth.uid(); who text:=input->>'id'; person uuid; is_site boolean:=who='site';
  setting fishing_private.comment_settings; local_rule fishing_private.comment_limits;
  previous jsonb; desired jsonb:=input->'rules'; master boolean; counter bigint;
  topic text; flag text; note text:=btrim(input->>'reason'); changed text[]:='{}';
  req uuid:=(input->>'request_id')::uuid; prior fishing_private.console_actions;
  verb text:=case when is_site then 'comment_policy' else 'comment_access' end;
begin
  perform 1 from fishing_private.site_owners where user_id=actor_id for key share;
  if not found then raise exception 'FORBIDDEN';end if;
  if nullif(who,'') is null then raise exception 'INVALID_INPUT';end if;
  if not is_site then
    person:=who::uuid;
    perform 1 from public.profiles where id=person for key share;
    if not found or person=actor_id or exists(select from fishing_private.site_owners where user_id=person)
      then raise exception 'INVALID_INPUT';end if;
  end if;
  if op='save_comments' then
    perform 1 from fishing_private.comment_settings where singleton for update;
    if req is null or coalesce(length(note),0) not between 1 and 500 then raise exception 'INVALID_INPUT';end if;
    select * into prior from fishing_private.console_actions where request_id=req;
    if found then
      if prior.actor<>actor_id or prior.decision<>verb or prior.target<>who or prior.reason<>note
        then raise exception 'REVIEW_CONFLICT';end if;
      op:='comment_settings';
    end if;
  end if;
  select * into strict setting from fishing_private.comment_settings where singleton;
  if not is_site then select * into local_rule from fishing_private.comment_limits where user_id=person;end if;
  previous:=case when is_site then setting.rules else coalesce(local_rule.rules,fishing_private.default_comment_policy()) end;
  counter:=case when is_site then setting.revision else coalesce(local_rule.revision,0) end;
  master:=setting.enabled;
  if op='save_comments' then
    if input->>'version' is distinct from counter::text then raise exception 'REVIEW_CONFLICT';end if;
    if jsonb_typeof(desired) is distinct from 'object' or desired-'posts'-'spots'<>'{}'::jsonb
      then raise exception 'INVALID_INPUT';end if;
    if is_site then
      if jsonb_typeof(input->'master') is distinct from 'boolean' then raise exception 'INVALID_INPUT';end if;
      master:=(input->>'master')::boolean;
      if master<>setting.enabled then changed:=array_append(changed,'总开关'||case when master then '开启' else '关闭' end);end if;
    elsif input ? 'master' then raise exception 'INVALID_INPUT';end if;
    foreach topic in array array['posts','spots'] loop
      if jsonb_typeof(desired->topic) is distinct from 'object'
        or (desired->topic)-'enabled'-'read'-'write'-'reply'<>'{}'::jsonb then raise exception 'INVALID_INPUT';end if;
      foreach flag in array array['enabled','read','write','reply'] loop
        if jsonb_typeof(desired->topic->flag) is distinct from 'boolean' then raise exception 'INVALID_INPUT';end if;
        if desired->topic->flag is distinct from previous->topic->flag then
          changed:=array_append(changed,case when topic='posts' then '钓鱼圈' else '钓位' end||
            case flag when 'enabled' then '评论区' when 'read' then '查看他人评论' when 'write' then '发评论' else '回复' end||
            case when (desired->topic->>flag)::boolean then '开启' else '关闭' end);
        end if;
      end loop;
    end loop;
    if cardinality(changed)=0 then raise exception 'NO_CHANGES';end if;
    counter:=counter+1;
    if is_site then
      update fishing_private.comment_settings set rules=desired,enabled=master,revision=counter where singleton;
      setting.rules:=desired;
    else
      insert into fishing_private.comment_limits values(person,desired,counter)
        on conflict(user_id) do update set rules=excluded.rules,revision=excluded.revision;
    end if;
    insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
      values(req,actor_id,'settings',who,verb,note,array_to_string(changed,'、'));
    previous:=desired;
  end if;
  return jsonb_build_object('id',who,'master',master,'rules',previous,'site',setting.rules,'version',counter);
end $$;
revoke all on function fishing_private.configure_comments(text,jsonb) from public,anon,authenticated;

-- Keep existing visibility, blocking, attachment, cursor and moderation rules.
-- Fail closed if an upstream routine no longer has the expected predicate.
do $patch$
declare item record; body text; patched text;
begin
  for item in select * from (values
    ('fishing_private.comments_page(uuid, text)', $old$(select public.fishing_comments_enabled())$old$, $new$(select (fishing_private.comment_access('posts')->>'enabled')::boolean) and (c.author_id=(select auth.uid()) or (select (fishing_private.comment_access('posts')->>'read')::boolean))$new$),
    ('fishing_private.post_json(uuid)', $old$(select public.fishing_comments_enabled())$old$, $new$(select (fishing_private.comment_access('posts')->>'enabled')::boolean) and (c.author_id=(select auth.uid()) or (select (fishing_private.comment_access('posts')->>'read')::boolean))$new$),
    ('fishing_private.comment_json(uuid)', $old$where c.id=target and c.deleted_at is null$old$, $new$where c.id=target and c.deleted_at is null and (select (fishing_private.comment_access('posts')->>'enabled')::boolean) and (c.author_id=(select auth.uid()) or (select (fishing_private.comment_access('posts')->>'read')::boolean))$new$),
    ('fishing_private.comment_json(uuid)', $old$'reply_to_id',c.reply_to_id$old$, $new$'reply_to_id',case when (select (fishing_private.comment_access('posts')->>'read')::boolean) then c.reply_to_id end$new$),
    ('fishing_private.comment_json(uuid)', $old$where r.id=c.reply_to_id$old$, $new$where (select (fishing_private.comment_access('posts')->>'read')::boolean) and r.id=c.reply_to_id$new$),
    ('fishing_private.spot_discussion_list(text, uuid, text, integer)', $old$(select public.fishing_comments_enabled())$old$, $new$(select (fishing_private.comment_access('spots')->>'enabled')::boolean) and (d.author_id=(select auth.uid()) or (select (fishing_private.comment_access('spots')->>'read')::boolean))$new$),
    ('fishing_private.spot_discussion_list(text, uuid, text, integer)', $old$'reply_to_id',d.requested_reply_id$old$, $new$'reply_to_id',case when (select (fishing_private.comment_access('spots')->>'read')::boolean) then d.requested_reply_id end$new$),
    ('fishing_private.spot_discussion_list(text, uuid, text, integer)', $old$q on q.id=d.reply_to_id$old$, $new$q on (select (fishing_private.comment_access('spots')->>'read')::boolean) and q.id=d.reply_to_id$new$),
    ('fishing_private.community_spot_summary(text, uuid)', $old$(select public.fishing_comments_enabled())$old$, $new$(select (fishing_private.comment_access('spots')->>'enabled')::boolean) and (author_id=(select auth.uid()) or (select (fishing_private.comment_access('spots')->>'read')::boolean))$new$),
    ('fishing_private.community_spot_state(text)', $old$where not review_hidden$old$, $new$where (select (fishing_private.comment_access('spots')->>'read')::boolean) and not review_hidden$new$),
    ('fishing_private.can_view_media(uuid)', $old$d.id=m.spot_discussion_id$old$, $new$d.id=m.spot_discussion_id and (select (fishing_private.comment_access('spots')->>'enabled')::boolean) and (d.author_id=(select auth.uid()) or (select (fishing_private.comment_access('spots')->>'read')::boolean))$new$),
    ('fishing_private.can_view_comment_media(uuid)', $old$where c.id=target$old$, $new$where c.id=target and (select (fishing_private.comment_access('posts')->>'enabled')::boolean) and (c.author_id=(select auth.uid()) or (select (fishing_private.comment_access('posts')->>'read')::boolean))$new$),
    ('fishing_private.notification_summary()', $old$(select public.fishing_comments_enabled())$old$, $new$(case when category='system' then (select (fishing_private.comment_access('posts')->>'enabled')::boolean) else (select (fishing_private.comment_access('posts')->>'read')::boolean) end)$new$),
    ('fishing_private.notifications_api(text, jsonb)', $old$(select public.fishing_comments_enabled())$old$, $new$(case when category='system' then (select (fishing_private.comment_access('posts')->>'enabled')::boolean) else (select (fishing_private.comment_access('posts')->>'read')::boolean) end)$new$),
    ('fishing_private.notification_json(fishing_private.notifications)', $old$where c.id=n.comment_id and c.post_id=n.post_id$old$, $new$where (select (fishing_private.comment_access('posts')->>'read')::boolean) and c.id=n.comment_id and c.post_id=n.post_id$new$),
    ('fishing_private.content_reports_api(text, jsonb)', $old$if not public.fishing_comments_enabled() then$old$, $new$if not (select (fishing_private.comment_access('posts')->>'read')::boolean) then$new$),
    ('fishing_private.content_reports_api(text, jsonb)', $old$where c.id=report.target_id and c.deleted_at is null$old$, $new$where (select (fishing_private.comment_access('posts')->>'read')::boolean) and c.id=report.target_id and c.deleted_at is null$new$),
    ('fishing_private.console_change(jsonb, boolean)', $old$set enabled=choice='enable' where singleton$old$, $new$set enabled=choice='enable',revision=revision+1 where singleton$new$),
    ('fishing_private.console_api(text, jsonb)', $old$if action='save_option'$old$, $new$if action in ('comment_settings','save_comments') then
    if not owner_access then raise exception 'FORBIDDEN';end if;
    return fishing_private.configure_comments(action,payload);
  end if;
  if action='save_option'$new$),
    ('fishing_private.console_api(text, jsonb)', $old$'comments',public.fishing_comments_enabled());$old$, $new$'comments',public.fishing_comments_enabled(),
      'postComments',(select enabled and (rules->'posts'->>'enabled')::boolean from fishing_private.comment_settings),
      'spotComments',(select enabled and (rules->'spots'->>'enabled')::boolean from fishing_private.comment_settings));$new$),
    ('fishing_private.console_api(text, jsonb)', $old$b.user_id is not null muted$old$, $new$b.user_id is not null muted, case when s='users' then exists(select from fishing_private.comment_limits cl where cl.user_id=p.id and cl.rules<>fishing_private.default_comment_policy()) end comment_limited$new$),
    ('fishing_private.console_api(text, jsonb)', $old$'此前状态',a.before_state,$old$, $new$case when a.decision in ('comment_policy','comment_access') then '设置变更' else '此前状态' end,a.before_state,$new$),
    ('fishing_private.console_api(text, jsonb)', $old$case when a.section='users' then$old$, $new$case when a.section='users' or a.decision='comment_access' then$new$)
  ) as edits(signature,fragment,replacement) loop
    body:=pg_get_functiondef(item.signature::regprocedure);
    patched:=replace(body,item.fragment,item.replacement);
    if patched=body then raise exception 'Changed function contract %',item.signature;end if;
    execute patched;
  end loop;
end $patch$;
