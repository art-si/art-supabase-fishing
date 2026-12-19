-- Synthetic, isolated profiles. No messages or changes to existing accounts.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';
do $test$
declare
  admin_id uuid:=gen_random_uuid();
  reviewer uuid:=gen_random_uuid();
  person uuid:=gen_random_uuid();
  mail text:=person::text||'@example.test';
  mobile text:='86'||(10000000000+floor(random()*999999999))::bigint::text;
  arg jsonb:=jsonb_build_object('section','users','id',person);
  result jsonb;
  details jsonb;
  input text;
begin
  if has_function_privilege('authenticated','fishing_private.console_user_contact(uuid)','execute')
    or has_function_privilege('anon','fishing_private.console_user_contact(uuid)','execute')
    or has_function_privilege('service_role','fishing_private.console_user_contact(uuid)','execute')
    then raise exception 'Direct contact access'; end if;
  insert into auth.users(id,phone) select u,'test-'||u::text from unnest(array[admin_id,reviewer]) u;
  insert into auth.users(id,email,phone,last_sign_in_at) values(person,mail,mobile,now());
  insert into fishing_private.moderators(user_id) values(admin_id),(reviewer);
  insert into fishing_private.site_owners(user_id) values(admin_id);
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  details:=public.fishing_admin('item',arg)->'contact';
  if details->>'phone' is distinct from mobile or details->>'email' is distinct from mail
    or details->>'last_sign_in_at' is null or details->>'role' is distinct from 'member'
    or details->>'phone_confirmed_at' is not null or details->>'email_confirmed_at' is not null
    then raise exception 'Unexpected contact or verification state'; end if;
  foreach input in array array[upper(mail),mobile,'+'||mobile,substr(mobile,3)] loop
    result:=public.fishing_admin('list',arg||jsonb_build_object('keyword',input));
    if result#>>'{records,0,id}' is distinct from person::text
      or result#>'{records,0,contact}' is distinct from details
      then raise exception 'Contact lookup failed'; end if;
  end loop;
  if fishing_private.console_member_profile(person) ?| array['contact','email','phone']
    or fishing_private.profile_json(person) ?| array['contact','email','phone']
    then raise exception 'Contact exposed on shared profile'; end if;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  if fishing_private.console_user_contact(person) is not null then raise exception 'Reviewer contact leak'; end if;
  foreach input in array array['list','item'] loop
    begin
      perform public.fishing_admin(input,arg||jsonb_build_object('keyword',mail));
      raise exception 'Reviewer accessed the users section';
    exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  end loop;
end $test$;
rollback;
