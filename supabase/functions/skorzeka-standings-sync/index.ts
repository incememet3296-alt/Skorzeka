import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (s: string) => (s || "").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(fc|afc|cf|sc|club|ac|cd)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);
  const db = createClient(url, service, { auth: { persistSession: false } });
  const supplied = req.headers.get("x-cron-secret") || "";
  let cronVerified = false;
  if (supplied) {
    const { data } = await db.rpc("skorzeka_verify_cron_secret", { p_secret: supplied });
    cronVerified = data === true;
  }
  if (!cronVerified) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const authClient = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
  }

  const { data: key, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
  if (keyError || typeof key !== "string" || !key) return json({ error: "OpenFoot API anahtarı bulunamadı." }, 503);
  const { data: run, error: runError } = await db.from("data_sync_runs")
    .insert({ source: "openfoot_standings", status: "running" }).select("id").single();
  if (runError || !run) return json({ error: "Puan durumu senkronizasyon kaydı açılamadı." }, 500);

  let competitionsChecked = 0, teamsSaved = 0, skipped = 0;
  const errors: string[] = [];
  const leagueResults: Array<{ league: string; rows: number; season: string }> = [];
  try {
    const { data: leagues, error: leaguesError } = await db.from("leagues")
      .select("id,name,country,season,openfoot_competition_id")
      .eq("is_active", true).not("openfoot_competition_id", "is", null);
    if (leaguesError) throw new Error("Ligler okunamadı: " + leaguesError.message);
    const { data: teams, error: teamsError } = await db.from("teams").select("id,external_id,name").limit(10000);
    if (teamsError) throw new Error("Takımlar okunamadı: " + teamsError.message);
    const teamByProviderId = new Map<string, string>();
    const teamByName = new Map<string, string>();
    for (const team of teams || []) {
      if (team.external_id) teamByProviderId.set(String(team.external_id), team.id);
      if (team.name) teamByName.set(norm(team.name), team.id);
    }
    const leagueIds = (leagues || []).map((league: any) => league.id);
    if (leagueIds.length) {
      const { data: matchRows, error: matchRowsError } = await db.from("matches")
        .select("league_id,home_team_id,away_team_id,source_payload").in("league_id", leagueIds).limit(10000);
      if (matchRowsError) throw new Error("Maç-takım eşleştirmeleri okunamadı: " + matchRowsError.message);
      for (const match of matchRows || []) {
        const raw = match.source_payload?.raw || {};
        const homeProviderId = raw.homeTeam?.id;
        const awayProviderId = raw.awayTeam?.id;
        if (homeProviderId && match.home_team_id) teamByProviderId.set(String(homeProviderId), match.home_team_id);
        if (awayProviderId && match.away_team_id) teamByProviderId.set(String(awayProviderId), match.away_team_id);
      }
    }

    for (const league of leagues || []) {
      // Cup competitions without a league table are intentionally skipped.
      if (["comp_dfb_pokal_de", "comp_cup_lie", "comp_uefa_champions_league", "comp_uefa_europa_league", "comp_uefa_conference_league"].includes(String(league.openfoot_competition_id))) { skipped++; continue; }
      competitionsChecked++;
      const response = await fetch(
        "https://openfootapi.com/v1/standings?competition=" + encodeURIComponent(league.openfoot_competition_id),
        { headers: { "Accept": "application/json", "Authorization": "Bearer " + key }, signal: AbortSignal.timeout(15000) }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        errors.push(league.name + ": HTTP " + response.status + " " + (payload?.error?.message || ""));
        continue;
      }
      const data = payload.data || {};
      const table = Array.isArray(data.table) ? data.table : [];
      if (!table.length) { errors.push(league.name + ": puan tablosu boş döndü."); continue; }
      const season = String(data.season || league.season || "");
      const rows = table.map((entry: any) => {
        const providerTeamId = String(entry.team?.id || "");
        const teamName = String(entry.team?.name || entry.team?.shortName || "");
        const total = entry.total || {};
        const externalId = providerTeamId || norm(teamName);
        const localTeamId = providerTeamId
          ? (teamByProviderId.get("openfoot:team:" + providerTeamId) || teamByProviderId.get(providerTeamId) || null)
          : null;
        const fallbackTeamId = localTeamId || teamByName.get(norm(teamName)) || null;
        return {
          league_id: league.id, season, team_external_id: externalId, team_id: fallbackTeamId,
          team_name: teamName, position: Number.isFinite(Number(entry.position)) ? Number(entry.position) : null,
          played: Number.isFinite(Number(total.played)) ? Number(total.played) : null,
          won: Number.isFinite(Number(total.won)) ? Number(total.won) : null,
          drawn: Number.isFinite(Number(total.drawn)) ? Number(total.drawn) : null,
          lost: Number.isFinite(Number(total.lost)) ? Number(total.lost) : null,
          goals_for: Number.isFinite(Number(total.goalsFor)) ? Number(total.goalsFor) : null,
          goals_against: Number.isFinite(Number(total.goalsAgainst)) ? Number(total.goalsAgainst) : null,
          goal_difference: Number.isFinite(Number(total.goalDifference)) ? Number(total.goalDifference) : null,
          points: Number.isFinite(Number(total.points)) ? Number(total.points) : null,
          form: Array.isArray(entry.form) ? entry.form.map((v: unknown) => String(v)) : [],
          home_stats: entry.home || {}, away_stats: entry.away || {},
          source: "openfoot", raw_payload: entry, synced_at: new Date().toISOString()
        };
      }).filter((row: any) => row.team_name && row.team_external_id);
      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await db.from("league_standings").upsert(rows.slice(i, i + 100), { onConflict: "league_id,season,team_external_id" });
        if (error) throw new Error(league.name + " puan tablosu kaydedilemedi: " + error.message);
      }
      teamsSaved += rows.length;
      leagueResults.push({ league: league.name, rows: rows.length, season });
    }
    const status = errors.length ? (teamsSaved ? "partial" : "failed") : "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status, events_seen: teamsSaved, events_inserted: teamsSaved,
      details: { competitions_checked: competitionsChecked, competitions_skipped: skipped, teams_saved: teamsSaved, leagues: leagueResults, errors, provider: "OpenFoot /v1/standings" },
      error_message: errors.length ? errors.join(" | ").slice(0, 2000) : null
    }).eq("id", run.id);
    return json({ ok: errors.length === 0, status, competitions_checked: competitionsChecked, skipped, teams_saved: teamsSaved, leagues: leagueResults, errors });
  } catch (error) {
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: "failed", events_seen: teamsSaved, events_inserted: teamsSaved,
      error_message: String(error).slice(0, 2000)
    }).eq("id", run.id);
    return json({ error: String(error), competitions_checked: competitionsChecked, teams_saved: teamsSaved }, 500);
  }
});
