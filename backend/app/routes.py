"""Rota üretimi ve sefer karar değerlendirmesi."""
from __future__ import annotations

import math
from datetime import datetime, timedelta

from .field import CaseField
from .risk import Conditions, score, level_of

R_NM = 3440.065  # Dünya yarıçapı (deniz mili)

PORTS = {
    "bluff": {"name": "Bluff (YZ)", "lat": -46.60, "lon": 168.35},
    "campbell": {"name": "Campbell Adası", "lat": -52.55, "lon": 169.15},
    "hobart": {"name": "Hobart (AU)", "lat": -42.88, "lon": 147.35},
    "lyttelton": {"name": "Lyttelton (YZ)", "lat": -43.61, "lon": 172.72},
    "mcmurdo": {"name": "McMurdo İst. (Antarktika)", "lat": -77.80, "lon": 166.60},
}

PRESET_ROUTES = {
    "bluff-campbell": {
        "title": "Bluff → Campbell Adası", "vessel": "fishing", "speed_kn": 10,
        "waypoints": ["bluff", "campbell"],
        "story": "Balıkçı / araştırma teknesi; Güney Okyanusu fırtına kuşağına giriş",
    },
    "hobart-lyttelton": {
        "title": "Hobart → Lyttelton (Tasman Denizi)", "vessel": "container", "speed_kn": 16,
        "waypoints": ["hobart", "lyttelton"],
        "story": "Konteyner hattı; Tasman geçişi",
    },
    "lyttelton-mcmurdo": {
        "title": "Lyttelton → McMurdo (Antarktika ikmali)", "vessel": "tanker", "speed_kn": 12,
        "waypoints": ["lyttelton", "mcmurdo"],
        "story": "Antarktika ikmal seferi; fırtına + buzlanma riski",
    },
}


def _to_rad(d):
    return d * math.pi / 180


def gc_distance_nm(a, b) -> float:
    la1, lo1, la2, lo2 = map(_to_rad, (a[0], a[1], b[0], b[1]))
    h = (math.sin((la2 - la1) / 2) ** 2 +
         math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2)
    return 2 * R_NM * math.asin(min(1, math.sqrt(h)))


def gc_interpolate(a, b, f):
    la1, lo1, la2, lo2 = map(_to_rad, (a[0], a[1], b[0], b[1]))
    d = gc_distance_nm(a, b) / R_NM
    if d == 0:
        return a
    A = math.sin((1 - f) * d) / math.sin(d)
    B = math.sin(f * d) / math.sin(d)
    x = A * math.cos(la1) * math.cos(lo1) + B * math.cos(la2) * math.cos(lo2)
    y = A * math.cos(la1) * math.sin(lo1) + B * math.cos(la2) * math.sin(lo2)
    z = A * math.sin(la1) + B * math.sin(la2)
    lat = math.atan2(z, math.sqrt(x * x + y * y))
    lon = math.atan2(y, x)
    return (lat * 180 / math.pi, (lon * 180 / math.pi) % 360)


def densify(points: list[tuple[float, float]], step_nm: float = 40.0):
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        d = gc_distance_nm(a, b)
        n = max(1, int(d // step_nm))
        for k in range(1, n + 1):
            out.append(gc_interpolate(a, b, k / n))
    return out


def resolve_waypoints(waypoints) -> list[tuple[float, float]]:
    pts = []
    for w in waypoints:
        if isinstance(w, str):
            p = PORTS[w]
            pts.append((p["lat"], p["lon"] % 360))
        else:
            pts.append((float(w[0]), float(w[1]) % 360))
    return pts


def evaluate_voyage(field: CaseField, waypoints, depart: datetime, speed_kn: float,
                    vessel: str) -> dict:
    track = densify(resolve_waypoints(waypoints))
    t = depart
    samples = []
    covered = 0
    for i, p in enumerate(track):
        if i > 0:
            t = t + timedelta(hours=gc_distance_nm(track[i - 1], p) / speed_kn)
        if not field.in_bounds(p[0], p[1], t):
            samples.append({"lat": p[0], "lon": p[1], "time": t.isoformat(), "risk": None})
            continue
        covered += 1
        cond = field.conditions(p[0], p[1], t)
        s = score(Conditions(**cond), vessel)
        samples.append({"lat": round(p[0], 3), "lon": round(p[1], 3), "time": t.isoformat(),
                        "risk": s["risk"], "hs": cond["hs"], "wind": cond["wind"],
                        "contributions": s["contributions"], "explanation": s["explanation"]})
    valid = [s for s in samples if s["risk"] is not None]
    worst = max(valid, key=lambda s: s["risk"]) if valid else None
    max_risk = worst["risk"] if worst else None
    return {
        "depart": depart.isoformat(),
        "arrive": t.isoformat(),
        "duration_h": round((t - depart).total_seconds() / 3600, 1),
        "distance_nm": round(sum(gc_distance_nm(a, b) for a, b in zip(track, track[1:])), 0),
        "coverage": round(covered / len(track), 2),
        "max_risk": max_risk,
        "level": level_of(max_risk) if max_risk is not None else None,
        "worst": worst,
        "track": samples,
    }


def decide(field: CaseField, waypoints, depart: datetime, speed_kn: float, vessel: str,
           delays_h=(0, 12, 24, 36, 48, 72), day_cost_usd: float | None = None,
           exposure_usd: float | None = None, damage_rate: float = 0.03) -> dict:
    """Kalkış zamanı alternatiflerini karşılaştırır ve basit beklenen maliyet hesabı yapar.

    beklenen_kayip ≈ max_risk × hasar_maruziyeti × hasar_oranı (kaba varsayım, sunumda açıkça belirtilmeli)
    gecikme_maliyeti = gecikme_gun × gunluk_isletme_maliyeti
    """
    from .risk import VESSELS
    vdef = VESSELS.get(vessel, VESSELS["container"])
    day_cost_usd = day_cost_usd or vdef["day_cost_usd"]
    exposure_usd = exposure_usd or vdef["exposure_usd"]
    options = []
    for d in delays_h:
        v = evaluate_voyage(field, waypoints, depart + timedelta(hours=d), speed_kn, vessel)
        if v["max_risk"] is None or v["coverage"] < 0.6:
            continue
        delay_cost = d / 24 * day_cost_usd
        expected_loss = v["max_risk"] * exposure_usd * damage_rate  # beklenen hasar oranı varsayımı
        options.append({"delay_h": d, **{k: v[k] for k in ("depart", "arrive", "duration_h",
                                                            "max_risk", "level", "coverage")},
                        "worst": {k: v["worst"][k] for k in ("lat", "lon", "time", "risk", "hs",
                                                             "wind", "explanation")},
                        "delay_cost_usd": round(delay_cost),
                        "expected_loss_usd": round(expected_loss),
                        "total_cost_usd": round(delay_cost + expected_loss)})
    if not options:
        return {"options": [], "recommendation": None}
    base = options[0]
    safe = [o for o in options if o["max_risk"] < 0.35]
    best = min(options, key=lambda o: o["total_cost_usd"])
    if base["max_risk"] < 0.35:
        rec = {"action": "Planlandığı gibi sefere çık", "delay_h": 0}
    elif safe:
        first_safe = min(safe, key=lambda o: o["delay_h"])
        rec = {"action": f"Kalkışı {first_safe['delay_h']} saat ertele", "delay_h": first_safe["delay_h"]}
    else:
        rec = {"action": f"En düşük maliyetli seçenek: {best['delay_h']} saat ertele, ek önlem al",
               "delay_h": best["delay_h"]}
    rec["cost_saving_usd"] = round(base["total_cost_usd"] - next(
        o["total_cost_usd"] for o in options if o["delay_h"] == rec["delay_h"]))
    return {"options": options, "recommendation": rec,
            "assumptions": {"day_cost_usd": day_cost_usd, "exposure_usd": exposure_usd,
                            "damage_rate": damage_rate}}
