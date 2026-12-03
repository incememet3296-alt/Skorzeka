import { useMemo, useState } from "react";
import {
  Activity, ArrowUpRight, BarChart3, Bell, CalendarDays, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Database, Filter, Gauge, Goal,
  Home, Menu, Search, Settings2, ShieldCheck, Sparkles, Target,
  TrendingUp, Trophy, X, Radio, ClipboardCheck, BrainCircuit, HeartPulse,
  CloudSun, Users, ChartNoAxesCombined, CircleDot, Timer, RefreshCw
} from "lucide-react";

const demoMatches = [
  { id: 1, league: "SÜPER LİG", time: "20:00", home: "Galatasaray", away: "Kasımpaşa", homeForm: "G G B G G", awayForm: "B M G B M", homeRank: 1, awayRank: 9 },
  { id: 2, league: "PREMIER LEAGUE", time: "22:00", home: "Arsenal", away: "Brentford", homeForm: "G G G B G", awayForm: "M G B G B", homeRank: 2, awayRank: 11 },
  { id: 3, league: "LA LIGA", time: "22:30", home: "Real Sociedad", away: "Getafe", homeForm: "B G M G B", awayForm: "M B G M B", homeRank: 7, awayRank: 15 }
];

const navGroups = [
  { title: "ANA MENÜ", items: [
    { id: "overview", label: "Genel Bakış", icon: Home },
    { id: "prematch", label: "Maç Öncesi Analiz", icon: Target },
    { id: "live", label: "Canlı Maç Analizi", icon: Radio },
    { id: "postmatch", label: "Maç Sonrası Analiz", icon: ClipboardCheck }
  ]},
  { title: "PERFORMANS", items: [
    { id: "accuracy", label: "Tahmin Başarısı", icon: ChartNoAxesCombined },
    { id: "insights", label: "İstatistik Merkezi", icon: BarChart3 },
    { id: "saved", label: "Takip Listem", icon: HeartPulse }
  ]}
];

function Metric({ label, value, note, icon: Icon, tone = "blue" }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17}/></span></div><div className="metric-value">{value}</div><div className="metric-foot"><span>{note}</span></div></div>;
}
function Form({ value }) {
  return <div className="form-row">{value.split(" ").map((v, i) => <span key={i} className={`form-dot ${v === "G" ? "win" : v === "B" ? "draw" : "loss"}`}>{v}</span>)}</div>;
}
function MatchCard({ match, onAnalyze }) {
  return <article className="match-card"><div className="match-head"><span className="league-tag">{match.league}</span><span className="match-time"><Clock3 size={13}/>{match.time}</span></div><div className="teams"><div className="team"><div className="team-crest">{match.home.slice(0,1)}</div><div><strong>{match.home}</strong><small>#{match.homeRank} · Ev sahibi</small></div></div><span className="vs">VS</span><div className="team away"><div className="team-crest away-crest">{match.away.slice(0,1)}</div><div><strong>{match.away}</strong><small>#{match.awayRank} · Deplasman</small></div></div></div><div className="form-line"><div><small>Son 5 maç · örnek</small><Form value={match.homeForm}/></div><div className="away-form"><small>Son 5 maç · örnek</small><Form value={match.awayForm}/></div></div><div className="match-bottom"><div><span className="pick-label">ANALİZ DURUMU</span><strong className="pick">Veri bağlantısı bekleniyor</strong></div><button className="analyze-btn" onClick={() => onAnalyze(match)}>Analizi aç <ChevronRight size={15}/></button></div></article>;
}
function PanelHeading({ eyebrow, title, icon: Icon }) {
  return <div className="panel-heading"><div><span className="eyebrow">{eyebrow}</span><h3>{title}</h3></div>{Icon && <Icon size={20}/>}</div>;
}
function PhaseCard({ number, title, description, icon: Icon, onClick, tone }) {
  return <button className="phase-card" onClick={onClick}><span className={`phase-icon ${tone}`}><Icon size={20}/></span><span className="phase-copy"><b>{number} · {title}</b><small>{description}</small></span><ChevronRight size={17}/></button>;
}
function EmptyFeed({ icon: Icon, title, description, tag }) {
  return <div className="empty-feed"><div className="empty-feed-icon"><Icon size={26}/></div><h3>{title}</h3><p>{description}</p><span className="demo-pill">{tag}</span></div>;
}
function PageIntro({ eyebrow, title, accent, description }) {
  return <div className="page-intro"><span className="eyebrow">{eyebrow}</span><h1>{title} <em>{accent}</em></h1><p>{description}</p></div>;
}

export default function App() {
  const [active, setActive] = useState("overview");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [league, setLeague] = useState("");
  const [requestedMatch, setRequestedMatch] = useState(null);
  const filtered = useMemo(() => demoMatches.filter(m => (m.home + " " + m.away + " " + m.league).toLowerCase().includes(query.toLowerCase())), [query]);
  const pageTitle = navGroups.flatMap(g => g.items).find(n => n.id === active)?.label || "Genel Bakış";
  const go = id => { setActive(id); setMobileNav(false); setRequestedMatch(null); };

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Activity size={22}/></div><div><b>SKOR<span>ZEKA</span></b><small>AKILLI MAÇ ANALİZİ</small></div><button className="mobile-close" onClick={() => setMobileNav(false)}><X/></button></div>
      {navGroups.map(group => <div key={group.title}><div className="workspace-label">{group.title}</div><nav>{group.items.map(item => <button key={item.id} className={active === item.id ? "nav-item active" : "nav-item"} onClick={() => go(item.id)}><item.icon size={18}/><span>{item.label}</span>{item.id === "live" && <i className="nav-count">LIVE</i>}</button>)}</nav><div className="sidebar-divider"/></div>)}
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={18}/></div><strong>Skorzeka nasıl çalışır?</strong><p>Üç aşamalı analiz sistemi ve veri kaynakları hakkında bilgi al.</p><button onClick={() => go("insights")}>Sistemi keşfet <ChevronRight size={13}/></button></div><div className="profile"><div className="avatar">SZ</div><div><strong>Skorzeka Kullanıcısı</strong><small>Proje ön izlemesi</small></div><ChevronDown size={16}/></div></div>
    </aside>
    {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="top-left"><button className="menu-btn" onClick={() => setMobileNav(true)}><Menu/></button><div className="breadcrumb">Skorzeka <ChevronRight size={14}/> <strong>{pageTitle}</strong></div></div><div className="top-actions"><div className="system-status"><i/> Geliştirme ön izlemesi</div><button className="icon-btn" aria-label="Bildirimler"><Bell size={18}/></button><div className="top-avatar">SZ</div></div></header>
      <div className="page-content">
        {active === "overview" && <>
          <section className="welcome-row"><div><div className="date-label"><span className="live-dot"/> ÜÇ AŞAMALI FUTBOL ANALİZİ</div><h1>Maçın arkasındaki <span>veriyi keşfet.</span></h1><p>Maç öncesi, canlı maç ve maç sonrası değerlendirme tek platformda.</p></div><span className="demo-pill">GELİŞTİRME SÜRÜMÜ 0.2</span></section>
          <section className="metrics-grid"><Metric label="Analiz aşaması" value="03" note="Öncesi · Canlı · Sonrası" icon={Activity}/><Metric label="Analiz kriteri" value="30+" note="Veri bağlantısıyla etkinleşecek" icon={Database} tone="purple"/><Metric label="Model sürümü" value="0.2" note="İlk arayüz altyapısı" icon={Gauge} tone="green"/><Metric label="Doğrulanmış tahmin" value="—" note="Test verisi henüz yok" icon={ShieldCheck} tone="orange"/></section>
          <section className="section-heading"><div><div className="eyebrow">SKORZEKA ANALİZ AKIŞI</div><h2>Bir maçın üç aşaması</h2><p>Her aşama farklı verileri inceler ve ayrı rapor üretir.</p></div></section>
          <section className="phase-grid">
            <PhaseCard number="01" title="Maç öncesi" description="Form, xG, kadro, taktik, fikstür ve olasılık modeli." icon={Target} tone="teal" onClick={() => go("prematch")}/>
            <PhaseCard number="02" title="Canlı maç" description="Dakika, skor, şutlar, baskı ve güncellenen olasılıklar." icon={Radio} tone="purple" onClick={() => go("live")}/>
            <PhaseCard number="03" title="Maç sonrası" description="Tahmin-gerçekleşen karşılaştırması ve hata analizi." icon={ClipboardCheck} tone="gold" onClick={() => go("postmatch")}/>
          </section>
          <section className="section-heading"><div><div className="eyebrow">MAÇ LİSTESİ</div><h2>Örnek karşılaşmalar</h2><p>Takım arayüzünü test etmek için yerleştirilmiş örnek kayıtlar; canlı fikstür değildir.</p></div><button className="view-all" onClick={() => go("prematch")}>Maç analizi aç <ChevronRight size={15}/></button></section>
          <section className="match-toolbar"><div className="search-box"><Search size={17}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Takım veya lig ara..."/></div><span className="demo-pill">ÖRNEK VERİ</span></section>
          <section className="matches-grid">{filtered.map(match => <MatchCard key={match.id} match={match} onAnalyze={m => {setSelected(m);go("prematch");}}/>)}{filtered.length === 0 && <div className="empty-state">Aramana uygun maç bulunamadı.</div>}</section>
          <section className="bottom-grid"><div className="panel"><PanelHeading eyebrow="ANALİZ MOTORU" title="Veriden rapora" icon={BrainCircuit}/><div className="engine-steps"><div><span>01</span><div><strong>Veri toplama</strong><small>Güvenilir kaynaklardan maç ve takım bilgileri</small></div></div><div><span>02</span><div><strong>Modelleme</strong><small>İstatistiksel yöntemler ve olasılık kalibrasyonu</small></div></div><div><span>03</span><div><strong>Geri besleme</strong><small>Sonuçlarla model başarısının ölçülmesi</small></div></div></div></div><div className="panel"><PanelHeading eyebrow="ŞEFFAFLIK" title="Gerçek veri, gerçek ölçüm" icon={ShieldCheck}/><p className="panel-description">Veri sağlayıcısı bağlanmadan örnek sayılar tahmin gibi gösterilmeyecek. Başarı oranları yalnızca test edilmiş maçlardan hesaplanacak.</p></div></section>
        </>}
        {active === "prematch" && <>
          <PageIntro eyebrow="01 / MAÇ ÖNCESİ ANALİZ" title="Maçı başlamadan" accent="incele." description="Takım gücü, form, xG, kadro ve maç koşullarını bir araya getiren kapsamlı rapor."/>
          <div className="panel form-panel"><PanelHeading eyebrow="YENİ ANALİZ" title="Karşılaşma bilgileri" icon={Target}/><form className="match-form" onSubmit={e => {e.preventDefault();setRequestedMatch({home:homeTeam,away:awayTeam,league});}}><label>Ev sahibi takım<input value={homeTeam} onChange={e => setHomeTeam(e.target.value)} placeholder="Örn. Galatasaray" required/></label><div className="versus">VS</div><label>Deplasman takımı<input value={awayTeam} onChange={e => setAwayTeam(e.target.value)} placeholder="Örn. Fenerbahçe" required/></label><label className="full-field">Lig / organizasyon<input value={league} onChange={e => setLeague(e.target.value)} placeholder="Örn. Trendyol Süper Lig"/></label><button className="primary-btn full-field" type="submit">Analiz taslağı oluştur <ChevronRight size={16}/></button></form>
          {requestedMatch && <div className="requested-report"><b>{requestedMatch.home} – {requestedMatch.away}</b><span>{requestedMatch.league || "Lig belirtilmedi"}</span><p>Karşılaşma analizi hazırlandı. Gerçek form, xG, kadro ve olasılık raporunu üretmek için maç veri sağlayıcısı ve analiz motoru bağlantısı gerekiyor. Bu sürümde tahmin veya olasılık uydurulmaz.</p></div>}</div>
          <div className="section-heading"><div><div className="eyebrow">İNCELEME BAŞLIKLARI</div><h2>Maç öncesi kontrol listesi</h2></div></div>
          <div className="analysis-grid">
            <article className="panel mini-panel"><span className="mini-icon"><TrendingUp/></span><h3>Form ve güç</h3><p>Son 5/10/15 maç, rakip seviyesi, Elo puanı ve iç saha-deplasman ayrımı.</p></article>
            <article className="panel mini-panel"><span className="mini-icon"><Goal/></span><h3>Gol ve xG</h3><p>xG, xGA, şut kalitesi, gol beklentisi ve Poisson skor dağılımı.</p></article>
            <article className="panel mini-panel"><span className="mini-icon"><Users/></span><h3>Kadro ve taktik</h3><p>Sakatlık, ceza, muhtemel 11, diziliş, oyuncu eşleşmeleri ve yorgunluk.</p></article>
            <article className="panel mini-panel"><span className="mini-icon"><CloudSun/></span><h3>Maç koşulları</h3><p>Dinlenme süresi, seyahat, hava, saha ve fikstür yoğunluğu.</p></article>
            <article className="panel mini-panel"><span className="mini-icon"><ChartNoAxesCombined/></span><h3>Olasılık pazarı</h3><p>1X2, çifte şans, gol aralıkları, KG, ilk yarı ve takım golü.</p></article>
            <article className="panel mini-panel"><span className="mini-icon"><ShieldCheck/></span><h3>Risk ve güven</h3><p>Eksik veri, model belirsizliği, ters eşleşme ve sürpriz riski.</p></article>
          </div>
        </>}
        {active === "live" && <>
          <PageIntro eyebrow="02 / CANLI MAÇ ANALİZİ" title="Maçın nabzını" accent="anlık izle." description="Canlı skor ve olay akışına göre maç senaryosunu, istatistikleri ve olasılıkları güncelle."/>
          <EmptyFeed icon={Radio} title="Canlı maç veri bağlantısı bekleniyor" description="Gerçek zamanlı skor, dakika, şut, isabetli şut, tehlikeli atak, korner, kart, oyuncu değişikliği ve topa sahip olma verileri API bağlantısı tamamlandığında gösterilecek." tag="CANLI VERİ HENÜZ BAĞLI DEĞİL"/>
          <div className="analysis-grid"><article className="panel mini-panel"><span className="mini-icon live-text"><Timer/></span><h3>Maç olayları</h3><p>Gol, VAR, kart, sakatlık, değişiklik ve devre bilgileri zaman çizelgesinde.</p></article><article className="panel mini-panel"><span className="mini-icon"><Activity/></span><h3>Canlı performans</h3><p>Şut, xG akışı, ceza sahası aksiyonları, baskı ve atak yoğunluğu.</p></article><article className="panel mini-panel"><span className="mini-icon"><RefreshCw/></span><h3>Dinamik tahmin</h3><p>Skor ve maç durumuna göre 1X2 ve gol olasılıklarını yeniden hesaplama.</p></article></div>
          <div className="notice-panel"><b>Önemli teknik kural:</b> Canlı tahmin yalnızca olayın gerçekleştiği ana kadar mevcut olan verileri kullanacak. Maç sonu bilgisi canlı tahmine karışmayacak.</div>
        </>}
        {active === "postmatch" && <>
          <PageIntro eyebrow="03 / MAÇ SONRASI ANALİZ" title="Her maçtan" accent="öğren." description="Tahminleri gerçek sonuçlarla karşılaştır, model hatalarını bul ve performansı ölç."/>
          <EmptyFeed icon={ClipboardCheck} title="Henüz maç sonrası rapor yok" description="Maç öncesi tahminler ve maç sonuçları veritabanına kaydedilmeye başladığında her karşılaşma için otomatik değerlendirme üretilecek." tag="SONUÇ KAYDI BEKLENİYOR"/>
          <div className="analysis-grid"><article className="panel mini-panel"><span className="mini-icon"><Target/></span><h3>Tahmin karşılaştırma</h3><p>1X2, gol çizgisi, KG, ilk yarı ve skor tahminlerinin gerçekleşenlerle kıyası.</p></article><article className="panel mini-panel"><span className="mini-icon"><BarChart3/></span><h3>Hata analizi</h3><p>Hataları lig, takım, maç koşulu, model ve olasılık aralığına göre ayırma.</p></article><article className="panel mini-panel"><span className="mini-icon"><BrainCircuit/></span><h3>Model iyileştirme</h3><p>Brier skoru, Log Loss, kalibrasyon ve kronolojik testlerle güncelleme.</p></article></div>
        </>}
        {active === "accuracy" && <>
          <PageIntro eyebrow="MODEL PERFORMANSI" title="Başarıyı" accent="ölç." description="Model performansını geçmişte görülmemiş test maçlarında takip et; başarıyı şeffaf göster."/>
          <div className="metrics-grid"><Metric label="1X2 doğruluğu" value="—" note="Yeterli test verisi yok" icon={Target}/><Metric label="Gol tahmini hatası" value="—" note="MAE ile ölçülecek" icon={Goal} tone="purple"/><Metric label="Brier skoru" value="—" note="Düşük değer daha iyi" icon={Gauge} tone="green"/><Metric label="Test edilen maç" value="0" note="Henüz kayıt yok" icon={Database} tone="orange"/></div>
          <div className="notice-panel"><b>Model değerlendirme ilkesi:</b> Eğitim ve test verileri zaman sırasına göre ayrılacak. Geleceğe ait bilgi geçmiş tahminlerde kullanılmayacak. Tek bir yüksek başarı yüzdesi yerine örneklem sayısı ve hata ölçüleri de gösterilecek.</div>
        </>}
        {active === "insights" && <>
          <PageIntro eyebrow="İSTATİSTİK MERKEZİ" title="Veriyi" accent="anlamlandır." description="Skorzeka'nın analiz edeceği veri katmanları ve model bileşenleri."/>
          <div className="analysis-grid"><article className="panel mini-panel"><span className="mini-icon"><Database/></span><h3>Veri kaynakları</h3><p>Fikstür, sonuç, takım, oyuncu, sakatlık, canlı olay ve hava durumu sağlayıcıları.</p></article><article className="panel mini-panel"><span className="mini-icon"><Goal/></span><h3>Gol modelleri</h3><p>Poisson, düşük skor düzeltmesi için Dixon-Coles ve takım gücü için Elo.</p></article><article className="panel mini-panel"><span className="mini-icon"><ChartNoAxesCombined/></span><h3>Makine öğrenmesi</h3><p>Yeterli tarihsel veri oluştuğunda Gradient Boosting ve benzeri modeller.</p></article></div>
          <div className="notice-panel"><b>Veri sağlayıcı seçimi:</b> API-Football, Sportmonks ve football-data.org gibi seçenekler kapsam, maliyet, kullanım koşulu ve canlı veri gecikmesine göre karşılaştırılacak. Anahtarlar uygulama koduna yazılmayacak; sunucu tarafında güvenli tutulacak.</div>
        </>}
        {active === "saved" && <>
          <PageIntro eyebrow="TAKİP LİSTEM" title="Takip ettiğin" accent="karşılaşmalar." description="Favori takımlar ve takip edilen maçlar veritabanı bağlantısından sonra burada listelenecek."/>
          <EmptyFeed icon={HeartPulse} title="Takip listesi henüz boş" description="Takım ve maçları kaydetme özelliği Supabase kullanıcı/veri altyapısı kurulduğunda etkinleştirilecek." tag="VERİTABANI BEKLENİYOR"/>
        </>}
        <footer><span>© 2026 Skorzeka</span><span>İstatistik odaklı futbol analiz platformu</span><span className="demo-notice">ÖN İZLEME · GERÇEK VERİ DEĞİL</span></footer>
      </div>
    </main>
    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><section className="analysis-modal" onClick={e => e.stopPropagation()}><button className="close-btn" onClick={() => setSelected(null)}><X size={18}/></button><span className="eyebrow">MAÇ ÖN ANALİZİ</span><h2>{selected.home} <span>–</span> {selected.away}</h2><div className="insight-box"><Sparkles size={17}/><div><strong>Analiz başlığı açıldı</strong><p>Bu maçın gerçek form, xG, kadro ve olasılık verileri henüz bağlı değil. Veri sağlayıcısı bağlandığında ayrıntılı rapor üretilecek.</p></div></div><p className="disclaimer">Kartta görünen takım formu ve sıralama bilgileri örnek arayüz verisidir; gerçek maç verisi değildir.</p></section></div>}
    </div>;
}