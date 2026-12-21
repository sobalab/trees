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
void main() {
  vec2 clip = a_pos.xy / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = max(1.5, a_pos.z * u_dpr);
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

const POINT_FRAG = `
precision mediump float;
varying vec4 v_color;
varying vec2 v_style;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  if (d > 1.0) discard;
  float halo = exp(-d * d * 6.0) - 0.0025;
  float a;
  float hot = 0.0; // how overexposed: pushes the color toward warm white
  if (v_style.y < 0.5) {
    a = 1.0 - smoothstep(1.0 - v_style.x, 1.0, d);
  } else if (v_style.y < 1.5) {
    hot = 1.0 - smoothstep(0.1, 0.24, d);
    a = max(hot, halo * 0.4);
  } else if (v_style.y < 2.5) {
    float c = cos(v_style.x), s = sin(v_style.x);
    vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x) / 0.46;
    float w = 0.46 * (1.0 - q.x * q.x) * (1.0 - 0.35 * q.x);
    float blade = step(abs(q.x), 1.0) * smoothstep(0.0, 0.14, w - abs(q.y));
    float rib = 1.0 - 0.22 * smoothstep(0.07, 0.0, abs(q.y)) * step(q.x, 0.7);
    hot = blade * smoothstep(0.0, 0.26, w - abs(q.y)) * rib * smoothstep(0.25, 0.9, v_color.a);
    a = max(blade * rib, halo * 0.42);
  } else if (v_style.y > 3.5) {
    a = smoothstep(0.1, 0.03, abs(d - 0.84));
  } else {
    // A small round-shouldered creature with two dot eyes.
    vec2 q = p / 0.55;
    float body = length(vec2(q.x * (1.35 - 0.3 * q.y), q.y * 0.95));
    float b = 1.0 - smoothstep(0.86, 1.0, body);
    float mood = floor((v_style.x + 2.0) / 4.0);
    float look = (v_style.x - mood * 4.0) * 0.2;
    vec2 eye = vec2(abs(q.x - look) - 0.23, q.y + 0.2);
    float gap;
    if (mood < 0.5) gap = length(eye * vec2(1.0, 0.8)) - 0.09;
    else if (mood < 1.5) gap = length(eye * vec2(0.6, 2.6)) - 0.07;
    else gap = max(abs(length(eye - vec2(0.0, 0.06)) - 0.11) - 0.035, eye.y - 0.05);
    b *= smoothstep(-0.01, 0.045, gap);
    hot = b * 0.7;
    a = max(b, halo * 0.22 * step(1.0, body));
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
  return step(0.3, r) * (1.0 - smoothstep(w, w + 0.035, c));
}
void main() {
  vec2 q = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float mist = fbm(q * 2.4 + vec2(u_look.x + u_time * 0.018, u_time * 0.006));
  float low = smoothstep(0.35, -0.35, q.y);

  vec3 col = mix(vec3(0.022, 0.026, 0.058), vec3(0.036, 0.052, 0.088), low * mist * 1.5);
  // Far trunks catch blue mist; nearer ones are almost black against it.
  col = mix(col, vec3(0.048, 0.066, 0.108), trunks(q, 5.0, u_look.x * 1.6, 3.0) * (0.35 + 0.5 * low));
  col = mix(col, vec3(0.032, 0.046, 0.078), trunks(q, 3.1, u_look.x * 2.2 + 0.4, 11.0) * 0.85);
  col = mix(col, vec3(0.010, 0.012, 0.027), trunks(q, 1.7, u_look.x * 3.2 + 0.2, 23.0) * 0.9 * smoothstep(0.22, 0.6, abs(q.x)));

  // Light pooling around the foot of the tree and spilling up into the mist.
  vec2 g = (q - vec2(u_glow.x, u_glow.y)) * vec2(0.75, 1.0);
  float pool = exp(-dot(g, g) * 9.0);
  col += mix(vec3(0.20, 0.24, 0.10), u_tint * 0.22, 0.4) * pool * (0.45 + 0.55 * mist);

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
      sRes: u(space, "u_res"),
      sTime: u(space, "u_time"),
      sLook: u(space, "u_look"),
      sTint: u(space, "u_tint"),
      sGlow: u(space, "u_glow"),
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
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    },
    draw(count, { time, lookX, lookY, tint, glowX, glowY }) {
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
      gl.uniform2f(r.sGlow, (glowX - width / 2) / height, (height / 2 - glowY) / height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Screen blending: overlaps glow brighter without clipping to flat white.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.useProgram(r.points);
      gl.uniform2f(r.pRes, width, height);
      gl.uniform1f(r.pDpr, dpr);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * STRIDE));
      const bytes = STRIDE * 4;
      [3, 4, 2].reduce((offset, size, i) => {
        gl.enableVertexAttribArray(r.attrs[i]);
        gl.vertexAttribPointer(r.attrs[i], size, gl.FLOAT, false, bytes, offset);
        return offset + size * 4;
      }, 0);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}
