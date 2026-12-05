# Testing
Automated: `npm install`, `npx playwright install chromium`, `npm test` (needs PostgreSQL server binaries; set `PGBIN` if not at `/usr/lib/postgresql/16/bin`).

The end-to-end test runs the real migrations on PostgreSQL and the real function code, website and admin panel in Chromium. **Supabase's API/auth layer, Gemini, Telegram, source websites are simulated.**

## Live checklist (do after deployment)
- [ ] Admin sign-in works; a non-admin account is refused
- [ ] Telegram → Test bot connection: can post
- [ ] Add one real source, scan it, read the scan history
- [ ] Generate an English and a Hindi article; compare each claim with the official page
- [ ] Approve; page opens at `/deal/<slug>/`; Telegram message arrives once with a working link
- [ ] Search, filters, Claim Now, WhatsApp and Telegram sharing on a phone
- [ ] Set an expiry a few minutes ahead; after automation runs it shows Expired
- [ ] Actions tab: automation and deploy runs are green
