import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const asInt = (v: any) => Number.isInteger(v) && v >= 0 ? v : null;
const scoreOf = (item: any, side: "home" | "away") =>
  asInt(item.score?.[side]) ??
  asInt(side === "home" ? item.homeScore : item.awayScore) ??
  asInt(side === "home" ? item.homeGoals : item.awayGoals) ??
  asInt(item.fullTimeScore?.[side]) ??
  null;
const normalizedStatus = (item: any) => {
  const raw = String(item.status || item.statusDetail || item.period || "").toLowerCase().trim().replace(/[ -]/g, "_");
  const detail = String(item.statusDetail || item.period || "").toLowerCase().trim().replace(/[ -]/g, "_");
  if (["postponed", "cancelled", "canceled", "abandoned", "suspended"].includes(raw)) return raw === "canceled" ? "cancelled" : raw;
  if (["finished", "completed", "ended", "ft", "full_time", "aet", "after_extra_time", "pen", "after_penalties"].includes(raw) ||
      ["ft", "full_time", "aet", "after_extra_time", "pen", "after_penalties"].includes(detail)) return "finished";
  if (["live", "in_progress", "1h", "2h", "ht", "halftime", "half_time", "extra_time", "penalties"].includes(raw) ||
      ["1h", "2h", "ht", "halftime", "half_time", "extra_time", "penalties"].includes(detail)) {
    return ["ht", "halftime", "half_time"].includes(raw) || detail === "ht" || detail === "halftime" ? "halftime" : "live";
  }
  if (["scheduled", "not_started", "timed", "ns"].includes(raw)) return "scheduled";
  return null;
};
const normTeam = (value: unknown) => {
  let name = String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ")
    .replace(/\\b(fc|cf|sc|afc|club|football|fk|sk|as|ac|the)\\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\\s+/g, " ");
  const aliases: Record<string, string> = {
    "manchester utd": "manchester united",
    "man utd": "manchester united",
    "ath bilbao": "athletic bilbao",
    "b monchengladbach": "borussia monchengladbach",
    "dep a coruna": "deportivo la coruna",
    "fc koln": "koln",
    "paris saint germain fc": "paris saint germain",
    "psg": "paris saint germain"
  };
  return aliases[name] || name;
};
const similarity = (a: string, b: string) => {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = old;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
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
  const { data: cronVerified } = cronSecret
    ? await db.rpc("skorzeka_verify_cron_secret", { p_secret: cronSecret })
    : { data: false };
  if (cronVerified !== true) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
    const authClient = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return json({ error: "Oturum doğrulanamadı." }, 401);
    if (data.user.app_metadata?.role !== "admin") return json({ error: "Bu işlem yalnızca yöneticilere açıktır." }, 403);
  }
  const { data: apiKey, error: keyError } = await db.rpc("skorzeka_get_openfoot_key");
  if (keyError || typeof apiKey !== "string" || !apiKey) return json({ error: "Canlı ve biten maç sonuçları için OpenFoot API anahtarı bulunamadı." }, 503);
  const { data: run, error: runError } = await db.from("data_sync_runs")
    .insert({ source: "openfoot_live", status: "running" }).select("id").single();
  if (runError || !run) return json({ error: "Sonuç güncelleme kaydı açılamadı." }, 500);
  try {
    const dates: string[] = [];
    for (let offset = 3; offset >= 0; offset--) {
      const d = new Date(Date.now() - offset * 86400000);
      dates.push(d.toISOString().slice(0, 10));
    }
    const all = new Map<string, any>();
    const errors: string[] = [];
    let liveSeen = 0;
    const headers = { "Accept": "application/json", "Authorization": "Bearer " + apiKey };
    const liveResponse = await fetch("https://openfootapi.com/v1/matches?status=live", { headers, signal: AbortSignal.timeout(20000) });
    const livePayload = await liveResponse.json().catch(() => ({}));
    if (liveResponse.ok && Array.isArray(livePayload.data)) {
      liveSeen = livePayload.data.length;
      for (const item of livePayload.data) if (item?.id) all.set(String(item.id), item);
    } else errors.push("Canlı maç sorgusu: HTTP " + liveResponse.status);
    for (const date of dates) {
      const response = await fetch("https://openfootapi.com/v1/matches?date=" + encodeURIComponent(date) + "&status=finished", { headers, signal: AbortSignal.timeout(20000) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        errors.push(date + " sonuç sorgusu: HTTP " + response.status);
        continue;
      }
      for (const item of Array.isArray(payload.data) ? payload.data : []) if (item?.id) all.set(String(item.id), item);
    }

    // Build a local fixture index once per run. This allows matches imported from
    // OpenLigaDB or another feed to receive OpenFoot results without sharing IDs.
    const { data: teams, error: teamsError } = await db.from("teams")
      .select("id,name,short_name,external_id").limit(5000);
    if (teamsError) throw new Error("Takım eşleştirme verileri okunamadı: " + teamsError.message);
    const teamIdsByName = new Map<string, string[]>();
    const teamById = new Map<string, any>();
    for (const team of teams || []) {
      teamById.set(team.id, team);
      for (const label of [team.name, team.short_name]) {
        const key = normTeam(label);
        if (!key) continue;
        const ids = teamIdsByName.get(key) || [];
        if (!ids.includes(team.id)) ids.push(team.id);
        teamIdsByName.set(key, ids);
      }
    }

    const minDate = new Date(Date.now() - 4 * 86400000);
    const maxDate = new Date(Date.now() + 86400000);
    const { data: fixtures, error: fixturesError } = await db.from("matches")
      .select("id,external_id,kickoff_at,source_payload,status,home_score,away_score,home_team_id,away_team_id")
      .gte("kickoff_at", minDate.toISOString()).lte("kickoff_at", maxDate.toISOString()).limit(5000);
    if (fixturesError) throw new Error("Uygulama maçları okunamadı: " + fixturesError.message);

    const byExternalId = new Map<string, any>();
    const byOpenFootId = new Map<string, any>();
    for (const fixture of fixtures || []) {
      if (fixture.external_id) byExternalId.set(String(fixture.external_id), fixture);
      const savedId = fixture.source_payload?.openfoot_match_id || fixture.source_payload?.result_sync?.id;
      if (savedId) byOpenFootId.set(String(savedId), fixture);
    }

    const findFixture = (item: any) => {
      const id = String(item.id);
      const direct = byExternalId.get("openfoot:" + id) || byOpenFootId.get(id);
      if (direct) return { fixture: direct, method: "provider_id" as const };
      const homeName = normTeam(item.homeTeam?.name || item.home?.name || item.homeTeamName);
      const awayName = normTeam(item.awayTeam?.name || item.away?.name || item.awayTeamName);
      const kickoff = Date.parse(item.kickoffAt || item.kickoff_at || item.date || "");
      if (!homeName || !awayName || !Number.isFinite(kickoff)) return { fixture: null, method: "unmatched" as const };
      const bestTeam = (name: string) => {
        const ranked = (teams || []).map((team: any) => ({
          id: team.id,
          score: Math.max(similarity(name, normTeam(team.name)), similarity(name, normTeam(team.short_name)))
        })).sort((a: any, b: any) => b.score - a.score);
        if (!ranked.length || ranked[0].score < 0.72 || (ranked[1] && ranked[0].score - ranked[1].score < 0.06)) return null;
        return ranked[0].id as string;
      };
      const homeId = bestTeam(homeName);
      const awayId = bestTeam(awayName);
      if (!homeId || !awayId) return { fixture: null, method: "unmatched" as const };
      const candidates = (fixtures || []).filter((f: any) =>
        f.home_team_id === homeId && f.away_team_id === awayId &&
        Math.abs(Date.parse(f.kickoff_at) - kickoff) <= 8 * 60 * 60 * 1000
      );
      if (candidates.length !== 1) return { fixture: null, method: candidates.length > 1 ? "ambiguous" as const : "unmatched" as const };
      return { fixture: candidates[0], method: "team_time" as const };
    };

    let updated = 0, finishedUpdated = 0, unmatched = 0, ignored = 0, ambiguous = 0, matchedByTeams = 0;
    for (const item of all.values()) {
      const { fixture: existing, method } = findFixture(item);
      if (!existing) {
        if (method === "ambiguous") ambiguous++;
        else unmatched++;
        continue;
      }
      const status = normalizedStatus(item);
      const homeScore = scoreOf(item, "home");
      const awayScore = scoreOf(item, "away");
      if (!status) { ignored++; continue; }
      if (status === "finished" && (homeScore === null || awayScore === null)) {
        errors.push("Bitiş durumu var ancak skor eksik; maç sonuçlandırılmadı: " + String(item.id));
        continue;
      }
      const now = new Date().toISOString();
      const patch: any = {
        status,
        source_payload: {
          ...(existing.source_payload || {}),
          openfoot_match_id: String(item.id),
          result_sync: item,
          result_synced_at: now,
          result_provider: "openfoot",
          result_match_link_method: method
        },
        updated_at: now
      };
      if (homeScore !== null) patch.home_score = homeScore;
      if (awayScore !== null) patch.away_score = awayScore;
      const minuteValue = Number(item.minute ?? item.clock?.minute);
      if (Number.isFinite(minuteValue) && minuteValue >= 0 && minuteValue <= 150) patch.minute = Math.floor(minuteValue);
      const { error: updateError } = await db.from("matches").update(patch).eq("id", existing.id);
      if (updateError) errors.push("Maç güncellenemedi: " + updateError.message);
      else {
        updated++;
        if (method === "team_time") matchedByTeams++;
        if (status === "finished") finishedUpdated++;
        byOpenFootId.set(String(item.id), { ...existing, ...patch });
      }
    }
    const finalStatus = errors.length ? (updated ? "partial" : "failed") : "success";
    await db.from("data_sync_runs").update({
      finished_at: new Date().toISOString(), status: finalStatus,
      events_seen: all.size, events_inserted: 0, events_updated: updated,
      details: { dates_checked: dates, live_matches_seen: liveSeen, finished_matches_updated: finishedUpdated, matched_by_team_and_time: matchedByTeams, unmatched, ambiguous, ignored, errors, provider: "OpenFoot" },
      error_message: errors.length ? errors.join(" | ").slice(0, 2000) : null
    }).eq("id", run.id);
    return json({ ok: errors.length === 0, status: finalStatus, dates_checked: dates, provider_matches_seen: all.size, live_matches_seen: liveSeen, matches_updated: updated, finished_matches_updated: finishedUpdated, matched_by_team_and_time: matchedByTeams, unmatched, ambiguous, ignored, errors });
  } catch (error) {
    await db.from("data_sync_runs").update({ finished_at: new Date().toISOString(), status: "failed", error_message: String(error).slice(0, 2000) }).eq("id", run.id);
    return json({ error: String(error) }, 502);
  }
});