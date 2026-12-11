"""Canlı mod: Open-Meteo tahminleri + NOAA CPC kutup indeksleri.

İnternet gerektirir. Hata durumunda anlamlı bir mesaj döner; demo
her zaman offline vaka moduyla (campbell-2018) çalışabilir.
"""
from __future__ import annotations

import csv
import io
import time
from datetime import datetime, timedelta, timezone

import httpx

from .risk import Conditions, score, level_of
from .routes import densify, resolve_waypoints, gc_distance_nm

FORECAST = "https://api.open-meteo.com/v1/forecast"
MARINE = "https://marine-api.open-meteo.com/v1/marine"
CPC = "https://ftp.cpc.ncep.noaa.gov/cwlinks/"
AAO_CSV = CPC + "norm.daily.aao.cdas.z700.19790101_current.csv"
AO_CSV = CPC + "norm.daily.ao.cdas.z1000.19500101_current.csv"

_cache: dict[str, tuple[float, object]] = {}


def _cached(key, ttl, fn):
    now = time.time()
    if key in _cache and now - _cache[key][0] < ttl:
        return _cache[key][1]
    val = fn()
    _cache[key] = (now, val)
    return val


def _get(url, params=None, timeout=20.0):
    r = httpx.get(url, params=params, timeout=timeout, follow_redirects=True)
    r.raise_for_status()
    return r


def latest_index(which: str = "aao") -> dict | None:
    url = AAO_CSV if which == "aao" else AO_CSV

    def fetch():
        txt = _get(url).text
        rows = [r for r in csv.reader(io.StringIO(txt)) if r and r[0][:1].isdigit()]
        series = []
        for r in rows[-60:]:
            try:
                y, m, d, v = int(r[0]), int(r[1]), int(r[2]), float(r[3])
                series.append({"date": f"{y:04d}-{m:02d}-{d:02d}", "value": v})
            except (ValueError, IndexError):
                continue
        return {"index": which.upper(), "latest": series[-1] if series else None, "series": series}

    try:
        return _cached(f"idx-{which}", 6 * 3600, fetch)
    except Exception as e:  # noqa: BLE001
        return {"index": which.upper(), "error": str(e)}


def _multi(url, lats, lons, hourly, extra=None):
    params = {"latitude": ",".join(f"{x:.3f}" for x in lats),
              "longitude": ",".join(f"{((x + 180) % 360) - 180:.3f}" for x in lons),
              "hourly": hourly, "timezone": "UTC", "forecast_days": 7}
    params.update(extra or {})
    data = _get(url, params).json()
    return data if isinstance(data, list) else [data]


def live_voyage(waypoints, depart: datetime | None, speed_kn: float, vessel: str) -> dict:
    depart = depart or datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    track = densify(resolve_waypoints(waypoints), step_nm=120.0)
    lats = [p[0] for p in track]
    lons = [p[1] for p in track]
    try:
        wx = _multi(FORECAST, lats, lons, "wind_speed_10m,pressure_msl,temperature_2m",
                    {"wind_speed_unit": "ms", "past_days": 1})
        sea = _multi(MARINE, lats, lons, "wave_height", {"past_days": 1})
    except Exception as e:  # noqa: BLE001
        return {"error": f"Canlı veri alınamadı: {e}"}
    sam = latest_index("aao")
    sam_v = (sam or {}).get("latest", {}) or {}
    sam_v = sam_v.get("value") if isinstance(sam_v, dict) else None

    t = depart
    samples = []
    for i, p in enumerate(track):
        if i > 0:
            t = t + timedelta(hours=gc_distance_nm(track[i - 1], p) / speed_kn)
        w, s = wx[i]["hourly"], sea[i]["hourly"]
        key = t.strftime("%Y-%m-%dT%H:00")
        if key not in w["time"]:
            samples.append({"lat": p[0], "lon": p[1], "time": t.isoformat(), "risk": None})
            continue
        k = w["time"].index(key)
        k24 = max(0, k - 24)
        ks = s["time"].index(key) if key in s["time"] else None
        cond = Conditions(
            hs=s["wave_height"][ks] if ks is not None else None,
            wind=w["wind_speed_10m"][k], mslp=w["pressure_msl"][k],
            dp24=(w["pressure_msl"][k] - w["pressure_msl"][k24]) if k >= 24 else None,
            t2m=w["temperature_2m"][k], sam=sam_v, lat=p[0])
        sc = score(cond, vessel)
        samples.append({"lat": round(p[0], 3), "lon": round(p[1], 3), "time": t.isoformat(),
                        "risk": sc["risk"], "hs": cond.hs, "wind": cond.wind,
                        "contributions": sc["contributions"], "explanation": sc["explanation"]})
    valid = [x for x in samples if x["risk"] is not None]
    worst = max(valid, key=lambda x: x["risk"]) if valid else None
    return {"depart": depart.isoformat(), "arrive": t.isoformat(), "track": samples,
            "max_risk": worst["risk"] if worst else None,
            "level": level_of(worst["risk"]) if worst else None, "worst": worst,
            "coverage": round(len(valid) / len(samples), 2), "sam": sam}


def frost_outlook(lat: float, lon: float) -> dict:
    """Kıta içi zirai don görünümü (7–16 gün) + Arktik Salınım (AO) bağlamı."""
    try:
        d = _get(FORECAST, {"latitude": lat, "longitude": lon, "timezone": "auto",
                            "daily": "temperature_2m_min,temperature_2m_max",
                            "forecast_days": 16}).json()
    except Exception as e:  # noqa: BLE001
        return {"error": f"Tahmin alınamadı: {e}"}
    days = []
    for date, tmin, tmax in zip(d["daily"]["time"], d["daily"]["temperature_2m_min"],
                                d["daily"]["temperature_2m_max"]):
        if tmin is None:
            continue
        if tmin <= -2:
            lvl = {"key": "high", "label": "Kuvvetli don"}
        elif tmin <= 0:
            lvl = {"key": "medium", "label": "Hafif don"}
        elif tmin <= 2:
            lvl = {"key": "low", "label": "Don eşiğine yakın"}
        else:
            lvl = {"key": "none", "label": "Don yok"}
        days.append({"date": date, "tmin": tmin, "tmax": tmax, "level": lvl})
    ao = latest_index("ao")
    return {"lat": lat, "lon": lon, "days": days, "ao": ao,
            "note": "Negatif AO dönemlerinde Avrasya'ya soğuk hava sarkmaları sıklaşır; "
                    "ürün-fenoloji eşikleri ziraat uzmanıyla kalibre edilmelidir."}
