"""Scriptler için ortak ayarlar: vaka ızgarası ve zaman penceresi."""
import numpy as np

CASE_ID = "campbell-2018"
CASE_TITLE = "Mayıs 2018 Güney Okyanusu fırtınası — Campbell Adası (23.8 m rekor dalga)"
START = "2018-05-02"
END = "2018-05-14"          # dahil
STEP_H = 3
LATS = np.round(np.arange(-78, -35.9, 2.0), 2).tolist()     # 22 enlem
LONS = np.round(np.arange(140, 200.1, 2.5), 2).tolist()     # 25 boylam (0–360)

BUOY = {"lat": -52.762, "lon": 169.042,
        "name": "Campbell Adası dalga şamandırası (147 m derinlik, adanın 17 km güneyi)"}

# Yayınlanmış gözlemler — sunumda kaynak gösterilecek
OBSERVATIONS = {
    "hmax_m": 23.8,
    "hs_m": 14.9,
    "date": "2018-05-08",
    "sampling": "3 saatte bir 20 dakikalık ölçüm",
    "sources": [
        "Scientific Data 8:239 (2021) — Directional wave buoy data measured near Campbell Island, "
        "doi:10.1038/s41597-021-01025-3",
        "MetOcean Solutions basın açıklaması, Mayıs 2018",
    ],
}


def times():
    import pandas as pd
    t = pd.date_range(START, f"{END} 00:00", freq=f"{STEP_H}h", tz="UTC")
    return [x.strftime("%Y-%m-%dT%H:%MZ") for x in t]
