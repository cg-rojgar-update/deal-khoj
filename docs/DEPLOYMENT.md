# Deployment

## 1. Supabase
1. Create a project at supabase.com.
2. Install the Supabase CLI, then in this folder: `supabase login`, `supabase link --project-ref <ref>`, `supabase db push`.
   Without the CLI: paste the four files in `supabase/migrations/` into the SQL editor, in order, once.
3. Authentication settings: **turn off public sign-ups**. Authentication → Users → Add user (your email, long password).
4. In the SQL editor make that user the owner:
   ```sql
   insert into public.admin_users(user_id, display_name, role)
   select id, 'Owner', 'owner' from auth.users where email = 'YOUR_EMAIL';
   ```

## 2. Secrets (Supabase → Edge Functions → Secrets)
| Name | Value |
|---|---|
| `GEMINI_API_KEY` | From Google AI Studio |
| `GEMINI_MODEL` | Optional, default `gemini-3.8-flash` |
| `TELEGRAM_BOT_TOKEN` | From @BotFather |
| `TELEGRAM_CHAT_ID` | `@deal_khoj` |
| `CRON_SECRET` | Random, 24+ characters (`openssl rand -hex 32`) |
| `SITE_URL` | Public site address, e.g. `https://name.github.io/dealkhoj/` |
| `ALLOWED_ORIGIN` | Origin only, e.g. `https://name.github.io` |
| `GITHUB_REPO`, `GITHUB_DISPATCH_TOKEN` | Optional but recommended: fine-grained token for this repo only, permission *Contents: read and write*. Rebuilds the site right after you publish. |

`SUPABASE_URL` and the service key are provided to functions automatically. Then deploy: `supabase functions deploy`.

## 3. GitHub
1. Create a repository and push this folder to `main`.
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Secrets and variables → Actions:
   - Variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (publishable/anon key only), `SITE_URL`, `SUPABASE_PROJECT_REF`
   - Secrets: `CRON_SECRET` (same value as Supabase). For the optional backend workflow: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`
4. Actions → run **Build and deploy site**.

For a custom domain, set it in Pages settings and update `SITE_URL` and `ALLOWED_ORIGIN`. `robots.txt` is only honoured at a domain root, so on a `github.io/dealkhoj/` project address submit `sitemap.xml` directly in Search Console.

## 4. First run
1. Open `<SITE_URL>admin/` and sign in.
2. Telegram → **Test bot connection** (must say "can post: yes").
3. Sources → add sources ([SOURCES.md](SOURCES.md)), or use Article generator for a manual offer.
4. Offers → pending → review, check the official page, **Approve & publish**.
5. The Telegram message is sent once the new page is live (usually after the rebuild, a few minutes).
6. Submit `<SITE_URL>sitemap.xml` in Google Search Console.
