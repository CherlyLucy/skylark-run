// Skylark Run — every tuning number, mission and colour in one place.
// A mail-plane flight game over a seeded archipelago: take off from the strip,
// thread the glowing delivery rings in order, manage throttle, fuel and wind,
// then put her down gently on the home runway. Plain canvas, no libraries.

export const STEP = 1 / 60;
export const WORLD = { size: 5200, seaLevel: 0, ceiling: 620 };
export const PLANE = {
  maxSpeed: 96,          // m/s at full throttle, level
  stallSpeed: 22,
  rotateSpeed: 31,
  maxPitch: 0.62,        // radians
  maxRoll: 1.15,
  pitchRate: 0.62,
  rollRate: 2.4,
  yawRate: 0.5,
  turnRate: 0.62,        // heading change at full bank, rad/s
  gravity: 9.8,
  fuelBurn: 0.45,        // units/s at full throttle
  gearDrag: 0.16,
};
export const RING = { radius: 26, capture: 30, points: 500, centreBonus: 500 };
export const DROP = { radius: 55, bullseye: 18, points: 900, nearMiss: 110 };

/** Six sorties plus free flight. Each changes light, weather, wind and the job:
 *  thread the rings in order and parachute supply parcels onto the villages. */
export const MISSIONS = [
  { id: 'dawn', name: '1 · Dawn Delivery', brief: 'Six easy rings over the home islands. Learn the throttle, land soft.',
    rings: 6, drops: 2, time: 300, fuel: 100, wind: 2, windDir: 40, turbulence: 0.1, rain: 0, ringAlt: [90, 170],
    sky: ['#2e5f8a', '#7fb2d9', '#f6c177'], sun: 0.32, fog: '#b8cfe0', sea: '#1d6f8e', light: 1.0, grade: [6400, 5200, 4000] },
  { id: 'slalom', name: '2 · Island Slalom', brief: 'Eight low rings threaded between the peaks. Mind the trees.',
    rings: 8, drops: 2, time: 300, fuel: 92, wind: 5, windDir: 120, turbulence: 0.25, rain: 0, ringAlt: [55, 130],
    sky: ['#1f6fb4', '#5fb2e8', '#cfeef7'], sun: 0.72, fog: '#c4e2ef', sea: '#14708f', light: 1.08, grade: [8000, 6500, 5000] },
  { id: 'storm', name: '3 · Storm Post', brief: 'A squall is crossing the strait. Crosswind, rain, eight rings, no shortcuts.',
    rings: 8, drops: 1, time: 330, fuel: 96, wind: 13, windDir: 255, turbulence: 1.0, rain: 1, ringAlt: [80, 190],
    sky: ['#26313f', '#4a5a68', '#8b97a1'], sun: 0.5, fog: '#77838c', sea: '#274b5c', light: 0.72, grade: [7600, 6100, 4700] },
  { id: 'night', name: '4 · Night Mail', brief: 'Seven lit rings after dark. Trust the instruments and the strip lights.',
    rings: 7, drops: 2, time: 330, fuel: 96, wind: 4, windDir: 310, turbulence: 0.2, rain: 0, ringAlt: [90, 200],
    sky: ['#050914', '#101d38', '#2b3f66'], sun: -0.4, fog: '#16233d', sea: '#0a2c44', light: 0.5, grade: [7600, 6100, 4700] },
  { id: 'grand', name: '5 · Grand Archipelago', brief: 'Ten rings at sunset on a tight tank. The full tour, then a greaser landing.',
    rings: 10, drops: 3, time: 420, fuel: 84, wind: 8, windDir: 190, turbulence: 0.45, rain: 0, ringAlt: [60, 230],
    sky: ['#3a2a63', '#b0526b', '#ffb36b'], sun: 0.14, fog: '#d99a7c', sea: '#2c5f7c', light: 0.94, grade: [10400, 8500, 6600] },
  { id: 'rescue', name: '6 · Rescue Run', brief: 'Fog on the strait, four supply drops to cut-off villages. Low, slow, precise.',
    rings: 5, drops: 4, time: 360, fuel: 90, wind: 6, windDir: 150, turbulence: 0.35, rain: 0, ringAlt: [45, 95],
    sky: ['#41586e', '#7d97a8', '#e8d9b8'], sun: 0.22, fog: '#b6c2c4', sea: '#2a5d74', light: 0.86, grade: [7800, 6200, 4700] },
  { id: 'free', name: 'Free Flight', brief: 'No clock, full tank, every ring lit. Just fly the islands.',
    rings: 10, drops: 3, time: 9999, fuel: 999, wind: 3, windDir: 80, turbulence: 0.15, rain: 0, ringAlt: [70, 210],
    sky: ['#1f6fb4', '#63b6e9', '#dff3f9'], sun: 0.8, fog: '#c9e6f2', sea: '#15718f', light: 1.08, grade: [1, 1, 1] },
];

export const PALETTE = {
  ink: '#0b1622', panel: 'rgba(8,20,32,0.78)', panelLine: 'rgba(140,220,255,0.35)',
  text: '#eef7ff', muted: '#9fc3d8', accent: '#ffc857', good: '#5ee08a', bad: '#ff6b5e',
  ring: '#ffd166', ringNext: '#7CFC9A', planeRed: '#d8433a', planeCream: '#f4ead5',
};
export const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
export const BEST_KEY = 'skylark-run.best.v1';
export const UNLOCK_KEY = 'skylark-run.unlocked.v1';
