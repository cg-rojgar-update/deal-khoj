import { handler, HttpError, isUuid, redact, rpc, select, update } from "./core.ts";
import { generateArticle } from "./article.ts";
import { scan, writePendingArticles, officialDomains } from "./scanner.ts";
import { chatId, dispatchTelegram, siteUrl, telegramApi, triggerRebuild } from "./telegram.ts";
import { safeFetch } from "./net.ts";
import { hostAllowed, parsePage } from "./text.ts";

const need = (id: unknown) => { if (!isUuid(id)) throw new HttpError(400, "a valid id is required"); return id; };

export const scanHandler = handler(async (b, who) => {
  const results = await scan({ sourceId: b.source_id ? need(b.source_id) : undefined, trigger: who === "cron" ? "scheduled" : "manual" });
  const articles = b.skip_articles ? [] : await writePendingArticles();
  return { results, articles };
});

export const generateHandler = handler(async (b) => await generateArticle(need(b.deal_id), { style: b.style, language: b.language }));

/** Rechecks the official link. An admin may confirm a domain the system cannot confirm itself. */
export async function verifyDeal(dealId: string, confirmOfficial: boolean) {
  const deal = (await select("deals", `select=*&id=eq.${dealId}`))[0];
  if (!deal) throw new HttpError(404, "offer not found");
  let status: number | null = null, note = "", finalUrl = deal.official_url, expires: string | undefined;
  try {
    const r = await safeFetch(deal.official_url); status = r.status; finalUrl = r.url;
    if (r.status === 200) expires = parsePage(r.text, r.url).expires;
  } catch (e) { note = redact((e as Error).message); }
  const source = deal.source_id ? (await select("deal_sources", `select=*&id=eq.${deal.source_id}`))[0] : null;
  const official = confirmOfficial || (source ? hostAllowed(finalUrl, officialDomains(source)) : false);
  // A site that blocks bots can only be verified by a person who opened it and confirmed.
  const ok = official && (status === 200 || (confirmOfficial && status === null && /restricted|CAPTCHA|robots/.test(note)));
  if (!note) note = status !== 200 ? `page returned HTTP ${status}` : official ? `verified${confirmOfficial ? " (domain confirmed by admin)" : ""}` : "reachable, but an admin must confirm this is the official domain";
  else if (ok) note = `confirmed manually by admin; automated check: ${note}`;
  if (expires && expires !== deal.expires_at) note += `; the page now states expiry ${expires.slice(0, 10)}`;
  const keepVerified = !ok && ["published", "scheduled"].includes(deal.status);
  const patch: any = { url_status: status, verification_notes: note };
  if (!keepVerified) patch.url_verified = ok;
  if (ok) patch.last_verified_at = new Date().toISOString();
  if (!deal.expires_at && expires) patch.expires_at = expires;
  await update("deals", `id=eq.${dealId}`, patch);
  return { ok, status, note };
}
export const verifyHandler = handler(async (b, who) => await verifyDeal(need(b.deal_id), who === "admin" && b.confirm_official === true));

export const telegramHandler = handler(async (b) => {
  if (b.action === "test") {
    const me = await telegramApi("getMe", {});
    if (!me.data?.ok) throw new HttpError(400, `bot token rejected: ${me.data?.description ?? me.status}`);
    const member = await telegramApi("getChatMember", { chat_id: chatId(), user_id: me.data.result.id });
    const m = member.data?.result;
    return { bot: me.data.result.username, chat: chatId(), status: m?.status ?? member.data?.description, can_post: m?.status === "creator" || m?.can_post_messages === true, site_url: siteUrl() };
  }
  const rebuild = b.rebuild ? await triggerRebuild() : undefined;
  return { rebuild, results: await dispatchTelegram({ dealId: b.deal_id ? need(b.deal_id) : undefined }) };
});

export const automationHandler = handler(async () => {
  const out: any = {}, started = Date.now();
  const step = async (name: string, fn: () => Promise<unknown>) => { try { out[name] = await fn(); } catch (e) { out[name] = { error: redact((e as Error).message) }; } };
  await step("maintenance", () => rpc("run_maintenance"));
  if (out.maintenance?.published || out.maintenance?.expired) await step("rebuild", triggerRebuild);
  await step("telegram", () => dispatchTelegram());
  await step("scan", () => scan({ trigger: "scheduled", limit: 2 }));
  // Stay inside Edge Function time limits: slow scans push article writing to the next run.
  if (Date.now() - started < 40000) await step("articles", () => writePendingArticles(1));
  if (Date.now() - started < 100000) await step("recheck", async () => {
    // Recheck the three published links verified longest ago (at most daily each).
    const before = new Date(Date.now() - 86400e3).toISOString();
    const rows = await select("deals", `select=id&status=eq.published&last_verified_at=lt.${before}&order=updated_at.asc&limit=3`);
    const res = [];
    for (const d of rows) res.push({ id: d.id, ...(await verifyDeal(d.id, false)) });
    return res;
  });
  out.failed = Object.entries(out).filter(([, v]: any) => v?.error).map(([k]) => k);
  return out;
});
