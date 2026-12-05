// Polite, restricted outbound fetching: https only, no private networks, robots.txt respected,
// and no attempt to get past logins, blocks or CAPTCHAs.
import { env, HttpError } from "./core.ts";

export const USER_AGENT = "DealKhojBot/1.0 (+https://t.me/deal_khoj)";

export function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost")) return true;
  if (h.includes(":")) return true; // IPv6 literals are not accepted
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) return true; // IP literals are not accepted
  return !h.includes(".");
}
export function privateIp(ip: string): boolean {
  return /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(::1$|f[cd]|fe80|::ffff:)/i.test(ip);
}
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL; try { u = new URL(raw); } catch { throw new HttpError(400, "invalid URL"); }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443") || privateHost(u.hostname)) throw new HttpError(400, `URL not allowed: ${u.hostname}`);
  const d = (globalThis as any).Deno;
  if (d?.resolveDns) {
    for (const type of ["A", "AAAA"]) {
      const ips: string[] = await d.resolveDns(u.hostname, type).catch(() => []);
      if (ips.some(privateIp)) throw new HttpError(400, "URL resolves to a private address");
    }
  }
  return u;
}

export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = [];
  let cur: (typeof groups)[number] | null = null, lastAgent = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === "user-agent") { if (!lastAgent || !cur) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(m[2].toLowerCase()); lastAgent = true; }
    else { lastAgent = false; if (cur && m[2]) cur.rules.push([k === "allow", m[2]]); }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && "dealkhojbot".includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best: [boolean, number] = [true, -1];
  for (const [allow, pat] of rules) {
    const re = new RegExp("^" + pat.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "(?!.)"));
    if (re.test(path) && (pat.length > best[1] || (pat.length === best[1] && allow))) best = [allow, pat.length];
  }
  return best[0];
}

export interface Fetched { url: string; status: number; text: string; contentType: string }

async function raw(url: string, headers: Record<string, string>, maxBytes: number) {
  let current = url;
  const origin = new URL(url).origin;
  for (let hop = 0; hop < 5; hop++) {
    const u = await assertPublicUrl(current);
    const r = await fetch(u.href, {
      redirect: "manual", signal: AbortSignal.timeout(15000),
      // Source credentials are never forwarded to another origin.
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xml,application/json;q=0.9,*/*;q=0.5", ...(u.origin === origin ? headers : {}) },
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { await r.body?.cancel(); current = new URL(r.headers.get("location")!, u).href; continue; }
    const reader = r.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
    while (reader) {
      const { done, value } = await reader.read(); if (done) break;
      chunks.push(value); size += value.length;
      if (size > maxBytes) { await reader.cancel(); break; }
    }
    const all = new Uint8Array(size); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    return { url: u.href, status: r.status, text: new TextDecoder().decode(all), contentType: r.headers.get("content-type") ?? "" };
  }
  throw new HttpError(400, "too many redirects");
}

export async function safeFetch(url: string, opts: { headers?: Record<string, string>; robots?: boolean } = {}): Promise<Fetched> {
  const u = await assertPublicUrl(url);
  if (opts.robots !== false) {
    const rb = await raw(`${u.origin}/robots.txt`, {}, 200_000);
    if (rb.status >= 500 || rb.status === 429) throw new HttpError(400, "robots.txt unavailable; skipping");
    if (rb.status === 200 && !robotsAllows(rb.text, u.pathname + u.search)) throw new HttpError(400, "blocked by robots.txt");
  }
  const r = await raw(u.href, opts.headers ?? {}, 1_500_000);
  if ([401, 403, 407, 429, 451].includes(r.status)) throw new HttpError(400, `access restricted (HTTP ${r.status}); not retrying or bypassing`);
  if (/cf-challenge|g-recaptcha-response|h-captcha|<title>\s*(just a moment|attention required|robot check)/i.test(r.text.slice(0, 20000))) throw new HttpError(400, "CAPTCHA or bot check shown; not bypassing");
  return r;
}

export function sourceSecretHeaders(config: any): Record<string, string> {
  const name = config?.auth_secret_name;
  if (!name) return {};
  // Only secrets meant for sources can be referenced, so an admin form can never leak other keys.
  if (!/^SOURCE_[A-Z0-9_]+$/.test(name)) throw new HttpError(400, "auth_secret_name must start with SOURCE_");
  const value = env(name); if (!value) throw new HttpError(400, `secret ${name} is not configured`);
  return { [config.auth_header || "Authorization"]: value };
}
