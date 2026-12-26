export const FIELD_SPECS = [
  { key: "months", label: "Months subscribed", short: "Months", min: 1, max: 72, unit: "mo", hint: "1 to 72 months" },
  { key: "fee", label: "Monthly fee (USD)", short: "Fee", min: 10, max: 150, unit: "USD", hint: "$10 to $150" },
  { key: "complaints", label: "Recent complaints", short: "Complaints", min: 0, max: 6, unit: "", hint: "0 to 6 tickets" },
  { key: "inactive", label: "Days inactive", short: "Inactive", min: 0, max: 60, unit: "days", hint: "0 to 60 days" }
];

export const PRESETS = {
  loyal: [48, 45, 0, 2],
  sample: [12, 55, 2, 17],
  borderline: [24, 95, 2, 30],
  atrisk: [69, 92, 5, 52],
  newfrustrated: [4, 120, 4, 35]
};

export const SAMPLE_BATCH_ROWS = [
  ["48", "45", "0", "2"],
  ["12", "55", "2", "17"],
  ["69", "92", "5", "52"],
  ["4", "120", "4", "35"],
  ["36", "135", "3", "48"],
  ["22", "68", "1", "8"],
  ["18", "140", "5", "40"],
  ["60", "29", "0", "5"],
  ["9", "110", "3", "28"],
  ["31", "78", "2", "19"],
  ["6", "85", "4", "44"],
  ["52", "49", "1", "6"]
];

export const STORAGE_WATCHLIST = "ChurnGuard_watchlist_v2";
const STORAGE_THEME = "ChurnGuard_theme";
const STORAGE_ONBOARDED = "ChurnGuard_onboarded_v1";
const TEX_KEY = "ChurnGuard_texture_v1";
const TEX_DEFAULTS = { pattern: "dots-grid", opacity: 45, scale: 22, glow: true };

export const $ = (s) => document.querySelector(s);
export const $$ = (s) => Array.from(document.querySelectorAll(s));
export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

let toastTimer = null;
export function showToast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

export function fmtPct(p, digits = 1) {
  return (p * 100).toFixed(digits) + "%";
}

export function fmtUnit(key, val) {
  if (key === "fee") return "$" + val;
  if (key === "months") return val + " mo";
  if (key === "inactive") return val + " d";
  return String(val);
}

export function pillClassForBand(band) {
  if (band === "High" || band === "Elevated") return "pill-high";
  if (band === "Moderate") return "pill-mod";
  return "pill-low";
}

export function colorForProb(p) {
  if (p >= 0.5) return "var(--high)";
  if (p >= 0.3) return "var(--mod)";
  return "var(--low)";
}

export function loadWatchlist() {
  try {
    const raw = localStorage.getItem(STORAGE_WATCHLIST);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveWatchlist(list) {
  try { localStorage.setItem(STORAGE_WATCHLIST, JSON.stringify(list)); } catch {}
  const badge = $("#watchlist-count");
  if (badge) badge.textContent = String(list.length);
}

export function downloadCsv(filename, header, rows) {
  const csv = [header.join(","), ...rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const NAV_ITEMS = [
  { key: "studio", href: "/", label: "Studio", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 12l4-4"/>' },
  { key: "batch", href: "/batch", label: "Batch CSV", icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/>' },
  { key: "insights", href: "/insights", label: "Insights", icon: '<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>' },
  { key: "watchlist", href: "/watchlist", label: "Watchlist", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', badge: true },
  { key: "guide", href: "/guide", label: "Guide", icon: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' }
];

const TOUR_STEPS = [
  {
    page: "studio",
    url: "/",
    target: () => $("#studio-form")?.closest(".panel"),
    title: "Enter account details",
    body: "ChurnGuard predicts whether a subscriber will cancel using 4 inputs: months subscribed, monthly fee, recent complaints, and days inactive.",
    action: "Drag any slider or click a preset like At-risk to see live updates."
  },
  {
    page: "studio",
    url: "/",
    target: () => $("#gauge-arc")?.closest(".panel"),
    title: "Read churn probability",
    body: "The gauge shows exact probability from the 60-tree local model, its risk band, and how it compares to the training median.",
    action: "Below 50% is Lower risk; 50% and above flags Higher risk."
  },
  {
    page: "studio",
    url: "/",
    target: () => $("#impact-list")?.closest(".panel"),
    title: "Check local feature impact",
    body: "These bars show which signals push risk higher (red) or lower (green) compared to a typical customer.",
    action: "Focus outreach on the longest red bar first."
  },
  {
    page: "studio",
    url: "/",
    target: () => $("#sensitivity-svg")?.closest(".panel"),
    title: "Test what-if scenarios",
    body: "This curve simulates changing one feature across its full allowed range while holding the other three fixed.",
    action: "Click any dot on the curve to jump that slider directly there."
  },
  {
    page: "studio",
    url: "/",
    target: () => $("#pin-btn")?.closest(".head-actions"),
    title: "Pin baseline & save",
    body: "Compare two versions of the same account side by side before taking action.",
    action: "Click Pin baseline, adjust inputs, then click Save to watchlist."
  },
  {
    page: "batch",
    url: "/batch",
    target: () => $("#load-sample-batch")?.closest(".head-actions"),
    title: "Score a batch CSV",
    body: "Upload up to 500 accounts (months,fee,complaints,inactive) to calculate total monthly revenue at risk.",
    action: "Click Load sample batch (12) to try it right away."
  },
  {
    page: "insights",
    url: "/insights",
    target: () => $("#threshold-slider")?.closest(".threshold-bar"),
    title: "Tune the decision cutoff",
    body: "Adjust the threshold on the 160-row test split to balance caught revenue against false alarms and inspect ROC/PR curves below.",
    action: "Slide the cutoff or press Jump to best F1."
  },
  {
    page: "watchlist",
    url: "/watchlist",
    target: () => $("#view-history .panel"),
    title: "Track follow-ups in Watchlist",
    body: "Saved accounts stay in your browser storage so you can manage outreach status (Open, Contacted, Retained, Churned).",
    action: "Export your list to CSV anytime, or press 5 for the full Guide."
  }
];

function applyTexture(cfg) {
  const root = document.documentElement;
  root.dataset.tex = cfg.pattern;
  root.dataset.glow = cfg.glow ? "on" : "off";
  root.style.setProperty("--tex-opacity", String(cfg.opacity / 100));
  root.style.setProperty("--tex-scale", cfg.scale + "px");
  $("#tex-pattern").value = cfg.pattern;
  $("#tex-opacity").value = String(cfg.opacity);
  $("#tex-opacity-val").textContent = cfg.opacity + "%";
  $("#tex-scale").value = String(cfg.scale);
  $("#tex-scale-val").textContent = cfg.scale + "px";
  $("#tex-glow").checked = Boolean(cfg.glow);
}

function loadTexture() {
  let cfg = { ...TEX_DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(TEX_KEY) || "null");
    if (saved && typeof saved === "object") cfg = { ...TEX_DEFAULTS, ...saved };
  } catch {}
  applyTexture(cfg);
  return cfg;
}

function saveTexture(cfg) {
  try { localStorage.setItem(TEX_KEY, JSON.stringify(cfg)); } catch {}
}

function loadTheme() {
  const saved = localStorage.getItem(STORAGE_THEME) || "light";
  document.documentElement.dataset.theme = saved;
  $("#theme-toggle").textContent = saved === "dark" ? "Light mode" : "Dark mode";
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(STORAGE_THEME, next);
  $("#theme-toggle").textContent = next === "dark" ? "Light mode" : "Dark mode";
}

function renderShell(activePage) {
  const navHtml = NAV_ITEMS.map((item) => {
    const active = item.key === activePage;
    const badge = item.badge ? '<span class="nav-badge" id="watchlist-count">0</span>' : "";
    return `<a class="nav-btn${active ? " active" : ""}" href="${item.href}"${active ? ' aria-current="page"' : ""}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg>
      <span class="nav-label">${item.label}</span>${badge}
    </a>`;
  }).join("");

  $("#sidebar-root").innerHTML = `
    <div class="brand">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none">
          <path d="M8 1.6L13.2 3.7V7.7C13.2 11 11 13.5 8 14.4C5 13.5 2.8 11 2.8 7.7V3.7L8 1.6Z" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
          <path d="M5.6 8.2L7.2 9.8L10.6 6.3" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
      <div class="brand-text">
        <strong id="brand-name">ChurnGuard</strong>
        <span>Retention workbench</span>
      </div>
    </div>
    <nav class="nav" aria-label="Views">${navHtml}</nav>
    <div class="sidebar-foot">
      <div>
        <div class="model-stat-label">Test accuracy</div>
        <div class="model-stat-value" id="sidebar-acc">--</div>
        <div class="model-stat-sub" id="sidebar-split">Loading model...</div>
      </div>
      <button type="button" class="theme-btn" id="replay-tour">Quick tour</button>
      <button type="button" class="theme-btn" id="tex-toggle" aria-expanded="false" aria-controls="tex-panel">Texture</button>
      <div class="tex-panel" id="tex-panel" hidden>
        <div class="tex-row">
          <label for="tex-pattern" class="tex-meta"><span>Pattern</span></label>
          <select id="tex-pattern">
            <option value="dots-grid">Dots + grid</option>
            <option value="dots">Dots</option>
            <option value="grid">Grid</option>
            <option value="diagonal">Diagonal</option>
            <option value="off">Off</option>
          </select>
        </div>
        <div class="tex-row">
          <label for="tex-opacity" class="tex-meta"><span>Opacity</span><span id="tex-opacity-val">45%</span></label>
          <input type="range" id="tex-opacity" min="0" max="100" step="1" value="45">
        </div>
        <div class="tex-row">
          <label for="tex-scale" class="tex-meta"><span>Scale</span><span id="tex-scale-val">22px</span></label>
          <input type="range" id="tex-scale" min="14" max="48" step="2" value="22">
        </div>
        <div class="tex-foot">
          <label class="toggle-label toggle-compact">
            <input type="checkbox" id="tex-glow" checked>
            Glow
          </label>
          <button type="button" class="tex-link" id="tex-reset">Reset</button>
        </div>
      </div>
      <button type="button" class="theme-btn" id="theme-toggle">Dark mode</button>
    </div>`;

  $("#footer-root").innerHTML = `
    <p class="source-footer" id="source-footer"></p>
    <div class="copyright-note" id="gh-trigger">
      <a href="https://github.com/Velmuruganvaradharaj1122" target="_blank" rel="noopener noreferrer">&copy; 2026 Velmurugan V. All rights reserved.</a>
      <div class="gh-preview" id="gh-preview" role="tooltip">
        <div class="gh-head">
          <div class="gh-avatar" id="gh-avatar">VV</div>
          <div>
            <span class="gh-name" id="gh-name">Velmurugan V</span>
            <span class="gh-handle" id="gh-handle">@Velmuruganvaradharaj1122</span>
          </div>
        </div>
        <p class="gh-bio" id="gh-bio">GitHub profile preview. Hover or click to open repositories and projects.</p>
        <div class="gh-stats" id="gh-stats" hidden></div>
        <a class="gh-cta" href="https://github.com/Velmuruganvaradharaj1122" target="_blank" rel="noopener noreferrer">Open GitHub profile</a>
      </div>
    </div>`;

  $("#chrome-root").innerHTML = `
    <div class="tour-backdrop" id="tour-modal" hidden role="dialog" aria-modal="false" aria-labelledby="tour-title">
      <div class="tour-spotlight" id="tour-spotlight"></div>
      <div class="tour-card" id="tour-card">
        <div class="tour-top">
          <span class="tour-step-label" id="tour-step-label">Step 1 of 8</span>
          <button type="button" class="tour-close" id="tour-skip">Skip</button>
        </div>
        <div id="tour-content"></div>
        <div class="tour-footer">
          <div class="tour-dots" id="tour-dots" aria-label="SOP progress"></div>
          <div class="tour-actions">
            <button type="button" class="btn btn-sm" id="tour-prev">Back</button>
            <button type="button" class="btn btn-primary btn-sm" id="tour-next">Next</button>
          </div>
        </div>
      </div>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}

let tourStep = 0;
let tourRepositionTimer = null;

function positionTourSpotlight() {
  const modal = $("#tour-modal");
  if (!modal || modal.hidden) return;
  const step = TOUR_STEPS[tourStep];
  const target = step.target();
  if (!target) return;

  const pad = 8;
  const r = target.getBoundingClientRect();
  const spot = $("#tour-spotlight");
  spot.style.top = Math.max(4, r.top - pad) + "px";
  spot.style.left = Math.max(4, r.left - pad) + "px";
  spot.style.width = Math.max(0, Math.min(window.innerWidth - 8, r.width + pad * 2)) + "px";
  spot.style.height = Math.max(0, Math.min(window.innerHeight - 8, r.height + pad * 2)) + "px";

  if (window.innerWidth <= 640) return;

  const card = $("#tour-card");
  const cw = card.offsetWidth || 370;
  const ch = card.offsetHeight || 220;
  const gap = 14;
  let top = r.bottom + gap;
  let left = r.left;

  if (top + ch > window.innerHeight - 12) {
    if (r.top - gap - ch >= 12) {
      top = r.top - gap - ch;
    } else if (r.right + gap + cw <= window.innerWidth - 12) {
      left = r.right + gap;
      top = r.top;
    } else if (r.left - gap - cw >= 12) {
      left = r.left - gap - cw;
      top = r.top;
    } else {
      top = window.innerHeight - ch - 12;
    }
  }

  left = Math.max(12, Math.min(window.innerWidth - cw - 12, left));
  top = Math.max(12, Math.min(window.innerHeight - ch - 12, top));
  card.style.left = left + "px";
  card.style.top = top + "px";
}

function closeTour() {
  $("#tour-modal").hidden = true;
  clearTimeout(tourRepositionTimer);
  window.removeEventListener("resize", positionTourSpotlight);
  window.removeEventListener("scroll", positionTourSpotlight, true);
  try { localStorage.setItem(STORAGE_ONBOARDED, "1"); } catch {}
  const url = new URL(location.href);
  if (url.searchParams.has("tour")) {
    url.searchParams.delete("tour");
    history.replaceState({}, "", url.pathname + url.search);
  }
}

function goToTourStep(idx) {
  const activePage = document.body.dataset.page;
  const step = TOUR_STEPS[idx];
  if (step.page !== activePage) {
    location.href = step.url + "?tour=" + idx;
    return;
  }
  tourStep = idx;
  renderTourStep();
}

function renderTourStep() {
  const step = TOUR_STEPS[tourStep];
  $("#tour-step-label").textContent = "Step " + (tourStep + 1) + " of " + TOUR_STEPS.length;

  const host = $("#tour-content");
  host.replaceChildren();
  const title = el("h2", "tour-title", step.title);
  title.id = "tour-title";
  const actionP = el("p", "tour-action");
  actionP.append(el("strong", "", "Do this: "), step.action);
  host.append(title, el("p", "tour-body", step.body), actionP);

  const dots = $("#tour-dots");
  dots.replaceChildren();
  TOUR_STEPS.forEach((_, i) => {
    const d = el("button", "tour-dot" + (i === tourStep ? " active" : ""));
    d.type = "button";
    d.setAttribute("aria-label", "Go to step " + (i + 1));
    d.addEventListener("click", () => goToTourStep(i));
    dots.append(d);
  });

  $("#tour-prev").style.visibility = tourStep === 0 ? "hidden" : "visible";
  $("#tour-next").textContent = tourStep === TOUR_STEPS.length - 1 ? "Finish" : "Next";

  const target = step.target();
  if (target) target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  requestAnimationFrame(positionTourSpotlight);
  clearTimeout(tourRepositionTimer);
  tourRepositionTimer = setTimeout(positionTourSpotlight, 320);
}

export function openTour(startIndex = 0) {
  const step = TOUR_STEPS[startIndex];
  if (step.page !== document.body.dataset.page) {
    location.href = step.url + "?tour=" + startIndex;
    return;
  }
  tourStep = startIndex;
  $("#tour-modal").hidden = false;
  window.addEventListener("resize", positionTourSpotlight);
  window.addEventListener("scroll", positionTourSpotlight, true);
  renderTourStep();
  $("#tour-next").focus();
}

export async function initShell(activePage) {
  renderShell(activePage);
  loadTheme();
  let texCfg = loadTexture();
  const initialWatchlist = loadWatchlist();
  $("#watchlist-count").textContent = String(initialWatchlist.length);

  $("#theme-toggle").addEventListener("click", toggleTheme);

  $("#tex-toggle").addEventListener("click", () => {
    const panel = $("#tex-panel");
    const open = panel.hidden;
    panel.hidden = !open;
    $("#tex-toggle").setAttribute("aria-expanded", String(open));
  });

  const updateTex = (patch) => {
    texCfg = { ...texCfg, ...patch };
    applyTexture(texCfg);
    saveTexture(texCfg);
  };
  $("#tex-pattern").addEventListener("change", (e) => updateTex({ pattern: e.target.value }));
  $("#tex-opacity").addEventListener("input", (e) => updateTex({ opacity: Number(e.target.value) }));
  $("#tex-scale").addEventListener("input", (e) => updateTex({ scale: Number(e.target.value) }));
  $("#tex-glow").addEventListener("change", (e) => updateTex({ glow: e.target.checked }));
  $("#tex-reset").addEventListener("click", () => updateTex({ ...TEX_DEFAULTS }));

  // Keyboard shortcuts navigate to real URLs
  document.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if (!$("#tour-modal").hidden) {
      if (e.key === "Escape") closeTour();
      if (e.key === "ArrowRight" && tourStep < TOUR_STEPS.length - 1) goToTourStep(tourStep + 1);
      if (e.key === "ArrowLeft" && tourStep > 0) goToTourStep(tourStep - 1);
      return;
    }
    const routes = { "1": "/", "2": "/batch", "3": "/insights", "4": "/watchlist", "5": "/guide" };
    if (routes[e.key]) location.href = routes[e.key];
  });

  // Tour controls
  $("#tour-skip").addEventListener("click", closeTour);
  $("#tour-prev").addEventListener("click", () => { if (tourStep > 0) goToTourStep(tourStep - 1); });
  $("#tour-next").addEventListener("click", () => {
    if (tourStep < TOUR_STEPS.length - 1) goToTourStep(tourStep + 1);
    else closeTour();
  });
  $("#replay-tour").addEventListener("click", () => openTour(0));

  // Lazy GitHub hover preview
  let ghFetched = false;
  async function loadGhPreview() {
    if (ghFetched) return;
    ghFetched = true;
    try {
      const res = await fetch("https://api.github.com/users/Velmuruganvaradharaj1122");
      if (!res.ok) return;
      const u = await res.json();
      if (u.avatar_url) {
        const img = el("img", "gh-avatar");
        img.src = u.avatar_url;
        img.alt = u.name || u.login;
        $("#gh-avatar").replaceWith(img);
      }
      if (u.name) $("#gh-name").textContent = u.name;
      if (u.login) $("#gh-handle").textContent = "@" + u.login;
      if (u.bio) $("#gh-bio").textContent = u.bio;
      const stats = $("#gh-stats");
      stats.replaceChildren();
      [["Repos", u.public_repos], ["Followers", u.followers], ["Following", u.following]].forEach(([k, v]) => {
        const s = el("span");
        s.append(el("strong", "", String(v ?? 0)), " " + k);
        stats.append(s);
      });
      stats.hidden = false;
    } catch {}
  }
  const ghTrigger = $("#gh-trigger");
  ghTrigger.addEventListener("mouseenter", loadGhPreview);
  ghTrigger.addEventListener("focusin", loadGhPreview);

  let config = null;
  try {
    const res = await fetch("/config");
    if (!res.ok) throw new Error("Failed to fetch config");
    config = await res.json();
    $("#brand-name").textContent = config.name;
    $("#source-footer").textContent = config.source;
    const metricMatch = String(config.metrics || "").match(/Accuracy\s+([0-9.]+)/i);
    $("#sidebar-acc").textContent = metricMatch ? fmtPct(Number(metricMatch[1]), 2) : "--";
    const splitMatch = String(config.metrics || "").match(/(\d+\s+training\s*\/\s*\d+\s+test)/i);
    $("#sidebar-split").textContent = splitMatch ? splitMatch[1] : config.metrics;
  } catch {
    showToast("Cannot reach local ChurnGuard server");
  }

  // Resume cross-page tour OR launch on first visit to Studio
  const params = new URLSearchParams(location.search);
  const tourParam = params.get("tour");
  if (tourParam !== null) {
    const idx = Math.max(0, Math.min(TOUR_STEPS.length - 1, Number(tourParam) || 0));
    setTimeout(() => openTour(idx), 60);
  } else if (activePage === "studio") {
    let seen = false;
    try { seen = localStorage.getItem(STORAGE_ONBOARDED) === "1"; } catch {}
    if (!seen) setTimeout(() => openTour(0), 60);
  }

  return config;
}
