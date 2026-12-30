/* Wall4U 4K — app logic. Self-contained, reads real data from assets/live_index.json */
"use strict";

// ---------- inline SVG icon strings (for dynamic markup) ----------
const SVG = (inner, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const ICON = {
  eye: SVG('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),
  heart: SVG('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.7 0-3 .9-4 2-1-1.1-2.3-2-4-2A5.5 5.5 0 0 0 3 8.5c0 2.3 1.5 4.05 3 5.5v.5l5 4.5 5-4.5Z"/>'),
  star: SVG('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'),
};

// ---------- state ----------
const state = {
  data: null,
  cats: [],
  imgs: [],
  catById: {},
  hero: [],
  slide: 0,
  autoTimer: null,
  current: null, // image shown in modal
  modalList: [], // the exact list the operator tapped from (category / search / hero)
  modalIndex: 0,
  fitMode: null, // null = auto per image; "fit" (full image) or "fill" (cover crop)
};

// ---------- helpers ----------
function $(id) { return document.getElementById(id); }
function resLabel(img) {
  const [w, h] = (img.res || "3840x2160").split("x").map(Number);
  return w >= 3840 ? "4K" : `${Math.round(w / 100) / 10}K`;
}
function num(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n); }
function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#39;").replace(/"/g, "&quot;"); }

// ---------- color matching (for content-aware search) ----------
function hexHsl(hex) {
  let x = String(hex || "").replace("#", "");
  if (x.length === 3) x = x.split("").map(c => c + c).join("");
  const r = parseInt(x.slice(0, 2), 16) / 255, g = parseInt(x.slice(2, 4), 16) / 255, b = parseInt(x.slice(4, 6), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    switch (mx) { case r: h = (g - b) / d + (g < b ? 6 : 0); break; case g: h = (b - r) / d + 2; break; default: h = (r - g) / d + 4; }
    h *= 60;
  }
  return [h, s, l];
}
const COLOR_WORDS = { blue: "blue", cyan: "cyan", teal: "cyan", green: "green", red: "red", orange: "orange", yellow: "yellow",
  purple: "purple", violet: "purple", pink: "pink", magenta: "pink", black: "dark", dark: "dark", white: "light", light: "light",
  gray: "gray", grey: "gray", neon: "sat", colorful: "sat" };
function colorMatches(hex, word) {
  const [h, s, l] = hexHsl(hex);
  switch (word) {
    case "red": return (h < 15 || h >= 345) && s > 0.25;
    case "orange": return h >= 15 && h < 40 && s > 0.25;
    case "yellow": return h >= 40 && h < 65 && s > 0.2;
    case "green": return h >= 65 && h < 150 && s > 0.15;
    case "cyan": return h >= 150 && h < 200 && s > 0.15;
    case "blue": return h >= 200 && h < 265;
    case "purple": return h >= 265 && h < 300;
    case "pink": return h >= 300 && h < 345 && s > 0.12;
    case "dark": return l < 0.2;
    case "light": return l > 0.85;
    case "gray": return s < 0.1 && l >= 0.2 && l <= 0.8;
    case "sat": return s > 0.65;
    default: return false;
  }
}

// ---------- session shuffle (fresh mix on every open, stable within the session) ----------
let _shuffleSeed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
function _rand() {
  _shuffleSeed |= 0; _shuffleSeed = (_shuffleSeed + 0x6D2B79F5) | 0;
  let t = Math.imul(_shuffleSeed ^ (_shuffleSeed >>> 15), 1 | _shuffleSeed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffleArr(a) {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(_rand() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

// ---------- data load ----------
async function load() {
  $("homeLoader").classList.remove("hidden");
  let d;
  const CDN_BASE = "https://cdn.jsdelivr.net/gh/key47business-source/Wall4U@main";
  try {
    // CDN first everywhere (localhost preview tests the real production CDN)
    d = await (await fetch(CDN_BASE + "/wallpapers.json?t=" + Date.now())).json();
  } catch (e) {
    // Fallback to local wallpapers.json for offline dev/testing
    try {
      d = await (await fetch("./wallpapers.json?t=" + Date.now())).json();
    } catch (e2) {
      $("homeLoader").textContent = "Could not load wallpapers. Check CDN URL.";
      return;
    }
  }
  state.data = d;
  state.imgs = d.images || d; // wallpapers.json is array, live_index.json is object
  // de-duplicate by id, then shuffle everything for this session:
  // category order, hero picks and in-category order all come from this shuffled list,
  // so every app open shows a fresh arrangement without changing mid-session.
  const seenIds = new Set();
  state.imgs = shuffleArr(state.imgs.filter(i => i && i.id && !seenIds.has(i.id) && seenIds.add(i.id)));
  state.catShuffle = {};
  state.cats = [...new Set(state.imgs.map(i => i.category))].map((id, i) => {
    const catImgs = state.imgs.filter(x => x.category === id);
    return {id, name: id.charAt(0).toUpperCase() + id.slice(1), count: catImgs.length, thumb: catImgs.length ? catImgs[Math.floor(Math.random() * catImgs.length)].thumb_url : ""};
  });
  state.catById = {}; state.cats.forEach(c => (state.catById[c.id] = c));
  state.hero = state.imgs.slice(0, 6);

  $("homeLoader").classList.add("hidden");
  $("appInfo").textContent = `${state.imgs.length} wallpapers across ${state.cats.length} categories, served via jsDelivr CDN.`;
  $("drawerFoot").textContent = (state.data.source || "Wall4U 4K");
  renderHero();
  renderCats("");
  startAuto();
}

// ---------- hero slider ----------
function renderHero() {
  const track = $("sliderTrack"), dots = $("sliderDots");
  track.innerHTML = state.hero.map(img => `
    <div class="slide">
      <img src="${esc(img.thumb_url)}" alt="${esc(img.title)}" loading="lazy">
      <div class="scrim"></div>
      <div class="content">
        <span class="hero-badge"><span class="gdot"></span>Random Pick • ${esc(resLabel(img))}</span>
        <h3>${esc(img.title)}</h3>
        <button class="viewbtn" data-open="${img.id}">${ICON.eye} View</button>
      </div>
    </div>`).join("");
  dots.innerHTML = state.hero.map((_, i) => `<button data-dot="${i}" aria-label="Slide ${i + 1}"></button>`).join("");
  track.querySelectorAll(".viewbtn").forEach((b, i) => b.addEventListener("click", () => openAt(state.hero, i)));
  dots.querySelectorAll("button").forEach(b => b.addEventListener("click", () => goToSlide(+b.dataset.dot)));
  updateSlider();
}
function updateSlider() {
  $("sliderTrack").style.transform = `translateX(-${state.slide * 100}%)`;
  [...$("sliderDots").querySelectorAll("button")].forEach((d, i) => d.classList.toggle("on", i === state.slide));
}
function goToSlide(i) { state.slide = (i + state.hero.length) % state.hero.length; updateSlider(); startAuto(); }
function startAuto() {
  clearInterval(state.autoTimer);
  if (state.hero.length > 1) state.autoTimer = setInterval(() => { state.slide = (state.slide + 1) % state.hero.length; updateSlider(); }, 4500);
}


// swipe
(function swipe() {
  let sx = 0, ex = 0;
  const vp = () => $("heroSlider");
  document.addEventListener("touchstart", e => { if (vp()) sx = e.changedTouches[0].screenX; }, { passive: true });
  document.addEventListener("touchend", e => {
    ex = e.changedTouches[0].screenX; const diff = sx - ex;
    if (Math.abs(diff) > 40) goToSlide(state.slide + (diff > 0 ? 1 : -1));
  }, { passive: true });
})();

// ---------- category cards ----------
function wpCard(img, extra = "") {
  return `<button class="wp-card ${extra}" data-open="${img.id}">
    <img src="${esc(img.thumb_url)}" alt="${esc(img.title)}" loading="lazy">
    <div class="scrim"></div>
    <span class="res">${esc(resLabel(img))}</span>
    <span class="cap">${esc(img.title)}</span>
  </button>`;
}
function bindCards(scope, list) {
  // list = the exact visible order; clicking opens THAT image at THAT index (fixes wrong-image bug)
  scope.querySelectorAll(".wp-card").forEach((b, i) => b.addEventListener("click", () => {
    if (list && list[i]) openAt(list, i);
    else openById(b.dataset.open);
  }));
}

function renderCats(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const filtered = state.cats.filter(c => !q || c.name.toLowerCase().includes(q));
  $("categoryCountLabel").textContent = `${filtered.length} ${filtered.length === 1 ? "category" : "categories"}`;
  const grid = $("categoriesGrid");
  grid.innerHTML = filtered.map(c => `
    <button class="cat-card" data-cat="${c.id}">
      <img src="${esc(c.thumb)}" alt="${esc(c.name)}" loading="lazy">
      <div class="scrim"></div>
      <div class="txt"><h3>${esc(c.name)}</h3><p>${c.count} wallpapers • 4K</p></div>
    </button>`).join("");
  grid.querySelectorAll(".cat-card").forEach(el => el.addEventListener("click", () => openCategory(el.dataset.cat)));
}

// ---------- content-aware search ----------
function searchImages(q) {
  const ql = q.toLowerCase(), out = [];
  for (const img of state.imgs) {
    const cat = state.catById[img.category];
    const hay = [img.topic, img.title, img.category, cat ? cat.name : "", ...(img.tags || [])].join(" ").toLowerCase();
    let hit = hay.includes(ql);
    if (!hit && cat && (cat.keywords || []).some(k => k && k.toLowerCase().includes(ql))) hit = true;
    // Color search: "blue sky", "red car", etc.
    if (!hit && img.colors && img.colors.length) {
      const cols = img.colors;
      // Direct color name match (e.g. "blue" matches color_name)
      if (img.color_name && img.color_name.toLowerCase() === ql) hit = true;
      // Named colors
      if (!hit && cols.some(c => String(c).toLowerCase() === ql)) hit = true;
      // Hue-based match
      if (!hit && COLOR_WORDS[ql] && cols.some(c => String(c).startsWith("#") && colorMatches(c, COLOR_WORDS[ql]))) hit = true;
    }
    if (hit) out.push(img);
  }
  return out;
}
function runSearch(raw) {
  const q = raw.trim();
  if (!q) {
    $("resultsSection").classList.add("hidden");
    $("browseSection").classList.remove("hidden");
    renderCats("");
    return;
  }
  renderCats(q); // keep a live category-name filter too
  const res = shuffleArr(searchImages(q)).slice(0, 48);
  $("browseSection").classList.toggle("hidden", res.length > 0);
  $("resultsSection").classList.remove("hidden");
  $("emptyResults").classList.toggle("hidden", res.length > 0);
  $("resultsCount").textContent = res.length ? `${res.length} wallpaper${res.length === 1 ? "" : "s"}` : "no matches";
  const g = $("resultsGrid");
  g.innerHTML = res.map(img => wpCard(img)).join("");
  bindCards(g, res);
}

// ---------- category detail ----------
function openCategory(id) {
  const cat = state.catById[id];
  if (!cat) return;
  if (!state.catShuffle) state.catShuffle = {};
  if (!state.catShuffle[id]) state.catShuffle[id] = shuffleArr(state.imgs.filter(i => i.category === id));
  const imgs = state.catShuffle[id];
  $("detailCategoryTitle").textContent = cat.name;
  $("detailCategoryCount").textContent = `${cat.count} wallpapers • 4K UHD`;
  const g = $("catGrid");
  g.innerHTML = imgs.map(img => wpCard(img)).join("");
  bindCards(g, imgs);
  $("homeView").classList.add("hidden");
  $("categoryView").classList.remove("hidden");
  window.scrollTo({ top: 0 });
}
function showHome() {
  $("categoryView").classList.add("hidden");
  $("homeView").classList.remove("hidden");
  window.scrollTo({ top: 0 });
}

// ---------- preview modal : phone frame + smooth in-context slider ----------
function openAt(list, index) {
  state.modalList = list && list.length ? list : state.imgs;
  state.modalIndex = Math.max(0, Math.min(index || 0, state.modalList.length - 1));
  state.current = state.modalList[state.modalIndex];
  $("previewModal").classList.add("open");
  document.body.style.overflow = "hidden";
  renderModalImage(0);
}
function openPreview(img, list) {
  const l = list && list.length ? list : state.modalList;
  const idx = l.findIndex(x => x.id === img.id);
  if (idx >= 0) openAt(l, idx);
  else openAt([img], 0);
}
function openById(id) {
  const img = state.imgs.find(x => x.id === id);
  if (img) openPreview(img, state.imgs.filter(i => i.category === img.category));
}
function renderModalImage(dir) {
  const img = state.modalList[state.modalIndex];
  if (!img) return;
  state.current = img;
  const frame = $("phoneFrame"), im = $("modalImage");
  const apply = () => {
    state.fitMode = null; // auto-fit per image (reset on every navigation)
    im.classList.remove("loaded", "fit");
    const blur = $("modalBlur");
    blur.src = img.thumb_url; blur.classList.add("on", "loaded"); // blurred backdrop = filled space, never weird empty bars
    // coverflow peeks show the actual previous / next images of THIS list (fogged by CSS)
    const L = state.modalList, n = L.length;
    if (n > 1) {
      $("peekPrev").src = L[(state.modalIndex - 1 + n) % n].thumb_url;
      $("peekNext").src = L[(state.modalIndex + 1) % n].thumb_url;
    }
    $("modalSpinner").style.display = "block";
    im.onload = () => {
      im.classList.add("loaded"); $("modalSpinner").style.display = "none";
      applyFitMode(im);
    };
    im.onerror = () => { im.src = img.thumb_url; im.classList.add("loaded"); $("modalSpinner").style.display = "none"; };
    im.src = img.full_url;
    $("modalTitle").textContent = img.title;
    $("modalRes").textContent = resLabel(img) + " UHD";
    $("modalCounter").textContent = `${state.modalIndex + 1} / ${state.modalList.length}`;
    frame.classList.remove("slide-out-l", "slide-out-r");
  };
  if (dir) {
    frame.classList.add(dir < 0 ? "slide-out-l" : "slide-out-r");
    setTimeout(apply, 180);
  } else apply();
}
function applyFitMode(im) {
  // Wide/landscape pictures: show the COMPLETE image, minimized (fit) - the phone frame
  // shrinks to hug the picture's own shape, with the blurred copy behind it.
  // Tall/phone pictures: fill the whole tall phone frame (fill / cover crop).
  const frameAspect = 9 / 16;
  const aspect = im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 1;
  const mode = state.fitMode || (aspect > frameAspect * 1.05 ? "fit" : "fill");
  const fit = mode === "fit";
  im.classList.toggle("fit", fit);
  $("phoneFrame").classList.toggle("fit-frame", fit);
  $("modalBlur").classList.remove("on"); // frame now hugs the image - no bars to fill, keep it crisp
  $("fitLabel").textContent = fit ? "Fit" : "Fill";
  // size the frame in px so a fitted landscape image is large, not a thin strip
  const stage = $("modalStage"), frame = $("phoneFrame");
  const sw = Math.max(200, stage.clientWidth - 110), sh = Math.max(200, stage.clientHeight - 8);
  let w, h;
  if (fit) {
    w = Math.min(sw, sh * aspect); h = w / aspect;
    if (h > sh) { h = sh; w = h * aspect; }
  } else {
    h = Math.min(sh, sw / frameAspect); w = h * frameAspect;
  }
  frame.style.width = Math.round(w) + "px";
  frame.style.height = Math.round(h) + "px";
  // coverflow peeks: same size as frame, tucked beside it, leaning in (rotateY)
  const prev = $("peekPrev"), next = $("peekNext");
  const cx = stage.clientWidth / 2, cy = stage.clientHeight / 2, off = 14;
  const showPeeks = state.modalList.length > 1;
  [prev, next].forEach(p => { p.classList.toggle("hidden-peek", !showPeeks); p.style.width = Math.round(w) + "px"; p.style.height = Math.round(h) + "px"; p.style.top = Math.round(cy - h / 2) + "px"; });
  prev.style.left = Math.round(cx - w - off) + "px";
  prev.style.transform = "translateY(0) rotateY(24deg) scale(.84)";
  next.style.left = Math.round(cx + off) + "px";
  next.style.transform = "translateY(0) rotateY(-24deg) scale(.84)";
}
function modalStep(step) {
  if (!state.modalList.length) return;
  state.modalIndex = (state.modalIndex + step + state.modalList.length) % state.modalList.length;
  renderModalImage(step);
}
function closePreview() {
  $("previewModal").classList.remove("open");
  $("modalImage").removeAttribute("src");
  document.body.style.overflow = "";
}
async function download() {
  const img = state.current;
  if (!img) return;
  showToast("Preparing download…");
  try {
    const r = await fetch(img.full_url);
    if (!r.ok) throw new Error("http " + r.status);
    const blob = await r.blob();
    const ext = (img.full_url.split(".").pop() || "jpg").split("?")[0].toLowerCase();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `wall4u-${img.id}.${["jpg","jpeg","png","webp"].includes(ext) ? ext : "jpg"}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    showToast("Download started");
  } catch (e) {
    window.open(img.full_url, "_blank", "noopener");
    showToast("Opened full-size image — long-press / save from the new tab");
  }
}
async function shareCurrent() {
  const img = state.current;
  if (!img) return;
  const url = img.full_url.startsWith("http") ? img.full_url : location.origin + "/" + img.full_url;
  const text = `${img.title} — Wall4U 4K (${img.res || resLabel(img)})`;
  if (navigator.share) {
    try { await navigator.share({ title: "Wall4U 4K", text, url }); } catch (e) { /* user cancelled */ }
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(url); showToast("Link copied to clipboard"); }
    catch (e) { showToast("Copy failed — open Download instead"); }
  } else {
    showToast("Sharing not supported in this browser");
  }
}
function surprise() {
  const img = state.imgs[Math.floor(Math.random() * state.imgs.length)];
  closeDrawer();
  if (img) openPreview(img, state.imgs.filter(i => i.category === img.category));
}

// ---------- drawer ----------
function openDrawer() { $("drawerBackdrop").classList.add("open"); $("sideDrawer").classList.add("open"); }
function closeDrawer() { $("drawerBackdrop").classList.remove("open"); $("sideDrawer").classList.remove("open"); }

// ---------- theme ----------
function toggleTheme() {
  const root = document.documentElement;
  const light = root.classList.toggle("light");
  root.classList.toggle("dark", !light);
  $("iconSun").style.display = light ? "block" : "none";
  $("iconMoon").style.display = light ? "none" : "block";
  showToast(light ? "Light mode" : "Dark mode");
}

// ---------- toast ----------
let toastTimer = null;
function showToast(msg) {
  $("toastText").textContent = msg;
  const t = $("toast");
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

// ---------- wiring ----------
function wire() {
  $("menuBtn").addEventListener("click", openDrawer);
  $("closeDrawer").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  $("drawerHome").addEventListener("click", () => { closeDrawer(); showHome(); });
  $("drawerRandom").addEventListener("click", surprise);
  $("logoHome").addEventListener("click", showHome);
  $("backToHome").addEventListener("click", showHome);
  $("prevSlide").addEventListener("click", () => goToSlide(state.slide - 1));
  $("nextSlide").addEventListener("click", () => goToSlide(state.slide + 1));
  $("closeModal").addEventListener("click", closePreview);
  $("previewModal").addEventListener("click", e => { if (e.target === $("previewModal")) closePreview(); });
  $("downloadBtn").addEventListener("click", download);
  $("shareBtn").addEventListener("click", shareCurrent);
  $("fitBtn").addEventListener("click", () => {
    const im = $("modalImage");
    const nowFit = im.classList.contains("fit");
    state.fitMode = nowFit ? "fill" : "fit";
    applyFitMode(im);
    showToast(nowFit ? "Fill — edge-to-edge phone wallpaper" : "Fit — full image, minimized");
  });
  $("modalPrev").addEventListener("click", () => modalStep(-1));
  $("modalNext").addEventListener("click", () => modalStep(1));
  $("peekPrev").addEventListener("click", () => modalStep(-1));
  $("peekNext").addEventListener("click", () => modalStep(1));
  // swipe inside the phone frame
  let msx = 0;
  const stage = $("modalStage");
  window.addEventListener("resize", () => { if ($("previewModal").classList.contains("open")) applyFitMode($("modalImage")); });
  stage.addEventListener("touchstart", e => { msx = e.changedTouches[0].screenX; }, { passive: true });
  stage.addEventListener("touchend", e => {
    const diff = msx - e.changedTouches[0].screenX;
    if (Math.abs(diff) > 45) modalStep(diff > 0 ? 1 : -1);
  }, { passive: true });
  $("themeToggle").addEventListener("click", toggleTheme);
  $("searchInput").addEventListener("input", e => runSearch(e.target.value));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { closePreview(); closeDrawer(); }
    if (e.key === "ArrowLeft" && $("previewModal").classList.contains("open")) modalStep(-1);
    if (e.key === "ArrowRight" && $("previewModal").classList.contains("open")) modalStep(1);
  });
}

// ---------- init ----------
load();
wire();
