# Known limits
- GitHub Pages is static. New pages appear after a rebuild; meanwhile the 404 page renders them in the browser (with HTTP 404 status). Telegram waits for the real page.
- GitHub scheduled workflows can run late, and GitHub disables schedules in public repositories after 60 days without repository activity. For precise timing call the `automation` function from Supabase Cron instead.
- Edge Functions have execution time limits; each run handles only a few sources and articles. Very slow AI responses can time out; the next run continues.
- The scanner finds offers only from sources you add. It does not search the whole web or run page JavaScript.
- The fact check catches unsupported numbers, codes, links and some claims. It cannot prove accuracy; the admin review is the real check.
- If source text is thin, a 500-word article risks padding. Add more official information before generating.
- Scanned offers are typed "Discount" unless the source gives price 0; set "Free" during review.
- No guarantee of revenue, AdSense approval or search ranking.
