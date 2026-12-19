begin;
do $verify$
declare tid uuid;
begin
  if has_function_privilege('anon','public.fishing_review_take_ticket(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.fishing_review_take_ticket(uuid)','EXECUTE')
    or has_function_privilege('authenticated','fishing_private.dispatch_review(boolean)','EXECUTE')
    or has_table_privilege('authenticated','fishing_private.review_dispatch_tickets','SELECT')
    then raise exception 'public worker access'; end if;
  insert into fishing_private.review_dispatch_tickets(operation) values ('probe') returning id into tid;
  set local role service_role;
  if public.fishing_review_take_ticket(tid) is distinct from 'probe'
    or public.fishing_review_take_ticket(tid) is not null then raise exception 'single use ticket'; end if;
  reset role;
  insert into fishing_private.review_dispatch_tickets(operation, expires_at)
    values ('run', now()-interval '1 second') returning id into tid;
  set local role service_role;
  if public.fishing_review_take_ticket(tid) is not null then raise exception 'expired ticket accepted'; end if;
  reset role;
end $verify$;
rollback;
