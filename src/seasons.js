// Everything that differs between seasons. Numbers and colors ease from one
// season to the next; `leaf` and `weather` swap over once the old ones fade.

export const SEASONS = {
  spring: {
    leaf: "blossom",
    heat: 0.6,
    leafScale: 0.95,
    leafMix: 0.72, // how far leaves move from their borough color to the season's
    leafColors: [[1, 0.62, 0.74], [1, 0.76, 0.84], [1, 0.9, 0.92], [0.98, 0.52, 0.66], [0.8, 0.93, 0.55]],
    shed: 0.00012,
    weather: "petal",
    weatherColors: [[1, 0.7, 0.8], [1, 0.85, 0.9]],
    bark: [1.05, 1, 0.95],
    snow: 0,
    ground: [0.13, 0.35, 0.2],
    groundLit: [0.5, 0.55, 0.12],
    litter: 0.16,
    litterColor: [0.62, 0.36, 0.44],
    plant: [1, 0.68, 0.8],
    plantMix: 0.45,
    plantScale: 1.12,
    sky: [1.2, 1.02, 1.2],
    pool: [0.24, 0.2, 0.17],
    glow: [1, 0.7, 0.8],
  },
  summer: {
    leaf: "leaf",
    heat: 1,
    leafScale: 1,
    leafMix: 0,
    leafColors: [[0.8, 0.93, 0.45]],
    shed: 0.00005,
    weather: "firefly",
    weatherColors: [[0.95, 1, 0.45], [1, 0.9, 0.4]],
    bark: [1, 1, 1],
    snow: 0,
    ground: [0.12, 0.3, 0.24],
    groundLit: [0.6, 0.5, 0.04],
    litter: 0.12,
    litterColor: [0.36, 0.17, 0.15],
    plant: [0.86, 0.95, 0.42],
    plantMix: 0,
    plantScale: 1,
    sky: [1, 1, 1],
    pool: [0.2, 0.24, 0.1],
    glow: [0.82, 0.9, 0.42],
  },
  fall: {
    leaf: "leaf",
    heat: 0.25, // keeps reds and oranges saturated
    leafScale: 1.08,
    leafMix: 0.8,
    leafColors: [[1, 0.52, 0.16], [0.95, 0.3, 0.14], [1, 0.72, 0.22], [0.82, 0.2, 0.16], [0.9, 0.62, 0.2]],
    shed: 0.0004,
    weather: "leaf",
    weatherColors: [[1, 0.55, 0.18], [0.92, 0.32, 0.15], [1, 0.74, 0.26]],
    bark: [1.7, 0.86, 0.6],
    snow: 0,
    ground: [0.25, 0.22, 0.13],
    groundLit: [0.68, 0.34, 0.03],
    litter: 0.6,
    litterColor: [0.72, 0.3, 0.1],
    plant: [1, 0.62, 0.24],
    plantMix: 0.7,
    plantScale: 0.88,
    sky: [1.45, 0.98, 0.85],
    pool: [0.32, 0.18, 0.06],
    glow: [1, 0.62, 0.24],
  },
  winter: {
    leaf: "frost",
    heat: 1,
    leafScale: 0.72,
    leafMix: 0.62,
    leafColors: [[0.72, 0.88, 1], [0.88, 0.95, 1], [0.6, 0.8, 1]],
    shed: 0,
    weather: "snow",
    weatherColors: [[0.88, 0.94, 1]],
    bark: [0.85, 0.9, 1.25],
    snow: 1,
    ground: [0.36, 0.45, 0.58],
    groundLit: [0.34, 0.36, 0.34],
    litter: 0,
    litterColor: [0.36, 0.42, 0.52],
    plant: [0.66, 0.86, 1],
    plantMix: 0.8,
    plantScale: 0.6,
    sky: [1.2, 1.4, 1.65],
    pool: [0.13, 0.19, 0.27],
    glow: [0.72, 0.88, 1],
  },
};

// By calendar month in New York.
export function seasonFor(date) {
  return ["winter", "spring", "summer", "fall"][Math.floor(((date.getMonth() + 1) % 12) / 3)];
}

// Holiday lights go up for the month of December.
export function isFestive(date) {
  return date.getMonth() === 11;
}
