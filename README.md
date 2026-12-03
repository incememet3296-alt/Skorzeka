# Skorzeka

Skorzeka, futbol karşılaşmalarını maç öncesi, canlı ve maç sonrası aşamalarda analiz etmek üzere tasarlanan mobil uyumlu futbol analiz platformudur.

## Ürün mimarisi

- **Maç Merkezi:** Lig, tarih ve takım bazında fikstür keşfi.
- **Maç Öncesi Analiz:** Form, iç saha/deplasman, rakip gücü, xG/xGA, kadro, taktik, dinlenme, seyahat ve hava koşulları.
- **Canlı Takip:** Skor, dakika, olay akışı, şut, xG, baskı, korner, kart ve dinamik olasılıklar.
- **Maç Sonrası:** Tahmin-gerçekleşen karşılaştırması, hata analizi ve model değerlendirmesi.
- **Model Performansı:** Brier Score, Log Loss, MAE, kalibrasyon ve kronolojik testler.
- **Veri Laboratuvarı:** Sağlayıcı, veri kalitesi ve model metodolojisi.

## Analiz motoru hedefi

1. Takım güç puanlaması için Elo.
2. Gol dağılımı için Poisson.
3. Düşük skorlu karşılaşma düzeltmesi için Dixon-Coles.
4. Yeterli tarihsel veri ve zaman bazlı doğrulama sonrasında Gradient Boosting gibi makine öğrenmesi yöntemleri.
5. Olasılık kalibrasyonu ve maç bazlı tahmin arşivi.

Korner ve kart gibi pazarlar, ilgili olay verileri ve ayrı modeller olmadan tahmin edilmeyecektir.

## Veri ve güven ilkeleri

- Demo arayüz öğeleri gerçek fikstür veya istatistik gibi sunulmaz.
- Veri kaynağı bağlanmadan gerçek tahmin veya başarı oranı üretilmez.
- Kaynak, veri zamanı ve eksik alanlar izlenir.
- API anahtarları tarayıcıya gönderilmez; sunucu tarafında tutulur.
- Canlı tahmin yalnızca o ana kadar bilinen verileri kullanır.
- Testler kronolojik yapılır; gelecek bilgisi geçmiş tahminlere sızdırılmaz.
- Tahminler olasılıksaldır; kesin sonuç veya kazanç garantisi değildir.

## Teknoloji

- React 18 + Vite
- Lucide React
- Supabase (veritabanı ve kullanıcı katmanı için planlandı)
- Futbol veri sağlayıcısı entegrasyonu (seçim aşamasında)

## Geliştirme

```bash
npm install
npm run dev
npm run build
```

## Yol haritası

- [x] Mobil uyumlu analiz çalışma alanı
- [x] Maç öncesi / canlı / maç sonrası ürün akışı
- [x] Veri şeffaflığı ve model metodolojisi
- [ ] Supabase şeması, güvenlik politikaları ve kullanıcı kayıtları
- [ ] Futbol veri sağlayıcısı karşılaştırması ve entegrasyonu
- [ ] Gerçek fikstür, takım, oyuncu, sonuç ve canlı olay verileri
- [ ] Poisson, Dixon-Coles ve Elo hesaplama servisi
- [ ] Tahmin arşivi ve maç sonrası değerlendirme
- [ ] Kalibrasyon ve kronolojik model doğrulaması
- [ ] PWA / Android paketleme
