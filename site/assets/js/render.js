// Shared by the static site build (Node) and the browser, so both render identical pages.
import { T } from "./i18n.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const safeUrl = (u) => /^https:\/\//i.test(u ?? "") ? u : "";
export const isExpired = (d, now = Date.now()) => d.is_expired === true || d.status === "expired" || (!!d.expires_at && new Date(d.expires_at).getTime() <= now);
export const fmtDate = (v, lang) => v ? new Date(v).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "";
export const money = (n, cur = "INR") => n == null ? "" : `${cur === "INR" ? "₹" : cur + " "}${Number(n).toLocaleString("en-IN")}`;
export const pick = (d, field, lang) => (lang === "hi" && d[`${field}_hi`]) || d[field];
export const dealPath = (d, lang) => `${lang === "hi" && d.article_hi ? "hi/" : ""}deal/${d.slug}/`;
const catName = (d, lang) => (lang === "hi" && d.category_name_hi) || d.category_name;

export function card(d, base, lang) {
  const t = T[lang], gone = isExpired(d), href = base + dealPath(d, lang), img = safeUrl(d.image_url);
  return `<article class="card${gone ? " is-expired" : ""}" data-id="${esc(d.id)}" data-expires="${esc(d.expires_at)}">
<a class="thumb" href="${esc(href)}" data-offer tabindex="-1" aria-hidden="true"><span class="ph">${esc(d.category_icon)}</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</a>
<div class="body"><div class="meta"><span class="badge ${gone ? "gone" : d.offer_type === "free" ? "free" : "off"}">${esc(gone ? t.expired : d.offer_type === "free" ? t.freeBadge : d.discount_label || t.dealBadge)}</span><span class="cat">${esc(catName(d, lang))}</span></div>
<h3><a href="${esc(href)}" data-offer>${esc(pick(d, "title", lang))}</a></h3><p>${esc(pick(d, "summary", lang))}</p>
<div class="foot"><span class="exp">${d.expires_at ? `${t.till}: ${fmtDate(d.expires_at, lang)}` : t.noDate}</span><a class="btn small" href="${esc(href)}" data-offer>${t.view}</a></div></div></article>`;
}

export function dealPage(d, related, base, lang, opts) {
  const t = T[lang], gone = isExpired(d), a = (lang === "hi" ? d.article_hi : d.article) || d.article;
  const url = opts.siteUrl + dealPath(d, lang), title = pick(d, "title", lang), img = safeUrl(d.image_url);
  const claim = safeUrl(d.affiliate_url) || safeUrl(d.official_url);
  const rel = ["noopener", d.affiliate_url || d.is_sponsored ? "sponsored nofollow" : "nofollow"].join(" ");
  const button = gone ? `<button class="btn claim" disabled>${t.claimOff}</button>` : `<a class="btn claim" data-claim data-fallback="${t.claimOff}" href="${esc(claim)}" target="_blank" rel="${rel}">${t.claim} ↗</a>`;
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : "";
  const p = (x) => `<p>${esc(x)}</p>`;
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="${base}${lang === "hi" ? "hi/" : ""}">${t.home}</a> › <a href="${base}deals/?category=${esc(d.category_slug)}">${esc(catName(d, lang))}</a> › <span>${esc(title)}</span></nav>
<div class="deal" data-deal="${esc(d.id)}" data-expires="${esc(d.expires_at)}">
<article class="prose"><div class="meta"><span class="badge ${gone ? "gone" : d.offer_type === "free" ? "free" : "off"}" data-badge>${esc(gone ? t.expired : d.offer_type === "free" ? t.freeBadge : d.discount_label || t.dealBadge)}</span><span class="cat">${esc(catName(d, lang))}</span>${d.is_sponsored ? `<span class="badge off">${t.sponsored}</span>` : ""}</div>
<h1>${esc(title)}</h1>
${d.article_hi ? `<p class="langlink"><a href="${base}${lang === "hi" ? "" : "hi/"}deal/${esc(d.slug)}/" data-setlang="${lang === "hi" ? "en" : "hi"}">${lang === "hi" ? "Read in English" : "हिंदी में पढ़ें"}</a></p>` : ""}
${img ? `<img class="hero-img" src="${esc(img)}" alt="${esc(title)}" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
${d.affiliate_url && !gone ? `<p class="note">${t.affiliate}: ${esc(opts.disclosure)}</p>` : ""}
<p class="lead">${esc(a.intro)}</p>
${a.sections.map((s) => `<section><h2>${esc(s.heading)}</h2>${(s.paragraphs ?? []).map(p).join("")}${s.bullets?.length ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}</section>`).join("")}
<section><h2>${t.steps}</h2><ol>${a.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></section>
<section><h2>${t.eligibility}</h2>${p(d.eligibility || t.unverified)}<h2>${t.terms}</h2>${p(d.terms || t.unverified)}</section>
<section class="faq"><h2>${t.faq}</h2>${a.faqs.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</section>
<section><h2>${t.verdict}</h2>${p(a.verdict)}</section>
<p><strong>${t.official}:</strong> <a href="${esc(safeUrl(d.official_url))}" target="_blank" rel="noopener nofollow">${esc(d.official_url)}</a></p>
<p class="note">${t.aiNote}</p></article>
<aside><div class="box"><h2>${t.details}</h2><dl>${row(t.price, d.price != null ? money(d.price, d.currency) : "")}${row(t.was, d.original_price != null ? money(d.original_price, d.currency) : "")}${row(t.discount, d.discount_label)}${row(t.code, d.coupon_code)}${row(t.till, d.expires_at ? fmtDate(d.expires_at, lang) : t.noDate)}${row(t.verified, fmtDate(d.last_verified_at, lang))}</dl>${button}
<h3>${t.share}</h3><div class="share"><a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(title + " " + url + "?utm_source=whatsapp")}" target="_blank" rel="noopener">WhatsApp</a>
<a class="btn ghost" href="https://t.me/share/url?url=${encodeURIComponent(url + "?utm_source=telegram")}&text=${encodeURIComponent(title)}" target="_blank" rel="noopener">Telegram</a>
<button class="btn ghost" data-copy="${esc(url)}" data-done="${t.copied}">${t.copy}</button></div></div></aside></div>
<section class="related"><h2>${t.related}</h2><div class="grid">${related.map((r) => card(r, base, lang)).join("") || `<p class="empty">${t.empty}</p>`}</div></section>`;
}

export function layout(body, base, lang, s = {}, page = "") {
  const t = T[lang], site = s.site ?? {}, tg = safeUrl(site.telegram_url) || "https://t.me/deal_khoj";
  const nav = [["", t.home, lang === "hi" ? "hi/" : ""], ["all", t.all, "deals/"], ["courses", t.courses, "deals/?category=free-courses"], ["ai", t.ai, "deals/?category=ai-tools"], ["subs", t.subs, "deals/?category=free-subscriptions"], ["shop", t.shop, "deals/?group=shopping"]];
  return `<a class="skip" href="#main">Skip to content</a><header class="top"><div class="wrap bar"><a class="logo" href="${base}${lang === "hi" ? "hi/" : ""}"><img src="${base}assets/img/logo.svg" alt="DealKhoj" width="156" height="36"></a>
<button class="menu" aria-expanded="false" aria-controls="nav">☰<span class="sr">Menu</span></button>
<nav id="nav">${nav.map(([k, label, href]) => `<a href="${base}${href}"${k && k === page ? ' aria-current="page"' : ""}>${label}</a>`).join("")}<button class="lang" data-setlang="${lang === "hi" ? "en" : "hi"}">${lang === "hi" ? "English" : "हिंदी"}</button></nav></div></header>
<main id="main" class="wrap">${body}</main>
<section class="join"><div class="wrap two"><div><h2>${t.tg}</h2><p>${t.tgNote}</p><a class="btn" href="${esc(tg)}" target="_blank" rel="noopener">${t.join}</a></div>
<form id="newsletter" novalidate><h2>${t.newsletter}</h2><p>${t.newsletterNote}</p><div class="row"><label class="sr" for="email">Email</label><input id="email" type="email" required placeholder="you@example.com" autocomplete="email"><button class="btn">${t.subscribe}</button></div><p role="status" id="nl-msg" data-ok="${t.thanks}" data-bad="${t.badEmail}"></p></form></div></section>
<footer><div class="wrap"><p><strong>DealKhoj</strong> · ${esc((lang === "hi" && site.tagline_hi) || site.tagline || "")}</p><p><a href="${base}about/">${t.about}</a> · <a href="${base}privacy/">${t.privacy}</a> · <a href="${base}disclosure/">${t.disclosure}</a> · <a href="${esc(tg)}">Telegram</a>${site.contact_email ? ` · <a href="mailto:${esc(site.contact_email)}">${esc(site.contact_email)}</a>` : ""}</p><p class="small">${esc(s.monetization?.affiliate_disclosure ?? "")}</p></div></footer>`;
}

export function homeSections(deals, base, lang, now = Date.now()) {
  const t = T[lang], live = deals.filter((d) => !isExpired(d, now));
  const by = (f) => [...live].sort(f);
  const newest = by((a, b) => new Date(b.published_at) - new Date(a.published_at));
  const score = (d) => Number(d.view_count) + 3 * Number(d.claim_count);
  const cat = (...c) => newest.filter((d) => c.includes(d.category_slug));
  const sections = [
    [t.trending, by((a, b) => score(b) - score(a)).filter((d) => score(d) > 0), "deals/?sort=popular"],
    [t.today, [...newest.filter((d) => d.is_featured), ...newest.filter((d) => !d.is_featured && now - new Date(d.published_at) < 86400e3)], "deals/"],
    [t.free, newest.filter((d) => d.offer_type === "free"), "deals/?type=free"],
    [t.courses, cat("free-courses", "free-certificates"), "deals/?category=free-courses"],
    [t.ai, cat("ai-tools"), "deals/?category=ai-tools"],
    [t.subs, cat("free-subscriptions"), "deals/?category=free-subscriptions"],
    [t.shop, newest.filter((d) => d.category_kind === "shopping" || d.category_kind === "coupon"), "deals/?group=shopping"],
    [t.expiring, by((a, b) => new Date(a.expires_at) - new Date(b.expires_at)).filter((d) => d.expires_at && new Date(d.expires_at) - now < 7 * 86400e3), "deals/?sort=ending"],
    [t.recent, newest, "deals/"],
  ];
  const html = sections.filter(([, list]) => list.length).map(([h, list, href]) => `<section class="block"><div class="head"><h2>${h}</h2><a href="${base}${href}">${t.more} →</a></div><div class="grid">${list.slice(0, 4).map((d) => card(d, base, lang)).join("")}</div></section>`).join("");
  return html || `<p class="empty">${t.empty}</p>`;
}

export function hero(base, lang, categories) {
  const t = T[lang];
  return `<section class="hero"><h1>${t.heroTitle}</h1><form action="${base}deals/" class="search" role="search"><label class="sr" for="q">${t.searchBtn}</label><input id="q" name="q" type="search" placeholder="${t.search}"><button class="btn">${t.searchBtn}</button></form>
<div class="chips">${categories.map((c) => `<a href="${base}deals/?category=${esc(c.slug)}">${esc(c.icon)} ${esc((lang === "hi" && c.name_hi) || c.name)}</a>`).join("")}</div></section>`;
}
