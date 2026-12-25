import { fetchTrees, randomStartId } from "./data.js";
import { boroughColor } from "./palette.js";
import { createScene } from "./scene.js";
import { createSlider } from "./sliders.js";
import { isFestive, seasonFor } from "./seasons.js";
import { startSeedLoader } from "./loader.js";

const $ = (id) => document.getElementById(id);
const canvas = $("scene");
const statusEl = $("status");
const tooltipEl = $("tooltip");
const toastEl = $("toast");
const loadingEl = $("loading");
const bendEl = $("bend");
const countEl = $("tree-count");
const resetBtn = $("reset-view");
const reseedBtn = $("reseed");
const hudToggleBtn = $("hud-toggle");

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Same query as the narrow layout in style.css.
const compactQuery = window.matchMedia("(max-width: 560px), (max-width: 760px) and (min-height: 501px)");
const isCompact = () => compactQuery.matches;
const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const BEND_MIN = 0.25;
const BEND_MAX = 1.7;
const ROT_PER_PIXEL = 0.005;
const TILT_LIMIT = Math.PI / 3;
const ZOOM_MIN = 0.24;
const ZOOM_MAX = 8;
const HOLD_MS = 260;
const HOVER_MS = 110;
const TAP_SLOP = 6;

// Open on the season it is right now, to match the date in the corner.
const firstSeason = seasonFor(new Date());

let scene;
try {
  scene = createScene(canvas, { compact: isCompact() || window.innerHeight <= 500, calm, season: firstSeason, december: isFestive(new Date()) });
} catch (err) {
  console.error(err);
  loadingEl.querySelector(".loading-title").textContent = "This scene needs WebGL";
  loadingEl.querySelector(".loading-sub").textContent =
    "Turn on hardware acceleration in your browser settings, then reload.";
  throw err;
}

// --- Camera -----------------------------------------------------------------

// Start slightly above the ground so its dust opens into a disc, and lift the
// tree clear of the controls along the bottom edge.
function homeView() {
  return isCompact()
    ? { rotX: -0.2, rotY: 0, zoom: 0.52, panX: 0, panY: -window.innerHeight * 0.2 }
    : { rotX: -0.2, rotY: 0, zoom: 0.8, panX: 0, panY: -window.innerHeight * 0.1 };
}

const camera = homeView();
const target = homeView();
const velocity = { panX: 0, panY: 0, rotX: 0, rotY: 0 };
let viewMoved = false;
let lastInput = -1e9;

function touchView() {
  viewMoved = true;
  resetBtn.disabled = false;
  lastInput = performance.now();
}

function stopMomentum() {
  velocity.panX = velocity.panY = velocity.rotX = velocity.rotY = 0;
}

function easeCamera(now, dtMs) {
  const dt = Math.min(3, dtMs / 16.67);
  if (!pointers.size) {
    for (const key in velocity) {
      target[key] += velocity[key] * dt;
      velocity[key] *= Math.pow(0.92, dt);
    }
    // Left alone, the tree turns slowly to show its depth.
    if (!calm && !hovered && !selected && now - lastInput > 2500) target.rotY += 0.0009 * dt;
  }
  target.rotX = clamp(target.rotX, -TILT_LIMIT, TILT_LIMIT);
  const k = 1 - Math.pow(0.84, dt);
  for (const key in camera) camera[key] += (target[key] - camera[key]) * k;
}

function zoomBy(factor) {
  target.zoom = clamp(target.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  touchView();
}

resetBtn.addEventListener("click", () => {
  // Unwind to the nearest full turn rather than spinning all the way back.
  const turns = Math.round(target.rotY / (Math.PI * 2)) * Math.PI * 2;
  Object.assign(target, homeView(), { rotY: turns });
  stopMomentum();
  viewMoved = false;
  resetBtn.disabled = true;
});

// --- Data ---------------------------------------------------------------------

let borough = "";
let treeCount = Number(countEl.value);
let request = 0;

async function loadForest() {
  const mine = ++request; // only the newest request may update the scene
  reseedBtn.setAttribute("aria-busy", "true");
  try {
    let trees = await fetchTrees({ limit: treeCount, startId: randomStartId(), borough });
    if (trees.length < 50) trees = await fetchTrees({ limit: treeCount, startId: 0, borough });
    if (mine !== request) return;
    clearSelection();
    scene.setTrees(trees, borough);
    const em = document.createElement("em");
    em.textContent = borough || "New York City";
    statusEl.replaceChildren("Trees in ", em);
  } catch (err) {
    if (mine !== request) return;
    console.error(err);
    statusEl.textContent = "Couldn’t load tree data. Press New trees to try again.";
  } finally {
    if (mine === request) reseedBtn.removeAttribute("aria-busy");
  }
}

$("date").textContent = new Date().toLocaleDateString("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
});

// --- Controls -------------------------------------------------------------------

let accent = boroughColor("");
let boroughPeek = ""; // borough being pointed at in the list
document.documentElement.style.setProperty("--accent", accent);

$("boroughs")
  .querySelectorAll("label")
  .forEach((label) => {
    const input = label.querySelector("input");
    label.style.setProperty("--mote", boroughColor(input.value));
    input.addEventListener("change", () => {
      borough = input.value;
      accent = boroughColor(borough);
      document.documentElement.style.setProperty("--accent", accent);
      clearSelection();
      loadForest();
    });
    // With every borough on the tree, pointing at one lights up its trees.
    label.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse" && !borough && input.value) {
        boroughPeek = input.value;
        refreshLeaf();
      }
    });
    label.addEventListener("pointerleave", () => {
      boroughPeek = "";
      refreshLeaf();
    });
  });

$("seasons")
  .querySelectorAll("input")
  .forEach((input) => {
    input.checked = input.value === firstSeason;
    input.addEventListener("change", () => scene.setSeason(input.value));
  });

reseedBtn.addEventListener("click", loadForest);
$("new-shape").addEventListener("click", () => {
  clearSelection();
  scene.newShape();
});

hudToggleBtn.addEventListener("click", () => {
  const hidden = document.body.classList.toggle("hud-hidden");
  hudToggleBtn.setAttribute("aria-pressed", String(hidden));
  hudToggleBtn.setAttribute("aria-label", hidden ? "Show controls" : "Hide controls");
});

countEl.addEventListener("input", () => {
  $("tree-count-value").textContent = countEl.value;
});
countEl.addEventListener("change", () => {
  treeCount = Number(countEl.value);
  loadForest();
});

let bend = 1;
let bendTarget = 1;
const keys = { ArrowLeft: false, ArrowRight: false };

bendEl.addEventListener("input", () => {
  bendTarget = Number(bendEl.value);
});

window.addEventListener("keydown", (e) => {
  if (!(e.key in keys) || document.activeElement?.tagName === "INPUT") return;
  keys[e.key] = true;
  e.preventDefault();
});
window.addEventListener("keyup", (e) => {
  if (e.key in keys) keys[e.key] = false;
});
window.addEventListener("blur", () => {
  keys.ArrowLeft = keys.ArrowRight = false;
});

function easeBend(dtMs) {
  const dt = Math.min(3, dtMs / 16.67);
  const dir = Number(keys.ArrowRight) - Number(keys.ArrowLeft);
  if (dir) {
    bendTarget = clamp(bendTarget + dir * 0.022 * dt, BEND_MIN, BEND_MAX);
    bendEl.value = String(bendTarget);
  }
  bend += (bendTarget - bend) * (1 - Math.pow(0.86, dt));
  scene.setBend(bend);
}

// Tree count: the trail gets fuller. Spread: two boughs open from a fork.
const drawCount = createSlider(countEl, { shape: (t, lane) => lane * (0.12 + t * 0.88) });
const drawBend = createSlider(bendEl, {
  shape: (t, lane, value) => Math.sign(lane) * Math.pow(t, 1.4) * (0.08 + value * 0.92),
});

// --- Pointer: drag pans, tap scatters, hold gathers, two fingers zoom/rotate ----

const pointers = new Map();
// If the browser magnifies the page (pinch zoom), shrink it back to fit what is
// visible, so no control ends up past the edge of the window.
const vv = window.visualViewport;
const magnified = () => vv && vv.scale > 1.001;
const screenX = (e) => (magnified() ? (e.clientX - vv.offsetLeft) * vv.scale : e.clientX);
const screenY = (e) => (magnified() ? (e.clientY - vv.offsetTop) * vv.scale : e.clientY);
function fitToVisible() {
  document.body.style.transform = magnified()
    ? `translate(${vv.offsetLeft}px, ${vv.offsetTop}px) scale(${1 / vv.scale})`
    : "";
}
vv?.addEventListener("resize", fitToVisible);
vv?.addEventListener("scroll", fitToVisible);
fitToVisible();

let gesture = null; // { x, y, t, moved, lastMove, held } for the first pointer
let pinch = null;
let holdTimer = 0;
let hovered = null;
let selected = null; // leaf kept open by a click
let described = null; // leaf the label currently describes
let waiting = null; // leaf under the pointer that hasn't opened yet
let hoverTimer = 0;

// Hovering previews a leaf; a selected one comes back when the preview ends.
function refreshLeaf() {
  const orb = hovered || selected;
  scene.setHovered(orb);
  scene.setFocus(
    boroughPeek
      ? (t) => t.borough === boroughPeek
      : orb
        ? (t) => t.species === orb.tree.species
        : null
  );
  canvas.classList.toggle("on-leaf", Boolean(hovered));
  described = orb;
  if (orb) fillTooltip(orb);
  placeTooltip();
}

function setHover(orb) {
  if (orb === hovered) return;
  hovered = orb;
  refreshLeaf();
}

function hideTooltip() {
  clearTimeout(hoverTimer);
  waiting = null;
  setHover(null);
}

function select(orb) {
  selected = orb;
  refreshLeaf();
}

function clearSelection() {
  selected = null;
  hideTooltip();
  refreshLeaf();
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") clearSelection();
});

function line(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function fillTooltip(orb) {
  const t = orb.tree;
  const same = scene.countSpecies(t.species);
  const name = line("strong", t.species);
  const rows = [name];
  if (t.latin) rows.push(line("p", t.latin));
  const count = line("p", same === 1 ? "The only one on this tree" : `${same} lit up on this tree`);
  count.className = "count";
  rows.push(count);
  const state = t.status === "Alive" ? (t.health ? `In ${t.health} health` : "Alive") : t.status;
  rows.push(line("p", `This one: ${state.toLowerCase()}, ${t.dbh}″ trunk, ${t.borough}`));
  if (orb !== selected) rows.push(line("p", "Click to keep it selected"));
  tooltipEl.style.setProperty("--leaf", `rgb(${orb.color.map((c) => Math.round(c * 255)).join(" ")})`);
  tooltipEl.replaceChildren(...rows);
}

// The label sits beside its leaf and follows it as the view moves.
function placeTooltip() {
  const orb = described;
  tooltipEl.hidden = !orb || !orb.shown;
  if (tooltipEl.hidden) return;
  const w = tooltipEl.offsetWidth;
  const h = tooltipEl.offsetHeight;
  const gap = 34;
  // Open away from the middle of the tree, so it covers as few leaves as possible.
  const toLeft = orb.sx - gap - w;
  const toRight = orb.sx + gap;
  const fitsRight = toRight + w <= window.innerWidth - 8;
  const preferLeft = orb.sx < window.innerWidth / 2 + camera.panX;
  const left = (preferLeft && toLeft >= 8) || !fitsRight ? toLeft : toRight;
  // Stay clear of the place name and borough list.
  const placeEl = $("place"); // offsets, since rects change when the page is magnified
  const place = { right: placeEl.offsetLeft + placeEl.offsetWidth, bottom: placeEl.offsetTop + placeEl.offsetHeight };
  const under = left < place.right && !document.body.classList.contains("hud-hidden") ? place.bottom + 8 : 8;
  const top = clamp(orb.sy - h / 2, under, Math.max(under, window.innerHeight - h - 8));
  tooltipEl.style.transform = `translate(${Math.max(8, left)}px, ${top}px)`;
}

function endHold() {
  clearTimeout(holdTimer);
  scene.pointer.gathering = false;
}

function measurePinch() {
  const [a, b] = [...pointers.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: screenX(e), y: screenY(e) });
  stopMomentum();
  lastInput = performance.now();
  const p = scene.pointer;
  if (pointers.size === 1) {
    gesture = { x: screenX(e), y: screenY(e), t: performance.now(), moved: false, held: false, lastMove: 0 };
    Object.assign(p, { x: screenX(e), y: screenY(e), on: true });
    holdTimer = setTimeout(() => {
      gesture.held = true;
      p.gathering = true;
      hideTooltip();
    }, HOLD_MS);
  } else {
    endHold();
    gesture = null;
    p.on = false;
    hideTooltip();
    pinch = measurePinch();
  }
});

canvas.addEventListener("pointermove", (e) => {
  const p = scene.pointer;
  const prev = pointers.get(e.pointerId);
  if (!prev) {
    if (e.pointerType !== "mouse") return;
    if (p.on) {
      p.vx = clamp(p.vx + (screenX(e) - p.x) * 0.4, -40, 40);
      p.vy = clamp(p.vy + (screenY(e) - p.y) * 0.4, -40, 40);
    }
    Object.assign(p, { x: screenX(e), y: screenY(e), on: true });
    const petting = scene.pet(p.x, p.y);
    canvas.classList.toggle("on-wisp", petting);
    const orb = petting ? null : scene.pick(p.x, p.y);
    if (orb === hovered) {
      clearTimeout(hoverTimer);
      waiting = orb;
    } else if (orb !== waiting) {
      // Wait for the pointer to settle, so sweeping past leaves stays quiet.
      clearTimeout(hoverTimer);
      waiting = orb;
      hoverTimer = setTimeout(() => setHover(orb), HOVER_MS);
    }
    if (!orb && !petting) scene.touch(p.x, p.y);
    return;
  }

  const dx = screenX(e) - prev.x;
  const dy = screenY(e) - prev.y;
  prev.x = screenX(e);
  prev.y = screenY(e);

  if (pointers.size >= 2) {
    const next = measurePinch();
    if (pinch && pinch.d > 0) {
      velocity.rotY = (next.x - pinch.x) * ROT_PER_PIXEL * 0.6;
      velocity.rotX = (next.y - pinch.y) * ROT_PER_PIXEL * 0.6;
      target.rotY += velocity.rotY;
      target.rotX += velocity.rotX;
      zoomBy(next.d / pinch.d);
    }
    pinch = next;
    return;
  }
  if (!gesture) return;

  p.x = screenX(e);
  p.y = screenY(e);
  if (gesture.held) return;
  if (!gesture.moved) {
    if (Math.hypot(screenX(e) - gesture.x, screenY(e) - gesture.y) < TAP_SLOP) return;
    gesture.moved = true;
    clearTimeout(holdTimer);
    scene.pet(-1e4, -1e4);
    canvas.classList.add("dragging");
    p.on = false;
    hideTooltip();
  }
  // Touch drags move the scene the opposite way, as before.
  const dir = e.pointerType === "touch" ? -1 : 1;
  velocity.panX = dx * dir;
  velocity.panY = dy * dir;
  target.panX += velocity.panX;
  target.panY += velocity.panY;
  gesture.lastMove = performance.now();
  touchView();
});

function release(e) {
  if (!pointers.delete(e.pointerId)) return;
  const p = scene.pointer;
  const now = performance.now();
  lastInput = now;
  canvas.classList.remove("dragging");
  if (gesture && e.type === "pointerup") {
    if (gesture.held) {
      p.gather = 0;
      scene.burst(p.x, p.y, 1.8, 150);
    } else if (!gesture.moved) {
      const poked = scene.poke(p.x, p.y);
      const orb = poked ? null : scene.pick(p.x, p.y, e.pointerType === "touch" ? 32 : 24);
      if (poked) {
        // The creature has it from here.
      } else if (orb && orb !== selected) {
        select(orb);
      } else if (selected) {
        clearSelection(); // clicking it again, or anywhere else, lets go
      } else {
        scene.burst(p.x, p.y);
        scene.strike(p.x, p.y);
      }
    } else if (now - gesture.lastMove > 80) {
      stopMomentum(); // paused before letting go, so no flick
    }
  }
  endHold();
  gesture = null;
  pinch = pointers.size >= 2 ? measurePinch() : null;
  if (e.pointerType !== "mouse") p.on = false;
  else Object.assign(p, { x: screenX(e), y: screenY(e), on: true });
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("pointerleave", (e) => {
  if (e.pointerType !== "mouse" || pointers.size) return;
  scene.pointer.on = false;
  scene.pet(-1e4, -1e4);
  hideTooltip();
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      zoomBy(Math.exp(-e.deltaY * 0.012));
    } else {
      target.rotY += e.deltaX * ROT_PER_PIXEL;
      target.rotX += e.deltaY * ROT_PER_PIXEL;
      touchView();
    }
  },
  { passive: false }
);

// A pinch anywhere zooms the tree, never the page. Trackpads send it as a
// ctrl + wheel event, except in Safari, which has its own gesture events.
window.addEventListener(
  "wheel",
  (e) => {
    if (e.defaultPrevented || !e.ctrlKey) return;
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.012));
  },
  { passive: false }
);
let pinchScale = 1;
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  window.addEventListener(
    type,
    (e) => {
      e.preventDefault();
      if (type === "gesturestart") pinchScale = 1;
      // Touchscreens also send pointer events, which already handle the pinch.
      if (!pointers.size) zoomBy(e.scale / pinchScale);
      pinchScale = e.scale;
    },
    { passive: false }
  );
}

// --- Intro ------------------------------------------------------------------------

let introShown = false;
function runIntro() {
  if (introShown) return;
  introShown = true;
  document.body.classList.remove("intro-pending");
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const hints = touch
    ? [["Drag", "to pan"], ["Two fingers", "to turn and zoom"], ["Tap a leaf", "to select"], ["Hold", "to gather"]]
    : [["Drag", "to pan"], ["Scroll", "to turn"], ["⌘ scroll", "to zoom"], ["Click a leaf", "to select"], ["Hold", "to gather"]];
  toastEl.replaceChildren(
    ...hints.map(([gestureName, action]) => {
      const el = document.createElement("span");
      el.append(line("b", gestureName), ` ${action}`);
      return el;
    })
  );
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add("show"));
  setTimeout(() => {
    toastEl.classList.remove("show");
    setTimeout(() => (toastEl.hidden = true), 500);
  }, 7000);
}

// --- Loop -------------------------------------------------------------------------

function resize() {
  scene.resize(window.innerWidth, window.innerHeight);
  if (!viewMoved) Object.assign(target, homeView(), { rotY: target.rotY });
}
window.addEventListener("resize", resize);
resize();

let lastFrame = performance.now();
function tick(now) {
  const dtMs = Math.max(1, now - lastFrame);
  lastFrame = now;
  easeBend(dtMs);
  easeCamera(now, dtMs);
  // Pulling back lifts the horizon, so the grove fills the frame.
  const pulledBack = Math.max(0, 1 - camera.zoom / homeView().zoom);
  const view = { ...camera, panY: camera.panY - pulledBack * window.innerHeight * 0.26 };
  if (scene.frame(now, dtMs, view)) runIntro();
  if (described) placeTooltip();
  drawCount(accent);
  drawBend(accent);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

if (import.meta.env.DEV) Object.assign(window, { __scene: scene, __view: target });

const stopSeedLoader = startSeedLoader(document.querySelector(".seed-canvas"));

let begun = false;
function begin() {
  if (begun) return;
  begun = true;
  scene.begin();
  loadingEl.classList.add("hidden");
  setTimeout(() => {
    stopSeedLoader();
    loadingEl.remove();
  }, 800);
}

setTimeout(begin, 15000); // grow the bare tree even if the data never arrives
loadForest().then(begin);
