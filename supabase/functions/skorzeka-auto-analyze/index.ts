import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const MODEL = "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic";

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
    const horizon = new Date(now.getTime() + 14 * 86400000);
    const { data: fixtures, error } = await db.from("matches")
      .select("id,kickoff_at,status").eq("status", "scheduled")
      .gt("kickoff_at", now.toISOString()).lt("kickoff_at", horizon.toISOString())
      .order("kickoff_at", { ascending: true }).limit(1000);
    if (error) throw new Error("Yaklaşan maçlar alınamadı: " + error.message);

    const ids = (fixtures || []).map((m: any) => m.id);
    const analyzed = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error: analysisError } = await db.from("analysis_runs")
        .select("match_id").eq("model_name", MODEL).in("match_id", ids.slice(i, i + 200));
      if (analysisError) throw new Error("Mevcut analizler kontrol edilemedi: " + analysisError.message);
      for (const row of data || []) analyzed.add(row.match_id);
    }

    const missing = (fixtures || []).filter((m: any) => !analyzed.has(m.id));
    const batch = missing.slice(0, 100);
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
        horizon_days: 14, upcoming_matches_checked: (fixtures || []).length,
        already_analyzed: analyzed.size, missing_analysis: missing.length,
        attempted_this_run: batch.length, analyses_created: created,
        remaining_for_next_run: Math.max(0, missing.length - batch.length), failures
      },
      error_message: failures.length ? failures.map(f => f.error).join("; ").slice(0, 1500) : null
    }).eq("id", syncRun.id);

    return json({
      ok: true, upcoming_matches_checked: (fixtures || []).length,
      already_analyzed: analyzed.size, missing_analysis: missing.length,
      attempted_this_run: batch.length, analyses_created: created,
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
