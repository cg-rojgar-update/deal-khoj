// TEST ONLY. A small stand-in for Supabase (auth, REST, functions) on a real local PostgreSQL,
// with Gemini, Telegram and source websites faked. It exercises the real migrations and function code.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { randomUUID } from "node:crypto";

const lit = (v) => { if (v === null || v === undefined) return "null"; const tag = "$q" + randomUUID().slice(0, 8) + "$"; return tag + (typeof v === "object" ? JSON.stringify(v) : String(v)) + tag; };
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error("bad identifier " + s); return s; };
export function sql(query, role = "postgres", uid = null) {
  const script = `begin;\nselect set_config('request.jwt.claims', ${lit(JSON.stringify(uid ? { sub: uid } : {}))}, true) \\g /dev/null\n${role === "postgres" ? "" : `set local role ${role};`}\n${query};\ncommit;`;
  try { return execFileSync("psql", ["-qtAX", "-v", "ON_ERROR_STOP=1"], { input: script, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 3e7 }).trim(); }
  catch (e) { const m = String(e.stderr).match(/ERROR:\s+(.*)/); const err = new Error(m ? m[1] : String(e.stderr)); err.status = /permission denied|row-level security/.test(err.message) ? 403 : /duplicate key/.test(err.message) ? 409 : 400; throw err; }
}
const rows = (q, role, uid) => JSON.parse(sql(q, role, uid) || "[]");

function where(table, params) {
  const out = [];
  for (const [k, raw] of params) {
    if (["select", "order", "limit", "offset"].includes(k)) continue;
    const m = raw.match(/^(not\.)?(eq|neq|gt|lt|is)\.(.*)$/s); if (!m) throw new Error("unsupported filter " + raw);
    const [, not, op, v] = m;
    const cond = op === "is" ? `${ident(k)} is ${v === "null" ? "null" : "true"}` : `${ident(k)} ${{ eq: "=", neq: "<>", gt: ">", lt: "<" }[op]} ${lit(v)}`;
    out.push(not ? `not (${cond})` : cond);
  }
  return out.length ? "where " + out.join(" and ") : "";
}
function rest(method, table, params, body, role, uid, prefer) {
  if (table.startsWith("rpc/")) {
    const f = ident(table.slice(4)), args = Object.entries(body ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => `${ident(k)} => ${lit(v)}`).join(", ");
    const set = sql(`select proretset from pg_proc where proname='${f}' and pronamespace='public'::regnamespace`) === "t";
    const out = sql(set ? `select coalesce(json_agg(x),'[]') from public.${f}(${args}) x` : `select to_json(public.${f}(${args}))`, role, uid);
    return out ? JSON.parse(out) : null;
  }
  ident(table);
  if (method === "GET") {
    const cols = (params.get("select") || "*").split(",").map((c) => c === "deals(title)" ? `(select json_build_object('title', x.title) from public.deals x where x.id = t.deal_id) as deals` : c === "*" ? "t.*" : "t." + ident(c)).join(",");
    const order = params.get("order") ? "order by " + params.get("order").split(",").map((o) => { const [c, d = "asc", n] = o.split("."); return `${ident(c)} ${d === "desc" ? "desc" : "asc"}${n === "nullsfirst" ? " nulls first" : ""}`; }).join(",") : "";
    return rows(`select coalesce(json_agg(z),'[]') from (select ${cols} from public.${table} t ${where(table, params)} ${order} limit ${Number(params.get("limit") || 1000)} offset ${Number(params.get("offset") || 0)}) z`, role, uid);
  }
  let q;
  if (method === "POST") { const k = Object.keys(body).map(ident).join(","); q = `insert into public.${table}(${k}) select ${k} from jsonb_populate_record(null::public.${table}, ${lit(body)}::jsonb)`; }
  if (method === "PATCH") { const k = Object.keys(body).map(ident).join(","); q = `update public.${table} set (${k}) = row(${Object.keys(body).map((c) => "r." + c).join(",")}) from jsonb_populate_record(null::public.${table}, ${lit(body)}::jsonb) r ${where(table, params).replace(/where (.*)/s, "where $1") }`; q = q.replace(/where (\w+) /, `where public.${table}.$1 `); }
  if (method === "DELETE") q = `delete from public.${table} ${where(table, params)}`;
  if (prefer?.includes("representation")) return rows(`with w as (${q} returning ${method === "PATCH" ? `public.${table}.*` : "*"}) select coalesce(json_agg(w),'[]') from w`, role, uid);
  sql(q, role, uid); return null;
}

// ---- fakes for external services ----
export const fake = { telegram: [], telegramMode: "ok", gemini: 0, geminiMode: "ok", pages: {} };
const pool = "offer details readers should check official page before acting because information can change source states limited access students learners people who want practical help today plan steps account online form eligibility remains unverified unless listed clearly by provider".split(" ");
let seed = 1;
const rnd = () => (seed = (seed * 48271) % 2147483647);
const sentence = (n) => { const w = Array.from({ length: n }, () => pool[rnd() % pool.length]); return w.join(" ").replace(/^./, (c) => c.toUpperCase()) + "."; };
export function fakeArticle(short = false) {
  const n = short ? 0.3 : 1, s = (x) => sentence(Math.max(3, Math.round(x * n)));
  return { title: "Python basics course: what the source says", meta_description: "What is offered and how to join.", summary: "A free Python basics course described by the provider.", intro: s(45),
    sections: ["What is offered", "Features", "Benefits", "Eligibility", "Validity and terms"].map((h) => ({ heading: h, paragraphs: [s(36), s(32)], bullets: [] })),
    steps: [s(12), s(12), s(12)], faqs: [1, 2, 3, 4].map(() => ({ q: s(8), a: s(24) })), verdict: s(35) };
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === "string" ? input : input.url ?? input.href);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  if (u.hostname === "127.0.0.1") return realFetch(input, init);
  if (u.hostname === "generativelanguage.googleapis.com") { fake.gemini++; return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fakeArticle(fake.geminiMode === "short")) }] } }] }); }
  if (u.hostname === "api.telegram.org") {
    const method = u.pathname.split("/").pop();
    if (method === "getMe") return json({ ok: true, result: { id: 1, username: "test_bot" } });
    if (method === "getChatMember") return json({ ok: true, result: { status: "administrator", can_post_messages: true } });
    if (fake.telegramMode === "429") return json({ ok: false, parameters: { retry_after: 30 } }, 429);
    if (fake.telegramMode === "network") throw new Error("connection reset");
    fake.telegram.push(JSON.parse(init.body)); return json({ ok: true, result: { message_id: 100 + fake.telegram.length } });
  }
  const page = fake.pages[u.hostname + u.pathname];
  if (page) return new Response(page.body, { status: page.status ?? 200 });
  if (u.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /private/", { status: 200 });
  return new Response("not found", { status: 404 });
};

export const ANON = "test-anon-key", SERVICE = "test-service-key", ADMIN = { email: "admin@example.com", password: "correct-horse-battery" };
export async function start({ dist, port = 54330 }) {
  Object.assign(process.env, { SUPABASE_URL: `http://127.0.0.1:${port}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE, CRON_SECRET: "cron-secret-for-tests-0123456789", GEMINI_API_KEY: "fake", TELEGRAM_BOT_TOKEN: "123:fake", TELEGRAM_CHAT_ID: "@deal_khoj", SITE_URL: "https://dealkhoj.test", TELEGRAM_SKIP_PAGE_CHECK: "true", TELEGRAM_GAP_MS: "1", RETRY_BASE_MS: "1" });
  const h = await import("../supabase/functions/_shared/handlers.ts");
  const functions = { scan: h.scanHandler, "generate-article": h.generateHandler, "telegram-publish": h.telegramHandler, "verify-deal": h.verifyHandler, automation: h.automationHandler };
  const uidOf = (token) => token?.startsWith("user:") ? token.slice(5) : null;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const send = (status, body, type = "application/json") => { res.writeHead(status, { "Content-Type": type }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : body === null ? "" : JSON.stringify(body)); };
    const chunks = []; for await (const c of req) chunks.push(c); const text = Buffer.concat(chunks).toString();
    try {
      const body = text ? JSON.parse(text) : undefined, token = req.headers.authorization?.slice(7), uid = uidOf(token);
      if (u.pathname === "/auth/v1/token") {
        const id = u.searchParams.get("grant_type") === "password" ? sql(`select id from auth.users where email=${lit(body.email)} and password=${lit(body.password)}`) : body.refresh_token.slice(8);
        return id ? send(200, { access_token: "user:" + id, refresh_token: "refresh:" + id, expires_in: 3600, user: { id, email: body.email } }) : send(400, { error_description: "Invalid login credentials" });
      }
      if (u.pathname === "/auth/v1/user") { if (!uid) return send(401, {}); if (req.method === "PUT") sql(`update auth.users set password=${lit(body.password)} where id=${lit(uid)}`); return send(200, { id: uid }); }
      if (u.pathname === "/auth/v1/logout") return send(204, null);
      if (u.pathname.startsWith("/rest/v1/")) {
        const key = req.headers.apikey, role = uid ? "authenticated" : token === SERVICE || (!token && key === SERVICE) ? "service_role" : key === ANON ? "anon" : null;
        if (!role) return send(401, { message: "bad key" });
        const out = rest(req.method, u.pathname.slice(9), u.searchParams, body, role, uid, req.headers.prefer);
        return send(200, out === null ? null : JSON.stringify(out));
      }
      if (u.pathname.startsWith("/functions/v1/")) {
        const r = await functions[u.pathname.split("/").pop()](new Request(`http://x${u.pathname}`, { method: req.method, headers: req.headers, body: ["GET", "OPTIONS"].includes(req.method) ? undefined : text }));
        return send(r.status, await r.text());
      }
      let file = join(dist, decodeURIComponent(u.pathname)); if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      const found = existsSync(file); if (!found) file = join(dist, "404.html");
      return send(found ? 200 : 404, readFileSync(file), { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".txt": "text/plain" }[extname(file)] ?? "application/octet-stream");
    } catch (e) { send(e.status ?? 500, { message: e.message }); }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return server;
}
