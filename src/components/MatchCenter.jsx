import { Fragment, useEffect, useMemo, useState } from "react";

// Oyuncu verileri modelin arka plan girdisidir; analiz ekranında kullanıcıya açılmaz.
const publicAnalysisMetrics = (metrics) => {
  if (!metrics || typeof metrics !== "object") return metrics;
  const { player_availability, player_performance, ...visibleMetrics } = metrics;
  return visibleMetrics;
};
import { Activity, AlertCircle, BarChart3, CalendarDays, CheckCircle2, Clock3, Heart, RefreshCw, Search, Target, Trophy } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./match-center.css";

const dateTR = value => value ? new Date(value).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "Tarih belirtilmedi";
const statusTR = status => ({ scheduled: "Planlandı", live: "Canlı", halftime: "Devre", finished: "Tamamlandı", postponed: "Ertelendi", cancelled: "İptal" }[status] || status || "Bilinmiyor");
const sourceTR = source => ({ openligadb: "OpenLigaDB · ücretsiz", openfoot: "OpenFoot" }[source] || "Veri kaynağı");

// Haftayı Türkiye cihaz saatine göre Pazartesi 00:00 - sonraki Pazartesi 00:00 kabul et.
const getCurrentWeekRange = (base = new Date()) => {
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - day);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
};
const isFinishedMatch = match => ["finished", "completed", "ended", "ft"].includes(String(match.status || "").toLowerCase());
const predictionClass = (report, market, selection) => {
  const result = report?.prediction_results?.[market + "|" + selection];
  return result === "won" ? "mc-prediction-outcome won" : result === "lost" ? "mc-prediction-outcome lost" : result === "void" ? "mc-prediction-outcome unavailable" : "";
};

export default function MatchCenter({ isAdmin, mode = "matches" }) {
  const [matches, setMatches] = useState([]);
  const [favoriteIds, setFavoriteIds] = useState(new Set());
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [providerKey, setProviderKey] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [reports, setReports] = useState({});
  const [analyzing, setAnalyzing] = useState("");

  async function loadMatches() {
    setError("");
    const now = new Date();
    const week = getCurrentWeekRange(now);
    // Maç Merkezi geçmiş sonuçları da göstermeli; analiz ekranı ise yalnızca bu haftanın fikstürünü kullanır.
    const from = mode === "prematch" ? week.start : new Date(now);
    const to = mode === "prematch" ? week.end : new Date(now);
    if (mode !== "prematch") { from.setDate(from.getDate() - 180); to.setDate(to.getDate() + 45); }
    // Supabase satır sınırına takılmamak için maçları 1000'lik sayfalarla çek.
    const matchPages = await Promise.all([0, 1000, 2000].map(offset =>
      supabase.from("matches")
        .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,minute,external_id,source_payload")
        .gte("kickoff_at", from.toISOString()).lte("kickoff_at", to.toISOString())
        .order("kickoff_at", { ascending: true }).range(offset, offset + 999)
    ));
    const matchError = matchPages.find(page => page.error)?.error;
    if (matchError) throw matchError;
    const allRows = matchPages.flatMap(page => page.data || []);
    const { data: userData } = await supabase.auth.getUser();
    const favoriteResult = userData?.user?.id
      ? await supabase.from("user_favorites").select("match_id").eq("user_id", userData.user.id)
      : { data: [], error: null };
    if (favoriteResult.error) throw favoriteResult.error;
    const favoriteList = (favoriteResult.data || []).map(row => row.match_id);
    setFavoriteIds(new Set(favoriteList));
    const rows = mode === "saved" ? allRows.filter(m => favoriteList.includes(m.id)) : allRows;
    const teamIds = [...new Set(rows.flatMap(m => [m.home_team_id, m.away_team_id]).filter(Boolean))];
    const leagueIds = [...new Set(rows.map(m => m.league_id).filter(Boolean))];
    // Keep PostgREST URLs below proxy limits: large .in() lists can silently fail
    // for a full week's fixtures. Fetch each relation in small, independent batches.
    const chunks = (items, size = 80) => {
      const out = [];
      for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
      return out;
    };
    const modelNames = ["SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic", "SKORZE AI Current-Season Adaptive Dixon-Coles v5", "SKORZE AI Time-Weighted Dixon-Coles v4", "SKORZE AI Season Poisson-DC v3 (adaptive)", "SKORZE AI Season Poisson-DC v2 (70/30)", "Skorzeka Poisson-DC-Elo v1"];
    const [teamPages, leaguePages, analysisPages, syncResult] = await Promise.all([
      Promise.all(chunks(teamIds).map(ids => supabase.from("teams").select("id,name,logo_url").in("id", ids))),
      Promise.all(chunks(leagueIds).map(ids => supabase.from("leagues").select("id,name,country").in("id", ids))),
      Promise.all(chunks(rows.map(m => m.id)).map(ids => supabase.from("analysis_runs").select("id,match_id,model_name,probabilities,metrics,confidence,summary,created_at").in("model_name", modelNames).in("match_id", ids).order("created_at", { ascending: false }))),
      isAdmin ? supabase.from("data_sync_runs").select("source,status,started_at,finished_at,events_seen,events_inserted,events_updated,error_message").neq("source", "openfoot_live").order("started_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null })
    ]);
    const teamError = teamPages.find(page => page.error)?.error;
    const leagueError = leaguePages.find(page => page.error)?.error;
    const analysisError = analysisPages.find(page => page.error)?.error;
    if (teamError) throw teamError;
    if (leagueError) throw leagueError;
    if (analysisError) throw analysisError;
    if (syncResult.error) throw syncResult.error;
    const teamRows = teamPages.flatMap(page => page.data || []);
    const leagueRows = leaguePages.flatMap(page => page.data || []);
    const analysisRows = analysisPages.flatMap(page => page.data || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const analysisIds = [...new Set(analysisRows.map(run => run.id))];
    const predictionPages = await Promise.all(chunks(analysisIds).map(ids => supabase.from("predictions").select("analysis_run_id,market,selection,result,review_details").in("analysis_run_id", ids)));
    const predictionError = predictionPages.find(page => page.error)?.error;
    if (predictionError) throw predictionError;
    const predictionRows = predictionPages.flatMap(page => page.data || []);
    setLastSync(syncResult.data || null);
    const teams = new Map(teamRows.map(t => [t.id, t]));
    const leagues = new Map(leagueRows.map(l => [l.id, l]));
    const settledByAnalysis = {};
    const firstHalfReviewByAnalysis = {};
    for (const prediction of predictionRows) {
      if (!settledByAnalysis[prediction.analysis_run_id]) settledByAnalysis[prediction.analysis_run_id] = {};
      settledByAnalysis[prediction.analysis_run_id][prediction.market + "|" + prediction.selection] = prediction.result;
      if (prediction.market === "first_half_goal" && prediction.review_details?.actual_outcome !== null && prediction.review_details?.actual_outcome !== undefined) {
        firstHalfReviewByAnalysis[prediction.analysis_run_id] = prediction.review_details;
      }
    }
    const latestReports = {};
    for (const run of analysisRows) {
      if (!latestReports[run.match_id]) latestReports[run.match_id] = {
        analysis_id: run.id, probabilities: run.probabilities, metrics: publicAnalysisMetrics(run.metrics),
        confidence: Number(run.confidence), summary: run.summary, created_at: run.created_at, model_name: run.model_name,
        prediction_results: settledByAnalysis[run.id] || {},
        first_half_review: firstHalfReviewByAnalysis[run.id] || null
      };
    }
    setReports(latestReports);
    setMatches(rows.map(m => ({
      ...m,
      home: teams.get(m.home_team_id),
      away: teams.get(m.away_team_id),
      league: leagues.get(m.league_id),
      source: m.source_payload?.source || (m.external_id || "").split(":")[0]
    })));
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadMatches().catch(e => { if (active) setError(e.message || "Maçlar yüklenemedi."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function toggleFavorite(matchId) {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user?.id) { setError("Takip listesi için yeniden giriş yapmalısın."); return; }
    const exists = favoriteIds.has(matchId);
    const result = exists
      ? await supabase.from("user_favorites").delete().eq("user_id", userData.user.id).eq("match_id", matchId)
      : await supabase.from("user_favorites").insert({ user_id: userData.user.id, match_id: matchId });
    if (result.error) { setError(result.error.message); return; }
    setFavoriteIds(current => {
      const next = new Set(current);
      if (exists) next.delete(matchId); else next.add(matchId);
      return next;
    });
    if (mode === "saved" && exists) await loadMatches();
  }

  async function refresh() {
    setRefreshing(true);
    try { await loadMatches(); } catch (e) { setError(e.message || "Maçlar yenilenemedi."); }
    finally { setRefreshing(false); }
  }

  async function syncFixtures(openFootKeyValue = "") {
    setSyncing(true); setSyncMessage(""); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("skorzeka-sync", { body: openFootKeyValue.trim() ? { openfoot_api_key: openFootKeyValue.trim() } : {} });
      if (invokeError) {
        let message = invokeError.message || "Maç senkronizasyonu başarısız.";
        try { const detail = await invokeError.context.json(); message = detail.error || detail.message || message; } catch {}
        throw new Error(message);
      }
      setSyncMessage(data?.message || "Maç verileri güncellendi.");
      if (openFootKeyValue.trim()) setProviderKey("");
      await loadMatches();
    } catch (e) {
      setError(e.message || "Maç verileri alınamadı.");
    } finally { setSyncing(false); }
  }

  async function analyze(match) {
    setAnalyzing(match.id);
    setError("");
    setReports(current => ({ ...current, [match.id]: null }));
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("skorzeka-analyze", { body: { match_id: match.id } });
      if (invokeError) {
        let message = invokeError.message || "Analiz tamamlanamadı.";
        try { const detail = await invokeError.context.json(); message = detail.error || detail.message || message; } catch {}
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      setReports(current => ({ ...current, [match.id]: { ...data, metrics: publicAnalysisMetrics(data?.metrics) } }));
    } catch (e) {
      setReports(current => ({ ...current, [match.id]: { error: e.message || "Analiz tamamlanamadı." } }));
    } finally { setAnalyzing(""); }
  }

  const filtered = useMemo(() => {
    const week = getCurrentWeekRange(new Date());
    return matches.filter(m => {
      const haystack = [m.home?.name, m.away?.name, m.league?.name, m.league?.country].join(" ").toLocaleLowerCase("tr");
      const queryMatch = !search || haystack.includes(search.toLocaleLowerCase("tr"));
      const kickoff = m.kickoff_at ? new Date(m.kickoff_at) : null;
      const weekMatch = mode !== "prematch" || (kickoff && kickoff >= week.start && kickoff < week.end);
      const dateMatch = !dateFilter || (m.kickoff_at || "").slice(0,10) === dateFilter;
      // Prematch screen must contain only future fixtures that are still scheduled.
      const unplayedOnly = mode !== "prematch" || (m.status === "scheduled" && kickoff && kickoff.getTime() > Date.now());
      return queryMatch && weekMatch && dateMatch && unplayedOnly;
    }).sort((a, b) => {
      // Maç merkezi sıralaması; maç analizi ekranında yalnızca oynanmamış maçlar kalır.
      const finishedOrder = Number(isFinishedMatch(a)) - Number(isFinishedMatch(b));
      if (finishedOrder) return finishedOrder;
      return new Date(a.kickoff_at || 0) - new Date(b.kickoff_at || 0);
    });
  }, [matches, search, dateFilter, mode]);

  const isAnalysis = mode === "prematch";
  const isSaved = mode === "saved";
  return <div className="match-center">
    <div className="mc-heading">
      <div>
        <div className="mc-eyebrow">{isAnalysis ? "PRE-MATCH INTELLIGENCE" : isSaved ? "PERSONAL WATCHLIST" : "MATCH CENTER / FİKSTÜR"}</div>
        <h1>{isAnalysis ? <>Maç <em>analizi.</em></> : isSaved ? <>Takip <em>listem.</em></> : <>Maç <em>merkezi.</em></>}</h1>
        <p>{isAnalysis ? "Yalnızca bu hafta başlayacak ve henüz oynanmamış maçlar gösterilir. Tamamlanan ve başlamış maçlar analiz listesine alınmaz." : isSaved ? "Takip ettiğin karşılaşmaları burada görüntüle ve istediğinde analiz et." : "Ücretsiz kaynaklardan alınan fikstürleri incele ve karşılaşmaları analiz et."}</p>
      </div>
      <div className="mc-actions">
        <button className="mc-secondary" onClick={refresh} disabled={refreshing || loading}><RefreshCw size={15}/> Yenile</button>
        {isAdmin && !isSaved && <button className="mc-primary" onClick={syncFixtures} disabled={syncing}><Activity size={15}/> {syncing ? "Maçlar alınıyor..." : "Ücretsiz maçları yükle"}</button>}
      </div>
    </div>

    {syncMessage && <div className="mc-notice success"><CheckCircle2 size={17}/><span>{syncMessage}</span></div>}
    {error && <div className="mc-notice error"><AlertCircle size={17}/><span>{error}</span></div>}
    {isAdmin && lastSync && <div className={"mc-sync-status " + lastSync.status}><b>Son veri güncellemesi</b><span>{new Date(lastSync.finished_at || lastSync.started_at).toLocaleString("tr-TR")} · {lastSync.status === "success" ? "Başarılı" : lastSync.status === "partial" ? "Kısmi" : lastSync.status === "running" ? "Çalışıyor" : "Hata"}</span><small>{lastSync.events_seen || 0} maç kontrol edildi · {lastSync.events_inserted || 0} yeni · {lastSync.events_updated || 0} güncellendi</small></div>}
    {isAdmin && !isSaved && <section className="mc-provider-config">
      <div><b>Daha geniş lig kapsamı</b><small>OpenFoot ücretsiz Starter anahtarını ekleyerek Türkiye Süper Lig ve desteklenen diğer liglerin sezon fikstürlerini yükleyebilirsin. <a href="https://openfootapi.com/pricing" target="_blank" rel="noreferrer">Ücretsiz anahtar al</a></small><small className="mc-key-security">Anahtar, Supabase'in şifreli kasasında saklanır; GitHub'a veya tarayıcı hafızasına yazılmaz.</small></div>
      <div className="mc-provider-controls"><input type="password" autoComplete="off" value={providerKey} onChange={e => setProviderKey(e.target.value)} placeholder="of_live_... ücretsiz API anahtarı"/><button className="mc-secondary" onClick={() => syncFixtures(providerKey)} disabled={syncing || !providerKey.trim()}>{syncing ? "Yükleniyor..." : "Anahtarı kaydet ve yükle"}</button></div>
    </section>}
    <div className="mc-toolbar">
      <label className="mc-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Takım veya lig ara..."/></label>
      <label className="mc-date"><CalendarDays size={15}/><input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)}/></label>
      <span className="mc-count">{filtered.length} karşılaşma</span>
    </div>

    {loading ? <div className="mc-empty"><RefreshCw className="mc-spin" size={25}/><b>Fikstür yükleniyor...</b></div> :
      filtered.length === 0 ? <div className="mc-empty"><CalendarDays size={28}/><b>{matches.length ? "Bu filtrede maç bulunamadı." : "Henüz maç verisi yok."}</b><p>{matches.length ? "Arama veya tarih filtresini değiştirebilirsin." : isAdmin ? "Ücretsiz maçları yükle düğmesine bas. Şu anda anahtarsız kaynak yalnızca bazı Avrupa liglerini kapsıyor." : "Yönetici ücretsiz maç senkronizasyonunu başlattığında karşılaşmalar burada görünecek."}</p></div> :
      <div className="mc-list">{filtered.map(match => {
        const report = reports[match.id];
        const busy = analyzing === match.id;
        return <article className="mc-match" key={match.id}>
          <div className="mc-match-top">
            <span className="mc-league"><Trophy size={13}/>{match.league?.name || "Lig bilgisi yok"}</span>
            <span className={"mc-status " + (match.status === "live" ? "live" : match.status === "finished" ? "done" : "")}>{match.status === "live" ? <i/> : null}{statusTR(match.status)}</span>
          </div>
          <div className="mc-match-main">
            <div className="mc-team"><span className="mc-team-logo">{match.home?.logo_url ? <img src={match.home.logo_url} alt=""/> : (match.home?.name || "?").slice(0,1)}</span><b>{match.home?.name || "Ev sahibi"}</b></div>
            <div className="mc-score">
              {match.home_score !== null && match.away_score !== null ? <><strong>{match.home_score} : {match.away_score}</strong>{isFinishedMatch(match) && <small className="mc-real-result">GERÇEK SONUÇ</small>}</> : <strong className="mc-vs">VS</strong>}
              <small><Clock3 size={12}/>{dateTR(match.kickoff_at)}</small>
              {match.status === "live" && match.minute !== null ? <small>{match.minute}'</small> : null}
            </div>
            <div className="mc-team away"><span className="mc-team-logo">{match.away?.logo_url ? <img src={match.away.logo_url} alt=""/> : (match.away?.name || "?").slice(0,1)}</span><b>{match.away?.name || "Deplasman"}</b></div>
          </div>
          <div className="mc-match-bottom">
            <small>Kaynak: {sourceTR(match.source)}</small>
          <div className="mc-reference-sites" aria-label="Harici maç kaynakları">
            <span>Harici kaynaklarda maç ara (sayfa yeni sekmede açılır):</span>
            {[
              ["SofaScore", "sofascore.com"],
              ["FotMob", "fotmob.com"],
              ["Flashscore", "flashscore.com"]
            ].map(([label, domain]) => {
              const q = encodeURIComponent(`${match.home?.name || ""} ${match.away?.name || ""} ${match.league?.name || ""} ${new Date(match.kickoff_at).toLocaleDateString("tr-TR")}`);
              return <a key={domain} href={`https://www.google.com/search?q=${encodeURIComponent("site:" + domain + " ")}${q}`} target="_blank" rel="noopener noreferrer">{label} ↗</a>;
            })}
          </div>
            <div className="mc-match-actions">
              <button className={"mc-fav " + (favoriteIds.has(match.id) ? "active" : "")} onClick={() => toggleFavorite(match.id)}><Heart size={13} fill={favoriteIds.has(match.id) ? "currentColor" : "none"}/>{favoriteIds.has(match.id) ? "Takipte" : "Takip et"}</button>
              <button className="mc-analyze" onClick={() => analyze(match)} disabled={busy || !!report || match.status !== "scheduled" || new Date(match.kickoff_at).getTime() <= Date.now()}>
              {busy ? "Hesaplanıyor..." : report ? <><CheckCircle2 size={14}/> Analiz hazır</> : <><Target size={14}/> Analiz et</>}
              </button>
            </div>
          </div>
          {(report || isFinishedMatch(match)) && <div className={"mc-report " + (report?.error ? "failed" : "")}>
            {report?.error ? <><AlertCircle size={15}/><span>{report.error}</span></> : !report ? <><BarChart3 size={15}/><span>Bu maç için kayıtlı SKORZE AI analizi bulunamadı. Gerçek skor yukarıda gösterilmektedir.</span></> : <>
              <div className="mc-report-title"><BarChart3 size={15}/><b>Maç öncesi SKORZE AI analizi</b><small>{report.model_name || "SKORZE AI"}</small></div>
              {report.created_at && <small className="mc-analysis-date">Analiz zamanı: {dateTR(report.created_at)}</small>}
              <div className="mc-probs">
                <div className={predictionClass(report, "1x2", "home")}><small>1 · {match.home?.name}</small><b>%{report.probabilities?.home_win ?? "—"}</b></div>
                <div className={predictionClass(report, "1x2", "draw")}><small>X · Beraberlik</small><b>%{report.probabilities?.draw ?? "—"}</b></div>
                <div className={predictionClass(report, "1x2", "away")}><small>2 · {match.away?.name}</small><b>%{report.probabilities?.away_win ?? "—"}</b></div>
              </div>
              <div className="mc-analysis-markets">
                <div className={predictionClass(report, "total_goals", "over_2_5")}><span>2,5 Gol Üst</span><b>%{report.probabilities?.over_2_5 ?? "—"}</b></div>
                <div className={predictionClass(report, "total_goals", "under_2_5")}><span>2,5 Gol Alt</span><b>%{report.probabilities?.under_2_5 ?? "—"}</b></div>
                <div className={predictionClass(report, "first_half_goal", "goal")}><span>İlk yarı 0.5 Üst</span><b>{report.probabilities?.first_half_goal == null ? "Veri yetersiz" : `%${report.probabilities.first_half_goal}`}</b><small>{report.first_half_review ? `Gerçek ilk yarı: ${report.first_half_review.actual_outcome} gol · ${report.prediction_results?.["first_half_goal|goal"] === "won" ? "Doğru" : "Yanlış"}` : report.prediction_results?.["first_half_goal|goal"] === "void" ? "İlk yarı verisi bulunamadı" : "Henüz sonuçlanmadı"}</small></div>
                <div className={predictionClass(report, "first_half_goal", "no_goal")}><span>İlk yarı golsüz</span><b>{report.probabilities?.first_half_no_goal == null ? "Veri yetersiz" : `%${report.probabilities.first_half_no_goal}`}</b><small>{report.first_half_review ? `Gerçek ilk yarı: ${report.first_half_review.actual_outcome} gol · ${report.prediction_results?.["first_half_goal|no_goal"] === "won" ? "Doğru" : "Yanlış"}` : report.prediction_results?.["first_half_goal|no_goal"] === "void" ? "İlk yarı verisi bulunamadı" : "Henüz sonuçlanmadı"}</small></div>
                <div className={predictionClass(report, "btts", "yes")}><span>Karşılıklı gol</span><b>%{report.probabilities?.btts_yes ?? "—"}</b></div>
                <div><span>Model gol beklentisi</span><b>{report.metrics?.expected_goals?.home ?? "—"} – {report.metrics?.expected_goals?.away ?? "—"}</b></div>
              </div>
              {report.metrics?.first_half_model && <p className="mc-analysis-summary">İlk yarı modeli: {report.metrics.first_half_model.empirical_samples ?? 0} doğrulanmış geçmiş devre verisi kullanıldı. {report.metrics.first_half_model.display_status === "calibrated" ? "İlk yarı tahmini her iki seçenek için en az 30 bağımsız sonuçla kalibre edildi." : (report.metrics.first_half_model.empirical_samples ?? 0) > 0 ? "Geçmiş devre verisi mevcut; ancak ilk yarı tahmini henüz 30 bağımsız sonuçla doğrulanmadı. Gösterilen yüzde kalibre edilmemiş ham model tahminidir." : "Bu sezon için doğrulanmış devre skoru bulunmadığından yüzde gösterilmiyor."}</p>}
              <div className="mc-prediction-legend"><span><i className="won"/> Doğru tahmin</span><span><i className="lost"/> Yanlış tahmin</span><span><i/> Henüz sonuçlanmadı</span><span><i className="unavailable"/> İlk yarı verisi yok</span></div>
              <div className="mc-top-score">
                <small>ANALİZİN EN OLASI TAM SKORU</small>
                <strong>{report.metrics?.top_scores?.[0]?.score?.replace("-", " – ") || "—"}</strong>
                <span>{report.metrics?.top_scores?.[0]?.probability != null ? "%" + report.metrics.top_scores[0].probability : "Olasılık hesaplanamadı"}</span>
              </div>
              {Array.isArray(report.metrics?.score_probabilities) && <section className="mc-score-grid">
                <div className="mc-score-grid-heading"><b>OLASI TAM SKORLAR</b><small>Her skorun bağımsız hesaplanan olasılığı</small></div>
                <div className="mc-score-grid-list">{report.metrics.score_probabilities.slice(0, 12).map((item, index) =>
                  <div className="mc-score-grid-row" key={item.score}>
                    <span className="mc-score-rank">{index + 1}</span><b>{item.score.replace("-", " – ")}</b>
                    <div className="mc-score-track"><i style={{ width: Math.min(100, item.probability * 5) + "%" }}/></div>
                    <strong>%{item.probability.toFixed(2)}</strong>
                  </div>
                )}</div>
                <small className="mc-score-grid-note">Olasılıklar aynı skor dağılımından hesaplanır; toplam skor olasılıkları yaklaşık %100'dür. En yüksek olasılıklı skor kesin sonuç anlamına gelmez.</small>
                <div className="mc-score-matrix-wrap">
                  <b>0–12 GOL TAM SKOR MATRİSİ</b>
                  <div className="mc-score-matrix" role="table" aria-label="Ev sahibi ve deplasman gol sayılarına göre tam skor olasılıkları">
                    <div className="mc-score-matrix-corner">EV\DEP</div>
                    {Array.from({ length: 13 }, (_, ag) => <div className="mc-score-matrix-head" key={"h" + ag}>{ag}</div>)}
                    {Array.from({ length: 13 }, (_, hg) => <Fragment key={"r" + hg}>
                      <div className="mc-score-matrix-head">{hg}</div>
                      {Array.from({ length: 13 }, (_, ag) => {
                        const cell = report.metrics.score_probabilities.find(item => item.score === hg + "-" + ag);
                        return <div className={"mc-score-matrix-cell" + (hg === ag ? " draw" : "")} key={hg + "-" + ag}>
                          <b>{cell ? cell.probability.toFixed(1) : "—"}%</b>
                        </div>;
                      })}
                    </Fragment>)}
                  </div>
                  <small className="mc-score-grid-note">Satır ev sahibi gol sayısını, sütun deplasman gol sayısını gösterir.</small>
                </div>
              </section>}
              {report.summary && <p className="mc-analysis-summary">{report.summary}</p>}
            </>}
          </div>}
        </article>;
      })}</div>
    }
    <div className="mc-source-note"><Activity size={15}/><span>Maç fikstürü ile analiz verisi farklı kaynaklardan gelebilir. Anahtarsız OpenLigaDB kaynağı Bundesliga, Premier League ve Şampiyonlar Ligi verilerini sağlar; iddaa bülteninin tamamı değildir. Kaynak veriler <a href="https://www.openligadb.de/en/terms-of-use" target="_blank" rel="noreferrer">ODbL 1.0 lisansı</a> kapsamındadır. Daha geniş lig kapsamı için OpenFoot ücretsiz API anahtarı eklenebilir.</span></div>
  </div>;
}