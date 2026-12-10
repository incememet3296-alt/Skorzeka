import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function poisson(lambda: number, k: number) {
  let fact = 1; for (let i = 2; i <= k; i++) fact *= i;
  return Math.exp(-lambda) * Math.pow(lambda, k) / fact;
}
function fit(rows: any[], homeId: string, awayId: string, kickoff: string, params: any = {}) {
  const halfLifeDays=Number(params.half_life_days??210), regularization=Number(params.regularization??0.18), shrinkage=Number(params.min_team_sample_shrinkage??8);
  const teamIds = [...new Set(rows.flatMap((m: any) => [m.home_team_id, m.away_team_id]))];
  if (!teamIds.includes(homeId)) teamIds.push(homeId);
  if (!teamIds.includes(awayId)) teamIds.push(awayId);
  const index = new Map(teamIds.map((id, i) => [id, i]));
  const weighted = rows.map((m: any) => {
    const days = Math.max(0, (new Date(kickoff).getTime() - new Date(m.kickoff_at).getTime()) / 86400000);
    return { m, w: Math.pow(0.5, days / halfLifeDays) };
  });
  const sumW = weighted.reduce((s: number, x: any) => s + x.w, 0);
  const mean = (key: "home_score" | "away_score") => sumW ? weighted.reduce((s: number, x: any) => s + Number(x.m[key]) * x.w, 0) / sumW : (key === "home_score" ? 1.45 : 1.15);
  const lh = Math.max(0.2, mean("home_score")), la = Math.max(0.2, mean("away_score"));
  const attack = Array(teamIds.length).fill(0), defence = Array(teamIds.length).fill(0), count = Array(teamIds.length).fill(0);
  if (sumW > 0) {
    for (let epoch = 0; epoch < 180; epoch++) {
      const ga = Array(teamIds.length).fill(0), gd = Array(teamIds.length).fill(0);
      for (const item of weighted) {
        const hi = index.get(item.m.home_team_id), ai = index.get(item.m.away_team_id);
        if (hi === undefined || ai === undefined) continue;
        const h = clamp(Math.exp(Math.log(lh) + attack[hi] - defence[ai]), 0.08, 6);
        const a = clamp(Math.exp(Math.log(la) + attack[ai] - defence[hi]), 0.08, 6);
        const eh = item.w * (h - Number(item.m.home_score)), ea = item.w * (a - Number(item.m.away_score));
        ga[hi] += eh; gd[ai] -= eh; ga[ai] += ea; gd[hi] -= ea;
      }
      for (let t = 0; t < teamIds.length; t++) {
        attack[t] -= 0.12 * (ga[t] / sumW + regularization * attack[t]);
        defence[t] -= 0.12 * (gd[t] / sumW + regularization * defence[t]);
      }
      const ma = attack.reduce((a: number,b: number)=>a+b,0)/Math.max(1,attack.length);
      const md = defence.reduce((a: number,b: number)=>a+b,0)/Math.max(1,defence.length);
      for (let t=0;t<teamIds.length;t++){attack[t]-=ma;defence[t]-=md;}
    }
    for (const item of weighted) {
      const hi=index.get(item.m.home_team_id),ai=index.get(item.m.away_team_id);
      if(hi!==undefined)count[hi]+=item.w;
      if(ai!==undefined)count[ai]+=item.w;
    }
  }
  const hi=index.get(homeId)!,ai=index.get(awayId)!;
  const rh=count[hi]/(count[hi]+shrinkage),ra=count[ai]/(count[ai]+shrinkage),rel=Math.sqrt(rh*ra);
  const home=clamp(lh*Math.exp(rel*(attack[hi]-defence[ai])),0.15,4.5);
  const away=clamp(la*Math.exp(rel*(attack[ai]-defence[hi])),0.15,4.5);
  return {home,away,leagueHome:lh,leagueAway:la,history:rows.length};
}
function currentSeasonForm(rows: any[], teamId: string, kickoff: string, leagueHome: number, leagueAway: number, params: any = {}) {
  const formHalfLifeMatches=Number(params.season_form_half_life_matches??3), maxSeasonBlend=Number(params.max_season_blend??0.75);
  const date = new Date(kickoff);
  const seasonYear = date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  const seasonStart = Date.UTC(seasonYear, 6, 1);
  const recent = rows.filter((m: any) => (m.home_team_id === teamId || m.away_team_id === teamId) && new Date(m.kickoff_at).getTime() >= seasonStart)
    .sort((x: any, y: any) => new Date(y.kickoff_at).getTime() - new Date(x.kickoff_at).getTime()).slice(0, 10);
  let gf=0,ga=0,ef=0,ea=0,ws=0;
  recent.forEach((m: any,i:number)=>{
    const isHome=m.home_team_id===teamId,w=Math.pow(0.5,i/formHalfLifeMatches);
    gf+=Number(isHome?m.home_score:m.away_score)*w;
    ga+=Number(isHome?m.away_score:m.home_score)*w;
    ef+=(isHome?leagueHome:leagueAway)*w;
    ea+=(isHome?leagueAway:leagueHome)*w;
    ws+=w;
  });
  const n=recent.length;
  return {attack:ef?clamp(gf/ef,0.65,1.45):1,defence:ea?clamp(ga/ea,0.65,1.45):1,weight:Math.min(maxSeasonBlend,n/(n+4)),matches:n};
}
function forecast(h: number, a: number) {
  const max=12, matrix:number[][]=[]; let total=0,home=0,draw=0,away=0,over=0,btts=0;
  const scoreP=(x:number,y:number)=>{
    let p=poisson(h,x)*poisson(a,y),rho=-0.06;
    if(x===0&&y===0)p*=1-h*a*rho;
    else if(x===0&&y===1)p*=1+h*rho;
    else if(x===1&&y===0)p*=1+a*rho;
    else if(x===1&&y===1)p*=1-rho;
    return Math.max(0,p);
  };
  for(let x=0;x<=max;x++){matrix[x]=[];for(let y=0;y<=max;y++){matrix[x][y]=scoreP(x,y);total+=matrix[x][y];}}
  for(let x=0;x<=max;x++)for(let y=0;y<=max;y++){const p=matrix[x][y]/total;if(x>y)home+=p;else if(x===y)draw+=p;else away+=p;if(x+y>=3)over+=p;if(x>0&&y>0)btts+=p;}
  return {home,draw,away,over,under:1-over,btts,noBtts:1-btts};
}
function score(p:number[], actual:number) {
  const brier=p.reduce((s,x,i)=>s+Math.pow(x-(i===actual?1:0),2),0);
  return {brier,logloss:-Math.log(Math.max(0.000001,p[actual])),correct:p.indexOf(Math.max(...p))===actual};
}
function summarize(rows:any[]) {
  if(!rows.length)return null;
  return {samples:rows.length,accuracy:Number((rows.filter(x=>x.correct).length/rows.length*100).toFixed(2)),brier:Number((rows.reduce((s,x)=>s+x.brier,0)/rows.length).toFixed(5)),log_loss:Number((rows.reduce((s,x)=>s+x.logloss,0)/rows.length).toFixed(5))};
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  if(req.method!=="POST")return json({error:"Yalnızca POST kabul edilir."},405);
  const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!url||!service)return json({error:"Sunucu yapılandırması eksik."},500);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const secret=req.headers.get("x-cron-secret")||"";
  const verified=secret?await db.rpc("skorzeka_verify_cron_secret",{p_secret:secret}):{data:false,error:null};
  let authorized=verified.data===true;
  if(!authorized){
    const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
    if(!token)return json({error:"Oturum açmanız gerekiyor."},401);
    const auth=createClient(url,anon,{auth:{persistSession:false},global:{headers:{Authorization:"Bearer "+token}}});
    const {data,error}=await auth.auth.getUser(token);
    if(error||!data.user||data.user.app_metadata?.role!=="admin")return json({error:"Yalnızca yönetici çalıştırabilir."},403);
  }
  let body:any={};try{body=await req.json();}catch{}
  const now=new Date(),to=body.to?new Date(body.to):now,from=body.from?new Date(body.from):new Date(to.getTime()-120*86400000);
  const params={half_life_days:clamp(Number(body.half_life_days)||210,90,365),regularization:clamp(Number(body.regularization)||0.18,0.05,0.5),min_team_sample_shrinkage:clamp(Number(body.min_team_sample_shrinkage)||8,3,20),season_form_half_life_matches:clamp(Number(body.season_form_half_life_matches)||3,1,8),max_season_blend:clamp(Number(body.max_season_blend)||0.75,0.35,0.85)};
  const windowSize=Math.max(60,Math.min(250,Number(body.window_size)||200));
  const batchSize=Math.max(1,Math.min(100,Number(body.batch_size)||60));
  const requestedOffset=body.offset===undefined||body.offset===null?null:Math.max(0,Number(body.offset)||0);
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>=to)return json({error:"Geçersiz tarih aralığı."},400);
  const historyFrom=new Date(from.getTime()-1095*86400000).toISOString();
  const all:any[]=[];
  for(let offset=0;offset<20000;offset+=1000){
    const {data,error}=await db.from("matches").select("id,league_id,home_team_id,away_team_id,kickoff_at,home_score,away_score,status")
      .eq("status","finished").not("home_score","is",null).not("away_score","is",null)
      .gte("kickoff_at",historyFrom).lt("kickoff_at",to.toISOString()).order("kickoff_at",{ascending:true}).range(offset,offset+999);
    if(error)return json({error:"Geçmiş maçlar alınamadı: "+error.message},500);
    all.push(...(data||[]));if(!data||data.length<1000)break;
  }
  const evaluationWindow=all.filter(m=>new Date(m.kickoff_at)>=from&&new Date(m.kickoff_at)<to).slice(-windowSize);
  if(evaluationWindow.length<60)return json({error:"Güvenilir kronolojik test için en az 60 maç gerekli.",available_matches:evaluationWindow.length},422);
  const {data: halftimeRowsRaw,error: halftimeRowsError}=await db.from("match_statistics").select("match_id,team_id,stats").limit(5000);
  if(halftimeRowsError)return json({error:"Devre skorları alınamadı: "+halftimeRowsError.message},500);
  const halftimeByMatch=new Map<string,any[]>();
  for(const row of halftimeRowsRaw||[]){
    if(row.stats?.halftime_goals===null||row.stats?.halftime_goals===undefined)continue;
    if(!halftimeByMatch.has(row.match_id))halftimeByMatch.set(row.match_id,[]);
    halftimeByMatch.get(row.match_id)!.push(row);
  }
  const holdoutStart=Math.floor(evaluationWindow.length*0.7);
  const offset=requestedOffset===null?holdoutStart:requestedOffset;
  const targets=evaluationWindow.slice(offset,offset+batchSize);
  if(!targets.length)return json({error:"Bu test aralığında istenen parti için maç yok.",evaluation_window_matches:evaluationWindow.length,offset},422);
  const v5={one:[],total:[],btts:[],firstHalf:[]},baseline={one:[],total:[],btts:[],firstHalf:[]};
  for(let i=0;i<targets.length;i++){
    const m=targets[i];
    const history=all.filter(x=>x.league_id===m.league_id&&new Date(x.kickoff_at)<new Date(m.kickoff_at)&&new Date(x.kickoff_at)>=new Date(new Date(m.kickoff_at).getTime()-1095*86400000)).slice(-1200);
    const strength=fit(history,m.home_team_id,m.away_team_id,m.kickoff_at,params);
    const hf=currentSeasonForm(history,m.home_team_id,m.kickoff_at,strength.leagueHome,strength.leagueAway,params);
    const af=currentSeasonForm(history,m.away_team_id,m.kickoff_at,strength.leagueHome,strength.leagueAway,params);
    const homeFactor=clamp(hf.attack*af.defence,0.65,1.45);
    const awayFactor=clamp(af.attack*hf.defence,0.65,1.45);
    const adjustedHome=clamp(strength.home*Math.exp(hf.weight*Math.log(homeFactor)),0.15,4.5);
    const adjustedAway=clamp(strength.away*Math.exp(af.weight*Math.log(awayFactor)),0.15,4.5);
    const model=forecast(adjustedHome,adjustedAway);
    const base=forecast(strength.leagueHome,strength.leagueAway);
    const actualOne=m.home_score>m.away_score?0:m.home_score===m.away_score?1:2;
    const actualTotal=Number(m.home_score)+Number(m.away_score)>=3?0:1;
    const actualBtts=m.home_score>0&&m.away_score>0?0:1;
    let halftimeTotal:number|null=null;
    const targetHtRows=halftimeByMatch.get(m.id)||[];
    const targetHomeHt=targetHtRows.find((row:any)=>row.team_id===m.home_team_id)?.stats?.halftime_goals;
    const targetAwayHt=targetHtRows.find((row:any)=>row.team_id===m.away_team_id)?.stats?.halftime_goals;
    if(targetHomeHt!==null&&targetHomeHt!==undefined&&targetAwayHt!==null&&targetAwayHt!==undefined&&Number.isFinite(Number(targetHomeHt))&&Number.isFinite(Number(targetAwayHt))){
      halftimeTotal=Number(targetHomeHt)+Number(targetAwayHt);
    } else if(Number(m.home_score)+Number(m.away_score)===0){
      halftimeTotal=0;
    }
    let halftimeWeighted=0,halftimeWeightSum=0,halftimeSamples=0;
    for(const hist of history){
      const rows=halftimeByMatch.get(hist.id)||[];
      const hHt=rows.find((row:any)=>row.team_id===hist.home_team_id)?.stats?.halftime_goals;
      const aHt=rows.find((row:any)=>row.team_id===hist.away_team_id)?.stats?.halftime_goals;
      const fullTotal=Number(hist.home_score)+Number(hist.away_score);
      if(hHt===null||hHt===undefined||aHt===null||aHt===undefined||fullTotal<=0)continue;
      const days=Math.max(0,(new Date(m.kickoff_at).getTime()-new Date(hist.kickoff_at).getTime())/86400000);
      const weight=Math.pow(0.5,days/210);
      halftimeWeighted+=((Number(hHt)+Number(aHt))/fullTotal)*weight;
      halftimeWeightSum+=weight;
      halftimeSamples++;
    }
    const empiricalShare=halftimeWeightSum?halftimeWeighted/halftimeWeightSum:0.45;
    const halftimeReliability=halftimeSamples/(halftimeSamples+12);
    const firstHalfShare=clamp(0.45*(1-halftimeReliability)+empiricalShare*halftimeReliability,0.30,0.60);
    const firstHalfProbability=clamp(1-Math.exp(-firstHalfShare*(adjustedHome+adjustedAway)),0.001,0.999);
    const baselineFirstHalfProbability=clamp(1-Math.exp(-0.45*(strength.leagueHome+strength.leagueAway)),0.001,0.999);
    const globalIndex=offset+i;
    if(globalIndex>=holdoutStart){
      v5.one.push(score([model.home,model.draw,model.away],actualOne));
      v5.total.push(score([model.over,model.under],actualTotal));
      v5.btts.push(score([model.btts,model.noBtts],actualBtts));
      baseline.one.push(score([base.home,base.draw,base.away],actualOne));
      baseline.total.push(score([base.over,base.under],actualTotal));
      baseline.btts.push(score([base.btts,base.noBtts],actualBtts));
      if(halftimeTotal!==null){
        const actualFirstHalf=halftimeTotal>0?0:1;
        v5.firstHalf.push(score([firstHalfProbability,1-firstHalfProbability],actualFirstHalf));
        baseline.firstHalf.push(score([baselineFirstHalfProbability,1-baselineFirstHalfProbability],actualFirstHalf));
      }
    }
  }
  const result={
    model:"SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic",
    evaluation:"Strict chronological holdout; each fixture only uses same-league results before its kickoff, max 3 years.",
    period:{from:from.toISOString(),to:to.toISOString()},
    total_matches:evaluationWindow.length,training_period_matches:holdoutStart,holdout_matches:Math.max(0,evaluationWindow.length-holdoutStart),batch_offset:offset,batch_size:targets.length,
    half_life_days:params.half_life_days,regularization:params.regularization,minimum_team_sample_shrinkage:params.min_team_sample_shrinkage,parameters:params,
    v7:{one_x_two:summarize(v5.one),over_under_2_5:summarize(v5.total),both_teams_to_score:summarize(v5.btts),first_half_over_0_5:summarize(v5.firstHalf)},
    league_baseline:{one_x_two:summarize(baseline.one),over_under_2_5:summarize(baseline.total),both_teams_to_score:summarize(baseline.btts),first_half_over_0_5:summarize(baseline.firstHalf)},
    first_half_validation:{available_samples:v5.firstHalf.length,minimum_samples_for_calibration:100,scoring_source:"Verified halftime statistics; final 0-0 scores are deterministically treated as no first-half goal. Matches without halftime evidence are excluded."},
    comparison:{
      one_x_two_brier_delta:Number((summarize(v5.one)!.brier-summarize(baseline.one)!.brier).toFixed(5)),
      total_goals_brier_delta:Number((summarize(v5.total)!.brier-summarize(baseline.total)!.brier).toFixed(5)),
      btts_brier_delta:Number((summarize(v5.btts)!.brier-summarize(baseline.btts)!.brier).toFixed(5)),
      first_half_over_0_5_brier_delta:summarize(v5.firstHalf)&&summarize(baseline.firstHalf)?Number((summarize(v5.firstHalf)!.brier-summarize(baseline.firstHalf)!.brier).toFixed(5)):null
    },
    warning:"İlk yarı testi yalnızca doğrulanmış devre skoru bulunan maçları kapsar; örneklem 100 maçın altındaysa kalibrasyon için yeterli sayılmaz. Bu test bahis oranı, doğrulanmış xG, kadro/ilk 11 ve sakatlık bilgisi içermez. Daha düşük Brier daha iyidir; kesin doğruluk veya kârlılık garantisi değildir."
  };
  const {error:logError}=await db.from("data_sync_runs").insert({source:"v7_model_backtest_batch",status:"success",events_seen:targets.length,events_inserted:0,events_updated:0,details:result});
  if(logError)return json({error:"Test tamamlandı fakat rapor kaydedilemedi: "+logError.message,result},500);
  return json(result);
});
