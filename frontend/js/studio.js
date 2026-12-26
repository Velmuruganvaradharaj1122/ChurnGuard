import {
  FIELD_SPECS, PRESETS, $, $$, el, showToast, fmtPct, fmtUnit,
  pillClassForBand, colorForProb, loadWatchlist, saveWatchlist, initShell
} from "/static/js/shared.js";

const ARC_LEN = Math.PI * 78;
let config = null;
let fieldControls = [];
let latestAnalysis = null;
let pinnedScenario = null;
let activeCurveKey = "inactive";
let debounceTimer = null;
let activeAbort = null;

    /* Studio UI */
    function buildStudioFields(fields, sample) {
      const host = $("#field-list");
      host.replaceChildren();
      fieldControls = [];

      fields.forEach((labelText, i) => {
        const spec = FIELD_SPECS[i];
        const row = el("div", "field-row");
        const top = el("div", "field-top");

        const label = el("label", "field-label");
        label.htmlFor = "in-" + spec.key;
        label.textContent = labelText;
        label.append(el("span", "field-hint", spec.hint));

        const numWrap = el("div", "num-wrap");
        const num = el("input", "num-input");
        num.id = "in-" + spec.key;
        num.type = "number";
        num.inputMode = "numeric";
        num.min = String(spec.min);
        num.max = String(spec.max);
        num.step = "1";
        num.value = String(sample[i]);
        num.setAttribute("aria-invalid", "false");
        numWrap.append(num, el("span", "unit", spec.unit));

        top.append(label, numWrap);

        const range = el("input", "range-input");
        range.type = "range";
        range.min = String(spec.min);
        range.max = String(spec.max);
        range.step = "1";
        range.value = String(sample[i]);
        range.setAttribute("aria-label", labelText + " slider");

        const error = el("p", "field-error");
        error.setAttribute("role", "alert");

        range.addEventListener("input", () => {
          num.value = range.value;
          validateInputs();
          syncPresets();
          scheduleAnalyze();
        });

        num.addEventListener("input", () => {
          validateInputs();
          syncPresets();
          scheduleAnalyze();
        });

        row.append(top, range, error);
        host.append(row);
        fieldControls.push({ num, range, error, spec });
      });
    }

    function syncPresets() {
      const vals = fieldControls.map((c) => Number(c.num.value));
      $$("[data-preset]").forEach((btn) => {
        const p = PRESETS[btn.dataset.preset];
        btn.classList.toggle("active", !!p && p.every((v, i) => v === vals[i]));
      });
    }

    function validateInputs() {
      let ok = true;
      const out = [];
      fieldControls.forEach((ctrl) => {
        const raw = ctrl.num.value.trim();
        const n = Number(raw);
        const valid = raw !== "" && /^-?\d+$/.test(raw) && n >= ctrl.spec.min && n <= ctrl.spec.max;
        if (!valid) {
          ok = false;
          ctrl.num.setAttribute("aria-invalid", "true");
          ctrl.error.textContent = "Enter a whole number from " + ctrl.spec.min + " to " + ctrl.spec.max + ".";
        } else {
          ctrl.num.setAttribute("aria-invalid", "false");
          ctrl.error.textContent = "";
          ctrl.range.value = String(n);
          out.push(String(n));
        }
      });
      return ok ? out : null;
    }

    function applyStudioValues(nums) {
      fieldControls.forEach((ctrl, i) => {
        ctrl.num.value = String(nums[i]);
        ctrl.range.value = String(nums[i]);
      });
      syncPresets();
      runAnalyze();
    }

    function scheduleAnalyze() {
      if (!$("#live-toggle").checked) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(runAnalyze, 160);
    }

    function renderImpacts(impacts) {
      const host = $("#impact-list");
      host.replaceChildren();
      const maxAbs = Math.max(0.15, ...impacts.map((x) => Math.abs(x.delta)));

      impacts.forEach((item) => {
        const row = el("div", "impact-row");
        const name = el("div", "impact-name", item.label);
        name.append(el("span", "impact-sub", "Value " + fmtUnit(item.key, item.value) + " (median " + item.median + ")"));

        const track = el("div", "impact-track");
        track.append(el("div", "impact-mid"));
        const bar = el("div", "impact-bar");
        const pctWidth = Math.min(50, (Math.abs(item.delta) / maxAbs) * 50);

        if (item.delta >= 0) {
          bar.style.left = "50%";
          bar.style.width = pctWidth + "%";
          bar.style.backgroundColor = item.delta > 0.005 ? "var(--high)" : "var(--border-strong)";
        } else {
          bar.style.left = (50 - pctWidth) + "%";
          bar.style.width = pctWidth + "%";
          bar.style.backgroundColor = "var(--low)";
        }
        track.append(bar);

        const sign = item.delta > 0 ? "+" : "";
        const valText = sign + (item.delta * 100).toFixed(1) + "%";
        const val = el("div", "impact-val", valText);
        val.style.color = item.delta > 0.005 ? "var(--high)" : item.delta < -0.005 ? "var(--low)" : "var(--ink-muted)";

        row.append(name, track, val);
        host.append(row);
      });
    }

    function renderRecommendations(recs) {
      const host = $("#rec-list");
      host.replaceChildren();
      recs.forEach((r) => {
        const card = el("div", "rec-card");
        card.dataset.priority = r.priority;
        card.append(el("strong", "", r.title), el("p", "", r.detail));
        host.append(card);
      });
    }

    function renderCompare() {
      const panel = $("#compare-panel");
      if (!pinnedScenario || !latestAnalysis) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      const diff = latestAnalysis.probability - pinnedScenario.probability;
      const grid = $("#compare-grid");
      grid.replaceChildren();

      const c1 = el("div", "compare-cell");
      c1.append(el("small", "", "Pinned baseline"), el("strong", "", fmtPct(pinnedScenario.probability)));
      const c2 = el("div", "compare-cell");
      c2.append(el("small", "", "Current scenario"), el("strong", "", fmtPct(latestAnalysis.probability)));
      const c3 = el("div", "compare-cell");
      const dStr = (diff > 0 ? "+" : "") + (diff * 100).toFixed(1) + " pts";
      const dVal = el("strong", "", dStr);
      dVal.style.color = diff > 0.001 ? "var(--high)" : diff < -0.001 ? "var(--low)" : "var(--ink-muted)";
      c3.append(el("small", "", "Risk change"), dVal);
      grid.append(c1, c2, c3);

      const summary = pinnedScenario.values.map((v, i) => FIELD_SPECS[i].short + " " + v + " -> " + latestAnalysis.values[i]).join(" | ");
      $("#compare-sub").textContent = summary;
    }

    function renderSensitivityChart() {
      if (!latestAnalysis) return;
      const svg = $("#sensitivity-svg");
      const tooltip = $("#curve-tooltip");
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs) => {
        const node = document.createElementNS(NS, tag);
        Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
        return node;
      };

      const pts = latestAnalysis.sensitivity[activeCurveKey] || [];
      if (pts.length === 0) return;
      const specIdx = FIELD_SPECS.findIndex((s) => s.key === activeCurveKey);
      const spec = FIELD_SPECS[specIdx];
      const currentX = latestAnalysis.values[specIdx];
      const currentP = latestAnalysis.probability;

      const W = 640, H = 220;
      const pad = { l: 44, r: 18, t: 18, b: 34 };
      const cw = W - pad.l - pad.r;
      const ch = H - pad.t - pad.b;

      const xPos = (x) => pad.l + ((x - spec.min) / (spec.max - spec.min)) * cw;
      const yPos = (p) => pad.t + (1 - p) * ch;

      svg.replaceChildren();

      // Grid lines
      [0, 0.25, 0.5, 0.75, 1].forEach((tick) => {
        const y = yPos(tick);
        svg.append(mk("line", {
          x1: pad.l, x2: W - pad.r, y1: y, y2: y,
          stroke: tick === 0.5 ? "var(--high)" : "var(--border)",
          "stroke-width": tick === 0.5 ? 1.2 : 1,
          "stroke-dasharray": tick === 0.5 ? "4 4" : "none",
          opacity: tick === 0.5 ? 0.65 : 0.8
        }));
        const lbl = mk("text", {
          x: pad.l - 8, y: y + 4,
          "text-anchor": "end", "font-size": 10.5, fill: "var(--ink-muted)"
        });
        lbl.textContent = Math.round(tick * 100) + "%";
        svg.append(lbl);
      });

      const lineD = pts.map((pt, i) => (i === 0 ? "M" : "L") + xPos(pt.x).toFixed(1) + " " + yPos(pt.p).toFixed(1)).join(" ");
      const areaD = lineD + " L" + xPos(pts[pts.length - 1].x).toFixed(1) + " " + (pad.t + ch) + " L" + xPos(pts[0].x).toFixed(1) + " " + (pad.t + ch) + " Z";

      svg.append(mk("path", { d: areaD, fill: "var(--accent)", opacity: "0.11" }));
      svg.append(mk("path", { d: lineD, fill: "none", stroke: "var(--accent)", "stroke-width": 2.4, "stroke-linejoin": "round", "stroke-linecap": "round" }));

      // Interactive points
      pts.forEach((pt) => {
        const cx = xPos(pt.x);
        const cy = yPos(pt.p);
        const hit = mk("circle", { cx, cy, r: 9, fill: "transparent", style: "cursor:pointer" });
        const dot = mk("circle", { cx, cy, r: 3.2, fill: "var(--surface)", stroke: "var(--accent)", "stroke-width": 1.8 });

        hit.addEventListener("mouseenter", () => {
          dot.setAttribute("r", "5.5");
          tooltip.textContent = fmtUnit(spec.key, pt.x) + " : " + fmtPct(pt.p);
          const rect = svg.getBoundingClientRect();
          tooltip.style.left = ((cx / W) * rect.width) + "px";
          tooltip.style.top = ((cy / H) * rect.height) + "px";
          tooltip.classList.add("visible");
        });
        hit.addEventListener("mouseleave", () => {
          dot.setAttribute("r", "3.2");
          tooltip.classList.remove("visible");
        });
        hit.addEventListener("click", () => {
          const next = latestAnalysis.values.slice();
          next[specIdx] = pt.x;
          applyStudioValues(next);
        });
        svg.append(dot, hit);
      });

      // Current value marker
      const curX = xPos(currentX);
      const curY = yPos(currentP);
      svg.append(mk("line", { x1: curX, x2: curX, y1: pad.t, y2: pad.t + ch, stroke: "var(--ink)", "stroke-dasharray": "2 3", opacity: "0.35" }));
      svg.append(mk("circle", { cx: curX, cy: curY, r: 6.5, fill: colorForProb(currentP), stroke: "var(--surface)", "stroke-width": 2.2 }));

      // X axis min / mid / max labels
      const midVal = Math.round((spec.min + spec.max) / 2);
      [spec.min, midVal, spec.max].forEach((xv, idx) => {
        const tx = mk("text", {
          x: xPos(xv), y: H - 10,
          "text-anchor": idx === 0 ? "start" : idx === 2 ? "end" : "middle",
          "font-size": 11, fill: "var(--ink-muted)"
        });
        tx.textContent = fmtUnit(spec.key, xv);
        svg.append(tx);
      });
    }

    async function runAnalyze() {
      const values = validateInputs();
      if (!values) {
        $("#verdict-pill").className = "pill pill-mod";
        $("#verdict-pill").textContent = "Invalid input";
        $("#verdict-summary").textContent = "Fix highlighted fields to calculate churn probability.";
        return;
      }

      if (activeAbort) activeAbort.abort();
      activeAbort = new AbortController();

      try {
        const res = await fetch("/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
          signal: activeAbort.signal
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Analysis failed.");

        latestAnalysis = data;
        const p = data.probability;
        const arc = $("#gauge-arc");
        arc.style.strokeDashoffset = String(ARC_LEN * (1 - p));
        arc.style.stroke = colorForProb(p);
        $("#gauge-pct").textContent = fmtPct(p, 0);

        const isHigh = data.result.toLowerCase().includes("high");
        const vp = $("#verdict-pill");
        vp.className = "pill " + (isHigh ? "pill-high" : "pill-low");
        vp.textContent = data.result;

        const bp = $("#band-pill");
        bp.className = "pill " + pillClassForBand(data.risk_band);
        bp.textContent = data.risk_band + " band";

        $("#verdict-summary").textContent = isHigh
          ? "Estimated cancellation risk exceeds the 50% threshold based on random forest tree votes. Review top drivers below."
          : "Account profile falls below the 50% threshold and aligns with retained training examples.";

        const dBase = p - data.baseline_probability;
        const dSign = dBase > 0 ? "+" : "";
        $("#baseline-delta").innerHTML = "Baseline median: <strong>" + fmtPct(data.baseline_probability) + "</strong> (" + dSign + (dBase * 100).toFixed(1) + " pts vs. typical account)";

        renderImpacts(data.impacts);
        renderRecommendations(data.recommendations);
        renderSensitivityChart();
        renderCompare();
      } catch (err) {
        if (err.name === "AbortError") return;
        showToast(err.message || "Request failed");
      }
    }


async function main() {
  config = await initShell("studio");
  if (!config) return;
  $("#headline").textContent = config.title;
  PRESETS.sample = config.sample.slice();

  // Support /?values=69,92,5,52 handoff from Batch, Watchlist, or Guide
  const qp = new URLSearchParams(location.search).get("values");
  let initial = config.sample;
  if (qp) {
    const parsed = qp.split(",").map(Number);
    if (parsed.length === 4 && parsed.every((n) => Number.isFinite(n))) initial = parsed;
  }

  buildStudioFields(config.fields, initial);
  syncPresets();
  runAnalyze();

  $$("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const vals = PRESETS[btn.dataset.preset];
      if (vals) applyStudioValues(vals);
    });
  });

  $$("[data-curve]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCurveKey = btn.dataset.curve;
      $$("[data-curve]").forEach((b) => b.classList.toggle("active", b === btn));
      renderSensitivityChart();
    });
  });

  $("#studio-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(debounceTimer);
    runAnalyze();
  });

  $("#reset-btn").addEventListener("click", () => applyStudioValues(config.sample));

  $("#pin-btn").addEventListener("click", () => {
    if (!latestAnalysis) return;
    pinnedScenario = {
      values: latestAnalysis.values.slice(),
      probability: latestAnalysis.probability
    };
    renderCompare();
    showToast("Pinned baseline (" + fmtPct(pinnedScenario.probability) + ")");
  });

  $("#unpin-btn").addEventListener("click", () => {
    pinnedScenario = null;
    renderCompare();
  });

  $("#save-btn").addEventListener("click", () => {
    if (!latestAnalysis) return;
    const list = loadWatchlist();
    list.unshift({
      id: Date.now(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      values: latestAnalysis.values.slice(),
      result: latestAnalysis.result,
      probability: latestAnalysis.probability,
      status: "Open"
    });
    saveWatchlist(list);
    showToast("Saved account to watchlist");
  });
}

main();
