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
function updateElo(ratings: Record<string,number>, m:any, homeAdvantage=55) {
  const h=m.home_team_id,a=m.away_team_id;
  if(ratings[h]===undefined) ratings[h]=1500;
  if(ratings[a]===undefined) ratings[a]=1500;
  const rh=ratings[h]+homeAdvantage,ra=ratings[a];
  const expected=1/(1+Math.pow(10,(ra-rh)/400));
  const hs=Number(m.home_score),as=Number(m.away_score);
  const actual=hs>as?1:hs===as?0.5:0, margin=Math.abs(hs-as);
  const marginFactor=margin>1?Math.log(margin+1)*(2.2/(Math.abs(rh-ra)*0.001+2.2)):1;
  const change=20*marginFactor*(actual-expected);
  ratings[h]+=change; ratings[a]-=change;
}
function forecast(match:any, homeHistory:any[], awayHistory:any[], leagueHistory:any[], elo:Record<string,number>, modelWeight=0.2, minHistory=4) {
  if(homeHistory.length<minHistory||awayHistory.length<minHistory) return null;
  let baseline=leagueHistory.slice(-250).reverse();
  if(baseline.length<10) baseline=[...homeHistory.slice(-12),...awayHistory.slice(-12)];
  const leagueHome=avg(baseline.map(m=>Number(m.home_score)));
  const leagueAway=avg(baseline.map(m=>Number(m.away_score)));
  const hVenue=homeHistory.filter(m=>m.home_team_id===match.home_team_id).slice(-12).reverse();
  const aVenue=awayHistory.filter(m=>m.away_team_id===match.away_team_id).slice(-12).reverse();
  const hRows=(hVenue.length>=3?hVenue:homeHistory.slice(-12).reverse());
  const aRows=(aVenue.length>=3?aVenue:awayHistory.slice(-12).reverse());
  const h=weighted(hRows,match.home_team_id),a=weighted(aRows,match.away_team_id);
  const shrink=(v:number,b:number,n:number)=>v*Math.min(n/10,0.8)+b*(1-Math.min(n/10,0.8));
  const hGF=shrink(h.gf,leagueHome,h.n),hGA=shrink(h.ga,leagueAway,h.n);
  const aGF=shrink(a.gf,leagueAway,a.n),aGA=shrink(a.ga,leagueHome,a.n);
  const eloHome=elo[match.home_team_id]??1500,eloAway=elo[match.away_team_id]??1500;
  const eloFactor=Math.max(0.88,Math.min(1.14,Math.exp((eloHome+55-eloAway)/400*0.18)));
  const lambdaHome=Math.max(0.15,Math.min(4.5,leagueHome*(hGF/Math.max(leagueHome,0.25))*(aGA/Math.max(leagueHome,0.25))*eloFactor));
  const lambdaAway=Math.max(0.15,Math.min(4.5,leagueAway*(aGF/Math.max(leagueAway,0.25))*(hGA/Math.max(leagueAway,0.25))/eloFactor));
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
  const modelWeight=Math.max(0,Math.min(1,Number.isFinite(Number(body.model_weight))?Number(body.model_weight):0.2));
  const minHistory=Math.max(2,Math.min(8,Number(body.min_history)||4));
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>=to)return json({error:"Tarih aralığı geçersiz."},400);
  const matches:any[]=[];
  for(let offset=0;offset<10000;offset+=1000){
    const {data,error}=await db.from("matches")
      .select("id,league_id,home_team_id,away_team_id,kickoff_at,home_score,away_score,status")
      .eq("status","finished").not("home_score","is",null).not("away_score","is",null)
      .lt("kickoff_at",to.toISOString()).order("kickoff_at",{ascending:true}).range(offset,offset+999);
    if(error)return json({error:"Geçmiş maçlar alınamadı: "+error.message},500);
    matches.push(...(data||[]));
    if(!data||data.length<1000)break;
  }
  if(!matches.length)return json({error:"Geriye dönük test için tamamlanmış maç bulunamadı."},422);
  const teamHistory=new Map<string,any[]>(),leagueHistory=new Map<string,any[]>(),elo:Record<string,number>={};
  const market:any={oneXTwo:[],total:[],btts:[],baselineOneXTwo:[],baselineTotal:[],baselineBtts:[]};
  let tested=0,skipped=0;
  // Process equal kickoff timestamps as one batch so matches from the same
  // kickoff cannot leak into each other's pre-match history or league baseline.
  for(let i=0;i<matches.length;){
    const timestamp=matches[i].kickoff_at;
    const batch:any[]=[];
    while(i<matches.length&&matches[i].kickoff_at===timestamp){batch.push(matches[i]);i++;}
    for(const m of batch){
      const homeRows=teamHistory.get(m.home_team_id)||[],awayRows=teamHistory.get(m.away_team_id)||[];
      const leagueRows=leagueHistory.get(m.league_id)||[];
      const kickoff=new Date(m.kickoff_at).getTime();
      if(kickoff>=from.getTime()&&kickoff<to.getTime()&&tested<limit){
        const p=forecast(m,homeRows.slice(-12),awayRows.slice(-12),leagueRows,elo,modelWeight,minHistory);
        if(p){
          const actual1=m.home_score>m.away_score?0:m.home_score===m.away_score?1:2;
          const one=addScore(null,[p.home,p.draw,p.away],actual1);
          const actualTotal=Number(m.home_score)+Number(m.away_score)>=3?0:1;
          const totalScore=addScore(null,[p.over,p.under],actualTotal);
          const actualBtts=m.home_score>0&&m.away_score>0?0:1;
          const bttsScore=addScore(null,[p.btts,p.noBtts],actualBtts);
          market.oneXTwo.push({...one,reliability:[{p:p.home,y:actual1===0?1:0},{p:p.draw,y:actual1===1?1:0},{p:p.away,y:actual1===2?1:0}]});
          market.total.push({...totalScore,reliability:[{p:p.over,y:actualTotal===0?1:0}]});
          market.btts.push({...bttsScore,reliability:[{p:p.btts,y:actualBtts===0?1:0}]});
          market.baselineOneXTwo.push(addScore(null,[p.baseline.home,p.baseline.draw,p.baseline.away],actual1));
          market.baselineTotal.push(addScore(null,[p.baseline.over,p.baseline.under],actualTotal));
          market.baselineBtts.push(addScore(null,[p.baseline.btts,p.baseline.noBtts],actualBtts));
          tested++;
        }else skipped++;
      }
    }
    // Only after all forecasts at this exact kickoff have been produced do we
    // add their final scores to team form, league averages and global Elo.
    for(const m of batch){
      if(m.home_score!==null&&m.away_score!==null){
        for(const id of [m.home_team_id,m.away_team_id]){if(!teamHistory.has(id))teamHistory.set(id,[]);}
        teamHistory.get(m.home_team_id).push(m);teamHistory.get(m.away_team_id).push(m);
        if(m.league_id){if(!leagueHistory.has(m.league_id))leagueHistory.set(m.league_id,[]);leagueHistory.get(m.league_id).push(m);}
        updateElo(elo,m);
      }
    }
  }
  const summarize=(rows:any[])=>rows.length?{
    samples:rows.length,accuracy:Number((rows.filter(r=>r.correct).length/rows.length*100).toFixed(1)),
    brier:Number((avg(rows.map(r=>r.brier))).toFixed(4)),
    log_loss:Number((avg(rows.map(r=>r.logLoss))).toFixed(4)),
    reliability:binReliability(rows.flatMap(r=>r.reliability||[]))
  }:null;
  return json({
    model:"Skorzeka Poisson-DixonColes-Elo chronological backtest",model_weight:modelWeight,min_history:minHistory,
    period:{from:from.toISOString(),to:to.toISOString()},
    historical_matches_processed:matches.length,tested_matches:tested,skipped_insufficient_history:skipped,
    markets:{one_x_two:summarize(market.oneXTwo),over_under_2_5:summarize(market.total),both_teams_to_score:summarize(market.btts)},
    league_baseline:{one_x_two:summarize(market.baselineOneXTwo),over_under_2_5:summarize(market.baselineTotal),both_teams_to_score:summarize(market.baselineBtts)},
    note:"Bu test geçmiş maçları kronolojik sırayla işler; her maç için yalnızca o tarihten önceki sonuçları kullanır. Test örneklemi ve veri kapsamı model başarısının garantisi değildir."
  });
});
