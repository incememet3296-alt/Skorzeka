import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => (s || "").toLowerCase().replace(/ı/g, "i").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const leagueConfig: Record<string, { id: number; country: string }> = {
  "super lig": { id: 203, country: "Türkiye" },
  "premier league": { id: 39, country: "İngiltere" },
  "la liga": { id: 140, country: "İspanya" },
  "bundesliga": { id: 78, country: "Almanya" },
  "serie a": { id: 135, country: "İtalya" },
  "ligue 1": { id: 61, country: "Fransa" },
  "eredivisie": { id: 88, country: "Hollanda" },
  "primeira liga": { id: 94, country: "Portekiz" },
  "uefa champions league": { id: 2, country: "Avrupa" },
  "uefa europa league": { id: 3, country: "Avrupa" },
  "uefa conference league": { id: 848, country: "Avrupa" },
};
let lastApiRequestAt = 0;
async function apiGet(path: string, key: string) {
  const waitMs = Math.max(0, 6100 - (Date.now() - lastApiRequestAt));
  if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
  lastApiRequestAt = Date.now();
  const response = await fetch("https://v3.football.api-sports.io/" + path, {
    headers: { "x-apisports-key": key, "Accept": "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || (Array.isArray(payload.errors) && payload.errors.length)) {
    throw new Error("API-Football " + response.status + ": " + JSON.stringify(payload.errors || payload.message || {}).slice(0, 500));
  }
  return { payload, remaining: response.headers.get("x-ratelimit-requests-remaining") };
}
const sum = (items: any[], getter: (item: any) => any) => {
  const values = items.map(getter).map(v => v === null || v === undefined || v === "" ? null : Number(v))
    .filter(v => v !== null && Number.isFinite(v)) as number[];
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
};
const val = (v: any) => v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);
  const db = createClient(url, service, { auth: { persistSession: false } });

  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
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
    if (userData.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
    authorized = true;
  }

  const requestedName = String(body.league || "Süper Lig");
  const config = leagueConfig[norm(requestedName)];
  if (!config) return json({ error: "Desteklenen lig adı bulunamadı.", supported_leagues: Object.keys(leagueConfig) }, 400);

  if (body.api_football_api_key) {
    const { data, error } = await db.rpc("skorzeka_set_api_football_key", { p_key: String(body.api_football_api_key).trim() });
    if (error || data !== true) return json({ error: "API-Football anahtarı güvenli kasaya kaydedilemedi: " + (error?.message || "unknown") }, 400);
  }
  const { data: savedKey, error: keyError } = await db.rpc("skorzeka_get_api_football_key");
  if (keyError || typeof savedKey !== "string" || savedKey.length < 20) {
    return json({ error: "API-Football anahtarı henüz kaydedilmedi. Yönetim panelinden ücretsiz API anahtarını ekleyin." }, 400);
  }

  const season = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1;
  const seasonText = String(season) + "-" + String((season + 1) % 100).padStart(2, "0");
  const source = "api_football_players_" + norm(requestedName).replace(/\s+/g, "_");
  const { data: previousStatus } = await db.from("player_source_status").select("coverage").eq("source", source).maybeSingle();
  let startPage = Math.max(1, Number(previousStatus?.coverage?.next_page || 1));
  const now = new Date().toISOString();
  await db.from("player_source_status").upsert({
    source, enabled: true, status: "syncing", last_attempt_at: now, last_error: null,
    commercial_use_status: "terms_review_required",
    coverage: { provider: "API-Football", league: requestedName, league_id: config.id, season, scope: "player profiles, season statistics and injury feed", next_page: startPage, total_pages: previousStatus?.coverage?.total_pages || null },
    updated_at: now,
  }, { onConflict: "source" });

  try {
    const leagueResult = await apiGet("leagues?id=" + config.id + "&season=" + season, savedKey);
    const leagueEntry = (leagueResult.payload.response || []).find((x: any) => Number(x.league?.id) === config.id);
    const seasonEntry = (leagueEntry?.seasons || []).find((x: any) => Number(x.year) === season);
    const coverage = seasonEntry?.coverage || {};
    if (!seasonEntry) throw new Error(requestedName + " için " + season + " sezonu API-Football hesabında bulunamadı.");
    if (coverage.players !== true) throw new Error(requestedName + " " + season + " sezonunda oyuncu profili/istatistik kapsamı açık değil. coverage.players=false.");
    
    const { data: localTeams, error: teamError } = await db.from("teams").select("id,name,country").eq("country", config.country);
    if (teamError) throw teamError;
    const teamMap = new Map<string, any>();
    for (const team of localTeams || []) {
      const key = norm(team.name);
      if (key && !teamMap.has(key)) teamMap.set(key, team);
      const short = key.replace(/\b(fc|fk|cf|sk|a s|as|kulubu|spor kulubu)\b/g, " ").replace(/\s+/g, " ").trim();
      if (short && !teamMap.has(short)) teamMap.set(short, team);
    }
    const mapTeam = (name: string) => {
      const key = norm(name);
      return teamMap.get(key) || teamMap.get(key.replace(/\b(fc|fk|cf|sk|a s|as|kulubu|spor kulubu)\b/g, " ").replace(/\s+/g, " ").trim()) || null;
    };

    let injuryByPlayer = new Map<string, any[]>();
    let injuryFeedStatus = "not_supported";
    if (coverage.injuries === true) {
      try {
        const injuryResult = await apiGet("injuries?league=" + config.id + "&season=" + season, savedKey);
        for (const item of injuryResult.payload.response || []) {
          const id = item.player?.id;
          if (id === null || id === undefined) continue;
          const key = String(id);
          if (!injuryByPlayer.has(key)) injuryByPlayer.set(key, []);
          injuryByPlayer.get(key)!.push({ type: item.player?.type || null, reason: item.player?.reason || null, fixture: item.fixture?.id || null, date: item.fixture?.date || null });
        }
        injuryFeedStatus = "available";
      } catch (error) {
        injuryFeedStatus = "error";
      }
    }

    const allEntries: any[] = [];
    let pageCount = Number(previousStatus?.coverage?.total_pages || 0);
    let lastRemaining: string | null = leagueResult.remaining;
    const maxPagesPerRun = 10;
    if (pageCount > 0 && startPage > pageCount) startPage = 1;
    const firstPageResult = await apiGet("players?league=" + config.id + "&season=" + season + "&page=" + startPage, savedKey);
    const firstRows = Array.isArray(firstPageResult.payload.response) ? firstPageResult.payload.response : [];
    allEntries.push(...firstRows);
    pageCount = Math.max(1, Number(firstPageResult.payload.paging?.total || pageCount || 1));
    lastRemaining = firstPageResult.remaining ?? lastRemaining;
    let pagesFetched = 1;
    const endPage = Math.min(pageCount, startPage + maxPagesPerRun - 1);
    for (let page = startPage + 1; page <= endPage; page++) {
      const result = await apiGet("players?league=" + config.id + "&season=" + season + "&page=" + page, savedKey);
      const responseRows = Array.isArray(result.payload.response) ? result.payload.response : [];
      allEntries.push(...responseRows);
      pagesFetched++;
      lastRemaining = result.remaining ?? lastRemaining;
      if (responseRows.length === 0) break;
    }
    const nextPage = (startPage + pagesFetched) > pageCount ? 1 : startPage + pagesFetched;

    const profileRows: any[] = [];
    const statsRowsByExternalId = new Map<string, any>();
    for (const entry of allEntries) {
      const p = entry.player || {};
      if (p.id === null || p.id === undefined || !p.name) continue;
      const statEntries = (entry.statistics || []).filter((s: any) => Number(s.league?.id) === config.id && Number(s.league?.season) === season);
      const latestStat = statEntries[statEntries.length - 1] || {};
      const teamName = latestStat.team?.name || "";
      const team = teamName ? mapTeam(teamName) : null;
      const injuries = injuryByPlayer.get(String(p.id)) || [];
      const nowMs = Date.now();
      const hasUpcomingInjury = injuries.some((injury: any) => injury.date && new Date(injury.date).getTime() >= nowMs);
      const injured = p.injured === true || hasUpcomingInjury;
      const playerRow = {
        provider: "api_football",
        external_id: String(p.id),
        full_name: String(p.name),
        web_name: String(p.name),
        position: latestStat.games?.position || null,
        team_id: team?.id || null,
        team_name: teamName || null,
        competition: requestedName,
        season: seasonText,
        availability_status: injured ? "injured" : "unknown",
        source_updated_at: now,
        synced_at: now,
        raw_payload: { profile: p, team_name: teamName, injuries, provider_league_id: config.id, season },
      };
      profileRows.push(playerRow);
      if (statEntries.length) {
        const stats = {
          player_id: null,
          provider: "api_football",
          season: seasonText,
          competition: requestedName,
          minutes: sum(statEntries, s => s.games?.minutes),
          starts: sum(statEntries, s => s.games?.lineups),
          appearances: sum(statEntries, s => s.games?.appearences ?? s.games?.appearances),
          goals: sum(statEntries, s => s.goals?.total),
          assists: sum(statEntries, s => s.goals?.assists),
          expected_goals: null,
          expected_assists: null,
          shots: sum(statEntries, s => s.shots?.total),
          key_passes: sum(statEntries, s => s.passes?.key),
          clean_sheets: null,
          yellow_cards: sum(statEntries, s => s.cards?.yellow),
          red_cards: sum(statEntries, s => s.cards?.red),
          stats: { provider: "api_football", player: p, statistics: statEntries },
          updated_at: now,
        };
        statsRowsByExternalId.set(String(p.id), stats);
      }
    }

    const playerIdMap = new Map<string, string>();
    for (let i = 0; i < profileRows.length; i += 100) {
      const { data, error } = await db.from("players").upsert(profileRows.slice(i, i + 100), { onConflict: "provider,external_id" }).select("id,external_id");
      if (error) throw error;
      for (const row of data || []) playerIdMap.set(String(row.external_id), row.id);
    }
    const statUpserts = [...statsRowsByExternalId.entries()].flatMap(([externalId, stats]) => {
      const playerId = playerIdMap.get(externalId);
      return playerId ? [{ ...stats, player_id: playerId }] : [];
    });
    for (let i = 0; i < statUpserts.length; i += 100) {
      const { error } = await db.from("player_season_stats").upsert(statUpserts.slice(i, i + 100), { onConflict: "player_id,provider,season,competition" });
      if (error) throw error;
    }

    const teamLinked = profileRows.filter(p => p.team_id).length;
    const resultCoverage = {
      provider: "API-Football",
      league: requestedName,
      league_id: config.id,
      country: config.country,
      season,
      coverage,
      player_pages_received: pagesFetched,
      total_player_pages: pageCount,
      next_page: nextPage,
      player_rows_received: allEntries.length,
      players_saved: playerIdMap.size,
      players_with_season_stats: statUpserts.length,
      players_linked_to_internal_teams: teamLinked,
      pages_synced: pagesFetched,
      total_pages: pageCount,
      next_page: nextPage,
      injury_feed_status: injuryFeedStatus,
      injuries_found: [...injuryByPlayer.values()].reduce((n, rows) => n + rows.length, 0),
      remaining_daily_requests_header: lastRemaining,
      limitations: [
        "xG/xA are stored as null unless the provider actually returns those fields.",
        "No starting XI or per-match minutes are inferred from season aggregates.",
        "Availability status is marked injured only when the provider profile or injury feed says so; no suspension is inferred.",
        "Provider coverage varies by league and season; only fields returned by the API are stored.",
        "Commercial/publication rights must be checked against provider and competition terms before monetized release."
      ],
    };
    const finalStatus = playerIdMap.size ? (nextPage === 1 ? "success" : "partial") : "empty";
    await db.from("player_source_status").upsert({
      source, enabled: true, status: finalStatus, last_attempt_at: now,
      last_success_at: playerIdMap.size ? now : null, last_error: null,
      commercial_use_status: "terms_review_required", coverage: resultCoverage, updated_at: new Date().toISOString(),
    }, { onConflict: "source" });
    return json({
      success: playerIdMap.size > 0, status: finalStatus, league: requestedName, season,
      players_saved: playerIdMap.size, players_with_season_stats: statUpserts.length,
      players_linked_to_internal_teams: teamLinked, pages_synced: pagesFetched, total_pages: pageCount, next_page: nextPage, injury_feed_status: injuryFeedStatus,
      injuries_found: resultCoverage.injuries_found, coverage, remaining_daily_requests: lastRemaining,
      limitations: resultCoverage.limitations,
    }, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("player_source_status").upsert({
      source, enabled: true, status: "error", last_attempt_at: now, last_error: message.slice(0, 1500),
      commercial_use_status: "terms_review_required", updated_at: new Date().toISOString(),
    }, { onConflict: "source" });
    return json({ success: false, league: requestedName, error: message }, 502);
  }
});