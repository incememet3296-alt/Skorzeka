import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertCircle, CalendarDays, RefreshCw, Target, Trophy } from "lucide-react";
import { supabase } from "../lib/supabase";

const weekRange = () => {
  const start = new Date(); start.setHours(0,0,0,0);
  start.setDate(start.getDate() - ((start.getDay()+6)%7));
  const end = new Date(start); end.setDate(end.getDate()+7);
  return {start,end};
};
const pct = v => v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toFixed(1)+"%";
const dateLabel = v => new Date(v).toLocaleString("tr-TR",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});

export default function HomeWinOver25() {
  const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
  const [busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const load=useCallback(async()=>{
    setError("");
    const {start,end}=weekRange(),now=new Date();
    const {data:matches,error:matchError}=await supabase.from("matches")
      .select("id,league_id,home_team_id,away_team_id,kickoff_at,status")
      .eq("status","scheduled").gt("kickoff_at",now.toISOString())
      .gte("kickoff_at",start.toISOString()).lt("kickoff_at",end.toISOString())
      .order("kickoff_at",{ascending:true}).limit(300);
    if(matchError) throw matchError;
    if(!matches?.length){setRows([]);return;}
    const teamIds=[...new Set(matches.flatMap(m=>[m.home_team_id,m.away_team_id]).filter(Boolean))];
    const leagueIds=[...new Set(matches.map(m=>m.league_id).filter(Boolean))];
    const ids=matches.map(m=>m.id);
    const [tr,lr,ar]=await Promise.all([
      supabase.from("teams").select("id,name").in("id",teamIds),
      supabase.from("leagues").select("id,name,country").in("id",leagueIds),
      supabase.from("analysis_runs").select("id,match_id,model_name,probabilities,metrics,created_at")
        .in("match_id",ids).order("created_at",{ascending:false})
    ]);
    if(tr.error)throw tr.error;if(lr.error)throw lr.error;if(ar.error)throw ar.error;
    const teams=new Map((tr.data||[]).map(x=>[x.id,x])),leagues=new Map((lr.data||[]).map(x=>[x.id,x]));
    const latest=new Map();for(const run of ar.data||[])if(!latest.has(run.match_id))latest.set(run.match_id,run);
    setRows(matches.map(m=>({...m,home:teams.get(m.home_team_id),away:teams.get(m.away_team_id),league:leagues.get(m.league_id),report:latest.get(m.id)||null})));
  },[]);
  useEffect(()=>{let alive=true;setLoading(true);load().catch(e=>{if(alive)setError(e.message||"Maçlar yüklenemedi.");}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[load]);
  const analyze=async id=>{
    setBusy(id);setError("");setNotice("");
    try{
      const {data,error:invokeError}=await supabase.functions.invoke("skorzeka-analyze",{body:{match_id:id}});
      if(invokeError){let msg=invokeError.message||"Analiz tamamlanamadı.";try{const d=await invokeError.context.json();msg=d.error||d.message||msg;}catch{}throw new Error(msg);}
      if(data?.error)throw new Error(data.error);
      setNotice("Analiz tamamlandı. Ortak olasılık skor matrisi üzerinden hesaplandı.");await load();
    }catch(e){setError(e.message||"Analiz tamamlanamadı.");}finally{setBusy("");}
  };
  const ranked=useMemo(()=>rows.map(row=>{
    const metric=row.report?.metrics?.home_win_over_2_5;
    const value=metric?.probability_percent;
    return {...row,joint:value==null?null:Number(value),jointMeta:metric||null};
  }).sort((a,b)=>(b.joint??-1)-(a.joint??-1)),[rows]);
  const refresh=async()=>{setRefreshing(true);try{await load();}catch(e){setError(e.message||"Liste yenilenemedi.");}finally{setRefreshing(false);}};
  return <div className="match-center">
    <div className="mc-heading"><div><div className="mc-eyebrow">COMBINED MARKET INTELLIGENCE</div>
      <h1>1 + 2.5 ÜST <em>maçları.</em></h1>
      <p>Bu haftanın henüz başlamamış maçları, iki seçeneğin birlikte gerçekleşme olasılığına göre sıralanır.</p></div>
      <div className="mc-actions"><button className="mc-secondary" onClick={refresh} disabled={refreshing||loading}><RefreshCw size={15}/> Yenile</button></div>
    </div>
    <div className="mc-notice"><Activity size={16}/><span>Ortak olasılık, ev sahibinin kazandığı ve toplam golün en az 3 olduğu skor hücrelerinin toplamıdır. İki ayrı yüzde çarpılmaz.</span></div>
    {notice&&<div className="mc-notice success">{notice}</div>}{error&&<div className="mc-notice error"><AlertCircle size={16}/><span>{error}</span></div>}
    {loading?<div className="mc-empty"><RefreshCw className="mc-spin" size={24}/><b>Haftalık maçlar yükleniyor...</b></div>:
    !ranked.length?<div className="mc-empty"><CalendarDays size={28}/><b>Bu hafta için oynanmamış maç bulunamadı.</b><p>Fikstür kaynağı güncellendiğinde maçlar burada listelenir.</p></div>:
    <div className="mc-list">{ranked.map(m=><article className="mc-match" key={m.id}>
      <div className="mc-match-top"><span className="mc-league"><Trophy size={13}/>{m.league?.name||"Lig bilgisi yok"}{m.league?.country?" · "+m.league.country:""}</span><span className="mc-status">{dateLabel(m.kickoff_at)}</span></div>
      <div className="mc-match-main"><div className="mc-team"><span className="mc-team-logo">{(m.home?.name||"?").slice(0,1)}</span><b>{m.home?.name||"Ev sahibi"}</b></div>
        <div className="mc-score"><strong className="mc-vs">VS</strong><small>MAÇ ÖNCESİ</small></div>
        <div className="mc-team away"><span className="mc-team-logo">{(m.away?.name||"?").slice(0,1)}</span><b>{m.away?.name||"Deplasman"}</b></div></div>
      <div className="mc-analysis-markets"><div><span>Maç sonucu 1</span><b>{pct(m.report?.probabilities?.home_win)}</b></div>
        <div><span>2.5 gol üst</span><b>{pct(m.report?.probabilities?.over_2_5)}</b></div>
        <div className="mc-combo-prob"><span>1 + 2.5 ÜST birlikte</span><b>{m.joint==null?"Ortak hesap yok":pct(m.joint)}</b></div></div>
      {m.report?.created_at&&<small className="mc-analysis-date">Son analiz: {dateLabel(m.report.created_at)} · {m.report.model_name||"SKORZE AI"}</small>}
      <div className="mc-match-bottom"><small>{m.joint==null?"Ortak olasılık için yeni model analizi gerekli.":"Ortak olasılık hesaplandı."}</small>
        <div className="mc-match-actions"><button className="mc-analyze" onClick={()=>analyze(m.id)} disabled={busy===m.id}>{busy===m.id?"Analiz ediliyor...":<><Target size={14}/>{m.report?"Yeniden analiz et":"Detaylı analiz et"}</>}</button></div></div>
    </article>)}</div>}
    <div className="mc-source-note"><Activity size={15}/><span>Yalnızca bu haftanın henüz başlamamış maçları listelenir. Analiz veya veri eksikse ortak yüzde gösterilmez. Sıralama hesaplanan ortak olasılığa göredir; garanti değildir.</span></div>
  </div>;
}
