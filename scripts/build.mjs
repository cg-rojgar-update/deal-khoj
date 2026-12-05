// Static site builder (no dependencies). Prerenders every published offer for SEO.
//   SUPABASE_URL, SUPABASE_ANON_KEY (public), SITE_URL, optional OUT_DIR
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { card, dealPage, dealPath, esc, hero, homeSections, isExpired, layout, pick, safeUrl } from "../site/assets/js/render.js";
import { T } from "../site/assets/js/i18n.js";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.env.OUT_DIR || join(root, "dist");
const { SUPABASE_URL = "", SUPABASE_ANON_KEY = "" } = process.env;
const siteUrl = (process.env.SITE_URL || "").replace(/\/*$/, "/");
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || siteUrl === "/") { console.error("Set SUPABASE_URL, SUPABASE_ANON_KEY and SITE_URL."); process.exit(1); }
if (SUPABASE_ANON_KEY.startsWith("sb_secret_") || /"role":"service_role"/.test(Buffer.from(SUPABASE_ANON_KEY.split(".")[1] ?? "", "base64").toString())) {
  console.error("Refusing to build: SUPABASE_ANON_KEY is a secret/service key. Use the publishable (anon) key."); process.exit(1);
}
const base = new URL(siteUrl).pathname;

async function get(path) {
  const headers = { apikey: SUPABASE_ANON_KEY };
  if (!SUPABASE_ANON_KEY.startsWith("sb_")) headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
}
// A failed fetch aborts the build, so a database outage never publishes an empty site.
const deals = [];
for (let offset = 0; ; offset += 500) {
  const page = await get(`public_deals?select=*&order=published_at.desc&limit=500&offset=${offset}`);
  deals.push(...page); if (page.length < 500) break;
}
const categories = await get("public_categories?select=*&order=sort_order.asc");
const settings = Object.fromEntries((await get("public_settings?select=key,value")).map((s) => [s.key, s.value]));
const seo = settings.seo ?? {}, money = settings.monetization ?? {};

const config = { supabaseUrl: SUPABASE_URL, supabaseKey: SUPABASE_ANON_KEY, siteUrl, basePath: base };
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const adsense = /^ca-pub-\d{10,20}$/.test(money.adsense_client ?? "") ? money.adsense_client : "";

function html({ title, description, path, lang = "en", page, slug, body, image, ld = [], alternates, noindex, type = "website" }) {
  const url = siteUrl + path;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`}
${alternates ? alternates.map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${esc(siteUrl + p)}">`).join("") : ""}
<meta property="og:type" content="${type}"><meta property="og:site_name" content="DealKhoj"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(safeUrl(image) || siteUrl + "assets/img/og.png")}"><meta name="twitter:card" content="summary_large_image">
${seo.google_verification ? `<meta name="google-site-verification" content="${esc(seo.google_verification)}">` : ""}
<link rel="icon" href="${base}assets/img/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="${base}assets/css/styles.css"><link rel="alternate" type="application/rss+xml" title="DealKhoj" href="${base}feed.xml">
${ld.map((o) => `<script type="application/ld+json">${json(o)}</script>`).join("")}
${adsense ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsense}" crossorigin="anonymous"></script>` : ""}
</head><body><div id="app" data-page="${page}"${slug ? ` data-slug="${esc(slug)}"` : ""} data-lang="${lang === "hi" ? "hi" : ""}">${body}</div>
<script src="${base}config.js"></script><script type="module" src="${base}assets/js/app.js"></script></body></html>`;
}
async function emit(path, content) { const f = join(out, path); await mkdir(dirname(f), { recursive: true }); await writeFile(f, content); }

await rm(out, { recursive: true, force: true });
await cp(join(root, "site/assets"), join(out, "assets"), { recursive: true });
await cp(join(root, "site/admin"), join(out, "admin"), { recursive: true });
await emit("config.js", `window.DK_CONFIG=${json(config)};\n`);
await emit(".nojekyll", "");

for (const lang of ["en", "hi"]) {
  const path = lang === "hi" ? "hi/" : "";
  await emit(`${path}index.html`, html({ title: lang === "hi" ? "DealKhoj - मुफ़्त कोर्स, AI टूल्स और डील्स" : seo.home_title || "DealKhoj", description: lang === "hi" ? settings.site?.tagline_hi || "" : seo.home_description || "", path, lang, page: "home",
    alternates: [["en", ""], ["hi", "hi/"]], body: layout(hero(base, lang, categories) + homeSections(deals, base, lang), base, lang, settings) }));
}
await emit("deals/index.html", html({ title: "All offers | DealKhoj", description: "Browse and search reviewed offers, free courses, AI tools, coupons and shopping deals.", path: "deals/", page: "deals",
  body: layout(`<h1>${T.en.all}</h1><div class="grid">${deals.filter((d) => !isExpired(d)).slice(0, 48).map((d) => card(d, base, "en")).join("") || `<p class="empty">${T.en.empty}</p>`}</div>`, base, "en", settings, "all") }));

for (const d of deals) {
  const related = deals.filter((x) => x.id !== d.id && !isExpired(x)).sort((a, b) => (b.category_slug === d.category_slug) - (a.category_slug === d.category_slug)).slice(0, 4);
  for (const lang of d.article_hi ? ["en", "hi"] : ["en"]) {
    const a = lang === "hi" ? d.article_hi : d.article, path = dealPath(d, lang), title = pick(d, "title", lang);
    const description = a.meta_description || pick(d, "summary", lang);
    const ld = [
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [[T[lang].home, siteUrl + (lang === "hi" ? "hi/" : "")], [d.category_name, `${siteUrl}deals/?category=${d.category_slug}`], [title, siteUrl + path]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) },
      { "@context": "https://schema.org", "@type": "Article", headline: title.slice(0, 110), description, inLanguage: lang, datePublished: d.published_at, dateModified: d.updated_at, mainEntityOfPage: siteUrl + path, image: safeUrl(d.image_url) || siteUrl + "assets/img/og.png", author: { "@type": "Organization", name: "DealKhoj" }, publisher: { "@type": "Organization", name: "DealKhoj", logo: { "@type": "ImageObject", url: siteUrl + "assets/img/og.png" } } },
    ];
    await emit(`${path}index.html`, html({ title: `${title} | DealKhoj`, description, path, lang, page: "deal", slug: d.slug, image: d.image_url, ld, type: "article",
      alternates: d.article_hi ? [["en", `deal/${d.slug}/`], ["hi", `hi/deal/${d.slug}/`]] : null,
      body: layout(dealPage(d, related, base, lang, { siteUrl, disclosure: money.affiliate_disclosure ?? "" }), base, lang, settings) }));
  }
}

const pages = {
  about: ["About DealKhoj", `<p>DealKhoj collects offers, free courses, tools and shopping deals from sources we configure. Articles are drafted with AI from source information and are published only after an administrator reviews them.</p><p>Offers change quickly. Always confirm price, eligibility and validity on the official page before acting.</p>`],
  privacy: ["Privacy policy", `<p>We count page views and clicks using a random identifier stored in your browser. We do not ask visitors to create an account.</p><p>If you subscribe to the newsletter we store your email address and language until you ask us to delete it.</p><p>External sites you open have their own privacy policies.${adsense ? " This site uses Google AdSense; Google may use cookies to serve and measure ads." : ""}</p>${settings.site?.contact_email ? `<p>Contact: ${esc(settings.site.contact_email)}</p>` : ""}`],
  disclosure: ["Affiliate and sponsorship disclosure", `<p>${esc(money.affiliate_disclosure)}</p><p>Sponsored offers are labelled “Sponsored”. Payment does not remove the need for review.</p><p>Trademarks belong to their owners. DealKhoj is not affiliated with listed brands unless stated.</p>`],
};
for (const [path, [title, text]] of Object.entries(pages)) await emit(`${path}/index.html`, html({ title: `${title} | DealKhoj`, description: title, path: `${path}/`, page: "static", body: layout(`<article class="prose"><h1>${title}</h1>${text}</article>`, base, "en", settings) }));
await emit("404.html", html({ title: "DealKhoj", description: "DealKhoj", path: "404.html", page: "404", noindex: true, body: "" }));

const urls = [["", null], ["hi/", null], ["deals/", null], ["about/", null], ["privacy/", null], ["disclosure/", null],
  ...deals.filter((d) => !isExpired(d)).flatMap((d) => [[`deal/${d.slug}/`, d.updated_at], ...(d.article_hi ? [[`hi/deal/${d.slug}/`, d.updated_at]] : [])])];
await emit("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, m]) => `<url><loc>${esc(siteUrl + p)}</loc>${m ? `<lastmod>${new Date(m).toISOString()}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`);
await emit("robots.txt", `User-agent: *\nAllow: /\nDisallow: ${base}admin/\n\nSitemap: ${siteUrl}sitemap.xml\n`);
await emit("feed.xml", `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>DealKhoj</title><link>${esc(siteUrl)}</link><description>${esc(seo.home_description)}</description>${deals.filter((d) => !isExpired(d)).slice(0, 30).map((d) => `<item><title>${esc(d.title)}</title><link>${esc(siteUrl + dealPath(d, "en"))}</link><guid>${esc(siteUrl + dealPath(d, "en"))}</guid><description>${esc(d.summary)}</description><pubDate>${new Date(d.published_at).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`);
if (adsense) await emit("ads.txt", `google.com, ${adsense.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n`);
console.log(`Built ${deals.length} offers into ${out}`);
