// Deal scanner: reads configured sources, removes duplicates, verifies links and stores unpublished offers.
import { HttpError, insert, redact, select, setting, update } from "./core.ts";
import { safeFetch, sourceSecretHeaders } from "./net.ts";
import { canonicalUrl, hostAllowed, type Item, parseFeed, parseJson, parsePage, sha256, similarity, slugify } from "./text.ts";
import { generateArticle } from "./article.ts";

const DEFAULT_KEYWORDS = ["free", "offer", "deal", "discount", "coupon", "cashback", "scholarship", "course", "certificate", "trial", "student", "sale", "off", "मुफ्त", "मुफ़्त", "ऑफर"];
const hasWord = (text: string, w: string) => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{M}\\p{N}])`, "iu").test(text);

export function officialDomains(source: any): string[] {
  const d = source.config?.official_domains;
  return Array.isArray(d) && d.length ? d : [new URL(source.url).hostname];
}

async function collect(source: any): Promise<Item[]> {
  const headers = sourceSecretHeaders(source.config);
  const res = await safeFetch(source.url, { headers, robots: !(source.type === "json" && source.config.is_api) });
  if (res.status !== 200) throw new Error(`source returned HTTP ${res.status}`);
  if (source.type === "rss") return parseFeed(res.text, res.url);
  if (source.type === "json") return parseJson(res.text, source.config);
  const page = parsePage(res.text, res.url);
  if (source.config.link_pattern) {
    const p = String(source.config.link_pattern);
    const seen = new Set<string>();
    return page.links.filter((l) => l.url.includes(p) && l.title.length >= 8 && !seen.has(l.url) && seen.add(l.url)).map((l) => ({ title: l.title, url: l.url, summary: "" }));
  }
  return [{ title: page.title, url: res.url, summary: page.description }];
}

async function isDuplicate(key: string, url: string, title: string, recent: any[]) {
  if ((await select("deals", `select=id&dedupe_key=eq.${key}`)).length) return true;
  return recent.some((d) => canonicalUrl(d.official_url) === url || similarity(d.title, title) >= 0.8);
}

export async function scanSource(source: any, trigger: "manual" | "scheduled") {
  const run = await insert("scanner_runs", { source_id: source.id, trigger });
  const stats = { found: 0, created: 0, duplicates: 0, skipped: 0 }, notes: string[] = [], ids: string[] = [];
  let status = "success";
  try {
    if (!source.category_id) throw new Error("source has no category");
    const cfg = source.config ?? {}, auto = await setting("automation");
    const max = Math.min(Number(auto.max_new_per_source) || 5, 15);
    const include: string[] = cfg.include_keywords?.length ? cfg.include_keywords : source.type === "page" && !cfg.link_pattern ? [] : DEFAULT_KEYWORDS;
    const items = await collect(source);
    stats.found = items.length;
    const recent = await select("deals", "select=title,official_url&order=created_at.desc&limit=500");
    for (const item of items.slice(0, 60)) {
      if (stats.created >= max) break;
      const hay = `${item.title} ${item.summary}`;
      if ((include.length && !include.some((w) => hasWord(hay, w))) || (cfg.exclude_keywords ?? []).some((w: string) => hasWord(hay, w))) { stats.skipped++; continue; }
      try {
        const url = canonicalUrl(item.url);
        // One monitored page can announce a new offer later, so its key includes the title.
        const key = await sha256(source.type === "page" && !cfg.link_pattern ? `${url}|${item.title.toLowerCase()}` : url);
        if (await isDuplicate(key, url, item.title, source.type === "page" && !cfg.link_pattern ? [] : recent)) { stats.duplicates++; continue; }
        let page: ReturnType<typeof parsePage> | null = null, httpStatus: number | null = null, finalUrl = item.url, note = "";
        try {
          const res = await safeFetch(item.url); httpStatus = res.status; finalUrl = res.url;
          if (res.status === 200) page = parsePage(res.text, res.url);
        } catch (e) { note = redact((e as Error).message); }
        const official = hostAllowed(finalUrl, officialDomains(source));
        const verified = httpStatus === 200 && official;
        if (!verified) note ||= official ? `page returned HTTP ${httpStatus}` : "link is outside this source's official domains";
        const expires = item.expires ?? page?.expires;
        if (expires && new Date(expires) <= new Date()) { stats.skipped++; continue; }
        const facts = [item.summary, page?.description, page?.text].filter(Boolean).join("\n\n").slice(0, 12000);
        const price = item.price ?? page?.price;
        const deal = await insert("deals", {
          slug: slugify(item.title, key), category_id: source.category_id, source_id: source.id, origin: "scanner", status: "draft",
          title: item.title, summary: (item.summary || page?.description || "").slice(0, 300), offer_type: price === 0 ? "free" : "discount",
          price: price ?? null, original_price: item.originalPrice ?? null, currency: page?.currency ?? "INR", coupon_code: item.coupon ?? null,
          official_url: finalUrl, image_url: item.image?.startsWith("https://") ? item.image : page?.image ?? null, expires_at: expires ?? null,
          url_verified: verified, url_status: httpStatus, last_verified_at: new Date().toISOString(),
          verification_notes: note || "link reachable on an official domain (offer details still need review)",
          source_facts: facts, dedupe_key: key,
        });
        recent.unshift({ title: item.title, official_url: finalUrl });
        stats.created++; ids.push(deal.id);
      } catch (e) {
        if (e instanceof HttpError && e.status === 409) stats.duplicates++;
        else { status = "partial"; notes.push(`${item.title.slice(0, 40)}: ${redact((e as Error).message)}`); }
      }
    }
  } catch (e) { status = "failed"; notes.push(redact((e as Error).message)); }
  const message = notes.join(" | ").slice(0, 1000) || null;
  await update("scanner_runs", `id=eq.${run.id}`, { ...stats, status, message, finished_at: new Date().toISOString() });
  await update("deal_sources", `id=eq.${source.id}`, { last_scan_at: new Date().toISOString(), last_status: status });
  return { source: source.name, status, ...stats, message, deal_ids: ids };
}

export async function scan(opts: { sourceId?: string; trigger: "manual" | "scheduled"; limit?: number }) {
  let sources = await select("deal_sources", opts.sourceId ? `select=*&id=eq.${opts.sourceId}` : "select=*&enabled=eq.true&order=last_scan_at.asc.nullsfirst");
  if (opts.sourceId && !sources.length) throw new HttpError(404, "source not found");
  if (!opts.sourceId && opts.trigger === "scheduled") sources = sources.filter((s: any) => !s.last_scan_at || Date.now() - new Date(s.last_scan_at).getTime() >= s.scan_interval_minutes * 60000);
  const results = [];
  for (const s of sources.slice(0, opts.limit ?? 3)) results.push(await scanSource(s, opts.trigger));
  return results;
}

/** Writes articles for scanned drafts, a few per run to stay inside function time limits. */
export async function writePendingArticles(limit?: number) {
  const auto = await setting("automation");
  const max = limit ?? Math.min(Number(auto.max_articles_per_run) || 2, 5);
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const failed = await select("content_generation_logs", `select=deal_id&status=eq.failed&created_at=gt.${since}`);
  const drafts = await select("deals", "select=id&status=eq.draft&origin=eq.scanner&article=is.null&order=created_at.asc&limit=30");
  const out: any[] = [], started = Date.now();
  for (const d of drafts) {
    if (out.length >= max || Date.now() - started > 90000) break;
    if (failed.filter((f: any) => f.deal_id === d.id).length >= 2) continue;
    try {
      const r = await generateArticle(d.id);
      if (auto.auto_hindi) await generateArticle(d.id, { language: "hi" });
      out.push({ id: d.id, ok: true, words: r.words });
    } catch (e) { out.push({ id: d.id, ok: false, error: redact((e as Error).message) }); }
  }
  return out;
}
