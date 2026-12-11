"""GERÇEK vaka verisini çeker: ERA5 (Open-Meteo Archive) + ERA5-Ocean dalga
(Open-Meteo Marine) + NOAA CPC günlük AAO/SAM indeksi.

Kullanım (internet olan bir bilgisayarda, repo kökünden):
    pip install requests pandas numpy
    python scripts/fetch_case.py

Çıktı: backend/data/campbell-2018.json  (sentetik yer tutucunun üzerine yazar)
Süre: ~2–5 dk. Open-Meteo ücretsiz kotası (günlük 10.000 çağrı) yeterlidir.
"""
import io
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).parent))
from common import BUOY, CASE_ID, CASE_TITLE, END, LATS, LONS, OBSERVATIONS, START, times  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "backend" / "data" / f"{CASE_ID}.json"
ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
MARINE = "https://marine-api.open-meteo.com/v1/marine"
AAO = "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.aao.cdas.z700.19790101_current.csv"
CHUNK = 50


def lon180(x):
    return ((x + 180) % 360) - 180


def get(url, params, tries=4):
    for i in range(tries):
        r = requests.get(url, params=params, timeout=90)
        if r.status_code == 429:
            wait = 30 * (i + 1)
            print(f"  kota/limit (429), {wait}s bekleniyor...")
            time.sleep(wait)
            continue
        r.raise_for_status()
        d = r.json()
        return d if isinstance(d, list) else [d]
    raise RuntimeError("tekrar denemeler tükendi")


def fetch_grid(url, hourly, extra=None):
    pts = [(la, lo) for la in LATS for lo in LONS]
    res = []
    for i in range(0, len(pts), CHUNK):
        chunk = pts[i:i + CHUNK]
        params = {"latitude": ",".join(str(p[0]) for p in chunk),
                  "longitude": ",".join(str(lon180(p[1])) for p in chunk),
                  "start_date": START, "end_date": END, "hourly": hourly, "timezone": "UTC"}
        params.update(extra or {})
        res.extend(get(url, params))
        print(f"  {url.split('/')[2]}: {min(i + CHUNK, len(pts))}/{len(pts)} nokta")
        time.sleep(1.0)
    return res


def to_cube(results, var, T):
    want = [t.replace("Z", "") for t in T]
    cube = np.full((len(T), len(LATS), len(LONS)), np.nan)
    for n, d in enumerate(results):
        i, j = divmod(n, len(LONS))
        h = d.get("hourly", {})
        idx = {t: k for k, t in enumerate(h.get("time", []))}
        vals = h.get(var, [])
        for k, t in enumerate(want):
            v = vals[idx[t]] if t in idx and idx[t] < len(vals) else None
            cube[k, i, j] = np.nan if v is None else v
    return cube


def r1(a):
    return [[[None if np.isnan(v) else round(float(v), 1) for v in row] for row in fr] for fr in a]


def main():
    T = times()
    print("1/3 ERA5 atmosfer (rüzgâr, basınç, sıcaklık)...")
    atm = fetch_grid(ARCHIVE, "wind_speed_10m,pressure_msl,temperature_2m",
                     {"wind_speed_unit": "ms", "models": "era5"})
    print("2/3 ERA5-Ocean dalga yüksekliği...")
    sea = fetch_grid(MARINE, "wave_height")
    hs = to_cube(sea, "wave_height", T)
    if np.isnan(hs).all():
        print("  varsayılan modelde veri yok, models=era5_ocean deneniyor...")
        sea = fetch_grid(MARINE, "wave_height", {"models": "era5_ocean"})
        hs = to_cube(sea, "wave_height", T)

    print("3/3 NOAA CPC günlük AAO (SAM) indeksi...")
    sam = {"dates": [], "values": [], "source": "NOAA CPC daily AAO (700 hPa)"}
    try:
        txt = requests.get(AAO, timeout=60).text
        df = pd.read_csv(io.StringIO(txt))
        df.columns = [c.strip().lower() for c in df.columns]
        ycol, mcol, dcol = df.columns[:3]
        vcol = df.columns[3]
        df["date"] = pd.to_datetime(dict(year=df[ycol], month=df[mcol], day=df[dcol]))
        win = df[(df.date >= "2018-04-01") & (df.date <= "2018-05-31")]
        sam["dates"] = win.date.dt.strftime("%Y-%m-%d").tolist()
        sam["values"] = [round(float(v), 3) for v in win[vcol]]
    except Exception as e:  # noqa: BLE001
        print(f"  UYARI: AAO indirilemedi ({e}); SAM katkısı kapalı olacak.")

    case = {
        "meta": {
            "id": CASE_ID, "title": CASE_TITLE, "source": "era5-open-meteo",
            "source_note": "ERA5 yeniden analiz (Open-Meteo Archive), ERA5-Ocean dalga (Open-Meteo Marine), "
                           "NOAA CPC günlük AAO indeksi.",
            "lats": LATS, "lons": LONS, "times": T, "buoy": BUOY, "observations": OBSERVATIONS,
            "units": {"hs": "m", "wind": "m/s", "mslp": "hPa", "t2m": "°C"},
            "fetched_at": pd.Timestamp.utcnow().isoformat(),
        },
        "vars": {
            "hs": r1(hs),
            "wind": r1(to_cube(atm, "wind_speed_10m", T)),
            "mslp": r1(to_cube(atm, "pressure_msl", T)),
            "t2m": r1(to_cube(atm, "temperature_2m", T)),
        },
        "sam": sam,
    }
    OUT.write_text(json.dumps(case, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    bi = int(np.argmin(np.abs(np.array(LATS) - BUOY["lat"])))
    bj = int(np.argmin(np.abs(np.array(LONS) - BUOY["lon"])))
    k = int(np.nanargmax(hs[:, bi, bj]))
    print(f"\nTAMAM → {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")
    print(f"Şamandıraya en yakın ızgara noktasında ERA5 tepe Hs = {hs[k, bi, bj]:.1f} m @ {T[k]}")
    print(f"(Şamandıra ölçümü: Hs {OBSERVATIONS['hs_m']} m, Hmax {OBSERVATIONS['hmax_m']} m — "
          "reanaliz tepe değerleri genelde düşük kalır; sunumda bunu dürüstçe söyleyin.)")


if __name__ == "__main__":
    main()
