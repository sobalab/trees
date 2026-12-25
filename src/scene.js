// The living scene: the tree and its lit leaves, mossy ground, undergrowth,
// vines, creatures, drifting dust and pollen. Everything is a particle, and everything answers the pointer.
import { generateSkeleton, randomTreeForm } from "./skeleton.js";
import { orbPalette, boroughHue, hslToRgb } from "./palette.js";
import { SEASONS } from "./seasons.js";
import { createRenderer, STRIDE, MOTE, ORB, LEAF, WISP, RING, BLOSSOM, BAUBLE, STAR } from "./renderer.js";

const TAU = Math.PI * 2;
const FOCAL = 1100;
const GROWTH_MS = 5200;
const POINTER_RADIUS = 95;
const GATHER_RADIUS = 340;
const MAX_ORBS = 1000;
const MAX_POLLEN = 900;
const FRONT = 90; // how far behind the growth front motes are still condensing

const rand = (a = 1, b = 0) => b + Math.random() * (a - b);
const pick = (list, t) => list[Math.min(list.length - 1, Math.floor(t * list.length))];
const BULBS = [[1, 0.24, 0.2], [1, 0.74, 0.28], [0.25, 0.9, 0.42], [0.35, 0.62, 1], [1, 0.9, 0.72]];
const GLASS = [[1, 0.93, 0.8], [0.78, 0.86, 0.98]]; // white gold, silver
const LEAF_KIND = { leaf: LEAF, blossom: BLOSSOM, frost: ORB };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createScene(canvas, { compact, calm, season: firstSeason, december }) {
  const N_TREE = compact ? 13000 : 26000;
  const N_GROUND = compact ? 5500 : 13000;
  const N_EXTRA = compact ? 18000 : 33000; // vines, undergrowth, creatures, background trees
  const N_DUST = compact ? 110 : 240;
  const N_WEATHER = compact ? 150 : 380;
  const gfx = createRenderer(canvas, N_TREE + N_GROUND + N_EXTRA + N_DUST + N_WEATHER + MAX_ORBS + MAX_POLLEN);
  const out = gfx.data;

  let W = 1;
  let H = 1;
  let skeleton = null;
  let seed = 13;
  let form = "broadleaf";
  let bend = 1;
  let builtBend = 1;
  let startTime = 0; // 0 until the first forest arrives
  let front = 0;
  let turbulence = 0; // swirl injected while the tree changes shape
  let quality = 1; // share of tree motes drawn; drops if frames run long
  let frameAvg = 16;
  let orbs = [];
  let focus = null; // tree => boolean; the rest of the tree steps back
  let hush = 0; // how far it has stepped back, 0 to 1
  let tint = hslToRgb(boroughHue(""), 0.6, 0.62);
  let tintTarget = tint.slice();
  let shocks = [];

  // `season` is the destination; `S` holds the values in use, easing toward it.
  let season = SEASONS[firstSeason];
  const S = structuredClone(season);
  let seasonAt = -1e9; // when the last change began
  let boroughTint = tint.slice();
  let named = false; // showing one borough, so its color leads
  function aimTint(named) {
    const k = named ? 0.35 : 0.85;
    tintTarget = boroughTint.map((v, i) => v + (season.glow[i] - v) * k);
  }
  function easeSeason(dt) {
    const k = calm ? 1 : Math.min(1, 0.022 * dt);
    for (const key in season) {
      const to = season[key];
      if (typeof to === "number") S[key] += (to - S[key]) * k;
      else if (typeof to[0] === "number") for (let i = 0; i < 3; i++) S[key][i] += (to[i] - S[key][i]) * k;
    }
  }

  // What drifts through the air: petals, fireflies, leaves or snow. The old
  // kind thins out before the new one arrives.
  let weather = season.weather;
  let weatherAmount = 0;
  const flakes = Array.from({ length: N_WEATHER }, () => ({
    x: Math.random(), y: Math.random(), depth: Math.random(), tone: Math.random(),
    phase: rand(TAU), dx: 0, dy: 0, spin: rand(1, -1),
  }));

  const pointer = { x: 0, y: 0, vx: 0, vy: 0, on: false, gather: 0, gathering: false };

  // --- Particle pools ------------------------------------------------------

  const f = (n) => new Float32Array(n);
  const T = {
    pick: new Uint32Array(N_TREE), // skeleton point each mote belongs to
    x: f(N_TREE), y: f(N_TREE), z: f(N_TREE), // current home
    tx: f(N_TREE), ty: f(N_TREE), tz: f(N_TREE), // target home
    ox: f(N_TREE), oy: f(N_TREE), vx: f(N_TREE), vy: f(N_TREE), // spring offset, px
    ord: f(N_TREE), size: f(N_TREE), loose: f(N_TREE),
    jx: f(N_TREE), jy: f(N_TREE), jz: f(N_TREE), // unit scatter in the limb
    phase: f(N_TREE), rate: f(N_TREE), shade: f(N_TREE), dust: new Uint8Array(N_TREE),
    sx: f(N_TREE), sy: f(N_TREE), // where each mote was last drawn
    r: f(N_TREE), g: f(N_TREE), b: f(N_TREE),
  };
  for (let i = 0; i < N_TREE; i++) {
    const a = rand(TAU);
    const c = rand(1, -1);
    const rad = Math.sqrt(Math.random());
    const s = Math.sqrt(1 - c * c);
    T.jx[i] = Math.cos(a) * s * rad;
    T.jy[i] = Math.sin(a) * s * rad;
    T.jz[i] = c * rad;
    T.phase[i] = rand(TAU);
    T.rate[i] = rand(0.1, 0.03);
    T.shade[i] = Math.random();
    const kind = Math.random();
    T.dust[i] = kind < 0.04 ? 1 : kind < 0.2 ? 2 : 0; // 1 drifts free, 2 is a soft tuft of moss
  }

  const ground = Array.from({ length: N_GROUND }, () => {
    const rad = Math.pow(Math.random(), 0.85);
    const a = rand(TAU);
    return { x: Math.cos(a) * rad, z: Math.sin(a) * rad, rad, size: Math.random() < 0.22 ? rand(16, 7) : rand(3.6, 1.6), patch: rand(1), tuft: Math.random() < 0.3 ? rand(9) : 0 };
  });

  // Vines far back in the canopy. Both ends hang from above the frame, and they
  // stay dim and out of focus so the tree always reads in front of them.
  const vines = Array.from({ length: compact ? 5 : 9 }, (_, v) => {
    const depth = 0.3 + (v % 3) * 0.2;
    const wide = rand(0.5, 0.24);
    const sag = rand(0.26, 0.12);
    return {
      depth,
      x: (v + rand(0.8, 0.2)) / (compact ? 5 : 9),
      phase: rand(TAU),
      motes: Array.from({ length: Math.round(120 + wide * 480) }, () => {
        const t = Math.random();
        const hang = 4 * t * (1 - t);
        return {
          x: (t - 0.5) * wide,
          y: sag * hang - 0.07 + rand(0.004, -0.004) + (Math.random() < 0.1 ? Math.random() * 0.05 : 0),
          hang,
          size: rand(8, 3.5),
          a: rand(0.4, 0.14),
        };
      }),
    };
  });

  // Background trees. They only appear once the view pulls back, nearest first,
  // each growing up from the moss. A few shared shapes keep this cheap.
  const grove = { shapes: [], trees: [], field: [] };
  function buildGrove() {
    const motes = compact ? 340 : 520;
    grove.shapes = ["broadleaf", "pine", "elm", "willow", "windswept"].map((kind, i) => {
      const sk = generateSkeleton({ width: W, height: H, seed: 101 + i * 37, form: kind });
      const local = (p) => ({ x: p.x - sk.baseX, y: p.y - sk.baseY, z: p.z, ord: p.ord / sk.maxOrd });
      const pts = sk.branchPoints;
      const wood = [];
      while (wood.length < motes) {
        const p = pts[(Math.random() * pts.length) | 0];
        if (Math.random() > 0.25 + p.w / 8) continue; // favour the thick limbs
        const m = local(p);
        const fat = p.w * 0.5;
        m.x += rand(fat, -fat);
        m.z += rand(fat, -fat);
        m.size = 2.2 + Math.min(5, p.w * 0.45) + rand(1.5);
        wood.push(m);
      }
      const leaves = sk.candidates.slice(0, compact ? 40 : 64).map((c) => ({
        ...local(c), size: rand(34, 20), angle: rand(TAU),
      }));
      return { wood, leaves };
    });
  }
  const N_GROVE = compact ? 18 : 36;
  for (let i = 0; i < N_GROVE; i++) {
    const t = i / (N_GROVE - 1);
    const a = i * 2.39996 + rand(0.3, -0.3); // golden angle: even spread, no rows
    const rad = 0.95 + Math.pow(t, 0.85) * 2.3;
    grove.trees.push({
      x: Math.cos(a) * rad, z: Math.sin(a) * rad, shape: i % 5,
      scale: rand(1.25, 0.75), wake: t, grown: 0, phase: rand(TAU), turn: rand(TAU),
      color: hslToRgb([74, 128, 192, 40, 14][i % 5], 0.45, 0.55),
    });
  }
  for (let i = 0; i < (compact ? 1300 : 3200); i++) {
    const a = rand(TAU);
    const rad = 0.6 + Math.sqrt(Math.random()) * 2.9;
    grove.field.push({ x: Math.cos(a) * rad, z: Math.sin(a) * rad, rad, size: rand(6, 2), a: rand(0.6, 0.2) });
  }

  // Glowing undergrowth: sprouts with broad leaves, and mushrooms. Each part is
  // [x, up, z, size, kind, angle] in px around the plant's foot.
  const plants = Array.from({ length: compact ? 13 : 24 }, (_, i) => {
    const a = rand(TAU);
    const rad = i < 9 ? rand(0.15, 0.05) : rand(0.5, 0.14);
    const tall = rand(1.25, 0.6) * (i < 9 ? 1.25 : 0.85);
    const cool = i % 4 === 3;
    const parts = [];
    const stem = (h, lean) => {
      for (let k = 0; k < h * 1.1; k++) {
        const t = k / (h * 1.1);
        parts.push([lean * t * t + rand(0.7, -0.7), h * t, 0, 2.6, MOTE, 0.6]);
      }
    };
    if (i % 3 === 1) {
      const h = rand(30, 14) * tall;
      const cap = rand(17, 9) * tall;
      stem(h, 0);
      for (let k = 0; k < 90; k++) {
        const u = rand(1, -1);
        const v = Math.random() * Math.sqrt(1 - u * u);
        parts.push([u * cap, h + v * cap * 0.62, rand(4, -4), 3.4, MOTE, 0.7]);
      }
      parts.push([0, h + cap * 0.2, 0, cap * 6, ORB, 0]);
    } else {
      const h = rand(46, 18) * tall;
      const lean = rand(12, -12);
      stem(h, lean);
      const leaves = 2 + ((Math.random() * 3) | 0);
      for (let k = 0; k < leaves; k++) {
        const side = k % 2 ? 1 : -1;
        const t = 1 - k * 0.2;
        const size = rand(74, 44) * tall;
        const up = rand(0.95, 0.15);
        const angle = side > 0 ? -up : Math.PI + up;
        // Offset so the leaf's base, not its middle, meets the stem.
        const reach = size * 0.22;
        parts.push([lean * t * t + Math.cos(angle) * reach, h * t - Math.sin(angle) * reach, 0, size, LEAF, angle]);
      }
    }
    return { a, rad, parts, glow: 0.6, phase: rand(TAU), color: cool ? [0.45, 0.88, 1] : [0.86, 0.95, 0.42] };
  });

  // Small creatures that live on the moss, each with a leaf on its head. They
  // wander, nap, greet each other, get curious about a slow pointer, bolt from
  // a fast one, and enjoy being hovered or clicked.
  const wisps = Array.from({ length: compact ? 4 : 7 }, (_, i) => ({
    x: Math.cos(i * 2.4) * rand(0.34, 0.12), z: rand(0.3, 0.02),
    vx: 0, vz: 0, up: 0, vup: 0, // position on the ground, height above it
    look: 0, gaze: 0, leaf: 0, vleaf: 0, warm: 0,
    rest: rand(200), blink: rand(200, 30), happy: 0, nap: 0, petted: false, chat: rand(500, 200),
    brave: rand(1, 0.3), size: rand(50, 38), phase: rand(TAU), sx: -1e4, sy: -1e4, sr: 0,
  }));

  const dust = Array.from({ length: N_DUST }, () => ({
    x: rand(0.8, -0.8), y: rand(1.1, -0.1), z: rand(0.8, -0.5),
    phase: rand(TAU), size: rand(2.6, 1.2), ox: 0, oy: 0, vx: 0, vy: 0,
  }));

  const pollen = Array.from({ length: MAX_POLLEN }, () => ({ life: 0 }));
  let pollenNext = 0;
  function spawnPollen(x, y, vx, vy, color, size, life, fall, kind = ORB) {
    const p = pollen[pollenNext];
    pollenNext = (pollenNext + 1) % MAX_POLLEN;
    Object.assign(p, { x, y, vx, vy, color, size, life, span: life, fall, kind, phase: rand(TAU) });
  }

  // --- Signals ---------------------------------------------------------------

  // A signal is light travelling through the tree's own branches. Each one
  // stores the distance along the wood from where it started to every point on
  // the skeleton, so it forks at joints instead of spreading as a circle.
  let signals = [];
  let touchedAt = 0;
  let touchedNode = -1;

  function sendSignal(node, opts) {
    const pts = skeleton.branchPoints;
    if (node < 0 || node >= pts.length) return;
    const dist = f(pts.length).fill(-1);
    for (let p = pts[node]; p; p = p.parent) dist[p.index] = pts[node].ord - p.ord;
    for (let i = 0; i < pts.length; i++) {
      if (dist[i] >= 0) continue;
      const p = pts[i];
      dist[i] = p.parent ? dist[p.parent.index] + p.ord - p.parent.ord : pts[node].ord + p.ord;
    }
    signals.push({ dist, front: 0, toRoot: pts[node].ord, speed: 8, tail: 120, reach: 1e9, power: 1, ...opts });
    if (signals.length > 6) signals.shift();
  }

  // Strongest signal passing a skeleton point right now, 0 to about 1.
  function signalAt(node) {
    let e = 0;
    for (let i = 0; i < signals.length; i++) {
      const s = signals[i];
      const d = s.dist[node];
      const behind = s.front - d;
      if (behind < 0 || behind > s.tail || d > s.reach) continue;
      // Swells in, then fades, so nothing flashes on.
      const u = behind / s.tail;
      const v = Math.min(1, u * 3.5) * (1 - u) * s.power * (1 - d / s.reach);
      if (v > e) e = v;
    }
    return e;
  }

  function nearestNode(x, y, radius) {
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < N_TREE; i++) {
      if (T.dust[i] === 1) continue;
      const d = (T.sx[i] - x) ** 2 + (T.sy[i] - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = T.pick[i];
      }
    }
    return best;
  }

  function advanceSignals(dt) {
    for (const s of signals) s.front += s.speed * dt;
    signals = signals.filter((s) => s.front < Math.min(s.reach, s.toRoot + skeleton.maxOrd) + s.tail);
  }

  // --- Shape ---------------------------------------------------------------

  function buildSkeleton() {
    skeleton = generateSkeleton({ width: W, height: H, seed, bendScale: bend, form });
    builtBend = bend;
  }

  // Give each mote a place on the skeleton. Thick limbs get more motes, so the
  // trunk reads as a dense column of dust and the twigs as fine trails.
  function assignMotes() {
    const pts = skeleton.branchPoints;
    const cum = f(pts.length);
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      total += 0.7 + Math.pow(pts[i].w, 1.35) * 0.35;
      cum[i] = total;
    }
    for (let i = 0; i < N_TREE; i++) {
      const want = Math.random() * total;
      let lo = 0;
      let hi = pts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < want) lo = mid + 1;
        else hi = mid;
      }
      T.pick[i] = lo;
    }
  }

  function layoutMotes(snapHome) {
    const pts = skeleton.branchPoints;
    for (let i = 0; i < N_TREE; i++) {
      const pt = pts[T.pick[i]];
      const thick = Math.min(1, (pt.w - 1) / 10);
      const spread = T.dust[i] === 1 ? 9 + pt.w * 1.6 : T.dust[i] ? 2 + pt.w * 0.6 : 0.5 + pt.w * 0.55;
      T.tx[i] = pt.x + T.jx[i] * spread;
      T.ty[i] = pt.y + T.jy[i] * spread;
      T.tz[i] = pt.z + T.jz[i] * spread;
      T.ord[i] = pt.ord;
      T.size[i] = T.dust[i] === 1 ? 1.3 : T.dust[i] ? 5 + thick * 5 + T.shade[i] * 4 : 1.7 + thick * 1.1 + T.shade[i];
      T.loose[i] = T.dust[i] === 1 ? 1.5 : 1 - thick * 0.6;
      if (snapHome) {
        T.x[i] = T.tx[i];
        T.y[i] = T.ty[i];
        T.z[i] = T.tz[i];
      }
      // Moss over bark: lit lime near the ground glow, falling to blue-green in
      // the crown, with patches of rust where the bark shows through.
      const high = clamp(pt.ord / skeleton.maxOrd, 0, 1);
      const lit = Math.pow(1 - high, 3);
      const rust = Math.sin(pt.ord * 0.045 + T.jx[i] * 2.2) > 0.72 ? 0.75 : 0;
      const l = 0.6 + T.shade[i] * 0.55;
      T.r[i] = l * (0.2 + lit * 0.42 + rust * 0.22);
      T.g[i] = l * (0.42 + lit * 0.3 - rust * 0.2);
      T.b[i] = l * (0.36 - lit * 0.12 - rust * 0.12);
    }
  }

  function layoutOrbs(snapHome) {
    const cands = skeleton.candidates;
    orbs.forEach((orb, i) => {
      const c = cands[i % cands.length];
      orb.tx = c.x + orb.jx;
      orb.ty = c.y + orb.jy;
      orb.tz = c.z + orb.jz;
      orb.ord = c.ord;
      orb.node = c.node.index;
      if (snapHome || orb.x === undefined) {
        orb.x = orb.tx;
        orb.y = orb.ty;
        orb.z = orb.tz;
      }
    });
  }

  // --- December --------------------------------------------------------------

  // Strings of lights wound along the limbs, ornaments under them, a star on
  // top. Each piece remembers its skeleton point, so it follows bends.
  let decor = [];
  let cheer = 0; // 0 packed away, 1 fully lit

  function trimTree() {
    if (!december) return;
    const pts = skeleton.branchPoints;
    const maxOrd = skeleton.maxOrd;
    const hung = [];
    const add = (type, p, extra) =>
      hung.push({ type, node: p.index, at: p.ord / maxOrd, phase: rand(TAU), swing: 0, vswing: 0, ...extra });

    // Follow a handful of limbs from tip to trunk, stopping where strings meet.
    const strung = new Set();
    const tips = skeleton.candidates.filter((c) => c.kind === "tip");
    for (let s = 0; s < (compact ? 14 : 24); s++) {
      let bucket = -1;
      for (let p = tips[s % tips.length].node; p && !strung.has(p.index); p = p.parent) {
        strung.add(p.index);
        const b = Math.floor(p.ord / 6);
        if (b === bucket) continue;
        bucket = b;
        const turn = p.ord * 0.16; // spiral around the limb
        const off = p.w * 0.55 + 2;
        const lit = b % 5 === 0;
        add(lit ? "bulb" : "wire", p, {
          ox: Math.cos(turn) * off, oy: Math.sin(turn) * off * 0.5, oz: Math.sin(turn) * off,
          color: BULBS[(Math.floor(b / 5) + s) % BULBS.length],
          order: b,
        });
      }
    }

    // Ornaments hang from thinner limbs, kept apart so each one reads.
    const placed = [];
    const wanted = compact ? 13 : 24;
    for (let tries = 0; tries < 1500 && placed.length < wanted; tries++) {
      const p = pts[(Math.random() * pts.length) | 0];
      if (p.ord < maxOrd * 0.38 || p.w > 6 || p.y > skeleton.baseY - H * 0.2) continue;
      if (placed.some((o) => Math.hypot(o.x - p.x, o.y - p.y, (o.z - p.z) * 0.2) < H * 0.1)) continue;
      placed.push(p);
      add("bauble", p, { ox: 0, oy: 0, oz: 0, drop: rand(22, 10), size: rand(76, 56), design: (placed.length * 2 + (placed.length >> 2)) % 5, color: GLASS[placed.length % GLASS.length] });
    }
    // Highest point, preferring one near the middle of the crown.
    const rank = (p) => p.y + (Math.abs(p.x - skeleton.baseX) + Math.abs(p.z)) * 0.6;
    const top = pts.reduce((a, b) => (rank(b) < rank(a) ? b : a));
    add("star", top, { ox: 0, oy: -8, oz: 0, color: GLASS[0], at: 1 });
    decor = hung;
  }

  // --- Per-frame -----------------------------------------------------------

  let n = 0; // particles written this frame
  function put(x, y, size, r, g, b, a, soft, glow) {
    if (n >= gfx.capacity || a < 0.004 || x < -80 || y < -80 || x > W + 80 || y > H + 80) return;
    const o = n * STRIDE;
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = size;
    out[o + 3] = r;
    out[o + 4] = g;
    out[o + 5] = b;
    out[o + 6] = a;
    out[o + 7] = soft;
    out[o + 8] = glow;
    n++;
  }

  // Force from pointer and shockwaves at screen point (x, y), into fx/fy.
  let fx = 0;
  let fy = 0;
  let lamp = 0; // the pointer also carries a little light
  function forceAt(x, y) {
    fx = 0;
    fy = 0;
    lamp = 0;
    if (pointer.on) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 48400) lamp = (1 - d2 / 48400) * (1 - d2 / 48400) * (0.6 + pointer.gather);
      if (pointer.gather > 0.01 && d2 < GATHER_RADIUS * GATHER_RADIUS) {
        // Held: motes spiral in and orbit the pointer.
        const d = Math.sqrt(d2) + 0.01;
        const pull = (1 - d / GATHER_RADIUS) * pointer.gather * 5;
        const inward = clamp((16 - d) / 30, -1, 0.5);
        fx += (dx / d) * pull * inward - (dy / d) * pull * 0.7;
        fy += (dy / d) * pull * inward + (dx / d) * pull * 0.7;
      } else if (d2 < POINTER_RADIUS * POINTER_RADIUS) {
        // Passing: motes ease aside and drift back.
        const d = Math.sqrt(d2) + 0.01;
        const k = 1 - d / POINTER_RADIUS;
        const push = k * k * 0.42;
        fx += (dx / d) * push - (dy / d) * push * 0.35 + pointer.vx * k * 0.012;
        fy += (dy / d) * push + (dx / d) * push * 0.35 + pointer.vy * k * 0.012;
      }
    }
    for (let i = 0; i < shocks.length; i++) {
      const s = shocks[i];
      const dx = x - s.x;
      const dy = y - s.y;
      const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      const edge = Math.abs(d - s.r);
      if (edge < 26) {
        const kick = (1 - edge / 26) * s.power * (1 - s.r / s.range);
        fx += (dx / d) * kick;
        fy += (dy / d) * kick;
      }
    }
  }

  function frame(now, dtMs, cam) {
    const dt = Math.min(2.5, dtMs / 16.67);
    n = 0;

    // Shed motes if this device can't hold ~50fps, and restore them when it can.
    if (dtMs < 200) frameAvg += (dtMs - frameAvg) * 0.03;
    // A steady 33ms is a browser or battery cap, not a struggling device.
    const capped = Math.abs(frameAvg - 33.3) < 1.2;
    if (frameAvg > 21 && !capped) quality = Math.max(0.35, quality - 0.004 * dt);
    else if (frameAvg < 17.5 || capped) quality = Math.min(1, quality + 0.001 * dt);

    pointer.gather += ((pointer.gathering ? 1 : 0) - pointer.gather) * 0.08 * dt;
    const still = Math.pow(0.8, dt);
    pointer.vx *= still;
    pointer.vy *= still;
    hush += ((focus ? 1 : 0) - hush) * 0.08 * dt;
    turbulence *= Math.pow(0.965, dt);
    for (const s of shocks) s.r += 3.6 * dt;
    shocks = shocks.filter((s) => s.r < s.range);
    for (let i = 0; i < 3; i++) tint[i] += (tintTarget[i] - tint[i]) * 0.03 * dt;

    advanceSignals(dt);
    easeSeason(dt);

    if (Math.abs(bend - builtBend) > 0.004) {
      buildSkeleton();
      layoutMotes(false);
      layoutOrbs(false);
    }

    const cosY = Math.cos(cam.rotY);
    const sinY = Math.sin(cam.rotY);
    const cosX = Math.cos(cam.rotX);
    const sinX = Math.sin(cam.rotX);
    const bx = skeleton.baseX;
    const by = skeleton.baseY;
    const maxOrd = skeleton.maxOrd;
    const breeze = calm ? 0 : 1;
    const gust = breeze * (1 + 0.6 * Math.sin(now * 0.00031));

    const pulled = cam.zoom / (compact ? 0.52 : 0.8); // 1 at the starting view

    // Vines slide past slowly, at their own depth, and shrink as you pull back.
    const vineScale = clamp(0.6 + pulled * 0.4, 0.7, 1.25);
    for (const v of vines) {
      const span = W * 1.6;
      const slide = v.x * span + cam.rotY * W * 0.16 * v.depth + cam.panX * 0.06 * v.depth;
      const x0 = (((slide % span) + span) % span) - W * 0.3;
      const sway = Math.sin(now * 0.0004 + v.phase) * 5 * breeze;
      const l = 0.35 + v.depth * 0.5;
      for (const m of v.motes) {
        put(
          x0 + m.x * W * vineScale + sway * m.hang, m.y * H * vineScale + Math.min(0, cam.panY * 0.02),
          m.size, (0.03 + S.ground[0] * 0.55) * l, (0.03 + S.ground[1] * 0.55) * l, (0.09 + S.ground[2] * 0.5) * l, m.a, 1, MOTE
        );
      }
    }

    const grown = startTime ? clamp((now - startTime) / GROWTH_MS, 0, 1) : 0;
    const ease = 1 - Math.pow(1 - grown, 1.6);
    front = ease * (maxOrd + FRONT);

    // Ground: rolling moss, lit where the tree and undergrowth glow.
    const reach = Math.max(W, H) * 0.8;
    const groundIn = startTime ? clamp((now - startTime) / 1800, 0, 1) : 0;
    const terrain = (x, z) =>
      -Math.exp(-(x * x + z * z) * 40) * 16 + (Math.sin(x * 7 + 1) * Math.cos(z * 6) + Math.sin(x * 15 + z * 11) * 0.4) * 13;
    // Project a point on the ground (unit coords, plus height) into gs/gX/gY.
    let gs = 0;
    let gX = 0;
    let gY = 0;
    const onGround = (ux, uz, up, rise = terrain(ux, uz)) => {
      const x = ux * reach;
      const z = uz * reach;
      const y = rise - up;
      const x1 = x * cosY - z * sinY;
      const z1 = x * sinY + z * cosY;
      const z2 = y * sinX + z1 * cosX;
      if (z2 > FOCAL * 0.8) return false;
      gs = (FOCAL / (FOCAL - z2)) * cam.zoom;
      gX = bx + x1 * gs + cam.panX;
      gY = by + (y * cosX - z1 * sinX) * gs + cam.panY;
      return true;
    };
    for (const g of ground) {
      if (g.rise === undefined) {
        g.rise = terrain(g.x, g.z);
        g.lit = Math.exp(-g.rad * 6) * 0.95;
      }
      if (!onGround(g.x, g.z, g.tuft, g.rise)) continue;
      forceAt(gX, gY);
      const lit = Math.min(1.1, g.lit + lamp * 0.6);
      const big = g.size > 5;
      const rust = !big && g.patch < S.litter && Math.sin(g.x * 19 + g.z * 23) > -S.litter;
      const l = 0.65 + g.patch * 0.5;
      put(
        gX + clamp(fx * 9, -40, 40), gY + clamp(fy * 6, -30, 30), g.size * clamp(gs, 0.6, 2.4),
        l * (rust ? S.litterColor[0] : S.ground[0] + lit * S.groundLit[0]),
        l * (rust ? S.litterColor[1] : S.ground[1] + lit * S.groundLit[1]),
        l * (rust ? S.litterColor[2] : S.ground[2] + lit * S.groundLit[2]),
        Math.min(1, (1 - g.rad) * 1.6) * groundIn * (big ? 0.12 : 0.9), big ? 1 : 0.5, MOTE
      );
    }

    // Undergrowth brightens as the pointer comes near.
    const sprouting = startTime ? clamp((now - startTime - 900) / 2200, 0, 1) : 0;
    const solid = []; // ranges of sprites that hide what is behind them
    const plantsFrom = n;
    plants.sort((a, b) => a.rad * Math.sin(a.a + cam.rotY) - b.rad * Math.sin(b.a + cam.rotY)); // far to near
    for (const p of plants) {
      const ux = Math.cos(p.a) * p.rad;
      const uz = Math.sin(p.a) * p.rad;
      if (!sprouting || !onGround(ux, uz, 0)) continue;
      const s = gs * (1 - Math.pow(1 - sprouting, 3)) * S.plantScale;
      const x0 = gX;
      const y0 = gY;
      forceAt(x0, y0 - 24 * s);
      const want = 0.86 + 0.1 * Math.sin(now * 0.0011 + p.phase) * breeze + lamp * 0.9;
      p.glow += (want - p.glow) * 0.07 * dt;
      const lean = Math.sin(now * 0.0009 + p.phase) * 0.05 * breeze + clamp(fx * 0.12, -0.5, 0.5);
      const [r, g, b] = p.color.map((v, i) => v + (S.plant[i] - v) * S.plantMix);
      for (const [px, up, , size, kind, soft] of p.parts) {
        const dim = kind === MOTE ? 0.85 : kind === ORB ? 0.6 : 1;
        put(
          x0 + (px + up * lean) * s, y0 - up * s, size * s, r, g, b,
          Math.min(1, p.glow * dim), kind === LEAF ? soft + lean : soft, kind
        );
      }
    }

    const hopTo = (w, v) => {
      if (w.up <= 0 && !calm) w.vup = v;
    };
    const speed = Math.hypot(pointer.vx, pointer.vy);
    for (const w of wisps) {
      if (!sprouting || !onGround(w.x, w.z, 0)) continue;
      const dx = pointer.x - gX;
      const dy = pointer.y - (gY - w.size * gs * 0.3);
      const d = Math.hypot(dx, dy) + 0.01;
      // Step in a screen direction, converted to ground coordinates.
      const step = (sx, sy, a) => {
        w.vx += (sx * cosY + sy * sinY) * a * dt;
        w.vz += (sy * cosY - sx * sinY) * a * dt;
      };
      w.rest -= dt;
      w.happy -= dt;
      w.chat -= dt;
      const near = pointer.on && d < 230;
      if (near) w.nap = 0;

      if (w.petted) {
        w.vx *= 0.8;
        w.vz *= 0.8;
        w.happy = Math.max(w.happy, 20);
        w.rest = Math.max(w.rest, 40);
        w.gaze = clamp(dx / 30, -1, 1);
        if (Math.random() < 0.025 * dt) hopTo(w, 0.9);
      } else if (near && speed > 16 && d < 150 && w.happy < 0) {
        step(-dx / d, -dy / d, 0.00034);
        w.gaze = clamp(-dx / 40, -1, 1);
        w.rest = 70;
      } else if (near) {
        // Curious: turn to look, and the braver ones come closer.
        w.gaze = clamp(dx / 70, -1, 1);
        if (d > 60 + (1 - w.brave) * 110) step(dx / d, dy / d, 0.00003);
        w.rest = Math.max(w.rest, 30);
      } else if (w.rest < 0 && !calm) {
        const pull = Math.hypot(w.x, w.z) > 0.34 ? 1 : 0; // drift home if too far out
        const what = Math.random();
        if (what < 0.62 || pull) {
          const a = rand(TAU);
          const v = rand(0.0019, 0.0009);
          w.vx = Math.cos(a) * v - w.x * 0.005 * pull;
          w.vz = Math.sin(a) * v - w.z * 0.005 * pull;
          w.rest = rand(200, 70);
        } else if (what < 0.8) {
          w.gaze = rand(1, -1); // look around
          w.rest = rand(120, 50);
        } else if (what < 0.9) {
          hopTo(w, 1.5);
          w.rest = 60;
        } else {
          w.nap = 1;
          w.rest = rand(520, 260);
        }
        if (what < 0.9) w.nap = 0;
      }

      // Keep a little personal space, and sometimes stop to say hello.
      for (const o of wisps) {
        if (o === w) continue;
        const ox = w.x - o.x;
        const oz = w.z - o.z;
        const od = Math.hypot(ox, oz) + 1e-4;
        if (od < 0.05) {
          w.vx += (ox / od) * 0.00012 * dt;
          w.vz += (oz / od) * 0.00012 * dt;
        }
        if (od < 0.09 && w.chat < 0 && o.chat < 0 && !w.nap && !o.nap && !near) {
          const side = Math.sign(ox * cosY - oz * sinY) || 1;
          w.gaze = -side;
          o.gaze = side;
          w.happy = o.happy = 70;
          w.rest = o.rest = 90;
          w.chat = rand(900, 500);
          o.chat = rand(900, 500);
          hopTo(w, 1.2);
          hopTo(o, 0.8);
        }
      }

      const drag = Math.pow(0.97, dt);
      w.vx *= drag;
      w.vz *= drag;
      w.x = clamp(w.x + w.vx * dt, -0.5, 0.5);
      w.z = clamp(w.z + w.vz * dt, -0.4, 0.4);
      const pace = Math.hypot(w.vx, w.vz);
      if (pace > 0.0004) {
        hopTo(w, 0.55 + Math.min(0.8, pace * 260));
        if (!near) w.gaze = clamp((w.vx * cosY - w.vz * sinY) * 1500, -1, 1);
      }
      const wasUp = w.up;
      w.vup -= 0.075 * dt;
      w.up = Math.max(0, w.up + w.vup * dt);
      if (!w.up) w.vup = 0;

      // The head leaf is on a spring, so it trails every hop and turn.
      const side = w.vx * cosY - w.vz * sinY;
      w.vleaf += (-w.leaf * 0.05 - side * 26 - (w.up - wasUp) * 0.035 * (w.gaze < 0 ? -1 : 1)) * dt;
      w.vleaf *= Math.pow(0.9, dt);
      w.leaf = clamp(w.leaf + w.vleaf * dt, -0.9, 0.9);
      w.look += (w.gaze - w.look) * 0.09 * dt;
      w.warm += ((w.happy > 0 ? 1 : 0) - w.warm) * 0.08 * dt;
      w.blink -= dt;
      if (w.blink < -7) w.blink = rand(260, 80);
      const mood = w.happy > 0 ? 2 : w.nap || w.blink < 0 ? 1 : 0;

      const size = w.size * gs * sprouting;
      const breath = 1 + Math.sin(now * (w.nap ? 0.0014 : 0.0026) + w.phase) * 0.025 * breeze;
      w.sx = gX;
      w.sy = gY - size * 0.26 - w.up * 2.2 * gs;
      w.sr = size * 0.42;
      put(w.sx, w.sy, size * breath, 0.82 + w.warm * 0.18, 0.93 + w.warm * 0.04, 0.84 - w.warm * 0.3, 0.92, mood * 4 + clamp(w.look, -1, 1), WISP);
      const tip = -Math.PI / 2 + 0.5 + w.leaf + w.look * 0.25 + Math.sin(now * 0.0012 + w.phase) * 0.08 * breeze;
      put(
        w.sx + Math.cos(tip) * size * 0.13 + w.look * size * 0.02, w.sy - size * 0.27 + Math.sin(tip) * size * 0.13,
        size * 0.6, S.plant[0] * 0.75 + w.warm * 0.25, S.plant[1] * 0.95, S.plant[2] * 0.9, 0.95, tip, season.leaf === "blossom" ? BLOSSOM : LEAF
      );
    }

    solid.push([plantsFrom, n]);

    // Background trees, waking one after another as the view pulls back.
    const back = clamp((0.94 - pulled) / 0.42, 0, 1);
    if (back > 0.01 && startTime) {
      for (const g of grove.field) {
        if (!onGround(g.x, g.z, 0)) continue;
        const fade = clamp((3.5 - g.rad) * 0.8, 0, 1) * clamp((g.rad - 0.55) * 3, 0, 1);
        put(gX, gY, g.size * clamp(gs * 1.6, 0.5, 2), 0.13, 0.27, 0.23, g.a * fade * back, 0.9, MOTE);
      }
    }
    for (const t of grove.trees) {
      const want = startTime && back > t.wake * 0.7 ? 1 : 0;
      t.grown = clamp(t.grown + (want ? 0.016 : -0.022) * dt, 0, 1);
      if (!t.grown || !onGround(t.x, t.z, 0)) continue;
      const s = gs * t.scale;
      // Mist swallows distant trees; ones swinging in front of the view thin out.
      const near = clamp((gs / cam.zoom - 0.25) / 0.75, 0, 1);
      // They stay faint, and fainter still behind the main tree's crown.
      const aside = clamp(Math.abs(gX - bx - cam.panX) / (W * 0.55 * cam.zoom) - 0.35, 0, 1);
      const clear = clamp((1.25 - gs / cam.zoom) * 2.5, 0, 1) * (0.16 + aside * 0.3) * (1 - hush * 0.6);
      if (!clear || gX < -W * 0.4 || gX > W * 1.4) continue;
      const tx = gX;
      const ty = gY;
      const shape = grove.shapes[t.shape];
      const reveal = (1 - Math.pow(1 - t.grown, 2)) * 1.15;
      const cosT = Math.cos(cam.rotY + t.turn);
      const sinT = Math.sin(cam.rotY + t.turn);
      const sway = Math.sin(now * 0.0007 + t.phase) * 7 * breeze;
      const l = 0.5 + near * 0.4;
      const dots = clamp(s * 1.9, 0.55, 1.6);
      for (const m of shape.wood) {
        const born = (reveal - m.ord) * 7;
        if (born <= 0) continue;
        put(
          tx + (m.x * cosT - m.z * sinT + sway * m.ord) * s, ty + m.y * cosX * s, m.size * dots,
          0.2 * l * S.bark[0] + S.snow * 0.16, 0.42 * l * S.bark[1] + S.snow * 0.1, (0.46 - near * 0.1) * l * S.bark[2] + S.snow * 0.08, 0.7 * clear * Math.min(1, born), 0.8, MOTE
        );
      }
      const tone = pick(season.leafColors, (t.phase / TAU) % 1);
      const [r, g, b] = (t.now = (t.now || t.color.slice()).map((v, i) => v + (t.color[i] + (tone[i] - t.color[i]) * S.leafMix - v) * 0.04 * dt));
      for (const m of shape.leaves) {
        const born = (reveal - m.ord) * 7;
        if (born <= 0) continue;
        put(
          tx + (m.x * cosT - m.z * sinT + sway * m.ord) * s, ty + m.y * cosX * s, m.size * Math.max(s, 0.16),
          r, g, b, (0.2 + near * 0.18) * (1 - S.snow * 0.6) * clear * Math.min(1, born), m.angle, LEAF
        );
      }
    }

    // Tree motes.
    const damp = Math.pow(0.88, dt);
    const drawn = Math.floor(N_TREE * quality * clamp(0.35 + pulled * 0.7, 0.45, 1)); // fewer needed when small
    for (let i = 0; i < drawn; i++) {
      const ord = T.ord[i];
      const born = (front - ord) / FRONT;
      if (born <= 0) {
        T.sx[i] = -1e4;
        continue;
      }
      const k = Math.min(1, T.rate[i] * dt);
      T.x[i] += (T.tx[i] - T.x[i]) * k;
      T.y[i] += (T.ty[i] - T.y[i]) * k;
      T.z[i] += (T.tz[i] - T.z[i]) * k;

      const ph = T.phase[i];
      const hf = ord / maxOrd;
      // Limbs sway together (position-based phase); loose dust also drifts.
      const roll = now * 0.0008 + T.x[i] * 0.006;
      let wx = T.x[i] + Math.sin(roll) * 3.2 * hf * gust;
      let wy = T.y[i] + Math.cos(roll * 1.3) * 1.5 * hf * gust;
      let wz = T.z[i];
      if (T.dust[i] === 1) {
        wx += Math.sin(now * 0.0006 + ph) * 7 * breeze;
        wy += Math.cos(now * 0.0005 + ph * 2) * 7 * breeze;
      }
      // New motes arrive from a scattered cloud and condense onto the limb.
      let away = born < 1 ? (1 - born) * (1 - born) * 46 : 0;
      away += turbulence * 60 * (0.4 + T.shade[i]);
      if (away > 0.1) {
        const swirl = ph + now * 0.0016;
        wx += Math.cos(swirl) * away;
        wy += Math.sin(swirl * 1.3) * away;
        wz += Math.sin(swirl) * away;
      }

      const dx = wx - bx;
      const dy = wy - by;
      const x1 = dx * cosY - wz * sinY;
      const z1 = dx * sinY + wz * cosY;
      const y2 = dy * cosX - z1 * sinX;
      const z2 = dy * sinX + z1 * cosX;
      if (z2 > FOCAL * 0.85) continue;
      const s = (FOCAL / (FOCAL - z2)) * cam.zoom;
      const px = bx + x1 * s + cam.panX;
      const py = by + y2 * s + cam.panY;

      forceAt(px + T.ox[i], py + T.oy[i]);
      const loose = T.loose[i];
      const sig = signals.length ? signalAt(T.pick[i]) : 0;
      if (sig > 0.02 && breeze) {
        // The limb shivers as the signal runs through it.
        const shiver = Math.sin(ph * 3 + now * 0.012) * sig * 0.12;
        fx += Math.cos(ph) * shiver;
        fy += Math.sin(ph) * shiver;
      }
      T.vx[i] = (T.vx[i] + (fx * loose - T.ox[i] * 0.022) * dt) * damp;
      T.vy[i] = (T.vy[i] + (fy * loose - T.oy[i] * 0.022) * dt) * damp;
      T.ox[i] += T.vx[i] * dt;
      T.oy[i] += T.vy[i] * dt;

      // Stirred motes catch the light; depth pushes others out of focus.
      const heat = Math.min(1, (Math.abs(T.vx[i]) + Math.abs(T.vy[i])) * 0.07 + lamp * 0.3 + sig);
      const depth = clamp(z2 / 420, -1, 1);
      const blur = Math.abs(depth) * 0.35;
      const size = (T.size[i] + blur) * clamp(s, 0.55, 5) + (T.dust[i] === 2 ? 0 : heat) + (T.dust[i] === 2 ? 0 : sig * (0.5 + T.shade[i] * T.shade[i] * 3));
      const alpha =
        (T.dust[i] === 1 ? 0.5 : T.dust[i] ? 0.07 : 0.86 + depth * 0.15) * Math.min(1, born * 1.5) * (1 - blur * 0.35) + heat * (T.dust[i] === 2 ? 0.04 : 0.3);
      // Snow settles along the upper side of each limb.
      const snow = S.snow * (1 - cheer * 0.45) * (T.jy[i] < -0.05 ? 0.85 : 0.15);
      const r0 = T.r[i] * S.bark[0] * (1 - snow) + 0.78 * snow;
      const g0 = T.g[i] * S.bark[1] * (1 - snow) + 0.88 * snow;
      const b0 = T.b[i] * S.bark[2] * (1 - snow) + snow;
      T.sx[i] = px + T.ox[i];
      T.sy[i] = py + T.oy[i];
      put(
        T.sx[i], T.sy[i], size,
        r0 + (tint[0] + sig * 0.45 - r0) * heat, g0 + (tint[1] + sig * 0.45 - g0) * heat,
        b0 + (tint[2] + sig * 0.45 - b0) * heat, Math.min(1, alpha + sig * (T.dust[i] === 2 ? 0.06 : 0.4)) * (1 - hush * 0.5), T.dust[i] === 2 ? 1 : 0.55 + blur * 0.4, MOTE
      );
    }

    // Orbs: one per real street tree.
    const orbsFrom = n;
    for (const orb of orbs) {
      orb.shown = false;
      const born = Math.min((front - orb.ord) / FRONT, (now - orb.birth) / 700);
      if (born <= 0) continue;
      const k = 1 - Math.pow(0.94, dt);
      orb.x += (orb.tx - orb.x) * k;
      orb.y += (orb.ty - orb.y) * k;
      orb.z += (orb.tz - orb.z) * k;
      const want = focus ? (focus(orb.tree) ? 1.6 : 0.14) : 1;
      orb.focus += (want - orb.focus) * 0.08 * dt;

      const hf = orb.ord / maxOrd;
      const roll = now * 0.0008 + orb.x * 0.006;
      const dx = orb.x + Math.sin(roll) * 3.2 * hf * gust - bx;
      const dy = orb.y + Math.cos(roll * 1.3) * 1.5 * hf * gust - by;
      const x1 = dx * cosY - orb.z * sinY;
      const z1 = dx * sinY + orb.z * cosY;
      const y2 = dy * cosX - z1 * sinX;
      const z2 = dy * sinX + z1 * cosX;
      if (z2 > FOCAL * 0.85) continue;
      const s = (FOCAL / (FOCAL - z2)) * cam.zoom;
      const px = bx + x1 * s + cam.panX;
      const py = by + y2 * s + cam.panY;
      forceAt(px + orb.ox, py + orb.oy);
      // Leaves near a passing glow brighten gently.
      const sig = signals.length ? signalAt(orb.node) : 0;
      orb.flare += (sig - orb.flare) * 0.1 * dt;
      // Nearby leaves turn their tips toward the pointer.
      if (lamp > 0.05 && breeze) {
        const face = Math.atan2(pointer.y - py, pointer.x - px);
        const turn = Math.atan2(Math.sin(face - orb.angle), Math.cos(face - orb.angle));
        orb.angle += turn * Math.min(1, lamp) * 0.018 * dt;
      }
      if (orb === hovered) fx = fy = 0; // the orb being read holds still
      orb.vx = (orb.vx + (fx * 0.12 - orb.ox * 0.04) * dt) * damp;
      orb.vy = (orb.vy + (fy * 0.12 - orb.oy * 0.04) * dt) * damp;
      orb.ox += orb.vx * dt;
      orb.oy += orb.vy * dt;
      orb.sx = px + orb.ox;
      orb.sy = py + orb.oy;
      orb.shown = true;

      const pulse = 0.9 + 0.1 * Math.sin(now * 0.0017 + orb.phase) * breeze;
      const grow = born < 1 ? 1 - Math.pow(1 - born, 3) : 1;
      orb.lift += ((orb === hovered ? 1.5 : 1) - orb.lift) * 0.12 * dt;
      const size = (19 + orb.sizeT * 24) * clamp(s, 0.28, 4) * grow * (0.55 + 0.45 * orb.focus) * orb.lift * (1 + orb.flare * 0.3);
      // Each leaf turns in its own time, starting nearest the trunk: it shrinks
      // away, then comes back as whatever this season grows.
      let turn = 1;
      if (orb.leaf !== season.leaf) {
        const t = calm ? 1 : (now - seasonAt - hf * 1500 - orb.phase * 130) / 420;
        turn = clamp(1 - t, 0, 1);
        if (t >= 1) {
          if (season.shed < 0.0001 && breeze && Math.random() < 0.3) {
            spawnPollen(orb.sx, orb.sy, rand(0.6, -0.6), 0.2, orb.now.slice(), 6, 260, 0.012, orb.kind);
          }
          orb.leaf = season.leaf;
          orb.kind = LEAF_KIND[orb.leaf];
          orb.regrow = 0;
        }
      }
      orb.regrow = Math.min(1, orb.regrow + 0.028 * dt);
      turn = Math.min(turn, 1 - Math.pow(1 - orb.regrow, 3));
      // A highlighted leaf drops the season's color and shows its borough's.
      const tone = pick(season.leafColors, orb.tone);
      const mix = S.leafMix * (1 - clamp((orb.focus - 1) / 0.5, 0, 1));
      for (let i = 0; i < 3; i++) {
        orb.now[i] += (orb.color[i] + (tone[i] - orb.color[i]) * mix - orb.now[i]) * 0.06 * dt;
      }
      const [r, g, b] = orb.now;
      const flutter = Math.sin(roll * 1.7 + orb.phase) * 0.22 * breeze + orb.vx * 0.05;
      put(orb.sx, orb.sy, size * turn * S.leafScale, r, g, b, Math.min(1, pulse * orb.focus * (orb.dead ? 0.4 : 0.95) * (focus ? 1 : 1 - cheer * 0.45) + orb.flare * 0.5) * grow, orb.angle + flutter, orb.kind);
      if (orb.lift > 1.02) {
        const on = Math.min(1, (orb.lift - 1) * 2);
        put(orb.sx, orb.sy, clamp(size * 0.72, 30, 90) * (1.3 - on * 0.3), 1, 1, 0.92, on * 0.95, 0, RING);
      }

      if (startTime && grown >= 1 && breeze && Math.random() < S.shed * dt) {
        spawnPollen(orb.sx, orb.sy, rand(0.3, -0.3), 0.1, orb.now.slice(), 6, 420, 0.006, orb.kind);
      }
    }

    solid.push([orbsFrom, n]);

    // December trimmings, lit in order from the trunk outward.
    const solids = [];
    const dressed = december && season === SEASONS.winter && grown >= 1;
    cheer = clamp(cheer + (dressed ? 0.008 : -0.02) * dt, 0, 1);
    if (cheer) {
      const quiet = 1 - hush * 0.85;
      for (const d of decor) {
        const on = clamp((cheer * 1.25 - d.at) * 6, 0, 1);
        if (!on) continue;
        const p = skeleton.branchPoints[d.node];
        const roll = now * 0.0008 + p.x * 0.006;
        const dx = p.x + d.ox + Math.sin(roll) * 3.2 * d.at * gust - bx;
        const dy = p.y + d.oy + Math.cos(roll * 1.3) * 1.5 * d.at * gust - by;
        const wz = p.z + d.oz;
        const x1 = dx * cosY - wz * sinY;
        const z1 = dx * sinY + wz * cosY;
        const z2 = dy * sinX + z1 * cosX;
        if (z2 > FOCAL * 0.85) continue;
        const s = (FOCAL / (FOCAL - z2)) * cam.zoom;
        const x = bx + x1 * s + cam.panX;
        const y = by + (dy * cosX - z1 * sinX) * s + cam.panY;
        const [r, g, b] = d.color;
        if (d.type === "wire") {
          put(x, y, 1.7 * clamp(s, 0.6, 3), 0.16, 0.36, 0.24, 0.7 * on * quiet, 0.5, MOTE);
        } else if (d.type === "bulb") {
          // A slow shimmer runs along each string.
          const beat = 0.74 + 0.26 * Math.sin(now * 0.0016 - d.order * 0.45 + d.phase * 0.25) * breeze;
          put(x, y, 30 * clamp(s, 0.3, 3) * (0.8 + beat * 0.25), r, g, b, on * beat * quiet, -1, ORB);
        } else if (d.type === "star") {
          const beat = 1 + 0.05 * Math.sin(now * 0.0014) * breeze;
          const size = 104 * s * on;
          const tilt = Math.sin(now * 0.0006) * 0.04 * breeze;
          // Pivots at the cone's foot, which sits a little below the branch tip.
          const rise = size * 0.1;
          solids.push([1e9, x + Math.sin(-tilt) * -rise, y - Math.cos(tilt) * rise, size, r * beat, g * beat, b * beat, on * quiet, tilt, STAR]);
        } else {
          // Ornaments are pendulums: the pointer and clicks set them swinging.
          const len = (d.drop + d.size * 0.36) * s;
          forceAt(x + Math.sin(d.swing) * len, y + Math.cos(d.swing) * len);
          d.vswing += (fx * 0.011 - Math.sin(d.swing) * 0.011 + Math.sin(now * 0.0011 + d.phase) * 0.00022 * breeze) * dt;
          d.vswing *= Math.pow(0.982, dt);
          d.swing = clamp(d.swing + d.vswing * dt, -1.1, 1.1);
          const sin = Math.sin(d.swing);
          const cos = Math.cos(d.swing);
          for (let k = 1; k < 5; k++) {
            const t = (k / 5) * d.drop * s;
            put(x + sin * t, y + cos * t, 1.6, 0.75, 0.72, 0.6, 0.55 * on * quiet, 0.5, MOTE);
          }
          solids.push([z2, x + sin * len, y + cos * len, d.size * s * (0.5 + on * 0.5), r, g, b, on * quiet, d.design * 4 + d.swing, BAUBLE]);
        }
      }
    }

    const solidFrom = n;
    solids.sort((a, b) => a[0] - b[0]); // far to near, since they cover each other
    for (const [, ...o] of solids) put(...o);
    solid.push([solidFrom, n]);

    // Free-floating dust between viewer and tree, mostly out of focus.
    for (const d of dust) {
      const wx = d.x * reach + Math.sin(now * 0.00012 + d.phase) * 60 * breeze;
      const wy = -d.y * H + Math.cos(now * 0.0001 + d.phase * 3) * 50 * breeze;
      const wz = d.z * FOCAL * 0.9;
      const x1 = wx * cosY - wz * sinY;
      const z1 = wx * sinY + wz * cosY;
      const y2 = wy * cosX - z1 * sinX;
      const z2 = wy * sinX + z1 * cosX;
      if (z2 > FOCAL * 0.75) continue;
      const s = (FOCAL / (FOCAL - z2)) * cam.zoom;
      const x = bx + x1 * s + cam.panX;
      const y = by + y2 * s + cam.panY;
      forceAt(x + d.ox, y + d.oy);
      d.vx = (d.vx + (fx * 1.4 - d.ox * 0.008) * dt) * damp;
      d.vy = (d.vy + (fy * 1.4 - d.oy * 0.008) * dt) * damp;
      d.ox += d.vx * dt;
      d.oy += d.vy * dt;
      const near = clamp(z2 / 600, 0, 1);
      put(x + d.ox, y + d.oy, d.size * Math.min(s, 3) * (1 + near * 5), 0.72, 0.86, 0.6, 0.26 - near * 0.22, 1, MOTE);
    }

    const swapping = weather !== season.weather;
    weatherAmount = clamp(weatherAmount + (swapping ? -0.012 : 0.006) * dt, 0, startTime && !calm ? 1 : 0);
    if (swapping && !weatherAmount) weather = season.weather;
    const airborne = Math.floor(N_WEATHER * (weather === "snow" ? 1 : weather === "firefly" ? 0.16 : 0.2));
    for (let i = 0; weatherAmount && i < airborne; i++) {
      const q = flakes[i];
      const close = 0.35 + q.depth * 0.65;
      const [r, g, b] = pick(season.weather === weather ? season.weatherColors : [tint], q.tone);
      const soft = weatherAmount * (1 - hush * 0.75);
      const slide = cam.rotY * W * 0.3 * close + cam.panX * 0.3 * close;
      const span = W * 1.2;
      const x = ((((q.x * span + slide) % span) + span) % span) - W * 0.1 + q.dx;
      const land = by + cam.panY + (q.depth - 0.35) * H * 0.3; // nearer ones land lower
      if (weather === "firefly") {
        const y = land - 20 - q.y * H * 0.42 + Math.sin(now * 0.0006 + q.phase * 2) * 24 + q.dy;
        q.x += Math.cos(now * 0.0004 + q.phase) * 0.00022 * dt;
        forceAt(x, y);
        const beat = Math.pow(Math.max(0, Math.sin(now * 0.0011 + q.phase * 3)), 3);
        put(x, y, 14 * close + 5, r, g, b, beat * soft, 0, ORB);
      } else {
        const snowing = weather === "snow";
        const y = q.y * (land + 40) - 40 + q.dy;
        q.y += ((snowing ? 0.0011 : 0.0009) * close + 0.0003) * dt;
        q.x += (Math.sin(now * 0.0008 + q.phase) * 0.00025 + 0.00012) * dt;
        if (q.y > 1) {
          q.y = 0;
          q.x = Math.random();
        }
        forceAt(x, y);
        const fade = clamp((1 - q.y) * 9, 0, 1) * soft;
        if (snowing) put(x, y, 1.6 + close * close * 4.4, r, g, b, fade * (0.35 + close * 0.45), 0.85, MOTE);
        else put(x, y, 15 + close * 15, r, g, b, fade * 0.8, q.phase + now * 0.0009 * q.spin, weather === "petal" && i % 3 === 0 ? BLOSSOM : LEAF);
      }
      q.dx = (q.dx + fx * 1.2 * dt) * Math.pow(0.97, dt);
      q.dy = (q.dy + fy * 1.2 * dt) * Math.pow(0.97, dt);
    }

    for (const p of pollen) {
      if (p.life <= 0) continue;
      p.life -= dt;
      forceAt(p.x, p.y);
      const drag = Math.pow(0.97, dt);
      p.vx = (p.vx + (Math.sin(now * 0.0015 + p.phase) * 0.015 + fx * 0.3) * dt) * drag;
      p.vy = (p.vy + (p.fall + fy * 0.3) * dt) * drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const age = p.life / p.span;
      put(p.x, p.y, p.size * 4, p.color[0], p.color[1], p.color[2], Math.min(1, age * 2.5) * 0.85 * (1 - hush * 0.92), p.phase + p.life * 0.03, p.kind);
    }

    gfx.draw(n, { time: calm ? 0 : now, lookX: -cam.rotY * 0.55, lookY: 0, tint, glowX: bx + cam.panX, glowY: by + cam.panY - 60 * cam.zoom, sky: S.sky, pool: S.pool, heat: S.heat, solid });
    return grown >= 1;
  }

  let hovered = null;
  aimTint(false);
  tint = tintTarget.slice();

  return {
    pointer,
    wisps,
    frame,
    resize(w, h) {
      const changed = Math.abs(w - W) > 1 || Math.abs(h - H) > 1;
      W = w;
      H = h;
      gfx.resize(w, h);
      if (!changed && skeleton) return;
      const points = skeleton?.branchPoints.length;
      buildGrove();
      buildSkeleton();
      // A new size can grow a tree with a different number of points, which
      // leaves motes and signals pointing at ones that no longer exist.
      if (skeleton.branchPoints.length !== points) {
        assignMotes();
        signals = [];
      }
      trimTree();
      layoutMotes(true);
      layoutOrbs(true);
    },
    setSeason(name) {
      if (SEASONS[name] === season) return;
      season = SEASONS[name];
      seasonAt = performance.now();
      aimTint(named);
    },
    setBend(v) {
      bend = v;
    },
    // Same motes, new places: the old tree dissolves and re-forms as the next.
    newShape(next) {
      seed = Math.floor(Math.random() * 100000);
      const previous = form;
      while (form === previous) form = next || randomTreeForm();
      buildSkeleton();
      signals = [];
      assignMotes();
      trimTree();
      cheer = 0; // the new shape is trimmed again from the trunk
      layoutMotes(calm);
      layoutOrbs(calm);
      if (!calm) turbulence = 1;
    },
    setTrees(trees, borough) {
      const now = performance.now();
      // Outgoing trees drop their light as falling pollen.
      for (const orb of orbs) {
        if (orb.shown) spawnPollen(orb.sx, orb.sy, rand(1.2, -1.2), rand(0.4, -1), orb.now, 6, rand(190, 90), 0.035, orb.kind);
      }
      const replacing = orbs.length > 0;
      orbs = trees.slice(0, MAX_ORBS).map((tree) => {
        const dbh = Math.max(1, tree.dbh || 4);
        const pal = orbPalette(tree);
        return {
          tree,
          sizeT: Math.min(1, Math.log10(dbh + 1) / 1.6),
          color: pal.rgb,
          dead: pal.dead,
          jx: rand(4, -4), jy: rand(4, -4), jz: rand(4, -4),
          ox: 0, oy: 0, vx: 0, vy: 0, sx: 0, sy: 0,
          phase: rand(TAU), angle: rand(TAU), focus: 1, tone: Math.random(), now: pal.rgb.slice(), leaf: season.leaf, kind: LEAF_KIND[season.leaf], regrow: 1, flare: 0, lift: 1, shown: false,
          birth: replacing ? now + rand(1100, 200) : 0,
        };
      });
      layoutOrbs(true);
      hovered = null;
      boroughTint = hslToRgb(boroughHue(borough), 0.6, 0.62);
      named = Boolean(borough);
      aimTint(named);
    },
    begin() {
      if (!startTime) startTime = calm ? performance.now() - GROWTH_MS : performance.now();
    },
    // Brushing a limb: a dim glow seeps out from that spot both ways.
    touch(x, y) {
      const now = performance.now();
      if (now - touchedAt < 650) return;
      const node = nearestNode(x, y, 18);
      if (node < 0 || Math.abs(node - touchedNode) < 3) return;
      touchedAt = now;
      touchedNode = node;
      sendSignal(node, { speed: 1.7, tail: 60, reach: 95, power: 0.5 });
    },
    // Hovering a creature pleases it. Returns whether one is under the point.
    pet(x, y) {
      let found = null;
      for (const w of wisps) {
        w.petted = false;
        if (Math.hypot(w.sx - x, w.sy - y) < Math.max(16, w.sr)) found = w;
      }
      if (found) found.petted = true;
      return Boolean(found);
    },
    // Clicking one: a big happy hop, a few sparks, and its neighbours look over.
    poke(x, y) {
      const w = wisps.find((o) => Math.hypot(o.sx - x, o.sy - y) < Math.max(22, o.sr));
      if (!w) return false;
      w.happy = 110;
      w.nap = 0;
      if (!calm) w.vup = 2.1;
      w.vleaf += rand(0.12, 0.06) * (Math.random() < 0.5 ? -1 : 1);
      for (let i = 0; i < 7; i++) {
        spawnPollen(w.sx, w.sy - w.sr * 0.6, rand(0.9, -0.9), rand(-0.4, -1.3), [0.92, 0.96, 0.5], rand(2.4, 1.4), rand(80, 45), 0.014);
      }
      for (const o of wisps) {
        if (o === w) continue;
        o.gaze = Math.sign(w.sx - o.sx);
        o.nap = 0;
        o.rest = Math.max(o.rest, rand(110, 60));
        if (Math.hypot(o.x - w.x, o.z - w.z) < 0.16) {
          o.happy = 70;
          if (!calm && o.up <= 0) o.vup = rand(1.3, 0.8);
        }
      }
      return true;
    },
    // Clicking: a soft glow runs a little way along the branch that was hit.
    strike(x, y) {
      const node = nearestNode(x, y, 40);
      if (node >= 0) sendSignal(node, { speed: 2.4, tail: 70, reach: 130, power: 0.8 });
    },
    // A small local puff that fades out within `range` px.
    burst(x, y, power = 1, range = 85) {
      shocks.push({ x, y, r: 0, range, power: (calm ? 0.3 : 0.9) * power });
      if (shocks.length > 4) shocks.shift();
      for (let i = 0; i < 6 * power; i++) {
        const a = rand(TAU);
        const v = rand(1.3, 0.3) * power;
        const color = orbs.length ? orbs[(Math.random() * orbs.length) | 0].now.slice() : tint;
        spawnPollen(x, y, Math.cos(a) * v, Math.sin(a) * v, color, rand(2, 1.1), rand(80, 40), 0.01);
      }
    },
    setFocus(fn) {
      focus = fn;
    },
    setHovered(orb) {
      hovered = orb;
    },
    // Nearest leaf to a point. The current one is favoured, so the choice
    // doesn't flicker between leaves that overlap.
    pick(x, y, radius = 24) {
      let best = null;
      let bestD = radius;
      for (const orb of orbs) {
        if (!orb.shown) continue;
        const d = Math.hypot(orb.sx - x, orb.sy - y) - (orb === hovered ? 7 : 0);
        if (d < bestD) {
          bestD = d;
          best = orb;
        }
      }
      return best;
    },
    countSpecies: (species) => orbs.reduce((c, o) => c + (o.tree.species === species ? 1 : 0), 0),
    stats: () => ({ drawn: n, quality, frameAvg, form, orbs: orbs.length, shown: orbs.filter((o) => o.shown).slice(0, 5) }),
  };
}
