import { useEffect, useState } from "react";
import { AlertCircle, BarChart3, CheckCircle2, ClipboardCheck, Clock3, XCircle } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./post-match-review.css";

const dateTR = value => value ? new Date(value).toLocaleDateString("tr-TR", { day:"2-digit", month:"short", year:"numeric" }) : "—";
const pickName = (market, selection) => {
  if (market === "1x2") return ({ home:"Ev sahibi", draw:"Beraberlik", away:"Deplasman" }[selection] || selection);
  if (market === "total_goals") return selection === "over_2_5" ? "2,5 üst" : "2,5 alt";
  if (market === "btts") return selection === "yes" ? "Karşılıklı gol var" : "Karşılıklı gol yok";
  if (market === "first_half_goal") return selection === "goal" ? "İlk yarıda gol var" : "İlk yarıda gol yok";
  return selection || "—";
};

function summarize(group) {
  if (!group?.length) return null;
  const top = [...group].sort((a,b) => Number(b.probability) - Number(a.probability))[0];
  const actual = group.find(p => p.result === "won");
  if (!actual) return {
    predicted: top.selection,
    probability: Number(top.probability),
    status: "pending",
    reason: group.some(p => p.review_reason === "first_half_goal_miss") ? null : null
  };
  return {
    predicted: top.selection,
    actual: actual.selection,
    probability: Number(top.probability),
    status: top.selection === actual.selection ? "correct" : "wrong",
    reason: group.find(p => p.selection === top.selection)?.review_details?.explanation || null
  };
}

function EvaluationRow({ label, market, value }) {
  if (!value) return null;
  const pending = value.status === "pending";
  return <div className="pr-eval-row">
    <span>{label}</span>
    <b>{pickName(market,value.predicted)} · %{Number.isFinite(value.probability) ? value.probability.toFixed(1) : "—"}</b>
    {pending
      ? <em className="pending"><Clock3 size={13}/> Değerlendirme bekliyor</em>
      : <em className={value.status === "correct" ? "correct" : "wrong"}>
          {value.status === "correct" ? <CheckCircle2 size={13}/> : <XCircle size={13}/>}
          {value.status === "correct" ? "DOĞRU" : "YANLIŞ"}
        </em>}
  </div>;
}

export default function PostMatchReview() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: matches, error: matchError } = await supabase.from("matches")
        .select("id,home_team_id,away_team_id,kickoff_at,home_score,away_score,league_id,status")
        .eq("status","finished").not("home_score","is",null).not("away_score","is",null)
        .order("kickoff_at",{ascending:false}).limit(150);
      if (matchError) throw matchError;
      const latestRows = matches || [];
      if (!latestRows.length) { if (active) setItems([]); return; }

      const matchIds = latestRows.map(m=>m.id);
      const teamIds = [...new Set(latestRows.flatMap(m=>[m.home_team_id,m.away_team_id]).filter(Boolean))];
      const leagueIds = [...new Set(latestRows.map(m=>m.league_id).filter(Boolean))];
      const [teamRes, leagueRes, eventRes] = await Promise.all([
        teamIds.length ? supabase.from("teams").select("id,name").in("id",teamIds) : Promise.resolve({data:[],error:null}),
        leagueIds.length ? supabase.from("leagues").select("id,name").in("id",leagueIds) : Promise.resolve({data:[],error:null}),
        supabase.from("match_events").select("match_id,event_type,minute,details")
          .in("match_id",matchIds).order("minute",{ascending:true})
      ]);
      if (teamRes.error) throw teamRes.error;
      if (leagueRes.error) throw leagueRes.error;

      const runRows = [];
      for (let offset=0; offset<10000; offset+=1000) {
        const page = await supabase.from("analysis_runs").select("id,match_id,model_name,created_at,status")
          .in("match_id",matchIds).order("created_at",{ascending:false}).range(offset,offset+999);
        if (page.error) throw page.error;
        runRows.push(...(page.data||[]));
        if (!page.data || page.data.length<1000) break;
      }
      if (eventRes.error) throw eventRes.error;

      const latestRunByMatch = new Map();
      for (const run of runRows) {
        if (!latestRunByMatch.has(run.match_id)) latestRunByMatch.set(run.match_id,run);
      }
      const runIds = [...new Set([...latestRunByMatch.values()].map(r=>r.id))];
      const predictionRows = [];
      for (let offset=0; runIds.length && offset<10000; offset+=1000) {
        const page = await supabase.from("predictions")
          .select("match_id,analysis_run_id,market,selection,probability,result,review_reason,review_details,created_at")
          .in("analysis_run_id",runIds).order("created_at",{ascending:false}).range(offset,offset+999);
        if (page.error) throw page.error;
        predictionRows.push(...(page.data||[]));
        if (!page.data || page.data.length<1000) break;
      }

      const teams = new Map((teamRes.data||[]).map(t=>[t.id,t.name]));
      const leagues = new Map((leagueRes.data||[]).map(l=>[l.id,l.name]));
      const eventsByMatch = new Map();
      for (const event of eventRes.data || []) {
        if (!eventsByMatch.has(event.match_id)) eventsByMatch.set(event.match_id,[]);
        eventsByMatch.get(event.match_id).push(event);
      }
      const predictionsByRun = new Map();
      for (const prediction of predictionRows) {
        if (!predictionsByRun.has(prediction.analysis_run_id)) predictionsByRun.set(prediction.analysis_run_id,[]);
        predictionsByRun.get(prediction.analysis_run_id).push(prediction);
      }

      const result = latestRows.map(match => {
        const run = latestRunByMatch.get(match.id) || null;
        const predictions = run ? (predictionsByRun.get(run.id)||[]) : [];
        const byMarket = market => predictions.filter(p=>p.market===market);
        return {
          ...match,
          home:teams.get(match.home_team_id)||"Ev sahibi",
          away:teams.get(match.away_team_id)||"Deplasman",
          league:leagues.get(match.league_id)||"Lig bilgisi yok",
          modelName:run?.model_name||null,
          analyzedAt:run?.created_at||null,
          resultOneXTwo:summarize(byMarket("1x2")),
          resultTotal:summarize(byMarket("total_goals")),
          resultBtts:summarize(byMarket("btts")),
          resultFirstHalf:summarize(byMarket("first_half_goal")),
          events:eventsByMatch.get(match.id)||[]
        };
      });
      if (active) setItems(result);
    }
    load().catch(e=>{if(active)setError(e.message||"Maç sonrası verileri alınamadı.");}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[]);

  const evaluated = items.filter(m=>m.resultOneXTwo && m.resultOneXTwo.status!=="pending");
  const correct = evaluated.filter(m=>m.resultOneXTwo.status==="correct").length;
  const analyzed = items.filter(m=>m.modelName).length;
  return <div className="post-review">
    <div className="pr-heading"><div><span className="eyebrow">POST-MATCH REVIEW / 04</span><h1>Maç sonrası <em>değerlendirme.</em></h1><p>Her biten maçın en son kayıtlı analizini gerçek skorla karşılaştır. Doğru, yanlış ve henüz değerlendirilemeyen tahminler ayrı gösterilir.</p></div></div>
    {error && <div className="pr-error"><AlertCircle size={16}/>{error}</div>}
    <div className="pr-summary">
      <div><span>Sonuçlanan maç</span><b>{loading?"…":items.length}</b></div>
      <div><span>Analizi bulunan maç</span><b>{loading?"…":analyzed}</b></div>
      <div><span>1X2 doğruluğu (değerlendirilen)</span><b>{loading||!evaluated.length?"—":"%"+(correct/evaluated.length*100).toFixed(1)}</b></div>
    </div>
    {loading ? <div className="pr-empty">Maç sonuçları yükleniyor...</div> : !items.length ? <div className="pr-empty"><ClipboardCheck size={26}/><b>Henüz tamamlanmış maç bulunamadı</b><p>Sonuç senkronizasyonu tamamlandığında maçlar burada listelenecek.</p></div> :
      <div className="pr-list">{items.map(match=><article className="pr-card" key={match.id}>
        <div className="pr-card-head"><span>{match.league}</span><small>{dateTR(match.kickoff_at)}</small></div>
        <div className="pr-score-row"><b>{match.home}</b><strong>{match.home_score} : {match.away_score}</strong><b>{match.away}</b></div>
        {match.modelName ? <>
          <div className="pr-model-line"><BarChart3 size={13}/><span>{match.modelName}</span><small>Analiz: {dateTR(match.analyzedAt)}</small></div>
          {match.resultOneXTwo || match.resultTotal || match.resultBtts || match.resultFirstHalf ? <div className="pr-evaluation">
            <EvaluationRow label="1X2 tahmini" market="1x2" value={match.resultOneXTwo}/>
            <EvaluationRow label="Gol tahmini" market="total_goals" value={match.resultTotal}/>
            <EvaluationRow label="KG tahmini" market="btts" value={match.resultBtts}/>
            <EvaluationRow label="İlk yarı gol" market="first_half_goal" value={match.resultFirstHalf}/>
          </div> : <div className="pr-no-prediction"><BarChart3 size={14}/> Analiz kaydı var ancak tahmin detayları bulunamadı.</div>}
        </> : <div className="pr-no-prediction"><BarChart3 size={14}/> Bu maç için önceden kaydedilmiş analiz bulunamadı.</div>}
        {match.events.length > 0 && <div className="pr-events"><span className="pr-events-title">GOL DAKİKALARI · KAYNAK VERİSİ</span>
          <div className="pr-events-list">{match.events.map((event,index)=><span key={event.match_id+"-"+event.minute+"-"+index}><b>{event.minute}'</b> {event.details?.scorer || "Gol"}</span>)}</div>
          <small>Golü atan takım, kaynakta belirtilmediği için gösterilmez. Bu kayıt canlı bildirim değildir.</small>
        </div>}
      </article>)}</div>
    }
  </div>;
}
