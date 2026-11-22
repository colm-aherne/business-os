-- =============================================================================
-- Business OS: initial schema (Phase 1, Foundation)
--
-- Conventions
--   * Every business-owned table carries business_id and is protected by RLS
--     through public.is_business_owner(business_id).
--   * Child rows reference their parent with a composite FK on
--     (id, business_id), so a row can never point at a record that belongs
--     to a different business.
--   * Timestamps are timestamptz, created_at/updated_at default to now(),
--     updated_at is maintained by trigger.
--   * Soft archive uses archived_at; hard delete cascades to owned children.
--   * Provider secrets never live in ordinary configuration columns: they go
--     in integration_secrets, which only the service role can read.
--   * Embeddings are vector(1536), matching OpenAI text-embedding-3-small
--     (PRD default provider). Changing the embedding model means a new
--     migration and a re-index.
-- =============================================================================

create extension if not exists vector with schema extensions;

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
create type public.priority_level as enum ('low', 'medium', 'high', 'urgent');
create type public.contact_type as enum ('lead', 'customer', 'partner', 'supplier', 'other');
create type public.interaction_type as enum ('email', 'call', 'meeting', 'message', 'note', 'other');
create type public.project_status as enum ('planning', 'active', 'on_hold', 'completed', 'cancelled');
create type public.task_status as enum ('todo', 'in_progress', 'waiting', 'completed');
create type public.document_source as enum ('upload', 'note');
create type public.document_processing_status as enum ('pending', 'processing', 'ready', 'failed');
create type public.message_role as enum ('system', 'user', 'assistant', 'tool');
create type public.ai_permission_level as enum ('read', 'prepare', 'execute');
create type public.ai_action_status as enum (
  'proposed',          -- drafted by the AI, not yet submitted
  'pending_approval',  -- waiting on the owner
  'approved',          -- owner approved, not yet executed
  'rejected',          -- owner rejected
  'cancelled',         -- withdrawn before execution
  'expired',           -- approval window passed
  'executing',
  'succeeded',         -- backend confirmed success
  'failed'
);
create type public.integration_status as enum ('disconnected', 'connected', 'error', 'expired');
create type public.actor_type as enum ('user', 'ai', 'system', 'integration');

-- -----------------------------------------------------------------------------
-- Shared trigger: updated_at
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null,
  display_name  text,
  preferences   jsonb not null default '{}'::jsonb,  -- user preferences (PRD 5.4), kept apart from business records
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'display_name', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- businesses
-- -----------------------------------------------------------------------------
create table public.businesses (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 120),
  description  text,
  industry     text,
  timezone     text not null default 'UTC',         -- used to decide what "today" and "overdue" mean
  settings     jsonb not null default '{}'::jsonb,  -- non-secret config, e.g. dashboard widget layout
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index businesses_owner_id_idx on public.businesses (owner_id);

create trigger businesses_updated_at before update on public.businesses
  for each row execute function public.set_updated_at();

-- Ownership check used by every RLS policy. SECURITY DEFINER so policies on
-- other tables do not recurse through the businesses policy.
create or replace function public.is_business_owner(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.businesses b
    where b.id = target_business_id
      and b.owner_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_business_owner(uuid) from public, anon;
grant execute on function public.is_business_owner(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- pipeline_stages (configurable CRM pipeline, PRD 5.5)
-- -----------------------------------------------------------------------------
create table public.pipeline_stages (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 60),
  position     integer not null,
  is_won       boolean not null default false,
  is_lost      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, name),
  check (not (is_won and is_lost))
);

create index pipeline_stages_business_position_idx on public.pipeline_stages (business_id, position);

create trigger pipeline_stages_updated_at before update on public.pipeline_stages
  for each row execute function public.set_updated_at();

-- Seed the default pipeline when a business is created.
create or replace function public.seed_business_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.pipeline_stages (business_id, name, position, is_won, is_lost)
  values
    (new.id, 'New',           10, false, false),
    (new.id, 'Researching',   20, false, false),
    (new.id, 'Contacted',     30, false, false),
    (new.id, 'Responded',     40, false, false),
    (new.id, 'Qualified',     50, false, false),
    (new.id, 'Proposal sent', 60, false, false),
    (new.id, 'Negotiation',   70, false, false),
    (new.id, 'Won',           80, true,  false),
    (new.id, 'Lost',          90, false, true);
  return new;
end;
$$;

create trigger businesses_seed_defaults
  after insert on public.businesses
  for each row execute function public.seed_business_defaults();

-- -----------------------------------------------------------------------------
-- contacts
-- -----------------------------------------------------------------------------
create table public.contacts (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses (id) on delete cascade,
  first_name           text,
  last_name            text,
  company              text,
  email                text,
  phone                text,
  website              text,
  address              text,
  contact_type         public.contact_type not null default 'lead',
  lead_source          text,
  stage_id             uuid,
  priority             public.priority_level not null default 'medium',
  tags                 text[] not null default '{}',
  notes                text,
  last_interaction_at  timestamptz,
  next_follow_up_at    timestamptz,
  archived_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- Full-text search over identity fields. Tags are searched via their own GIN index
  -- (array_to_string is not immutable, so it cannot be part of a generated column).
  search               tsvector generated always as (
    to_tsvector(
      'simple'::regconfig,
      coalesce(first_name, '') || ' ' || coalesce(last_name, '') || ' ' ||
      coalesce(company, '') || ' ' || coalesce(email, '') || ' ' ||
      coalesce(phone, '')
    )
  ) stored,
  unique (id, business_id),
  check (coalesce(first_name, last_name, company, email) is not null),
  foreign key (stage_id, business_id)
    references public.pipeline_stages (id, business_id)
    on delete set null (stage_id)
);

create index contacts_business_id_idx on public.contacts (business_id) where archived_at is null;
create index contacts_stage_id_idx on public.contacts (stage_id);
create index contacts_follow_up_idx on public.contacts (business_id, next_follow_up_at) where archived_at is null;
create index contacts_tags_idx on public.contacts using gin (tags);
create index contacts_search_idx on public.contacts using gin (search);
create unique index contacts_business_email_key on public.contacts (business_id, lower(email)) where email is not null;

create trigger contacts_updated_at before update on public.contacts
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- interactions
-- -----------------------------------------------------------------------------
create table public.interactions (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  contact_id   uuid not null,
  type         public.interaction_type not null default 'note',
  description  text not null,
  occurred_at  timestamptz not null default now(),
  actor_type   public.actor_type not null default 'user',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (contact_id, business_id)
    references public.contacts (id, business_id)
    on delete cascade
);

create index interactions_contact_idx on public.interactions (contact_id, occurred_at desc);
create index interactions_business_idx on public.interactions (business_id, occurred_at desc);

create trigger interactions_updated_at before update on public.interactions
  for each row execute function public.set_updated_at();

-- Keep contacts.last_interaction_at in step with the newest interaction.
create or replace function public.touch_contact_last_interaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.contacts c
  set last_interaction_at = greatest(coalesce(c.last_interaction_at, new.occurred_at), new.occurred_at)
  where c.id = new.contact_id;
  return new;
end;
$$;

create trigger interactions_touch_contact
  after insert or update of occurred_at on public.interactions
  for each row execute function public.touch_contact_last_interaction();

-- -----------------------------------------------------------------------------
-- projects
-- -----------------------------------------------------------------------------
create table public.projects (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  contact_id   uuid,
  name         text not null check (length(btrim(name)) between 1 and 200),
  description  text,
  notes        text,
  status       public.project_status not null default 'planning',
  priority     public.priority_level not null default 'medium',
  start_date   date,
  deadline     date,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, business_id),
  check (deadline is null or start_date is null or deadline >= start_date),
  foreign key (contact_id, business_id)
    references public.contacts (id, business_id)
    on delete set null (contact_id)
);

create index projects_business_status_idx on public.projects (business_id, status) where archived_at is null;
create index projects_contact_idx on public.projects (contact_id);

create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- tasks
-- -----------------------------------------------------------------------------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  project_id    uuid,
  contact_id    uuid,
  title         text not null check (length(btrim(title)) between 1 and 300),
  description   text,
  status        public.task_status not null default 'todo',
  priority      public.priority_level not null default 'medium',
  due_date      date,
  position      double precision not null default 0,  -- ordering within a Kanban column
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, business_id),
  check ((status = 'completed') = (completed_at is not null)),
  foreign key (project_id, business_id)
    references public.projects (id, business_id)
    on delete set null (project_id),
  foreign key (contact_id, business_id)
    references public.contacts (id, business_id)
    on delete set null (contact_id)
);

create index tasks_business_status_idx on public.tasks (business_id, status);
create index tasks_business_due_idx on public.tasks (business_id, due_date) where status <> 'completed';
create index tasks_project_idx on public.tasks (project_id);
create index tasks_contact_idx on public.tasks (contact_id);

create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

-- completed_at follows status, so the CHECK above always holds.
create or replace function public.sync_task_completed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'completed' and new.completed_at is null then
    new.completed_at := now();
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger tasks_sync_completed_at before insert or update of status, completed_at on public.tasks
  for each row execute function public.sync_task_completed_at();

-- One definition of "today" and "overdue" (PRD 12: "Overdue tasks are calculated consistently").
create or replace function public.business_today(target_business_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select b.timezone from public.businesses b where b.id = target_business_id),
    'UTC'
  ))::date;
$$;

create or replace view public.task_overview
with (security_invoker = true)
as
select
  t.*,
  (t.status <> 'completed'
    and t.due_date is not null
    and t.due_date < public.business_today(t.business_id)) as is_overdue
from public.tasks t;

create or replace view public.project_overview
with (security_invoker = true)
as
select
  p.*,
  count(t.id)::int                                          as task_count,
  count(t.id) filter (where t.status = 'completed')::int    as completed_task_count,
  case when count(t.id) = 0 then 0
       else round(100.0 * count(t.id) filter (where t.status = 'completed') / count(t.id))::int
  end                                                       as progress
from public.projects p
left join public.tasks t on t.project_id = p.id
group by p.id;

-- -----------------------------------------------------------------------------
-- Knowledge Base: folders, documents, chunks
-- -----------------------------------------------------------------------------
create table public.kb_folders (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  parent_id    uuid,
  name         text not null check (length(btrim(name)) between 1 and 120),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, business_id),
  foreign key (parent_id, business_id)
    references public.kb_folders (id, business_id)
    on delete cascade
);

create unique index kb_folders_unique_name on public.kb_folders (business_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create trigger kb_folders_updated_at before update on public.kb_folders
  for each row execute function public.set_updated_at();

create table public.documents (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  folder_id          uuid,
  project_id         uuid,   -- set when the document is a project attachment
  contact_id         uuid,   -- set when the document relates to a contact
  title              text not null check (length(btrim(title)) between 1 and 300),
  description        text,
  source             public.document_source not null default 'upload',
  file_path          text unique,  -- storage path: <business_id>/<document_id>/<filename>
  file_name          text,
  content_type       text,
  size_bytes         bigint check (size_bytes is null or size_bytes >= 0),
  body               text,         -- content of note-type documents
  category           text,
  tags               text[] not null default '{}',
  processing_status  public.document_processing_status not null default 'pending',
  processing_error   text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, business_id),
  check (
    (source = 'upload' and file_path is not null)
    or (source = 'note' and body is not null)
  ),
  foreign key (folder_id, business_id)
    references public.kb_folders (id, business_id)
    on delete set null (folder_id),
  foreign key (project_id, business_id)
    references public.projects (id, business_id)
    on delete set null (project_id),
  foreign key (contact_id, business_id)
    references public.contacts (id, business_id)
    on delete set null (contact_id)
);

create index documents_business_idx on public.documents (business_id, created_at desc);
create index documents_folder_idx on public.documents (folder_id);
create index documents_project_idx on public.documents (project_id);
create index documents_tags_idx on public.documents using gin (tags);

create trigger documents_updated_at before update on public.documents
  for each row execute function public.set_updated_at();

create table public.document_chunks (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  document_id  uuid not null,
  chunk_index  integer not null check (chunk_index >= 0),
  content      text not null,
  token_count  integer,
  embedding    extensions.vector(1536),
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  unique (document_id, chunk_index),
  -- deleting a document deletes its searchable chunks (PRD 5.7)
  foreign key (document_id, business_id)
    references public.documents (id, business_id)
    on delete cascade
);

create index document_chunks_business_idx on public.document_chunks (business_id);
create index document_chunks_embedding_idx on public.document_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- -----------------------------------------------------------------------------
-- AI: conversations, messages, memories, actions
-- -----------------------------------------------------------------------------
create table public.conversations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  title        text not null default 'New conversation',
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, business_id)
);

create index conversations_business_idx on public.conversations (business_id, updated_at desc);

create trigger conversations_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  conversation_id  uuid not null,
  role             public.message_role not null,
  content          text not null default '',
  metadata         jsonb not null default '{}'::jsonb,  -- tool calls, citations, model, token usage
  created_at       timestamptz not null default now(),
  unique (id, business_id),
  foreign key (conversation_id, business_id)
    references public.conversations (id, business_id)
    on delete cascade
);

create index messages_conversation_idx on public.messages (conversation_id, created_at);

-- Persistent business knowledge the owner chose to keep (PRD 5.4).
-- Separate from conversation history; never written automatically for every chat.
create table public.ai_memories (
  id                      uuid primary key default gen_random_uuid(),
  business_id             uuid not null references public.businesses (id) on delete cascade,
  content                 text not null check (length(btrim(content)) > 0),
  category                text,
  source_conversation_id  uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  foreign key (source_conversation_id, business_id)
    references public.conversations (id, business_id)
    on delete set null (source_conversation_id)
);

create index ai_memories_business_idx on public.ai_memories (business_id);

create trigger ai_memories_updated_at before update on public.ai_memories
  for each row execute function public.set_updated_at();

create table public.ai_actions (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  conversation_id    uuid,
  message_id         uuid,
  tool_name          text not null,
  permission_level   public.ai_permission_level not null,
  description        text not null,
  input_data         jsonb not null default '{}'::jsonb,
  status             public.ai_action_status not null default 'proposed',
  approval_required  boolean not null default true,
  approved_at        timestamptz,
  approved_by        uuid references public.profiles (id) on delete set null,
  rejected_at        timestamptz,
  cancelled_at       timestamptz,
  expires_at         timestamptz,
  executed_at        timestamptz,
  result             jsonb,
  error              text,
  idempotency_key    text,  -- prevents an approved action executing twice
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (business_id, idempotency_key),
  check (status <> 'approved' or approved_at is not null),
  check (status <> 'rejected' or rejected_at is not null),
  check (status not in ('succeeded', 'failed') or executed_at is not null),
  check (not approval_required or status not in ('executing', 'succeeded') or approved_at is not null),
  foreign key (conversation_id, business_id)
    references public.conversations (id, business_id)
    on delete set null (conversation_id),
  foreign key (message_id, business_id)
    references public.messages (id, business_id)
    on delete set null (message_id)
);

create index ai_actions_business_status_idx on public.ai_actions (business_id, status, created_at desc);
create index ai_actions_conversation_idx on public.ai_actions (conversation_id);

create trigger ai_actions_updated_at before update on public.ai_actions
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Integrations
-- -----------------------------------------------------------------------------
create table public.integrations (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  provider           text not null,
  connection_status  public.integration_status not null default 'disconnected',
  scopes             text[] not null default '{}',
  configuration      jsonb not null default '{}'::jsonb,  -- NON-SECRET settings only
  last_error         text,
  connected_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, provider)
);

create trigger integrations_updated_at before update on public.integrations
  for each row execute function public.set_updated_at();

-- Server-only credential store. RLS is on with no policies, and table
-- privileges are revoked from client roles, so only the service role reads it.
create table public.integration_secrets (
  integration_id  uuid primary key references public.integrations (id) on delete cascade,
  business_id     uuid not null references public.businesses (id) on delete cascade,
  secret          jsonb not null,
  expires_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create trigger integration_secrets_updated_at before update on public.integration_secrets
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Activity log (append-only audit trail)
-- -----------------------------------------------------------------------------
create table public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  actor_type   public.actor_type not null,
  actor_id     uuid,
  action       text not null,
  entity_type  text,
  entity_id    uuid,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index activity_logs_business_idx on public.activity_logs (business_id, created_at desc);
create index activity_logs_entity_idx on public.activity_logs (entity_type, entity_id);

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles            enable row level security;
alter table public.businesses          enable row level security;
alter table public.pipeline_stages     enable row level security;
alter table public.contacts            enable row level security;
alter table public.interactions        enable row level security;
alter table public.projects            enable row level security;
alter table public.tasks               enable row level security;
alter table public.kb_folders          enable row level security;
alter table public.documents           enable row level security;
alter table public.document_chunks     enable row level security;
alter table public.conversations       enable row level security;
alter table public.messages            enable row level security;
alter table public.ai_memories         enable row level security;
alter table public.ai_actions          enable row level security;
alter table public.integrations        enable row level security;
alter table public.integration_secrets enable row level security;
alter table public.activity_logs       enable row level security;

-- profiles: a user sees and edits only their own row. Rows are created by trigger.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- businesses: owner only.
create policy "businesses: read own" on public.businesses
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "businesses: create own" on public.businesses
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "businesses: update own" on public.businesses
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "businesses: delete own" on public.businesses
  for delete to authenticated using (owner_id = (select auth.uid()));

-- Business-scoped tables with full CRUD for the owner.
do $$
declare
  t text;
begin
  foreach t in array array[
    'pipeline_stages', 'contacts', 'interactions', 'projects', 'tasks',
    'kb_folders', 'documents', 'document_chunks', 'conversations', 'messages',
    'ai_memories', 'integrations'
  ]
  loop
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_business_owner(business_id))
         with check (public.is_business_owner(business_id))',
      t || ': owner access', t
    );
  end loop;
end;
$$;

-- ai_actions: owner may read, propose and update, but not delete (audit history).
create policy "ai_actions: read" on public.ai_actions
  for select to authenticated using (public.is_business_owner(business_id));
create policy "ai_actions: insert" on public.ai_actions
  for insert to authenticated with check (public.is_business_owner(business_id));
create policy "ai_actions: update" on public.ai_actions
  for update to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

-- activity_logs: append-only for the owner.
create policy "activity_logs: read" on public.activity_logs
  for select to authenticated using (public.is_business_owner(business_id));
create policy "activity_logs: append" on public.activity_logs
  for insert to authenticated with check (public.is_business_owner(business_id));

-- integration_secrets: intentionally no policies.

-- =============================================================================
-- Table privileges (explicit, so nothing depends on platform defaults)
-- =============================================================================
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke delete on public.ai_actions from authenticated;
revoke update, delete on public.activity_logs from authenticated;
revoke all on public.integration_secrets from anon, authenticated;
-- Only the server's service-role client reads and writes provider keys. Granted explicitly so it works even when the
-- project doesn't grant API access to new tables automatically.
grant select, insert, update, delete on public.integration_secrets to service_role;
grant select, insert, update on public.integrations to service_role;
revoke insert, delete on public.profiles from authenticated;

-- =============================================================================
-- Storage: private "documents" bucket, objects stored under <business_id>/...
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  26214400,  -- 25 MB
  array[
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do nothing;

create or replace function public.storage_object_business_owner(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.businesses b
    where b.id::text = (storage.foldername(object_name))[1]
      and b.owner_id = (select auth.uid())
  );
$$;

revoke execute on function public.storage_object_business_owner(text) from public, anon;
grant execute on function public.storage_object_business_owner(text) to authenticated;

create policy "documents bucket: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and public.storage_object_business_owner(name));
create policy "documents bucket: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and public.storage_object_business_owner(name));
create policy "documents bucket: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'documents' and public.storage_object_business_owner(name))
  with check (bucket_id = 'documents' and public.storage_object_business_owner(name));
create policy "documents bucket: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and public.storage_object_business_owner(name));
