# PolarPulse donanım kanıtı: iki ESP32-S3 ile gemiden gemiye ihbar

İki ESP32-S3 kartı birer gemiyi temsil eder: **A = Ice Petrel**, **B = Horseshoe Seferi**.
Butona basınca işaret ESP-NOW radyosuyla diğer karta gider, alan kart ACK döner; durum LED'lerle ve OLED'de görünür.
USB ile bilgisayara bağlı kart, simülasyona (Chrome/Edge, Web Serial) canlı işaret gönderir.

> **Küçük ölçekli kanıt:** ESP-NOW menzili birkaç yüz metredir. Tasarımdaki VHF/AIS menzili (~30 km) değildir.
> **Konum:** Kartlarda GPS yok. Konum ya kartta tanımlı sabit demo koordinatıdır (**SABİT**) ya da simülasyondan
> gelen o anki gemi konumudur (**SIM**). Gerçek sistemde konum geminin seyir sisteminden (GPS/AIS, NMEA) alınır.

## Kablolama (iki kartta aynı, ESP32-S3 DevKit)

| Parça | Bağlantı |
|---|---|
| OLED SSD1306 (I2C 0x3C) | SDA → GPIO8 · SCL → GPIO9 · VCC → 3.3V · GND → GND |
| Buton BALINA/HAYVAN | GPIO6 ↔ GND |
| Buton AYSBERG/BUZ | GPIO7 ↔ GND |
| Buton HAVA | GPIO15 ↔ GND |
| Buton SOS | GPIO16 ↔ GND |
| SARI LED "gönderdim" | GPIO4 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| YEŞİL LED "karşı taraf aldı" | GPIO5 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| Kalp atışı | Dahili RGB LED (GPIO48; bazı kartlarda 38: kodda `RGB_PIN`) |

- Butonlar dahili pull-up kullanır. 4 bacaklı butonda **çapraz** iki bacağı kullanın: biri pine, diğeri GND'ye. Direnç gerekmez.
- **Kullanmayın:** GPIO0, 3, 45, 46 (açılış ayarı), 19, 20 (USB), 35–37 (bazı modüllerde PSRAM), 38, 48 (RGB LED).
- GPS ve buzzer yok. OLED olmasa da kod çalışır.

**LED'ler ne anlatıyor?**

| Durum | SARI | YEŞİL | OLED |
|---|---|---|---|
| Butona basıldı, ACK bekleniyor | sürekli yanar | sönük | `> AYSBERG #12` |
| ACK geldi | söner | 2 sn sürekli yanar | `ALINDI ✓` |
| 3 denemede ACK gelmedi | 2 sn hızlı yanıp söner | sönük | `ULASMADI` |
| Bu kart karşıdan işaret aldı | — | 3 kez yanıp söner | `! AYSBERG`, 3 sn ters renkte yanıp söner |

OLED'in üst satırı: kart kimliği, gemi adı ve konum kaynağı (`SIM` / `SABIT`).

## Kurulum (Arduino IDE)

1. Arduino IDE → Tercihler → "Ek Kart Yöneticisi URL'leri":
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
2. Kart Yöneticisi → **esp32 (Espressif Systems)**, sürüm 3.x.
3. Kütüphane Yöneticisi → **Adafruit SSD1306** ve **Adafruit GFX Library** (GPS kütüphanesi gerekmez).
4. `esp32/PolarPulseNode/PolarPulseNode.ino` dosyasını aç. Kart: **ESP32S3 Dev Module**.
5. USB portu:
   - Kartta iki USB varsa **COM/UART** yazan portu kullanın.
   - Yerel **USB** portunu kullanacaksanız Tools > **USB CDC On Boot: Enabled** yapın.
6. Birinci karta `#define NODE_ID 'A'` ile yükleyin, ikinci karta `'B'` yapıp yükleyin.
7. Seri Monitör 115200 baud: her 2 saniyede `{"ev":"status","node":"A","possrc":"fixed",...}` görünmeli.
   Yükleme "Connecting..." aşamasında takılırsa BOOT tuşuna basılı tutun.

> **Bu kod gerçek ESP32 derleyicisiyle derlenmedi** (araç indirme izni yoktu). Arduino/ESP-IDF fonksiyonlarını taklit
> eden başlıklarla core 2.x/3.x ve A/B düğümleri için sözdizimi kontrolünden hatasız geçti.
> - İlk derlemede hata çıkarsa mesajı olduğu gibi paylaşın.
> - `neopixelWrite` hata verirse `USE_RGB_HEARTBEAT 0` yapın; kalp atışı zorunlu değil.
> - LoRa varyantı yazılmadı; kartlar arasında yalnızca ESP-NOW var.

## Simülasyona bağlama

1. B kartını USB ile laptopa takın. **Arduino Seri Monitörü kapalı olsun** (port aynı anda tek programa açılır).
2. `cd frontend && npm run dev` → **Chrome ya da Edge** ile http://localhost:5173
3. Sağ üstte **Donanımı Bağla** → kartın portunu seçin. Kutuda "Donanım: bağlı", düğüm B görünür.
   Birkaç saniye içinde simülasyon karta konum göndermeye başlar ve konum kaynağı **SIM** olur.
4. A kartında AYSBERG'e basın:
   - A'nın SARI LED'i yanar.
   - B'nin YEŞİL LED'i 3 kez yanıp söner, OLED'i ters renkte yanıp sönerek `! AYSBERG` gösterir.
   - Ardından A'nın SARI'sı söner, YEŞİL'i 2 sn yanar.
   - Simülasyonda Ice Petrel'in konumunda **CANLI** işaret ve köşede bildirim çıkar.
5. Simülasyonda bir gemiye tıklayın → **İşaret bırak** → tip seçin. Bağlı kart (B) radyo ile gönderir, A'nın YEŞİL'i yanıp söner.
6. Donanım yoksa ya da arıza olursa: klavyede **1–8** tuşları **SİMÜLE** rozetli işaret üretir.

## Seri protokol

Karttan bilgisayara (satır başına bir JSON; `#` ile başlayanlar debug):
```
{"ev":"mark","dir":"rx","node":"B","src":"A","seq":12,"type":5,"lat":-64.15,"lon":-61.95,"possrc":"fixed","rssi":-58,"up":30,"ms":123456}
{"ev":"mark","dir":"tx",...,"ack":true}
{"ev":"status","node":"B","possrc":"sim","lat":..,"lon":..,"tx":3,"rx":5,"rssi":-58,"espnow":true}
{"ev":"ack_timeout","node":"A","seq":13,"type":5}
```
Bilgisayardan karta:
```
{"cmd":"send","type":5}                  buton basılmış gibi işaret gönder
{"cmd":"pos","lat":-64.65,"lon":-62.60}  gemi konumu (simülasyon 5 sn'de bir gönderir; 15 sn gelmezse kart SABİT'e döner)
{"cmd":"status"}                         durumu hemen yaz
```

## Paket formatı (23 bayt)

`magic 0x50 | ver 2 | src | dst | seq(2) | type | flags | hops | lat_e7(4) | lon_e7(4) | uptime_s(4) | crc16(2)`

- **flags:** bit0 = konum simülasyondan geldi · bit1 = ACK.
- **Tipler:** 1 balina, 2 orka, 3 fok, 4 penguen, 5 aysberg, 6 deniz buzu, 7 hava, 8 SOS.
- **dst:** ACK paketlerinde asıl göndereni gösterir (prompt'taki yapıya eklendi).
- **Tekrar:** ACK gelmezse gönderen 300 ms arayla en fazla 3 kez gönderir; alan kart (src, seq) ile tekrarları ayıklar.

## Demo öncesi 2 dakikalık kontrol listesi

- [ ] İki kart güçte; OLED'lerde `A Ice Petrel` ve `B Horseshoe` yazıyor, sağ üstte `SABIT`.
- [ ] A'da bir buton: A SARI → B YEŞİL 3 kez + OLED ters renk → A YEŞİL 2 sn, OLED'de ALINDI. Tersini de deneyin.
- [ ] B kapalıyken A'da buton → A SARI hızlı yanıp söner, OLED'de ULASMADI.
- [ ] Arduino Seri Monitör kapalı; Chrome'da **Donanımı Bağla** → "Donanım: bağlı", düğüm B; birkaç sn sonra OLED'de `SIM`.
- [ ] A'da AYSBERG → haritada CANLI işaret + bildirim, diğer gemiler bölgede yavaşlıyor.
- [ ] Simülasyonda gemi → İşaret bırak → A'nın YEŞİL LED'i yanıp söner.
- [ ] Klavyede 5 → SİMÜLE işaret (yedek plan çalışıyor).
- [ ] Yedek USB kablosu ve powerbank hazır; kartlar birbirine 1–10 m mesafede.
