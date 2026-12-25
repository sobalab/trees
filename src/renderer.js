// Minimal WebGL particle renderer. Every visible thing in the scene is a soft
// point sprite; a single full-screen pass behind them paints the misty forest behind.

export const STRIDE = 9; // x, y, size, r, g, b, alpha, softness or angle, sprite kind

const POINT_VERT = `
attribute vec3 a_pos;   // screen px x, y, and diameter
attribute vec4 a_color;
attribute vec2 a_style; // softness or angle, sprite kind
uniform vec2 u_res;
uniform float u_dpr;
varying vec4 v_color;
varying vec2 v_style;
varying float v_px;
void main() {
  vec2 clip = a_pos.xy / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = max(1.5, a_pos.z * u_dpr);
  v_px = gl_PointSize;
  v_color = a_color;
  v_style = a_style;
}`;

// Sprite kinds, passed in v_style.y. v_style.x is softness, the angle of a leaf,
// or a creature's face: 4 * mood (0 open, 1 closed, 2 happy) + where it looks, -1 to 1.
export const MOTE = 0;
export const ORB = 1;
export const LEAF = 2;
export const WISP = 3;
export const RING = 4;
export const BLOSSOM = 5;
export const BAUBLE = 6; // v_style.x is 4 * design (0 to 4) + swing
export const STAR = 7;

const POINT_FRAG = `
precision highp float;
uniform float u_time;
uniform float u_heat; // how white leaves and blossoms burn at the centre
varying vec4 v_color;
varying vec2 v_style;
varying float v_px; // sprite diameter in device pixels, for edges one pixel wide

float ball(float y, float at, float size) {
  float t = y - at;
  return sqrt(max(0.0, size * size - t * t));
}
// Half-width of an ornament at height y (down is positive), as if turned on a lathe.
float profile(float y, float kind) {
  float w;
  if (kind > 0.5 && kind < 1.5) { // long teardrop
    float t = clamp((y + 0.5) / 1.42, 0.0, 1.0);
    w = 0.46 * pow(max(0.0, sin(3.1416 * pow(t, 0.6))), 1.2);
    w = max(w, ball(y, 0.86, 0.05));
  } else if (kind > 2.5 && kind < 3.5) { // stacked spindle
    w = max(ball(y, -0.14, 0.38), ball(y, 0.4, 0.2));
    w = max(w, max(ball(y, 0.21, 0.13), ball(y, 0.66, 0.09)));
    w = max(w, 0.045 * step(0.6, y) * step(y, 0.86) * (0.9 - y) / 0.25);
  } else { // round, with a turned drop below
    w = max(ball(y, 0.0, 0.5), max(ball(y, 0.53, 0.1), ball(y, 0.67, 0.055)));
  }
  return w;
}
// What polished metal sees: dark forest, a bright band at the horizon, moonlight above.
float room(vec3 v) {
  float sky = smoothstep(-0.15, 0.75, -v.y);
  float band = exp(-pow((v.y - 0.08 + 0.1 * sin(v.x * 4.0)) * 4.5, 2.0));
  float key = pow(max(0.0, dot(v, normalize(vec3(-0.5, -0.62, 0.6)))), 14.0);
  float fill = pow(max(0.0, dot(v, normalize(vec3(0.8, 0.25, 0.3)))), 7.0);
  return 0.1 + sky * 0.42 + band * 0.42 + key * 1.5 + fill * 0.5;
}
vec4 ornament(vec2 p) {
  // v_style.x packs the design (0 to 4) with how far it is swinging.
  float kind = floor((v_style.x + 2.0) / 4.0);
  float swing = v_style.x - kind * 4.0;
  float c = cos(swing), s = sin(swing);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);

  float w = profile(q.y, kind);
  float slope = (profile(q.y + 0.012, kind) - profile(q.y - 0.012, kind)) / 0.024;
  float cover = smoothstep(0.0, 0.03, w - abs(q.x)) * step(0.012, w);
  float x = clamp(q.x / max(w, 0.001), -1.0, 1.0);
  float turn = asin(x) + sin(u_time * 0.35 + kind * 1.7) * 0.7; // twists on its thread
  float y = q.y;
  float cut = 0.0;    // engraved lines, dark with age
  float relief = 0.0; // raised beads and wire, catching light
  float bend = 0.0;   // sideways tilt of fluted surfaces
  float inner = 0.0;  // light showing through openwork

  if (kind < 0.5) {
    // Gadrooned ball with a lattice band between two rows of beads.
    float belt = 1.0 - smoothstep(0.13, 0.15, abs(y));
    vec2 g = vec2(turn * 1.6, y * 3.6);
    vec2 cell = abs(fract(vec2(g.x + g.y, g.x - g.y)) - 0.5);
    cut = belt * smoothstep(0.36, 0.46, max(cell.x, cell.y));
    relief = belt * (1.0 - smoothstep(0.08, 0.2, length(cell)));
    bend = (1.0 - belt) * sin(turn * 11.0) * 0.55;
    vec2 bead = vec2(fract(turn * 4.0) - 0.5, (abs(y) - 0.185) * 11.0);
    float on = 1.0 - smoothstep(0.2, 0.5, length(bead));
    relief = max(relief, on);
    cut = max(cut, (1.0 - on) * (1.0 - smoothstep(0.03, 0.05, abs(abs(y) - 0.185))) * 0.8);
  } else if (kind < 1.5) {
    // Teardrop with spiral flutes and a beaded collar.
    bend = sin(turn * 8.0 + y * 11.0) * 0.7 * smoothstep(-0.3, -0.2, y);
    cut = smoothstep(0.8, 1.0, -cos(turn * 8.0 + y * 11.0 + 0.6)) * 0.55 * smoothstep(-0.3, -0.2, y);
    vec2 bead = vec2(fract(turn * 2.6) - 0.5, (y + 0.29) * 9.0);
    relief = 1.0 - smoothstep(0.2, 0.5, length(bead));
    cut = max(cut, (1.0 - relief) * (1.0 - smoothstep(0.04, 0.06, abs(y + 0.29))));
  } else if (kind < 2.5) {
    // Vintage reflector: a faceted star pressed into the front, ringed with beads.
    float d = length(q) / 0.5;
    float ang = atan(q.y, q.x) + 0.2;
    float petal = abs(fract(ang * 1.9099) - 0.5) * 2.0; // twelve rays
    float cup = 1.0 - smoothstep(0.6, 0.66, d + petal * 0.12);
    bend = cup * (fract(ang * 1.9099) - 0.5 > 0.0 ? 0.9 : -0.9) * smoothstep(0.05, 0.2, d);
    slope += cup * sin(d * 18.0) * 0.7;
    cut = smoothstep(0.05, 0.0, abs(d + petal * 0.12 - 0.64)) * 0.9;
    vec2 bead = vec2(fract(ang * 4.4563) - 0.5, (d - 0.79) * 7.5);
    relief = max(1.0 - smoothstep(0.18, 0.46, length(bead)), 1.0 - smoothstep(0.08, 0.15, d));
    relief *= step(q.y, 0.5);
  } else if (kind < 3.5) {
    // Ribbed spindle with a twisted-rope waist.
    bend = sin(turn * 9.0) * 0.75 * smoothstep(0.05, 0.12, abs(y + 0.14));
    float belt = 1.0 - smoothstep(0.05, 0.07, abs(y + 0.14));
    float rope = 0.5 + 0.5 * cos(turn * 12.0 + (y + 0.14) * 45.0);
    relief = belt * rope;
    cut = max(belt * (1.0 - rope) * 0.7, 1.0 - smoothstep(0.01, 0.03, abs(abs(y + 0.14) - 0.085)));
  } else {
    // Filigree: rings of wire around small flowers, open between, lit from inside.
    vec2 g = vec2(turn * 1.75, y * 4.2);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 f = fract(g) - 0.5;
    float d = length(f);
    float flower = 0.2 + 0.09 * cos(atan(f.y, f.x) * 4.0);
    float wire = 1.0 - smoothstep(0.04, 0.09, abs(d - 0.44));
    wire = max(wire, 1.0 - smoothstep(0.03, 0.08, abs(d - flower)));
    wire = max(wire, 1.0 - smoothstep(0.05, 0.1, d));
    wire = max(wire, smoothstep(0.42, 0.47, abs(y))); // solid poles
    relief = wire * 0.35;
    cut = 1.0 - wire;
    inner = cut * (1.0 - smoothstep(0.1, 0.5, length(q)));
  }

  vec3 n = normalize(vec3(x + bend * (1.0 - x * x), -slope * 0.9, sqrt(max(0.02, 1.0 - x * x))));
  if (kind > 0.5 && kind < 1.5) n = normalize(n + vec3(0.0, -0.12, 0.0));

  // Crown cap and hanging loop.
  float ruff = 0.03 * abs(sin(q.x * 38.0));
  float cap = (1.0 - smoothstep(0.13, 0.155, abs(q.x) + (y + 0.5) * -0.12)) * step(-0.62, y) * step(y, -0.46 + ruff);
  float loop = 1.0 - smoothstep(0.018, 0.035, abs(length(q - vec2(0.0, -0.68)) - 0.06));
  if (cap > cover * 0.5 || (cap > 0.0 && y < -0.44)) {
    n = normalize(vec3(q.x / 0.17, -0.15, 0.7));
    cut = smoothstep(0.5, 1.0, cos(q.x * 76.0)) * 0.55;
    cut = max(cut, 1.0 - smoothstep(0.008, 0.02, abs(y + 0.57)));
    relief = 0.0;
    inner = 0.0;
  }
  float metal = max(cover, max(cap, loop));

  vec3 v = reflect(vec3(0.0, 0.0, -1.0), n);
  float light = room(v) * (1.0 - cut * 0.8) + relief * (0.25 + 0.5 * max(0.0, dot(n, normalize(vec3(-0.5, -0.6, 0.6)))));
  // Metal keeps its hue: shadows go deep, only the brightest glints turn white.
  vec3 tint = v_color.rgb;
  vec3 col = tint * mix(tint, vec3(1.0), 0.6) * light * 1.3;
  col += vec3(1.0, 0.96, 0.86) * smoothstep(1.0, 1.9, light) * 0.6;
  // The colored lights around it show up as small reflections.
  col += vec3(0.8, 0.12, 0.1) * exp(-dot(v.xy - vec2(0.72, 0.3), v.xy - vec2(0.72, 0.3)) * 26.0) * 0.5;
  col += vec3(0.1, 0.3, 0.75) * exp(-dot(v.xy - vec2(-0.7, 0.42), v.xy - vec2(-0.7, 0.42)) * 26.0) * 0.5;
  col += mix(tint, vec3(1.0, 0.7, 0.4), 0.4) * inner * 0.6;
  float a = metal * v_color.a;
  return vec4(min(col, 1.0) * a, a);
}

// Tree topper: a folded metal star on a slim socket that fades into the branch.
vec4 topper(vec2 p) {
  float c = cos(v_style.x), s = sin(v_style.x);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec3 tint = v_color.rgb;
  vec3 metal = tint * mix(tint, vec3(1.0), 0.6) * 1.25;

  // Socket: narrow, barely flared, tucked up behind the star.
  float t = clamp((q.y + 0.12) / 0.62, 0.0, 1.0);
  float w = 0.04 + 0.05 * t * t + 0.022 * exp(-pow((t - 0.5) * 16.0, 2.0));
  float x = clamp(q.x / w, -1.0, 1.0);
  float a = smoothstep(0.0, 0.02, w - abs(q.x)) * step(-0.12, q.y) * (1.0 - smoothstep(0.62, 1.0, t));
  float flute = sin(asin(x) * 6.0) * 0.4 * smoothstep(0.56, 0.62, t);
  vec3 n = normalize(vec3(x + flute * (1.0 - x * x), -0.1, sqrt(max(0.03, 1.0 - x * x))));
  float light = room(reflect(vec3(0.0, 0.0, -1.0), n));
  light *= 0.45 + 0.4 * t; // shaded beneath the star
  vec3 col = metal * light;

  // Star: ten flat facets, each reflecting its own part of the forest.
  vec2 e = q - vec2(0.0, -0.24);
  float d = length(e);
  float around = atan(e.x, -e.y);
  float ang = mod(around + 0.6283, 1.2566) - 0.6283;
  float axis = around - ang;
  vec2 f = vec2(abs(sin(ang)), cos(ang)) * d;
  vec2 tip = vec2(0.0, 0.6), notch = vec2(0.5878, 0.809) * 0.235;
  vec2 side = notch - tip;
  float inside = -(side.x * (f.y - tip.y) - side.y * (f.x - tip.x)) / length(side);
  float star = smoothstep(0.0, 0.018, inside);
  vec2 along = vec2(sin(axis), -cos(axis));
  vec2 across = vec2(cos(axis), sin(axis)) * (ang > 0.0 ? 1.0 : -1.0);
  // A slow turn makes the facets catch the light one after another.
  float yaw = sin(u_time * 0.3) * 0.22;
  vec3 m = normalize(vec3(across * 0.56 + along * 0.22 + vec2(yaw, 0.0), 0.8));
  // An engraved line sets a raised border apart from the facets.
  float border = 1.0 - smoothstep(0.03, 0.036, inside);
  m = normalize(mix(m, vec3(across * 0.2 - along * 0.1, 1.0), border));
  float shine = room(reflect(vec3(0.0, 0.0, -1.0), m)) + 0.1;
  shine *= 0.9 - 0.35 * e.y; // brighter toward the sky
  shine *= 1.0 - 0.6 * smoothstep(0.012, 0.0, abs(inside - 0.036));
  shine += 0.35 * smoothstep(0.009, 0.0, f.x) * (1.0 - border); // folded ridge
  vec3 face = metal * shine + vec3(1.0, 0.97, 0.9) * smoothstep(1.0, 1.8, shine) * 0.5;
  face += vec3(1.0, 0.8, 0.52) * exp(-d * d * 34.0) * 0.4; // a small warm lamp at its heart
  col = mix(col, face, star);
  a = max(a, star);

  // A soft glow that adds light without covering anything.
  vec3 glow = vec3(1.0, 0.82, 0.56) * max(0.0, exp(-d * d * 6.0) - 0.05) * 0.14 * smoothstep(1.0, 0.75, length(p));
  return vec4((min(col, 1.0) * a + glow * (1.0 - a)) * v_color.a, a * v_color.a);
}

void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  if (d > 1.0) discard;
  float px = 2.0 / v_px;
  float halo = exp(-d * d * 9.0) - 0.0001;
  float a;
  float hot = 0.0; // how overexposed: pushes the color toward warm white
  if (v_style.y < 0.5) {
    // Crisp discs; only motes marked fully soft stay out of focus.
    float edge = v_style.x > 0.97 ? 1.0 : max(v_style.x * 0.3, px * 1.5);
    a = 1.0 - smoothstep(1.0 - min(edge, 1.0), 1.0, d);
  } else if (v_style.y < 1.5) {
    float core = 1.0 - smoothstep(0.17 - px, 0.17 + px, d);
    hot = core * (1.0 - smoothstep(0.03, 0.17, d) * 0.55);
    a = max(core, halo * 0.15);
    if (v_style.x < -0.5) { // colored bulb: solid color, wider glow
      // A little glass bulb with a bright filament.
      core = 1.0 - smoothstep(0.26 - px, 0.26 + px, d);
      hot = core * (1.0 - smoothstep(0.02, 0.16, d)) * 0.8;
      a = max(core * (0.72 + 0.28 * (1.0 - d / 0.26)), halo * 0.3);
    }
  } else if (v_style.y < 2.5) {
    float c = cos(v_style.x), s = sin(v_style.x);
    vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x) / 0.46;
    float w = 0.46 * (1.0 - q.x * q.x) * (1.0 - 0.35 * q.x);
    float blade = step(abs(q.x), 1.0) * smoothstep(0.0, max(0.03, px * 3.0), w - abs(q.y));
    float rib = 1.0 - 0.4 * smoothstep(0.05, 0.0, abs(q.y)) * step(q.x, 0.7);
    hot = blade * (0.25 + 0.45 * smoothstep(0.0, 0.3, w - abs(q.y))) * rib * smoothstep(0.25, 0.9, v_color.a) * u_heat;
    a = max(blade * rib * (q.y > 0.0 ? 0.82 : 1.0), halo * 0.13); // one half in shade
  } else if (v_style.y > 6.5) {
    gl_FragColor = topper(p);
    return;
  } else if (v_style.y > 5.5) {
    gl_FragColor = ornament(p);
    return;
  } else if (v_style.y > 4.5) {
    // Five notched petals around a warm centre.
    float t = atan(p.y, p.x) + v_style.x;
    float edge = 0.27 + 0.17 * abs(cos(t * 2.5));
    float petals = 1.0 - smoothstep(edge - max(0.02, px * 1.5), edge, d);
    float eye = 1.0 - smoothstep(0.05, 0.11, d);
    hot = petals * (0.25 + 0.6 * smoothstep(0.1, 0.4, d)) * (1.0 - eye) * u_heat;
    a = max(petals * (0.8 + 0.2 * abs(cos(t * 2.5))), halo * 0.12);
  } else if (v_style.y > 3.5) {
    a = smoothstep(0.1, 0.03, abs(d - 0.84));
  } else {
    // A small round-shouldered creature with two dot eyes.
    vec2 q = p / 0.55;
    float body = length(vec2(q.x * (1.35 - 0.3 * q.y), q.y * 0.95));
    float b = 1.0 - smoothstep(1.0 - max(0.04, px * 3.0), 1.0, body);
    float mood = floor((v_style.x + 2.0) / 4.0);
    float look = (v_style.x - mood * 4.0) * 0.2;
    vec2 eye = vec2(abs(q.x - look) - 0.23, q.y + 0.2);
    float gap;
    if (mood < 0.5) gap = length(eye * vec2(1.0, 0.8)) - 0.09;
    else if (mood < 1.5) gap = length(eye * vec2(0.6, 2.6)) - 0.07;
    else gap = max(abs(length(eye - vec2(0.0, 0.06)) - 0.11) - 0.035, eye.y - 0.05);
    b *= smoothstep(-0.01, 0.045, gap);
    hot = b * 0.7;
    a = max(b, halo * 0.1 * step(1.0, body));
  }
  vec3 col = mix(v_color.rgb, vec3(1.0, 1.0, 0.94), hot * 0.8);
  a *= v_color.a;
  gl_FragColor = vec4(col * a, a);
}`;

const SPACE_VERT = `
attribute vec2 a_quad;
void main() { gl_Position = vec4(a_quad, 0.0, 1.0); }`;

const SPACE_FRAG = `
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_look;
uniform vec3 u_tint;
uniform vec2 u_glow;
uniform vec3 u_sky;
uniform vec3 u_pool;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.28 + noise(p * 4.3 + 2.9) * 0.17;
}
// One row of distant trunks. Returns coverage; "far" rows are paler with fog.
float trunks(vec2 q, float scale, float shift, float seed) {
  float x = q.x * scale + shift + (noise(vec2(q.y * 1.7, seed)) - 0.5) * 0.35;
  float cell = floor(x);
  float r = hash(vec2(cell, seed));
  float lean = (r - 0.5) * 0.35 * q.y;
  float c = abs(fract(x) - 0.5 - (hash(vec2(cell, seed + 4.0)) - 0.5) * 0.45 - lean);
  float w = 0.07 + 0.12 * r + 0.05 * smoothstep(-0.1, -0.5, q.y);
  w += (noise(vec2(q.y * 26.0, cell + seed)) - 0.5) * 0.02;
  return step(0.3, r) * (1.0 - smoothstep(w - 0.03, w + 0.11, c));
}
void main() {
  vec2 q = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float mist = fbm(q * 2.4 + vec2(u_look.x + u_time * 0.018, u_time * 0.006));
  float low = smoothstep(0.35, -0.35, q.y);

  vec3 col = mix(vec3(0.022, 0.026, 0.058), vec3(0.036, 0.052, 0.088), low * mist * 1.5);
  // Far trunks catch blue mist; nearer ones are almost black against it.
  col = mix(col, vec3(0.048, 0.066, 0.108), trunks(q, 5.0, u_look.x * 1.6, 3.0) * (0.12 + 0.2 * low));
  col = mix(col, vec3(0.032, 0.046, 0.078), trunks(q, 3.1, u_look.x * 2.2 + 0.4, 11.0) * 0.3);
  col = mix(col, vec3(0.010, 0.012, 0.027), trunks(q, 1.7, u_look.x * 3.2 + 0.2, 23.0) * 0.45 * smoothstep(0.22, 0.6, abs(q.x)));

  col *= u_sky;

  // Light pooling around the foot of the tree and spilling up into the mist.
  vec2 g = (q - vec2(u_glow.x, u_glow.y)) * vec2(0.75, 1.0);
  float pool = exp(-dot(g, g) * 9.0);
  col += mix(u_pool, u_tint * 0.22, 0.3) * pool * (0.3 + 0.36 * mist);

  col *= 1.0 - 0.5 * smoothstep(0.4, 1.05, length(q));
  col += (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 160.0; // hides banding
  gl_FragColor = vec4(col, 1.0);
}`;

function program(gl, vert, frag) {
  const prog = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(sh));
    }
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  return prog;
}

export function createRenderer(canvas, capacity) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error("WebGL is unavailable");

  const data = new Float32Array(capacity * STRIDE);
  let r = null;
  let width = 1;
  let height = 1;
  let dpr = 1;

  function init() {
    const points = program(gl, POINT_VERT, POINT_FRAG);
    const space = program(gl, SPACE_VERT, SPACE_FRAG);
    const u = (p, n) => gl.getUniformLocation(p, n);
    r = {
      points,
      space,
      attrs: ["a_pos", "a_color", "a_style"].map((n) => gl.getAttribLocation(points, n)),
      quadAttr: gl.getAttribLocation(space, "a_quad"),
      pRes: u(points, "u_res"),
      pDpr: u(points, "u_dpr"),
      pHeat: u(points, "u_heat"),
      pTime: u(points, "u_time"),
      sRes: u(space, "u_res"),
      sTime: u(space, "u_time"),
      sLook: u(space, "u_look"),
      sTint: u(space, "u_tint"),
      sGlow: u(space, "u_glow"),
      sSky: u(space, "u_sky"),
      sPool: u(space, "u_pool"),
      buffer: gl.createBuffer(),
      quad: gl.createBuffer(),
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, r.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  }
  init();
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    r = null;
  });
  canvas.addEventListener("webglcontextrestored", init);

  return {
    data,
    capacity,
    resize(w, h) {
      width = w;
      height = h;
      // At least two samples per CSS pixel, for fine edges even on ordinary
      // screens, but never more than about nine million in all.
      const sharp = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
      dpr = Math.min(sharp, Math.sqrt(9e6 / Math.max(1, w * h)));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    },
    draw(count, { time, lookX, lookY, tint, glowX, glowY, sky, pool, heat, solid }) {
      if (!r) return;
      gl.viewport(0, 0, canvas.width, canvas.height);

      gl.disable(gl.BLEND);
      gl.useProgram(r.space);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.quad);
      gl.enableVertexAttribArray(r.quadAttr);
      gl.vertexAttribPointer(r.quadAttr, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(r.sRes, canvas.width, canvas.height);
      gl.uniform1f(r.sTime, time * 0.001);
      gl.uniform2f(r.sLook, lookX, lookY);
      gl.uniform3f(r.sTint, tint[0], tint[1], tint[2]);
      gl.uniform3fv(r.sSky, sky);
      gl.uniform3fv(r.sPool, pool);
      gl.uniform2f(r.sGlow, (glowX - width / 2) / height, (height / 2 - glowY) / height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Screen blending: overlaps glow brighter without clipping to flat white.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.useProgram(r.points);
      gl.uniform2f(r.pRes, width, height);
      gl.uniform1f(r.pDpr, dpr);
      gl.uniform1f(r.pHeat, heat);
      gl.uniform1f(r.pTime, (time * 0.001) % 3600);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * STRIDE));
      const bytes = STRIDE * 4;
      [3, 4, 2].reduce((offset, size, i) => {
        gl.enableVertexAttribArray(r.attrs[i]);
        gl.vertexAttribPointer(r.attrs[i], size, gl.FLOAT, false, bytes, offset);
        return offset + size * 4;
      }, 0);
      // Solid things (leaves, plants, creatures, ornaments) cover what is behind
      // them; everything between those ranges is light, and adds up.
      let from = 0;
      for (const [start, end] of [...solid, [count, count]]) {
        if (start > from) gl.drawArrays(gl.POINTS, from, start - from);
        if (end > start) {
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.drawArrays(gl.POINTS, start, end - start);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        }
        from = end;
      }
    },
  };
}
