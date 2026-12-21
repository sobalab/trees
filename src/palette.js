const BOROUGH_TINT = {
  Manhattan: { h: 192 },
  Brooklyn: { h: 14 },
  Queens: { h: 70 },
  Bronx: { h: 40 },
  "Staten Island": { h: 128 },
};

const HEALTH_VIGOR = {
  good: 1.0,
  fair: 0.65,
  poor: 0.35,
};

// CSS color matching the particle tint for a borough ("" = all boroughs / NYC).
export function boroughColor(borough) {
  return `hsl(${boroughHue(borough)}, 75%, 70%)`;
}

export function boroughHue(borough) {
  return (BOROUGH_TINT[borough] || { h: 74 }).h;
}

export function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

export function orbPalette(tree) {
  const tint = BOROUGH_TINT[tree.borough] || { h: 74 };
  const dead = tree.status !== "Alive";
  const vigor = dead ? 0.05 : HEALTH_VIGOR[tree.health] ?? 0.7;

  const speciesShift = (hashSpecies(tree.species) - 0.5) * 16;
  const hue = (tint.h + speciesShift + 360) % 360;

  return {
    // Healthier trees burn more saturated; dead ones fade to pale ash.
    rgb: hslToRgb(hue, 0.15 + 0.75 * vigor, 0.66),
    dead,
  };
}

const SPECIES_HASH = new Map();
export function hashSpecies(name) {
  if (SPECIES_HASH.has(name)) return SPECIES_HASH.get(name);
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const v = (h % 1000) / 1000;
  SPECIES_HASH.set(name, v);
  return v;
}
