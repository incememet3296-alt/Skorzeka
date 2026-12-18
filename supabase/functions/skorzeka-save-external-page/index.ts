import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const allowedHost = (host: string) => {
  const value = host.toLowerCase();
  return value === "flashscore.com" || value.endsWith(".flashscore.com") ||
    value === "flashscore.com.tr" || value.endsWith(".flashscore.com.tr") ||
    value === "sofascore.com" || value.endsWith(".sofascore.com") ||
    value === "fotmob.com" || value.endsWith(".fotmob.com");
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Yalnızca POST kabul edilir." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json({ error: "Sunucu yapılandırması eksik." }, 500);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Oturum açmanız gerekiyor." }, 401);
  const auth = createClient(url, anon, { auth: { persistSession: false } });
  const { data: userData, error: authError } = await auth.auth.getUser(token);
  if (authError || !userData.user) return json({ error: "Oturum doğrulanamadı." }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Geçersiz istek." }, 400); }
  const matchId = String(body.match_id || "");
  const page = body.source_page || {};
  const pageUrl = String(page.url || "");
  let parsedUrl: URL;
  try { parsedUrl = new URL(pageUrl); } catch { return json({ error: "Kaynak sayfa bağlantısı geçersiz." }, 400); }
  if (parsedUrl.protocol !== "https:" || !allowedHost(parsedUrl.hostname)) {
    return json({ error: "Yalnızca uygulamada desteklenen Flashscore, SofaScore veya FotMob sayfaları kaydedilebilir." }, 400);
  }
  if (!matchId) return json({ error: "Maç kimliği eksik." }, 400);

  const textValue = String(page.text || "").slice(0, 30000);
  if (textValue.trim().length < 20) return json({ error: "Sayfadan yeterli okunabilir içerik alınamadı." }, 422);
  const stats = Array.isArray(body.parsed_stats) ? body.parsed_stats.slice(0, 20).map((item: any) => ({
    label: String(item?.label || "").slice(0, 80),
    first_value: String(item?.home ?? "").slice(0, 24),
    second_value: String(item?.away ?? "").slice(0, 24),
    ordering: "source_display_order"
  })) : [];

  const snapshot = {
    source: String(page.source || parsedUrl.hostname).slice(0, 40),
    title: String(page.title || "").slice(0, 300),
    url: pageUrl.slice(0, 2000),
    captured_at: Number.isFinite(Date.parse(String(page.captured_at || ""))) ? new Date(page.captured_at).toISOString() : new Date().toISOString(),
    headings: Array.isArray(page.headings) ? page.headings.slice(0, 50).map((value: unknown) => String(value).slice(0, 180)) : [],
    stat_rows: Array.isArray(page.stat_rows) ? page.stat_rows.slice(0, 120).map((value: unknown) => String(value).slice(0, 500)) : [],
    text: textValue,
    parsed_stats: stats,
    captured_by: userData.user.id,
    capture_method: "user_initiated_visible_page_capture"
  };

  const db = createClient(url, service, { auth: { persistSession: false } });
  const { data: match, error: matchError } = await db.from("matches")
    .select("id,source_payload").eq("id", matchId).maybeSingle();
  if (matchError) return json({ error: "Maç kaydı okunamadı: " + matchError.message }, 500);
  if (!match) return json({ error: "Maç kaydı bulunamadı." }, 404);

  const oldPayload = match.source_payload && typeof match.source_payload === "object" ? match.source_payload : {};
  const oldCaptures = Array.isArray(oldPayload.external_page_captures) ? oldPayload.external_page_captures : [];
  const captures = [...oldCaptures, snapshot].slice(-10);
  const nextPayload = { ...oldPayload, external_page_captures: captures, latest_external_page_capture_at: snapshot.captured_at };

  const { error: updateMatchError } = await db.from("matches").update({ source_payload: nextPayload }).eq("id", matchId);
  if (updateMatchError) return json({ error: "Kaynak verisi maç kaydına yazılamadı: " + updateMatchError.message }, 500);

  const { data: analysis, error: analysisReadError } = await db.from("analysis_runs")
    .select("id,metrics").eq("match_id", matchId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (analysisReadError) return json({ error: "Analiz kaydı okunamadı: " + analysisReadError.message }, 500);
  if (analysis?.id) {
    const metrics = analysis.metrics && typeof analysis.metrics === "object" ? analysis.metrics : {};
    const { error: metricsError } = await db.from("analysis_runs").update({
      metrics: {
        ...metrics,
        external_page_capture: {
          source: snapshot.source,
          url: snapshot.url,
          captured_at: snapshot.captured_at,
          parsed_statistics: stats,
          raw_text_saved: true,
          used_in_model_probabilities: false,
          note: "Kaynakta görünen veriler ayrı arşivlendi. Modelin tarihsel maç olasılıklarına doğrudan eklenmedi."
        }
      }
    }).eq("id", analysis.id);
    if (metricsError) return json({ error: "İstatistik özeti analiz kaydına yazılamadı: " + metricsError.message }, 500);
  }

  return json({
    success: true,
    match_id: matchId,
    capture_count: captures.length,
    captured_at: snapshot.captured_at,
    statistics_saved: stats.length,
    used_in_model_probabilities: false
  });
});