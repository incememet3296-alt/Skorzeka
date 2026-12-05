import { useEffect, useState } from "react";
import { AlertCircle, BarChart3, CheckCircle2, ClipboardCheck, XCircle } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./post-match-review.css";

const dateTR = value => value ? new Date(value).toLocaleDateString("tr-TR", { day:"2-digit", month:"short", year:"numeric" }) : "—";
const pickName = (market, selection) => {
  if (market === "1x2") return ({ home:"Ev sahibi", draw:"Beraberlik", away:"Deplasman" }[selection] || selection);
  if (market === "total_goals") return selection === "over_2_5" ? "2,5 üst" : "2,5 alt";
  if (market === "btts") return selection === "yes" ? "Karşılıklı gol var" : "Karşılıklı gol yok";
  if (market === "first_half_goal") return selection === "goal" ? "İlk yarı gol var" : "İlk yarı gol yok";
  return selection;
};

export default function PostMatchReview() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: activeLeagues, error: leagueError } = await supabase.from("leagues")
        .select("id,season,name").eq("is_active",true);
      if (leagueError) throw leagueError;
      const seasonRanges = (activeLeagues || []).map(league => {
        const match = String(league.season || new Date().getUTCFullYear()).match(/(20\d{2})/);
        const year = match ? Number(match[1]) : new Date().getUTCFullYear();
        return { id: league.id, start: new Date(Date.UTC(year,6,1)).toISOString(), end: new Date(Date.UTC(year+1,6,1)).toISOString() };
      });
      const matchResults = await Promise.all(seasonRanges.map(range => supabase.from("matches")
        .select("id,home_team_id,away_team_id,kickoff_at,home_score,away_score,league_id")
        .eq("league_id",range.id).eq("status","finished").not("home_score","is",null).not("away_score","is",null)
        .gte("kickoff_at",range.start).lt("kickoff_at",range.end)
        .order("kickoff_at",{ascending:false}).limit(300)));
      const rows = [];
      for (const result of matchResults) {
        if (result.error) throw result.error;
        rows.push(...(result.data || []));
      }
      rows.sort((a,b)=>new Date(b.kickoff_at)-new Date(a.kickoff_at));
      const latestRows = rows.slice(0,100);
      const teamIds = [...new Set(latestRows.flatMap(m => [m.home_team_id,m.away_team_id]))];
      const leagueIds = [...new Set(latestRows.map(m => m.league_id).filter(Boolean))];
      const [teamRes, leagueRes, predictionRes, eventRes] = await Promise.all([
        teamIds.length ? supabase.from("teams").select("id,name").in("id",teamIds) : Promise.resolve({data:[],error:null}),
        leagueIds.length ? supabase.from("leagues").select("id,name").in("id",leagueIds) : Promise.resolve({data:[],error:null}),
        latestRows.length ? supabase.from("predictions").select("match_id,analysis_run_id,market,selection,probability,result,review_reason,review_details,created_at,analysis_runs!inner(model_name)").in("match_id",latestRows.map(m=>m.id)).eq("analysis_runs.model_name","SKORZE AI Season Poisson-DC v3 (adaptive)").order("created_at",{ascending:false}) : Promise.resolve({data:[],error:null}),
        latestRows.length ? supabase.from("match_events").select("match_id,event_type,minute,details").in("match_id",latestRows.map(m=>m.id)).order("minute",{ascending:true}) : Promise.resolve({data:[],error:null})
      ]);
      if (teamRes.error) throw teamRes.error;
      if (leagueRes.error) throw leagueRes.error;
      if (predictionRes.error) throw predictionRes.error;
      if (eventRes.error) throw eventRes.error;
      const eventsByMatch = new Map();
      for (const event of eventRes.data || []) {
        if (!eventsByMatch.has(event.match_id)) eventsByMatch.set(event.match_id, []);
        eventsByMatch.get(event.match_id).push(event);
      }
      const teams = new Map((teamRes.data||[]).map(t=>[t.id,t.name]));
      const leagues = new Map((leagueRes.data||[]).map(l=>[l.id,l.name]));
      const byMatch = new Map();
      for (const p of predictionRes.data || []) {
        if (!byMatch.has(p.match_id)) byMatch.set(p.match_id,new Map());
        const runs = byMatch.get(p.match_id);
        if (!runs.has(p.analysis_run_id)) runs.set(p.analysis_run_id,[]);
        runs.get(p.analysis_run_id).push(p);
      }
      const result = latestRows.map(m => {
        const runs = byMatch.get(m.id);
        const latest = runs ? [...runs.values()][0] : [];
        const oneXTwo = latest.filter(p=>p.market==="1x2");
        const total = latest.filter(p=>p.market==="total_goals");
        const btts = latest.filter(p=>p.market==="btts");
        const firstHalf = latest.filter(p=>p.market==="first_half_goal");
        const summarize = group => {
          if (!group.length || group.some(p=>!p.result)) return null;
          const top = [...group].sort((a,b)=>Number(b.probability)-Number(a.probability))[0];
          const actual = group.find(p=>p.result==="won");
          return actual ? { predicted:top.selection, actual:actual.selection, probability:Number(top.probability), correct:top.selection===actual.selection, reason:top.review_details?.explanation || null } : null;
        };
        return {
          ...m, home:teams.get(m.home_team_id)||"Ev sahibi", away:teams.get(m.away_team_id)||"Deplasman",
          league:leagues.get(m.league_id)||"Lig bilgisi yok",
          resultOneXTwo:summarize(oneXTwo), resultTotal:summarize(total), resultBtts:summarize(btts),
          resultFirstHalf:summarize(firstHalf),
          events:eventsByMatch.get(m.id)||[]
        };
      });
      if (active) setItems(result);
    }
    load().catch(e=>{if(active)setError(e.message||"Maç sonrası verileri alınamadı.");}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[]);

  const settled = items.filter(m=>m.resultOneXTwo);
  const correct = settled.filter(m=>m.resultOneXTwo.correct).length;
  return <div className="post-review">
    <div className="pr-heading"><div><span className="eyebrow">POST-MATCH REVIEW / 04</span><h1>Maç sonrası <em>değerlendirme.</em></h1><p>Gerçek maç sonuçlarını kayıtlı tahminlerle karşılaştır. Sonuçlanmış tahminler otomatik değerlendirilir.</p></div></div>
    {error && <div className="pr-error"><AlertCircle size={16}/>{error}</div>}
    <div className="pr-summary">
      <div><span>Tamamlanan maç</span><b>{loading?"…":items.length}</b></div>
      <div><span>Tahmini doğrulanmış maç</span><b>{loading?"…":settled.length}</b></div>
      <div><span>1X2 en yüksek seçim doğruluğu</span><b>{loading||!settled.length?"—":"%"+(correct/settled.length*100).toFixed(1)}</b></div>
    </div>
    {loading ? <div className="pr-empty">Maç sonuçları yükleniyor...</div> : !items.length ? <div className="pr-empty"><ClipboardCheck size={26}/><b>Henüz tamamlanmış maç bulunamadı</b><p>Veri senkronizasyonu tamamlandığında sonuçlar burada listelenecek.</p></div> :
      <div className="pr-list">{items.map(match=><article className="pr-card" key={match.id}>
        <div className="pr-card-head"><span>{match.league}</span><small>{dateTR(match.kickoff_at)}</small></div>
        <div className="pr-score-row"><b>{match.home}</b><strong>{match.home_score} : {match.away_score}</strong><b>{match.away}</b></div>
        {match.resultOneXTwo ? <div className="pr-evaluation">
          <div className="pr-eval-row"><span>1X2 tahmini</span><b>{pickName("1x2",match.resultOneXTwo.predicted)} · %{match.resultOneXTwo.probability}</b><em className={match.resultOneXTwo.correct?"correct":"wrong"}>{match.resultOneXTwo.correct?<CheckCircle2 size={13}/>:<XCircle size={13}/>} {match.resultOneXTwo.correct?"Doğru":"Yanlış"}</em></div>
          {!match.resultOneXTwo.correct && match.resultOneXTwo.reason && <small>{match.resultOneXTwo.reason}</small>}
          {match.resultTotal && <div className="pr-eval-row"><span>Gol tahmini</span><b>{pickName("total_goals",match.resultTotal.predicted)}</b><em className={match.resultTotal.correct?"correct":"wrong"}>{match.resultTotal.correct?"Doğru":"Yanlış"}</em></div>}
          {match.resultBtts && <div className="pr-eval-row"><span>KG tahmini</span><b>{pickName("btts",match.resultBtts.predicted)}</b><em className={match.resultBtts.correct?"correct":"wrong"}>{match.resultBtts.correct?"Doğru":"Yanlış"}</em></div>}
          {match.resultFirstHalf && <div className="pr-eval-row"><span>İlk yarı gol</span><b>{pickName("first_half_goal",match.resultFirstHalf.predicted)}</b><em className={match.resultFirstHalf.correct?"correct":"wrong"}>{match.resultFirstHalf.correct?"Doğru":"Yanlış"}</em></div>}
        </div> : <div className="pr-no-prediction"><BarChart3 size={14}/> Bu maç için önceden kaydedilmiş tahmin yok.</div>}
        {match.events.length > 0 && <div className="pr-events"><span className="pr-events-title">GOL DAKİKALARI · KAYNAK VERİSİ</span>
          <div className="pr-events-list">{match.events.map((event,index)=><span key={event.match_id+"-"+event.minute+"-"+index}><b>{event.minute}'</b> {event.details?.scorer || "Gol"}</span>)}</div>
          <small>Golü atan takım, kaynakta belirtilmediği için gösterilmez. Bu kayıt canlı bildirim değildir.</small>
        </div>}
      </article>)}</div>
    }
  </div>;
}