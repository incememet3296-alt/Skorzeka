import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const avg = (values: number[]) => values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0;
function poisson(lambda: number, k: number) {
  let fact = 1;
  for (let i=2;i<=k;i++) fact*=i;
  return Math.exp(-lambda)*Math.pow(lambda,k)/fact;
}
function weighted(rows: any[], teamId: string) {
  let gf=0,ga=0,weightSum=0;
  rows.forEach((m,i)=>{
    const w=Math.pow(0.88,i), home=m.home_team_id===teamId;
    gf+=Number(home?m.home_score:m.away_score)*w;
    ga+=Number(home?m.away_score:m.home_score)*w;
    weightSum+=w;
  });
  return {gf:gf/Math.max(weightSum,0.0001),ga:ga/Math.max(weightSum,0.0001),n:rows.length};
}
function forecast(match:any, homeHistory:any[], awayHistory:any[], leagueHistory:any[], modelWeight=0.7, minHistory=0) {
  if(homeHistory.length<minHistory||awayHistory.length<minHistory) return null;
  const baseline=leagueHistory.slice(-250).reverse();
  const leagueHome=baseline.length?avg(baseline.map(m=>Number(m.home_score))):1.45;
  const leagueAway=baseline.length?avg(baseline.map(m=>Number(m.away_score))):1.15;
  const hVenue=homeHistory.filter(m=>m.home_team_id===match.home_team_id).slice(-12).reverse();
  const aVenue=awayHistory.filter(m=>m.away_team_id===match.away_team_id).slice(-12).reverse();
  const hRows=(hVenue.length>=3?hVenue:homeHistory.slice(-12).reverse());
  const aRows=(aVenue.length>=3?aVenue:awayHistory.slice(-12).reverse());
  const hRaw=homeHistory.length?weighted(hRows,match.home_team_id):{gf:leagueHome,ga:leagueAway,n:0};
  const aRaw=awayHistory.length?weighted(aRows,match.away_team_id):{gf:leagueAway,ga:leagueHome,n:0};
  const hGF=hRaw.gf,hGA=hRaw.ga,aGF=aRaw.gf,aGA=aRaw.ga;
  const lambdaHome=Math.max(0.15,Math.min(4.5,leagueHome*(hGF/Math.max(leagueHome,0.25))*(aGA/Math.max(leagueHome,0.25))));
  const lambdaAway=Math.max(0.15,Math.min(4.5,leagueAway*(aGF/Math.max(leagueAway,0.25))*(hGA/Math.max(leagueAway,0.25))));
  const maxGoals=12, matrix:number[][]=[];
  let total=0,home=0,draw=0,away=0,over=0,btts=0;
  const teamModelWeight=Math.max(0,Math.min(1,modelWeight));
  const dcProbability=(homeLambda:number,awayLambda:number,hg:number,ag:number)=>{
    let p=poisson(homeLambda,hg)*poisson(awayLambda,ag);
    const rho=-0.06;
    if(hg===0&&ag===0)p*=1-homeLambda*awayLambda*rho;
    else if(hg===0&&ag===1)p*=1+homeLambda*rho;
    else if(hg===1&&ag===0)p*=1+awayLambda*rho;
    else if(hg===1&&ag===1)p*=1-rho;
    return Math.max(0,p);
  };
  for(let hg=0;hg<=maxGoals;hg++){
    matrix[hg]=[];
    for(let ag=0;ag<=maxGoals;ag++){
      const teamP=dcProbability(lambdaHome,lambdaAway,hg,ag);
      const leagueP=dcProbability(leagueHome,leagueAway,hg,ag);
      matrix[hg][ag]=teamModelWeight*teamP+(1-teamModelWeight)*leagueP;
      total+=matrix[hg][ag];
    }
  }
  for(let hg=0;hg<=maxGoals;hg++)for(let ag=0;ag<=maxGoals;ag++){
    const p=matrix[hg][ag]/total;
    if(hg>ag)home+=p;else if(hg===ag)draw+=p;else away+=p;
    if(hg+ag>=3)over+=p;
    if(hg>0&&ag>0)btts+=p;
  }
  let baseTotal=0,baseHome=0,baseDraw=0,baseAway=0,baseOver=0,baseBtts=0;
  const baseMatrix:number[][]=[];
  for(let hg=0;hg<=maxGoals;hg++){
    baseMatrix[hg]=[];
    for(let ag=0;ag<=maxGoals;ag++){
      baseMatrix[hg][ag]=dcProbability(leagueHome,leagueAway,hg,ag);
      baseTotal+=baseMatrix[hg][ag];
    }
  }
  for(let hg=0;hg<=maxGoals;hg++)for(let ag=0;ag<=maxGoals;ag++){
    const p=baseMatrix[hg][ag]/baseTotal;
    if(hg>ag)baseHome+=p;else if(hg===ag)baseDraw+=p;else baseAway+=p;
    if(hg+ag>=3)baseOver+=p;
    if(hg>0&&ag>0)baseBtts+=p;
  }
  return {
    home,draw,away,over,under:1-over,btts,noBtts:1-btts,
    baseline:{home:baseHome,draw:baseDraw,away:baseAway,over:baseOver,under:1-baseOver,btts:baseBtts,noBtts:1-baseBtts}
  };
}
function addScore(bucket:any, probabilities:number[], actual:number) {
  const clipped=probabilities.map(p=>Math.max(0.000001,Math.min(0.999999,p)));
  const brier=clipped.reduce((sum,p,i)=>sum+Math.pow(p-(i===actual?1:0),2),0)/clipped.length;
  return {brier,logLoss:-Math.log(clipped[actual]),correct:probabilities.indexOf(Math.max(...probabilities))===actual};
}
function binReliability(items:any[]) {
  const bins=Array.from({length:10},(_,i)=>({range:`${i*10}-${(i+1)*10}%`,count:0,predicted:0,observed:0}));
  for(const item of items){const i=Math.min(9,Math.floor(item.p*10));bins[i].count++;bins[i].predicted+=item.p;bins[i].observed+=item.y;}
  return bins.filter(b=>b.count).map(b=>({range:b.range,count:b.count,mean_probability:Number((b.predicted/b.count*100).toFixed(1)),actual_rate:Number((b.observed/b.count*100).toFixed(1))}));
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  if(req.method!=="POST")return json({error:"Yalnızca POST kabul edilir."},405);
  const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!url||!anon||!service)return json({error:"Sunucu yapılandırması eksik."},500);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const suppliedCronSecret=req.headers.get("x-cron-secret")||"";
  let cronAuthorized=false;
  if(suppliedCronSecret){const {data:verified}=await db.rpc("skorzeka_verify_cron_secret",{p_secret:suppliedCronSecret});cronAuthorized=verified===true;}
  if(!cronAuthorized){
    const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,"");
    if(!token)return json({error:"Oturum açmanız gerekiyor."},401);
    const auth=createClient(url,anon,{auth:{persistSession:false},global:{headers:{Authorization:"Bearer "+token}}});
    const {data:userData,error:authError}=await auth.auth.getUser(token);
    if(authError||!userData.user)return json({error:"Oturum doğrulanamadı."},401);
    const {data:isAdmin,error:adminError}=await auth.rpc("is_skorzeka_admin");
    if(adminError||isAdmin!==true)return json({error:"Bu geriye dönük test yalnızca yöneticilere açıktır."},403);
  }
  let body:any={};try{body=await req.json();}catch{}
  const from=body.from?new Date(body.from):new Date(Date.now()-180*86400000);
  const to=body.to?new Date(body.to):new Date();
  const limit=Math.max(20,Math.min(250,Number(body.limit)||150));
  const candidateWeights=[0,0.25,0.4,0.55,0.7,0.85,1];
  const minHistory=0;
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>=to)return json({error:"Tarih aralığı geçersiz."},400);
  const {data:activeLeagues,error:leagueError}=await db.from("leagues").select("id,season").eq("is_active",true);
  if(leagueError)return json({error:"Aktif lig sezonları alınamadı: "+leagueError.message},500);
  const seasonByLeague=new Map<string,{key:string,start:Date,end:Date}>();
  for(const league of activeLeagues||[]){
    const raw=String(league.season||new Date().getUTCFullYear());
    const matchYear=raw.match(/(20\\d{2})/);
    const year=matchYear?Number(matchYear[1]):new Date().getUTCFullYear();
    seasonByLeague.set(league.id,{key:raw,start:new Date(Date.UTC(year,6,1)),end:new Date(Date.UTC(year+1,6,1))});
  }
  if(!seasonByLeague.size)return json({error:"Aktif sezon tanımlı lig bulunamadı."},422);
  const earliestSeasonStart=Math.min(...[...seasonByLeague.values()].map(s=>s.start.getTime()));
  const matches:any[]=[];
  for(let offset=0;offset<10000;offset+=1000){
    const {data,error}=await db.from("matches")
      .select("id,league_id,home_team_id,away_team_id,kickoff_at,home_score,away_score,status")
      .eq("status","finished").not("home_score","is",null).not("away_score","is",null)
      .gte("kickoff_at",new Date(earliestSeasonStart).toISOString())
      .lt("kickoff_at",to.toISOString()).order("kickoff_at",{ascending:true}).range(offset,offset+999);
    if(error)return json({error:"Bu sezonun maçları alınamadı: "+error.message},500);
    matches.push(...(data||[]));
    if(!data||data.length<1000)break;
  }
  const currentSeasonMatches=matches.filter(m=>{
    const s=seasonByLeague.get(m.league_id);
    const time=new Date(m.kickoff_at).getTime();
    return !!s&&time>=s.start.getTime()&&time<s.end.getTime();
  });
  if(!currentSeasonMatches.length)return json({error:"Bu sezon için geriye dönük test edilecek tamamlanmış maç bulunamadı."},422);
  const teamHistory=new Map<string,any[]>(),leagueHistory=new Map<string,any[]>();
  const candidateBuckets=new Map<number,any>();
  for(const weight of candidateWeights) candidateBuckets.set(weight,{
    train:{oneXTwo:[],total:[],btts:[]},
    validation:{oneXTwo:[],total:[],btts:[]}
  });
  let tested=0,skipped=0;
  const splitAt=Math.max(1,Math.floor(limit*0.7));
  // Process equal kickoff timestamps as one batch so matches from the same
  // kickoff cannot leak into each other's pre-match history or league baseline.
  for(let i=0;i<currentSeasonMatches.length;){
    const timestamp=currentSeasonMatches[i].kickoff_at;
    const batch:any[]=[];
    while(i<currentSeasonMatches.length&&currentSeasonMatches[i].kickoff_at===timestamp){batch.push(currentSeasonMatches[i]);i++;}
    for(const m of batch){
      const homeKey=m.home_team_id,awayKey=m.away_team_id;
      const homeRows=teamHistory.get(homeKey)||[],awayRows=teamHistory.get(awayKey)||[];
      const leagueRows=leagueHistory.get(m.league_id)||[];
      const kickoff=new Date(m.kickoff_at).getTime();
      if(kickoff>=from.getTime()&&kickoff<to.getTime()&&tested<limit){
        const split=tested<splitAt?"train":"validation";
        let produced=false;
        const actual1=m.home_score>m.away_score?0:m.home_score===m.away_score?1:2;
        const actualTotal=Number(m.home_score)+Number(m.away_score)>=3?0:1;
        const actualBtts=m.home_score>0&&m.away_score>0?0:1;
        for(const weight of candidateWeights){
          const p=forecast(m,homeRows.slice(-12),awayRows.slice(-12),leagueRows,weight,minHistory);
          if(!p) continue;
          produced=true;
          const bucket=candidateBuckets.get(weight)[split];
          const one=addScore(null,[p.home,p.draw,p.away],actual1);
          const totalScore=addScore(null,[p.over,p.under],actualTotal);
          const bttsScore=addScore(null,[p.btts,p.noBtts],actualBtts);
          bucket.oneXTwo.push({...one,reliability:[{p:p.home,y:actual1===0?1:0},{p:p.draw,y:actual1===1?1:0},{p:p.away,y:actual1===2?1:0}]});
          bucket.total.push({...totalScore,reliability:[{p:p.over,y:actualTotal===0?1:0}]});
          bucket.btts.push({...bttsScore,reliability:[{p:p.btts,y:actualBtts===0?1:0}]});
        }
        if(produced) tested++; else skipped++;
      }
    }
    // Only after all forecasts at this exact kickoff have been produced do we
    // add final scores to current-season team form and the competition's league average.
    for(const m of batch){
      if(m.home_score!==null&&m.away_score!==null){
        const homeKey=m.home_team_id,awayKey=m.away_team_id;
        if(!teamHistory.has(homeKey))teamHistory.set(homeKey,[]);
        if(!teamHistory.has(awayKey))teamHistory.set(awayKey,[]);
        teamHistory.get(homeKey).push(m);teamHistory.get(awayKey).push(m);
        if(m.league_id){if(!leagueHistory.has(m.league_id))leagueHistory.set(m.league_id,[]);leagueHistory.get(m.league_id).push(m);}
      }
    }
  }
  const summarize=(rows:any[])=>rows.length?{
    samples:rows.length,accuracy:Number((rows.filter(r=>r.correct).length/rows.length*100).toFixed(1)),
    brier:Number((avg(rows.map(r=>r.brier))).toFixed(4)),
    log_loss:Number((avg(rows.map(r=>r.logLoss))).toFixed(4)),
    reliability:binReliability(rows.flatMap(r=>r.reliability||[]))
  }:null;
  const evaluate=(weight:number)=>{
    const bucket=candidateBuckets.get(weight);
    const v=bucket.validation,t=bucket.train;
    const summaries=[v.oneXTwo,v.total,v.btts].map(rows=>rows.length?avg(rows.map((r:any)=>r.brier)):null).filter((x:any)=>x!==null);
    const validationSamples=Math.min(v.oneXTwo.length,v.total.length,v.btts.length);
    return {
      team_weight:weight,training_samples:t.oneXTwo.length,validation_samples:validationSamples,
      validation_brier:summaries.length?Number(avg(summaries).toFixed(6)):null,
      validation_accuracy:Number(avg([v.oneXTwo,v.total,v.btts].filter(rows=>rows.length).map(rows=>rows.filter((r:any)=>r.correct).length/rows.length*100)).toFixed(2))
    };
  };
  const candidateEvaluations=candidateWeights.map(evaluate);
  const baselineEvaluation=candidateEvaluations.find((x:any)=>x.team_weight===0);
  const eligible=candidateEvaluations.filter((x:any)=>x.validation_samples>=50&&x.validation_brier!==null);
  eligible.sort((a:any,b:any)=>a.validation_brier-b.validation_brier);
  const best=eligible[0]||baselineEvaluation;
  const selected=best&&baselineEvaluation&&best.team_weight!==0&&best.validation_brier<=baselineEvaluation.validation_brier-0.002?best:baselineEvaluation;
  const selectedWeight=selected?.team_weight??0;
  const selectedBucket=candidateBuckets.get(selectedWeight);
  const runtimeStatus=selected&&selected.validation_samples>=50?(selectedWeight===0?"baseline_guard":"candidate_selected"):"insufficient_validation";
  const runtimeConfig={
    model_name:"SKORZE AI Season Poisson-DC v3 (adaptive)",active_team_weight:selectedWeight,
    training_samples:selected?.training_samples||0,validation_samples:selected?.validation_samples||0,
    validation_brier:selected?.validation_brier??null,baseline_validation_brier:baselineEvaluation?.validation_brier??null,
    status:runtimeStatus,
    details:{
      candidate_evaluations:candidateEvaluations,
      selection_rule:"70% chronological training / 30% later holdout. A team-weight candidate is activated only when it improves combined holdout Brier by at least 0.002 against the pure league baseline and has at least 50 validation matches.",
      selected_team_weight:selectedWeight,baseline_weight:0,tested_matches:tested
    },
    updated_at:new Date().toISOString()
  };
  const {error:configError}=await db.from("model_runtime_config").upsert(runtimeConfig,{onConflict:"model_name"});
  if(configError)return json({error:"Test tamamlandı ancak güvenli model ayarı kaydedilemedi: "+configError.message},500);
  const validation=selectedBucket.validation;
  const baselineBucket=candidateBuckets.get(0).validation;
  return json({
    model:"SKORZE AI adaptive Poisson-DixonColes chronological holdout",
    model_weight:selectedWeight,selected_team_weight:selectedWeight,min_history:minHistory,
    period:{from:from.toISOString(),to:to.toISOString()},
    season_policy:"Only current active-league season from July 1 of its season year; no previous-season matches loaded.",
    current_season_matches_processed:currentSeasonMatches.length,tested_matches:tested,skipped_insufficient_history:skipped,
    training_matches:selected?.training_samples||0,validation_matches:selected?.validation_samples||0,selection_status:runtimeStatus,
    candidate_evaluations:candidateEvaluations,
    markets:{one_x_two:summarize(validation.oneXTwo),over_under_2_5:summarize(validation.total),both_teams_to_score:summarize(validation.btts)},
    league_baseline:{one_x_two:summarize(baselineBucket.oneXTwo),over_under_2_5:summarize(baselineBucket.total),both_teams_to_score:summarize(baselineBucket.btts)},
    note:"Ağırlık yalnızca kronolojik olarak ayrılmış sonraki dönem doğrulama maçlarında lig baz çizgisini en az 0.002 Brier puanı geçerse etkinleştirilir. Aksi durumda güvenli lig baz çizgisi ağırlığı 0 kullanılır."
  });
});
