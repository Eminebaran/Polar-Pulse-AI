"""Öncül (precursor) olay modeli: '48 saat içinde Hs ≥ eşik' olasılığı.

Model scripts/train_model.py ile eğitilir ve backend/data/model.joblib olarak
kaydedilir. Dosya yoksa API bu kısmı atlar (kural tabanlı risk motoru çalışmaya
devam eder).
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
FEATURES = ["hs", "hs_d6", "wind", "wind_d6", "mslp", "dp12", "dp24", "t2m", "sam",
            "month_sin", "month_cos"]


def features_from_values(hs, hs6, wind, wind6, mslp, mslp12, mslp24, t2m, sam, month) -> dict:
    def diff(a, b):
        return (a - b) if (a is not None and b is not None) else math.nan

    def nz(x):
        return math.nan if x is None else x

    return {
        "hs": nz(hs), "hs_d6": diff(hs, hs6), "wind": nz(wind), "wind_d6": diff(wind, wind6),
        "mslp": nz(mslp), "dp12": diff(mslp, mslp12), "dp24": diff(mslp, mslp24),
        "t2m": nz(t2m), "sam": nz(sam),
        "month_sin": math.sin(2 * math.pi * month / 12), "month_cos": math.cos(2 * math.pi * month / 12),
    }


@lru_cache(maxsize=1)
def load_model():
    p = DATA_DIR / "model.joblib"
    if not p.exists():
        return None
    import joblib
    return joblib.load(p)


def metrics() -> dict | None:
    p = DATA_DIR / "model_metrics.json"
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def predict_field_point(field, lat: float, lon: float, when: datetime) -> float | None:
    bundle = load_model()
    if bundle is None:
        return None
    s = lambda var, h=0: field.sample(var, lat, lon, when - timedelta(hours=h))  # noqa: E731
    f = features_from_values(s("hs"), s("hs", 6), s("wind"), s("wind", 6), s("mslp"),
                             s("mslp", 12), s("mslp", 24), s("t2m"), field.sam_at(when), when.month)
    import numpy as np
    x = np.array([[f[k] for k in bundle["features"]]], dtype=float)
    return float(bundle["model"].predict_proba(x)[0, 1])
