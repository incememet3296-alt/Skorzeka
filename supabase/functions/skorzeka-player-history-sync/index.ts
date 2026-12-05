import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => {
  const cleaned = (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const key = cleaned.split(" ").filter(part => !["fc","cf","afc","cfc","sc","ac","as","ss","ssc","calcio","club","the","football"].includes(part)).join(" ");
  const aliases: Record<string,string> = {
    "man city":"manchester city","man utd":"manchester utd","manchester united":"manchester utd",
    "spurs":"tottenham","tottenham hotspur":"tottenham","nott m forest":"nottingham forest",
    "notts forest":"nottingham forest","wolves":"wolverhampton","wolverhampton wanderers":"wolverhampton",
    "leeds united":"leeds","newcastle united":"newcastle","brighton":"brighton hove albion",
    "west ham":"west ham united"
  };
  return aliases[key] || key;
};
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function getJson(url: string) {
  let lastError = "unknown";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "Accept": "application/json", "User-Agent": "SKORZE-AI/1.0 football analytics" },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.json();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < 2) await sleep(350 * (attempt + 1));
    }
  }
  throw new Error(url + " failed: " + lastError);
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
  if (!authorized) return json({ error: "Yetkisiz işlem." }, 403);

  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const batchSize = Math.max(5, Math.min(50, Number(body.batch_size) || 30));
  const source = "fantasy_premier_league_history";
  const now = new Date();
  const nowIso = now.toISOString();
  const seasonYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const seasonStart = new Date(Date.UTC(seasonYear, 6, 1)).toISOString();

  const { data: statusRow } = await db.from("player_source_status").select("coverage").eq("source", source).maybeSingle();
  let cursor = Math.max(0, Number(statusRow?.coverage?.next_offset) || 0);

  const { data: allPlayers, error: playerListError, count } = await db.from("players")
    .select("id,external_id,team_id,team_name", { count: "exact" })
    .eq("provider", "fpl").order("external_id", { ascending: true }).range(cursor, cursor + batchSize - 1);
  if (playerListError) return json({ error: "Oyuncu listesi alınamadı: " + playerListError.message }, 500);
  const totalPlayers = count || 0;
  if (cursor >= totalPlayers && totalPlayers > 0) cursor = 0;
  let batch = allPlayers || [];
  if (cursor === 0 && (!batch.length || Number(statusRow?.coverage?.next_offset) >= totalPlayers)) {
    const fresh = await db.from("players").select("id,external_id,team_id,team_name", { count: "exact" })
      .eq("provider", "fpl").order("external_id", { ascending: true }).range(0, batchSize - 1);
    if (fresh.error) return json({ error: "İlk oyuncu paketi alınamadı: " + fresh.error.message }, 500);
    batch = fresh.data || [];
  }
  if (!batch.length) return json({ success: true, message: "İşlenecek oyuncu bulunamadı.", total_players: totalPlayers });

  await db.from("player_source_status").upsert({
    source, enabled: true, status: "syncing", last_attempt_at: nowIso, last_error: null,
    commercial_use_status: "terms_review_required",
    coverage: { competition: "Premier League", country: "England", scope: "per-player match history", batch_size: batchSize, next_offset: cursor, total_players: totalPlayers },
    updated_at: nowIso,
  }, { onConflict: "source" });

  try {
    const [bootstrap, fixtures] = await Promise.all([
      getJson("https://fantasy.premierleague.com/api/bootstrap-static/"),
      getJson("https://fantasy.premierleague.com/api/fixtures/"),
    ]);
    if (!Array.isArray(bootstrap.teams) || !Array.isArray(fixtures)) throw new Error("FPL fixture/team response schema is invalid.");

    // FPL's numeric team IDs are stored on each player by the season sync.
    // Map those IDs directly to the canonical internal team IDs resolved by player sync.
    const { data: mappedPlayers, error: mappedPlayersError } = await db.from("players")
      .select("team_id,team_name,raw_payload").eq("provider", "fpl");
    if (mappedPlayersError) throw mappedPlayersError;
    const internalIdsByFplTeam = new Map<number,Set<string>>();
    for (const player of mappedPlayers || []) {
      const fplTeamId = Number(player.raw_payload?.fpl_team_id);
      if (!Number.isFinite(fplTeamId) || !player.team_id) continue;
      if (!internalIdsByFplTeam.has(fplTeamId)) internalIdsByFplTeam.set(fplTeamId, new Set());
      internalIdsByFplTeam.get(fplTeamId)!.add(player.team_id);
    }
    const fplTeamToInternal = new Map<number,string>();
    for (const [fplTeamId, ids] of internalIdsByFplTeam) {
      if (ids.size === 1) fplTeamToInternal.set(fplTeamId, [...ids][0]);
      else throw new Error("Ambiguous canonical internal team ID for FPL team ID: " + fplTeamId);
    }
    // Compatibility fallback until the next daily season sync has written numeric FPL team IDs.
    const fallbackTeamIdsByName = new Map<string,string>();
    for (const player of mappedPlayers || []) {
      if (!player.team_name || !player.team_id) continue;
      const key = norm(player.team_name);
      const existing = fallbackTeamIdsByName.get(key);
      if (existing && existing !== player.team_id) throw new Error("Ambiguous fallback team name: " + key);
      fallbackTeamIdsByName.set(key, player.team_id);
    }
    const { data: leagueRows, error: leagueError } = await db.from("leagues")
      .select("id,name,country").eq("name", "Premier League").eq("country", "İngiltere").limit(2);
    if (leagueError) throw leagueError;
    if (!leagueRows || leagueRows.length !== 1) throw new Error("Unique English Premier League row could not be resolved.");

    const matchRows: any[] = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
      const page = await db.from("matches").select("id,home_team_id,away_team_id,kickoff_at,status")
        .eq("league_id", leagueRows[0].id)
        .gte("kickoff_at", seasonStart).lte("kickoff_at", nowIso).range(offset, offset + 999);
      if (page.error) throw page.error;
      matchRows.push(...(page.data || []));
      if (!page.data || page.data.length < 1000) break;
    }
    const fplTeamMap = new Map<number,string>();
    const fplToInternal = new Map<number,string>();
    let fplTeamIdsFallback = 0;
    for (const team of bootstrap.teams) {
      const id = Number(team.id);
      const name = String(team.name || team.short_name || "");
      fplTeamMap.set(id, name);
      const internalId = fplTeamToInternal.get(id) || fallbackTeamIdsByName.get(norm(name));
      if (internalId) {
        fplToInternal.set(id, internalId);
        if (!fplTeamToInternal.has(id)) fplTeamIdsFallback++;
      }
    }
    const matchesByPair = new Map<string,any[]>();
    for (const match of matchRows) {
      const key = match.home_team_id + "|" + match.away_team_id;
      if (!matchesByPair.has(key)) matchesByPair.set(key, []);
      matchesByPair.get(key)!.push(match);
    }
    const fplFixtures = new Map<number,any>();
    const internalMatchByFixture = new Map<number,string>();
    for (const fixture of fixtures) {
      const fixtureId = Number(fixture.id);
      fplFixtures.set(fixtureId, fixture);
      const homeId = fplToInternal.get(Number(fixture.team_h));
      const awayId = fplToInternal.get(Number(fixture.team_a));
      const kickoff = fixture.kickoff_time ? new Date(fixture.kickoff_time).getTime() : NaN;
      if (!homeId || !awayId || !Number.isFinite(kickoff)) continue;
      const pairCandidates = matchesByPair.get(homeId + "|" + awayId) || [];
      const candidates = pairCandidates
        .filter((m: any) => Math.abs(new Date(m.kickoff_at).getTime() - kickoff) <= 72 * 3600000)
        .sort((a: any,b: any) => Math.abs(new Date(a.kickoff_at).getTime()-kickoff)-Math.abs(new Date(b.kickoff_at).getTime()-kickoff));
      // FPL fixture.finished plus minutes > 0 proves the player appeared; the internal
      // match feed may still be marked scheduled while its score/status update is delayed.
      const uniqueSeasonPair = pairCandidates.length === 1;
      const clearlyClosest = candidates.length > 1 &&
        Math.abs(new Date(candidates[0].kickoff_at).getTime()-kickoff) + 6 * 3600000 <
        Math.abs(new Date(candidates[1].kickoff_at).getTime()-kickoff);
      if (candidates.length === 1 || clearlyClosest) internalMatchByFixture.set(fixtureId, candidates[0].id);
      else if (!candidates.length && uniqueSeasonPair) internalMatchByFixture.set(fixtureId, pairCandidates[0].id);
    }

    const results: any[] = new Array(batch.length);
    let nextIndex = 0;
    const worker = async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= batch.length) return;
        const player = batch[index];
        try {
          const summary = await getJson("https://fantasy.premierleague.com/api/element-summary/" + encodeURIComponent(String(player.external_id)) + "/");
          if (!Array.isArray(summary.history)) throw new Error("history field missing");
          results[index] = { player, history: summary.history, error: null };
        } catch (error) {
          results[index] = { player, history: [], error: error instanceof Error ? error.message : String(error) };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, batch.length) }, () => worker()));
    const failures = results.filter(x => x?.error);
    if (failures.length) throw new Error("FPL player history request failed for " + failures.length + " players: " + failures.slice(0, 5).map(x => x.player.external_id + " (" + x.error + ")").join("; "));

    const records: any[] = [];
    let linkedRows = 0;
    for (const result of results) {
      for (const item of result.history) {
        const fixtureId = Number(item.fixture);
        if (!Number.isFinite(fixtureId) || !item.kickoff_time) continue;
        const fixture = fplFixtures.get(fixtureId);
        // Store actual appearances only: ignore future/unplayed fixtures and unused substitutes.
        if (!fixture || fixture.finished !== true || Number(item.minutes || 0) <= 0) continue;
        const matchId = internalMatchByFixture.get(fixtureId) || null;
        if (matchId) linkedRows++;
        const record: any = {
          player_id: result.player.id,
          provider: "fpl",
          external_match_id: String(fixtureId),
          played_at: item.kickoff_time,
          minutes: Number(item.minutes || 0),
          started: null,
          goals: Number(item.goals_scored || 0),
          assists: Number(item.assists || 0),
          stats: {
            fixture_id: fixtureId,
            round: item.round ?? null,
            was_home: item.was_home ?? (fixture ? fixture.team_h !== Number(item.opponent_team) : null),
            opponent_team: item.opponent_team ?? null,
            expected_goals: item.expected_goals == null ? null : Number(item.expected_goals),
            expected_assists: item.expected_assists == null ? null : Number(item.expected_assists),
            clean_sheets: Number(item.clean_sheets || 0),
            goals_conceded: Number(item.goals_conceded || 0),
            yellow_cards: Number(item.yellow_cards || 0),
            red_cards: Number(item.red_cards || 0),
            bonus: Number(item.bonus || 0),
            bps: Number(item.bps || 0),
            saves: Number(item.saves || 0),
            penalties_saved: Number(item.penalties_saved || 0),
            penalties_missed: Number(item.penalties_missed || 0),
            own_goals: Number(item.own_goals || 0),
            influence: item.influence ?? null,
            creativity: item.creativity ?? null,
            threat: item.threat ?? null,
            ict_index: item.ict_index ?? null,
            total_points: Number(item.total_points || 0),
          },
          synced_at: nowIso,
        };
        // Omitting match_id when no safe match is found preserves an existing link on upsert.
        if (matchId) record.match_id = matchId;
        records.push(record);
      }
    }
    for (let i = 0; i < records.length; i += 100) {
      const { error } = await db.from("player_match_stats").upsert(records.slice(i, i + 100), {
        onConflict: "provider,external_match_id,player_id",
      });
      if (error) throw error;
    }

    const nextOffset = cursor + batch.length >= totalPlayers ? 0 : cursor + batch.length;
    const cycleComplete = nextOffset === 0;
    const coverage = {
      competition: "Premier League",
      country: "England",
      scope: "per-player match history",
      batch_size: batchSize,
      processed_players: batch.length,
      total_players: totalPlayers,
      next_offset: nextOffset,
      history_rows_received: records.length,
      rows_linked_to_matches: linkedRows,
      rows_without_internal_match_link: records.length - linkedRows,
      fpl_team_ids_mapped: fplTeamToInternal.size,
      fpl_team_ids_fallback: fplTeamIdsFallback,
      cycle_complete: cycleComplete,
      cycle_completed_at: cycleComplete ? nowIso : (statusRow?.coverage?.cycle_completed_at || null),
      last_batch_at: nowIso,
      limitation: "FPL per-player history is a public, undocumented interface; numeric FPL team IDs are used for linking. Only finished fixtures with minutes > 0 are stored. Starting XI is not inferred from minutes and remains null.",
    };
    const { error: statusError } = await db.from("player_source_status").upsert({
      source, enabled: true, status: "success", last_attempt_at: nowIso, last_success_at: nowIso,
      last_error: null, commercial_use_status: "terms_review_required", coverage, updated_at: nowIso,
    }, { onConflict: "source" });
    if (statusError) throw statusError;

    return json({
      success: true,
      source,
      processed_players: batch.length,
      total_players: totalPlayers,
      next_offset: nextOffset,
      cycle_complete: cycleComplete,
      history_rows_saved: records.length,
      rows_linked_to_internal_matches: linkedRows,
      rows_without_internal_match_link: records.length - linkedRows,
      note: "Maç başlama bilgisi kaynakta yoksa started null bırakılır; dakika değerinden ilk 11 tahmini yapılmaz.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("player_source_status").upsert({
      source, enabled: true, status: "error", last_attempt_at: nowIso,
      last_error: message, commercial_use_status: "terms_review_required",
      coverage: { competition: "Premier League", scope: "per-player match history", batch_size: batchSize, next_offset: cursor, total_players: totalPlayers, last_failed_at: nowIso },
      updated_at: nowIso,
    }, { onConflict: "source" });
    return json({ success: false, error: message, next_offset: cursor, total_players: totalPlayers }, 502);
  }
});
