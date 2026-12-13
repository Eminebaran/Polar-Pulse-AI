# PolarPulse donanım kanıtı: iki ESP32-S3 ile gemiden gemiye ihbar ve gemi sensörü

İki ESP32-S3 kartı birer gemiyi temsil eder: **A = Ice Petrel**, **B = Horseshoe Seferi**.
Butona basınca işaret ESP-NOW radyosuyla diğer karta gider, alan kart ACK döner; durum LED'lerle ve OLED'de görünür.
Kartlardaki sensörler (DHT22, BMP280, MH-RD) ölçümlerini 19 baytlık özet paketlerle diğer karta yayınlar;
eşik aşılınca kart kendiliğinden **HAVA** uyarısı üretir (kıyı direğinin otomatik uyarı mantığı, küçük ölçekte).
USB ile bilgisayara bağlı kart, simülasyona (Chrome/Edge, Web Serial) canlı işaretleri ve ölçümleri gönderir.

> **Küçük ölçekli kanıt:** ESP-NOW menzili birkaç yüz metredir; tasarımdaki VHF/AIS menzili (~30 km) değildir.
> **Konum:** Kartlarda GPS yok. Konum ya kartta tanımlı sabit demo koordinatıdır (**SABİT**) ya da simülasyondan
> gelen o anki gemi konumudur (**SIM**). Gerçek sistemde konum geminin seyir sisteminden (GPS/AIS, NMEA) alınır.
> **Eşikler demo için küçültülmüştür.** Gerçek direk eşiği ör. 3 saatte 4 hPa basınç düşüşüdür.

## Dosyalar

| Dosya | Ne işe yarar |
|---|---|
| `esp32/PolarPulseNode/PolarPulseNode.ino` | İki karta da yüklenen asıl kod (v2.1). Tek fark `NODE_ID` ve `USE_RAIN`. |
| `esp32/SensorTeshis/SensorTeshis.ino` | Geçici teşhis kodu: I2C taraması, BMP280 chip ID, DHT22 ve yağmur ham değeri. |
| `donanim_test.html` | Simülasyona dokunmadan kartı test etmek için tek sayfa (Chrome/Edge, Web Serial). |

## Kablolama (ESP32-S3 DevKit)

Hepsi **3V3**'ten beslenir; **5V pinine hiçbir şey bağlanmaz.**

| Parça | Bağlantı |
|---|---|
| Buton HAYVAN | GPIO6 ↔ GND |
| Buton AYSBERG | GPIO7 ↔ GND |
| Buton HAVA | GPIO15 ↔ GND |
| Buton SOS | GPIO16 ↔ GND |
| KIRMIZI LED "gönderdim" | GPIO4 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| YEŞİL LED "karşı taraf aldı" | GPIO5 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| OLED SSD1306 (0x3C) | SDA → GPIO8 · SCL → GPIO9 · VCC → 3V3 · GND → GND |
| BMP280 (0x76/0x77) | SDA → GPIO8 · SCL → GPIO9 (OLED ile aynı hat) · VCC → 3V3 · GND → GND · varsa CSB → 3V3, SDO → GND |
| DHT22 | DATA → GPIO10 · VCC → 3V3 · GND → GND (çıplak 4 bacaklı sensörde DATA–3V3 arası 10 kΩ) |
| MH-RD yağmur modülü | AO → GPIO1 · VCC → 3V3 · GND → GND · DO boş |

- Butonlar dahili pull-up kullanır. 4 bacaklı butonda **çapraz** iki bacağı kullanın; direnç gerekmez.
- Yağmur sensörü **GPIO1**'de, çünkü ADC2 pinleri ESP-NOW açıkken okunamaz.
- **Kullanmayın:** GPIO0, 3, 45, 46 (açılış ayarı), 19, 20 (USB), 35–37 (bazı modüllerde PSRAM), 38, 48 (RGB LED).
- Bizim kurulumda OLED **A**'da, sensörler **B**'de. Kod iki yönde de çalışır: sensörü olmayan kartın OLED'i
  diğer karttan radyo ile gelen değerleri gösterir (satır başında `B:`).
- Birden fazla breadboard kullanılıyorsa her birinin +/− hattını ana hatlara bağlayın; ayrı breadboard hatları birbirine bağlı değildir.

**LED'ler ve OLED ne anlatıyor?**

| Durum | KIRMIZI | YEŞİL | OLED |
|---|---|---|---|
| Butona basıldı, ACK bekleniyor | sürekli yanar | sönük | `> AYSBERG` |
| ACK geldi | söner | 2 sn sürekli yanar | `ALINDI (B)` |
| 3 denemede ACK gelmedi | 2 sn hızlı yanıp söner | sönük | `ULASMADI` |
| Bu kart karşıdan işaret aldı | — | 3 kez yanıp söner | `! AYSBERG`, 3 sn ters renkte yanıp söner |
| Sensör eşiği aşıldı | — | — | sağ üstte `ALR`, `ESIK: NEM` vb.; kart otomatik `OTO HAVA` gönderir |

OLED satırları: kart ve gemi adı + konum kaynağı (`SIM` / `SBT` / `ALR`) · son olay · durum ·
sıcaklık, nem, basınç · TX/RX sayaçları ve yüzey (`ISLAK` / `kuru`).

## Kurulum (Arduino IDE)

1. Kart Yöneticisi → **esp32 (Espressif Systems)**, sürüm 3.x. Kart: **ESP32S3 Dev Module**.
2. Kütüphane Yöneticisi (hepsi yazarı **Adafruit** olanlar; ek paket sorarsa "Install all"):
   **Adafruit SSD1306**, **Adafruit GFX Library**, **Adafruit BMP280 Library**, **DHT sensor library**, **Adafruit Unified Sensor**.
   Adı yalnızca "SSD1306" olan başka bir kütüphane kuruluysa kaldırın; `Adafruit_SSD1306.h` bulunamaz hatası verir.
3. `esp32/PolarPulseNode/PolarPulseNode.ino` dosyasının başındaki ayarlar:
   - OLED'li kart: `NODE_ID 'A'`, `USE_RAIN 0`
   - Sensörlü kart: `NODE_ID 'B'`, `USE_RAIN 1`
   - Yağmur sensörü takılı olmayan kartta `USE_RAIN 0` olmalı; boş analog pin rastgele değer okur.
4. Kartta iki USB varsa **COM/UART** portunu kullanın; yerel **USB** portunda Tools > **USB CDC On Boot: Enabled**.
5. Seri Monitör 115200 baud: açılışta `# BMP280 bulundu`, `# OLED bulundu`, ardından 2 sn'de bir `ev":"env"` satırları.

Bu kod Arduino IDE'de derlendi ve iki ESP32-S3 karta yüklendi.

**Sorun giderme**

- `Could not open COMx`: port değişmiş ya da meşgul. Tools > Port'tan yeni çıkan portu seçin; Seri Monitör/test sayfası kapalı olsun.
- `The chip stopped responding` ya da Seri Monitör'de sürekli `BROWNOUT_RST`: güç yetmiyor ya da kısa devre var.
  Önce USB kablosunu değiştirin; düzelmezse 3V3 kablosunu söküp sensörleri tek tek ekleyin.
- Sensör `null` geliyorsa `SensorTeshis.ino` yükleyip çıktısına bakın. Yağmur ham değeri sabit 0 ya da 60–70
  civarındaysa modüle güç gitmiyordur ya da AO kablosu GPIO1'de değildir.
- Upload sırasında "OpenOCD / GDB server" hatası: Debug'a basılmış, Upload (→) kullanın.

## Simülasyona bağlama

1. Bir kartı USB ile laptopa takın. **Arduino Seri Monitör ve test sayfası kapalı olsun** (port aynı anda tek programa açılır).
2. `cd frontend && npm run dev` → **Chrome ya da Edge** ile http://localhost:5173 → **Canlı harita simülasyonu** sekmesi.
3. Sağ üstte **Donanımı Bağla** → kartın portunu seçin. Kutuda durum ve her kart için sensör özeti görünür.
4. Butona basınca ilgili geminin konumunda **CANLI** işaret ve köşede bildirim çıkar.
5. **Horseshoe Seferi**'ne tıklayın → "Gemi sensörü (gerçek ölçüm)": sıcaklık, nem, basınç, yüzey ve son dakikaların grafikleri.
6. Sensöre nefes verin ya da yağmur plakasını ıslatın (açılıştan 20 sn sonra): sensör kartı kırmızıya döner,
   haritada "Hava değişimi (otomatik, sensör eşiği)" işareti çıkar.
7. Donanım yoksa ya da arıza olursa: klavyede **1–8** tuşları **SİMÜLE** rozetli işaret üretir.

## Seri protokol

Karttan bilgisayara (satır başına bir JSON; `#` ile başlayanlar debug):
```
{"ev":"mark","dir":"rx","node":"A","src":"B","seq":12,"type":5,"type_name":"AYSBERG","auto":false,"lat":-67.82,"lon":-67.2,"possrc":"fixed","rssi":-58,"ack":false,"ms":123456}
{"ev":"mark","dir":"tx",...,"ack":true}
{"ev":"env","node":"A","src":"B","t_dht":21.3,"rh":45.2,"t_bmp":22.1,"p_hpa":1012.4,"rain_raw":4012,"wet":false,"sensors":{"dht":true,"bmp":true,"rain":true},"anomaly":0,"anomaly_text":"","rssi":-55,"bytes":19,"ms":..}
{"ev":"anomaly","node":"B","bits":4,"text":"NEM "}
{"ev":"status","node":"A","ship":"Ice Petrel","possrc":"sim","lat":..,"lon":..,"tx":3,"rx":5,"ack":2,"fail":0,"rssi":-58,"oled":true,"ms":..}
{"ev":"fail","node":"A","seq":13,"type":5}
```
`env` satırında `src === node` ise ölçüm kartın kendisinden, değilse radyo ile diğer karttan gelmiştir. Okunamayan değer `null`.

Bilgisayardan karta:
```
{"cmd":"send","type":5}                  buton basılmış gibi işaret gönder
{"cmd":"pos","lat":-64.65,"lon":-62.60}  gemi konumu (simülasyon 5 sn'de bir gönderir)
{"cmd":"status"}                         durumu hemen yaz
{"cmd":"rebase"}                         sensör taban çizgisini şimdiki değerlere sıfırla
```

## Paket formatları

**İşaret (23 bayt):** `magic 0x50 | ver 1 | src | dst | seq(2) | type | flags | hops | lat_e7(4) | lon_e7(4) | uptime_s(4) | crc16(2)`

- **flags:** bit0 = konum simülasyondan · bit1 = ACK · bit2 = sensör eşiğiyle otomatik üretildi.
- **Tipler:** 1 balina, 2 orka, 3 fok, 4 penguen, 5 aysberg, 6 deniz buzu, 7 hava, 8 SOS.
- ACK gelmezse gönderen 300 ms arayla en fazla 3 kez gönderir; alan kart (src, seq) ile tekrarları ayıklar.

**Meteoroloji özeti (19 bayt, 3 sn'de bir, ACK'siz):**
`magic 0x51 | ver 1 | src | seq(2) | t_dht×10 | rh×10 | t_bmp×10 | p×10 | rain_raw | sensors | anomaly | crc16(2)`

- **anomaly:** bit0 basınç · bit1 sıcaklık · bit2 nem · bit3 yağmur.
- Taban çizgisi ilk 20 sn'de oluşur ve yalnızca sakin durumda yavaşça güncellenir.
  Demo eşikleri: basınç ±0,8 hPa, sıcaklık ±2 °C, nem ±%8, yağmur ham < 2800. Otomatik uyarılar arası en az 30 sn.

## Demo öncesi kontrol listesi

- [ ] İki kart güçte; OLED'de `A Ice Petrel`, birkaç sn içinde `B:` ile başlayan sensör satırı.
- [ ] A'da bir buton: A KIRMIZI → B YEŞİL 3 kez → A YEŞİL 2 sn, OLED'de ALINDI. Tersini de deneyin.
- [ ] B kapalıyken A'da buton → A KIRMIZI hızlı yanıp söner, OLED'de ULASMADI.
- [ ] Arduino Seri Monitör kapalı; Chrome'da **Donanımı Bağla** → sağ üstte sensör özetleri akıyor.
- [ ] Butona basınca haritada CANLI işaret + bildirim.
- [ ] DHT22'ye nefes → sensör kutusu kırmızı, haritada otomatik HAVA işareti.
- [ ] Klavyede 5 → SİMÜLE işaret (yedek plan çalışıyor).
- [ ] Yedek USB kablosu (veri taşıyan) ve powerbank hazır.
