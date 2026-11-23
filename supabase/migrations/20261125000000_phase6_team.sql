-- Phase 6: team members.
--
-- A business has one owner (businesses.owner_id, unchanged) and any number of members, each an admin or a member:
--   owner   everything
--   admin   everything except deleting the business; manages the team (never the owner)
--   member  the business's records (CRM, projects, tasks, knowledge base, activity) and their own AI conversations.
--           Not: integrations (Gmail and the outreach accounts' keys), business settings, the team, analytics.
--
-- Every rule asks business_role(), which returns 'owner', 'admin', 'member' or NULL for the signed-in user.
-- AI conversations, their messages and the AI actions proposed in them belong to the person who started them.

create type public.member_role as enum ('admin', 'member');

create table public.business_members (
  business_id  uuid not null references public.businesses (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         public.member_role not null default 'member',
  invited_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (business_id, user_id)
);

create index business_members_user_idx on public.business_members (user_id);

create trigger business_members_updated_at before update on public.business_members
  for each row execute function public.set_updated_at();

-- The owner is the owner, never also a member row.
create or replace function public.business_members_not_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.businesses b where b.id = new.business_id and b.owner_id = new.user_id) then
    raise exception 'The owner of a business can''t also be added as a member.';
  end if;
  return new;
end;
$$;

create trigger business_members_not_owner before insert or update on public.business_members
  for each row execute function public.business_members_not_owner();

-- ---------------------------------------------------------------------------------------------------------------------
-- Who am I in this business? SECURITY DEFINER so policies don't recurse through businesses / business_members.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.business_role(target_business_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.businesses b where b.id = target_business_id and b.owner_id = (select auth.uid()))
      then 'owner'
    else (
      select m.role::text from public.business_members m
      where m.business_id = target_business_id and m.user_id = (select auth.uid())
    )
  end;
$$;

create or replace function public.is_business_member(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.business_role(target_business_id) is not null; $$;

create or replace function public.is_business_admin(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(public.business_role(target_business_id) in ('owner', 'admin'), false); $$;

-- Two people share a business (to show each other's names).
create or replace function public.shares_business(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select b.id from public.businesses b where b.owner_id = (select auth.uid())
    union select m.business_id from public.business_members m where m.user_id = (select auth.uid())
  ), theirs as (
    select b.id from public.businesses b where b.owner_id = other_user
    union select m.business_id from public.business_members m where m.user_id = other_user
  )
  select exists (select 1 from mine join theirs using (id));
$$;

revoke execute on function public.business_role(uuid) from public, anon;
revoke execute on function public.is_business_member(uuid) from public, anon;
revoke execute on function public.is_business_admin(uuid) from public, anon;
revoke execute on function public.shares_business(uuid) from public, anon;
grant execute on function public.business_role(uuid) to authenticated;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.is_business_admin(uuid) to authenticated;
grant execute on function public.shares_business(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- AI conversations belong to whoever started them.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.conversations
  add column created_by uuid references public.profiles (id) on delete cascade default auth.uid();

update public.conversations c set created_by = b.owner_id
from public.businesses b
where b.id = c.business_id and c.created_by is null;

create index conversations_created_by_idx on public.conversations (business_id, created_by);

create or replace function public.can_use_conversation(target_conversation_id uuid, target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = target_conversation_id
      and c.business_id = target_business_id
      and c.created_by = (select auth.uid())
  ) and public.is_business_member(target_business_id);
$$;

revoke execute on function public.can_use_conversation(uuid, uuid) from public, anon;
grant execute on function public.can_use_conversation(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- The rules.
-- ---------------------------------------------------------------------------------------------------------------------

-- Teammates can see each other's name and email.
create policy "profiles: read teammates" on public.profiles
  for select to authenticated using (public.shares_business(id));

-- Members read the business; admins change its settings; only the owner deletes it (unchanged).
drop policy "businesses: read own" on public.businesses;
drop policy "businesses: update own" on public.businesses;
create policy "businesses: read as member" on public.businesses
  for select to authenticated using (owner_id = (select auth.uid()) or public.is_business_member(id));
create policy "businesses: update as admin" on public.businesses
  for update to authenticated
  using (public.is_business_admin(id))
  with check (public.is_business_admin(id));

-- Nobody hands the business to someone else from the app (only the service role could).
create or replace function public.businesses_keep_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id and current_user <> 'service_role' and current_user <> 'postgres' then
    raise exception 'The owner of a business can''t be changed here.';
  end if;
  return new;
end;
$$;

create trigger businesses_keep_owner before update on public.businesses
  for each row execute function public.businesses_keep_owner();

-- The business's records: everyone in the team.
do $$
declare
  t text;
begin
  foreach t in array array[
    'pipeline_stages', 'contacts', 'interactions', 'projects', 'tasks',
    'kb_folders', 'documents', 'document_chunks', 'ai_memories'
  ]
  loop
    execute format('drop policy %I on public.%I', t || ': owner access', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_business_member(business_id))
         with check (public.is_business_member(business_id))',
      t || ': team access', t
    );
  end loop;
end;
$$;

-- Integrations (Gmail, the outreach accounts): owner and admins only.
drop policy "integrations: owner access" on public.integrations;
create policy "integrations: admin access" on public.integrations
  for all to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- AI conversations and their messages: only the person who started them.
drop policy "conversations: owner access" on public.conversations;
create policy "conversations: own" on public.conversations
  for all to authenticated
  using (public.is_business_member(business_id) and created_by = (select auth.uid()))
  with check (public.is_business_member(business_id) and created_by = (select auth.uid()));

drop policy "messages: owner access" on public.messages;
create policy "messages: own conversations" on public.messages
  for all to authenticated
  using (public.can_use_conversation(conversation_id, business_id))
  with check (public.can_use_conversation(conversation_id, business_id));

-- AI actions follow their conversation; one proposed outside a conversation is for admins.
drop policy "ai_actions: read" on public.ai_actions;
drop policy "ai_actions: insert" on public.ai_actions;
drop policy "ai_actions: update" on public.ai_actions;
create policy "ai_actions: read" on public.ai_actions
  for select to authenticated using (
    case when conversation_id is null then public.is_business_admin(business_id)
         else public.can_use_conversation(conversation_id, business_id) end);
create policy "ai_actions: insert" on public.ai_actions
  for insert to authenticated with check (
    case when conversation_id is null then public.is_business_admin(business_id)
         else public.can_use_conversation(conversation_id, business_id) end);
create policy "ai_actions: update" on public.ai_actions
  for update to authenticated
  using (
    case when conversation_id is null then public.is_business_admin(business_id)
         else public.can_use_conversation(conversation_id, business_id) end)
  with check (
    case when conversation_id is null then public.is_business_admin(business_id)
         else public.can_use_conversation(conversation_id, business_id) end);

-- Activity: the whole team reads it and adds to it (still append-only).
drop policy "activity_logs: read" on public.activity_logs;
drop policy "activity_logs: append" on public.activity_logs;
create policy "activity_logs: read" on public.activity_logs
  for select to authenticated using (public.is_business_member(business_id));
create policy "activity_logs: append" on public.activity_logs
  for insert to authenticated with check (public.is_business_member(business_id));

-- The team list: everyone sees who's in the team; admins add, change and remove members.
alter table public.business_members enable row level security;
grant select, insert, update, delete on public.business_members to authenticated;
create policy "business_members: read" on public.business_members
  for select to authenticated using (public.is_business_member(business_id));
create policy "business_members: add" on public.business_members
  for insert to authenticated with check (public.is_business_admin(business_id));
create policy "business_members: change" on public.business_members
  for update to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));
create policy "business_members: remove" on public.business_members
  for delete to authenticated using (public.is_business_admin(business_id));

-- Documents in storage: the whole team.
create or replace function public.storage_object_business_owner(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_business_member(((storage.foldername(object_name))[1])::uuid)
    else false
  end;
$$;

-- Analytics: owner and admins (it includes integration health and AI use). The same function as phase 5 with the
-- owner check widened to admins; nothing else changed.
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
  if not public.is_business_admin(target_business_id) then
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

-- Trigger functions are only ever run by their triggers; nobody needs to call them through the API.
revoke execute on function public.business_members_not_owner() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.seed_business_defaults() from public, anon, authenticated;
revoke execute on function public.businesses_keep_owner() from public, anon, authenticated;
