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
- **PWA:** Android tarayıcısından ana ekrana kurulabilir. Android için son test APK'sı [v1.0.12 (build 25) sürümünde](https://github.com/incememet3296-alt/Skorzeka/releases/tag/apk-v1.0.12-build25) yayımlandı. Bu WebView test paketi Google Play üretim imzası taşımaz; Play Store yayını için ayrı özel üretim anahtarı gerekir. Önceki v1.0.6 test paketi kullanılmamalıdır.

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

### Oyuncu verisi ve maç bazlı form

- `skorzeka-player-sync`, FPL'nin herkese açık bootstrap kaynağından Premier League oyuncu profillerini, sezon toplamlarını (dakika, ilk 11 sayısı, gol, asist, xG/xA, şut, kilit pas, kart) ve uygunluk durumunu alır. İlk doğrulamada 677 oyuncu profili ve 677 sezon istatistiği kaydedilmiştir.
- `skorzeka-player-history-sync`, oyuncu başına maç geçmişini FPL `element-summary/{player_id}/` uç noktasından kademeli alır. Her saat 30 oyuncu işlenir; 677 oyunculuk tam döngü yaklaşık 23 saat sürer. Tekrarlanan kayıtlar sağlayıcı + maç + oyuncu anahtarıyla güncellenir.
- Oyuncu geçmişi satırları, FPL'nin tamamlanmış fikstürü ve en az bir dakika oynama koşuluyla saklanır. Eşleştirme İngiltere Premier League kimliği, oyuncu kaynağından gelen tekil takım eşlemesi ve başlama saatiyle yapılır; FPL maçı bitmişse iç maç akışının skor/status güncellemesini beklemeden güvenli takım bağlantısı kurulabilir. Eşleşmeyen kayıtlar silinmez; dış FPL maç kimliği korunur ve iç `match_id` boş kalır.
- FPL geçmiş uç noktası doğrulanmış ilk 11 alanı sağlamadığından `started` boş bırakılır; dakika sayısından ilk 11 tahmini yapılmaz. Senkronizasyon gelecekteki fikstürleri ve sıfır dakika oynayan yedekleri yeni kayıt olarak eklemez; yalnızca tamamlanmış maçlarda en az bir dakika alan oyuncular saklanır. Son 5 oyuncu görünümü analiz raporunda açıklayıcı bağlam olarak gösterilir.
- Oyuncu eksikliği/formundan hesaplanan olası gol beklentisi düzeltmesi şu an yalnızca tanısal olarak raporlanır; geçmiş ilk 11/uygunluk kayıtları ve kronolojik dış örneklem testi tamamlanana kadar 1-X-2 veya gol olasılıklarına uygulanmaz.
- Oyuncu kapsamı şu an yalnızca Premier League'dir; tüm dünya ligleri için oyuncu geçmişi veya doğrulanmış kadro verisi varmış gibi gösterilmez.
- Sezon verisi günlük 02:45 UTC'de, maç bazlı oyuncu geçmişi her saat 10 geçe yenilenir. Kaynak durumu `player_source_status` tablosunda izlenir.
- FPL'nin herkese açık uç noktaları resmî/garantili bir ticari API sözleşmesi değildir. Gelir getirici kullanım öncesinde veri lisansı ve kullanım şartları ayrıca doğrulanmalıdır.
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

## Dışarıdan maç analizi

- **Fikstürde bulunmayan maç:** Oturum açmış kullanıcı ev sahibi, deplasman, lig/kupa ve başlama zamanını girerek dışarıdan maç analizi başlatabilir.
- **Kaynak doğrulama:** Önce OpenFoot `/v1/matches?date=YYYY-MM-DD` kontrol edilir. OpenFoot eşleşmesi yoksa yalnızca desteklenen Bundesliga, Premier League ve UEFA Champions League organizasyonlarında OpenLigaDB ikinci kaynak olarak kontrol edilir.
- **Kontrollü manuel eşleşme:** Kaynaklarda kesin eşleşme bulunamazsa kullanıcı tarafından girilen maç ayrı kaynak bilgisiyle kaydedilir; kaynakta doğrulanmış gibi işaretlenmez.
- **Model:** Kayıtlı takım geçmişi ve lig geçmişi mevcutsa SKORZE AI v7 analiz motoru kullanır. Yeni takım veya lig geçmişi yoksa başlangıç lig gol ortalamaları kullanılır; düşük veri kapsamı ayrıca gösterilir ve doğruluk/güven garantisi verilmez.
- **Arşiv:** Maç kaydı, analiz çalışması ve tahminler mevcut maç/analiz arşivine kaydedilir. Kaynak kontrolü ve varsa OpenFoot maç bağlamı analiz metriklerine eklenir.
- **Sınırlar:** Bu özellik korumalı bahis sitesi sayfalarını kazımaz, giriş bilgilerini okumaz veya otomatik kupon yapmaz. Tarayıcıdan otomatik maç yakalama ve kupon içeriğini otomatik okuma ayrı bir Android tarayıcı entegrasyonu aşamasıdır.

## İddaa tarayıcısı ve maç aktarımı

- Uygulama içinde Nesine, Misli, Bilyoner, iddaa, Oley ve Tuttur için gömülü tarayıcı alanı bulunur.
- Bazı siteler `X-Frame-Options` veya `Content-Security-Policy` ile gömülmeyi engeller. Böyle durumlarda site yeni sekmede açılır.
- Harici sitelerin oturum bilgileri veya sayfa içeriği okunmaz; sitelerin korumalarını aşma veya otomatik kupon gönderme yapılmaz.
- Kullanıcı kopyaladığı maç metninden takım adlarını ayıklayabilir; lig ve başlama saatini kontrol edip maçı dış maç analizine aktarır.
- Maç, mevcut SKORZE AI v7 analiz fonksiyonuna gönderilir. Kaynak doğrulaması, veri kapsamı ve manuel fikstür uyarıları analiz raporunda gösterilir.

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
- **Hata öğrenimi:** Tamamlanan maçların tahminleri gerçek skorla değerlendirilir. Kalibrasyon yalnızca aynı model sürümü ve pazar/seçim için en az 100 sonuçlanmış tahmin biriktiğinde, sınırlı 0,85–1,15 çarpanıyla uygulanır. Yeni v7 modeli bu değerlendirme listesine dahildir; eski model sonuçları v7 kalibrasyonuna karıştırılmaz.
- **Model değerlendirmesi:** Gerçek tahmin arşivi ve ayrı kronolojik geriye dönük test üzerinden doğruluk, Brier, Log Loss ve kalibrasyon ölçülür.
- **v7 doğrulaması:** Aynı ligde yalnızca maç başlangıcından önceki üç yıllık sonuçları kullanan, son 200 maçta %70 eğitim / %30 kronolojik test ayrımıyla v7 gol/sonuç dağılımı lig baz çizgisine karşı Brier ve Log Loss ile ölçülür. Varsayılan çalıştırma doğrudan test bölümünü değerlendirir. İlk 250 maçlık pencerede 175 eğitim / 75 test sonucu: 1-X-2 Brier 0,62671 (lig baz çizgisi 0,69267); 2,5 gol Brier 0,50406 (baz çizgi 0,49624); KG Brier 0,49464 (baz çizgi 0,47492). Sonuç 1-X-2 için daha iyi, gol pazarlarında daha zayıftır; oyuncu tanısal verisi olasılıklara dahil değildir ve bu örneklem tek başına ağırlık değiştirmez. Haftalık izleme testi her Pazar 03:15 UTC'de son 200 maçın kronolojik 140/60 ayrımıyla otomatik çalışır; rapor kaydedilir, ağırlıklar otomatik değiştirilmez.

Bu olasılıklar istatistiksel tahmindir; kesin sonuç veya kazanç garantisi değildir. Model kalitesi yeterli örneklem oluşmadan yüksek gösterilmez.

## Sunucu fonksiyonları

- \`skorzeka-sync\`: Yetkili yönetici veya güvenli zamanlayıcı tarafından çalıştırılır; takımları ve maçları toplu olarak günceller.
- \`skorzeka-analyze\`: Oturum açmış kullanıcı için seçilen maçı analiz eder ve tahminleri kaydeder.
- \`skorzeka-external-match-analyze\`: Fikstürde bulunmayan kullanıcı seçimi maçı izinli kaynaklarda arar, kaydeder ve mevcut v7 motoruna yönlendirir.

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


- Oyuncu maç geçmişi eşleştirmesinde FPL'nin sayısal takım kimlikleri kullanılır; takım adı benzerliğine güvenilmez.
