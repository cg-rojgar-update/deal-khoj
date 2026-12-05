import { api, configured, loadAll } from "./api.js";
import { T } from "./i18n.js";
import { card, dealPage, dealPath, esc, hero, homeSections, isExpired, layout, pick } from "./render.js";

const C = window.DK_CONFIG, base = C.basePath, root = document.getElementById("app");
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
let page = root.dataset.page, slug = root.dataset.slug;
const path = location.pathname.slice(base.length);
const fallback = page === "404" ? path.match(/^(hi\/)?deal\/([a-z0-9-]+)\/?$/) : null;
if (fallback) { page = "deal"; slug = fallback[2]; }
const fixed = root.dataset.lang === "hi" || fallback?.[1] ? "hi" : page === "deal" || page === "home" ? "en" : null;
const lang = fixed ?? (store.get("dk-lang") === "hi" ? "hi" : "en");
const t = T[lang];
document.documentElement.lang = lang;

let visitor = store.get("dk-visitor");
if (!visitor) { visitor = crypto.randomUUID(); store.set("dk-visitor", visitor); }
const params = new URLSearchParams(location.search);
const ref = () => { const u = params.get("utm_source"); if (u === "telegram" || u === "whatsapp") return u; const r = document.referrer; if (!r) return "direct"; if (/\/\/(t\.me|[^/]*telegram)/.test(r)) return "telegram"; if (/google\.|bing\.|duckduckgo/.test(r)) return "search"; return r.startsWith(location.origin) ? "direct" : "other"; };
const track = (event, deal = null) => configured && api("rpc/track_event", { method: "POST", body: { p_event: event, p_visitor: visitor, p_deal: deal, p_path: location.pathname, p_referrer: ref() } }).catch(() => {});

function paint(body, settings, nav) { root.innerHTML = layout(body, base, lang, settings, nav); }

function listing({ deals, categories }) {
  const f = { q: params.get("q") ?? "", category: params.get("category") ?? "", type: params.get("type") ?? "", sort: params.get("sort") ?? "", group: params.get("group") ?? "" };
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
  const body = `<h1>${t.all}</h1><form id="filters" class="filters" role="search"><label>${t.searchBtn}<input name="q" type="search" value="${esc(f.q)}" placeholder="${t.search}"></label>
<label>${t.category}<select name="category">${opt("", t.allCats, f.category)}${categories.map((c) => opt(c.slug, (lang === "hi" && c.name_hi) || c.name, f.category)).join("")}</select></label>
<label>${t.type}<select name="type">${opt("", t.any, f.type)}${opt("free", t.freeOnly, f.type)}${opt("discount", t.discOnly, f.type)}</select></label>
<label>${t.sort}<select name="sort">${opt("", t.newest, f.sort)}${opt("ending", t.ending, f.sort)}${opt("popular", t.popular, f.sort)}</select></label></form>
<div id="results" class="grid" aria-live="polite"></div><button id="more" class="btn ghost" hidden>${t.loadMore}</button>`;
  return { body, run() {
    const form = document.getElementById("filters"), out = document.getElementById("results"), more = document.getElementById("more");
    let shown = 24;
    const draw = () => {
      const v = Object.fromEntries(new FormData(form)), words = v.q.toLowerCase().split(/\s+/).filter(Boolean);
      let list = deals.filter((d) => {
        const hay = [d.title, d.title_hi, d.summary, d.summary_hi, d.category_name, d.coupon_code].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w)) && (!v.category || d.category_slug === v.category) && (!v.type || d.offer_type === v.type) && (f.group !== "shopping" || v.category || ["shopping", "coupon"].includes(d.category_kind));
      });
      if (v.sort === "ending") list = list.filter((d) => d.expires_at && !isExpired(d)).sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at));
      if (v.sort === "popular") list = [...list].sort((a, b) => b.view_count - a.view_count);
      list = [...list].sort((a, b) => isExpired(a) - isExpired(b));
      out.innerHTML = list.slice(0, shown).map((d) => card(d, base, lang)).join("") || `<p class="empty">${deals.length ? t.noMatch : t.empty}</p>`;
      more.hidden = list.length <= shown;
      const q = new URLSearchParams(Object.entries(v).filter(([, x]) => x)); if (f.group && !v.category) q.set("group", f.group);
      history.replaceState(null, "", q.size ? `?${q}` : location.pathname);
    };
    form.addEventListener("input", () => { shown = 24; draw(); });
    form.addEventListener("submit", (e) => { e.preventDefault(); draw(); });
    more.onclick = () => { shown += 24; draw(); };
    draw();
  } };
}

async function main() {
  wire();
  if (page === "static") { ready(); return; }
  let data;
  try { data = await loadAll(); }
  catch {
    // Keep prerendered content readable if the database cannot be reached.
    if (!root.querySelector("main")) paint(`<p class="empty">${t.loadErr}</p>`, {}, "");
    ready(); return;
  }
  const { deals, categories, settings } = data;
  if (page === "home") paint(hero(base, lang, categories) + homeSections(deals, base, lang), settings, "");
  else if (page === "deals") { const l = listing(data); paint(l.body, settings, "all"); l.run(); }
  else if (page === "deal") {
    const d = deals.find((x) => x.slug === slug);
    if (!d) paint(`<h1>404</h1><p class="empty">${t.notFound}</p>`, settings, "");
    else {
      const related = deals.filter((x) => x.id !== d.id && !isExpired(x)).sort((a, b) => (b.category_slug === d.category_slug) - (a.category_slug === d.category_slug)).slice(0, 4);
      paint(dealPage(d, related, base, lang, { siteUrl: C.siteUrl, disclosure: settings.monetization?.affiliate_disclosure ?? "" }), settings, "");
      document.title = `${pick(d, "title", lang)} | DealKhoj`;
    }
  } else if (page === "404") paint(`<h1>404</h1><p class="empty">${t.notFound}</p>`, settings, "");
  ready();
}
function ready() {
  const deal = root.querySelector("[data-deal]");
  track("page_view", deal?.dataset.deal ?? null);
  document.body.dataset.ready = "1";
}

function wire() {
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("a,button"); if (!el) return;
    if (el.matches(".menu")) { const open = el.getAttribute("aria-expanded") !== "true"; el.setAttribute("aria-expanded", open); document.getElementById("nav").classList.toggle("open", open); }
    if (el.dataset.setlang) {
      e.preventDefault(); const to = el.dataset.setlang; store.set("dk-lang", to);
      if (page === "home") location.href = base + (to === "hi" ? "hi/" : "");
      else if (page === "deal") { const has = el.closest(".prose") || document.querySelector(".langlink"); if (has) location.href = `${base}${to === "hi" ? "hi/" : ""}deal/${slug}/`; else location.href = base + (to === "hi" ? "hi/" : ""); }
      else location.reload();
    }
    if (el.matches("[data-offer]")) track("offer_click", el.closest("[data-id]")?.dataset.id);
    if (el.matches("[data-claim]")) {
      const exp = el.closest("[data-deal]").dataset.expires;
      if (exp && new Date(exp) <= new Date()) { e.preventDefault(); el.removeAttribute("href"); el.textContent = el.dataset.fallback; el.setAttribute("aria-disabled", "true"); return; }
      track("claim_click", el.closest("[data-deal]").dataset.deal);
    }
    if (el.dataset.copy) { try { await navigator.clipboard.writeText(el.dataset.copy); el.textContent = el.dataset.done; } catch { prompt("URL", el.dataset.copy); } }
  });
  document.addEventListener("submit", async (e) => {
    if (e.target.id !== "newsletter") return;
    e.preventDefault();
    const input = e.target.querySelector("input"), msg = document.getElementById("nl-msg");
    if (!input.checkValidity() || !input.value) { msg.textContent = msg.dataset.bad; return; }
    try { await api("rpc/subscribe", { method: "POST", body: { p_email: input.value, p_language: lang } }); msg.textContent = msg.dataset.ok; input.value = ""; }
    catch { msg.textContent = msg.dataset.bad; }
  });
}
main();
