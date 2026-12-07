import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const norm = (value: string) => String(value || "").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\b(fc|cf|afc|sc|ac|as|club|the|sk|fk|ssc|sv|bsc|ksc|tsg)\b/g, " ").replace(/\s+/g, " ").trim();
const seasonFor = (date: Date) => {
  const start = date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return String(start) + "/" + String((start + 1) % 100).padStart(2, "0");
};
const openLigaShortcuts: Record<string, string> = {
  "bundesliga": "bl1",
  "premier league": "pl",
  "uefa champions league": "ucl"
};
const isSameFixture = (fixture: any, home: string, away: string) =>
  norm(fixture?.homeTeam?.name || fixture?.team1?.teamName || "") === norm(home) &&
  norm(fixture?.awayTeam?.name || fixture?.team2?.teamName || "") === norm(away);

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
    } else if ((ch === "\\n" || ch === "\\r") && !quoted) {
      if (ch === "\\r" && text[i + 1] === "\\n") i++;
      row.push(field); field = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const headers = (rows.shift() || []).map(value => value.trim());
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, (values[index] || "").trim()])));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
  const authClient = createClient(url, anon, {
    auth: { persistSession: false },
    global: { headers: { Authorization: "Bearer " + token } }
  });
  const { data: userData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !userData.user) return json({ error: "Oturum doğrulanamadı." }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Geçersiz istek gövdesi." }, 400); }
  const homeInput = String(body.home_team || "").trim().slice(0, 100);
  const awayInput = String(body.away_team || "").trim().slice(0, 100);
  const competitionInput = String(body.competition || "").trim().slice(0, 100);
  const countryInput = String(body.country || "").trim().slice(0, 80);
  const kickoff = new Date(String(body.kickoff_at || ""));
  if (homeInput.length < 2 || awayInput.length < 2 || competitionInput.length < 2) {
    return json({ error: "Ev sahibi, deplasman ve lig/organizasyon bilgilerini girin." }, 400);
  }
  if (norm(homeInput) === norm(awayInput)) return json({ error: "Ev sahibi ve deplasman takımı aynı olamaz." }, 400);
  if (!Number.isFinite(kickoff.getTime())) return json({ error: "Geçerli maç tarihi ve saati girin." }, 400);
  if (kickoff.getTime() <= Date.now()) return json({ error: "Yalnızca henüz başlamamış maçlar analiz edilebilir." }, 409);
  if (kickoff.getTime() > Date.now() + 370 * 86400000) return json({ error: "Maç tarihi en fazla 12 ay ileride olabilir." }, 400);

  const db = createClient(url, service, { auth: { persistSession: false } });
  const kickoffIso = kickoff.toISOString();
  const day = kickoffIso.slice(0, 10);
  const sourceChecks: any[] = [];
  let verifiedFixture: any = null;
  let openFootKey: string | null = null;

  try {
    const { data: storedKey } = await db.rpc("skorzeka_get_openfoot_key");
    if (typeof storedKey === "string" && storedKey.length > 0) openFootKey = storedKey;
  } catch {}

  // OpenFoot's public date endpoint is attempted even when the account has no saved key.
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (openFootKey) headers.Authorization = "Bearer " + openFootKey;
    const response = await fetch("https://openfootapi.com/v1/matches?date=" + encodeURIComponent(day), {
      headers, signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      verifiedFixture = rows.find((row: any) => isSameFixture(row, homeInput, awayInput) &&
        (!row.kickoffAt || Math.abs(new Date(row.kickoffAt).getTime() - kickoff.getTime()) <= 18 * 3600000)) || null;
      sourceChecks.push({
        source: "OpenFoot",
        status: verifiedFixture ? "fixture_found" : "date_checked_no_exact_match",
        records_checked: rows.length,
        license: "OpenFoot plan terms; source attribution retained"
      });
    } else {
      sourceChecks.push({ source: "OpenFoot", status: "unavailable", http_status: response.status, detail: payload?.error?.message || null });
      if (openFootKey && (response.status === 401 || response.status === 403)) {
        const publicResponse = await fetch("https://openfootapi.com/v1/matches?date=" + encodeURIComponent(day), {
          headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000)
        });
        const publicPayload = await publicResponse.json().catch(() => ({}));
        if (publicResponse.ok) {
          const rows = Array.isArray(publicPayload?.data) ? publicPayload.data : [];
          verifiedFixture = rows.find((row: any) => isSameFixture(row, homeInput, awayInput)) || null;
          sourceChecks.push({ source: "OpenFoot public", status: verifiedFixture ? "fixture_found" : "no_exact_match", records_checked: rows.length });
        }
      }
    }
  } catch (error) {
    sourceChecks.push({ source: "OpenFoot", status: "request_failed", detail: String(error).slice(0, 180) });
  }

  // Open-Matchday is an attribution-required, non-commercial supplemental fixture list.
  // Only fixtures with an explicitly published kickoff time are eligible; 22:00 placeholders are ignored.
  if (!verifiedFixture) {
    const supplemental: Record<string, { key: string; name: string }> = {
      "super lig": { key: "TUR_1_super-lig", name: "Süper Lig" },
      "primeira liga": { key: "POR_1_primeira-liga", name: "Primeira Liga" }
    };
    const source = supplemental[norm(competitionInput)];
    if (source) {
      try {
        const response = await fetch("https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/" + source.key + "/fixtures_2627.csv", {
          headers: { Accept: "text/csv" }, signal: AbortSignal.timeout(10000)
        });
        if (response.ok) {
          const rows = parseCsv(await response.text());
          const found = rows.find((row: any) =>
            row.date === day && norm(row.home || "") === norm(homeInput) &&
            norm(row.away || "") === norm(awayInput) && row.time && row.time !== "22:00"
          );
          if (found) verifiedFixture = {
            id: source.key + ":" + found.date + ":" + norm(found.home) + ":" + norm(found.away),
            kickoffAt: kickoff.toISOString(),
            homeTeam: { name: found.home },
            awayTeam: { name: found.away },
            competitionName: source.name,
            provider: "Open-Matchday"
          };
          sourceChecks.push({
            source: "Open-Matchday",
            status: found ? "fixture_found" : "no_confirmed_exact_match",
            records_checked: rows.length,
            license: "Non-commercial informational use only; attribution required"
          });
        } else {
          sourceChecks.push({ source: "Open-Matchday", status: "unavailable", http_status: response.status });
        }
      } catch (error) {
        sourceChecks.push({ source: "Open-Matchday", status: "request_failed", detail: String(error).slice(0, 160) });
      }
    } else {
      sourceChecks.push({ source: "Open-Matchday", status: "not_applicable", detail: "Bu tamamlayıcı fikstür kaynağı şu anda yalnızca Süper Lig ve Primeira Liga için kullanılıyor." });
    }
  }

  // OpenLigaDB is a free secondary check for the competitions it actually covers.
  if (!verifiedFixture) {
    const shortcut = openLigaShortcuts[norm(competitionInput)];
    if (shortcut) {
      try {
        const response = await fetch("https://api.openligadb.de/getmatchdata/" + shortcut + "/" + kickoff.getUTCFullYear(), {
          headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000)
        });
        const rows = response.ok ? await response.json() : [];
        const found = Array.isArray(rows) ? rows.find((row: any) =>
          isSameFixture(row, homeInput, awayInput) &&
          (!row.matchDateTimeUTC || Math.abs(new Date(row.matchDateTimeUTC).getTime() - kickoff.getTime()) <= 18 * 3600000)
        ) : null;
        if (found) verifiedFixture = {
          id: String(found.matchID || ""),
          kickoffAt: found.matchDateTimeUTC,
          homeTeam: { name: found.team1?.teamName || homeInput },
          awayTeam: { name: found.team2?.teamName || awayInput },
          competitionName: competitionInput,
          provider: "OpenLigaDB"
        };
        sourceChecks.push({ source: "OpenLigaDB", status: found ? "fixture_found" : "no_exact_match", records_checked: Array.isArray(rows) ? rows.length : 0 });
      } catch (error) {
        sourceChecks.push({ source: "OpenLigaDB", status: "request_failed", detail: String(error).slice(0, 180) });
      }
    } else {
      sourceChecks.push({ source: "OpenLigaDB", status: "not_applicable", detail: "Bu kaynak yalnızca belirli ligleri kapsar." });
    }
  }

  const homeName = String(verifiedFixture?.homeTeam?.name || homeInput).trim();
  const awayName = String(verifiedFixture?.awayTeam?.name || awayInput).trim();
  const competitionName = String(verifiedFixture?.competitionName || competitionInput).trim();
  const targetKickoff = verifiedFixture?.kickoffAt ? new Date(verifiedFixture.kickoffAt) : kickoff;
  if (!Number.isFinite(targetKickoff.getTime()) || targetKickoff.getTime() <= Date.now()) {
    return json({ error: "Kaynakta bulunan karşılaşmanın başlama zamanı geçmiş. Yalnızca başlamamış maçlar analiz edilir.", source_checks: sourceChecks }, 409);
  }

  const season = seasonFor(targetKickoff);
  const { data: leagueRows, error: leagueReadError } = await db.from("leagues")
    .select("id,name,country,season,openfoot_competition_id")
    .ilike("name", competitionName).limit(20);
  if (leagueReadError) return json({ error: "Lig kayıtları okunamadı: " + leagueReadError.message }, 500);
  let league = (leagueRows || []).find((row: any) => norm(row.name) === norm(competitionName) &&
    (!countryInput || !row.country || norm(row.country) === norm(countryInput))) || null;
  if (!league && verifiedFixture?.competitionId) {
    const { data: byProvider } = await db.from("leagues").select("id,name,country,season,openfoot_competition_id")
      .eq("openfoot_competition_id", String(verifiedFixture.competitionId)).limit(1);
    league = byProvider?.[0] || null;
  }
  if (!league) {
    const insertLeague: any = {
      name: competitionName, country: countryInput || null, season,
      is_active: false,
      external_id: null,
      openfoot_competition_id: verifiedFixture?.competitionId ? String(verifiedFixture.competitionId) : null,
      openfoot_source_name: verifiedFixture?.provider || (verifiedFixture ? "openfoot" : "user_selected_external"),
      openfoot_source_license: verifiedFixture?.provider === "OpenLigaDB" ? "OpenLigaDB ODbL 1.0" : verifiedFixture?.provider === "Open-Matchday" ? "Open-Matchday non-commercial informational use" : (verifiedFixture ? "OpenFoot provider terms" : null),
      openfoot_coverage: {}
    };
    const { data, error } = await db.from("leagues").insert(insertLeague).select("id,name,country,season,openfoot_competition_id").single();
    if (error || !data) return json({ error: "Maçın organizasyon kaydı oluşturulamadı: " + (error?.message || "bilinmeyen hata") }, 500);
    league = data;
  }

  const { data: allTeams, error: teamReadError } = await db.from("teams").select("id,name,country").limit(10000);
  if (teamReadError) return json({ error: "Takım kayıtları okunamadı: " + teamReadError.message }, 500);
  const findTeam = (name: string) => (allTeams || []).find((row: any) => norm(row.name) === norm(name)) || null;
  let homeTeam = findTeam(homeName);
  let awayTeam = findTeam(awayName);
  if (!homeTeam) {
    const { data, error } = await db.from("teams").insert({ name: homeName, country: countryInput || null }).select("id,name,country").single();
    if (error || !data) return json({ error: "Ev sahibi takım kaydedilemedi: " + (error?.message || "bilinmeyen hata") }, 500);
    homeTeam = data;
  }
  if (!awayTeam) {
    const { data, error } = await db.from("teams").insert({ name: awayName, country: countryInput || null }).select("id,name,country").single();
    if (error || !data) return json({ error: "Deplasman takımı kaydedilemedi: " + (error?.message || "bilinmeyen hata") }, 500);
    awayTeam = data;
  }

  const dayStart = new Date(Date.UTC(targetKickoff.getUTCFullYear(), targetKickoff.getUTCMonth(), targetKickoff.getUTCDate())).toISOString();
  const dayEnd = new Date(Date.UTC(targetKickoff.getUTCFullYear(), targetKickoff.getUTCMonth(), targetKickoff.getUTCDate() + 1)).toISOString();
  const { data: existingRows, error: existingError } = await db.from("matches")
    .select("id,status,kickoff_at,home_team_id,away_team_id")
    .eq("league_id", league.id).eq("home_team_id", homeTeam.id).eq("away_team_id", awayTeam.id)
    .gte("kickoff_at", dayStart).lt("kickoff_at", dayEnd).limit(5);
  if (existingError) return json({ error: "Mevcut maç kontrol edilemedi: " + existingError.message }, 500);
  let match = (existingRows || [])[0] || null;
  if (!match) {
    const provider = verifiedFixture?.provider || (verifiedFixture ? "openfoot" : "manual_external");
    const externalId = verifiedFixture?.id ? provider + ":" + String(verifiedFixture.id) : "external-manual:" + crypto.randomUUID();
    const { data, error } = await db.from("matches").insert({
      league_id: league.id, home_team_id: homeTeam.id, away_team_id: awayTeam.id,
      kickoff_at: targetKickoff.toISOString(), status: "scheduled",
      external_id: externalId,
      source_payload: {
        source: "external_match_analysis",
        provider,
        fixture_verified: Boolean(verifiedFixture),
        source_checks: sourceChecks,
        provider_match_id: verifiedFixture?.id || null,
        provider_competition_id: verifiedFixture?.competitionId || null,
        submitted_at: new Date().toISOString()
      }
    }).select("id,status,kickoff_at").single();
    if (error || !data) return json({ error: "Dış maç kaydı oluşturulamadı: " + (error?.message || "bilinmeyen hata") }, 500);
    match = data;
  }
  if (match.status !== "scheduled" || new Date(match.kickoff_at).getTime() <= Date.now()) {
    return json({ error: "Bu karşılaşma başlamış veya tamamlanmış. Maç sonrası ekranından inceleyebilirsin." }, 409);
  }

  const analyzeResponse = await fetch(url + "/functions/v1/skorzeka-analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token, "apikey": anon },
    body: JSON.stringify({ match_id: match.id }),
    signal: AbortSignal.timeout(45000)
  });
  const analysis = await analyzeResponse.json().catch(() => ({}));
  if (!analyzeResponse.ok || !analysis?.analysis_id) {
    return json({
      error: analysis?.error || "Maç kaydedildi ancak analiz tamamlanamadı.",
      match_id: match.id,
      source_checks: sourceChecks,
      fixture_verified: Boolean(verifiedFixture)
    }, analyzeResponse.status || 500);
  }

  let providerContext: any = null;
  if (verifiedFixture?.id && !["OpenLigaDB", "Open-Matchday"].includes(verifiedFixture?.provider || "")) {
    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (openFootKey) headers.Authorization = "Bearer " + openFootKey;
      const contextResponse = await fetch("https://openfootapi.com/v1/matches/" + encodeURIComponent(String(verifiedFixture.id)) + "/context", {
        headers, signal: AbortSignal.timeout(10000)
      });
      if (contextResponse.ok) {
        const payload = await contextResponse.json().catch(() => ({}));
        providerContext = payload?.data || payload || null;
      }
      sourceChecks.push({ source: "OpenFoot match context", status: providerContext ? "context_received" : "not_available" });
    } catch (error) {
      sourceChecks.push({ source: "OpenFoot match context", status: "request_failed", detail: String(error).slice(0, 160) });
    }
  }

  const externalLookup = {
    fixture_verified: Boolean(verifiedFixture),
    source_checks: sourceChecks,
    provider_context_available: Boolean(providerContext),
    provider_context: providerContext,
    note: verifiedFixture
      ? "Karşılaşma en az bir veri kaynağında doğrulandı. Olasılıklar mevcut SKORZE AI v7 motorunun kayıtlı maç geçmişiyle hesaplandı; sağlayıcı bağlamı ayrıca raporlandı."
      : "Karşılaşma dış kaynaklarda kesin eşleşmedi. Kullanıcı tarafından girilen fikstür kaydedildi; takım/lig geçmişi mevcutsa kullanıldı. Geçmiş yoksa lig başlangıç ortalaması ağırlık kazanır. Kaynakta doğrulanmayan maç bilgileri gerçek veri gibi gösterilmez."
  };
  const mergedMetrics = { ...(analysis.metrics || {}), external_match_lookup: externalLookup };
  const { error: metricsError } = await db.from("analysis_runs").update({ metrics: mergedMetrics }).eq("id", analysis.analysis_id);
  if (metricsError) {
    return json({ error: "Analiz oluşturuldu ancak dış kaynak raporu kaydedilemedi: " + metricsError.message, analysis_id: analysis.analysis_id }, 500);
  }

  return json({
    success: true,
    match_id: match.id,
    analysis_id: analysis.analysis_id,
    match: analysis.match,
    probabilities: analysis.probabilities,
    metrics: mergedMetrics,
    summary: analysis.summary,
    data_coverage: analysis.metrics?.data_coverage ?? 0,
    fixture_verified: Boolean(verifiedFixture),
    source_checks: sourceChecks,
    notice: externalLookup.note
  });
});
