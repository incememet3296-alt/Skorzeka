import { useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, Bell, CalendarDays,
  ChevronDown, ChevronRight, CircleHelp, Clock3, Database, Filter,
  Gauge, Goal, Home, Menu, Search, Settings2, ShieldCheck, Sparkles,
  Target, TrendingUp, Trophy, X
} from "lucide-react";

const demoMatches = [
  { id: 1, league: "SÜPER LİG", time: "20:00", home: "Galatasaray", away: "Kasımpaşa", homeForm: "G G B G G", awayForm: "B M G B M", homeRank: 1, awayRank: 9, homeGoals: 2.4, awayGoals: 1.2, over: 78, btts: 62, confidence: 84, pick: "2.5 ÜST", note: "Ev sahibi hücum üretimi yüksek" },
  { id: 2, league: "PREMIER LEAGUE", time: "22:00", home: "Arsenal", away: "Brentford", homeForm: "G G G B G", awayForm: "M G B G B", homeRank: 2, awayRank: 11, homeGoals: 2.1, awayGoals: 1.0, over: 69, btts: 48, confidence: 79, pick: "1.5 ÜST", note: "İç saha performansı güçlü" },
  { id: 3, league: "LA LIGA", time: "22:30", home: "Real Sociedad", away: "Getafe", homeForm: "B G M G B", awayForm: "M B G M B", homeRank: 7, awayRank: 15, homeGoals: 1.5, awayGoals: 0.8, over: 51, btts: 39, confidence: 72, pick: "3.5 ALT", note: "Düşük gol ortalaması öne çıkıyor" }
];

const navItems = [
  { id: "overview", label: "Genel Bakış", icon: Home },
  { id: "matches", label: "Maç Analizleri", icon: Activity },
  { id: "insights", label: "İstatistik Merkezi", icon: BarChart3 },
  { id: "saved", label: "Takip Listem", icon: Target }
];

function Metric({ label, value, change, icon: Icon, tone = "blue" }) {
  return <div className="metric-card">
    <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17}/></span></div>
    <div className="metric-value">{value}</div>
    <div className="metric-foot"><span className="positive"><ArrowUpRight size={13}/>{change}</span><span>örnek gösterge</span></div>
  </div>;
}

function Form({ value }) {
  return <div className="form-row">{value.split(" ").map((v, i) => <span key={i} className={`form-dot ${v === "G" ? "win" : v === "B" ? "draw" : "loss"}`}>{v}</span>)}</div>;
}

function MatchCard({ match, onAnalyze }) {
  return <article className="match-card">
    <div className="match-head"><span className="league-tag">{match.league}</span><span className="match-time"><Clock3 size={13}/>{match.time}</span></div>
    <div className="teams">
      <div className="team"><div className="team-crest">{match.home.slice(0,1)}</div><div><strong>{match.home}</strong><small>#{match.homeRank} · Ev sahibi</small></div></div>
      <span className="vs">VS</span>
      <div className="team away"><div className="team-crest away-crest">{match.away.slice(0,1)}</div><div><strong>{match.away}</strong><small>#{match.awayRank} · Deplasman</small></div></div>
    </div>
    <div className="form-line"><div><small>Son 5 maç</small><Form value={match.homeForm}/></div><div className="away-form"><small>Son 5 maç</small><Form value={match.awayForm}/></div></div>
    <div className="match-stats">
      <div><span>2.5 ÜST</span><strong>{match.over}%</strong><div className="progress"><i style={{width: match.over + "%"}}/></div></div>
      <div><span>KG VAR</span><strong>{match.btts}%</strong><div className="progress purple"><i style={{width: match.btts + "%"}}/></div></div>
    </div>
    <div className="match-bottom"><div><span className="pick-label">MODEL ÖNGÖRÜSÜ</span><strong className="pick">{match.pick}</strong></div><button className="analyze-btn" onClick={() => onAnalyze(match)}>Detaylı analiz <ChevronRight size={15}/></button></div>
  </article>;
}

function AnalysisModal({ match, onClose }) {
  if (!match) return null;
  return <div className="modal-backdrop" onClick={onClose}><section className="analysis-modal" onClick={e => e.stopPropagation()}>
    <button className="close-btn" onClick={onClose}><X size={18}/></button>
    <span className="eyebrow">SKORZEKA MAÇ RAPORU</span><h2>{match.home} <span>–</span> {match.away}</h2>
    <div className="confidence"><div><small>Model güven puanı</small><strong>{match.confidence}<small>/100</small></strong></div><div className="confidence-ring">{match.confidence}%</div></div>
    <div className="report-grid"><div><small>2.5 gol üstü</small><strong>{match.over}%</strong></div><div><small>Karşılıklı gol</small><strong>{match.btts}%</strong></div><div><small>Ev sahibi gol ort.</small><strong>{match.homeGoals}</strong></div><div><small>Deplasman gol ort.</small><strong>{match.awayGoals}</strong></div></div>
    <div className="insight-box"><Sparkles size={17}/><div><strong>Model notu</strong><p>{match.note}. Bu ekrandaki değerler örnek veridir; canlı istatistik veya kesin sonuç tahmini değildir.</p></div></div>
    <p className="disclaimer">Skorzeka analizleri istatistiksel değerlendirme amaçlıdır. Futbol sonuçları belirsizdir; hiçbir tahmin garanti değildir.</p>
  </section></div>;
}

export default function App() {
  const [active, setActive] = useState("overview");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [filter, setFilter] = useState("Tümü");
  const filtered = useMemo(() => demoMatches.filter(m => (m.home + " " + m.away + " " + m.league).toLowerCase().includes(query.toLowerCase())), [query]);
  const pageTitle = navItems.find(n => n.id === active)?.label || "Genel Bakış";

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Activity size={22}/></div><div><b>SKOR<span>ZEKA</span></b><small>AKILLI MAÇ ANALİZİ</small></div><button className="mobile-close" onClick={() => setMobileNav(false)}><X/></button></div>
      <div className="workspace-label">ÇALIŞMA ALANI</div>
      <nav>{navItems.map(item => <button key={item.id} className={active === item.id ? "nav-item active" : "nav-item"} onClick={() => {setActive(item.id); setMobileNav(false);}}><item.icon size={18}/><span>{item.label}</span>{item.id === "matches" && <i className="nav-count">3</i>}</button>)}</nav>
      <div className="sidebar-divider"/>
      <div className="workspace-label">ARAÇLAR</div>
      <button className="nav-item"><CalendarDays size={18}/><span>Fikstür Takvimi</span></button>
      <button className="nav-item"><Database size={18}/><span>Veri Merkezi</span></button>
      <button className="nav-item"><Settings2 size={18}/><span>Ayarlar</span></button>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={18}/></div><strong>Yardım mı lazım?</strong><p>Skorzeka'yı keşfet ve analizleri öğren.</p><button onClick={() => alert("Yardım merkezi yakında eklenecek.")}>Yardım merkezi <ChevronRight size={13}/></button></div><div className="profile"><div className="avatar">M</div><div><strong>Skorzeka Kullanıcısı</strong><small>Ücretsiz hesap</small></div><ChevronDown size={16}/></div></div>
    </aside>
    {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="top-left"><button className="menu-btn" onClick={() => setMobileNav(true)}><Menu/></button><div className="breadcrumb">Panel <ChevronRight size={14}/> <strong>{pageTitle}</strong></div></div><div className="top-actions"><div className="system-status"><i/> Sistem hazır</div><button className="icon-btn" aria-label="Bildirimler"><Bell size={18}/><i/></button><div className="top-avatar">M</div></div></header>
      <div className="page-content">
        <section className="welcome-row"><div><div className="date-label"><span className="live-dot"/> FUTBOL VERİLERİNE AKILLI BAKIŞ</div><h1>Maçın arkasındaki <span>veriyi keşfet.</span></h1><p>İstatistikleri incele, form durumlarını karşılaştır, maçları daha bilinçli değerlendir.</p></div><button className="date-button"><CalendarDays size={16}/> 3 Aralık 2026 <ChevronDown size={14}/></button></section>
        <section className="metrics-grid"><Metric label="Analiz edilen maç" value="128" change="+12.8%" icon={Activity}/><Metric label="Takip edilen lig" value="18" change="+2 yeni lig" icon={Trophy} tone="purple"/><Metric label="Veri göstergesi" value="24+" change="çoklu kriter" icon={Database} tone="green"/><Metric label="Model sürümü" value="0.1" change="ilk sürüm" icon={Gauge} tone="orange"/></section>
        <section className="section-heading"><div><div className="eyebrow">BUGÜNÜN KARŞILAŞMALARI</div><h2>Öne çıkan maçlar</h2><p>Örnek arayüz verileriyle analiz ekranını keşfet.</p></div><button className="view-all" onClick={() => setActive("matches")}>Tüm maçlar <ChevronRight size={15}/></button></section>
        <section className="match-toolbar"><div className="search-box"><Search size={17}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Takım veya lig ara..."/></div><button className="filter-btn" onClick={() => setFilter(filter === "Tümü" ? "Yüksek güven" : "Tümü")}><Filter size={15}/>{filter}<ChevronDown size={14}/></button></section>
        <section className="matches-grid">{filtered.map(match => <MatchCard key={match.id} match={match} onAnalyze={setSelected}/>)}{filtered.length === 0 && <div className="empty-state">Aramana uygun maç bulunamadı.</div>}</section>
        <section className="bottom-grid"><div className="panel data-panel"><div className="panel-heading"><div><span className="eyebrow">ANALİZ MOTORU</span><h3>Skorzeka nasıl çalışır?</h3></div><ShieldCheck size={20}/></div><div className="engine-steps"><div><span>01</span><div><strong>Veri toplama</strong><small>Takım formu, gol ve lig verileri</small></div></div><div><span>02</span><div><strong>İstatistiksel modelleme</strong><small>Farklı göstergelerin birlikte değerlendirilmesi</small></div></div><div><span>03</span><div><strong>Şeffaf analiz</strong><small>Olasılıklar ve belirsizliklerin sunulması</small></div></div></div></div><div className="panel insight-panel"><div className="panel-heading"><div><span className="eyebrow">BİLGİ NOTU</span><h3>Veriyi doğru yorumla</h3></div><Sparkles size={20}/></div><p>Bir takımın son maç performansı tek başına yeterli değildir. Rakip seviyesi, iç saha etkisi, sakatlıklar ve örneklem büyüklüğü de değerlendirilmelidir.</p><div className="insight-foot"><TrendingUp size={15}/> Çok kriterli analiz yaklaşımı</div></div></section>
        <footer><span>© 2026 Skorzeka</span><span>İstatistik odaklı futbol analiz platformu</span><span className="demo-notice">ÖN İZLEME · ÖRNEK VERİ</span></footer>
      </div>
    </main>
    <AnalysisModal match={selected} onClose={() => setSelected(null)}/>
  </div>;
}