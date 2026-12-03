# Skorzeka

Skorzeka, futbol karşılaşmalarını maç öncesi analiz etmek, olasılık üretmek ve maç sonuçları geldikçe tahmin kalitesini ölçmek için geliştirilen mobil uyumlu futbol analiz platformudur.

## Çalışan özellikler

- **Üyelik:** Supabase Auth ile kayıt, giriş ve şifre yenileme.
- **Yönetim paneli:** Kullanıcı kayıtları, aktif hesaplar ve PWA yükleme ölçümleri.
- **Maç merkezi:** Supabase veritabanındaki fikstürleri takım, lig ve tarihe göre listeleme.
- **Takip listem:** Kullanıcılar maçları kişisel listelerine ekleyebilir; kayıtlar hesap bazında korunur.
- **Fikstür senkronizasyonu:** Sezon verileri sağlayıcının sayfalama bilgisiyle alınır; günlük merkezi güncelleme çalışır.
- **Canlı skor senkronizasyonu:** OpenFoot Starter ile canlı maç skoru/dakikası 30 dakikada bir sunucu tarafında kontrol edilir; arayüz 30 saniyede bir yenilenir.
- **Maç öncesi analiz:** Maç seçilerek sunucu tarafında Poisson, Dixon–Coles ve Elo birleşimiyle olasılık raporu oluşturulur.
- **Tahmin arşivi:** 1X2, 2,5 gol alt/üst ve karşılıklı gol olasılıkları saklanır.
- **Sonuç değerlendirme:** Maç tamamlanıp skor güncellendiğinde bekleyen tahminler otomatik sonuçlandırılır.
- **Maç sonrası:** Tamamlanan karşılaşmalar, gerçek skor ve varsa önceden kaydedilmiş tahminlerle karşılaştırılır.
- **Model performansı:** Sonuçlanmış tahminler üzerinden doğruluk, Brier skoru ve Log Loss hesaplanır.
- **PWA:** Android tarayıcısından ana ekrana kurulabilir. Android için son test APK'sı [v1.0.10 sürümünde](https://github.com/incememet3296-alt/Skorzeka/releases/tag/apk-v1.0.10) yayımlandı. Bu WebView test paketi Google Play üretim imzası taşımaz; Play Store yayını için ayrı özel üretim anahtarı gerekir. Önceki v1.0.6 test paketi kullanılmamalıdır.

## Veri kaynakları ve kapsam

### Anahtarsız ücretsiz kaynak

OpenLigaDB, API anahtarı veya üyelik gerektirmeden maç verisi sağlar. Şu an Skorzeka senkronizasyonu şu ligleri kullanır:

- Bundesliga
- Premier League
- UEFA Champions League

OpenLigaDB verisi topluluk tarafından güncellenir; eksik veya gecikmeli sonuçlar olabilir. Veriler ODbL 1.0 lisansına tabidir. Kaynak: https://www.openligadb.de/ ve https://api.openligadb.de/

### Daha geniş lig kapsamı

Yönetici, Maç Merkezi'ndeki güvenli sağlayıcı alanına OpenFoot API ücretsiz Starter anahtarını ekleyebilir. Anahtar Supabase Vault'ta şifreli saklanır; tarayıcı depolamasına veya GitHub'a yazılmaz.

OpenFoot Starter planı aylık 5.000 istekle fikstür, sonuç ve puan durumu sunar. Ücretsiz planla canlı maç skorları alınabilir; canlı olaylar, doğrulanmış ilk 11 ve xG için Developer planı gerekir. Desteklenen ligler katalogdan otomatik eşleştirilir. Türkiye Süper Lig kapsamı için bu anahtar gerekir.

- Dokümantasyon: https://openfootapi.com/docs
- Ücretsiz plan: https://openfootapi.com/pricing
- Kapsam: https://openfootapi.com/coverage

**Önemli sınırlar:** İddaa'nın herkese açık, resmî bir maç listesi API'si doğrulanmadı. Bu nedenle Skorzeka iddaa bülteninin tamamını aldığını iddia etmez. OpenFoot ücretsiz Starter planı da xG, doğrulanmış kadro ve canlı olay verilerini içermez. Bu alanlar için ilgili sağlayıcının ayrıca desteklemesi gerekir.

## Analiz motoru

- **Poisson:** Gol sayısı ve skor olasılık dağılımı.
- **Dixon–Coles:** Düşük skorlu maçlarda bağımlılık düzeltmesi.
- **Elo:** Rakip gücü ve saha avantajına dayalı takım seviyesi.
- **Birleşik tahmin:** Gol modelinin 1X2 olasılıkları Elo gücüyle harmanlanır.
- **Veri yeterliliği:** İki takımın da en az dört tamamlanmış geçmiş maçı yoksa tahmin üretilmez.
- **Model değerlendirmesi:** Yalnızca sonuçlanmış tahminler ölçülür; bekleyen tahminler başarı hesabına katılmaz.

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
