-- =====================================================================================================================
-- Phase 7: growth tracking. Sales (what customers pay), website visits (ringly.ie), and social stats (followers and
-- per-post numbers, labelled by content type so experiments can be compared).
--
-- All three are for the owner and admins only: they're revenue and marketing numbers, like Analytics.
-- Everything here is additive.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- sales: one row per thing a customer bought (e.g. an AI receptionist: €99 setup + €99 a month).
-- ---------------------------------------------------------------------------------------------------------------------
create table public.sales (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  contact_id      uuid,
  service         text not null default 'other'
                  check (service in ('ai_receptionist', 'ads_management', 'other')),
  description     text check (char_length(description) <= 200),
  setup_amount    numeric(12, 2) not null default 0 check (setup_amount >= 0 and setup_amount < 10000000),
  monthly_amount  numeric(12, 2) not null default 0 check (monthly_amount >= 0 and monthly_amount < 10000000),
  currency        text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  started_at      date not null default current_date,
  ended_at        date,
  -- Copied from the contact when the sale is recorded, so attribution survives the contact being deleted.
  lead_source     text check (char_length(lead_source) <= 200),
  notes           text check (char_length(notes) <= 5000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, business_id),
  check (ended_at is null or ended_at >= started_at),
  foreign key (contact_id, business_id)
    references public.contacts (id, business_id)
    on delete set null (contact_id)
);

create index sales_business_idx on public.sales (business_id, started_at desc);
create index sales_contact_idx on public.sales (contact_id) where contact_id is not null;

create trigger sales_updated_at before update on public.sales
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------
-- site_hits: one row per page view on the website, sent by a cookieless counter. No IP address, no user agent, no
-- identifier: just the page, where the visitor came from, and whether this view started a visit.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_hits (
  id             bigint generated always as identity primary key,
  business_id    uuid not null references public.businesses (id) on delete cascade,
  site           text not null default 'ringly.ie' check (char_length(site) between 1 and 100),
  occurred_at    timestamptz not null default now(),
  path           text not null check (char_length(path) between 1 and 300),
  -- The referring site's host ('' for direct or same-site), e.g. 'l.instagram.com'.
  referrer       text not null default '' check (char_length(referrer) <= 200),
  utm_source     text not null default '' check (char_length(utm_source) <= 100),
  utm_medium     text not null default '' check (char_length(utm_medium) <= 100),
  utm_campaign   text not null default '' check (char_length(utm_campaign) <= 100),
  utm_content    text not null default '' check (char_length(utm_content) <= 100),
  device         text not null default '' check (device in ('', 'mobile', 'tablet', 'desktop')),
  country        text not null default '' check (country ~ '^([A-Z]{2})?$'),
  -- The first page of a visit (the visitor arrived from another site or typed the address).
  entry          boolean not null default false
);

create index site_hits_business_idx on public.site_hits (business_id, occurred_at desc);

-- ---------------------------------------------------------------------------------------------------------------------
-- social_snapshots: one row per platform per day (followers and the day's account-level numbers).
-- ---------------------------------------------------------------------------------------------------------------------
create table public.social_snapshots (
  business_id     uuid not null references public.businesses (id) on delete cascade,
  platform        text not null check (platform in ('instagram', 'facebook', 'tiktok', 'google', 'linkedin', 'youtube')),
  day             date not null,
  followers       integer check (followers >= 0),
  reach           integer check (reach >= 0),
  views           integer check (views >= 0),
  engagement      integer check (engagement >= 0),
  profile_visits  integer check (profile_visits >= 0),
  website_clicks  integer check (website_clicks >= 0),
  source          text not null default 'manual' check (source in ('manual', 'windsor', 'graph', 'import')),
  updated_at      timestamptz not null default now(),
  primary key (business_id, platform, day)
);

create trigger social_snapshots_updated_at before update on public.social_snapshots
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------
-- social_posts: one row per post per platform with its latest numbers, plus the content type it's filed under.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.social_posts (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  platform         text not null check (platform in ('instagram', 'facebook', 'tiktok', 'google', 'linkedin', 'youtube')),
  external_id      text not null check (char_length(external_id) between 1 and 200),
  url              text check (char_length(url) <= 500),
  posted_at        timestamptz,
  media_type       text check (char_length(media_type) <= 50),
  caption          text check (char_length(caption) <= 5000),
  -- The experiment label: what kind of content this is (e.g. "pov", "chat", "cards", "tip image").
  content_type     text check (char_length(content_type) <= 50),
  -- Set when a person chose the label, so a sync never overwrites it.
  content_type_set boolean not null default false,
  views            integer check (views >= 0),
  reach            integer check (reach >= 0),
  likes            integer check (likes >= 0),
  comments         integer check (comments >= 0),
  shares           integer check (shares >= 0),
  saves            integer check (saves >= 0),
  follows          integer check (follows >= 0),
  avg_watch_ms     integer check (avg_watch_ms >= 0),
  source           text not null default 'manual' check (source in ('manual', 'windsor', 'graph', 'import')),
  metrics_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (business_id, platform, external_id)
);

create index social_posts_business_idx on public.social_posts (business_id, posted_at desc);

create trigger social_posts_updated_at before update on public.social_posts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------------
-- Access: owner and admins.
-- ---------------------------------------------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['sales', 'site_hits', 'social_snapshots', 'social_posts']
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
