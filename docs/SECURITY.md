# Security, reliability and backup
- Row Level Security on every table; visitors only get the `public_*` views and two rate-limited actions (analytics, subscribe). Supabase's advisor will flag these views as "security definer": this is deliberate, they expose only safe columns of approved offers.
- Only the publishable key reaches the browser; the build refuses a service key. Bot token and Gemini key live only in Supabase secrets.
- Functions accept only a signed-in admin or the cron secret.
- Outbound requests: https only, private/IP addresses refused, robots.txt respected, stops on 401/403/429/CAPTCHA. DNS rebinding is not fully prevented, so add only sources you trust.
- Telegram: one automatic message per offer. If delivery is unclear (timeout, server error) the status is `unknown` and it is **not** retried; check the channel, then resend.
- The public analytics and newsletter actions have simple rate limits, not bot protection. The newsletter only collects addresses (no sending, no double opt-in).
- Logs: Supabase function logs, scanner history, AI reports, Telegram report, audit log.
- Enable MFA on your Supabase and GitHub accounts. Rotate any key that was ever shared in chat or committed.

## Backup
```bash
supabase db dump -f schema.sql
supabase db dump --data-only -f data.sql
```
Run weekly and before every migration; keep copies off GitHub (they contain subscriber emails). Test a restore into a spare project. Change the database only by adding new migration files.
