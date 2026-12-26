import json
import sys
from pathlib import Path

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold, train_test_split

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
DATA_PATH = BASE_DIR / "data.json"
CUSTOM_DATA_PATH = BASE_DIR / "custom_data.json"
MODEL_PATH = BASE_DIR / "local.joblib"
METRICS_PATH = BASE_DIR / "metrics.txt"
FRONTEND_DIR = BASE_DIR.parent / "frontend"
PAGES_DIR = FRONTEND_DIR / "pages"

BOUNDS = [(1, 72), (10, 150), (0, 6), (0, 60)]
FEATURE_KEYS = ["months", "fee", "complaints", "inactive"]
POS_LABEL = "Higher risk"

config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
name, kind = (config["name"], config["kind"])
app = FastAPI(title=name)
app.mount("/static/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
app.mount("/static/dist", StaticFiles(directory=FRONTEND_DIR / "dist"), name="dist")

model = None
_dataset_cache = None
_insights_cache = None


class BatchRequest(BaseModel):
    rows: list[list[str]]


def active_data_path() -> Path:
    return CUSTOM_DATA_PATH if CUSTOM_DATA_PATH.exists() else DATA_PATH


def load_dataset():
    global _dataset_cache
    if _dataset_cache is None:
        raw = json.loads(active_data_path().read_text(encoding="utf-8"))
        X = np.array([row[0] for row in raw], dtype=float)
        y = np.array([row[1] for row in raw])
        _dataset_cache = (X, y)
    return _dataset_cache


def get_model():
    global model
    if model is None:
        if not MODEL_PATH.exists():
            train()
        model = joblib.load(MODEL_PATH)
    return model


def train():
    global model, _dataset_cache, _insights_cache
    X_raw, y_raw = map(list, zip(*json.loads(active_data_path().read_text(encoding="utf-8"))))
    clf = RandomForestClassifier(n_estimators=60, random_state=42)
    A, B, C, D = train_test_split(X_raw, y_raw, test_size=0.2, random_state=42)
    clf.fit(A, C)
    pred = clf.predict(B)
    score = accuracy_score(D, pred)
    report = f"Accuracy {score:.4f} • {len(A)} training / {len(B)} test"
    print(name, report)
    METRICS_PATH.write_text(report, encoding="utf-8")
    joblib.dump(clf, MODEL_PATH)
    model = clf
    _dataset_cache = None
    _insights_cache = None


def parse_and_validate(values: list[str]) -> list[int]:
    if len(values) != len(BOUNDS):
        raise ValueError("Expected 4 values.")
    cleaned = [str(s).strip() for s in values]
    if not all(cleaned):
        raise ValueError("All fields are required.")
    if not all(len(s) <= 12000 for s in cleaned):
        raise ValueError("Input too long.")
    nums = []
    for raw, (lo, hi) in zip(cleaned, BOUNDS):
        try:
            fval = float(raw)
        except ValueError as exc:
            raise ValueError(f"Invalid number: {raw}") from exc
        if not fval.is_integer():
            raise ValueError(f"Must be a whole number: {raw}")
        ival = int(fval)
        if not (lo <= ival <= hi):
            raise ValueError(f"Value {ival} outside allowed range {lo}-{hi}.")
        nums.append(ival)
    return nums


def pos_class_index(clf) -> int:
    classes = list(clf.classes_)
    return classes.index(POS_LABEL) if POS_LABEL in classes else len(classes) - 1


def predict(x):
    clf = get_model()
    return str(clf.predict([x])[0])


def risk_band_for(prob: float) -> str:
    if prob >= 0.72:
        return "High"
    if prob >= 0.5:
        return "Elevated"
    if prob >= 0.3:
        return "Moderate"
    return "Low"


def build_recommendations(nums: list[int], prob: float) -> list[dict]:
    months, fee, complaints, inactive = nums
    recs = []
    if complaints >= 3:
        recs.append(
            {
                "priority": "high",
                "title": "Escalate complaint resolution",
                "detail": f"{complaints} recent complaints signal active friction. Assign a senior support follow-up and close open loops.",
            }
        )
    if inactive >= 25:
        recs.append(
            {
                "priority": "high",
                "title": "Trigger re-engagement outreach",
                "detail": f"{inactive} inactive days indicates disengagement. Send a short check-in or guided product walkthrough.",
            }
        )
    if fee >= 95 and (complaints >= 2 or inactive >= 20):
        recs.append(
            {
                "priority": "medium",
                "title": "Review plan fit and pricing",
                "detail": f"At ${fee}/month with warning signals, consider offering a tailored tier check or temporary retention credit.",
            }
        )
    if months <= 6 and prob >= 0.45:
        recs.append(
            {
                "priority": "medium",
                "title": "Reinforce early onboarding",
                "detail": f"With only {months} months subscribed, early churn risk is sensitive to setup success. Schedule a quick value review.",
            }
        )
    if months >= 36 and prob >= 0.5:
        recs.append(
            {
                "priority": "medium",
                "title": "Protect long-term account value",
                "detail": f"Account has {months} months tenure. Personal executive outreach can recover loyalty before renewal.",
            }
        )
    if not recs:
        if prob >= 0.5:
            recs.append(
                {
                    "priority": "medium",
                    "title": "Schedule proactive account check-in",
                    "detail": "Combined signals cross the higher-risk threshold. Confirm satisfaction ahead of the next billing cycle.",
                }
            )
        else:
            recs.append(
                {
                    "priority": "low",
                    "title": "Maintain standard cadence",
                    "detail": "No urgent risk drivers flagged. Continue routine customer updates and monitor for sudden inactivity.",
                }
            )
    return recs


def _downsample_curve(xs, ys, max_points=60):
    n = len(xs)
    if n <= max_points:
        idxs = list(range(n))
    else:
        idxs = sorted({int(round(i)) for i in np.linspace(0, n - 1, max_points)})
    return [{"x": round(float(xs[i]), 4), "y": round(float(ys[i]), 4)} for i in idxs]


def _compute_segment_rates(X: np.ndarray, y_bin: np.ndarray) -> dict:
    specs = {
        "complaints": (
            0,
            2,
            [
                ("0 tickets", 0, 0),
                ("1-2 tickets", 1, 2),
                ("3-4 tickets", 3, 4),
                ("5-6 tickets", 5, 6),
            ],
        ),
        "inactive": (
            0,
            3,
            [
                ("0-14 days", 0, 14),
                ("15-29 days", 15, 29),
                ("30-44 days", 30, 44),
                ("45-60 days", 45, 60),
            ],
        ),
        "fee": (
            0,
            1,
            [
                ("$10-$49", 10, 49),
                ("$50-$99", 50, 99),
                ("$100-$150", 100, 150),
            ],
        ),
        "months": (
            0,
            0,
            [
                ("1-12 mo", 1, 12),
                ("13-36 mo", 13, 36),
                ("37-72 mo", 37, 72),
            ],
        ),
    }
    out = {}
    for key, (_, col_idx, bins) in specs.items():
        col = X[:, col_idx]
        entries = []
        for label, lo, hi in bins:
            mask = (col >= lo) & (col <= hi)
            cnt = int(np.sum(mask))
            churn_cnt = int(np.sum(y_bin[mask])) if cnt else 0
            rate = float(churn_cnt / cnt) if cnt else 0.0
            avg_fee = float(np.mean(X[mask, 1])) if cnt else 0.0
            entries.append(
                {
                    "label": label,
                    "count": cnt,
                    "churn_count": churn_cnt,
                    "churn_rate": round(rate, 4),
                    "avg_fee": round(avg_fee, 1),
                }
            )
        out[key] = entries
    return out


def build_insights() -> dict:
    global _insights_cache
    if _insights_cache is not None:
        return _insights_cache

    clf = get_model()
    X, y = load_dataset()
    y_all_bin = (y == POS_LABEL).astype(int)
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )
    y_pred = clf.predict(X_test)
    p_idx = pos_class_index(clf)
    y_prob = clf.predict_proba(X_test)[:, p_idx]
    y_true_bin = (y_test == POS_LABEL).astype(int)
    y_pred_bin = (y_pred == POS_LABEL).astype(int)

    cm = confusion_matrix(y_true_bin, y_pred_bin, labels=[0, 1])
    tn, fp, fn, tp = (int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1]))

    brier = float(brier_score_loss(y_true_bin, y_prob))
    avg_prec = float(average_precision_score(y_true_bin, y_prob))

    # ROC & PR curves
    fpr_arr, tpr_arr, _ = roc_curve(y_true_bin, y_prob)
    roc_points = _downsample_curve(fpr_arr, tpr_arr, max_points=60)

    pr_prec, pr_rec, _ = precision_recall_curve(y_true_bin, y_prob)
    pr_points = _downsample_curve(pr_rec[::-1], pr_prec[::-1], max_points=60)

    # Threshold sweep (0.10 to 0.90)
    test_fees = X_test[:, 1]
    thresholds = []
    for t in np.round(np.arange(0.10, 0.91, 0.05), 2):
        pred_t = (y_prob >= t).astype(int)
        cm_t = confusion_matrix(y_true_bin, pred_t, labels=[0, 1])
        tn_t, fp_t, fn_t, tp_t = (
            int(cm_t[0, 0]),
            int(cm_t[0, 1]),
            int(cm_t[1, 0]),
            int(cm_t[1, 1]),
        )
        thresholds.append(
            {
                "threshold": float(t),
                "accuracy": round(float(accuracy_score(y_true_bin, pred_t)), 4),
                "precision": round(float(precision_score(y_true_bin, pred_t, zero_division=0)), 4),
                "recall": round(float(recall_score(y_true_bin, pred_t, zero_division=0)), 4),
                "f1": round(float(f1_score(y_true_bin, pred_t, zero_division=0)), 4),
                "fpr": round(float(fp_t / (fp_t + tn_t)) if (fp_t + tn_t) else 0.0, 4),
                "flagged": int(np.sum(pred_t)),
                "tn": tn_t,
                "fp": fp_t,
                "fn": fn_t,
                "tp": tp_t,
                "revenue_caught": int(round(float(np.sum(test_fees[(pred_t == 1) & (y_true_bin == 1)])))),
                "revenue_missed": int(round(float(np.sum(test_fees[(pred_t == 0) & (y_true_bin == 1)])))),
                "revenue_false_alarm": int(round(float(np.sum(test_fees[(pred_t == 1) & (y_true_bin == 0)])))),
            }
        )

    best_f1_row = max(thresholds, key=lambda r: (r["f1"], -abs(r["threshold"] - 0.5)))

    # Probability calibration (5 bins for stable 160-row test split)
    calibration = []
    bin_edges = np.linspace(0.0, 1.0, 6)
    for bi in range(5):
        lo, hi = float(bin_edges[bi]), float(bin_edges[bi + 1])
        mask = (y_prob >= lo) & (y_prob <= hi if bi == 4 else y_prob < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            continue
        calibration.append(
            {
                "label": f"{int(lo * 100)}-{int(hi * 100)}%",
                "count": cnt,
                "mean_pred": round(float(np.mean(y_prob[mask])), 4),
                "actual_rate": round(float(np.mean(y_true_bin[mask])), 4),
            }
        )

    # 5-fold stratified cross-validation
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_folds = []
    cv_accs, cv_aucs, cv_f1s = [], [], []
    for fold_i, (tr_idx, va_idx) in enumerate(skf.split(X, y_all_bin), start=1):
        fold_clf = RandomForestClassifier(n_estimators=60, random_state=42)
        fold_clf.fit(X[tr_idx], y[tr_idx])
        fp_idx = pos_class_index(fold_clf)
        f_pred = (fold_clf.predict(X[va_idx]) == POS_LABEL).astype(int)
        f_prob = fold_clf.predict_proba(X[va_idx])[:, fp_idx]
        acc_f = float(accuracy_score(y_all_bin[va_idx], f_pred))
        auc_f = float(roc_auc_score(y_all_bin[va_idx], f_prob))
        f1_f = float(f1_score(y_all_bin[va_idx], f_pred, zero_division=0))
        cv_accs.append(acc_f)
        cv_aucs.append(auc_f)
        cv_f1s.append(f1_f)
        cv_folds.append(
            {
                "fold": fold_i,
                "accuracy": round(acc_f, 4),
                "roc_auc": round(auc_f, 4),
                "f1": round(f1_f, 4),
            }
        )

    # Segment churn rates from full dataset
    segments = _compute_segment_rates(X, y_all_bin)

    # 2D risk heatmap: Complaints (0-6) x Inactive Days (6 buckets)
    medians = [float(np.median(X_train[:, i])) for i in range(len(BOUNDS))]
    inactive_buckets = [
        ("0-9", 0, 9, 5),
        ("10-19", 10, 19, 15),
        ("20-29", 20, 29, 25),
        ("30-39", 30, 39, 35),
        ("40-49", 40, 49, 45),
        ("50-60", 50, 60, 55),
    ]
    model_grid_inputs = []
    heatmap_actual = []
    for c_val in range(7):
        row_actual = []
        for _, lo_i, hi_i, mid_i in inactive_buckets:
            model_grid_inputs.append([medians[0], medians[1], float(c_val), float(mid_i)])
            mask = (X[:, 2] == c_val) & (X[:, 3] >= lo_i) & (X[:, 3] <= hi_i)
            cnt = int(np.sum(mask))
            row_actual.append(
                {
                    "count": cnt,
                    "rate": round(float(np.mean(y_all_bin[mask])), 4) if cnt else None,
                }
            )
        heatmap_actual.append(row_actual)

    grid_probs = clf.predict_proba(np.array(model_grid_inputs, dtype=float))[:, p_idx]
    heatmap_model = []
    for r_idx in range(7):
        row = [round(float(grid_probs[r_idx * 6 + c_idx]), 4) for c_idx in range(6)]
        heatmap_model.append(row)

    feature_stats = []
    importances = clf.feature_importances_
    for i, label in enumerate(config["fields"]):
        col = X[:, i]
        lo, hi = BOUNDS[i]
        feature_stats.append(
            {
                "key": FEATURE_KEYS[i],
                "label": label,
                "importance": round(float(importances[i]), 4),
                "min": int(col.min()),
                "median": round(float(np.median(col)), 1),
                "mean": round(float(col.mean()), 1),
                "max": int(col.max()),
                "bound_min": lo,
                "bound_max": hi,
            }
        )

    label_counts = {
        "Lower risk": int(np.sum(y == "Lower risk")),
        "Higher risk": int(np.sum(y == "Higher risk")),
    }

    # Dynamic key takeaways grounded strictly in computed data
    top_feat = max(feature_stats, key=lambda f: f["importance"])
    c_segs = segments["complaints"]
    i_segs = segments["inactive"]
    base_rate = float(np.mean(y_all_bin))
    findings = [
        {
            "title": f"Strongest driver: {top_feat['label']}",
            "detail": f"Accounts for {top_feat['importance'] * 100:.1f}% of total split importance across the 60 decision trees.",
        },
        {
            "title": "Complaint escalation signal",
            "detail": (
                f"Accounts with {c_segs[-1]['label']} churn at {c_segs[-1]['churn_rate'] * 100:.1f}% "
                f"vs. {c_segs[0]['churn_rate'] * 100:.1f}% for {c_segs[0]['label']} "
                f"(overall dataset rate: {base_rate * 100:.1f}%)."
            ),
        },
        {
            "title": "Inactivity cliff",
            "detail": (
                f"Accounts inactive {i_segs[-1]['label']} churn at {i_segs[-1]['churn_rate'] * 100:.1f}% "
                f"compared with {i_segs[0]['churn_rate'] * 100:.1f}% at {i_segs[0]['label']}."
            ),
        },
        {
            "title": "Cross-validation stability",
            "detail": (
                f"5-fold stratified accuracy averages {np.mean(cv_accs) * 100:.1f}% "
                f"(+/- {np.std(cv_accs) * 100:.1f}%) and ROC-AUC averages {np.mean(cv_aucs):.3f} "
                f"(+/- {np.std(cv_aucs):.3f})."
            ),
        },
        {
            "title": f"Best F1 threshold: {best_f1_row['threshold']:.2f}",
            "detail": (
                f"Moving the decision cutoff to {best_f1_row['threshold']:.2f} achieves F1 "
                f"{best_f1_row['f1']:.3f} (recall {best_f1_row['recall'] * 100:.1f}%, "
                f"precision {best_f1_row['precision'] * 100:.1f}%)."
            ),
        },
        {
            "title": f"Probability calibration (Brier {brier:.3f})",
            "detail": "Lower Brier score means more reliable probabilities (0.000 is perfect, 0.250 is random guessing on balanced data).",
        },
    ]

    _insights_cache = {
        "train_size": int(len(X_train)),
        "test_size": int(len(X_test)),
        "total_samples": int(len(X)),
        "n_estimators": int(getattr(clf, "n_estimators", 60)),
        "base_rate": round(base_rate, 4),
        "metrics": {
            "accuracy": round(float(accuracy_score(y_true_bin, y_pred_bin)), 4),
            "precision": round(float(precision_score(y_true_bin, y_pred_bin, zero_division=0)), 4),
            "recall": round(float(recall_score(y_true_bin, y_pred_bin, zero_division=0)), 4),
            "f1": round(float(f1_score(y_true_bin, y_pred_bin, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_true_bin, y_prob)), 4),
            "avg_precision": round(avg_prec, 4),
            "brier_score": round(brier, 4),
        },
        "confusion": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "label_counts": label_counts,
        "features": feature_stats,
        "medians": medians,
        "curves": {"roc": roc_points, "pr": pr_points},
        "thresholds": thresholds,
        "best_f1_threshold": best_f1_row["threshold"],
        "calibration": calibration,
        "cv": {
            "folds": cv_folds,
            "mean_accuracy": round(float(np.mean(cv_accs)), 4),
            "std_accuracy": round(float(np.std(cv_accs)), 4),
            "mean_roc_auc": round(float(np.mean(cv_aucs)), 4),
            "std_roc_auc": round(float(np.std(cv_aucs)), 4),
            "mean_f1": round(float(np.mean(cv_f1s)), 4),
            "std_f1": round(float(np.std(cv_f1s)), 4),
        },
        "segments": segments,
        "heatmap": {
            "x_labels": [b[0] for b in inactive_buckets],
            "y_labels": [str(c) for c in range(7)],
            "model": heatmap_model,
            "actual": heatmap_actual,
        },
        "findings": findings,
    }
    return _insights_cache


def serve_page(filename: str) -> HTMLResponse:
    return HTMLResponse((PAGES_DIR / filename).read_text(encoding="utf-8"))


@app.get("/")
@app.get("/studio")
def home():
    return serve_page("index.html")


@app.get("/batch")
def batch_page():
    return serve_page("batch.html")


@app.get("/insights")
def insights_page():
    return serve_page("insights.html")


@app.get("/watchlist")
def watchlist_page():
    return serve_page("watchlist.html")


@app.get("/guide")
def guide_page():
    return serve_page("guide.html")


@app.get("/config")
def settings():
    return dict(
        config,
        metrics=METRICS_PATH.read_text(encoding="utf-8"),
        bounds=BOUNDS,
    )


@app.post("/run")
def run(values: list[str]):
    try:
        nums = parse_and_validate(values)
        result = predict(nums)
        return dict(result=result, notes=[], rows=[])
    except ValueError:
        raise HTTPException(422, "Check input format and valid ranges.")


@app.post("/analyze")
def analyze(values: list[str]):
    try:
        nums = parse_and_validate(values)
    except ValueError as exc:
        raise HTTPException(422, str(exc))

    clf = get_model()
    insights = build_insights()
    p_idx = pos_class_index(clf)
    medians = insights["medians"]

    # Current + baseline + 4 single-feature baseline-replacement probes in one call
    probes = [nums, medians]
    for i in range(len(BOUNDS)):
        alt = list(nums)
        alt[i] = medians[i]
        probes.append(alt)

    probs = clf.predict_proba(np.array(probes, dtype=float))[:, p_idx]
    prob = float(probs[0])
    baseline_prob = float(probs[1])
    pred_label = str(clf.predict([nums])[0])

    impacts = []
    for i, label in enumerate(config["fields"]):
        without_feature = float(probs[2 + i])
        delta = prob - without_feature
        impacts.append(
            {
                "key": FEATURE_KEYS[i],
                "label": label,
                "value": nums[i],
                "median": round(medians[i], 1),
                "delta": round(delta, 4),
            }
        )

    # Sensitivity curves across each feature's full valid range
    sensitivity = {}
    curve_inputs = []
    curve_meta = []
    for i, (lo, hi) in enumerate(BOUNDS):
        span = hi - lo
        if span <= 12:
            grid = list(range(lo, hi + 1))
        else:
            raw_pts = np.linspace(lo, hi, 16)
            grid = sorted({int(round(p)) for p in raw_pts})
        for val in grid:
            row = list(nums)
            row[i] = val
            curve_inputs.append(row)
            curve_meta.append((FEATURE_KEYS[i], val))

    curve_probs = clf.predict_proba(np.array(curve_inputs, dtype=float))[:, p_idx]
    for (key, val), p in zip(curve_meta, curve_probs):
        sensitivity.setdefault(key, []).append(
            {"x": int(val), "p": round(float(p), 4)}
        )

    return {
        "values": nums,
        "result": pred_label,
        "probability": round(prob, 4),
        "baseline_probability": round(baseline_prob, 4),
        "risk_band": risk_band_for(prob),
        "impacts": impacts,
        "sensitivity": sensitivity,
        "recommendations": build_recommendations(nums, prob),
    }


@app.post("/batch")
def batch(payload: BatchRequest):
    if not payload.rows:
        raise HTTPException(422, "Provide at least one customer row.")
    if len(payload.rows) > 500:
        raise HTTPException(422, "Maximum 500 rows per batch.")

    clf = get_model()
    p_idx = pos_class_index(clf)

    valid_rows = []
    valid_indices = []
    errors = []

    for idx, raw_row in enumerate(payload.rows):
        try:
            nums = parse_and_validate(raw_row)
            valid_rows.append(nums)
            valid_indices.append(idx)
        except ValueError as exc:
            errors.append({"row": idx + 1, "raw": raw_row, "error": str(exc)})

    results = []
    histogram = [0] * 10
    higher_count = 0
    revenue_at_risk = 0
    prob_sum = 0.0

    if valid_rows:
        arr = np.array(valid_rows, dtype=float)
        preds = clf.predict(arr)
        probs = clf.predict_proba(arr)[:, p_idx]

        for row_idx, nums, label, prob in zip(valid_indices, valid_rows, preds, probs):
            p = float(prob)
            lbl = str(label)
            is_high = lbl == POS_LABEL
            if is_high:
                higher_count += 1
                revenue_at_risk += nums[1]
            prob_sum += p
            bin_i = min(9, int(p * 10))
            histogram[bin_i] += 1
            results.append(
                {
                    "id": row_idx + 1,
                    "values": nums,
                    "result": lbl,
                    "probability": round(p, 4),
                    "risk_band": risk_band_for(p),
                }
            )

    total_valid = len(results)
    return {
        "results": results,
        "errors": errors,
        "summary": {
            "total": len(payload.rows),
            "scored": total_valid,
            "invalid": len(errors),
            "higher_risk": higher_count,
            "lower_risk": total_valid - higher_count,
            "avg_probability": round(prob_sum / total_valid, 4) if total_valid else 0.0,
            "revenue_at_risk": revenue_at_risk,
        },
        "histogram": histogram,
    }


@app.get("/static/favicon.svg")
@app.get("/favicon.ico")
def favicon():
    return FileResponse(FRONTEND_DIR / "favicon.svg", media_type="image/svg+xml")


@app.get("/api/insights")
def insights():
    data = build_insights()
    return dict(data, dataset_source="custom" if CUSTOM_DATA_PATH.exists() else "default")


@app.post("/retrain")
def retrain(payload: BatchRequest):
    if len(payload.rows) > 5000:
        raise HTTPException(422, "Maximum 5000 training rows.")
    pos_tokens = {"higher risk", "1", "yes", "true", "churn", "churned"}
    neg_tokens = {"lower risk", "0", "no", "false", "retained", "stay"}
    dataset = []
    skipped = 0
    for raw in payload.rows:
        if len(raw) < 5:
            skipped += 1
            continue
        try:
            nums = parse_and_validate(raw[:4])
        except ValueError:
            skipped += 1
            continue
        lbl = str(raw[4]).strip().lower()
        if lbl in pos_tokens:
            dataset.append([nums, POS_LABEL])
        elif lbl in neg_tokens:
            dataset.append([nums, "Lower risk"])
        else:
            skipped += 1
    labels_seen = {row[1] for row in dataset}
    if len(dataset) < 20 or len(labels_seen) < 2:
        raise HTTPException(
            422,
            "Need at least 20 valid rows with both Higher risk and Lower risk labels.",
        )
    CUSTOM_DATA_PATH.write_text(json.dumps(dataset), encoding="utf-8")
    train()
    return {
        "source": "custom",
        "rows_used": len(dataset),
        "skipped": skipped,
        "metrics": METRICS_PATH.read_text(encoding="utf-8"),
        "insights": dict(build_insights(), dataset_source="custom"),
    }


@app.post("/retrain/reset")
def retrain_reset():
    if CUSTOM_DATA_PATH.exists():
        CUSTOM_DATA_PATH.unlink()
    train()
    return {
        "source": "default",
        "metrics": METRICS_PATH.read_text(encoding="utf-8"),
        "insights": dict(build_insights(), dataset_source="default"),
    }


if __name__ == "__main__":
    if "train" in sys.argv:
        train()
    else:
        import uvicorn

        if not MODEL_PATH.exists():
            train()
        uvicorn.run(
            app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8765
        )
