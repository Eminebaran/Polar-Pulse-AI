"""PolarPulse açıklanabilir risk motoru.

Risk, log-odds uzayında toplanabilir katkılardan oluşan bir modeldir
(GAM / lojistik skor kartı mantığı). Her faktörün katkısı ayrı ayrı
raporlanır; bu yüzden çıktı doğrudan açıklanabilir (XAI).

    p = sigmoid(bias + sum_i c_i(x_i))

Eşikler gemi tipine göre değişir. Değerler literatür / denizcilik pratiğine
dayalı başlangıç varsayımlarıdır ve gerçek veriyle kalibre edilmelidir
(bkz. scripts/train_model.py).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional

VESSELS = {
    # day_cost_usd: günlük işletme/kira maliyeti; exposure_usd: gemi + yük değeri (kaba varsayımlar)
    "container": {"label": "Konteyner gemisi", "hs_ref": 6.0, "wind_ref": 20.0,
                  "day_cost_usd": 35000, "exposure_usd": 60_000_000},
    "bulk": {"label": "Dökme yük gemisi", "hs_ref": 7.0, "wind_ref": 22.0,
             "day_cost_usd": 18000, "exposure_usd": 30_000_000},
    "tanker": {"label": "Tanker / ikmal gemisi", "hs_ref": 7.5, "wind_ref": 23.0,
               "day_cost_usd": 30000, "exposure_usd": 50_000_000},
    "fishing": {"label": "Balıkçı / araştırma teknesi", "hs_ref": 3.5, "wind_ref": 15.0,
                "day_cost_usd": 4000, "exposure_usd": 3_000_000},
}

BIAS = -2.2
# Seviye eşikleri (olasılık)
LEVELS = [
    (0.35, "low", "Düşük", "Sefere çıkabilir"),
    (0.65, "medium", "Orta", "Önlem al / rota ya da kalkışı ayarla"),
    (1.01, "high", "Yüksek", "Kalkışı ertele / limanda bekle"),
]

SEA_WATER_FREEZE_C = -1.8


def _clip(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def sigmoid(z: float) -> float:
    return 1.0 / (1.0 + math.exp(-z))


@dataclass
class Conditions:
    hs: Optional[float] = None        # belirgin dalga yüksekliği (m)
    wind: Optional[float] = None      # 10 m rüzgâr (m/s)
    mslp: Optional[float] = None      # deniz seviyesi basıncı (hPa)
    dp24: Optional[float] = None      # 24 saatlik basınç değişimi (hPa), negatif = düşüş
    t2m: Optional[float] = None       # 2 m hava sıcaklığı (°C)
    sam: Optional[float] = None       # Güney Halkasal Modu (AAO) günlük indeks
    lat: Optional[float] = None


def contributions(c: Conditions, vessel: str = "container") -> list[dict]:
    v = VESSELS.get(vessel, VESSELS["container"])
    out: list[dict] = []

    if c.hs is not None:
        logit = _clip(1.1 * (c.hs - v["hs_ref"]), -2.5, 5.0)
        out.append({"key": "hs", "label": "Dalga yüksekliği", "value": round(c.hs, 1),
                    "unit": "m", "logit": round(logit, 3),
                    "note": f"{v['label']} için referans {v['hs_ref']} m"})
    if c.wind is not None:
        logit = _clip(0.35 * (c.wind - v["wind_ref"]), -2.0, 4.0)
        out.append({"key": "wind", "label": "Rüzgâr hızı", "value": round(c.wind, 1),
                    "unit": "m/s", "logit": round(logit, 3),
                    "note": f"Bofor 9 ≈ 20.8 m/s; referans {v['wind_ref']} m/s"})
    if c.dp24 is not None:
        # Hızlı basınç düşüşü (patlayıcı siklogenez göstergesi)
        logit = _clip(0.22 * (-c.dp24 - 8.0), -0.8, 3.0)
        out.append({"key": "dp24", "label": "24 saatlik basınç düşüşü", "value": round(c.dp24, 1),
                    "unit": "hPa", "logit": round(logit, 3),
                    "note": "≤ −24 hPa/24 sa: patlayıcı derinleşme (bomba siklon)"})
    if c.mslp is not None:
        logit = _clip(0.06 * (985.0 - c.mslp), -0.6, 2.0)
        out.append({"key": "mslp", "label": "Merkez basıncı", "value": round(c.mslp, 1),
                    "unit": "hPa", "logit": round(logit, 3),
                    "note": "Derin alçak basınç sistemi"})
    if c.t2m is not None and c.wind is not None:
        # Serpinti buzlanması: hava donma noktasının altında + kuvvetli rüzgâr
        cold = max(0.0, SEA_WATER_FREEZE_C - c.t2m)
        logit = _clip(0.25 * cold * (c.wind / 15.0), 0.0, 2.5)
        out.append({"key": "icing", "label": "Buzlanma (soğuk + rüzgâr)", "value": round(c.t2m, 1),
                    "unit": "°C", "logit": round(logit, 3),
                    "note": "Güverte/üstyapıda serpinti buzlanması → stabilite kaybı"})
    if c.sam is not None and (c.lat is None or c.lat < -40):
        # Pozitif SAM: batı rüzgâr kuşağı güçlenir ve güneye kayar (Güney Okyanusu)
        logit = _clip(0.35 * c.sam, -0.7, 1.0)
        out.append({"key": "sam", "label": "Güney Halkasal Modu (SAM)", "value": round(c.sam, 2),
                    "unit": "σ", "logit": round(logit, 3),
                    "note": "Antarktika kaynaklı büyük ölçekli öncül sinyal"})
    return out


def level_of(p: float) -> dict:
    for thr, key, label, action in LEVELS:
        if p < thr:
            return {"key": key, "label": label, "action": action}
    return {"key": "high", "label": "Yüksek", "action": LEVELS[-1][3]}


def score(c: Conditions, vessel: str = "container") -> dict:
    contribs = contributions(c, vessel)
    z = BIAS + sum(x["logit"] for x in contribs)
    p = sigmoid(z)
    contribs.sort(key=lambda x: -abs(x["logit"]))
    top = [x for x in contribs if x["logit"] > 0.2][:2]
    if top:
        why = " + ".join(f"{x['label'].lower()} ({x['value']} {x['unit']})" for x in top)
    else:
        why = "Belirgin bir risk sürücüsü yok"
    return {
        "risk": round(p, 3),
        "level": level_of(p),
        "bias": BIAS,
        "contributions": contribs,
        "explanation": why,
        "vessel": {"key": vessel, **VESSELS.get(vessel, VESSELS["container"])},
    }


def risk_array(hs, wind, mslp, dp24, t2m, sam, lat, vessel: str = "container"):
    """score() ile aynı formülün numpy vektör hâli (ızgara/animasyon için)."""
    import numpy as np
    v = VESSELS.get(vessel, VESSELS["container"])
    z = np.full(np.shape(hs), BIAS, dtype=float)
    z += np.clip(1.1 * (hs - v["hs_ref"]), -2.5, 5.0)
    z += np.clip(0.35 * (wind - v["wind_ref"]), -2.0, 4.0)
    z += np.nan_to_num(np.clip(0.22 * (-dp24 - 8.0), -0.8, 3.0))
    z += np.clip(0.06 * (985.0 - mslp), -0.6, 2.0)
    cold = np.maximum(0.0, SEA_WATER_FREEZE_C - t2m)
    z += np.clip(0.25 * cold * (wind / 15.0), 0.0, 2.5)
    if sam is not None:
        z += np.where(lat < -40, np.clip(0.35 * sam, -0.7, 1.0), 0.0)
    p = 1.0 / (1.0 + np.exp(-z))
    return np.where(np.isnan(hs), np.nan, p)
