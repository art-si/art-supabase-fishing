-- Random is still the default for clients built before the mode selector.
set local lock_timeout = '5s';

create function fishing_private.reset_account_password(target uuid, input jsonb) returns jsonb
language plpgsql set search_path = '' as $reset$
declare
  actor uuid := auth.uid();
  mode text := case when input ? 'password_mode' then input->>'password_mode' else 'random' end;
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

  if mode='custom' then
    if jsonb_typeof(input->'new_password') is distinct from 'string' then
      raise exception 'INVALID_RESET_PASSWORD';
    end if;
    secret:=input->>'new_password';
    -- Count characters, then enforce the Auth hash input byte limit without truncation.
    if char_length(secret)<6 or octet_length(secret)>72 then
      raise exception 'INVALID_RESET_PASSWORD';
    end if;
    if position(secret in (input->>'reason'))>0 then raise exception 'PASSWORD_IN_REASON'; end if;
  elsif mode='random' and not (input ? 'new_password') then
    loop
      secret := translate(encode(extensions.gen_random_bytes(18),'base64'),'+/','-_');
      exit when secret ~ '[A-Z]' and secret ~ '[a-z]' and secret ~ '[0-9]';
    end loop;
  else
    raise exception 'INVALID_INPUT';
  end if;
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
  if mode='custom' then return jsonb_build_object('ok',true,'password_mode',mode); end if;
  return jsonb_build_object('ok',true,'password',secret);
end
$reset$;
revoke all on function fishing_private.reset_account_password(uuid,jsonb) from public,anon,authenticated,service_role;

-- Keep version checks, receipts and all non-password decisions unchanged.
do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.console_change(jsonb,boolean)'::regprocedure);
  change record;
begin
  for change in select * from (values
    ('generated_password text;', 'reset_result jsonb;'),
    ($old$array['password','new_password','profile','confirmation']$old$,
     $new$array['password','profile','confirmation']$new$),
    ('generated_password:=fishing_private.reset_account_password(k::uuid);',
     'reset_result:=fishing_private.reset_account_password(k::uuid,input);'),
    ($old$if generated_password is not null then
    return jsonb_build_object('ok',true,'password',generated_password);
  end if;$old$,
     'if reset_result is not null then return reset_result; end if;')
  ) as x(anchor,replacement) loop
    if coalesce(array_length(string_to_array(body,change.anchor),1),0)<>2 then
      raise exception 'Unexpected password reset contract';
    end if;
    body:=replace(body,change.anchor,change.replacement);
  end loop;
  execute body;
end
$migration$;

drop function fishing_private.reset_account_password(uuid);
