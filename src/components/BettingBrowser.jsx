import { useState } from "react";
import { ExternalLink, ShieldCheck, ArrowUpRight, Globe, PanelRight, PencilLine, ClipboardPaste, Link2 } from "lucide-react";
import ExternalMatchAnalyzer from "./ExternalMatchAnalyzer.jsx";

const NESINE_URL = "https://www.nesine.com/";
const NESINE_CHROME_URL = "intent://www.nesine.com/#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fwww.nesine.com%2F;end";

export default function BettingBrowser() {
  const [competition, setCompetition] = useState("");
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [matchDate, setMatchDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [matchTime, setMatchTime] = useState("20:00");
  const [matchUrl, setMatchUrl] = useState("");
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [linkNotice, setLinkNotice] = useState("");

  const pasteMatchLink = async () => {
    setError("");
    setLinkNotice("");
    try {
      if (!navigator.clipboard?.readText) throw new Error("Panoya erişim desteklenmiyor. Bağlantıyı kopyalayıp aşağıdaki alana uzun basarak yapıştır.");
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("Panoda bağlantı bulunamadı. Önce Nesine'de maç bağlantısını kopyala.");
      setMatchUrl(value.trim());
      setLinkNotice("Bağlantı alındı. Şimdi maç bilgilerini kontrol edip doldur.");
      try {
        const url = new URL(value.trim());
        const params = url.searchParams;
        const home = params.get("home") || params.get("homeTeam") || params.get("evSahibi");
        const away = params.get("away") || params.get("awayTeam") || params.get("deplasman");
        const league = params.get("competition") || params.get("league") || params.get("lig");
        if (home && away) setHomeTeam(home);
        if (away) setAwayTeam(away);
        if (league) setCompetition(league);
      } catch {}
    } catch (err) {
      setError(err?.message || "Bağlantı panodan alınamadı.");
    }
  };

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
      kickoff_at: kickoff.toISOString(),
      source_url: matchUrl.trim() || null
    });
  };

  return <div className="betting-browser-page">
    <div className="page-title">
      <div>
        <div className="eyebrow">SKORZE AI / NESİNE MATCH ANALYSIS</div>
        <h1>Nesine'den maç <em>analizi.</em></h1>
        <p>Nesine'yi Chrome'da aç, maç bağlantısını kopyala ve buraya dönerek analiz et.</p>
      </div>
    </div>

    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:16,alignItems:"start"}}>
      <section className="surface" style={{padding:20,minWidth:0}}>
        <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:14}}>
          <div className="feature-icon"><Globe size={19}/></div>
          <div style={{flex:1,minWidth:0}}>
            <b>Nesine maç ekranı</b>
            <div className="muted" style={{margin:0}}>Nesine'yi uygulama dışındaki Chrome tarayıcısında aç.</div>
          </div>
        </div>
        <a className="btn-primary" href={NESINE_CHROME_URL} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none"}}>
          Chrome tarayıcısında Nesine'yi aç <ExternalLink size={15}/>
        </a>
        <a href={NESINE_URL} target="_blank" rel="noopener noreferrer" style={{display:"inline-block",marginTop:10,fontSize:12}}>
          Normal tarayıcı bağlantısını aç
        </a>
        <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:16}}>
          <ShieldCheck size={16} style={{flexShrink:0}}/>
          <span>Nesine, SKORZE AI içindeki gömülü ekranda açılmayacak. Chrome tarayıcısında açılır; böylece maç bağlantısını normal şekilde kopyalayabilirsin.</span>
        </div>
        <div style={{marginTop:22}}>
          <b>Maçı aktarma</b>
          <ol className="muted" style={{paddingLeft:20,lineHeight:1.8,fontSize:13}}>
            <li>Chrome'da açılan Nesine sitesinde istediğin maçı bul ve maç bağlantısını kopyala.</li>
            <li>SKORZE AI'ye dönüp “Panodan bağlantıyı al” düğmesine bas.</li>
            <li>Bağlantı takım bilgisi taşımıyorsa sağdaki alanları tamamla.</li>
          </ol>
        </div>
      </section>

      <section className="surface" style={{padding:20,minWidth:0,minHeight:340}}>
        <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:12}}>
          <div className="feature-icon"><PanelRight size={18}/></div>
          <div>
            <b>SKORZE AI analiz penceresi</b>
            <div className="muted" style={{margin:0}}>Nesine maç bağlantısını buraya aktar.</div>
          </div>
        </div>
        {!selected && <form onSubmit={analyzeMatch}>
          <label className="field-label" style={{display:"block",marginTop:14}}>NESİNE MAÇ BAĞLANTISI
            <div style={{display:"flex",gap:8,marginTop:6}}>
              <input value={matchUrl} onChange={e=>setMatchUrl(e.target.value)} placeholder="Kopyaladığın maç bağlantısını yapıştır" style={{flex:1,minWidth:0,padding:12,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
              <button type="button" className="btn-secondary" onClick={pasteMatchLink} title="Panodan bağlantıyı al" aria-label="Panodan bağlantıyı al" style={{display:"inline-flex",alignItems:"center",gap:6,whiteSpace:"nowrap"}}><ClipboardPaste size={17}/> Al</button>
            </div>
          </label>
          {linkNotice && <div className="muted" style={{fontSize:12,marginTop:8}}><Link2 size={14} style={{display:"inline",verticalAlign:"middle",marginRight:5}}/>{linkNotice}</div>}
          <div style={{display:"flex",gap:8,alignItems:"center",margin:"18px 0 10px"}}>
            <PencilLine size={16}/><b>Maç bilgileri</b>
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
