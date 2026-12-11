# PolarPulse donanım kanıtı: iki ESP32 ile gemiden gemiye ihbar

İki ESP32 kartı birer gemiyi temsil eder: **A = Ice Petrel**, **B = Horseshoe Seferi**.
Butona basınca konumlu işaret ESP-NOW radyosuyla diğer karta gider, alan kart ACK döner;
durum LED'lerle ve OLED'de görünür. USB ile bilgisayara bağlı kart, simülasyona (Chrome/Edge, Web Serial) canlı işaret gönderir.

> Küçük ölçekli kanıt: ESP-NOW menzili birkaç yüz metredir. Tasarımdaki VHF/AIS menzili (~30 km) değildir.

## Kablolama (iki kartta aynı)

| Parça | Bağlantı |
|---|---|
| GPS (NEO-6M) | GPS TX → GPIO16 · GPS RX → GPIO17 · VCC → 3.3V (modül 5V istiyorsa VIN) · GND → GND |
| OLED SSD1306 (I2C 0x3C) | SDA → GPIO21 · SCL → GPIO22 · VCC → 3.3V · GND → GND |
| Buton BALINA/HAYVAN | GPIO32 ↔ GND |
| Buton AYSBERG/BUZ | GPIO33 ↔ GND |
| Buton HAVA | GPIO25 ↔ GND |
| Buton SOS | GPIO13 ↔ GND |
| SARI LED "gönderdim" | GPIO4 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| YEŞİL LED "karşı taraf aldı" | GPIO26 → 220 Ω → LED uzun bacak (+) · kısa bacak (−) → GND |
| Kalp atışı | Dahili LED (GPIO2), saniyede bir kısa yanar |
| Buzzer | Yok (kodda `USE_BUZZER 0`; aktif buzzer takarsanız GPIO27 ve `USE_BUZZER 1`) |

**LED'ler ne anlatıyor?**

| Durum | SARI | YEŞİL | OLED |
|---|---|---|---|
| Butona basıldı, ACK bekleniyor | sürekli yanar | sönük | `> AYSBERG #12` |
| ACK geldi | söner | 2 sn sürekli yanar | `ALINDI ✓` |
| 3 denemede ACK gelmedi | 2 sn hızlı yanıp söner | sönük | `ULASMADI` |
| Bu kart karşıdan işaret aldı | — | 3 kez yanıp söner | büyük harfle tip (ör. `AYSBERG`) |

Butonlar dahili pull-up kullanır: bir ucu pine, diğer ucu GND'ye. Direnç gerekmez.
GPS ve OLED olmasa da kod çalışır (GPS yoksa demo konum, OLED yoksa ekransız).

## Kurulum (Arduino IDE)

1. Arduino IDE → Tercihler → "Ek Kart Yöneticisi URL'leri":
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
2. Kart Yöneticisi → **esp32 (Espressif Systems)** kur (2.x ya da 3.x olur).
3. Kütüphane Yöneticisi → **TinyGPSPlus** (Mikal Hart), **Adafruit SSD1306**, **Adafruit GFX Library** kur.
4. `esp32/PolarPulseNode/PolarPulseNode.ino` dosyasını aç. Kart: **ESP32 Dev Module**.
5. Birinci karta `#define NODE_ID 'A'` ile yükle, ikinci karta `'B'` yapıp yükle.
   (OLED yoksa `USE_OLED 0`, GPS yoksa `USE_GPS 0` yapabilirsiniz; zorunlu değil.)
6. Seri Monitör 115200 baud: her 2 saniyede `{"ev":"status",...}` satırı görünmeli.
   Yükleme sırasında "Connecting..." takılırsa kart üzerindeki BOOT tuşuna basılı tutun.

> Bu kod gerçek ESP32 derleyicisiyle derlenmedi (araç indirme izni yoktu). Arduino/ESP-IDF fonksiyonlarını taklit eden
> başlıklarla core 2.x ve 3.x yolları için sözdizimi kontrolünden hatasız geçti. İlk derlemede hata çıkarsa mesajı olduğu gibi paylaşın.
> LoRa varyantı yazılmadı (prompt'ta "zaman kalırsa"); ESP-NOW ek donanım gerektirmez.

## Simülasyona bağlama

1. B kartını USB ile laptopa tak. **Arduino Seri Monitörü kapalı olsun** (port aynı anda tek programa açılır).
2. `cd frontend && npm run dev` → **Chrome ya da Edge** ile http://localhost:5173
3. Sağ üstte **Donanımı Bağla** → listeden kartın portunu seç (CP210x / CH340 / USB Serial).
4. A kartında AYSBERG butonuna bas → A'nın SARI LED'i yanar, B'nin YEŞİL LED'i 3 kez yanıp söner ve OLED'inde
   AYSBERG yazar, ardından A'nın SARI'sı söner ve YEŞİL'i 2 sn yanar. Simülasyonda Ice Petrel'in konumunda
   **CANLI** rozetli işaret ve köşede bildirim çıkar.
5. Simülasyonda bir gemiye tıkla → **İşaret bırak** → tip seç: bağlı kart (B) radyo ile gönderir, A'nın YEŞİL'i yanıp söner.
6. Donanım yoksa ya da arıza olursa: klavyede **1–8** tuşları **SİMÜLE** rozetli işaret üretir.

Konum eşleme: **Gemiye bağla** (varsayılan) işareti kartın temsil ettiği geminin o anki simülasyon konumuna koyar;
gerçek GPS koordinatı detay kartında "Donanım konumu (gerçek, Türkiye)" altında görünür.
**GPS ofseti** modunda kartın ilk fix'ten bu yana yer değiştirmesi ölçek katsayısıyla büyütülüp gemi konumuna eklenir.

## Paket formatı (23 bayt)

`magic 0x50 | ver 1 | src | dst | seq(2) | type | flags | hops | lat_e7(4) | lon_e7(4) | gps_time(4) | crc16(2)`
flags: bit0 GPS fix · bit1 ACK · bit2 demo konum. Tipler: 1 balina, 2 orka, 3 fok, 4 penguen,
5 aysberg, 6 deniz buzu, 7 hava, 8 SOS. ACK paketlerinde `dst` asıl gönderendir.
Gönderen ACK gelmezse 300 ms arayla en fazla 3 kez gönderir; alan kart (src, seq) ile tekrarları ayıklar.

## Demo öncesi 2 dakikalık kontrol listesi

- [ ] İki kart da güçte; OLED'lerde A ve B yazıyor (GPS satırında FIX / NOFIX / DEMO).
- [ ] A'da bir buton → A SARI yanar → B YEŞİL 3 kez yanıp söner → A YEŞİL 2 sn yanar, OLED'de ALINDI. Tersini de dene.
- [ ] B kapalıyken A'da buton → A SARI hızlı yanıp söner, OLED'de ULASMADI.
- [ ] Arduino Seri Monitör kapalı; Chrome'da **Donanımı Bağla** → kutuda "Donanım: bağlı", düğüm B.
- [ ] A'da AYSBERG → haritada CANLI işaret + bildirim.
- [ ] Simülasyonda gemi → İşaret bırak → A'nın YEŞİL LED'i yanıp söner.
- [ ] Klavyede 5 → SİMÜLE işaret (yedek plan çalışıyor).
- [ ] Yedek USB kablosu ve powerbank hazır; kartlar birbirine 1–10 m mesafede.
