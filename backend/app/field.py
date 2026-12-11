"""Vaka verisi (zaman × enlem × boylam ızgarası) yükleme ve enterpolasyon.

Veri biçimi (backend/data/<case_id>.json):
{
  "meta": {"id", "title", "source", "lats", "lons", "times", ...},
  "vars": {"hs": [t][lat][lon], "wind": ..., "mslp": ..., "t2m": ...},
  "sam":  {"dates": ["YYYY-MM-DD"...], "values": [...]}
}
Boylamlar 0–360 aralığındadır.
"""
from __future__ import annotations

import bisect
import json
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def parse_time(s: str) -> datetime:
    s = s.replace("Z", "+00:00")
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def lon360(lon: float) -> float:
    return lon % 360.0


class CaseField:
    def __init__(self, raw: dict):
        self.raw = raw
        self.meta = raw["meta"]
        self.lats = np.array(self.meta["lats"], dtype=float)
        self.lons = np.array(self.meta["lons"], dtype=float)
        self.times = [parse_time(t) for t in self.meta["times"]]
        self.ts = np.array([t.timestamp() for t in self.times])
        self.vars = {k: np.array(v, dtype=float) for k, v in raw["vars"].items()}
        sam = raw.get("sam") or {}
        self.sam = {d: v for d, v in zip(sam.get("dates", []), sam.get("values", []))}
        # lats artan sırada olmalı
        if self.lats[0] > self.lats[-1]:
            self.lats = self.lats[::-1]
            self.vars = {k: v[:, ::-1, :] for k, v in self.vars.items()}

    # ---- konum/zaman indeksleri
    def _frac(self, axis: np.ndarray, x: float):
        if x < axis[0] or x > axis[-1]:
            return None
        i = int(np.searchsorted(axis, x, side="right") - 1)
        i = min(max(i, 0), len(axis) - 2)
        f = (x - axis[i]) / (axis[i + 1] - axis[i])
        return i, float(f)

    def time_index(self, when: datetime):
        return self._frac(self.ts, when.timestamp())

    def in_bounds(self, lat: float, lon: float, when: datetime) -> bool:
        return (self._frac(self.lats, lat) is not None and
                self._frac(self.lons, lon360(lon)) is not None and
                self.time_index(when) is not None)

    def sample(self, var: str, lat: float, lon: float, when: datetime):
        arr = self.vars.get(var)
        if arr is None:
            return None
        fy = self._frac(self.lats, lat)
        fx = self._frac(self.lons, lon360(lon))
        ft = self.time_index(when)
        if fy is None or fx is None or ft is None:
            return None
        (i, a), (j, b), (k, c) = fy, fx, ft

        def bil(tk):
            g = arr[tk]
            v = (g[i, j] * (1 - a) * (1 - b) + g[i + 1, j] * a * (1 - b) +
                 g[i, j + 1] * (1 - a) * b + g[i + 1, j + 1] * a * b)
            return v

        v = bil(k) * (1 - c) + bil(k + 1) * c
        return None if np.isnan(v) else float(v)

    def sam_at(self, when: datetime):
        if not self.sam:
            return None
        key = when.strftime("%Y-%m-%d")
        if key in self.sam:
            return self.sam[key]
        dates = sorted(self.sam)
        i = bisect.bisect_left(dates, key)
        i = min(max(i, 0), len(dates) - 1)
        return self.sam[dates[i]]

    def conditions(self, lat: float, lon: float, when: datetime) -> dict:
        from datetime import timedelta
        mslp = self.sample("mslp", lat, lon, when)
        prev = self.sample("mslp", lat, lon, when - timedelta(hours=24))
        return {
            "hs": self.sample("hs", lat, lon, when),
            "wind": self.sample("wind", lat, lon, when),
            "mslp": mslp,
            "dp24": (mslp - prev) if (mslp is not None and prev is not None) else None,
            "t2m": self.sample("t2m", lat, lon, when),
            "sam": self.sam_at(when),
            "lat": lat,
        }

    def frame(self, t_index: int, var: str):
        arr = self.vars[var][t_index]
        return [[None if np.isnan(v) else round(float(v), 2) for v in row] for row in arr]


def list_cases() -> list[dict]:
    out = []
    for p in sorted(DATA_DIR.glob("*.json")):
        try:
            with open(p, encoding="utf-8") as f:
                meta = json.load(f)["meta"]
            out.append({"id": meta["id"], "title": meta.get("title"), "source": meta.get("source")})
        except Exception:  # noqa: BLE001
            continue
    return out


@lru_cache(maxsize=8)
def load_case(case_id: str) -> CaseField:
    path = DATA_DIR / f"{case_id}.json"
    if not path.exists():
        raise FileNotFoundError(case_id)
    with open(path, encoding="utf-8") as f:
        return CaseField(json.load(f))
