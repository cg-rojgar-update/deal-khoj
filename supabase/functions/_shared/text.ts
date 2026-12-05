// Parsing of feeds and pages. Only information present in the source is extracted.
export function decode(s: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…" };
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n <= 0x10ffff ? String.fromCodePoint(n) : m; }
    return named[e.toLowerCase()] ?? m;
  });
}
export function stripHtml(html: string): string {
  return decode(html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<(script|style|noscript|nav|header|footer|svg|form|aside)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<\/(p|div|li|h\d|tr|section)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

export interface Item { title: string; url: string; summary: string; image?: string; expires?: string; price?: number; originalPrice?: number; coupon?: string }

export function parseFeed(xml: string, base: string): Item[] {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  return blocks.map((b) => {
    const tag = (n: string) => b.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, "i"))?.[1] ?? "";
    const atom = b.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)/i)?.[1] ?? b.match(/<link\b[^>]*href=["']([^"']+)/i)?.[1];
    const link = decode(stripHtml(tag("link")) || atom || "");
    let url = ""; try { url = new URL(link, base).href; } catch { /* skip */ }
    return { title: stripHtml(tag("title")).slice(0, 200), url, summary: stripHtml(tag("content:encoded") || tag("content") || tag("description") || tag("summary")).slice(0, 6000) };
  }).filter((i) => i.title.length >= 5 && i.url.startsWith("https://"));
}

const get = (o: any, path: string) => path ? path.split(".").reduce((v, k) => v?.[k], o) : o;
export function parseJson(text: string, config: any): Item[] {
  const root = JSON.parse(text), list = get(root, config.items_path ?? "");
  if (!Array.isArray(list)) throw new Error("items_path does not point to a list");
  const f = config.fields ?? {};
  const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return v != null && v !== "" && Number.isFinite(n) ? n : undefined; };
  return list.map((x: any) => {
    const s = (k: string, d: string) => String(get(x, f[k] ?? d) ?? "");
    return {
      title: stripHtml(s("title", "title")).slice(0, 200), url: s("url", "url"), summary: stripHtml(s("summary", "description")).slice(0, 6000),
      image: s("image", "image") || undefined, expires: parseDate(s("expires", "expires_at")), price: num(get(x, f.price ?? "price")),
      originalPrice: num(get(x, f.original_price ?? "original_price")), coupon: s("coupon", "coupon_code") || undefined,
    };
  }).filter((i: Item) => i.title.length >= 5 && i.url.startsWith("https://"));
}

export function parseDate(s: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return undefined;
  // A bare date means the offer lasts to the end of that day in India.
  const d = new Date(s.length === 10 ? `${s}T23:59:59+05:30` : s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function parsePage(html: string, url: string) {
  const meta = (key: string) => {
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
      if (new RegExp(`(property|name)=["']${key}["']`, "i").test(tag)) return decode(tag.match(/content="([^"]*)"|content='([^']*)'/i)?.slice(1).find(Boolean) ?? "");
    }
    return "";
  };
  const offers: any[] = [];
  const walk = (o: any, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 6) return;
    if (/Offer$/.test(String(o["@type"]))) offers.push(o);
    Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1])); } catch { /* ignore bad JSON-LD */ } }
  const offer = offers.length === 1 ? offers[0] : undefined; // several offers would be ambiguous
  const body = html.match(/<(main|article)\b[\s\S]*<\/\1>/i)?.[0] ?? html.match(/<body\b[\s\S]*<\/body>/i)?.[0] ?? html;
  let image: string | undefined; try { const i = meta("og:image"); if (i) image = new URL(i, url).href; } catch { /* none */ }
  return {
    title: (meta("og:title") || stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")).slice(0, 200),
    description: meta("og:description") || meta("description"),
    image: image?.startsWith("https://") ? image : undefined,
    text: stripHtml(body).slice(0, 12000),
    expires: parseDate(String(offer?.validThrough ?? offer?.priceValidUntil ?? "")),
    price: offer?.price !== undefined && Number.isFinite(Number(offer.price)) ? Number(offer.price) : undefined,
    currency: /^[A-Z]{3}$/.test(offer?.priceCurrency ?? "") ? offer.priceCurrency as string : undefined,
    links: [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => { try { return { url: new URL(decode(m[1]), url).href, title: stripHtml(m[2]).slice(0, 200) }; } catch { return null; } }).filter(Boolean) as { url: string; title: string }[],
  };
}

export function canonicalUrl(raw: string): string {
  const u = new URL(raw); u.hash = ""; u.hostname = u.hostname.replace(/^www\./, "");
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|ref_|affid|aff_|tag$)/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.href.replace(/\/(?=$|\?)/, "");
}
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w.length > 1));
export function similarity(a: string, b: string): number {
  const x = words(a), y = words(b); if (!x.size || !y.size) return 0;
  let both = 0; for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}
export async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function slugify(title: string, suffix: string): string {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  return `${base || "offer"}-${suffix.slice(0, 6)}`;
}
export function hostAllowed(url: string, domains: string[]): boolean {
  const h = new URL(url).hostname.replace(/^www\./, "");
  return domains.some((d) => { const x = d.trim().toLowerCase().replace(/^www\./, ""); return x && (h === x || h.endsWith("." + x)); });
}
