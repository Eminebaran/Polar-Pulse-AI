/*
 * PolarPulse - SENSOR TESHIS kodu (gecici)
 * Bunu yukleyin, Seri Monitor'u 115200 baud ile acin, ciktiyi kopyalayip gonderin.
 * Is bitince asil kodu (PolarPulse_Node.ino) tekrar yukleyin.
 *
 * Beklenen baglantilar:
 *   I2C (OLED + BMP280): SDA -> GPIO8, SCL -> GPIO9
 *   DHT22 DATA -> GPIO10
 *   Yagmur AO  -> GPIO1
 */
#include <Wire.h>
#include <DHT.h>

const int SDA_PIN = 8, SCL_PIN = 9, DHT_PIN = 10, RAIN_PIN = 1;
DHT dht(DHT_PIN, DHT22);

void scanI2C() {
  Serial.println("--- I2C taramasi (SDA=8, SCL=9) ---");
  int found = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      found++;
      Serial.printf("  Cihaz bulundu: 0x%02X", a);
      if (a == 0x3C || a == 0x3D) Serial.print("  -> OLED");
      if (a == 0x76 || a == 0x77) {
        // Chip ID oku: 0x58 = BMP280, 0x60 = BME280, 0x61 = BME680, 0x55 = BMP180
        Wire.beginTransmission(a); Wire.write(0xD0); Wire.endTransmission();
        Wire.requestFrom(a, (uint8_t)1);
        int id = Wire.available() ? Wire.read() : -1;
        Serial.printf("  -> basinc sensoru, chip ID = 0x%02X", id);
        if (id == 0x58) Serial.print(" (BMP280)");
        else if (id == 0x60) Serial.print(" (BME280)");
        else if (id == 0x61) Serial.print(" (BME680 - farkli kutuphane gerekir)");
        else if (id == 0x55) Serial.print(" (BMP180 - farkli kutuphane gerekir)");
      }
      Serial.println();
    }
  }
  if (!found) Serial.println("  HIC CIHAZ YOK -> SDA/SCL kablolari veya VCC/GND hatali");
  else if (found == 1) Serial.println("  Tek cihaz var: OLED ya da BMP280'den biri gorunmuyor");
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("\n===== PolarPulse sensor teshis =====");
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(100000);
  dht.begin();
  analogReadResolution(12);
  scanI2C();
}

void loop() {
  delay(2500);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) Serial.println("DHT22 (GPIO10): OKUNAMADI -> DATA kablosu / VCC / GND / pin sirasi");
  else Serial.printf("DHT22 (GPIO10): %.1f C, nem %%%.1f  OK\n", t, h);

  int r = analogRead(RAIN_PIN);
  Serial.printf("Yagmur AO (GPIO1): ham deger %d  (kuru ~4095, islak dusuk; sabit 0 ise kablo/GND sorunu)\n", r);

  static int n = 0;
  if (++n % 4 == 0) scanI2C();   // 10 sn'de bir I2C'yi tekrar tara
  Serial.println();
}
