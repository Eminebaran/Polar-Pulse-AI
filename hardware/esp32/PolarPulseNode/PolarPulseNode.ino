/*
 * PolarPulse — gemiden gemiye ihbar düğümü (ESP32-S3 + ESP-NOW)
 * ----------------------------------------------------------------
 * Küçük ölçekli donanım kanıtı: iki ESP32-S3 kartı birer "gemi" gibi davranır.
 *   A = Ice Petrel, B = Horseshoe Seferi
 * Butona basınca işaret (balina, aysberg, hava, SOS) ESP-NOW radyosuyla diğer karta gider,
 * alıcı ACK döner. Durum LED'lerle ve OLED'de görünür; bilgisayara satır başına bir JSON yazılır
 * (simülasyon Web Serial ile okur).
 *
 * KONUM: Kartta GPS yok. Konum ya sabit demo koordinatıdır (SABİT) ya da simülasyondan seri port
 * ile gelen o anki gemi konumudur (SIM, {"cmd":"pos",...}). Gerçek sistemde bu bilgi geminin kendi
 * seyir sisteminden (GPS/AIS, NMEA) alınır.
 *
 * NOT: ESP-NOW menzili birkaç yüz metredir; tasarımdaki VHF/AIS menzili (~30 km) değildir.
 * Bu kurulum yalnızca mesaj formatını ve iletim mantığını kanıtlar.
 *
 * LED'ler:
 *   SARI  (GPIO4) "gönderdim": ACK beklerken sürekli; 3 denemede ulaşmazsa 2 sn hızlı yanıp söner
 *   YEŞİL (GPIO5) "karşı taraf aldı": ACK gelince 2 sn sürekli; bu kart işaret alınca 3 kez yanıp söner
 *   Dahili RGB LED: kalp atışı (isteğe bağlı)
 *
 * Kart: "ESP32S3 Dev Module", ESP32 Arduino core 3.x (2.x ile de derlenecek şekilde yazıldı).
 * Kütüphaneler: Adafruit SSD1306, Adafruit GFX Library.
 */

// ===================== AYARLAR =====================
#define NODE_ID 'A'            // 'A' = Ice Petrel, 'B' = Horseshoe Seferi
#define USE_OLED 1             // OLED yoksa ya da kütüphane kurulu değilse 0
#define USE_RGB_HEARTBEAT 1    // dahili RGB LED ile kalp atışı (derleme hatası verirse 0)
#define RGB_PIN 48             // bazı S3 kartlarında 38

// Sabit demo konumları (simülasyon bağlı değilken kullanılır)
#if NODE_ID == 'A'
#define DEMO_LAT -64.15        // Gerlache Boğazı civarı
#define DEMO_LON -61.95
#define SHIP_SHORT "Ice Petrel"
#else
#define DEMO_LAT -67.80        // Horseshoe Adası civarı
#define DEMO_LON -67.35
#define SHIP_SHORT "Horseshoe"
#endif
#define SIM_POS_TIMEOUT_MS 15000  // bu süre simülasyondan konum gelmezse SABİT'e dön

#define ESPNOW_CHANNEL 1
#define PIN_SDA 8
#define PIN_SCL 9
#define PIN_BTN_ANIMAL 6       // BALINA / HAYVAN
#define PIN_BTN_ICE 7          // AYSBERG / BUZ
#define PIN_BTN_WEATHER 15     // HAVA DEĞİŞİMİ
#define PIN_BTN_SOS 16         // SOS / KAZA
#define PIN_LED_YELLOW 4       // SARI  "gönderdim"       (GPIO4 → 220 Ω → LED → GND)
#define PIN_LED_GREEN 5        // YEŞİL "karşı taraf aldı" (GPIO5 → 220 Ω → LED → GND)

// ===================================================
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <Wire.h>
#if USE_OLED
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#endif

#ifndef ESP_ARDUINO_VERSION_MAJOR
#define ESP_ARDUINO_VERSION_MAJOR 2
#endif

// ---------- İşaret tipleri ----------
enum MarkType : uint8_t { T_WHALE = 1, T_ORCA, T_SEAL, T_PENGUIN, T_ICEBERG, T_SEAICE, T_WEATHER, T_SOS };
const char *typeName(uint8_t t) {
  switch (t) {
    case T_WHALE: return "BALINA";
    case T_ORCA: return "ORKA";
    case T_SEAL: return "FOK";
    case T_PENGUIN: return "PENGUEN";
    case T_ICEBERG: return "AYSBERG";
    case T_SEAICE: return "DENIZ BUZU";
    case T_WEATHER: return "HAVA";
    case T_SOS: return "SOS";
  }
  return "?";
}

// ---------- Paket (23 bayt, sabit boyut) ----------
#define PKT_MAGIC 0x50
#define PKT_VER 2
#define F_POS_SIM 0x01   // bit0: konum simülasyondan geldi
#define F_ACK 0x02       // bit1: ACK paketi

struct __attribute__((packed)) Packet {
  uint8_t magic;
  uint8_t ver;
  char src;          // gönderen düğüm ('A' / 'B')
  char dst;          // '*' = herkese; ACK paketlerinde asıl gönderen
  uint16_t seq;      // gönderenin sıra numarası
  uint8_t type;      // MarkType
  uint8_t flags;
  uint8_t hops;      // kaç kez aktarıldı (şimdilik 0)
  int32_t lat_e7;    // enlem × 1e7
  int32_t lon_e7;    // boylam × 1e7
  uint32_t uptime_s; // gönderen kartın açık kalma süresi (s)
  uint16_t crc;      // CRC16-CCITT (crc alanı hariç)
};

uint16_t crc16(const uint8_t *d, size_t n) {
  uint16_t c = 0xFFFF;
  for (size_t i = 0; i < n; i++) {
    c ^= (uint16_t)d[i] << 8;
    for (int b = 0; b < 8; b++) c = (c & 0x8000) ? (c << 1) ^ 0x1021 : (c << 1);
  }
  return c;
}
void sealPacket(Packet &p) { p.crc = crc16((const uint8_t *)&p, sizeof(Packet) - 2); }
bool packetValid(const Packet &p) {
  return p.magic == PKT_MAGIC && p.ver == PKT_VER && p.crc == crc16((const uint8_t *)&p, sizeof(Packet) - 2);
}

// ---------- Durum ----------
const uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
uint16_t nextSeq = 0;
uint32_t txCount = 0, rxCount = 0;
int lastRssi = 0;
bool espnowOk = false;

struct Pending { bool active; Packet p; uint8_t sends; uint32_t lastMs; } pending = {};

// Tekrar ayıklama: son 32 (src, seq)
uint32_t seen[32];
uint8_t seenIdx = 0;
bool alreadySeen(char src, uint16_t seq) {
  uint32_t key = ((uint32_t)(uint8_t)src << 16) | seq;
  for (uint8_t i = 0; i < 32; i++) if (seen[i] == key) return true;
  seen[seenIdx] = key;
  seenIdx = (seenIdx + 1) % 32;
  return false;
}

// ---------- Konum (SABİT ya da SIM) ----------
double curLat = DEMO_LAT, curLon = DEMO_LON;
bool simPos = false;
uint32_t lastSimPosMs = 0;
bool posFromSim() { return simPos; }
void servicePosition() {
  if (simPos && millis() - lastSimPosMs > SIM_POS_TIMEOUT_MS) {   // simülasyon sustu → sabit konuma dön
    simPos = false;
    curLat = DEMO_LAT;
    curLon = DEMO_LON;
    Serial.println("# Simulasyondan konum gelmiyor, SABIT konuma donuldu");
  }
}

// ---------- OLED ----------
#if USE_OLED
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#endif
bool oledOk = false;
char lastLine[24] = "Hazir";
char lastSub[24] = "";
uint8_t bigType = 0;
uint32_t alertUntil = 0;        // alım uyarısı (büyük yazı + ters renk yanıp sönme) bitişi
enum AckView : uint8_t { AV_NONE, AV_WAIT, AV_OK, AV_FAIL };
AckView ackView = AV_NONE;
bool oledInverted = false;

void drawOled() {
#if USE_OLED
  if (!oledOk) return;
  uint32_t now = millis();
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  oled.printf("%c %s", NODE_ID, SHIP_SHORT);
  oled.setCursor(posFromSim() ? 110 : 98, 0);
  oled.print(posFromSim() ? "SIM" : "SABIT");
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  if (now < alertUntil) {
    oled.setTextSize(2);
    oled.setCursor(0, 16);
    oled.print("! ");
    oled.print(typeName(bigType));
    oled.setTextSize(1);
    oled.setCursor(0, 38);
    oled.print(lastSub);
  } else {
    oled.setCursor(0, 16);
    oled.print(lastLine);
    if (ackView == AV_OK) {             // "ALINDI ✓" (yazı tipinde ✓ yok, çizgiyle çizilir)
      oled.setTextSize(2);
      oled.setCursor(0, 30);
      oled.print("ALINDI");
      oled.drawLine(80, 38, 85, 44, SSD1306_WHITE);
      oled.drawLine(85, 44, 96, 31, SSD1306_WHITE);
      oled.drawLine(81, 38, 86, 44, SSD1306_WHITE);
      oled.drawLine(86, 44, 97, 31, SSD1306_WHITE);
      oled.setTextSize(1);
    } else if (ackView == AV_FAIL) {
      oled.setTextSize(2);
      oled.setCursor(0, 30);
      oled.print("ULASMADI");
      oled.setTextSize(1);
    } else {
      oled.setCursor(0, 28);
      oled.print(lastSub);
    }
  }
  oled.setCursor(0, 54);
  oled.printf("tx%lu rx%lu %ddBm", (unsigned long)txCount, (unsigned long)rxCount, lastRssi);
  oled.display();

  // Alım uyarısı: 3 sn boyunca ters renkte yanıp sön (250 ms)
  bool inv = (now < alertUntil) && ((now / 250) % 2);
  if (inv != oledInverted) { oled.invertDisplay(inv); oledInverted = inv; }
#endif
}

// ---------- LED'ler: millis() tabanlı durum makinesi, delay() yok ----------
enum YellowMode : uint8_t { Y_OFF, Y_SOLID, Y_FAIL };
enum GreenMode : uint8_t { G_OFF, G_SOLID, G_BLINK };
YellowMode yMode = Y_OFF;
GreenMode gMode = G_OFF;
uint32_t yUntil = 0, gUntil = 0, gNext = 0;
uint8_t gToggles = 0;
bool gOn = false;

void yellowSending() { yMode = Y_SOLID; }
void yellowFail() { yMode = Y_FAIL; yUntil = millis() + 2000; }
void yellowOff() { yMode = Y_OFF; }
void greenAcked() { gMode = G_SOLID; gUntil = millis() + 2000; }
void greenReceived() { gMode = G_BLINK; gToggles = 6; gOn = false; gNext = millis(); }  // 3 kez yanıp sön

void setHeartbeat(bool on) {
#if USE_RGB_HEARTBEAT
  static int8_t last = -1;
  if (last == (int8_t)on) return;
  last = on;
  neopixelWrite(RGB_PIN, 0, on ? 12 : 0, on ? 20 : 0);  // soluk camgöbeği
#else
  (void)on;
#endif
}

void serviceLeds() {
  uint32_t now = millis();
  bool y = false;
  if (yMode == Y_SOLID) y = true;
  else if (yMode == Y_FAIL) {
    if (now >= yUntil) yMode = Y_OFF;
    else y = (now / 100) % 2;          // 2 sn hızlı yanıp sönme
  }
  digitalWrite(PIN_LED_YELLOW, y ? HIGH : LOW);

  if (gMode == G_SOLID) {
    if (now >= gUntil) gMode = G_OFF;
    digitalWrite(PIN_LED_GREEN, gMode == G_SOLID ? HIGH : LOW);
  } else if (gMode == G_BLINK) {
    if (now >= gNext) {
      if (gToggles == 0) { gMode = G_OFF; gOn = false; }
      else { gOn = !gOn; gToggles--; gNext = now + 180; }
    }
    digitalWrite(PIN_LED_GREEN, gOn ? HIGH : LOW);
  } else {
    digitalWrite(PIN_LED_GREEN, LOW);
  }
  setHeartbeat((now % 1000) < 60);
}

// ---------- Seri JSON ----------
void printMark(const char *dir, const Packet &p, int rssi, bool ack) {
  Serial.printf("{\"ev\":\"mark\",\"dir\":\"%s\",\"node\":\"%c\",\"src\":\"%c\",\"seq\":%u,\"type\":%u,"
                "\"lat\":%.6f,\"lon\":%.6f,\"possrc\":\"%s\",\"rssi\":%d,\"up\":%lu,\"ms\":%lu%s}\n",
                dir, NODE_ID, p.src, p.seq, p.type, p.lat_e7 / 1e7, p.lon_e7 / 1e7,
                (p.flags & F_POS_SIM) ? "sim" : "fixed", rssi, (unsigned long)p.uptime_s,
                (unsigned long)millis(), ack ? ",\"ack\":true" : "");
}
void printStatus() {
  Serial.printf("{\"ev\":\"status\",\"node\":\"%c\",\"possrc\":\"%s\",\"lat\":%.6f,\"lon\":%.6f,"
                "\"tx\":%lu,\"rx\":%lu,\"rssi\":%d,\"espnow\":%s}\n",
                NODE_ID, posFromSim() ? "sim" : "fixed", curLat, curLon,
                (unsigned long)txCount, (unsigned long)rxCount, lastRssi, espnowOk ? "true" : "false");
}

// ---------- ESP-NOW alım (WiFi görevinde çalışır → kuyruğa at) ----------
struct RawRx { uint8_t buf[sizeof(Packet)]; int len; int rssi; };
RawRx rxq[8];
volatile uint8_t rxHead = 0, rxTail = 0;
portMUX_TYPE rxMux = portMUX_INITIALIZER_UNLOCKED;
volatile int promiscRssi = 0;

void enqueueRx(const uint8_t *data, int len, int rssi) {
  if (len != (int)sizeof(Packet)) return;
  portENTER_CRITICAL(&rxMux);
  uint8_t nh = (rxHead + 1) % 8;
  if (nh != rxTail) {
    memcpy(rxq[rxHead].buf, data, len);
    rxq[rxHead].len = len;
    rxq[rxHead].rssi = rssi;
    rxHead = nh;
  }
  portEXIT_CRITICAL(&rxMux);
}

#if ESP_ARDUINO_VERSION_MAJOR >= 3
// Core 3.x: alım bilgisi RSSI'yi içerir
void onEspNowRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  int rssi = (info && info->rx_ctrl) ? info->rx_ctrl->rssi : 0;
  enqueueRx(data, len, rssi);
}
#else
// Core 2.x: RSSI yok → karışık modda son yönetim çerçevesinin RSSI'si
void onEspNowRecv(const uint8_t *mac, const uint8_t *data, int len) { enqueueRx(data, len, promiscRssi); }
void onPromisc(void *buf, wifi_promiscuous_pkt_type_t type) {
  if (type != WIFI_PKT_MGMT) return;
  promiscRssi = ((const wifi_promiscuous_pkt_t *)buf)->rx_ctrl.rssi;
}
#endif

bool radioSend(Packet &p) {
  sealPacket(p);
  if (!espnowOk) return false;
  return esp_now_send(BCAST, (const uint8_t *)&p, sizeof(Packet)) == ESP_OK;
}

void setupRadio() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();  // hiçbir Wi-Fi ağına bağlanma (kanal sabit kalsın)
  esp_wifi_set_promiscuous(true);
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  esp_wifi_set_promiscuous(false);
  if (esp_now_init() != ESP_OK) { Serial.println("# ESP-NOW baslatilamadi"); return; }
  esp_now_register_recv_cb(onEspNowRecv);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, BCAST, 6);
  peer.channel = ESPNOW_CHANNEL;
  peer.encrypt = false;
  peer.ifidx = WIFI_IF_STA;
  if (esp_now_add_peer(&peer) != ESP_OK) { Serial.println("# Broadcast peer eklenemedi"); return; }
#if ESP_ARDUINO_VERSION_MAJOR < 3
  wifi_promiscuous_filter_t f;
  f.filter_mask = WIFI_PROMIS_FILTER_MASK_MGMT;
  esp_wifi_set_promiscuous_filter(&f);
  esp_wifi_set_promiscuous_rx_cb(onPromisc);
  esp_wifi_set_promiscuous(true);
#endif
  espnowOk = true;
  Serial.printf("# ESP-NOW hazir, kanal %d, MAC %s\n", ESPNOW_CHANNEL, WiFi.macAddress().c_str());
}

// ---------- İşaret gönderme ----------
void sendMark(uint8_t type) {
  if (type < 1 || type > 8) return;
  Packet p = {};
  p.magic = PKT_MAGIC; p.ver = PKT_VER; p.src = NODE_ID; p.dst = '*';
  p.seq = nextSeq++;
  p.type = type;
  p.flags = posFromSim() ? F_POS_SIM : 0;
  p.hops = 0;
  p.lat_e7 = (int32_t)lround(curLat * 1e7);
  p.lon_e7 = (int32_t)lround(curLon * 1e7);
  p.uptime_s = millis() / 1000;
  radioSend(p);
  txCount++;
  pending = {true, p, 1, millis()};
  printMark("tx", p, 0, false);
  snprintf(lastLine, sizeof(lastLine), "> %s #%u", typeName(type), p.seq);
  snprintf(lastSub, sizeof(lastSub), "ACK bekleniyor");
  ackView = AV_WAIT;
  yellowSending();
  gMode = G_OFF;
}

void serviceRetries() {
  if (!pending.active || millis() - pending.lastMs < 300) return;
  if (pending.sends >= 3) {
    pending.active = false;
    Serial.printf("{\"ev\":\"ack_timeout\",\"node\":\"%c\",\"seq\":%u,\"type\":%u}\n", NODE_ID, pending.p.seq, pending.p.type);
    snprintf(lastSub, sizeof(lastSub), "ACK yok (3 deneme)");
    ackView = AV_FAIL;
    yellowFail();
    return;
  }
  radioSend(pending.p);
  pending.sends++;
  pending.lastMs = millis();
}

void sendAck(const Packet &in) {
  Packet a = {};
  a.magic = PKT_MAGIC; a.ver = PKT_VER; a.src = NODE_ID; a.dst = in.src;
  a.seq = in.seq; a.type = in.type; a.flags = F_ACK;
  a.uptime_s = millis() / 1000;
  radioSend(a);
}

void handlePacket(const Packet &p, int rssi) {
  if (!packetValid(p) || p.src == NODE_ID) return;
  lastRssi = rssi;
  if (p.flags & F_ACK) {
    if (p.dst == NODE_ID && pending.active && p.seq == pending.p.seq) {
      pending.active = false;
      printMark("tx", pending.p, rssi, true);
      snprintf(lastSub, sizeof(lastSub), "ACK alindi (%c)", p.src);
      ackView = AV_OK;
      yellowOff();
      greenAcked();
    }
    return;
  }
  sendAck(p);                        // tekrar gelse bile ACK dön (gönderen denemeyi bıraksın)
  if (alreadySeen(p.src, p.seq)) return;
  rxCount++;
  printMark("rx", p, rssi, false);
  bigType = p.type;
  alertUntil = millis() + 3000;
  snprintf(lastLine, sizeof(lastLine), "< %s #%u", typeName(p.type), p.seq);
  snprintf(lastSub, sizeof(lastSub), "%c'den, %d dBm", p.src, rssi);
  ackView = AV_NONE;
  greenReceived();
}

void serviceRx() {
  while (rxTail != rxHead) {
    RawRx r;
    portENTER_CRITICAL(&rxMux);
    r = rxq[rxTail];
    rxTail = (rxTail + 1) % 8;
    portEXIT_CRITICAL(&rxMux);
    Packet p;
    memcpy(&p, r.buf, sizeof(Packet));
    handlePacket(p, r.rssi);
  }
}

// ---------- Butonlar (50 ms debounce, basılınca LOW) ----------
struct Btn { uint8_t pin; uint8_t type; bool stable; bool last; uint32_t changed; };
Btn btns[] = {
  {PIN_BTN_ANIMAL, T_WHALE, true, true, 0},
  {PIN_BTN_ICE, T_ICEBERG, true, true, 0},
  {PIN_BTN_WEATHER, T_WEATHER, true, true, 0},
  {PIN_BTN_SOS, T_SOS, true, true, 0},
};
void serviceButtons() {
  for (auto &b : btns) {
    bool r = digitalRead(b.pin);
    if (r != b.last) { b.last = r; b.changed = millis(); }
    if (millis() - b.changed > 50 && r != b.stable) {
      b.stable = r;
      if (!r) sendMark(b.type);
    }
  }
}

// ---------- Bilgisayardan komutlar ----------
// {"cmd":"send","type":5}               → buton basılmış gibi işaret gönder
// {"cmd":"pos","lat":-64.6,"lon":-62.6} → konumu simülasyondan al (SIM)
// {"cmd":"status"}                      → durumu hemen yaz
bool jsonNumber(const char *line, const char *key, double &out) {
  const char *k = strstr(line, key);
  if (!k) return false;
  k = strchr(k + strlen(key), ':');
  if (!k) return false;
  char *end = nullptr;
  out = strtod(k + 1, &end);
  return end && end != k + 1;
}
void handleCommand(const char *line) {
  if (!strstr(line, "\"cmd\"")) return;
  if (strstr(line, "\"send\"")) {
    double t;
    if (jsonNumber(line, "\"type\"", t) && t >= 1 && t <= 8) sendMark((uint8_t)t);
    else Serial.println("# Gecersiz tip");
  } else if (strstr(line, "\"pos\"")) {
    double la, lo;
    if (jsonNumber(line, "\"lat\"", la) && jsonNumber(line, "\"lon\"", lo) &&
        la >= -90 && la <= 90 && lo >= -180 && lo <= 180) {
      curLat = la;
      curLon = lo;
      simPos = true;
      lastSimPosMs = millis();
    }
  } else if (strstr(line, "\"status\"")) {
    printStatus();
  }
}
char cmdBuf[160];
uint8_t cmdLen = 0;
void serviceSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdLen) { cmdBuf[cmdLen] = 0; handleCommand(cmdBuf); cmdLen = 0; }
    } else if (cmdLen < sizeof(cmdBuf) - 1) {
      cmdBuf[cmdLen++] = c;
    } else {
      cmdLen = 0;  // çok uzun satır: at
    }
  }
}

// ===================================================
void setup() {
  Serial.begin(115200);
  uint32_t t0 = millis();
  while (!Serial && millis() - t0 < 1500) { }  // yerel USB (CDC) için kısa bekleme; en fazla 1,5 sn
  Serial.printf("# PolarPulse dugum %c (%s) basliyor, core %d\n", NODE_ID, SHIP_SHORT, ESP_ARDUINO_VERSION_MAJOR);

  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  for (auto &b : btns) pinMode(b.pin, INPUT_PULLUP);
  memset(seen, 0xFF, sizeof(seen));
  nextSeq = (uint16_t)(esp_random() & 0x7FFF);  // yeniden başlatmada seq çakışmasın

#if USE_OLED
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.beginTransmission(0x3C);
  if (Wire.endTransmission() == 0 && oled.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    oledOk = true;
  } else {
    Serial.println("# OLED bulunamadi, ekransiz devam");
  }
#endif

  setupRadio();
  drawOled();
}

uint32_t lastStatus = 0, lastDraw = 0;
void loop() {
  serviceRx();
  serviceButtons();
  serviceSerial();
  serviceRetries();
  servicePosition();
  serviceLeds();
  if (millis() - lastStatus > 2000) { lastStatus = millis(); printStatus(); }
  if (millis() - lastDraw > 120) { lastDraw = millis(); drawOled(); }
}
