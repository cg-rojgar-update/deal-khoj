const C = window.DK_CONFIG;
export const configured = !!(C.supabaseUrl && C.supabaseKey);
export async function api(path, { method = "GET", body } = {}) {
  if (!configured) throw new Error("Supabase is not configured");
  const headers = { apikey: C.supabaseKey, "Content-Type": "application/json" };
  if (!C.supabaseKey.startsWith("sb_")) headers.Authorization = `Bearer ${C.supabaseKey}`;
  const r = await fetch(`${C.supabaseUrl}/rest/v1/${path}`, { method, headers, body: body && JSON.stringify(body), keepalive: method === "POST" });
  const text = await r.text();
  if (!r.ok) throw new Error(text);
  return text ? JSON.parse(text) : null;
}
export async function loadAll() {
  const [deals, categories, settings] = await Promise.all([
    api("public_deals?select=*&order=published_at.desc&limit=500"), api("public_categories?select=*&order=sort_order.asc"), api("public_settings?select=key,value"),
  ]);
  return { deals, categories, settings: Object.fromEntries(settings.map((s) => [s.key, s.value])) };
}
