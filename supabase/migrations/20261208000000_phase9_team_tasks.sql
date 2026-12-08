-- =====================================================================================================================
-- Phase 9: Team tasks (8 Dec 2026). The people who do Ringly's work (by their ringly.ie email) and which of them each
-- task is for. "Find work" (src/lib/team-tasks.ts) turns what's waiting (Needs you) into tasks and picks who does each.
--
--   employees  one row per person work can go to: name, email, what they handle (the AI reads it to choose), on/off.
--              Not a login: adding someone here creates no account (logins are Settings → Team).
--   tasks      + assignee_id   who it's for (null: nobody yet)
--              + assigned_by   'ai' or 'user'; a person's choice is never changed by the AI
--              + assign_reason one line on why it went to them
--              + source_key    what it was made from (one task per waiting thing, even after it's done)
-- Members read; owner and admins change. Everything here is additive.
-- =====================================================================================================================

create table public.employees (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  email        text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  handles      text not null default '' check (char_length(handles) <= 500),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, business_id)
);

create unique index employees_email_idx on public.employees (business_id, lower(email));

create trigger employees_updated_at before update on public.employees
  for each row execute function public.set_updated_at();

alter table public.employees enable row level security;
grant select, insert, update, delete on public.employees to authenticated;
grant select, insert, update, delete on public.employees to service_role;
create policy "employees: read" on public.employees
  for select to authenticated using (public.is_business_member(business_id));
create policy "employees: add" on public.employees
  for insert to authenticated with check (public.is_business_admin(business_id));
create policy "employees: change" on public.employees
  for update to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));
create policy "employees: remove" on public.employees
  for delete to authenticated using (public.is_business_admin(business_id));

alter table public.tasks
  add column assignee_id   uuid,
  add column assigned_by   text check (assigned_by in ('ai', 'user')),
  add column assign_reason text check (char_length(assign_reason) <= 300),
  add column source_key    text check (char_length(source_key) <= 300),
  add foreign key (assignee_id, business_id)
    references public.employees (id, business_id)
    on delete set null (assignee_id);

create index tasks_assignee_idx on public.tasks (business_id, assignee_id) where status <> 'completed';
create unique index tasks_source_key_idx on public.tasks (business_id, source_key) where source_key is not null;

-- task_overview is `select t.*`, which Postgres expanded when the view was made, so the new columns only show after
-- it's made again (same definition).
drop view public.task_overview;
create view public.task_overview
with (security_invoker = true)
as
select
  t.*,
  (t.status <> 'completed'
    and t.due_date is not null
    and t.due_date < public.business_today(t.business_id)) as is_overdue
from public.tasks t;

grant select on public.task_overview to authenticated, service_role;
