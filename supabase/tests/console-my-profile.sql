-- Verify the mobile API used by the Web personal center. Only synthetic rows, no Storage writes.
begin;
do $test$
declare
  me uuid:=gen_random_uuid();
  picture uuid:=gen_random_uuid();
  my_name text:='西湖测试'||left(me::text,6);
  data jsonb;
begin
  insert into auth.users(id,phone,phone_confirmed_at) values(me,'test-'||me::text,now());
  perform set_config('request.jwt.claim.sub',me::text,true);
  data:=public.fishing_read('profile','{}')->'profile';
  if data->>'id' is distinct from me::text or coalesce(data->>'handle','')=''
    then raise exception 'Profile read mismatch'; end if;

  insert into public.media_assets(id,owner_id,path,kind,size,width,height,is_staged)
    values(picture,me,me::text||'/'||picture::text||'.jpg','image',300,200,300,false);
  data:=public.fishing_write('update_profile',jsonb_build_object(
    'nickname',my_name,'city','杭州市','method','台钓、路亚','avatar_id',picture));
  if data#>>'{avatar,id}' is distinct from picture::text or coalesce(data#>>'{avatar,path}','')=''
    or data->>'city' is distinct from '杭州市' or data->>'method' is distinct from '台钓、路亚'
    then raise exception 'Profile fields mismatch'; end if;

  data:=public.fishing_write('update_profile','{"bio":"周末野钓"}');
  if data#>>'{avatar,id}' is distinct from picture::text or data->>'bio' is distinct from '周末野钓'
    or data->>'nickname' is distinct from my_name
    then raise exception 'Partial update changed unrelated fields'; end if;

  perform public.fishing_write('update_profile','{"avatar_id":null}');
  data:=public.fishing_read('profile','{}')->'profile';
  if data->>'avatar' is not null or data->>'bio' is distinct from '周末野钓'
    or data->>'id' is distinct from me::text then raise exception 'Avatar not removed'; end if;
end $test$;
rollback;
