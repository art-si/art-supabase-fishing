-- Never store a permanent bearer credential in cron commands or pg_net.
-- A ticket is issued in the dispatch transaction and consumed exactly once.
create table fishing_private.review_dispatch_tickets (
  id uuid primary key default gen_random_uuid(),
  operation text not null check (operation in ('probe','run')),
  expires_at timestamptz not null default clock_timestamp() + interval '1 minute'
);
alter table fishing_private.review_dispatch_tickets enable row level security;
revoke all on fishing_private.review_dispatch_tickets from public, anon, authenticated, service_role;
grant select, delete on fishing_private.review_dispatch_tickets to service_role;

create function public.fishing_review_take_ticket(ticket uuid) returns text
language sql volatile security invoker set search_path = '' as $$
  delete from fishing_private.review_dispatch_tickets
    where id=ticket and expires_at > clock_timestamp() returning operation;
$$;
revoke all on function public.fishing_review_take_ticket(uuid) from public, anon, authenticated;
grant execute on function public.fishing_review_take_ticket(uuid) to service_role;

create function fishing_private.dispatch_review(probe boolean default false) returns bigint
language plpgsql volatile security invoker set search_path = '' as $$
declare
  ticket uuid;
begin
  delete from fishing_private.review_dispatch_tickets where expires_at <= now();
  if not probe and not fishing_private.has_pending_review_jobs() then return null; end if;
  insert into fishing_private.review_dispatch_tickets(operation)
    values (case when probe then 'probe' else 'run' end) returning id into ticket;
  return net.http_post(
    url := 'https://jupuypvmgjpnpntfetqv.supabase.co/functions/v1/community-review',
    headers := jsonb_build_object('Content-Type','application/json','x-fishing-review-ticket',ticket),
    body := '{}'::jsonb, timeout_milliseconds := 125000
  );
end;
$$;
revoke all on function fishing_private.dispatch_review(boolean) from public, anon, authenticated, service_role;
select cron.schedule('fishing-review-pending', '30 seconds', 'select fishing_private.dispatch_review()');
notify pgrst, 'reload schema';
