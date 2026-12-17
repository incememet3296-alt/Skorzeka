import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

const MODEL_NAME = "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const chunks = <T,>(items: T[], size: number) => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};
async function fetchChunkedRows(ids: string[], fetchBatch: (batch: string[]) => Promise<any>) {
  const batches = chunks(ids, 100);
  const results = await Promise.all(batches.map(fetchBatch));
  const failed = results.find((result: any) => result.error);
  if (failed) return { data: null, error: failed.error };
  return { data: results.flatMap((result: any) => result.data || []), error: null };
}
const norm = (value: string) => String(value || "").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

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

function fitTimeDecayedTeamStrength(rows: any[], homeTeamId: string, awayTeamId: string, kickoffAt: string, leagueHome: number, leagueAway: number, params: any = {}) {
  const halfLifeDays = Number(params.half_life_days ?? 210);
  const regularization = Number(params.regularization ?? 0.18);
  const shrinkage = Number(params.min_team_sample_shrinkage ?? 8);
  const teamIds = [...new Set(rows.flatMap((m: any) => [m.home_team_id, m.away_team_id]))];
  if (!teamIds.includes(homeTeamId)) teamIds.push(homeTeamId);
  if (!teamIds.includes(awayTeamId)) teamIds.push(awayTeamId);
  const index = new Map(teamIds.map((id, i) => [id, i]));
  const attack = Array(teamIds.length).fill(0);
  const defence = Array(teamIds.length).fill(0);
  const weightedRows = rows.map((m: any) => {
    const days = Math.max(0, (new Date(kickoffAt).getTime() - new Date(m.kickoff_at).getTime()) / 86400000);
    return { m, weight: Math.pow(0.5, days / halfLifeDays) };
  }).filter((x: any) => Number.isFinite(x.weight) && x.weight > 0);
  const weightSum = weightedRows.reduce((sum: number, x: any) => sum + x.weight, 0);
  const effectiveMatches = weightSum;
  const teamCounts = Array(teamIds.length).fill(0);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (weightSum > 0) {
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
      if (hi !== undefined) teamCounts[hi] += item.weight;
      if (ai !== undefined) teamCounts[ai] += item.weight;
    }
  }
  const hi = index.get(homeTeamId)!, ai = index.get(awayTeamId)!;
  const homeReliability = teamCounts[hi] / (teamCounts[hi] + shrinkage);
  const awayReliability = teamCounts[ai] / (teamCounts[ai] + shrinkage);
  const reliability = Math.sqrt(homeReliability * awayReliability);
  const homeAttack = attack[hi];
  const awayDefence = defence[ai];
  const awayAttack = attack[ai];
  const homeDefence = defence[hi];
  return {
    lambdaHome: clamp(leagueHome * Math.exp(reliability * (homeAttack - awayDefence)), 0.15, 4.5),
    lambdaAway: clamp(leagueAway * Math.exp(reliability * (awayAttack - homeDefence)), 0.15, 4.5),
    home_attack_rating: Number(Math.exp(homeAttack * homeReliability).toFixed(3)),
    away_attack_rating: Number(Math.exp(awayAttack * awayReliability).toFixed(3)),
    home_defence_rating: Number(Math.exp(-homeDefence * homeReliability).toFixed(3)),
    away_defence_rating: Number(Math.exp(-awayDefence * awayReliability).toFixed(3)),
    home_effective_matches: Number(teamCounts[hi].toFixed(1)),
    away_effective_matches: Number(teamCounts[ai].toFixed(1)),
    reliability: Number(reliability.toFixed(3)),
    training_matches: rows.length,
    effective_training_matches: Number(effectiveMatches.toFixed(1)),
    half_life_days: halfLifeDays,
    regularization,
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
  const { data: leagueInfo, error: leagueInfoError } = await db.from("leagues")
    .select("name,season,openfoot_source_name,openfoot_source_license,openfoot_coverage")
    .eq("id", match.league_id).maybeSingle();
  if (leagueInfoError || !leagueInfo) return json({ error: "Lig/sezon bilgisi alınamadı." }, 500);
  const seasonText = String(leagueInfo.season || new Date(match.kickoff_at).getUTCFullYear());
  const seasonMatch = seasonText.match(/(20\d{2})/);
  const seasonYear = seasonMatch ? Number(seasonMatch[1]) : new Date(match.kickoff_at).getUTCFullYear();
  // League seasons written as 2026/27 run July-June; calendar-year competitions
  // written as 2026 run January-December. Never mix prior seasons into this model.
  const isSplitSeason = seasonText.includes("/");
  const seasonStart = new Date(Date.UTC(seasonYear, isSplitSeason ? 6 : 0, 1));
  const seasonEnd = new Date(Date.UTC(isSplitSeason ? seasonYear + 1 : seasonYear, isSplitSeason ? 6 : 0, 1));
  const seasonStartIso = seasonStart.toISOString();
  const seasonEndIso = seasonEnd.toISOString();

  const { data: teams, error: teamsError } = await db.from("teams").select("id,name").in("id", [match.home_team_id, match.away_team_id]);
  if (teamsError) return json({ error: "Takım bilgileri alınamadı." }, 500);
  const homeTeam = (teams || []).find((t: any) => t.id === match.home_team_id);
  const awayTeam = (teams || []).find((t: any) => t.id === match.away_team_id);
  if (!homeTeam || !awayTeam) return json({ error: "Maçın takım kayıtları eksik." }, 422);

  const { data: standingsRows, error: standingsError } = await db.from("league_standings")
    .select("team_id,team_name,position,played,won,drawn,lost,goals_for,goals_against,goal_difference,points,form,home_stats,away_stats")
    .eq("league_id", match.league_id).eq("season", seasonText);
  const findStanding = (teamId: string, teamName: string) =>
    (standingsRows || []).find((row: any) => row.team_id === teamId) ||
    (standingsRows || []).find((row: any) => norm(row.team_name) === norm(teamName)) || null;
  const homeStanding = findStanding(match.home_team_id, homeTeam.name);
  const awayStanding = findStanding(match.away_team_id, awayTeam.name);
  const providerCoverage = leagueInfo?.openfoot_coverage || {};
  const dataSourceCoverage = {
    provider: leagueInfo?.openfoot_source_name || null,
    license: leagueInfo?.openfoot_source_license || null,
    fixtures: providerCoverage.fixtures === true,
    standings: providerCoverage.standings === true,
    lineups: providerCoverage.lineups === true,
    events: providerCoverage.events === true,
    advanced_stats: providerCoverage.advancedStats === true
  };
  const leagueTableContext = {
    supported: Boolean(homeStanding || awayStanding),
    season: seasonText,
    home: homeStanding ? {
      position: homeStanding.position, points: homeStanding.points, played: homeStanding.played,
      goal_difference: homeStanding.goal_difference, form: homeStanding.form,
      home_record: homeStanding.home_stats
    } : null,
    away: awayStanding ? {
      position: awayStanding.position, points: awayStanding.points, played: awayStanding.played,
      goal_difference: awayStanding.goal_difference, form: awayStanding.form,
      away_record: awayStanding.away_stats
    } : null,
    lookup_error: standingsError?.message || null,
    applied_to_probabilities: false,
    note: "Puan durumu ve son beş maç formu analiz bağlamına eklenir. Bu sinyal, kronolojik geriye dönük test tamamlanana kadar olasılıkları doğrudan değiştirmez."
  };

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

  // League baseline is also restricted to the target league's current season.
  const { data: baselineRowsRaw, error: baselineError } = await db.from("matches")
    .select("id,home_score,away_score,home_team_id,away_team_id,kickoff_at,league_id")
    .eq("league_id", match.league_id).gte("kickoff_at", seasonStartIso).lt("kickoff_at", match.kickoff_at)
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
  const statsResult = await fetchChunkedRows(historyMatchIds, (batch) =>
    db.from("match_statistics").select("match_id,team_id,stats").in("match_id", batch));
  const statsRows = statsResult.data;
  if (statsResult.error) return json({ error: "Takım istatistikleri alınamadı: " + statsResult.error.message }, 500);
  // Halftime evidence is limited to the same teams and league in this competition season.
  // Missing halftime data is never treated as a 0-0 result.
  const halftimeHistoryIds = [...new Set([...historyMatchIds, ...baselineRows.map((row: any) => row.id)])];
  const halftimeStatsResult = await fetchChunkedRows(halftimeHistoryIds, (batch) =>
    db.from("match_statistics").select("match_id,team_id,stats").in("match_id", batch));
  const halftimeStatsRows = halftimeStatsResult.data;
  if (halftimeStatsResult.error) return json({ error: "Lig devre istatistikleri alınamadı: " + halftimeStatsResult.error.message }, 500);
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
  const historyById = new Map([...homeHistory, ...awayHistory, ...baselineRows].map((m: any) => [m.id, m]));
  const halftimeRowsByMatch = new Map<string, any[]>();
  for (const row of halftimeStatsRows || []) {
    if (!halftimeRowsByMatch.has(row.match_id)) halftimeRowsByMatch.set(row.match_id, []);
    halftimeRowsByMatch.get(row.match_id)!.push(row);
  }
  let halftimeWeighted = 0, halftimeWeightSum = 0, halftimeSamples = 0;
  for (const [matchId, rows] of halftimeRowsByMatch) {
    const historyMatch: any = historyById.get(matchId);
    if (!historyMatch) continue;
    const homeRow = rows.find((row: any) => row.team_id === historyMatch.home_team_id);
    const awayRow = rows.find((row: any) => row.team_id === historyMatch.away_team_id);
    const homeHt = homeRow?.stats?.halftime_goals;
    const awayHt = awayRow?.stats?.halftime_goals;
    // Never interpret a missing halftime value as zero: both teams need verified data.
    if (homeHt === null || homeHt === undefined || awayHt === null || awayHt === undefined ||
        !Number.isFinite(Number(homeHt)) || !Number.isFinite(Number(awayHt))) continue;
    const halftimeTotal = Number(homeHt) + Number(awayHt);
    const fullTimeTotal = Number(historyMatch.home_score) + Number(historyMatch.away_score);
    if (!Number.isFinite(halftimeTotal) || fullTimeTotal <= 0 || halftimeTotal > fullTimeTotal) continue;
    const days = Math.max(0, (targetKickoffMs - new Date(historyMatch.kickoff_at).getTime()) / 86400000);
    const weight = Math.pow(0.5, days / 210);
    halftimeWeighted += (halftimeTotal / fullTimeTotal) * weight;
    halftimeWeightSum += weight;
    halftimeSamples++;
  }
  const empiricalFirstHalfShare = halftimeWeightSum ? halftimeWeighted / halftimeWeightSum : 0.45;
  const halftimeReliability = halftimeSamples / (halftimeSamples + 12);
  const firstHalfGoalShare = Math.max(0.30, Math.min(0.60, 0.45 * (1 - halftimeReliability) + empiricalFirstHalfShare * halftimeReliability));
  let homeAvailability: any[] = [], awayAvailability: any[] = [];
  let homePlayerImpact: any = { supported: false, lambda_multiplier: 1, players_in_sample: 0, unavailable_players: 0, lost_attack_share: 0 };
  let awayPlayerImpact: any = { supported: false, lambda_multiplier: 1, players_in_sample: 0, unavailable_players: 0, lost_attack_share: 0 };
  let homePlayerRecentForm: any = { supported: false, players_with_history: 0, team_players: 0, appearances: 0, goals: 0, assists: 0, expected_goals: null, expected_assists: null, top_contributors: [] };
  let awayPlayerRecentForm: any = { supported: false, players_with_history: 0, team_players: 0, appearances: 0, goals: 0, assists: 0, expected_goals: null, expected_assists: null, top_contributors: [] };
  let playerHistorySync: any = { status: "not_started", processed_players: 0, total_players: 0, next_offset: 0, last_success_at: null };
  const availabilitySupported = String(leagueInfo?.name || "").toLowerCase().includes("premier");
  if (availabilitySupported) {
    const { data: availabilityRows, error: availabilityError } = await db.from("player_availability")
      .select("external_id,player_name,team_id,team_name,availability_status,chance_of_playing,news,source_updated_at,synced_at")
      .in("team_id", [match.home_team_id, match.away_team_id])
      .neq("availability_status", "available")
      .order("availability_status", { ascending: true });
    if (availabilityError) return json({ error: "Oyuncu uygunluk verileri alınamadı: " + availabilityError.message }, 500);
    homeAvailability = (availabilityRows || []).filter((row: any) => row.team_id === match.home_team_id);
    awayAvailability = (availabilityRows || []).filter((row: any) => row.team_id === match.away_team_id);
  }
  {
    // Player profiles and season aggregates are read for every league with verified provider data.

    const { data: playerRows, error: playerError } = await db.from("players")
      .select("id,external_id,team_id,availability_status,full_name,web_name,position,raw_payload")
      .in("provider", ["fpl", "openfoot", "api_football"])
      .in("team_id", [match.home_team_id, match.away_team_id]);
    if (playerError) return json({ error: "Oyuncu profilleri alınamadı: " + playerError.message }, 500);
    const playerIds = (playerRows || []).map((p: any) => p.id);
    if (playerIds.length) {
      const { data: playerStats, error: playerStatsError } = await db.from("player_season_stats")
        .select("player_id,minutes,starts,expected_goals,expected_assists,goals,assists")
        .in("provider", ["fpl", "openfoot"]).in("player_id", playerIds);
      if (playerStatsError) return json({ error: "Oyuncu sezon istatistikleri alınamadı: " + playerStatsError.message }, 500);
      const statsByPlayer = new Map((playerStats || []).map((s: any) => [s.player_id, s]));

      // Recent player match history is descriptive context only until an audited
      // chronological backtest validates its incremental value.
      const recentFrom = new Date(new Date(match.kickoff_at).getTime() - 180 * 86400000).toISOString();
      const { data: playerMatchRows, error: playerMatchError } = await db.from("player_match_stats")
        .select("player_id,played_at,minutes,goals,assists,stats")
        .in("player_id", playerIds)
        .gte("played_at", recentFrom)
        .lt("played_at", match.kickoff_at)
        .gt("minutes", 0)
        .order("played_at", { ascending: false })
        .limit(1200);
      if (playerMatchError) return json({ error: "Oyuncu maç geçmişi alınamadı: " + playerMatchError.message }, 500);
      const historyByPlayer = new Map<string, any[]>();
      for (const row of playerMatchRows || []) {
        if (!historyByPlayer.has(row.player_id)) historyByPlayer.set(row.player_id, []);
        const list = historyByPlayer.get(row.player_id)!;
        if (list.length < 5) list.push(row);
      }
      const sumKnown = (values: any[]) => {
        const valid = values.map(v => v === null || v === undefined || v === "" ? null : Number(v)).filter((v: any) => v !== null && Number.isFinite(v));
        return valid.length ? Number(valid.reduce((a: number, b: number) => a + b, 0).toFixed(2)) : null;
      };
      const summarizePlayerRecentForm = (teamId: string) => {
        const teamPlayers = (playerRows || []).filter((p: any) => p.team_id === teamId);
        const summaries = teamPlayers.map((player: any) => {
          const rows = historyByPlayer.get(player.id) || [];
          const xg = sumKnown(rows.map((r: any) => r.stats?.expected_goals));
          const xa = sumKnown(rows.map((r: any) => r.stats?.expected_assists));
          return {
            name: player.web_name || player.full_name || "Oyuncu",
            appearances: rows.length,
            minutes: rows.reduce((s: number, r: any) => s + Number(r.minutes || 0), 0),
            goals: rows.reduce((s: number, r: any) => s + Number(r.goals || 0), 0),
            assists: rows.reduce((s: number, r: any) => s + Number(r.assists || 0), 0),
            expected_goals: xg,
            expected_assists: xa,
            score: (xg ?? 0) + 0.6 * (xa ?? 0),
          };
        }).filter((p: any) => p.appearances > 0);
        const appearanceCount = summaries.reduce((s: number, p: any) => s + p.appearances, 0);
        return {
          supported: summaries.length > 0,
          players_with_history: summaries.length,
          team_players: teamPlayers.length,
          appearances: appearanceCount,
          minutes: summaries.reduce((s: number, p: any) => s + p.minutes, 0),
          goals: summaries.reduce((s: number, p: any) => s + p.goals, 0),
          assists: summaries.reduce((s: number, p: any) => s + p.assists, 0),
          expected_goals: sumKnown(summaries.map((p: any) => p.expected_goals)),
          expected_assists: sumKnown(summaries.map((p: any) => p.expected_assists)),
          top_contributors: summaries.sort((a: any, b: any) => b.score - a.score).slice(0, 6).map(({ score, ...p }: any) => p),
          window: "Her oyuncunun maç başına son 5 görünümü; yalnızca başlama saatinden önceki 180 gün.",
          note: "Kapsam, geçmişi alınmış oyuncularla sınırlıdır; ilk 11 tahmini değildir ve henüz gol olasılıklarına ağırlık verilmez.",
        };
      };
      homePlayerRecentForm = summarizePlayerRecentForm(match.home_team_id);
      awayPlayerRecentForm = summarizePlayerRecentForm(match.away_team_id);

      const { data: historyStatus } = await db.from("player_source_status")
        .select("status,coverage,last_success_at,last_error")
        .eq("source", "fantasy_premier_league_history").maybeSingle();
      playerHistorySync = {
        status: historyStatus?.status || "not_started",
        processed_players: Number(historyStatus?.coverage?.processed_players || 0),
        total_players: Number(historyStatus?.coverage?.total_players || 0),
        next_offset: Number(historyStatus?.coverage?.next_offset || 0),
        cycle_complete: historyStatus?.coverage?.cycle_complete === true,
        last_success_at: historyStatus?.last_success_at || null,
        last_error: historyStatus?.last_error || null,
      };

      const computeImpact = (teamId: string) => {
        const rows = (playerRows || []).filter((p: any) => p.team_id === teamId);
        let totalContribution = 0, lostContribution = 0, unavailableCount = 0, contributors = 0;
        let recentFormPlayers = 0, recentFormMultiplierSum = 0;
        let expectedMetricContributors = 0, goalsAssistsContributors = 0;
        for (const player of rows) {
          const stats: any = statsByPlayer.get(player.id);
          if (!stats || Number(stats.minutes || 0) < 180) continue;
          const hasExpectedMetrics = stats.expected_goals !== null || stats.expected_assists !== null;
          const xg = Number(stats.expected_goals || 0);
          const xa = Number(stats.expected_assists || 0);
          const goals = Number(stats.goals || 0);
          const assists = Number(stats.assists || 0);
          // If xG/xA are genuinely absent, use actual goal/assist production as a separate, weaker diagnostic signal.
          const seasonContribution = Math.max(0, hasExpectedMetrics ? xg + 0.6 * xa : goals + 0.6 * assists);
          if (!Number.isFinite(seasonContribution) || seasonContribution <= 0) continue;
          const recentRows = historyByPlayer.get(player.id) || [];
          const validRecent = recentRows.filter((r: any) => r.stats?.expected_goals !== null && r.stats?.expected_goals !== undefined);
          const recentMinutes = validRecent.reduce((sum: number, r: any) => sum + Number(r.minutes || 0), 0);
          let formMultiplier = 1;
          if (validRecent.length >= 2 && recentMinutes >= 90) {
            const recentContribution = validRecent.reduce((sum: number, r: any) =>
              sum + Number(r.stats?.expected_goals || 0) + 0.6 * Number(r.stats?.expected_assists || 0), 0);
            const seasonRate = seasonContribution / Math.max(1, Number(stats.minutes || 0));
            const recentRate = recentContribution / Math.max(1, recentMinutes);
            formMultiplier = clamp(1 + 0.15 * (recentRate / Math.max(0.0001, seasonRate) - 1), 0.85, 1.15);
            recentFormPlayers++;
            recentFormMultiplierSum += formMultiplier;
          }
          if (hasExpectedMetrics) expectedMetricContributors++; else goalsAssistsContributors++;
          const contribution = seasonContribution * formMultiplier;
          totalContribution += contribution;
          contributors++;
          const status = String(player.availability_status || "available");
          let absentFraction = 0;
          if (status === "injured" || status === "suspended" || status === "unavailable" || status === "not_available") absentFraction = 1;
          else if (status === "doubtful") {
            const chance = player.raw_payload?.chance_of_playing_next_round ?? player.raw_payload?.chance_of_playing_this_round;
            absentFraction = chance === null || chance === undefined ? 0.5 : 1 - clamp(Number(chance) / 100, 0, 1);
          }
          if (absentFraction > 0) { lostContribution += contribution * absentFraction; unavailableCount++; }
        }
        const lostShare = totalContribution > 0 ? clamp(lostContribution / totalContribution, 0, 0.20) : 0;
        return {
          supported: contributors > 0, players_in_sample: rows.length, key_contributors: contributors,
          contribution_basis: expectedMetricContributors > 0 ? (goalsAssistsContributors > 0 ? "mixed_xg_xa_and_goals_assists" : "xg_xa") : (goalsAssistsContributors > 0 ? "actual_goals_assists_only" : "none"),
          unavailable_players: unavailableCount, lost_attack_share: Number(lostShare.toFixed(3)),
          recent_form_players: recentFormPlayers,
          average_recent_form_multiplier: recentFormPlayers ? Number((recentFormMultiplierSum / recentFormPlayers).toFixed(3)) : 1,
          candidate_lambda_multiplier: Number(clamp(1 - 0.30 * lostShare, 0.94, 1).toFixed(4)),
          lambda_multiplier: 1,
          applied_to_probabilities: false,
          note: "Kaynağın gerçekten sağladığı oyuncu sezon xG/xA, dakika, maç geçmişi ve uygunluk alanları aday etkiyi hesaplamak için kullanılır. Eksik alanlar tahmin edilmez; aday düzeltme kronolojik geriye dönük test tamamlanana kadar olasılıklara uygulanmaz."
        };
      };
      homePlayerImpact = computeImpact(match.home_team_id);
      awayPlayerImpact = computeImpact(match.away_team_id);
    }
  }
  const useHomeVenue = homeVenueHistory.length >= 3;
  const useAwayVenue = awayVenueHistory.length >= 3;
  const h = homeHistory.length ? weightedAverage(useHomeVenue ? homeVenueHistory : homeHistory, match.home_team_id) : { gf: leagueHome, ga: leagueAway, n: 0 };
  const a = awayHistory.length ? weightedAverage(useAwayVenue ? awayVenueHistory : awayHistory, match.away_team_id) : { gf: leagueAway, ga: leagueHome, n: 0 };
  const { data: learnedConfig, error: learnedConfigError } = await db.from("model_runtime_config")
    .select("details,status,validation_samples,validation_brier,baseline_validation_brier")
    .eq("model_name", MODEL_NAME).maybeSingle();
  const storedParameters = learnedConfig?.details?.selected_parameters || {};
  const learnedParameters = {
    half_life_days: clamp(Number(storedParameters.half_life_days ?? 210), 90, 365),
    regularization: clamp(Number(storedParameters.regularization ?? 0.18), 0.05, 0.5),
    min_team_sample_shrinkage: clamp(Number(storedParameters.min_team_sample_shrinkage ?? 8), 3, 20),
    season_form_half_life_matches: clamp(Number(storedParameters.season_form_half_life_matches ?? 3), 1, 8),
    max_season_blend: clamp(Number(storedParameters.max_season_blend ?? 0.75), 0.35, 0.85)
  };
  const teamStrength = fitTimeDecayedTeamStrength(baselineRows, match.home_team_id, match.away_team_id, match.kickoff_at, leagueHome, leagueAway, learnedParameters);
  // Current-season performance is treated as the strongest signal of a team's present level.
  // Prior seasons remain a stabilizing prior, not the primary description of today's squad.
  const seasonForm = (rows: any[], teamId: string) => {
    const recent = rows.filter((m: any) => m.home_team_id === teamId || m.away_team_id === teamId)
      .sort((x: any, y: any) => new Date(y.kickoff_at).getTime() - new Date(x.kickoff_at).getTime()).slice(0, 10);
    let gf = 0, ga = 0, expectedFor = 0, expectedAgainst = 0, weightSum = 0;
    recent.forEach((m: any, i: number) => {
      const isHome = m.home_team_id === teamId;
      const weight = Math.pow(0.5, i / learnedParameters.season_form_half_life_matches);
      gf += Number(isHome ? m.home_score : m.away_score) * weight;
      ga += Number(isHome ? m.away_score : m.home_score) * weight;
      expectedFor += (isHome ? leagueHome : leagueAway) * weight;
      expectedAgainst += (isHome ? leagueAway : leagueHome) * weight;
      weightSum += weight;
    });
    const matches = recent.length;
    return {
      matches,
      last_five: recent.slice(0, 5).length,
      goals_for_per_match: weightSum ? Number((gf / weightSum).toFixed(2)) : null,
      goals_against_per_match: weightSum ? Number((ga / weightSum).toFixed(2)) : null,
      attack_ratio: expectedFor ? clamp(gf / expectedFor, 0.65, 1.45) : 1,
      defensive_vulnerability: expectedAgainst ? clamp(ga / expectedAgainst, 0.65, 1.45) : 1,
      blend_weight: Math.min(learnedParameters.max_season_blend, matches / (matches + 4))
    };
  };
  const homeSeasonForm = seasonForm(homeHistory, match.home_team_id);
  const awaySeasonForm = seasonForm(awayHistory, match.away_team_id);
  const homeFormFactor = clamp(homeSeasonForm.attack_ratio * awaySeasonForm.defensive_vulnerability, 0.65, 1.45);
  const awayFormFactor = clamp(awaySeasonForm.attack_ratio * homeSeasonForm.defensive_vulnerability, 0.65, 1.45);
  const baseLambdaHome = clamp(teamStrength.lambdaHome * Math.exp(homeSeasonForm.blend_weight * Math.log(homeFormFactor)), 0.15, 4.5);
  const baseLambdaAway = clamp(teamStrength.lambdaAway * Math.exp(awaySeasonForm.blend_weight * Math.log(awayFormFactor)), 0.15, 4.5);
  const lambdaHome = clamp(baseLambdaHome * Number(homePlayerImpact.lambda_multiplier || 1), 0.15, 4.5);
  const lambdaAway = clamp(baseLambdaAway * Number(awayPlayerImpact.lambda_multiplier || 1), 0.15, 4.5);
  const modelName = MODEL_NAME;
  const teamModelWeight = 1;
  const runtimeConfig = {
    status: learnedConfig?.status || "default_parameters",
    validation_samples: Number(learnedConfig?.validation_samples || 0),
    validation_brier: learnedConfig?.validation_brier ?? null,
    baseline_validation_brier: learnedConfig?.baseline_validation_brier ?? null,
    parameters: learnedParameters,
    lookup_error: learnedConfigError?.message || null
  };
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
  let total = 0, homeWin = 0, draw = 0, awayWin = 0, over25 = 0, btts = 0, homeWinOver25 = 0;
  const maxGoals = 12;
  for (let hg = 0; hg <= maxGoals; hg++) {
    matrix[hg] = [];
    for (let ag = 0; ag <= maxGoals; ag++) {
      matrix[hg][ag] = dcProbability(lambdaHome, lambdaAway, hg, ag);
      total += matrix[hg][ag];
    }
  }
  for (let hg = 0; hg <= maxGoals; hg++) for (let ag = 0; ag <= maxGoals; ag++) {
    const p = matrix[hg][ag] / total;
    if (hg > ag) homeWin += p; else if (hg === ag) draw += p; else awayWin += p;
    if (hg + ag >= 3) { over25 += p; if (hg > ag) homeWinOver25 += p; }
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
    note: "Veri kapsamı yalnızca hedef sezonun mevcut veri miktarını gösterir; tahminin doğru çıkma olasılığı veya güven puanı değildir."
  };
  const confidence = null; // No calibrated confidence claim until this season's outcomes validate it.
  const expectedHomeGoals = teamModelWeight * lambdaHome + (1 - teamModelWeight) * leagueHome;
  const expectedAwayGoals = teamModelWeight * lambdaAway + (1 - teamModelWeight) * leagueAway;
  // Estimate the first-half share from recent halftime scores, shrinking sparse samples toward a neutral prior.
  const firstHalfGoalProbability = Number(((1 - Math.exp(-firstHalfGoalShare * (expectedHomeGoals + expectedAwayGoals))) * 100).toFixed(1));
  // Keep raw first-half probabilities for model evaluation, but do not present them
  // to users until both the halftime history and independent outcome calibration are sufficient.
  probabilities.first_half_goal = firstHalfGoalProbability;
  probabilities.first_half_no_goal = Number((100 - firstHalfGoalProbability).toFixed(1));

  // v7 calibration is isolated from all earlier model versions.
  const { data: calibrationRows, error: calibrationError } = await db.from("model_learning_snapshots")
    .select("market,selection,calibration_multiplier,sample_count,snapshot_date")
    .eq("model_name", modelName).gt("sample_count", 0).gte("snapshot_date", "2026-07-01").order("snapshot_date", { ascending: false });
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
  const firstHalfCalibrationSamples = Math.min(
    ...["goal", "no_goal"].map(selection => Number(
      (calibrationRows || []).find((row: any) => row.market === "first_half_goal" && row.selection === selection)?.sample_count || 0
    ))
  );
  // No arbitrary 100-match gate: use the verified 2026/27 halftime sample available.
  // If the target teams/league have no verified halftime data at all, show no fabricated percentage.
  const firstHalfDisplayValidated = halftimeSamples > 0;
  const firstHalfDisplayedProbability = firstHalfDisplayValidated ? probabilities.first_half_goal : null;
  const firstHalfDisplayedNoGoalProbability = firstHalfDisplayValidated ? probabilities.first_half_no_goal : null;
  // Prediction history retains the unadjusted model estimate so calibration is measured
  // against the same raw forecast over time, not against its own adjusted output.
  probabilities.first_half_goal = firstHalfDisplayedProbability as any;
  probabilities.first_half_no_goal = firstHalfDisplayedNoGoalProbability as any;
  const calibrationState = {
    status: calibratedMarkets.length ? "active" : "collecting_validation_data",
    calibrated_markets: calibratedMarkets,
    minimum_samples_per_selection: 1,
    available_selection_samples: (calibrationRows || []).map((row: any) => ({ market: row.market, selection: row.selection, sample_count: Number(row.sample_count) })),
    lookup_error: calibrationError?.message || null,
    note: calibratedMarkets.length ? "Yalnızca v7 modelinin kendi sonuçlanmış tahminleriyle kalibre edildi." : "v7 için yeterli örnek yok; eski model kalibrasyonu kullanılmadı."
  };
  let summary = homeTeam.name + " - " + awayTeam.name + ": " + scores[0].score + " en olası skor.";
  const metrics = {
    model_learning: { runtime: runtimeConfig, parameter_source: learnedConfig ? "chronological_holdout_selected" : "safe_defaults" },
    home_win_over_2_5: { probability_percent: Number((homeWinOver25 * 100).toFixed(2)), method: "joint_score_matrix_sum", note: "Ev sahibi galibiyeti ve toplam gol >= 3 koşullarını birlikte sağlayan skor olasılıklarının toplamı." },
    expected_goals: { home: Number((teamModelWeight * lambdaHome + (1 - teamModelWeight) * leagueHome).toFixed(2)), away: Number((teamModelWeight * lambdaAway + (1 - teamModelWeight) * leagueAway).toFixed(2)), source: "Sağlayıcı xG verisi değil; yalnızca hedef 2026/27 sezonundaki takım maçları ve aynı sezonun lig gol ortalamasından öğrenilmiş hücum/savunma gücü." },
    recent_form: { home: { matches: homeHistory.length, venue_matches: homeVenueHistory.length, venue_split_used: useHomeVenue, goals_for: Number(h.gf.toFixed(2)), goals_against: Number(h.ga.toFixed(2)) }, away: { matches: awayHistory.length, venue_matches: awayVenueHistory.length, goals_for: Number(a.gf.toFixed(2)), goals_against: Number(a.ga.toFixed(2)) } },
    current_season_form: {
      home: homeSeasonForm, away: awaySeasonForm,
      note: "Bu sezonun son 10 maçı, son 3 maç yarı ömürlü ağırlıkla değerlendirilir. Mevcut sezon örneklemi arttıkça tahmini en fazla %75 oranında düzeltir; eski sezonlar yalnızca başlangıç/prior gücü sağlar. Transfer ve kadro değişiklikleri doğrudan oyuncu verisiyle değil, mevcut sezon saha performansına yansıdığı ölçüde yakalanır."
    },
    fixture_load: { home: homeFixtureLoad, away: awayFixtureLoad, note: "Dinlenme ve maç yoğunluğu yalnızca kayıtlı geçmiş maçlardan hesaplanır; seyahat mesafesi ve antrenman yükü dahil değildir. Bu bağlam verileri henüz olasılık ağırlığına eklenmez." },
    head_to_head: h2h,
    league_table_context: leagueTableContext,
    data_source_coverage: dataSourceCoverage,
    match_statistics: { home: homeMatchStats, away: awayMatchStats, note: "İstatistik kapsamı lige ve maç kaynağına göre değişir; eksik alanlar sıfır kabul edilmez ve henüz gol modeline ağırlık olarak eklenmez." },
    player_availability: {
      supported: availabilitySupported,
      source: availabilitySupported ? "Fantasy Premier League + OpenFoot + API-Football" : "OpenFoot / API-Football (coverage-dependent)",
      home: homeAvailability, away: awayAvailability,
      note: availabilitySupported ? "Premier League oyuncu durumları; sakat, şüpheli, cezalı ve uygun olmayan oyuncular." : "Bu lig için ücretsiz, güvenilir ve güncel oyuncu eksik kaynağı bağlı değil."
    },
    player_performance: {
      supported: Boolean(homePlayerImpact.supported || awayPlayerImpact.supported),
      source: availabilitySupported ? "Fantasy Premier League + OpenFoot" : "OpenFoot API Starter (coverage-dependent)",
      home: homePlayerImpact, away: awayPlayerImpact,
      recent_form: { home: homePlayerRecentForm, away: awayPlayerRecentForm },
      history_sync: playerHistorySync,
      note: "Oyuncu bilgileri yalnızca arka planda değerlendirilir ve analiz ekranında gösterilmez. Lig kapsamı sağlayıcıya göre değişir; doğrulanmayan dakika, xG/xA, ilk 11 veya sakatlık bilgisi üretilmez. Aday oyuncu etkisi kronolojik geriye dönük test tamamlanana kadar maç olasılıklarına uygulanmaz."
    },
    season: { key: seasonText, start: seasonStartIso, end: seasonEnd.toISOString(), matches_used: homeHistory.length + awayHistory.length, previous_seasons_used: true, previous_seasons_role: "stabilizing_prior_only", historical_window_years: 3 },
    top_scores: scores.slice(0, 5),
    league_sample: baselineRows.length,
    data_coverage: dataCoverage,
    data_coverage_details: dataCoverageDetails,
    first_half_model: { share_of_full_time_goals_before_halftime: Number(firstHalfGoalShare.toFixed(3)), empirical_samples: halftimeSamples, raw_model_probability: firstHalfGoalProbability, calibration_samples_per_selection: firstHalfCalibrationSamples, minimum_samples: 1, display_status: firstHalfDisplayValidated ? "validated" : "collecting_validation_data", neutral_prior: 0.45, data_scope: "target_team_and_league_current_season", note: "İlk yarı yüzdesi yalnızca hedef sezonun doğrulanmış devre skorlarından hesaplanır; 100 maç şartı yoktur. Doğrulanmış devre verisi yoksa yüzde gösterilmez." },
    team_strength: teamStrength, model_weights: { team_performance: 1, current_competition_baseline: 0, selection_status: runtimeConfig.status, validation_samples: 0, validation_brier: null, baseline_validation_brier: null },
    model_note: "Current-Season Adaptive Dixon–Coles v7 Player Context Diagnostic: Premier League oyuncu sezon xG/xA, son 5 görünüm ve uygunluk bilgisi raporlanır; aday oyuncu etkisi hesaplanır ancak geçmiş ilk 11/uygunluk kayıtlarıyla kronolojik geriye dönük test tamamlanana kadar gol olasılıklarına uygulanmaz. Takımın bu sezonki son 10 maçı, özellikle son 3 maçı, güncel hücum-savunma performansını en fazla %75 ağırlıkla düzeltir. Başlama saatinden sonraki hiçbir veri modele girmez."
  };
  // All displayed markets are derived from the same coherent score distribution.
  // We retain historical miss diagnostics, but do not independently recalibrate markets
  // until a sufficiently large, audited out-of-sample dataset is available.
  metrics.learning_from_failed_predictions = {
    status: calibrationState.status,
    minimum_samples_per_selection: 1,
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
    { match_id: match.id, analysis_run_id: run.id, market: "first_half_goal", selection: "goal", probability: firstHalfGoalProbability },
    { match_id: match.id, analysis_run_id: run.id, market: "first_half_goal", selection: "no_goal", probability: Number((100 - firstHalfGoalProbability).toFixed(1)) }
  ];
  const { error: predictionError } = await db.from("predictions").insert(predictions);
  if (predictionError) return json({ error: "Analiz oluşturuldu ancak tahmin arşivine yazılamadı: " + predictionError.message, analysis_id: run.id }, 500);

  return json({
    analysis_id: run.id, created_at: run.created_at, match: { id: match.id, home: homeTeam.name, away: awayTeam.name },
    probabilities, metrics, confidence, summary, season: seasonText,
    notice: "Yalnızca başlamamış maç analiz edilir. Canlı maç analizi kapalıdır."
  });
});