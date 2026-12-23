import ast, base64, io, json, random, re, sys, math
from pathlib import Path
from PIL import Image, ImageDraw
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.model_selection import train_test_split, GroupShuffleSplit
from sklearn.metrics import accuracy_score, mean_absolute_error
import joblib

config = json.loads(Path("config.json").read_text(encoding="utf-8"))
name, kind = (config["name"], config["kind"])
app = FastAPI()
model = None


def train():
    X, y = map(list, zip(*json.loads(Path("data.json").read_text(encoding="utf-8"))))
    cls = RandomForestRegressor if kind == "number" else RandomForestClassifier
    clf = cls(n_estimators=60, random_state=42)
    A, B, C, D = train_test_split(X, y, test_size=0.2, random_state=42)
    clf.fit(A, C)
    pred = clf.predict(B)
    label, score = (
        ("MAE", mean_absolute_error(D, pred))
        if kind == "number"
        else ("Accuracy", accuracy_score(D, pred))
    )
    report = f"{label} {score:.4f} • {len(A)} training / {len(B)} test"
    print(name, report)
    Path("metrics.txt").write_text(report, encoding="utf-8")
    joblib.dump(clf, "local.joblib")


def predict(x):
    global model
    if model is None:
        model = joblib.load("local.joblib")
    if kind == "text" and model[0].transform([x]).nnz == 0:
        return "Unknown — review manually"
    p = model.predict([x])[0]
    return f"{p:,.2f} " + config["unit"] if kind == "number" else str(p)


@app.get("/")
def home():
    return HTMLResponse(Path("index.html").read_text(encoding="utf-8"))


@app.get("/config")
def settings():
    return dict(config, metrics=Path("metrics.txt").read_text(encoding="utf-8"))


@app.post("/run")
def run(values: list[str]):
    try:
        v = [s.strip() for s in values]
        if not (len(v) == len(config["fields"]) and all(v)):
            raise ValueError
        if not all((len(s) <= (3000000 if kind == "image" else 12000) for s in v)):
            raise ValueError
        a = v[0]
        notes = []
        rows = []
        bounds = [(1, 72), (10, 150), (0, 6), (0, 60)]
        nums = list(map(int, v[-len(bounds) :]))
        if not all((lo <= n <= hi for n, (lo, hi) in zip(nums, bounds))):
            raise ValueError
        result = predict(nums[1:] if name == "QuickServe" else nums)
        return dict(result=result, notes=notes, rows=rows)
    except (
        AssertionError,
        ValueError,
        OverflowError,
        OSError,
        SyntaxError,
        RecursionError,
        Image.DecompressionBombError,
    ):
        raise HTTPException(422, "Check input format and valid ranges.")


if __name__ == "__main__":
    if "train" in sys.argv:
        train()
    else:
        import uvicorn

        if not Path("local.joblib").exists():
            train()
        uvicorn.run(
            app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8765
        )
