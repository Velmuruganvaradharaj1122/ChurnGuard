import {
  $, $$, el, showToast, fmtPct, downloadCsv, loadWatchlist, saveWatchlist, initShell
} from "/static/js/shared.js";

let watchlist = loadWatchlist();
let historyFilter = "all";
let historySearch = "";

    /* Watchlist */
    function renderWatchlist() {
      const wrap = $("#history-table-wrap");
      const empty = $("#history-empty");
      const tbody = $("#history-tbody");
      tbody.replaceChildren();

      $("#export-history").disabled = watchlist.length === 0;
      $("#clear-history").disabled = watchlist.length === 0;

      let rows = watchlist.slice();
      if (historyFilter === "high") rows = rows.filter((r) => r.result === "Higher risk");
      if (historyFilter === "low") rows = rows.filter((r) => r.result === "Lower risk");
      if (historySearch) {
        const q = historySearch.toLowerCase();
        rows = rows.filter((r) => (r.values.join(" ") + " " + r.result + " " + (r.status || "")).toLowerCase().includes(q));
      }

      if (rows.length === 0) {
        wrap.hidden = true;
        empty.hidden = false;
        return;
      }

      wrap.hidden = false;
      empty.hidden = true;

      rows.forEach((item) => {
        const tr = el("tr");
        tr.append(
          el("td", "", item.time),
          el("td", "", item.values[0] + " mo"),
          el("td", "", "$" + item.values[1]),
          el("td", "", item.values[2]),
          el("td", "", item.values[3] + " d"),
          el("td", "", fmtPct(item.probability))
        );

        const badgeTd = el("td");
        badgeTd.append(el("span", "pill " + (item.result === "Higher risk" ? "pill-high" : "pill-low"), item.result));
        tr.append(badgeTd);

        const statusTd = el("td");
        const sel = el("select", "select-input");
        ["Open", "Contacted", "Retained", "Churned"].forEach((st) => {
          const opt = el("option", "", st);
          opt.value = st;
          if ((item.status || "Open") === st) opt.selected = true;
          sel.append(opt);
        });
        sel.addEventListener("change", () => {
          item.status = sel.value;
          saveWatchlist(watchlist);
          showToast("Updated status to " + sel.value);
        });
        statusTd.append(sel);
        tr.append(statusTd);

        const actTd = el("td");
        const loadBtn = el("button", "btn btn-sm", "Open");
        loadBtn.type = "button";
        loadBtn.addEventListener("click", () => {
          location.href = "/?values=" + item.values.join(",");
        });
        const delBtn = el("button", "btn btn-sm", "Remove");
        delBtn.type = "button";
        delBtn.style.marginLeft = "6px";
        delBtn.addEventListener("click", () => {
          watchlist = watchlist.filter((w) => w.id !== item.id);
          saveWatchlist(watchlist);
          renderWatchlist();
        });
        actTd.append(loadBtn, delBtn);
        tr.append(actTd);
        tbody.append(tr);
      });
    }


async function main() {
  await initShell("watchlist");
  renderWatchlist();
        /* Watchlist events */
      $$("[data-hfilter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          historyFilter = btn.dataset.hfilter;
          $$("[data-hfilter]").forEach((b) => b.classList.toggle("active", b === btn));
          renderWatchlist();
        });
      });

      $("#history-search").addEventListener("input", (e) => {
        historySearch = e.target.value.trim();
        renderWatchlist();
      });

      $("#export-history").addEventListener("click", () => {
        downloadCsv(
          "churnguard_watchlist.csv",
          ["time", "months", "fee", "complaints", "inactive", "probability", "result", "status"],
          watchlist.map((w) => [w.time, ...w.values, w.probability, w.result, w.status || "Open"])
        );
      });

      $("#clear-history").addEventListener("click", () => {
        watchlist = [];
        saveWatchlist(watchlist);
        renderWatchlist();
        showToast("Watchlist cleared");
      });

}

main();
