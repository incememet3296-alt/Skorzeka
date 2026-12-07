import { useState } from "react";
import { ExternalLink, ShieldCheck, ArrowUpRight, Globe, PanelRight, PencilLine } from "lucide-react";
import ExternalMatchAnalyzer from "./ExternalMatchAnalyzer.jsx";

const NESINE_URL = "https://www.nesine.com/";

export default function BettingBrowser() {
  const [competition, setCompetition] = useState("");
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [matchDate, setMatchDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [matchTime, setMatchTime] = useState("20:00");
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");

  const analyzeMatch = (event) => {
    event.preventDefault();
    setError("");
    if (!competition.trim() || !homeTeam.trim() || !awayTeam.trim() || !matchDate || !matchTime) {
      setError("Lütfen lig, iki takım, tarih ve saat bilgilerini doldur.");
      return;
    }
    const kickoff = new Date(matchDate + "T" + matchTime + ":00");
    if (Number.isNaN(kickoff.getTime())) {
      setError("Maç tarihi veya saati geçersiz.");
      return;
    }
    setSelected({
      home_team: homeTeam.trim(),
      away_team: awayTeam.trim(),
      competition: competition.trim(),
      country: "Türkiye",
      kickoff_at: kickoff.toISOString()
    });
  };

  return <div className="betting-browser-page">
    <div className="page-title">
      <div>
        <div className="eyebrow">SKORZE AI / NESİNE MATCH ANALYSIS</div>
        <h1>Nesine'den maç <em>analizi.</em></h1>
        <p>Nesine'de maçı bul; bilgilerini buraya girerek V7 analizini başlat. Kopyalama zorunlu değil.</p>
      </div>
    </div>

    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:16,alignItems:"start"}}>
      <section className="surface" style={{padding:20,minWidth:0}}>
        <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:14}}>
          <div className="feature-icon"><Globe size={19}/></div>
          <div style={{flex:1,minWidth:0}}>
            <b>Nesine maç ekranı</b>
            <div className="muted" style={{margin:0}}>Resmî siteyi ayrı sekmede aç.</div>
          </div>
        </div>
        <a className="btn-primary" href={NESINE_URL} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none"}}>
          Nesine'yi aç <ExternalLink size={15}/>
        </a>
        <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:16}}>
          <ShieldCheck size={16} style={{flexShrink:0}}/>
          <span>Nesine güvenlik ayarları nedeniyle uygulama içine gömülemiyor. Nesine ayrı sekmede açılır; analiz paneli burada kalır.</span>
        </div>
        <div style={{marginTop:22}}>
          <b>Maçı aktarma</b>
          <ol className="muted" style={{paddingLeft:20,lineHeight:1.8,fontSize:13}}>
            <li>Nesine'de analiz edeceğin maçı bul.</li>
            <li>Lig ve takım adlarına, tarih ve saate bak.</li>
            <li>Bu bilgileri sağdaki forma elle yaz. Kopyala-yapıştır gerekmez.</li>
          </ol>
        </div>
      </section>

      <section className="surface" style={{padding:20,minWidth:0,minHeight:340}}>
        <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:12}}>
          <div className="feature-icon"><PanelRight size={18}/></div>
          <div>
            <b>SKORZE AI analiz penceresi</b>
            <div className="muted" style={{margin:0}}>Nesine'de gördüğün maçı buradan analiz et.</div>
          </div>
        </div>
        {!selected && <form onSubmit={analyzeMatch}>
          <div style={{display:"flex",gap:8,alignItems:"center",margin:"14px 0 10px"}}>
            <PencilLine size={16}/><b>Maç bilgilerini gir</b>
          </div>
          <label className="field-label" style={{display:"block",marginTop:10}}>LİG / KUPA
            <input value={competition} onChange={e=>setCompetition(e.target.value)} placeholder="Örn. Süper Lig" required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:6,padding:12,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
          </label>
          <label className="field-label" style={{display:"block",marginTop:10}}>EV SAHİBİ
            <input value={homeTeam} onChange={e=>setHomeTeam(e.target.value)} placeholder="Örn. Galatasaray" required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:6,padding:12,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
          </label>
          <label className="field-label" style={{display:"block",marginTop:10}}>DEPLASMAN
            <input value={awayTeam} onChange={e=>setAwayTeam(e.target.value)} placeholder="Örn. Fenerbahçe" required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:6,padding:12,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
          </label>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:10}}>
            <label className="field-label">MAÇ TARİHİ
              <input type="date" value={matchDate} onChange={e=>setMatchDate(e.target.value)} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:6,padding:11,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
            </label>
            <label className="field-label">SAAT
              <input type="time" value={matchTime} onChange={e=>setMatchTime(e.target.value)} required style={{display:"block",width:"100%",boxSizing:"border-box",marginTop:6,padding:11,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
            </label>
          </div>
          {error && <div className="auth-alert error" style={{marginTop:12}}>{error}</div>}
          <button type="submit" className="btn-primary" style={{marginTop:14}}>
            Maçı analiz et <ArrowUpRight size={15}/>
          </button>
        </form>}
        {selected && <>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",marginBottom:14,flexWrap:"wrap"}}>
            <b>{selected.home_team} – {selected.away_team}</b>
            <button type="button" className="btn-secondary" onClick={()=>{setSelected(null);setError("");}}>Başka maç seç</button>
          </div>
          <ExternalMatchAnalyzer key={selected.home_team + selected.away_team + selected.kickoff_at} initialMatch={selected}/>
        </>}
      </section>
    </div>
  </div>;
}
