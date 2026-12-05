import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const norm=(s:string)=>(s||"").toLowerCase().replace(/ı/g,"i").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
const teamAliases:Record<string,string>={"man city":"manchester city","man utd":"manchester united","manchester utd":"manchester united","newcastle united":"newcastle","tottenham hotspur":"tottenham","spurs":"tottenham","wolves":"wolverhampton wanderers","west ham":"west ham united","atl madrid":"atletico madrid","betis":"real betis","dortmund":"borussia dortmund","hoffenheim":"tsg hoffenheim","inter":"inter milan","psg":"paris saint germain","ath bilbao":"athletic club","brighton":"brighton hove albion","bayer 04 leverkusen":"bayer leverkusen","bayern munchen":"bayern munich","fc bayern munchen":"bayern munich","fc porto":"porto","fc barcelona":"barcelona","villarreal cf":"villarreal","bologna fc 1909":"bologna","olympique lyonnais":"lyon","olympique marseille":"marseille","stade rennais 1901":"rennes","losc lille":"lille","rc lens":"lens","vfb stuttgart":"stuttgart","hamburger sv":"hamburg"};
const teamKey=(s:string)=>{const base=norm(s).split(" ").filter(t=>!["fc","cf","afc","cfc","sc","ac","as","ss","ssc","club","calcio","de","del","futbol","football","the"].includes(t)).join(" ");return teamAliases[base]||base;};
const chunks=<T>(items:T[],size:number)=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
const sources=[
 {code:"en.1",name:"Premier League",country:"İngiltere"},
 {code:"es.1",name:"La Liga",country:"İspanya"},
 {code:"de.1",name:"Bundesliga",country:"Almanya"},
 {code:"it.1",name:"Serie A",country:"İtalya"},
 {code:"fr.1",name:"Ligue 1",country:"Fransa"},
 {code:"nl.1",name:"Eredivisie",country:"Hollanda"},
 {code:"pt.1",name:"Primeira Liga",country:"Portekiz"},
 {code:"tr.1",name:"Süper Lig",country:"Türkiye"}
];
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Yalnızca POST kabul edilir."},405);
 const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!url||!anon||!service)return json({error:"Sunucu yapılandırması eksik."},500);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const cronSecret=req.headers.get("x-cron-secret")||"";
 let authorized=false;
 if(cronSecret){const {data}=await db.rpc("skorzeka_verify_cron_secret",{p_secret:cronSecret});authorized=data===true;}
 if(!authorized){
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"Oturum açmanız gerekiyor."},401);
  const auth=createClient(url,anon,{auth:{persistSession:false},global:{headers:{Authorization:"Bearer "+token}}});
  const {data:userData,error:authError}=await auth.auth.getUser(token);
  if(authError||!userData.user)return json({error:"Oturum doğrulanamadı."},401);
  const {data:isAdmin}=await auth.rpc("is_skorzeka_admin");
  if(isAdmin!==true)return json({error:"Bu işlem yalnızca yöneticilere açıktır."},403);
 }
 let body:any={};try{body=await req.json();}catch{}
 const {data:leagues,error:leagueError}=await db.from("leagues").select("id,name,country,season").eq("is_active",true);
 if(leagueError)return json({error:"Ligler alınamadı: "+leagueError.message},500);
 const leagueByName=new Map((leagues||[]).map((l:any)=>[norm(l.name),l]));
 const {data:existingTeams,error:teamsError}=await db.from("teams").select("id,name");
 if(teamsError)return json({error:"Takımlar alınamadı: "+teamsError.message},500);
 const teamIdByKey=new Map<string,string>();
 for(const t of existingTeams||[]){const key=teamKey(t.name);if(key&&norm(t.name)===key&&!teamIdByKey.has(key))teamIdByKey.set(key,t.id);}
 for(const t of existingTeams||[]){const key=teamKey(t.name);if(key&&!teamIdByKey.has(key))teamIdByKey.set(key,t.id);}
 const teamRows=new Map<string,any>(),pending:any[]=[],diagnostics:any[]=[],errors:string[]=[];
 for(const source of sources){
  const league:any=leagueByName.get(norm(source.name));if(!league?.id)continue;
  const seasonText=String(league.season||new Date().getUTCFullYear());
  const seasonMatch=seasonText.match(/(20\\d{2})/);
  const seasonStart=seasonMatch?Number(seasonMatch[1]):new Date().getUTCFullYear();
  const season=String(seasonStart)+"-"+String((seasonStart+1)%100).padStart(2,"0");
  const file=season+"/"+source.code+".json";
  const response=await fetch("https://raw.githubusercontent.com/openfootball/football.json/master/"+file,{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(20000)});
  if(response.status===404){diagnostics.push({league:source.name,season,source_matches:0,imported:0,skipped:0,note:"Bu sezon için kaynak arşiv dosyası bulunmuyor; isteğe bağlı lig atlandı."});continue;}
  if(!response.ok){errors.push(source.name+" "+season+": HTTP "+response.status);continue;}
  const payload=await response.json().catch(()=>null);
  if(!Array.isArray(payload?.matches)){errors.push(source.name+" "+season+": JSON biçimi beklenenden farklı.");continue;}
  let imported=0,skipped=0;
  for(const m of payload.matches){
   const date=String(m.date||"").slice(0,10),home=String(m.team1||""),away=String(m.team2||"");
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!home||!away){skipped++;continue;}
   const score=Array.isArray(m.score)?m.score:(Array.isArray(m.score?.ft)?m.score.ft:Array.isArray(m.score?.fulltime)?m.score.fulltime:null);
   if(!score||score.length<2||!Number.isInteger(Number(score[0]))||!Number.isInteger(Number(score[1]))){skipped++;continue;}
   const homeKey=teamKey(home),awayKey=teamKey(away);
   if(!teamIdByKey.has(homeKey)){
    const ext="openfootball:team:"+homeKey;
    teamRows.set(ext,{external_id:ext,name:home,country:source.country,logo_url:null});
   }
   if(!teamIdByKey.has(awayKey)){
    const ext="openfootball:team:"+awayKey;
    teamRows.set(ext,{external_id:ext,name:away,country:source.country,logo_url:null});
   }
   pending.push({
    external_id:"openfootball:"+season+":"+source.code+":"+date+":"+homeKey+":"+awayKey,
    league_id:league.id,home_key:homeKey,away_key:awayKey,
    kickoff_at:date+"T12:00:00.000Z",status:"finished",
    home_score:Number(score[0]),away_score:Number(score[1]),
    source_payload:{source:"openfootball",season,round:m.round||null,time_local:m.time||null,time_is_not_timezone_normalized:true,source_file:file,imported_at:new Date().toISOString()}
   });
   imported++;
  }
  diagnostics.push({league:source.name,season,source_matches:payload.matches.length,imported,skipped});
 }
 for(const batch of chunks([...teamRows.values()],150)){
  const {error}=await db.from("teams").upsert(batch,{onConflict:"external_id"});
  if(error)return json({error:"Tarihsel takımlar kaydedilemedi: "+error.message},500);
 }
 if(teamRows.size){
  const {data,error}=await db.from("teams").select("id,name");
  if(error)return json({error:"Takım eşleşmeleri yenilenemedi: "+error.message},500);
  for(const t of data||[]){const key=teamKey(t.name);if(key&&!teamIdByKey.has(key))teamIdByKey.set(key,t.id);}
 }
 const rows=pending.map(m=>({
  external_id:m.external_id,league_id:m.league_id,
  home_team_id:teamIdByKey.get(m.home_key),away_team_id:teamIdByKey.get(m.away_key),
  kickoff_at:m.kickoff_at,status:m.status,home_score:m.home_score,away_score:m.away_score,
  source_payload:m.source_payload
 })).filter(m=>m.home_team_id&&m.away_team_id&&m.home_team_id!==m.away_team_id);
 const matchKey=(m:any)=>[m.league_id,new Date(m.kickoff_at).toISOString().slice(0,10),m.home_team_id,m.away_team_id].join("|");
 const existingByKey=new Map<string,any>();
 const byLeague=new Map<string,any[]>();
 for(const row of rows){if(!byLeague.has(row.league_id))byLeague.set(row.league_id,[]);byLeague.get(row.league_id)!.push(row);}
 for(const [leagueId,leagueRows] of byLeague){
  const times=leagueRows.map(row=>new Date(row.kickoff_at).getTime());
  const startDate=new Date(Math.min(...times)-86400000).toISOString();
  const endDate=new Date(Math.max(...times)+86400000).toISOString();
  const {data,error}=await db.from("matches")
   .select("id,external_id,league_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,source_payload")
   .eq("league_id",leagueId).gte("kickoff_at",startDate).lte("kickoff_at",endDate).range(0,9999);
  if(error)return json({error:"Tarihsel eşleşme kayıtları okunamadı: "+error.message},500);
  for(const existing of data||[])existingByKey.set(matchKey(existing),existing);
 }
 const updates:any[]=[],inserts:any[]=[];
 for(const row of rows){
  const existing=existingByKey.get(matchKey(row));
  if(!existing){inserts.push(row);continue;}
  const existingSource=existing.source_payload?.source;
  const keepExistingProvider=existingSource==="openfoot"||existingSource==="openligadb"||existingSource==="openmatchday";
  updates.push({
   id:existing.id,external_id:existing.external_id,league_id:row.league_id,
   home_team_id:row.home_team_id,away_team_id:row.away_team_id,
   kickoff_at:keepExistingProvider?existing.kickoff_at:row.kickoff_at,
   status:existing.status==="finished"?"finished":row.status,
   home_score:existing.home_score??row.home_score,
   away_score:existing.away_score??row.away_score,
   source_payload:keepExistingProvider
    ? {...existing.source_payload,historical_archive_checked_at:new Date().toISOString()}
    : row.source_payload
  });
 }
 let inserted=0,updated=0;
 for(const batch of chunks(updates,100)){
  const {error}=await db.from("matches").upsert(batch,{onConflict:"id"});
  if(error)return json({error:"Mevcut tarihsel maçlar güncellenemedi: "+error.message},500);
  updated+=batch.length;
 }
 for(const batch of chunks(inserts,100)){
  const {data,error}=await db.from("matches").upsert(batch,{onConflict:"external_id"}).select("id");
  if(error)return json({error:"Tarihsel maçlar kaydedilemedi: "+error.message},500);
  inserted+=data?.length||0;
 }
 const status=errors.length?"partial":"success";
 await db.from("data_sync_runs").insert({source:"openfootball_history",status,finished_at:new Date().toISOString(),events_seen:rows.length,events_inserted:inserted,events_updated:updated,details:{season,diagnostics,errors,source_note:"OpenFootball football.json CC0-1.0 public-domain archive; scores only, historical kickoff time stored at 12:00 UTC because timezone was not consistently supplied."},error_message:errors.length?errors.join(" | ").slice(0,2000):null});
 return json({ok:errors.length===0,season,seen:rows.length,saved:inserted+updated,inserted,updated,teams_added:teamRows.size,diagnostics,errors});
});
