-- Fishing console only. Call through fishing_admin('change', ...), after the
-- existing account locks, request receipt, reason and version checks.
set local lock_timeout = '5s';

create function fishing_private.reset_account_password(target uuid) returns text
language plpgsql set search_path = '' as $reset$
declare
  actor uuid := auth.uid();
  secret text;
begin
  perform 1 from fishing_private.site_owners where user_id=actor for key share;
  if not found then raise exception 'FORBIDDEN'; end if;
  perform 1 from auth.sessions
    where user_id=actor and id=nullif(auth.jwt()->>'session_id','')::uuid
      and (not_after is null or not_after>now()) for key share;
  if not found then raise exception 'NOT_AUTHENTICATED'; end if;
  if target=actor or exists(select from fishing_private.site_owners where user_id=target) then
    raise exception 'SELF_REVIEW';
  end if;
  perform 1 from auth.users u
    where u.id=target and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and not coalesce(u.is_super_admin,false) and not u.is_anonymous and not u.is_sso_user
      and ((u.phone_confirmed_at is not null and nullif(u.phone,'') is not null)
        or (u.email_confirmed_at is not null and nullif(u.email,'') is not null))
    for update;
  if not found then raise exception 'PASSWORD_RESET_UNAVAILABLE'; end if;

  -- Auth and H5 accept this 24-character alphabet. No client-supplied password,
  -- confirmation flags or plaintext in the persistent action receipt.
  loop
    secret := translate(encode(extensions.gen_random_bytes(18),'base64'),'+/','-_');
    exit when secret ~ '[A-Z]' and secret ~ '[a-z]' and secret ~ '[0-9]';
  end loop;
  update auth.users
    set encrypted_password=extensions.crypt(secret,extensions.gen_salt('bf',10)),
        recovery_token='', recovery_sent_at=null,
        reauthentication_token='', reauthentication_sent_at=null, updated_at=clock_timestamp()
    where id=target;
  delete from auth.one_time_tokens
    where user_id=target and token_type in ('recovery_token','reauthentication_token');
  delete from auth.refresh_tokens where user_id=target::text and session_id is null;
  delete from auth.sessions where user_id=target;
  perform set_config('response.headers','[{"Cache-Control":"no-store"}]',true);
  return secret;
end
$reset$;
revoke all on function fishing_private.reset_account_password(uuid) from public,anon,authenticated,service_role;

-- Preserve all unrelated actions. Only the first successful change returns a
-- secret. The early receipt path still returns just {"ok":true} on a retry.
do $migration$
declare
  body text;
  change record;
begin
  for change in select * from (values
    ('console_change(jsonb,boolean)', 'receipt fishing_private.console_actions;',
      'receipt fishing_private.console_actions; generated_password text;'),
    ('console_change(jsonb,boolean)', $old$if choice in ('edit_profile','disable_account','enable_account','delete_account') then$old$,
      $new$if choice='reset_password' then
      if note !~ '[^[:space:]]' or input ?| array['password','new_password','profile','confirmation'] then
        raise exception 'INVALID_INPUT';
      end if;
      generated_password:=fishing_private.reset_account_password(k::uuid);
    elsif choice in ('edit_profile','disable_account','enable_account','delete_account') then$new$),
    ('console_change(jsonb,boolean)', 'values(rid,uid,s,k,choice,note,old.state);',
      $new$values(rid,uid,s,k,choice,note,old.state);
  if generated_password is not null then
    return jsonb_build_object('ok',true,'password',generated_password);
  end if;$new$),
    -- Re-check live sessions even for unexpired access tokens issued before a reset.
    ('account_active()', $old$a.decision='disable_account'$old$,
      $new$a.decision in ('disable_account','reset_password')$new$),
    -- A user changing their own credentials invalidates an already-open admin dialog.
    ('console_token(text,text,text,integer)', 'p.method,p.bio,u.banned_until,',
      'p.method,p.bio,u.banned_until,u.updated_at,')
  ) as x(signature,anchor,replacement) loop
    body:=pg_get_functiondef(('fishing_private.'||change.signature)::regprocedure);
    if coalesce(array_length(string_to_array(body,change.anchor),1),0)<>2 then
      raise exception 'Unexpected contract %',change.signature;
    end if;
    execute replace(body,change.anchor,change.replacement);
  end loop;
end
$migration$;
