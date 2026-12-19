-- A private water report is NOT a submission. The owner explicitly sends
-- a separate, limited snapshot to platform reviewers. No historical import.
set local lock_timeout='4s';

create table fishing_private.water_cases (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.water_reports(id) on delete cascade,
  category text not null check (category in ('electric','net','poison','other')),
  province text not null,
  city text not null,
  district text not null,
  observed_at timestamptz not null,
  summary text not null check (length(summary) between 5 and 500),
  created_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check (status in ('pending','actioned','dismissed')),
  revision integer not null default 1 check (revision>0),
  resolution text not null default '',
  resolved_at timestamptz,
  check ((status='pending' and resolution='' and resolved_at is null) or
         (status<>'pending' and length(resolution) between 1 and 500 and resolved_at is not null))
);
create index water_cases_created on fishing_private.water_cases(created_at desc,id desc);
create index water_cases_status on fishing_private.water_cases(status,created_at desc,id desc);

-- Retain a receipt even after withdrawal, never a copy of the submitted text.
create table fishing_private.water_case_receipts (
  actor uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  operation text not null check (operation in ('submit','withdraw','decide')),
  case_id uuid not null,
  fingerprint bytea not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor,request_id)
);
create index water_case_receipts_case on fishing_private.water_case_receipts(case_id);
alter table fishing_private.water_cases enable row level security;
alter table fishing_private.water_case_receipts enable row level security;
revoke all on fishing_private.water_cases,fishing_private.water_case_receipts from public,anon,authenticated,service_role;

-- This explicit allowlist applies to both the owner and a reviewer. In
-- particular, neither the source id nor an account identifier leaves the RPC.
create function fishing_private.water_case_json(entry fishing_private.water_cases,own boolean) returns jsonb
language sql stable strict set search_path='' as $$
  select jsonb_build_object(
    'id',entry.id,'category',entry.category,'province',entry.province,'city',entry.city,'district',entry.district,
    'observed_at',entry.observed_at,'created_at',entry.created_at,'summary',entry.summary,'status',entry.status,
    'revision',entry.revision,'self',own,'resolution',entry.resolution,'resolved_at',entry.resolved_at)
$$;
revoke all on function fishing_private.water_case_json(fishing_private.water_cases,boolean)
  from public,anon,authenticated,service_role;

create function fishing_private.water_cases_api(op text,input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid:=auth.uid();
  entry fishing_private.water_cases;
  receipt fishing_private.water_case_receipts;
  permitted text[];
  target uuid;
  request_key uuid;
  expected integer;
  signature bytea;
  note text;
  choice text;
  requester boolean;
  source_fields record;
  result jsonb;
  term text;
  state_filter text;
  page_number integer;
  page_size integer;
begin
  if actor_id is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if not fishing_private.account_active() then raise exception 'ACCOUNT_DISABLED'; end if;
  if jsonb_typeof(input) is distinct from 'object' then raise exception 'INVALID_INPUT'; end if;
  case op
    when 'mine' then permitted:=array['report_id'];
    when 'submit' then permitted:=array['report_id','revision','summary','request_id'];
    when 'withdraw' then permitted:=array['id','revision','request_id'];
    when 'queue' then permitted:=array['keyword','state','page','size'];
    when 'decide' then permitted:=array['id','revision','request_id','decision','reason'];
    else raise exception 'INVALID_INPUT';
  end case;
  if input-permitted<>'{}'::jsonb then raise exception 'INVALID_INPUT'; end if;

  -- Check live account, moderator membership and the same effective page grant
  -- as fishing_admin('list',{section:'reports'}), including on write retries.
  if op in ('queue','decide') then
    if (fishing_private.console_api('session','{}'::jsonb)->'pages' ? 'reports') is not true
      then raise exception 'FORBIDDEN'; end if;
  end if;

  if op='queue' then
    term:=lower(btrim(coalesce(input->>'keyword','')));
    state_filter:=nullif(input->>'state','');
    if length(term)>100 or (input ? 'keyword' and jsonb_typeof(input->'keyword')<>'string')
      or (input ? 'state' and jsonb_typeof(input->'state')<>'string')
      or state_filter not in ('pending','actioned','dismissed')
      or (input ? 'page' and (jsonb_typeof(input->'page')<>'number' or input->>'page' !~ '^[1-9][0-9]{0,5}$'))
      or (input ? 'size' and (jsonb_typeof(input->'size')<>'number' or input->>'size' !~ '^([1-9][0-9]?|100)$'))
      then raise exception 'INVALID_INPUT'; end if;
    page_number:=coalesce((input->>'page')::integer,1);
    page_size:=coalesce((input->>'size')::integer,20);
    -- Soft deletion removes visibility for every status. Do not search any
    -- private field, profile or attachment, even for a site owner.
    with matching as materialized (
      select c.id,c.created_at,r.owner_id=actor_id as own
        from fishing_private.water_cases c join public.water_reports r on r.id=c.report_id
       where r.status='saved' and (state_filter is null or c.status=state_filter)
         and (term='' or strpos(lower(concat_ws(' ',c.category,c.province,c.city,c.district,c.summary,c.resolution)),term)>0)
    ), page as (
      select * from matching order by created_at desc,id desc limit page_size offset (page_number-1)*page_size
    )
    select jsonb_build_object('total',(select count(*) from matching),
      'records',coalesce(jsonb_agg(fishing_private.water_case_json(c,p.own) order by p.created_at desc,p.id desc),'[]'::jsonb))
      into result from page p join fishing_private.water_cases c on c.id=p.id;
    return result;
  end if;

  begin
    target:=(input->>case when op in ('submit','mine') then 'report_id' else 'id' end)::uuid;
    if op<>'mine' then
      request_key:=(input->>'request_id')::uuid;
      expected:=(input->>'revision')::integer;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_INPUT'; end;
  if target is null then raise exception 'INVALID_INPUT'; end if;
  if op='mine' then
    select fishing_private.water_case_json(c,true) into result
      from public.water_reports r left join fishing_private.water_cases c on c.report_id=r.id
      where r.id=target and r.status='saved' and r.owner_id=actor_id;
    if not found then raise exception 'NOT_FOUND'; end if;
    return jsonb_build_object('case',result);
  end if;
  if request_key is null or expected is null or expected<1 or jsonb_typeof(input->'revision')<>'number'
    then raise exception 'INVALID_INPUT'; end if;
  if op='submit' then
    note:=btrim(input->>'summary',E' \t\n\r　');
    if jsonb_typeof(input->'summary') is distinct from 'string' or length(note) not between 5 and 500
      then raise exception 'INVALID_INPUT'; end if;
  elsif op='decide' then
    note:=btrim(input->>'reason',E' \t\n\r　');
    choice:=input->>'decision';
    if choice is null or choice not in ('actioned','dismissed') or jsonb_typeof(input->'reason') is distinct from 'string'
      or length(note) not between 1 and 500 then raise exception 'INVALID_INPUT'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('fishing-water-case:'||actor_id::text||':'||request_key::text,0));
  signature:=sha256(convert_to(input::text,'UTF8'));
  select * into receipt from fishing_private.water_case_receipts where actor=actor_id and request_id=request_key;
  if found then
    if receipt.operation<>op or receipt.fingerprint<>signature then raise exception 'EDIT_REQUEST_REUSED'; end if;
    -- Never resurrect or return an old submission after withdrawal/deletion.
    select fishing_private.water_case_json(c,r.owner_id=actor_id) into result
      from fishing_private.water_cases c join public.water_reports r on r.id=c.report_id
      where c.id=receipt.case_id and r.status='saved' and (op='decide' or r.owner_id=actor_id);
    return jsonb_build_object('case',result);
  end if;

  if op='submit' then
    -- The caller supplies only the separately composed summary and the source
    -- version they consented to. Later private edits do not update the snapshot.
    select category,province,city,district,observed_at,revision into source_fields
      from public.water_reports where id=target and owner_id=actor_id and status='saved' for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if source_fields.revision<>expected then raise exception 'REVIEW_CONFLICT'; end if;
    insert into fishing_private.water_cases(report_id,category,province,city,district,observed_at,summary)
      values(target,source_fields.category,source_fields.province,source_fields.city,source_fields.district,
        source_fields.observed_at,note)
      on conflict(report_id) do nothing returning * into entry;
    if not found then raise exception 'REPORT_ALREADY_SUBMITTED'; end if;
    requester:=true;
  else
    -- Lock the source first to serialize deletion, withdrawal and decisions.
    select r.owner_id=actor_id into requester
      from public.water_reports r join fishing_private.water_cases c on c.report_id=r.id
      where c.id=target and r.status='saved' and (op='decide' or r.owner_id=actor_id) for share of r;
    if not found then raise exception 'NOT_FOUND'; end if;
    if op='decide' and requester then raise exception 'SELF_REPORT_REVIEW'; end if;
    select * into entry from fishing_private.water_cases where id=target for update;
    if not found or entry.status<>'pending' or entry.revision<>expected then raise exception 'REVIEW_CONFLICT'; end if;
    if op='withdraw' then
      delete from fishing_private.water_cases where id=target;
    else
      update fishing_private.water_cases set status=choice,resolution=note,resolved_at=clock_timestamp(),
        revision=revision+1 where id=target returning * into entry;
    end if;
  end if;
  insert into fishing_private.water_case_receipts(actor,request_id,operation,case_id,fingerprint)
    values(actor_id,request_key,op,entry.id,signature);
  return jsonb_build_object('case',case when op<>'withdraw' then fishing_private.water_case_json(entry,requester) end);
end $$;

create function public.fishing_water_cases(action text,payload jsonb default '{}'::jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select fishing_private.water_cases_api(action,payload)
$$;
revoke all on function public.fishing_water_cases(text,jsonb),fishing_private.water_cases_api(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.fishing_water_cases(text,jsonb),fishing_private.water_cases_api(text,jsonb)
  to authenticated;
