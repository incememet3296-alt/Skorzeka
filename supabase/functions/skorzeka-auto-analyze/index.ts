import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const MODEL = "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic";
const DAY_MS = 86400000;
const BATCH_SIZE = 10;

// The weekly analysis window follows the user's Turkey calendar (Monday 00:00
// through next Monday 00:00), while database timestamps remain UTC.
function turkeyWeekBounds(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find(p => p.type === type)?.value);
  const localMidnightAsUtc = Date.UTC(value("year"), value("month") - 1, value("day")) - 3 * 60 * 60 * 1000;
  const weekday = new Date(localMidnightAsUtc + 3 * 60 * 60 * 1000).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  const start = new Date(localMidnightAsUtc - daysSinceMonday * DAY_MS);
  return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);
  const db = createClient(url, service, { auth: { persistSession: false } });

  const supplied = req.headers.get("x-cron-secret") || "";
  const { data: verified, error: verifyError } = await db.rpc("skorzeka_verify_cron_secret", { p_secret: supplied });
  if (verifyError || verified !== true) return json({ error: "Cron yetkisi doğrulanamadı." }, 401);

  const { data: syncRun, error: syncError } = await db.from("data_sync_runs")
    .insert({ source: "automatic_match_analysis", status: "running" })
    .select("id").single();
  if (syncError || !syncRun) return json({ error: "Otomatik analiz çalışma kaydı açılamadı." }, 500);

  try {
    const now = new Date();
    const { start: weekStart, end: weekEnd } = turkeyWeekBounds(now);
    const { data: fixtures, error } = await db.from("matches")
      .select("id,kickoff_at,status").eq("status", "scheduled")
      .gte("kickoff_at", weekStart.toISOString())
      .gt("kickoff_at", now.toISOString())
      .lt("kickoff_at", weekEnd.toISOString())
      .order("kickoff_at", { ascending: true }).limit(500);
    if (error) throw new Error("Bu haftanın maçları alınamadı: " + error.message);

    const ids = (fixtures || []).map((m: any) => m.id);
    const analyzed = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error: analysisError } = await db.from("analysis_runs")
        .select("match_id").eq("model_name", MODEL).in("match_id", ids.slice(i, i + 100));
      if (analysisError) throw new Error("Mevcut analizler kontrol edilemedi: " + analysisError.message);
      for (const row of data || []) analyzed.add(row.match_id);
    }

    const missing = (fixtures || []).filter((m: any) => !analyzed.has(m.id));
    const batch = missing.slice(0, BATCH_SIZE);
    let created = 0;
    const failures: Array<{ match_id: string; error: string }> = [];
    for (const match of batch) {
      const response = await fetch(url + "/functions/v1/skorzeka-analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json", "apikey": service,
          "Authorization": "Bearer " + service, "x-cron-secret": supplied
        },
        body: JSON.stringify({ match_id: match.id })
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload?.analysis_id) created++;
      else failures.push({ match_id: match.id, error: String(payload?.error || "Analiz servisi başarısız (" + response.status + ")").slice(0, 300) });
    }

    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(),
      status: failures.length ? (created ? "partial" : "failed") : "success",
      events_seen: (fixtures || []).length, events_inserted: created, events_updated: 0,
      details: {
        window: "current_turkey_calendar_week", week_start: weekStart.toISOString(),
        week_end_exclusive: weekEnd.toISOString(), upcoming_matches_checked: (fixtures || []).length,
        already_analyzed: analyzed.size, missing_analysis: missing.length,
        batch_size: BATCH_SIZE, attempted_this_run: batch.length, analyses_created: created,
        remaining_for_next_run: Math.max(0, missing.length - batch.length), failures
      },
      error_message: failures.length ? failures.map(f => f.error).join("; ").slice(0, 1500) : null
    }).eq("id", syncRun.id);

    return json({
      ok: true, window: "current_turkey_calendar_week",
      week_start: weekStart.toISOString(), week_end_exclusive: weekEnd.toISOString(),
      upcoming_matches_checked: (fixtures || []).length,
      already_analyzed: analyzed.size, missing_analysis: missing.length,
      batch_size: BATCH_SIZE, attempted_this_run: batch.length, analyses_created: created,
      remaining_for_next_run: Math.max(0, missing.length - batch.length), failures
    });
  } catch (error) {
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: "failed",
      error_message: String(error).slice(0, 1500)
    }).eq("id", syncRun.id);
    return json({ error: String(error) }, 500);
  }
});
