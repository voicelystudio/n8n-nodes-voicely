BEGIN;
CREATE SCHEMA IF NOT EXISTS voicely_demo;
CREATE TABLE voicely_demo.ticket_reservations (
  scope text NOT NULL CHECK (scope<>'' AND scope NOT LIKE 'SET_UNIQUE_%'),
  operation_id text NOT NULL,
  ticket_number bigint NOT NULL,
  call_id text,
  UNIQUE (scope, call_id),
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (scope, operation_id),
  UNIQUE (scope, ticket_number)
);
CREATE TABLE voicely_demo.writer_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL CHECK (scope<>'' AND scope NOT LIKE 'SET_UNIQUE_%'),
  event_id text NOT NULL,
  payload jsonb,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','writing','done')),
  claimant text,
  last_error text,
  UNIQUE (scope, event_id),
  CHECK ((state = 'writing') = (claimant IS NOT NULL)),
  CHECK ((state = 'done') = (payload IS NULL))
);
CREATE UNIQUE INDEX writer_one_claim_per_scope ON voicely_demo.writer_jobs (scope) WHERE state='writing';
CREATE INDEX writer_pending_order ON voicely_demo.writer_jobs (scope,id) WHERE state <> 'done';

CREATE FUNCTION voicely_demo.enqueue(scope_key text, event_key text, event_payload jsonb)
RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO voicely_demo.writer_jobs(scope,event_id,payload)
  VALUES (scope_key,event_key,event_payload)
  ON CONFLICT (scope,event_id) DO NOTHING
  RETURNING id;
$$;

CREATE FUNCTION voicely_demo.reserve_ticket(
  scope_key text, operation_key text, ticket_floor bigint, reservation_context jsonb
) RETURNS TABLE (ticket_id text, context jsonb)
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(scope_key, 41001));
  INSERT INTO voicely_demo.ticket_reservations AS r(scope,operation_id,ticket_number,context)
  SELECT scope_key,operation_key,GREATEST(ticket_floor,COALESCE(MAX(pr.ticket_number),ticket_floor)) + 1,reservation_context
  FROM voicely_demo.ticket_reservations AS pr WHERE pr.scope=scope_key
  ON CONFLICT (scope,operation_id) DO NOTHING;
  RETURN QUERY SELECT 'CS-' || res.ticket_number::text,res.context
     FROM voicely_demo.ticket_reservations AS res WHERE res.scope=scope_key AND res.operation_id=operation_key;
END;
$$;

CREATE FUNCTION voicely_demo.resolve_ticket(scope_key text, spoken_reference text, admitted_call text, ticket_floor bigint)
RETURNS TABLE (ticket_id text, reservation jsonb)
LANGUAGE plpgsql AS $$
DECLARE
  linked voicely_demo.ticket_reservations%ROWTYPE;
  wanted text := (regexp_match(upper(regexp_replace(spoken_reference,'[[:space:]_.-]','','g')), '^CS([0-9]+)$'))[1];
BEGIN
  IF admitted_call IS NULL OR admitted_call='' THEN RAISE EXCEPTION 'call_id_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(scope_key, 41001));
  SELECT r.* INTO linked FROM voicely_demo.ticket_reservations AS r
     WHERE r.scope=scope_key AND r.call_id=admitted_call;
  IF NOT FOUND AND wanted IS NOT NULL THEN
    UPDATE voicely_demo.ticket_reservations AS r SET call_id=admitted_call
     WHERE r.scope=scope_key AND r.ticket_number::text=wanted AND r.operation_id LIKE 'ring:%' AND r.call_id IS NULL
     RETURNING r.* INTO linked;
  END IF;
  IF linked.scope IS NULL THEN
    PERFORM voicely_demo.reserve_ticket(scope_key, 'call:' || admitted_call, ticket_floor, '{}'::jsonb);
    UPDATE voicely_demo.ticket_reservations AS r SET call_id=admitted_call
     WHERE r.scope=scope_key AND r.operation_id='call:' || admitted_call
     RETURNING r.* INTO linked;
  END IF;
  ticket_id := 'CS-' || linked.ticket_number::text;
  reservation := CASE WHEN linked.operation_id LIKE 'ring:%'
    THEN linked.context || jsonb_build_object('ticket_id',ticket_id,'operation_id',linked.operation_id,'status','reserved')
    ELSE NULL END;
  RETURN NEXT;
END;
$$;

CREATE FUNCTION voicely_demo.claim_writer(scope_key text, execution_key text)
RETURNS TABLE(job_id text, event jsonb)
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended(scope_key, 41002)) THEN RETURN; END IF;
  IF EXISTS (SELECT FROM voicely_demo.writer_jobs AS prior WHERE prior.scope=scope_key AND prior.state='writing') THEN RETURN; END IF;
  RETURN QUERY UPDATE voicely_demo.writer_jobs AS job
     SET state='writing',claimant=execution_key
     WHERE job.id=(SELECT queued.id FROM voicely_demo.writer_jobs AS queued WHERE queued.scope=scope_key AND queued.state='pending'
       ORDER BY queued.id LIMIT 1 FOR UPDATE)
     RETURNING job.id::text, job.payload;
END;
$$;

CREATE FUNCTION voicely_demo.finish_writer(scope_key text, target_job bigint, execution_key text, completed boolean)
RETURNS TABLE (job_id text)
LANGUAGE sql AS $$
  UPDATE voicely_demo.writer_jobs AS job
     SET state=CASE WHEN completed THEN 'done' ELSE 'pending' END,
         claimant=NULL,
         last_error=CASE WHEN completed THEN NULL ELSE 'projection_failed' END,
         payload=CASE WHEN completed THEN NULL ELSE job.payload END
    WHERE job.scope=scope_key AND job.id=target_job AND job.claimant=execution_key AND job.state='writing'
    RETURNING job.id::text;
$$;
COMMIT;
