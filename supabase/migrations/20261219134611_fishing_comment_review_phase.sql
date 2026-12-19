-- Only expose the current revision's phase to the authorized console.
set local lock_timeout='5s';
do $migration$
declare
  body text:=pg_get_functiondef('fishing_private.console_thread_payload(text,uuid)'::regprocedure);
  change text[];
begin
  foreach change slice 1 in array array[
    [$old$c.body,c.author_id$old$,$new$c.body,c.author_id,c.review_revision,c.created_at,c.status='pending' waiting$new$],
    [$old$d.target,d.body,d.author_id$old$,$new$d.target,d.body,d.author_id,d.review_revision,d.created_at,d.publication_state='pending'$new$],
    [$old$    'topic',entry.topic,'body',entry.body,$old$,$new$    'topic',entry.topic,'body',entry.body,
    'review_phase',case when entry.waiting then (
      select case when j.state in ('queued','leased') then 'automatic' when j.state='manual' then 'manual' end
      from fishing_private.review_jobs j where j.task_type=case section when 'comments' then 'comment' else 'discussion' end
        and j.target_id=entry_id and j.submitted_at=entry.created_at and j.revision=entry.review_revision
    ) end,$new$]
  ] loop
    if strpos(body,change[1])=0 or strpos(substr(body,strpos(body,change[1])+1),change[1])>0 then
      raise exception 'Unexpected console_thread_payload definition: %',left(change[1],80);
    end if;
    body:=replace(body,change[1],change[2]);
  end loop;
  execute body;
end $migration$;
