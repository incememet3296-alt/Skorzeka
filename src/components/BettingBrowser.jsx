import { useMemo, useState } from "react";
import { ArrowUpRight, Globe, ShieldCheck, ExternalLink, Search, ClipboardPaste, AlertTriangle } from "lucide-react";
import ExternalMatchAnalyzer from "./ExternalMatchAnalyzer.jsx";

const SITES = [
  { label: "Nesine", url: "https://www.nesine.com/" },
  { label: "Misli", url: "https://www.misli.com/" },
  { label: "Bilyoner", url: "https://www.bilyoner.com/" },
  { label: "iddaa", url: "https://www.iddaa.com/" },
  { label: "Oley", url: "https://www.oley.com/" },
  { label: "Tuttur", url: "https://www.tuttur.com/" }
];
const allowedHost = value => {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return SITES.some(site => {
      const domain = new URL(site.url).hostname;
      return host === domain || host.endsWith("." + domain);
    });
  } catch { return false; }
};

export default function BettingBrowser() {
  const [siteUrl, setSiteUrl] = useState(SITES[0].url);
  const [frameUrl, setFrameUrl] = useState(SITES[0].url);
  const [frameError, setFrameError] = useState(false);
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [competition, setCompetition] = useState("");
  const [country, setCountry] = useState("Türkiye");
  const [kickoff, setKickoff] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    d.setMinutes(0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [selected, setSelected] = useState(null);
  const [urlError, setUrlError] = useState("");
  const [copiedMatchText, setCopiedMatchText] = useState("");
  const [parseMessage, setParseMessage] = useState("");
  const siteOptions = useMemo(() => SITES, []);

  const navigate = (event) => {
    event.preventDefault();
    const candidate = siteUrl.trim();
    if (!allowedHost(candidate)) {
      setUrlError("Güvenlik nedeniyle yalnızca listelenen bahis sitelerinin alan adları açılabilir.");
      return;
    }
    setUrlError("");
    setFrameError(false);
    setFrameUrl(candidate);
  };
  const chooseSite = value => {
    setSiteUrl(value);
    setFrameUrl(value);
    setFrameError(false);
    setUrlError("");
  };
  const parseCopiedText = () => {
    const cleaned = copiedMatchText.replace(/\\s+/g, " ").trim();
    const parts = cleaned.split(/\\s+(?:vs?\\.?|[-–—])\\s+/i).map(value => value.trim()).filter(Boolean);
    if (parts.length < 2 || parts[0].length < 2 || parts[1].length < 2) {
      setParseMessage("Takım adları otomatik ayrılamadı. Ev sahibi ve deplasman alanlarını elle doldurabilirsin.");
      return;
    }
    setHome(parts[0].slice(0,100));
    setAway(parts[1].slice(0,100));
    setParseMessage("Takım adları alanlara aktarıldı. Lig ve maç saatini de kontrol et.");
  };
  const prepareAnalysis = event => {
    event.preventDefault();
    if (!home.trim() || !away.trim() || !competition.trim()) return;
    setSelected({
      home_team: home.trim(), away_team: away.trim(),
      competition: competition.trim(), country: country.trim(),
      kickoff_at: new Date(kickoff).toISOString()
    });
  };

  return <div className="betting-browser-page">
    <div className="page-title">
      <div><div className="eyebrow">SKORZE AI / SECURE MATCH BROWSER</div><h1>İddaa <em>tarayıcısı.</em></h1>
        <p>Desteklenen bahis sitelerini SKORZE AI çalışma alanından aç. Maç bilgilerini seçip mevcut V7 analiz motoruna aktar.</p>
      </div>
    </div>
    <section className="surface" style={{padding:18,marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginBottom:13}}>
        <div className="feature-icon"><Globe size={19}/></div>
        <div style={{flex:1,minWidth:160}}><b>Site tarayıcısı</b><div className="muted" style={{margin:0}}>Yalnızca izin verilen alan adları</div></div>
        <select aria-label="Bahis sitesi seç" value={siteOptions.some(x=>x.url===siteUrl)?siteUrl:""} onChange={e=>chooseSite(e.target.value)} style={{minWidth:145,padding:10,borderRadius:8,background:"#0a1421",color:"#eaf2fb",border:"1px solid #2a3b50"}}>
          {siteOptions.map(site=><option key={site.url} value={site.url}>{site.label}</option>)}
        </select>
      </div>
      <form onSubmit={navigate} style={{display:"flex",gap:8,marginBottom:12}}>
        <input aria-label="Site adresi" value={siteUrl} onChange={e=>setSiteUrl(e.target.value)} placeholder="https://www.nesine.com/" style={{flex:1,minWidth:0,padding:"11px 12px",borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
        <button className="btn-primary" type="submit"><Search size={15}/> Git</button>
      </form>
      {urlError && <div className="auth-alert error">{urlError}</div>}
      <div style={{position:"relative",height:"min(62vh,650px)",minHeight:360,border:"1px solid #2a3b50",borderRadius:11,overflow:"hidden",background:"#0a1421"}}>
        {!frameError ? <iframe title="Bahis sitesi tarayıcısı" src={frameUrl} onError={()=>setFrameError(true)} referrerPolicy="no-referrer" sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style={{width:"100%",height:"100%",border:0,background:"#fff"}}/> : null}
        <div style={{position:"absolute",left:12,right:12,bottom:12,padding:12,borderRadius:9,background:"#111d2beF",border:"1px solid #34465c"}}>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            <AlertTriangle size={15} color="#e8bd72"/>
            <span style={{fontSize:11,color:"#d5dfeb",flex:1}}>Site gömülü açılmayı engellerse dışarıda açıp maç bilgilerini aşağıya aktar.</span>
            <a className="btn-secondary" href={frameUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Yeni sekmede aç</a>
          </div>
        </div>
      </div>
      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",marginTop:12}}><ShieldCheck size={16}/><span>Site oturum bilgileri SKORZE AI tarafından okunmaz. Bazı siteler güvenlik politikaları nedeniyle bu pencere içinde görüntülenmeyebilir. Bu durumda yeni sekmede açma seçeneğini kullan.</span></div>
    </section>

    <section className="surface" style={{padding:20,marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:14}}><div className="feature-icon"><ClipboardPaste size={18}/></div><div><b>Seçtiğin maçı analize aktar</b><div className="muted" style={{margin:0}}>Site içinde seçtiğin maçın bilgilerini buraya gir.</div></div></div>
      <label className="field-label" style={{display:"block",marginBottom:12}}>KOPYALADIĞIN MAÇ METNİ (İSTEĞE BAĞLI)
        <textarea value={copiedMatchText} onChange={e=>setCopiedMatchText(e.target.value)} rows={2} placeholder="Örn. Galatasaray - Fenerbahçe" style={{display:"block",width:"100%",marginTop:7,padding:11,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
        <button type="button" className="btn-secondary" onClick={parseCopiedText} style={{marginTop:8}}><ClipboardPaste size={14}/> Takım adlarını metinden ayıkla</button>
        {parseMessage && <small className="muted" style={{display:"block",marginTop:7}}>{parseMessage}</small>}
      </label>
      <form onSubmit={prepareAnalysis} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:12}}>
        <label className="field-label">EV SAHİBİ<input required minLength={2} maxLength={100} value={home} onChange={e=>setHome(e.target.value)} placeholder="Örn. Galatasaray"/></label>
        <label className="field-label">DEPLASMAN<input required minLength={2} maxLength={100} value={away} onChange={e=>setAway(e.target.value)} placeholder="Örn. Fenerbahçe"/></label>
        <label className="field-label">LİG / KUPA<input required minLength={2} maxLength={100} value={competition} onChange={e=>setCompetition(e.target.value)} placeholder="Örn. Süper Lig"/></label>
        <label className="field-label">ÜLKE<input maxLength={80} value={country} onChange={e=>setCountry(e.target.value)} placeholder="Türkiye"/></label>
        <label className="field-label">MAÇ TARİHİ VE SAATİ<input required type="datetime-local" value={kickoff} onChange={e=>setKickoff(e.target.value)}/></label>
        <div style={{display:"flex",alignItems:"end"}}><button className="btn-primary" type="submit" style={{width:"100%",justifyContent:"center"}}>Maçı V7 analizine aktar <ArrowUpRight size={15}/></button></div>
      </form>
    </section>
    {selected && <ExternalMatchAnalyzer initialMatch={selected}/>}
  </div>;
}
