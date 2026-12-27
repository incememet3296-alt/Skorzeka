import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowUpRight, Database, RefreshCw, ShieldCheck, CloudUpload, Target } from "lucide-react";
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

function numberFromOdds(value) {
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n > 1 && n <= 100 ? n : null;
}

function oddsFromLines(lines, start, end, matchLine) {
  const chunk = lines.slice(start, end).join(" | ");
  const explicit = chunk.match(/\b1\s*[:：-]?\s*(\d{1,2}(?:[.,]\d{1,3})?)\s+(?:X|0)\s*[:：-]?\s*(\d{1,2}(?:[.,]\d{1,3})?)\s+2\s*[:：-]?\s*(\d{1,2}(?:[.,]\d{1,3})?)/i);
  if (explicit) {
    const values = explicit.slice(1).map(numberFromOdds);
    if (values.every(Boolean)) return { home: values[0], draw: values[1], away: values[2], raw: explicit[0] };
  }

  const labelled = {};
  for (const line of lines.slice(start, end)) {
    for (const [key, regex] of [
      ["home", /(?:^|\s)1\s*[:：-]\s*(\d{1,2}(?:[.,]\d{1,3})?)/i],
      ["draw", /(?:^|\s)(?:X|0)\s*[:：-]\s*(\d{1,2}(?:[.,]\d{1,3})?)/i],
      ["away", /(?:^|\s)2\s*[:：-]\s*(\d{1,2}(?:[.,]\d{1,3})?)/i]
    ]) {
      const m = line.match(regex);
      if (m) labelled[key] = numberFromOdds(m[1]);
    }
  }
  if (labelled.home && labelled.draw && labelled.away) return { ...labelled, raw: "etiketli 1-X-2" };

  // Some event rows render the three 1-X-2 prices without labels.
  const nums = [...String(matchLine || "").matchAll(/\b\d{1,2}(?:[.,]\d{1,3})\b/g)]
    .map(m => numberFromOdds(m[0])).filter(Boolean);
  if (nums.length >= 3) return { home: nums[nums.length - 3], draw: nums[nums.length - 2], away: nums[nums.length - 1], raw: "satırdaki son üç oran" };
  return null;
}

function parseVirtualMatches(snapshot) {
  const lines = String(snapshot?.text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const found = [];
  const seen = new Set();
  const matchup = /^(.{2,55}?)\s+(?:-|–|—|\bvs\.?\b|\bv\b)\s+(.{2,55}?)(?:\s{2,}|\s+\d{1,2}[.,]\d{1,3}\b|$)/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const m = line.match(matchup);
    if (!m) continue;
    const home = m[1].replace(/[|•·]+$/g, "").trim();
    const away = m[2].replace(/[|•·]+$/g, "").trim();
    if (!home || !away || /^\d+$/.test(home) || /^\d+$/.test(away)) continue;
    if (/^(maç sonucu|sanal futbol|oranlar|canlı|kupon|toplam gol|ilk yarı)/i.test(home)) continue;
    if (/\b\d+\s*[-:]\s*\d+\b/.test(line) && !/\d[.,]\d/.test(line)) continue;

    const key = (home + "|" + away).toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    seen.add(key);
    const odds = oddsFromLines(lines, i, Math.min(lines.length, i + 7), line);
    const sum = odds ? (1 / odds.home) + (1 / odds.draw) + (1 / odds.away) : 0;
    const probabilities = odds && sum > 0 ? {
      home: (1 / odds.home) / sum,
      draw: (1 / odds.draw) / sum,
      away: (1 / odds.away) / sum
    } : null;
    found.push({
      key: hashText(key),
      home,
      away,
      odds,
      probabilities,
      sourceLine: line,
      confidence: odds ? 82 : 45
    });
  }
  return found;
}

function percent(value) {
  return value == null ? "—" : (value * 100).toFixed(1).replace(".", ",") + "%";
}

export default function VirtualFootballLab() {
  const [snapshots, setSnapshots] = useState(() => readNativeSnapshots());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cloudCount, setCloudCount] = useState(0);
  const latest = snapshots[snapshots.length - 1] || null;
  const captureCount = snapshots.length;
  const visibleChars = useMemo(() => snapshots.reduce((sum, item) => sum + String(item.text || "").length, 0), [snapshots]);
  const parsedMatches = useMemo(() => latest ? parseVirtualMatches(latest) : [], [latest]);
  const oddsCount = parsedMatches.filter(match => match.odds).length;

  const openNesine = () => {
    if (window.SkorzeAndroid?.openNesine) {
      setMessage("Nesine açılıyor. Sanal Futbol maç listesini ve oranların göründüğü ekranı aç.");
      window.SkorzeAndroid.openNesine();
    } else {
      setMessage("Bu özellik Android uygulamasının yerel köprüsünü gerektirir. Web sürümünde Nesine ekranı okunamaz.");
    }
  };

  const refresh = () => {
    const next = readNativeSnapshots();
    setSnapshots(next);
    setMessage(next.length ? "Telefonda kaydedilmiş sayfa görüntüleri alındı. Son kayıt için maç ve oran ayrıştırması yapıldı." : "Henüz kayıt yok. Nesine'yi açıp Sanal Futbol sayfasını görüntüle.");
  };

  const uploadAndAnalyze = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData?.user;
      if (!user) throw new Error("Buluta aktarmak ve analiz geçmişini saklamak için önce SKORZE AI hesabına giriş yapmalısın.");
      const local = readNativeSnapshots();
      setSnapshots(local);
      if (!local.length) throw new Error("Aktarılacak Nesine sayfa kaydı bulunamadı.");

      const snapshot = local[local.length - 1];
      const pageText = String(snapshot.text || "").slice(0, 12000);
      if (!pageText.trim()) throw new Error("Son sayfa kaydında okunabilir metin yok.");
      const matches = parseVirtualMatches(snapshot);
      const pageRow = {
        user_id: user.id,
        provider: "nesine",
        game_type: "virtual_football",
        source_url: String(snapshot.url || "").slice(0, 2000),
        page_title: String(snapshot.title || "").slice(0, 300),
        page_text: pageText,
        content_hash: hashText(String(snapshot.url || "") + "|" + pageText),
        captured_at: snapshot.capturedAt && !Number.isNaN(Date.parse(snapshot.capturedAt)) ? new Date(snapshot.capturedAt).toISOString() : new Date().toISOString(),
        parse_status: matches.length ? (matches.some(m => m.odds) ? "parsed" : "needs_review") : "needs_review",
        parser_version: "nesine-visible-parser-v1",
        parse_payload: { capture_method: "visible_webview_text", parsed_match_count: matches.length, parsed_odds_count: matches.filter(m => m.odds).length }
      };
      const { error: pageError } = await supabase.from("virtual_page_snapshots").upsert(pageRow, { onConflict: "user_id,content_hash" });
      if (pageError) throw pageError;

      let saved = 0;
      for (const match of matches.filter(m => m.odds && m.probabilities)) {
        const { data: matchRow, error: matchError } = await supabase.from("virtual_match_records").upsert({
          user_id: user.id,
          provider: "nesine",
          game_type: "virtual_football",
          provider_match_key: match.key,
          home_label: match.home,
          away_label: match.away,
          status: "unknown",
          source_url: String(snapshot.url || ""),
          source_payload: { source_line: match.sourceLine, parser_version: "nesine-visible-parser-v1" },
          parse_confidence: match.confidence,
          data_quality: "partial"
        }, { onConflict: "user_id,provider,game_type,provider_match_key" }).select("id").single();
        if (matchError) throw matchError;

        const oddsRows = [
          ["1x2", "home", match.odds.home, match.probabilities.home],
          ["1x2", "draw", match.odds.draw, match.probabilities.draw],
          ["1x2", "away", match.odds.away, match.probabilities.away]
        ].map(([market_key, selection_key, odds, implied_probability]) => ({
          user_id: user.id, virtual_match_id: matchRow.id, market_key, selection_key, odds, implied_probability,
          source_payload: { source: "visible_nesine_page", parser_version: "nesine-visible-parser-v1" }
        }));
        const { error: oddsError } = await supabase.from("virtual_odds_snapshots").insert(oddsRows);
        if (oddsError) throw oddsError;

        const { error: predictionError } = await supabase.from("virtual_predictions").insert({
          user_id: user.id,
          virtual_match_id: matchRow.id,
          model_version: "vf-market-implied-v1",
          model_family: "market_implied_baseline",
          probabilities: match.probabilities,
          top_scores: [],
          features: { odds: match.odds, method: "1/odds normalized to 100%", not_a_rng_prediction: true },
          training_cutoff: new Date().toISOString(),
          is_pre_match: true
        });
        if (predictionError) throw predictionError;
        saved += 1;
      }
      setCloudCount(local.length);
      setMessage(matches.length
        ? `${matches.length} maç adayı bulundu; ${saved} maçın 1-X-2 oranları ve oranlardan türetilen olasılıkları kaydedildi. Bunlar bağımsız RNG sonucunu kesin tahmin etmez.`
        : "Sayfa buluta kaydedildi ancak tanınan maç satırı bulunamadı. Sayfa düzeni için örnek ekran/metin gerekiyor.");
    } catch (error) {
      setMessage(error?.message || "Veri ayrıştırma veya bulut kaydı başarısız oldu.");
    } finally {
      setBusy(false);
    }
  };

  return <div>
    <div className="page-title">
      <div><div className="eyebrow">VIRTUAL FOOTBALL / DATA LAB</div><h1>Sanal Futbol <em>Laboratuvarı.</em></h1><p>Nesine ekranındaki maç satırlarını ve görünen 1-X-2 oranlarını ayrıştır; oranlardan türetilen olasılıkları arşivle.</p></div>
      <button className="btn-secondary" onClick={refresh}><RefreshCw size={15}/> Verileri yenile</button>
    </div>

    <div className="metrics">
      <article className="metric"><div className="metric-head"><span>Yerel sayfa kaydı</span><i><Database size={17}/></i></div><strong>{captureCount}</strong><small>Bu telefonda saklanan değişen sayfalar</small></article>
      <article className="metric"><div className="metric-head"><span>Okunan metin</span><i><Activity size={17}/></i></div><strong>{visibleChars.toLocaleString("tr-TR")}</strong><small>Karakter · ham sayfa metni</small></article>
      <article className="metric"><div className="metric-head"><span>Oranı çözümlenen</span><i><Target size={17}/></i></div><strong>{oddsCount}</strong><small>Son sayfada 1-X-2 oranı bulunan maç</small></article>
    </div>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">VERİ TOPLAMA + AYRIŞTIRMA</span><h2>Nesine bağlantısı</h2></div></div>
      <p className="muted">Uygulama yalnızca WebView'de gerçekten görüntülenen metni okur. Son sayfada maç eşleşmelerini ve 1-X-2 oranlarını ayıklamaya çalışır. Oranlar bulunursa bahis marjı normalize edilerek piyasa olasılığı hesaplanır; bu, RNG sonucunu bildiği anlamına gelmez.</p>
      <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:14}}>
        <button className="btn-primary" onClick={openNesine}>Nesine'yi aç <ArrowUpRight size={15}/></button>
        <button className="btn-secondary" onClick={uploadAndAnalyze} disabled={busy || !captureCount}>{busy ? "Ayrıştırılıyor..." : "Oranları çözümle ve kaydet"} <CloudUpload size={15}/></button>
      </div>
      {message && <p className="muted" style={{marginTop:12}}>{message}</p>}
      <div style={{marginTop:16,padding:14,borderRadius:12,background:"rgba(217,119,6,.08)"}}>
        <b style={{display:"flex",gap:8,alignItems:"center"}}><AlertTriangle size={16}/> Önemli sınır</b>
        <p className="muted" style={{marginBottom:0}}>Sanal futbol sonuçları RNG ile belirleniyorsa geçmiş skorlar sonraki bağımsız sonucu garanti etmez. Bu sürüm oranları okur, piyasa olasılığını hesaplar ve zaman damgalı geçmiş oluşturur; gerçek tahmin başarısı ancak yeterli maç sonucu ile ileriye dönük test edilerek ölçülebilir.</p>
      </div>
    </section>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">AYRIŞTIRILAN MAÇLAR</span><h2>Oran ve olasılık analizi</h2></div><span className="badge">{parsedMatches.length} MAÇ ADAYI</span></div>
      {parsedMatches.length ? <div style={{display:"grid",gap:12}}>
        {parsedMatches.map(match => <article key={match.key} style={{padding:14,borderRadius:12,background:"rgba(255,255,255,.035)",border:"1px solid rgba(255,255,255,.08)"}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
            <b>{match.home} – {match.away}</b>
            <small className="muted">Eşleşme güveni: %{match.confidence}</small>
          </div>
          {match.odds ? <>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8,marginTop:12}}>
              {[["1",match.odds.home,match.probabilities.home],["X",match.odds.draw,match.probabilities.draw],["2",match.odds.away,match.probabilities.away]].map(([label,odd,prob]) => <div key={label} style={{padding:10,borderRadius:9,background:"rgba(255,255,255,.045)",textAlign:"center"}}>
                <small className="muted">{label}</small><div style={{fontSize:18,fontWeight:700}}>{odd}</div><small>{percent(prob)}</small>
              </div>)}
            </div>
            <small className="muted" style={{display:"block",marginTop:8}}>Oranlardan normalize edilmiş 1-X-2 olasılığı · {match.odds.raw}</small>
          </> : <p className="muted" style={{margin:"8px 0 0"}}>Maç satırı bulundu ancak 1-X-2 oranları güvenilir biçimde eşleştirilemedi. Tahmin üretilmedi.</p>}
        </article>)}
      </div> : <div className="empty"><div className="empty-icon"><Target size={25}/></div><h3>Henüz ayrıştırılmış maç yok</h3><p>Önce Nesine'de Sanal Futbol maç listesini ve oranların bulunduğu bölümü ekranda aç. Ardından “Veriyi yakala” ve bu ekranda “Verileri yenile” adımlarını uygula.</p></div>}
    </section>

    <section className="surface" style={{marginTop:18,padding:20}}>
      <div className="section-head"><div><span className="eyebrow">SON KAYIT</span><h2>Görüntülenen sayfa içeriği</h2></div><span className="badge">{captureCount} KAYIT</span></div>
      {latest ? <>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}>
          <b>{latest.title || "Nesine sayfası"}</b>
          <small className="muted">{latest.capturedAt ? new Date(latest.capturedAt).toLocaleString("tr-TR") : "Zaman bilgisi yok"}</small>
        </div>
        <small className="muted" style={{wordBreak:"break-all"}}>{latest.url || ""}</small>
        <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:320,overflow:"auto",padding:14,marginTop:12,borderRadius:10,background:"rgba(0,0,0,.18)",fontSize:12,lineHeight:1.5}}>{String(latest.text || "").slice(0,12000)}</pre>
      </> : <div className="empty"><div className="empty-icon"><Database size={25}/></div><h3>Henüz Nesine verisi yok</h3><p>Nesine'yi açıp Sanal Futbol bölümünü görüntüledikten sonra bu ekrana dön ve “Verileri yenile” düğmesine bas.</p></div>}
    </section>
  </div>;
}
