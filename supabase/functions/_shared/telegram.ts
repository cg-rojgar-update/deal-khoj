// Telegram publishing. A message is only retried automatically when Telegram clearly did not accept it.
import { env, HttpError, redact, rpc, select, setting, update } from "./core.ts";

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const siteUrl = () => {
  const s = env("SITE_URL").replace(/\/+$/, "");
  if (!s.startsWith("https://")) throw new HttpError(400, "SITE_URL secret is not configured");
  return s;
};
export const dealUrl = (slug: string) => `${siteUrl()}/deal/${slug}/`;
const clip = (s: string, n: number) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";

export function buildMessage(deal: any, category: any, extraTags = "") {
  const money = (n: number) => `${deal.currency === "INR" ? "₹" : deal.currency + " "}${Number(n).toLocaleString("en-IN")}`;
  const lines = [`${category.icon} <b>${escapeHtml(clip(deal.title, 150))}</b>`, "", `📂 ${escapeHtml(category.name)}`];
  if (deal.offer_type === "free") lines.push("🆓 <b>Free offer</b> (conditions in the article)");
  if (deal.discount_label) lines.push(`🔖 ${escapeHtml(deal.discount_label)}`);
  if (deal.price != null && Number(deal.price) > 0) lines.push(`💰 ${escapeHtml(money(deal.price))}${deal.original_price != null ? ` <s>${escapeHtml(money(deal.original_price))}</s>` : ""}`);
  if (deal.coupon_code) lines.push(`🎟️ Code: <code>${escapeHtml(deal.coupon_code)}</code>`);
  lines.push("", escapeHtml(clip(deal.summary, 300)), "");
  lines.push(deal.expires_at ? `⏳ Valid till: ${new Date(deal.expires_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}` : "⏳ Validity: not confirmed, check the official page");
  if (deal.affiliate_url) lines.push("ℹ️ Affiliate link on the article page");
  if (deal.is_sponsored) lines.push("📣 Sponsored");
  lines.push("", `👉 <a href="${escapeHtml(dealUrl(deal.slug) + "?utm_source=telegram")}">Read details &amp; claim</a>`, "", escapeHtml([category.hashtag, extraTags].filter(Boolean).join(" ")));
  return lines.join("\n");
}

export async function telegramApi(method: string, body: unknown) {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) throw new HttpError(400, "TELEGRAM_BOT_TOKEN is not configured in Supabase secrets");
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) as any };
}
export const chatId = () => env("TELEGRAM_CHAT_ID") || "@deal_khoj";

const MAX_ATTEMPTS = 5, PAGE_WAIT_HOURS = 6;
const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

export async function dispatchTelegram(opts: { dealId?: string; limit?: number } = {}) {
  // Check configuration before claiming, so missing secrets never consume attempts.
  siteUrl(); if (!env("TELEGRAM_BOT_TOKEN")) throw new HttpError(400, "TELEGRAM_BOT_TOKEN is not configured in Supabase secrets");
  const jobs = await rpc("claim_telegram", { p_limit: opts.limit ?? 5, p_deal: opts.dealId ?? null });
  const out: any[] = [];
  const extra = (await setting("telegram")).extra_hashtags ?? "";
  for (const job of jobs) {
    const done = async (patch: any) => { await update("telegram_publications", `id=eq.${job.id}`, patch); out.push({ id: job.id, deal_id: job.deal_id, status: patch.status, note: patch.last_error ?? undefined }); };
    let sent = false;
    try {
      const deal = (await select("deals", `select=*&id=eq.${job.deal_id}`))[0];
      const category = (await select("deal_categories", `select=*&id=eq.${deal.category_id}`))[0];
      // The link must work when readers tap it, so wait for the static page to be deployed.
      if (env("TELEGRAM_SKIP_PAGE_CHECK") !== "true") {
        const live = await fetch(dealUrl(deal.slug), { signal: AbortSignal.timeout(10000) }).then(async (r) => { await r.body?.cancel(); return r.ok; }).catch(() => false);
        if (!live) {
          const tooLong = Date.now() - new Date(job.created_at).getTime() > PAGE_WAIT_HOURS * 3600e3;
          await done({ status: tooLong ? "failed" : "pending", attempts: job.attempts - 1, next_attempt_at: later(120), last_error: tooLong ? "article page never went live; check the site deploy" : "waiting for the article page to be deployed" });
          continue;
        }
      }
      const text = buildMessage(deal, category, extra);
      sent = true;
      const { status, data } = await telegramApi("sendMessage", { chat_id: chatId(), text, parse_mode: "HTML", link_preview_options: { is_disabled: false, url: dealUrl(deal.slug) } });
      if (data?.ok) await done({ status: "sent", chat_id: chatId(), message_id: data.result.message_id, sent_at: new Date().toISOString(), last_error: null });
      else if (status === 429) await done({ status: job.attempts >= MAX_ATTEMPTS ? "failed" : "pending", next_attempt_at: later((data?.parameters?.retry_after ?? 60) + 1), last_error: "rate limited by Telegram" });
      else if (status >= 400 && status < 500) await done({ status: "failed", last_error: redact(`Telegram ${status}: ${data?.description ?? "rejected"}`) });
      else await done({ status: "unknown", last_error: `Telegram HTTP ${status}: delivery unclear, check the channel before resending` });
    } catch (e) {
      const msg = redact((e as Error).message);
      if (sent) await done({ status: "unknown", last_error: `delivery unclear, check the channel before resending (${msg})` });
      else await done({ status: job.attempts >= MAX_ATTEMPTS ? "failed" : "pending", next_attempt_at: later(60 * 2 ** job.attempts), last_error: msg });
    }
    await new Promise((s) => setTimeout(s, Number(env("TELEGRAM_GAP_MS") || 1100)));
  }
  return out;
}

/** Asks GitHub Actions to rebuild the static site. Optional: the hourly schedule also rebuilds. */
export async function triggerRebuild(): Promise<string> {
  const repo = env("GITHUB_REPO"), token = env("GITHUB_DISPATCH_TOKEN");
  if (!repo || !token) return "not configured";
  const r = await fetch(`https://api.github.com/repos/${repo}/dispatches`, { method: "POST", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "DealKhoj" }, body: JSON.stringify({ event_type: "rebuild-site" }) });
  await r.body?.cancel();
  return r.ok ? "requested" : `failed (HTTP ${r.status})`;
}
