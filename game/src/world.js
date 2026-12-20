// The archipelago: seeded islands (gaussian peaks over a noise sea floor),
// a home runway on the big south island, a ring course, balloons, a lighthouse,
// villages, trees and clouds. Height is a pure function, so physics, renderer
// and minimap all agree about where the ground is.
import { makeRng, clamp, lerp } from './random.js';
import { RING, DROP } from './config.js';

export class World {
  constructor(seed, mission) {
    this.seed = seed;
    this.mission = mission;
    const rng = makeRng(seed * 7919 + mission.rings * 131);
    // Home island sits south-centre; the runway runs north from it.
    this.islands = [{ x: 0, z: -900, r: 780, h: 46, name: 'Home Isle' }];
    const names = ['Gull Rock', 'Palm Cay', 'Ember Peak', 'Turtle Bay', 'Widow’s Tooth',
      'Saffron Isle', 'Kite Reef', 'Old Lantern', 'Mango Shoal', 'Cinder Cone', 'Bell Atoll'];
    for (let i = 0; i < 11; i++) {
      const ang = (i / 11) * Math.PI * 2 + rng() * 0.5;
      const dist = 850 + rng() * 1500;
      let ix = Math.sin(ang) * dist;
      const iz = Math.cos(ang) * dist - 200;
      // Keep the departure and final-approach corridors clear of peaks.
      if (Math.abs(ix) < 640 && iz < -350) ix = (ix < 0 ? -1 : 1) * (640 + rng() * 320);
      this.islands.push({
        x: ix, z: iz,
        r: 380 + rng() * 620, h: 55 + rng() * 140, name: names[i],
      });
    }
    this.runway = { x: 0, z: -900, heading: 0, length: 560, width: 44, elev: 14 };
    this.lighthouse = { x: -520, z: -420 };
    // Ring course: a tour visiting island shoulders in a wide loop, so the
    // pilot is always turning toward new terrain. Rings face the approach.
    this.rings = [];
    let px = 0, pz = -900;
    for (let i = 0; i < mission.rings; i++) {
      const t = i / mission.rings;
      const ang = -Math.PI / 2 + t * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const dist = 1050 + Math.sin(t * Math.PI * 3 + seed) * 420 + rng() * 260;
      const x = Math.sin(ang) * dist, z = Math.cos(ang) * dist - 150;
      const ground = Math.max(0, this.heightAt(x, z));
      const alt = clamp(ground + lerp(mission.ringAlt[0], mission.ringAlt[1], rng()), 60, 330);
      this.rings.push({
        x, y: alt, z, heading: Math.atan2(x - px, z - pz),
        radius: RING.radius, done: false, pulse: rng() * 6.28,
      });
      px = x; pz = z;
    }
    // Supply-drop zones: a marked clearing by a village on an outer island.
    // The pilot parachutes a parcel onto the orange rings (Space to drop);
    // the sight in the renderer predicts where the chute will drift.
    this.drops = [];
    const dropNames = ['Gull Rock village', 'Palm Cay village', 'Turtle Bay village',
      'Saffron village', 'Kite Reef village', 'Mango Shoal village'];
    for (let i = 0; i < (mission.drops ?? 0); i++) {
      let placed = null;
      for (let tries = 0; tries < 40 && !placed; tries++) {
        const isl = this.islands[1 + Math.floor(rng() * (this.islands.length - 1))];
        const a = rng() * 6.283, d = isl.r * (0.25 + rng() * 0.45);
        const x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d;
        const h = this.heightAt(x, z);
        if (h > 3 && h < 85 && Math.hypot(x, z + 900) > 520 &&
            this.drops.every((o) => Math.hypot(o.x - x, o.z - z) > 650)) {
          placed = { x, y: h, z, radius: DROP.radius, done: false,
                     name: dropNames[i % dropNames.length], score: 0 };
        }
      }
      if (placed) this.drops.push(placed);
    }
    // Balloons drift slowly; villages and trees dress the coasts.
    this.balloons = Array.from({ length: 7 }, () => ({
      x: (rng() - 0.5) * 3600, y: 150 + rng() * 190, z: (rng() - 0.5) * 3600,
      hue: Math.floor(rng() * 360), phase: rng() * 6.28,
    }));
    this.clouds = Array.from({ length: 46 }, () => ({
      x: (rng() - 0.5) * 5600, y: 300 + rng() * 260, z: (rng() - 0.5) * 5600,
      r: 90 + rng() * 190, drift: 2 + rng() * 4,
    }));
    this.trees = [];
    this.houses = [];
    for (const isl of this.islands) {
      const n = Math.floor(isl.r / 9);
      for (let i = 0; i < n; i++) {
        const a = rng() * 6.283, d = Math.sqrt(rng()) * isl.r * 0.92;
        const x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d;
        const h = this.heightAt(x, z);
        if (h > 4 && h < 120 && Math.hypot(x - this.runway.x, z - this.runway.z) > 340) {
          this.trees.push({ x, y: h, z, s: 0.7 + rng() * 0.9, pine: rng() < 0.55 });
        }
      }
      for (let i = 0; i < 9; i++) {
        const a = rng() * 6.283, d = isl.r * (0.35 + rng() * 0.45);
        const x = isl.x + Math.sin(a) * d, z = isl.z + Math.cos(a) * d;
        const h = this.heightAt(x, z);
        if (h > 3 && h < 70 && Math.hypot(x, z + 900) > 420) {
          this.houses.push({ x, y: h, z, rot: rng() * 6.283, hue: Math.floor(rng() * 360) });
        }
      }
    }
    this.birds = Array.from({ length: 14 }, () => ({
      x: (rng() - 0.5) * 2400, y: 90 + rng() * 130, z: (rng() - 0.5) * 2400,
      heading: rng() * 6.283, phase: rng() * 6.283,
    }));
  }

  /** Terrain height in metres (negative under the sea). Pure and cheap. */
  heightAt(x, z) {
    let h = -26 + 7 * Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013);
    for (const isl of this.islands) {
      const dx = x - isl.x, dz = z - isl.z;
      const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
      if (d2 < 4) h += isl.h * Math.exp(-d2 * 1.65);
    }
    // Ridges so peaks look carved, not melted.
    const ridge = Math.abs(Math.sin(x * 0.004 + Math.sin(z * 0.003) * 2.1)) *
                  Math.abs(Math.cos(z * 0.0035 + Math.sin(x * 0.0026) * 1.8));
    if (h > 6) h += (ridge - 0.45) * Math.min(38, h * 0.34);
    // Flatten the home strip into a plateau the runway can sit on.
    const rd = Math.hypot(x - this.runway.x, (z - this.runway.z) * 0.62);
    if (rd < 460) h = lerp(this.runway.elev, h, clamp((rd - 240) / 220, 0, 1));
    return h;
  }

  /** Is (x,z) on the runway surface? Returns distance past threshold or -1. */
  runwayAt(x, z) {
    const dx = x - this.runway.x, dz = z - this.runway.z;
    if (Math.abs(dx) <= this.runway.width / 2 && Math.abs(dz) <= this.runway.length / 2) {
      return dz + this.runway.length / 2;
    }
    return -1;
  }

  update(dt, windX, windZ, time) {
    for (const b of this.balloons) {
      b.x += (windX * 0.55) * dt; b.z += (windZ * 0.55) * dt;
      b.y += Math.sin(time * 0.4 + b.phase) * dt * 2.2;
      if (Math.abs(b.x) > 2800) b.x *= -0.95;
      if (Math.abs(b.z) > 2800) b.z *= -0.95;
    }
    for (const c of this.clouds) {
      c.x += (windX + c.drift) * dt; c.z += windZ * dt;
      if (c.x > 3000) c.x = -3000; if (c.x < -3000) c.x = 3000;
      if (c.z > 3000) c.z = -3000; if (c.z < -3000) c.z = 3000;
    }
    for (const bird of this.birds) {
      bird.heading += Math.sin(time * 0.3 + bird.phase) * dt * 0.35;
      bird.x += Math.sin(bird.heading) * 13 * dt;
      bird.z += Math.cos(bird.heading) * 13 * dt;
      bird.y += Math.sin(time * 1.7 + bird.phase) * dt * 3;
      if (Math.abs(bird.x) > 2600 || Math.abs(bird.z) > 2600) bird.heading += Math.PI;
    }
  }
}
