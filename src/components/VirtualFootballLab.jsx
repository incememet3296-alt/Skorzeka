import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Database, RefreshCw, ShieldCheck, CloudUpload } from "lucide-react";
import { supabase } from "../lib/supabase";

function readNativeSnapshots() {
  try {
    const bridge = window.SkorzeAndroid;
    if (!bridge?.getNesineCapture) return [];
    const parsed = JSON.parse(bridge.getNesineCapture() || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn("Nesine snapshot read failed:", error);
    return [];
  }
}

function hashText(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export default function VirtualFootballLab() {
  const [snapshots, setSnapshots] = useState(() => readNativeSnapshots());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cloudCount, setCloudCount] = useState(0);
  const latest = snapshots[snapshots.length - 1] || null;
  const captureCount = snapshots.length;
  const visibleChars = useMemo(() => snapshots.reduce((sum, item) => sum + String(item.text || "").length, 0), [snapshots]);

  const openNesine = () => {
    if (window.SkorzeAndroid?.openNesine) {
      setMessage("Nesine açılıyor. Sanal Futbol sayfasına gir; uygulama ekranda görünen metni kaydedecek.");
      window.SkorzeAndroid.openNesine();
    } else {
      setMessage("Bu özellik Android uygulamasının yerel köprüsünü gerektirir. Web sürümünde Nesine ekranı okunamaz.");
    }
  };

  const refresh = () => {
    const next = readNativeSnapshots();
    setSnapshots(next);
    setMessage(next.length ? "Telefonda kaydedilmiş sayfa görüntüleri alındı." : "Henüz kayıt yok. Nesine'yi açıp Sanal Futbol sayfasını görüntüle.");
  };

  const uploadSnapshots = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData?.user;
      if (!user) throw new Error("Buluta aktarmak için önce SKORZE AI hesabına giriş yapmalısın.");
      const local = readNativeSnapshots();
      setSnapshots(local);
      if (!local.length) throw new Error("Aktarılacak Nesine sayfa kaydı bulunamadı.");
      const rows = local.map((item) => {
        const pageText = String(item.text || "").slice(0, 12000);
        const sourceUrl = String(item.url || "");
        return {
          user_id: user.id,
          provider: "nesine",
          game_type: "virtual_football",
          source_url: sourceUrl.slice(0, 2000),
          page_title: String(item.title || "").slice(0, 300),
          page_text: pageText,
          content_hash: hashText(sourceUrl + "|" + pageText),
          captured_at: item.capturedAt && !Number.isNaN(Date.parse(item.capturedAt)) ? new Date(item.capturedAt).toISOString() : new Date().toISOString(),
          parse_status: "raw_unparsed",
          parser_version: "raw-capture-v1",
          parse_payload: { capture_method: "visible_webview_text", source: "user_opened_nesine_page" }
        };
      }).filter(row => row.page_text.trim());
      if (!rows.length) throw new Error("Sayfalarda aktarılabilir metin bulunamadı.");
      const { error } = await supabase.from("virtual_page_snapshots").upsert(rows, { onConflict: "user_id,content_hash", ignoreDuplicates: true });
      if (error) throw error;
      setCloudCount(rows.length);
      setMessage(rows.length + " sayfa kaydı güvenli hesabına aktarıldı. Kayıtlar henüz ham veridir; maç ve oran olarak doğrulanmadan tahmin motoruna alınmayacak.");
    } catch (error) {
      setMessage(error?.message || "Bulut aktarımı başarısız oldu.");
    } finally {
      setBusy(false);
    }
  };

  return <div>
    <div className="page-title">
      <div><div className="eyebrow">VIRTUAL FOOTBALL / DATA LAB</div><h1>Sanal Futbol <em>Laboratuvarı.</em></h1><p>Nesine'de görüntülediğin sanal futbol sayfalarını kaydet. Ham veriyi doğrulamadan tahmin üretme.</p></div>
      <button className="btn-secondary" onClick={refresh}><RefreshCw size={15}/> Verileri yenile</button>
    </div>

    <div className="metrics">
      <article className="metric"><div className="metric-head"><span>Yerel sayfa kaydı</span><i><Database size={17}/></i></div><strong>{captureCount}</strong><small>Bu telefonda saklanan değişen sayfalar</small></article>
      <article className="metric"><div className="metric-head"><span>Okunan metin</span><i><Activity size={17}/></i></div><strong>{visibleChars.toLocaleString("tr-TR")}</strong><small>Karakter · ham sayfa metni</small></article>
      <article className="metric"><div className="metric-head"><span>Bulut aktarımı</span><i><CloudUpload size={17}/></i></div><strong>{cloudCount || "—"}</strong><small>Son aktarım denemesindeki kayıt sayısı</small></article>
    </div>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">VERİ TOPLAMA</span><h2>Nesine bağlantısı</h2></div></div>
      <p className="muted">Nesine uygulama içinde açılır. Yalnızca WebView'de görüntülenen ve sayfanın erişilebilir metninde bulunan içerik okunur. Ekran açıkken 5 saniyede bir değişiklik kontrol edilir. Gizli API, çerez, şifre veya başka uygulamaların ekranı okunmaz.</p>
      <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:14}}>
        <button className="btn-primary" onClick={openNesine}>Nesine'yi aç <ArrowUpRight size={15}/></button>
        <button className="btn-secondary" onClick={uploadSnapshots} disabled={busy || !captureCount}>{busy ? "Aktarılıyor..." : "Kayıtları güvenli buluta aktar"} <CloudUpload size={15}/></button>
      </div>
      {message && <p className="muted" style={{marginTop:12}}>{message}</p>}
      <div style={{marginTop:16,padding:14,borderRadius:12,background:"rgba(217,119,6,.08)"}}>
        <b style={{display:"flex",gap:8,alignItems:"center"}}><AlertTriangle size={16}/> Veri doğrulama kuralı</b>
        <p className="muted" style={{marginBottom:0}}>Bu aşamada sayfa metinleri ham kayıt olarak saklanır. Maç, skor veya oran alanları doğrulanmadan eğitim ve tahmin hesabına alınmaz. Böylece yanlış okunan metinler modeli kirletmez.</p>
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
