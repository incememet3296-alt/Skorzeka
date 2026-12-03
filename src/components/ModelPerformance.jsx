import { useEffect, useMemo, useState } from "react";
import { Activity, AlertCircle, BarChart3, CheckCircle2, Database, Gauge, ShieldCheck, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./model-performance.css";

function scoreGroups(rows) {
  const grouped = new Map();
  for (const row of rows || []) {
    const key = String(row.analysis_run_id) + ":" + row.market;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  const results = [];
  for (const [key, items] of grouped) {
    const expected = items[0]?.market === "1x2" ? 3 : 2;
    if (items.length !== expected || items.some(item => !item.result)) continue;
    const won = items.filter(item => item.result === "won");
    if (won.length !== 1) continue;
    const topPrediction = [...items].sort((a,b) => Number(b.probability) - Number(a.probability))[0];
    const brier = items.reduce((sum, item) => {
      const p = Number(item.probability) / 100;
      const actual = item.result === "won" ? 1 : 0;
      return sum + Math.pow(p - actual, 2);
    }, 0) / items.length;
    const selectedProbability = Math.max(0.0001, Number(won[0].probability) / 100);
    results.push({ key, market: items[0].market, correct: topPrediction.selection === won[0].selection, brier, logLoss: -Math.log(selectedProbability), created_at: items[0].created_at });
  }
  return results;
}

export default function ModelPerformance({ isAdmin = false }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [backtest, setBacktest] = useState(null);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestError, setBacktestError] = useState("");

  const runBacktest = async () => {
    setBacktestLoading(true); setBacktestError("");
    try {
      const { data, error } = await supabase.functions.invoke("skorzeka-backtest", { body: { limit: 250 } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setBacktest(data);
    } catch (e) { setBacktestError(e.message || "Geriye dönük test çalıştırılamadı."); }
    finally { setBacktestLoading(false); }
  };

  useEffect(() => {
    let active = true;
    supabase.from("predictions")
      .select("analysis_run_id,market,selection,probability,result,created_at")
      .not("result", "is", null)
      .order("created_at", { ascending: false })
      .limit(5000)
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) setError(queryError.message);
        else setRows(data || []);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const metrics = useMemo(() => {
    const groups = scoreGroups(rows);
    const average = field => groups.length ? groups.reduce((sum, item) => sum + item[field], 0) / groups.length : null;
    const byMarket = ["1x2", "total_goals", "btts"].map(market => {
      const items = groups.filter(item => item.market === market);
      return { market, count: items.length, brier: items.length ? items.reduce((sum, item) => sum + item.brier, 0) / items.length : null, logLoss: items.length ? items.reduce((sum, item) => sum + item.logLoss, 0) / items.length : null };
    });
    return { count: groups.length, accuracy: groups.length ? groups.filter(item => item.correct).length / groups.length * 100 : null, brier: average("brier"), logLoss: average("logLoss"), byMarket, recent: groups.slice(0,8) };
  }, [rows]);

  const marketName = value => ({ "1x2": "Maç sonucu (1X2)", total_goals: "2,5 gol alt/üst", btts: "Karşılıklı gol" }[value] || value);
  const fmt = value => value === null || value === undefined ? "—" : Number(value).toFixed(3);
  return <div className="model-performance">
    <div className="mp-heading"><div><span className="eyebrow">MODEL GOVERNANCE / 05</span><h1>Model <em>performansı.</em></h1><p>Tahminleri yalnızca gerçek maç sonuçları geldikten sonra değerlendirir. Bekleyen tahminler başarı oranına dahil edilmez.</p></div></div>
    {error && <div className="mp-error"><AlertCircle size={16}/>{error}</div>}
    <div className="mp-metrics">
      <article><span>Doğrulanmış analiz</span><b>{loading ? "…" : metrics.count}</b><small>Sonucu açıklanmış tahmin grubu</small><Database/></article>
      <article><span>Başarı oranı</span><b>{loading ? "…" : metrics.accuracy === null ? "—" : "%" + metrics.accuracy.toFixed(1)}</b><small>En yüksek olasılıklı seçimin gerçekleşme oranı</small><TargetIcon/></article>
      <article><span>Brier skoru</span><b>{loading ? "…" : fmt(metrics.brier)}</b><small>Düşük değer daha iyi · çok sınıflı olasılık hatası</small><Gauge/></article>
      <article><span>Log Loss</span><b>{loading ? "…" : fmt(metrics.logLoss)}</b><small>Düşük değer daha iyi · doğru sonuca verilen olasılık</small><BarChart3/></article>
    </div>
    {isAdmin && <section className="surface mp-backtest">
      <div className="mp-section-title"><div><span className="eyebrow">KRONOLOJİK MODEL TESTİ</span><h2>Geçmiş maçlarda yeniden dene</h2><p>Modeli geçmiş maçlara, her maçın öncesinde bilinen verilerle uygular. Test sonuçları mevcut tahmin arşivinden ayrı tutulur.</p></div>
        <button className="btn-secondary" onClick={runBacktest} disabled={backtestLoading}><RefreshCw size={15} className={backtestLoading?"mp-spin":""}/>{backtestLoading?"Test ediliyor...":"Geriye dönük test"}</button>
      </div>
      {backtestError && <div className="mp-error"><AlertCircle size={15}/>{backtestError}</div>}
      {backtest && <><div className="mp-backtest-meta">{backtest.tested_matches} maç test edildi · {backtest.skipped_insufficient_history} maç yetersiz geçmiş nedeniyle atlandı · {backtest.historical_matches_processed} geçmiş kayıt tarandı · takım başına en az {backtest.min_history} maç · %{Math.round(backtest.model_weight*100)} takım / %{100-Math.round(backtest.model_weight*100)} lig</div>
        <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Model pazarı</th><th>Örneklem</th><th>Doğruluk</th><th>Brier</th><th>Log Loss</th><th>Lig baz Brier</th></tr></thead><tbody>
          {[["Maç sonucu (1X2)",backtest.markets.one_x_two,backtest.league_baseline.one_x_two],["2,5 gol alt/üst",backtest.markets.over_under_2_5,backtest.league_baseline.over_under_2_5],["Karşılıklı gol",backtest.markets.both_teams_to_score,backtest.league_baseline.both_teams_to_score]].map(([name,item,baseline])=><tr key={name}><td>{name}</td><td>{item?.samples ?? "—"}</td><td>{item ? "%" + item.accuracy : "—"}</td><td>{item?.brier ?? "—"}</td><td>{item?.log_loss ?? "—"}</td><td>{baseline?.brier ?? "—"}</td></tr>)}
        </tbody></table></div>
        <div className="mp-backtest-meta">Lig baz çizgisi, aynı ligdeki geçmiş maçların ortalama gol dağılımını kullanır. Brier ve Log Loss değerleri düştükçe tahmin kalitesi artar.</div>
        {backtest.markets.one_x_two?.reliability?.length > 0 && <div className="mp-reliability">
          <b>1X2 olasılık kalibrasyonu</b>
          <small>Modelin verdiği olasılık aralığı ile gerçekleşen sonuçların oranı</small>
          <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Olasılık aralığı</th><th>Örnek</th><th>Ortalama olasılık</th><th>Gerçekleşme</th></tr></thead><tbody>
            {backtest.markets.one_x_two.reliability.map(bin=><tr key={bin.range}><td>{bin.range}</td><td>{bin.count}</td><td>%{bin.mean_probability}</td><td>%{bin.actual_rate}</td></tr>)}
          </tbody></table></div>
        </div>}
        <small className="mp-backtest-note">{backtest.note}</small>
      </>}
    </section>}
    <section className="surface mp-surface">
      <div className="mp-section-title"><div><span className="eyebrow">GERÇEK SONUÇLAR</span><h2>Pazar bazında model kalitesi</h2></div><span className="mp-sample">{metrics.count} doğrulanmış grup</span></div>
      <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Analiz türü</th><th>Örneklem</th><th>Brier</th><th>Log Loss</th></tr></thead><tbody>{metrics.byMarket.map(item => <tr key={item.market}><td>{marketName(item.market)}</td><td>{item.count}</td><td>{fmt(item.brier)}</td><td>{fmt(item.logLoss)}</td></tr>)}</tbody></table></div>
      {!loading && metrics.count === 0 && <div className="mp-empty"><ShieldCheck size={24}/><b>Henüz doğrulanmış tahmin yok</b><p>Skorzeka tahminleri kaydetmeye başladı. Maçlar tamamlanıp sonuçlar güncellendikçe bu bölüm otomatik dolacak.</p></div>}
      {metrics.count > 0 && <div className={`mp-note ${metrics.count < 100 ? "mp-note-warning" : ""}`}><CheckCircle2 size={15}/> {metrics.count < 100 ? "Örneklem henüz küçük. Bu sonuçlar ön değerlendirmedir; 100+ doğrulanmış grup oluşmadan model başarısı kesin kabul edilmemelidir." : "Yalnızca sonuçla eşleşmiş eksiksiz tahmin grupları hesaplandı."}</div>}
    </section>
    <div className="mp-principles"><div><Activity/><b>Kronolojik test</b><small>Gelecekteki sonuçlar geçmiş tahminlere karıştırılmaz.</small></div><div><Gauge/><b>Olasılık kalibrasyonu</b><small>%70 denilen olayların uzun vadede yaklaşık %70 gerçekleşmesi hedeflenir.</small></div><div><ShieldCheck/><b>Şeffaf örneklem</b><small>Örneklem sayısı artmadan yüksek başarı iddiası gösterilmez.</small></div></div>
  </div>;
}

function TargetIcon() {
  return <Activity/>;
}