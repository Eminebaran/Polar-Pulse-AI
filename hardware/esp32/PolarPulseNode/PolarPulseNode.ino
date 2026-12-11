/*
 * PolarPulse — gemiden gemiye ihbar düğümü (ESP32 + ESP-NOW)
 * ------------------------------------------------------------
 * Küçük ölçekli donanım kanıtı: iki ESP32 kartı birer "gemi" gibi davranır.
 * Butona basınca konumlu bir işaret (balina, aysberg, hava, SOS) radyo ile
 * diğer karta gider; alıcı ACK döner. LED'ler durumu gösterir:
 *   SARI  (GPIO4)  = "gönderdim": ACK beklerken sürekli yanar; ulaşmazsa hızlı yanıp söner
 *   YEŞİL (GPIO26) = "karşı taraf aldı": ACK gelince 2 sn yanar; bu kart işaret alınca 3 kez yanıp söner
 *   Dahili LED (GPIO2) = kalp atışı (sistem çalışıyor)
 * OLED'de gösterir ve bilgisayara satır başına bir JSON yazar (simülasyon Web Serial ile okur).
 *
 * NOT: ESP-NOW menzili birkaç yüz metredir. Tasarımdaki VHF/AIS menzili (~30 km)
 * değildir; bu kurulum yalnızca mesaj formatını ve iletim mantığını kanıtlar.
 *
 * İki kartta AYNI kod çalışır; sadece NODE_ID değişir.
 * Kart: "ESP32 Dev Module". ESP32 Arduino core 2.x ve 3.x ile derlenecek şekilde yazıldı.
 * Kütüphaneler: TinyGPSPlus (Mikal Hart), Adafruit SSD1306, Adafruit GFX.
 */

// ===================== AYARLAR =====================
#define NODE_ID 'A'            // 'A' = Ice Petrel, 'B' = Horseshoe Seferi
#define USE_OLED 1             // OLED kütüphanesi yoksa 0 yapın
#define USE_GPS 1              // GPS modülü yoksa 0 yapın (demo konum kullanılır)
#define USE_BUZZER 0           // buzzer yok; takarsanız 1 yapın (aktif buzzer, GPIO27)

#define DEMO_LAT 39.9208       // GPS fix yoksa kullanılacak sabit demo konum (Ankara)
#define DEMO_LON 32.8541

#define ESPNOW_CHANNEL 1
#define PIN_GPS_RX 16          // ESP32 RX2  <- GPS TX
#define PIN_GPS_TX 17          // ESP32 TX2  -> GPS RX
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_BTN_ANIMAL 32      // BALINA / HAYVAN
#define PIN_BTN_ICE 33         // AYSBERG / BUZ
#define PIN_BTN_WEATHER 25     // HAVA DEĞİŞİMİ
#define PIN_BTN_SOS 13         // SOS / KAZA
#define PIN_BUZZER 27          // yalnızca USE_BUZZER 1 ise kullanılır
#define PIN_LED_HEART 2        // dahili LED: kalp atışı
#define PIN_LED_YELLOW 4       // SARI  "gönderdim"       (GPIO4 → 220 Ω → LED → GND)
#define PIN_LED_GREEN 26       // YEŞİL "karşı taraf aldı" (GPIO26 → 220 Ω → LED → GND)

// ===================================================
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <Wire.h>
#if USE_GPS
#include <TinyGPS++.h>
#endif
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
// Düşük bant genişliği (uydu/VHF) hikâyesiyle uyumlu: işaret = birkaç düzine bayt.
#define PKT_MAGIC 0x50
#define PKT_VER 1
#define F_GPSFIX 0x01
#define F_ACK 0x02
#define F_DEMO 0x04

struct __attribute__((packed)) Packet {
  uint8_t magic;
  uint8_t ver;
  char src;          // gönderen düğüm ('A' / 'B')
  char dst;          // '*' = herkese; ACK paketlerinde asıl gönderen
  uint16_t seq;      // gönderenin sıra numarası
  uint8_t type;      // MarkType
  uint8_t flags;     // bit0 gpsFix, bit1 ACK, bit2 demo/sabit konum
  uint8_t hops;      // kaç kez aktarıldı (şimdilik 0)
  int32_t lat_e7;    // enlem × 1e7
  int32_t lon_e7;    // boylam × 1e7
  uint32_t gps_time; // GPS unix zamanı (yoksa 0)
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

// ---------- GPS ----------
#if USE_GPS
TinyGPSPlus gps;
HardwareSerial gpsSerial(2);
#endif
bool hasFix = false, hasLast = false;
double curLat = DEMO_LAT, curLon = DEMO_LON;
uint8_t sats = 0;
uint32_t gpsUnix = 0;

// Gün sayısından unix zamanı (Howard Hinnant algoritması)
uint32_t toUnix(int y, int m, int d, int hh, int mm, int ss) {
  y -= m <= 2;
  int era = (y >= 0 ? y : y - 399) / 400;
  unsigned yoe = (unsigned)(y - era * 400);
  unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  long days = era * 146097L + (long)doe - 719468L;
  return (uint32_t)(days * 86400L + hh * 3600L + mm * 60L + ss);
}

void pollGps() {
#if USE_GPS
  // Bloklamadan, gelen baytları besle
  int n = 0;
  while (gpsSerial.available() && n++ < 256) gps.encode(gpsSerial.read());
  sats = gps.satellites.isValid() ? gps.satellites.value() : 0;
  hasFix = gps.location.isValid() && gps.location.age() < 5000;
  if (hasFix) { curLat = gps.location.lat(); curLon = gps.location.lng(); hasLast = true; }
  if (gps.date.isValid() && gps.time.isValid() && gps.date.year() > 2020) {
    gpsUnix = toUnix(gps.date.year(), gps.date.month(), gps.date.day(), gps.time.hour(), gps.time.minute(), gps.time.second());
  }
#endif
}
// Fix yoksa son bilinen konum, o da yoksa demo konum
bool usingDemo() { return !hasFix && !hasLast; }

// ---------- OLED ----------
#if USE_OLED
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#endif
bool oledOk = false;
char lastLine[24] = "Hazir";
char lastSub[24] = "";
uint8_t bigType = 0;
uint32_t bigUntil = 0;
enum AckView : uint8_t { AV_NONE, AV_WAIT, AV_OK, AV_FAIL };
AckView ackView = AV_NONE;

void drawOled() {
#if USE_OLED
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  oled.printf("%c %s %usat", NODE_ID, hasFix ? "FIX" : (usingDemo() ? "DEMO" : "NOFIX"), sats);
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);
  if (millis() < bigUntil) {
    oled.setTextSize(2);
    oled.setCursor(0, 16);
    oled.print(typeName(bigType));
    oled.setTextSize(1);
    oled.setCursor(0, 38);
    oled.print(lastSub);
  } else {
    oled.setCursor(0, 16);
    oled.print(lastLine);
    if (ackView == AV_OK) {            // "ALINDI ✓" (yazı tipinde ✓ yok, çizgiyle çizilir)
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
#endif
}

// ---------- LED'ler ve (isteğe bağlı) buzzer: millis() tabanlı durum makinesi, delay() yok ----------
enum YellowMode : uint8_t { Y_OFF, Y_SOLID, Y_FAIL };
enum GreenMode : uint8_t { G_OFF, G_SOLID, G_BLINK };
YellowMode yMode = Y_OFF;
GreenMode gMode = G_OFF;
uint32_t yUntil = 0, gUntil = 0, gNext = 0;
uint8_t gToggles = 0;  // G_BLINK: kalan aç/kapa geçişi
bool gOn = false;

void yellowSending() { yMode = Y_SOLID; }
void yellowFail() { yMode = Y_FAIL; yUntil = millis() + 2000; }
void yellowOff() { yMode = Y_OFF; }
void greenAcked() { gMode = G_SOLID; gUntil = millis() + 2000; }
void greenReceived() { gMode = G_BLINK; gToggles = 6; gOn = false; gNext = millis(); }  // 3 kez yanıp sön

#if USE_BUZZER
uint8_t beepsLeft = 0;
bool beepOn = false;
uint32_t beepNext = 0;
void startBeeps(uint8_t n) { beepsLeft = n; beepOn = false; beepNext = millis(); }
void serviceBuzzer() {
  if ((!beepsLeft && !beepOn) || millis() < beepNext) return;
  beepOn = !beepOn;
  digitalWrite(PIN_BUZZER, beepOn ? HIGH : LOW);
  if (!beepOn) beepsLeft--;
  beepNext = millis() + 120;
}
#else
void startBeeps(uint8_t) {}
void serviceBuzzer() {}
#endif

void serviceLeds() {
  uint32_t now = millis();
  // SARI
  bool y = false;
  if (yMode == Y_SOLID) y = true;
  else if (yMode == Y_FAIL) {
    if (now >= yUntil) yMode = Y_OFF;
    else y = (now / 100) % 2;          // 2 sn boyunca hızlı yanıp sönme
  }
  digitalWrite(PIN_LED_YELLOW, y ? HIGH : LOW);
  // YEŞİL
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
  // Kalp atışı: her saniye 60 ms
  digitalWrite(PIN_LED_HEART, (now % 1000) < 60 ? HIGH : LOW);
  serviceBuzzer();
}

// ---------- Seri JSON ----------
void printMark(const char *dir, const Packet &p, int rssi, bool ack) {
  Serial.printf("{\"ev\":\"mark\",\"dir\":\"%s\",\"node\":\"%c\",\"src\":\"%c\",\"seq\":%u,\"type\":%u,"
                "\"lat\":%.6f,\"lon\":%.6f,\"fix\":%s,\"demo\":%s,\"rssi\":%d,\"gps_t\":%lu,\"ms\":%lu%s}\n",
                dir, NODE_ID, p.src, p.seq, p.type, p.lat_e7 / 1e7, p.lon_e7 / 1e7,
                (p.flags & F_GPSFIX) ? "true" : "false", (p.flags & F_DEMO) ? "true" : "false",
                rssi, (unsigned long)p.gps_time, (unsigned long)millis(), ack ? ",\"ack\":true" : "");
}
void printStatus() {
  Serial.printf("{\"ev\":\"status\",\"node\":\"%c\",\"fix\":%s,\"demo\":%s,\"sats\":%u,\"lat\":%.6f,\"lon\":%.6f,"
                "\"tx\":%lu,\"rx\":%lu,\"rssi\":%d,\"espnow\":%s}\n",
                NODE_ID, hasFix ? "true" : "false", usingDemo() ? "true" : "false", sats, curLat, curLon,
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
// Core 3.x (ESP-IDF 5): alım bilgisi RSSI'yi de içerir
void onEspNowRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  int rssi = (info && info->rx_ctrl) ? info->rx_ctrl->rssi : 0;
  enqueueRx(data, len, rssi);
}
#else
// Core 2.x: RSSI yok → karışık (promiscuous) mod ile son yönetim çerçevesinin RSSI'si yakalanır
void onEspNowRecv(const uint8_t *mac, const uint8_t *data, int len) {
  enqueueRx(data, len, promiscRssi);
}
void onPromisc(void *buf, wifi_promiscuous_pkt_type_t type) {
  if (type != WIFI_PKT_MGMT) return;
  const wifi_promiscuous_pkt_t *pkt = (const wifi_promiscuous_pkt_t *)buf;
  promiscRssi = pkt->rx_ctrl.rssi;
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
  p.flags = (hasFix ? F_GPSFIX : 0) | (usingDemo() ? F_DEMO : 0);
  p.hops = 0;
  p.lat_e7 = (int32_t)lround(curLat * 1e7);
  p.lon_e7 = (int32_t)lround(curLon * 1e7);
  p.gps_time = gpsUnix;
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
  if (!pending.active) return;
  if (millis() - pending.lastMs < 300) return;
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
  sendAck(p);                       // tekrar gelse bile ACK dön (gönderen denemeyi bıraksın)
  if (alreadySeen(p.src, p.seq)) return;
  rxCount++;
  printMark("rx", p, rssi, false);
  bigType = p.type;
  bigUntil = millis() + 4000;
  snprintf(lastLine, sizeof(lastLine), "< %s #%u", typeName(p.type), p.seq);
  snprintf(lastSub, sizeof(lastSub), "%c'den, %d dBm", p.src, rssi);
  ackView = AV_NONE;
  greenReceived();
  startBeeps(2);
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

// ---------- Butonlar (50 ms debounce) ----------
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
      if (!r) sendMark(b.type);   // basıldı (INPUT_PULLUP → LOW)
    }
  }
}

// ---------- Bilgisayardan komut: {"cmd":"send","type":5} ----------
char cmdBuf[160];
uint8_t cmdLen = 0;
void handleCommand(const char *line) {
  if (!strstr(line, "\"cmd\"")) return;
  if (strstr(line, "\"send\"")) {
    const char *t = strstr(line, "\"type\"");
    if (!t) return;
    t = strchr(t, ':');
    if (!t) return;
    int type = atoi(t + 1);
    if (type >= 1 && type <= 8) sendMark((uint8_t)type);
    else Serial.println("# Gecersiz tip");
  } else if (strstr(line, "\"status\"")) {
    printStatus();
  }
}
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
  delay(200);
  Serial.printf("# PolarPulse dugum %c basliyor (core %d)\n", NODE_ID, ESP_ARDUINO_VERSION_MAJOR);

  pinMode(PIN_LED_HEART, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
#if USE_BUZZER
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
#endif
  for (auto &b : btns) pinMode(b.pin, INPUT_PULLUP);
  memset(seen, 0xFF, sizeof(seen));
  nextSeq = (uint16_t)(esp_random() & 0x7FFF);  // yeniden başlatmada seq çakışmasın

#if USE_GPS
  gpsSerial.begin(9600, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
#endif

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
  pollGps();
  serviceRx();
  serviceButtons();
  serviceSerial();
  serviceRetries();
  serviceLeds();
  if (millis() - lastStatus > 2000) { lastStatus = millis(); printStatus(); }
  if (millis() - lastDraw > 200) { lastDraw = millis(); drawOled(); }
}
