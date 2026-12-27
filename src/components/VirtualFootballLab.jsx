import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Database, RefreshCw, ShieldCheck } from "lucide-react";

function readNativeSnapshots() {
  try {
    const bridge = window.SkorzeAndroid;
    if (!bridge?.getNesineCapture) return [];
    const raw = bridge.getNesineCapture();
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn("Nesine snapshot read failed:", error);
    return [];
  }
}

export default function VirtualFootballLab() {
  const [snapshots, setSnapshots] = useState(() => readNativeSnapshots());
  const [message, setMessage] = useState("");
  const latest = snapshots[snapshots.length - 1] || null;
  const captureCount = snapshots.length;
  const visibleChars = useMemo(() => snapshots.reduce((sum, item) => sum + String(item.text || "").length, 0), [snapshots]);

  const openNesine = () => {
    if (window.SkorzeAndroid?.openNesine) {
      setMessage("Nesine açıldı. Sanal Futbol sayfasına gir; bu ekran açıkken görünen sayfa metni otomatik kaydedilir.");
      window.SkorzeAndroid.openNesine();
    } else {
      setMessage("Bu özellik Android uygulamasının yerel köprüsünü gerektirir. Web sürümünde Nesine ekranı okunamaz.");
    }
  };

  const refresh = () => {
    const next = readNativeSnapshots();
    setSnapshots(next);
    setMessage(next.length ? "Telefonda kaydedilmiş sayfa görüntüleri alındı." : "Henüz kaydedilmiş Nesine sayfa verisi bulunmuyor. Nesine'yi açıp sanal futbol ekranını görüntüle.");
  };

  return <div>
    <div className="page-title">
      <div><div className="eyebrow">VIRTUAL FOOTBALL / DATA LAB</div><h1>Sanal Futbol <em>Laboratuvarı.</em></h1><p>Nesine'de senin görüntülediğin sayfa metinlerini kaydet, veri kapsamını doğrula ve sonraki aşamada maç kayıtlarına dönüştür.</p></div>
      <button className="btn-secondary" onClick={refresh}><RefreshCw size={15}/> Verileri yenile</button>
    </div>

    <div className="metrics">
      <article className="metric"><div className="metric-head"><span>Kaydedilen sayfa görüntüsü</span><i><Database size={17}/></i></div><strong>{captureCount}</strong><small>Bu telefonda saklanan değişen ekran içerikleri</small></article>
      <article className="metric"><div className="metric-head"><span>Okunan metin</span><i><Activity size={17}/></i></div><strong>{visibleChars.toLocaleString("tr-TR")}</strong><small>Karakter · ham sayfa metni</small></article>
      <article className="metric"><div className="metric-head"><span>Veri doğrulaması</span><i><ShieldCheck size={17}/></i></div><strong>{latest ? "İnceleme" : "Bekliyor"}</strong><small>Maç ve skor alanları henüz yapılandırılmış kayıt değil</small></article>
    </div>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">VERİ TOPLAMA</span><h2>Nesine bağlantısı</h2></div></div>
      <p className="muted">Nesine, uygulama içinde açılır. Uygulama yalnızca WebView'de gerçekten görüntülenen sayfanın erişilebilir metnini okur. Ekran açıkken yaklaşık 5 saniyede bir değişiklik kontrol edilir. Gizli servis/API, hesap bilgisi veya başka uygulamaların ekranı okunmaz.</p>
      <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:14}}>
        <button className="btn-primary" onClick={openNesine}>Nesine'yi aç <ArrowUpRight size={15}/></button>
        <button className="btn-secondary" onClick={refresh}><RefreshCw size={15}/> Telefonda kayıtlı verileri al</button>
      </div>
      {message && <p className="muted" style={{marginTop:12}}>{message}</p>}
      <div style={{marginTop:16,padding:14,borderRadius:12,background:"rgba(217,119,6,.08)"}}>
        <b style={{display:"flex",gap:8,alignItems:"center"}}><AlertTriangle size={16}/> Önemli doğrulama sınırı</b>
        <p className="muted" style={{marginBottom:0}}>Kaydedilen metin henüz maç, oran veya sonuç olarak doğrulanmış değildir. Bu nedenle otomatik tahmin veya başarı yüzdesi üretilmez. İlk gerçek Nesine ekran örneği incelendikten sonra maç ayıklama kuralları kesinleştirilecektir.</p>
      </div>
    </section>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">SON KAYIT</span><h2>Görüntülenen sayfa içeriği</h2></div><span className="badge">{captureCount} KAYIT</span></div>
      {latest ? <>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}>
          <b>{latest.title || "Nesine sayfası"}</b>
          <small className="muted">{latest.capturedAt ? new Date(latest.capturedAt).toLocaleString("tr-TR") : "Zaman bilgisi yok"}</small>
        </div>
        <small className="muted" style={{wordBreak:"break-all"}}>{latest.url || ""}</small>
        <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:420,overflow:"auto",padding:14,marginTop:12,borderRadius:10,background:"rgba(0,0,0,.18)",fontSize:12,lineHeight:1.5}}>{String(latest.text || "").slice(0,12000)}</pre>
      </> : <div className="empty"><div className="empty-icon"><Database size={25}/></div><h3>Henüz Nesine verisi yok</h3><p>Nesine'yi açıp Sanal Futbol bölümünü görüntüledikten sonra bu ekrana dön ve “Verileri yenile” düğmesine bas.</p></div>}
    </section>
  </div>;
}
