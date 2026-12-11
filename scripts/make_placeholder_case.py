"""SENTETİK yer tutucu vaka verisi üretir.

Amaç: gerçek veri çekilene kadar arayüz ve API'nin uçtan uca çalışması.
Fırtınanın zamanı ve tepe değerleri yayınlanmış gözlemlere (8 Mayıs 2018,
Hs ≈ 14.9 m) göre ayarlanmıştır; alanın geri kalanı idealize bir alçak
basınç modelidir. meta.source = "synthetic-placeholder" olarak işaretlenir ve
arayüz bunu ekranda gösterir.

Gerçek veri için:  python scripts/fetch_case.py
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
from common import BUOY, CASE_ID, CASE_TITLE, LATS, LONS, OBSERVATIONS, times  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "backend" / "data" / f"{CASE_ID}.json"

T = times()
tt = pd.to_datetime([t.replace("Z", "") for t in T])
hours = np.array([(x - tt[0]).total_seconds() / 3600 for x in tt])
lat = np.array(LATS)[:, None]
lon = np.array(LONS)[None, :]

# Fırtına merkezi izi (saat, enlem, boylam, merkez basınç)
peak_h = (pd.Timestamp("2018-05-08 09:00") - tt[0]).total_seconds() / 3600
track = np.array([
    [peak_h - 84, -45.0, 146.0, 1002],
    [peak_h - 48, -48.5, 155.0, 984],
    [peak_h - 24, -51.0, 161.5, 962],
    [peak_h - 6, -52.2, 166.5, 946],
    [peak_h, -52.6, 168.2, 944],
    [peak_h + 18, -54.5, 176.0, 950],
    [peak_h + 48, -57.5, 188.0, 962],
    [peak_h + 96, -60.0, 205.0, 985],
])


def center(h):
    c = [np.interp(h, track[:, 0], track[:, k]) for k in (1, 2, 3)]
    return c


def land_mask():
    m = np.zeros((len(LATS), len(LONS)), bool)
    for i, la in enumerate(LATS):
        for j, lo in enumerate(LONS):
            if (lo < 162 and la <= -68) or (lo >= 162 and la <= -76):
                m[i, j] = True       # Antarktika kıyısı (kaba)
            if -46.5 <= la <= -40.5 and 167.0 <= lo <= 174.5 and (lo - 167) > (la + 46.5) * 0.9:
                m[i, j] = True       # Güney Ada (kaba)
            if -41.5 <= la <= -34.5 and 172.5 <= lo <= 178.5:
                m[i, j] = True       # Kuzey Ada (kaba)
            if -43.5 <= la <= -39.5 and 144.5 <= lo <= 148.5:
                m[i, j] = True       # Tazmanya (kaba)
    return m


LAND = land_mask()
km_per_deg = 111.0
nt = len(T)
mslp = np.zeros((nt, len(LATS), len(LONS)))
wind = np.zeros_like(mslp)
t2m = np.zeros_like(mslp)
hs_inst = np.zeros_like(mslp)

base_p = 1012 - 24 * np.exp(-((lat + 63) / 9) ** 2) + 0 * lon
base_t = 14 + (lat + 36) * 0.85 + 0 * lon
for k, h in enumerate(hours):
    clat, clon, cp = center(h)
    dy = (lat - clat) * km_per_deg
    dx = (lon - clon) * km_per_deg * np.cos(np.radians(lat))
    r = np.sqrt(dx ** 2 + dy ** 2) + 1e-6
    depth = 1005 - cp
    mslp[k] = base_p - depth * np.exp(-(r / 900) ** 2)
    rm = 420.0
    vmax = 6 + 0.38 * depth
    w_storm = vmax * (r / rm) * np.exp(1 - r / rm)
    w_west = 11 * np.exp(-((lat + 52) / 8) ** 2)
    wind[k] = np.sqrt(w_storm ** 2 + w_west ** 2 + 2 * w_storm * w_west * 0.4)
    # soğuk sektör: merkezin batı/güneybatısı
    cold = -5 * np.exp(-((dx + 500) ** 2 + (dy + 300) ** 2) / 700 ** 2)
    t2m[k] = base_t + cold
    hs_inst[k] = 2.5 + 0.0178 * wind[k] ** 2

# Dalga gelişimi rüzgârın ~6 saat gerisinden gelir
hs = np.zeros_like(hs_inst)
hs[0] = hs_inst[0]
for k in range(1, nt):
    hs[k] = hs[k - 1] + 0.42 * (hs_inst[k] - hs[k - 1])

# Şamandıra konumundaki tepe değeri yayınlanmış Hs = 14.9 m'ye ölçekle
bi = int(np.argmin(np.abs(np.array(LATS) - BUOY["lat"])))
bj = int(np.argmin(np.abs(np.array(LONS) - BUOY["lon"])))
scale = (OBSERVATIONS["hs_m"] - 2.5) / (hs[:, bi, bj].max() - 2.5)
hs = 2.5 + (hs - 2.5) * scale

for arr in (hs, wind):
    arr[:, LAND] = np.nan
hs[:, LAND] = np.nan

days = pd.date_range("2018-04-20", "2018-05-20", freq="D")
sam_vals = [round(0.9 * math.sin((i - 6) / 5.0) + 0.6, 2) for i in range(len(days))]


def r1(a):
    return [[[None if np.isnan(v) else round(float(v), 1) for v in row] for row in fr] for fr in a]


case = {
    "meta": {
        "id": CASE_ID, "title": CASE_TITLE, "source": "synthetic-placeholder",
        "source_note": "SENTETİK yer tutucu. Gerçek ERA5 verisi için scripts/fetch_case.py çalıştırın.",
        "lats": LATS, "lons": LONS, "times": T, "buoy": BUOY, "observations": OBSERVATIONS,
        "units": {"hs": "m", "wind": "m/s", "mslp": "hPa", "t2m": "°C"},
    },
    "vars": {"hs": r1(hs), "wind": r1(wind), "mslp": r1(mslp), "t2m": r1(t2m)},
    "sam": {"dates": [d.strftime("%Y-%m-%d") for d in days], "values": sam_vals,
            "source": "synthetic-placeholder"},
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(case, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"yazıldı: {OUT} ({OUT.stat().st_size/1e6:.2f} MB), şamandıra tepe Hs={np.nanmax(hs[:, bi, bj]):.1f} m")
