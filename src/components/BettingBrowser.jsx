import { useState } from "react";
import { ExternalLink, ClipboardPaste, ShieldCheck, AlertTriangle, ArrowUpRight, Globe } from "lucide-react";
import ExternalMatchAnalyzer from "./ExternalMatchAnalyzer.jsx";

const NESINE_URL = "https://www.nesine.com/";

function parseNesineMatch(raw) {
  const lines = raw.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const dateMatch = raw.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  const timeMatch = raw.match(/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)(?:\s|$)/);
  const matchIndex = lines.findIndex(line => /\s(?:vs?\.?|[-–—])\s/i.test(line));
  const matchLine = matchIndex >= 0 ? lines[matchIndex] : raw.replace(/\r?\n/g, " ");
  const pair = matchLine.split(/\s+(?:vs?\.?|[-–—])\s+/i).map(x => x.trim());
  if (pair.length < 2 || pair[0].length < 2 || pair[1].length < 2) {
    throw new Error("Maç satırı okunamadı. Nesine'de karşılaşma adlarının bulunduğu metni kopyalayıp buraya yapıştır.");
  }
  if (!dateMatch || !timeMatch) {
    throw new Error("Maç tarihi ve saati kopyalanan metinde bulunamadı. Nesine'den tarih ve saat bilgisini de içeren maç metnini kopyala.");
  }
  const competition = matchIndex > 0 ? lines[matchIndex - 1] : "";
  if (!competition || /\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(competition)) {
    throw new Error("Lig/kupa adı bulunamadı. Kopyaladığın metne lig adının bulunduğu satırı da ekle.");
  }
  const [, day, month, year] = dateMatch;
  const [, hour, minute] = timeMatch;
  const kickoff = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  if (Number.isNaN(kickoff.getTime())) throw new Error("Maç tarihi okunamadı.");
  const clean = value => value.replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g, "").replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g, "").trim();
  return {
    home_team: clean(pair[0]).slice(0, 100),
    away_team: clean(pair[1]).slice(0, 100),
    competition: competition.slice(0, 100),
    country: "Türkiye",
    kickoff_at: kickoff.toISOString()
  };
}

export default function BettingBrowser() {
  const [copiedMatchText, setCopiedMatchText] = useState("");
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");

  const analyzeCopiedMatch = () => {
    setError("");
    setSelected(null);
    try {
      setSelected(parseNesineMatch(copiedMatchText));
    } catch (err) {
      setError(err.message || "Nesine maç bilgisi okunamadı.");
    }
  };

  return <div className="betting-browser-page">
    <div className="page-title">
      <div>
        <div className="eyebrow">SKORZE AI / NESİNE MATCH IMPORT</div>
        <h1>Nesine'den maç <em>analizi.</em></h1>
        <p>Nesine'de karşılaşmayı bul, maç bilgilerini kopyalayıp SKORZE AI'ya aktar ve V7 analizini başlat.</p>
      </div>
    </div>

    <section className="surface" style={{padding:20, marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:14}}>
        <div className="feature-icon"><Globe size={19}/></div>
        <div style={{flex:1}}>
          <b>Tek bağlantı: Nesine.com</b>
          <div className="muted" style={{margin:0}}>Diğer site bağlantıları kaldırıldı.</div>
        </div>
        <a className="btn-primary" href={NESINE_URL} target="_blank" rel="noopener noreferrer">
          Nesine'yi aç <ExternalLink size={15}/>
        </a>
      </div>
      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12}}>
        <ShieldCheck size={16}/>
        <span>Nesine yeni sekmede açılır. Site güvenliği nedeniyle SKORZE AI, Nesine sayfasındaki tıklamaları veya ekran içeriğini doğrudan okuyamaz. Otomatik aktarım izni bulunmadığından güvenlik engelleri aşılmaz.</span>
      </div>
    </section>

    <section className="surface" style={{padding:20,marginBottom:16}}>
      <div style={{display:"flex",gap:10,alignItems:"center",marginBottom:12}}>
        <div className="feature-icon"><ClipboardPaste size={18}/></div>
        <div>
          <b>Nesine'den seçtiğin maçı aktar</b>
          <div className="muted" style={{margin:0}}>Nesine'de maç bilgisini kopyala; takım araması veya takım adı girişi yok.</div>
        </div>
      </div>
      <ol className="muted" style={{paddingLeft:20,lineHeight:1.7,fontSize:13}}>
        <li>Nesine'yi aç ve analiz etmek istediğin karşılaşmayı bul.</li>
        <li>Lig adı, iki takım adı, maç tarihi ve saatini içeren metni kopyala.</li>
        <li>Aşağıdaki alana yapıştırıp “Maçı analiz et” düğmesine bas.</li>
      </ol>
      <label className="field-label" style={{display:"block",marginTop:14}}>
        NESİNE'DEN KOPYALANAN MAÇ BİLGİSİ
        <textarea value={copiedMatchText} onChange={e=>setCopiedMatchText(e.target.value)} rows={4}
          placeholder={"Örnek format:\nSüper Lig\nGalatasaray - Fenerbahçe\n07.12.2026 20:00"}
          style={{display:"block",width:"100%",marginTop:7,padding:12,borderRadius:8,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb"}}/>
      </label>
      {error && <div className="auth-alert error" style={{marginTop:12}}><AlertTriangle size={16}/>{error}</div>}
      <button type="button" className="btn-primary" onClick={analyzeCopiedMatch} disabled={!copiedMatchText.trim()} style={{marginTop:12}}>
        Maçı analiz et <ArrowUpRight size={15}/>
      </button>
    </section>

    {selected && <ExternalMatchAnalyzer key={selected.home_team + selected.away_team + selected.kickoff_at} initialMatch={selected}/>}
  </div>;
}
