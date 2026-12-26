import { PRESETS, $, $$, openTour, initShell } from "/static/js/shared.js";

async function main() {
  await initShell("guide");

  $("#guide-start-tour").addEventListener("click", () => openTour(0));

  $$("[data-guide-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const vals = PRESETS[btn.dataset.guidePreset];
      if (vals) location.href = "/?values=" + vals.join(",");
    });
  });
}

main();
