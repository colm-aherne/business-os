-- =====================================================================================================================
-- Phase 8: Zoho cold email senders (7 Dec 2026). Ringly Manager sends cold email itself from ringly.ie Zoho mailboxes,
-- slowly, with a three-step sequence (src/lib/ringly/cold-sender.ts). The Gmail senders keep running in Apps Script.
--
--   cold_senders  one row per Zoho mailbox that may send cold email: on/off, its own daily limit, warm-up start.
--   cold_sends    one row per business emailed: which mailbox, which step it's on, and what happened.
-- Owner and admins only. Everything here is additive.
-- =====================================================================================================================

create table public.cold_senders (
  business_id   uuid not null references public.businesses (id) on delete cascade,
  email         text not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  display_name  text not null default 'Colm Aherne' check (char_length(display_name) between 1 and 80),
  sending_on    boolean not null default false,
  -- The most it sends in a day once warmed up. A new mailbox ramps up to it (see warmupCap in cold-sender.ts).
  daily_cap     integer not null default 20 check (daily_cap between 1 and 40),
  warmup_start  date not null default current_date,
  paused_reason text check (char_length(paused_reason) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (business_id, email)
);

create trigger cold_senders_updated_at before update on public.cold_senders
  for each row execute function public.set_updated_at();

create table public.cold_sends (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  sender          text not null,
  lead_email      text not null check (lead_email ~ '^[^@\s]+@[^@\s]+$'),
  lead_domain     text not null default '',
  business_name   text not null check (char_length(business_name) between 1 and 200),
  first_name      text not null default '',
  niche           text not null default '',
  location        text not null default '',
  hook            text not null default '' check (char_length(hook) <= 300),
  offer           text not null check (offer in ('receptionist', 'dental', 'ads')),
  -- Master Leads row (1-based) it came from, so column L can be checked and written.
  sheet_row       integer,
  -- The last step sent: 1 first email, 2 bump, 3 closing the loop.
  step            integer not null default 1 check (step between 1 and 3),
  subject         text not null default '',
  -- Zoho's id for the first email in the sender's Sent folder, found after sending, so steps 2 and 3 can reply to it.
  first_message_id text,
  first_sent_at   timestamptz not null default now(),
  last_sent_at    timestamptz not null default now(),
  status          text not null default 'active'
                  check (status in ('active', 'replied', 'interested', 'not_interested', 'bounced', 'done', 'stopped')),
  reply_at        timestamptz,
  reply_snippet   text check (char_length(reply_snippet) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, lead_email)
);

create index cold_sends_sender_idx on public.cold_sends (business_id, sender, last_sent_at desc);
create index cold_sends_due_idx on public.cold_sends (business_id, status, last_sent_at) where status = 'active';
create index cold_sends_domain_idx on public.cold_sends (business_id, lead_domain);

create trigger cold_sends_updated_at before update on public.cold_sends
  for each row execute function public.set_updated_at();

do $$
declare
  t text;
begin
  foreach t in array array['cold_senders', 'cold_sends']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_business_admin(business_id))
         with check (public.is_business_admin(business_id))',
      t || ': admin access', t
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end;
$$;
