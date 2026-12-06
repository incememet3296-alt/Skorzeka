import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, BarChart3, Clock3, Radio, RefreshCw, ShieldCheck, X, MapPin } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./live-center.css";

const dateTime = value => value ? new Date(value).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "—";
const statusLabel = status => ({ scheduled: "Başlamadı", live: "CANLI", halftime: "DEVRE", finished: "Tamamlandı", postponed: "Ertelendi", cancelled: "İptal" }[status] || status || "Durum bilinmiyor");
const effectiveStatus = match => {
  const provider = String(match.source_payload?.result_sync?.status || "").toLowerCase();
  const normalized = ({ "in_progress": "live", "in progress": "live", "1h": "live", "2h": "live", "ht": "halftime", "half_time": "halftime", "full_time": "finished", "ft": "finished", "aet": "finished", "pen": "finished", "not_started": "scheduled", "ns": "scheduled" })[provider] || provider;
  return ["scheduled", "live", "halftime", "finished", "postponed", "cancelled"].includes(normalized) ? normalized : match.status;
};
const publicMetrics = metrics => {
  if (!metrics || typeof metrics !== "object") return metrics || {};
  const { player_availability, player_performance, ...visible } = metrics;
  return visible;
};
export default function LiveCenter() {
  const [matches, setMatches] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [matchDetails, setMatchDetails] = useState({ events: [], statistics: [], loading: false, error: "" });

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    setError("");
    try {
      const [analysisPages, liveResult, syncResult] = await Promise.all([
        (async () => {
          const collected = [];
          for (let offset = 0; offset < 20000; offset += 1000) {
            const page = await supabase.from("analysis_runs")
              .select("id,match_id,model_name,probabilities,metrics,confidence,summary,created_at")
              .order("created_at", { ascending: false })
              .range(offset, offset + 999);
            if (page.error) throw page.error;
            collected.push(...(page.data || []));
            if (!page.data || page.data.length < 1000) break;
          }
          return collected;
        })(),
        supabase.from("matches")
          .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,minute,source_payload")
          .in("status", ["live", "halftime"])
          .order("kickoff_at", { ascending: true }).limit(500),
        supabase.rpc("skorzeka_live_status")
      ]);
      if (liveResult.error) throw liveResult.error;
      if (syncResult.error) throw syncResult.error;

      const latestAnalysis = new Map();
      for (const run of analysisPages) {
        if (run.match_id && !latestAnalysis.has(run.match_id)) latestAnalysis.set(run.match_id, run);
      }
      const liveRows = liveResult.data || [];
      const matchIds = [...new Set([...latestAnalysis.keys(), ...liveRows.map(m => m.id)])];
      const matchRows = [];
      for (let offset = 0; offset < matchIds.length; offset += 200) {
        const page = await supabase.from("matches")
          .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,minute,source_payload")
          .in("id", matchIds.slice(offset, offset + 200));
        if (page.error) throw page.error;
        matchRows.push(...(page.data || []));
      }
      const rowsById = new Map(matchRows.map(m => [m.id, m]));
      for (const live of liveRows) if (!rowsById.has(live.id)) rowsById.set(live.id, live);
      const rows = [...rowsById.values()];
      const teamIds = [...new Set(rows.flatMap(m => [m.home_team_id, m.away_team_id]).filter(Boolean))];
      const leagueIds = [...new Set(rows.map(m => m.league_id).filter(Boolean))];
      const analysisIds = [...new Set([...latestAnalysis.values()].map(run => run.id))];
      const [teamResult, leagueResult, predictionResult] = await Promise.all([
        teamIds.length ? supabase.from("teams").select("id,name,logo_url").in("id", teamIds) : Promise.resolve({ data: [], error: null }),
        leagueIds.length ? supabase.from("leagues").select("id,name").in("id", leagueIds) : Promise.resolve({ data: [], error: null }),
        analysisIds.length ? supabase.from("predictions").select("analysis_run_id,market,selection,result").in("analysis_run_id", analysisIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (teamResult.error) throw teamResult.error;
      if (leagueResult.error) throw leagueResult.error;
      if (predictionResult.error) throw predictionResult.error;
      const teams = new Map((teamResult.data || []).map(t => [t.id, t]));
      const leagues = new Map((leagueResult.data || []).map(l => [l.id, l.name]));
      const predictionResults = new Map();
      for (const p of predictionResult.data || []) {
        if (!predictionResults.has(p.analysis_run_id)) predictionResults.set(p.analysis_run_id, {});
        predictionResults.get(p.analysis_run_id)[p.market + "|" + p.selection] = p.result;
      }
      const enriched = rows.map(m => {
        const run = latestAnalysis.get(m.id);
        return {
          ...m,
          displayStatus: effectiveStatus(m),
          home: teams.get(m.home_team_id),
          away: teams.get(m.away_team_id),
          league: leagues.get(m.league_id) || "Lig bilgisi yok",
          analysis: run ? {
            ...run,
            metrics: publicMetrics(run.metrics),
            prediction_results: predictionResults.get(run.id) || {}
          } : null
        };
      });
      enriched.sort((a, b) => {
        const rank = m => m.displayStatus === "live" || m.displayStatus === "halftime" ? 0 : m.analysis ? 1 : 2;
        const priority = rank(a) - rank(b);
        if (priority) return priority;
        return new Date(b.kickoff_at || 0) - new Date(a.kickoff_at || 0);
      });
      setMatches(enriched);
      setLastSync(syncResult.data || null);
    } catch (e) {
      setError(e.message || "Canlı maçlar ve kayıtlı analizler alınamadı.");
    } finally {
      setLoading(false);
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => load(), 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const openMatchDetails = async match => {
    setSelectedMatch(match);
    setMatchDetails({ events: [], statistics: [], loading: true, error: "" });
    try {
      const [eventsResult, statsResult] = await Promise.all([
        supabase.from("match_events").select("*").eq("match_id", match.id).limit(200),
        supabase.from("match_statistics").select("*").eq("match_id", match.id).order("captured_at", { ascending: false }).limit(20)
      ]);
      if (eventsResult.error) throw eventsResult.error;
      if (statsResult.error) throw statsResult.error;
      const events = (eventsResult.data || []).sort((a,b) => Number(a.minute ?? 999) - Number(b.minute ?? 999));
      setMatchDetails({ events, statistics: statsResult.data || [], loading: false, error: "" });
    } catch (e) {
      setMatchDetails({ events: [], statistics: [], loading: false, error: e.message || "Maç ayrıntıları alınamadı." });
    }
  };
  const statLabels = {
    shots: "Toplam şut", shots_on_target: "İsabetli şut", shots_off_target: "İsabetsiz şut",
    corners: "Korner", fouls: "Faul", yellow_cards: "Sarı kart", red_cards: "Kırmızı kart",
    possession: "Topa sahip olma", ball_possession: "Topa sahip olma", passes: "Pas",
    passes_accurate: "İsabetli pas", offsides: "Ofsayt", saves: "Kurtarış",
    goalkeeper_saves: "Kaleci kurtarışı", xg: "Beklenen gol (xG)"
  };
  const eventLabel = event => ({
    goal: "Gol", own_goal: "Kendi kalesine gol", penalty: "Penaltı", yellow_card: "Sarı kart",
    red_card: "Kırmızı kart", substitution: "Oyuncu değişikliği", var: "VAR", halftime: "Devre arası",
    fulltime: "Maç sonu"
  }[String(event.event_type || "").toLowerCase()] || String(event.event_type || "Maç olayı").replaceAll("_", " "));
  const liveCount = matches.filter(m => ["live", "halftime"].includes(m.displayStatus)).length;
  const analyzedCount = matches.filter(m => m.analysis).length;

  return <div className="live-center">
    <div className="lc-heading">
      <div>
        <span className="eyebrow">LIVE MATCH CENTER / 03</span>
        <h1>Canlı maç <em>takibi.</em></h1>
        <p>Analizi yapılmış bütün karşılaşmalar, kayıtlı maç öncesi tahminleriyle birlikte burada gösterilir. Bugün oynanan canlı maçlar da analizi olmasa bile listelenir.</p>
      </div>
      <button className="btn-secondary" onClick={() => load(true)} disabled={refreshing || loading}>
        <RefreshCw size={15}/> {refreshing ? "Yenileniyor..." : "Yenile"}
      </button>
    </div>
    <div className="lc-status">
      <span><i className="lc-pulse"/> CANLI SKOR BAĞLANTISI</span>
      <small>Son sunucu güncellemesi: {dateTime(lastSync?.finished_at || lastSync?.started_at)} · Ekran 30 saniyede yenilenir</small>
    </div>
    <div className="lc-summary">
      <div><b>{liveCount}</b><span>Şu an canlı / devrede</span></div>
      <div><b>{analyzedCount}</b><span>Analizi kayıtlı maç</span></div>
      <div><b>{matches.length}</b><span>Toplam gösterilen maç</span></div>
    </div>
    {error && <div className="lc-error"><AlertCircle size={16}/>{error}</div>}
    {loading ? <div className="lc-empty"><RefreshCw className="lc-spin" size={24}/><b>Maçlar ve analizler yükleniyor...</b></div> :
      matches.length ? <div className="lc-list">{matches.map(match => {
        const report = match.analysis;
        const resultClass = (market, selection) => report?.prediction_results?.[market + "|" + selection] === "won" ? " lc-won" : report?.prediction_results?.[market + "|" + selection] === "lost" ? " lc-lost" : "";
        return <article className="lc-match" key={match.id}>
          <div className="lc-match-head">
            <span>{match.league}</span>
            <b className={match.displayStatus === "live" || match.displayStatus === "halftime" ? "lc-live-tag" : ""}>{statusLabel(match.displayStatus)}</b>
          </div>
          <div className="lc-score">
            <div><span className="lc-team-logo">{match.home?.logo_url ? <img src={match.home.logo_url} alt=""/> : (match.home?.name || "?").slice(0,1)}</span><b>{match.home?.name || "Ev sahibi"}</b></div>
            <strong>{match.home_score ?? "—"} : {match.away_score ?? "—"}</strong>
            <div><span className="lc-team-logo">{match.away?.logo_url ? <img src={match.away.logo_url} alt=""/> : (match.away?.name || "?").slice(0,1)}</span><b>{match.away?.name || "Deplasman"}</b></div>
          </div>
          <div className="lc-match-foot">
            <span><Clock3 size={13}/>{match.displayStatus === "halftime" ? "Devre arası" : match.displayStatus === "live" && match.minute != null ? match.minute + "'" : statusLabel(match.displayStatus)}</span>
            <small>{dateTime(match.kickoff_at)}</small>
          </div>
          <button type="button" className="lc-open-details" onClick={() => openMatchDetails(match)}>
            <MapPin size={14}/> Maçın tüm ayrıntılarını ve saha verilerini aç
          </button>
          {report ? <div className="lc-analysis">
            <div className="lc-analysis-head"><b><BarChart3 size={14}/> Maç öncesi SKORZE AI analizi</b><small>{report.model_name || "SKORZE AI"} · {dateTime(report.created_at)}</small></div>
            <div className="lc-probabilities">
              <div className={resultClass("1x2","home")}><span>1 · {match.home?.name || "Ev sahibi"}</span><b>%{report.probabilities?.home_win ?? "—"}</b></div>
              <div className={resultClass("1x2","draw")}><span>X · Beraberlik</span><b>%{report.probabilities?.draw ?? "—"}</b></div>
              <div className={resultClass("1x2","away")}><span>2 · {match.away?.name || "Deplasman"}</span><b>%{report.probabilities?.away_win ?? "—"}</b></div>
            </div>
            {(() => {
              const choices = [
                ["home", Number(report.probabilities?.home_win ?? 0)],
                ["draw", Number(report.probabilities?.draw ?? 0)],
                ["away", Number(report.probabilities?.away_win ?? 0)]
              ];
              const best = choices.sort((a,b)=>b[1]-a[1])[0];
              const outcome = report.prediction_results?.["1x2|"+best[0]];
              const label = outcome === "won" ? "DOĞRU" : outcome === "lost" ? "YANLIŞ" : match.displayStatus === "finished" ? "DEĞERLENDİRME BEKLİYOR" : "SONUÇ BEKLENİYOR";
              return <div className={"lc-prediction-verdict " + (outcome === "won" ? "lc-won" : outcome === "lost" ? "lc-lost" : "lc-pending")}>
                <span>En yüksek olasılıklı 1X2 tercihi: <b>{best[0] === "home" ? "Ev sahibi" : best[0] === "draw" ? "Beraberlik" : "Deplasman"}</b></span>
                <strong>{label}</strong>
              </div>;
            })()}
            <div className="lc-market-grid">
              <div className={resultClass("total_goals","over_2_5")}><span>2,5 gol üst</span><b>%{report.probabilities?.over_2_5 ?? "—"}</b></div>
              <div className={resultClass("total_goals","under_2_5")}><span>2,5 gol alt</span><b>%{report.probabilities?.under_2_5 ?? "—"}</b></div>
              <div className={resultClass("btts","yes")}><span>Karşılıklı gol</span><b>%{report.probabilities?.btts_yes ?? "—"}</b></div>
              <div><span>Model gol beklentisi</span><b>{report.metrics?.expected_goals?.home ?? "—"} – {report.metrics?.expected_goals?.away ?? "—"}</b></div>
            </div>
            {report.metrics?.top_scores?.[0]?.score && <div className="lc-top-score"><span>En olası tam skor tahmini</span><b>{report.metrics.top_scores[0].score.replace("-", " – ")}</b><small>%{report.metrics.top_scores[0].probability ?? "—"}</small></div>}
            {report.summary && <p className="lc-analysis-summary">{report.summary}</p>}
            <div className="lc-analysis-note">Bu bölümdeki olasılıklar maç başlamadan önce kaydedilen tahminlerdir; canlı skor geldikçe geriye dönük değiştirilmez.</div>
          </div> : <div className="lc-no-analysis"><Activity size={14}/> Bu karşılaşma canlı maç kaynağından geldi; kayıtlı maç öncesi analizi bulunmuyor.</div>}
        </article>;
      })}</div> :
      <div className="lc-empty"><Radio size={28}/><b>Henüz gösterilecek maç bulunmuyor</b><p>Analiz yapılan karşılaşmalar ve veri sağlayıcının canlı bildirdiği maçlar burada listelenecek.</p></div>
    }
    {selectedMatch && <div className="lc-detail-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setSelectedMatch(null); }}>
      <section className="lc-detail-panel" role="dialog" aria-modal="true" aria-label="Canlı maç ayrıntıları">
        <div className="lc-detail-top">
          <div><span className="eyebrow">SKORZE AI / MAÇ MERKEZİ</span><h2>{selectedMatch.home?.name || "Ev sahibi"} – {selectedMatch.away?.name || "Deplasman"}</h2><p>{selectedMatch.league} · {statusLabel(selectedMatch.displayStatus)} · {selectedMatch.minute != null ? selectedMatch.minute + "'" : dateTime(selectedMatch.kickoff_at)}</p></div>
          <button type="button" className="lc-detail-close" onClick={() => setSelectedMatch(null)} aria-label="Kapat"><X size={19}/></button>
        </div>
        <div className="lc-detail-score">{selectedMatch.home_score ?? "—"} <span>:</span> {selectedMatch.away_score ?? "—"}</div>
        {matchDetails.loading ? <div className="lc-empty"><RefreshCw className="lc-spin" size={22}/><b>Maç verileri yükleniyor...</b></div> :
          matchDetails.error ? <div className="lc-error"><AlertCircle size={15}/>{matchDetails.error}</div> : <>
            <div className="lc-detail-section"><h3>Maç istatistikleri</h3>
              {matchDetails.statistics.length ? matchDetails.statistics.map((row, i) => {
                const values = row.stats && typeof row.stats === "object" ? row.stats : {};
                const entries = Object.entries(values).filter(([key,value]) => key !== "source" && value !== null && value !== undefined && typeof value !== "object");
                return <div className="lc-stat-snapshot" key={row.id || row.captured_at || i}>
                  <div className="lc-stat-snapshot-head"><b>{i === 0 ? "En son veri kaydı" : "Önceki veri kaydı"}</b><small>{dateTime(row.captured_at)}</small></div>
                  <div className="lc-detail-stats">{entries.map(([key,value]) => <div key={key}><span>{statLabels[key] || key.replaceAll("_"," ")}</span><b>{String(value)}{String(key).includes("possession") ? "%" : ""}</b></div>)}</div>
                  {values.source && <small className="lc-data-source">Kaynak: {values.source}</small>}
                </div>;
              }) : <p className="lc-detail-muted">Bu maç için henüz istatistik kaydı bulunmuyor.</p>}
            </div>
            <div className="lc-detail-section"><h3>Maç olayları</h3>
              {matchDetails.events.length ? <ol className="lc-event-list">{matchDetails.events.map((event,i) => <li key={event.id || event.created_at || i}>
                <b>{event.minute != null ? event.minute + "'" : "—"}</b><span><strong>{eventLabel(event)}</strong><small>{event.details?.scorer || event.details?.player || event.details?.note || event.details?.source || ""}</small></span>
              </li>)}</ol> : <p className="lc-detail-muted">Gol, kart ve oyuncu değişikliği gibi olaylar henüz sağlayıcıdan gelmedi.</p>}
            </div>
            <div className="lc-detail-section"><h3>Saha haritası ve şut konumları</h3>
              <div className="lc-pitch-placeholder"><MapPin size={20}/><b>Gerçek saha koordinatı bekleniyor</b><p>Bu maç için doğrulanmış şut koordinatları veya oyuncu konumları kaydedilmemiş. Veri geldiğinde saha üzerinde gösterilecek; tahmini konum üretilmeyecek.</p></div>
            </div>
          </>}
        <div className="lc-detail-foot">Veri kaynağı ve güncelleme zamanı, sağlayıcı kaydında bulunduğu ölçüde gösterilir. Eksik veriler tahmin edilerek doldurulmaz.</div>
      </section>
    </div>}
    <div className="lc-limit"><ShieldCheck size={16}/><span>
      <b>Veri şeffaflığı:</b> Maç öncesi tahminler ayrı ve sabit tutulur. Canlı skor ve dakika yalnızca veri sağlayıcının sunduğu sıklıkta güncellenir; olay akışı, ilk 11/kadro ve gerçek xG verileri kaynakta yoksa gösterilmez.
    </span></div>
  </div>;
}
