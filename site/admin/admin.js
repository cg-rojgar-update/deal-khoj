import { dealPage, esc, fmtDate } from "../assets/js/render.js";

const C = window.DK_CONFIG, root = document.getElementById("root");
const STYLES = { news: "News", explainer: "Detailed explainer", review: "Review", guide: "Step-by-step guide", student: "Student friendly", comparison: "Comparison", story: "Storytelling" };
let session = null;
try { session = JSON.parse(sessionStorage.getItem("dk-admin")); } catch { /* not stored */ }
const save = (s) => { session = s; try { s ? sessionStorage.setItem("dk-admin", JSON.stringify(s)) : sessionStorage.removeItem("dk-admin"); } catch { /* memory only */ } };

function toast(msg, error = false) { const d = document.createElement("div"); d.textContent = msg; if (error) d.className = "err"; document.getElementById("toast").append(d); setTimeout(() => d.remove(), error ? 9000 : 4500); }
async function call(path, { method = "GET", body, headers = {}, auth = true } = {}) {
  if (auth && session && Date.now() > session.expires - 60000) await refresh();
  const r = await fetch(C.supabaseUrl + path, { method, headers: { apikey: C.supabaseKey, "Content-Type": "application/json", ...(auth && session ? { Authorization: `Bearer ${session.token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) { if (r.status === 401 && auth) { save(null); route(); } throw new Error(data?.message || data?.error_description || data?.msg || data?.error || `HTTP ${r.status}`); }
  return data;
}
const remember = (d) => save({ token: d.access_token, refresh: d.refresh_token, expires: Date.now() + d.expires_in * 1000, user: d.user });
async function refresh() { try { remember(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh }, auth: false })); } catch { save(null); } }
const db = {
  get: (q) => call(`/rest/v1/${q}`),
  add: (t, row) => call(`/rest/v1/${t}`, { method: "POST", body: row, headers: { Prefer: "return=representation" } }).then((r) => r[0]),
  set: async (t, id, patch) => { const r = await call(`/rest/v1/${t}?id=eq.${id}`, { method: "PATCH", body: patch, headers: { Prefer: "return=representation" } }); if (!r.length) throw new Error("nothing was updated"); return r[0]; },
  del: (t, id) => call(`/rest/v1/${t}?id=eq.${id}`, { method: "DELETE" }),
  rpc: (f, a = {}) => call(`/rest/v1/rpc/${f}`, { method: "POST", body: a }),
};
const fn = (name, body = {}) => call(`/functions/v1/${name}`, { method: "POST", body });

const when = (v) => v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—";
const toLocal = (v) => v ? new Date(new Date(v).getTime() + 19800000).toISOString().slice(0, 16) : "";
const fromLocal = (v) => v ? new Date(v + ":00+05:30").toISOString() : null;
const pill = (s) => `<span class="pill ${esc(s)}">${esc(s)}</span>`;
const table = (heads, rows) => rows.length ? `<div class="table"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : `<p class="empty">Nothing here yet.</p>`;
const field = (name, label, value = "", extra = "", cls = "") => `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
const area = (name, label, value = "", cls = "") => `<label class="full">${label}<textarea name="${name}" class="${cls}">${esc(value)}</textarea></label>`;
const select = (name, label, options, value) => `<label>${label}<select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value ?? "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
const check = (name, label, on) => `<label><input type="checkbox" name="${name}"${on ? " checked" : ""}>${label}</label>`;
const values = (form) => Object.fromEntries([...form.elements].filter((e) => e.name).map((e) => [e.name, e.type === "checkbox" ? e.checked : e.value.trim()]));
const nul = (v) => v === "" ? null : v;

// Delegated actions: every button declares data-do, every form data-submit.
let actions = {}, forms = {}, view;
async function run(el, f) {
  if (el?.disabled) return; if (el) el.disabled = true;
  try { await f(); } catch (e) { toast(e.message, true); } finally { if (el) el.disabled = false; }
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-do]"); if (!b) return; e.preventDefault(); if (b.dataset.confirm && !confirm(b.dataset.confirm)) return; run(b, () => actions[b.dataset.do](b.dataset.id, b)); });
document.addEventListener("submit", (e) => { e.preventDefault(); const f = e.target; run(f.querySelector("[type=submit]"), () => forms[f.dataset.submit](values(f), f)); });
const btn = (act, label, id = "", cls = "small", ask = "") => `<button type="button" class="btn ${cls}" data-do="${act}" data-id="${esc(id)}"${ask ? ` data-confirm="${esc(ask)}"` : ""}>${label}</button>`;

// ---------- views ----------
const views = {
  async dashboard() {
    const s = await db.rpc("admin_dashboard");
    const stat = (l, v) => `<div class="stat"><b>${v ?? 0}</b><span>${l}</span></div>`;
    const kv = (o) => table(["Status", "Count"], Object.entries(o).map(([k, v]) => [pill(k), v]));
    return `<h1>Dashboard</h1><div class="stats">${[["Total offers", s.total], ["Published", s.published], ["Pending approval", s.pending], ["Drafts", s.draft], ["Scheduled", s.scheduled], ["Expired", s.expired], ["Total visitors", s.visitors], ["Page views", s.page_views], ["Offer clicks", s.offer_clicks], ["Claim clicks", s.claim_clicks], ["Telegram referrals", s.telegram_referrals], ["Failed Telegram", s.telegram.failed ?? 0], ["Unclear Telegram", s.telegram.unknown ?? 0], ["Subscribers", s.subscribers]].map(([l, v]) => stat(l, v)).join("")}</div>
<div class="cols" style="margin-top:18px"><div class="panel"><h2>Scanner (7 days)</h2><p>${s.scans_7d.runs} runs · ${s.scans_7d.created} offers created · ${s.scans_7d.failed} failed</p><a href="#scanner">Open scanner</a></div>
<div class="panel"><h2>Telegram publishing</h2>${kv(s.telegram)}</div><div class="panel"><h2>AI article generation</h2>${kv(s.ai)}</div>
<div class="panel"><h2>Popular categories (30 days)</h2>${table(["Category", "Events"], s.top_categories.map((x) => [esc(x.name), x.views]))}</div>
<div class="panel"><h2>Trending offers (7 days)</h2>${table(["Offer", "Events"], s.trending.map((x) => [esc(x.title), x.events]))}</div></div>`;
  },

  async offers(arg) {
    const status = arg || "pending", cats = await db.get("deal_categories?select=id,name");
    const rows = await db.get(`deals?select=id,title,status,category_id,word_count,url_verified,expires_at,updated_at,review_flags,claim_count,view_count&${status === "all" ? "" : `status=eq.${status}&`}order=updated_at.desc&limit=200`);
    return `<h1>Offers</h1><div class="actions">${["pending", "draft", "scheduled", "published", "expired", "rejected", "all"].map((s) => `<a class="btn small ${s === status ? "" : "ghost"}" href="#offers/${s}">${s}</a>`).join("")}<a class="btn small" href="#new">+ New offer</a></div>
${table(["Offer", "Category", "Status", "Words", "Link", "Expiry", "Views / claims", ""], rows.map((d) => [`<a href="#edit/${d.id}">${esc(d.title)}</a>${d.review_flags.length ? `<br>⚠️ ${d.review_flags.length} flag(s)` : ""}`, esc(cats.find((c) => c.id === d.category_id)?.name), pill(d.status), d.word_count, d.url_verified ? "✅" : "❌", d.expires_at ? when(d.expires_at) : "unconfirmed", `${d.view_count} / ${d.claim_count}`, `<a class="btn small" href="#edit/${d.id}">Review</a>`]))}`;
  },

  async new() {
    const cats = await db.get("deal_categories?select=id,name&order=sort_order.asc");
    forms.create = async (v) => {
      const slug = (v.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "offer") + "-" + crypto.randomUUID().slice(0, 6);
      const url = new URL(v.official_url).href;
      const same = await db.get(`deals?select=id,title&official_url=eq.${encodeURIComponent(url)}&limit=1`);
      if (same.length && !confirm(`An offer with this URL exists: "${same[0].title}". Create anyway?`)) return;
      const d = await db.add("deals", { slug, title: v.title, category_id: v.category_id, official_url: url, source_facts: v.source_facts, offer_type: v.offer_type, expires_at: fromLocal(v.expires_at) });
      toast("Draft saved");
      if (v.generate) { try { toast("Writing article… this can take a minute"); await fn("verify-deal", { deal_id: d.id }); await fn("generate-article", { deal_id: d.id, style: v.style || undefined }); } catch (e) { toast(e.message, true); } }
      location.hash = `edit/${d.id}`;
    };
    return `<h1>New offer · manual article generator</h1><form class="panel form" data-submit="create">${field("title", "Offer title", "", "required minlength=5 maxlength=200")}${select("category_id", "Category", cats.map((c) => [c.id, c.name]))}${field("official_url", "Official offer URL (https)", "", 'type="url" required pattern="https://.*"')}${select("offer_type", "Type", [["discount", "Discount"], ["free", "Free"]])}${field("expires_at", "Expiry (IST, blank if unconfirmed)", "", 'type="datetime-local"')}${select("style", "Writing style", [["", "Rotate automatically"], ...Object.entries(STYLES)])}
${area("source_facts", "Verified source information: paste the facts from the official page. The AI may use only this.", "", "tall")}${check("generate", "Check the link and write the article now", true)}<div class="full"><button class="btn" type="submit">Create offer</button></div></form>`;
  },

  async edit(id) {
    const [d] = await db.get(`deals?select=*&id=eq.${encodeURIComponent(id)}`);
    if (!d) return "<p>Offer not found.</p>";
    const cats = await db.get("deal_categories?select=*&order=sort_order.asc"), tg = await db.get(`telegram_publications?select=*&deal_id=eq.${d.id}&order=created_at.desc`);
    const logs = await db.get(`content_generation_logs?select=*&deal_id=eq.${d.id}&order=created_at.desc&limit=5`);
    const lang = view.lang ?? "en", a = (lang === "hi" ? d.article_hi : d.article) ?? { title: "", meta_description: "", intro: "", sections: [], steps: [], faqs: [], verdict: "" };
    const secText = a.sections.map((s) => [`## ${s.heading}`, ...(s.paragraphs ?? []), ...(s.bullets ?? []).map((b) => `- ${b}`)].join("\n")).join("\n\n");
    const faqText = a.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n");
    const live = ["published", "scheduled"].includes(d.status);

    const read = () => {
      const v = values(document.getElementById("offer")), w = values(document.getElementById("art"));
      const sections = [];
      for (const line of w.sections.split("\n").map((x) => x.trim()).filter(Boolean)) {
        if (line.startsWith("## ")) sections.push({ heading: line.slice(3), paragraphs: [], bullets: [] });
        else { if (!sections.length) throw new Error("Start each section with '## Heading'"); const s = sections.at(-1); line.startsWith("- ") ? s.bullets.push(line.slice(2)) : s.paragraphs.push(line); }
      }
      const faqs = [...w.faqs.matchAll(/Q:\s*(.+)\n\s*A:\s*([\s\S]*?)(?=\n\s*Q:|$)/g)].map((m) => ({ q: m[1].trim(), a: m[2].trim() }));
      const article = { title: w.a_title, meta_description: w.meta_description, intro: w.intro, sections, steps: w.steps.split("\n").map((x) => x.trim()).filter(Boolean), faqs, verdict: w.verdict };
      const empty = !article.intro && !sections.length && !article.verdict;
      const patch = { title: v.title, summary: v.summary, category_id: v.category_id, offer_type: v.offer_type, discount_label: nul(v.discount_label), price: nul(v.price), original_price: nul(v.original_price), coupon_code: nul(v.coupon_code), eligibility: nul(v.eligibility), terms: nul(v.terms), official_url: v.official_url, affiliate_url: nul(v.affiliate_url), image_url: nul(v.image_url), expires_at: fromLocal(v.expires_at), source_facts: v.source_facts, is_featured: v.is_featured, is_sponsored: v.is_sponsored };
      patch[lang === "hi" ? "article_hi" : "article"] = empty ? null : article;
      if (lang === "hi") { patch.title_hi = nul(article.title); patch.summary_hi = nul(v.summary_hi); }
      // Unchanged values are not sent, so timestamps keep their precision and URL verification is not reset.
      if (toLocal(d.expires_at) === v.expires_at) delete patch.expires_at;
      if (patch.official_url === d.official_url) delete patch.official_url;
      return patch;
    };
    const saveNow = async () => db.set("deals", d.id, read());
    const review = (action, extra = {}) => db.rpc("admin_review", { p_deal: d.id, p_action: action, ...extra });
    const publishNow = async () => { try { const r = await fn("telegram-publish", { deal_id: d.id, rebuild: true }); const x = r.results[0]; toast(x ? `Telegram: ${x.status}${x.note ? ` (${x.note})` : ""}` : "Published. Telegram message is queued."); } catch (e) { toast(`Published. Telegram not sent yet: ${e.message}`, true); } };

    forms.noop = async () => {};
    Object.assign(actions, {
      async save() { await saveNow(); toast(live ? "Published offer updated" : "Saved"); if (live) await fn("telegram-publish", { rebuild: true }).catch(() => {}); await route(); },
      async draft() { if (!live) await saveNow(); await review("draft"); toast("Saved as draft"); await route(); },
      async submit() { await saveNow(); await review("pending"); toast("Sent to pending approval"); await route(); },
      async approve() { if (d.status !== "expired") await saveNow(); await review("approve"); toast("Approved and published"); await publishNow(); await route(); },
      async schedule() { const t = fromLocal(document.getElementById("when").value); if (!t) throw new Error("Choose a publish time"); await saveNow(); await review("schedule", { p_publish_at: t }); toast("Scheduled"); await route(); },
      async reject() { const why = prompt("Reason for rejection (optional)"); if (why === null) return; await review("reject", { p_reason: why }); toast("Rejected"); await route(); },
      async ack() { if (!live) await saveNow(); await db.set("deals", d.id, { flags_acknowledged: true }); toast("Flags acknowledged"); await route(); },
      async clear() { if (!live) await saveNow(); await db.set("deals", d.id, { review_flags: [] }); await route(); },
      async verify() { if (!live) await saveNow(); const r = await fn("verify-deal", { deal_id: d.id }); toast(r.note, !r.ok); await route(); },
      async confirm() { if (!live) await saveNow(); const r = await fn("verify-deal", { deal_id: d.id, confirm_official: true }); toast(r.note, !r.ok); await route(); },
      async generate() { await saveNow(); const language = lang; toast("Writing article… this can take a minute"); const r = await fn("generate-article", { deal_id: d.id, language, style: document.getElementById("style").value || undefined }); toast(`Article written: ${r.words} words, ${r.flags.length} flag(s)`); await route(); },
      async reactivate() { await db.rpc("admin_reactivate", { p_deal: d.id, p_expires: fromLocal(document.getElementById("newexp").value) }); toast("Reactivated"); await fn("telegram-publish", { rebuild: true }).catch(() => {}); await route(); },
      async resend() { await db.rpc("admin_telegram_resend", { p_deal: d.id }); await publishNow(); await route(); },
      async remove() { await db.del("deals", d.id); toast("Deleted"); location.hash = "offers/all"; },
      async lang(l) { if (!live && d.status !== "expired") await saveNow(); view.lang = l; await route(); },
      async preview() {
        const p = read(), box = document.getElementById("preview"), cat = cats.find((c) => c.id === p.category_id);
        const m = { ...d, ...p, official_url: p.official_url ?? d.official_url, expires_at: "expires_at" in p ? p.expires_at : d.expires_at, category_name: cat.name, category_slug: cat.slug };
        if (!(lang === "hi" ? m.article_hi : m.article)) throw new Error("No article to preview yet");
        if (lang === "en") m.article_hi = null;
        box.innerHTML = `<div class="preview">${dealPage(m, [], C.basePath, lang, { siteUrl: C.siteUrl, disclosure: "Affiliate disclosure" })}</div>`;
        box.querySelectorAll("a,button").forEach((x) => { x.removeAttribute("data-claim"); x.removeAttribute("data-copy"); x.removeAttribute("data-setlang"); });
        box.scrollIntoView();
      },
    });
    view.after = () => {
      const art = document.getElementById("art"), out = document.getElementById("wc");
      const count = () => { const w = values(art); const t = [w.intro, w.sections.replace(/^(##|-) /gm, ""), w.steps, w.faqs.replace(/^\s*[QA]:/gm, ""), w.verdict].join(" "); const n = t.split(/\s+/).filter(Boolean).length; out.textContent = `${n} words (needs 500–700)`; out.style.color = n >= 500 && n <= 700 ? "#166534" : "#b91c1c"; };
      art.addEventListener("input", count); count();
    };

    return `<h1>${esc(d.title)}</h1><p>${pill(d.status)} · style: ${esc(STYLES[d.writing_style] ?? "—")} · slug <code>/deal/${esc(d.slug)}/</code> ${d.rejection_reason ? `· ${esc(d.rejection_reason)}` : ""}</p>
<div class="panel"><h2>Review and publish</h2>
<p>Link: ${d.url_verified ? "✅ verified" : "❌ not verified"} (${when(d.last_verified_at)}). ${esc(d.verification_notes)} · <a href="${esc(d.official_url)}" target="_blank" rel="noopener noreferrer">open official page ↗</a></p>
${d.review_flags.length ? `<div class="flags"><b>Check these against the official page</b> ${d.flags_acknowledged ? "(acknowledged)" : ""}<ul>${d.review_flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>${d.flags_acknowledged ? "" : btn("ack", "I checked these")}${btn("clear", "Dismiss list", "", "small ghost")}</div>` : ""}
<div class="actions">${btn("verify", "Recheck link")}${btn("confirm", "Confirm official domain", "", "small ghost", "Have you opened the link and confirmed it is the genuine official page?")}${btn("preview", "Preview article", "", "small ghost")}
${d.status === "expired" ? `<label>New expiry <input type="datetime-local" id="newexp"></label>${btn("reactivate", "Reactivate")}` : live ? `${btn("save", "Update published offer")}${btn("draft", "Unpublish to draft", "", "small ghost")}` : `${btn("save", "Save", "", "small ghost")}${btn("draft", "Save as draft", "", "small ghost")}${btn("submit", "Send to pending", "", "small ghost")}${btn("approve", "Approve & publish", "", "small", "Publish this offer on the website and announce it on Telegram?")}<input type="datetime-local" id="when" aria-label="Publish time (IST)">${btn("schedule", "Schedule")}${btn("reject", "Reject", "", "small danger")}${btn("remove", "Delete", "", "small danger", "Delete this offer permanently?")}`}</div></div>
<div class="panel"><h2>Article generator</h2><div class="actions">${btn("lang", "English", "en", `small ${lang === "en" ? "" : "ghost"}`)}${btn("lang", "हिंदी", "hi", `small ${lang === "hi" ? "" : "ghost"}`)}<select id="style" aria-label="Writing style"><option value="">${d.article ? "Next style in rotation" : "Rotate automatically"}</option>${Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>${live ? "<span>Unpublish to regenerate.</span>" : btn("generate", d[lang === "hi" ? "article_hi" : "article"] ? "Regenerate article" : "Generate article")}</div></div>
<form class="panel form" id="offer" data-submit="noop"><h2 class="full">Offer details</h2>${field("title", "Title", d.title, "required", "full")}${area("summary", "Short summary (cards and Telegram)", d.summary)}${lang === "hi" ? area("summary_hi", "Hindi summary", d.summary_hi ?? "") : ""}${select("category_id", "Category", cats.map((c) => [c.id, c.name]), d.category_id)}${select("offer_type", "Type", [["discount", "Discount"], ["free", "Free"]], d.offer_type)}${field("discount_label", "Discount badge (only if verified)", d.discount_label ?? "")}${field("price", "Price", d.price ?? "", 'type="number" step="0.01" min="0"')}${field("original_price", "Original price", d.original_price ?? "", 'type="number" step="0.01" min="0"')}${field("coupon_code", "Coupon code", d.coupon_code ?? "")}${field("expires_at", "Expiry (IST)", toLocal(d.expires_at), 'type="datetime-local"')}${field("official_url", "Official URL", d.official_url, 'type="url" required')}${field("affiliate_url", "Affiliate URL", d.affiliate_url ?? "", 'type="url"')}${field("image_url", "Image URL (use only images you may use)", d.image_url ?? "", 'type="url"')}${area("eligibility", "Eligibility", d.eligibility ?? "")}${area("terms", "Terms and conditions", d.terms ?? "")}${area("source_facts", "Source information", d.source_facts, "tall")}${check("is_featured", "Feature in Today's Best Deals", d.is_featured)}${check("is_sponsored", "Sponsored offer", d.is_sponsored)}</form>
<form class="panel form" id="art" data-submit="noop"><h2 class="full">Article (${lang === "hi" ? "Hindi" : "English"}) · <span id="wc"></span></h2>${field("a_title", "SEO title", a.title, "", "full")}${field("meta_description", "Meta description", a.meta_description, "", "full")}${area("intro", "Introduction", a.intro)}${area("sections", "Sections: '## Heading', one paragraph per line, '- ' for bullets", secText, "tall")}${area("steps", "Claiming steps (one per line)", a.steps.join("\n"))}${area("faqs", "FAQs (4–5): 'Q: …' then 'A: …'", faqText, "tall")}${area("verdict", "Final verdict", a.verdict)}</form>
<div id="preview"></div>
<div class="panel"><h2>Telegram delivery</h2>${table(["Kind", "Status", "Attempts", "Message ID", "Sent", "Note"], tg.map((t) => [t.kind, pill(t.status), t.attempts, t.message_id ?? "—", when(t.sent_at), esc(t.last_error)]))}${d.status === "published" ? `<div class="actions">${btn("resend", "Resend to Telegram", "", "small", "This posts a new message to the channel. Continue?")}</div>` : ""}</div>
<div class="panel"><h2>Generation history</h2>${table(["When", "Language", "Style", "Status", "Words", "Error"], logs.map((l) => [when(l.created_at), l.language, esc(l.style), pill(l.status), l.word_count ?? "—", esc(l.error)]))}</div>`;
  },

  async scanner() {
    const sources = await db.get("deal_sources?select=id,name,enabled&order=name.asc");
    const runs = await db.get("scanner_runs?select=*&order=started_at.desc&limit=60");
    const go = async (body) => { toast("Scanning… this can take a few minutes"); const r = await fn("scan", body); toast(r.results.map((x) => `${x.source}: ${x.status}, ${x.created} new, ${x.duplicates} duplicate`).join(" | ") || "No enabled sources"); r.articles.filter((a) => !a.ok).slice(0, 2).forEach((a) => toast(a.error, true)); await route(); };
    Object.assign(actions, { scanAll: () => go({}), scanOne: () => { const id = document.getElementById("src").value; if (!id) throw new Error("Add a source first"); return go({ source_id: id }); } });
    return `<h1>Deal scanner</h1><div class="panel"><h2>Manual scan</h2><div class="actions">${btn("scanAll", "Scan enabled sources (up to 3, oldest first)")}<select id="src" aria-label="Source">${sources.map((s) => `<option value="${s.id}">${esc(s.name)}${s.enabled ? "" : " (disabled)"}</option>`).join("")}</select>${btn("scanOne", "Scan this source")}</div><p>New finds stay unpublished until you approve them.</p></div>
<h2>Scan history</h2>${table(["Started", "Source", "Trigger", "Status", "Found", "New", "Duplicate", "Skipped", "Message"], runs.map((r) => [when(r.started_at), esc(sources.find((s) => s.id === r.source_id)?.name ?? "(deleted)"), r.trigger, pill(r.status), r.found, r.created, r.duplicates, r.skipped, esc(r.message)]))}`;
  },

  async sources(arg) {
    const cats = await db.get("deal_categories?select=id,name&order=sort_order.asc"), list = await db.get("deal_sources?select=*&order=name.asc");
    const s = list.find((x) => x.id === arg) ?? { type: "rss", enabled: true, scan_interval_minutes: 360, config: {} };
    forms.source = async (v) => {
      let config; try { config = JSON.parse(v.config || "{}"); } catch { throw new Error("Config is not valid JSON"); }
      const row = { name: v.name, type: v.type, url: v.url, category_id: v.category_id, scan_interval_minutes: Number(v.scan_interval_minutes), enabled: v.enabled, config };
      s.id ? await db.set("deal_sources", s.id, row) : await db.add("deal_sources", row);
      toast("Source saved"); location.hash === "#sources" ? await route() : (location.hash = "sources");
    };
    Object.assign(actions, { async toggle(id) { await db.set("deal_sources", id, { enabled: !list.find((x) => x.id === id).enabled }); await route(); }, async del(id) { await db.del("deal_sources", id); toast("Source deleted"); location.hash === "#sources" ? await route() : (location.hash = "sources"); } });
    return `<h1>Sources</h1>${table(["Name", "Type", "URL", "Enabled", "Last scan", ""], list.map((x) => [esc(x.name), x.type, esc(x.url), x.enabled ? "✅" : "⏸️", `${when(x.last_scan_at)} ${x.last_status ? pill(x.last_status) : ""}`, `<a class="btn small ghost" href="#sources/${x.id}">Edit</a>${btn("toggle", x.enabled ? "Disable" : "Enable", x.id)}${btn("del", "Delete", x.id, "small danger", "Delete this source?")}`]))}
<form class="panel form" data-submit="source" style="margin-top:18px"><h2 class="full">${s.id ? "Edit source" : "Add source"}</h2>${field("name", "Name", s.name, "required")}${select("type", "Type", [["rss", "RSS / Atom feed"], ["json", "JSON API"], ["page", "Official web page"]], s.type)}${field("url", "URL (https)", s.url, 'type="url" required', "full")}${select("category_id", "Category", cats.map((c) => [c.id, c.name]), s.category_id)}${field("scan_interval_minutes", "Scan every (minutes, min 30)", s.scan_interval_minutes, 'type="number" min="30" max="10080" required')}${area("config", 'Config JSON, e.g. {"official_domains":["example.com"],"include_keywords":["free"]} (see docs/SOURCES.md)', JSON.stringify(s.config, null, 2))}${check("enabled", "Enabled", s.enabled)}<div class="full"><button class="btn" type="submit">Save source</button> ${s.id ? '<a href="#sources">Cancel</a>' : ""}</div></form>
<p>Only add sources whose terms allow automated access. The scanner stops at logins, blocks, CAPTCHAs and robots.txt rules.</p>`;
  },

  async categories(arg) {
    const list = await db.get("deal_categories?select=*&order=sort_order.asc"), c = list.find((x) => x.id === arg) ?? { kind: "general", icon: "🏷️", hashtag: "#DealKhoj", sort_order: 200, is_active: true };
    const back = async () => location.hash === "#categories" ? route() : (location.hash = "categories");
    forms.category = async (v) => { const row = { ...v, sort_order: Number(v.sort_order) }; c.id ? await db.set("deal_categories", c.id, row) : await db.add("deal_categories", row); toast("Category saved"); await back(); };
    actions.del = async (id) => { await db.del("deal_categories", id); toast("Deleted"); await back(); };
    return `<h1>Categories</h1>${table(["", "Name", "Slug", "Kind", "Active", ""], list.map((x) => [esc(x.icon), `${esc(x.name)}<br>${esc(x.name_hi)}`, x.slug, x.kind, x.is_active ? "✅" : "—", `<a class="btn small ghost" href="#categories/${x.id}">Edit</a>${btn("del", "Delete", x.id, "small danger", "Delete category? It fails if offers use it.")}`]))}
<form class="panel form" data-submit="category" style="margin-top:18px"><h2 class="full">${c.id ? "Edit" : "Add"} category</h2>${field("name", "Name", c.name, "required")}${field("name_hi", "Hindi name", c.name_hi)}${field("slug", "Slug", c.slug, 'required pattern="[a-z0-9\\-]{2,60}"')}${select("kind", "Writing guidance", ["general", "course", "ai_tool", "subscription", "shopping", "coupon", "student"].map((k) => [k, k]), c.kind)}${field("icon", "Icon (emoji)", c.icon)}${field("hashtag", "Telegram hashtag", c.hashtag)}${field("sort_order", "Order", c.sort_order, 'type="number"')}${check("is_active", "Active", c.is_active)}<div class="full"><button class="btn" type="submit">Save category</button></div></form>`;
  },

  async telegram() {
    const [row] = await db.get("site_settings?select=*&key=eq.telegram"), s = row.value;
    const list = await db.get("telegram_publications?select=*,deals(title)&order=created_at.desc&limit=100");
    forms.tg = async (v) => { await db.set("site_settings", row.id, { value: { auto_publish: v.auto_publish, extra_hashtags: v.extra_hashtags } }); toast("Telegram settings saved"); };
    Object.assign(actions, {
      async test() { const r = await fn("telegram-publish", { action: "test" }); toast(`@${r.bot} in ${r.chat}: ${r.status}, can post: ${r.can_post ? "yes" : "NO"}`, !r.can_post); },
      async send() { const r = await fn("telegram-publish", {}); toast(r.results.map((x) => `${x.status}${x.note ? `: ${x.note}` : ""}`).join(" | ") || "Nothing due"); await route(); },
      async resend(id) { await db.rpc("admin_telegram_resend", { p_deal: id }); const r = await fn("telegram-publish", { deal_id: id }); toast(r.results[0]?.status ?? "queued"); await route(); },
    });
    return `<h1>Telegram</h1><form class="panel form" data-submit="tg"><h2 class="full">Settings</h2>${check("auto_publish", "Announce automatically when an offer is published", s.auto_publish)}${field("extra_hashtags", "Extra hashtags", s.extra_hashtags)}<div class="full"><button class="btn" type="submit">Save</button> ${btn("test", "Test bot connection", "", "ghost")} ${btn("send", "Send pending now", "", "ghost")}</div><p class="full">The bot token and chat id are Supabase secrets (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID). They are never stored in the website or database.</p></form>
<h2>Delivery report</h2>${table(["Offer", "Kind", "Status", "Attempts", "Message ID", "Created", "Note", ""], list.map((t) => [esc(t.deals?.title), t.kind, pill(t.status), t.attempts, t.message_id ?? "—", when(t.created_at), esc(t.last_error), ["failed", "unknown", "sent", "cancelled"].includes(t.status) ? btn("resend", "Resend", t.deal_id, "small", t.status === "unknown" ? "Check the channel first: this message may already be there. Resend?" : "Post a new message to the channel?") : ""]))}`;
  },

  async reports() {
    const logs = await db.get("content_generation_logs?select=*,deals(title)&order=created_at.desc&limit=100");
    return `<h1>AI article reports</h1>${table(["When", "Offer", "Lang", "Style", "Model", "Status", "Words", "Attempts", "Flags", "Error"], logs.map((l) => [when(l.created_at), `<a href="#edit/${l.deal_id}">${esc(l.deals?.title)}</a>`, l.language, esc(l.style), esc(l.model), pill(l.status), l.word_count ?? "—", l.attempts, l.flags.length, esc(l.error)]))}`;
  },

  async subscribers() {
    const list = await db.get("subscribers?select=*&order=created_at.desc&limit=5000");
    actions.del = async (id) => { await db.del("subscribers", id); await route(); };
    actions.csv = async () => { const q = (s) => `"${String(s).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["email,language,joined\n" + list.map((s) => [s.email, s.language, s.created_at].map(q).join(",")).join("\n")], { type: "text/csv" })); a.download = "subscribers.csv"; a.click(); };
    return `<h1>Subscribers (${list.length})</h1><div class="actions">${btn("csv", "Export CSV")}</div>${table(["Email", "Language", "Joined", ""], list.map((s) => [esc(s.email), s.language, when(s.created_at), btn("del", "Remove", s.id, "small danger", "Remove subscriber?")]))}`;
  },

  async settings() {
    const rows = await db.get("site_settings?select=*"), by = Object.fromEntries(rows.map((r) => [r.key, r]));
    const section = (key, title, inputs) => {
      forms[key] = async (v) => { const value = { ...by[key].value }; for (const [k, x] of Object.entries(v)) value[k] = typeof by[key].value[k] === "number" ? Number(x) : x; by[key] = await db.set("site_settings", by[key].id, { value }); toast(`${title} saved`); if (key !== "automation") await fn("telegram-publish", { rebuild: true }).catch(() => {}); };
      return `<form class="panel form" data-submit="${key}"><h2 class="full">${title}</h2>${inputs(by[key].value)}<div class="full"><button class="btn" type="submit">Save ${title.toLowerCase()}</button></div></form>`;
    };
    return `<h1>Settings</h1>${section("site", "Website settings", (v) => field("tagline", "Tagline", v.tagline) + field("tagline_hi", "Hindi tagline", v.tagline_hi) + field("telegram_url", "Telegram channel URL", v.telegram_url, 'type="url"') + field("contact_email", "Public contact email", v.contact_email, 'type="email"'))}
${section("seo", "SEO settings", (v) => field("home_title", "Home page title", v.home_title, "", "full") + area("home_description", "Home meta description", v.home_description) + field("google_verification", "Google Search Console verification code", v.google_verification))}
${section("monetization", "Monetization", (v) => area("affiliate_disclosure", "Affiliate disclosure", v.affiliate_disclosure) + field("adsense_client", "AdSense publisher ID (ca-pub-…), blank to disable", v.adsense_client))}
${section("automation", "Automation", (v) => check("auto_hindi", "Also write Hindi articles for scanned offers", v.auto_hindi) + field("max_new_per_source", "Max new offers per source per scan", v.max_new_per_source, 'type="number" min="1" max="15"') + field("max_articles_per_run", "Max articles per run", v.max_articles_per_run, 'type="number" min="1" max="5"'))}
<p>Public changes appear after the site rebuilds.</p>`;
  },

  async profile() {
    const [me] = await db.get(`admin_users?select=*&user_id=eq.${session.user.id}`);
    const logs = await db.get("admin_audit_logs?select=*&order=created_at.desc&limit=50");
    forms.name = async (v) => { await db.set("admin_users", me.id, { display_name: v.display_name }); toast("Name saved"); };
    forms.pass = async (v, f) => { if (v.password !== v.again) throw new Error("Passwords do not match"); await call("/auth/v1/user", { method: "PUT", body: { password: v.password } }); f.reset(); toast("Password changed"); };
    return `<h1>Admin profile</h1><div class="cols"><form class="panel form" data-submit="name">${field("display_name", "Display name", me.display_name, "required")}<p class="full">${esc(session.user.email)} · ${me.role}</p><div class="full"><button class="btn" type="submit">Save name</button></div></form>
<form class="panel form" data-submit="pass">${field("password", "New password (10+ characters)", "", 'type="password" minlength="10" required autocomplete="new-password"')}${field("again", "Repeat password", "", 'type="password" minlength="10" required autocomplete="new-password"')}<div class="full"><button class="btn" type="submit">Change password</button></div></form></div>
<h2>Audit log</h2>${table(["When", "Action", "Where", "Details"], logs.map((l) => [when(l.created_at), esc(l.action), esc(l.entity), esc(l.details.title ?? l.details.name ?? "")]))}`;
  },
};

const NAV = [["dashboard", "Dashboard"], ["offers", "Offers"], ["new", "Article generator"], ["scanner", "Scanner"], ["sources", "Sources"], ["categories", "Categories"], ["telegram", "Telegram"], ["reports", "AI reports"], ["subscribers", "Subscribers"], ["settings", "Settings & SEO"], ["profile", "Profile"]];
let current = 0;
function login() {
  root.innerHTML = `<div class="login"><form class="panel" data-submit="login"><img src="../assets/img/logo.svg" alt="DealKhoj" width="156"><h1>Admin sign in</h1><label>Email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="btn" type="submit">Sign in</button></form></div>`;
  forms = { login: async (v) => {
    remember(await call("/auth/v1/token?grant_type=password", { method: "POST", body: v, auth: false }));
    if (!(await db.rpc("is_admin"))) { save(null); throw new Error("This account is not an administrator"); }
    await route();
  } };
}
async function route() {
  if (!C.supabaseUrl) { root.textContent = "Supabase is not configured. See docs/DEPLOYMENT.md."; return; }
  if (!session) return login();
  const [name, arg] = location.hash.slice(1).split("/"), key = views[name] ? name : "dashboard", n = ++current;
  const same = view?.key === `${key}/${arg}`, y = scrollY;
  view = same ? view : { key: `${key}/${arg}` };
  actions = { async logout() { await call("/auth/v1/logout", { method: "POST" }).catch(() => {}); save(null); await route(); } }; forms = {}; view.after = null;
  try {
    const html = await views[key](arg);
    if (n !== current) return;
    root.innerHTML = `<div class="shell"><nav class="side"><img src="../assets/img/logo.svg" alt="DealKhoj">${NAV.map(([k, l]) => `<a href="#${k}" class="${k === key || (key === "edit" && k === "offers") ? "on" : ""}">${l}</a>`).join("")}<a href="${esc(C.basePath)}" target="_blank">View website ↗</a><button data-do="logout">Sign out</button></nav><main class="content">${html}</main></div>`;
    view.after?.(); scrollTo(0, same ? y : 0); document.body.dataset.view = key;
  } catch (e) { toast(e.message, true); }
}
addEventListener("hashchange", route);
route();
