import {
  $, $$, el, showToast, fmtPct, colorForProb, downloadCsv, initShell
} from "/static/js/shared.js";

let insightsData = null;
let insightsLoaded = false;
let activeThreshold = 0.50;
let activeSegment = "complaints";
let activeHeatmapMode = "model";

    /* Insights */
    function renderLineMetricSvg(svgId, points, xLabel, yLabel, baseline, marker) {
      const svg = $(svgId);
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs) => {
        const n = document.createElementNS(NS, tag);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
        return n;
      };
      const W = 420, H = 220;
      const pad = { l: 42, r: 16, t: 14, b: 34 };
      const cw = W - pad.l - pad.r;
      const ch = H - pad.t - pad.b;
      const xPos = (v) => pad.l + v * cw;
      const yPos = (v) => pad.t + (1 - v) * ch;

      svg.replaceChildren();
      [0, 0.25, 0.5, 0.75, 1].forEach((t) => {
        svg.append(mk("line", { x1: pad.l, x2: W - pad.r, y1: yPos(t), y2: yPos(t), stroke: "var(--border)", "stroke-width": 1 }));
        const yl = mk("text", { x: pad.l - 7, y: yPos(t) + 3.5, "text-anchor": "end", "font-size": 10, fill: "var(--ink-muted)" });
        yl.textContent = Math.round(t * 100) + "%";
        svg.append(yl);
        if (t === 0 || t === 0.5 || t === 1) {
          const xl = mk("text", { x: xPos(t), y: H - 18, "text-anchor": t === 0 ? "start" : t === 1 ? "end" : "middle", "font-size": 10, fill: "var(--ink-muted)" });
          xl.textContent = Math.round(t * 100) + "%";
          svg.append(xl);
        }
      });

      const axLbl = mk("text", { x: pad.l + cw / 2, y: H - 3, "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink-muted)" });
      axLbl.textContent = xLabel + "  /  Y: " + yLabel;
      svg.append(axLbl);

      if (baseline) {
        svg.append(mk("line", {
          x1: xPos(baseline.x1), y1: yPos(baseline.y1),
          x2: xPos(baseline.x2), y2: yPos(baseline.y2),
          stroke: "var(--ink-soft)", "stroke-dasharray": "4 4", "stroke-width": 1.2
        }));
      }

      if (points.length > 0) {
        const d = points.map((p, i) => (i === 0 ? "M" : "L") + xPos(p.x).toFixed(1) + " " + yPos(p.y).toFixed(1)).join(" ");
        const area = d + " L" + xPos(points[points.length - 1].x).toFixed(1) + " " + yPos(0) + " L" + xPos(points[0].x).toFixed(1) + " " + yPos(0) + " Z";
        svg.append(mk("path", { d: area, fill: "var(--accent)", opacity: "0.1" }));
        svg.append(mk("path", { d, fill: "none", stroke: "var(--accent)", "stroke-width": 2.3, "stroke-linejoin": "round" }));
      }

      if (marker) {
        svg.append(mk("circle", {
          cx: xPos(marker.x), cy: yPos(marker.y), r: 5.5,
          fill: "var(--high)", stroke: "var(--surface)", "stroke-width": 2
        }));
      }
    }

    function renderThresholdState() {
      if (!insightsData) return;
      const rows = insightsData.thresholds;
      const row = rows.reduce((best, cur) =>
        Math.abs(cur.threshold - activeThreshold) < Math.abs(best.threshold - activeThreshold) ? cur : best
      );

      $("#threshold-val").textContent = row.threshold.toFixed(2) + " (" + Math.round(row.threshold * 100) + "%)";
      $("#th-pr").textContent = fmtPct(row.precision, 0) + " / " + fmtPct(row.recall, 0);
      $("#th-flagged").textContent = row.flagged + " / " + insightsData.test_size;
      $("#th-caught").textContent = "$" + row.revenue_caught.toLocaleString();
      $("#th-missed").textContent = "$" + row.revenue_missed.toLocaleString();
      $("#ins-pr-sub").textContent = "At " + row.threshold.toFixed(2) + " cutoff: F1 " + row.f1.toFixed(3);

      $("#cm-tn").textContent = String(row.tn);
      $("#cm-fp").textContent = String(row.fp);
      $("#cm-fn").textContent = String(row.fn);
      $("#cm-tp").textContent = String(row.tp);
      $("#th-false-alarm").innerHTML = "False-alarm monthly fee exposure at this cutoff: <strong>$" + row.revenue_false_alarm.toLocaleString() + "/mo</strong> (" + row.fp + " retained accounts flagged)";

      renderLineMetricSvg(
        "#roc-svg",
        insightsData.curves.roc,
        "False positive rate",
        "True positive rate",
        { x1: 0, y1: 0, x2: 1, y2: 1 },
        { x: row.fpr, y: row.recall }
      );
      renderLineMetricSvg(
        "#pr-svg",
        insightsData.curves.pr,
        "Recall",
        "Precision",
        { x1: 0, y1: insightsData.base_rate, x2: 1, y2: insightsData.base_rate },
        { x: row.recall, y: row.precision }
      );
    }

    function renderCalibrationCurve() {
      if (!insightsData) return;
      const svg = $("#cal-svg");
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs) => {
        const n = document.createElementNS(NS, tag);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
        return n;
      };
      const W = 420, H = 220;
      const pad = { l: 42, r: 16, t: 14, b: 34 };
      const cw = W - pad.l - pad.r;
      const ch = H - pad.t - pad.b;
      const xPos = (v) => pad.l + v * cw;
      const yPos = (v) => pad.t + (1 - v) * ch;
      const pts = insightsData.calibration;

      svg.replaceChildren();
      [0, 0.25, 0.5, 0.75, 1].forEach((t) => {
        svg.append(mk("line", { x1: pad.l, x2: W - pad.r, y1: yPos(t), y2: yPos(t), stroke: "var(--border)", "stroke-width": 1 }));
        const yl = mk("text", { x: pad.l - 7, y: yPos(t) + 3.5, "text-anchor": "end", "font-size": 10, fill: "var(--ink-muted)" });
        yl.textContent = Math.round(t * 100) + "%";
        svg.append(yl);
        if (t === 0 || t === 0.5 || t === 1) {
          const xl = mk("text", { x: xPos(t), y: H - 18, "text-anchor": t === 0 ? "start" : t === 1 ? "end" : "middle", "font-size": 10, fill: "var(--ink-muted)" });
          xl.textContent = Math.round(t * 100) + "%";
          svg.append(xl);
        }
      });

      const ax = mk("text", { x: pad.l + cw / 2, y: H - 3, "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink-muted)" });
      ax.textContent = "Mean predicted probability  /  Y: Actual churn rate";
      svg.append(ax);

      svg.append(mk("line", { x1: xPos(0), y1: yPos(0), x2: xPos(1), y2: yPos(1), stroke: "var(--ink-soft)", "stroke-dasharray": "4 4", "stroke-width": 1.2 }));

      if (pts.length > 0) {
        const d = pts.map((p, i) => (i === 0 ? "M" : "L") + xPos(p.mean_pred).toFixed(1) + " " + yPos(p.actual_rate).toFixed(1)).join(" ");
        svg.append(mk("path", { d, fill: "none", stroke: "var(--low)", "stroke-width": 2.4, "stroke-linejoin": "round" }));
        pts.forEach((p) => {
          svg.append(mk("circle", { cx: xPos(p.mean_pred), cy: yPos(p.actual_rate), r: 5, fill: "var(--surface)", stroke: "var(--low)", "stroke-width": 2.2 }));
          const t = mk("text", { x: xPos(p.mean_pred), y: Math.max(12, yPos(p.actual_rate) - 9), "text-anchor": "middle", "font-size": 9.5, fill: "var(--ink-muted)" });
          t.textContent = "n=" + p.count;
          svg.append(t);
        });
      }
    }

    function renderSegments() {
      if (!insightsData) return;
      const list = $("#seg-list");
      list.replaceChildren();
      const rows = insightsData.segments[activeSegment] || [];
      rows.forEach((s) => {
        const row = el("div", "seg-row");
        const meta = el("div", "seg-meta");
        meta.append(
          el("span", "", s.label),
          el("span", "", fmtPct(s.churn_rate) + " churn (" + s.churn_count + "/" + s.count + ", avg $" + s.avg_fee + ")")
        );
        const track = el("div", "imp-track");
        const fill = el("div", "imp-fill");
        fill.style.width = (s.churn_rate * 100) + "%";
        fill.style.background = colorForProb(s.churn_rate);
        track.append(fill);
        row.append(meta, track);
        list.append(row);
      });
    }

    function heatColor(prob) {
      if (prob === null || prob === undefined) return { bg: "var(--surface-subtle)", fg: "var(--ink-soft)" };
      if (prob >= 0.7) return { bg: "rgba(184, 47, 37, 0.82)", fg: "#ffffff" };
      if (prob >= 0.5) return { bg: "rgba(184, 47, 37, 0.42)", fg: "var(--ink)" };
      if (prob >= 0.3) return { bg: "rgba(166, 101, 6, 0.32)", fg: "var(--ink)" };
      if (prob >= 0.15) return { bg: "rgba(14, 116, 89, 0.25)", fg: "var(--ink)" };
      return { bg: "rgba(14, 116, 89, 0.14)", fg: "var(--ink)" };
    }

    function renderHeatmap() {
      if (!insightsData) return;
      const host = $("#heatmap-wrap");
      host.replaceChildren();
      const hm = insightsData.heatmap;
      const table = el("table", "heatmap-table");
      const thead = el("thead");
      const hrow = el("tr");
      hrow.append(el("th", "", "Complaints \\ Days"));
      hm.x_labels.forEach((lbl) => hrow.append(el("th", "", lbl + " d")));
      thead.append(hrow);
      table.append(thead);

      const tbody = el("tbody");
      hm.y_labels.forEach((yLbl, rIdx) => {
        const tr = el("tr");
        tr.append(el("th", "", yLbl + " tkt"));
        hm.x_labels.forEach((_, cIdx) => {
          const td = el("td", "hm-cell");
          if (activeHeatmapMode === "model") {
            const p = hm.model[rIdx][cIdx];
            const c = heatColor(p);
            td.style.background = c.bg;
            td.style.color = c.fg;
            td.textContent = Math.round(p * 100) + "%";
          } else {
            const cell = hm.actual[rIdx][cIdx];
            const c = heatColor(cell.rate);
            td.style.background = c.bg;
            td.style.color = c.fg;
            td.textContent = cell.rate === null ? "-" : Math.round(cell.rate * 100) + "%";
            td.append(el("small", "", "n=" + cell.count));
          }
          tr.append(td);
        });
        tbody.append(tr);
      });
      table.append(tbody);
      host.append(table);
    }

    async function loadInsights() {
      try {
        const res = await fetch("/api/insights");
        if (!res.ok) throw new Error("Failed to load model insights.");
        const d = await res.json();
        insightsData = d;
        insightsLoaded = true;
        $("#export-insights").disabled = false;

        $("#ins-acc").textContent = fmtPct(d.metrics.accuracy);
        $("#ins-auc").textContent = d.metrics.roc_auc.toFixed(3);
        $("#ins-ap").textContent = d.metrics.avg_precision.toFixed(3);
        $("#ins-f1").textContent = d.metrics.f1.toFixed(3);
        $("#ins-brier").textContent = d.metrics.brier_score.toFixed(3);

        // Findings cards
        const fGrid = $("#findings-grid");
        fGrid.replaceChildren();
        d.findings.forEach((f) => {
          const card = el("div", "finding-card");
          card.append(el("strong", "", f.title), el("p", "", f.detail));
          fGrid.append(card);
        });

        $("#cm-sub").textContent = "Held-out evaluation across " + d.test_size + " test accounts.";

        const impHost = $("#global-imp-list");
        impHost.replaceChildren();
        const sorted = d.features.slice().sort((a, b) => b.importance - a.importance);
        const maxImp = Math.max(0.01, ...sorted.map((f) => f.importance));
        sorted.forEach((f) => {
          const item = el("div");
          const meta = el("div", "imp-meta");
          meta.append(el("span", "", f.label), el("span", "", fmtPct(f.importance)));
          const track = el("div", "imp-track");
          const fill = el("div", "imp-fill");
          fill.style.width = ((f.importance / maxImp) * 100) + "%";
          track.append(fill);
          item.append(meta, track);
          impHost.append(item);
        });

        // 5-fold CV
        $("#cv-sub").textContent =
          "Mean accuracy " + fmtPct(d.cv.mean_accuracy) + " (+/- " + (d.cv.std_accuracy * 100).toFixed(1) + "%), mean ROC-AUC " + d.cv.mean_roc_auc.toFixed(3) + ".";
        const cvHost = $("#cv-list");
        cvHost.replaceChildren();
        d.cv.folds.forEach((f) => {
          const row = el("div", "cv-row");
          const track = el("div", "imp-track");
          const fill = el("div", "imp-fill");
          fill.style.width = (f.accuracy * 100) + "%";
          fill.style.background = "var(--low)";
          track.append(fill);
          row.append(
            el("span", "", "Fold " + f.fold),
            track,
            el("span", "", fmtPct(f.accuracy) + " / AUC " + f.roc_auc.toFixed(2))
          );
          cvHost.append(row);
        });

        // Interactive charts
        renderThresholdState();
        renderCalibrationCurve();
        renderSegments();
        renderHeatmap();

        const lowN = d.label_counts["Lower risk"];
        const highN = d.label_counts["Higher risk"];
        const total = lowN + highN;
        $("#balance-sub").textContent = total + " total synthetic examples (" + d.train_size + " train / " + d.test_size + " test).";
        $("#bal-low").style.width = ((lowN / total) * 100) + "%";
        $("#bal-high").style.width = ((highN / total) * 100) + "%";
        const legend = $("#bal-legend");
        legend.replaceChildren();
        const l1 = el("span");
        const d1 = el("span", "legend-dot"); d1.style.background = "var(--low)";
        l1.append(d1, "Lower risk: " + lowN + " (" + fmtPct(lowN / total) + ")");
        const l2 = el("span");
        const d2 = el("span", "legend-dot"); d2.style.background = "var(--high)";
        l2.append(d2, "Higher risk: " + highN + " (" + fmtPct(highN / total) + ")");
        legend.append(l1, l2);

        const stBody = $("#stats-tbody");
        stBody.replaceChildren();
        d.features.forEach((f) => {
          const tr = el("tr");
          tr.append(
            el("td", "", f.label),
            el("td", "", f.min),
            el("td", "", f.median),
            el("td", "", f.mean),
            el("td", "", f.max),
            el("td", "", f.bound_min + " to " + f.bound_max)
          );
          stBody.append(tr);
        });

        const isCustom = d.dataset_source === "custom";
        $("#retrain-reset").hidden = !isCustom;
        $("#retrain-status").textContent = isCustom
          ? "Currently using your uploaded custom CSV (" + total + " rows)."
          : "Currently using the bundled synthetic dataset (backend/data.json). Upload 5 columns: months,fee,complaints,inactive,label.";
      } catch (err) {
        showToast(err.message);
      }
    }


async function main() {
  await initShell("insights");
  await loadInsights();
        /* Insights events */
      $("#threshold-slider").addEventListener("input", (e) => {
        activeThreshold = Number(e.target.value);
        renderThresholdState();
      });

      $("#best-f1-btn").addEventListener("click", () => {
        if (!insightsData) return;
        activeThreshold = insightsData.best_f1_threshold;
        $("#threshold-slider").value = activeThreshold.toFixed(2);
        renderThresholdState();
        showToast("Set cutoff to best F1 (" + activeThreshold.toFixed(2) + ")");
      });

      $$("[data-seg]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeSegment = btn.dataset.seg;
          $$("[data-seg]").forEach((b) => b.classList.toggle("active", b === btn));
          renderSegments();
        });
      });

      $$("[data-hm]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeHeatmapMode = btn.dataset.hm;
          $$("[data-hm]").forEach((b) => b.classList.toggle("active", b === btn));
          renderHeatmap();
        });
      });

      $("#export-insights").addEventListener("click", () => {
        if (!insightsData) return;
        const blob = new Blob([JSON.stringify(insightsData, null, 2)], { type: "application/json;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "churnguard_insights.json";
        a.click();
        URL.revokeObjectURL(url);
        showToast("Exported churnguard_insights.json");
      });

      $("#retrain-template").addEventListener("click", () => {
        downloadCsv(
          "churnguard_training_template.csv",
          ["months", "fee", "complaints", "inactive", "label"],
          [
            [48, 45, 0, 2, "Lower risk"],
            [12, 55, 2, 17, "Lower risk"],
            [69, 92, 5, 52, "Higher risk"],
            [4, 120, 4, 35, "Higher risk"]
          ]
        );
      });

      $("#retrain-browse").addEventListener("click", () => $("#retrain-file").click());
      $("#retrain-file").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const text = await file.text();
        e.target.value = "";
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const rows = [];
        lines.forEach((line, idx) => {
          const parts = line.split(/[,\t;]+/).map((s) => s.trim().replace(/^"|"$/g, ""));
          if (idx === 0 && /[a-zA-Z]/.test(parts[0] || "")) return;
          rows.push(parts);
        });
        try {
          const res = await fetch("/retrain", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows })
          });
          const out = await res.json();
          if (!res.ok) throw new Error(out.detail || "Retraining failed.");
          showToast("Retrained on " + out.rows_used + " rows (" + out.skipped + " skipped)");
          await loadInsights();
        } catch (err) {
          showToast(err.message);
        }
      });

      $("#retrain-reset").addEventListener("click", async () => {
        try {
          const res = await fetch("/retrain/reset", { method: "POST" });
          if (!res.ok) throw new Error("Failed to restore default dataset.");
          showToast("Restored default dataset");
          await loadInsights();
        } catch (err) {
          showToast(err.message);
        }
      });

}

main();
