import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { AlertTriangle, ArrowUpRight, BrainCircuit, CalendarClock, CheckCircle2, Database, Search, ShieldCheck } from "lucide-react";

const localDateTime = () => {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000);
  date.setMinutes(0, 0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function ExternalMatchAnalyzer({ initialMatch = null }) {
  const [home, setHome] = useState(initialMatch?.home_team || "");
  const [away, setAway] = useState(initialMatch?.away_team || "");
  const [competition, setCompetition] = useState(initialMatch?.competition || "");
  const [country, setCountry] = useState(initialMatch?.country || "");
  const [kickoff, setKickoff] = useState(() => initialMatch?.kickoff_at ? new Date(new Date(initialMatch.kickoff_at).getTime() - new Date(initialMatch.kickoff_at).getTimezoneOffset() * 60000).toISOString().slice(0,16) : localDateTime());
  useEffect(() => {
    if (!initialMatch) return;
    setHome(initialMatch.home_team || "");
    setAway(initialMatch.away_team || "");
    setCompetition(initialMatch.competition || "");
    setCountry(initialMatch.country || "");
    if (initialMatch.kickoff_at) {
      const d = new Date(initialMatch.kickoff_at);
      setKickoff(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16));
    }
  }, [initialMatch]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState("");

  const probabilityRows = useMemo(() => {
    if (!result?.probabilities) return [];
    const p = result.probabilities;
    return [
      ["Ev sahibi", p.home_win], ["Beraberlik", p.draw], ["Deplasman", p.away_win],
      ["2,5 gol üst", p.over_2_5], ["2,5 gol alt", p.under_2_5],
      ["Karşılıklı gol var", p.btts_yes], ["Karşılıklı gol yok", p.btts_no],
      ["İlk yarı gol", p.first_half_goal], ["İlk yarı golsüz", p.first_half_no_goal]
    ].filter(row => Number.isFinite(Number(row[1])));
  }, [result]);

  const analyze = async (event) => {
    event.preventDefault();
    setBusy(true); setError(""); setNotice(""); setResult(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("skorzeka-external-match-analyze", {
        body: {
          home_team: home.trim(),
          away_team: away.trim(),
          competition: competition.trim(),
          country: country.trim(),
          kickoff_at: new Date(kickoff).toISOString()
        }
      });
      if (invokeError) throw invokeError;
      if (!data?.success) throw new Error(data?.error || "Maç analiz edilemedi.");
      setResult(data);
      setNotice(data.notice || "Analiz kaydedildi.");
    } catch (err) {
      setError(err?.message || "Dışarıdan maç analizi tamamlanamadı.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="external-match-page">
    <div className="page-title">
      <div><div className="eyebrow">MATCH DISCOVERY / V7 ENGINE</div><h1>Dışarıdan maç <em>analizi.</em></h1>
        <p>Maç SKORZE AI fikstüründe bulunmasa bile takım, lig ve tarih bilgisiyle kaynaklarda ara; bulunursa doğrula, bulunamazsa mevcut takım geçmişiyle kontrollü analiz yap.</p>
      </div>
    </div>
    <section className="surface" style={{ padding: 22, marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <div className="feature-icon"><Search size={19}/></div>
        <div><b>Karşılaşmayı bul ve analiz et</b><div className="muted" style={{ fontSize: 13 }}>Önce OpenFoot, uygun liglerde OpenLigaDB kontrol edilir.</div></div>
      </div>
      <form onSubmit={analyze} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
        <label className="field-label">EV SAHİBİ TAKIM
          <input value={home} onChange={e=>setHome(e.target.value)} placeholder="Örn. Galatasaray" minLength={2} maxLength={100} required/>
        </label>
        <label className="field-label">DEPLASMAN TAKIMI
          <input value={away} onChange={e=>setAway(e.target.value)} placeholder="Örn. Fenerbahçe" minLength={2} maxLength={100} required/>
        </label>
        <label className="field-label">LİG / KUPA
          <input value={competition} onChange={e=>setCompetition(e.target.value)} placeholder="Örn. Süper Lig" minLength={2} maxLength={100} required/>
        </label>
        <label className="field-label">ÜLKE / BÖLGE (İSTEĞE BAĞLI)
          <input value={country} onChange={e=>setCountry(e.target.value)} placeholder="Örn. Türkiye" maxLength={80}/>
        </label>
        <label className="field-label">MAÇ TARİHİ VE SAATİ
          <input type="datetime-local" value={kickoff} onChange={e=>setKickoff(e.target.value)} required/>
        </label>
        <div style={{ display: "flex", alignItems: "end" }}>
          <button className="btn-primary" type="submit" disabled={busy} style={{ width: "100%", justifyContent: "center" }}>
            {busy ? "Kaynaklar taranıyor ve analiz ediliyor..." : "Maçı bul ve V7 ile analiz et"} <ArrowUpRight size={16}/>
          </button>
        </div>
      </form>
      {error && <div className="auth-alert error" style={{ marginTop: 14 }}><AlertTriangle size={16}/>{error}</div>}
      <div className="muted" style={{ display: "flex", gap: 8, alignItems: "start", marginTop: 14, fontSize: 12 }}>
        <ShieldCheck size={16}/><span>Yalnızca izinli veri kaynakları kullanılır. Kaynakta bulunmayan takım/oyuncu istatistikleri uydurulmaz.</span>
      </div>
    </section>

    {result && <div style={{ display: "grid", gap: 16 }}>
      <section className="surface" style={{ padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div><div className="eyebrow">ANALİZ TAMAMLANDI</div><h2 style={{ margin: "6px 0" }}>{result.match?.home} – {result.match?.away}</h2><p className="muted" style={{ margin: 0 }}>{competition} · {new Date(kickoff).toLocaleString("tr-TR")}</p></div>
          <span className={result.fixture_verified ? "badge success" : "badge warning"}>{result.fixture_verified ? "KAYNAKTA DOĞRULANDI" : "MANUEL FİKSTÜR / KISITLI VERİ"}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 10, marginTop: 18 }}>
          {probabilityRows.map(([label, value]) => <div key={label} style={{ padding: 13, border: "1px solid var(--border, #293344)", borderRadius: 12 }}>
            <div className="muted" style={{ fontSize: 12 }}>{label}</div><strong style={{ display: "block", fontSize: 25, marginTop: 5 }}>{Number(value).toFixed(1)}%</strong>
          </div>)}
        </div>
      </section>
      <section className="surface" style={{ padding: 22 }}>
        <div style={{ display: "flex", gap: 9, alignItems: "center" }}><Database size={18}/><h3 style={{ margin: 0 }}>Veri kapsamı ve kaynak kontrolü</h3></div>
        <p className="muted">Veri kapsamı: <b>{result.data_coverage ?? 0}/100</b>. Bu değer tahminin tutma olasılığı değildir; yalnızca analizde kullanılabilen geçmiş veri miktarını anlatır.</p>
        {result.source_checks?.map((item, index) => <div key={item.source + index} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border, #293344)", flexWrap: "wrap" }}>
          <b>{item.source}</b><span className="muted">{item.status}{item.records_checked !== undefined ? " · " + item.records_checked + " kayıt kontrol edildi" : ""}</span>
        </div>)}
        <div className="muted" style={{ marginTop: 12, fontSize: 13 }}>{notice}</div>
      </section>
    </div>}
  </div>;
}
