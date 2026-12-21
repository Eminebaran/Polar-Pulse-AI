# PolarPulse

**Antarktika deniz yolları için ortak canlı harita ve kesintiye dayanıklı erken uyarı ağı.**

Bir gemi buzdağı, ani hava değişimi, sis ya da hayvan kolonisiyle karşılaştığında bunu konumuyla haritaya işler. Aynı bölgedeki diğer gemiler bu işareti dakikalar içinde görür ve rotasını ya da hızını buna göre ayarlar. GPS veya uydu bağlantısı kesildiğinde de bilgi akmaya devam eder: Kıyıdaki sabit direkler ve gemiler birbirine aktararak uyarıyı zincir halinde iletir.

PolarPulse, HackAntarktika'da (Halkbank ve TÜBİTAK KARE) 111 başvuru arasından seçilen 10 ekipten biri olarak 24 saatte geliştirildi. Bu depo, etkinlik sonrası revize edilmiş hâlidir.

> Demoyu çalıştırmak için: [Hızlı başlangıç](#hızlı-başlangıç) · Ayrıntılı kurulum: [RUNNING.md](RUNNING.md) · Donanım: [hardware/README.md](hardware/README.md)
> Projenin ilk, çift kutuplu (Arktik + Antarktika) vizyon metni: [docs/vizyon.md](docs/vizyon.md)

---

## Problem

- Antarktika Yarımadası'nda her yaz yüzlerce sefer yapılıyor (turizm, bilim, ikmal). Ancak bir geminin gördüğü tehlike, arkadan gelen gemiye genellikle yalnızca telsizle ve dağınık biçimde ulaşıyor.
- Kıyıya yakın bölgelerde ölçüm noktası çok az; hava ve deniz koşulları kısa sürede değişiyor.
- Kutup bölgesinde GPS ve uydu bağlantısı zaman zaman zayıflıyor ya da kesiliyor.
- Antarktika Antlaşması'nın koruma alanları (ASPA/ASMA) rota planlamasında ayrıca dikkat gerektiriyor.

## Çözüm

| Katman | Ne yapar |
|---|---|
| **Ortak canlı harita** | Tehlike, hava, hayvan ve koruma alanı işaretleri konumlarıyla haritaya düşer; bölgedeki tüm gemiler görür. |
| **Kıyı direkleri** | Mevcut bilim istasyonlarının yanına, en az 50 km arayla kurulan düşük maliyetli direkler. Üst kısım meteoroloji ve iletişim, su altı kısmı akıntı ölçümü. Gemi–kıyı mesafesini ölçer, eşik aşılınca kendisi uyarı üretir. |
| **Gemiden gemiye ağ** | Gemiler birbirine doğrudan uyarı iletir. Uyarı; gemiden gemiye (≤ 40 km, ~1 dk), direk ağından (~3 dk) ya da uydudan (~10 dk) ulaşır. |
| **Kesintiye dayanıklılık** | Direklerin konumu sabit ve bilinir. GPS kesildiğinde de direkler ve gemiler bilgiyi birbirine aktarmaya devam eder. |
| **Fırtına tahmini** | ERA5 verisiyle eğitilen model, açık denizde 48 saat içinde ≥ 8 m dalga olasılığını hesaplar. |

## Neler var?

### Canlı harita simülasyonu (`frontend/src/sim2`)

- Güney Shetland Adaları'ndan Türk Bilim Kampı'nın bulunduğu Horseshoe Adası'na kadar uzanan rota üzerinde 4 senaryo gemisi.
- **2D ve 3D görünüm:** yakınlaştırma, döndürme, su altı direk gövdesi, kara yükseltisi.
- **Tıklanabilir işaretler:** her işaretin ayrıntısı, öneri, "Kimlere ulaştı?" listesi ve teslim süreleri.
- **Kıyı direkleri:** 14 direk; 6'sı mevcut COMNAP istasyonlarının yanında. Direk ayrıntısında rüzgâr, basınç, görüş, dalga, akıntı ve gelgit ölçümleri.
- **Ayarlanabilir hız**, "Sonraki olay" düğmesi ve her olayda otomatik durma.
- **Gemi sensör paneli:** ESP32 kartından gelen gerçek sıcaklık, nem, basınç ve yağmur ölçümleri.

### Gerçek veri katmanları

| Katman | Kaynak |
|---|---|
| Bilim istasyonları (44 açık tesis) | [COMNAP Antarctic Facilities](https://github.com/PolarGeospatialCenter/comnap-antarctic-facilities) |
| Koruma alanları (23 ASPA, 3 ASMA) | Antarktika Antlaşması yönetim planlarındaki merkez koordinatları; sınırlar daire/kutu olarak **yaklaşık** çizilmiştir. ASPA 152 ve 153, 2024'te ASPA 182 olarak birleştirilmiştir. |
| Gemi kimliği ve hareketi | AIS (ITU-R M.1371 A sınıfı alanları: MMSI, SOG, COG, seyir durumu) |
| AIS izi oynatma | MarineTraffic ya da NOAA biçiminde CSV yükleme |
| Kıyı çizgisi | Natural Earth 10 m |
| Fırtına modeli eğitimi | ERA5 (Open-Meteo arşivi), NOAA CPC günlük AAO/SAM indeksi |

Gemi bir deniz ASPA'sına ya da ASMA'ya girdiğinde o gemiye "koruma alanı" bildirimi düşer. Direkler hiçbir ASPA'nın içine yerleştirilmez.

### Donanım prototipi (`hardware/`)

İki ESP32-S3 kartı iki gemiyi temsil eder:
- **Gemiden gemiye uyarı:** Kartlar ESP-NOW ile doğrudan haberleşir. Butonla gönderilen uyarı karşı karta ulaşır, karşı kart onay (ACK) döner; durum OLED ekranda ve LED'lerde görünür.
- **Gemi sensörü:** DHT22 (sıcaklık, nem), BMP280 (basınç) ve MH-RD (yağmur) ölçüm yapar. Eşik aşılınca kart kendiliğinden HAVA uyarısı gönderir.
- **Canlı haritaya bağlantı:** USB ile bilgisayara bağlı kart, uyarıları ve ölçümleri Web Serial üzerinden canlı haritaya aktarır. Bu işaretler haritada **CANLI** etiketiyle görünür.
- **GPS gerekmez:** Kartlarda GPS yok. Konumu simülasyondan alırlar; bu, GPS'siz çalışma fikrinin küçük ölçekli kanıtıdır.

Kablolama, kurulum ve sorun giderme: [hardware/README.md](hardware/README.md).

### Fırtına modeli ve diğer sekmeler (`backend/`, `scripts/`)

- **FastAPI backend:** açıklanabilir risk motoru, sefer değerlendirme ve kalkış kararı, canlı tahmin (Open-Meteo) ve tarım don uyarısı.
- **Öncül model:** HistGradientBoosting ile "48 saat içinde Hs ≥ 8 m" tahmini. Veri zamansal olarak bölünür: eğitim ≤ 2019, test ≥ 2021. Kalıcılık ve yalnız-rüzgâr modelleriyle kıyaslanır. Sonuçlar "Model doğrulama" sekmesinde görünür.
- **Model kartı (PR #6, henüz main'de değil):** Canlı haritaya, Drake Geçidi için gerçek güncel tahmin verisiyle çalışan model kartı ekler.

## Hızlı başlangıç

Gereksinimler: Node.js 18+, Python 3.11+, Chrome ya da Edge (Web Serial için).

```powershell
git clone https://github.com/Eminebaran/Polar-Pulse-AI.git
cd Polar-Pulse-AI

# 1) Site (canlı harita backend olmadan da çalışır)
cd frontend
npm install
npm run build
npm run preview          # http://localhost:4173

# 2) Backend (ayrı bir pencerede; diğer sekmeler için)
cd backend
py -m pip install -r requirements.txt
py -m uvicorn app.main:app --port 8000
```

Geliştirme sırasında `npm run dev` kullanın (`http://localhost:5173`); `/api` istekleri 8000 portundaki backend'e yönlendirilir.

**Modeli eğitmek (isteğe bağlı, internet gerekir):**

```powershell
py scripts/fetch_training.py --points campbell,drake --start 2012-01-01
py scripts/train_model.py      # → backend/data/model.joblib, model_metrics.json
```

**Testler:**

```bash
cd backend && pytest                 # API testleri
cd frontend && npm run test:sim      # simülasyon motoru testleri
```

## Depo yapısı

```
frontend/
  src/sim2/            canlı harita: model.js (simülasyon), Map2D, Scene3D, LiveSim
  src/sim2/refs.js     ASPA/ASMA koruma alanları
  src/sim2/comnap.json COMNAP istasyonları (scripts/extract_comnap.py ile üretilir)
  src/sim2/ais.js      AIS CSV içe aktarma
  src/sim2/hardware/   Web Serial köprüsü ve donanım işaretleri
  scripts/             kıyı çizgisi, A* rotalar, COMNAP çıkarımı, örnek AIS izi
  public/ornek_ais_izi.csv  SENTETİK örnek AIS izi (gerçek gemi verisi değildir)
backend/app/           FastAPI: risk motoru, rotalar, canlı veri, ML
scripts/               ERA5 eğitim verisi indirme ve model eğitimi
hardware/              ESP32-S3 kodu, sensör teşhis kodu, tek sayfalık donanım testi
docs/vizyon.md         ilk çift kutuplu vizyon metni
```

## Sınırlamalar

Bu bir hackathon prototipidir. Bilerek yapılan sadeleştirmeler:

- **Senaryo verisi:** Simülasyondaki gemiler, MMSI numaraları, olaylar ve direk ölçümleri senaryo için üretilmiştir. Gerçek olan kısımlar: COMNAP istasyonları, koruma alanı merkezleri, kıyı çizgisi, fırtına modelinin eğitim verisi ve donanım kartından gelen sensör ölçümleri.
- **Direk yerleşimi:** Bir ön yerleşim algoritması kullanılır; en iyi çözüm değildir. Arazi, buz durumu, karaya çıkılabilirlik ve izin süreçleri hesaba katılmaz. Gerçek yer seçimi saha keşfi ve ilgili ülkenin izniyle yapılır.
- **GPS'siz çalışma:** Konum ve iletişimin GPS'siz sürmesi kavram ve simülasyon düzeyindedir; sahada test edilmemiştir.
- **Donanım menzili:** ESP-NOW menzili birkaç yüz metredir. Tasarımdaki direk menzili (~30 km, VHF/AIS sınıfı) değildir.
- **Model sınırı:** Model açık deniz noktalarında (Drake, Campbell) eğitilmiştir. Kıyıya yakın sularda doğrulanmamıştır. Reanaliz verisiyle ölçülen başarı, operasyonel tahmin başarısının üst sınırıdır.
- **Koruma alanı sınırları:** ASPA/ASMA sınırları yaklaşıktır. Kesin sınırlar için Antarktika Antlaşması Sekreteryası'ndaki yönetim planlarına bakılmalıdır.

## Yol haritası

1. **Pilot:** Türk Bilim Kampı'na (Horseshoe Adası) tek direklik pilot kurulum, TÜBİTAK seferleriyle.
2. **Saha doğrulaması:** Direk ölçümlerini yakın istasyon ölçümleriyle karşılaştırmak ve menzili sahada ölçmek.
3. **Modeli genişletmek:** Direk ölçümleriyle kıyı sularına özel model eğitmek.
4. **Gerçek AIS:** Lisanslı AIS verisiyle gerçek trafik üzerinde test.
5. **Genelleme:** Aynı ağı başka zorlu deniz bölgelerine (Arktik rotalar, Karadeniz, açık deniz enerji sahaları) uyarlamak.

## Teşekkürler

Bizi bu etkinliğe kabul eden ve böyle bir deneyimi mümkün kılan Halkbank ve TÜBİTAK KARE'ye; mentorluğuyla yol gösteren Kaptan Doğaç Baybars Işıler'e ve TÜBİTAK jürisine teşekkür ederiz.

**Ekip:** Eylül Gökçe, Fatima Zehra Öktem, Mustafa Mert Dorgut ve [İsim Soyadı]
