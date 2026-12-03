import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const norm=(s:string)=>(s||"").toLowerCase().replace(/ı/g,"i").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
const chunks=<T>(items:T[],size:number)=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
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
 const seasonStart=Number(body.season_start||2025);
 if(!Number.isInteger(seasonStart)||seasonStart<2000||seasonStart>2026)return json({error:"Sezon başlangıç yılı geçersiz."},400);
 const season=String(seasonStart)+"/"+String((seasonStart+1)%100).padStart(2,"0");
 const {data:key,error:keyError}=await db.rpc("skorzeka_get_openfoot_key");
 if(keyError||typeof key!=="string"||!key)return json({error:"OpenFoot anahtarı güvenli kasada bulunamadı."},409);
 const {data:leagues,error:leagueError}=await db.from("leagues").select("id,name,country").eq("is_active",true);
 if(leagueError)return json({error:"Ligler alınamadı: "+leagueError.message},500);
 const targetNames=["Premier League","La Liga","Bundesliga","Serie A","Ligue 1"];
 // Fetch catalogue directly from the provider; no API key is exposed to the browser.
 const catalogResponse=await fetch("https://openfootapi.com/v1/competitions",{headers:{"Accept":"application/json","Authorization":"Bearer "+key},signal:AbortSignal.timeout(15000)});
 if(!catalogResponse.ok)return json({error:"OpenFoot lig kataloğu alınamadı: HTTP "+catalogResponse.status},502);
 const catalogJson=await catalogResponse.json(),catalog=catalogJson.data||[];
 const leagueByName=new Map((leagues||[]).map((l:any)=>[norm(l.name),l]));
 const {data:existingTeams,error:teamsError}=await db.from("teams").select("id,name");
 if(teamsError)return json({error:"Takımlar alınamadı: "+teamsError.message},500);
 const teamIdByName=new Map<string,string>();
 for(const team of existingTeams||[])teamIdByName.set(norm(team.name),team.id);
 const teamRows=new Map<string,any>(),pending:any[]=[],diagnostics:any[]=[],errors:string[]=[];
 for(const name of targetNames){
  const localLeague:any=leagueByName.get(norm(name));if(!localLeague)continue;
  const aliases=name==="La Liga"?["laliga","primera division"]:name==="Premier League"?["english premier league"]:name==="Bundesliga"?["1 bundesliga"]:name==="Ligue 1"?["ligue 1"]:["serie a"];
  const competition=catalog.find((c:any)=>[norm(name),...aliases.map(norm)].some(a=>norm(c.name||"")===a||norm(c.name||"").includes(a)));
  if(!competition?.id){errors.push(name+": OpenFoot lig eşleşmesi bulunamadı.");continue;}
  const all:any[]=[];let cursor="",lastMeta:any=null;const used=new Set<string>();
  for(let page=0;page<8;page++){
   const query=new URLSearchParams({competition:competition.id,season});if(cursor)query.set("cursor",cursor);
   const response=await fetch("https://openfootapi.com/v1/matches?"+query.toString(),{headers:{"Accept":"application/json","Authorization":"Bearer "+key},signal:AbortSignal.timeout(15000)});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok){errors.push(name+" "+season+": HTTP "+response.status+" "+(payload?.error?.message||""));break;}
   all.push(...(Array.isArray(payload.data)?payload.data:[]));lastMeta=payload.meta||lastMeta;
   const next=String(payload.meta?.next_cursor||payload.meta?.nextCursor||payload.meta?.pagination?.next_cursor||"");
   if(!next||used.has(next))break;used.add(next);cursor=next;
  }
  diagnostics.push({league:name,season,count:all.length,pages:used.size+1,first:all[0]?.kickoffAt||null,last:all[all.length-1]?.kickoffAt||null});
  for(const m of all){
   const home=m.homeTeam||{},away=m.awayTeam||{};
   if(!home.name||!away.name||!m.kickoffAt)continue;
   const hn=norm(home.name),an=norm(away.name);
   if(!teamIdByName.has(hn)){const ext="openfoot:history-team:"+hn;teamRows.set(ext,{external_id:ext,name:home.name,country:localLeague.country||null,logo_url:home.logoUrl||null});}
   if(!teamIdByName.has(an)){const ext="openfoot:history-team:"+an;teamRows.set(ext,{external_id:ext,name:away.name,country:localLeague.country||null,logo_url:away.logoUrl||null});}
   const raw=String(m.status||"").toLowerCase();
   const status=["finished","completed","ended","ft"].includes(raw)?"finished":raw==="postponed"?"postponed":raw==="cancelled"?"cancelled":"scheduled";
   const hs=Number.isInteger(m.homeScore)?m.homeScore:Number.isInteger(m.score?.home)?m.score.home:null;
   const as=Number.isInteger(m.awayScore)?m.awayScore:Number.isInteger(m.score?.away)?m.score.away:null;
   pending.push({external_id:"openfoot:"+m.id,league_id:localLeague.id,home_name:home.name,away_name:away.name,kickoff_at:m.kickoffAt,status,home_score:hs,away_score:as,source_payload:{source:"openfoot",competition:name,season,provider_match_id:m.id,synced_at:new Date().toISOString()}});
  }
 }
 for(const batch of chunks([...teamRows.values()],150)){
  const {error}=await db.from("teams").upsert(batch,{onConflict:"external_id"});if(error)return json({error:"Tarihsel takımlar kaydedilemedi: "+error.message},500);
 }
 if(teamRows.size){
  const {data:updatedTeams,error}=await db.from("teams").select("id,name");
  if(error)return json({error:"Takım eşleşmeleri yenilenemedi: "+error.message},500);
  for(const t of updatedTeams||[])teamIdByName.set(norm(t.name),t.id);
 }
 const rows=pending.map(m=>({external_id:m.external_id,league_id:m.league_id,home_team_id:teamIdByName.get(norm(m.home_name)),away_team_id:teamIdByName.get(norm(m.away_name)),kickoff_at:m.kickoff_at,status:m.status,home_score:m.home_score,away_score:m.away_score,source_payload:m.source_payload})).filter(m=>m.home_team_id&&m.away_team_id&&m.home_team_id!==m.away_team_id);
 let inserted=0;
 for(const batch of chunks(rows,150)){
  const {data,error}=await db.from("matches").upsert(batch,{onConflict:"external_id",ignoreDuplicates:false}).select("id");
  if(error)return json({error:"Tarihsel maçlar kaydedilemedi: "+error.message},500);inserted+=data?.length||0;
 }
 await db.from("data_sync_runs").insert({source:"openfoot_history",status:errors.length?"partial":"success",finished_at:new Date().toISOString(),events_seen:pending.length,events_inserted:inserted,events_updated:0,details:{season,competitions:targetNames,diagnostics,errors,source_note:"OpenFoot historical season archive; internal research/model training."},error_message:errors.length?errors.join(" | ").slice(0,2000):null});
 return json({ok:true,season,seen:pending.length,saved:inserted,teams_added:teamRows.size,diagnostics,errors});
});
