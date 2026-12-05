import { useEffect, useMemo, useState } from "react";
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
const isFinishedMatch = match => ["finished", "completed", "ended", "FT"].includes(String(match.status || "").toLowerCase());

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
    const from = mode === "prematch" ? week.start : new Date(now);
    const to = mode === "prematch" ? week.end : new Date(now);
    if (mode !== "prematch") { from.setDate(from.getDate() - 45); to.setDate(to.getDate() + 45); }
    const { data, error: matchError } = await supabase.from("matches")
      .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,minute,external_id,source_payload")
      .gte("kickoff_at", from.toISOString()).lte("kickoff_at", to.toISOString())
      .order("kickoff_at", { ascending: true }).limit(500);
    if (matchError) throw matchError;
    const allRows = data || [];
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
    const [teamResult, leagueResult, analysisResult, syncResult] = await Promise.all([
      teamIds.length ? supabase.from("teams").select("id,name,logo_url").in("id", teamIds) : Promise.resolve({ data: [], error: null }),
      leagueIds.length ? supabase.from("leagues").select("id,name,country").in("id", leagueIds) : Promise.resolve({ data: [], error: null }),
      rows.length ? supabase.from("analysis_runs").select("id,match_id,model_name,probabilities,metrics,confidence,summary,created_at").eq("model_name", "SKORZE AI Season Poisson-DC v2 (70/30)").in("match_id", rows.map(m => m.id)).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
      isAdmin ? supabase.from("data_sync_runs").select("source,status,started_at,finished_at,events_seen,events_inserted,events_updated,error_message").neq("source", "openfoot_live").order("started_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null })
    ]);
    if (teamResult.error) throw teamResult.error;
    if (leagueResult.error) throw leagueResult.error;
    if (analysisResult.error) throw analysisResult.error;
    if (syncResult.error) throw syncResult.error;
    setLastSync(syncResult.data || null);
    const teams = new Map((teamResult.data || []).map(t => [t.id, t]));
    const leagues = new Map((leagueResult.data || []).map(l => [l.id, l]));
    const latestReports = {};
    for (const run of analysisResult.data || []) {
      if (!latestReports[run.match_id]) latestReports[run.match_id] = {
        analysis_id: run.id, probabilities: run.probabilities, metrics: run.metrics,
        confidence: Number(run.confidence), summary: run.summary, created_at: run.created_at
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
      setReports(current => ({ ...current, [match.id]: data }));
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
              {match.home_score !== null && match.away_score !== null ? <strong>{match.home_score} : {match.away_score}</strong> : <strong className="mc-vs">VS</strong>}
              <small><Clock3 size={12}/>{dateTR(match.kickoff_at)}</small>
              {match.status === "live" && match.minute !== null ? <small>{match.minute}'</small> : null}
            </div>
            <div className="mc-team away"><span className="mc-team-logo">{match.away?.logo_url ? <img src={match.away.logo_url} alt=""/> : (match.away?.name || "?").slice(0,1)}</span><b>{match.away?.name || "Deplasman"}</b></div>
          </div>
          <div className="mc-match-bottom">
            <small>Kaynak: {sourceTR(match.source)}</small>
            <div className="mc-match-actions">
              <button className={"mc-fav " + (favoriteIds.has(match.id) ? "active" : "")} onClick={() => toggleFavorite(match.id)}><Heart size={13} fill={favoriteIds.has(match.id) ? "currentColor" : "none"}/>{favoriteIds.has(match.id) ? "Takipte" : "Takip et"}</button>
              <button className="mc-analyze" onClick={() => analyze(match)} disabled={busy || match.status !== "scheduled" || new Date(match.kickoff_at).getTime() <= Date.now()}>
              {busy ? "Hesaplanıyor..." : <><Target size={14}/> Analiz et</>}
              </button>
            </div>
          </div>
          {report && <div className={"mc-report " + (report.error ? "failed" : "")}>
            {report.error ? <><AlertCircle size={15}/><span>{report.error}</span></> : <>
              <div className="mc-report-title"><BarChart3 size={15}/><b>SKORZE AI olasılık raporu</b><span>Veri kapsam puanı: %{report.metrics.data_coverage ?? "—"}</span></div>
              <div className="mc-report-extra"><span>Takım örneklemi <b>{report.metrics.recent_form?.home?.matches ?? 0} / {report.metrics.recent_form?.away?.matches ?? 0} maç</b></span><span>Lig örneklemi <b>{report.metrics.league_sample ?? 0} maç</b></span><span>İstatistikli maç <b>{report.metrics.match_statistics?.home?.matches_with_statistics ?? 0} / {report.metrics.match_statistics?.away?.matches_with_statistics ?? 0}</b></span></div>
              <div className="mc-probs">
                <div><small>1 · {match.home?.name}</small><b>%{report.probabilities.home_win}</b></div>
                <div><small>X · Beraberlik</small><b>%{report.probabilities.draw}</b></div>
                <div><small>2 · {match.away?.name}</small><b>%{report.probabilities.away_win}</b></div>
              </div>
              <div className="mc-report-extra"><span>2,5 Üst <b>%{report.probabilities.over_2_5}</b></span><span>Karşılıklı gol <b>%{report.probabilities.btts_yes}</b></span><span>Gol beklentisi (model) <b>{report.metrics.expected_goals.home} - {report.metrics.expected_goals.away}</b></span></div>
              {report.metrics.fixture_load && <div className="mc-report-extra">
                <span>Dinlenme (gün) <b>{report.metrics.fixture_load.home.rest_days ?? "—"} / {report.metrics.fixture_load.away.rest_days ?? "—"}</b></span>
                <span>Son 14 gün maç <b>{report.metrics.fixture_load.home.matches_last_14_days} / {report.metrics.fixture_load.away.matches_last_14_days}</b></span>
                <span>Son 30 gün maç <b>{report.metrics.fixture_load.home.matches_last_30_days} / {report.metrics.fixture_load.away.matches_last_30_days}</b></span>
                <span>İkili rekabet (son 5) <b>{report.metrics.head_to_head?.home_team_wins ?? 0} / {report.metrics.head_to_head?.draws ?? 0} / {report.metrics.head_to_head?.away_team_wins ?? 0}</b></span>
              </div>}
              {report.metrics.match_statistics && <div className="mc-report-extra">
                <span>Şut <b>{report.metrics.match_statistics.home.shots ?? "—"} / {report.metrics.match_statistics.away.shots ?? "—"}</b></span>
                <span>İsabetli şut <b>{report.metrics.match_statistics.home.shots_on_target ?? "—"} / {report.metrics.match_statistics.away.shots_on_target ?? "—"}</b></span>
                <span>Korner <b>{report.metrics.match_statistics.home.corners ?? "—"} / {report.metrics.match_statistics.away.corners ?? "—"}</b></span>
                <span>İstatistikli maç <b>{report.metrics.match_statistics.home.matches_with_statistics} / {report.metrics.match_statistics.away.matches_with_statistics}</b></span>
              </div>}
              {report.metrics.player_availability?.supported ? <div className="mc-player-availability">
                <b>Oyuncu durumu · Premier League kaynağı</b>
                {["home","away"].map((side,index)=><div key={side}><span>{index===0?"Ev sahibi":"Deplasman"}:</span> {(report.metrics.player_availability[side]||[]).length ? report.metrics.player_availability[side].map(player=><small key={player.player_name}>{player.player_name} · {{injured:"Sakat",doubtful:"Şüpheli",suspended:"Cezalı",unavailable:"Uygun değil"}[player.availability_status]||"Durumu belirsiz"}{player.chance_of_playing!==null?" · %"+player.chance_of_playing:""}</small>) : <small>Bu kaynakta kayıtlı eksik oyuncu bilgisi yok.</small>}</div>)}
                <small className="mc-player-note">{report.metrics.player_availability.note}</small>
              </div> : <small className="mc-model-note">Oyuncu eksikleri: bu lig için doğrulanmış ücretsiz veri kaynağı bağlı değil.</small>}
              <div className="mc-top-scores">En olası skorlar: {(report.metrics.top_scores || []).slice(0,3).map(s => s.score + " (%" + s.probability + ")").join(" · ")}</div>
              <small className="mc-model-note">Poisson + Dixon–Coles · %70 bu sezon takım performansı / %30 bu sezon lig ortalaması. Veri kapsam puanı tahminin doğru çıkma yüzdesi değildir. Gol beklentisi sağlayıcı xG verisi değil, model hesabıdır. Geçmiş sezonlar kullanılmaz; yalnızca başlamamış maçlar analiz edilir.</small>
            </>}
          </div>}
        </article>;
      })}</div>
    }
    <div className="mc-source-note"><Activity size={15}/><span>Maç fikstürü ile analiz verisi farklı kaynaklardan gelebilir. Anahtarsız OpenLigaDB kaynağı Bundesliga, Premier League ve Şampiyonlar Ligi verilerini sağlar; iddaa bülteninin tamamı değildir. Kaynak veriler <a href="https://www.openligadb.de/en/terms-of-use" target="_blank" rel="noreferrer">ODbL 1.0 lisansı</a> kapsamındadır. Daha geniş lig kapsamı için OpenFoot ücretsiz API anahtarı eklenebilir.</span></div>
  </div>;
}