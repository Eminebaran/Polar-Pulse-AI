/*
 * PolarPulse AI - Gemi Ihbar + Meteoroloji Dugumu (ESP32-S3)  v2
 * -------------------------------------------------------------
 * Iki karta da AYNI kod yuklenir. Tek fark asagidaki NODE_ID satiri:
 *   Kart A (Ice Petrel, powerbank ile)        -> #define NODE_ID 'A'
 *   Kart B (Horseshoe Seferi, laptopa bagli)  -> #define NODE_ID 'B'
 *
 * Arduino IDE ayarlari:
 *   Kart: "ESP32S3 Dev Module" (esp32 by Espressif, surum 3.x)
 *   USB CDC On Boot: COM/UART portu -> Disabled, USB portu -> Enabled
 *   Kutuphaneler (Library Manager, hepsi "by Adafruit", ek paket sorarsa "Install all"):
 *     Adafruit SSD1306, Adafruit GFX Library, Adafruit BMP280 Library,
 *     DHT sensor library, Adafruit Unified Sensor
 *
 * Baglantilar (iki kartta ayni):
 *   Buton HAYVAN  -> GPIO6   (capraz bacak GND'ye)
 *   Buton AYSBERG -> GPIO7
 *   Buton HAVA    -> GPIO15
 *   Buton SOS     -> GPIO16
 *   Kirmizi LED "GONDERDIM"        -> GPIO4 -> 220 ohm -> LED -> GND
 *   Yesil LED   "KARSI TARAF ALDI" -> GPIO5 -> 220 ohm -> LED -> GND
 *   I2C hatti (OLED ve BMP280 AYNI iki kabloyu paylasir):
 *     SDA -> GPIO8, SCL -> GPIO9, VCC -> 3V3, GND -> GND
 *     OLED adresi 0x3C, BMP280 adresi 0x76/0x77 (cakisma yok)
 *   DHT22: VCC -> 3V3, GND -> GND, DATA -> GPIO10
 *          (3 bacakli modulse direnc hazir; 4 bacakli ciplak sensorse DATA ile 3V3 arasina 10k)
 *   MH-RD yagmur modulu: VCC -> 3V3, GND -> GND, AO -> GPIO1 (DO bos kalabilir)
 *          GPIO1 ADC1 pinidir; ADC2 pinleri ESP-NOW acikken okunamaz.
 *
 * Sensorler kendiliginden algilanir: takili olmayan BMP280/DHT22 atlanir.
 * Yagmur sensoru takili degilse USE_RAIN 0 yapin (bos analog pin rastgele deger okur).
 *
 * Esik asilinca dugum KENDILIGINDEN "HAVA" isareti gonderir (kiyi diregi mantigi).
 * Esikler demo icin olceklenmistir; gercek direk esigi ornegin 3 saatte 4 hPa dusustur.
 */

#define NODE_ID 'A'   // <<< IKINCI KARTA YUKLERKEN 'B' YAP
#define USE_OLED 1    // OLED kutuphanesi yoksa 0
#define USE_RAIN 1    // Bu kartta yagmur sensoru yoksa 0
#define AUTO_ALERT 1  // Esik asiminda otomatik HAVA isareti gondersin mi

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <Wire.h>
#include <math.h>
#include <Adafruit_BMP280.h>
#include <DHT.h>
#if USE_OLED
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#endif

// ---------------- Pinler ----------------
const uint8_t BTN_PINS[4]  = {6, 7, 15, 16};
const uint8_t BTN_TYPES[4] = {1, 5, 7, 8};   // BALINA, AYSBERG, HAVA, SOS
const uint8_t LED_TX = 4;
const uint8_t LED_ACK = 5;
const uint8_t I2C_SDA = 8;
const uint8_t I2C_SCL = 9;
const uint8_t OLED_ADDR = 0x3C;
const uint8_t DHT_PIN = 10;
const uint8_t RAIN_PIN = 1;

// ---------------- Ayarlar ----------------
const uint8_t  ESPNOW_CHANNEL = 1;
const uint8_t  MAX_TRIES      = 3;
const uint32_t RETRY_MS       = 300;
const uint32_t DEBOUNCE_MS    = 50;
const uint32_t STATUS_MS      = 2000;
const uint32_t SENSOR_MS      = 2000;    // DHT22 en hizli 2 sn'de bir okunabilir
const uint32_t ENV_TX_MS      = 3000;    // meteoroloji ozeti yayini
const uint32_t WARMUP_MS      = 20000;   // ilk 20 sn taban cizgisi olusur, alarm yok
const uint32_t ALERT_COOLDOWN = 30000;   // otomatik uyarilar arasi en az 30 sn

// Demo esikleri (taban cizgisine gore sapma)
const float TH_PRESS_HPA = 0.8f;   // basinc sapmasi (hPa)
const float TH_TEMP_C    = 2.0f;   // sicaklik sapmasi (C)
const float TH_HUM_PCT   = 8.0f;   // nem sapmasi (%RH)
const int   RAIN_WET_RAW = 2800;   // 0-4095; MH-RD kuruyken ~4095, islandikca duser
const float BASE_ALPHA   = 0.03f;  // taban cizgisi yavas takip eder (~1 dk)

// Sabit demo konumlari
#if NODE_ID == 'A'
const char* SHIP_NAME = "Ice Petrel";
float myLat = -64.55f, myLon = -62.40f;   // Gerlache Bogazi civari
#else
const char* SHIP_NAME = "Horseshoe Seferi";
float myLat = -67.82f, myLon = -67.20f;   // Horseshoe Adasi civari
#endif
bool posFromSim = false;

// ---------------- Paketler ----------------
const uint8_t MAGIC     = 0x50;   // isaret paketi
const uint8_t MAGIC_ENV = 0x51;   // meteoroloji ozeti
const uint8_t VER       = 1;
const uint8_t FLAG_POS_SIM = 0x01;
const uint8_t FLAG_ACK     = 0x02;
const uint8_t FLAG_AUTO    = 0x04;   // esik asimiyla otomatik uretildi

typedef struct __attribute__((packed)) {
  uint8_t  magic;
  uint8_t  ver;
  char     src;
  char     dst;
  uint16_t seq;
  uint8_t  type;
  uint8_t  flags;
  uint8_t  hops;
  int32_t  lat_e7;
  int32_t  lon_e7;
  uint32_t uptime_s;
  uint16_t crc;
} Packet;               // 23 byte

// Sensor bit maskeleri
const uint8_t S_DHT = 0x01, S_BMP = 0x02, S_RAIN = 0x04;
// Anomali bit maskeleri
const uint8_t A_PRESS = 0x01, A_TEMP = 0x02, A_HUM = 0x04, A_RAIN = 0x08;

typedef struct __attribute__((packed)) {
  uint8_t  magic;       // MAGIC_ENV
  uint8_t  ver;
  char     src;
  uint16_t seq;
  int16_t  t_dht_x10;   // C x10
  uint16_t rh_x10;      // %RH x10
  int16_t  t_bmp_x10;   // C x10
  uint16_t p_x10;       // hPa x10
  uint16_t rain_raw;    // 0-4095
  uint8_t  sensors;     // hangi sensorler calisiyor
  uint8_t  anomaly;     // hangi esikler asildi
  uint16_t crc;
} EnvPacket;            // 19 byte (dusuk bant genisligi ozeti)

const char* TYPE_NAMES[9] = {"?", "BALINA", "ORKA", "FOK", "PENGUEN",
                             "AYSBERG", "DENIZ_BUZU", "HAVA", "SOS"};
const uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

// ---------------- Durum ----------------
struct RxItem { uint8_t buf[32]; uint8_t len; int8_t rssi; };
QueueHandle_t rxQueue;

uint16_t txSeq = 0, envSeq = 0;
bool     pending = false;
Packet   pendingPkt;
uint8_t  tries = 0;
uint32_t lastTryMs = 0;

uint32_t txCount = 0, rxCount = 0, ackCount = 0, failCount = 0;
int      lastRssi = 0;

struct SeenEntry { char src; uint16_t seq; };
SeenEntry seen[16];
uint8_t seenIdx = 0;

uint32_t greenOnUntil = 0, greenBlinkUntil = 0, redBlinkUntil = 0;

bool     btnStable[4]   = {true, true, true, true};
bool     btnLastRead[4] = {true, true, true, true};
uint32_t btnChangedMs[4] = {0, 0, 0, 0};

// Sensorler
Adafruit_BMP280 bmp(&Wire);
DHT dht(DHT_PIN, DHT22);
bool  bmpOk = false;
bool  dhtOk = false;
uint8_t dhtFails = 0;
float tDht = NAN, rh = NAN, tBmp = NAN, pHpa = NAN;
int   rainRaw = -1;
float baseP = NAN, baseT = NAN, baseH = NAN;
uint8_t anomaly = 0, prevAnomaly = 0;
uint32_t lastSensorMs = 0, lastEnvTxMs = 0, lastAutoAlertMs = 0;

// Diger karttan radyo ile gelen son meteoroloji ozeti (OLED'de gostermek icin)
float   remT = NAN, remH = NAN, remP = NAN;
int     remRain = -1;
uint8_t remSensors = 0, remAnom = 0;
char    remSrc = 0;
uint32_t remMs = 0;

// OLED
#if USE_OLED
Adafruit_SSD1306 display(128, 64, &Wire, -1);
#endif
bool     oledOk = false;
bool     oledDirty = true;
uint32_t lastOledMs = 0;
uint32_t flashUntil = 0;
bool     inverted = false;
char     lineEvent[22] = "Hazir";
char     lineState[22] = "";

uint32_t lastStatusMs = 0;
String   serialBuf;

// ---------------- Yardimcilar ----------------
uint16_t crc16(const uint8_t* data, size_t len) {
  uint16_t crc = 0xFFFF;   // CRC-16/CCITT-FALSE
  for (size_t i = 0; i < len; i++) {
    crc ^= (uint16_t)data[i] << 8;
    for (int b = 0; b < 8; b++) crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : (crc << 1);
  }
  return crc;
}

// Not: .ino dosyalarinda sablon (template) ve varsayilan arguman kullanilmadi;
// Arduino'nun otomatik prototip uretimi bunlarda hata verebiliyor.
void sealMark(Packet& p)        { p.crc = crc16((const uint8_t*)&p, sizeof(Packet) - 2); }
bool validMark(const Packet& p) { return p.crc == crc16((const uint8_t*)&p, sizeof(Packet) - 2); }
void sealEnv(EnvPacket& e)        { e.crc = crc16((const uint8_t*)&e, sizeof(EnvPacket) - 2); }
bool validEnv(const EnvPacket& e) { return e.crc == crc16((const uint8_t*)&e, sizeof(EnvPacket) - 2); }

const char* typeName(uint8_t t) { return (t >= 1 && t <= 8) ? TYPE_NAMES[t] : TYPE_NAMES[0]; }

bool alreadySeen(char src, uint16_t seq) {
  for (auto& e : seen) if (e.src == src && e.seq == seq) return true;
  seen[seenIdx] = {src, seq};
  seenIdx = (seenIdx + 1) % 16;
  return false;
}

void radioSend(const void* data, size_t len) {
  esp_err_t r = esp_now_send(BCAST, (const uint8_t*)data, len);
  if (r != ESP_OK) { Serial.print("# esp_now_send hata: "); Serial.println((int)r); }
}

// JSON icin: gecersiz sayi yerine null yaz
void jsonNum(char* out, size_t n, float v, int dec) {
  if (isnan(v)) snprintf(out, n, "null");
  else snprintf(out, n, "%.*f", dec, v);
}

void anomalyText(uint8_t a, char* out, size_t n) {
  out[0] = 0;
  if (a & A_PRESS) strncat(out, "BASINC ", n - strlen(out) - 1);
  if (a & A_TEMP)  strncat(out, "SICAK ",  n - strlen(out) - 1);
  if (a & A_HUM)   strncat(out, "NEM ",    n - strlen(out) - 1);
  if (a & A_RAIN)  strncat(out, "YAGMUR ", n - strlen(out) - 1);
}

// ---------------- ESP-NOW alim (Wi-Fi gorevinde calisir, kisa tut) ----------------
#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
  int8_t rssi = (info && info->rx_ctrl) ? info->rx_ctrl->rssi : 0;
#else
void onRecv(const uint8_t* mac, const uint8_t* data, int len) {
  int8_t rssi = 0;
#endif
  if (len <= 0 || len > 32) return;
  RxItem item;
  memcpy(item.buf, data, len);
  item.len = (uint8_t)len;
  item.rssi = rssi;
  xQueueSend(rxQueue, &item, 0);
}

// ---------------- Seri JSON cikti ----------------
void printMark(const char* dir, const Packet& p, int rssi, bool ack) {
  Serial.printf("{\"ev\":\"mark\",\"dir\":\"%s\",\"node\":\"%c\",\"src\":\"%c\",\"seq\":%u,"
                "\"type\":%u,\"type_name\":\"%s\",\"auto\":%s,\"lat\":%.5f,\"lon\":%.5f,"
                "\"possrc\":\"%s\",\"rssi\":%d,\"ack\":%s,\"ms\":%lu}\n",
                dir, NODE_ID, p.src, p.seq, p.type, typeName(p.type),
                (p.flags & FLAG_AUTO) ? "true" : "false",
                p.lat_e7 / 1e7, p.lon_e7 / 1e7,
                (p.flags & FLAG_POS_SIM) ? "sim" : "fixed",
                rssi, ack ? "true" : "false", (unsigned long)millis());
}

void printEnv(char src, float t1, float h, float t2, float p, int rain,
              uint8_t sensors, uint8_t anom, int rssi, int bytes) {
  char sT1[12], sH[12], sT2[12], sP[12], sR[12], sA[40];
  jsonNum(sT1, sizeof(sT1), t1, 1);
  jsonNum(sH,  sizeof(sH),  h,  1);
  jsonNum(sT2, sizeof(sT2), t2, 1);
  jsonNum(sP,  sizeof(sP),  p,  1);
  if (sensors & S_RAIN) snprintf(sR, sizeof(sR), "%d", rain); else snprintf(sR, sizeof(sR), "null");
  anomalyText(anom, sA, sizeof(sA));
  Serial.printf("{\"ev\":\"env\",\"node\":\"%c\",\"src\":\"%c\",\"t_dht\":%s,\"rh\":%s,"
                "\"t_bmp\":%s,\"p_hpa\":%s,\"rain_raw\":%s,\"wet\":%s,"
                "\"sensors\":{\"dht\":%s,\"bmp\":%s,\"rain\":%s},"
                "\"anomaly\":%u,\"anomaly_text\":\"%s\",\"rssi\":%d,\"bytes\":%d,\"ms\":%lu}\n",
                NODE_ID, src, sT1, sH, sT2, sP, sR,
                (anom & A_RAIN) ? "true" : "false",
                (sensors & S_DHT) ? "true" : "false",
                (sensors & S_BMP) ? "true" : "false",
                (sensors & S_RAIN) ? "true" : "false",
                anom, sA, rssi, bytes, (unsigned long)millis());
}

void printStatus() {
  Serial.printf("{\"ev\":\"status\",\"node\":\"%c\",\"ship\":\"%s\",\"possrc\":\"%s\","
                "\"lat\":%.5f,\"lon\":%.5f,\"tx\":%lu,\"rx\":%lu,\"ack\":%lu,\"fail\":%lu,"
                "\"rssi\":%d,\"oled\":%s,\"ms\":%lu}\n",
                NODE_ID, SHIP_NAME, posFromSim ? "sim" : "fixed", myLat, myLon,
                (unsigned long)txCount, (unsigned long)rxCount, (unsigned long)ackCount,
                (unsigned long)failCount, lastRssi, oledOk ? "true" : "false",
                (unsigned long)millis());
}

// ---------------- Isaret gonderme ----------------
void sendMark(uint8_t type, bool isAuto) {
  if (pending) { Serial.println("# Onceki isaret hala ACK bekliyor, yeni basis yok sayildi"); return; }
  Packet p = {};
  p.magic = MAGIC; p.ver = VER;
  p.src = NODE_ID; p.dst = '*';
  p.seq = ++txSeq;
  p.type = type;
  p.flags = (posFromSim ? FLAG_POS_SIM : 0) | (isAuto ? FLAG_AUTO : 0);
  p.lat_e7 = (int32_t)(myLat * 1e7);
  p.lon_e7 = (int32_t)(myLon * 1e7);
  p.uptime_s = millis() / 1000;
  sealMark(p);

  pendingPkt = p; pending = true; tries = 1; lastTryMs = millis();
  radioSend(&p, sizeof(p));
  txCount++;
  printMark("tx", p, 0, false);
  snprintf(lineEvent, sizeof(lineEvent), "%s%s", isAuto ? "OTO " : "> ", typeName(type));
  snprintf(lineState, sizeof(lineState), "Gonderiliyor...");
  oledDirty = true;
}

void handleRetries() {
  if (!pending || millis() - lastTryMs < RETRY_MS) return;
  if (tries < MAX_TRIES) {
    tries++; lastTryMs = millis();
    radioSend(&pendingPkt, sizeof(pendingPkt));
    Serial.printf("# Tekrar deneme %u/%u (seq %u)\n", tries, MAX_TRIES, pendingPkt.seq);
  } else {
    pending = false; failCount++;
    redBlinkUntil = millis() + 2000;
    snprintf(lineState, sizeof(lineState), "ULASMADI");
    Serial.printf("{\"ev\":\"fail\",\"node\":\"%c\",\"seq\":%u,\"type\":%u}\n",
                  NODE_ID, pendingPkt.seq, pendingPkt.type);
    oledDirty = true;
  }
}

// ---------------- Sensorler ----------------
void initSensors() {
  // BMP280: 0x76 ya da 0x77. Bazi "BMP280" moduller aslinda BME280'dir (chip ID 0x60).
  const uint8_t addrs[2] = {0x76, 0x77};
  for (uint8_t a : addrs) {
    if (bmp.begin(a) || bmp.begin(a, 0x60)) {
      bmpOk = true;
      Serial.printf("# BMP280 bulundu (0x%02X)\n", a);
      break;
    }
  }
  if (bmpOk) {
    bmp.setSampling(Adafruit_BMP280::MODE_NORMAL, Adafruit_BMP280::SAMPLING_X2,
                    Adafruit_BMP280::SAMPLING_X16, Adafruit_BMP280::FILTER_X4,
                    Adafruit_BMP280::STANDBY_MS_250);
  } else {
    Serial.println("# BMP280 yok");
  }

  dht.begin();
#if USE_RAIN
  analogReadResolution(12);
  pinMode(RAIN_PIN, INPUT);
#endif
}

void updateBaseline(float& base, float v) {
  if (isnan(v)) return;
  if (isnan(base)) base = v;
  else base += BASE_ALPHA * (v - base);
}

void readSensors() {
  // DHT22 (okuma hatasi sistemi kilitlemez; 3 ardisik hata -> yok say)
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) {
    if (dhtFails < 255) dhtFails++;
    if (dhtFails >= 3) { dhtOk = false; tDht = NAN; rh = NAN; }
  } else {
    dhtFails = 0; dhtOk = true; tDht = t; rh = h;
  }

  if (bmpOk) {
    float tb = bmp.readTemperature();
    float pb = bmp.readPressure() / 100.0f;
    if (!isnan(pb) && pb > 300 && pb < 1200) { tBmp = tb; pHpa = pb; }
  }

#if USE_RAIN
  rainRaw = analogRead(RAIN_PIN);
#endif

  // Anomali: taban cizgisinden sapma (demo icin olceklenmis esikler)
  uint8_t a = 0;
  bool warm = millis() > WARMUP_MS;
  float tRef = !isnan(tDht) ? tDht : tBmp;
  if (warm) {
    if (!isnan(pHpa) && !isnan(baseP) && fabsf(pHpa - baseP) >= TH_PRESS_HPA) a |= A_PRESS;
    if (!isnan(tRef) && !isnan(baseT) && fabsf(tRef - baseT) >= TH_TEMP_C)    a |= A_TEMP;
    if (!isnan(rh)   && !isnan(baseH) && fabsf(rh - baseH)   >= TH_HUM_PCT)   a |= A_HUM;
  }
#if USE_RAIN
  if (rainRaw >= 0 && rainRaw < RAIN_WET_RAW) a |= A_RAIN;
#endif

  // Taban cizgisi yalnizca sakin durumda guncellenir (alarm kendini silmesin)
  if (!(a & A_PRESS)) updateBaseline(baseP, pHpa);
  if (!(a & A_TEMP))  updateBaseline(baseT, tRef);
  if (!(a & A_HUM))   updateBaseline(baseH, rh);

  prevAnomaly = anomaly;
  anomaly = a;

  // Yeni bir esik asildiysa: kendiliginden HAVA isareti (kiyi diregi davranisi)
  uint8_t newBits = anomaly & ~prevAnomaly;
  if (newBits) {
    char txt[40]; anomalyText(newBits, txt, sizeof(txt));
    Serial.printf("{\"ev\":\"anomaly\",\"node\":\"%c\",\"bits\":%u,\"text\":\"%s\"}\n",
                  NODE_ID, newBits, txt);
    snprintf(lineState, sizeof(lineState), "ESIK: %s", txt);
    oledDirty = true;
#if AUTO_ALERT
    if (millis() - lastAutoAlertMs > ALERT_COOLDOWN && !pending) {
      lastAutoAlertMs = millis();
      sendMark(7, true);   // 7 = HAVA
    }
#endif
  }

  uint8_t sensors = (dhtOk ? S_DHT : 0) | (bmpOk ? S_BMP : 0);
#if USE_RAIN
  sensors |= S_RAIN;
#endif
  printEnv(NODE_ID, tDht, rh, tBmp, pHpa, rainRaw, sensors, anomaly, 0, (int)sizeof(EnvPacket));
  oledDirty = true;
}

int16_t toX10(float v) { return isnan(v) ? INT16_MIN : (int16_t)lroundf(v * 10.0f); }
float fromX10(int16_t v) { return v == INT16_MIN ? NAN : v / 10.0f; }

void sendEnv() {
  EnvPacket e = {};
  e.magic = MAGIC_ENV; e.ver = VER; e.src = NODE_ID; e.seq = ++envSeq;
  e.t_dht_x10 = toX10(tDht);
  e.rh_x10    = isnan(rh) ? 0xFFFF : (uint16_t)lroundf(rh * 10.0f);
  e.t_bmp_x10 = toX10(tBmp);
  e.p_x10     = isnan(pHpa) ? 0xFFFF : (uint16_t)lroundf(pHpa * 10.0f);
  e.rain_raw  = rainRaw < 0 ? 0xFFFF : (uint16_t)rainRaw;
  e.sensors   = (dhtOk ? S_DHT : 0) | (bmpOk ? S_BMP : 0);
#if USE_RAIN
  e.sensors  |= S_RAIN;
#endif
  e.anomaly   = anomaly;
  sealEnv(e);
  radioSend(&e, sizeof(e));
}

// ---------------- Gelen paketleri isle ----------------
void handleMarkPacket(const Packet& p, int rssi) {
  if (p.magic != MAGIC || p.ver != VER || !validMark(p) || p.src == NODE_ID) return;
  lastRssi = rssi;

  if (p.flags & FLAG_ACK) {
    if (p.dst == NODE_ID && pending && p.seq == pendingPkt.seq) {
      pending = false; ackCount++;
      greenOnUntil = millis() + 2000;
      snprintf(lineState, sizeof(lineState), "ALINDI (%c)", p.src);
      printMark("tx", pendingPkt, rssi, true);
      oledDirty = true;
    }
    return;
  }

  Packet ack = {};
  ack.magic = MAGIC; ack.ver = VER;
  ack.src = NODE_ID; ack.dst = p.src;
  ack.seq = p.seq; ack.type = p.type;
  ack.flags = FLAG_ACK;
  sealMark(ack);
  radioSend(&ack, sizeof(ack));

  if (alreadySeen(p.src, p.seq)) return;

  rxCount++;
  greenBlinkUntil = millis() + 900;
  flashUntil = millis() + 3000;
  snprintf(lineEvent, sizeof(lineEvent), "! %s", typeName(p.type));
  snprintf(lineState, sizeof(lineState), "%s%c  %ddBm", (p.flags & FLAG_AUTO) ? "OTO " : "Kimden: ", p.src, rssi);
  printMark("rx", p, rssi, false);
  oledDirty = true;
}

void handleEnvPacket(const EnvPacket& e, int rssi) {
  if (e.ver != VER || !validEnv(e) || e.src == NODE_ID) return;
  lastRssi = rssi;
  remT = !isnan(fromX10(e.t_dht_x10)) ? fromX10(e.t_dht_x10) : fromX10(e.t_bmp_x10);
  remH = e.rh_x10 == 0xFFFF ? NAN : e.rh_x10 / 10.0f;
  remP = e.p_x10 == 0xFFFF ? NAN : e.p_x10 / 10.0f;
  remRain = e.rain_raw == 0xFFFF ? -1 : e.rain_raw;
  remSensors = e.sensors; remAnom = e.anomaly; remSrc = e.src; remMs = millis();
  oledDirty = true;
  printEnv(e.src, fromX10(e.t_dht_x10),
           e.rh_x10 == 0xFFFF ? NAN : e.rh_x10 / 10.0f,
           fromX10(e.t_bmp_x10),
           e.p_x10 == 0xFFFF ? NAN : e.p_x10 / 10.0f,
           e.rain_raw == 0xFFFF ? -1 : e.rain_raw,
           e.sensors, e.anomaly, rssi, (int)sizeof(EnvPacket));
}

void handleRx() {
  RxItem item;
  while (xQueueReceive(rxQueue, &item, 0) == pdTRUE) {
    if (item.len == sizeof(Packet) && item.buf[0] == MAGIC) {
      Packet p; memcpy(&p, item.buf, sizeof(p));
      handleMarkPacket(p, item.rssi);
    } else if (item.len == sizeof(EnvPacket) && item.buf[0] == MAGIC_ENV) {
      EnvPacket e; memcpy(&e, item.buf, sizeof(e));
      handleEnvPacket(e, item.rssi);
    }
  }
}

// ---------------- Butonlar ----------------
void handleButtons() {
  uint32_t now = millis();
  for (int i = 0; i < 4; i++) {
    bool r = digitalRead(BTN_PINS[i]);
    if (r != btnLastRead[i]) { btnLastRead[i] = r; btnChangedMs[i] = now; }
    if (now - btnChangedMs[i] > DEBOUNCE_MS && r != btnStable[i]) {
      btnStable[i] = r;
      if (r == LOW) sendMark(BTN_TYPES[i], false);
    }
  }
}

// ---------------- Bilgisayardan komut ----------------
bool jsonNumber(const String& s, const char* key, float& out) {
  char k[24];
  snprintf(k, sizeof(k), "\"%s\"", key);
  int i = s.indexOf(k);
  if (i < 0) return false;
  i = s.indexOf(':', i + (int)strlen(k));
  if (i < 0) return false;
  out = s.substring(i + 1).toFloat();
  return true;
}

void handleCommand(const String& line) {
  if (line.indexOf("\"cmd\"") < 0) return;
  if (line.indexOf("\"send\"") >= 0) {
    float t;
    if (jsonNumber(line, "type", t) && t >= 1 && t <= 8) sendMark((uint8_t)t, false);
  } else if (line.indexOf("\"pos\"") >= 0) {
    float la, lo;
    if (jsonNumber(line, "lat", la) && jsonNumber(line, "lon", lo)) {
      myLat = la; myLon = lo;
      if (!posFromSim) oledDirty = true;
      posFromSim = true;
    }
  } else if (line.indexOf("\"status\"") >= 0) {
    printStatus();
  } else if (line.indexOf("\"rebase\"") >= 0) {
    baseP = pHpa; baseT = !isnan(tDht) ? tDht : tBmp; baseH = rh;   // taban cizgisini sifirla
    Serial.println("# Taban cizgisi sifirlandi");
  }
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialBuf.length()) handleCommand(serialBuf);
      serialBuf = "";
    } else if (serialBuf.length() < 200) {
      serialBuf += c;
    }
  }
}

// ---------------- LED'ler ----------------
void updateLeds() {
  uint32_t now = millis();
  bool red = pending || (now < redBlinkUntil && (now / 100) % 2 == 0);
  bool green = (now < greenOnUntil) || (now < greenBlinkUntil && (now / 150) % 2 == 0);
  digitalWrite(LED_TX, red ? HIGH : LOW);
  digitalWrite(LED_ACK, green ? HIGH : LOW);
}

// ---------------- OLED ----------------
void updateOled() {
#if USE_OLED
  if (!oledOk) return;
  uint32_t now = millis();

  bool wantInvert = now < flashUntil && (now / 300) % 2 == 0;
  if (wantInvert != inverted) { inverted = wantInvert; display.invertDisplay(inverted); }

  if (!oledDirty || now - lastOledMs < 150) return;
  oledDirty = false; lastOledMs = now;

  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.printf("%c %s", NODE_ID, SHIP_NAME);
  display.setCursor(104, 0);
  bool remFresh = remSrc && (now - remMs < 10000);
  display.print((anomaly || (remFresh && remAnom)) ? "ALR" : (posFromSim ? "SIM" : "SBT"));
  display.drawLine(0, 9, 127, 9, SSD1306_WHITE);

  display.setTextSize(strlen(lineEvent) <= 10 ? 2 : 1);
  display.setCursor(0, 12);
  display.print(lineEvent);

  display.setTextSize(1);
  display.setCursor(0, 30);
  display.print(lineState);

  // Meteoroloji satiri: bu kartta sensor varsa kendi degerleri,
  // yoksa diger karttan radyo ile gelen degerler ("A:" on ekiyle)
  bool localHas = dhtOk || bmpOk;
  bool useRem = !localHas && remFresh;
  float tShow = useRem ? remT : (!isnan(tDht) ? tDht : tBmp);
  float hShow = useRem ? remH : rh;
  float pShow = useRem ? remP : pHpa;
  display.setCursor(0, 41);
  if (useRem) display.printf("%c:", remSrc);
  if (!isnan(tShow)) display.printf("%.1fC ", tShow); else display.print("--C ");
  if (!isnan(hShow)) display.printf("%%%.0f ", hShow); else display.print("%-- ");
  if (!isnan(pShow)) display.printf("%.0fhPa", pShow); else display.print("--hPa");

  display.drawLine(0, 52, 127, 52, SSD1306_WHITE);
  display.setCursor(0, 55);
  const char* rainTxt = "";
#if USE_RAIN
  rainTxt = (anomaly & A_RAIN) ? "ISLAK" : "kuru";
#else
  if (remFresh && (remSensors & S_RAIN)) rainTxt = (remAnom & A_RAIN) ? "ISLAK" : "kuru";
#endif
  display.printf("TX%lu RX%lu %s", (unsigned long)txCount, (unsigned long)rxCount, rainTxt);
  display.display();
#endif
}

// ---------------- Kurulum ----------------
void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.printf("# PolarPulse dugum %c (%s) v2 basliyor\n", NODE_ID, SHIP_NAME);

  for (int i = 0; i < 4; i++) pinMode(BTN_PINS[i], INPUT_PULLUP);
  pinMode(LED_TX, OUTPUT);
  pinMode(LED_ACK, OUTPUT);
  digitalWrite(LED_TX, HIGH); digitalWrite(LED_ACK, HIGH);
  delay(300);
  digitalWrite(LED_TX, LOW); digitalWrite(LED_ACK, LOW);

  Wire.begin(I2C_SDA, I2C_SCL);
  Wire.setClock(400000);
#if USE_OLED
  Wire.beginTransmission(OLED_ADDR);
  if (Wire.endTransmission() == 0 && display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    oledOk = true;
    Serial.println("# OLED bulundu");
  } else {
    Serial.println("# OLED yok, yalnizca LED + seri cikti");
  }
#endif

  initSensors();

  rxQueue = xQueueCreate(16, sizeof(RxItem));

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (esp_now_init() != ESP_OK) {
    Serial.println("# HATA: ESP-NOW baslatilamadi");
    snprintf(lineState, sizeof(lineState), "ESP-NOW HATA");
  } else {
    esp_now_register_recv_cb(onRecv);
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, BCAST, 6);
    peer.channel = ESPNOW_CHANNEL;
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = false;
    if (esp_now_add_peer(&peer) != ESP_OK) Serial.println("# HATA: broadcast peer eklenemedi");
    snprintf(lineState, sizeof(lineState), "Radyo hazir");
  }
  Serial.print("# MAC: "); Serial.println(WiFi.macAddress());
  oledDirty = true;
  printStatus();
}

// ---------------- Ana dongu ----------------
void loop() {
  handleButtons();
  handleRx();
  handleRetries();
  handleSerial();
  updateLeds();
  updateOled();

  uint32_t now = millis();
  if (now - lastSensorMs >= SENSOR_MS) { lastSensorMs = now; readSensors(); }
  if (now - lastEnvTxMs >= ENV_TX_MS)  { lastEnvTxMs = now; sendEnv(); }
  if (now - lastStatusMs >= STATUS_MS) { lastStatusMs = now; printStatus(); }
}
