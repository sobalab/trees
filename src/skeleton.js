function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIXEL = 1; // minimum branch width
const TAU = Math.PI * 2;

function tiltDirection(dx, dy, dz, bend, az) {
  let ux, uy, uz;
  if (Math.abs(dy) > 0.9) {
    ux = 1;
    uy = 0;
    uz = 0;
  } else {
    ux = 0;
    uy = -1;
    uz = 0;
  }
  const dot = ux * dx + uy * dy + uz * dz;
  ux -= dot * dx;
  uy -= dot * dy;
  uz -= dot * dz;
  const ulen = Math.hypot(ux, uy, uz);
  ux /= ulen;
  uy /= ulen;
  uz /= ulen;

  const vx = dy * uz - dz * uy;
  const vy = dz * ux - dx * uz;
  const vz = dx * uy - dy * ux;

  const c = Math.cos(bend);
  const s = Math.sin(bend);
  const ca = Math.cos(az);
  const sa = Math.sin(az);

  return {
    x: dx * c + (ux * ca + vx * sa) * s,
    y: dy * c + (uy * ca + vy * sa) * s,
    z: dz * c + (uz * ca + vz * sa) * s,
  };
}

function tilt(dir, bend, az) {
  return tiltDirection(dir.x, dir.y, dir.z, bend, az);
}

// Pull a direction toward a target (gravity for droop, sky for upsweep).
function blendDir(dir, ty, t) {
  const x = dir.x * (1 - t);
  const y = dir.y * (1 - t) + ty * t;
  const z = dir.z * (1 - t);
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

// ---------------------------------------------------------------------------
// Tree archetypes. Every one keeps a clear trunk so it reads as a tree.
//   pine: bare trunk, branches only in the top crown, swept up into an umbrella.
//   broadleaf: repeated spreading forks, rounded crown.
//   elm: the same forks held narrow and upright, like a vase.
//   willow: outer branches run long and fall toward the ground.
//   windswept: the whole crown streams to one side.
// ---------------------------------------------------------------------------
const FORMS = {
  pine: {
    growth: "excurrent",
    trunkLenFactor: 0.66,
    trunkWidthFactor: 0.026,
    crownStart: 0.58,
    whorls: 7,
    perWhorl: 5,
    lateralBase: 0.55,
    coneExp: 0.4,
    lateralBend: 1.5,
    gravity: -0.4, // mild upsweep so the crown spreads into an umbrella, not a spire
    lateralDroop: 0.08,
    droopT: 0.12,
    jitter: 0.9,
    sprayDepth: 3,
  },
  broadleaf: { growth: "decurrent" },
  elm: { growth: "decurrent", trunk: 0.27, spread: 0.85, lift: 0.004 },
  willow: { growth: "decurrent", trunk: 0.27, spread: 1.05, droop: 0.2, trail: 1.75 },
  windswept: { growth: "decurrent", trunk: 0.24, spread: 1, wind: 0.006 },
};

export const TREE_FORMS = Object.keys(FORMS);

export function randomTreeForm(rand = Math.random) {
  return TREE_FORMS[Math.floor(rand() * TREE_FORMS.length)];
}

export function generateSkeleton({ width, height, seed = 13, bendScale = 1.0, form = "broadleaf" }) {
  const params = FORMS[form] || FORMS.broadleaf;
  if (params.growth === "excurrent") {
    return generateExcurrent({ width, height, seed, bendScale, params });
  }
  return generateDecurrent({ width, height, seed, bendScale, params });
}

// --- Pine: central trunk with lateral whorls --------------------------

function generateExcurrent({ width, height, seed, bendScale, params }) {
  const rng = mulberry32(seed);
  const branchPoints = [];
  const candidates = [];
  let maxOrd = 0;
  const track = (o) => {
    if (o > maxOrd) maxOrd = o;
  };

  const baseX = width / 2;
  const baseY = height * 0.92;
  const trunkLen = height * params.trunkLenFactor;
  const trunkWidth = Math.max(8, Math.round(height * params.trunkWidthFactor));

  // Walk the leader straight up, sampling it so whorls can attach along it.
  const segs = Math.max(30, Math.floor(trunkLen / 3.5));
  const samples = [];
  let node = null; // previous point toward the root
  let x = baseX;
  let y = baseY;
  let z = 0;
  let dir = { x: 0, y: -1, z: 0 };
  for (let i = 1; i <= segs; i++) {
    dir = tilt(dir, 0.012 * (rng() - 0.5), rng() * TAU);
    const step = trunkLen / segs;
    x += dir.x * step;
    y += dir.y * step;
    z += dir.z * step;
    const hf = i / segs;
    const ord = hf * trunkLen;
    const taper = 1 - 0.82 * hf;
    const w = Math.max(PIXEL, trunkWidth * taper);
    node = { x, y, z, ord, depth: 8, w, parent: node };
    branchPoints.push(node);
    track(ord);
    samples.push({ x, y, z, ord, hf, node });
  }
  candidates.push({ x, y, z, ord: trunkLen, kind: "tip", node });

  const ctx = { branchPoints, candidates, params, track, bendScale };
  const span = 0.97 - params.crownStart;
  for (let wI = 0; wI < params.whorls; wI++) {
    const u = params.whorls === 1 ? 0 : wI / (params.whorls - 1); // 0 bottom .. 1 top
    const hf = params.crownStart + u * span;
    const s = samples[Math.min(samples.length - 1, Math.floor(hf * samples.length))];
    // Cone profile: laterals longest at the bottom of the crown.
    const prof = Math.pow(1 - u, params.coneExp);
    const len = params.lateralBase * trunkLen * (0.25 + 0.75 * prof);
    const perWhorl = params.perWhorl + (rng() < 0.5 ? 1 : 0);
    const azOff = rng() * TAU;
    const branchW = Math.max(PIXEL, trunkWidth * 0.4 * prof + PIXEL);
    for (let b = 0; b < perWhorl; b++) {
      const az = azOff + (b / perWhorl) * TAU + (rng() - 0.5) * params.jitter;
      let d = tilt({ x: 0, y: -1, z: 0 }, params.lateralBend * (0.9 + rng() * 0.2), az);
      d = blendDir(d, params.gravity, params.lateralDroop);
      growSpray(rng, ctx, s.x, s.y, s.z, d, len, params.sprayDepth, s.ord, branchW, s.node);
    }
  }

  // Silhouettes vary a lot in height and droop, so normalize each one
  // into a consistent on-screen frame instead of hand-tuning every preset.
  const framed = fitToFrame(branchPoints, candidates, width, height);

  // Root first, so a parent always comes before its children.
  branchPoints.sort((a, b) => a.ord - b.ord);
  branchPoints.forEach((p, i) => (p.index = i));
  shuffle(candidates, rng);
  return { branchPoints, candidates, baseX: framed.baseX, baseY: framed.baseY, maxOrd };
}

// Scale + translate every point so the tree's bounding box fits a target frame,
// keeping the trunk base centered at the bottom as the rotation pivot.
function fitToFrame(branchPoints, candidates, width, height) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of branchPoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const targetTop = height * 0.12;
  const targetBottom = height * 0.95;
  const scale = Math.min(1.6, (targetBottom - targetTop) / (maxY - minY || 1));
  const cx = (minX + maxX) / 2;
  const tx = width / 2;

  const apply = (p) => {
    p.x = tx + (p.x - cx) * scale;
    p.y = targetTop + (p.y - minY) * scale;
    p.z = (p.z || 0) * scale;
    if (p.w) p.w = Math.max(PIXEL, p.w * scale);
  };
  for (const p of branchPoints) apply(p);
  for (const c of candidates) apply(c);

  return { baseX: tx, baseY: targetBottom };
}

// A lateral branch and its drooping (or upswept) sub-sprays of foliage.
function growSpray(rng, ctx, x, y, z, dir, len, depth, attachOrd, width, node) {
  const { branchPoints, candidates, params, track, bendScale } = ctx;
  // Bend stretches each step without changing the step count, so the random
  // sequence (and every particle's place on the tree) survives a bend change.
  const segs = Math.max(3, Math.floor(len / 3));
  let cx = x;
  let cy = y;
  let cz = z;
  let cd = dir;
  const step = (len * (bendScale * 0.6 + 0.4)) / segs;
  for (let i = 1; i <= segs; i++) {
    cd = blendDir(cd, params.gravity, 0.03 * params.droopT * 4);
    cd = tilt(cd, 0.05 * (rng() - 0.5), rng() * TAU);
    cx += cd.x * step;
    cy += cd.y * step;
    cz += cd.z * step;
    const ord = attachOrd + (i / segs) * len;
    node = { x: cx, y: cy, z: cz, ord, depth, w: Math.max(PIXEL, width), parent: node };
    branchPoints.push(node);
    track(ord);
    if (rng() < 0.6) {
      candidates.push({ x: cx, y: cy, z: cz, ord, kind: "branch", node });
    }
  }

  if (depth > 0 && len > 10) {
    const n = 2 + (rng() < 0.5 ? 1 : 0);
    const azBase = rng() * TAU;
    for (let s = 0; s < n; s++) {
      const az = azBase + (s / n) * TAU + (rng() - 0.5) * 0.8;
      let childDir = tilt(cd, 0.5 + rng() * 0.4, az);
      childDir = blendDir(childDir, params.gravity, params.droopT);
      growSpray(rng, ctx, cx, cy, cz, childDir, len * (0.6 + rng() * 0.12), depth - 1, attachOrd + len, width * 0.62, node);
    }
  } else {
    candidates.push({ x: cx, y: cy, z: cz, ord: attachOrd + len, kind: "tip", node });
  }
}

// --- Broadleaf: spreading decurrent crown ---------------------------------

function generateDecurrent({ width, height, seed, bendScale, params }) {
  const { trunk = 0.22, spread = 1, lift = 0, droop = 0, trail = 1, wind = 0 } = params;
  const branchPoints = [];
  const candidates = [];
  const rng = mulberry32(seed);

  const baseX = width / 2;
  const baseY = height * 0.92;
  const trunkLen = height * trunk;
  const trunkWidth = Math.max(12, Math.round(height * 0.02));

  let maxOrd = 0;

  function recurse(x, y, z, dx, dy, dz, len, depth, cumLen, branchWidth, node) {
    if (depth <= 0 || len < 3) {
      const px = x;
      const py = y;
      const pz = z;
      candidates.push({ x: px, y: py, z: pz, ord: cumLen, kind: "tip", node });
      if (cumLen > maxOrd) maxOrd = cumLen;
      return;
    }

    const segs = Math.max(4, Math.floor(len / 2.6));
    let cx = x;
    let cy = y;
    let cz = z;
    let cdx = dx;
    let cdy = dy;
    let cdz = dz;
    const sway = 0.04 + (1 - depth / 8) * 0.16;

    for (let i = 1; i <= segs; i++) {
      const wob = sway * (rng() - 0.5);
      const az = rng() * Math.PI * 2;
      const tilted = tiltDirection(cdx, cdy, cdz, wob, az);
      cdx = tilted.x;
      cdy = tilted.y;
      cdz = tilted.z;
      if (lift || wind || (droop && depth <= 4)) {
        const pull = depth <= 4 ? droop : 0;
        cdx += wind * (depth === 8 ? 0.35 : 1);
        cdy += pull - lift;
        const norm = Math.hypot(cdx, cdy, cdz) || 1;
        cdx /= norm;
        cdy /= norm;
        cdz /= norm;
      }
      const step = len / segs;
      cx += cdx * step;
      cy += cdy * step;
      cz += cdz * step;

      const px = cx;
      const py = cy;
      const pz = cz;
      const ord = cumLen + (i / segs) * len;
      const taper = 1 - 0.18 * (i / segs);
      const w = Math.max(PIXEL, branchWidth * taper);
      node = { x: px, y: py, z: pz, ord, depth, w, parent: node };
      branchPoints.push(node);
      if (ord > maxOrd) maxOrd = ord;

      if (depth <= 4 && rng() < 0.32) {
        candidates.push({ x: px, y: py, z: pz, ord, kind: "branch", node });
      }
    }

    let splits;
    let bend;
    let lengthBase;
    let randomizeAz;
    if (depth === 8) {
      splits = 5;
      bend = 0.62;
      lengthBase = 0.78;
      randomizeAz = 0.18;
    } else if (depth === 7) {
      splits = 3;
      bend = 0.55;
      lengthBase = 0.7;
      randomizeAz = 0.4;
    } else if (depth >= 5) {
      splits = 2 + (rng() < 0.4 ? 1 : 0);
      bend = 0.45 + rng() * 0.18;
      lengthBase = 0.62;
      randomizeAz = 0.6;
    } else {
      splits = 2;
      bend = 0.32 + rng() * 0.28;
      lengthBase = 0.6;
      randomizeAz = 0.8;
    }

    const azBase = rng() * Math.PI * 2;
    for (let s = 0; s < splits; s++) {
      const evenAz = (s / splits) * Math.PI * 2;
      const childAz = azBase + evenAz + (rng() - 0.5) * randomizeAz * Math.PI;
      const childBend = bend * spread * bendScale * (0.85 + rng() * 0.3);
      const childDir = tiltDirection(cdx, cdy, cdz, childBend, childAz);
      const childLen = len * (lengthBase + rng() * 0.14) * (depth === 5 ? trail : 1);
      const childWidth = branchWidth * (0.62 + rng() * 0.1);
      recurse(cx, cy, cz, childDir.x, childDir.y, childDir.z, childLen, depth - 1, cumLen + len, childWidth, node);
    }

    if (depth >= 4 && rng() < 0.18) {
      const az = rng() * Math.PI * 2;
      const childDir = tiltDirection(cdx, cdy, cdz, (0.4 + rng() * 0.2) * bendScale, az);
      const childLen = len * 0.55;
      recurse(cx, cy, cz, childDir.x, childDir.y, childDir.z, childLen, depth - 2, cumLen + len, branchWidth * 0.5, node);
    }
  }

  recurse(baseX, baseY, 0, 0, -1, 0, trunkLen, 8, 0, trunkWidth, null);

  // Variants differ in height, so scale each from its foot to fill the frame.
  if (params !== FORMS.broadleaf) {
    let top = baseY;
    for (const p of branchPoints) top = Math.min(top, p.y);
    const scale = Math.min(1.5, (baseY - height * 0.12) / (baseY - top));
    for (const p of [...branchPoints, ...candidates]) {
      p.x = baseX + (p.x - baseX) * scale;
      p.y = Math.min(baseY - 6, baseY + (p.y - baseY) * scale);
      p.z *= scale;
      if (p.w) p.w = Math.max(PIXEL, p.w * scale);
    }
  }

  // Root first, so a parent always comes before its children.
  branchPoints.sort((a, b) => a.ord - b.ord);
  branchPoints.forEach((p, i) => (p.index = i));
  shuffle(candidates, rng);

  return { branchPoints, candidates, baseX, baseY, maxOrd };
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}
