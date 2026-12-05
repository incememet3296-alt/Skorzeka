import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function poisson(lambda: number, k: number): number {
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return Math.exp(-lambda) * Math.pow(lambda, k) / fact;
}
function weightedAverage(rows: any[], teamId: string) {
  let gf = 0, ga = 0, weightSum = 0;
  rows.forEach((m, i) => {
    const weight = Math.pow(0.88, i);
    const home = m.home_team_id === teamId;
    gf += Number(home ? m.home_score : m.away_score) * weight;
    ga += Number(home ? m.away_score : m.home_score) * weight;
    weightSum += weight;
  });
  return { gf: gf / Math.max(weightSum, 0.0001), ga: ga / Math.max(weightSum, 0.0001), n: rows.length };
}

function fitTimeDecayedTeamStrength(rows: any[], homeTeamId: string, awayTeamId: string, kickoffAt: string, leagueHome: number, leagueAway: number) {
  const teamIds = [...new Set(rows.flatMap((m: any) => [m.home_team_id, m.away_team_id]))];
  if (!teamIds.includes(homeTeamId)) teamIds.push(homeTeamId);
  if (!teamIds.includes(awayTeamId)) teamIds.push(awayTeamId);
  const index = new Map(teamIds.map((id, i) => [id, i]));
  const attack = Array(teamIds.length).fill(0);
  const defence = Array(teamIds.length).fill(0);
  const weightedRows = rows.map((m: any) => {
    const days = Math.max(0, (new Date(kickoffAt).getTime() - new Date(m.kickoff_at).getTime()) / 86400000);
    return { m, weight: Math.pow(0.5, days / 210) };
  }).filter((x: any) => Number.isFinite(x.weight) && x.weight > 0);
  const weightSum = weightedRows.reduce((sum: number, x: any) => sum + x.weight, 0);
  const effectiveMatches = weightSum;
  const homeCounts = Array(teamIds.length).fill(0);
  const awayCounts = Array(teamIds.length).fill(0);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (weightSum > 0) {
    const regularization = 0.18;
    const learningRate = 0.12;
    for (let epoch = 0; epoch < 180; epoch++) {
      const gradAttack = Array(teamIds.length).fill(0);
      const gradDefence = Array(teamIds.length).fill(0);
      for (const item of weightedRows) {
        const m = item.m;
        const hi = index.get(m.home_team_id), ai = index.get(m.away_team_id);
        if (hi === undefined || ai === undefined) continue;
        const homeLambda = clamp(Math.exp(Math.log(Math.max(0.2, leagueHome)) + attack[hi] - defence[ai]), 0.08, 6);
        const awayLambda = clamp(Math.exp(Math.log(Math.max(0.2, leagueAway)) + attack[ai] - defence[hi]), 0.08, 6);
        const homeError = item.weight * (homeLambda - Number(m.home_score));
        const awayError = item.weight * (awayLambda - Number(m.away_score));
        gradAttack[hi] += homeError;
        gradDefence[ai] -= homeError;
        gradAttack[ai] += awayError;
        gradDefence[hi] -= awayError;
      }
      for (let t = 0; t < teamIds.length; t++) {
        attack[t] -= learningRate * (gradAttack[t] / weightSum + regularization * attack[t]);
        defence[t] -= learningRate * (gradDefence[t] / weightSum + regularization * defence[t]);
      }
      const attackMean = attack.reduce((a: number, b: number) => a + b, 0) / Math.max(1, attack.length);
      const defenceMean = defence.reduce((a: number, b: number) => a + b, 0) / Math.max(1, defence.length);
      for (let t = 0; t < teamIds.length; t++) {
        attack[t] -= attackMean;
        defence[t] -= defenceMean;
      }
    }
    for (const item of weightedRows) {
      const m = item.m, hi = index.get(m.home_team_id), ai = index.get(m.away_team_id);
      if (hi !== undefined) homeCounts[hi] += item.weight;
      if (ai !== undefined) awayCounts[ai] += item.weight;
    }
  }
  const hi = index.get(homeTeamId)!, ai = index.get(awayTeamId)!;
  const homeReliability = homeCounts[hi] / (homeCounts[hi] + 8);
  const awayReliability = awayCounts[ai] / (awayCounts[ai] + 8);
  const reliability = Math.sqrt(homeReliability * awayReliability);
  const homeAttack = attack[hi] * homeReliability;
  const awayDefence = defence[ai] * awayReliability;
  const awayAttack = attack[ai] * awayReliability;
  const homeDefence = defence[hi] * homeReliability;
  return {
    lambdaHome: clamp(leagueHome * Math.exp(reliability * (homeAttack - awayDefence)), 0.15, 4.5),
    lambdaAway: clamp(leagueAway * Math.exp(reliability * (awayAttack - homeDefence)), 0.15, 4.5),
    home_attack_rating: Number(Math.exp(homeAttack).toFixed(3)),
    away_attack_rating: Number(Math.exp(awayAttack).toFixed(3)),
    home_defence_rating: Number(Math.exp(-homeDefence).toFixed(3)),
    away_defence_rating: Number(Math.exp(-awayDefence).toFixed(3)),
    home_effective_matches: Number(homeCounts[hi].toFixed(1)),
    away_effective_matches: Number(awayCounts[ai].toFixed(1)),
    reliability: Number(reliability.toFixed(3)),
    training_matches: rows.length,
    effective_training_matches: Number(effectiveMatches.toFixed(1)),
    half_life_days: 210,
    regularization: 0.18,
    epochs: 180
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);

  const db = createClient(url, service, { auth: { persistSession: false } });
  const suppliedCronSecret = req.headers.get("x-cron-secret") || "";
  let cronRequest = false;
  if (suppliedCronSecret) {
    const { data: verified } = await db.rpc("skorzeka_verify_cron_secret", { p_secret: suppliedCronSecret });
    cronRequest = verified === true;
  }
  if (!cronRequest) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const authClient = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Oturum doğrulanamadı." }, 401);
  }
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Geçersiz istek gövdesi." }, 400); }
  const matchId = String(body.match_id || "");
  if (!matchId) return json({ error: "Analiz edilecek maç seçilmedi." }, 400);

  const { data: match, error: matchError } = await db.from("matches").select("*").eq("id", matchId).maybeSingle();
  if (matchError || !match) return json({ error: "Maç bulunamadı." }, 404);
  if (match.status === "finished") return json({ error: "Bu karşılaşma tamamlandı. Maç sonrası değerlendirme bölümünü kullanın." }, 409);
  if (match.status !== "scheduled" || new Date(match.kickoff_at).getTime() <= Date.now()) {
    return json({ error: "Maçın başlama zamanı geçmiş veya karşılaşma analiz için uygun durumda değil. Yalnızca başlamamış maçlar analiz edilir." }, 409);
  }

  if (!match.league_id) return json({ error: "Maçın lig bilgisi eksik; lig ortalaması hesaplanamıyor." }, 422);
  const { data: leagueInfo, error: leagueInfoError } = await db.from("leagues").select("name,season").eq("id", match.league_id).maybeSingle();
  if (leagueInfoError || !leagueInfo) return json({ error: "Lig/sezon bilgisi alınamadı." }, 500);
  const seasonText = String(leagueInfo.season || new Date(match.kickoff_at).getUTCFullYear());
  const seasonMatch = seasonText.match(/(20\d{2})/);
  const seasonYear = seasonMatch ? Number(seasonMatch[1]) : new Date(match.kickoff_at).getUTCFullYear();
  const seasonStart = new Date(Date.UTC(seasonYear, 6, 1));
  const seasonEnd = new Date(Date.UTC(seasonYear + 1, 6, 1));
  const seasonStartIso = seasonStart.toISOString();
  const seasonEndIso = seasonEnd.toISOString();

  const { data: teams, error: teamsError } = await db.from("teams").select("id,name").in("id", [match.home_team_id, match.away_team_id]);
  if (teamsError) return json({ error: "Takım bilgileri alınamadı." }, 500);
  const homeTeam = (teams || []).find((t: any) => t.id === match.home_team_id);
  const awayTeam = (teams || []).find((t: any) => t.id === match.away_team_id);
  if (!homeTeam || !awayTeam) return json({ error: "Maçın takım kayıtları eksik." }, 422);

  const { data: homeRows, error: homeError } = await db.from("matches").select("id,home_team_id,away_team_id,home_score,away_score,kickoff_at,league_id").gte("kickoff_at", seasonStartIso).lt("kickoff_at", seasonEndIso).or("home_team_id.eq." + match.home_team_id + ",away_team_id.eq." + match.home_team_id).eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null).lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: false }).limit(20);
  const { data: awayRows, error: awayError } = await db.from("matches").select("id,home_team_id,away_team_id,home_score,away_score,kickoff_at,league_id").gte("kickoff_at", seasonStartIso).lt("kickoff_at", seasonEndIso).or("home_team_id.eq." + match.away_team_id + ",away_team_id.eq." + match.away_team_id).eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null).lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: false }).limit(20);
  if (homeError || awayError) return json({ error: "Takım geçmişi alınamadı." }, 500);

  const homeHistory = (homeRows || []).slice(0, 12);
  const awayHistory = (awayRows || []).slice(0, 12);
  const targetKickoffMs = new Date(match.kickoff_at).getTime();
  const getFixtureLoad = (history: any[]) => {
    const daysSince = (m: any) => Math.max(0, (targetKickoffMs - new Date(m.kickoff_at).getTime()) / 86400000);
    const lastMatch = history[0] || null;
    return {
      rest_days: lastMatch ? Number(daysSince(lastMatch).toFixed(1)) : null,
      matches_last_14_days: history.filter(m => daysSince(m) <= 14).length,
      matches_last_30_days: history.filter(m => daysSince(m) <= 30).length,
      last_match_date: lastMatch?.kickoff_at || null
    };
  };
  const homeFixtureLoad = getFixtureLoad(homeHistory);
  const awayFixtureLoad = getFixtureLoad(awayHistory);
  const h2hRows = [...new Map([...homeHistory, ...awayHistory]
    .filter(m => (m.home_team_id === match.home_team_id && m.away_team_id === match.away_team_id) ||
      (m.home_team_id === match.away_team_id && m.away_team_id === match.home_team_id))
    .map(m => [m.id, m])).values()]
    .sort((a: any,b: any) => new Date(b.kickoff_at).getTime() - new Date(a.kickoff_at).getTime())
    .slice(0,5);
  const h2h = {
    matches: h2hRows.length,
    home_team_wins: h2hRows.filter((m: any) => m.home_team_id === match.home_team_id ? m.home_score > m.away_score : m.away_score > m.home_score).length,
    draws: h2hRows.filter((m: any) => Number(m.home_score) === Number(m.away_score)).length,
    away_team_wins: h2hRows.filter((m: any) => m.home_team_id === match.home_team_id ? m.away_score > m.home_score : m.home_score > m.away_score).length,
    average_goals: h2hRows.length ? Number((h2hRows.reduce((sum: number,m: any) => sum + Number(m.home_score) + Number(m.away_score),0) / h2hRows.length).toFixed(2)) : null,
    recent: h2hRows.map((m: any) => ({ date: m.kickoff_at, home_score: m.home_score, away_score: m.away_score, home_team_id: m.home_team_id }))
  };

  // Same-competition history up to kickoff, with a three-year maximum window.
  const historyStart = new Date(new Date(match.kickoff_at).getTime() - 1095 * 86400000).toISOString();
  const { data: baselineRowsRaw, error: baselineError } = await db.from("matches")
    .select("id,home_score,away_score,home_team_id,away_team_id,kickoff_at,league_id")
    .eq("league_id", match.league_id).gte("kickoff_at", historyStart).lt("kickoff_at", match.kickoff_at)
    .eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null)
    .order("kickoff_at", { ascending: false }).limit(1200);
  if (baselineError) return json({ error: "Lig geçmişi alınamadı: " + baselineError.message }, 500);
  const baselineRows = baselineRowsRaw || [];
  const weightedLeagueAverage = (key: "home_score" | "away_score") => {
    let sum = 0, weights = 0;
    for (const row of baselineRows) {
      const days = Math.max(0, (new Date(match.kickoff_at).getTime() - new Date(row.kickoff_at).getTime()) / 86400000);
      const weight = Math.pow(0.5, days / 210);
      sum += Number(row[key]) * weight;
      weights += weight;
    }
    return weights ? sum / weights : 0;
  };
  const leagueHome = baselineRows.length ? weightedLeagueAverage("home_score") : 1.45;
  const leagueAway = baselineRows.length ? weightedLeagueAverage("away_score") : 1.15;
  const homeVenueHistory = homeHistory.filter(m => m.home_team_id === match.home_team_id);
  const awayVenueHistory = awayHistory.filter(m => m.away_team_id === match.away_team_id);
  const historyMatchIds = [...new Set([...homeHistory, ...awayHistory].map(m => m.id))];
  const { data: statsRows, error: statsError } = historyMatchIds.length
    ? await db.from("match_statistics").select("match_id,team_id,stats")
        .in("match_id", historyMatchIds).in("team_id", [match.home_team_id, match.away_team_id])
    : { data: [], error: null };
  if (statsError) return json({ error: "Takım istatistikleri alınamadı: " + statsError.message }, 500);
  const summarizeStats = (teamId: string) => {
    const rows = (statsRows || []).filter((row: any) => row.team_id === teamId);
    const average = (key: string) => {
      const values = rows.map((row: any) => row.stats?.[key]).filter((raw: any) => raw !== null && raw !== undefined && raw !== "").map((raw: any) => Number(raw)).filter((value: number) => Number.isFinite(value));
      return values.length ? Number((values.reduce((sum: number, value: number) => sum + value, 0) / values.length).toFixed(1)) : null;
    };
    return {
      matches_with_statistics: rows.length,
      shots: average("shots"),
      shots_on_target: average("shots_on_target"),
      corners: average("corners"),
      fouls: average("fouls"),
      yellow_cards: average("yellow_cards"),
      red_cards: average("red_cards"),
      source: rows.length ? "Open-Matchday / mevcut ücretsiz maç istatistikleri" : null
    };
  };
  const homeMatchStats = summarizeStats(match.home_team_id);
  const awayMatchStats = summarizeStats(match.away_team_id);
  let homeAvailability: any[] = [], awayAvailability: any[] = [];
  const availabilitySupported = String(leagueInfo?.name || "").toLowerCase().includes("premier");
  if (availabilitySupported) {
    const { data: availabilityRows, error: availabilityError } = await db.from("player_availability")
      .select("player_name,team_id,team_name,availability_status,chance_of_playing,news,source_updated_at,synced_at")
      .in("team_id", [match.home_team_id, match.away_team_id])
      .neq("availability_status", "available")
      .order("availability_status", { ascending: true });
    if (availabilityError) return json({ error: "Oyuncu uygunluk verileri alınamadı: " + availabilityError.message }, 500);
    homeAvailability = (availabilityRows || []).filter((row: any) => row.team_id === match.home_team_id);
    awayAvailability = (availabilityRows || []).filter((row: any) => row.team_id === match.away_team_id);
  }
  const useHomeVenue = homeVenueHistory.length >= 3;
  const useAwayVenue = awayVenueHistory.length >= 3;
  const h = homeHistory.length ? weightedAverage(useHomeVenue ? homeVenueHistory : homeHistory, match.home_team_id) : { gf: leagueHome, ga: leagueAway, n: 0 };
  const a = awayHistory.length ? weightedAverage(useAwayVenue ? awayVenueHistory : awayHistory, match.away_team_id) : { gf: leagueAway, ga: leagueHome, n: 0 };
  const teamStrength = fitTimeDecayedTeamStrength(baselineRows, match.home_team_id, match.away_team_id, match.kickoff_at, leagueHome, leagueAway);
  const lambdaHome = teamStrength.lambdaHome;
  const lambdaAway = teamStrength.lambdaAway;
  const modelName = "SKORZE AI Time-Weighted Dixon-Coles v4";
  const teamModelWeight = 1;
  const runtimeConfig = { status: "time_decayed_attack_defence", validation_samples: 0, validation_brier: null, baseline_validation_brier: null };
  const dcProbability = (homeLambda: number, awayLambda: number, hg: number, ag: number) => {
    let p = poisson(homeLambda, hg) * poisson(awayLambda, ag);
    const rho = -0.06;
    if (hg === 0 && ag === 0) p *= (1 - homeLambda * awayLambda * rho);
    else if (hg === 0 && ag === 1) p *= (1 + homeLambda * rho);
    else if (hg === 1 && ag === 0) p *= (1 + awayLambda * rho);
    else if (hg === 1 && ag === 1) p *= (1 - rho);
    return Math.max(0, p);
  };
  const matrix: number[][] = [];
  let total = 0, homeWin = 0, draw = 0, awayWin = 0, over25 = 0, btts = 0;
  const maxGoals = 12;
  const modelName = "SKORZE AI Season Poisson-DC v3 (adaptive)";
  const { data: runtimeConfig, error: runtimeConfigError } = await db.from("model_runtime_config")
    .select("active_team_weight,status,training_samples,validation_samples,validation_brier,baseline_validation_brier")
    .eq("model_name", modelName).maybeSingle();
  if (runtimeConfigError) return json({ error: "Model ayarları okunamadı: " + runtimeConfigError.message }, 500);
  const teamModelWeight = Math.max(0, Math.min(1, Number(runtimeConfig?.active_team_weight ?? 0)));
  const dcProbability = (homeLambda: number, awayLambda: number, hg: number, ag: number) => {
    let p = poisson(homeLambda, hg) * poisson(awayLambda, ag);
    const rho = -0.06;
    if (hg === 0 && ag === 0) p *= (1 - homeLambda * awayLambda * rho);
    else if (hg === 0 && ag === 1) p *= (1 + homeLambda * rho);
    else if (hg === 1 && ag === 0) p *= (1 + awayLambda * rho);
    else if (hg === 1 && ag === 1) p *= (1 - rho);
    return Math.max(0, p);
  };
  for (let hg = 0; hg <= maxGoals; hg++) {
    matrix[hg] = [];
    for (let ag = 0; ag <= maxGoals; ag++) {
      const teamP = dcProbability(lambdaHome, lambdaAway, hg, ag);
      const leagueP = dcProbability(leagueHome, leagueAway, hg, ag);
      matrix[hg][ag] = teamModelWeight * teamP + (1 - teamModelWeight) * leagueP;
      total += matrix[hg][ag];
    }
  }
  for (let hg = 0; hg <= maxGoals; hg++) for (let ag = 0; ag <= maxGoals; ag++) {
    const p = matrix[hg][ag] / total;
    if (hg > ag) homeWin += p; else if (hg === ag) draw += p; else awayWin += p;
    if (hg + ag >= 3) over25 += p;
    if (hg > 0 && ag > 0) btts += p;
  }

  const probabilities = {
    home_win: Number((homeWin * 100).toFixed(1)),
    draw: Number((draw * 100).toFixed(1)),
    away_win: Number((awayWin * 100).toFixed(1)),
    over_2_5: Number((over25 * 100).toFixed(1)),
    under_2_5: Number(((1 - over25) * 100).toFixed(1)),
    btts_yes: Number((btts * 100).toFixed(1)),
    btts_no: Number(((1 - btts) * 100).toFixed(1))
  };
  const scores: any[] = [];
  for (let hg = 0; hg <= 7; hg++) for (let ag = 0; ag <= 7; ag++) scores.push({ score: hg + "-" + ag, probability: Number((matrix[hg][ag] / total * 100).toFixed(2)) });
  scores.sort((x,y) => y.probability - x.probability);
  const homeSampleCoverage = Math.min(homeHistory.length / 12, 1);
  const awaySampleCoverage = Math.min(awayHistory.length / 12, 1);
  const leagueSampleCoverage = Math.min(baselineRows.length / 50, 1);
  const homeStatsCoverage = Math.min(homeMatchStats.matches_with_statistics / 6, 1);
  const awayStatsCoverage = Math.min(awayMatchStats.matches_with_statistics / 6, 1);
  // Coverage is a transparent input-availability score, never a prediction-confidence percentage.
  const dataCoverage = Math.round(100 * (
    0.30 * homeSampleCoverage +
    0.30 * awaySampleCoverage +
    0.25 * leagueSampleCoverage +
    0.075 * homeStatsCoverage +
    0.075 * awayStatsCoverage
  ));
  const dataCoverageDetails = {
    home_completed_matches: homeHistory.length,
    away_completed_matches: awayHistory.length,
    target_team_matches: 12,
    league_completed_matches: baselineRows.length,
    target_league_matches: 50,
    home_matches_with_statistics: homeMatchStats.matches_with_statistics,
    away_matches_with_statistics: awayMatchStats.matches_with_statistics,
    note: "Veri kapsamı yalnızca mevcut veri miktarını gösterir; tahminin doğru çıkma olasılığı veya güven puanı değildir."
  };
  const confidence = null; // No calibrated confidence claim until this season's outcomes validate it.
  const expectedHomeGoals = teamModelWeight * lambdaHome + (1 - teamModelWeight) * leagueHome;
  const expectedAwayGoals = teamModelWeight * lambdaAway + (1 - teamModelWeight) * leagueAway;
  // First-half scoring estimate: 45% of expected full-time goals, independently modeled.
  const firstHalfGoalProbability = (1 - Math.exp(-0.45 * (expectedHomeGoals + expectedAwayGoals))) * 100;
  probabilities.first_half_goal = Number(firstHalfGoalProbability.toFixed(1));
  probabilities.first_half_no_goal = Number((100 - firstHalfGoalProbability).toFixed(1));

  // v4 calibration is isolated from all earlier model versions.
  const { data: calibrationRows, error: calibrationError } = await db.from("model_learning_snapshots")
    .select("market,selection,calibration_multiplier,sample_count,snapshot_date")
    .eq("model_name", modelName).gte("sample_count", 100).order("snapshot_date", { ascending: false });
  const calibrationMap = new Map<string, number>();
  for (const row of calibrationRows || []) {
    const key = String(row.market) + "|" + String(row.selection);
    if (!calibrationMap.has(key)) calibrationMap.set(key, Number(row.calibration_multiplier));
  }
  const calibratedMarkets: string[] = [];
  const applyCalibration = (market: string, entries: Array<{ key: string; selection: string }>) => {
    const factors = entries.map(entry => calibrationMap.get(market + "|" + entry.selection));
    if (factors.some(value => value === undefined || !Number.isFinite(Number(value)))) return;
    const raw = entries.map((entry, index) => Math.max(0, Number((probabilities as any)[entry.key]) * Number(factors[index])));
    const sum = raw.reduce((total, value) => total + value, 0);
    if (!sum) return;
    entries.forEach((entry, index) => { (probabilities as any)[entry.key] = Number((raw[index] / sum * 100).toFixed(1)); });
    calibratedMarkets.push(market);
  };
  applyCalibration("1x2", [{ key: "home_win", selection: "home" }, { key: "draw", selection: "draw" }, { key: "away_win", selection: "away" }]);
  applyCalibration("total_goals", [{ key: "over_2_5", selection: "over_2_5" }, { key: "under_2_5", selection: "under_2_5" }]);
  applyCalibration("btts", [{ key: "btts_yes", selection: "yes" }, { key: "btts_no", selection: "no" }]);
  applyCalibration("first_half_goal", [{ key: "first_half_goal", selection: "goal" }, { key: "first_half_no_goal", selection: "no_goal" }]);
  const calibrationState = {
    status: calibratedMarkets.length ? "active" : "collecting_validation_data",
    calibrated_markets: calibratedMarkets,
    minimum_samples_per_selection: 100,
    available_selection_samples: (calibrationRows || []).map((row: any) => ({ market: row.market, selection: row.selection, sample_count: Number(row.sample_count) })),
    lookup_error: calibrationError?.message || null,
    note: calibratedMarkets.length ? "Yalnızca v4 modelinin kendi sonuçlanmış tahminleriyle kalibre edildi." : "v4 için yeterli örnek yok; eski model kalibrasyonu kullanılmadı."
  };
  let summary = homeTeam.name + " - " + awayTeam.name + ": " + scores[0].score + " en olası skor.";
  const metrics = {
    expected_goals: { home: Number((teamModelWeight * lambdaHome + (1 - teamModelWeight) * leagueHome).toFixed(2)), away: Number((teamModelWeight * lambdaAway + (1 - teamModelWeight) * leagueAway).toFixed(2)), source: "Skorze AI gol modeli; %" + Math.round(teamModelWeight * 100) + " bu sezon takım performansı + %" + Math.round((1 - teamModelWeight) * 100) + " bu sezon lig ortalaması. Sağlayıcı xG verisi değildir." },
    recent_form: { home: { matches: homeHistory.length, venue_matches: homeVenueHistory.length, venue_split_used: useHomeVenue, goals_for: Number(h.gf.toFixed(2)), goals_against: Number(h.ga.toFixed(2)) }, away: { matches: awayHistory.length, venue_matches: awayVenueHistory.length, venue_split_used: useAwayVenue, goals_for: Number(a.gf.toFixed(2)), goals_against: Number(a.ga.toFixed(2)) } },
    fixture_load: { home: homeFixtureLoad, away: awayFixtureLoad, note: "Dinlenme ve maç yoğunluğu yalnızca kayıtlı geçmiş maçlardan hesaplanır; seyahat mesafesi ve antrenman yükü dahil değildir. Bu bağlam verileri henüz olasılık ağırlığına eklenmez." },
    head_to_head: h2h,
    match_statistics: { home: homeMatchStats, away: awayMatchStats, note: "İstatistik kapsamı lige ve maç kaynağına göre değişir; eksik alanlar sıfır kabul edilmez ve henüz gol modeline ağırlık olarak eklenmez." },
    player_availability: {
      supported: availabilitySupported,
      source: availabilitySupported ? "Fantasy Premier League public API" : null,
      home: homeAvailability, away: awayAvailability,
      note: availabilitySupported ? "Premier League oyuncu durumları; sakat, şüpheli, cezalı ve uygun olmayan oyuncular. Bu veri henüz gol olasılığına ağırlık olarak eklenmez." : "Bu lig için ücretsiz, güvenilir ve güncel oyuncu eksik kaynağı bağlı değil."
    },
    season: { key: seasonText, start: seasonStartIso, end: seasonEnd.toISOString(), matches_used: homeHistory.length + awayHistory.length, previous_seasons_used: true, historical_window_years: 3 },
    top_scores: scores.slice(0, 5),
    league_sample: baselineRows.length,
    data_coverage: dataCoverage,
    data_coverage_details: dataCoverageDetails,
    team_strength: teamStrength, model_weights: { team_performance: 1, current_competition_baseline: 0, selection_status: runtimeConfig.status, validation_samples: 0, validation_brier: null, baseline_validation_brier: null },
    model_note: "Zaman ağırlıklı Dixon–Coles v4: aynı organizasyonun son üç yıla kadar maçlarından hücum ve savunma gücü ayrı ayrı öğrenilir; 210 günlük yarı ömür ve küçük örneklem daraltması kullanılır. Başlama saatinden sonraki hiçbir veri modele girmez."
  };
  // All displayed markets are derived from the same coherent score distribution.
  // We retain historical miss diagnostics, but do not independently recalibrate markets
  // until a sufficiently large, audited out-of-sample dataset is available.
  metrics.learning_from_failed_predictions = {
    status: calibrationState.status,
    minimum_samples_per_selection: 100,
    calibrated_markets: calibratedMarkets,
    note: calibrationState.note
  };
  metrics.probability_calibration = calibrationState;
  metrics.probabilities_adjusted_by_current_season_results = calibratedMarkets.length > 0;
  summary = homeTeam.name + " - " + awayTeam.name + ": en olası skor " + scores[0].score + ".";

  const { data: run, error: runError } = await db.from("analysis_runs").insert({
    match_id: match.id, model_name: modelName, analysis_type: "pre_match",
    summary, probabilities, metrics, confidence, status: "completed"
  }).select("id,created_at").single();
  if (runError || !run) return json({ error: "Analiz kaydedilemedi: " + (runError?.message || "bilinmeyen hata") }, 500);

  const predictions = [
    { match_id: match.id, analysis_run_id: run.id, market: "1x2", selection: "home", probability: probabilities.home_win },
    { match_id: match.id, analysis_run_id: run.id, market: "1x2", selection: "draw", probability: probabilities.draw },
    { match_id: match.id, analysis_run_id: run.id, market: "1x2", selection: "away", probability: probabilities.away_win },
    { match_id: match.id, analysis_run_id: run.id, market: "total_goals", selection: "over_2_5", probability: probabilities.over_2_5 },
    { match_id: match.id, analysis_run_id: run.id, market: "total_goals", selection: "under_2_5", probability: probabilities.under_2_5 },
    { match_id: match.id, analysis_run_id: run.id, market: "btts", selection: "yes", probability: probabilities.btts_yes },
    { match_id: match.id, analysis_run_id: run.id, market: "btts", selection: "no", probability: probabilities.btts_no },
    { match_id: match.id, analysis_run_id: run.id, market: "first_half_goal", selection: "goal", probability: probabilities.first_half_goal },
    { match_id: match.id, analysis_run_id: run.id, market: "first_half_goal", selection: "no_goal", probability: probabilities.first_half_no_goal }
  ];
  const { error: predictionError } = await db.from("predictions").insert(predictions);
  if (predictionError) return json({ error: "Analiz oluşturuldu ancak tahmin arşivine yazılamadı: " + predictionError.message, analysis_id: run.id }, 500);

  return json({
    analysis_id: run.id, created_at: run.created_at, match: { id: match.id, home: homeTeam.name, away: awayTeam.name },
    probabilities, metrics, confidence, summary, season: seasonText,
    notice: "Yalnızca başlamamış maç analiz edilir. Canlı maç analizi kapalıdır."
  });
});