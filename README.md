# SKORZE AI

SKORZE AI, futbol karşılaşmalarını maç öncesi analiz etmek, olasılık üretmek ve maç sonuçları geldikçe tahmin kalitesini ölçmek için geliştirilen mobil uyumlu futbol analiz platformudur.

## Çalışan özellikler

- **Üyelik:** Supabase Auth ile kayıt, giriş ve şifre yenileme.
- **Yönetim paneli:** Kullanıcı kayıtları, aktif hesaplar ve PWA yükleme ölçümleri.
- **Maç merkezi:** Supabase veritabanındaki fikstürleri takım, lig ve tarihe göre listeleme.
- **Takip listem:** Kullanıcılar maçları kişisel listelerine ekleyebilir; kayıtlar hesap bazında korunur.
- **Fikstür senkronizasyonu:** Sezon verileri sağlayıcının sayfalama bilgisiyle alınır; günlük merkezi güncelleme çalışır.
- **Canlı skor senkronizasyonu:** OpenFoot Starter ile canlı maç skoru/dakikası 30 dakikada bir sunucu tarafında kontrol edilir; arayüz 30 saniyede bir yenilenir.
- **Maç öncesi analiz:** Yalnızca henüz başlamamış ve planlanmış maçlar için Poisson + Dixon–Coles olasılık raporu oluşturulur. Canlı veya başlamış maçlar analiz edilmez.
- **Tahmin arşivi:** 1X2, 2,5 gol alt/üst ve karşılıklı gol olasılıkları saklanır.
- **Sonuç değerlendirme:** Maç tamamlanıp skor güncellendiğinde bekleyen tahminler otomatik sonuçlandırılır; başarısız tahminlerin nedenleri de raporlanır.
- **Maç sonrası:** Bu sezon tamamlanan karşılaşmalar, gerçek skor ve varsa önceden kaydedilmiş tahminlerle karşılaştırılır. Ücretsiz kaynakların sağladığı gol dakikaları da gösterilir.
- **Model performansı:** Sonuçlanmış tahminler üzerinden doğruluk, Brier skoru ve Log Loss hesaplanır.
- **Yönetici model testi:** Yalnızca aktif liglerin bu sezonunda tamamlanmış maçlar kronolojik sırayla test edilir. Önceki sezonlar test verisine alınmaz.
- **PWA:** Android tarayıcısından ana ekrana kurulabilir. Android için son test APK'sı [v1.0.10 sürümünde](https://github.com/incememet3296-alt/SKORZE AI/releases/tag/apk-v1.0.10) yayımlandı. Bu WebView test paketi Google Play üretim imzası taşımaz; Play Store yayını için ayrı özel üretim anahtarı gerekir. Önceki v1.0.6 test paketi kullanılmamalıdır.

## Veri kaynakları ve kapsam

### Anahtarsız ücretsiz kaynak

OpenLigaDB, API anahtarı veya üyelik gerektirmeden maç verisi sağlar. Şu an SKORZE AI senkronizasyonu şu ligleri kullanır:

- Bundesliga
- Premier League
- UEFA Champions League

OpenLigaDB verisi topluluk tarafından güncellenir; eksik veya gecikmeli sonuçlar olabilir. Veriler ODbL 1.0 lisansına tabidir. Kaynak: https://www.openligadb.de/ ve https://api.openligadb.de/

### Tarihsel arşiv ve ücretsiz istatistikler

- **OpenFootball football.json (CC0-1.0):** İçe aktarma işlevi artık yalnızca her aktif ligin veritabanında tanımlı güncel sezonunu dikkate alır. Önceki sezon arşivleri yeni analiz ve model testlerinde kullanılmaz.
- **Open-Matchday:** 2026/27 sezonunda 75 yarışma için fikstür, sonuç, gol dakikaları ve bazı liglerde şut, isabetli şut, korner, faul ve kart verileri sunar. Kaynak yalnızca bilgilendirme ve ticari olmayan kullanım içindir; kapsam her ligde aynı değildir. Ticari kullanıma geçilirse bu kaynağın kullanımı ayrıca lisans açısından yeniden değerlendirilmelidir.
- **Fantasy Premier League public API:** Premier League oyuncularının sakat, şüpheli, cezalı ve uygunluk durumlarını ücretsiz sağlar. Bu kaynak yalnızca İngiltere Premier League kapsamındadır; diğer liglerde oyuncu eksikleri gösterilmez.
- **OpenLigaDB:** Bundesliga, Premier League ve Şampiyonlar Ligi için anahtarsız topluluk fikstür kaynağıdır.

### OpenFoot Starter

Yönetici, güvenli sağlayıcı alanına OpenFoot API ücretsiz Starter anahtarını ekleyebilir. Anahtar Supabase Vault'ta saklanır; tarayıcı depolamasına veya GitHub'a yazılmaz.

Starter planı aylık 5.000 istekle fikstür, sonuç ve puan durumu sunar. Canlı skor/dakika kapsamı sağlayıcı yanıtına bağlıdır. Canlı olaylar, doğrulanmış ilk 11 ve gerçek xG bazı liglerde Developer planı gerektirir.

- Dokümantasyon: https://openfootapi.com/docs
- Ücretsiz plan: https://openfootapi.com/pricing
- Kapsam: https://openfootapi.com/coverage
- OpenFootball arşivi: https://github.com/openfootball/football.json
- Open-Matchday: https://github.com/oladeeayo/open-matchday

**Önemli sınırlar:** İddaa'nın herkese açık, resmî bir maç listesi API'si doğrulanmadı. Bu nedenle SKORZE AI iddaa bülteninin tamamını aldığını iddia etmez. Ücretsiz kaynaklarda bütün ligler için gerçek xG, sakatlık listesi ve doğrulanmış ilk 11 kapsamı yoktur. Eksik veriler sıfırla doldurulmaz ve tahmin motoruna sahte bilgi olarak eklenmez.


### Oyuncu veri katmanı (ilk entegrasyon)

- **Fantasy Premier League public API:** Sunucu tarafındaki `skorzeka-player-sync` Edge Function, anahtarsız FPL bootstrap kaynağından Premier League oyuncularının sezon toplamlarını (dakika, ilk 11, gol, asist, xG, xA, şut, kilit pas, temiz sayfa, kart) ve uygunluk/sakatlık durumunu alır.
- Oyuncu profilleri `players`, sezon toplamları `player_season_stats`, maç bazlı gelecekteki kayıtlar `player_match_stats`, kaynak sağlığı `player_source_status` tablolarında tutulur.
- Fonksiyon yalnızca yönetici oturumu veya doğrulanmış mevcut cron sırrıyla çalışır. Sağlayıcı anahtarı gerekmez; istek sunucudan yapılır.
- **Maç bazlı oyuncu geçmişi:** Yeni `skorzeka-player-history-sync` Edge Function, FPL'nin herkese açık `element-summary/{player_id}/` uç noktasından oyuncu başına maç geçmişini kademeli olarak alır. Her saat 30 oyuncu işlenir; 677 oyuncunun tam döngüsü yaklaşık 23 saat sürer. Tekrarlanan kayıtlar sağlayıcı + maç + oyuncu anahtarıyla güncellenir.
- İlk test paketi 5 oyuncudan 70 maç satırı aldı; 37 satır mevcut SKORZE AI maçlarıyla eşleşti, 33 satırda iç maç bağlantısı bulunamadı. Bu satırlar silinmez; `match_id` boş kalır ve FPL maç kimliği korunur.
- Kaynak ilk 11 bilgisini güvenilir biçimde vermediği için `started` alanı boş bırakılır; dakika sayısından ilk 11 tahmini yapılmaz. Oyuncu maç geçmişi, yeterli örnek ve kronolojik test olmadan tahmin olasılıklarına ağırlık olarak eklenmez.
- FPL'nin `element-summary` uç noktası topluluk belgelerinde herkese açık fakat resmî/garantili API sözleşmesi olmayan bir arayüz olarak tanımlanır. İstekler sınırlı eşzamanlılıkla ve yeniden denemeyle gönderilir; erişim veya şema değişikliği durumunda kaynak sağlık kaydı hata verir. Ticari kullanım izni ayrıca doğrulanmalıdır.
- İlk sürüm yalnızca İngiltere Premier League kapsamındadır. FPL verisi diğer liglerin oyuncularına genellenmez. Takım eşleştirmesi bulunamazsa oyuncu kaydı korunur ancak `team_id` boş kalır.
- Senkronizasyon fonksiyonu yayımlandı ve mevcut Supabase cron altyapısında her gün 02:45 UTC (Türkiye saatiyle 05:45) çalışacak etkin görev doğrulandı. İlk canlı senkronizasyon başarılı: 2026-27 sezonu için 677 oyuncu ve 677 sezon istatistiği kaydedildi; takım eşleşmeyen oyuncu sayısı 0. Bu, yalnızca ilk veri çekiminin başarılı olduğunu gösterir; sonraki zamanlanmış çalıştırmalar ayrıca izlenmelidir.
- Oyuncu verileri şimdilik veri katmanına alınır; maç olasılıklarına otomatik ağırlık verilmez. Etki, yeterli tarihsel örnek ve kronolojik geriye dönük testle kalibre edilmeden mevcut Poisson + Dixon–Coles motoruna eklenmeyecektir.
- FPL kaynağının ücretsiz erişimi ticari kullanım iznini tek başına kanıtlamaz; gelir getirici kullanımdan önce ilgili kullanım koşulları kontrol edilmelidir.

## Analiz motoru

- **Poisson:** Gol sayısı ve skor olasılık dağılımı.
- **Dixon–Coles:** Düşük skorlu maçlarda bağımlılık düzeltmesi.
- **Takım performansı ağırlığı:** Takımın bu sezon farklı organizasyonlarda oynadığı tamamlanmış maçlardan hesaplanan hücum/savunma performansı %70 ağırlık alır.
- **Lig ortalaması ağırlığı:** Analiz edilen organizasyonun yalnızca bu sezon tamamlanmış maçlarından hesaplanan ev/deplasman gol ortalamaları %30 ağırlık alır.
- **Tek skor dağılımı:** 1X2, 2,5 gol alt/üst ve karşılıklı gol olasılıkları aynı Poisson + Dixon–Coles skor matrisinden çıkarılır.
- **Model gol tahmini:** Gösterilen gol beklentisi takım geçmişi ve lig ortalamalarından türetilir; sağlayıcı xG verisi değildir.
- **Maç bağlamı:** Dinlenme günleri, son 14/30 gündeki maç yoğunluğu ve son beş karşılaşmanın ikili rekabet özeti raporlanır. Bu bağlam verileri yeterli geriye dönük test yapılana kadar olasılıklara ağırlık olarak eklenmez.
- **Geçmiş maç şartı:** Takım başına asgari maç sayısı zorunluluğu kaldırılmıştır. Bu sezon takım verisi yoksa model lig ortalamasına dayalı başlangıç değeri kullanır ve veri kapsamını düşük gösterir.
- **Sezon sınırı:** Analiz, hata kalibrasyonu ve geriye dönük test yalnızca aktif ligin mevcut sezon verisini kullanır. Eski sezon kayıtları veritabanından silinmez ancak model sorgularına dahil edilmez.
- **Hata öğrenimi:** Tamamlanan maçların başarısız tahminleri gerçek skor, hata pazarı ve açıklamasıyla kaydedilir. Aynı lig/sezonda en az 10 sonuçlanmış maç örneği oluştuğunda pazar olasılıkları sınırlı bir ampirik kalibrasyonla güncellenir.
- **Model değerlendirmesi:** Gerçek tahmin arşivi ve ayrı kronolojik geriye dönük test üzerinden doğruluk, Brier, Log Loss ve kalibrasyon ölçülür.

Bu olasılıklar istatistiksel tahmindir; kesin sonuç veya kazanç garantisi değildir. Model kalitesi yeterli örneklem oluşmadan yüksek gösterilmez.

## Sunucu fonksiyonları

- \`skorzeka-sync\`: Yetkili yönetici veya güvenli zamanlayıcı tarafından çalıştırılır; takımları ve maçları toplu olarak günceller.
- \`skorzeka-analyze\`: Oturum açmış kullanıcı için seçilen maçı analiz eder ve tahminleri kaydeder.

Kaynak kodları \`supabase/functions/\` altında, veritabanı değişiklikleri \`supabase/migrations/\` altında tutulur.

## Teknoloji

- React 18 + Vite
- Supabase Auth, PostgreSQL, RLS, Vault ve Edge Functions
- Vercel dağıtımı
- PWA / Service Worker

## Geliştirme

\`\`\`bash
npm install
npm run dev
npm run build
\`\`\`

## Veri güvenliği

- Sağlayıcı anahtarları tarayıcı koduna gömülmez.
- Veri senkronizasyonu merkezi sunucu tarafında yapılır.
- Fikstürler harici maç kimliği üzerinden tekrar eklenmeyecek şekilde upsert edilir.
- RLS kullanıcı verilerini ve yönetici işlemlerini sınırlar.
- Canlı analiz yalnızca o ana kadar elde edilmiş verileri kullanmalıdır.


## Ticari kullanım ve veri lisansları

SKORZE AI ileride reklam, abonelik veya ücretli analiz sunabilir. Bu nedenle her veri kaynağı ticari kullanım hakkı açısından ayrı değerlendirilir. Ücretsiz erişim, otomatik olarak ticari kullanım izni anlamına gelmez. Open-Matchday ve StatsBomb Open Data gibi ticari olmayan/araştırma kapsamındaki kaynaklar, gerekli yazılı izin alınmadan gelir getirici özelliklerde kullanılmamalıdır. OpenLigaDB ticari kullanıma ODbL 1.0 koşulları ve kaynak gösterme yükümlülüğüyle izin verir. OpenFootball geçmiş sonuç verisi CC0-1.0 olarak kullanılabilir. OpenFoot ve diğer sağlayıcıların ticari gösterim, önbellekleme ve türetilmiş analiz hakları ilgili plan/sözleşme üzerinden ayrıca doğrulanmalıdır.

Ayrıntılı kaynak envanteri ve yayın öncesi kontrol listesi: [Ticari Veri ve Lisans Politikası](docs/COMMERCIAL_DATA_LICENSE_POLICY.md).
