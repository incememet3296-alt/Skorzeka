import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
const season = (() => { const d = new Date(); const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return y + "/" + String((y + 1) % 100).padStart(2, "0"); })();

async function fetchJson(url: string, key: string) {
  const response = await fetch(url, {
    headers: { "Accept": "application/json", "Authorization": "Bearer " + key, "User-Agent": "SKORZE-AI/1.0" },
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("OpenFoot HTTP " + response.status + " for " + url + ": " + String(payload?.error?.message || payload?.message || "").slice(0, 250));
  return payload;
}
function extractPlayers(payload: any): any[] {
  const d = payload?.data;
  if (Array.isArray(d)) return d;
  for (const candidate of [d?.players, d?.squad, d?.roster, d?.members, d?.team?.players, d?.data?.players]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}
function playerCore(raw: any) {
  const p = raw?.player && typeof raw.player === "object" ? { ...raw.player, ...raw } : raw;
  const id = p?.id ?? p?.playerId ?? p?.externalId;
  const name = p?.name ?? p?.fullName ?? p?.full_name ?? p?.displayName;
  if (id === undefined || id === null || !name) return null;
  const positionValue = p.position?.name ?? p.position?.label ?? p.positionName ?? p.position ?? null;
  return {
    external_id: String(id),
    full_name: String(name),
    web_name: String(p.shortName ?? p.webName ?? p.nickname ?? name),
    position: typeof positionValue === "string" ? positionValue : null,
    raw_payload: p,
  };
}
function numberOrNull(...values: any[]) {
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
function extractScorers(payload: any): any[] {
  const d = payload?.data;
  if (Array.isArray(d)) return d;
  for (const candidate of [d?.scorers, d?.players, d?.rankings, d?.items, d?.data]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);
  const db = createClient(url, service, { auth: { persistSession: false } });

  let authorized = false;
  const cronSecret = req.headers.get("x-cron-secret") || "";
  if (cronSecret) {
    const { data } = await db.rpc("skorzeka_verify_cron_secret", { p_secret: cronSecret });
    authorized = data === true;
  }
  if (!authorized) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Yönetici oturumu gerekiyor." }, 401);
    const auth = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: userData, error: authError } = await auth.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    const { data: isAdmin, error: adminError } = await auth.rpc("is_skorzeka_admin");
    if (adminError || isAdmin !== true) return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
    authorized = true;
  }

  let requestBody: any = {};
  try { requestBody = await req.json(); } catch { requestBody = {}; }
  const requestedLeagueName = String(requestBody.league || "Süper Lig");
  const requestedLeagueKey = norm(requestedLeagueName);

  const now = new Date().toISOString();
  const source = "openfoot_multi_league_players";
  await db.from("player_source_status").upsert({
    source, enabled: true, status: "syncing", last_attempt_at: now, last_error: null,
    commercial_use_status: "terms_review_required",
    coverage: { season, requested_league: requestedLeagueName, scope: "club squads and league scorer aggregates", provider: "OpenFoot API Starter", note: "Starter scope does not provide confirmed lineups or per-match player minutes." },
    updated_at: now,
  }, { onConflict: "source" });

  try {
    const { data: keyValue, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
    if (keyError || typeof keyValue !== "string" || !keyValue.startsWith("of_live_")) {
      throw new Error("OpenFoot anahtarı güvenli kasada bulunamadı veya doğrulanamadı.");
    }
    const { data: leagues, error: leagueError } = await db.from("leagues")
      .select("id,name,country,season").eq("is_active", true);
    if (leagueError) throw leagueError;

    const { data: matches, error: matchError } = await db.from("matches")
      .select("league_id,home_team_id,away_team_id,kickoff_at,source_payload")
      .gte("kickoff_at", new Date(Date.UTC(Number(season.slice(0,4)), 6, 1)).toISOString())
      .range(0, 19999);
    if (matchError) throw matchError;

    const leagueMap = new Map((leagues || []).map((l: any) => [l.id, l]));
    const teams = new Map<string, any>();
    const competitions = new Map<string, any>();
    for (const match of matches || []) {
      const league: any = leagueMap.get(match.league_id);
      const payload = match.source_payload || {};
      if (payload.source !== "openfoot") continue;
      if (!league || norm(league.name) !== requestedLeagueKey) continue;
      const raw = payload.raw || {};
      const competitionId = raw.competitionId || raw.competition?.id || null;
      if (competitionId && league) competitions.set(league.id, { league, competitionId });
      for (const side of [
        { providerTeam: raw.homeTeam, internalId: match.home_team_id },
        { providerTeam: raw.awayTeam, internalId: match.away_team_id },
      ]) {
        if (!side.providerTeam?.id || !side.internalId) continue;
        const key = String(side.providerTeam.id);
        const existing = teams.get(key);
        if (!existing || (league?.country !== "Avrupa" && existing.country === "Avrupa")) {
          teams.set(key, {
            providerTeamId: key,
            teamId: side.internalId,
            teamName: side.providerTeam.name || "Unknown team",
            leagueName: league?.name || payload.competition || "Unknown competition",
            country: league?.country || null,
          });
        }
      }
    }
    if (!teams.size) throw new Error("İstenen lig için OpenFoot kaynaklı eşleşmiş takım kimliği bulunamadı: " + requestedLeagueName);

    const teamList = [...teams.values()];
    const squadResults: any[] = [];
    let next = 0;
    const worker = async () => {
      while (true) {
        const index = next++;
        if (index >= teamList.length) return;
        const team = teamList[index];
        try {
          const payload = await fetchJson("https://openfootapi.com/v1/teams/" + encodeURIComponent(team.providerTeamId) + "/squad", keyValue);
          const rawPlayers = extractPlayers(payload);
          if (!rawPlayers.length) {
            squadResults[index] = { team, players: [], error: "Squad yanıtında oyuncu listesi bulunamadı." };
            continue;
          }
          squadResults[index] = { team, players: rawPlayers, error: null };
        } catch (error) {
          squadResults[index] = { team, players: [], error: error instanceof Error ? error.message : String(error) };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, teamList.length) }, () => worker()));

    const profileRows: any[] = [];
    const playerContext = new Map<string, any>();
    const leaguePlayerCounts: Record<string, number> = {};
    const teamErrors = squadResults.filter(x => x?.error).map(x => ({ team: x.team.teamName, error: x.error }));
    for (const result of squadResults) {
      if (!result || result.error) continue;
      for (const rawPlayer of result.players) {
        const p = playerCore(rawPlayer);
        if (!p) continue;
        const row = {
          provider: "openfoot",
          external_id: p.external_id,
          full_name: p.full_name,
          web_name: p.web_name,
          position: p.position,
          team_id: result.team.teamId,
          team_name: result.team.teamName,
          competition: result.team.leagueName,
          season,
          availability_status: "unknown",
          source_updated_at: now,
          synced_at: now,
          raw_payload: { ...p.raw_payload, source_competition: result.team.leagueName, source_team_id: result.team.providerTeamId },
        };
        profileRows.push(row);
        playerContext.set(p.external_id, { ...row, team_id: result.team.teamId, team_name: result.team.teamName, competition: result.team.leagueName });
        leaguePlayerCounts[result.team.leagueName] = (leaguePlayerCounts[result.team.leagueName] || 0) + 1;
      }
    }

    const playerIdMap = new Map<string, string>();
    for (let i = 0; i < profileRows.length; i += 100) {
      const { data, error } = await db.from("players").upsert(profileRows.slice(i, i + 100), { onConflict: "provider,external_id" }).select("id,external_id");
      if (error) throw error;
      for (const row of data || []) playerIdMap.set(String(row.external_id), row.id);
    }

    let scorerRowsSaved = 0;
    const scorerErrors: any[] = [];
    for (const { league, competitionId } of competitions.values()) {
      if (norm(league.name) === norm("Süper Lig")) continue; // OpenFoot explicitly reports no scorer/player-statistics coverage for this competition.
      try {
        const payload = await fetchJson("https://openfootapi.com/v1/scorers?competition=" + encodeURIComponent(String(competitionId)), keyValue);
        const scorers = extractScorers(payload);
        const statsUpserts: any[] = [];
        for (const item of scorers) {
          const p = playerCore(item);
          if (!p) continue;
          let playerId = playerIdMap.get(p.external_id);
          if (!playerId) {
            const context = playerContext.get(p.external_id);
            const row = {
              provider: "openfoot", external_id: p.external_id, full_name: p.full_name, web_name: p.web_name,
              position: p.position, team_id: context?.team_id || null, team_name: context?.team_name || null,
              competition: league.name, season, availability_status: "unknown",
              source_updated_at: now, synced_at: now, raw_payload: p.raw_payload,
            };
            const saved = await db.from("players").upsert(row, { onConflict: "provider,external_id" }).select("id,external_id").single();
            if (saved.error) throw saved.error;
            playerId = saved.data.id;
            playerIdMap.set(p.external_id, playerId);
          }
          const goals = numberOrNull(item.goals, item.statistics?.goals, item.stats?.goals, item.total?.goals, item.goals?.total);
          const assists = numberOrNull(item.assists, item.statistics?.assists, item.stats?.assists, item.total?.assists);
          const appearances = numberOrNull(item.appearances, item.apps, item.played, item.statistics?.appearances, item.statistics?.games?.appearances);
          const minutes = numberOrNull(item.minutes, item.statistics?.minutes, item.statistics?.games?.minutes);
          const starts = numberOrNull(item.starts, item.lineups, item.statistics?.starts, item.statistics?.games?.lineups);
          const expectedGoals = numberOrNull(item.expectedGoals, item.xG, item.statistics?.expectedGoals, item.stats?.xg);
          const expectedAssists = numberOrNull(item.expectedAssists, item.xA, item.statistics?.expectedAssists, item.stats?.xa);
          statsUpserts.push({
            player_id: playerId, provider: "openfoot", season, competition: league.name,
            minutes, starts, appearances, goals, assists, expected_goals: expectedGoals, expected_assists: expectedAssists,
            shots: numberOrNull(item.shots, item.statistics?.shots),
            key_passes: numberOrNull(item.keyPasses, item.key_passes, item.statistics?.keyPasses),
            clean_sheets: numberOrNull(item.cleanSheets, item.clean_sheets),
            yellow_cards: numberOrNull(item.yellowCards, item.yellow_cards),
            red_cards: numberOrNull(item.redCards, item.red_cards),
            stats: { source_payload: item, source: "openfoot_scorers" },
            updated_at: now,
          });
        }
        for (let i = 0; i < statsUpserts.length; i += 100) {
          const { error } = await db.from("player_season_stats").upsert(statsUpserts.slice(i, i + 100), { onConflict: "player_id,provider,season,competition" });
          if (error) throw error;
          scorerRowsSaved += statsUpserts.slice(i, i + 100).length;
        }
      } catch (error) {
        scorerErrors.push({ competition: league.name, error: error instanceof Error ? error.message : String(error) });
      }
    }

    const coverage = {
      provider: "OpenFoot API Starter",
      season,
      scope: "current squads and league scorer aggregates", requested_league: requestedLeagueName, requested_league: requestedLeagueName,
      teams_requested: teamList.length,
      teams_succeeded: squadResults.filter(x => x && !x.error).length,
      players_received: profileRows.length,
      players_saved: playerIdMap.size,
      scorer_rows_saved: scorerRowsSaved,
      leagues: [...new Set(teamList.map(t => t.leagueName))],
      player_counts_by_league: leaguePlayerCounts,
      team_errors: teamErrors.slice(0, 20),
      scorer_errors: scorerErrors,
      limitations: [
        "Squad roster is not proof of match availability.",
        "Starter tier does not provide confirmed starting lineups or player-by-player match history.",
        "Missing minutes and xG/xA remain null; no values are estimated.",
        "Commercial use remains subject to provider and upstream source terms.",
        ...(requestedLeagueKey === norm("Süper Lig") ? ["OpenFoot scorer endpoint currently reports feature_not_available for Süper Lig."] : [])
      ],
    };
    const hasAnyData = profileRows.length > 0 || scorerRowsSaved > 0;
    const hasErrors = teamErrors.length > 0 || scorerErrors.length > 0;
    const finalStatus = hasAnyData ? (hasErrors ? "partial" : "success") : "error";
    await db.from("player_source_status").upsert({
      source, enabled: true, status: finalStatus, last_attempt_at: now,
      last_success_at: hasAnyData ? now : null,
      last_error: hasErrors ? JSON.stringify({ teamErrors: teamErrors.slice(0, 10), scorerErrors }).slice(0, 1500) : null,
      commercial_use_status: "terms_review_required", coverage, updated_at: new Date().toISOString(),
    }, { onConflict: "source" });
    return json({
      success: hasAnyData, status: finalStatus, source, season,
      teams_requested: teamList.length, teams_succeeded: coverage.teams_succeeded,
      players_saved: playerIdMap.size, scorer_rows_saved: scorerRowsSaved,
      leagues: coverage.leagues, player_counts_by_league: leaguePlayerCounts,
      limitations: coverage.limitations,
      errors: { teams: teamErrors.length, scorers: scorerErrors.length },
    }, hasAnyData ? 200 : 502);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("player_source_status").upsert({
      source, enabled: true, status: "error", last_attempt_at: now, last_error: message.slice(0, 1500),
      commercial_use_status: "terms_review_required", updated_at: new Date().toISOString(),
    }, { onConflict: "source" });
    return json({ success: false, error: message }, 502);
  }
});