import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => (s || "").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const teamAliases: Record<string,string> = {
  "man city":"manchester city","man utd":"manchester united","manchester utd":"manchester united",
  "newcastle united":"newcastle","tottenham hotspur":"tottenham","spurs":"tottenham",
  "wolves":"wolverhampton wanderers","west ham":"west ham united",
  "atl madrid":"atletico madrid","betis":"real betis",
  "dortmund":"borussia dortmund","hoffenheim":"tsg hoffenheim","inter":"inter milan",
  "napoli":"napoli","psg":"paris saint germain","ath bilbao":"athletic club",
  "brighton":"brighton hove albion","bournemouth":"bournemouth",
  "bayer 04 leverkusen":"bayer leverkusen","bayern munchen":"bayern munich",
  "fc bayern munchen":"bayern munich","fc porto":"porto","fc barcelona":"barcelona",
  "villarreal cf":"villarreal","bologna fc 1909":"bologna",
  "olympique lyonnais":"lyon","olympique marseille":"marseille",
  "as monaco":"monaco","stade rennais":"rennes","stade rennais 1901":"rennes","losc lille":"lille",
  "rc lens":"lens","sc freiburg":"freiburg","vfb stuttgart":"stuttgart",
  "hamburger sv":"hamburg"
};
const teamKey = (name: string) => {
  const base = norm(name).replace(/\b(fc|cf|afc|cfc|sc|ac|as|ss|ssc|calcio|club|de|del|the|futbol|football)\b/g, " ").replace(/\s+/g, " ").trim();
  return teamAliases[base] || base;
};
const openFootLeague: Record<string,string> = {
  comp_super_lig_tr: "Süper Lig",
  comp_bundesliga_de: "Bundesliga",
  comp_premier_league_eng: "Premier League",
  comp_laliga_es: "La Liga",
  comp_serie_a_it: "Serie A",
  comp_ligue_1_fr: "Ligue 1",
  comp_eredivisie_nl: "Eredivisie",
  comp_primeira_liga_pt: "Primeira Liga"
};
const openLiga = [
  { shortcut: "bl1", name: "Bundesliga", country: "Almanya" },
  { shortcut: "bl2", name: "2. Bundesliga", country: "Almanya" },
  { shortcut: "bl3", name: "3. Liga", country: "Almanya" },
  { shortcut: "dfb", name: "DFB Pokal", country: "Almanya" },
  { shortcut: "pl", name: "Premier League", country: "İngiltere" },
  { shortcut: "ucl", name: "UEFA Champions League", country: "Avrupa" }
];
const chunks = <T>(items: T[], size: number) => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      row.push(field); field = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const headers = (rows.shift() || []).map(value => value.trim());
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, (values[index] || "").trim()])));
}

async function settlePredictions(db: any, matchRows: any[]) {
  const completed = matchRows.filter(m => m.status === "finished" && m.home_score !== null && m.away_score !== null);
  if (!completed.length) return;
  const ids = completed.map(m => m.id);
  const { data: pending, error } = await db.from("predictions")
    .select("id,match_id,market,selection,probability")
    .in("match_id", ids).is("result", null);
  if (error || !pending?.length) return;
  const results = new Map(completed.map(m => [m.id, m]));
  for (const p of pending) {
    const m: any = results.get(p.match_id);
    if (!m) continue;
    const hs = Number(m.home_score), as = Number(m.away_score);
    const actual1x2 = hs > as ? "home" : hs === as ? "draw" : "away";
    const actualTotal = hs + as;
    const actualBtts = hs > 0 && as > 0;
    let outcome: boolean | null = null;
    let actual: string | number | boolean = "";
    let reviewReason: string | null = null;
    let explanation = "";
    if (p.market === "1x2") {
      actual = actual1x2;
      outcome = p.selection === actual1x2;
      if (!outcome) {
        reviewReason = "match_result_miss";
        explanation = "Modelin seçtiği maç sonucu gerçekleşmedi; gerçek sonuç " + actual1x2 + ".";
      }
    } else if (p.market === "total_goals") {
      actual = actualTotal;
      outcome = p.selection === "over_2_5" ? actualTotal >= 3 : actualTotal < 3;
      if (!outcome) {
        reviewReason = "goal_total_miss";
        explanation = "Toplam gol tahmini tutmadı; gerçek toplam gol " + actualTotal + ".";
      }
    } else if (p.market === "btts") {
      actual = actualBtts;
      outcome = p.selection === "yes" ? actualBtts : !actualBtts;
      if (!outcome) {
        reviewReason = "btts_miss";
        explanation = "Karşılıklı gol beklentisi gerçekleşmedi; gerçek skor " + hs + "-" + as + ".";
      }
    }
    if (outcome === null) continue;
    const { error: updateError } = await db.from("predictions").update({
      result: outcome ? "won" : "lost",
      review_reason: reviewReason,
      review_details: {
        explanation: explanation || "Tahmin gerçekleşti.",
        actual_score: hs + "-" + as,
        actual_outcome: actual,
        predicted_selection: p.selection,
        predicted_probability: Number(p.probability),
        market: p.market,
        home_score: hs,
        away_score: as,
        total_goals: actualTotal
      },
      reviewed_at: new Date().toISOString()
    }).eq("id", p.id);
    if (updateError) console.error("Prediction review update failed:", p.id, updateError.message);
  }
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
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
  }

  let requestBody: any = {};
  try { requestBody = await req.json(); } catch {}
  if (requestBody.openfoot_api_key) {
    const { data: stored, error: storeError } = await db.rpc("skorzeka_set_openfoot_key", { p_key: String(requestBody.openfoot_api_key).trim() });
    if (storeError || stored !== true) return json({ error: "OpenFoot anahtarı güvenli kasaya kaydedilemedi: " + (storeError?.message || "unknown") }, 400);
  }
  const { data: savedKey, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
  if (keyError) return json({ error: "Veri sağlayıcı ayarı okunamadı." }, 500);
  const openFootKey = typeof savedKey === "string" && savedKey.length ? savedKey : null;
  const source = openFootKey ? "openfoot" : "openligadb";
  const { data: syncRow, error: logError } = await db.from("data_sync_runs").insert({ source, status: "running" }).select("id").single();
  if (logError || !syncRow) return json({ error: "Senkronizasyon kaydı açılamadı: " + (logError?.message || "unknown") }, 500);
  await db.from("data_sync_runs").update({ status: "failed", finished_at: new Date().toISOString(), error_message: "Zaman aşımı: önceki senkronizasyon 10 dakikadan uzun süre açık kaldı." }).eq("status", "running").lt("started_at", new Date(Date.now() - 10 * 60 * 1000).toISOString()).neq("id", syncRow.id);
  let seen = 0, inserted = 0, updated = 0;
  const errors: string[] = [];
  const teamRows = new Map<string, any>();
  const pendingMatches: any[] = [];
  const syncedCompetitions: string[] = [];
  const windowDiagnostics: any[] = [];
  try {
    const { data: allLeagues, error: leagueError } = await db.from("leagues")
      .select("id,name,country,season,openfoot_competition_id").eq("is_active", true);
    if (leagueError) throw new Error("Lig kayıtları alınamadı: " + leagueError.message);
    const leagueNameKey = (value: unknown) => String(value || "").toLowerCase().trim();
    const requestedLeagueNames = Array.isArray(requestBody.league_names)
      ? new Set(requestBody.league_names.map((value: unknown) => leagueNameKey(value)))
      : null;
    const leagues = (allLeagues || []).filter((league: any) =>
      !requestedLeagueNames || requestedLeagueNames.has(leagueNameKey(league.name))
    );
    if (requestedLeagueNames && !leagues.length) throw new Error("İstenen ligler aktif lig listesinde bulunamadı.");
    const leagueByName = new Map((leagues || []).map((l: any) => [leagueNameKey(l.name), l]));
    const { data: existingTeams, error: existingTeamsError } = await db.from("teams").select("id,name,country");
    if (existingTeamsError) throw new Error("Mevcut takımlar alınamadı: " + existingTeamsError.message);
    const teamIdByName = new Map<string, string>();
    const teamIdByKey = new Map<string, string>();
    const teamNameById = new Map<string, string>();
    for (const team of existingTeams || []) {
      teamIdByName.set(norm(team.name), team.id);
      teamNameById.set(team.id, team.name);
      const key = teamKey(team.name);
      if (key && norm(team.name) === key && !teamIdByKey.has(key)) teamIdByKey.set(key, team.id);
    }
    for (const team of existingTeams || []) {
      const key = teamKey(team.name);
      if (key && !teamIdByKey.has(key)) teamIdByKey.set(key, team.id);
    }

    function addFixture(item: any, provider: string, leagueName: string, country: string, home: any, away: any, kickoff: string, status: string, hs: number | null, as: number | null, externalId: string, leagueId: string | null) {
      if (!home?.name || !away?.name || !kickoff || !externalId) return;
      const homeExt = provider + ":team:" + String(home.id || norm(home.name));
      const awayExt = provider + ":team:" + String(away.id || norm(away.name));
      const homeCanonicalId = teamIdByKey.get(teamKey(home.name)) || teamIdByName.get(norm(home.name)) || null;
      const awayCanonicalId = teamIdByKey.get(teamKey(away.name)) || teamIdByName.get(norm(away.name)) || null;
      if (!homeCanonicalId && !teamRows.has(homeExt)) teamRows.set(homeExt, { external_id: homeExt, name: home.name, country: home.country || country || null, logo_url: home.logo || null });
      if (!awayCanonicalId && !teamRows.has(awayExt)) teamRows.set(awayExt, { external_id: awayExt, name: away.name, country: away.country || country || null, logo_url: away.logo || null });
      pendingMatches.push({
        external_id: externalId, league_id: leagueId,
        home_team_id: homeCanonicalId, away_team_id: awayCanonicalId,
        home_external_id: homeExt, away_external_id: awayExt,
        kickoff_at: kickoff, status, home_score: hs, away_score: as,
        source_payload: { source: provider, competition: leagueName, raw: item, synced_at: new Date().toISOString() }
      });
    }

    if (openFootKey) {
      const catalogResponse = await fetch("https://openfootapi.com/v1/competitions", { headers: { "Accept": "application/json", "Authorization": "Bearer " + openFootKey }, signal: AbortSignal.timeout(15000) });
      if (!catalogResponse.ok) throw new Error("OpenFoot lig kataloğu alınamadı: HTTP " + catalogResponse.status);
      const catalogPayload = await catalogResponse.json();
      const catalog = catalogPayload.data || [];
      const aliases: Record<string,string[]> = {
        "super lig": ["turkish super lig", "turkiye super lig"],
        "uefa champions league": ["champions league"],
        "uefa europa league": ["europa league"],
        "uefa conference league": ["conference league"]
      };
      for (const localLeague of leagues || []) {
        const localName = norm(localLeague.name);
        const localCountry = norm(localLeague.country || "");
        const competitionIds: Record<string, string> = {
          "super lig|turkiye": "comp_super_lig_tr",
          "bundesliga|almanya": "comp_bundesliga_de",
          "premier league|ingiltere": "comp_premier_league_eng",
          "la liga|ispanya": "comp_laliga_es",
          "serie a|italya": "comp_serie_a_it",
          "ligue 1|fransa": "comp_ligue_1_fr",
          "eredivisie|hollanda": "comp_eredivisie_nl",
          "primeira liga|portekiz": "comp_primeira_liga_pt",
          "uefa champions league|avrupa": "comp_uefa_champions_league",
          "uefa europa league|avrupa": "comp_uefa_europa_league",
          "uefa conference league|avrupa": "comp_uefa_conference_league",
          "championship|ingiltere": "comp_championship_eng",
          "league one|ingiltere": "comp_league_one_eng",
          "league two|ingiltere": "comp_league_two_eng",
          "2 bundesliga|almanya": "comp_2_bundesliga_de",
          "3 liga|almanya": "comp_3_liga_de",
          "dfb pokal|almanya": "comp_dfb_pokal_de",
          "ligue 2|fransa": "comp_ligue_2_fr",
          "pro league|belcika": "comp_pro_league_be",
          "scottish premiership|iskocya": "comp_scottish_prem_sco",
          "superliga romaniei|romanya": "comp_superliga_ro",
          "liga profesional|arjantin": "comp_liga_profesional_arg",
          "serie a|brezilya": "comp_brasileirao_bra",
          "j1 league|japonya": "comp_j1_league_jpn",
          "j2 league|japonya": "comp_j2_league_jpn",
          "liga mx|meksika": "comp_liga_mx_mex",
          "segunda division|ispanya": "comp_segunda_es"
        };
        const knownId = localLeague.openfoot_competition_id || competitionIds[localName + "|" + localCountry];
        const possible = [localName, ...(aliases[localName] || [])];
        const competition = catalog.find((c: any) => knownId ? c.id === knownId :
          possible.some(alias => norm(c.name || "") === alias));
        if (!competition?.id) continue;
        const startYear = Number(localLeague.season || 2026);
        const fallbackSeason = String(startYear) + "/" + String((startYear + 1) % 100).padStart(2, "0");
        const season = String(competition.currentSeason || fallbackSeason);
        // Retrieve each league season with the provider cursor. The bounded page count
        // keeps the free-plan request budget predictable.
        let competitionHadData = false;
        const query = new URLSearchParams({ competition: competition.id, season });
        const allFixtures: any[] = [];
        let cursor = "";
        let lastMeta: any = null;
        const usedCursors = new Set<string>();
        const maxPages = requestedLeagueNames ? 14 : 8;
        for (let page = 0; page < maxPages; page++) {
          if (cursor) query.set("cursor", cursor);
          const response = await fetch("https://openfootapi.com/v1/matches?" + query.toString(), {
            headers: { "Accept": "application/json", "Authorization": "Bearer " + openFootKey },
            signal: AbortSignal.timeout(15000)
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) {
            errors.push("OpenFoot " + localLeague.name + ": HTTP " + response.status + " " + (payload?.error?.message || ""));
            break;
          }
          allFixtures.push(...(Array.isArray(payload.data) ? payload.data : []));
          lastMeta = payload.meta || lastMeta;
          const nextCursor = String(payload.meta?.next_cursor || payload.meta?.nextCursor || payload.meta?.pagination?.next_cursor || payload.meta?.pagination?.nextCursor || "");
          if (!nextCursor || usedCursors.has(nextCursor)) break;
          usedCursors.add(nextCursor);
          cursor = nextCursor;
        }
        const payload = { data: allFixtures, meta: lastMeta };
        windowDiagnostics.push({
          competition: competition.id, league: localLeague.name,
          count: allFixtures.length,
          first_kickoff: allFixtures[0]?.kickoffAt || null,
          last_kickoff: allFixtures[allFixtures.length - 1]?.kickoffAt || null,
          meta: lastMeta,
          pages_requested: usedCursors.size + 1
        });
        if (lastMeta?.unavailable?.length) {
          errors.push("OpenFoot " + localLeague.name + ": veri sağlayıcı bu ligi sunmuyor.");
        }
        for (const m of allFixtures) {
          seen++;
          competitionHadData = true;
          const home = m.homeTeam || {}, away = m.awayTeam || {};
          const rawStatus = String(m.status || "scheduled").toLowerCase();
          const period = String(m.period || m.statusDetail || "").toUpperCase();
          const status = ["finished", "completed", "ended", "ft"].includes(rawStatus) ? "finished"
            : rawStatus === "postponed" ? "postponed"
            : rawStatus === "cancelled" ? "cancelled"
            : rawStatus === "live" && period === "HT" ? "halftime"
            : ["live", "in_progress", "in progress"].includes(rawStatus) ? "live"
            : "scheduled";
          const hs = Number.isInteger(m.homeScore) ? m.homeScore : Number.isInteger(m.score?.home) ? m.score.home : null;
          const as = Number.isInteger(m.awayScore) ? m.awayScore : Number.isInteger(m.score?.away) ? m.score.away : null;
          addFixture(m, "openfoot", localLeague.name, localLeague.country || "", { id:home.id, name:home.name, logo:home.logoUrl }, { id:away.id, name:away.name, logo:away.logoUrl }, m.kickoffAt, status, hs, as, "openfoot:" + m.id, localLeague.id);
        }
        if (competitionHadData && !syncedCompetitions.includes(localLeague.name)) syncedCompetitions.push(localLeague.name);
      }
      if (!syncedCompetitions.length) errors.push("OpenFoot anahtarı geçerli ancak etkin liglerle eşleşen müsabaka bulunamadı.");
    }
    const openLigaMatchesByLeague = new Map<string, any[]>();
    for (const leagueSource of openLiga) {
        const response = await fetch("https://api.openligadb.de/getmatchdata/" + leagueSource.shortcut + "/2026", { headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!response.ok) {
          errors.push("OpenLigaDB " + leagueSource.name + ": HTTP " + response.status);
          continue;
        }
        const matches = await response.json();
        openLigaMatchesByLeague.set(leagueSource.shortcut, Array.isArray(matches) ? matches : []);
        const localLeague = leagueByName.get(leagueNameKey(leagueSource.name));
        if (!localLeague?.id) continue;
        for (const m of matches || []) {
          // OpenFoot planı etkinse OpenLigaDB yalnızca yaklaşan maçları yeniler; geçmiş maçları çift kaydetmeyiz.
          if (openFootKey && new Date(m.matchDateTimeUTC).getTime() <= Date.now()) continue;
          seen++;
          const home = m.team1 || {}, away = m.team2 || {};
          const finalResult = [...(m.matchResults || [])].sort((a: any, b: any) => Number(b.resultOrderID || 0) - Number(a.resultOrderID || 0))[0] || null;
          const finished = !!m.matchIsFinished;
          const hs = finished && finalResult ? Number(finalResult.pointsTeam1) : null;
          const as = finished && finalResult ? Number(finalResult.pointsTeam2) : null;
          addFixture(m, "openligadb", leagueSource.name, leagueSource.country,
            { id:home.teamId, name:home.teamName, logo:home.teamIconUrl },
            { id:away.teamId, name:away.teamName, logo:away.teamIconUrl },
            m.matchDateTimeUTC, finished ? "finished" : "scheduled",
            Number.isFinite(hs) ? hs : null, Number.isFinite(as) ? as : null,
            "openligadb:" + m.matchID, localLeague?.id || null);
        }
      }

    
    // OpenLigaDB publishes halftime and full-time result types separately.
    // Import verified halftime scores for completed local fixtures, even when
    // OpenFoot remains the preferred fixture/result provider.
    let openLigaHalftimeRowsUpserted = 0;
    for (const leagueSource of openLiga) {
      const localLeague: any = leagueByName.get(leagueNameKey(leagueSource.name));
      if (!localLeague?.id) continue;
      const sourceMatches = openLigaMatchesByLeague.get(leagueSource.shortcut) || [];
      const { data: localFinished, error: localFinishedError } = await db.from("matches")
        .select("id,home_team_id,away_team_id,kickoff_at,external_id,source_payload")
        .eq("league_id", localLeague.id).eq("status", "finished")
        .not("home_score", "is", null).not("away_score", "is", null)
        .range(0, 4999);
      if (localFinishedError) throw new Error(leagueSource.name + " yerel tamamlanmış maçları okunamadı: " + localFinishedError.message);
      const localByKey = new Map<string, any>();
      const localByProviderId = new Map<string, any>();
      for (const localMatch of localFinished || []) {
        const key = [new Date(localMatch.kickoff_at).toISOString().slice(0, 10),
          norm(teamNameById.get(localMatch.home_team_id) || ""),
          norm(teamNameById.get(localMatch.away_team_id) || "")].join("|");
        localByKey.set(key, localMatch);
        const providerId = localMatch.source_payload?.provider_ids?.openligadb;
        if (providerId) localByProviderId.set(String(providerId).replace(/^openligadb:/, ""), localMatch);
        if (String(localMatch.external_id || "").startsWith("openligadb:")) {
          localByProviderId.set(String(localMatch.external_id).slice("openligadb:".length), localMatch);
        }
      }
      const verifiedResults: Array<{ match: any; homeHt: number; awayHt: number }> = [];
      for (const sourceMatch of sourceMatches) {
        if (!sourceMatch.matchIsFinished || !sourceMatch.matchDateTimeUTC) continue;
        const results = Array.isArray(sourceMatch.matchResults) ? sourceMatch.matchResults : [];
        const halftime = results.find((result: any) =>
          Number(result.resultTypeID) === 1 ||
          /halbzeit|half.?time/i.test(String(result.resultName || "") + " " + String(result.resultDescription || ""))
        );
        if (!halftime) continue;
        const homeHt = Number(halftime.pointsTeam1), awayHt = Number(halftime.pointsTeam2);
        if (!Number.isInteger(homeHt) || !Number.isInteger(awayHt) || homeHt < 0 || awayHt < 0) continue;
        const finalResult = [...results].sort((a: any, b: any) =>
          Number(b.resultOrderID || 0) - Number(a.resultOrderID || 0))[0] || null;
        if (!finalResult) continue;
        const fullHome = Number(finalResult.pointsTeam1), fullAway = Number(finalResult.pointsTeam2);
        if (!Number.isFinite(fullHome) || !Number.isFinite(fullAway) || homeHt + awayHt > fullHome + fullAway) continue;
        const sourceDate = new Date(sourceMatch.matchDateTimeUTC).toISOString().slice(0, 10);
        const sourceKey = [sourceDate, norm(sourceMatch.team1?.teamName || ""), norm(sourceMatch.team2?.teamName || "")].join("|");
        const localMatch = localByProviderId.get(String(sourceMatch.matchID)) || localByKey.get(sourceKey);
        if (!localMatch) continue;
        verifiedResults.push({ match: localMatch, homeHt, awayHt });
      }
      const localMatchIds = [...new Set(verifiedResults.map(row => row.match.id))];
      const existingStatsRows: any[] = [];
      for (const batch of chunks(localMatchIds, 100)) {
        const { data, error } = await db.from("match_statistics")
          .select("match_id,team_id,stats").in("match_id", batch);
        if (error) throw new Error(leagueSource.name + " mevcut devre istatistikleri okunamadı: " + error.message);
        existingStatsRows.push(...(data || []));
      }
      const existingStatsByKey = new Map(existingStatsRows.map((row: any) => [row.match_id + "|" + row.team_id, row]));
      const halftimeUpserts: any[] = [];
      for (const row of verifiedResults) {
        for (const [teamId, halftimeGoals] of [
          [row.match.home_team_id, row.homeHt], [row.match.away_team_id, row.awayHt]
        ] as Array<[string, number]>) {
          const key = row.match.id + "|" + teamId;
          const previous: any = existingStatsByKey.get(key);
          if (previous?.stats?.halftime_goals !== null && previous?.stats?.halftime_goals !== undefined) continue;
          halftimeUpserts.push({
            match_id: row.match.id, team_id: teamId,
            stats: { ...(previous?.stats || {}), halftime_goals: halftimeGoals, source: previous?.stats?.source || "openligadb" }
          });
        }
      }
      for (const batch of chunks(halftimeUpserts, 150)) {
        const { error } = await db.from("match_statistics").upsert(batch, { onConflict: "match_id,team_id" });
        if (error) throw new Error(leagueSource.name + " OpenLigaDB devre skorları kaydedilemedi: " + error.message);
        openLigaHalftimeRowsUpserted += batch.length;
      }
    }

    // Free supplemental fixture source for the 2026/27 Süper Lig and Primeira Liga gaps.
    // The published dataset is for informational, non-commercial use; attribution is documented.
    const supplementalLeagues = [
      { key: "TUR_1_super-lig", name: "Süper Lig", country: "Türkiye" },
      { key: "POR_1_primeira-liga", name: "Primeira Liga", country: "Portekiz" }
    ];
    for (const leagueSource of supplementalLeagues) {
      const localLeague: any = leagueByName.get(leagueNameKey(leagueSource.name));
      if (!localLeague?.id) continue;
      const url = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/" + leagueSource.key + "/fixtures_2627.csv";
      const response = await fetch(url, { headers: { "Accept": "text/csv" }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) {
        errors.push("Open-Matchday " + leagueSource.name + ": HTTP " + response.status);
        continue;
      }
      const fixtureRows = parseCsv(await response.text());
      const { data: existingLeagueMatches, error: existingLeagueMatchesError } = await db.from("matches")
        .select("home_team_id,away_team_id,kickoff_at").eq("league_id", localLeague.id)
        .gte("kickoff_at", new Date().toISOString());
      if (existingLeagueMatchesError) throw new Error("Mevcut " + leagueSource.name + " fikstürü okunamadı: " + existingLeagueMatchesError.message);
      const existingKeys = new Set((existingLeagueMatches || []).map((m: any) =>
        [new Date(m.kickoff_at).toISOString().slice(0,10), norm(teamNameById.get(m.home_team_id) || ""),
          norm(teamNameById.get(m.away_team_id) || "")].join("|")));
      let supplementalAdded = 0;
      for (const row of fixtureRows) {
        // The source uses 22:00 as an unconfirmed placeholder; do not publish a guessed kickoff.
        if (!row.date || !row.home || !row.away || !row.time || row.time === "22:00") continue;
        const key = [row.date, norm(row.home), norm(row.away)].join("|");
        if (existingKeys.has(key)) continue;
        const homeName = norm(row.home), awayName = norm(row.away);
        const homeExternal = "openmatchday:team:" + homeName;
        const awayExternal = "openmatchday:team:" + awayName;
        const homeId = teamIdByKey.get(teamKey(row.home)) || teamIdByName.get(homeName) || null;
        const awayId = teamIdByKey.get(teamKey(row.away)) || teamIdByName.get(awayName) || null;
        if (!homeId && !teamRows.has(homeExternal)) teamRows.set(homeExternal, { external_id: homeExternal, name: row.home, country: leagueSource.country, logo_url: null });
        if (!awayId && !teamRows.has(awayExternal)) teamRows.set(awayExternal, { external_id: awayExternal, name: row.away, country: leagueSource.country, logo_url: null });
        const kickoff = new Date(row.date + "T" + row.time + ":00+00:00");
        if (!Number.isFinite(kickoff.getTime())) continue;
        pendingMatches.push({
          external_id: "openmatchday:" + leagueSource.key + ":" + row.date + ":" + homeName + ":" + awayName,
          league_id: localLeague.id, home_team_id: homeId, away_team_id: awayId,
          home_external_id: homeExternal, away_external_id: awayExternal,
          kickoff_at: kickoff.toISOString(), status: "scheduled", home_score: null, away_score: null,
          source_payload: { source: "openmatchday", competition: leagueSource.name, round: row.gw || null,
            source_date: row.date, source_time: row.time, time_zone_note: "Sabit UTC+0 (CET-1) saat dilimi; yaz saati döneminde yerel saatten bir saat farklı olabilir.",
            synced_at: new Date().toISOString() }
        });
        existingKeys.add(key);
        supplementalAdded++;
      }
      if (supplementalAdded) {
        syncedCompetitions.push(leagueSource.name + " (Open-Matchday ek fikstür)");
        seen += supplementalAdded;
      }
    }

    const teams = [...teamRows.values()];
    const teamIdByExternal = new Map<string,string>();
    for (const batch of chunks(teams, 150)) {
      const { data, error } = await db.from("teams").upsert(batch, { onConflict: "external_id" }).select("id,external_id");
      if (error) throw new Error("Takımlar kaydedilemedi: " + error.message);
      for (const row of data || []) teamIdByExternal.set(row.external_id, row.id);
    }
    for (const team of teams) {
      const id = teamIdByExternal.get(team.external_id);
      if (id) { teamNameById.set(id, team.name); teamIdByName.set(norm(team.name), id); const key = teamKey(team.name); if (key && !teamIdByKey.has(key)) teamIdByKey.set(key, id); }
    }
    // Date-window responses can overlap when an upstream provider normalizes
    // boundaries. Keep one canonical row per provider match ID before upsert.
    const sourcePriority = (source: string) => ({ openfoot: 1, openligadb: 2, openmatchday: 3, openfootball: 4 } as Record<string,number>)[source] ?? 9;
    const statusPriority = (status: string) => ({ finished: 6, live: 5, halftime: 5, postponed: 4, cancelled: 4, scheduled: 1 } as Record<string,number>)[status] ?? 0;
    const matchKey = (row: any) => [
      row.league_id, new Date(row.kickoff_at).toISOString().slice(0,10),
      row.home_team_id, row.away_team_id
    ].join("|");
    const mappedMatchRows: any[] = pendingMatches.map(m => ({
      external_id: m.external_id, league_id: m.league_id,
      home_team_id: m.home_team_id || teamIdByExternal.get(m.home_external_id),
      away_team_id: m.away_team_id || teamIdByExternal.get(m.away_external_id),
      kickoff_at: m.kickoff_at, status: m.status, home_score: m.home_score, away_score: m.away_score,
      source_payload: m.source_payload
    }));
    const unresolvedMatchRows = mappedMatchRows.filter(m => !m.home_team_id || !m.away_team_id || m.home_team_id === m.away_team_id);
    if (unresolvedMatchRows.length) errors.push(unresolvedMatchRows.length + " maç takım eşleşmesi eksik olduğu için kaydedilmedi.");
    const matchRowsRaw = mappedMatchRows.filter(m => m.home_team_id && m.away_team_id && m.home_team_id !== m.away_team_id);

    // Collapse duplicate provider fixtures in this sync before writing.
    const pendingByKey = new Map<string, any>();
    for (const row of matchRowsRaw) {
      const key = matchKey(row), previous = pendingByKey.get(key);
      if (!previous) { pendingByKey.set(key, row); continue; }
      const rowPriority = sourcePriority(row.source_payload?.source);
      const previousPriority = sourcePriority(previous.source_payload?.source);
      const winner = rowPriority <= previousPriority ? row : previous;
      const other = winner === row ? previous : row;
      const providerIds: Record<string,string> = {
        ...(other.source_payload?.provider_ids || {}),
        ...(winner.source_payload?.provider_ids || {})
      };
      if (other.source_payload?.source) providerIds[other.source_payload.source] = other.external_id;
      if (winner.source_payload?.source) providerIds[winner.source_payload.source] = winner.external_id;
      winner.home_score = winner.home_score ?? other.home_score;
      winner.away_score = winner.away_score ?? other.away_score;
      if (statusPriority(other.status) > statusPriority(winner.status)) winner.status = other.status;
      winner.source_payload = {
        ...winner.source_payload, provider_ids: providerIds,
        provider_sources: Object.keys(providerIds)
      };
      pendingByKey.set(key, winner);
    }
    const matchRows = [...pendingByKey.values()];

    // Find already stored fixtures by league/date/teams, not provider-specific IDs.
    const existingByKey = new Map<string, any>();
    const byLeague = new Map<string, any[]>();
    for (const row of matchRows) {
      if (!byLeague.has(row.league_id)) byLeague.set(row.league_id, []);
      byLeague.get(row.league_id)!.push(row);
    }
    for (const [leagueId, rows] of byLeague) {
      const times = rows.map(row => new Date(row.kickoff_at).getTime());
      const startDate = new Date(Math.min(...times) - 86400000).toISOString();
      const endDate = new Date(Math.max(...times) + 86400000).toISOString();
      const { data, error } = await db.from("matches")
        .select("id,external_id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,source_payload")
        .eq("league_id", leagueId).gte("kickoff_at", startDate).lte("kickoff_at", endDate).range(0,9999);
      if (error) throw new Error("Mevcut fikstür anahtarları okunamadı: " + error.message);
      for (const existingRow of data || []) existingByKey.set(matchKey(existingRow), existingRow);
    }

    const updateRows: any[] = [], insertRows: any[] = [];
    for (const row of matchRows) {
      const existingRow = existingByKey.get(matchKey(row));
      if (!existingRow) {
        const source = row.source_payload?.source;
        const providerIds: Record<string,string> = { ...(row.source_payload?.provider_ids || {}) };
        if (source) providerIds[source] = row.external_id;
        row.source_payload = { ...row.source_payload, provider_ids: providerIds, provider_sources: Object.keys(providerIds) };
        insertRows.push(row);
        continue;
      }
      const rowPriority = sourcePriority(row.source_payload?.source);
      const existingPriority = sourcePriority(existingRow.source_payload?.source);
      const rowWins = rowPriority <= existingPriority;
      const providerIds: Record<string,string> = {
        ...(existingRow.source_payload?.provider_ids || {}),
        ...(row.source_payload?.provider_ids || {})
      };
      if (existingRow.source_payload?.source) providerIds[existingRow.source_payload.source] = existingRow.external_id;
      if (row.source_payload?.source) providerIds[row.source_payload.source] = row.external_id;
      const preferred = rowWins ? row : existingRow;
      const scorePreferred = rowWins && (row.home_score !== null || row.away_score !== null) ? row : existingRow;
      updateRows.push({
        id: existingRow.id,
        external_id: rowPriority < existingPriority ? row.external_id : existingRow.external_id,
        league_id: row.league_id,
        home_team_id: row.home_team_id,
        away_team_id: row.away_team_id,
        kickoff_at: preferred.kickoff_at,
        status: statusPriority(row.status) > statusPriority(existingRow.status) ? row.status : existingRow.status,
        home_score: scorePreferred.home_score ?? row.home_score ?? existingRow.home_score,
        away_score: scorePreferred.away_score ?? row.away_score ?? existingRow.away_score,
        source_payload: {
          ...(preferred.source_payload || {}),
          provider_ids: providerIds,
          provider_sources: Object.keys(providerIds)
        }
      });
    }
    for (const batch of chunks(updateRows, 100)) {
      const { error } = await db.from("matches").upsert(batch, { onConflict: "id" });
      if (error) throw new Error("Mevcut maçlar güncellenemedi: " + error.message);
      updated += batch.length;
    }
    for (const batch of chunks(insertRows, 100)) {
      const { data, error } = await db.from("matches").upsert(batch, { onConflict: "external_id" }).select("id");
      if (error) throw new Error("Yeni maçlar kaydedilemedi: " + error.message);
      inserted += data?.length || 0;
    }
    // Import only supplied statistics; blank source fields remain null, never zero.
    let statisticsRowsUpserted = 0;
    const parseStat = (value: string) => value === undefined || value === null || value.trim() === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
    for (const leagueSource of [
      { key: "TUR_1_super-lig", name: "Süper Lig" },
      { key: "POR_1_primeira-liga", name: "Primeira Liga" },
      { key: "ENG_1_premier-league", name: "Premier League" },
      { key: "ESP_1_la-liga", name: "La Liga" },
      { key: "GER_1_bundesliga", name: "Bundesliga" },
      { key: "ITA_1_serie-a", name: "Serie A" },
      { key: "FRA_1_ligue-1", name: "Ligue 1" },
      { key: "NED_1_eredivisie", name: "Eredivisie" },
      { key: "UEFA_1_champions-league", name: "UEFA Champions League" },
      { key: "UEFA_1_europa-league", name: "UEFA Europa League" },
      { key: "UEFA_1_conference-league", name: "UEFA Conference League" }
    ]) {
      const localLeague: any = leagueByName.get(leagueNameKey(leagueSource.name));
      if (!localLeague?.id) continue;
      const response = await fetch("https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/" +
        leagueSource.key + "/results_2627.csv", { headers: { "Accept": "text/csv" }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) { errors.push("Open-Matchday istatistik " + leagueSource.name + ": HTTP " + response.status); continue; }
      const resultRows = parseCsv(await response.text());
      const { data: finishedMatches, error: finishedError } = await db.from("matches")
        .select("id,home_team_id,away_team_id,kickoff_at").eq("league_id", localLeague.id)
        .eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null);
      if (finishedError) throw new Error(leagueSource.name + " tamamlanmış maçları okunamadı: " + finishedError.message);
      const matchByKey = new Map<string, any>();
      for (const match of finishedMatches || []) {
        const key = [new Date(match.kickoff_at).toISOString().slice(0,10),
          norm(teamNameById.get(match.home_team_id) || ""), norm(teamNameById.get(match.away_team_id) || "")].join("|");
        matchByKey.set(key, match);
      }
      const statUpserts: any[] = [];
      for (const row of resultRows) {
        if (!row.date || !row.home || !row.away || row.ft_home === "" || row.ft_away === "") continue;
        const match = matchByKey.get([row.date, norm(row.home), norm(row.away)].join("|"));
        if (!match) continue;
        const homeStats = {
          shots: parseStat(row.home_shots), shots_on_target: parseStat(row.home_target),
          fouls: parseStat(row.home_fouls), corners: parseStat(row.home_corners),
          corners_first_half: parseStat(row.home_corners_1h), corners_second_half: parseStat(row.home_corners_2h),
          yellow_cards: parseStat(row.home_yellow), red_cards: parseStat(row.home_red),
          halftime_goals: parseStat(row.ht_home), source: "openmatchday"
        };
        const awayStats = {
          shots: parseStat(row.away_shots), shots_on_target: parseStat(row.away_target),
          fouls: parseStat(row.away_fouls), corners: parseStat(row.away_corners),
          corners_first_half: parseStat(row.away_corners_1h), corners_second_half: parseStat(row.away_corners_2h),
          yellow_cards: parseStat(row.away_yellow), red_cards: parseStat(row.away_red),
          halftime_goals: parseStat(row.ht_away), source: "openmatchday"
        };
        const hasStats = (value: any) => Object.entries(value).some(([key, v]) => key !== "source" && v !== null);
        if (hasStats(homeStats)) statUpserts.push({ match_id: match.id, team_id: match.home_team_id, stats: homeStats });
        if (hasStats(awayStats)) statUpserts.push({ match_id: match.id, team_id: match.away_team_id, stats: awayStats });
      }
      for (const batch of chunks(statUpserts, 150)) {
        const { error } = await db.from("match_statistics").upsert(batch, { onConflict: "match_id,team_id" });
        if (error) throw new Error(leagueSource.name + " istatistikleri kaydedilemedi: " + error.message);
        statisticsRowsUpserted += batch.length;
      }
    }

    // Import historical goal-minute events from the free 2026/27 compilation.
    // This is a post-match timeline only; it is not a live event feed.
    let goalEventsUpserted = 0;
    for (const leagueSource of [
      { key: "ENG_1_premier-league", name: "Premier League" },
      { key: "ESP_1_la-liga", name: "La Liga" },
      { key: "GER_1_bundesliga", name: "Bundesliga" },
      { key: "ITA_1_serie-a", name: "Serie A" },
      { key: "FRA_1_ligue-1", name: "Ligue 1" },
      { key: "UEFA_1_champions-league", name: "UEFA Champions League" },
      { key: "UEFA_1_europa-league", name: "UEFA Europa League" },
      { key: "UEFA_1_conference-league", name: "UEFA Conference League" }
    ]) {
      const localLeague: any = leagueByName.get(leagueNameKey(leagueSource.name));
      if (!localLeague?.id) continue;
      const response = await fetch("https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/" +
        leagueSource.key + "/goals_2627.csv", { headers: { "Accept": "text/csv" }, signal: AbortSignal.timeout(15000) });
      if (response.status === 404) continue;
      if (!response.ok) { errors.push("Open-Matchday gol dakikaları " + leagueSource.name + ": HTTP " + response.status); continue; }
      const goalRows = parseCsv(await response.text());
      const { data: finishedMatches, error: finishedError } = await db.from("matches")
        .select("id,home_team_id,away_team_id,kickoff_at").eq("league_id", localLeague.id)
        .eq("status", "finished").not("home_score", "is", null).not("away_score", "is", null);
      if (finishedError) throw new Error(leagueSource.name + " maç olayları okunamadı: " + finishedError.message);
      const matchByKey = new Map<string, any>();
      for (const match of finishedMatches || []) {
        const key = [new Date(match.kickoff_at).toISOString().slice(0,10),
          norm(teamNameById.get(match.home_team_id) || ""), norm(teamNameById.get(match.away_team_id) || "")].join("|");
        matchByKey.set(key, match);
      }
      const eventRows: any[] = [];
      const seenGoals = new Map<string, number>();
      for (const row of goalRows) {
        if (!row.date || !row.home || !row.away || !row.minute) continue;
        const matchKey = [row.date, norm(row.home), norm(row.away)].join("|");
        const match = matchByKey.get(matchKey);
        if (!match) continue;
        const minuteText = String(row.minute).trim();
        const minuteMatch = minuteText.match(/^(\d{1,3})(?:\+(\d{1,2}))?$/);
        if (!minuteMatch) continue;
        const minute = Number(minuteMatch[1]);
        if (!Number.isInteger(minute) || minute < 0 || minute > 150) continue;
        const sequenceKey = match.id + "|" + minuteText;
        const sequence = (seenGoals.get(sequenceKey) || 0) + 1;
        seenGoals.set(sequenceKey, sequence);
        eventRows.push({
          match_id: match.id, team_id: null, event_type: "goal", minute,
          external_id: "openmatchday:goal:" + leagueSource.key + ":" + row.date + ":" +
            norm(row.home) + ":" + norm(row.away) + ":" + minuteText + ":" + sequence,
          details: {
            source: "openmatchday", scorer: row.scorer || null, added_time: minuteMatch[2] ? Number(minuteMatch[2]) : null,
            score_home: parseStat(row.score_home), score_away: parseStat(row.score_away),
            scoring_team: null, note: "Gol dakikası mevcut; golü atan taraf kaynakta belirtilmediği için takım eşleştirilmedi."
          }
        });
      }
      for (const batch of chunks(eventRows, 150)) {
        const { error } = await db.from("match_events").upsert(batch, { onConflict: "external_id" });
        if (error) throw new Error(leagueSource.name + " gol olayları kaydedilemedi: " + error.message);
        goalEventsUpserted += batch.length;
      }
    }

    // Free Premier League availability feed from the public Fantasy Premier League API.
    // This covers only the English Premier League; other competitions remain explicitly unavailable.
    let playerAvailabilityUpserted = 0;
    try {
      const fplResponse = await fetch("https://fantasy.premierleague.com/api/bootstrap-static/", {
        headers: { "Accept": "application/json", "User-Agent": "Skorzeka/1.0" },
        signal: AbortSignal.timeout(15000)
      });
      if (!fplResponse.ok) errors.push("Fantasy Premier League oyuncu uygunluğu: HTTP " + fplResponse.status);
      else {
        const fpl = await fplResponse.json();
        const fplTeams = new Map((fpl.teams || []).map((team: any) => [team.id, team.name]));
        const teamAliases: Record<string,string> = {
          "man city": "manchester city", "man utd": "manchester united fc",
          "nott m forest": "nottingham forest", "spurs": "tottenham",
          "newcastle": "newcastle", "wolves": "wolverhampton wanderers",
          "west ham": "west ham united", "brighton": "brighton",
          "bournemouth": "bournemouth", "leeds": "leeds", "burnley": "burnley"
        };
        const statusMap: Record<string,string> = { a:"available", d:"doubtful", i:"injured", s:"suspended", u:"unavailable" };
        const availabilityRows = (fpl.elements || []).map((player: any) => {
          const fplTeamName = String(fplTeams.get(player.team) || "");
          const lookupName = teamAliases[norm(fplTeamName)] || fplTeamName;
          const teamId = teamIdByKey.get(teamKey(lookupName)) || teamIdByName.get(norm(lookupName)) || null;
          const status = statusMap[String(player.status || "").toLowerCase()];
          if (!player.id || !player.web_name || !status) return null;
          const newsAdded = player.news_added ? new Date(player.news_added) : null;
          return {
            external_id: "fpl:player:" + player.id, player_name: player.web_name, team_id: teamId,
            team_name: fplTeamName, competition: "Premier League", availability_status: status,
            chance_of_playing: Number.isInteger(player.chance_of_playing_next_round) ? player.chance_of_playing_next_round : null,
            news: player.news || null, source: "fantasy-premier-league",
            source_updated_at: newsAdded && Number.isFinite(newsAdded.getTime()) ? newsAdded.toISOString() : null,
            synced_at: new Date().toISOString(),
            source_payload: { element_type: player.element_type, status: player.status, chance_of_playing_next_round: player.chance_of_playing_next_round }
          };
        }).filter(Boolean);
        for (const batch of chunks(availabilityRows, 150)) {
          const { error } = await db.from("player_availability").upsert(batch, { onConflict: "external_id" });
          if (error) throw new Error("Oyuncu uygunluk kayıtları kaydedilemedi: " + error.message);
          playerAvailabilityUpserted += batch.length;
        }
      }
    } catch (availabilityError) {
      errors.push("Fantasy Premier League oyuncu uygunluğu: " + String(availabilityError).slice(0,300));
    }

    const completedRows = matchRows.filter(m => m.status === "finished" && m.home_score !== null && m.away_score !== null);
    if (completedRows.length) {
      const ids = completedRows.map(m => m.external_id);
      const saved = await db.from("matches").select("id,home_score,away_score,status").in("external_id", ids);
      if (!saved.error && saved.data) await settlePredictions(db, saved.data);
    }

    const finalStatus = errors.length ? ((inserted + updated) > 0 ? "partial" : "failed") : "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: finalStatus,
      events_seen: seen, events_inserted: inserted, events_updated: updated,
      details: {
        source, team_count: teams.length, saved_match_count: matchRows.length,
        statistics_rows_upserted: statisticsRowsUpserted,
        openligadb_halftime_rows_upserted: openLigaHalftimeRowsUpserted, goal_events_upserted: goalEventsUpserted,
        player_availability_upserted: playerAvailabilityUpserted,
        supplemental_source: "open-matchday (non-commercial; attribution in README)",
        statistics_competitions: ["Süper Lig","Primeira Liga","Premier League","La Liga","Bundesliga","Serie A","Ligue 1","Eredivisie","UEFA Champions League","UEFA Europa League","UEFA Conference League"],
        errors, window_diagnostics: windowDiagnostics,
        note: source === "openligadb"
          ? "Anahtarsız ücretsiz topluluk kaynağı; Bundesliga, Premier League, La Liga ve Şampiyonlar Ligi. İddaa bülteninin tamamı değildir."
          : "OpenFoot ücretsiz Starter verileri; yaklaşan Bundesliga, Premier League ve Şampiyonlar Ligi fikstürleri ayrıca OpenLigaDB ile yenilenir."
      },
      error_message: errors.length ? errors.join(" | ").slice(0,2000) : null
    }).eq("id", syncRow.id);
    return json({
      ok: true, source, status: finalStatus, matches_seen: seen, inserted, updated, teams: teams.length,
      statistics_rows_upserted: statisticsRowsUpserted, goal_events_upserted: goalEventsUpserted,
      player_availability_upserted: playerAvailabilityUpserted,
      errors,
      coverage: source === "openligadb" ? ["Bundesliga","Premier League","UEFA Champions League"] : syncedCompetitions,
      requires_openfoot_key_for_broader_coverage: source === "openligadb",
      message: source === "openligadb"
        ? "Ücretsiz ve anahtarsız fikstürler yüklendi. Daha geniş lig kapsamı için OpenFoot ücretsiz Starter anahtarını yönetici alanına ekleyebilirsin."
        : "OpenFoot sezon fikstürleri ve sonuçları senkronize edildi. Eşleşen ligler: " + syncedCompetitions.join(", ")
    });
  } catch (error) {
    await db.from("data_sync_runs").update({ finished_at: new Date().toISOString(), status: "failed", events_seen: seen, events_inserted: inserted, events_updated: updated, error_message: String(error).slice(0,2000) }).eq("id", syncRow.id);
    return json({ error: String(error), matches_seen: seen, inserted, updated }, 500);
  }
});