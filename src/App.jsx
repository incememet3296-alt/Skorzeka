import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import MatchCenter from "./components/MatchCenter.jsx";
import HomeWinOver25 from "./components/HomeWinOver25.jsx";
import ModelPerformance from "./components/ModelPerformance.jsx";
import PostMatchReview from "./components/PostMatchReview.jsx";
import LiveCenter from "./components/LiveCenter.jsx";
import BettingBrowser from "./components/BettingBrowser.jsx";
import {
  Activity, ArrowUpRight, BarChart3, Bell, CalendarDays, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Database, Filter, Gauge, Goal,
  Home, Menu, Search, Settings2, ShieldCheck, Sparkles, Target,
  TrendingUp, Trophy, X, Radio, ClipboardCheck, BrainCircuit, HeartPulse,
  CloudSun, Users, CircleDot, Timer, RefreshCw, Zap, ScanSearch,
  SlidersHorizontal, CircleCheck, AlertTriangle, Download, UserPlus, UserCheck, Globe
} from "lucide-react";

const nav = [
  { section: "ÇALIŞMA ALANI", items: [
    { id: "overview", label: "Genel Bakış", icon: Home },
    { id: "matches", label: "Maç Merkezi", icon: CalendarDays },
    { id: "prematch", label: "Maç Analizi", icon: ScanSearch },
    { id: "homewin25", label: "1 + 2.5 ÜST Maçları", icon: Goal },
    { id: "external", label: "Nesine ve Harici Maç Analizi", icon: ScanSearch },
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
  { n: "01", title: "Maç öncesi", desc: "Bu sezon takım formu, gol performansı, lig ortalaması ve olasılık modellemesi.", icon: Target, id: "prematch", color: "mint" },
  { n: "02", title: "Canlı takip", desc: "Canlı skor ve dakika takibi; maç öncesi tahminleri gerçek sonuçlarla karşılaştırma.", icon: Radio, id: "live", color: "violet" },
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
        if (data.session) setMessage("Hesabın oluşturuldu. SKORZE AI'ya giriş yapılıyor...");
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
    <div className="auth-card"><div className="auth-brand"><div className="brand-logo"><Activity size={23}/></div><div><b>SKORZE <span>AI</span></b><small>FOOTBALL INTELLIGENCE</small></div></div>
      <div className="auth-kicker"><span className="pulse"/> FUTBOL ANALİZ PLATFORMU</div>
      <h1>{mode === "signup" ? "Hesabını oluştur." : mode === "login" ? "Tekrar hoş geldin." : "Şifreni yenile."}</h1>
      <p className="auth-subtitle">{mode === "signup" ? "Maç analizlerini kaydetmek ve kişisel çalışma alanını oluşturmak için kayıt ol." : mode === "login" ? "SKORZE AI çalışma alanına güvenli şekilde giriş yap." : "Kayıtlı e-posta adresini yaz; sana yenileme bağlantısı gönderelim."}</p>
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
  const [apiFootballKey, setApiFootballKey] = useState("");
  const [apiFootballLeague, setApiFootballLeague] = useState("Süper Lig");
  const [apiFootballBusy, setApiFootballBusy] = useState(false);
  const [apiFootballMessage, setApiFootballMessage] = useState("");
  const [apiFootballError, setApiFootballError] = useState("");
  const connectApiFootball = async (event) => {
    event.preventDefault();
    setApiFootballBusy(true); setApiFootballMessage(""); setApiFootballError("");
    try {
      const { data: result, error: invokeError } = await supabase.functions.invoke("skorzeka-api-football-player-sync", {
        body: { api_football_api_key: apiFootballKey.trim(), league: apiFootballLeague }
      });
      if (invokeError) throw invokeError;
      if (!result?.success) throw new Error(result?.error || "Oyuncu verileri alınamadı.");
      setApiFootballMessage(`${result.league}: ${formatAdminNumber(result.players_saved)} oyuncu profili, ${formatAdminNumber(result.players_with_season_stats)} sezon istatistiği kaydedildi. ${formatAdminNumber(result.pages_synced)} sayfa işlendi; ${result.next_page > 1 ? "sonraki aktarım sayfası " + result.next_page : "lig aktarımı tamamlandı"}. Günlük kalan istek: ${result.remaining_daily_requests ?? "bilinmiyor"}.`);
      setApiFootballKey("");
      onRefresh?.();
    } catch (err) {
      setApiFootballError(err.message || "API-Football bağlantısı kurulamadı.");
    } finally { setApiFootballBusy(false); }
  };
  return <>
    <PageTitle eyebrow="ADMIN CONTROL CENTER / 08" title="Yönetim" accent="paneli." desc="SKORZE AI kullanıcılarını, kayıtları ve uygulama yüklemelerini tek merkezden takip et." right={<button className="btn-secondary" onClick={onRefresh}><RefreshCw size={15}/> Verileri yenile</button>}/>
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
      <div className="admin-data-heading"><span className="eyebrow">VERİ SAĞLIĞI / MATCH INTELLIGENCE</span><h2>Maç verisi ve kaynak kapsamı</h2></div>
      <div className="admin-metrics admin-data-metrics">
        <Metric label="Tamamlanan maç" value={formatAdminNumber(data?.matches_finished)} note={formatAdminNumber(data?.matches_total) + " toplam maç kaydı"} icon={Goal} tone="mint"/>
        <Metric label="Tarihsel arşiv" value={formatAdminNumber(data?.historical_matches_total)} note="OpenFootball CC0 geçmiş sonuçları" icon={Database} tone="violet"/>
        <Metric label="İstatistikli maç" value={formatAdminNumber(data?.matches_with_statistics)} note={formatAdminNumber(data?.match_statistics_rows) + " takım istatistik kaydı"} icon={BarChart3} tone="blue"/>
        <Metric label="Gol olayı" value={formatAdminNumber(data?.match_events_total)} note="Kaynağı bulunan gol dakikaları" icon={Activity} tone="amber"/>
        <Metric label="Oyuncu durumu" value={formatAdminNumber(data?.player_availability_total)} note={formatAdminNumber(data?.players_injured) + " sakat · " + formatAdminNumber(data?.players_doubtful) + " şüpheli · " + formatAdminNumber(data?.players_suspended) + " cezalı"} icon={HeartPulse} tone="violet"/>
        <Metric label="Gelecek fikstür" value={formatAdminNumber(data?.matches_upcoming)} note="Başlama zamanı henüz gelmemiş" icon={CalendarDays} tone="blue"/>
      </div>
      <div className="admin-data-sync">
        <div><Database size={16}/><span>Fikstür ve istatistik kaynağı <b>{data?.last_sync?.source || "—"}</b></span><Badge tone={data?.last_sync?.status === "success" ? "neutral" : "amber"}>{data?.last_sync?.status || "BİLİNMİYOR"}</Badge><small>{data?.last_sync?.finished_at ? new Date(data.last_sync.finished_at).toLocaleString("tr-TR") : "—"}</small></div>
        <div><Radio size={16}/><span>Canlı skor kaynağı <b>{data?.last_live_sync?.source || "—"}</b></span><Badge tone={data?.last_live_sync?.status === "success" ? "neutral" : "amber"}>{data?.last_live_sync?.status || "BİLİNMİYOR"}</Badge><small>{data?.last_live_sync?.finished_at ? new Date(data.last_live_sync.finished_at).toLocaleString("tr-TR") : "—"}</small></div>
        <div><Database size={16}/><span>Geçmiş sezon arşivi <b>{data?.last_history_sync?.source || "—"}</b></span><Badge tone={data?.last_history_sync?.status === "success" ? "neutral" : "amber"}>{data?.last_history_sync?.status || "BİLİNMİYOR"}</Badge><small>{data?.last_history_sync?.finished_at ? new Date(data.last_history_sync.finished_at).toLocaleString("tr-TR") : "—"}</small></div>
      </div>
      <section className="surface" style={{ marginTop: 18, padding: 20 }}>
        <div className="admin-chart-head"><div><span className="eyebrow">OYUNCU VERİ KAYNAĞI</span><h2>API-Football bağlantısı</h2></div><Badge tone="neutral">ÜCRETSİZ PLAN</Badge></div>
        <p className="muted">Ücretsiz plan günde 100 istek ve dakikada 10 istek sağlar; kredi kartı gerekmez. Oyuncu verisi kapsamı lig ve sezona göre değişir. Anahtar Supabase güvenli kasasına kaydedilir, tarayıcıda saklanmaz.</p>
        <p><a href="https://dashboard.api-football.com/register" target="_blank" rel="noreferrer">API-Football ücretsiz hesabı oluştur</a></p>
        <form className="auth-form" onSubmit={connectApiFootball}>
          <label>BAĞLANACAK LİG
            <select value={apiFootballLeague} onChange={e => setApiFootballLeague(e.target.value)}>
              <option>Süper Lig</option><option>Premier League</option><option>La Liga</option><option>Bundesliga</option><option>Serie A</option><option>Ligue 1</option><option>Eredivisie</option><option>Primeira Liga</option><option>UEFA Champions League</option><option>UEFA Europa League</option><option>UEFA Conference League</option>
            </select>
          </label>
          <label>API ANAHTARI
            <input type="password" value={apiFootballKey} onChange={e => setApiFootballKey(e.target.value)} placeholder="API-Football anahtarını buraya yapıştır" autoComplete="off" required minLength={20}/>
          </label>
          {apiFootballError && <div className="auth-alert error">{apiFootballError}</div>}
          {apiFootballMessage && <div className="auth-alert success">{apiFootballMessage}</div>}
          <button className="btn-primary" type="submit" disabled={apiFootballBusy || !apiFootballKey.trim()}>{apiFootballBusy ? "Veriler alınıyor..." : "Anahtarı güvenli kaydet ve oyuncu verilerini bağla"} <ArrowUpRight size={15}/></button>
        </form>
        <small className="muted">Ticari kullanım ve lig/organizasyon verisi yayınlama hakları ayrıca doğrulanmalıdır. Oyuncu bilgileri analiz ekranında gösterilmez.</small>
      </section>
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
  const [externalPage, setExternalPage] = useState(null);
  useEffect(() => {
    const receiveExternalPage = (event) => {
      setExternalPage(event?.detail || null);
      setActive("external");
      setMobileOpen(false);
    };
    window.addEventListener("skorze:external-match-page", receiveExternalPage);
    return () => window.removeEventListener("skorze:external-match-page", receiveExternalPage);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("open") === "nesine" || params.has("shared_text")) setActive("external");
  }, []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [competition, setCompetition] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [report, setReport] = useState(null);
  const [analysisTab, setAnalysisTab] = useState("overview");
  const [sourceHealth, setSourceHealth] = useState(null);
  const [sourceHealthLoading, setSourceHealthLoading] = useState(false);
  const [sourceHealthError, setSourceHealthError] = useState("");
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
        if (error) console.warn("SKORZE AI install analytics:", error.message);
      } catch (error) {
        console.warn("SKORZE AI install analytics unavailable:", error);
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


  useEffect(() => {
    if (!session?.user?.id || active !== "insights" || analysisTab !== "sources") return;
    let cancelled = false;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const loadSourceHealth = async () => {
      setSourceHealthLoading(true);
      setSourceHealthError("");
      const [stats, stats24, events, events24, players, players24] = await Promise.all([
        supabase.from("match_statistics").select("captured_at", { count: "exact" }).order("captured_at", { ascending: false }).limit(1),
        supabase.from("match_statistics").select("id", { count: "exact", head: true }).gte("captured_at", since),
        supabase.from("match_events").select("created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(1),
        supabase.from("match_events").select("id", { count: "exact", head: true }).gte("created_at", since),
        supabase.from("player_match_stats").select("synced_at", { count: "exact" }).order("synced_at", { ascending: false }).limit(1),
        supabase.from("player_match_stats").select("id", { count: "exact", head: true }).gte("synced_at", since)
      ]);
      if (cancelled) return;
      const failed = [stats, stats24, events, events24, players, players24].find(result => result.error);
      if (failed) {
        setSourceHealthError(failed.error.message || "Veri güncelliği okunamadı.");
      } else {
        setSourceHealth({
          stats: { count: stats.count || 0, recent24: stats24.count || 0, latest: stats.data?.[0]?.captured_at || null },
          events: { count: events.count || 0, recent24: events24.count || 0, latest: events.data?.[0]?.created_at || null },
          players: { count: players.count || 0, recent24: players24.count || 0, latest: players.data?.[0]?.synced_at || null }
        });
      }
      setSourceHealthLoading(false);
    };
    loadSourceHealth().catch(error => {
      if (!cancelled) {
        setSourceHealthError(error?.message || "Veri güncelliği kontrol edilemedi.");
        setSourceHealthLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [session?.user?.id, active, analysisTab]);

  const current = (isAdmin ? [...nav, { section: "YÖNETİM", items: [{ id: "admin", label: "Yönetim Paneli", icon: ShieldCheck }] }] : nav).flatMap(g => g.items).find(x => x.id === active)?.label || "Genel Bakış";
  const filteredNav = useMemo(() => isAdmin ? [...nav, { section: "YÖNETİM", items: [{ id: "admin", label: "Yönetim Paneli", icon: ShieldCheck }] }] : nav, [isAdmin]);
  const go = id => { setActive(id); setMobileOpen(false); setReport(null); };
  const startAnalysis = e => {
    e.preventDefault();
    setReport({ home: home.trim(), away: away.trim(), competition: competition.trim(), date: matchDate });
  };

  if (authLoading) return <div className="auth-loading"><div className="brand-logo"><Activity size={22}/></div><span>SKORZE AI hazırlanıyor...</span></div>;
  if (!session) return <AuthScreen />;
  return <div className="app">
    <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-logo"><Activity size={22}/></div><div><b>SKORZE <span>AI</span></b><small>FOOTBALL INTELLIGENCE</small></div><button className="close-mobile" onClick={() => setMobileOpen(false)}><X size={19}/></button></div>
      <div className="workspace"><span className="workspace-label">WORKSPACE</span><div className="workspace-select"><div className="workspace-avatar">S</div><span><b>SKORZE AI Studio</b><small>Analiz çalışma alanı</small></span><ChevronDown size={15}/></div></div>
      {filteredNav.map(group => <div className="nav-group" key={group.section}><span className="nav-label">{group.section}</span>{group.items.map(item => <button key={item.id} className={active === item.id ? "nav-link selected" : "nav-link"} onClick={() => go(item.id)}><item.icon size={17}/><span>{item.label}</span>{item.id === "live" && <i className="live-tag">LIVE</i>}</button>)}</div>)}
      <div className="sidebar-bottom"><div className="sidebar-help"><div className="help-symbol"><CircleHelp size={17}/></div><b>SKORZE AI nasıl çalışır?</b><p>Veri kaynakları, modeller ve analiz metodolojisini keşfet.</p><button onClick={() => go("insights")}>Sistemi keşfet <ArrowUpRight size={14}/></button></div><div className="profile-row"><div className="profile-avatar">SZ</div><span><b>{session.user.user_metadata?.display_name || session.user.email}</b><small>{isAdmin ? "Yönetici hesabı" : "Üye hesabı"}</small></span><Settings2 size={16}/></div></div>
    </aside>
    {mobileOpen && <button className="scrim" aria-label="Menüyü kapat" onClick={() => setMobileOpen(false)}/>}
    <main className="main">
      <header className="topbar"><div className="top-left"><button className="menu-toggle" onClick={() => setMobileOpen(true)}><Menu size={20}/></button><div className="crumb"><span>SKORZE AI</span><ChevronRight size={14}/><b>{current}</b></div></div><div className="top-right"><div className="connection"><i/> BETA · Veri bağlantısı</div><button className="top-icon" aria-label="Bildirimler"><Bell size={18}/><i/></button><div className="top-profile" title={session.user.email}>SZ</div><button className="auth-logout" onClick={() => supabase.auth.signOut()}>Çıkış yap</button></div></header>
      <div className="content">
        {active === "overview" && <>
          <div className="hero"><div><div className="hero-kicker"><span className="pulse"/> FUTBOL ANALİZ PLATFORMU <span className="hero-version">UYGULAMA / 1.0.17 · MODEL V7</span></div><h1>Futbolu verilerle<br/><em>analiz et.</em></h1><p>Her maçın istatistiklerini, olasılıklarını ve performansını tek merkezden incele.</p><div className="hero-actions"><button className="btn-primary" onClick={() => go("prematch")}><ScanSearch size={16}/> Yeni maç analizi <ArrowUpRight size={15}/></button><button className="btn-secondary" onClick={() => go("insights")}>Analiz metodolojisi <ChevronRight size={15}/></button></div></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orb-core"><Activity size={43}/></div><span className="orbit-node node-a"><Target size={16}/></span><span className="orbit-node node-b"><BarChart3 size={16}/></span><span className="orbit-node node-c"><Zap size={16}/></span><div className="art-caption"><span>ANALYTICS ENGINE</span><b>PRE-MATCH INTELLIGENCE</b></div></div></div>
          <div className="metrics"><Metric label="Aktif analiz modeli" value="V7" note="Sezon formu · Dixon–Coles · oyuncu bağlamı" icon={Activity}/><Metric label="Analiz aşaması" value="03" note="Maç öncesi · Canlı takip · Maç sonrası" icon={BrainCircuit} tone="violet"/><Metric label="Veri kapsamı" value="Çoklu lig" note="Kaynak ve lig bazında değişen kapsam" icon={Database} tone="blue"/><Metric label="Tahmin doğrulama" value="Otomatik" note="Gerçek skorlarla doğru / yanlış kontrolü" icon={ShieldCheck} tone="amber"/></div>
          <Section eyebrow="ANALİZ AKIŞI" title="Bir maç. Üç farklı bakış." action={<button className="text-action" onClick={() => go("insights")}>Metodolojiyi incele <ArrowUpRight size={14}/></button>}/>
          <div className="phase-grid">{phases.map(p => <button className="phase-card" key={p.id} onClick={() => go(p.id)}><div className={`phase-icon ${p.color}`}><p.icon size={20}/></div><div className="phase-copy"><span>{p.n} / ANALİZ MODÜLÜ</span><b>{p.title}</b><small>{p.desc}</small></div><ArrowUpRight size={16}/></button>)}</div>
          <div className="dashboard-grid"><section className="surface"><Section eyebrow="MAÇ MERKEZİ" title="Karşılaşma ara" action={<button className="text-action" onClick={() => go("matches")}>Tüm maçlar <ChevronRight size={14}/></button>}/><div className="search-field"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Takım, lig veya karşılaşma ara..."/><kbd>⌕</kbd></div><Empty icon={CalendarDays} title="Fikstür bağlantısı aktif" desc="Ücretsiz maç verileri Supabase veritabanına aktarılıyor. Maç Merkezi bölümünden karşılaşmaları görüntüleyebilir ve analiz başlatabilirsin." label="OPENFOOT + OPENLIGADB"/></section><section className="surface methodology"><Section eyebrow="ANALİZ MOTORU" title="Veriden içgörüye"/><div className="method-list"><div><span>01</span><div><b>Veri toplama</b><small>Fikstür, bu sezon takım formu ve tamamlanmış maç skorları</small></div><Badge tone="neutral">Kaynak</Badge></div><div><span>02</span><div><b>Modelleme</b><small>Poisson + Dixon–Coles · güncel sezon takım gücü ve lig tabanlı model</small></div><Badge tone="neutral">Motor</Badge></div><div><span>03</span><div><b>Doğrulama</b><small>Başarısız tahmin raporu ve bu sezon kalibrasyonu</small></div><Badge tone="neutral">Kalite</Badge></div></div><div className="method-note"><ShieldCheck size={17}/><p>Veri kaynağı bağlanmadan tahmin veya başarı oranı üretilmez.</p></div></section></div>
        </>}
        {active === "admin" && isAdmin && <AdminDashboard data={adminData} loading={adminLoading} error={adminError} onRefresh={() => setAdminRefresh(value => value + 1)}/>}
        {(active === "matches" || active === "prematch" || active === "saved") && <MatchCenter isAdmin={isAdmin} mode={active} />}
        {active === "homewin25" && <HomeWinOver25 />}
        {active === "external" && <BettingBrowser externalPage={externalPage} />}
        {active === "live" && <LiveCenter />}
        {active === "postmatch" && <PostMatchReview />}
        {active === "accuracy" && <ModelPerformance isAdmin={isAdmin} />}
        {active === "insights" && <><PageTitle eyebrow="DATA & MODEL LAB / 06" title="Veri" accent="laboratuvarı." desc="Kaynakların kalitesini, model metodolojisini ve veri güvenliğini tek merkezden yönet."/><div className="tabs">{["overview","sources","models","quality"].map((t,i)=><button className={analysisTab===t?"active":""} onClick={()=>setAnalysisTab(t)} key={t}>{["Genel bakış","Veri kaynakları","Modeller","Veri kalitesi"][i]}</button>)}</div>{analysisTab==="overview" && <div className="feature-grid"><div className="feature"><Database/><b>Veri katmanı</b><small>Fikstür, bu sezon maçları ve takım performansı</small></div><div className="feature"><BrainCircuit/><b>Model katmanı</b><small>Poisson + Dixon–Coles · güncel sezon takım gücü ve lig tabanlı model</small></div><div className="feature"><ShieldCheck/><b>Güven katmanı</b><small>Veri yeterliliği, sonuç doğrulama ve model ölçümü</small></div></div>}{analysisTab==="sources" && <div className="surface">
  <h2>Veri sağlayıcıları ve kaynak kontrolü</h2>
  <p className="muted">SKORZE AI maç kayıtlarını ücretsiz veri sağlayıcılarından birleştirir. SofaScore, FotMob ve Flashscore için yalnızca resmî sayfalar ve izin verilen widget bağlantıları kullanılır; özel API uç noktaları veya otomatik sayfa kazıma kullanılmaz.</p>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12,marginTop:16}}>
    <div className="surface" style={{padding:16}}>
      <b>SofaScore</b><p className="muted">Resmî canlı widget oluşturucu mevcut. Bu sürümde yalnızca resmî widget sayfasına bağlantı eklendi; widget henüz maç ekranına gömülmedi ve ham istatistik API erişimi değildir.</p>
      <a className="text-action" href="https://corporate.sofascore.com/widgets" target="_blank" rel="noreferrer">Resmî widget sayfası <ArrowUpRight size={14}/></a>
    </div>
    <div className="surface" style={{padding:16}}>
      <b>FotMob</b><p className="muted">Resmî maç ve istatistik sayfalarına bağlantı. SKORZE AI için onaylı herkese açık veri API'si veya resmî gömülebilir widget doğrulanmadı.</p>
      <a className="text-action" href="https://www.fotmob.com/tr" target="_blank" rel="noreferrer">FotMob'u aç <ArrowUpRight size={14}/></a>
    </div>
    <div className="surface" style={{padding:16}}>
      <b>Flashscore</b><p className="muted">Resmî maç merkezi bağlantısı. Toplu otomatik veri aktarımı veya resmî ücretsiz widget erişimi doğrulanmadı.</p>
      <a className="text-action" href="https://www.flashscore.com.tr/" target="_blank" rel="noreferrer">Flashscore'u aç <ArrowUpRight size={14}/></a>
    </div>
  </div>
  <div style={{marginTop:20}}>
    <h3>SKORZE AI veri güncelliği</h3>
    {sourceHealthLoading && <p className="muted">Veri tabloları kontrol ediliyor...</p>}
    {sourceHealthError && <p className="muted">Güncellik bilgisi okunamadı: {sourceHealthError}</p>}
    {sourceHealth && <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:10,marginTop:12}}>
      {[
        {key:"stats",title:"Maç istatistikleri",latest:sourceHealth.stats.latest,count:sourceHealth.stats.count,recent:sourceHealth.stats.recent24,limit:72},
        {key:"events",title:"Maç olayları",latest:sourceHealth.events.latest,count:sourceHealth.events.count,recent:sourceHealth.events.recent24,limit:24},
        {key:"players",title:"Oyuncu-maç verileri",latest:sourceHealth.players.latest,count:sourceHealth.players.count,recent:sourceHealth.players.recent24,limit:48}
      ].map(item=>{
        const ageHours=item.latest ? (Date.now()-new Date(item.latest).getTime())/3600000 : Infinity;
        const fresh=ageHours<=item.limit;
        return <div key={item.key} style={{border:"1px solid var(--border, #2b3445)",borderRadius:12,padding:14}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><b>{item.title}</b><span style={{fontSize:11,fontWeight:700,color:fresh?"#16a34a":"#d97706"}}>{item.latest?(fresh?"GÜNCEL":"ESKİ"):"VERİ YOK"}</span></div>
          <div style={{fontSize:24,fontWeight:700,marginTop:8}}>{item.count.toLocaleString("tr-TR")}</div>
          <small className="muted">Son 24 saatte: {item.recent.toLocaleString("tr-TR")} kayıt</small><br/>
          <small className="muted">Son kayıt: {item.latest?new Date(item.latest).toLocaleString("tr-TR"):"—"}</small>
        </div>;
      })}
    </div>}
  </div>
  <div style={{marginTop:18,padding:14,borderRadius:12,background:"rgba(217,119,6,.08)"}}>
    <b>Veri kapsamı uyarısı</b>
    <p className="muted">Oyuncu maç geçmişi şu anda Fantasy Premier League kaynağına dayanır; Süper Lig dâhil diğer liglerde aynı ayrıntıda oyuncu bazlı maç verisi varmış gibi gösterilmez. Maç istatistikleri kaydı 72 saatten eskiyse ekranda “ESKİ” olarak işaretlenir.</p>
  </div>
  <div style={{marginTop:18}}>
    <h3>Uygulamada kullanılan ücretsiz veri kaynakları</h3>
    <p className="muted">OpenFoot ana fikstür/sonuç kaynağıdır. OpenLigaDB ve Open-Matchday yardımcı fikstür, skor, olay ve bazı liglerde istatistik verileri sağlar. Aynı maçlar sağlayıcı kimliği veya takım adı + başlama saati ile eşleştirilir; eşleşmeyen/çelişkili kayıtlar otomatik olarak kesin kabul edilmez.</p>
    <span className="badge">OPENFOOT + OPENLIGADB + OPEN-MATCHDAY</span>
  </div>
</div>}{analysisTab==="models" && <div className="model-grid"><div className="model-card"><b>Poisson / Dixon–Coles</b><small>Gol olasılık matrisi ve skor dağılımı</small></div><div className="model-card"><b>Sezon içi ağırlıklandırma</b><small>Güncel sezon takım performansı, lig gol tabanı ve saha etkisi</small></div><div className="model-card"><b>Hata öğrenimi</b><small>Başarısız tahminleri pazar ve nedeni ile raporlama</small></div><div className="model-card"><b>Kalibrasyon</b><small>Pazar başına en az 30 bağımsız sonuçtan sonra sınırlı olasılık düzeltmesi</small></div></div>}{analysisTab==="quality" && <div className="surface"><h2>Veri kalite kuralları</h2><div className="principles"><p><CircleCheck/> Kaynağı ve güncelleme zamanı kaydedilir.</p><p><CircleCheck/> Eksik alanlar tahmine dahil edilmez.</p><p><CircleCheck/> Çelişkili veriler işaretlenir.</p><p><CircleCheck/> API anahtarları tarayıcıda tutulmaz.</p></div></div>}</>}
        <footer><span>© 2026 SKORZE AI</span><span>Football intelligence · Built for better decisions</span><span className="footer-status"><i/> DATA TRANSPARENCY FIRST</span></footer>
      </div>
    </main>
  </div>;
}
export default App;
