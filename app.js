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
  favs: new Set(JSON.parse(localStorage.getItem("wall4u_favs") || "[]")),
  settings: Object.assign({ theme: "dark", accent: "emerald", density: "cozy", hq: "hq", autoUpdate: true, family: true },
    JSON.parse(localStorage.getItem("wall4u_settings") || "{}")),
  adjust: { on: false, x: 0, y: 0, s: 1, bright: 100, contrast: 100, sat: 100 },
  parallax: false,
  zoom: { x: 0, y: 0, s: 1, baseW: 0, baseH: 0 },
  profile: (() => { try { return JSON.parse(localStorage.getItem("wall4u_profile") || "null"); } catch (e) { return null; } })(),
  history: [],
  downloads: [],
  collections: [],
  uploads: [],
  backTarget: "home",
  pendingAfterLogin: null,
  requireAccount: false,
  authMode: "guest",
  authEmail: "",
  emailMode: "signin",
  tempAvatar: 0,
  editingProfile: false,
};

// image fallback: thumbnail 403/404 -> full-size URL -> cache-busted retry (kills black cards)
window.imgErr = function (el) {
  const full = el.dataset.full;
  if (full && el.src !== full) { el.src = full; return; }
  if (!el.dataset.retried) { el.dataset.retried = "1"; el.src = el.src.split("?")[0] + "?t=" + Date.now(); }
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

// ---------- family filter ----------
const FAMILY_BLOCK_WORDS = ["sexy", "bikini", "lingerie", "nude", "naked", "swimsuit", "cleavage", "stripper", "underwear", "seductive"];
function isFamilyBlocked(img) {
  const hay = [img.title, img.category, (img.tags || []).join(" ")].join(" ").toLowerCase();
  return FAMILY_BLOCK_WORDS.some(w => hay.includes(w));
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
  if (state.settings.family !== false) state.imgs = state.imgs.filter(i => !isFamilyBlocked(i));
  state.catShuffle = {};
  state.cats = [...new Set(state.imgs.map(i => i.category))].map((id, i) => {
    const catImgs = state.imgs.filter(x => x.category === id);
    const cover = catImgs.length ? catImgs[Math.floor(Math.random() * catImgs.length)] : null;
    // menu covers: highest quality (full-size) by default, thumbnails only in "fast" mode
    return {id, name: id.charAt(0).toUpperCase() + id.slice(1), count: catImgs.length,
      thumb: cover ? (state.settings.hq === "fast" ? cover.thumb_url : cover.full_url) : "",
      thumbFull: cover ? cover.full_url : ""};
  });
  state.catById = {}; state.cats.forEach(c => (state.catById[c.id] = c));
  state.hero = state.imgs.slice(0, 6);

  $("homeLoader").classList.add("hidden");
  $("appInfo").textContent = `${state.imgs.length} wallpapers across ${state.cats.length} categories, served via jsDelivr CDN.`;
  $("drawerFoot").textContent = (state.data.source || "Wall4U 4K");
  renderHero();
  renderCats("");
  startAuto();
  // shared link (?wallpaper=<id>): land directly on that wallpaper in the app
  const sharedId = new URLSearchParams(location.search).get("wallpaper");
  if (sharedId) {
    const shared = state.imgs.find(i => i.id === sharedId);
    if (shared) openPreview(shared, state.imgs.filter(i => i.category === shared.category));
  }
}

// ---------- hero slider ----------
function renderHero() {
  const track = $("sliderTrack"), dots = $("sliderDots");
  track.innerHTML = state.hero.map(img => `
    <div class="slide">
      <img src="${esc(img.full_url)}" onerror="imgErr(this)" alt="${esc(img.title)}" loading="lazy" decoding="async">
      <div class="scrim"></div>
      <div class="content">
        <span class="hero-badge"><span class="gdot"></span>Random Pick • ${esc(resLabel(img))}</span>
        <button class="viewbtn" data-open="${img.id}">${ICON.eye} View</button>
      </div>
    </div>`).join("");
  dots.innerHTML = state.hero.map((_, i) => `<button data-dot="${i}" aria-label="Slide ${i + 1}"></button>`).join("");
  track.querySelectorAll(".viewbtn").forEach((b, i) => b.addEventListener("click", () => openAt(state.hero, i)));
  dots.querySelectorAll("button").forEach(b => b.addEventListener("click", () => goToSlide(+b.dataset.dot)));
  track.querySelectorAll("img").forEach(img => {
    if (img.complete && img.naturalWidth > 0) img.classList.add("loaded");
    else img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  });
  updateSlider();
}
function updateSlider() {
  $("sliderTrack").style.transform = `translateX(-${state.slide * 100}%)`;
  [...$("sliderDots").querySelectorAll("button")].forEach((d, i) => d.classList.toggle("on", i === state.slide));
}
function goToSlide(i) { state.slide = (i + state.hero.length) % state.hero.length; updateSlider(); startAuto(); }
function startAuto() {
  clearInterval(state.autoTimer);
  if (state.settings.autoUpdate === false) return;
  if (state.hero.length > 1) state.autoTimer = setInterval(() => { state.slide = (state.slide + 1) % state.hero.length; updateSlider(); }, 4500);
}


// swipe (scoped to the hero slider only)
(function swipe() {
  let sx = 0;
  const vp = () => $("heroSlider");
  document.addEventListener("touchstart", e => { const v = vp(); if (v && v.contains(e.target)) sx = e.changedTouches[0].screenX; }, { passive: true });
  document.addEventListener("touchend", e => {
    const v = vp(); if (!v || !v.contains(e.target)) return;
    const diff = sx - e.changedTouches[0].screenX;
    if (Math.abs(diff) > 40) goToSlide(state.slide + (diff > 0 ? 1 : -1));
  }, { passive: true });
})();

// ---------- category cards ----------
function wpCard(img, extra = "") {
  return `<button class="wp-card ${extra}" data-open="${img.id}">
    <img src="${esc(img.full_url)}" onerror="imgErr(this)" alt="${esc(img.title)}" loading="lazy" decoding="async">
    <div class="scrim"></div>
    <span class="res">${esc(resLabel(img))}</span>
  </button>`;
}
function bindCards(scope, list) {
  // list = the exact visible order; clicking opens THAT image at THAT index (fixes wrong-image bug)
  scope.querySelectorAll(".wp-card").forEach((b, i) => {
    b.addEventListener("click", () => {
      if (list && list[i]) openAt(list, i);
      else openById(b.dataset.open);
    });
    // mark image as loaded when it finishes — triggers shimmer removal
    const img = b.querySelector("img");
    if (img) {
      if (img.complete && img.naturalWidth > 0) img.classList.add("loaded");
      else img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
    }
  });
}

function renderCats(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const filtered = state.cats.filter(c => !q || c.name.toLowerCase().includes(q));
  $("categoryCountLabel").textContent = `${filtered.length} ${filtered.length === 1 ? "category" : "categories"}`;
  const grid = $("categoriesGrid");
  grid.innerHTML = filtered.map(c => `
    <button class="cat-card" data-cat="${c.id}">
      <img src="${esc(c.thumb)}" data-full="${esc(c.thumbFull || c.thumb)}" onerror="imgErr(this)" alt="${esc(c.name)}" loading="lazy" decoding="async">
      <div class="scrim"></div>
      <div class="txt"><h3>${esc(c.name)}</h3></div>
    </button>`).join("");
  grid.querySelectorAll(".cat-card").forEach(el => {
    el.addEventListener("click", () => openCategory(el.dataset.cat));
    const img = el.querySelector("img");
    if (img) {
      if (img.complete && img.naturalWidth > 0) img.classList.add("loaded");
      else img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
    }
  });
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
  state.backTarget = "home";
  $("homeView").classList.add("hidden");
  $("profileView").classList.add("hidden");
  $("settingsView").classList.add("hidden");
  $("categoryView").classList.remove("hidden");
  window.scrollTo({ top: 0 });
}
function showHome() {
  state.backTarget = "home";
  $("categoryView").classList.add("hidden");
  $("profileView").classList.add("hidden");
  $("settingsView").classList.add("hidden");
  $("homeView").classList.remove("hidden");
  $("avatarBtn").style.display = "";
  window.scrollTo({ top: 0 });
}

// ---------- preview modal : phone frame + smooth in-context slider ----------
function openAt(list, index) {
  state.modalList = list && list.length ? list : state.imgs;
  state.modalIndex = Math.max(0, Math.min(index || 0, state.modalList.length - 1));
  state.current = state.modalList[state.modalIndex];
  if (state.current) recordHistory(state.current.id);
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
    state.fitMode = null; // auto per image (reset on every navigation)
    resetAdjust(); setParallax(false); updateFavBtn();
    const hint = $("tapHint"); if (hint) hint.style.opacity = "1";
    im.classList.remove("loaded", "fit");
    const blur = $("modalBlur");
    blur.src = img.thumb_url; blur.classList.add("on", "loaded"); // blurred backdrop = filled space, never weird empty bars
    // coverflow peeks show the actual previous / next images of THIS list (fogged by CSS)
    const L = state.modalList, n = L.length;
    if (n > 1) {
      $("peekPrev").src = L[(state.modalIndex - 1 + n) % n].thumb_url;
      $("peekNext").src = L[(state.modalIndex + 1) % n].thumb_url;
    }
    $("modalSpinner").style.opacity = "1";
    im.onload = () => {
      im.classList.add("loaded"); $("modalSpinner").style.opacity = "0";
      applyFitMode(im);
      // preload adjacent full images so swiping is instant
      if (L.length > 1) {
        const p = new Image(); p.src = L[(state.modalIndex - 1 + n) % n].full_url;
        const nx = new Image(); nx.src = L[(state.modalIndex + 1) % n].full_url;
      }
    };
    im.onerror = () => { im.onerror = null; im.src = img.thumb_url; im.classList.add("loaded"); $("modalSpinner").style.opacity = "0"; };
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
  // Default: FILL — every picture fills the tall phone frame big and edge-to-edge,
  // exactly like a real installed wallpaper. "Fit" (toggle) shows the complete image.
  const frameAspect = 9 / 16;
  const aspect = im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 1;
  const mode = state.fitMode || "fill";
  const fit = mode === "fit";
  im.classList.toggle("fit", fit);
  $("phoneFrame").classList.toggle("fit-frame", fit);
  $("modalBlur").classList.remove("on");
  ["fitLabel", "fitLabel2"].forEach(id => { const e = $(id); if (e) e.textContent = fit ? "Fit" : "Fill"; });
  // size the frame in px — use (almost) the whole stage so the preview is as large as the screen allows
  const stage = $("modalStage"), frame = $("phoneFrame");
  const sw = Math.max(220, stage.clientWidth - 28), sh = Math.max(220, stage.clientHeight - 8);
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
  closeSheet(); closeShareSheet(); closeZoom(); resetAdjust(); setParallax(false);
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
    showToast("Download started"); recordDownload(img.id);
  } catch (e) {
    window.open(img.full_url, "_blank", "noopener");
    showToast("Opened full-size image — long-press / save from the new tab"); recordDownload(img.id);
  }
}
function shareLinkFor(img) {
  const dir = location.pathname.replace(/[^/]*$/, "");
  const url = location.origin + dir + "preview.html?wallpaper=" + encodeURIComponent(img.id);
  const text = `${img.title} — Wall4U 4K (${img.res || resLabel(img)})\nOpen it in the Wall4U app (free):`;
  return { url, text, full: text + "\n" + url };
}
function openShareSheet() { $("shareBackdrop").classList.add("open"); $("shareSheet").classList.add("open"); }
function closeShareSheet() { $("shareBackdrop").classList.remove("open"); $("shareSheet").classList.remove("open"); }
async function copyShareLink(url) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(url); showToast("App link copied — send it anywhere: it opens Wall4U on this wallpaper"); return; } catch (e) { /* fall through */ }
  }
  window.open(url, "_blank", "noopener");
  showToast("Opened the app link — send this link anywhere to share this wallpaper");
}
async function nativeShare(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: "Wall4U 4K", text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; /* user cancelled */ }
  }
  copyShareLink(url);
}
function shareVia(target) {
  const img = state.current; if (!img) return;
  const { url, text, full } = shareLinkFor(img);
  closeShareSheet();
  if (target === "whatsapp") window.open("https://wa.me/?text=" + encodeURIComponent(full), "_blank", "noopener");
  else if (target === "telegram") window.open("https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(text), "_blank", "noopener");
  else if (target === "x") window.open("https://twitter.com/intent/tweet?text=" + encodeURIComponent(full), "_blank", "noopener");
  else if (target === "email") location.href = "mailto:?subject=" + encodeURIComponent("Wall4U 4K wallpaper") + "&body=" + encodeURIComponent(full);
  else if (target === "copy") copyShareLink(url);
  else nativeShare(url, text);
}
async function shareCurrent() {
  const img = state.current;
  if (!img) return;
  const { url, text } = shareLinkFor(img);
  // Android: straight to the system where-to-share sheet (WhatsApp, Messenger, ...)
  if (navigator.share && /Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ title: "Wall4U 4K", text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; /* user cancelled */ }
  }
  // Everywhere else: show the Share-to sheet (WhatsApp, Telegram, X, Email, More, Copy)
  openShareSheet();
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
  const light = state.settings.theme !== "light";
  state.settings.theme = light ? "light" : "dark";
  saveSettings(); applySettings();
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

// ---------- adjust mode (drag to pan, pinch/scroll/buttons to zoom, sliders) ----------
function applyAdjust() {
  const a = state.adjust, wrap = $("imgWrap"), im = $("modalImage");
  if (!wrap || !im) return;
  wrap.style.transform = `translate(${a.x}px, ${a.y}px) scale(${a.s})`;
  im.style.filter = `brightness(${a.bright}%) contrast(${a.contrast}%) saturate(${a.sat}%)`;
  const lbl = $("adjScaleLabel"); if (lbl) lbl.textContent = Math.round(a.s * 100) + "%";
}
function resetAdjust() {
  state.adjust = { on: false, x: 0, y: 0, s: 1, bright: 100, contrast: 100, sat: 100 };
  const bar = $("adjustBar"); if (bar) bar.classList.add("hidden");
  const fr = $("phoneFrame"); if (fr) fr.classList.remove("adjusting");
  ["adjBright", "adjContrast", "adjSat"].forEach(id => { const e = $(id); if (e) e.value = 100; });
  applyAdjust();
}
function setAdjust(on) {
  state.adjust.on = on;
  $("adjustBar").classList.toggle("hidden", !on);
  $("phoneFrame").classList.toggle("adjusting", on);
  const hint = $("tapHint"); if (hint) hint.style.opacity = on ? "0" : "1";
}
function clampAdjust() {
  const a = state.adjust;
  a.s = Math.max(1, Math.min(4, a.s));
  if (a.s === 1) { a.x = 0; a.y = 0; }
}

// ---------- favorites ----------
function saveFavs() { localStorage.setItem("wall4u_favs", JSON.stringify([...state.favs])); const c = $("favCount"); if (c) c.textContent = state.favs.size; }
function updateFavBtn() {
  const b = $("favBtn"); if (!b || !state.current) return;
  b.classList.toggle("faved", state.favs.has(state.current.id));
}
function toggleFav() {
  if (!state.current) return;
  const id = state.current.id;
  if (state.favs.has(id)) { state.favs.delete(id); showToast("Removed from Favorites"); }
  else { state.favs.add(id); showToast("Added to Favorites"); }
  saveFavs(); updateFavBtn();
}
function openFavorites(backTarget) {
  closeDrawer();
  const imgs = state.imgs.filter(i => state.favs.has(i.id));
  openListPage("Favorites", imgs, "No favorites yet — open any wallpaper and tap the heart.", backTarget || "home");
}

// ---------- 3D parallax ----------
function setParallax(on) {
  state.parallax = on;
  const fr = $("phoneFrame");
  fr.classList.toggle("parallax-on", on);
  const st = $("parallaxState"); if (st) st.textContent = on ? "On" : "Off";
  if (!on) { fr.style.transform = ""; applyAdjust(); }
  else { state.adjust.s = Math.max(state.adjust.s, 1.12); applyAdjust(); showToast("3D Parallax on — move your device / mouse over the image"); }
}
function parallaxTilt(dx, dy) {
  if (!state.parallax) return;
  $("phoneFrame").style.transform = `perspective(900px) rotateY(${dx * 7}deg) rotateX(${-dy * 7}deg)`;
}

// ---------- full-size zoom view ----------
function openZoom() {
  const img = state.current; if (!img) return;
  closeSheet();
  const zv = $("zoomView"), zi = $("zoomImage"), zs = $("zoomStage");
  $("zoomTitle").textContent = img.title;
  state.zoom = { x: 0, y: 0, s: 1, baseW: 0, baseH: 0 };
  zi.onerror = () => { zi.onerror = null; zi.src = img.thumb_url; };
  zi.onload = () => {
    const sw = zs.clientWidth, sh = zs.clientHeight;
    const sc = Math.min(sw / zi.naturalWidth, sh / zi.naturalHeight);
    state.zoom.baseW = zi.naturalWidth * sc; state.zoom.baseH = zi.naturalHeight * sc;
    applyZoom();
  };
  zi.src = img.full_url;
  zv.classList.add("open");
  document.body.style.overflow = "hidden";
}
function applyZoom() {
  const z = state.zoom, zi = $("zoomImage");
  zi.style.width = z.baseW + "px"; zi.style.height = z.baseH + "px";
  zi.style.transform = `translate(-50%, -50%) translate(${z.x}px, ${z.y}px) scale(${z.s})`;
}
function closeZoom() { $("zoomView").classList.remove("open"); }

// ---------- action sheet ----------
function openSheet() {
  $("sheetBackdrop").classList.add("open"); $("actionSheet").classList.add("open");
  const inCol = state.current && state.collections.some(c => c.ids.includes(state.current.id));
  document.querySelectorAll('#actionSheet [data-act="remove-collect"]').forEach(b => b.classList.toggle("collect-on", !!inCol));
  document.querySelectorAll('#actionSheet [data-act="collect"]').forEach(b => b.classList.toggle("collect-on", !inCol));
}
function closeSheet() { $("sheetBackdrop").classList.remove("open"); $("actionSheet").classList.remove("open"); }
async function setWallpaperMode(mode) {
  const img = state.current; if (!img) return;
  closeSheet();
  // native bridge (Android app shell) if present
  const bridge = window.Wall4UWallpaper || window.AndroidWallpaper || (window.Android && window.Android.setWallpaper ? window.Android : null);
  if (bridge && typeof bridge.setWallpaper === "function") {
    try { bridge.setWallpaper(img.full_url, mode); showToast("Setting wallpaper…"); return; } catch (e) { /* fall through */ }
  }
  // web: download the full-size file, then guide the user (browsers cannot set a system wallpaper)
  await download();
  const label = mode === "home" ? "home screen" : mode === "lock" ? "lock screen" : "both home & lock screens";
  setTimeout(() => showToast(`Saved — open it from your gallery/downloads and choose "Set as wallpaper" for ${label}`), 900);
}
function sheetAction(act) {
  switch (act) {
    case "parallax": setParallax(!state.parallax); break;
    case "set-home": setWallpaperMode("home"); break;
    case "set-lock": setWallpaperMode("lock"); break;
    case "set-both": setWallpaperMode("both"); break;
    case "adjust": closeSheet(); setAdjust(true); showToast("Adjust: drag to pan, pinch to zoom"); break;
    case "zoom": openZoom(); break;
    case "save": closeSheet(); download(); break;
    case "collect": closeSheet(); addToCollection(); break;
    case "remove-collect": closeSheet(); removeFromCollection(); break;
    case "share": closeSheet(); shareCurrent(); break;
  }
}

// ---------- settings ----------
const ACCENTS = {
  emerald: ["#34d399", "#10b981"], violet: ["#a78bfa", "#8b5cf6"], blue: ["#60a5fa", "#3b82f6"],
  rose: ["#fb7185", "#f43f5e"], amber: ["#fbbf24", "#f59e0b"], cyan: ["#22d3ee", "#06b6d4"],
};
function saveSettings() { localStorage.setItem("wall4u_settings", JSON.stringify(state.settings)); }
function applySettings() {
  const s = state.settings, root = document.documentElement;
  root.dataset.theme = s.theme;
  const light = s.theme === "light";
  root.classList.toggle("light", light); root.classList.toggle("dark", !light);
  const sun = $("iconSun"), moon = $("iconMoon");
  if (sun) sun.style.display = light ? "block" : "none";
  if (moon) moon.style.display = light ? "none" : "block";
  const [a1, a2] = ACCENTS[s.accent] || ACCENTS.emerald;
  root.style.setProperty("--emerald", a1); root.style.setProperty("--emerald-600", a2);
  document.body.classList.toggle("compact", s.density === "compact");
  document.querySelectorAll("#themeSwatches button").forEach(b => b.classList.toggle("on", b.dataset.themeVal === s.theme));
  document.querySelectorAll("#accentSwatches button").forEach(b => b.classList.toggle("on", b.dataset.accent === s.accent));
  document.querySelectorAll("#densitySeg button").forEach(b => b.classList.toggle("on", b.dataset.density === s.density));
  document.querySelectorAll("#hqSeg button").forEach(b => b.classList.toggle("on", b.dataset.hq === s.hq));
}
function updateSetting(key, val, msg) {
  const rerender = key === "hq" && state.imgs.length;
  state.settings[key] = val; saveSettings(); applySettings();
  if (rerender) { // rebuild category covers at the chosen quality
    state.cats.forEach(c => {
      const pool = state.imgs.filter(x => x.category === c.id);
      const cover = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      c.thumb = cover ? (val === "fast" ? cover.thumb_url : cover.full_url) : "";
      c.thumbFull = cover ? cover.full_url : "";
    });
    renderCats($("searchInput") ? $("searchInput").value : "");
  }
  showToast(msg || "Settings saved");
}
function openSettings() { closeDrawer(); $("sheetBackdrop").classList.add("open"); $("settingsPanel").classList.add("open"); }
function closeSettings() { $("settingsPanel").classList.remove("open"); if (!$("actionSheet").classList.contains("open")) $("sheetBackdrop").classList.remove("open"); }

// ---------- pointer pan / pinch (shared by preview frame + zoom stage) ----------
function attachPanZoom(el, getState, apply, opts = {}) {
  const pointers = new Map();
  let lastDist = 0, moved = 0, downAt = 0;
  el.addEventListener("pointerdown", e => {
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer — ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0; downAt = Date.now();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      lastDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  el.addEventListener("pointermove", e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const st = getState();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastDist > 0) { st.s *= d / lastDist; }
      lastDist = d; moved = 99;
    } else if (pointers.size === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (opts.canPan(st)) { st.x += dx; st.y += dy; }
    }
    if (opts.clamp) opts.clamp(st);
    apply();
  });
  const end = e => {
    const wasTap = pointers.size === 1 && moved < 8 && Date.now() - downAt < 350;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastDist = 0;
    if (wasTap && opts.onTap) opts.onTap();
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", e => pointers.delete(e.pointerId));
  el.addEventListener("wheel", e => {
    e.preventDefault();
    const st = getState();
    st.s *= e.deltaY < 0 ? 1.12 : 0.89;
    if (opts.clamp) opts.clamp(st);
    apply();
  }, { passive: false });
}

// ---------- wiring ----------
function wire() {
  $("menuBtn").addEventListener("click", openDrawer);
  $("closeDrawer").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  $("drawerHome").addEventListener("click", () => { closeDrawer(); showHome(); });
  $("drawerRandom").addEventListener("click", surprise);
  $("logoHome").addEventListener("click", showHome);
  $("backToHome").addEventListener("click", () => { if (state.backTarget === "profile") showProfile(); else if (state.backTarget === "settings") showSettingsView("settings"); else showHome(); });
  $("prevSlide").addEventListener("click", () => goToSlide(state.slide - 1));
  $("nextSlide").addEventListener("click", () => goToSlide(state.slide + 1));
  $("closeModal").addEventListener("click", closePreview);
  $("previewModal").addEventListener("click", e => { if (e.target === $("previewModal")) closePreview(); });
  $("downloadBtn").addEventListener("click", download);
  $("shareBtn").addEventListener("click", shareCurrent);
  $("favBtn").addEventListener("click", toggleFav);
  $("moreBtn").addEventListener("click", openSheet);
  $("sheetBackdrop").addEventListener("click", () => { closeSheet(); closeSettings(); });
  document.querySelectorAll("#actionSheet [data-act]").forEach(b => b.addEventListener("click", () => sheetAction(b.dataset.act)));
  document.querySelectorAll("#shareSheet [data-share]").forEach(b => b.addEventListener("click", () => shareVia(b.dataset.share)));
  $("shareBackdrop").addEventListener("click", closeShareSheet);
  $("drawerFavs").addEventListener("click", openFavorites);
  $("drawerSettings").addEventListener("click", openSettings);
  $("closeSettings").addEventListener("click", closeSettings);
  document.querySelectorAll("#themeSwatches button").forEach(b => b.addEventListener("click", () => updateSetting("theme", b.dataset.themeVal, "Theme: " + b.textContent.trim())));
  document.querySelectorAll("#accentSwatches button").forEach(b => b.addEventListener("click", () => updateSetting("accent", b.dataset.accent, "Accent: " + b.textContent.trim())));
  document.querySelectorAll("#densitySeg button").forEach(b => b.addEventListener("click", () => updateSetting("density", b.dataset.density, "Design updated")));
  document.querySelectorAll("#hqSeg button").forEach(b => b.addEventListener("click", () => updateSetting("hq", b.dataset.hq, b.dataset.hq === "hq" ? "Menu covers: highest quality" : "Menu covers: faster loading")));
  $("resetSettings").addEventListener("click", () => {
    state.settings = { theme: "dark", accent: "emerald", density: "cozy", hq: "hq" };
    saveSettings(); applySettings(); showToast("Settings reset");
  });
  // adjust controls
  $("adjZoomIn").addEventListener("click", () => { state.adjust.s *= 1.25; clampAdjust(); applyAdjust(); });
  $("adjZoomOut").addEventListener("click", () => { state.adjust.s /= 1.25; clampAdjust(); applyAdjust(); });
  $("adjReset").addEventListener("click", () => { resetAdjust(); setAdjust(true); showToast("Adjustment reset"); });
  $("adjDone").addEventListener("click", () => setAdjust(false));
  $("adjFitBtn").addEventListener("click", () => $("fitBtn").click());
  const adjSlider = (id, key) => $(id).addEventListener("input", e => { state.adjust[key] = +e.target.value; applyAdjust(); });
  adjSlider("adjBright", "bright"); adjSlider("adjContrast", "contrast"); adjSlider("adjSat", "sat");
  // drag / pinch / scroll on the preview frame; tap (when not adjusting) opens full-size zoom
  attachPanZoom($("phoneFrame"), () => state.adjust, applyAdjust, {
    canPan: () => state.adjust.on || state.adjust.s > 1,
    clamp: clampAdjust,
    onTap: () => { if (!state.adjust.on) openZoom(); },
  });
  // pan / pinch / scroll in full-size zoom; double-click toggles zoom
  attachPanZoom($("zoomStage"), () => state.zoom, applyZoom, {
    canPan: st => st.s > 1,
    clamp: st => { st.s = Math.max(1, Math.min(6, st.s)); if (st.s === 1) { st.x = 0; st.y = 0; } },
  });
  $("zoomStage").addEventListener("dblclick", () => {
    const z = state.zoom;
    if (z.s > 1) { z.s = 1; z.x = 0; z.y = 0; } else z.s = 2.5;
    applyZoom();
  });
  $("zoomClose").addEventListener("click", closeZoom);
  // 3D parallax: mouse move over preview + device tilt
  $("previewModal").addEventListener("mousemove", e => {
    if (!state.parallax) return;
    const r = $("previewModal").getBoundingClientRect();
    parallaxTilt((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
  });
  window.addEventListener("deviceorientation", e => {
    if (!state.parallax || e.gamma === null) return;
    parallaxTilt(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (e.beta - 45) / 30)));
  });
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
    if (state.adjust.on || state.adjust.s > 1) return; // panning/zooming — don't navigate
    const diff = msx - e.changedTouches[0].screenX;
    if (Math.abs(diff) > 45) modalStep(diff > 0 ? 1 : -1);
  }, { passive: true });
  $("themeToggle").addEventListener("click", toggleTheme);
  // profile + auth + uploads
  $("avatarBtn").addEventListener("click", () => { if (state.profile) showProfile(); else showAuthGate(false); });
  $("profileBack").addEventListener("click", showHome);
  $("profileSettingsBtn").addEventListener("click", () => showSettingsView("profile"));
  $("editProfileBtn").addEventListener("click", startEditProfile);
  $("logoutBtn").addEventListener("click", logout);
  $("profUploads").addEventListener("click", () => { if (!state.profile || state.profile.mode === "guest") { requireLogin("uploads"); return; } startUploadFlow(); });
  $("profDownloads").addEventListener("click", openDownloads);
  $("profFavs").addEventListener("click", () => openFavorites("profile"));
  $("profCollections").addEventListener("click", openCollections);
  $("profPurchases").addEventListener("click", () => openListPage("Purchases", [], "No purchases yet — paid packs and credits will appear here with the accounts update.", "profile"));
  $("uploadInput").addEventListener("change", e => { handleUploadFiles(e.target.files); e.target.value = ""; });
  $("authGoogle").addEventListener("click", () => openSetup("google", ""));
  $("authFacebook").addEventListener("click", () => openSetup("facebook", ""));
  $("authGuest").addEventListener("click", () => openSetup("guest", ""));
  $("authGateBack").addEventListener("click", () => { state.pendingAfterLogin = null; hideAuth(); if (state.profile) showProfile(); else showHome(); });
  $("authEmailBtn").addEventListener("click", () => showAuthPanel("email"));
  $("emailBack").addEventListener("click", () => showAuthPanel("gate"));
  document.querySelectorAll("#emailModeSeg button").forEach(b => b.addEventListener("click", () => {
    state.emailMode = b.dataset.emode;
    document.querySelectorAll("#emailModeSeg button").forEach(x => x.classList.toggle("on", x === b));
    $("emailError").textContent = "";
  }));
  $("emailContinue").addEventListener("click", emailContinue);
  $("setupBack").addEventListener("click", () => { if (state.editingProfile) { hideAuth(); showProfile(); } else if (state.authMode === "email") showAuthPanel("email"); else showAuthPanel("gate"); });
  $("avatarRandom").addEventListener("click", () => { state.tempAvatar = Math.floor(Math.random() * AVATAR_GRADS.length); renderAvatarPicker(); renderAvatars(); });
  $("usernameInput").addEventListener("input", () => { renderAvatarPicker(); renderAvatars(); });
  $("setupContinue").addEventListener("click", setupContinue);
  // settings page
  $("settingsBack").addEventListener("click", settingsGoBack);
  $("subBack").addEventListener("click", closeSettingsSub);
  $("phoneSettingsRow").addEventListener("click", clearPhoneCache);
  $("autoUpdateRow").addEventListener("click", toggleAutoUpdate);
  $("familyRow").addEventListener("click", toggleFamily);
  $("blockedRow").addEventListener("click", () => openListPage("Blocked Users", [], "No blocked users yet. When you block a user, they’ll appear here.", "settings"));
  $("privacyRow").addEventListener("click", () => { privacyArm = false; $("privacyDeleteBtn").textContent = "Delete my profile & data"; openSettingsSub("subPrivacy", "Privacy and data"); });
  $("promoRow").addEventListener("click", () => openSettingsSub("subPromo", "Promo Code"));
  $("infoRow").addEventListener("click", () => openSettingsSub("subInfo", "Information"));
  $("helpRow").addEventListener("click", () => openSettingsSub("subHelp", "Help"));
  $("promoApply").addEventListener("click", () => {
    const code = $("promoInput").value.trim().toUpperCase();
    const msg = $("promoMsg");
    if (code.length < 4) { msg.textContent = "Enter a valid promo code."; return; }
    saveJSON("wall4u_promo", code);
    msg.textContent = "✓ Promo applied: " + code;
    showToast("Promo code applied");
  });
  $("feedbackSend").addEventListener("click", () => {
    const t = $("feedbackInput").value.trim();
    if (t.length < 5) { showToast("Write a little feedback first"); return; }
    const arr = loadJSON("wall4u_feedback", []);
    arr.unshift({ text: t, at: Date.now() });
    saveJSON("wall4u_feedback", arr);
    $("feedbackInput").value = "";
    showToast("Thanks! Feedback saved");
  });
  $("privacyDeleteBtn").addEventListener("click", () => {
    if (!privacyArm) { privacyArm = true; $("privacyDeleteBtn").textContent = "Tap again to confirm delete"; return; }
    ["wall4u_profile", "wall4u_accounts", "wall4u_history", "wall4u_downloads", "wall4u_collections", "wall4u_uploads"].forEach(k => localStorage.removeItem(k));
    state.profile = null; state.history = []; state.downloads = []; state.collections = []; state.uploads = [];
    privacyArm = false;
    renderAvatars();
    showHome();
    showAuthGate(false);
    showToast("Your profile & data were deleted");
  });
  $("searchInput").addEventListener("input", e => runSearch(e.target.value));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if ($("settingsView") && !$("settingsView").classList.contains("hidden")) settingsGoBack();
      else if ($("zoomView").classList.contains("open")) closeZoom();
      else if ($("shareSheet").classList.contains("open")) closeShareSheet();
      else if ($("actionSheet").classList.contains("open") || $("settingsPanel").classList.contains("open")) { closeSheet(); closeSettings(); }
      else if (state.adjust.on) setAdjust(false);
      else { closePreview(); closeDrawer(); }
    }
    if (e.key === "ArrowLeft" && $("previewModal").classList.contains("open")) modalStep(-1);
    if (e.key === "ArrowRight" && $("previewModal").classList.contains("open")) modalStep(1);
  });
}

// ---------- profile, auth, splash ----------
function loadJSON(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; } catch (e) { return fallback; } }
function saveJSON(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
const AVATAR_GRADS = ["#8b5cf6,#ec4899", "#10b981,#06b6d4", "#f59e0b,#ef4444", "#3b82f6,#8b5cf6", "#ec4899,#f59e0b", "#06b6d4,#10b981", "#ef4444,#f43f5e", "#6366f1,#06b6d4"];
function avatarBg(idx) { return `linear-gradient(135deg,${AVATAR_GRADS[((idx || 0) % AVATAR_GRADS.length + AVATAR_GRADS.length) % AVATAR_GRADS.length]})`; }
function renderAvatars() {
  const p = state.profile;
  const letter = p && p.username ? p.username.trim().charAt(0).toUpperCase() || "W" : "W";
  const bg = avatarBg(p ? p.avatar : state.tempAvatar);
  const btn = $("avatarBtn"); if (btn) { btn.style.background = bg; const l = $("avatarBtnLetter"); if (l) l.textContent = letter; }
  const pa = $("profileAvatar"); if (pa) { pa.textContent = letter; pa.style.background = bg; }
}
function renderAvatarPicker() {
  const letter = ($("usernameInput").value.trim().charAt(0) || "W").toUpperCase();
  $("avatarPicker").innerHTML = AVATAR_GRADS.map((g, i) =>
    `<button type="button" class="avatar-pick ${i === state.tempAvatar ? "on" : ""}" data-avatar="${i}" style="background:linear-gradient(135deg,${g})">${esc(letter)}</button>`).join("");
  document.querySelectorAll("#avatarPicker .avatar-pick").forEach(b => b.addEventListener("click", () => { state.tempAvatar = +b.dataset.avatar; renderAvatarPicker(); renderAvatars(); }));
  const pv = $("setupAvatarPreview"); pv.textContent = letter; pv.style.background = avatarBg(state.tempAvatar);
}
function showAuthPanel(which) {
  $("authGate").classList.toggle("hidden", which !== "gate");
  $("authEmail").classList.toggle("hidden", which !== "email");
  $("authSetup").classList.toggle("hidden", which !== "setup");
}
function hideAuth() { $("authOverlay").classList.add("hidden"); }
function showAuthGate(requireAccount) {
  state.requireAccount = !!requireAccount;
  $("authOverlay").classList.remove("hidden");
  showAuthPanel("gate");
  $("authGuest").style.display = requireAccount ? "none" : "";
  $("authGateBack").style.display = requireAccount ? "" : "none";
  $("authGateNote").textContent = requireAccount
    ? "Log in with Google, Facebook or Email to upload. Guests can browse, favorite and download."
    : "Web preview: your profile is saved on this device until the Android accounts launch.";
}
function requireLogin(action) {
  if (state.profile && state.profile.mode !== "guest") return true;
  state.pendingAfterLogin = action;
  showAuthGate(true);
  showToast("Log in to continue");
  return false;
}
function openSetup(mode, email) {
  state.authMode = mode; state.authEmail = email || ""; state.editingProfile = false;
  $("setupTitle").textContent = "Choose your profile";
  $("setupContinue").textContent = "Start using Wall4U";
  $("setupError").textContent = "";
  const accounts = loadJSON("wall4u_accounts", {});
  const known = state.authEmail && accounts[state.authEmail];
  const preset = known || null;
  $("usernameInput").value = preset ? (preset.username || "") : "Wall" + Math.floor(1000 + Math.random() * 9000);
  state.tempAvatar = preset && typeof preset.avatar === "number" ? preset.avatar : Math.floor(Math.random() * AVATAR_GRADS.length);
  $("authOverlay").classList.remove("hidden");
  showAuthPanel("setup");
  renderAvatarPicker(); renderAvatars();
}
function startEditProfile() {
  const p = state.profile; if (!p) return;
  state.editingProfile = true; state.authMode = p.mode; state.authEmail = p.email || "";
  $("setupTitle").textContent = "Edit profile";
  $("setupContinue").textContent = "Save profile";
  $("setupError").textContent = "";
  $("usernameInput").value = p.username || "";
  state.tempAvatar = p.avatar || 0;
  $("authOverlay").classList.remove("hidden");
  showAuthPanel("setup");
  renderAvatarPicker(); renderAvatars();
}
function finishAuthDirect() {
  hideAuth(); renderAvatars(); renderProfile();
  if (state.pendingAfterLogin === "uploads" && state.profile && state.profile.mode !== "guest") startUploadFlow();
  state.pendingAfterLogin = null;
}
function setupContinue() {
  const username = $("usernameInput").value.trim();
  if (username.length < 3) { $("setupError").textContent = "Pick a username with at least 3 characters."; return; }
  const wasEditing = state.editingProfile;
  state.profile = { mode: state.authMode, email: state.authEmail || "", username, avatar: state.tempAvatar };
  saveJSON("wall4u_profile", state.profile);
  if (state.profile.mode === "email" && state.profile.email) {
    const a = loadJSON("wall4u_accounts", {});
    a[state.profile.email] = { username, avatar: state.tempAvatar };
    saveJSON("wall4u_accounts", a);
  }
  state.editingProfile = false;
  hideAuth(); renderAvatars(); renderProfile();
  showToast(wasEditing ? "Profile saved" : "Welcome, " + username);
  if (!wasEditing && state.pendingAfterLogin === "uploads" && state.profile.mode !== "guest") startUploadFlow();
  else if (!wasEditing) state.pendingAfterLogin = null;
  if (wasEditing) showProfile();
}
function emailContinue() {
  const email = $("emailInput").value.trim().toLowerCase();
  const pass = $("passwordInput").value;
  const err = $("emailError");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Enter a valid email address."; return; }
  if (pass.length < 6) { err.textContent = "Password must be at least 6 characters."; return; }
  const accounts = loadJSON("wall4u_accounts", {});
  if (state.emailMode === "signup") {
    if (accounts[email]) { err.textContent = "An account with this email already exists — switch to Sign in."; return; }
    err.textContent = "";
    openSetup("email", email);
    return;
  }
  if (!accounts[email]) { err.textContent = "No account found for this email yet — tap Create account."; return; }
  state.profile = { mode: "email", email, username: accounts[email].username || email.split("@")[0], avatar: accounts[email].avatar || 0 };
  saveJSON("wall4u_profile", state.profile);
  err.textContent = "";
  finishAuthDirect();
  showToast("Welcome back, " + state.profile.username);
}
function logout() {
  state.profile = null;
  state.pendingAfterLogin = null;
  localStorage.removeItem("wall4u_profile");
  renderAvatars();
  showHome();
  showAuthGate(false);
}
function recordHistory(id) {
  if (!id) return;
  state.history = [id, ...state.history.filter(x => x !== id)].slice(0, 18);
  saveJSON("wall4u_history", state.history);
}
function recordDownload(id) {
  if (!id || !state.imgs.some(i => i.id === id)) return;
  state.downloads = [id, ...state.downloads.filter(x => x !== id)].slice(0, 60);
  saveJSON("wall4u_downloads", state.downloads);
}
function showProfile() {
  closeDrawer();
  renderProfile();
  $("homeView").classList.add("hidden");
  $("categoryView").classList.add("hidden");
  $("settingsView").classList.add("hidden");
  $("profileView").classList.remove("hidden");
  $("avatarBtn").style.display = "none";
  window.scrollTo({ top: 0 });
}
function renderProfile() {
  const p = state.profile;
  $("profileUsername").textContent = p ? p.username : "Guest";
  $("profileMode").textContent = p ? (p.mode === "guest" ? "Guest" : p.mode === "email" ? "Email account" : p.mode === "google" ? "Google account" : "Facebook account") : "Guest";
  $("profFollowers").textContent = "0";
  $("profFollowing").textContent = "0";
  $("uploadsCount").textContent = state.uploads.length ? String(state.uploads.length) : "";
  $("downloadsCount").textContent = state.downloads.length ? String(state.downloads.length) : "";
  $("favsCount").textContent = state.favs.size ? String(state.favs.size) : "";
  $("collectionsCount").textContent = state.collections.length ? String(state.collections.length) : "";
  const byId = {}; state.imgs.forEach(i => { byId[i.id] = i; });
  let list = state.history.map(id => byId[id]).filter(Boolean).slice(0, 6);
  if (!list.length && state.imgs.length) list = state.imgs.slice(0, 3);
  $("recentGrid").innerHTML = list.map(img =>
    `<button data-recent="${esc(img.id)}" aria-label="${esc(img.title)}"><img src="${esc(img.thumb_url || img.full_url)}" onerror="imgErr(this)" alt="${esc(img.title)}" loading="lazy" decoding="async"></button>`).join("");
  $("recentGrid").querySelectorAll("[data-recent]").forEach((b, i) => b.addEventListener("click", () => openPreview(list[i], list)));
  renderAvatars();
}
function openListPage(title, imgs, emptyMsg, backTarget) {
  state.backTarget = backTarget || "home";
  $("detailCategoryTitle").textContent = title;
  $("detailCategoryCount").textContent = imgs.length ? `${imgs.length} wallpapers` : "";
  const g = $("catGrid");
  g.innerHTML = imgs.length ? imgs.map(img => wpCard(img)).join("") : `<p class="set-note" style="grid-column:1/-1">${esc(emptyMsg || "")}</p>`;
  bindCards(g, imgs);
  $("homeView").classList.add("hidden");
  $("profileView").classList.add("hidden");
  $("settingsView").classList.add("hidden");
  $("categoryView").classList.remove("hidden");
  window.scrollTo({ top: 0 });
}
function openDownloads() {
  const byId = {}; state.imgs.forEach(i => { byId[i.id] = i; });
  const imgs = state.downloads.map(id => byId[id]).filter(Boolean);
  openListPage("Downloads", imgs, "No downloads yet — open a wallpaper and tap Download.", "profile");
}
function openCollections() {
  if (!state.collections.length) { openListPage("Collections", [], "No collections yet — open a wallpaper, tap More (•••) and choose Add to Collection.", "profile"); return; }
  state.backTarget = "profile";
  $("detailCategoryTitle").textContent = "Collections";
  $("detailCategoryCount").textContent = `${state.collections.length} collections`;
  const byId = {}; state.imgs.forEach(i => { byId[i.id] = i; });
  const g = $("catGrid");
  g.innerHTML = state.collections.map((c, ci) => {
    const first = byId[c.ids[0]];
    return `<button class="cat-card" data-col="${ci}">${first ? `<img src="${esc(first.full_url)}" onerror="imgErr(this)" alt="" loading="lazy" decoding="async"><div class="scrim"></div>` : ""}<div class="txt"><h3>${esc(c.name)}</h3><p>${c.ids.length} wallpapers</p></div></button>`;
  }).join("");
  g.querySelectorAll("img").forEach(img => {
    if (img.complete && img.naturalWidth > 0) img.classList.add("loaded");
    else img.addEventListener("load", () => img.classList.add("loaded"), { once: true });
  });
  g.querySelectorAll("[data-col]").forEach(b => b.addEventListener("click", () => {
    const c = state.collections[+b.dataset.col];
    const imgs = c.ids.map(id => byId[id]).filter(Boolean);
    openListPage(c.name, imgs, "This collection is empty.", "profile");
  }));
  $("homeView").classList.add("hidden");
  $("profileView").classList.add("hidden");
  $("settingsView").classList.add("hidden");
  $("categoryView").classList.remove("hidden");
  window.scrollTo({ top: 0 });
}
function addToCollection() {
  const img = state.current; if (!img) return;
  let col = state.collections.find(c => c.name === "My Collection");
  if (!col) { col = { name: "My Collection", ids: [] }; state.collections.unshift(col); }
  if (col.ids.includes(img.id)) { showToast("Already in My Collection"); return; }
  col.ids.unshift(img.id);
  saveJSON("wall4u_collections", state.collections);
  showToast("Added to My Collection");
}
function openUploads() {
  openListPage("Uploads", state.uploads, "No uploads yet — tap Uploads in your profile to add photos from this device.", "profile");
}
function startUploadFlow() { $("uploadInput").click(); }
function downscaleImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      try {
        const max = 900;
        const sc = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        const w = Math.max(1, Math.round(im.naturalWidth * sc)), h = Math.max(1, Math.round(im.naturalHeight * sc));
        const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        cv.getContext("2d").drawImage(im, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL("image/jpeg", 0.85));
      } catch (e) { reject(e); }
    };
    im.onerror = reject;
    im.src = url;
  });
}
async function handleUploadFiles(files) {
  const list = [...(files || [])].filter(f => f.type.startsWith("image/"));
  if (!list.length) return;
  showToast(`Adding ${list.length} ${list.length === 1 ? "photo" : "photos"}…`);
  for (const f of list) {
    try {
      const dataUrl = await downscaleImage(f);
      state.uploads.unshift({ id: "upload-" + Date.now() + "-" + Math.floor(Math.random() * 1e6), title: (f.name.replace(/\.[^.]+$/, "") || "My upload").slice(0, 40), category: "uploads", thumb_url: dataUrl, full_url: dataUrl, tags: [], colors: [] });
    } catch (e) { /* skip unreadable file */ }
  }
  state.uploads = state.uploads.slice(0, 20);
  try { saveJSON("wall4u_uploads", state.uploads); showToast("Uploads added"); }
  catch (e) { showToast("Storage full — uploads shown for this session only"); }
  openUploads();
}
function initProfileData() {
  state.history = loadJSON("wall4u_history", []);
  state.downloads = loadJSON("wall4u_downloads", []);
  state.collections = loadJSON("wall4u_collections", []);
  state.uploads = loadJSON("wall4u_uploads", []);
  renderAvatars();
}
function initSplash() {
  const splash = $("splash");
  let done = false;
  const finish = () => {
    if (done) return; done = true;
    splash.classList.add("done");
    setTimeout(() => { splash.style.display = "none"; }, 500);
    if (!state.profile) showAuthGate(false);
  };
  splash.addEventListener("click", finish);
  setTimeout(finish, 1750);
}

// ---------- settings page (Zedge-style) ----------
function removeFromCollection() {
  const img = state.current; if (!img) return;
  const removed = [];
  state.collections.forEach(c => {
    if (c.ids.includes(img.id)) { c.ids = c.ids.filter(x => x !== img.id); removed.push(c.name); }
  });
  if (!removed.length) { showToast("Not in any collection"); return; }
  saveJSON("wall4u_collections", state.collections);
  showToast(`Removed from ${removed.join(", ")}`);
}
let privacyArm = false;
function updateSwitches() {
  $("autoUpdateSwitch").classList.toggle("on", state.settings.autoUpdate !== false);
  $("familySwitch").classList.toggle("on", state.settings.family !== false);
}
function showSettingsView(from) {
  state.settingsBack = from || "profile";
  closeDrawer();
  $("homeView").classList.add("hidden");
  $("categoryView").classList.add("hidden");
  $("profileView").classList.add("hidden");
  $("settingsView").classList.remove("hidden");
  $("settingsSub").classList.add("hidden");
  $("settingsMain").classList.remove("hidden");
  document.querySelectorAll(".set-sub").forEach(e => e.classList.add("hidden"));
  updateSwitches();
  window.scrollTo({ top: 0 });
}
function closeSettingsSub() {
  $("settingsSub").classList.add("hidden");
  $("settingsMain").classList.remove("hidden");
  document.querySelectorAll(".set-sub").forEach(e => e.classList.add("hidden"));
}
function openSettingsSub(id, title) {
  $("settingsMain").classList.add("hidden");
  $("settingsSub").classList.remove("hidden");
  document.querySelectorAll(".set-sub").forEach(e => e.classList.toggle("hidden", e.id !== id));
  $("subTitle").textContent = title;
  window.scrollTo({ top: 0 });
}
function settingsGoBack() {
  if (!$("settingsSub").classList.contains("hidden")) { closeSettingsSub(); return; }
  if (state.settingsBack === "home") showHome(); else showProfile();
}
async function clearPhoneCache() {
  try {
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
    showToast("App cache cleared — storage freed");
  } catch (e) { showToast("Cache clear not supported here"); }
}
function toggleAutoUpdate() {
  state.settings.autoUpdate = state.settings.autoUpdate === false;
  saveSettings(); updateSwitches();
  if (state.settings.autoUpdate) { startAuto(); showToast("Auto Update Wallpaper on"); }
  else { clearInterval(state.autoTimer); showToast("Auto Update Wallpaper off"); }
}
function toggleFamily() {
  state.settings.family = state.settings.family === false;
  saveSettings(); updateSwitches();
  showToast(state.settings.family ? "Family filter on — refreshing…" : "Family filter off — refreshing…");
  setTimeout(() => location.reload(), 650);
}

// ---------- init ----------
applySettings();
saveFavs();
load();
wire();
initProfileData();
initSplash();
