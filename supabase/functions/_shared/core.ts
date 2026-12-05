// Environment, database (PostgREST) access, HTTP helpers and authorisation.
export function env(name: string): string {
  const g = globalThis as any;
  return (g.Deno ? g.Deno.env.get(name) : g.process?.env?.[name]) ?? "";
}

function secretKey(): string {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try { return Object.values(JSON.parse(env("SUPABASE_SECRET_KEYS")))[0] as string; } catch { return env("SUPABASE_SECRET_KEY"); }
}

function keyHeaders(key: string): Record<string, string> {
  // New "sb_" keys are not JWTs and go in the apikey header only.
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function rest(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<any> {
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: { ...keyHeaders(secretKey()), "Content-Type": "application/json", Prefer: init.prefer ?? "return=representation" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = text; try { msg = JSON.parse(text).message ?? text; } catch { /* plain text */ }
    throw new HttpError(r.status, `database: ${msg}`);
  }
  return text ? JSON.parse(text) : null;
}
export const select = (table: string, query: string) => rest(`${table}?${query}`);
export const insert = async (table: string, row: unknown) => (await rest(table, { method: "POST", body: row }))?.[0];
export const update = async (table: string, query: string, patch: unknown) => await rest(`${table}?${query}`, { method: "PATCH", body: patch });
export const rpc = (fn: string, args: unknown = {}) => rest(`rpc/${fn}`, { method: "POST", body: args });
export async function setting(key: string): Promise<any> {
  return (await select("site_settings", `select=value&key=eq.${key}`))?.[0]?.value ?? {};
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Allows the scheduler (x-cron-secret) or a signed-in, active admin. */
export async function authorize(req: Request): Promise<"cron" | "admin"> {
  const secret = env("CRON_SECRET"), given = req.headers.get("x-cron-secret") ?? "";
  if (given) {
    if (secret.length >= 24 && safeEqual(given, secret)) return "cron";
    throw new HttpError(401, "invalid cron secret");
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) throw new HttpError(401, "sign in required");
  const r = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: req.headers.get("apikey") || secretKey(), Authorization: auth } });
  if (!r.ok) throw new HttpError(401, "invalid session");
  const user = await r.json();
  if (!isUuid(user?.id)) throw new HttpError(401, "invalid session");
  const rows = await select("admin_users", `select=id&is_active=eq.true&user_id=eq.${user.id}`);
  if (!rows.length) throw new HttpError(403, "admins only");
  return "admin";
}

export function handler(fn: (body: any, who: "cron" | "admin") => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    const cors = {
      "Access-Control-Allow-Origin": env("ALLOWED_ORIGIN") || "*",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    };
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return reply(405, { error: "POST only" });
    try {
      const who = await authorize(req);
      const body = await req.json().catch(() => ({}));
      return reply(200, await fn(body ?? {}, who));
    } catch (e) {
      const status = e instanceof HttpError && e.status < 500 ? e.status : 500;
      const message = redact(e instanceof Error ? e.message : String(e));
      console.error(JSON.stringify({ level: "error", status, message }));
      return reply(status, { error: message });
    }
  };
}

export function redact(s: string): string {
  for (const n of ["TELEGRAM_BOT_TOKEN", "GEMINI_API_KEY", "CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "GITHUB_DISPATCH_TOKEN"]) {
    const v = env(n); if (v) s = s.split(v).join("[redacted]");
  }
  return s.replace(/bot\d+:[\w-]+/g, "bot[redacted]").slice(0, 600);
}
