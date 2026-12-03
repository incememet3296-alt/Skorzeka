import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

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
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const authClient = createClient(url, anon, {
      auth: { persistSession: false },
      global: { headers: { Authorization: "Bearer " + token } }
    });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
  }

  const { data: apiKey, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
  if (keyError || typeof apiKey !== "string" || !apiKey) {
    return json({ error: "Canlı skor için OpenFoot API anahtarı bulunamadı." }, 503);
  }

  const { data: run, error: runError } = await db.from("data_sync_runs")
    .insert({ source: "openfoot_live", status: "running" })
    .select("id").single();
  if (runError || !run) return json({ error: "Canlı güncelleme kaydı açılamadı." }, 500);

  try {
    const response = await fetch("https://openfootapi.com/v1/matches?status=live", {
      headers: { "Accept": "application/json", "Authorization": "Bearer " + apiKey }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload?.error?.message || payload?.message || ("HTTP " + response.status);
      throw new Error("OpenFoot canlı skor isteği başarısız: " + detail);
    }

    const liveMatches = Array.isArray(payload.data) ? payload.data : [];
    let updated = 0, unmatched = 0;
    const errors: string[] = [];
    for (const item of liveMatches) {
      if (!item?.id) continue;
      const externalId = "openfoot:" + item.id;
      const { data: existing, error: findError } = await db.from("matches")
        .select("id,source_payload").eq("external_id", externalId).maybeSingle();
      if (findError) {
        errors.push("Maç eşleştirme hatası: " + findError.message);
        continue;
      }
      if (!existing) { unmatched++; continue; }

      const rawStatus = String(item.status || "live").toLowerCase();
      const period = String(item.period || item.statusDetail || "").toUpperCase();
      const status = period === "HT" || rawStatus === "halftime" ? "halftime" : "live";
      const homeScore = Number.isInteger(item.homeScore) ? item.homeScore
        : Number.isInteger(item.score?.home) ? item.score.home : null;
      const awayScore = Number.isInteger(item.awayScore) ? item.awayScore
        : Number.isInteger(item.score?.away) ? item.score.away : null;
      const minuteValue = Number(item.minute ?? item.clock?.minute);
      const minute = Number.isFinite(minuteValue) && minuteValue >= 0 && minuteValue <= 150
        ? Math.floor(minuteValue) : null;
      const sourcePayload = {
        ...(existing.source_payload || {}),
        live: item,
        live_synced_at: new Date().toISOString()
      };
      const { error: updateError } = await db.from("matches").update({
        status, home_score: homeScore, away_score: awayScore, minute, source_payload: sourcePayload
      }).eq("id", existing.id);
      if (updateError) errors.push("Skor güncellenemedi: " + updateError.message);
      else updated++;
    }

    const status = errors.length ? (updated ? "partial" : "failed") : "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status,
      events_seen: liveMatches.length, events_inserted: 0, events_updated: updated,
      details: {
        unmatched, errors,
        provider_plan: payload.meta?.access?.plan || "unknown",
        note: "Canlı skor ve dakika güncellenir. Olay, kadro ve xG verileri ayrı Developer plan özellikleridir."
      },
      error_message: errors.length ? errors.join(" | ").slice(0, 2000) : null
    }).eq("id", run.id);

    return json({
      ok: errors.length === 0, status, live_matches_seen: liveMatches.length,
      matches_updated: updated, unmatched,
      plan: payload.meta?.access?.plan || null,
      message: updated + " canlı maç güncellendi."
    });
  } catch (error) {
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: "failed",
      error_message: String(error).slice(0, 2000)
    }).eq("id", run.id);
    return json({ error: String(error) }, 502);
  }
});
