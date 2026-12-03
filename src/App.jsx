import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import {
  Activity, ArrowUpRight, BarChart3, Bell, CalendarDays, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Database, Filter, Gauge, Goal,
  Home, Menu, Search, Settings2, ShieldCheck, Sparkles, Target,
  TrendingUp, Trophy, X, Radio, ClipboardCheck, BrainCircuit, HeartPulse,
  CloudSun, Users, CircleDot, Timer, RefreshCw, Zap, ScanSearch,
  SlidersHorizontal, CircleCheck, AlertTriangle, Download, UserPlus, UserCheck
} from "lucide-react";

const nav = [
  { section: "ÇALIŞMA ALANI", items: [
    { id: "overview", label: "Genel Bakış", icon: Home },
    { id: "matches", label: "Maç Merkezi", icon: CalendarDays },
    { id: "prematch", label: "Maç Analizi", icon: ScanSearch },
    { id: "live", label: "Canlı Takip", icon: Radio },
    { id: "postmatch", label: "Maç Sonrası", icon: ClipboardCheck }
  ]},
  { section: "İÇGÖRÜ & MODEL", items: [
    { id: "accuracy", label: "Model Performansı", icon: BarChart3 },
    { id: "insights", label: "Veri Laboratuvarı", icon: Database },
    { id: "saved", label: "Takip Listem", icon: HeartPulse }
  ]}
];

const phases = [
  { n: "01", title: "Maç öncesi", desc: "Form, takım gücü, xG, kadro ve olasılık modellemesi.", icon: Target, id: "prematch", color: "mint" },
  { n: "02", title: "Canlı analiz", desc: "Maç akışı, baskı, olaylar ve güncel olasılıklar.", icon: Radio, id: "live", color: "violet" },
  { n: "03", title: "Maç sonrası", desc: "Tahmin doğrulama, hata analizi ve model öğrenimi.", icon: ClipboardCheck, id: "postmatch", color: "amber" }
];

function Badge({ children, tone = "neutral" }) { return <span className={`badge ${tone}`}>{children}</span>; }
function PageTitle({ eyebrow, title, accent, desc, right }) {
  return <div className="page-title"><div><div className="eyebrow">{eyebrow}</div><h1>{title} <em>{accent}</em></h1><p>{desc}</p></div>{right}</div>;
}
function Metric({ label, value, note, icon: Icon, tone = "mint" }) {
  return <article className="metric"><div className="metric-head"><span>{label}</span><i className={tone}><Icon size={17}/></i></div><strong>{value}</strong><small>{note}</small></article>;
}
function Empty({ icon: Icon = Database, title, desc, label = "VERİ BAĞLANTISI BEKLENİYOR" }) {
  return <div className="empty"><div className="empty-icon"><Icon size={25}/></div><h3>{title}</h3><p>{desc}</p><Badge tone="amber">{label}</Badge></div>;
}
function Section({ eyebrow, title, action }) {
  return <div className="section-head"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{action}</div>;
}

function AuthScreen() {
  const [mode, setMode] = useState("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { data: { display_name: name.trim() } } });
        if (error) throw error;
        if (data.session) setMessage("Hesabın oluşturuldu. Skorzeka'ya giriş yapılıyor...");
        else setMessage("Kayıt başarılı. E-posta adresine gelen doğrulama bağlantısına tıkla; ardından giriş yapabilirsin.");
      } else if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: window.location.origin });
        if (error) throw error;
        setMessage("Şifre yenileme bağlantısı e-posta adresine gönderildi.");
      }
    } catch (err) { setError(err.message || "İşlem tamamlanamadı."); }
    finally { setBusy(false); }
  };
  return <div className="auth-screen"><div className="auth-glow auth-glow-a"/><div className="auth-glow auth-glow-b"/>
    <div className="auth-card"><div className="auth-brand"><div className="brand-logo"><Activity size={23}/></div><div><b>SKOR<span>ZEKA</span></b><small>FOOTBALL INTELLIGENCE</small></div></div>
      <div className="auth-kicker"><span className="pulse"/> FUTBOL ANALİZ PLATFORMU</div>
      <h1>{mode === "signup" ? "Hesabını oluştur." : mode === "login" ? "Tekrar hoş geldin." : "Şifreni yenile."}</h1>
      <p className="auth-subtitle">{mode === "signup" ? "Maç analizlerini kaydetmek ve kişisel çalışma alanını oluşturmak için kayıt ol." : mode === "login" ? "Skorzeka çalışma alanına güvenli şekilde giriş yap." : "Kayıtlı e-posta adresini yaz; sana yenileme bağlantısı gönderelim."}</p>
      <form onSubmit={submit} className="auth-form">
        {mode === "signup" && <label>AD SOYAD<input value={name} onChange={e=>setName(e.target.value)} placeholder="Adın ve soyadın" required autoComplete="name"/></label>}
        <label>E-POSTA<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="ornek@eposta.com" required autoComplete="email"/></label>
        {mode !== "reset" && <label>ŞİFRE<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="En az 6 karakter" minLength={6} required autoComplete={mode === "signup" ? "new-password" : "current-password"}/></label>}
        {mode === "login" && <button type="button" className="auth-text-link forgot" onClick={()=>{setMode("reset");setError("");setMessage("");}}>Şifremi unuttum</button>}
        {error && <div className="auth-alert error">{error}</div>}
        {message && <div className="auth-alert success">{message}</div>}
        <button className="btn-primary auth-submit" type="submit" disabled={busy}>{busy ? "İşleniyor..." : mode === "signup" ? "Hesap oluştur" : mode === "login" ? "Giriş yap" : "Yenileme bağlantısı gönder"} <ArrowUpRight size={16}/></button>
      </form>
      <div className="auth-switch">{mode === "signup" ? <>Zaten hesabın var mı? <button onClick={()=>{setMode("login");setError("");setMessage("");}}>Giriş yap</button></> : mode === "login" ? <>Henüz hesabın yok mu? <button onClick={()=>{setMode("signup");setError("");setMessage("");}}>Kayıt ol</button></> : <>Giriş ekranına dön <button onClick={()=>{setMode("login");setError("");setMessage("");}}>Giriş yap</button></>}</div>
      <div className="auth-security"><ShieldCheck size={15}/> Hesap güvenliği Supabase tarafından korunur.</div>
    </div>
  </div>;
}


function formatAdminNumber(value) {
  return new Intl.NumberFormat("tr-TR").format(Number(value || 0));
}

function MiniBars({ title, items = [] }) {
  const max = Math.max(1, ...items.map(item => Number(item.count || 0)));
  const total = items.reduce((sum, item) => sum + Number(item.count || 0), 0);
  return <section className="surface admin-chart">
    <div className="admin-chart-head"><div><span className="eyebrow">SON 7 GÜN</span><h2>{title}</h2></div><strong>{formatAdminNumber(total)}</strong></div>
    <div className="chart-bars">{items.map(item => <div className="chart-bar-wrap" key={item.date}>
      <div className="chart-bar-track"><div className="chart-bar-fill" style={{ height: String(Math.max(5, Number(item.count || 0) / max * 100)) + "%" }}/></div>
      <b>{formatAdminNumber(item.count)}</b>
      <small>{new Intl.DateTimeFormat("tr-TR", { weekday: "short" }).format(new Date(item.date + "T12:00:00"))}</small>
    </div>)}</div>
  </section>;
}

function AdminDashboard({ data, loading, error, onRefresh }) {
  const users = data?.recent_users || [];
  return <>
    <PageTitle eyebrow="ADMIN CONTROL CENTER / 08" title="Yönetim" accent="paneli." desc="Skorzeka kullanıcılarını, kayıtları ve uygulama yüklemelerini tek merkezden takip et." right={<button className="btn-secondary" onClick={onRefresh}><RefreshCw size={15}/> Verileri yenile</button>}/>
    {error && <div className="admin-error"><AlertTriangle size={17}/>{error}</div>}
    {loading && !data ? <div className="surface admin-loading">Yönetim verileri yükleniyor...</div> : <>
      <div className="admin-metrics">
        <Metric label="PWA uygulama yüklemesi" value={formatAdminNumber(data?.pwa_installs_total)} note={formatAdminNumber(data?.pwa_install_users) + " farklı kullanıcı"} icon={Download}/>
        <Metric label="Toplam kayıtlı kullanıcı" value={formatAdminNumber(data?.users_total)} note="Tüm üyelikler" icon={Users} tone="violet"/>
        <Metric label="Son 7 gün yeni kayıt" value={formatAdminNumber(data?.users_new_7d)} note="Yeni oluşturulan hesaplar" icon={UserPlus} tone="blue"/>
        <Metric label="Son 7 gün yükleme" value={formatAdminNumber(data?.pwa_installs_7d)} note="Yeni PWA yüklemeleri" icon={Download} tone="amber"/>
        <Metric label="Aktif hesap" value={formatAdminNumber(data?.users_active)} note="Kullanıma açık üyelikler" icon={UserCheck}/>
        <Metric label="Askıya alınmış" value={formatAdminNumber(data?.users_suspended)} note="Erişimi kısıtlanan hesaplar" icon={ShieldCheck} tone="amber"/>
      </div>
      <div className="admin-chart-grid">
        <MiniBars title="Günlük yeni kayıt" items={data?.daily_signups || []}/>
        <MiniBars title="Günlük uygulama yüklemesi" items={data?.daily_installs || []}/>
      </div>
      <section className="surface admin-users">
        <div className="admin-chart-head"><div><span className="eyebrow">ÜYELİK YÖNETİMİ</span><h2>Son kayıt olan kullanıcılar</h2></div><Badge tone="neutral">{formatAdminNumber(data?.users_total)} ÜYE</Badge></div>
        {users.length ? <div className="admin-user-list">{users.map((user, index) => <div className="admin-user-row" key={(user.email || "user") + "-" + index}>
          <div className="admin-user-avatar">{(user.email || "?").slice(0,1).toUpperCase()}</div>
          <div className="admin-user-main"><b>{user.email || "E-posta bilgisi yok"}</b><small>Kayıt: {user.created_at ? new Date(user.created_at).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "—"}</small></div>
          <div className="admin-user-meta"><Badge tone={user.account_status === "active" ? "neutral" : "amber"}>{user.account_status === "active" ? "AKTİF" : "ASKIDA"}</Badge><small>{user.last_sign_in_at ? "Son giriş: " + new Date(user.last_sign_in_at).toLocaleDateString("tr-TR") : "Henüz giriş yapmadı"}</small></div>
        </div>)}</div> : <div className="admin-empty">Henüz kayıtlı kullanıcı bulunmuyor.</div>}
      </section>
      <div className="admin-footnote"><ShieldCheck size={15}/> Bu panel yalnızca yönetici hesabına açıktır. Yükleme sayısı, PWA olarak kurulup oturum açmış cihazları gösterir; Play Store indirmesi değildir.</div>
      <div className="admin-updated">Son güncelleme: {data?.generated_at ? new Date(data.generated_at).toLocaleString("tr-TR") : "—"}</div>
    </>}
  </>;
}

function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const isAdmin = session?.user?.app_metadata?.role === "admin";
  const [adminData, setAdminData] = useState(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [adminRefresh, setAdminRefresh] = useState(0);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, []);
  const [active, setActive] = useState("overview");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [competition, setCompetition] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [report, setReport] = useState(null);
  const [analysisTab, setAnalysisTab] = useState("overview");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!session?.user?.id) return;
    const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const recordInstall = async (force = false) => {
      if (!force && !isStandalone()) return;
      try {
        let installId = window.localStorage.getItem("skorzeka_pwa_install_id");
        if (!installId) {
          installId = window.crypto.randomUUID();
          window.localStorage.setItem("skorzeka_pwa_install_id", installId);
        }
        const { error } = await supabase.rpc("skorzeka_record_install", { p_install_id: installId });
        if (error) console.warn("Skorzeka install analytics:", error.message);
      } catch (error) {
        console.warn("Skorzeka install analytics unavailable:", error);
      }
    };
    recordInstall();
    const onInstalled = () => recordInstall(true);
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, [session?.user?.id]);

  useEffect(() => {
    if (!session?.user?.id || !isAdmin || active !== "admin") return;
    let cancelled = false;
    setAdminLoading(true);
    setAdminError("");
    supabase.rpc("skorzeka_admin_overview").then(({ data, error }) => {
      if (cancelled) return;
      if (error) setAdminError(error.message || "Yönetim verileri alınamadı.");
      else setAdminData(data);
    }).finally(() => { if (!cancelled) setAdminLoading(false); });
    return () => { cancelled = true; };
  }, [session?.user?.id, isAdmin, active, adminRefresh]);

  const current = (isAdmin ? [...nav, { section: "YÖNETİM", items: [{ id: "admin", label: "Yönetim Paneli", icon: ShieldCheck }] }] : nav).flatMap(g => g.items).find(x => x.id === active)?.label || "Genel Bakış";
  const filteredNav = useMemo(() => isAdmin ? [...nav, { section: "YÖNETİM", items: [{ id: "admin", label: "Yönetim Paneli", icon: ShieldCheck }] }] : nav, [isAdmin]);
  const go = id => { setActive(id); setMobileOpen(false); setReport(null); };
  const startAnalysis = e => {
    e.preventDefault();
    setReport({ home: home.trim(), away: away.trim(), competition: competition.trim(), date: matchDate });
  };

  if (authLoading) return <div className="auth-loading"><div className="brand-logo"><Activity size={22}/></div><span>Skorzeka hazırlanıyor...</span></div>;
  if (!session) return <AuthScreen />;
  return <div className="app">
    <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-logo"><Activity size={22}/></div><div><b>SKOR<span>ZEKA</span></b><small>FOOTBALL INTELLIGENCE</small></div><button className="close-mobile" onClick={() => setMobileOpen(false)}><X size={19}/></button></div>
      <div className="workspace"><span className="workspace-label">WORKSPACE</span><div className="workspace-select"><div className="workspace-avatar">S</div><span><b>Skorzeka Studio</b><small>Analiz çalışma alanı</small></span><ChevronDown size={15}/></div></div>
      {filteredNav.map(group => <div className="nav-group" key={group.section}><span className="nav-label">{group.section}</span>{group.items.map(item => <button key={item.id} className={active === item.id ? "nav-link selected" : "nav-link"} onClick={() => go(item.id)}><item.icon size={17}/><span>{item.label}</span>{item.id === "live" && <i className="live-tag">LIVE</i>}</button>)}</div>)}
      <div className="sidebar-bottom"><div className="sidebar-help"><div className="help-symbol"><CircleHelp size={17}/></div><b>Skorzeka nasıl çalışır?</b><p>Veri kaynakları, modeller ve analiz metodolojisini keşfet.</p><button onClick={() => go("insights")}>Sistemi keşfet <ArrowUpRight size={14}/></button></div><div className="profile-row"><div className="profile-avatar">SZ</div><span><b>{session.user.user_metadata?.display_name || session.user.email}</b><small>{isAdmin ? "Yönetici hesabı" : "Üye hesabı"}</small></span><Settings2 size={16}/></div></div>
    </aside>
    {mobileOpen && <button className="scrim" aria-label="Menüyü kapat" onClick={() => setMobileOpen(false)}/>}
    <main className="main">
      <header className="topbar"><div className="top-left"><button className="menu-toggle" onClick={() => setMobileOpen(true)}><Menu size={20}/></button><div className="crumb"><span>Skorzeka</span><ChevronRight size={14}/><b>{current}</b></div></div><div className="top-right"><div className="connection"><i/> Sistem ön izlemesi</div><button className="top-icon" aria-label="Bildirimler"><Bell size={18}/><i/></button><div className="top-profile" title={session.user.email}>SZ</div><button className="auth-logout" onClick={() => supabase.auth.signOut()}>Çıkış yap</button></div></header>
      <div className="content">
        {active === "overview" && <>
          <div className="hero"><div><div className="hero-kicker"><span className="pulse"/> FUTBOL ANALİZ PLATFORMU <span className="hero-version">BETA / 0.3</span></div><h1>Futbolu verilerle<br/><em>analiz et.</em></h1><p>Her maçın istatistiklerini, olasılıklarını ve performansını tek merkezden incele.</p><div className="hero-actions"><button className="btn-primary" onClick={() => go("prematch")}><ScanSearch size={16}/> Yeni maç analizi <ArrowUpRight size={15}/></button><button className="btn-secondary" onClick={() => go("insights")}>Analiz metodolojisi <ChevronRight size={15}/></button></div></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orb-core"><Activity size={43}/></div><span className="orbit-node node-a"><Target size={16}/></span><span className="orbit-node node-b"><BarChart3 size={16}/></span><span className="orbit-node node-c"><Zap size={16}/></span><div className="art-caption"><span>ANALYTICS ENGINE</span><b>3-PHASE INTELLIGENCE</b></div></div></div>
          <div className="metrics"><Metric label="Analiz aşaması" value="03" note="Öncesi · Canlı · Sonrası" icon={Activity}/><Metric label="Model yaklaşımı" value="01" note="İstatistiksel temel altyapı" icon={BrainCircuit} tone="violet"/><Metric label="Veri bağlantısı" value="—" note="Sağlayıcı entegrasyonu bekleniyor" icon={Database} tone="blue"/><Metric label="Doğrulanmış tahmin" value="—" note="Test edilmiş tahmin henüz yok" icon={ShieldCheck} tone="amber"/></div>
          <Section eyebrow="ANALİZ AKIŞI" title="Bir maç. Üç farklı bakış." action={<button className="text-action" onClick={() => go("insights")}>Metodolojiyi incele <ArrowUpRight size={14}/></button>}/>
          <div className="phase-grid">{phases.map(p => <button className="phase-card" key={p.id} onClick={() => go(p.id)}><div className={`phase-icon ${p.color}`}><p.icon size={20}/></div><div className="phase-copy"><span>{p.n} / ANALİZ MODÜLÜ</span><b>{p.title}</b><small>{p.desc}</small></div><ArrowUpRight size={16}/></button>)}</div>
          <div className="dashboard-grid"><section className="surface"><Section eyebrow="MAÇ MERKEZİ" title="Karşılaşma ara" action={<button className="text-action" onClick={() => go("matches")}>Tüm maçlar <ChevronRight size={14}/></button>}/><div className="search-field"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Takım, lig veya karşılaşma ara..."/><kbd>⌕</kbd></div><Empty icon={CalendarDays} title="Fikstür verisi henüz bağlı değil" desc="Ligler, maç saatleri ve karşılaşma listesi güvenilir futbol veri kaynağı bağlandığında burada otomatik görüntülenecek." label="CANLI FİKSTÜR BEKLENİYOR"/></section><section className="surface methodology"><Section eyebrow="ANALİZ MOTORU" title="Veriden içgörüye"/><div className="method-list"><div><span>01</span><div><b>Veri toplama</b><small>Fikstür, takım, oyuncu ve maç olayları</small></div><Badge tone="neutral">Kaynak</Badge></div><div><span>02</span><div><b>Modelleme</b><small>Poisson, Dixon–Coles ve Elo</small></div><Badge tone="neutral">Motor</Badge></div><div><span>03</span><div><b>Doğrulama</b><small>Kalibrasyon ve kronolojik test</small></div><Badge tone="neutral">Kalite</Badge></div></div><div className="method-note"><ShieldCheck size={17}/><p>Veri kaynağı bağlanmadan tahmin veya başarı oranı üretilmez.</p></div></section></div>
        </>}
        {active === "admin" && isAdmin && <AdminDashboard data={adminData} loading={adminLoading} error={adminError} onRefresh={() => setAdminRefresh(value => value + 1)}/>}
        {active === "matches" && <><PageTitle eyebrow="MATCH CENTER / 01" title="Maç" accent="merkezi." desc="Fikstürleri keşfet, karşılaşmaları filtrele ve analiz için seç." right={<Badge tone="amber">FİKSTÜR API BEKLENİYOR</Badge>}/><div className="surface"><div className="match-filters"><div className="search-field"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Takım veya lig ara..."/></div><button className="btn-secondary"><Filter size={15}/> Filtreler</button><button className="btn-secondary"><CalendarDays size={15}/> Tarih seç</button></div><Empty icon={CalendarDays} title="Henüz karşılaşma verisi alınmıyor" desc="Maç merkezi; ülke, lig, tarih ve takım filtreleriyle gerçek fikstürü listeleyecek. Bir maçı seçtiğinde aynı maçın detaylı analizine geçebileceksin."/></div></>}
        {active === "prematch" && <><PageTitle eyebrow="PRE-MATCH INTELLIGENCE / 02" title="Maç öncesi" accent="analiz." desc="Karşılaşmayı tanımla. Skorzeka; takım gücünü, gol beklentisini, kadroyu ve maç koşullarını tek raporda birleştirecek."/><div className="analysis-layout"><section className="surface form-surface"><div className="surface-heading"><div><span className="eyebrow">YENİ ANALİZ OLUŞTUR</span><h2>Karşılaşma bilgileri</h2><p>Analiz için maçın temel bilgilerini gir.</p></div><div className="heading-icon"><Target size={20}/></div></div><form onSubmit={startAnalysis} className="match-form"><label>EV SAHİBİ<input value={home} onChange={e => setHome(e.target.value)} placeholder="Örn. Galatasaray" required/></label><div className="versus">VS</div><label>DEPLASMAN<input value={away} onChange={e => setAway(e.target.value)} placeholder="Örn. Fenerbahçe" required/></label><label>LİG / ORGANİZASYON<input value={competition} onChange={e => setCompetition(e.target.value)} placeholder="Örn. Trendyol Süper Lig"/></label><label>MAÇ TARİHİ<input type="date" value={matchDate} onChange={e => setMatchDate(e.target.value)}/></label><button className="btn-primary submit-analysis" type="submit"><Sparkles size={16}/> Analiz raporu oluştur <ArrowUpRight size={15}/></button></form>{report && <div className="report-state"><div className="report-state-head"><CircleCheck size={19}/><b>Analiz talebi oluşturuldu</b></div><h3>{report.home} <span>–</span> {report.away}</h3><small>{report.competition || "Lig belirtilmedi"} {report.date ? "· " + report.date : ""}</small><p>Bu karşılaşma için analiz taslağı hazır. Gerçek takım istatistikleri, sakatlıklar, xG ve olasılıkları hesaplamak için maç veri sağlayıcısı henüz bağlanmadı. Bu nedenle sahte tahmin gösterilmiyor.</p><Badge tone="amber">GERÇEK VERİ BEKLENİYOR</Badge></div>}</section><aside className="surface checklist"><span className="eyebrow">RAPOR KAPSAMI</span><h2>Analiz katmanları</h2>{[{i:TrendingUp,t:"Takım gücü",d:"Form, Elo ve saha avantajı"},{i:Goal,t:"Gol profili",d:"xG, xGA ve gol dağılımı"},{i:Users,t:"Kadro & taktik",d:"Eksikler, diziliş ve eşleşmeler"},{i:CloudSun,t:"Maç koşulları",d:"Dinlenme, hava ve seyahat"},{i:BarChart3,t:"Olasılık modelleri",d:"1X2, gol, KG ve skor"},{i:ShieldCheck,t:"Risk analizi",d:"Veri kalitesi ve belirsizlik"}].map((x,i)=><div className="check-row" key={i}><span><x.i size={16}/></span><div><b>{x.t}</b><small>{x.d}</small></div><ChevronRight size={15}/></div>)}</aside></div><Section eyebrow="MODEL MİMARİSİ" title="Tek tahmin değil, birden fazla model"/><div className="model-grid"><div className="model-card"><b>Poisson</b><small>Gol sayısı ve skor olasılıkları</small></div><div className="model-card"><b>Dixon–Coles</b><small>Düşük skorlu maç düzeltmesi</small></div><div className="model-card"><b>Elo Rating</b><small>Rakip gücüne göre takım seviyesi</small></div><div className="model-card"><b>Ensemble ML</b><small>Yeterli veri oluştuğunda model birleşimi</small></div></div></>}
        {active === "live" && <><PageTitle eyebrow="LIVE INTELLIGENCE / 03" title="Canlı maç" accent="takibi." desc="Maçın akışını olay bazında izle; skor, tempo ve saha içi verilerle olasılıkları güncelle." right={<Badge tone="red"><span className="live-dot"/> CANLI AKIŞ BAĞLI DEĞİL</Badge>}/><Empty icon={Radio} title="Canlı veri akışı bekleniyor" desc="Skor, dakika, şutlar, isabetli şutlar, xG, tehlikeli ataklar, korner, kart ve oyuncu değişiklikleri canlı API bağlantısından alınacak."/><div className="feature-grid"><div className="feature"><Timer/><b>Olay zaman çizelgesi</b><small>Gol, VAR, kart, değişiklik ve devre bilgisi</small></div><div className="feature"><Activity/><b>Canlı performans</b><small>Şut, xG akışı, baskı ve atak yoğunluğu</small></div><div className="feature"><RefreshCw/><b>Dinamik olasılık</b><small>Maç durumuna göre yeniden hesaplama</small></div></div><div className="notice"><AlertTriangle size={17}/><p>Canlı model yalnızca o ana kadar bilinen verileri kullanacak. Maç bittikten sonra oluşan veriler geçmiş canlı tahminlere sızdırılmayacak.</p></div></>}
        {active === "postmatch" && <><PageTitle eyebrow="POST-MATCH REVIEW / 04" title="Maç sonrası" accent="değerlendirme." desc="Önceden kaydedilmiş tahminleri gerçek sonuçlarla karşılaştır ve modelin nerede hata yaptığını bul."/><Empty icon={ClipboardCheck} title="Henüz doğrulanacak maç yok" desc="Maç öncesi tahminler ve resmi maç sonuçları kaydedilmeye başladığında otomatik rapor, model hataları ve öğrenim notları burada listelenecek."/><div className="feature-grid"><div className="feature"><Target/><b>Tahmin karşılaştırma</b><small>1X2, gol çizgisi, KG ve skor</small></div><div className="feature"><BarChart3/><b>Hata analizi</b><small>Lig, model ve olasılık aralığına göre</small></div><div className="feature"><BrainCircuit/><b>Model iyileştirme</b><small>Kalibrasyon ve zaman bazlı testler</small></div></div></>}
        {active === "accuracy" && <><PageTitle eyebrow="MODEL GOVERNANCE / 05" title="Model" accent="performansı." desc="Tahmin kalitesini yalnızca doğrulukla değil, olasılık kalibrasyonu ve test örneklemiyle ölç."/><div className="metrics"><Metric label="1X2 doğruluğu" value="—" note="Test örneklemi oluşmadı" icon={Target}/><Metric label="Brier skoru" value="—" note="Düşük değer daha iyi" icon={Gauge} tone="violet"/><Metric label="Log Loss" value="—" note="Düşük değer daha iyi" icon={BarChart3} tone="blue"/><Metric label="Test maçı" value="0" note="Kronolojik test bekleniyor" icon={Database} tone="amber"/></div><div className="surface"><Section eyebrow="MODEL KALİTE KONTROLÜ" title="Güvenilir değerlendirme ilkeleri"/><div className="principles"><p><CircleCheck/> Eğitim ve test verileri zamana göre ayrılır.</p><p><CircleCheck/> Tahmin anından sonra oluşan bilgi kullanılmaz.</p><p><CircleCheck/> Örneklem sayısı ve güven aralığı gösterilir.</p><p><CircleCheck/> Olasılık kalibrasyonu düzenli kontrol edilir.</p></div></div></>}
        {active === "insights" && <><PageTitle eyebrow="DATA & MODEL LAB / 06" title="Veri" accent="laboratuvarı." desc="Kaynakların kalitesini, model metodolojisini ve veri güvenliğini tek merkezden yönet."/><div className="tabs">{["overview","sources","models","quality"].map((t,i)=><button className={analysisTab===t?"active":""} onClick={()=>setAnalysisTab(t)} key={t}>{["Genel bakış","Veri kaynakları","Modeller","Veri kalitesi"][i]}</button>)}</div>{analysisTab==="overview" && <div className="feature-grid"><div className="feature"><Database/><b>Veri katmanı</b><small>Fikstür, sonuç, takım, oyuncu ve maç olayları</small></div><div className="feature"><BrainCircuit/><b>Model katmanı</b><small>Poisson, Dixon–Coles, Elo ve ML</small></div><div className="feature"><ShieldCheck/><b>Güven katmanı</b><small>Kalibrasyon, test ve veri doğrulama</small></div></div>}{analysisTab==="sources" && <div className="surface"><h2>Veri sağlayıcı değerlendirmesi</h2><p className="muted">API-Football, Sportmonks ve football-data.org; lig kapsamı, geçmiş veri derinliği, canlı güncelleme, xG erişimi, fiyat ve lisans koşullarına göre karşılaştırılacak. Henüz sağlayıcı seçilmedi.</p><Badge tone="amber">ENTEGRASYON ÖNCESİ</Badge></div>}{analysisTab==="models" && <div className="model-grid"><div className="model-card"><b>Poisson / Dixon–Coles</b><small>Gol olasılık matrisi ve skor dağılımı</small></div><div className="model-card"><b>Elo</b><small>Rakip ve saha avantajı ile güç puanı</small></div><div className="model-card"><b>Gradient Boosting</b><small>Yeterli tarihsel veri sonrası ML</small></div><div className="model-card"><b>Calibration</b><small>Olasılıkların gerçek frekansla uyumu</small></div></div>}{analysisTab==="quality" && <div className="surface"><h2>Veri kalite kuralları</h2><div className="principles"><p><CircleCheck/> Kaynağı ve güncelleme zamanı kaydedilir.</p><p><CircleCheck/> Eksik alanlar tahmine dahil edilmez.</p><p><CircleCheck/> Çelişkili veriler işaretlenir.</p><p><CircleCheck/> API anahtarları tarayıcıda tutulmaz.</p></div></div>}</>}
        {active === "saved" && <><PageTitle eyebrow="PERSONAL WATCHLIST / 07" title="Takip" accent="listem." desc="Favori takımlarını ve takip ettiğin maçları tek yerde topla."/><Empty icon={HeartPulse} title="Takip listen hazır olduğunda burada" desc="Takım ve maç kaydetme özelliği kullanıcı hesabı ve Supabase veritabanı bağlandığında etkinleşecek."/></>}
        <footer><span>© 2026 SKORZEKA</span><span>Football intelligence · Built for better decisions</span><span className="footer-status"><i/> DATA TRANSPARENCY FIRST</span></footer>
      </div>
    </main>
  </div>;
}
export default App;
