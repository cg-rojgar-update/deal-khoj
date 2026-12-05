-- Row Level Security: deny by default.
do $$ declare t text; begin
  foreach t in array array['admin_users','deal_categories','deal_sources','deals','scanner_runs','content_generation_logs','telegram_publications','subscribers','site_settings','admin_audit_logs','deal_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;

do $$ declare t text; begin
  foreach t in array array['deal_categories','deal_sources','deals','subscribers','site_settings'] loop
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
  foreach t in array array['scanner_runs','content_generation_logs','telegram_publications','admin_audit_logs','deal_events'] loop
    execute format('create policy admin_read on public.%I for select to authenticated using (public.is_admin())', t);
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
  end loop;
end $$;
-- Admin accounts are created from the SQL editor only. An admin may rename themself.
create policy admin_users_read on public.admin_users for select to authenticated using (public.is_admin());
create policy admin_users_self on public.admin_users for update to authenticated using (user_id = auth.uid() and public.is_admin()) with check (user_id = auth.uid());
revoke insert, update, delete on public.admin_users from authenticated;
grant update (display_name) on public.admin_users to authenticated;

-- Public read models: only approved, published (or since expired) offers and safe columns.
create view public.public_deals as
select d.id, d.slug, d.title, d.title_hi, d.summary, d.summary_hi, d.article, d.article_hi, d.offer_type, d.discount_label,
       d.price, d.original_price, d.currency, d.coupon_code, d.eligibility, d.terms, d.official_url,
       case when d.status='expired' or d.expires_at <= now() then null else d.affiliate_url end as affiliate_url,
       d.affiliate_url is not null as is_affiliate, d.is_sponsored, d.image_url, d.expires_at,
       (d.status='expired' or coalesce(d.expires_at <= now(), false)) as is_expired,
       d.last_verified_at, d.is_featured, d.published_at, d.updated_at, d.view_count, d.claim_count,
       c.slug as category_slug, c.name as category_name, c.name_hi as category_name_hi, c.icon as category_icon, c.kind as category_kind
from public.deals d join public.deal_categories c on c.id = d.category_id
where d.status in ('published','expired') and d.approved_by is not null and d.published_at is not null;

create view public.public_categories as
select id, slug, name, name_hi, icon, sort_order from public.deal_categories where is_active;
create view public.public_settings as
select key, value from public.site_settings where is_public;

revoke all on public.public_deals, public.public_categories, public.public_settings from anon, authenticated;
grant select on public.public_deals, public.public_categories, public.public_settings to anon, authenticated, service_role;

revoke all on sequence public.writing_style_seq from anon, authenticated;

-- Function permissions
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.track_event(text,uuid,uuid,text,text), public.subscribe(text,text) to anon, authenticated;
grant execute on function public.is_admin(), public.admin_review(uuid,text,timestamptz,text), public.admin_reactivate(uuid,timestamptz),
  public.admin_telegram_resend(uuid), public.admin_dashboard(), public.article_word_count(jsonb), public.article_problem(jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
