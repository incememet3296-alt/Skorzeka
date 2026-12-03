import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, Clock3, Radio, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./live-center.css";

const dateTime = value => value ? new Date(value).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "—";

export default function LiveCenter() {
  const [matches, setMatches] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    setError("");
    try {
      const [matchResult, syncResult] = await Promise.all([
        supabase.from("matches")
          .select("id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,minute,source_payload")
          .in("status", ["live", "halftime"])
          .order("kickoff_at", { ascending: true })
          .limit(100),
        supabase.from("data_sync_runs")
          .select("status,started_at,finished_at,events_seen,events_updated,error_message,details")
          .eq("source", "openfoot_live")
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ]);
      if (matchResult.error) throw matchResult.error;
      if (syncResult.error) throw syncResult.error;
      const rows = matchResult.data || [];
      const teamIds = [...new Set(rows.flatMap(m => [m.home_team_id, m.away_team_id]).filter(Boolean))];
      const leagueIds = [...new Set(rows.map(m => m.league_id).filter(Boolean))];
      const [teams, leagues] = await Promise.all([
        teamIds.length ? supabase.from("teams").select("id,name,logo_url").in("id", teamIds) : Promise.resolve({ data: [], error: null }),
        leagueIds.length ? supabase.from("leagues").select("id,name").in("id", leagueIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (teams.error) throw teams.error;
      if (leagues.error) throw leagues.error;
      const teamMap = new Map((teams.data || []).map(t => [t.id, t]));
      const leagueMap = new Map((leagues.data || []).map(l => [l.id, l.name]));
      setMatches(rows.map(m => ({
        ...m,
        home: teamMap.get(m.home_team_id),
        away: teamMap.get(m.away_team_id),
        league: leagueMap.get(m.league_id) || "Lig bilgisi yok"
      })));
      setLastSync(syncResult.data || null);
    } catch (e) {
      setError(e.message || "Canlı maçlar alınamadı.");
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

  return <div className="live-center">
    <div className="lc-heading">
      <div>
        <span className="eyebrow">LIVE MATCH CENTER / 03</span>
        <h1>Canlı maç <em>takibi.</em></h1>
        <p>Canlı skorlar ve maç dakikaları sunucu üzerinden otomatik güncellenir. Ekran 30 saniyede bir yenilenir.</p>
      </div>
      <button className="btn-secondary" onClick={() => load(true)} disabled={refreshing || loading}>
        <RefreshCw size={15}/> {refreshing ? "Yenileniyor..." : "Yenile"}
      </button>
    </div>
    <div className="lc-status">
      <span><i className="lc-pulse"/> CANLI SKOR BAĞLANTISI</span>
      <small>Son sunucu güncellemesi: {dateTime(lastSync?.finished_at || lastSync?.started_at)}</small>
    </div>
    {error && <div className="lc-error"><AlertCircle size={16}/>{error}</div>}
    {loading ? <div className="lc-empty"><RefreshCw className="lc-spin" size={24}/><b>Canlı maçlar kontrol ediliyor...</b></div> :
      matches.length ? <div className="lc-list">{matches.map(match => <article className="lc-match" key={match.id}>
        <div className="lc-match-head"><span>{match.league}</span><b>{match.status === "halftime" ? "DEVRE" : "CANLI"}</b></div>
        <div className="lc-score">
          <div><span className="lc-team-logo">{match.home?.logo_url ? <img src={match.home.logo_url} alt=""/> : (match.home?.name || "?").slice(0,1)}</span><b>{match.home?.name || "Ev sahibi"}</b></div>
          <strong>{match.home_score ?? "—"} : {match.away_score ?? "—"}</strong>
          <div><span className="lc-team-logo">{match.away?.logo_url ? <img src={match.away.logo_url} alt=""/> : (match.away?.name || "?").slice(0,1)}</span><b>{match.away?.name || "Deplasman"}</b></div>
        </div>
        <div className="lc-match-foot"><span><Clock3 size={13}/>{match.status === "halftime" ? "Devre arası" : match.minute != null ? match.minute + "'" : "Dakika bilgisi bekleniyor"}</span><small>Başlangıç: {dateTime(match.kickoff_at)}</small></div>
      </article>)}</div> :
      <div className="lc-empty"><Radio size={28}/><b>Şu anda canlı maç bulunmuyor</b><p>Yeni bir karşılaşma başladığında ve veri sağlayıcı canlı durum bildirdiğinde burada görünecek.</p></div>
    }
    <div className="lc-limit"><ShieldCheck size={16}/><span>
      <b>Veri şeffaflığı:</b> Mevcut ücretsiz OpenFoot anahtarıyla canlı skor ve dakika alınır. Olay akışı, ilk 11/kadro ve gerçek xG verileri OpenFoot Developer planı gerektirir; bu özellikler ücretli plana geçilmeden gösterilmez.
    </span></div>
  </div>;
}
