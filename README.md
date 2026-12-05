# DealKhoj

Deals, free offers and courses platform (Hindi + English) with a scanner, AI article writer, admin approval and Telegram announcements to [@deal_khoj](https://t.me/deal_khoj).

## Architecture

```
Official sites / RSS / JSON APIs
        │  scan (Edge Function) ── duplicate + link checks
        ▼
Supabase PostgreSQL (RLS) ◄── generate-article (Gemini)
        │  status: draft → pending
        ▼
Admin panel (/admin) ── approve / schedule ──► published
        │                                        │
        │                         telegram_publications queue
        ▼                                        ▼
GitHub Actions builds static pages ──► GitHub Pages ──► telegram-publish ──► @deal_khoj
        ▲
automation.yml every 15 min: expiry, scheduled publishing, scans, retries, link rechecks
```

| Folder | Contents |
|---|---|
| `site/` | Public website and admin panel (plain HTML/CSS/JS) |
| `scripts/build.mjs` | Prerenders offer pages, sitemap, robots, RSS |
| `supabase/migrations/` | Database SQL, business rules, security |
| `supabase/functions/` | `scan`, `generate-article`, `verify-deal`, `telegram-publish`, `automation` |
| `.github/workflows/` | Site deploy, automation, backend deploy, tests |
| `tests/` | Unit and end-to-end tests |
| `docs/` | Deployment, sources, security and backup, testing, limitations |

Start with [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (Hinglish: [docs/SETUP_HINGLISH.md](docs/SETUP_HINGLISH.md)).

## Rules enforced by the database
An offer cannot be published or scheduled unless a signed-in admin approved it, the English article has 500–700 words with 4–5 FAQs, the official URL is verified, fact-check flags are resolved or acknowledged, and it has not expired. Visitors can read only approved offers that were published (expired ones show as expired).
