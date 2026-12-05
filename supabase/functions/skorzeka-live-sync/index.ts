import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const asInt = (v: any) => Number.isInteger(v) && v >= 0 ? v : null;
const scoreOf = (item: any, side: "home" | "away") =>
  asInt(side === "home" ? item.homeScore : item.awayScore) ??
  asInt(item.score?.[side]) ??
  asInt(item.fullTimeScore?.[side]) ??
  null;
const normalizedStatus = (item: any) => {
  const raw = String(item.status || item.statusDetail || item.period || "").toLowerCase().trim();
  const detail = String(item.statusDetail || item.period || "").toLowerCase().trim();
  if (["postponed", "cancelled", "canceled", "abandoned", "suspended"].includes(raw)) return raw === "canceled" ? "cancelled" : raw;
  if (["finished", "completed", "ended", "ft", "full_time", "full-time", "aet", "after_extra_time", "pen", "after_penalties"].includes(raw) ||
      ["ft", "full time", "aet", "after extra time", "pen", "after penalties"].includes(detail)) return "finished";
  if (["live", "in_progress", "in progress", "1h", "2h", "ht", "halftime", "half_time"].includes(raw) ||
      ["1h", "2h", "ht", "halftime", "half_time"].includes(detail)) return raw === "ht" || raw === "halftime" || raw === "half_time" || detail === "ht" ? "halftime" : "live";
  if (["scheduled", "not_started", "timed", "ns"].includes(raw)) return "scheduled";
  return null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);
  const db = createClient(url, service, { auth: { persistSession: false } });
  const cronSecret = req.headers.get("x-cron-secret") || "";
  const { data: cronVerified } = cronSecret
    ? await db.rpc("skorzeka_verify_cron_secret", { p_secret: cronSecret })
    : { data: false };
  if (cronVerified !== true) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const authClient = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
  }
  const { data: apiKey, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
  if (keyError || typeof apiKey !== "string" || !apiKey) return json({ error: "Canlı ve biten maç sonuçları için OpenFoot API anahtarı bulunamadı." }, 503);
  const { data: run, error: runError } = await db.from("data_sync_runs")
    .insert({ source: "openfoot_results", status: "running" }).select("id").single();
  if (runError || !run) return json({ error: "Sonuç güncelleme kaydı açılamadı." }, 500);
  try {
    const dates: string[] = [];
    for (let offset = 3; offset >= 0; offset--) {
      const d = new Date(Date.now() - offset * 86400000);
      dates.push(d.toISOString().slice(0, 10));
    }
    const all = new Map<string, any>();
    const errors: string[] = [];
    let liveSeen = 0;
    const headers = { "Accept": "application/json", "Authorization": "Bearer " + apiKey };
    const liveResponse = await fetch("https://openfootapi.com/v1/matches?status=live", { headers, signal: AbortSignal.timeout(20000) });
    const livePayload = await liveResponse.json().catch(() => ({}));
    if (liveResponse.ok && Array.isArray(livePayload.data)) {
      liveSeen = livePayload.data.length;
      for (const item of livePayload.data) if (item?.id) all.set(String(item.id), item);
    } else errors.push("Canlı maç sorgusu: HTTP " + liveResponse.status);
    for (const date of dates) {
      const response = await fetch("https://openfootapi.com/v1/matches?date=" + encodeURIComponent(date), { headers, signal: AbortSignal.timeout(20000) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        errors.push(date + " sonuç sorgusu: HTTP " + response.status);
        continue;
      }
      for (const item of Array.isArray(payload.data) ? payload.data : []) if (item?.id) all.set(String(item.id), item);
    }
    let updated = 0, finishedUpdated = 0, unmatched = 0, ignored = 0;
    for (const item of all.values()) {
      const externalId = "openfoot:" + item.id;
      const { data: existing, error: findError } = await db.from("matches")
        .select("id,source_payload,status,home_score,away_score").eq("external_id", externalId).maybeSingle();
      if (findError) { errors.push("Maç eşleştirme: " + findError.message); continue; }
      if (!existing) { unmatched++; continue; }
      const status = normalizedStatus(item);
      const homeScore = scoreOf(item, "home");
      const awayScore = scoreOf(item, "away");
      if (!status) { ignored++; continue; }
      if (status === "finished" && (homeScore === null || awayScore === null)) {
        errors.push("Bitiş durumu var ancak skor eksik; maç güvenlik için sonuçlandırılmadı: " + externalId);
        continue;
      }
      const patch: any = {
        status,
        source_payload: {
          ...(existing.source_payload || {}),
          result_sync: item,
          result_synced_at: new Date().toISOString(),
          result_provider: "openfoot"
        },
        updated_at: new Date().toISOString()
      };
      if (homeScore !== null) patch.home_score = homeScore;
      if (awayScore !== null) patch.away_score = awayScore;
      const minuteValue = Number(item.minute ?? item.clock?.minute);
      if (Number.isFinite(minuteValue) && minuteValue >= 0 && minuteValue <= 150) patch.minute = Math.floor(minuteValue);
      const { error: updateError } = await db.from("matches").update(patch).eq("id", existing.id);
      if (updateError) errors.push("Maç güncellenemedi: " + updateError.message);
      else {
        updated++;
        if (status === "finished") finishedUpdated++;
      }
    }
    const finalStatus = errors.length ? (updated ? "partial" : "failed") : "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: finalStatus,
      events_seen: all.size, events_inserted: 0, events_updated: updated,
      details: { dates_checked: dates, live_matches_seen: liveSeen, finished_matches_updated: finishedUpdated, unmatched, ignored, errors, provider: "OpenFoot" },
      error_message: errors.length ? errors.join(" | ").slice(0, 2000) : null
    }).eq("id", run.id);
    return json({ ok: errors.length === 0, status: finalStatus, dates_checked: dates, provider_matches_seen: all.size, live_matches_seen: liveSeen, matches_updated: updated, finished_matches_updated: finishedUpdated, unmatched, ignored, errors });
  } catch (error) {
    await db.from("data_sync_runs").update({ finished_at: new Date().toISOString(), status: "failed", error_message: String(error).slice(0, 2000) }).eq("id", run.id);
    return json({ error: String(error) }, 502);
  }
});