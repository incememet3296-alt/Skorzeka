# Skorzeka

Skorzeka, futbol karşılaşmalarını üç aşamada incelemek için geliştirilen mobil uyumlu bir analiz platformudur.

## Üç analiz aşaması

1. **Maç öncesi:** Takım formu, iç saha/deplasman performansı, xG/xGA, kadro haberleri, taktik eşleşmeler, dinlenme süresi, hava koşulları ve istatistiksel olasılık modelleri.
2. **Canlı maç:** Skor ve dakika akışı, şutlar, tehlikeli ataklar, kartlar, kornerler, oyuncu değişiklikleri ve maç durumuna göre güncellenen olasılıklar.
3. **Maç sonrası:** Önceden kaydedilmiş tahminlerle gerçek sonuçların karşılaştırılması, hata analizi, Brier skoru, Log Loss ve model kalibrasyonu.

## Teknoloji

- React + Vite
- Lucide React ikonları
- Supabase (sonraki aşamada veritabanı ve kullanıcı hesapları için)
- Futbol veri sağlayıcısı API'si (seçim ve entegrasyon aşamasında)

## Geliştirme

```bash
npm install
npm run dev
```

Üretim derlemesi:

```bash
npm run build
```

## Önemli veri ilkeleri

- Arayüzdeki örnek maçlar ve takım bilgileri gerçek zamanlı veri değildir.
- Veri sağlayıcısı bağlanmadan gerçek maç tahmini veya başarı yüzdesi gösterilmez.
- API anahtarları tarayıcıya gönderilmez; güvenli sunucu ortamında saklanır.
- Maç öncesi ve canlı tahminler yalnızca tahmin anında erişilebilir verileri kullanır. Maç sonrası veriler geçmiş tahminlere sızdırılmaz.
- Tahminler olasılıksaldır; kesin sonuç veya kazanç garantisi vermez.

## Yol haritası

- [x] Mobil uyumlu ilk arayüz
- [x] Maç öncesi / canlı / maç sonrası ekranları
- [x] Analiz kriterleri ve veri şeffaflığı
- [ ] Supabase projesi ve veritabanı tabloları
- [ ] Futbol API sağlayıcısı seçimi ve bağlantısı
- [ ] Gerçek fikstür, sonuç, takım ve oyuncu verileri
- [ ] Poisson, Dixon-Coles ve Elo analiz motoru
- [ ] Canlı olay akışı ve canlı olasılık güncellemesi
- [ ] Tahmin arşivi, maç sonrası rapor ve model performansı
- [ ] PWA kurulumu ve Android paketleme
