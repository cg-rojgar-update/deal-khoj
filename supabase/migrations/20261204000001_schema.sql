-- DealKhoj schema. Additive only: never drop tables in later migrations.
create extension if not exists pgcrypto;

create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null default 'Admin' check (char_length(display_name) between 1 and 80),
  role text not null default 'admin' check (role in ('owner','admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.deal_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name text not null,
  name_hi text not null default '',
  kind text not null default 'general' check (kind in ('course','ai_tool','subscription','shopping','coupon','student','general')),
  icon text not null default '🏷️',
  hashtag text not null default '#DealKhoj',
  sort_order int not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.deal_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  type text not null check (type in ('rss','json','page')),
  url text not null unique check (url ~ '^https://'),
  category_id uuid references public.deal_categories(id) on delete set null,
  enabled boolean not null default true,
  scan_interval_minutes int not null default 360 check (scan_interval_minutes between 30 and 10080),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  last_scan_at timestamptz,
  last_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,110}$'),
  category_id uuid not null references public.deal_categories(id),
  source_id uuid references public.deal_sources(id) on delete set null,
  origin text not null default 'manual' check (origin in ('manual','scanner')),
  status text not null default 'draft' check (status in ('draft','pending','scheduled','published','rejected','expired')),
  title text not null check (char_length(title) between 5 and 200),
  title_hi text,
  summary text not null default '' check (char_length(summary) <= 500),
  summary_hi text,
  article jsonb,
  article_hi jsonb,
  word_count int not null default 0,
  word_count_hi int not null default 0,
  writing_style text check (writing_style in ('news','explainer','review','guide','student','comparison','story')),
  offer_type text not null default 'discount' check (offer_type in ('free','discount')),
  discount_label text check (char_length(discount_label) <= 60),
  price numeric(12,2) check (price >= 0),
  original_price numeric(12,2) check (original_price >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  coupon_code text check (char_length(coupon_code) <= 60),
  eligibility text,
  terms text,
  official_url text not null check (official_url ~ '^https://'),
  affiliate_url text check (affiliate_url ~ '^https://'),
  is_sponsored boolean not null default false,
  image_url text check (image_url ~ '^https://'),
  expires_at timestamptz,
  url_verified boolean not null default false,
  url_status int,
  last_verified_at timestamptz,
  verification_notes text,
  source_facts text not null default '',
  review_flags jsonb not null default '[]'::jsonb,
  flags_acknowledged boolean not null default false,
  dedupe_key text,
  is_featured boolean not null default false,
  publish_at timestamptz,
  published_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  rejection_reason text,
  view_count bigint not null default 0,
  claim_count bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index deals_dedupe_uq on public.deals(dedupe_key) where dedupe_key is not null;
create index deals_status_pub_idx on public.deals(status, published_at desc);
create index deals_category_idx on public.deals(category_id);
create index deals_source_idx on public.deals(source_id);
create index deals_expiry_idx on public.deals(expires_at) where expires_at is not null;
create index deals_url_idx on public.deals(official_url);

create table public.scanner_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.deal_sources(id) on delete set null,
  trigger text not null default 'manual' check (trigger in ('manual','scheduled')),
  status text not null default 'running' check (status in ('running','success','partial','failed')),
  found int not null default 0,
  created int not null default 0,
  duplicates int not null default 0,
  skipped int not null default 0,
  message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index scanner_runs_idx on public.scanner_runs(started_at desc);
create index scanner_runs_source_idx on public.scanner_runs(source_id);

create table public.content_generation_logs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references public.deals(id) on delete cascade,
  language text not null default 'en' check (language in ('en','hi')),
  style text,
  model text,
  status text not null check (status in ('success','failed')),
  word_count int,
  attempts int not null default 1,
  flags jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index cgl_idx on public.content_generation_logs(created_at desc);
create index cgl_deal_idx on public.content_generation_logs(deal_id);

create table public.telegram_publications (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  kind text not null default 'auto' check (kind in ('auto','manual')),
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','unknown','cancelled')),
  chat_id text,
  message_id bigint,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- At most one automatic post per deal, and never two open posts for the same deal.
create unique index tg_auto_uq on public.telegram_publications(deal_id) where kind = 'auto';
create unique index tg_open_uq on public.telegram_publications(deal_id) where status in ('pending','sending');
create index tg_queue_idx on public.telegram_publications(status, next_attempt_at);

create table public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' and char_length(email) <= 254),
  language text not null default 'en' check (language in ('en','hi')),
  created_at timestamptz not null default now()
);

create table public.site_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_idx on public.admin_audit_logs(created_at desc);

create table public.deal_events (
  id uuid primary key default gen_random_uuid(),
  event text not null check (event in ('page_view','offer_click','claim_click')),
  deal_id uuid references public.deals(id) on delete cascade,
  visitor_id uuid not null,
  path text check (char_length(path) <= 200),
  referrer text not null default 'direct' check (referrer in ('direct','telegram','whatsapp','search','other')),
  created_at timestamptz not null default now()
);
create index events_time_idx on public.deal_events(created_at desc);
create index events_deal_idx on public.deal_events(deal_id, created_at desc);
create index events_visitor_idx on public.deal_events(visitor_id, created_at desc);

create sequence public.writing_style_seq;
