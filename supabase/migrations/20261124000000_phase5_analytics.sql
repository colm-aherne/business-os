-- Phase 5: analytics and observability (PRD 11).
--
-- One function returns every metric for the Analytics page, computed in Postgres over the business's own rows.
-- It runs as the caller (security invoker), so Row Level Security still applies, and it returns NULL for anyone
-- who doesn't own the business. Days are counted in the business's time zone.
--
-- Privacy (PRD 11): only counts, statuses, tool names, timings and token totals leave this function. No message
-- text, tool inputs, email content or document text is read into the result.

create or replace function public.analytics_summary(target_business_id uuid, days integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  tz         text;
  today      date;
  start_day  date;
  since      timestamptz;
begin
  if not public.is_business_owner(target_business_id) then
    return null;
  end if;
  if days is null or days < 1 or days > 366 then
    raise exception 'days must be between 1 and 366';
  end if;

  select b.timezone into tz from public.businesses b where b.id = target_business_id;
  tz := coalesce(tz, 'UTC');
  today := public.business_today(target_business_id);
  start_day := today - (days - 1);
  since := start_day::timestamp at time zone tz;   -- local midnight at the start of the period

  return jsonb_build_object(
    'days', days,
    'start', start_day,
    'end', today,
    'timezone', tz,

    -- Current state of the business (not limited to the period).
    'business', (
      select jsonb_build_object(
        'contacts',          (select count(*) from public.contacts c where c.business_id = target_business_id and c.archived_at is null),
        'leads',             (select count(*) from public.contacts c where c.business_id = target_business_id and c.archived_at is null and c.contact_type = 'lead'),
        'customers',         (select count(*) from public.contacts c where c.business_id = target_business_id and c.archived_at is null and c.contact_type = 'customer'),
        'active_projects',   (select count(*) from public.projects p where p.business_id = target_business_id and p.archived_at is null and p.status = 'active'),
        'outstanding_tasks', (select count(*) from public.tasks t where t.business_id = target_business_id and t.status <> 'completed'),
        'open_with_due',     (select count(*) from public.tasks t where t.business_id = target_business_id and t.status <> 'completed' and t.due_date is not null),
        'overdue_tasks',     (select count(*) from public.tasks t where t.business_id = target_business_id and t.status <> 'completed' and t.due_date < today)
      )
    ),

    -- Tasks during the period.
    'tasks', (
      select jsonb_build_object(
        'created',            (select count(*) from public.tasks t where t.business_id = target_business_id and t.created_at >= since),
        'completed',          (select count(*) from public.tasks t where t.business_id = target_business_id and t.completed_at >= since),
        'completed_with_due', (select count(*) from public.tasks t where t.business_id = target_business_id and t.completed_at >= since and t.due_date is not null),
        'completed_on_time',  (select count(*) from public.tasks t where t.business_id = target_business_id and t.completed_at >= since and t.due_date is not null
                                 and (t.completed_at at time zone tz)::date <= t.due_date),
        'daily', (
          select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'created', coalesce(cr.n, 0), 'completed', coalesce(co.n, 0)) order by d.day), '[]'::jsonb)
          from (select gs::date as day from generate_series(start_day, today, interval '1 day') gs) d
          left join (
            select (t.created_at at time zone tz)::date as day, count(*) as n
            from public.tasks t where t.business_id = target_business_id and t.created_at >= since group by 1
          ) cr on cr.day = d.day
          left join (
            select (t.completed_at at time zone tz)::date as day, count(*) as n
            from public.tasks t where t.business_id = target_business_id and t.completed_at >= since group by 1
          ) co on co.day = d.day
        )
      )
    ),

    -- The assistant during the period (from message metadata: tool names, ok flags, timings, token counts).
    'ai', (
      with replies as (
        select m.created_at, m.metadata
        from public.messages m
        where m.business_id = target_business_id and m.role = 'assistant' and m.created_at >= since
      ),
      calls as (
        select t.value ->> 'name' as name,
               case when jsonb_typeof(t.value -> 'ok') = 'boolean' then (t.value ->> 'ok')::boolean end as ok,
               case when jsonb_typeof(t.value -> 'ms') = 'number' then (t.value ->> 'ms')::numeric end as ms
        from replies r
        cross join lateral jsonb_array_elements(case when jsonb_typeof(r.metadata -> 'tools') = 'array' then r.metadata -> 'tools' else '[]'::jsonb end) t
      ),
      timed as (
        select (r.metadata ->> 'durationMs')::numeric as ms
        from replies r
        where jsonb_typeof(r.metadata -> 'durationMs') = 'number' and not (r.metadata ? 'error') and not (r.metadata ? 'stopped')
      )
      select jsonb_build_object(
        'conversations', (select count(*) from public.conversations c where c.business_id = target_business_id and c.created_at >= since),
        'replies',       (select count(*) from replies),
        'failed_replies', (select count(*) from replies r where r.metadata ? 'error'),
        'tool_calls',    (select count(*) from calls),
        'tool_ok',       (select count(*) from calls where ok is true),
        'tool_failed',   (select count(*) from calls where ok is false),
        'latency_p50_ms', (select round(percentile_cont(0.5) within group (order by ms)) from timed),
        'latency_p90_ms', (select round(percentile_cont(0.9) within group (order by ms)) from timed),
        'timed_replies', (select count(*) from timed),
        'tools', (
          select coalesce(jsonb_agg(x order by x.calls desc, x.name), '[]'::jsonb)
          from (
            select name, count(*) as calls, count(*) filter (where ok is true) as ok, count(*) filter (where ok is false) as failed,
                   round(percentile_cont(0.5) within group (order by ms)) as p50_ms
            from calls where name is not null group by name
          ) x
        ),
        'usage', (
          select coalesce(jsonb_agg(u order by u.provider), '[]'::jsonb)
          from (
            select coalesce(r.metadata ->> 'provider', 'unknown') as provider,
                   count(*) as replies,
                   coalesce(sum(case when jsonb_typeof(r.metadata -> 'usage' -> 'input') = 'number' then (r.metadata -> 'usage' ->> 'input')::bigint end), 0) as input_tokens,
                   coalesce(sum(case when jsonb_typeof(r.metadata -> 'usage' -> 'output') = 'number' then (r.metadata -> 'usage' ->> 'output')::bigint end), 0) as output_tokens
            from replies r group by 1
          ) u
        ),
        'daily', (
          select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'replies', coalesce(x.n, 0)) order by d.day), '[]'::jsonb)
          from (select gs::date as day from generate_series(start_day, today, interval '1 day') gs) d
          left join (select (r.created_at at time zone tz)::date as day, count(*) as n from replies r group by 1) x on x.day = d.day
        )
      )
    ),

    -- AI actions proposed during the period, by status (PRD 11: approval, rejection and cancellation rates).
    'approvals', (
      select jsonb_build_object(
        'by_status', coalesce((
          select jsonb_object_agg(s.status, s.n)
          from (select a.status::text as status, count(*) as n from public.ai_actions a
                where a.business_id = target_business_id and a.created_at >= since and a.permission_level = 'execute' group by 1) s
        ), '{}'::jsonb),
        'drafts', (select count(*) from public.ai_actions a where a.business_id = target_business_id and a.created_at >= since and a.permission_level = 'prepare')
      )
    ),

    -- Integration health: errors logged during the period, and each connection's current state.
    'integrations', (
      select jsonb_build_object(
        'errors', coalesce((
          select jsonb_object_agg(e.action, e.n)
          from (select l.action, count(*) as n from public.activity_logs l
                where l.business_id = target_business_id and l.created_at >= since and l.action like '%.error' group by 1) e
        ), '{}'::jsonb),
        'connections', coalesce((
          select jsonb_agg(jsonb_build_object('provider', i.provider, 'status', i.connection_status, 'last_error', i.last_error, 'updated_at', i.updated_at) order by i.provider)
          from public.integrations i where i.business_id = target_business_id
        ), '[]'::jsonb)
      )
    )
  );
end;
$$;

revoke execute on function public.analytics_summary(uuid, integer) from public, anon;
grant execute on function public.analytics_summary(uuid, integer) to authenticated;

-- Supports the period filters above.
create index if not exists messages_business_created_idx on public.messages (business_id, created_at);
create index if not exists ai_actions_business_created_idx on public.ai_actions (business_id, created_at);
create index if not exists tasks_business_completed_idx on public.tasks (business_id, completed_at) where completed_at is not null;
