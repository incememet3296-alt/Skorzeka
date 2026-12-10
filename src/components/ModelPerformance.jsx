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
  const [failures, setFailures] = useState([]);
  const [learning, setLearning] = useState([]);

  const runBacktest = async () => {
    setBacktestLoading(true); setBacktestError("");
    try {
      const offsets = [84, 89, 94, 99, 104, 109, 114, 119];
      const batches = [];
      for (const offset of offsets) {
        const { data, error } = await supabase.functions.invoke("skorzeka-backtest-v7", {
          body: { window_size: 120, batch_size: 5, offset }
        });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        batches.push(data);
      }
      const combine = (group, market) => {
        const values = batches.map(batch => batch[group]?.[market]).filter(item => item?.samples);
        const samples = values.reduce((sum, item) => sum + item.samples, 0);
        if (!samples) return null;
        return {
          samples,
          accuracy: values.reduce((sum, item) => sum + item.accuracy * item.samples, 0) / samples,
          brier: values.reduce((sum, item) => sum + item.brier * item.samples, 0) / samples,
          log_loss: values.reduce((sum, item) => sum + item.log_loss * item.samples, 0) / samples
        };
      };
      setBacktest({
        training_matches: 84, validation_matches: 36,
        first_half_validation: {
          available_samples: batches.reduce((sum, batch) => sum + Number(batch.first_half_validation?.available_samples || 0), 0),
          minimum_samples_for_calibration: 100
        },
        selection_status: "current_season_form",
        markets: {
          one_x_two: combine("v7", "one_x_two"),
          over_under_2_5: combine("v7", "over_under_2_5"),
          both_teams_to_score: combine("v7", "both_teams_to_score"),
          first_half_over_0_5: combine("v7", "first_half_over_0_5")
        },
        league_baseline: {
          one_x_two: combine("league_baseline", "one_x_two"),
          over_under_2_5: combine("league_baseline", "over_under_2_5"),
          both_teams_to_score: combine("league_baseline", "both_teams_to_score"),
          first_half_over_0_5: combine("league_baseline", "first_half_over_0_5")
        },
        note: "120 maçlık kronolojik pencerenin son 36 maçı, her maçtan önceki aynı lig geçmişiyle ayrı ayrı test edildi. Sonuçlar küçük örneklemli ön kontroldür; 100+ doğrulama maçı oluşmadan kesin model başarısı sayılmaz."
      });
    } catch (e) { setBacktestError(e.message || "Geriye dönük test çalıştırılamadı."); }
    finally { setBacktestLoading(false); }
  };

  useEffect(() => {
    let active = true;
    async function loadCurrentSeason() {
      try {
        const { data: leagues, error: leagueError } = await supabase
          .from("leagues").select("id,season").eq("is_active", true);
        if (leagueError) throw leagueError;
        const seasonRanges = (leagues || []).map(league => {
          const match = String(league.season || new Date().getUTCFullYear()).match(/(20\d{2})/);
          const year = match ? Number(match[1]) : new Date().getUTCFullYear();
          return { id: league.id, start: new Date(Date.UTC(year, 6, 1)).toISOString(), end: new Date(Date.UTC(year + 1, 6, 1)).toISOString() };
        });
        const matchResults = await Promise.all(seasonRanges.map(range =>
          supabase.from("matches").select("id,league_id,kickoff_at")
            .eq("league_id", range.id).eq("status", "finished")
            .gte("kickoff_at", range.start).lt("kickoff_at", range.end).limit(1500)
        ));
        const matchIds = [];
        for (const result of matchResults) {
          if (result.error) throw result.error;
          matchIds.push(...(result.data || []).map(match => match.id));
        }
        const earliestStart = seasonRanges.length ? seasonRanges.map(range => range.start).sort()[0] : new Date().toISOString();
        const { data: currentRuns, error: runError } = matchIds.length
          ? await supabase.from("analysis_runs").select("id,match_id,created_at")
              .eq("model_name", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic")
              .in("match_id", matchIds).eq("status", "completed").order("created_at", { ascending: false })
          : { data: [], error: null };
        if (runError) throw runError;
        const seenMatches = new Set();
        const runIds = [];
        for (const run of currentRuns || []) {
          if (!seenMatches.has(run.match_id)) { seenMatches.add(run.match_id); runIds.push(run.id); }
        }
        const [predictionResult, failureResult, learningResult] = await Promise.all([
          runIds.length
            ? supabase.from("predictions").select("analysis_run_id,market,selection,probability,result,created_at")
                .in("analysis_run_id", runIds).not("result", "is", null)
                .order("created_at", { ascending: false }).limit(5000)
            : Promise.resolve({ data: [], error: null }),
          supabase.from("prediction_failure_reports")
            .select("prediction_id,league_id,home_team,away_team,kickoff_at,market,selection,probability,review_reason,review_details,model_name")
            .eq("model_name", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic")
            .gte("kickoff_at", earliestStart).lt("kickoff_at", new Date().toISOString())
            .order("kickoff_at", { ascending: false }).limit(100),
          isAdmin
            ? supabase.from("model_learning_snapshots").select("*").eq("model_name", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic").order("evaluated_at", { ascending: false }).limit(20)
            : Promise.resolve({ data: [], error: null })
        ]);
        if (predictionResult.error) throw predictionResult.error;
        if (failureResult.error) throw failureResult.error;
        if (learningResult.error) throw learningResult.error;
        const seasonStartByLeague = new Map(seasonRanges.map(range => [range.id, range]));
        const currentFailures = (failureResult.data || []).filter(item => {
          const range = seasonStartByLeague.get(item.league_id);
          const time = new Date(item.kickoff_at).getTime();
          return range && time >= new Date(range.start).getTime() && time < new Date(range.end).getTime();
        });
        if (!active) return;
        setRows(predictionResult.data || []);
        setFailures(currentFailures);
        setLearning(learningResult.data || []);
      } catch (e) {
        if (active) setError(e.message || "Bu sezonun model verileri alınamadı.");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadCurrentSeason();
    return () => { active = false; };
  }, [isAdmin]);

  const metrics = useMemo(() => {
    const groups = scoreGroups(rows);
    const average = field => groups.length ? groups.reduce((sum, item) => sum + item[field], 0) / groups.length : null;
    const byMarket = ["1x2", "total_goals", "btts", "first_half_goal"].map(market => {
      const items = groups.filter(item => item.market === market);
      return { market, count: items.length, brier: items.length ? items.reduce((sum, item) => sum + item.brier, 0) / items.length : null, logLoss: items.length ? items.reduce((sum, item) => sum + item.logLoss, 0) / items.length : null };
    });
    return { count: groups.length, accuracy: groups.length ? groups.filter(item => item.correct).length / groups.length * 100 : null, brier: average("brier"), logLoss: average("logLoss"), byMarket, recent: groups.slice(0,8) };
  }, [rows]);

  const marketName = value => ({ "1x2": "Maç sonucu (1X2)", total_goals: "2,5 gol alt/üst", btts: "Karşılıklı gol", first_half_goal: "İlk yarı gol" }[value] || value);
  const reasonName = value => ({ match_result_miss: "Maç sonucu tahmin hatası", goal_total_miss: "Toplam gol tahmin hatası", btts_miss: "Karşılıklı gol tahmin hatası", first_half_goal_miss: "İlk yarı gol tahmin hatası" }[value] || "Tahmin hatası");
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
      <div className="mp-section-title"><div><span className="eyebrow">KRONOLOJİK MODEL TESTİ</span><h2>Son maçlarda v7 modelini test et</h2><p>Son 120 tamamlanmış karşılaşmanın kronolojik son %30 bölümünü, her maç öncesindeki üç yıla kadar aynı lig geçmişiyle test eder. Test sonuçları mevcut tahmin arşivinden ayrı tutulur.</p></div>
        <button className="btn-secondary" onClick={runBacktest} disabled={backtestLoading}><RefreshCw size={15} className={backtestLoading?"mp-spin":""}/>{backtestLoading?"Test ediliyor...":"Geriye dönük test"}</button>
      </div>
      {backtestError && <div className="mp-error"><AlertCircle size={15}/>{backtestError}</div>}
      {backtest && <><div className="mp-backtest-meta">{backtest.training_matches} eğitim maçı · {backtest.validation_matches} ayrı doğrulama maçı · mevcut sezonun son 10 maçı, son 3 maça daha fazla ağırlık · eski sezonlar başlangıç verisi · üç yıla kadar aynı lig geçmişi kullanıldı</div>
        <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Model pazarı</th><th>Örneklem</th><th>Doğruluk</th><th>Brier</th><th>Log Loss</th><th>Lig baz Brier</th></tr></thead><tbody>
          {[["Maç sonucu (1X2)",backtest.markets.one_x_two,backtest.league_baseline.one_x_two],["2,5 gol alt/üst",backtest.markets.over_under_2_5,backtest.league_baseline.over_under_2_5],["Karşılıklı gol",backtest.markets.both_teams_to_score,backtest.league_baseline.both_teams_to_score],["İlk yarı 0.5 üst",backtest.markets.first_half_over_0_5,backtest.league_baseline.first_half_over_0_5]].map(([name,item,baseline])=><tr key={name}><td>{name}</td><td>{item?.samples ?? "—"}</td><td>{item ? "%" + item.accuracy : "—"}</td><td>{item?.brier ?? "—"}</td><td>{item?.log_loss ?? "—"}</td><td>{baseline?.brier ?? "—"}</td></tr>)}
        </tbody></table></div>
        <div className="mp-backtest-meta">İlk yarı testi yalnızca doğrulanmış devre skoru bulunan maçları kullanır ({backtest.first_half_validation?.available_samples ?? 0} örnek). 100 örnekten azsa kalibrasyon yapılmaz. Lig baz çizgisi, her maçın başlama anından önceki aynı lig maçlarının zaman ağırlıklı gol dağılımını kullanır. Brier ve Log Loss değerleri düştükçe tahmin kalitesi artar.</div>
        {backtest.candidate_evaluations?.length > 0 && <div className="mp-reliability">
          <b>Otomatik ağırlık seçimi · sonraki dönem doğrulaması</b>
          <small>Her maç yalnızca başlama anından önceki aynı lig geçmişiyle değerlendirilir. Modelin hücum ve savunma puanları, lig ortalamasına göre daraltılır.</small>
          <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Takım ağırlığı</th><th>Eğitim</th><th>Doğrulama</th><th>Doğrulama Brier</th><th>Durum</th></tr></thead><tbody>
            {backtest.candidate_evaluations.map(item=><tr key={item.team_weight}><td>%{Math.round(item.team_weight*100)}</td><td>{item.training_samples}</td><td>{item.validation_samples}</td><td>{item.validation_brier?.toFixed(4) ?? "—"}</td><td>{item.team_weight === backtest.selected_team_weight ? "Seçildi" : "Aday"}</td></tr>)}
          </tbody></table></div>
        </div>}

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
    {isAdmin && <section className="surface mp-surface">
      <div className="mp-section-title"><div><span className="eyebrow">OTOMATİK MODEL ÖĞRENİMİ</span><h2>Olasılık kalibrasyonu</h2><p>Her pazar ve seçim için en az 100 sonuçlanmış tahmin olmadan model olasılıkları değiştirilmez. v7 modeli önceki sezonları başlangıç verisi olarak tutar; bu sezonun son 10 maçına ve güncel formuna daha fazla ağırlık verir. Eski model kalibrasyonları bu sürüme aktarılmaz.</p></div><span className="mp-sample">{learning.length} kayıt</span></div>
      {learning.length ? <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Pazar / seçim</th><th>Örneklem</th><th>Ort. olasılık</th><th>Gerçekleşme</th><th>Çarpan</th><th>Durum</th></tr></thead><tbody>
        {learning.map(item=><tr key={item.model_name+"-"+item.snapshot_date+"-"+item.market+"-"+item.selection}><td>{marketName(item.market)} · {item.selection}</td><td>{item.sample_count}</td><td>{item.average_probability == null ? "—" : "%"+(Number(item.average_probability)*100).toFixed(1)}</td><td>{item.observed_rate == null ? "—" : "%"+(Number(item.observed_rate)*100).toFixed(1)}</td><td>{Number(item.calibration_multiplier).toFixed(3)}</td><td>{item.status === "calibrated" ? "Kalibre" : "Veri toplanıyor"}</td></tr>)}
      </tbody></table></div> : <div className="mp-empty"><Gauge size={24}/><b>Öğrenme verisi toplanıyor</b><p>Yeni modelin maçları tamamlandıkça gerçek sonuçlar karşılaştırılacak. 100 örnekten önce olasılıklar sabit kalır.</p></div>}
    </section>}
    <section className="surface mp-surface">
      <div className="mp-section-title"><div><span className="eyebrow">TAHMİN HATA RAPORU</span><h2>Başarısız tahminler ve nedenleri</h2><p>Yalnızca bu sezonun tamamlanan maçları gösterilir. Hatalar, yeterli örneklem oluştuğunda sonraki analizlerin olasılık kalibrasyonunda kullanılır.</p></div><span className="mp-sample">{failures.length} hata</span></div>
      {failures.length ? <div className="mp-table-wrap"><table className="mp-table"><thead><tr><th>Karşılaşma</th><th>Pazar / seçim</th><th>Olasılık</th><th>Gerçek skor</th><th>Hata nedeni</th></tr></thead><tbody>
        {failures.map(item=><tr key={item.prediction_id}><td>{item.home_team} – {item.away_team}<small>{new Date(item.kickoff_at).toLocaleDateString("tr-TR")}</small></td><td>{marketName(item.market)} · {item.selection}</td><td>%{item.probability}</td><td>{item.review_details?.actual_score || "—"}</td><td>{item.review_details?.explanation || reasonName(item.review_reason)}<small>{item.model_name === "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic" ? "Güncel model" : "Önceki model · öğrenme verisi"}</small></td></tr>)}
      </tbody></table></div> : <div className="mp-empty"><ShieldCheck size={24}/><b>Bu sezon için hata raporu yok</b><p>Maçlar tamamlanıp sonuçlar senkronize edildikçe başarısız tahminler burada nedenleriyle listelenecek.</p></div>}
    </section>
    <div className="mp-principles"><div><Activity/><b>Kronolojik test</b><small>Gelecekteki sonuçlar geçmiş tahminlere karıştırılmaz.</small></div><div><Gauge/><b>Olasılık kalibrasyonu</b><small>%70 denilen olayların uzun vadede yaklaşık %70 gerçekleşmesi hedeflenir.</small></div><div><ShieldCheck/><b>Şeffaf örneklem</b><small>Örneklem sayısı artmadan yüksek başarı iddiası gösterilmez.</small></div></div>
  </div>;
}

function TargetIcon() {
  return <Activity/>;
}