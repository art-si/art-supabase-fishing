-- Exercise both mobile RPC paths, own-only mode and owner-only configuration without persisting changes.
begin;
do $test$
declare owner_id uuid; u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid();
  p uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
  my_id uuid:=gen_random_uuid(); k text:='spot:'||q::text; opts jsonb; command jsonb; page jsonb;
  rules jsonb:=fishing_private.default_comment_policy();
begin
  select user_id into strict owner_id from fishing_private.site_owners;
  insert into auth.users(id,phone,phone_confirmed_at) values(u,'test-'||u::text,now()),(v,'test-'||v::text,now());
  insert into fishing_private.moderators(user_id) values(v);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  opts:=public.fishing_admin('comment_settings','{"id":"site"}');
  command:=jsonb_build_object('id','site','version',opts->'version','master',true,'request_id',gen_random_uuid(),
    'reason','事务验证','rules',jsonb_set(rules,'{spots,enabled}','false'));
  opts:=public.fishing_admin('save_comments',command);
  perform public.fishing_admin('save_comments',command);
  if (public.fishing_comment_access('spots')->>'enabled')::boolean or not (public.fishing_comment_access('posts')->>'write')::boolean then
    raise exception 'channel isolation failed';end if;
  begin
    perform public.fishing_admin('save_comments',command||jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'stale write succeeded';
  exception when others then if sqlerrm<>'REVIEW_CONFLICT' then raise;end if;end;
  insert into public.posts(id,author_id,title,body,kind,occurred_on,audience,status)
    values(p,u,'测试动态','测试正文','experience',current_date,'public','published');
  insert into public.fishing_spots(id,author_id,name,city,water_type,observed_on,audience,status)
    values(q,u,'测试钓位','杭州市','水库',current_date,'public','published');
  begin
    insert into fishing_private.spot_discussions(id,target,author_id,body) values(d,k,v,'不可见讨论');
    raise exception 'closed spot accepted a comment';
  exception when others then if sqlerrm<>'COMMENTS_DISABLED' then raise;end if;end;
  perform public.fishing_admin('save_comments',command||jsonb_build_object('version',opts->'version','rules',rules,'request_id',gen_random_uuid()));
  perform set_config('request.jwt.claim.sub',v::text,true);
  begin
    perform public.fishing_admin('save_comments',command);
    raise exception 'moderator changed settings';
  exception when others then if sqlerrm<>'FORBIDDEN' then raise;end if;end;
  insert into public.comments(id,post_id,author_id,body) values(c,p,v,'不可见评论');
  insert into fishing_private.spot_discussions(id,target,author_id,body) values(d,k,v,'不可见讨论');
  perform set_config('request.jwt.claim.sub',u::text,true);
  insert into public.comments(id,post_id,author_id,body,reply_to_id) values(my_id,p,u,'本人评论',c);
  insert into fishing_private.spot_discussions(id,target,author_id,body,reply_to_id,requested_reply_id) values(gen_random_uuid(),k,u,'本人讨论',d,d);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  command:=jsonb_build_object('id',u,'version',0,'request_id',gen_random_uuid(),'reason','测试查看范围',
    'rules',jsonb_set(jsonb_set(jsonb_set(rules,'{posts,read}','false'),'{spots,read}','false'),'{posts,write}','false'));
  opts:=public.fishing_admin('save_comments',command);
  if not exists(select from jsonb_array_elements(public.fishing_admin('list','{"section":"users","size":100}')->'records') x
    where x->>'id'=u::text and (x->>'comment_limited')::boolean) then raise exception 'restriction missing in list';end if;
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  if (select count(*) from public.comments where post_id=p)<>1 then raise exception 'RLS exposed comment';end if;
  page:=public.fishing_read('comments',jsonb_build_object('id',p));
  if (page->>'total')::int is distinct from 1 or page::text like '%不可见%' or page::text like '%'||c::text||'%'
    or page->'items'->0->>'body' is distinct from '本人评论' then raise exception 'post visibility';end if;
  page:=public.fishing_spot_community('comments',jsonb_build_object('target',k));
  if (page#>>'{summary,comments}')::int is distinct from 1 or page::text like '%不可见%' or page::text like '%'||d::text||'%'
    or page->'items'->0->>'body' is distinct from '本人讨论' then raise exception 'spot visibility';end if;
  execute 'reset role';
  if (fishing_private.post_json(p)->>'comment_count')::int<>1 then raise exception 'post count';end if;
  perform fishing_private.notification_summary();
  if fishing_private.notifications_api('page','{"category":"interaction"}')::text like '%不可见%' then raise exception 'notifications';end if;
  begin
    perform fishing_private.comment_write('comment',jsonb_build_object('id',gen_random_uuid(),'post_id',p,'body','禁止发送'));
    raise exception 'wrote while disabled';
  exception when others then if sqlerrm<>'COMMENTS_DISABLED' then raise;end if;end;
  perform public.fishing_spot_community('comment',jsonb_build_object('target',k,'id',gen_random_uuid(),'body','允许讨论'));
  if (public.fishing_comment_access('spots')->>'reply')::boolean then raise exception 'own-only granted replies';end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  opts:=public.fishing_admin('save_comments',command||jsonb_build_object('version',opts->'version','request_id',gen_random_uuid(),
    'rules',jsonb_set(rules,'{posts,reply}','false')));
  perform set_config('request.jwt.claim.sub',u::text,true);
  begin
    perform fishing_private.comment_write('comment',jsonb_build_object('id',gen_random_uuid(),'post_id',p,'reply_to_id',c,'body','不允许回复'));
    raise exception 'reply accepted';
  exception when others then if sqlerrm<>'COMMENT_REPLIES_DISABLED' then raise;end if;end;
  perform fishing_private.comment_write('comment',jsonb_build_object('id',gen_random_uuid(),'post_id',p,'body','允许评论'));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.fishing_admin('save_comments',command||jsonb_build_object('version',opts->'version','request_id',gen_random_uuid(),'rules',rules));
  opts:=public.fishing_admin('comment_settings','{"id":"site"}');
  perform public.fishing_admin('save_comments',jsonb_build_object('id','site','master',false,'rules',rules,'version',opts->'version','request_id',gen_random_uuid(),'reason','关闭验证'));
  perform set_config('request.jwt.claim.sub',u::text,true);
  if (public.fishing_read('comments',jsonb_build_object('id',p))->>'total')::int<>0 or
     (public.fishing_spot_community('comments',jsonb_build_object('target',k))#>>'{summary,comments}')::int<>0
    then raise exception 'master did not close both';end if;
end $test$;
rollback;
