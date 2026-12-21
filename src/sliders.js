// Range inputs drawn as a trail of motes. The native input stays on top
// (transparent) and does the actual work; this only paints it.

const THUMB = 16; // native thumb width, so the drawn thumb lines up with it

export function createSlider(input, { shape }) {
  const canvas = input.parentElement.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const motes = Array.from({ length: 84 }, (_, i) => ({
    t: (i + 0.5) / 84,
    lane: Math.random() * 2 - 1,
    r: 0.7 + Math.random() * 0.6,
    y: 0,
    vy: 0,
  }));
  let hoverX = -1;
  let shown = null;
  let settled = false;
  let last = "";

  input.addEventListener("pointermove", (e) => {
    hoverX = e.offsetX;
    settled = false;
  });
  input.addEventListener("pointerleave", () => {
    hoverX = -1;
    settled = false;
  });

  return function draw(color) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w) return;
    const t = (input.value - input.min) / (input.max - input.min);
    const key = `${t}|${w}|${color}`;
    if (key !== last) settled = false;
    last = key;
    if (settled) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (shown === null) shown = t;
    shown += (t - shown) * 0.35;

    const span = w - THUMB;
    const thumbX = THUMB / 2 + shown * span;
    const mid = h / 2;
    let moving = Math.abs(t - shown);
    for (const m of motes) {
      const x = THUMB / 2 + m.t * span;
      let target = shape(m.t, m.lane, shown) * (h / 2 - 5);
      if (hoverX >= 0) {
        const near = Math.max(0, 1 - Math.abs(x - hoverX) / 26);
        target += (m.lane >= 0 ? 1 : -1) * near * 4;
      }
      m.vy = (m.vy + (target - m.y) * 0.12) * 0.74;
      m.y += m.vy;
      moving += Math.abs(m.vy) + Math.abs(target - m.y) * 0.1;
      const on = x <= thumbX;
      ctx.globalAlpha = on ? 0.95 : 0.38;
      ctx.fillStyle = on ? color : "#a9b5ae";
      ctx.beginPath();
      ctx.arc(x, mid + m.y, m.r, 0, 7);
      ctx.fill();
    }
    const glow = ctx.createRadialGradient(thumbX, mid, 0, thumbX, mid, 14);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = glow;
    ctx.fillRect(thumbX - 14, mid - 14, 28, 28);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fdffee";
    ctx.beginPath();
    ctx.arc(thumbX, mid, 6, 0, 7);
    ctx.fill();
    settled = moving < 0.02;
  };
}
