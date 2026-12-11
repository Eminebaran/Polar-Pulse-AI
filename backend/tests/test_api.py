from fastapi.testclient import TestClient

from app.main import app
from app.risk import Conditions, score

c = TestClient(app)


def test_health():
    r = c.get("/health").json()
    assert r["ok"] and any(x["id"] == "campbell-2018" for x in r["cases"])


def test_score_monotonic_in_waves():
    lo = score(Conditions(hs=2, wind=8), "container")["risk"]
    hi = score(Conditions(hs=12, wind=25), "container")["risk"]
    assert hi > lo and hi > 0.65 and lo < 0.35


def test_fishing_more_sensitive():
    x = Conditions(hs=5, wind=17)
    assert score(x, "fishing")["risk"] > score(x, "bulk")["risk"]


def test_contributions_explain():
    r = c.post("/risk/score", json={"hs": 9, "wind": 24, "dp24": -20, "vessel": "container"}).json()
    keys = {x["key"] for x in r["contributions"]}
    assert {"hs", "wind", "dp24"} <= keys and r["explanation"]


def test_frame_and_point():
    m = c.get("/case/campbell-2018").json()["meta"]
    fr = c.get("/case/campbell-2018/frame", params={"t": 40}).json()
    assert len(fr["values"]) == len(m["lats"]) and len(fr["risk"][0]) == len(m["lons"])
    pt = c.get("/case/campbell-2018/point",
               params={"lat": -52.76, "lon": 169.04, "time": "2018-05-08T09:00Z"}).json()
    assert pt["conditions"]["hs"] > 5


def test_decide():
    r = c.post("/case/campbell-2018/decide",
               json={"route": "bluff-campbell", "depart": "2018-05-07T00:00Z"}).json()
    assert r["options"] and r["recommendation"]["action"]


def test_model_metrics_missing_ok():
    assert c.get("/model/metrics").status_code == 200
