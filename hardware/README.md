# PolarPulse donanım kanıtı: iki ESP32 ile gemiden gemiye ihbar

İki ESP32 kartı birer gemiyi temsil eder: **A = Ice Petrel**, **B = Horseshoe Seferi**.
Butona basınca konumlu işaret ESP-NOW radyosuyla diğer karta gider, alan kart ACK döner, buzzer öter,
OLED'de gösterir. USB ile bilgisayara bağlı kart, simülasyona (Chrome/Edge, Web Serial) canlı işaret gönderir.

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
| Buzzer | + → GPIO27 · − → GND (aktif buzzer; pasif ise kodda `BUZZER_PASSIVE 1`) |
| LED | Dahili LED (GPIO2) |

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

> Bu kod derleme ortamımızda derlenemedi (araç indirme izni yoktu); ESP32 core 2.x ve 3.x API'lerine göre yazıldı.
> İlk derlemede hata çıkarsa mesajı olduğu gibi paylaşın.

## Simülasyona bağlama

1. B kartını USB ile laptopa tak. **Arduino Seri Monitörü kapalı olsun** (port aynı anda tek programa açılır).
2. `cd frontend && npm run dev` → **Chrome ya da Edge** ile http://localhost:5173
3. Sağ üstte **Donanımı Bağla** → listeden kartın portunu seç (CP210x / CH340 / USB Serial).
4. A kartında AYSBERG butonuna bas → B öter, A'nın ekranında "ACK alindi", simülasyonda Ice Petrel'in
   konumunda **CANLI** rozetli işaret ve köşede bildirim.
5. Simülasyonda bir gemiye tıkla → **İşaret bırak** → tip seç: bağlı kart (B) radyo ile gönderir, A öter.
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
- [ ] A'da bir buton → B öter, A'da "ACK alindi". Tersini de dene.
- [ ] Arduino Seri Monitör kapalı; Chrome'da **Donanımı Bağla** → kutuda "Donanım: bağlı", düğüm B.
- [ ] A'da AYSBERG → haritada CANLI işaret + bildirim.
- [ ] Simülasyonda gemi → İşaret bırak → A öter.
- [ ] Klavyede 5 → SİMÜLE işaret (yedek plan çalışıyor).
- [ ] Yedek USB kablosu ve powerbank hazır; kartlar birbirine 1–10 m mesafede.
