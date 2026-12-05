# DealKhoj: website live karne ki guide

Computer chahiye. Isi order mein karo. Keys kisi chat, screenshot ya code mein mat daalna.
Button ke naam thode alag ho sakte hain.

## A. Supabase
1. supabase.com par Sign in karo, phir **New project**.
2. Name `dealkhoj`, strong **Database password** (likh lo), Region **Mumbai**, phir **Create**.
3. Browser address mein `/project/` ke baad wale akshar **project ref** hain.
4. Project URL: `https://PROJECT-REF.supabase.co`
5. **Project Settings → API Keys → Publishable key** copy karo. Secret key nahi.
6. Profile icon → **Account preferences → Access Tokens → Generate new token**.

## B. Baaki keys
7. aistudio.google.com/apikey → **Create API key**. Billing mat jodo (free tier).
8. Telegram @BotFather → `/mybots` → apna bot → **API Token**. Bot channel mein admin hona chahiye.
9. 32+ letters/numbers ka random password banao. Yeh **CRON_SECRET** hai.

## C. Code GitHub par
10. github.com → **+** → **New repository**.
11. Name `dealkhoj`, **Public**, **Add a README** tick, **Create**.
12. desktop.github.com se GitHub Desktop install karke login karo.
13. **File → Clone repository → dealkhoj → Clone**.
14. `DealKhoj.zip` par right-click → **Extract All**.
15. Extract hue `dealkhoj` folder ke andar sab select karke copy karo (Ctrl+A, Ctrl+C).
16. GitHub Desktop → **Repository → Show in Explorer** → paste → **Replace**.
17. Check karo: `.github`, `site`, `supabase` folders dikh rahe hain.
18. Summary `first upload` → **Commit to main** → **Push origin**.
    Is waqt koi workflow red dikhe to chalega, settings abhi baaki hain.

## D. GitHub settings
19. Repository → **Settings → Pages → Source: GitHub Actions**.
20. **Settings → Secrets and variables → Actions → Variables → New repository variable**

| Name | Value |
|---|---|
| `SUPABASE_URL` | Step 4 |
| `SUPABASE_ANON_KEY` | Step 5 |
| `SUPABASE_PROJECT_REF` | Step 3 |
| `SITE_URL` | `https://USERNAME.github.io/dealkhoj/` |

21. **Secrets → New repository secret**

| Name | Value |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Step 6 |
| `SUPABASE_DB_PASSWORD` | Step 2 |
| `CRON_SECRET` | Step 9 |

## E. Database aur functions
22. **Actions → Deploy database and functions → Run workflow**. Green tick ka wait karo.
23. Supabase → **Edge Functions → Secrets**

| Name | Value |
|---|---|
| `GEMINI_API_KEY` | Step 7 |
| `TELEGRAM_BOT_TOKEN` | Step 8 |
| `TELEGRAM_CHAT_ID` | `@deal_khoj` |
| `CRON_SECRET` | Step 9 (GitHub wala hi) |
| `SITE_URL` | Step 20 wala |
| `ALLOWED_ORIGIN` | `https://USERNAME.github.io` (aakhir mein `/` nahi) |

## F. Admin account
24. Supabase → **Authentication → Sign In / Providers** → **Allow new users to sign up** band karo → Save.
25. **Authentication → Users → Add user → Create new user**: email, password, **Auto Confirm** tick.
26. **SQL Editor** mein apni email daalkar **Run**:

```sql
insert into public.admin_users(user_id, display_name, role)
select id, 'Owner', 'owner' from auth.users where email = 'YOUR_EMAIL';
```

## G. Website live
27. GitHub → **Actions → Build and deploy site → Run workflow**. Green tick ka wait karo.
28. Website: `https://USERNAME.github.io/dealkhoj/`
29. Admin: `https://USERNAME.github.io/dealkhoj/admin/`

## H. Pehla offer
30. Admin login → **Telegram → Test bot connection** → "can post: yes".
31. **Article generator**: asli offer ka title, official link aur official page ki jaankari daalo.
32. Article padho, link verify karo, warnings check karo → **Approve & publish**.
33. 5-10 minute mein website aur Telegram check karo.

## I. Baad mein
34. **Sources** mein official RSS/pages jodo (docs/SOURCES.md).
35. Google Search Console mein `sitemap.xml` submit karo.
36. Hafte mein ek baar backup lo (docs/SECURITY.md).

## Common problems
| Problem | Kya check karein |
|---|---|
| Deploy database workflow red | Access token, project ref, database password |
| Website 404 | Pages Source "GitHub Actions" hai? Build workflow green hai? |
| "This account is not an administrator" | Step 26 sahi email se dobara |
| Telegram "can post: no" | Bot channel admin hai aur Post Messages on hai |
| Article nahi ban raha | Gemini key, ya free limit khatam |
| Automation red | `CRON_SECRET` dono jagah same hai? |
