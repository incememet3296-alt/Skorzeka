import { useEffect, useState } from "react";
import { ExternalLink, ClipboardPaste, Share2, ShieldCheck, Link2, FileText, AlertTriangle } from "lucide-react";

const NESINE_URL = "https://www.nesine.com/";

export default function BettingBrowser() {
  const [sharedText, setSharedText] = useState(() => new URLSearchParams(window.location.search).get("shared_text") || "");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("shared_text")) {
      setSharedText(params.get("shared_text") || "");
      setNotice("Nesine'den paylaşılan içerik SKORZE AI'ye ulaştı.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const pasteSharedContent = async () => {
    setError("");
    setNotice("");
    try {
      if (!navigator.clipboard?.readText) throw new Error("Panoya erişim desteklenmiyor. Nesine'de kuponu paylaş menüsünden SKORZE AI'yi seç.");
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("Panoda paylaşılabilir kupon metni veya bağlantısı bulunamadı.");
      setSharedText(value.trim());
      setNotice("Panodaki içerik alındı. İçeriği aşağıda kontrol edebilirsin.");
    } catch (err) {
      setError(err?.message || "Paylaşılan içerik alınamadı.");
    }
  };

  const looksLikeUrl = /^https?:\\/\\//i.test(sharedText.trim());

  return <div className="betting-browser-page">
    <div className="page-title">
      <div>
        <div className="eyebrow">SKORZE AI / NESİNE COUPON IMPORT</div>
        <h1>Nesine kupon <em>aktarımı.</em></h1>
        <p>Nesine'de oluşturduğun kuponu Android paylaş menüsünden SKORZE AI'ye gönder. Paylaşılan içerik bu ekrana alınır.</p>
      </div>
    </div>

    <section className="surface" style={{padding:22, maxWidth:820}}>
      <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:16}}>
        <div className="feature-icon"><Share2 size={20}/></div>
        <div>
          <b>Kuponu SKORZE AI'ye gönder</b>
          <div className="muted" style={{fontSize:13,marginTop:3}}>Nesine hesabın ve kupon işlemlerin Nesine tarafında kalır.</div>
        </div>
      </div>

      <a href={NESINE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{display:"inline-flex",alignItems:"center",gap:8,textDecoration:"none"}}>
        Nesine'yi aç <ExternalLink size={16}/>
      </a>

      <ol className="muted" style={{paddingLeft:20,lineHeight:1.9,fontSize:13,marginTop:18}}>
        <li>Nesine'de kuponunu aç.</li>
        <li>Kupon ekranındaki paylaşma seçeneğini kullan. Android paylaş menüsünde SKORZE AI görünürse onu seç.</li>
        <li>SKORZE AI açıldığında paylaşılan metin veya bağlantı aşağıdaki alana gelir.</li>
      </ol>

      <div style={{display:"flex",gap:9,alignItems:"center",marginTop:20,marginBottom:10}}>
        <FileText size={17}/><b>Alınan kupon içeriği</b>
      </div>
      <textarea
        value={sharedText}
        onChange={e=>{setSharedText(e.target.value);setNotice("");}}
        rows={7}
        placeholder="Nesine'den SKORZE AI'ye paylaştığın kupon metni veya bağlantısı burada görünecek."
        style={{width:"100%",boxSizing:"border-box",resize:"vertical",padding:13,borderRadius:10,border:"1px solid #2a3b50",background:"#0a1421",color:"#eaf2fb",font:"inherit"}}
      />
      <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}>
        <button type="button" className="btn-secondary" onClick={pasteSharedContent} style={{display:"inline-flex",alignItems:"center",gap:7}}>
          <ClipboardPaste size={16}/> Panodan al
        </button>
        <button type="button" className="btn-secondary" onClick={()=>{setSharedText("");setNotice("");setError("");}}>
          İçeriği temizle
        </button>
      </div>

      {notice && <div className="auth-alert success" style={{marginTop:14}}>{notice}</div>}
      {error && <div className="auth-alert error" style={{marginTop:14}}><AlertTriangle size={16}/>{error}</div>}

      {sharedText.trim() && <div style={{marginTop:18,padding:14,border:"1px solid var(--border, #293344)",borderRadius:12}}>
        <div style={{display:"flex",gap:8,alignItems:"center",fontWeight:700}}>
          {looksLikeUrl ? <Link2 size={16}/> : <FileText size={16}/>}
          {looksLikeUrl ? "Bağlantı alındı" : "Paylaşılan metin alındı"}
        </div>
        <p className="muted" style={{fontSize:13,marginBottom:0}}>
          {looksLikeUrl
            ? "Bağlantı SKORZE AI'ye ulaştı. Ancak Nesine kupon bağlantısının maç listesini dışarıya açtığı doğrulanmadı."
            : "Metin SKORZE AI'ye ulaştı. Kupondaki maçları otomatik tanıma ve her maçı V7 motorunda analiz etme adımı henüz etkin değil."}
        </p>
      </div>}

      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:18}}>
        <ShieldCheck size={16} style={{flexShrink:0}}/>
        <span>SKORZE AI Nesine hesabına giriş yapmaz, kuponu değiştirmez ve bahis yapmaz. Yalnızca senin paylaştığın herkese açık metin veya bağlantıyı alır.</span>
      </div>
      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:10}}>
        <AlertTriangle size={16} style={{flexShrink:0}}/>
        <span>Not: Bu mevcut PWA sürümünde Nesine sayfası uygulamanın içine gömülü değildir. Paylaşım alma altyapısı eklendi; kupon içeriğini maçlara ayırıp otomatik analiz etme ve yerel Android WebView adımı henüz tamamlanmadı.</span>
      </div>
    </section>
  </div>;
}
