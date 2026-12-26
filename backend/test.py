from fastapi.testclient import TestClient

from app import app, config, name, train

train()
with TestClient(app) as c:
    for route in ["/", "/studio", "/batch", "/insights", "/watchlist", "/guide"]:
        assert c.get(route).status_code == 200, f"failed route {route}"

    for asset in ["favicon.svg", "css/styles.css", "dist/app.min.js"]:
        assert c.get(f"/static/{asset}").status_code == 200, f"missing asset {asset}"

    assert c.get("/static/js/studio.js").status_code == 404
    assert c.get("/favicon.ico").status_code == 200

    assert c.get("/config").json()["name"] == name
    assert c.post("/run", json=[""]).status_code == 422

    sample = [str(s) for s in config["sample"]]
    r = c.post("/run", json=sample)
    assert r.status_code == 200, r.text
    assert r.json()["result"]

    a = c.post("/analyze", json=["69", "92", "5", "52"])
    assert a.status_code == 200, a.text
    ad = a.json()
    assert 0 <= ad["probability"] <= 1 and len(ad["impacts"]) == 4

    b = c.post("/batch", json={"rows": [["48", "45", "0", "2"], ["99", "50", "1", "10"]]})
    assert b.status_code == 200, b.text
    assert b.json()["summary"]["scored"] == 1
    assert b.json()["summary"]["invalid"] == 1

    ins = c.get("/api/insights")
    assert ins.status_code == 200, ins.text
    assert "roc_auc" in ins.json()["metrics"]
    assert ins.json()["dataset_source"] == "default"

    # Retrain validation + custom retrain + reset back to default dataset
    assert c.post("/retrain", json={"rows": [["12", "55", "2", "17", "1"]]}).status_code == 422
    custom_rows = [["48", "45", "0", "2", "0"]] * 12 + [["69", "92", "5", "52", "1"]] * 12
    rt = c.post("/retrain", json={"rows": custom_rows})
    assert rt.status_code == 200, rt.text
    assert rt.json()["source"] == "custom" and rt.json()["rows_used"] == 24
    rs = c.post("/retrain/reset")
    assert rs.status_code == 200, rs.text
    assert rs.json()["source"] == "default"

    print(name, "tests passed:", r.json()["result"], "| high-risk prob:", ad["probability"])
