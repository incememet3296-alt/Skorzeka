import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { AlertTriangle, Share2, ShieldCheck, Play, RefreshCw } from "lucide-react";

const MARKET_OPTIONS = [
  ["home_win", "1 · Ev sahibi kazanır"], ["draw", "X · Beraberlik"], ["away_win", "2 · Deplasman kazanır"],
  ["over_2_5", "2,5 gol üst"], ["under_2_5", "2,5 gol alt"],
  ["btts_yes", "Karşılıklı gol var"], ["btts_no", "Karşılıklı gol yok"],
  ["first_half_goal", "İlk yarıda gol"], ["first_half_no_goal", "İlk yarı golsüz"]
];
const MARKET_LABELS = Object.fromEntries(MARKET_OPTIONS);
const norm = (s) => String(s || "").toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();

function detectSelection(text) {
  const value = norm(text);
  if (/mac sonucu\s+1(?:\s|$)/.test(value) || /ev sahibi kazanir/.test(value)) return "home_win";
  if (/mac sonucu\s+x(?:\s|$)/.test(value) || /beraberlik/.test(value)) return "draw";
  if (/mac sonucu\s+2(?:\s|$)/.test(value) || /deplasman kazanir/.test(value)) return "away_win";
  if (/(2 5 gol ust|2 5 ust|toplam gol ust)/.test(value)) return "over_2_5";
  if (/(2 5 gol alt|2 5 alt|toplam gol alt)/.test(value)) return "under_2_5";
  if (/karsilikli gol var|kg var/.test(value)) return "btts_yes";
  if (/karsilikli gol yok|kg yok/.test(value)) return "btts_no";
  if (/ilk yari.*golsuz|ilk yari gol yok/.test(value)) return "first_half_no_goal";
  if (/ilk yari.*gol/.test(value)) return "first_half_goal";
  return "";
}

function extractMatches(text) {
  const lines = String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const found = [];
  const seen = new Set();
  const pair = /^(.{2,70}?)\s+(?:vs?\.?|versus|[-–—])\s+(.{2,70}?)(?:\s+(?:\d{1,2}[./-]\d{1,2}|\d{1,2}:\d{2}|\d+(?:[.,]\d+)?\s*oran).*)?$/i;
  const datePattern = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/;
  const timePattern = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
  let currentDate = "";
  let currentTime = "";
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const date = line.match(datePattern);
    const time = line.match(timePattern);
    if (date) currentDate = date[0];
    if (time) currentTime = time[0];
    const m = line.match(pair);
    if (!m) continue;
    const home = m[1].replace(/\s*\([^)]*\)\s*$/, "").trim();
    const away = m[2].replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (home.length < 2 || away.length < 2 || /kupon|toplam oran|misli|tutar|kazanc|tahmin/i.test(home + " " + away)) continue;
    const key = norm(home) + "|" + norm(away);
    if (seen.has(key)) continue;
    seen.add(key);
    const context = lines.slice(lineIndex, Math.min(lines.length, lineIndex + 9)).join(" ");
    found.push({
      id: key, home, away, date: currentDate, time: currentTime,
      selection: detectSelection(context), status: "waiting", result: null,
      error: "", fixture: null
    });
  }
  return found;
}

function parseCouponDate(value) {
  const match = String(value || "").match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!match) return null;
  const d = Number(match[1]), m = Number(match[2]), y = Number(match[3]);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

function nameScore(left, right) {
  const a = norm(left), b = norm(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) return Math.min(a.length, b.length) / Math.max(a.length, b.length) * 0.94;
  const aa = new Set(a.split(" ").filter(Boolean));
  const bb = new Set(b.split(" ").filter(Boolean));
  const intersection = [...aa].filter(x => bb.has(x)).length;
  return intersection / Math.max(aa.size, bb.size, 1);
}

function getWeekEnd() {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset + 7);
  return start;
}

function parseSourcePage(raw) {
  try { return typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch { return { source: "Harici kaynak", title: "", url: "", text: String(raw || "") }; }
}

function readPageStats(text) {
  const definitions = [
    ["Topa sahip olma", /(?:topa sahip olma|possession)[^\d]{0,50}(\d{1,3})\s*%?[^\d]{0,30}(\d{1,3})\s*%?/i],
    ["Şut", /(?:toplam şut|shots|total shots)[^\d]{0,50}(\d{1,2})[^\d]{0,30}(\d{1,2})/i],
    ["İsabetli şut", /(?:isabetli şut|shots on target)[^\d]{0,50}(\d{1,2})[^\d]{0,30}(\d{1,2})/i],
    ["Korner", /(?:korner|corners)[^\d]{0,50}(\d{1,2})[^\d]{0,30}(\d{1,2})/i],
    ["Faul", /(?:faul|fouls)[^\d]{0,50}(\d{1,2})[^\d]{0,30}(\d{1,2})/i],
    ["Beklenen gol (xG)", /(?:beklenen gol|expected goals|xg)[^\d]{0,50}(\d+(?:[.,]\d+)?)[^\d]{0,30}(\d+(?:[.,]\d+)?)/i]
  ];
  return definitions.map(([label, pattern]) => {
    const match = String(text || "").match(pattern);
    return match ? { label, home: match[1], away: match[2] } : null;
  }).filter(Boolean);
}

function extractPageTeams(page) {
  const textLines = String(page?.text || "").split(/\r?\n/).map(value => value.trim()).filter(Boolean).slice(0, 40);
  const candidates = [page?.title, ...(page?.headings || []), ...textLines].filter(Boolean);
  for (const value of candidates) {
    const cleaned = String(value)
      .replace(/\s*[|·].*$/, "")
      .replace(/\s+(?:live score|canlı skor|h2h|head to head|lineups|kadrolar|statistics|istatistikler).*$/i, "")
      .trim();
    const match = cleaned.match(/^(.{2,65}?)\s+(?:vs?\.?|versus|[-–—])\s+(.{2,65}?)$/i);
    if (!match) continue;
    const home = match[1].replace(/\s+\d+\s*$/, "").trim();
    const away = match[2].replace(/^\d+\s+/, "").trim();
    if (home.length >= 2 && away.length >= 2 && nameScore(home, away) < 1) return { home, away };
  }
  return null;
}

function pageMatchTitle(page) {
  const teams = extractPageTeams(page);
  if (teams) return teams.home + " – " + teams.away;
  const candidates = [page?.title, ...(page?.headings || [])].filter(Boolean);
  return candidates[0] || "Maç bilgisi sayfadan okunuyor";
}

export default function BettingBrowser({ externalPage = null }) {
  const [matches, setMatches] = useState([]);
  const [couponReceived, setCouponReceived] = useState(false);
  const [sourcePage, setSourcePage] = useState(null);
  const [sourcePageError, setSourcePageError] = useState("");
  const [sourceAnalysis, setSourceAnalysis] = useState(null);
  const [sourceAnalysisStatus, setSourceAnalysisStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!externalPage) return;
    const parsed = parseSourcePage(externalPage);
    if (!parsed?.text && !parsed?.title) {
      setSourcePageError("Kaynak sayfasından okunabilir maç bilgisi alınamadı.");
      return;
    }
    setSourcePage(parsed);
    setSourcePageError("");
  }, [externalPage]);

  useEffect(() => {
    const acceptIncoming = (incoming) => {
      if (!incoming || !String(incoming).trim()) return;
      const value = String(incoming).trim().slice(0, 80000);
      setCouponReceived(true);
      const parsed = extractMatches(value);
      setMatches(parsed);
      setError("");
      setNotice(parsed.length
        ? "Nesine kuponundan " + parsed.length + " karşılaşma otomatik alındı. Analiz için düğmeye bas."
        : "Nesine içeriği alındı ancak kupondaki maçlar ayırt edilemedi. Kupon ekranında maçların ve seçimlerin görünür olduğundan emin olup tekrar Kuponu Aktar'a bas.");
    };
    const params = new URLSearchParams(window.location.search);
    const incoming = [params.get("title"), params.get("text"), params.get("url"), params.get("shared_text")].filter(Boolean).join("\n");
    if (incoming) {
      acceptIncoming(incoming);
      window.history.replaceState({}, "", window.location.pathname);
    }
    const onNesineCoupon = (event) => acceptIncoming(event?.detail);
    window.addEventListener("skorze:nesine-coupon", onNesineCoupon);
    return () => window.removeEventListener("skorze:nesine-coupon", onNesineCoupon);
  }, []);

  const updateMatch = (id, patch) => setMatches(items => items.map(item => item.id === id ? { ...item, ...patch } : item));
  const getStrongMarkets = (probabilities) => MARKET_OPTIONS
    .map(([key, label]) => ({ key, label, value: probabilities?.[key] == null ? NaN : Number(probabilities[key]) }))
    .filter(item => Number.isFinite(item.value) && item.value >= 0 && item.value <= 100)
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);

  const resolveFixtures = async (items) => {
    const now = new Date();
    const weekEnd = getWeekEnd();
    const { data: fixtures, error: fixtureError } = await supabase.from("matches")
      .select("id,league_id,home_team_id,away_team_id,kickoff_at,status")
      .eq("status", "scheduled")
      .gt("kickoff_at", now.toISOString())
      .lt("kickoff_at", weekEnd.toISOString())
      .order("kickoff_at", { ascending: true }).limit(600);
    if (fixtureError) throw fixtureError;
    if (!fixtures?.length) return items.map(item => ({ ...item, status: "needs-info", error: "Bu haftanın doğrulanmış fikstüründe karşılaşma bulunamadı." }));

    const teamIds = [...new Set(fixtures.flatMap(f => [f.home_team_id, f.away_team_id]).filter(Boolean))];
    const leagueIds = [...new Set(fixtures.map(f => f.league_id).filter(Boolean))];
    const [teamResult, leagueResult] = await Promise.all([
      teamIds.length ? supabase.from("teams").select("id,name").in("id", teamIds) : Promise.resolve({ data: [], error: null }),
      leagueIds.length ? supabase.from("leagues").select("id,name,country").in("id", leagueIds) : Promise.resolve({ data: [], error: null })
    ]);
    if (teamResult.error) throw teamResult.error;
    if (leagueResult.error) throw leagueResult.error;
    const teams = new Map((teamResult.data || []).map(team => [team.id, team.name]));
    const leagues = new Map((leagueResult.data || []).map(league => [league.id, league]));
    return items.map(item => {
      const couponDate = parseCouponDate(item.date);
      const candidates = fixtures.map(fixture => {
        const homeScore = nameScore(item.home, teams.get(fixture.home_team_id));
        const awayScore = nameScore(item.away, teams.get(fixture.away_team_id));
        let score = (homeScore + awayScore) / 2;
        if (couponDate) {
          const kickoff = new Date(fixture.kickoff_at);
          const sameDate = kickoff.getFullYear() === couponDate.getFullYear() && kickoff.getMonth() === couponDate.getMonth() && kickoff.getDate() === couponDate.getDate();
          if (sameDate) score += 0.08;
          else score -= 0.12;
        }
        return { fixture, homeScore, awayScore, score };
      }).filter(candidate => candidate.homeScore >= 0.72 && candidate.awayScore >= 0.72)
        .sort((a, b) => b.score - a.score);
      if (!candidates.length || (candidates[1] && candidates[0].score - candidates[1].score < 0.06)) {
        return { ...item, status: "needs-info", error: candidates.length ? "Birden fazla benzer fikstür bulundu; yanlış maçı analiz etmemek için durduruldu." : "Takımlar bu haftanın kayıtlı fikstüründe güvenilir biçimde eşleştirilemedi." };
      }
      const fixture = candidates[0].fixture;
      return {
        ...item, fixture, competition: leagues.get(fixture.league_id)?.name || "Lig bilgisi yok",
        kickoff_at: fixture.kickoff_at, status: "ready", error: ""
      };
    });
  };

  const analyzeOne = async (item) => {
    const fixture = item.fixture;
    const { data: cached, error: cachedError } = await supabase.from("analysis_runs")
      .select("id,match_id,model_name,analysis_type,summary,probabilities,metrics,confidence,status,created_at")
      .eq("match_id", fixture.id).eq("model_name", "SKORZE AI Current-Season Adaptive Dixon-Coles v7 Player Context Diagnostic")
      .not("probabilities", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (cachedError) throw cachedError;
    let report = cached;
    if (!report) {
      const { data, error: invokeError } = await supabase.functions.invoke("skorzeka-analyze", { body: { match_id: fixture.id } });
      if (invokeError) throw invokeError;
      if (!data?.analysis_id) throw new Error(data?.error || "Maç analiz motorundan sonuç alınamadı.");
      const { data: created, error: readError } = await supabase.from("analysis_runs")
        .select("id,match_id,model_name,analysis_type,summary,probabilities,metrics,confidence,status,created_at")
        .eq("id", data.analysis_id).maybeSingle();
      if (readError) throw readError;
      report = created || data;
    }
    if (!report?.probabilities) throw new Error("Analiz kaydı bulundu ancak olasılık verisi eksik.");
    const best = getStrongMarkets(report.probabilities)[0] || null;
    return {
      success: true, probabilities: report.probabilities, metrics: report.metrics || {},
      summary: report.summary || "", data_coverage: report.metrics?.data_coverage ?? 0,
      fixture_verified: true, notice: "Fikstür SKORZE AI haftalık maç listesinden doğrulandı.",
      best_market: best, analysis_id: report.id || report.analysis_id
    };
  };

  useEffect(() => {
    if (!sourcePage) return;
    let cancelled = false;
    const runSourceAnalysis = async () => {
      setSourceAnalysis(null);
      setSourceAnalysisStatus("Maç takımları SKORZE AI haftalık fikstüründe aranıyor...");
      const teams = extractPageTeams(sourcePage);
      if (!teams) {
        setSourceAnalysisStatus("Sayfa başlığından iki takım güvenilir biçimde ayırt edilemedi. Okunabilen istatistikler yukarıda gösteriliyor; yanlış maç için tahmin üretilmedi.");
        return;
      }
      const now = new Date();
      const weekEnd = getWeekEnd();
      const liveWindowStart = new Date(now.getTime() - 18 * 60 * 60 * 1000);
      const [scheduledResult, liveResult] = await Promise.all([
        supabase.from("matches").select("id,league_id,home_team_id,away_team_id,kickoff_at,status")
          .eq("status", "scheduled").gt("kickoff_at", now.toISOString())
          .lt("kickoff_at", weekEnd.toISOString()).order("kickoff_at", { ascending: true }).limit(600),
        supabase.from("matches").select("id,league_id,home_team_id,away_team_id,kickoff_at,status")
          .in("status", ["live", "halftime"]).gte("kickoff_at", liveWindowStart.toISOString())
          .lte("kickoff_at", now.toISOString()).order("kickoff_at", { ascending: false }).limit(300)
      ]);
      if (scheduledResult.error) throw scheduledResult.error;
      if (liveResult.error) throw liveResult.error;
      const fixtures = [...(scheduledResult.data || []), ...(liveResult.data || [])];
      if (!fixtures.length) {
        setSourceAnalysisStatus("Bu haftanın başlamamış veya şu anda canlı olan kayıtlı fikstüründe eşleşme yok. Kaynak verileri saklandı; doğrulanmamış maç için tahmin üretilmedi.");
        return;
      }
      const teamIds = [...new Set(fixtures.flatMap(f => [f.home_team_id, f.away_team_id]).filter(Boolean))];
      const { data: teamsRows, error: teamsError } = await supabase.from("teams").select("id,name").in("id", teamIds);
      if (teamsError) throw teamsError;
      const teamNames = new Map((teamsRows || []).map(team => [team.id, team.name]));
      const candidates = fixtures.map(fixture => ({
        fixture,
        homeScore: nameScore(teams.home, teamNames.get(fixture.home_team_id)),
        awayScore: nameScore(teams.away, teamNames.get(fixture.away_team_id))
      })).filter(item => item.homeScore >= 0.72 && item.awayScore >= 0.72)
        .sort((a, b) => (b.homeScore + b.awayScore) - (a.homeScore + a.awayScore));
      if (!candidates.length || (candidates[1] && (candidates[0].homeScore + candidates[0].awayScore) - (candidates[1].homeScore + candidates[1].awayScore) < 0.12)) {
        setSourceAnalysisStatus("Takımlar haftalık fikstürle kesin eşleşmedi. Yanlış karşılaşma analiz edilmedi; yalnızca kaynakta okunan istatistikler gösteriliyor.");
        return;
      }
      const fixture = candidates[0].fixture;
      setSourceAnalysisStatus("Maç eşleşti. Görünen sayfa verileri önce güvenli biçimde kaydediliyor...");
      const { data: captureResult, error: captureError } = await supabase.functions.invoke("skorzeka-save-external-page", {
        body: {
          match_id: fixture.id,
          source_page: {
            source: sourcePage.source,
            title: sourcePage.title,
            url: sourcePage.url,
            captured_at: sourcePage.captured_at,
            headings: sourcePage.headings || [],
            stat_rows: sourcePage.stat_rows || [],
            text: sourcePage.text || ""
          },
          parsed_stats: readPageStats([sourcePage.text || "", ...(sourcePage.stat_rows || [])].join("\n"))
        }
      });
      if (captureError) throw captureError;
      if (!captureResult?.success) throw new Error(captureResult?.error || "Kaynak sayfası verileri kaydedilemedi.");
      if (cancelled) return;
      if (["live", "halftime"].includes(fixture.status)) {
        const leagueResult = await supabase.from("leagues").select("name").eq("id", fixture.league_id).maybeSingle();
        if (cancelled) return;
        setSourceAnalysis({ teams, fixture, competition: leagueResult.data?.name || "Lig bilgisi yok", capture: captureResult, live: true });
        setSourceAnalysisStatus("Canlı maç doğrulandı. Görünen istatistikler kaydedildi (" + captureResult.statistics_saved + " alan). V7 şu anda yalnızca maç öncesi tahmin üretir; canlı olasılık gösterilmedi.");
        return;
      }
      setSourceAnalysisStatus("Sayfa verileri kaydedildi (" + captureResult.statistics_saved + " istatistik alanı). V7 maç öncesi analizi çalıştırılıyor...");
      const result = await analyzeOne({ fixture });
      if (cancelled) return;
      const leagueResult = await supabase.from("leagues").select("name").eq("id", fixture.league_id).maybeSingle();
      if (cancelled) return;
      setSourceAnalysis({ teams, fixture, competition: leagueResult.data?.name || "Lig bilgisi yok", result, capture: captureResult });
      setSourceAnalysisStatus("Maç öncesi V7 analizi tamamlandı. Kaynak istatistikleri ayrıca arşivlendi; model olasılıklarına doğrudan katılmadı.");
    };
    runSourceAnalysis().catch(error => {
      if (!cancelled) setSourceAnalysisStatus(error?.message || "Model analizi tamamlanamadı.");
    });
    return () => { cancelled = true; };
  }, [sourcePage]);

  const analyzeAll = async () => {
    if (!matches.length || busy) return;
    setBusy(true); setError(""); setNotice("Kupon maçları haftalık fikstürle eşleştiriliyor...");
    try {
      const resolved = await resolveFixtures(matches);
      setMatches(resolved);
      let completed = 0;
      for (let index = 0; index < resolved.length; index++) {
        const item = resolved[index];
        if (!item.fixture) continue;
        updateMatch(item.id, { status: "analyzing", error: "" });
        setNotice((index + 1) + "/" + resolved.length + " · " + item.home + " – " + item.away + " analiz ediliyor...");
        try {
          const result = await analyzeOne(item);
          updateMatch(item.id, { status: "done", result, error: "" });
          completed++;
        } catch (analysisError) {
          updateMatch(item.id, { status: "error", error: analysisError?.message || "Maç analizi tamamlanamadı." });
        }
      }
      const unresolved = resolved.filter(item => !item.fixture).length;
      setNotice(completed + "/" + resolved.length + " maç analiz edildi." + (unresolved ? " " + unresolved + " maç güvenilir fikstür eşleşmesi bulunamadığı için analiz edilmedi." : ""));
    } catch (e) {
      setError(e?.message || "Kupon maçları analiz edilemedi.");
      setNotice("");
    } finally {
      setBusy(false);
    }
  };

  const completed = useMemo(() => matches.filter(m => m.status === "done").length, [matches]);
  const evaluatedSelections = useMemo(() => matches.filter(m => m.status === "done" && m.selection && Number.isFinite(Number(m.result?.probabilities?.[m.selection]))), [matches]);

  const pageStats = useMemo(() => sourcePage ? readPageStats([sourcePage.text || "", ...(sourcePage.stat_rows || [])].join("\n")) : [], [sourcePage]);
  const pageTextLength = sourcePage?.text?.length || 0;

  return <div className="betting-browser-page">
    <div className="page-title"><div><div className="eyebrow">SKORZE AI / HARİCİ MAÇ KAYNAKLARI</div><h1>Maç verisini <em>oku ve analiz et.</em></h1><p>SofaScore, FotMob veya Flashscore'u uygulama içinde aç. Maç detay sayfasına girdiğinde görünen bilgiler otomatik okunur ve uygun maçla eşleştirilir.</p></div></div>
    <section className="surface" style={{padding:22,maxWidth:900,marginBottom:18}}>
      <b>Harici kaynaklarda maç ara</b>
      <p className="muted" style={{fontSize:13}}>Kaynak seçip maçın detay sayfasını aç. Uygun sayfalarda otomatik aktarım başlar; gerekirse alttaki düğmeyle elle yeniden okutabilirsin.</p>
      <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
        {["SofaScore","FotMob","Flashscore"].map(source => <button key={source} type="button" className="btn-primary" onClick={() => {
          if (window.SkorzeAndroid?.openMatchSource) window.SkorzeAndroid.openMatchSource(source.toLowerCase());
          else setSourcePageError("Bu özellik için güncel Android APK sürümünü yüklemen gerekiyor.");
        }}>{source} içinde aç</button>)}
      </div>
      {sourcePageError && <div className="auth-alert error" style={{marginTop:12}}>{sourcePageError}</div>}
    </section>
    {sourcePage && <section className="surface" style={{padding:22,maxWidth:900,marginBottom:18}}>
      <div className="eyebrow">KAYNAK SAYFASI OKUNDU</div>
      <h2 style={{margin:"6px 0"}}>{pageMatchTitle(sourcePage)}</h2>
      <div className="muted" style={{fontSize:12}}>{sourcePage.source} · {sourcePage.captured_at ? new Date(sourcePage.captured_at).toLocaleString("tr-TR") : "Aktarıldı"} · {pageTextLength.toLocaleString("tr-TR")} karakter</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:9,marginTop:16}}>
        {pageStats.length ? pageStats.map(stat => <div key={stat.label} style={{padding:12,border:"1px solid var(--border,#293344)",borderRadius:10}}>
          <small className="muted">{stat.label}</small><b style={{display:"block",fontSize:20,marginTop:5}}>{stat.home} – {stat.away}</b><small className="muted">Sayfadaki ilk / ikinci değer</small>
        </div>) : <div className="muted" style={{gridColumn:"1/-1",padding:12}}>Sayfadan maç metni alındı ancak bilinen istatistik çiftleri otomatik ayırt edilemedi. Kaynağın gösterdiği içerik aşağıda incelenebilir.</div>}
      </div>
      <div style={{marginTop:14,padding:14,borderRadius:10,background:"rgba(45,212,191,.07)"}}>
        <b>SKORZE AI · Sayfa verisi analizi</b>
        <p className="muted" style={{fontSize:13,margin:"7px 0 0"}}>{pageStats.length ? "Bu kutu, kaynak sayfasında görünen istatistikleri okudu. Değerler kaynaktaki sıralamayla gösterilir; takım tarafı kesin eşleştirilemeyen veriler ev sahibi/deplasman diye etiketlenmez." : "Maç sayfasının metni alındı. İstatistikler kaynak sayfasının HTML yapısına göre değiştiğinden bu aktarımda sayısal istatistik bulunamadı."}</p>
        <small className="muted">Kaynak sayfasında görünen değerlerdir; veri alınamayan alanlar tahmin edilmez.</small>
      </div>
      {sourceAnalysisStatus && <div className="muted" style={{fontSize:13,marginTop:12}}>{sourceAnalysisStatus}</div>}
      {sourceAnalysis?.live && <div style={{marginTop:14,padding:14,borderRadius:10,border:"1px solid var(--border,#293344)"}}>
        <div className="eyebrow">SKORZE AI · CANLI MAÇ VERİSİ</div>
        <b>{sourceAnalysis.teams.home} – {sourceAnalysis.teams.away}</b>
        <p className="muted" style={{fontSize:13,margin:"8px 0 0"}}>Canlı karşılaşma eşleştirildi ve kaynakta görünen istatistikler arşivlendi. Maç öncesi V7 yüzdeleri canlı tahmin olarak gösterilmez.</p>
      </div>}
      {sourceAnalysis?.result?.probabilities && <div style={{marginTop:14,padding:14,borderRadius:10,border:"1px solid var(--border,#293344)"}}>
        <div className="eyebrow">SKORZE AI · V7 MODEL TAHMİNİ</div>
        <b>{sourceAnalysis.teams.home} – {sourceAnalysis.teams.away}</b>
        <div className="muted" style={{fontSize:12,marginTop:4}}>{sourceAnalysis.competition} · {new Date(sourceAnalysis.fixture.kickoff_at).toLocaleString("tr-TR")}</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(110px,1fr))",gap:8,marginTop:12}}>
          {[["Ev sahibi", "home_win"],["Beraberlik","draw"],["Deplasman","away_win"],["2,5 üst","over_2_5"],["KG var","btts_yes"]].map(([label,key]) => sourceAnalysis.result.probabilities[key] == null ? null : <div key={key} style={{padding:10,borderRadius:8,background:"rgba(255,255,255,.04)"}}><small className="muted">{label}</small><b style={{display:"block",fontSize:19,marginTop:4}}>%{Number(sourceAnalysis.result.probabilities[key]).toFixed(1)}</b></div>)}
        </div>
        <small className="muted" style={{display:"block",marginTop:10}}>Model olasılıkları SKORZE AI'nin kayıtlı geçmiş maç verilerinden hesaplanır. Kaynak sayfasındaki anlık istatistikler ayrı gösterilir ve mevcut model olasılıklarına doğrudan eklenmez.</small>
      </div>}
      <details style={{marginTop:12}}>
        <summary style={{cursor:"pointer",fontWeight:700}}>Okunan sayfa metnini göster</summary>
        <pre style={{whiteSpace:"pre-wrap",maxHeight:260,overflow:"auto",fontSize:11,padding:12,background:"rgba(0,0,0,.18)",borderRadius:8}}>{String(sourcePage.text || "").slice(0,12000)}</pre>
      </details>
      <a className="text-action" href={sourcePage.url} target="_blank" rel="noreferrer">Kaynak sayfayı görüntüle</a>
    </section>}
    <section className="surface" style={{padding:22,maxWidth:900}}>
      <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:14}}><div className="feature-icon"><Share2 size={20}/></div><div><b>1. Nesine kuponunu aktar</b><div className="muted" style={{fontSize:13,marginTop:3}}>Kuponunu Nesine içinde hazırla, üst çubuktaki “Kuponu aktar” düğmesine bas.</div></div></div>
      <button type="button" className="btn-primary" onClick={() => { if (window.SkorzeAndroid?.openNesine) window.SkorzeAndroid.openNesine(); else setError("Nesine’yi uygulama içinde açmak için güncel SKORZE AI APK sürümünü yüklemen gerekiyor."); }} style={{display:"inline-flex",alignItems:"center",gap:8}}>Nesine’yi uygulama içinde aç</button>
      <ol className="muted" style={{paddingLeft:20,lineHeight:1.8,fontSize:13,marginTop:16}}>
        <li>Nesine'de kuponundaki maçları ve seçimleri oluştur.</li>
        <li>Nesine ekranının üstündeki “Kuponu aktar” düğmesine dokun.</li>
        <li>SKORZE AI kupondaki maçları otomatik okuyunca “Kuponu Analiz Et” düğmesi burada görünür.</li>
      </ol>
      {notice && <div className="auth-alert success" style={{marginTop:14}}>{notice}</div>}
      {error && <div className="auth-alert error" style={{marginTop:14}}><AlertTriangle size={16}/>{error}</div>}
      {couponReceived && <button type="button" className="btn-primary" disabled={busy || !matches.length} onClick={analyzeAll} style={{display:"inline-flex",alignItems:"center",gap:8,marginTop:14}}><Play size={16}/>{busy ? "Maçlar analiz ediliyor..." : "Kuponu Analiz Et"}</button>}
      {!matches.length && <div style={{marginTop:16,padding:16,borderRadius:12,border:"1px dashed var(--border,#293344)"}}><div style={{display:"flex",gap:10,alignItems:"center"}}><RefreshCw size={18}/><b>Nesine kuponu bekleniyor</b></div><p className="muted" style={{fontSize:13,margin:"8px 0 0"}}>Buraya metin yazmana, takım aramana veya bahis seçmene gerek yok. Kuponu Nesine ekranından aktar.</p></div>}
    </section>

    {matches.length > 0 && <section className="surface" style={{padding:22,marginTop:18,maxWidth:900}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div><div className="eyebrow">OTOMATİK OKUNAN KUPON</div><h2 style={{margin:"6px 0"}}>{matches.length} maç bulundu</h2><small className="muted">{completed} maçın analizi tamamlandı</small></div>
      </div>
      <div style={{display:"grid",gap:12,marginTop:16}}>
        {matches.map((m,index) => {
          const strongest = getStrongMarkets(m.result?.probabilities);
          const selectedProbability = m.selection && m.result?.probabilities?.[m.selection] != null ? Number(m.result.probabilities[m.selection]) : null;
          const best = strongest[0];
          return <article key={m.id} style={{border:"1px solid var(--border,#293344)",borderRadius:12,padding:15}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><b>{index+1}. {m.home} – {m.away}</b><span className="badge">{m.status==="done"?"ANALİZ TAMAM":m.status==="analyzing"?"ANALİZ EDİLİYOR":m.status==="error"?"HATA":m.status==="needs-info"?"FİKSTÜR DOĞRULANAMADI":"ANALİZ BEKLİYOR"}</span></div>
            {m.fixture && <div className="muted" style={{fontSize:12,marginTop:6}}>{m.competition} · {new Date(m.kickoff_at).toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"})}</div>}
            {m.selection ? <div style={{marginTop:10,padding:11,borderRadius:9,background:"rgba(45,212,191,.07)"}}><small className="muted">Nesine kuponundan otomatik okunan seçim</small><b style={{display:"block",marginTop:4}}>{MARKET_LABELS[m.selection]}</b></div> : <div className="muted" style={{fontSize:12,marginTop:10}}>Kupondaki bahis tercihi metinden net okunamadı; maçın bütün desteklenen olasılıkları yine analiz edilecek.</div>}
            {m.error && <div className="auth-alert error" style={{marginTop:10}}>{m.error}</div>}
            {m.status==="analyzing" && <div className="muted" style={{display:"flex",alignItems:"center",gap:8,marginTop:12}}><RefreshCw size={15}/> Maçın formu, geçmiş sonuçları ve mevcut istatistikleri inceleniyor...</div>}
            {m.result && <div style={{display:"grid",gap:12,marginTop:14}}>
              {m.selection && <div style={{padding:13,borderRadius:10,background:"rgba(45,212,191,.08)",border:"1px solid rgba(45,212,191,.22)"}}>
                <b>Kupondaki seçimin olasılığı</b>
                <div style={{display:"flex",justifyContent:"space-between",gap:10,marginTop:6,flexWrap:"wrap"}}><span>{MARKET_LABELS[m.selection]}</span><strong style={{fontSize:21}}>{selectedProbability != null && Number.isFinite(selectedProbability) ? "%" + selectedProbability.toFixed(1) : "Bu market için veri yok"}</strong></div>
                {best && selectedProbability != null && best.key !== m.selection && best.value > selectedProbability && <small className="muted">Modelin daha yüksek olasılık verdiği alternatif: {best.label} · %{best.value.toFixed(1)}</small>}
              </div>}
              <div><b>SKORZE AI · En yüksek olasılıklı seçenekler</b><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,marginTop:8}}>
                {strongest.map((item,rank)=><div key={item.key} style={{padding:11,borderRadius:9,background:"rgba(255,255,255,.04)",border:"1px solid var(--border,#293344)"}}><small className="muted">{rank+1}. {item.label}</small><b style={{display:"block",fontSize:20,marginTop:4}}>%{item.value.toFixed(1)}</b></div>)}
              </div></div>
              {m.result.summary && <p className="muted" style={{fontSize:13,margin:0}}>{m.result.summary}</p>}
              <div className="muted" style={{fontSize:12}}>Veri kapsamı: {m.result.data_coverage ?? 0}/100 · Fikstür: doğrulandı · {m.result.notice}</div>
            </div>}
          </article>;
        })}
      </div>
      {evaluatedSelections.length > 0 && <div style={{marginTop:14,padding:13,borderRadius:10,background:"rgba(255,255,255,.035)"}}><b>Kupon analiz özeti</b><p className="muted" style={{fontSize:12,margin:"6px 0 0"}}>{evaluatedSelections.length} maçta kupondaki seçimin olasılığı hesaplandı. Her maçın en güçlü alternatifi ayrı ayrı gösterilir; yüksek olasılık kesin sonuç garantisi değildir.</p></div>}
      <div className="muted" style={{display:"flex",gap:8,alignItems:"flex-start",fontSize:12,marginTop:16}}><ShieldCheck size={16} style={{flexShrink:0}}/><span>SKORZE AI yalnızca bu haftanın kayıtlı ve başlamamış fikstürleriyle güvenilir eşleşme bulursa analiz yapar. Yanlış maçı analiz etmemek için belirsiz eşleşmeleri otomatik durdurur. Kuponun veya Nesine hesabın üzerinde değişiklik yapmaz.</span></div>
    </section>}
    <div className="muted" style={{fontSize:12,marginTop:16}}>Nesine, uygulama içindeki WebView penceresinde açılır. Kupon aktarımı, Nesine ekranında uygulamaya gösterilen metinle sınırlıdır; site kupon detaylarını metin olarak sunmazsa ilgili seçim otomatik okunamayabilir.</div>
  </div>;
}
