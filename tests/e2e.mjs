// Full workflow: database rules, scanner, AI writer, approval, website build, browser, Telegram, expiry.
// Run:  bash tests/run.sh
import assert from "node:assert/strict";
import { execFileSync, execFile } from "node:child_process";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { start, sql, fake, ANON, ADMIN } from "./mock-supabase.mjs";

const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/npm-tools/node_modules/playwright")); }
const PORT = 54330, URL_ = `http://127.0.0.1:${PORT}`, dist = "/tmp/dk-dist", shots = process.env.SHOTS || "/tmp/dk-shots";
mkdirSync(shots, { recursive: true });
let passed = 0; const step = async (name, fn) => { try { await fn(); passed++; console.log("  ✓", name); } catch (e) { console.log("  ✗", name); throw e; } };
const build = () => promisify(execFile)("node", ["scripts/build.mjs"], { env: { ...process.env, SUPABASE_URL: URL_, SUPABASE_ANON_KEY: ANON, SITE_URL: URL_ + "/", OUT_DIR: dist } });

const server = await start({ dist, port: PORT });
const uid = sql(`insert into auth.users(email,password) values ('${ADMIN.email}','${ADMIN.password}') returning id`);
sql(`insert into admin_users(user_id, role) values ('${uid}','owner')`);
const intruder = sql(`insert into auth.users(email,password) values ('x@example.com','x-password-123') returning id`);
const fn = async (name, body, headers) => { const r = await fetch(`${URL_}/functions/v1/${name}`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
const admin = { authorization: `Bearer user:${uid}` }, cron = { "x-cron-secret": "cron-secret-for-tests-0123456789" };
const one = (q) => sql(q);

try {
  await step("functions reject anonymous, non-admin and wrong cron secret", async () => {
    for (const name of ["scan", "generate-article", "telegram-publish", "verify-deal", "automation"]) {
      assert.equal((await fn(name, {}, {})).status, 401, name);
      assert.equal((await fn(name, {}, { authorization: `Bearer user:${intruder}` })).status, 403, name);
      assert.equal((await fn(name, {}, { "x-cron-secret": "wrong" })).status, 401, name);
    }
  });

  const cat = one("select id from deal_categories where slug='free-courses'");
  fake.pages["learn.example.test/feed.xml"] = { body: `<rss><channel>
    <item><title>Free Python basics course for students</title><link>https://learn.example.test/python?utm_source=rss</link><description>Free Python basics course. Self paced online lessons for beginners.</description></item>
    <item><title>Free Python basics course for students</title><link>https://learn.example.test/python</link><description>same again</description></item>
    <item><title>Free web design course from partner</title><link>https://elsewhere.example.org/web</link><description>Free course</description></item>
    <item><title>Company quarterly results</title><link>https://learn.example.test/results</link><description>Finance news</description></item></channel></rss>` };
  fake.pages["learn.example.test/python"] = { body: `<html><head><meta property="og:description" content="Free Python basics course"></head><body><main>${"This free Python basics course is self paced and online for beginners who want to learn programming. ".repeat(6)}</main></body></html>` };
  fake.pages["elsewhere.example.org/web"] = { body: "<body>Free web design course</body>" };
  sql(`insert into deal_sources(name,type,url,category_id) values ('Test feed','rss','https://learn.example.test/feed.xml','${cat}')`);

  await step("scanner finds, filters, deduplicates, verifies and writes articles", async () => {
    const r = await fn("scan", {}, admin); assert.equal(r.status, 200, JSON.stringify(r.data));
    const s = r.data.results[0]; assert.deepEqual([s.found, s.created, s.duplicates, s.skipped], [4, 2, 1, 1], JSON.stringify(s));
    assert.equal(one("select count(*) from deals where status='pending'"), "2", JSON.stringify(r.data.articles));
    assert.equal(one("select url_verified from deals where official_url like '%python%'"), "t");
    assert.equal(one("select url_verified from deals where official_url like '%elsewhere%'"), "f");
    assert.equal(one("select count(*) from deals where status='published'"), "0");
    const again = await fn("scan", {}, admin); assert.equal(again.data.results[0].created, 0);
    assert.equal(one("select count(*) from scanner_runs where status='success'"), "2");
  });
  const id = one("select id from deals where official_url like '%python%'"), other = one("select id from deals where official_url like '%elsewhere%'");
  const slug = one(`select slug from deals where id='${id}'`);

  await step("writing styles rotate through all seven; short drafts are rejected and logged", async () => {
    assert.notEqual(one(`select writing_style from deals where id='${id}'`), one(`select writing_style from deals where id='${other}'`));
    const seen = new Set(); for (let i = 0; i < 7; i++) seen.add(sql("select next_writing_style()")); assert.equal(seen.size, 7);
    fake.geminiMode = "short"; const before = fake.gemini;
    const r = await fn("generate-article", { deal_id: other }, admin); fake.geminiMode = "ok";
    assert.equal(r.status, 500); assert.equal(fake.gemini - before, 3);
    assert.equal(one("select count(*) from content_generation_logs where status='failed'"), "1");
  });

  await step("database blocks publishing without approval, verification or a 500-700 word article", async () => {
    assert.throws(() => sql(`update deals set status='published' where id='${id}'`, "service_role"), /not approved/);
    assert.throws(() => sql(`update deals set approved_by='${uid}', approved_at=now(), status='published' where id='${id}'`, "service_role"), /signed-in admin/);
    assert.throws(() => sql(`select admin_review('${id}','approve')`, "authenticated", intruder), /admins only/);
    assert.throws(() => sql(`select admin_review('${other}','approve')`, "authenticated", uid), /not verified/);
    assert.throws(() => sql(`update deals set article=jsonb_set(article,'{sections}','[]') where id='${id}'; select admin_review('${id}','approve')`, "authenticated", uid), /words|sections/);
  });

  await step("RLS: visitors and non-admins cannot read or change private data", async () => {
    for (const t of ["deals", "deal_sources", "subscribers", "admin_users", "telegram_publications", "site_settings"]) assert.throws(() => sql(`select * from ${t}`, "anon"), /permission denied/, t);
    assert.equal(sql("select count(*) from deals", "authenticated", intruder), "0");
    assert.equal(sql("select count(*) from public_deals", "anon"), "0");
    assert.throws(() => sql("update public_deals set title='hacked'", "anon"), /permission denied|cannot update view/);
    assert.throws(() => sql("select run_maintenance()", "anon"), /permission denied/);
    assert.throws(() => sql("select * from claim_telegram(1)", "authenticated", uid), /permission denied/);
    assert.throws(() => sql(`insert into admin_users(user_id) values ('${intruder}')`, "authenticated", intruder), /permission denied/);
  });

  await build();
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const ready = () => page.waitForSelector("body[data-ready]");
  const toastText = (re) => page.locator("#toast div", { hasText: re }).first().waitFor({ timeout: 20000 });

  await step("empty site shows an honest empty state", async () => { await page.goto(URL_ + "/"); await ready(); assert.match(await page.textContent("main"), /No offers here yet/); });

  await step("admin signs in, reviews, edits, previews and approves in the browser", async () => {
    await page.goto(URL_ + "/admin/");
    await page.fill("[name=email]", "x@example.com"); await page.fill("[name=password]", "x-password-123"); await page.click("[type=submit]"); await toastText(/not an administrator/);
    await page.fill("[name=email]", ADMIN.email); await page.fill("[name=password]", ADMIN.password); await page.click("[type=submit]");
    await page.waitForSelector("body[data-view=dashboard]"); assert.match(await page.textContent(".stats"), /Pending approval/);
    await page.goto(`${URL_}/admin/#edit/${id}`); await page.waitForSelector("#art");
    await page.fill("#offer [name=title]", "Free Python basics course for students");
    await page.fill("#offer [name=eligibility]", "Beginners; confirm other conditions on the official page.");
    await page.click("[data-do=preview]"); await page.waitForSelector("#preview h1");
    if (await page.locator("[data-do=ack]").count()) { await page.click("[data-do=ack]"); await toastText(/acknowledged/); await page.waitForSelector("text=(acknowledged)"); }
    await page.screenshot({ path: `${shots}/admin-review.png` });
    await page.click("[data-do=approve]"); await toastText(/Telegram: sent/);
    assert.equal(one(`select status from deals where id='${id}'`), "published");
  });

  await step("Telegram: one message, exact article link, message id stored, no duplicates", async () => {
    assert.equal(fake.telegram.length, 1);
    assert.equal(fake.telegram[0].chat_id, "@deal_khoj"); assert.match(fake.telegram[0].text, new RegExp(`/deal/${slug}/\\?utm_source=telegram`));
    assert.equal(one("select status||':'||message_id from telegram_publications"), "sent:101");
    sql(`select admin_review('${id}','draft')`, "authenticated", uid); sql(`select admin_review('${id}','approve')`, "authenticated", uid);
    await fn("telegram-publish", {}, admin); assert.equal(fake.telegram.length, 1);
  });

  await step("an announcement cancelled by unpublishing is revived on republish", async () => {
    sql(`insert into deals(slug,title,category_id,official_url,article,summary,url_verified,status) select 'revive-offer-1','Revive offer test',category_id,'https://learn.example.test/revive',article,'s',true,'pending' from deals where id='${id}'`);
    const r = one("select id from deals where slug='revive-offer-1'");
    for (const a of ["approve", "draft", "approve"]) sql(`select admin_review('${r}','${a}')`, "authenticated", uid);
    assert.equal(one(`select status from telegram_publications where deal_id='${r}'`), "pending");
    sql(`delete from deals where id='${r}'`);
  });

  await step("Telegram retry rules: rate limit retries, unclear delivery does not", async () => {
    fake.telegramMode = "429"; sql(`select admin_telegram_resend('${id}')`, "authenticated", uid); await fn("telegram-publish", {}, admin);
    assert.equal(one("select status from telegram_publications where kind='manual'"), "pending");
    fake.telegramMode = "network"; sql("update telegram_publications set next_attempt_at=now() where status='pending'"); await fn("telegram-publish", {}, admin);
    assert.equal(one("select status from telegram_publications where kind='manual'"), "unknown");
    fake.telegramMode = "ok"; await fn("telegram-publish", {}, admin); assert.equal(fake.telegram.length, 1);
  });

  await step("Telegram waits until the article page is live", async () => {
    process.env.TELEGRAM_SKIP_PAGE_CHECK = "false";
    sql(`select admin_telegram_resend('${id}')`, "authenticated", uid); await fn("telegram-publish", {}, admin);
    assert.equal(one("select status||':'||attempts from telegram_publications where status='pending'"), "pending:0");
    fake.pages[`dealkhoj.test/deal/${slug}/`] = { body: "ok" };
    sql("update telegram_publications set next_attempt_at=now() where status='pending'"); await fn("telegram-publish", {}, admin);
    assert.equal(fake.telegram.length, 2);
  });

  await step("site build: permanent page, metadata, structured data, sitemap, robots; no private fields", async () => {
    await build();
    const html = readFileSync(`${dist}/deal/${slug}/index.html`, "utf8");
    for (const re of [/rel="canonical"/, /og:title/, /BreadcrumbList/, /"@type":"Article"/, /Claim Now/, /wa\.me/, /t\.me\/share/]) assert.match(html, re);
    assert.ok(!/AggregateRating|source_facts|test-service-key/.test(html));
    assert.match(readFileSync(`${dist}/sitemap.xml`, "utf8"), new RegExp(slug));
    assert.match(readFileSync(`${dist}/robots.txt`, "utf8"), /Sitemap:/);
    assert.ok(!existsSync(`${dist}/deal/${one(`select slug from deals where id='${other}'`)}`));
    const pub = JSON.stringify(await (await fetch(`${URL_}/rest/v1/public_deals?select=*`, { headers: { apikey: ANON } })).json());
    assert.ok(!/source_facts|verification_notes|approved_by/.test(pub));
  });

  await step("visitor: home, search, filter, deal page, claim tracking, share links, newsletter", async () => {
    await page.goto(URL_ + "/"); await ready(); await page.waitForSelector(".card"); await page.screenshot({ path: `${shots}/home.png` });
    await page.fill("#q", "python"); await page.click(".search button"); await ready(); assert.equal(await page.locator("#results .card").count(), 1);
    await page.fill("#filters [name=q]", "zzzz"); assert.equal(await page.locator("#results .card").count(), 0);
    await page.fill("#filters [name=q]", ""); await page.selectOption("#filters [name=category]", "ai-tools"); assert.equal(await page.locator("#results .card").count(), 0);
    await page.goto(`${URL_}/deal/${slug}/?utm_source=telegram`); await ready();
    assert.equal(await page.locator(".faq details").count(), 4);
    assert.ok((await page.getAttribute(".share a", "href")).includes(encodeURIComponent(`/deal/${slug}/`)));
    await page.screenshot({ path: `${shots}/deal.png` });
    await page.route("https://learn.example.test/**", (r) => r.fulfill({ body: "official" })); await ctx.route("https://learn.example.test/**", (r) => r.fulfill({ body: "official" }));
    const popup = page.waitForEvent("popup"); await page.click("[data-claim]"); await (await popup).close();
    await page.fill("#email", "reader@example.com"); await page.click("#newsletter button"); await page.waitForSelector("text=You are on the list");
    await page.waitForTimeout(500);
    assert.equal(one("select count(*) from deal_events where event='claim_click'"), "1");
    assert.ok(Number(one("select count(*) from deal_events where referrer='telegram'")) >= 1);
    assert.equal(one("select count(*) from subscribers"), "1");
  });

  await step("Hindi interface and mobile layout without sideways scroll", async () => {
    const m = await browser.newPage({ viewport: { width: 375, height: 760 } }); m.on("pageerror", (e) => errors.push(e.message));
    for (const [path, name] of [["/hi/", "mobile-hindi"], [`/deal/${slug}/`, "mobile-deal"], ["/deals/", "mobile-list"]]) {
      await m.goto(URL_ + path); await m.waitForSelector("body[data-ready]");
      assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path);
      await m.screenshot({ path: `${shots}/${name}.png` });
    }
    await m.goto(URL_ + "/hi/"); await m.waitForSelector("body[data-ready]"); assert.match(await m.textContent("main"), /हाल में जोड़े गए/); await m.click(".menu"); assert.ok(await m.isVisible("#nav a")); await m.close();
  });

  await step("a newly published offer works before the next static build (404 fallback)", async () => {
    const s2 = "fresh-offer-abc123";
    sql(`insert into deals(slug,title,category_id,official_url,article,summary,url_verified,status) select '${s2}','Fresh unbuilt offer',category_id,'https://learn.example.test/fresh',article,'s',true,'pending' from deals where id='${id}'`);
    sql(`select admin_review((select id from deals where slug='${s2}'),'approve')`, "authenticated", uid);
    await page.goto(`${URL_}/deal/${s2}/`); await ready(); assert.equal(await page.textContent("h1"), "Fresh unbuilt offer");
  });

  await step("every admin screen loads; source, category, settings, manual article and profile controls work", async () => {
    for (const v of ["dashboard", "offers/all", "new", "scanner", "sources", "categories", "telegram", "reports", "subscribers", "settings", "profile"]) {
      await page.goto(`${URL_}/admin/#${v}`); await page.waitForSelector(`body[data-view="${v.split("/")[0]}"] .content h1`);
    }
    await page.goto(`${URL_}/admin/#dashboard`); await page.waitForSelector(".stats"); await page.screenshot({ path: `${shots}/admin-dashboard.png` });
    await page.goto(`${URL_}/admin/#sources`); await page.waitForSelector("form[data-submit=source]");
    await page.fill("[name=name]", "Second source"); await page.fill("[name=url]", "https://second.example.test/feed"); await page.click("text=Save source"); await page.waitForSelector("td:text('Second source')");
    const row = page.locator("tr", { hasText: "Second source" });
    await row.getByText("Disable").click(); await page.locator("tr", { hasText: "Second source" }).getByText("Enable").waitFor();
    await page.locator("tr", { hasText: "Second source" }).getByText("Edit").click(); await page.waitForSelector("text=Edit source"); await page.fill("[name=name]", "Renamed source"); await page.click("text=Save source"); await page.waitForSelector("td:text('Renamed source')");
    await page.locator("tr", { hasText: "Renamed source" }).getByText("Delete").click(); await page.waitForSelector("td:text('Renamed source')", { state: "detached" });
    await page.goto(`${URL_}/admin/#scanner`); await page.waitForSelector("[data-do=scanAll]"); await page.click("[data-do=scanOne]"); await toastText(/Test feed: success/);
    await page.goto(`${URL_}/admin/#categories`); await page.waitForSelector("form[data-submit=category]"); await page.fill("[name=name]", "Books"); await page.fill("[name=slug]", "books"); await page.click("text=Save category"); await page.waitForSelector("td:text('books')");
    await page.goto(`${URL_}/admin/#settings`); await page.waitForSelector("form[data-submit=seo]"); await page.fill("[name=home_title]", "New title"); await page.click("text=Save seo settings"); await toastText(/SEO settings saved/);
    await page.goto(`${URL_}/admin/#telegram`); await page.waitForSelector("[data-do=test]"); await page.click("[data-do=test]"); await toastText(/can post: yes/);
    await page.click("text=Save >> nth=0"); await toastText(/Telegram settings saved/);
    await page.goto(`${URL_}/admin/#new`); await page.waitForSelector("form[data-submit=create]");
    fake.pages["learn.example.test/manual"] = { body: "<body>Manual offer page</body>" };
    await page.fill("[name=title]", "Manual cloud storage offer"); await page.fill("[name=official_url]", "https://learn.example.test/manual"); await page.fill("[name=source_facts]", "A cloud storage plan is offered free to new users of the provider. ".repeat(8)); await page.click("text=Create offer");
    await toastText(/Article written/).catch(() => {}); await page.waitForSelector("#art");
    await page.click("[data-do=confirm]"); await page.waitForSelector("text=Link: ✅ verified"); await page.waitForTimeout(500);
    await page.waitForSelector("[data-do=generate]"); await page.selectOption("#style", "story"); await page.click("[data-do=generate]"); await toastText(/Article written/);
    await page.waitForSelector("text=style: Storytelling");
    await page.click("[data-do=lang][data-id=hi]"); await page.waitForSelector("text=Article (Hindi)");
    await page.fill("#when", "2099-01-01T10:00"); await page.click("[data-do=schedule]"); await toastText(/Scheduled/);
    await page.goto(`${URL_}/admin/#profile`); await page.waitForSelector("form[data-submit=name]"); await page.fill("[name=display_name]", "Owner"); await page.click("text=Save name"); await toastText(/Name saved/);
  });

  await step("scheduled publishing, expiry, disabled claim button and reactivation", async () => {
    const sid = one("select id from deals where status='scheduled'");
    sql(`update deals set publish_at=now()-interval '1 minute' where id='${sid}'`);
    sql(`update deals set expires_at=now()+interval '2 seconds' where id='${id}'`);
    await page.waitForTimeout(2500);
    const r = await fn("automation", {}, cron); assert.equal(r.status, 200); assert.deepEqual(r.data.failed, [], JSON.stringify(r.data));
    assert.equal(r.data.maintenance.published, 1); assert.equal(r.data.maintenance.expired, 1);
    assert.equal(one(`select status from deals where id='${sid}'`), "published");
    await page.goto(`${URL_}/deal/${slug}/`); await ready();
    assert.ok(await page.isDisabled("button.claim")); assert.match(await page.textContent("[data-badge]"), /Expired/);
    assert.throws(() => sql(`select admin_review('${id}','approve')`, "authenticated", uid), /expired/);
    sql(`update deals set last_verified_at=now()-interval '3 days' where id='${id}'`);
    assert.throws(() => sql(`select admin_reactivate('${id}')`, "authenticated", uid), /recheck/);
    await page.goto(`${URL_}/admin/#edit/${id}`); await page.waitForSelector("[data-do=reactivate]");
    await page.click("[data-do=verify]"); await toastText(/verified|confirm/);
    if (one(`select last_verified_at > now()-interval '1 hour' from deals where id='${id}'`) !== "t") { await page.waitForSelector("[data-do=confirm]"); await page.click("[data-do=confirm]"); await page.waitForTimeout(800); }
    await page.waitForSelector("#newexp"); await page.fill("#newexp", "2099-01-01T10:00"); await page.click("[data-do=reactivate]"); await toastText(/Reactivated/);
    assert.equal(one(`select status from deals where id='${id}'`), "published");
  });

  await step("no browser script errors", async () => assert.deepEqual(errors, []));
  await browser.close();
  console.log(`\n${passed} end-to-end checks passed. Screenshots: ${shots}`);
} finally { server.close(); }
