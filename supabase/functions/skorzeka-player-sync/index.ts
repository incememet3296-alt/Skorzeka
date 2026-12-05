import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => {
  const cleaned = (s || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
  const key = cleaned.split(" ")
    .filter(part => !["fc","cf","afc","cfc","sc","ac","as","ss","ssc","calcio","club","the","football"].includes(part))
    .join(" ");
  const aliases: Record<string, string> = {
    "man city": "manchester city",
    "man utd": "manchester utd",
    "manchester united": "manchester utd",
    "spurs": "tottenham",
    "tottenham hotspur": "tottenham",
    "nott m forest": "nottingham forest",
    "notts forest": "nottingham forest",
    "wolves": "wolverhampton",
    "brighton": "brighton hove albion",
    "west ham": "west ham united"
  };
  return aliases[key] || key;
};
const positions: Record<number, string> = { 1: "Goalkeeper", 2: "Defender", 3: "Midfielder", 4: "Forward" };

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
    const auth = createClient(url, anon, {
      auth: { persistSession: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: userData, error: authError } = await auth.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    const { data: isAdmin, error: adminError } = await auth.rpc("is_skorzeka_admin");
    if (adminError || isAdmin !== true) return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
    authorized = true;
  }
  if (!authorized) return json({ error: "Yetkisiz işlem." }, 403);

  const now = new Date().toISOString();
  await db.from("player_source_status").upsert({
    source: "fantasy_premier_league",
    enabled: true,
    status: "syncing",
    last_attempt_at: now,
    last_error: null,
    commercial_use_status: "terms_review_required",
    coverage: { competition: "Premier League", country: "England", scope: "player season totals and availability", season: "current FPL season" },
    updated_at: now,
  }, { onConflict: "source" });

  try {
    const response = await fetch("https://fantasy.premierleague.com/api/bootstrap-static/", {
      headers: { "Accept": "application/json", "User-Agent": "SKORZE-AI/1.0 (football analytics)" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("FPL kaynağı HTTP " + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload.elements) || !Array.isArray(payload.teams) || !Array.isArray(payload.element_types)) {
      throw new Error("FPL yanıt şeması beklenen biçimde değil.");
    }

    const { data: existingTeams, error: teamError } = await db.from("teams").select("id,name,short_name");
    if (teamError) throw teamError;
    const { data: fixtureTeamRows, error: fixtureTeamError } = await db.from("matches")
      .select("home_team_id,away_team_id").range(0, 19999);
    if (fixtureTeamError) throw fixtureTeamError;
    const fixtureCounts = new Map<string, number>();
    for (const fixture of fixtureTeamRows || []) {
      if (fixture.home_team_id) fixtureCounts.set(fixture.home_team_id, (fixtureCounts.get(fixture.home_team_id) || 0) + 1);
      if (fixture.away_team_id) fixtureCounts.set(fixture.away_team_id, (fixtureCounts.get(fixture.away_team_id) || 0) + 1);
    }
    const teamMap = new Map<string, { id: string; fixtures: number }>();
    for (const team of existingTeams || []) {
      const key = norm(team.name || team.short_name || "");
      if (!key) continue;
      const count = fixtureCounts.get(team.id) || 0;
      const current = teamMap.get(key);
      if (!current || count > current.fixtures) teamMap.set(key, { id: team.id, fixtures: count });
      if (team.short_name) {
        const shortKey = norm(team.short_name);
        const shortCurrent = teamMap.get(shortKey);
        if (!shortCurrent || count > shortCurrent.fixtures) teamMap.set(shortKey, { id: team.id, fixtures: count });
      }
    }
    const fplTeams = new Map<number, string>(payload.teams.map((t: any) => [Number(t.id), String(t.name || t.short_name || "")]));
    const typeMap = new Map<number, string>(payload.element_types.map((t: any) => [Number(t.id), String(t.singular_name || positions[Number(t.id)] || "Unknown")]));
    const season = String(payload.events?.find((e: any) => e.is_current)?.id ? new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 6 ? "-"+String(new Date().getUTCFullYear()+1).slice(-2) : "-"+String(new Date().getUTCFullYear()).slice(-2)) : "current");
    const players = payload.elements.map((e: any) => {
      const teamName = fplTeams.get(Number(e.team)) || "";
      const statusMap: Record<string, string> = { a: "available", d: "doubtful", i: "injured", n: "not_available", s: "suspended", u: "unavailable" };
      return {
        provider: "fpl",
        external_id: String(e.id),
        full_name: [e.first_name, e.second_name].filter(Boolean).join(" "),
        web_name: e.web_name || null,
        position: typeMap.get(Number(e.element_type)) || null,
        team_id: teamMap.get(norm(teamName))?.id || null,
        team_name: teamName || null,
        competition: "Premier League",
        season,
        availability_status: statusMap[e.status] || "unknown",
        source_updated_at: now,
        synced_at: now,
        raw_payload: {
          fpl_team_id: Number(e.team),
          status: e.status,
          news: e.news || "",
          chance_of_playing_next_round: e.chance_of_playing_next_round ?? null,
          chance_of_playing_this_round: e.chance_of_playing_this_round ?? null,
          selected_by_percent: e.selected_by_percent ?? null,
          total_points: e.total_points ?? null,
          bonus: e.bonus ?? null,
          bps: e.bps ?? null,
        },
      };
    });

    const playerIds = new Map<string, string>();
    for (let i = 0; i < players.length; i += 100) {
      const batch = players.slice(i, i + 100);
      const { data, error } = await db.from("players").upsert(batch, { onConflict: "provider,external_id" }).select("id,external_id");
      if (error) throw error;
      for (const row of data || []) playerIds.set(String(row.external_id), row.id);
    }

    const stats = payload.elements.flatMap((e: any) => {
      const playerId = playerIds.get(String(e.id));
      if (!playerId) return [];
      return [{
        player_id: playerId,
        provider: "fpl",
        season,
        competition: "Premier League",
        minutes: Number(e.minutes || 0),
        starts: Number(e.starts || 0),
        appearances: null,
        goals: Number(e.goals_scored || 0),
        assists: Number(e.assists || 0),
        expected_goals: e.expected_goals == null ? null : Number(e.expected_goals),
        expected_assists: e.expected_assists == null ? null : Number(e.expected_assists),
        shots: Number(e.total_shots || 0),
        key_passes: Number(e.key_passes || 0),
        clean_sheets: Number(e.clean_sheets || 0),
        yellow_cards: Number(e.yellow_cards || 0),
        red_cards: Number(e.red_cards || 0),
        stats: {
          total_points: Number(e.total_points || 0),
          bonus: Number(e.bonus || 0),
          bps: Number(e.bps || 0),
          selected_by_percent: e.selected_by_percent ?? null,
          chance_of_playing_next_round: e.chance_of_playing_next_round ?? null,
          source_note: "FPL current-season aggregate; appearances omitted because the bootstrap feed does not provide a reliable total.",
        },
        updated_at: now,
      }];
    });
    for (let i = 0; i < stats.length; i += 100) {
      const { error } = await db.from("player_season_stats").upsert(stats.slice(i, i + 100), {
        onConflict: "player_id,provider,season,competition",
      });
      if (error) throw error;
    }

    const unmatchedTeams = [...new Set(players.filter((p: any) => !p.team_id).map((p: any) => p.team_name).filter(Boolean))];
    const coverage = {
      competition: "Premier League",
      country: "England",
      season,
      players_received: players.length,
      season_stats_saved: stats.length,
      team_links_missing: unmatchedTeams,
      fields: ["minutes", "starts", "goals", "assists", "expected_goals", "expected_assists", "shots", "key_passes", "clean_sheets", "cards", "availability"],
      limitations: ["Premier League only", "No per-match player history in this sync", "No verified starting XI feed"],
    };
    await db.from("player_source_status").upsert({
      source: "fantasy_premier_league",
      enabled: true,
      status: "success",
      coverage,
      last_attempt_at: now,
      last_success_at: now,
      last_error: null,
      commercial_use_status: "terms_review_required",
      updated_at: now,
    }, { onConflict: "source" });
    return json({ success: true, source: "fantasy_premier_league", ...coverage });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("player_source_status").upsert({
      source: "fantasy_premier_league",
      enabled: true,
      status: "error",
      last_attempt_at: now,
      last_error: message.slice(0, 1000),
      updated_at: now,
    }, { onConflict: "source" });
    return json({ success: false, error: message }, 502);
  }
});
