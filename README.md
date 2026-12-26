# ChurnGuard

Local subscription cancellation risk ("churn") workbench. No external AI service, API key, or GPU required.

## Structure

```text
ChurnGuard/
├── backend/
│   ├── app.py              FastAPI routes, training, inference, and analytics
│   ├── config.json         Labels, sample values, and source disclosure
│   ├── data.json           800 synthetic training/test examples
│   ├── metrics.txt         Last recorded accuracy report
│   ├── requirements.txt    Python dependencies
│   └── test.py             Route, static asset, validation, and model tests
└── frontend/
    ├── pages/
    │   ├── index.html      /          (Studio)
    │   ├── batch.html      /batch     (Batch CSV scoring)
    │   ├── insights.html   /insights  (Model insights & evaluation)
    │   ├── watchlist.html  /watchlist (Saved watchlist)
    │   └── guide.html      /guide     (About & how to use)
    ├── css/
    │   └── styles.css      Shared stylesheet (light/dark themes + textures)
    └── js/
        ├── shared.js       Shared sidebar, footer, tour, theme, and helpers
        ├── studio.js       Studio page logic
        ├── batch.js        Batch CSV page logic
        ├── insights.js     Insights page logic
        ├── watchlist.js    Watchlist page logic
        └── guide.js        Guide page logic
```

## Start locally

Run from the project root with Python 3.12:

```powershell
python -m venv .venv
.venv\Scripts\activate.bat
python -m pip install -r backend/requirements.txt
python frontend/build.py
python backend/app.py train
python backend/test.py
python backend/app.py 8801
```

Open http://127.0.0.1:8801/ (API schema at http://127.0.0.1:8801/docs). Stop with `Ctrl+C`.

## Page & API routes

- Pages: `/`, `/batch`, `/insights`, `/watchlist`, `/guide`
- `GET /config` — app metadata, bounds, and metrics
- `POST /run` — returns `{result, notes, rows}` for a 4-string JSON array
- `POST /analyze` — returns probability, risk band, feature impacts, sensitivity curves, and recommendations
- `POST /batch` — scores up to 500 customer rows (`{"rows": [[...]]}`)
- `GET /api/insights` — test-split metrics, ROC/PR/calibration curves, 5-fold CV, segments, and risk heatmap

## Data note

Synthetic teaching examples only (`backend/data.json`, 800 rows: 640 train / 160 test). Metrics do not measure real-world performance.
