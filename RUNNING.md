# PolarPulse — Demoyu çalıştırma (hackathon)

## 1) Backend (FastAPI) — terminal 1
```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
API dokümanı: http://localhost:8000/docs

## 2) Frontend (React + Vite) — terminal 2
```bash
cd frontend
npm install
npm run dev
```
Tarayıcı: http://localhost:5173

## 3) GERÇEK veriyi çek (bir kez, internet gerekli, ~3 dk)
Repo kökünden:
```bash
pip install -r backend/requirements.txt
python scripts/fetch_case.py          # ERA5 + ERA5-Ocean + NOAA AAO → backend/data/campbell-2018.json
```
Sonra backend'i yeniden başlat. Sağ üstteki "Sentetik örnek veri" uyarısı kaybolur.
`backend/data/campbell-2018.json` dosyasını commit'leyin → demo internetsiz de gerçek veriyle çalışır.

## 4) Öncül olay modelini eğit (isteğe bağlı, ~10–20 dk)
```bash
python scripts/fetch_training.py --points campbell,drake,south-indian --start 2005-01-01 --end 2024-12-31
python scripts/train_model.py        # → backend/data/model.joblib + model_metrics.json
```
"Model doğrulama" sekmesi test yıllarındaki (2021+) AUC, isabet, yanlış alarm ve önceden uyarı süresini gösterir.
Kıyas: kalıcılık (şu an Hs ≥ 6 m) ve yalnız-rüzgâr modeli. **Sunumdaki sayılar buradan gelmeli.**

## Yapı
```
backend/app/risk.py     açıklanabilir risk motoru (log-odds katkıları = XAI), gemi tipine göre eşikler
backend/app/field.py    vaka ızgarası (zaman × enlem × boylam) + enterpolasyon
backend/app/routes.py   büyük daire rotası, sefer simülasyonu, kalkış erteleme & maliyet karşılaştırması
backend/app/live.py     canlı Open-Meteo tahmini + NOAA AAO/AO, zirai don görünümü
backend/app/ml.py       öncül olay modeli (48 sa içinde Hs ≥ 8 m)
scripts/                veri çekme, sentetik yer tutucu, model eğitimi
frontend/src/           kutup stereografik harita (offline), zaman çubuğu, karar rayı, sekmeler
```

## Canlı harita simülasyonu (backend ve internet gerekmez)
`frontend` çalışınca açılan ilk sekme. Antarktika Yarımadası turizm koridoru (Güney Shetland → Deception → Gerlache →
Cuverville → Port Lockroy → Lemaire → Petermann) ve Horseshoe Adası'ndaki Türk Bilim Üssü'ne giden araştırma gemisi.

- **Kıyı direkleri** (deniz feneri yerine düşük maliyetli, rotalar boyunca en az 50 km arayla otomatik yerleşir, menzil 30 km):
  - Su üstü: meteoroloji (rüzgâr, basınç, sıcaklık, görüş) + AIS + VHF/LoRa + Iridium iletişim
  - Su altı: akıntı, dalga, gelgit (su seviyesi), su sıcaklığı
  - Menzildeki geminin karaya mesafesini ölçer, "kıyı mesafe haritası" oluşturur, çok yaklaşan gemiyi uyarır
  - Eşik aşılınca kendisi uyarı üretir: rüzgâr ≥ 28 kn, basınç 3 saatte ≥ 4 hPa düşüş, görüş < 1 km, akıntı ≥ 2 kn
- **İşaretler (Google Maps mantığı):** Hava (rüzgâr, sis, fırtına), Tehlike (aysberg, deniz buzu, karaya yakınlık),
  Hayvan (balina, orka, penguen kolonisi, fok). Her işaret diğer gemilere ulaşır; kime, nasıl, kaç dakikada ulaştığı görünür.
- **Kontroller:** Oynat, "Sonraki olay", hız (çok yavaş → çok hızlı), "Her olayda dur" (sunum için).
- **Tıkla:** işaret, gemi ya da direk → sağda detay kartı; "Teknik ayrıntı" ile daha fazlası.
- **2D / 3D:** 2D'de tekerlek ile yakınlaştır, sürükle ile kaydır; 3D'de sürükle döndür, tekerlek yakınlaştır.

Dosyalar: `frontend/src/sim2/` (data.js = senaryo, model.js = hesap, met.js = direk ölçüm alanları, Map2D.jsx, Scene3D.jsx, LiveSim.jsx).
Kıyı çizgisi ve rotalar önceden üretilir:
```bash
cd frontend
node scripts/build_coast.mjs    # Natural Earth 10m → src/sim2/coast.json
node scripts/build_routes.mjs   # duraklar → kıyıdan ≥1 km uzak deniz rotaları (A*) → src/sim2/routes.json
```
Senaryoyu değiştirmek için `src/sim2/data.js` içindeki EVENTS ve SHIPS listesini düzenleyin
(rotayı değiştirdiyseniz build_routes.mjs'yi tekrar çalıştırın).

Sunum akışı (2–3 dk):
1. "Her olayda dur" açık, hız Normal. ▶ → ilk işaret: Ice Petrel Petermann'da Adélie penguen kolonisini işaretliyor.
2. "Sonraki olay" ile ilerle: balina grubu → diğer gemilere 1–10 dk içinde ulaşıyor (kesikli çizgiler, "uyarı alındı ✓").
3. Aysberg / rüzgâr / sis: uyarıyı alan gemi bölgede yavaşlıyor (turuncu gemi).
4. Deception girişinde Ocean Albatros karaya yaklaşıyor → direk otomatik uyarıyor. Basınç düşüşü uyarısı fırtınadan saatler önce geliyor.
5. "Tüm bölge" → Horseshoe Adası'na giden Türk araştırma gemisi. Sonra 3D'ye geçip döndür ve yakınlaştır.

Ağ istatistikleri (eski rastgele simülasyon motoru, yalnız analiz için): `frontend/src/sim/engine.js`, `npm run test:sim`.

## Demo akışı (3 dk)
1. "Mayıs 2018 fırtınası": ▶ ile oynat → fırtına Campbell'e yaklaşırken şamandıra eğrisi yükselir.
2. Rota: Bluff → Campbell, kalkış 6 May 12:00 → **Limanda bekle**. "Neden?" çubukları: dalga + rüzgâr + basınç düşüşü.
3. "Kalkışı kaydırırsak" tablosu → önerilen ertelemede "İzle" → gemi fırtına geçtikten sonra yol alıyor.
4. Lyttelton → McMurdo (Antarktika ikmali) ile aynı karar; buzlanma katkısı.
5. "Canlı tahmin": bugünkü 7 günlük tahminle aynı motor. "Tarım": Malatya kayısı don görünümü + AO.
6. "Model doğrulama": dürüst metrikler.

## Bilimsel dürüstlük notları (jüri için)
- Vaka tekrarında motor ERA5 reanalizini "mükemmel tahmin" gibi kullanır; bu, operasyonel başarının üst sınırıdır.
- ERA5'in tepe dalga yüksekliği şamandıra ölçümünün (Hs 14.9 m) altında kalabilir — kaba çözünürlük.
- Risk katsayıları başlangıç varsayımıdır; train_model.py ile veri tabanlı kalibrasyon yapılır.
- SAM/AO etkisi büyük ölçekli öncül sinyaldir, tek başına nedensellik iddiası değildir.


## Gerçek veri katmanları (canlı harita)

| Katman | Kaynak | Not |
|---|---|---|
| Bilim istasyonları | COMNAP Antarctic Facilities, `github.com/PolarGeospatialCenter/comnap-antarctic-facilities` | `python3 frontend/scripts/extract_comnap.py <csv>` → `frontend/src/sim2/comnap.json` (44 açık tesis) |
| ASPA / ASMA | Antarktika Antlaşması yönetim planlarındaki merkez koordinatları | `frontend/src/sim2/refs.js`. Sınırlar daire/kutu ile **yaklaşık**; ASPA 152+153 → ASPA 182 (2024) |
| AIS | ITU-R M.1371 A sınıfı alanları (MMSI, SOG, COG, seyir durumu) | Senaryo gemilerinin MMSI'leri kurgusal |
| AIS izi | Kullanıcının yüklediği CSV | MarineTraffic (`MMSI,SHIPNAME,LAT,LON,SPEED,COURSE,TIMESTAMP`, hız knot×10 da olur) ve NOAA (`MMSI,BaseDateTime,LAT,LON,SOG,COG,VesselName`) biçimleri |

- Direkler önce rotaya 25 km'den yakın COMNAP istasyonlarına kurulur (enerji, bakım ve personel hazır), boşluklar bağımsız direklerle doldurulur. Hiçbir direk ASPA içine konmaz.
- Gemi ASPA'ya (deniz alanı) ya da Deception / Palmer ASMA'sına girince o gemiye "Koruma alanı" bildirimi düşer.
- `frontend/public/ornek_ais_izi.csv` **sentetiktir** (gerçek gemi verisi değil). `node frontend/scripts/make_sample_ais.mjs` ile üretilir; özelliği denemek içindir. Gerçek iz MarineTraffic hesabından CSV olarak alınıp "CSV seç" ile yüklenebilir.
