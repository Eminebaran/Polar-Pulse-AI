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
