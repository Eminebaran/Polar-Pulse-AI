"""Öncül olay modelini eğitir ve DÜRÜST doğrulama metrikleri üretir.

Hedef: t anında, sonraki 48 saat içinde Hs ≥ EŞİK (vars. 8 m) olacak mı?
Bölme: zamansal (eğitim ≤ 2019, test ≥ 2021; 2020 boşluk → sızıntı yok).
Kıyas: (1) kalıcılık: şu an Hs ≥ 6 m, (2) yalnız rüzgâr modeli.
Ek: olay başlangıcından kaç saat önce uyarı verildi (önceden uyarı süresi).

Kullanım:  python scripts/train_model.py [--threshold 8 --horizon 48]
Çıktı:    backend/data/model.joblib, backend/data/model_metrics.json
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.ml import FEATURES  # noqa: E402

TRAIN_DIR = ROOT / "data" / "training"
OUT = ROOT / "backend" / "data"

LABELS_TR = {"hs": "Dalga yüksekliği", "hs_d6": "Dalga eğilimi (6 sa)", "wind": "Rüzgâr",
             "wind_d6": "Rüzgâr eğilimi (6 sa)", "mslp": "Basınç", "dp12": "Basınç değişimi (12 sa)",
             "dp24": "Basınç değişimi (24 sa)", "t2m": "Hava sıcaklığı", "sam": "SAM indeksi",
             "month_sin": "Mevsim (sin)", "month_cos": "Mevsim (cos)"}


def load():
    frames = []
    for p in sorted(TRAIN_DIR.glob("*")):
        if p.suffix == ".parquet":
            frames.append(pd.read_parquet(p))
        elif p.suffix == ".csv":
            frames.append(pd.read_csv(p, index_col=0, parse_dates=True))
    if not frames:
        sys.exit("Eğitim verisi yok. Önce: python scripts/fetch_training.py")
    return frames


def build(df, thr, horizon):
    df = df.sort_index().copy()
    df["hs_d6"] = df.hs - df.hs.shift(6)
    df["wind_d6"] = df.wind - df.wind.shift(6)
    df["dp12"] = df.mslp - df.mslp.shift(12)
    df["dp24"] = df.mslp - df.mslp.shift(24)
    m = df.index.month
    df["month_sin"] = np.sin(2 * np.pi * m / 12)
    df["month_cos"] = np.cos(2 * np.pi * m / 12)
    fut = df.hs[::-1].rolling(horizon, min_periods=1).max()[::-1].shift(-1)
    df["y"] = (fut >= thr).astype(float)
    df.loc[fut.isna(), "y"] = np.nan
    return df.dropna(subset=["y", "hs"])


def lead_times(df, prob, alert_thr, thr):
    """Her olay başlangıcı için, başlangıçtan önceki 72 saatte uyarının ilk sürekli
    yandığı andan başlangıca kadar geçen süre (saat)."""
    hs = df.hs.values
    above = hs >= thr
    onsets = [i for i in range(24, len(hs)) if above[i] and not above[i - 24:i].any()]
    leads = []
    for i in onsets:
        lo = max(0, i - 72)
        win = prob[lo:i] >= alert_thr
        if not win.any() or not win[-1]:
            leads.append(0.0)
            continue
        k = len(win) - 1
        while k >= 0 and win[k]:
            k -= 1
        leads.append(float(len(win) - 1 - k))
    return onsets, leads


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--threshold", type=float, default=8.0)
    ap.add_argument("--horizon", type=int, default=48)
    ap.add_argument("--alert", type=float, default=0.5)
    a = ap.parse_args()

    data = pd.concat([build(d, a.threshold, a.horizon) for d in load()])
    yr = data.index.year
    tr, te = data[yr <= 2019], data[yr >= 2021]
    print(f"eğitim: {len(tr)} saat ({tr.y.mean():.1%} pozitif) | test: {len(te)} saat ({te.y.mean():.1%} pozitif)")

    model = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=31,
                                           l2_regularization=1.0, random_state=42)
    model.fit(tr[FEATURES], tr.y)
    p = model.predict_proba(te[FEATURES])[:, 1]

    wind_model = HistGradientBoostingClassifier(max_iter=200, random_state=42)
    wind_model.fit(tr[["wind"]], tr.y)
    p_wind = wind_model.predict_proba(te[["wind"]])[:, 1]
    p_persist = (te.hs >= 6).astype(float).values

    def summary(prob):
        pred = prob >= a.alert
        tp = (pred & (te.y == 1)).sum()
        fp = (pred & (te.y == 0)).sum()
        fn = (~pred & (te.y == 1)).sum()
        return {"auc": round(float(roc_auc_score(te.y, prob)), 3),
                "avg_precision": round(float(average_precision_score(te.y, prob)), 3),
                "brier": round(float(brier_score_loss(te.y, np.clip(prob, 0, 1))), 4),
                "hit_rate": round(float(tp / max(tp + fn, 1)), 3),
                "false_alarm_ratio": round(float(fp / max(tp + fp, 1)), 3)}

    res = {"polarpulse": summary(p), "wind_only": summary(p_wind), "persistence_hs6": summary(p_persist)}

    # Önceden uyarı süresi (nokta bazında hesapla)
    leads = {"polarpulse": [], "persistence_hs6": []}
    n_events = 0
    for name, g in te.groupby("point"):
        idx = te.point.values == name
        on, l1 = lead_times(g, p[idx], a.alert, a.threshold)
        _, l2 = lead_times(g, p_persist[idx], 0.5, a.threshold)
        n_events += len(on)
        leads["polarpulse"] += l1
        leads["persistence_hs6"] += l2
    lead = {k: {"median_h": float(np.median(v)) if v else None,
                "share_ge_24h": round(float(np.mean(np.array(v) >= 24)), 3) if v else None}
            for k, v in leads.items()}

    pi = permutation_importance(model, te[FEATURES].iloc[:20000], te.y.iloc[:20000],
                                n_repeats=5, random_state=0, scoring="roc_auc")
    imp = sorted([{"feature": f, "label": LABELS_TR.get(f, f), "importance": round(float(m), 4)}
                  for f, m in zip(FEATURES, pi.importances_mean)], key=lambda x: -x["importance"])

    sam_only = [x for x in imp if x["feature"] == "sam"]
    metrics = {
        "target": f"{a.horizon} saat içinde Hs ≥ {a.threshold} m",
        "split": "eğitim ≤ 2019, test ≥ 2021 (2020 tampon yıl)",
        "points": sorted(data.point.unique().tolist()),
        "n_train": int(len(tr)), "n_test": int(len(te)), "n_test_events": int(n_events),
        "alert_threshold": a.alert,
        "scores": res, "lead_time": lead, "feature_importance": imp,
        "sam_importance": sam_only[0]["importance"] if sam_only else None,
        "note": "Metrikler test yıllarında (eğitimde görülmeyen) hesaplanmıştır. "
                "Girdiler reanaliz olduğu için operasyonel tahmin başarısının üst sınırıdır.",
    }
    OUT.mkdir(parents=True, exist_ok=True)
    import joblib
    joblib.dump({"model": model, "features": FEATURES, "threshold": a.threshold,
                 "horizon": a.horizon}, OUT / "model.joblib")
    (OUT / "model_metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2),
                                            encoding="utf-8")
    print(json.dumps(metrics, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
