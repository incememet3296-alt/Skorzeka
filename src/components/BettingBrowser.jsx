import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { AlertTriangle, ExternalLink, Share2, ShieldCheck, ClipboardPaste, Play, CheckCircle2 } from "lucide-react";

const NESINE_URL = "https://www.nesine.com/";
const norm = (s) => String(s || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();

function extractMatches(text) {
  const lines = String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const found = [];
  const seen = new Set();
  const pair = /^(.{2,70}?)\s+(?:vs?\.?|versus|[-–—])\s+(.{2,70}?)(?:\s+(?:\d{1,2}[./-]\d{1,2}|\d{1,2}:\d{2}|\d+(?:[.,]\d+)?\s*oran).*)?$/i;
  const datePattern = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/;
  const timePattern = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
  let currentCompetition = "";
  let currentDate = "";
  let currentTime = "";
  for (const line of lines) {
    const date = line.match(datePattern);
    const time = line.match(timePattern);
    if (date) currentDate = date[0];
    if (time) currentTime = time[0];
    if (/süper lig|premier league|la liga|bundesliga|serie a|ligue 1|champions league|europa league|conference league|1\. lig|2\. lig|tff/i.test(line)) currentCompetition = line.replace(/\s*[-–—]?\s*\d{1,2}:\d{2}.*/, "").trim();
    const m = line.match(pair);
    if (!m) continue;
    const home = m[1].replace(/\s*\([^)]*\)\s*$/, "").trim();
    const away = m[2].replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (home.length < 2 || away.length < 2 || /kupon|toplam oran|misli|tutar|kazanç|tahmin/i.test(home + " " + away)) continue;
    const key = norm(home) + "|" + norm(away);
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ id: key, home, away, competition: currentCompetition, date: currentDate, time: currentTime, status: "waiting", result: null, error: "" });
  }
  return found;
}

function toIso(date, time) {
  if (!date || !time) return "";
  const [d, m, y] = date.split(/[./-]/).map(Number);
  const [h, min] = time.split(":").map(Number);
  const value = new Date(y, m - 1, d, h, min);
  return Number.isNaN(value.getTime()) ? "" : value.toISOString();
}

export default function BettingBrowser() {
  const [sharedText, setSharedText] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    return [p.get("title"), p.get("text"), p.get("url"), p.get("shared_text")].filter(Boolean).join("\n");
  });
  const [matches, setMatches] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const incoming = [p.get("title"), p.get("text"), p.get("url"), p.get("shared_text")].filter(Boolean).join("\n");
    if (incoming) {
      setSharedText(incoming);
      setMatches(extractMatches(incoming));
      setNotice("Nesine paylaşım içeriği alındı. Bulunan karşılaşmaları kontrol et.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const parse = () => {
    const parsed = extractMatches(sharedText);
    setMatches(parsed);
    setError("");
    setNotice(parsed.length ? parsed.length + " karşılaşma bulundu. Eksik lig veya tarih bilgilerini tamamla." : "Metinde otomatik tanınabilen maç satırı bulunamadı. Nesine kuponunda takım isimlerinin birlikte göründüğü metni paylaş.");
  };

  const updateMatch = (id, field, value) => setMatches(items => items.map(item => item.id === id ? { ...item, [field]: value } : item));

  const analyzeAll = async () => {
    setBusy(true); setError(""); setNotice("");
    const updated = [...matches];
    let success = 0;
    for (let i = 0; i < updated.length; i++) {
      const item = updated[i];
      const kickoff = toIso(item.date, item.time);
      if (!item.competition?.trim() || !kickoff) {
        updated[i] = { ...item, status: "needs-info", error: "Lig ve geçerli maç tarihi/saati gerekli." };
        setMatches([...updated]);
        continue;
      }
      if (new Date(kickoff).getTime() <= Date.now()) {
        updated[i] = { ...item, status: "needs-info", error: "Bu analiz aracı yalnızca başlamamış maçları kabul ediyor." };
        setMatches([...updated]);
        continue;
      }
      updated[i] = { ...item, status: "analyzing", error: "" };
      setMatches([...updated]);
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("skorzeka-external-match-analyze", {
          body: { home_team: item.home, away_team: item.away, competition: item.competition.trim(), kickoff_at: kickoff }
        });
        if (invokeError) throw invokeError;
        if (!data?.success) throw new Error(data?.error || "Analiz tamamlanamadı.");
        updated[i] = { ...item, status: "done", result: data, error: "" };
        success++;
      } catch (e) {
        updated[i] = { ...item, status: "error", error: e?.message || "Analiz hatası." };
      }
      setMatches([...updated]);
    }
    setBusy(false);
    setNotice(success + "/" + updated.length + " maç için analiz tamamlandı.");
  };

  const readyCount = useMemo(() => matches.filter(m => m.competition?.trim() && toIso(m.date, m.time) && new Date(toIso(m.date, m.time)).getTime() > Date.now()).length, [matches]);

  const pasteSharedContent = async () => {
    setError("");
    try {
      if (!navigator.clipboard?.readText) throw new Error("Panoya erişim desteklenmiyor. Nesine paylaş menüsünü kullan.");
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("Panoda metin veya bağlantı bulunamadı.");
      setSharedText(value.trim());
      setNotice("Panodaki içerik alındı. Şimdi maçları ayıkla.");
    } catch (e) { setError(e?.message || "Panoya erişilemedi."); }
  };

  return <div className="betting-browser-page">
    <div className="page-title"><div><div className="eyebrow">SKORZE AI / NESİNE KUPON ANALİZİ</div><h1>Kuponunu <em>analiz et.</em></h1><p>Nesine kuponunu paylaş; SKORZE AI metinden maçları ayıklasın ve doğrulanabilen karşılaşmaları V7 analizine göndersin.</p></div></div>
    <section className="surface" style={{padding:22,maxWidth:900}}>
      <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:14}}><div className="feature-icon"><Share2 size={20}/></div><div><b>1. Nesine kuponunu paylaş</b><div className="muted" style={{fontSize:13,marginTop:3}}>Nesine hesabın ve kupon işlemlerin Nesine'de kalır.</div></div></div>
      <a href={NESINE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none"}}>Nesine'yi aç <ExternalLink size={16}/></a>
      <ol className="muted" style={{paddingLeft:20,lineHeight:1.8,fontSize:13,marginTop:16}}>
        <li>Nesine'de kupon veya kupon paylaşım metnini aç.</li><li>Android paylaş menüsünden SKORZE AI'yi seç. Alternatif olarak kupon metnini kopyalayıp aşağıdan panodan al.</li><li>Maçlar ayıklandıktan sonra eksik lig/tarih bilgilerini kontrol et ve toplu analizi başlat.</li>
      </ol>
      <label className="field-label" style={{display:"block",marginTop:18}}>NESİNE'DEN GELEN PAYLAŞIM METNİ / BAĞLANTISI
        <textarea value={sharedText} onChange={e=>setSharedText(e.target.value)} rows={6} placeholder="Nesine paylaşım metni buraya gelir..." style={{width:"100%",boxSizing:"border-box",marginTop:8,padding:13,borderRadius:10,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb",font:"inherit"}}/>
      </label>
      <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}>
        <button type="button" className="btn-secondary" onClick={pasteSharedContent}><ClipboardPaste size={16}/> Panodan al</button>
        <button type="button" className="btn-primary" onClick={parse} disabled={!sharedText.trim()}>Maçları ayıkla</button>
      </div>
      {notice && <div className="auth-alert success" style={{marginTop:14}}>{notice}</div>}
      {error && <div className="auth-alert error" style={{marginTop:14}}><AlertTriangle size={16}/>{error}</div>}
    </section>

    {matches.length > 0 && <section className="surface" style={{padding:22,marginTop:18,maxWidth:900}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><div className="eyebrow">KUPONDA BULUNAN KARŞILAŞMALAR</div><h2 style={{margin:"6px 0"}}>{matches.length} maç bulundu</h2></div><button className="btn-primary" disabled={busy || readyCount===0} onClick={analyzeAll}><Play size={16}/>{busy?"Analizler sürüyor...": "Hazır maçları V7 ile analiz et ("+readyCount+")"}</button></div>
      <div style={{display:"grid",gap:12,marginTop:16}}>
        {matches.map((m,index)=><article key={m.id} style={{border:"1px solid var(--border,#293344)",borderRadius:12,padding:15}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><b>{index+1}. {m.home} – {m.away}</b><span className="badge">{m.status==="done"?"ANALİZ TAMAM":m.status==="analyzing"?"ANALİZ EDİLİYOR":m.status==="error"?"HATA":m.status==="needs-info"?"BİLGİ GEREKLİ":"BEKLİYOR"}</span></div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10,marginTop:12}}>
            <label className="field-label">LİG / KUPA<input value={m.competition} onChange={e=>updateMatch(m.id,"competition",e.target.value)} placeholder="Nesine metninden otomatik alınır"/></label>
            <label className="field-label">MAÇ TARİHİ<input value={m.date} onChange={e=>updateMatch(m.id,"date",e.target.value)} placeholder="gg.aa.yyyy"/></label>
            <label className="field-label">SAAT<input value={m.time} onChange={e=>updateMatch(m.id,"time",e.target.value)} placeholder="ss:dd"/></label>
          </div>
          {m.error && <div className="auth-alert error" style={{marginTop:10}}>{m.error}</div>}
          {m.result && <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(110px,1fr))",gap:8,marginTop:12}}>
            {[["1",m.result.probabilities?.home_win],["X",m.result.probabilities?.draw],["2",m.result.probabilities?.away_win],["2,5 Üst",m.result.probabilities?.over_2_5],["KG Var",m.result.probabilities?.btts_yes]].map(([label,value])=><div key={label} style={{padding:10,borderRadius:9,background:"rgba(255,255,255,.04)"}}><small className="muted">{label}</small><b style={{display:"block",fontSize:20}}>{Number.isFinite(Number(value))?Number(value).toFixed(1)+"%":"—"}</b></div>)}
            <div className="muted" style={{gridColumn:"1/-1",fontSize:12}}>Veri kapsamı: {m.result.data_coverage ?? 0}/100 · Fikstür doğrulandı: {m.result.fixture_verified?"Evet":"Hayır"} · {m.result.notice}</div>
          </div>}
        </article>)}
      </div>
      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:16}}><ShieldCheck size={16} style={{flexShrink:0}}/><span>Analiz yalnızca henüz başlamamış maçlarda çalışır. Dış kaynakta doğrulanmayan fikstürler sınırlı veri uyarısıyla işaretlenir. SKORZE AI kuponu kaydetmez, bahis yapmaz.</span></div>
    </section>}
    <div className="muted" style={{fontSize:12,marginTop:16}}>Not: Bu sürüm paylaşılan metin ve bağlantıları işler. Nesine'nin paylaşılan bağlantısı maç listesini dışarıya açmıyorsa veya yalnızca görsel gönderiliyorsa OCR/kupon görüntüsü aktarımı henüz desteklenmez. Nesine web sayfası da şu an uygulama içine gömülü değildir; bunun için yerel Android WebView paketi gerekir.</div>
  </div>;
}
