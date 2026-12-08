import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const MODEL = "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic";
const candidates = [
  { name: "default_210d", half_life_days: 210, regularization: 0.18, min_team_sample_shrinkage: 8, season_form_half_life_matches: 3, max_season_blend: 0.75 },
  { name: "faster_150d", half_life_days: 150, regularization: 0.18, min_team_sample_shrinkage: 8, season_form_half_life_matches: 3, max_season_blend: 0.75 },
  { name: "slower_300d", half_life_days: 300, regularization: 0.18, min_team_sample_shrinkage: 8, season_form_half_life_matches: 3, max_season_blend: 0.75 },
  { name: "stronger_shrinkage", half_life_days: 210, regularization: 0.24, min_team_sample_shrinkage: 12, season_form_half_life_matches: 4, max_season_blend: 0.65 }
];
const aggregate = (v: any) => {
  const values = [v?.one_x_two?.brier, v?.over_under_2_5?.brier, v?.both_teams_to_score?.brier].map(Number);
  return values.every(Number.isFinite) ? values.reduce((a,b)=>a+b,0)/values.length : null;
};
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
  const { data: run, error: runError } = await db.from("data_sync_runs").insert({ source: "v7_model_training", status: "running" }).select("id").single();
  if (runError || !run) return json({ error: "Model eğitim kaydı açılamadı: " + (runError?.message || "unknown") }, 500);
  try {
    const reports: any[] = [];
    for (const candidate of candidates) {
      const response = await fetch(url + "/functions/v1/skorzeka-backtest-v7", {
        method: "POST",
        headers: { "Content-Type": "application/json", "apikey": service, "Authorization": "Bearer " + service, "x-cron-secret": supplied },
        body: JSON.stringify({ window_size: 250, batch_size: 75, ...candidate })
      });
      const report = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Aday test başarısız (" + candidate.name + "): " + String(report?.error || response.status).slice(0, 400));
      const score = aggregate(report.v7);
      const baseline = aggregate(report.league_baseline);
      if (score === null || !report.v7?.one_x_two?.samples || report.v7.one_x_two.samples < 75) {
        throw new Error("Aday testinde yeterli bağımsız doğrulama örneği yok: " + candidate.name);
      }
      reports.push({ name: candidate.name, parameters: candidate, aggregate_brier: Number(score.toFixed(6)), baseline_aggregate_brier: baseline === null ? null : Number(baseline.toFixed(6)), markets: report.v7, league_baseline: report.league_baseline, validation_matches: report.v7.one_x_two.samples, training_matches: report.training_period_matches });
    }
    const baseline = reports.find(x => x.name === "default_210d");
    const eligible = reports.filter(x => x.validation_matches >= 75 && x.aggregate_brier !== null &&
      x.markets.one_x_two.brier <= baseline.markets.one_x_two.brier + 0.005 &&
      x.markets.over_under_2_5.brier <= baseline.markets.over_under_2_5.brier + 0.005 &&
      x.markets.both_teams_to_score.brier <= baseline.markets.both_teams_to_score.brier + 0.005);
    eligible.sort((a,b)=>a.aggregate_brier-b.aggregate_brier);
    const best = eligible[0] || baseline;
    const selected = best.aggregate_brier <= baseline.aggregate_brier - 0.002 ? best : baseline;
    const baselineAggregate = baseline.baseline_aggregate_brier;
    const details = {
      selected_parameters: selected.parameters,
      selected_candidate: selected.name,
      default_candidate: baseline.name,
      candidate_reports: reports,
      selection_rule: "Chronological 70/30 holdout, 75 later fixtures. A candidate is selected only if aggregate Brier improves by at least 0.002 over the default and no market worsens by more than 0.005. Otherwise safe defaults remain active.",
      validation_window_matches: 250,
      holdout_matches: selected.validation_matches,
      note: "Historical tests use only same-league matches available before each target kickoff; no future results are included."
    };
    const { error: configError } = await db.from("model_runtime_config").upsert({
      model_name: MODEL, active_team_weight: 1,
      training_samples: selected.training_matches || 0,
      validation_samples: selected.validation_matches,
      validation_brier: selected.aggregate_brier,
      baseline_validation_brier: baselineAggregate,
      status: selected.name === baseline.name ? "baseline_guard" : "candidate_selected",
      details, updated_at: new Date().toISOString()
    }, { onConflict: "model_name" });
    if (configError) throw new Error("Güvenli model parametreleri kaydedilemedi: " + configError.message);
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: "success",
      events_seen: 250, events_updated: 1, details, error_message: null
    }).eq("id", run.id);
    return json({ ok: true, model: MODEL, selected_candidate: selected.name, selected_parameters: selected.parameters, validation_samples: selected.validation_matches, selected_brier: selected.aggregate_brier, default_brier: baseline.aggregate_brier, reports });
  } catch (error) {
    await db.from("data_sync_runs").update({ finished_at: new Date().toISOString(), status: "failed", error_message: String(error).slice(0, 2000) }).eq("id", run.id);
    return json({ error: String(error) }, 500);
  }
});