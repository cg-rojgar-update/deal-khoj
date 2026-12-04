# DealKhoj
A static, mobile-first deals frontend with Supabase-backed publishing, admin review, Gemini article generation, RSS source scanning and Telegram delivery.

## Important status
This repository is a deployable implementation starter, not a credential-configured live service. No offers are bundled. Live database reads, authentication, AI generation, scanner runs and Telegram delivery require your own Supabase/Gemini/Telegram configuration and deployment/testing.

## Architecture
- GitHub Pages: public frontend (`index.html`, `deal.html`, `assets/`).
- Supabase PostgreSQL: offers, sources, subscribers, audit and delivery logs.
- Supabase Edge Functions: Gemini article generation, Telegram publication, RSS scanning, expiry checks.
- GitHub Actions: scheduled RSS scans and expiry checks.

## 1. Create Supabase project
1. Create a new Supabase project.
2. Open SQL Editor and run `supabase/migrations/001_initial_schema.sql`.
3. In Authentication, create your admin user with email/password.
4. Copy that user's UUID from Authentication > Users and run:
   ```sql
   insert into public.admin_users(user_id,display_name) values ('YOUR_AUTH_USER_UUID','DealKhoj Admin');
   ```
5. Copy `assets/config.example.js` to `assets/config.js`; set project URL and anon public key. Never use service-role key here.

## 2. Deploy Edge Functions
Install Supabase CLI, login and link project:
```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy generate-article
supabase functions deploy publish-telegram
supabase functions deploy scan-sources --no-verify-jwt
supabase functions deploy expire-deals --no-verify-jwt
```
Set secrets (never commit these values):
```sh
supabase secrets set GEMINI_API_KEY=YOUR_GEMINI_KEY
supabase secrets set TELEGRAM_BOT_TOKEN=YOUR_BOT_TOKEN
supabase secrets set TELEGRAM_CHAT_ID=@deal_khoj
supabase secrets set PUBLIC_SITE_URL=https://YOUR_GITHUB_USERNAME.github.io/dealkhoj
supabase secrets set SCANNER_CRON_SECRET=GENERATE_A_LONG_RANDOM_SECRET
```
Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. Do not put service-role key in frontend or GitHub Pages.

## 3. GitHub Actions secrets
In repository Settings > Secrets and variables > Actions, add:
- `SUPABASE_FUNCTIONS_URL` = `https://YOUR_PROJECT_REF.supabase.co/functions/v1`
- `SCANNER_CRON_SECRET` = same secret configured in Supabase.

## 4. Add RSS sources
Add only official/authorized RSS feeds in `deal_sources`. Keep `is_enabled=false` until you verify the feed URL. Scanner inserts feed entries as `pending_review`; it does not auto-publish. RSS parser is intentionally conservative and does not bypass logins, CAPTCHA or access controls.

Example:
```sql
insert into public.deal_sources(name,source_url,source_type,category,is_enabled)
values ('Official Provider Feed','https://example.org/feed.xml','rss','free_course',false);
```
Replace the example with a real official feed before enabling.

## 5. GitHub Pages
1. Push this project to a GitHub repository.
2. Commit `assets/config.js` only if it contains the Supabase anon key (this key is public by design and protected by RLS); do not commit any secret keys.
3. Repository Settings > Pages > Deploy from branch > `main` / root.
4. Update canonical URL, sitemap and robots.txt to your actual Pages URL or custom domain.

## 6. Admin workflow
- Open `/admin.html` and sign in with the authorized admin account.
- Add offer facts and official URL; new offers are pending review.
- Generate articles through `generate-article` using an authenticated admin session. Review all claims before publishing.
- Current admin UI includes basic creation, counts, article-generation action, review list and publish action. Source management, scheduling UI, article editing/regeneration controls and manual Telegram resend UI remain future dashboard work; manage sources in the database for now. Do not assume these controls are present yet.
- Publishing marks the offer published and attempts Telegram delivery. Telegram result is logged in `telegram_publications`.

## 7. Telegram setup
- Bot must be an administrator in `@deal_khoj` with permission to post messages.
- Keep bot token only in Supabase Edge Function secrets.
- Test with a non-sensitive pending offer before real publication.

## 8. Safety and limitations
- Article generator uses supplied facts and prompts Gemini not to invent missing details. AI output still requires human fact-checking.
- Scanner currently supports RSS feeds only. It does not crawl arbitrary retail sites, scrape behind logins, solve CAPTCHA or infer current prices from unstructured pages.
- The frontend uses public anon key and relies on RLS. Never expose service-role credentials.
- Add privacy/consent text and email unsubscribe flow before collecting a large subscriber list.
- A successful GitHub Actions run proves the endpoint responded, not that every source produced valid offers. Review scanner logs and pending records.
- Back up Supabase before schema changes. This initial migration is for a new DealKhoj database; do not run it blindly on an existing unrelated project.

## Test checklist
- [ ] Supabase SQL migration completes without errors.
- [ ] Anonymous visitor can read published deals but not pending offers.
- [ ] Non-admin authenticated user cannot modify offers.
- [ ] Authorized admin can sign in and create a pending offer.
- [ ] Gemini function creates a draft article and leaves status pending review.
- [ ] RSS scanner inserts only pending offers.
- [ ] Expiry function marks expired offers.
- [ ] Telegram post sends exact article URL and stores message ID.
- [ ] Repeated Telegram publish is blocked for already-sent deals.
- [ ] Mobile layout, search and filters work.
