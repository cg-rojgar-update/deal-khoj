import test from "node:test";
import assert from "node:assert/strict";
import { parseFeed, parseJson, parsePage, canonicalUrl, similarity, slugify, hostAllowed, parseDate } from "../supabase/functions/_shared/text.ts";
import { robotsAllows, assertPublicUrl, sourceSecretHeaders } from "../supabase/functions/_shared/net.ts";
import { factCheck, countWords, structureProblem, normalise } from "../supabase/functions/_shared/article.ts";
import { buildMessage } from "../supabase/functions/_shared/telegram.ts";
import { redact } from "../supabase/functions/_shared/core.ts";
import { fakeArticle } from "./mock-supabase.mjs";

test("feeds, pages and JSON are parsed without inventing values", () => {
  const rss = parseFeed(`<rss><channel><item><title><![CDATA[Free course &amp; more]]></title><link>https://a.example/x</link><description>&lt;p&gt;Hello&lt;/p&gt;</description></item></channel></rss>`, "https://a.example/feed");
  assert.deepEqual([rss[0].title, rss[0].url, rss[0].summary], ["Free course & more", "https://a.example/x", "Hello"]);
  assert.equal(parseFeed(`<feed><entry><title>Atom offer</title><link rel="alternate" href="/y"/></entry></feed>`, "https://a.example/").at(0).url, "https://a.example/y");
  const p = parsePage(`<title>T</title><body>Sale</body>`, "https://a.example/");
  assert.equal(p.expires, undefined); assert.equal(p.price, undefined);
  const q = parsePage(`<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"499","priceCurrency":"INR","priceValidUntil":"2030-01-31"}}</script>`, "https://a.example/");
  assert.equal(q.price, 499); assert.equal(q.expires, "2030-01-31T18:29:59.000Z");
  assert.equal(parseJson(`{"d":{"list":[{"name":"Big offer","link":"https://a.example/z"}]}}`, { items_path: "d.list", fields: { title: "name", url: "link" } })[0].price, undefined);
  assert.equal(parseDate("next Friday"), undefined);
});
test("duplicate helpers and official domains", () => {
  assert.equal(canonicalUrl("https://www.a.example/x/?utm_source=t&b=2&a=1#z"), "https://a.example/x?a=1&b=2");
  assert.ok(similarity("Free Python course for students", "free python course for students!") > 0.9);
  assert.match(slugify("मुफ़्त कोर्स", "abcdef12"), /^offer-abcdef$/);
  assert.ok(hostAllowed("https://learn.a.example/x", ["a.example"])); assert.ok(!hostAllowed("https://evil-a.example/x", ["a.example"]));
});
test("outbound safety", async () => {
  assert.ok(!robotsAllows("User-agent: *\nDisallow: /private/", "/private/x"));
  assert.ok(robotsAllows("User-agent: *\nDisallow: /\nAllow: /feed", "/feed"));
  for (const u of ["http://a.example", "https://127.0.0.1/", "https://localhost/", "https://[::1]/", "https://2130706433/", "https://u:p@a.example/"]) await assert.rejects(assertPublicUrl(u), undefined, u);
  assert.throws(() => sourceSecretHeaders({ auth_secret_name: "TELEGRAM_BOT_TOKEN" }), /SOURCE_/);
  assert.equal(redact("https://api.telegram.org/bot123:abc-DEF/send"), "https://api.telegram.org/bot[redacted]/send");
});
test("article rules and fact check", () => {
  const a = normalise(fakeArticle()); assert.equal(structureProblem(a), ""); assert.ok(countWords(a) >= 500 && countWords(a) <= 700);
  assert.match(structureProblem(normalise(fakeArticle(true))), /words/);
  const deal = { title: "Sale", source_facts: "Price Rs 499. ".repeat(40), price: 499, expires_at: null };
  assert.deepEqual(factCheck(a, deal), []);
  const bad = factCheck({ ...a, intro: "Now ₹199 with 80% off, code SAVE80, free certificate" }, deal);
  for (const re of [/199/, /80%/, /SAVE80/, /certificate/]) assert.ok(bad.some((f) => re.test(f)), String(re));
});
test("telegram message is escaped, links to the exact article and states unknown validity", () => {
  process.env.SITE_URL = "https://dealkhoj.test/";
  const m = buildMessage({ title: "A <b> & offer", slug: "a-offer", summary: "x", offer_type: "free", currency: "INR", price: 0 }, { icon: "🎓", name: "Courses", hashtag: "#FreeCourse" }, "#DealKhoj");
  assert.match(m, /A &lt;b&gt; &amp; offer/); assert.match(m, /https:\/\/dealkhoj\.test\/deal\/a-offer\/\?utm_source=telegram/); assert.match(m, /Validity: not confirmed/); assert.match(m, /#FreeCourse #DealKhoj/);
});
