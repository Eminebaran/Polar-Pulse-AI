from __future__ import annotations

from datetime import datetime
from typing import Optional, Union

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import live, ml
from .field import list_cases, load_case, parse_time
from .risk import VESSELS, Conditions, risk_array, score
from .routes import PORTS, PRESET_ROUTES, decide, evaluate_voyage

app = FastAPI(title="PolarPulse AI API", version="0.1.0",
              description="Çift kutuplu telekoneksiyon tabanlı denizcilik & tarım erken uyarı API'si")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class ScoreIn(BaseModel):
    hs: Optional[float] = None
    wind: Optional[float] = None
    mslp: Optional[float] = None
    dp24: Optional[float] = None
    t2m: Optional[float] = None
    sam: Optional[float] = None
    lat: Optional[float] = None
    vessel: str = "container"


class VoyageIn(BaseModel):
    route: Optional[str] = Field(None, description="Hazır rota id'si (ör. bluff-campbell)")
    waypoints: Optional[list[Union[str, list[float]]]] = None
    depart: Optional[str] = None
    speed_kn: Optional[float] = None
    vessel: Optional[str] = None
    day_cost_usd: Optional[float] = None   # boşsa gemi tipinin varsayılanı
    exposure_usd: Optional[float] = None


def _voyage_args(v: VoyageIn):
    preset = PRESET_ROUTES.get(v.route or "", {})
    wps = v.waypoints or preset.get("waypoints")
    if not wps:
        raise HTTPException(400, "route veya waypoints gerekli")
    return (wps, v.speed_kn or preset.get("speed_kn", 12),
            v.vessel or preset.get("vessel", "container"))


@app.get("/health")
def health():
    return {"ok": True, "cases": list_cases()}


@app.get("/meta")
def meta():
    return {"vessels": VESSELS, "ports": PORTS, "routes": PRESET_ROUTES, "cases": list_cases()}


@app.post("/risk/score")
def risk_score(x: ScoreIn):
    d = x.model_dump()
    vessel = d.pop("vessel")
    return score(Conditions(**d), vessel)


# ---------------- Vaka (offline, tarihsel) ----------------
def _case(case_id):
    try:
        return load_case(case_id)
    except FileNotFoundError:
        raise HTTPException(404, f"Vaka bulunamadı: {case_id}")


@app.get("/case/{case_id}")
def case_meta(case_id: str):
    f = _case(case_id)
    return {"meta": f.meta, "sam": f.raw.get("sam"), "vars": list(f.vars)}


@app.get("/case/{case_id}/frame")
def case_frame(case_id: str, t: int = Query(0, ge=0), var: str = "hs",
               vessel: str = "container", risk: bool = True):
    f = _case(case_id)
    if t >= len(f.times):
        raise HTTPException(400, "t aralık dışında")
    if var not in f.vars:
        raise HTTPException(400, f"değişken yok: {var}")
    out = {"time": f.meta["times"][t], "var": var, "values": f.frame(t, var)}
    if risk:
        grid = []
        when = f.times[t]
        for lat in f.lats:
            row = []
            for lon in f.lons:
                c = f.conditions(float(lat), float(lon), when)
                row.append(score(Conditions(**c), vessel)["risk"] if c["hs"] is not None else None)
            grid.append(row)
        out["risk"] = grid
    return out


_frames_cache: dict = {}


@app.get("/case/{case_id}/frames")
def case_frames(case_id: str, vessel: str = "container"):
    """Tüm zaman adımları için hs, mslp, wind ve risk ızgaraları (animasyon)."""
    key = (case_id, vessel)
    if key in _frames_cache:
        return _frames_cache[key]
    import numpy as np
    f = _case(case_id)
    hs, wind, mslp, t2m = (f.vars[k] for k in ("hs", "wind", "mslp", "t2m"))
    steps = int(round(24 / ((f.ts[1] - f.ts[0]) / 3600)))
    dp24 = np.full_like(mslp, np.nan)
    dp24[steps:] = mslp[steps:] - mslp[:-steps]
    lat = f.lats[None, :, None] * np.ones_like(hs)
    risk = np.stack([risk_array(hs[k], wind[k], mslp[k], dp24[k], t2m[k], f.sam_at(f.times[k]),
                                lat[k], vessel) for k in range(len(f.times))])

    def clean(a, nd=1):
        return [[[None if np.isnan(v) else round(float(v), nd) for v in row] for row in fr] for fr in a]

    out = {"times": f.meta["times"], "lats": f.lats.tolist(), "lons": f.lons.tolist(),
           "hs": clean(hs), "mslp": clean(mslp, 0), "wind": clean(wind), "risk": clean(risk, 2)}
    _frames_cache[key] = out
    return out


@app.get("/case/{case_id}/point")
def case_point(case_id: str, lat: float, lon: float, time: str, vessel: str = "container"):
    f = _case(case_id)
    when = parse_time(time)
    if not f.in_bounds(lat, lon, when):
        raise HTTPException(400, "nokta/zaman veri alanı dışında")
    c = f.conditions(lat, lon, when)
    return {"conditions": c, **score(Conditions(**c), vessel),
            "ml_event_prob": ml.predict_field_point(f, lat, lon, when)}


@app.get("/case/{case_id}/timeseries")
def case_timeseries(case_id: str, lat: float, lon: float, vessel: str = "container"):
    f = _case(case_id)
    out = []
    for i, when in enumerate(f.times):
        c = f.conditions(lat, lon, when)
        s = score(Conditions(**c), vessel) if c["hs"] is not None else None
        out.append({"time": f.meta["times"][i], **{k: c[k] for k in ("hs", "wind", "mslp", "dp24", "t2m")},
                    "risk": s["risk"] if s else None})
    return {"lat": lat, "lon": lon, "series": out}


@app.post("/case/{case_id}/voyage")
def case_voyage(case_id: str, v: VoyageIn):
    f = _case(case_id)
    wps, speed, vessel = _voyage_args(v)
    depart = parse_time(v.depart) if v.depart else f.times[0]
    return evaluate_voyage(f, wps, depart, speed, vessel)


@app.post("/case/{case_id}/decide")
def case_decide(case_id: str, v: VoyageIn):
    f = _case(case_id)
    wps, speed, vessel = _voyage_args(v)
    depart = parse_time(v.depart) if v.depart else f.times[0]
    return decide(f, wps, depart, speed, vessel, day_cost_usd=v.day_cost_usd,
                  exposure_usd=v.exposure_usd)


# ---------------- Canlı ----------------
@app.post("/live/voyage")
def live_voyage(v: VoyageIn):
    wps, speed, vessel = _voyage_args(v)
    depart = parse_time(v.depart) if v.depart else None
    return live.live_voyage(wps, depart, speed, vessel)


@app.get("/live/indices")
def live_indices():
    return {"aao": live.latest_index("aao"), "ao": live.latest_index("ao")}


@app.get("/agri/frost")
def agri_frost(lat: float = 38.35, lon: float = 38.31):
    """Varsayılan: Malatya (kayısı)."""
    return live.frost_outlook(lat, lon)


# ---------------- Model ----------------
@app.get("/model/outlook")
def model_outlook(point: str = "drake"):
    """Canlı harita için: gerçek güncel tahmin verisiyle öncül model olasılığı."""
    return live.model_outlook(point)


@app.get("/model/metrics")
def model_metrics():
    m = ml.metrics()
    return m or {"available": False,
                 "message": "Model henüz eğitilmedi: scripts/fetch_training.py ve scripts/train_model.py"}
