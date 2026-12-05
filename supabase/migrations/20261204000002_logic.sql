-- Business rules, enforced in the database so no client can skip them.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from admin_users where user_id = auth.uid() and is_active) $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as
$$ begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['admin_users','deal_categories','deal_sources','deals','telegram_publications','site_settings'] loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

create or replace function public.article_word_count(a jsonb) returns int
language sql immutable as $$
  with parts(t) as (
    select a->>'intro'
    union all select a->>'verdict'
    union all select s->>'heading' from jsonb_array_elements(coalesce(a->'sections','[]')) s
    union all select p from jsonb_array_elements(coalesce(a->'sections','[]')) s, jsonb_array_elements_text(coalesce(s->'paragraphs','[]')) p
    union all select b from jsonb_array_elements(coalesce(a->'sections','[]')) s, jsonb_array_elements_text(coalesce(s->'bullets','[]')) b
    union all select x from jsonb_array_elements_text(coalesce(a->'steps','[]')) x
    union all select f->>'q' from jsonb_array_elements(coalesce(a->'faqs','[]')) f
    union all select f->>'a' from jsonb_array_elements(coalesce(a->'faqs','[]')) f
  )
  select coalesce(sum(coalesce(array_length(regexp_split_to_array(btrim(t, E' \t\r\n'), '\s+'),1),0)),0)::int
  from parts where t is not null and btrim(t, E' \t\r\n') <> ''
$$;

create or replace function public.article_problem(a jsonb) returns text
language plpgsql immutable as $$
declare n int;
begin
  if a is null then return 'article is missing'; end if;
  n := article_word_count(a);
  if n < 500 or n > 700 then return format('article has %s words; it must have 500-700', n); end if;
  if jsonb_array_length(coalesce(a->'faqs','[]')) not between 4 and 5 then return 'article needs 4-5 FAQs'; end if;
  if jsonb_array_length(coalesce(a->'steps','[]')) < 2 then return 'article needs claiming steps'; end if;
  if jsonb_array_length(coalesce(a->'sections','[]')) < 4 then return 'article needs at least 4 sections'; end if;
  if coalesce(btrim(a->>'intro'),'') = '' or coalesce(btrim(a->>'verdict'),'') = '' then return 'article needs an introduction and verdict'; end if;
  return null;
end $$;

create or replace function public.deals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare was_live boolean := false; problem text;
begin
  new.word_count := case when new.article is null then 0 else article_word_count(new.article) end;
  new.word_count_hi := case when new.article_hi is null then 0 else article_word_count(new.article_hi) end;
  if tg_op = 'UPDATE' then
    was_live := old.status in ('published','scheduled');
    if new.official_url is distinct from old.official_url and new.url_verified is not distinct from old.url_verified then
      new.url_verified := false; new.last_verified_at := null;
    end if;
    if new.review_flags is distinct from old.review_flags and new.flags_acknowledged is not distinct from old.flags_acknowledged then
      new.flags_acknowledged := false;
    end if;
  end if;
  -- Approval can only be recorded by the signed-in admin who gives it.
  if new.approved_by is not null and (tg_op = 'INSERT' or new.approved_by is distinct from old.approved_by) then
    if auth.uid() is null or new.approved_by <> auth.uid() or not is_admin() then
      raise exception 'approval must come from the signed-in admin';
    end if;
  end if;
  if new.status in ('published','scheduled') then
    if tg_op = 'UPDATE' and old.status = 'published' and new.expires_at is not null and new.expires_at <= now() then
      new.status := 'expired';
      return new;
    end if;
    if new.approved_by is null or new.approved_at is null then raise exception 'offer is not approved'; end if;
    if not was_live and (auth.uid() is not null and not is_admin()) then raise exception 'admins only'; end if;
    problem := article_problem(new.article);
    if problem is not null then raise exception '%', problem; end if;
    if new.article_hi is not null and article_problem(new.article_hi) is not null then
      raise exception 'Hindi %', article_problem(new.article_hi);
    end if;
    if not new.url_verified then raise exception 'official URL is not verified'; end if;
    if jsonb_array_length(new.review_flags) > 0 and not new.flags_acknowledged then
      raise exception 'review flags must be resolved or acknowledged';
    end if;
    if new.expires_at is not null and new.expires_at <= now() then raise exception 'offer has already expired'; end if;
    if new.status = 'scheduled' and new.publish_at is null then raise exception 'publish time is required'; end if;
    if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  end if;
  -- Any content change to an unpublished offer cancels an earlier approval.
  if tg_op = 'UPDATE' and new.status in ('draft','pending','rejected') then
    new.approved_by := null; new.approved_at := null;
  end if;
  return new;
end $$;
create trigger deals_guard_t before insert or update on public.deals for each row execute function public.deals_guard();

create or replace function public.deals_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    if coalesce((select (value->>'auto_publish')::boolean from site_settings where key = 'telegram'), true) then
      insert into telegram_publications(deal_id, kind) values (new.id, 'auto')
      -- Revive an announcement that was cancelled before it was ever sent.
      on conflict (deal_id) where kind = 'auto' do update set status='pending', attempts=0, next_attempt_at=now(), created_at=now(), last_error=null
      where telegram_publications.status='cancelled' and telegram_publications.last_error='offer no longer published'
        and not exists (select 1 from telegram_publications s where s.deal_id=new.id and s.status in ('sent','unknown','pending','sending'));
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' and new.status <> 'published' then
    update telegram_publications set status = 'cancelled', last_error = 'offer no longer published'
    where deal_id = new.id and status = 'pending';
  end if;
  return null;
end $$;
create trigger deals_after_t after insert or update on public.deals for each row execute function public.deals_after();

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; d jsonb := '{}';
begin
  if auth.uid() is null then return null; end if;
  r := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  if tg_table_name = 'deals' then
    d := jsonb_build_object('title', r->>'title', 'status', r->>'status');
  else
    d := jsonb_build_object('name', coalesce(r->>'name', r->>'key', r->>'display_name'));
  end if;
  insert into admin_audit_logs(admin_user_id, action, entity, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, (r->>'id')::uuid, d);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['deals','deal_sources','deal_categories','site_settings','admin_users'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- Admin review workflow
create or replace function public.admin_review(p_deal uuid, p_action text, p_publish_at timestamptz default null, p_reason text default null)
returns public.deals language plpgsql security definer set search_path = public as $$
declare d deals;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select * into d from deals where id = p_deal for update;
  if not found then raise exception 'offer not found'; end if;
  if p_action = 'approve' then
    update deals set status='published', approved_by=auth.uid(), approved_at=now(), publish_at=null, rejection_reason=null where id=p_deal returning * into d;
  elsif p_action = 'schedule' then
    if p_publish_at is null or p_publish_at <= now() then raise exception 'choose a future publish time'; end if;
    update deals set status='scheduled', approved_by=auth.uid(), approved_at=now(), publish_at=p_publish_at where id=p_deal returning * into d;
  elsif p_action = 'reject' then
    update deals set status='rejected', rejection_reason=left(p_reason,500) where id=p_deal returning * into d;
  elsif p_action in ('draft','pending') then
    update deals set status=p_action where id=p_deal returning * into d;
  else raise exception 'unknown action';
  end if;
  insert into admin_audit_logs(admin_user_id, action, entity, entity_id) values (auth.uid(), 'review:'||p_action, 'deals', p_deal);
  return d;
end $$;

create or replace function public.admin_reactivate(p_deal uuid, p_expires timestamptz default null)
returns public.deals language plpgsql security definer set search_path = public as $$
declare d deals;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select * into d from deals where id = p_deal for update;
  if not found or d.status <> 'expired' then raise exception 'only expired offers can be reactivated'; end if;
  if not d.url_verified or d.last_verified_at is null or d.last_verified_at < now() - interval '24 hours' then
    raise exception 'recheck the official URL first';
  end if;
  if p_expires is not null and p_expires <= now() then raise exception 'new expiry must be in the future'; end if;
  update deals set status='published', expires_at=p_expires, approved_by=auth.uid(), approved_at=now() where id=p_deal returning * into d;
  insert into admin_audit_logs(admin_user_id, action, entity, entity_id) values (auth.uid(), 'reactivate', 'deals', p_deal);
  return d;
end $$;

create or replace function public.admin_telegram_resend(p_deal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if not exists (select 1 from deals where id=p_deal and status='published') then raise exception 'offer is not published'; end if;
  if exists (select 1 from telegram_publications where deal_id=p_deal and status='sending') then raise exception 'a message is being sent right now'; end if;
  update telegram_publications set status='cancelled', last_error='replaced by manual resend' where deal_id=p_deal and status='pending';
  insert into telegram_publications(deal_id, kind) values (p_deal,'manual') returning id into new_id;
  insert into admin_audit_logs(admin_user_id, action, entity, entity_id) values (auth.uid(), 'telegram:resend', 'deals', p_deal);
  return new_id;
end $$;

-- Scheduled maintenance (service role only)
create or replace function public.run_maintenance() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_exp int; n_pub int := 0; n_fail int := 0; r record;
begin
  update deals set status='expired' where status in ('published','scheduled') and expires_at is not null and expires_at <= now();
  get diagnostics n_exp = row_count;
  for r in select id from deals where status='scheduled' and publish_at <= now() for update skip locked loop
    begin
      update deals set status='published' where id=r.id; n_pub := n_pub + 1;
    exception when others then
      update deals set status='pending', verification_notes='Scheduled publish failed: '||sqlerrm where id=r.id; n_fail := n_fail + 1;
    end;
  end loop;
  -- A send that never reported back may have reached Telegram: do not retry it automatically.
  update telegram_publications set status='unknown', last_error='no result recorded; check the channel before resending'
  where status='sending' and updated_at < now() - interval '10 minutes';
  update scanner_runs set status='failed', finished_at=now(), message='run timed out'
  where status='running' and started_at < now() - interval '15 minutes';
  delete from deal_events where created_at < now() - interval '400 days';
  return jsonb_build_object('expired',n_exp,'published',n_pub,'publish_failed',n_fail);
end $$;

create or replace function public.claim_telegram(p_limit int default 5, p_deal uuid default null)
returns setof public.telegram_publications language sql security definer set search_path = public as $$
  update telegram_publications t set status='sending', attempts=attempts+1
  where t.id in (
    select q.id from telegram_publications q join deals d on d.id=q.deal_id
    where q.status='pending' and q.next_attempt_at<=now() and d.status='published'
      and (d.expires_at is null or d.expires_at>now()) and (p_deal is null or q.deal_id=p_deal)
    order by q.created_at limit least(p_limit,20) for update of q skip locked)
  returning t.*
$$;

create or replace function public.next_writing_style() returns text
language sql security definer set search_path = public as $$
  select (array['news','explainer','review','guide','student','comparison','story'])[((nextval('writing_style_seq')-1) % 7)::int + 1]
$$;

-- Public actions (rate limited)
create or replace function public.track_event(p_event text, p_visitor uuid, p_deal uuid default null, p_path text default null, p_referrer text default 'direct')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_event not in ('page_view','offer_click','claim_click') then return; end if;
  if (select count(*) from deal_events where visitor_id=p_visitor and created_at > now() - interval '1 minute') >= 40 then return; end if;
  if (select count(*) from deal_events where created_at > now() - interval '1 minute') >= 3000 then return; end if;
  if p_deal is not null and not exists (select 1 from deals where id=p_deal and status in ('published','expired')) then return; end if;
  insert into deal_events(event, deal_id, visitor_id, path, referrer)
  values (p_event, p_deal, p_visitor, left(p_path,200),
          case when p_referrer in ('direct','telegram','whatsapp','search','other') then p_referrer else 'other' end);
  if p_deal is not null then
    if p_event='page_view' then update deals set view_count=view_count+1 where id=p_deal;
    elsif p_event='claim_click' then update deals set claim_count=claim_count+1 where id=p_deal; end if;
  end if;
end $$;

-- Counters must not count as edits.
drop trigger deals_audit on public.deals;
create trigger deals_audit after insert or delete on public.deals for each row execute function public.audit_row();
create trigger deals_audit_u after update on public.deals for each row
  when (old.title is distinct from new.title or old.status is distinct from new.status or old.article is distinct from new.article or old.official_url is distinct from new.official_url)
  execute function public.audit_row();

create or replace function public.subscribe(p_email text, p_language text default 'en') returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from subscribers where created_at > now() - interval '1 minute') >= 20 then raise exception 'too many requests, try again later'; end if;
  insert into subscribers(email, language) values (lower(btrim(p_email)), case when p_language='hi' then 'hi' else 'en' end)
  on conflict (email) do nothing;
end $$;

create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'total',(select count(*) from deals),
    'published',(select count(*) from deals where status='published' and (expires_at is null or expires_at>now())),
    'pending',(select count(*) from deals where status='pending'),
    'draft',(select count(*) from deals where status='draft'),
    'scheduled',(select count(*) from deals where status='scheduled'),
    'expired',(select count(*) from deals where status='expired'),
    'visitors',(select count(distinct visitor_id) from deal_events),
    'page_views',(select count(*) from deal_events where event='page_view'),
    'offer_clicks',(select count(*) from deal_events where event='offer_click'),
    'claim_clicks',(select count(*) from deal_events where event='claim_click'),
    'telegram_referrals',(select count(*) from deal_events where event='page_view' and referrer='telegram'),
    'subscribers',(select count(*) from subscribers),
    'telegram',(select coalesce(jsonb_object_agg(status,n),'{}') from (select status,count(*) n from telegram_publications group by status) x),
    'ai',(select coalesce(jsonb_object_agg(status,n),'{}') from (select status,count(*) n from content_generation_logs group by status) x),
    'scans_7d',(select jsonb_build_object('runs',count(*),'created',coalesce(sum(created),0),'failed',count(*) filter (where status='failed')) from scanner_runs where started_at>now()-interval '7 days'),
    'top_categories',(select coalesce(jsonb_agg(x),'[]') from (select c.name, count(*) views from deal_events e join deals d on d.id=e.deal_id join deal_categories c on c.id=d.category_id where e.created_at>now()-interval '30 days' group by c.name order by 2 desc limit 6) x),
    'trending',(select coalesce(jsonb_agg(x),'[]') from (select d.title, count(*) events from deal_events e join deals d on d.id=e.deal_id where e.created_at>now()-interval '7 days' group by d.id order by 2 desc limit 6) x)
  );
end $$;
