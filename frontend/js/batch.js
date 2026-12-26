import {
  SAMPLE_BATCH_ROWS, $, $$, el, showToast, fmtPct, colorForProb, downloadCsv, initShell
} from "/static/js/shared.js";

let batchData = [];
let batchFilter = "all";
let batchSearch = "";
let batchSort = { col: "probability", dir: "desc" };

    /* Batch CSV */
    function parseCsvText(text) {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const rows = [];
      lines.forEach((line, idx) => {
        const parts = line.split(/[,\t;]+/).map((s) => s.trim().replace(/^"|"$/g, ""));
        if (idx === 0 && parts.some((p) => /[a-zA-Z]/.test(p))) return;
        rows.push(parts.slice(0, 4));
      });
      return rows;
    }

    function renderHistogram(bins) {
      const svg = $("#hist-svg");
      const NS = "http://www.w3.org/2000/svg";
      const mk = (tag, attrs) => {
        const n = document.createElementNS(NS, tag);
        Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
        return n;
      };
      const W = 640, H = 190;
      const pad = { l: 34, r: 16, t: 18, b: 30 };
      const cw = W - pad.l - pad.r;
      const ch = H - pad.t - pad.b;
      const maxVal = Math.max(1, ...bins);
      const bw = cw / 10;

      svg.replaceChildren();
      bins.forEach((count, i) => {
        const bh = (count / maxVal) * ch;
        const x = pad.l + i * bw + 4;
        const y = pad.t + ch - bh;
        svg.append(mk("rect", {
          x, y, width: bw - 8, height: Math.max(bh, 2), rx: 4,
          fill: i >= 5 ? "var(--high)" : i >= 3 ? "var(--mod)" : "var(--low)",
          opacity: count === 0 ? "0.2" : "0.85"
        }));
        if (count > 0) {
          const ct = mk("text", { x: x + (bw - 8) / 2, y: y - 5, "text-anchor": "middle", "font-size": 11, "font-weight": 700, fill: "var(--ink)" });
          ct.textContent = String(count);
          svg.append(ct);
        }
        const lbl = mk("text", { x: x + (bw - 8) / 2, y: H - 10, "text-anchor": "middle", "font-size": 10, fill: "var(--ink-muted)" });
        lbl.textContent = (i * 10) + "-" + ((i + 1) * 10) + "%";
        svg.append(lbl);
      });
    }

    function renderBatchTable() {
      const wrap = $("#batch-table-wrap");
      const empty = $("#batch-empty");
      const tbody = $("#batch-tbody");
      tbody.replaceChildren();

      if (batchData.length === 0) {
        wrap.hidden = true;
        empty.hidden = false;
        return;
      }

      let rows = batchData.slice();
      if (batchFilter === "high") rows = rows.filter((r) => r.result === "Higher risk");
      if (batchFilter === "low") rows = rows.filter((r) => r.result === "Lower risk");
      if (batchSearch) {
        const q = batchSearch.toLowerCase();
        rows = rows.filter((r) =>
          ("#" + r.id + " " + r.values.join(" ") + " " + r.result + " " + r.risk_band).toLowerCase().includes(q)
        );
      }

      rows.sort((a, b) => {
        const col = batchSort.col;
        const val = (r) => {
          if (col === "id") return r.id;
          if (col === "probability") return r.probability;
          const idx = ["months", "fee", "complaints", "inactive"].indexOf(col);
          return r.values[idx];
        };
        return batchSort.dir === "asc" ? val(a) - val(b) : val(b) - val(a);
      });

      wrap.hidden = false;
      empty.hidden = true;

      rows.forEach((r) => {
        const tr = el("tr");
        tr.append(
          el("td", "", "#" + r.id),
          el("td", "", r.values[0] + " mo"),
          el("td", "", "$" + r.values[1]),
          el("td", "", r.values[2]),
          el("td", "", r.values[3] + " d")
        );

        const pCell = el("td");
        const mWrap = el("div", "mini-bar-cell");
        const mTrack = el("div", "mini-track");
        const mFill = el("div", "mini-fill");
        mFill.style.width = (r.probability * 100) + "%";
        mFill.style.background = colorForProb(r.probability);
        mTrack.append(mFill);
        mWrap.append(mTrack, el("span", "", fmtPct(r.probability, 0)));
        pCell.append(mWrap);
        tr.append(pCell);

        const sCell = el("td");
        sCell.append(el("span", "pill " + (r.result === "Higher risk" ? "pill-high" : "pill-low"), r.result));
        tr.append(sCell);

        const aCell = el("td");
        const btn = el("button", "btn btn-sm", "Inspect");
        btn.type = "button";
        btn.addEventListener("click", () => {
          location.href = "/?values=" + r.values.join(",");
        });
        aCell.append(btn);
        tr.append(aCell);
        tbody.append(tr);
      });
    }

    async function scoreBatchRows(rows) {
      try {
        const res = await fetch("/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Batch scoring failed.");

        batchData = data.results;
        const s = data.summary;
        $("#kpi-scored").textContent = String(s.scored);
        $("#kpi-invalid").textContent = s.invalid > 0 ? s.invalid + " invalid rows skipped" : "All rows valid";
        $("#kpi-higher").textContent = String(s.higher_risk);
        $("#kpi-higher-pct").textContent = s.scored ? Math.round((s.higher_risk / s.scored) * 100) + "% of scored accounts" : "0%";
        $("#kpi-avg").textContent = s.scored ? fmtPct(s.avg_probability) : "--";
        $("#kpi-rev").textContent = "$" + s.revenue_at_risk.toLocaleString();
        $("#export-batch").disabled = batchData.length === 0;
        $("#hist-panel").hidden = batchData.length === 0;
        if (batchData.length > 0) renderHistogram(data.histogram);

        const errBox = $("#batch-errors");
        if (data.errors.length > 0) {
          errBox.hidden = false;
          errBox.textContent = "Skipped " + data.errors.length + " invalid row(s). First issue at row " + data.errors[0].row + ": " + data.errors[0].error;
        } else {
          errBox.hidden = true;
        }

        renderBatchTable();
        showToast("Scored " + s.scored + " accounts");
      } catch (err) {
        showToast(err.message);
      }
    }

async function main() {
  await initShell("batch");
        /* Batch events */
      $("#browse-csv").addEventListener("click", () => $("#csv-file").click());
      $("#csv-file").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const text = await file.text();
        scoreBatchRows(parseCsvText(text));
        e.target.value = "";
      });

      const dz = $("#dropzone");
      dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
      dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
      dz.addEventListener("drop", async (e) => {
        e.preventDefault();
        dz.classList.remove("dragover");
        const file = e.dataTransfer.files[0];
        if (!file) return;
        scoreBatchRows(parseCsvText(await file.text()));
      });

      $("#download-template").addEventListener("click", () => {
        downloadCsv("churnguard_template.csv", ["months", "fee", "complaints", "inactive"], SAMPLE_BATCH_ROWS.slice(0, 5));
      });

      $("#load-sample-batch").addEventListener("click", () => scoreBatchRows(SAMPLE_BATCH_ROWS));

      $("#export-batch").addEventListener("click", () => {
        downloadCsv(
          "churnguard_scored_batch.csv",
          ["row", "months", "fee", "complaints", "inactive", "probability", "risk_band", "result"],
          batchData.map((r) => [r.id, ...r.values, r.probability, r.risk_band, r.result])
        );
      });

      $$("[data-bfilter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          batchFilter = btn.dataset.bfilter;
          $$("[data-bfilter]").forEach((b) => b.classList.toggle("active", b === btn));
          renderBatchTable();
        });
      });

      $("#batch-search").addEventListener("input", (e) => {
        batchSearch = e.target.value.trim();
        renderBatchTable();
      });

      $$("th.sortable").forEach((th) => {
        th.addEventListener("click", () => {
          const col = th.dataset.sort;
          batchSort = { col, dir: batchSort.col === col && batchSort.dir === "desc" ? "asc" : "desc" };
          renderBatchTable();
        });
      });

}

main();
