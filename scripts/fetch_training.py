"""Model eğitimi için uzun dönem nokta verisi çeker (Campbell şamandıra konumu
ve isteğe bağlı ek noktalar): ERA5 saatlik atmosfer + ERA5-Ocean dalga + günlük AAO.

Kullanım:  python scripts/fetch_training.py  [--start 2005-01-01 --end 2024-12-31]
Çıktı:    data/training/<nokta>.parquet  (yoksa .csv)
"""
import argparse
import io
import sys
import time
from pathlib import Path

import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).parent))
from common import BUOY  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "data" / "training"
ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
MARINE = "https://marine-api.open-meteo.com/v1/marine"
AAO = "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.aao.cdas.z700.19790101_current.csv"

POINTS = {
    "campbell": (BUOY["lat"], BUOY["lon"] - 360 if BUOY["lon"] > 180 else BUOY["lon"]),
    "drake": (-58.0, -64.0),          # Drake Geçidi
    "south-indian": (-45.0, 80.0),    # Güney Hint Okyanusu yük rotası
}


def yearly(url, lat, lon, start, end, hourly, extra=None):
    frames = []
    for y in range(pd.Timestamp(start).year, pd.Timestamp(end).year + 1):
        s = max(pd.Timestamp(start), pd.Timestamp(f"{y}-01-01")).strftime("%Y-%m-%d")
        e = min(pd.Timestamp(end), pd.Timestamp(f"{y}-12-31")).strftime("%Y-%m-%d")
        p = {"latitude": lat, "longitude": lon, "start_date": s, "end_date": e,
             "hourly": hourly, "timezone": "UTC"}
        p.update(extra or {})
        for attempt in range(4):
            r = requests.get(url, params=p, timeout=120)
            if r.status_code == 429:
                time.sleep(30 * (attempt + 1))
                continue
            r.raise_for_status()
            break
        h = r.json()["hourly"]
        frames.append(pd.DataFrame(h))
        print(f"   {url.split('/')[2]} {y} ✓")
        time.sleep(0.5)
    df = pd.concat(frames)
    df["time"] = pd.to_datetime(df["time"], utc=True)
    return df.set_index("time")


def aao_daily():
    txt = requests.get(AAO, timeout=60).text
    df = pd.read_csv(io.StringIO(txt))
    df.columns = [c.strip().lower() for c in df.columns]
    y, m, d, v = df.columns[:4]
    df["date"] = pd.to_datetime(dict(year=df[y], month=df[m], day=df[d]), utc=True)
    return df.set_index("date")[v].rename("sam")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2005-01-01")
    ap.add_argument("--end", default="2024-12-31")
    ap.add_argument("--points", default="campbell", help="virgülle: campbell,drake,south-indian")
    a = ap.parse_args()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print("AAO indeksi indiriliyor...")
    sam = aao_daily()
    for name in a.points.split(","):
        lat, lon = POINTS[name]
        print(f"[{name}] {lat},{lon}")
        atm = yearly(ARCHIVE, lat, lon, a.start, a.end,
                     "wind_speed_10m,pressure_msl,temperature_2m",
                     {"wind_speed_unit": "ms", "models": "era5"})
        sea = yearly(MARINE, lat, lon, a.start, a.end, "wave_height")
        df = atm.join(sea, how="inner").rename(columns={
            "wind_speed_10m": "wind", "pressure_msl": "mslp", "temperature_2m": "t2m",
            "wave_height": "hs"})
        df["sam"] = sam.reindex(df.index.floor("D")).values
        df["point"] = name
        try:
            p = OUT_DIR / f"{name}.parquet"
            df.to_parquet(p)
        except Exception:  # noqa: BLE001
            p = OUT_DIR / f"{name}.csv"
            df.to_csv(p)
        print(f"   → {p}  ({len(df)} saat, Hs eksik oranı {df.hs.isna().mean():.1%})")


if __name__ == "__main__":
    main()
