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
function buildGlobalElo(matches: any[], homeAdvantage = 55) {
  const ratings: Record<string, number> = {};
  const ordered = [...matches].sort((a,b) => new Date(a.kickoff_at).getTime() - new Date(b.kickoff_at).getTime());
  for (const m of ordered) {
    const h = m.home_team_id, a = m.away_team_id;
    if (!h || !a || m.home_score === null || m.away_score === null) continue;
    if (ratings[h] === undefined) ratings[h] = 1500;
    if (ratings[a] === undefined) ratings[a] = 1500;
    const rh = ratings[h] + homeAdvantage, ra = ratings[a];
    const expected = 1 / (1 + Math.pow(10, (ra - rh) / 400));
    const hs = Number(m.home_score), as = Number(m.away_score);
    const actual = hs > as ? 1 : hs === as ? 0.5 : 0;
    const margin = Math.abs(hs - as);
    const marginFactor = margin > 1 ? Math.log(margin + 1) * (2.2 / (Math.abs(rh - ra) * 0.001 + 2.2)) : 1;
    const k = 20 * marginFactor;
    const change = k * (actual - expected);
    ratings[h] += change;
    ratings[a] -= change;
  }
  return ratings;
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

  const { data: teams, error: teamsError } = await db.from("teams").select("id,name").in("id", [match.home_team_id, match.away_team_id]);
  if (teamsError) return json({ error: "Takım bilgileri alınamadı." }, 500);
  const homeTeam = (teams || []).find((t: any) => t.id === match.home_team_id);
  const awayTeam = (teams || []).find((t: any) => t.id === match.away_team_id);
  if (!homeTeam || !awayTeam) return json({ error: "Maçın takım kayıtları eksik." }, 422);

  const { data: homeRows, error: homeError } = await db.from("matches").select("id,home_team_id,away_team_id,home_score,away_score,kickoff_at,league_id").or("home_team_id.eq." + match.home_team_id + ",away_team_id.eq." + match.home_team_id).eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null).lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: false }).limit(20);
  const { data: awayRows, error: awayError } = await db.from("matches").select("id,home_team_id,away_team_id,home_score,away_score,kickoff_at,league_id").or("home_team_id.eq." + match.away_team_id + ",away_team_id.eq." + match.away_team_id).eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null).lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: false }).limit(20);
  if (homeError || awayError) return json({ error: "Takım geçmişi alınamadı." }, 500);

  const homeHistory = (homeRows || []).slice(0, 12);
  const awayHistory = (awayRows || []).slice(0, 12);
  if (homeHistory.length < 4 || awayHistory.length < 4) {
    return json({
      error: "Güvenilir analiz için iki takımın da en az 4 tamamlanmış geçmiş maçı gerekiyor.",
      code: "insufficient_history",
      required_per_team: 4,
      available: { home: homeHistory.length, away: awayHistory.length },
      hint: "Geçmiş sezon sonuçları ve fikstür verileri yüklendiğinde bu maç yeniden analiz edilebilir."
    }, 422);
  }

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

  let baselineRows: any[] = [];
  if (match.league_id) {
    const { data } = await db.from("matches").select("home_score,away_score,home_team_id,away_team_id,kickoff_at").eq("league_id", match.league_id).eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null).lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: false }).limit(250);
    baselineRows = data || [];
  }
  if (baselineRows.length < 10) baselineRows = [...homeHistory, ...awayHistory];
  const avg = (values: number[]) => values.reduce((a,b) => a+b, 0) / Math.max(values.length, 1);
  const leagueHome = avg(baselineRows.map(m => Number(m.home_score)));
  const leagueAway = avg(baselineRows.map(m => Number(m.away_score)));
  const homeVenueHistory = homeHistory.filter(m => m.home_team_id === match.home_team_id);
  const awayVenueHistory = awayHistory.filter(m => m.away_team_id === match.away_team_id);
  const historyMatchIds = [...new Set([...homeHistory, ...awayHistory].map(m => m.id))];
  const { data: statsRows, error: statsError } = await db.from("match_statistics")
    .select("match_id,team_id,stats").in("match_id", historyMatchIds)
    .in("team_id", [match.home_team_id, match.away_team_id]);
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
  const { data: leagueInfo, error: leagueInfoError } = await db.from("leagues").select("name").eq("id", match.league_id).maybeSingle();
  if (leagueInfoError) return json({ error: "Lig bilgisi alınamadı: " + leagueInfoError.message }, 500);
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
  const h = weightedAverage(useHomeVenue ? homeVenueHistory : homeHistory, match.home_team_id);
  const a = weightedAverage(useAwayVenue ? awayVenueHistory : awayHistory, match.away_team_id);
  const shrink = (value: number, baseline: number, n: number) => (value * Math.min(n / 10, 0.8)) + baseline * (1 - Math.min(n / 10, 0.8));
  const hGF = shrink(h.gf, leagueHome, h.n), hGA = shrink(h.ga, leagueAway, h.n);
  const aGF = shrink(a.gf, leagueAway, a.n), aGA = shrink(a.ga, leagueHome, a.n);
  // Global Elo is reconstructed chronologically from every available completed match,
  // not just the two clubs' last few fixtures.
  const eloRows: any[] = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data, error } = await db.from("matches")
      .select("home_team_id,away_team_id,home_score,away_score,kickoff_at")
      .eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null)
      .lt("kickoff_at", match.kickoff_at).order("kickoff_at", { ascending: true })
      .range(offset, offset + 999);
    if (error) return json({ error: "Takım güç geçmişi alınamadı: " + error.message }, 500);
    eloRows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const eloRatings = buildGlobalElo(eloRows);
  const eloHome = eloRatings[match.home_team_id] ?? 1500;
  const eloAway = eloRatings[match.away_team_id] ?? 1500;
  const eloDifference = eloHome + 55 - eloAway;
  // Elo influences expected goals before the score matrix is built. All markets
  // below are then calculated from this single coherent distribution.
  const eloFactor = Math.max(0.88, Math.min(1.14, Math.exp(eloDifference / 400 * 0.18)));
  const rawHomeLambda = leagueHome * (hGF / Math.max(leagueHome, 0.25)) * (aGA / Math.max(leagueHome, 0.25));
  const rawAwayLambda = leagueAway * (aGF / Math.max(leagueAway, 0.25)) * (hGA / Math.max(leagueAway, 0.25));
  const lambdaHome = Math.max(0.15, Math.min(4.5, rawHomeLambda * eloFactor));
  const lambdaAway = Math.max(0.15, Math.min(4.5, rawAwayLambda / eloFactor));

  const matrix: number[][] = [];
  let total = 0, homeWin = 0, draw = 0, awayWin = 0, over25 = 0, btts = 0;
  const maxGoals = 12;
  const teamModelWeight = 0.2;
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
  const dataCoverage = Math.round(Math.min(95,
    20 + Math.min(homeHistory.length, 12) * 2 + Math.min(awayHistory.length, 12) * 2 +
    Math.min(baselineRows.length, 200) * 0.08 + Math.min(eloRows.length, 1000) * 0.015
  ));
  const confidence = dataCoverage; // Kept for older clients; this is coverage, not calibrated confidence.
  const summary = homeTeam.name + " - " + awayTeam.name + ": 1 " + probabilities.home_win + "%, X " + probabilities.draw + "%, 2 " + probabilities.away_win + "%.";
  const metrics = {
    expected_goals: { home: Number((teamModelWeight * lambdaHome + (1 - teamModelWeight) * leagueHome).toFixed(2)), away: Number((teamModelWeight * lambdaAway + (1 - teamModelWeight) * leagueAway).toFixed(2)), source: "Skorzeka gol modeli; %20 takım modeli + %80 lig baz çizgisi. Sağlayıcı xG verisi değildir." },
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
    elo: { home: Math.round(eloHome), away: Math.round(eloAway), home_advantage: 55, matches_processed: eloRows.length },
    top_scores: scores.slice(0, 5),
    league_sample: baselineRows.length,
    data_coverage: dataCoverage,
    model_note: "Poisson + Dixon–Coles + kronolojik genel Elo. Tek skor dağılımı %20 takım modeli ve %80 lig baz çizgisini birleştirir; sağlayıcı xG verisi değildir ve tahminler kesin sonuç değildir."
  };
  const { data: run, error: runError } = await db.from("analysis_runs").insert({
    match_id: match.id, model_name: "Skorzeka Poisson-DC-Elo v1", analysis_type: "pre_match",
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
    { match_id: match.id, analysis_run_id: run.id, market: "btts", selection: "no", probability: probabilities.btts_no }
  ];
  const { error: predictionError } = await db.from("predictions").insert(predictions);
  if (predictionError) return json({ error: "Analiz oluşturuldu ancak tahmin arşivine yazılamadı: " + predictionError.message, analysis_id: run.id }, 500);

  return json({
    analysis_id: run.id, created_at: run.created_at, match: { id: match.id, home: homeTeam.name, away: awayTeam.name },
    probabilities, metrics, confidence, summary
  });
});