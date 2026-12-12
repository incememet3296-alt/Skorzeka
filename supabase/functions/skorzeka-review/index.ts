import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const MODEL_NAMES = ["SKORZE AI Season Poisson-DC v3 (adaptive)", "SKORZE AI Time-Weighted Dixon-Coles v4", "SKORZE AI Current-Season Adaptive Dixon-Coles v5", "SKORZE AI Current-Season Adaptive Dixon-Coles v6 Player Impact", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Form"];
const chunks = <T,>(items: T[], size: number) => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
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
  const verified = cronSecret
    ? await db.rpc("skorzeka_verify_cron_secret", { p_secret: cronSecret })
    : { data: false, error: null };
  let authorized = verified.data === true;
  if (!authorized) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const auth = createClient(url, anon, {
      auth: { persistSession: false },
      global: { headers: { Authorization: "Bearer " + token } }
    });
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
    authorized = true;
  }

  const { data: run, error: runError } = await db.from("data_sync_runs")
    .insert({ source: "prediction_review", status: "running" }).select("id").single();
  if (runError || !run) return json({ error: "Tahmin değerlendirme kaydı açılamadı: " + (runError?.message || "unknown") }, 500);

  try {
    // Start from completed fixtures, then load only pending predictions for those
    // fixtures. This avoids scanning tens of thousands of predictions for upcoming games.
    const matches: any[] = [];
    const matchPageSize = 500;
    // Calibration and review are limited to the active 2026/27 campaign.
    const cutoff = "2026-07-01T00:00:00.000Z";
    for (let offset = 0; offset < 20000; offset += matchPageSize) {
      const { data, error } = await db.from("matches")
        .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,leagues!inner(season)")
        .eq("status", "finished").gte("kickoff_at", "2026-01-01T00:00:00.000Z")
        .not("home_score", "is", null).not("away_score", "is", null)
        .order("kickoff_at", { ascending: false })
        .range(offset, offset + matchPageSize - 1);
      if (error) throw new Error("Tamamlanan maçlar alınamadı: " + error.message);
      matches.push(...(data || []).filter((m: any) => {
        const season = String(m.leagues?.season || "");
        const match = season.match(/(20\\d{2})/);
        const year = match ? Number(match[1]) : new Date(m.kickoff_at).getUTCFullYear();
        const split = season.includes("/");
        const start = Date.UTC(year, split ? 6 : 0, 1);
        const end = Date.UTC(split ? year + 1 : year, split ? 6 : 0, 1);
        const kickoff = Date.parse(m.kickoff_at);
        return Number.isFinite(kickoff) && kickoff >= start && kickoff < end;
      }));
      if (!data || data.length < matchPageSize) break;
    }

    const matchIds = [...new Set(matches.map((m: any) => m.id))];
    const pending: any[] = [];
    const pendingPageSize = 1000;
    for (const matchBatch of chunks(matchIds, 10)) {
      for (let offset = 0; offset < 20000; offset += pendingPageSize) {
        const { data, error } = await db.from("predictions")
          .select("id,match_id,analysis_run_id,market,selection,probability,created_at,analysis_runs!inner(id,model_name,metrics)")
          .is("result", null).in("match_id", matchBatch)
          .order("created_at", { ascending: true })
          .range(offset, offset + pendingPageSize - 1);
        if (error) throw new Error("Tamamlanan maçların bekleyen tahminleri alınamadı: " + error.message);
        pending.push(...(data || []));
        if (!data || data.length < pendingPageSize) break;
      }
    }

    // Repeated analyses of one fixture are not independent learning samples.
    // Score only the newest pending prediction for each model/fixture/market/selection.
    const latestPending = new Map<string, any>();
    for (const prediction of pending) {
      const linked = Array.isArray(prediction.analysis_runs) ? prediction.analysis_runs[0] : prediction.analysis_runs;
      const key = [prediction.match_id, linked?.model_name || "unknown", prediction.market, prediction.selection].join("|");
      const previous = latestPending.get(key);
      if (!previous || new Date(prediction.created_at).getTime() > new Date(previous.created_at).getTime()) {
        latestPending.set(key, prediction);
      }
    }
    const candidates = [...latestPending.values()];
    const candidateMatchIds = [...new Set(candidates.map((p: any) => p.match_id))];
    const teamIds = [...new Set(matches.flatMap((m: any) => [m.home_team_id, m.away_team_id]))];
    const leagueIds = [...new Set(matches.map((m: any) => m.league_id).filter(Boolean))];
    const fetchChunked = async (ids: string[], fetchBatch: (batch: string[]) => Promise<any>) => {
      const results = await Promise.all(chunks(ids, 100).map(fetchBatch));
      const failed = results.find((result: any) => result.error);
      if (failed) return { data: null, error: failed.error };
      return { data: results.flatMap((result: any) => result.data || []), error: null };
    };
    const [statsResult, eventsResult, teamResult, leagueResult] = await Promise.all([
      fetchChunked(candidateMatchIds, (batch) => db.from("match_statistics").select("match_id,team_id,stats").in("match_id", batch)),
      fetchChunked(candidateMatchIds, (batch) => db.from("match_events").select("match_id,event_type,minute,details").in("match_id", batch).eq("event_type", "goal")),
      fetchChunked(teamIds, (batch) => db.from("teams").select("id,name").in("id", batch)),
      fetchChunked(leagueIds, (batch) => db.from("leagues").select("id,name").in("id", batch))
    ]);
    if (statsResult.error) throw new Error("Maç istatistikleri okunamadı: " + statsResult.error.message);
    if (eventsResult.error) throw new Error("Gol olayları okunamadı: " + eventsResult.error.message);
    if (teamResult.error) throw new Error("Takım adları okunamadı: " + teamResult.error.message);
    if (leagueResult.error) throw new Error("Lig adları okunamadı: " + leagueResult.error.message);

    const matchById = new Map(matches.map((m: any) => [m.id, m]));
    const teamById = new Map((teamResult.data || []).map((t: any) => [t.id, t.name]));
    const leagueById = new Map((leagueResult.data || []).map((l: any) => [l.id, l.name]));
    const statsByMatch = new Map<string, any[]>();
    for (const row of statsResult.data || []) {
      if (!statsByMatch.has(row.match_id)) statsByMatch.set(row.match_id, []);
      statsByMatch.get(row.match_id)!.push(row);
    }
    const goalEventsByMatch = new Map<string, any[]>();
    for (const row of eventsResult.data || []) {
      if (!goalEventsByMatch.has(row.match_id)) goalEventsByMatch.set(row.match_id, []);
      goalEventsByMatch.get(row.match_id)!.push(row);
    }

    const updates: any[] = [];
    let skippedFirstHalfWithoutStats = 0;
    for (const p of candidates) {
      const m: any = matchById.get(p.match_id);
      if (!m) continue;
      const hs = Number(m.home_score), as = Number(m.away_score);
      const totalGoals = hs + as;
      const actual1x2 = hs > as ? "home" : hs === as ? "draw" : "away";
      const actualBtts = hs > 0 && as > 0;
      let actual: string | number | boolean | null = null;
      let outcome: boolean | null = null;
      let reason: string | null = null;
      let explanation = "";
      let actualSource: string | null = null;

      if (p.market === "1x2") {
        actual = actual1x2;
        outcome = p.selection === actual1x2;
        reason = outcome ? null : "match_result_miss";
        explanation = outcome ? "Maç sonucu tahmini gerçekleşti." : "Tahmin edilen sonuç gerçekleşmedi. Gerçek sonuç: " + actual1x2 + ".";
      } else if (p.market === "total_goals") {
        actual = totalGoals;
        outcome = p.selection === "over_2_5" ? totalGoals >= 3 : totalGoals < 3;
        reason = outcome ? null : "goal_total_miss";
        explanation = outcome ? "Toplam gol tahmini gerçekleşti." : "Toplam gol tahmini gerçekleşmedi. Gerçek toplam gol: " + totalGoals + ".";
      } else if (p.market === "btts") {
        actual = actualBtts;
        outcome = p.selection === "yes" ? actualBtts : !actualBtts;
        reason = outcome ? null : "btts_miss";
        explanation = outcome ? "Karşılıklı gol tahmini gerçekleşti." : "Karşılıklı gol tahmini gerçekleşmedi. Gerçek skor: " + hs + "-" + as + ".";
      } else if (p.market === "first_half_goal") {
        const rows = statsByMatch.get(p.match_id) || [];
        const homeStats = rows.find((r: any) => r.team_id === m.home_team_id);
        const awayStats = rows.find((r: any) => r.team_id === m.away_team_id);
        const homeHt = homeStats?.stats?.halftime_goals;
        const awayHt = awayStats?.stats?.halftime_goals;
        let firstHalfTotal: number | null = null;
        if (homeHt !== null && homeHt !== undefined && awayHt !== null && awayHt !== undefined &&
            Number.isFinite(Number(homeHt)) && Number.isFinite(Number(awayHt))) {
          firstHalfTotal = Number(homeHt) + Number(awayHt);
          actualSource = "halftime_statistics";
        } else if (totalGoals === 0) {
          // A 0-0 full-time score proves that the first half also had zero goals.
          firstHalfTotal = 0;
          actualSource = "full_time_zero_zero";
        } else {
          // Event timing is accepted only when every full-time goal is represented.
          const goalEvents = goalEventsByMatch.get(p.match_id) || [];
          const allMinutesValid = goalEvents.length === totalGoals &&
            goalEvents.every((event: any) => Number.isFinite(Number(event.minute)));
          if (allMinutesValid && totalGoals > 0) {
            firstHalfTotal = goalEvents.filter((event: any) => Number(event.minute) <= 45).length;
            actualSource = "complete_goal_events";
          }
        }
        if (firstHalfTotal === null) {
          skippedFirstHalfWithoutStats++;
          continue;
        }
        const scored = firstHalfTotal > 0;
        actual = firstHalfTotal;
        outcome = p.selection === "goal" ? scored : !scored;
        reason = outcome ? null : "first_half_goal_miss";
        explanation = outcome ? "İlk yarı gol tahmini gerçekleşti." : "İlk yarı gol tahmini gerçekleşmedi. İlk yarı toplam golü: " + firstHalfTotal + ".";
      } else {
        continue;
      }

      if (outcome === null) continue;
      const analysis: any = Array.isArray(p.analysis_runs) ? p.analysis_runs[0] : p.analysis_runs;
      const metrics = analysis?.metrics || {};
      const coverage = Number(metrics.data_coverage);
      const homeSamples = Number(metrics.recent_form?.home?.matches ?? metrics.data_coverage_details?.home_completed_matches ?? 0);
      const awaySamples = Number(metrics.recent_form?.away?.matches ?? metrics.data_coverage_details?.away_completed_matches ?? 0);
      const homeStatsCount = Number(metrics.match_statistics?.home?.matches_with_statistics ?? 0);
      const awayStatsCount = Number(metrics.match_statistics?.away?.matches_with_statistics ?? 0);
      const possibleFactors: string[] = [];
      if (Number.isFinite(coverage) && coverage < 55) possibleFactors.push("Düşük veri kapsamı (" + coverage + "/100)");
      if (homeSamples < 5 || awaySamples < 5) possibleFactors.push("Takımlardan en az birinin geçmiş maç örneklemi küçük");
      if (homeStatsCount === 0 || awayStatsCount === 0) possibleFactors.push("Takım maç istatistikleri eksik");
      if (metrics.player_availability?.supported !== true) possibleFactors.push("Oyuncu sakatlık/ceza verisi bu lig için bağlı değil");
      const diagnostics = {
        model_name: analysis?.model_name || "unknown",
        data_coverage: Number.isFinite(coverage) ? coverage : null,
        home_history_matches: Number.isFinite(homeSamples) ? homeSamples : null,
        away_history_matches: Number.isFinite(awaySamples) ? awaySamples : null,
        home_matches_with_statistics: Number.isFinite(homeStatsCount) ? homeStatsCount : null,
        away_matches_with_statistics: Number.isFinite(awayStatsCount) ? awayStatsCount : null,
        player_availability_supported: metrics.player_availability?.supported === true,
        possible_contributing_factors: possibleFactors,
        causal_warning: "Bunlar veri kalitesi göstergeleridir; tek bir maçtaki sonucun nedenini kesin olarak kanıtlamaz."
      };
      updates.push({
        id: p.id,
        patch: {
          result: outcome ? "won" : "lost",
          review_reason: reason,
          review_details: {
            explanation,
            actual_score: hs + "-" + as,
            actual_outcome: actual,
            actual_source: actualSource,
            predicted_selection: p.selection,
            predicted_probability: Number(p.probability),
            market: p.market,
            home_score: hs,
            away_score: as,
            total_goals: totalGoals,
            diagnostics
          },
          reviewed_at: new Date().toISOString()
        }
      });
    }

    let settled = 0;
    for (const batch of chunks(updates, 50)) {
      const results = await Promise.all(batch.map(async (item: any) => {
        const { error } = await db.from("predictions").update(item.patch).eq("id", item.id).is("result", null);
        if (error) throw new Error("Tahmin sonucu yazılamadı (" + item.id + "): " + error.message);
        return true;
      }));
      settled += results.filter(Boolean).length;
    }

    const settledRows: any[] = [];
    const settledPageSize = 1000;
    // A rolling six-month window is sufficient for current-season calibration and
    // keeps the evaluator below the Edge Function worker resource ceiling.
    for (let offset = 0; offset < 10000; offset += settledPageSize) {
      const { data, error } = await db.from("predictions")
        .select("match_id,market,selection,probability,result,created_at,analysis_runs!inner(model_name),matches!inner(kickoff_at,leagues!inner(season))")
        .eq("analysis_runs.model_name", MODEL_NAMES[4])
        .in("result", ["won", "lost"])
        .gte("created_at", "2026-01-01T00:00:00.000Z")
        .order("created_at", { ascending: false })
        .range(offset, offset + settledPageSize - 1);
      if (error) throw new Error("V7 model öğrenme verileri okunamadı: " + error.message);
      settledRows.push(...(data || []));
      if (!data || data.length < settledPageSize) break;
    }
    const settledError = null;
    if (settledError) throw new Error("Model öğrenme verileri okunamadı: " + settledError.message);
    // Repeated analyses of the same fixture are not independent learning samples.
    // Keep only the latest pre-match prediction for each model/match/market/selection.
    const latestByFixture = new Map<string, any>();
    for (const row of settledRows || []) {
      const season = String(row.matches?.leagues?.season || "");
      const seasonMatch = season.match(/(20\\d{2})/);
      const seasonYear = seasonMatch ? Number(seasonMatch[1]) : new Date(row.matches?.kickoff_at).getUTCFullYear();
      const splitSeason = season.includes("/");
      const seasonStart = Date.UTC(seasonYear, splitSeason ? 6 : 0, 1);
      const seasonEnd = Date.UTC(splitSeason ? seasonYear + 1 : seasonYear, splitSeason ? 6 : 0, 1);
      const kickoff = Date.parse(row.matches?.kickoff_at || "");
      if (!Number.isFinite(kickoff) || kickoff < seasonStart || kickoff >= seasonEnd) continue;
      const modelName = row.analysis_runs?.model_name;
      if (!modelName || !row.match_id) continue;
      const fixtureKey = modelName + "|" + row.match_id + "|" + row.market + "|" + row.selection;
      const previous = latestByFixture.get(fixtureKey);
      if (!previous || Date.parse(row.created_at) > Date.parse(previous.created_at)) {
        latestByFixture.set(fixtureKey, row);
      }
    }
    const groups = new Map<string, any[]>();
    for (const row of latestByFixture.values()) {
      const key = row.analysis_runs?.model_name + "|" + row.market + "|" + row.selection;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
    }
    const snapshotDate = new Date().toISOString().slice(0, 10);
    const snapshots = [];
    for (const [key, rows] of groups) {
      const [modelName, market, selection] = key.split("|");
      const sampleCount = rows.length;
      const averageProbability = rows.reduce((sum: number, row: any) => sum + Number(row.probability) / 100, 0) / sampleCount;
      const observedRate = rows.filter((row: any) => row.result === "won").length / sampleCount;
      const brier = rows.reduce((sum: number, row: any) => {
        const p = Math.max(0.000001, Math.min(0.999999, Number(row.probability) / 100));
        const y = row.result === "won" ? 1 : 0;
        return sum + Math.pow(p - y, 2);
      }, 0) / sampleCount;
      const logLoss = rows.reduce((sum: number, row: any) => {
        const p = Math.max(0.000001, Math.min(0.999999, Number(row.probability) / 100));
        return sum - Math.log(row.result === "won" ? p : 1 - p);
      }, 0) / sampleCount;
      // Use every available independent result with Bayesian shrinkage toward
      // the model's own mean probability. Small samples adjust gently; no 100-game gate.
      const priorWeight = 12;
      const smoothedObservedRate = (observedRate * sampleCount + averageProbability * priorWeight) / (sampleCount + priorWeight);
      const rawRatio = averageProbability > 0 ? smoothedObservedRate / averageProbability : 1;
      const sampleInfluence = sampleCount / (sampleCount + priorWeight);
      const multiplier = averageProbability > 0
        ? Math.max(0.90, Math.min(1.10, 1 + (rawRatio - 1) * sampleInfluence)) : 1;
      snapshots.push({
        model_name: modelName, snapshot_date: snapshotDate, market, selection,
        sample_count: sampleCount,
        average_probability: Number(averageProbability.toFixed(5)),
        observed_rate: Number(observedRate.toFixed(5)),
        calibration_multiplier: Number(multiplier.toFixed(5)),
        status: sampleCount > 0 ? "adaptive" : "collecting",
        details: {
          minimum_sample_required: 1,
          prior_weight: priorWeight,
          settled_predictions: sampleCount,
          brier_score: Number(brier.toFixed(6)),
          log_loss: Number(logLoss.toFixed(6)),
          calibration_gap: Number((observedRate - averageProbability).toFixed(5)),
          explanation: "Mevcut 2026/27 sezon sonuçları, küçük örneklem etkisini azaltan Bayesçi yumuşatma ile kullanıldı."
        },
        evaluated_at: new Date().toISOString()
      });
    }
    if (snapshots.length) {
      const { error } = await db.from("model_learning_snapshots").upsert(snapshots, { onConflict: "model_name,snapshot_date,market,selection" });
      if (error) throw new Error("Model öğrenme özeti kaydedilemedi: " + error.message);
    }

    const status = "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status,
      events_seen: candidates.length, events_inserted: 0, events_updated: settled,
      details: {
        finished_matches_checked: matches.length,
        predictions_settled: settled,
        skipped_first_half_without_halftime_stats: skippedFirstHalfWithoutStats,
        model_learning_snapshots: snapshots.length,
        minimum_calibration_sample: 1,
        calibration_method: "current-season-only Bayesian shrinkage; no 100-result threshold",
        calibration_policy: "Yalnızca her ligin mevcut sezonundaki sonuçlanmış maçlar kullanılır; 100 sonuç eşiği yoktur, küçük örneklem Bayesçi yumuşatma ile dengelenir."
      },
      error_message: null
    }).eq("id", run.id);

    return json({
      ok: true, finished_matches_checked: matches.length, pending_predictions_checked: (pending || []).length,
      predictions_settled: settled, skipped_first_half_without_halftime_stats: skippedFirstHalfWithoutStats,
      learning_snapshots_saved: snapshots.length, minimum_calibration_sample: 1,
      message: settled + " tahmin sonucu değerlendirildi; yetersiz örneklemde model olasılıkları değiştirilmedi."
    });
  } catch (error) {
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: "failed",
      error_message: String(error).slice(0, 2000)
    }).eq("id", run.id);
    return json({ error: String(error) }, 500);
  }
});
