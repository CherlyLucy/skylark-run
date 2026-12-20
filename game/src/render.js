// Hand-rolled 3D projection renderer on canvas 2D: sky, sun and stars, a
// heightfield archipelago mesh with patchwork fields, slope shading and fog,
// a glinting sea, runway with approach lights and PAPI, glowing delivery
// rings, orange supply-drop zones with a predicted-impact sight, falling
// parcels under parachutes, trees, villages, lighthouse, balloons, shaded
// clouds, birds, rain, particles and the Skylark herself in chase view or
// from a lit six-dial cockpit.
import { clamp, lerp } from './random.js';
import { PALETTE } from './config.js';
import { predictImpact } from './flight.js';

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
}
function shade(hex, f) {
  const [r, g, b] = rgb(hex);
  return `rgb(${clamp(Math.round(r * f), 0, 255)},${clamp(Math.round(g * f), 0, 255)},${clamp(Math.round(b * f), 0, 255)})`;
}
const hash2 = (x, z) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 1280; this.H = 800;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.focal = this.H * 1.05;
  }

  /** Build the camera basis for this frame and return a project() closure. */
  camera(plane, mode, time) {
    let cam, heading, pitch, roll;
    if (mode === 'cockpit') {
      cam = { x: plane.x, y: plane.y + 1.6, z: plane.z };
      heading = plane.heading; pitch = plane.pitch * 0.92; roll = plane.roll * 0.9;
    } else if (mode === 'tower') {
      cam = { x: 190, y: 95, z: -1250 };
      heading = Math.atan2(plane.x - cam.x, plane.z - cam.z);
      pitch = Math.atan2(plane.y - cam.y, Math.hypot(plane.x - cam.x, plane.z - cam.z)) * 0.8;
      roll = 0;
    } else { // chase: behind and above, lagging the bank so she feels flown
      const back = 36, up = 12.5;
      cam = {
        x: plane.x - Math.sin(plane.heading) * back,
        y: plane.y + up - Math.sin(plane.pitch) * 10,
        z: plane.z - Math.cos(plane.heading) * back,
      };
      heading = plane.heading; pitch = plane.pitch * 0.55 - 0.045; roll = plane.roll * 0.55;
    }
    const cp = Math.cos(pitch);
    const F = [Math.sin(heading) * cp, Math.sin(pitch), Math.cos(heading) * cp];
    let R = [F[2], 0, -F[0]];
    const rl = Math.hypot(R[0], R[2]) || 1; R = [R[0] / rl, 0, R[2] / rl];
    let U = [F[1] * R[2] - F[2] * 0, F[2] * R[0] - F[0] * R[2], 0 - F[1] * R[0]];
    // U = F x R, recomputed cleanly:
    U = [F[1] * R[2] - F[2] * R[1], F[2] * R[0] - F[0] * R[2], F[0] * R[1] - F[1] * R[0]];
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const R2 = R.map((v, i) => v * cr + U[i] * sr);
    const U2 = U.map((v, i) => v * cr - R[i] * sr);
    this.cam = cam; this.heading = heading; this.pitch = pitch; this.roll = roll;
    const { W, H, focal } = this;
    this.project = (x, y, z) => {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
      const cz = dx * F[0] + dy * F[1] + dz * F[2];
      if (cz < 2.5) return null;
      const cx = dx * R2[0] + dy * R2[1] + dz * R2[2];
      const cy = dx * U2[0] + dy * U2[1] + dz * U2[2];
      return { x: W / 2 + (cx / cz) * focal, y: H / 2 - (cy / cz) * focal, z: cz, s: focal / cz };
    };
    return cam;
  }

  drawScene(state) {
    const { world, plane, mission, time, cameraMode, particles } = state;
    const ctx = this.ctx, { W, H } = this;
    this.camera(plane, cameraMode, time);
    this.drawSky(mission, plane, time);
    this.drawTerrain(world, mission, plane, time);
    this.drawRunway(world, mission, time);
    this.drawDropZones(world, plane, mission, time);
    this.drawProps(world, mission, plane, time);
    this.drawRings(world, plane, mission, time);
    this.drawParcels(state.parcels ?? [], mission, time);
    if (state.showSight && !plane.onGround && plane.parcels > 0 &&
        world.drops.some((z) => !z.done)) {
      this.drawDropSight(plane, state.wind ?? { x: 0, z: 0 }, world, time);
    }
    this.drawParticles(particles);
    if (cameraMode === 'chase' || cameraMode === 'tower') this.drawPlane(plane, time, cameraMode);
    if (cameraMode === 'cockpit') this.drawCockpit(plane, time);
    if (mission.rain) this.drawRain(time);
    // Soft vignette + speed streaks sell velocity.
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,10,18,0.34)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    if (plane.speed > 74 && !plane.onGround) {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const a = hash2(i, Math.floor(time * 9)) * 6.283;
        const r0 = H * (0.34 + hash2(i, 7) * 0.24);
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.72);
        ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 46), H / 2 + Math.sin(a) * (r0 + 46) * 0.72);
        ctx.stroke();
      }
    }
  }

  drawSky(mission, plane, time) {
    const ctx = this.ctx, { W, H } = this;
    const horizonY = H / 2 + Math.tan(this.pitch) * this.focal;
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(H, horizonY + H * 0.3));
    g.addColorStop(0, mission.sky[0]);
    g.addColorStop(0.55, mission.sky[1]);
    g.addColorStop(0.82, mission.sky[2]);
    g.addColorStop(1, mission.fog);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Stars at night, fading toward the horizon.
    if (mission.sun < 0) {
      for (let i = 0; i < 190; i++) {
        const x = hash2(i, 3) * W, y = hash2(i, 11) * H * 0.62;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(time * 1.4 + i));
        ctx.fillStyle = `rgba(230,240,255,${(0.85 - y / H) * tw})`;
        const s = hash2(i, 23) > 0.92 ? 2.4 : 1.3;
        ctx.fillRect(x, y, s, s);
      }
    }
    // Sun (or moon) placed by mission time, swung by heading so it tracks.
    const sunAz = 1.85, sunEl = mission.sun * 0.85;
    const rel = Math.sin(sunAz - this.heading), up = Math.sin(sunEl - this.pitch);
    const sx = W / 2 + rel * W * 0.85, sy = H / 2 - up * H * 0.95;
    if (sx > -220 && sx < W + 220 && sy > -220 && sy < H + 120) {
      const night = mission.sun < 0;
      const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, night ? 90 : 260);
      glow.addColorStop(0, night ? 'rgba(220,232,255,0.85)' : 'rgba(255,214,150,0.95)');
      glow.addColorStop(0.18, night ? 'rgba(180,200,240,0.28)' : 'rgba(255,170,90,0.5)');
      glow.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 270, sy - 270, 540, 540);
      ctx.fillStyle = night ? '#e8eef7' : '#fff3d6';
      ctx.beginPath(); ctx.arc(sx, sy, night ? 21 : 30, 0, 6.283); ctx.fill();
      if (night) {
        ctx.fillStyle = 'rgba(190,200,218,0.7)';
        ctx.beginPath(); ctx.arc(sx - 7, sy - 4, 4.5, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.arc(sx + 8, sy + 8, 3.4, 0, 6.283); ctx.fill();
      }
    }
    // Distant sea band below the horizon line.
    if (horizonY < H) {
      const sg = ctx.createLinearGradient(0, horizonY, 0, H);
      sg.addColorStop(0, mission.fog);
      sg.addColorStop(0.35, mix(mission.sea, mission.fog, 0.55));
      sg.addColorStop(1, mission.sea);
      ctx.fillStyle = sg;
      ctx.fillRect(0, Math.max(0, horizonY), W, H - Math.max(0, horizonY));
    }
  }

  /** Biome colour as [r,g,b]: patchwork fields on the lowland, forest,
   *  scrub, rock and snow above, shaded by how the slope faces the sun. */
  terrainColour(h, slope, facing, mission, x, z) {
    let base;
    if (h < 4.5) base = '#e8d29e';                         // sand
    else if (h < 40) {
      // Patchwork: each ~150 m field is meadow, wheat, olive or plough.
      const f = hash2(Math.round(x / 150), Math.round(z / 150));
      base = f < 0.42 ? '#55a24c' : f < 0.62 ? '#7fb84f' :
             f < 0.8 ? '#c9b25e' : f < 0.92 ? '#6d9a52' : '#8a6f4d';
    }
    else if (h < 95) base = hash2(Math.round(x / 110), Math.round(z / 110)) > 0.5
      ? '#2f7a44' : '#357f47';                             // forest
    else if (h < 150) base = '#6d7a5e';                    // scrub / rock grass
    else if (h < 205) base = '#7c766d';                    // rock
    else base = '#eef3f6';                                 // snowcap
    const [r, g, b] = rgb(base);
    // Sun-facing slopes glow, shaded slopes cool toward blue.
    const lit = clamp(mission.light * (1.04 + facing * 0.34 - slope * 0.008), 0.3, 1.38);
    const cool = clamp(-facing, 0, 1) * 0.16;
    return [clamp(r * lit * (1 - cool * 0.5), 0, 255),
            clamp(g * lit, 0, 255),
            clamp(b * lit + cool * 46, 0, 255)];
  }

  /** Sea colour: turquoise shallows over sand, deep blue offshore, a foam
   *  lace at the waterline and sun glints that swim with the swell. */
  seaColour(h, mission, x, z, time) {
    const deep = rgb(mission.sea);
    const shallow = [86, 178, 190];
    const t = clamp(-h / 26, 0, 1);
    let r = lerp(shallow[0], deep[0], t);
    let g = lerp(shallow[1], deep[1], t);
    let b = lerp(shallow[2], deep[2], t);
    const glint = hash2(Math.round(x / 90) + Math.floor(time * 0.7),
                        Math.round(z / 90));
    const sparkle = glint > 0.93 ? (glint - 0.93) * 1.7 : 0;
    r += sparkle * 110; g += sparkle * 120; b += sparkle * 100;
    if (h > -2.4) { // foam lace where the swell breaks on the shore
      const foam = 0.4 + hash2(Math.round(x / 60), Math.round(z / 60)) * 0.4;
      r = lerp(r, 244, foam * 0.6); g = lerp(g, 248, foam * 0.6);
      b = lerp(b, 246, foam * 0.6);
    }
    const lit = mission.light;
    return [clamp(r * lit, 0, 255), clamp(g * lit, 0, 255), clamp(b * lit, 0, 255)];
  }

  drawTerrain(world, mission, plane, time = 0) {
    const ctx = this.ctx;
    const rows = [];
    const COLS = 57;
    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    const rightX = Math.cos(this.heading), rightZ = -Math.sin(this.heading);
    let d = 26;
    for (let r = 0; r < 34; r++) {
      const row = [];
      const halfWidth = d * 1.65 + 60;
      for (let c = 0; c < COLS; c++) {
        const lat = (c / (COLS - 1) - 0.5) * 2 * halfWidth;
        const x = plane.x + fwdX * d + rightX * lat;
        const z = plane.z + fwdZ * d + rightZ * lat;
        const h = world.heightAt(x, z);
        row.push({ x, z, h, p: this.project(x, Math.max(h, 0), z) });
      }
      rows.push({ d, row });
      d *= 1.175;
    }
    // Painter: far rows first. Fog is blended into the colour itself, so
    // distant islands melt into the horizon haze instead of ending in a wall.
    const fog = rgb(mission.fog);
    const sunX = Math.sin(1.85), sunZ = Math.cos(1.85);
    for (let r = rows.length - 2; r >= 0; r--) {
      const near = rows[r], far = rows[r + 1];
      const fogT = clamp(Math.pow(near.d / 4300, 1.3), 0, 0.92);
      for (let c = 0; c < COLS - 1; c++) {
        const a = near.row[c], b = near.row[c + 1], e = far.row[c + 1], f = far.row[c];
        if (!a.p || !b.p || !e.p || !f.p) continue;
        const hAvg = (a.h + b.h + e.h + f.h) / 4;
        const slope = Math.abs(f.h - a.h) + Math.abs(b.h - a.h) * 0.5;
        // Which way the slope faces, against the sun azimuth.
        const cellW = Math.max(24, Math.hypot(b.x - a.x, b.z - a.z));
        const gradX = ((b.h + e.h) - (a.h + f.h)) / (2 * cellW);
        const gradZ = ((f.h + e.h) - (a.h + b.h)) / (2 * cellW);
        const facing = clamp(-(gradX * sunX + gradZ * sunZ) * 1.6, -1, 1);
        const col = hAvg < 1.2
          ? this.seaColour(hAvg, mission, a.x, a.z, time)
          : this.terrainColour(hAvg, slope, facing, mission, a.x, a.z);
        const vary = hAvg < 1.2 ? 1
          : 0.97 + hash2(Math.round(a.x / 130), Math.round(a.z / 130)) * 0.06;
        ctx.fillStyle = `rgb(${Math.round(lerp(col[0] * vary, fog[0], fogT))},` +
          `${Math.round(lerp(col[1] * vary, fog[1], fogT))},` +
          `${Math.round(lerp(col[2] * vary, fog[2], fogT))})`;
        ctx.beginPath();
        ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
        ctx.lineTo(e.p.x, e.p.y); ctx.lineTo(f.p.x, f.p.y);
        ctx.closePath(); ctx.fill();
      }
    }
  }

  poly(points, fill) {
    const ctx = this.ctx;
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.closePath(); ctx.fill();
  }

  drawRunway(world, mission, time) {
    const ctx = this.ctx;
    const rw = world.runway, y = rw.elev + 0.35;
    const hw = rw.width / 2, hl = rw.length / 2;
    const corners = [
      this.project(rw.x - hw, y, rw.z - hl), this.project(rw.x + hw, y, rw.z - hl),
      this.project(rw.x + hw, y, rw.z + hl), this.project(rw.x - hw, y, rw.z + hl),
    ];
    if (corners.some((p) => !p)) return;
    // Apron + asphalt + threshold piano keys + centreline.
    const apron = [
      this.project(rw.x - hw - 26, y - 0.2, rw.z - hl - 30), this.project(rw.x + hw + 26, y - 0.2, rw.z - hl - 30),
      this.project(rw.x + hw + 26, y - 0.2, rw.z + hl + 30), this.project(rw.x - hw - 26, y - 0.2, rw.z + hl + 30),
    ];
    if (apron.every(Boolean)) this.poly(apron, shade('#8a8f7a', mission.light));
    this.poly(corners, shade('#3a4048', mission.light + 0.12));
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1, corners[0].s * 0.7);
    ctx.beginPath();
    corners.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const z0 = rw.z - hl + 26 + i * (rw.length - 52) / 10;
      const a = this.project(rw.x, y + 0.1, z0), b = this.project(rw.x, y + 0.1, z0 + 22);
      if (a && b) {
        ctx.strokeStyle = '#f5f7f8'; ctx.lineWidth = Math.max(1.4, a.s * 1.5);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    for (const end of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const z = rw.z + end * (hl - 16);
        const a = this.project(rw.x + i * 7.5, y + 0.1, z - end * 9);
        const b = this.project(rw.x + i * 7.5, y + 0.1, z + end * 9);
        if (a && b) {
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.6, a.s * 2.6);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
    // Edge lights + PAPI: brighter as the light fails.
    const glow = mission.sun < 0.25 ? 1 : 0.45;
    for (let i = 0; i <= 12; i++) {
      const z = rw.z - hl + (i / 12) * rw.length;
      for (const side of [-1, 1]) {
        const p = this.project(rw.x + side * (hw + 3), y + 1, z);
        if (!p) continue;
        const r = clamp(p.s * 1.1, 1.2, 5);
        ctx.fillStyle = `rgba(255,220,140,${glow})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill();
      }
    }
    // Approach light row south of the threshold + green threshold bar,
    // so the strip reads from miles out on final, day or night.
    for (let i = 1; i <= 7; i++) {
      const z = rw.z - hl - i * 62;
      const p = this.project(rw.x, Math.max(2, y - i * 1.5), z);
      if (!p) continue;
      const r = clamp(p.s * 1.5, 1.4, 6);
      const strobe = (time * 1.6 + i * 0.14) % 1 < 0.16;
      ctx.fillStyle = strobe ? 'rgba(255,255,255,0.95)' : `rgba(255,240,200,${glow * 0.75})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, strobe ? r * 1.7 : r, 0, 6.283); ctx.fill();
      if (i % 2 === 0) { // crossbar
        for (const side of [-1, 1]) {
          const q = this.project(rw.x + side * 13, Math.max(2, y - i * 1.5), z);
          if (q) {
            ctx.fillStyle = `rgba(255,240,200,${glow * 0.7})`;
            ctx.beginPath(); ctx.arc(q.x, q.y, r * 0.8, 0, 6.283); ctx.fill();
          }
        }
      }
    }
    for (let i = -3; i <= 3; i++) {
      const p = this.project(rw.x + i * 6.4, y + 1.1, rw.z - hl);
      if (!p) continue;
      ctx.fillStyle = '#3eff7a';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 1.2, 1.3, 5), 0, 6.283); ctx.fill();
    }
    // PAPI: four boxes left of the touchdown zone, white above the glide,
    // red below it — two and two means you are on the slope.
    const papiY = rw.elev + 2.2;
    for (let i = 0; i < 4; i++) {
      const p = this.project(rw.x - hw - 9 - i * 5.5, papiY, rw.z - hl + 150);
      if (!p) continue;
      const glide = (this.cam.y - papiY) /
        Math.max(40, Math.hypot(this.cam.x - rw.x, this.cam.z - (rw.z - hl + 150)));
      const white = glide > 0.055 + i * 0.016;
      ctx.fillStyle = white ? '#ffffff' : '#ff3b30';
      const r = clamp(p.s * 2.2, 1.8, 7);
      ctx.fillRect(p.x - r, p.y - r * 0.7, r * 2, r * 1.4);
    }
    // Touchdown-zone bars and the runway number at the threshold.
    for (const dz of [86, 126]) {
      for (const side of [-1, 1]) {
        const a = this.project(rw.x + side * 9, y + 0.12, rw.z - hl + dz);
        const b = this.project(rw.x + side * 9, y + 0.12, rw.z - hl + dz + 26);
        if (a && b) {
          ctx.strokeStyle = 'rgba(255,255,255,0.92)';
          ctx.lineWidth = Math.max(1.6, a.s * 3.2);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
    const num = this.project(rw.x, y + 0.15, rw.z - hl + 52);
    if (num && num.z < 1500) {
      ctx.font = `900 ${clamp(num.s * 26, 8, 64)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText('36', num.x, num.y);
    }
    // Hangar + windsock beside the strip.
    const hangar = this.project(rw.x + 86, rw.elev, rw.z - 120);
    if (hangar && hangar.z < 2200) {
      const s = hangar.s;
      ctx.fillStyle = shade('#7a4a3a', mission.light);
      ctx.fillRect(hangar.x - 26 * s, hangar.y - 15 * s, 52 * s, 15 * s);
      ctx.fillStyle = shade('#5d6d7a', mission.light);
      ctx.beginPath();
      ctx.moveTo(hangar.x - 29 * s, hangar.y - 15 * s);
      ctx.lineTo(hangar.x, hangar.y - 27 * s);
      ctx.lineTo(hangar.x + 29 * s, hangar.y - 15 * s);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(20,26,32,0.85)';
      ctx.fillRect(hangar.x - 17 * s, hangar.y - 13 * s, 34 * s, 13 * s);
    }
    const sock = this.project(rw.x - 58, rw.elev, rw.z + 60);
    if (sock && sock.z < 1600) {
      const s = sock.s, flap = Math.sin(time * 3.2) * 0.16;
      ctx.strokeStyle = '#dfe6ea'; ctx.lineWidth = Math.max(1.4, s * 0.8);
      ctx.beginPath(); ctx.moveTo(sock.x, sock.y); ctx.lineTo(sock.x, sock.y - 17 * s); ctx.stroke();
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath();
      ctx.moveTo(sock.x, sock.y - 17 * s);
      ctx.lineTo(sock.x + 15 * s, sock.y - (15.4 + flap * 4) * s);
      ctx.lineTo(sock.x, sock.y - 13.8 * s);
      ctx.closePath(); ctx.fill();
    }
  }

  drawProps(world, mission, plane, time) {
    const ctx = this.ctx;
    const items = [];
    for (const t of world.trees) {
      const d = Math.hypot(t.x - plane.x, t.z - plane.z);
      if (d < 1500) items.push({ kind: 'tree', o: t, d });
    }
    for (const h of world.houses) {
      const d = Math.hypot(h.x - plane.x, h.z - plane.z);
      if (d < 2000) items.push({ kind: 'house', o: h, d });
    }
    for (const b of world.balloons) items.push({ kind: 'balloon', o: b, d: Math.hypot(b.x - plane.x, b.z - plane.z) });
    items.sort((a, b) => b.d - a.d);
    for (const { kind, o } of items) {
      if (kind === 'tree') {
        const p = this.project(o.x, o.y, o.z);
        if (!p || p.x < -60 || p.x > this.W + 60) continue;
        const s = p.s * o.s;
        ctx.fillStyle = shade('#5a4030', mission.light);
        ctx.fillRect(p.x - 0.7 * s, p.y - 4 * s, 1.4 * s, 4 * s);
        if (o.pine) {
          ctx.fillStyle = shade('#1e5c38', mission.light);
          for (let i = 0; i < 3; i++) {
            const w = (7.5 - i * 1.9) * s, top = p.y - (9 + i * 5.2) * s;
            ctx.beginPath();
            ctx.moveTo(p.x - w / 2, top + 7 * s); ctx.lineTo(p.x, top); ctx.lineTo(p.x + w / 2, top + 7 * s);
            ctx.closePath(); ctx.fill();
          }
        } else {
          ctx.fillStyle = shade('#3d8a46', mission.light);
          ctx.beginPath(); ctx.arc(p.x, p.y - 8.5 * s, 5.6 * s, 0, 6.283); ctx.fill();
          ctx.fillStyle = shade('#55a85a', mission.light);
          ctx.beginPath(); ctx.arc(p.x - 2.4 * s, p.y - 11 * s, 3.8 * s, 0, 6.283); ctx.fill();
        }
      } else if (kind === 'house') {
        const p = this.project(o.x, o.y, o.z);
        if (!p || p.x < -80 || p.x > this.W + 80) continue;
        const s = p.s;
        ctx.fillStyle = `hsl(${o.hue} 42% ${mission.sun < 0 ? 26 : 62}%)`;
        ctx.fillRect(p.x - 7 * s, p.y - 7 * s, 14 * s, 7 * s);
        ctx.fillStyle = shade('#8a4a38', mission.light);
        ctx.beginPath();
        ctx.moveTo(p.x - 8.6 * s, p.y - 7 * s); ctx.lineTo(p.x, p.y - 12.5 * s); ctx.lineTo(p.x + 8.6 * s, p.y - 7 * s);
        ctx.closePath(); ctx.fill();
        if (mission.sun < 0.2) {
          ctx.fillStyle = 'rgba(255,214,130,0.95)';
          ctx.fillRect(p.x - 3.6 * s, p.y - 5 * s, 2.4 * s, 2.6 * s);
          ctx.fillRect(p.x + 1.6 * s, p.y - 5 * s, 2.4 * s, 2.6 * s);
        }
      } else {
        const p = this.project(o.x, o.y, o.z);
        if (!p || p.z > 3200) continue;
        const s = p.s;
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = `hsl(${(o.hue + i * 38) % 360} 72% ${mission.sun < 0 ? 34 : 56}%)`;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, Math.max(1.5, (15 - Math.abs(i - 2.5) * 2.4) * s), 17 * s,
            0, Math.PI * (i / 6 - 0.5), Math.PI * ((i + 1) / 6 - 0.5));
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(60,44,30,0.8)'; ctx.lineWidth = Math.max(1, s);
        ctx.beginPath();
        ctx.moveTo(p.x - 5 * s, p.y + 13 * s); ctx.lineTo(p.x - 3.4 * s, p.y + 21 * s);
        ctx.moveTo(p.x + 5 * s, p.y + 13 * s); ctx.lineTo(p.x + 3.4 * s, p.y + 21 * s);
        ctx.stroke();
        ctx.fillStyle = '#7a5636';
        ctx.fillRect(p.x - 4 * s, p.y + 21 * s, 8 * s, 6 * s);
      }
    }
    // Lighthouse with a sweeping beam when the light is low.
    const lh = world.lighthouse;
    const lp = this.project(lh.x, 0, lh.z);
    if (lp && lp.z < 3400) {
      const s = lp.s, baseY = lp.y;
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i % 2 ? shade('#d8433a', mission.light) : shade('#f2ede0', mission.light);
        const w0 = (9 - i * 0.9) * s, w1 = (9 - (i + 1) * 0.9) * s;
        ctx.beginPath();
        ctx.moveTo(lp.x - w0, baseY - i * 11 * s); ctx.lineTo(lp.x + w0, baseY - i * 11 * s);
        ctx.lineTo(lp.x + w1, baseY - (i + 1) * 11 * s); ctx.lineTo(lp.x - w1, baseY - (i + 1) * 11 * s);
        ctx.closePath(); ctx.fill();
      }
      const lampY = baseY - 58 * s;
      ctx.fillStyle = '#2c3540'; ctx.fillRect(lp.x - 5.4 * s, lampY - 6 * s, 10.8 * s, 7 * s);
      const beamOn = mission.sun < 0.35;
      ctx.fillStyle = beamOn ? '#ffe9a8' : '#cfd8de';
      ctx.beginPath(); ctx.arc(lp.x, lampY - 2.4 * s, Math.max(1.6, 3.4 * s), 0, 6.283); ctx.fill();
      if (beamOn) {
        const a = time * 0.55;
        for (const dir of [0, Math.PI]) {
          const bx = lp.x + Math.cos(a + dir) * 340 * s * 3.2;
          const by = lampY - 2.4 * s + Math.sin(a + dir) * 26 * s;
          const grad = ctx.createLinearGradient(lp.x, lampY, bx, by);
          grad.addColorStop(0, 'rgba(255,233,168,0.4)');
          grad.addColorStop(1, 'rgba(255,233,168,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(lp.x, lampY - 2.4 * s);
          ctx.lineTo(bx, by - 15 * s); ctx.lineTo(bx, by + 15 * s);
          ctx.closePath(); ctx.fill();
        }
      }
    }
    // Clouds: soft stacked ellipses, above the terrain, below the HUD.
    const clouds = world.clouds
      .map((c) => ({ c, p: this.project(c.x, c.y, c.z) }))
      .filter(({ p }) => p && p.z < 5200)
      .sort((a, b) => b.p.z - a.p.z);
    for (const { c, p } of clouds) {
      const s = p.s, dark = mission.rain ? 0.52 : mission.sun < 0 ? 0.3 : 1;
      // Sunset underlight: low sun paints the bellies rose-gold.
      const dusk = mission.sun >= 0 && mission.sun < 0.35 ? 1 - mission.sun / 0.35 : 0;
      const puff = (i, lift, alpha, tint) => {
        const ox = (hash2(c.x, i) - 0.5) * c.r * 1.05 * s;
        const oy = (hash2(c.z, i) - 0.5) * c.r * 0.27 * s - lift * c.r * s;
        ctx.fillStyle = `rgba(${Math.round(tint[0] * dark)},${Math.round(tint[1] * dark)},` +
          `${Math.round(tint[2] * dark)},${alpha})`;
        ctx.beginPath();
        ctx.ellipse(p.x + ox, p.y + oy, c.r * (0.23 + hash2(i, c.x) * 0.19) * s,
          c.r * 0.115 * s, 0, 0, 6.283);
        ctx.fill();
      };
      // Shaded flat base first, then lit domes stacked above it.
      const baseAlpha = mission.rain ? 0.8 : mission.sun < 0 ? 0.34 : 0.42;
      for (let i = 0; i < 7; i++) {
        puff(i, -0.04, baseAlpha,
          [lerp(168, 232, dusk), lerp(182, 168, dusk), lerp(198, 158, dusk)]);
      }
      for (let i = 0; i < 7; i++) {
        puff(i, 0.08, mission.rain ? 0.75 : mission.sun < 0 ? 0.3 : 0.46,
          [lerp(248, 255, dusk), lerp(251, 214, dusk), lerp(254, 196, dusk)]);
      }
      for (let i = 0; i < 4; i++) puff(i + 3, 0.19, 0.4, [255, 255, 255]);
    }
    // Birds: little flapping chevrons.
    ctx.strokeStyle = mission.sun < 0 ? 'rgba(200,215,235,0.7)' : 'rgba(30,44,58,0.75)';
    ctx.lineWidth = 2;
    for (const bird of world.birds) {
      const p = this.project(bird.x, bird.y, bird.z);
      if (!p || p.z > 900) continue;
      const flap = Math.sin(time * 9 + bird.phase) * 4.5 * p.s;
      const w = 6.5 * p.s;
      ctx.beginPath();
      ctx.moveTo(p.x - w, p.y + flap); ctx.lineTo(p.x, p.y); ctx.lineTo(p.x + w, p.y + flap);
      ctx.stroke();
    }
  }

  /** Orange target rings on the village clearings, with a smoke flare and
   *  a beacon pillar so a drop zone reads from cruising altitude. */
  drawDropZones(world, plane, mission, time) {
    const ctx = this.ctx;
    for (const zone of world.drops ?? []) {
      const centre = this.project(zone.x, zone.y + 1, zone.z);
      if (!centre || centre.z > 4200) continue;
      const groundRing = (radius, style, width) => {
        ctx.strokeStyle = style; ctx.lineWidth = width;
        ctx.beginPath();
        for (let k = 0; k <= 36; k++) {
          const a = (k / 36) * Math.PI * 2;
          const p = this.project(zone.x + Math.sin(a) * radius, zone.y + 1.2,
                                 zone.z + Math.cos(a) * radius);
          if (!p) continue;
          if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      };
      if (!zone.done) {
        const top = this.project(zone.x, zone.y + 210, zone.z);
        if (top) {
          const grad = ctx.createLinearGradient(0, top.y, 0, centre.y);
          grad.addColorStop(0, 'rgba(255,150,60,0)');
          grad.addColorStop(1, 'rgba(255,150,60,0.30)');
          ctx.fillStyle = grad;
          const w = Math.max(3, centre.s * 8);
          ctx.fillRect(centre.x - w / 2, top.y, w, centre.y - top.y);
        }
        // Orange smoke flare drifting off the clearing.
        for (let i = 0; i < 6; i++) {
          const rise = ((time * 0.22 + i / 6) % 1);
          const p = this.project(zone.x + rise * 26, zone.y + 4 + rise * 46, zone.z);
          if (!p) continue;
          ctx.fillStyle = `rgba(255,${Math.round(140 - rise * 40)},60,${0.5 * (1 - rise)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, clamp(p.s * (3 + rise * 9), 2, 26), 0, 6.283);
          ctx.fill();
        }
      }
      const base = clamp(centre.s * 3, 1.6, 12);
      groundRing(zone.radius, zone.done ? 'rgba(94,224,138,0.75)' : 'rgba(255,150,60,0.95)', base);
      groundRing(zone.radius * 0.55, zone.done ? 'rgba(94,224,138,0.6)' : 'rgba(255,190,90,0.9)', base * 0.8);
      groundRing(18, zone.done ? '#5ee08a' : '#ffcf7a', base * 0.9);
      if (centre.z < 1900) {
        ctx.font = `800 ${clamp(centre.s * 12, 11, 26)}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const label = zone.done ? '✓ delivered' : `📦 ${zone.name}`;
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(8,20,32,0.82)';
        ctx.beginPath();
        ctx.roundRect(centre.x - tw / 2, centre.y - clamp(centre.s * 34, 26, 74) - 14, tw, 28, 9);
        ctx.fill();
        ctx.fillStyle = zone.done ? PALETTE.good : '#ffb35c';
        ctx.fillText(label, centre.x, centre.y - clamp(centre.s * 34, 26, 74));
      }
      void plane; void mission;
    }
  }

  /** Parcels under striped parachutes, swaying as they sink to a village. */
  drawParcels(parcels, mission, time) {
    const ctx = this.ctx;
    for (const parcel of parcels) {
      const p = this.project(parcel.x, parcel.y, parcel.z);
      if (!p || p.z > 3200) continue;
      const s = clamp(p.s, 0.14, 3.4);
      const sway = parcel.landed ? 0 : Math.sin(time * 1.7 + parcel.x * 0.05) * 4 * s;
      if (!parcel.landed) {
        // Canopy: alternating red and cream gores.
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = i % 2 ? '#f4ead5' : '#d8433a';
          ctx.beginPath();
          ctx.moveTo(p.x + sway, p.y - 17 * s);
          ctx.ellipse(p.x + sway, p.y - 17 * s, 15 * s, 8.5 * s, 0,
            Math.PI + (i / 6) * Math.PI, Math.PI + ((i + 1) / 6) * Math.PI);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(40,32,24,0.85)'; ctx.lineWidth = Math.max(1, s);
        for (const side of [-1, 0, 1]) {
          ctx.beginPath();
          ctx.moveTo(p.x + sway + side * 13 * s, p.y - 16 * s);
          ctx.lineTo(p.x, p.y - 3 * s);
          ctx.stroke();
        }
      }
      // The crate itself, stencilled and strapped.
      ctx.fillStyle = shade('#b5854d', mission.light);
      ctx.fillRect(p.x - 5.5 * s, p.y - 4 * s, 11 * s, 9 * s);
      ctx.strokeStyle = 'rgba(70,46,22,0.9)'; ctx.lineWidth = Math.max(1, s * 1.1);
      ctx.strokeRect(p.x - 5.5 * s, p.y - 4 * s, 11 * s, 9 * s);
      ctx.beginPath();
      ctx.moveTo(p.x - 5.5 * s, p.y + 0.5 * s); ctx.lineTo(p.x + 5.5 * s, p.y + 0.5 * s);
      ctx.stroke();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(p.x, p.y + 0.5 * s, 1.8 * s, 0, 6.283); ctx.fill();
    }
  }

  /** The drop sight: an orange X where a parcel released now would land,
   *  ringed green when that spot is inside a village target. */
  drawDropSight(plane, wind, world, time) {
    const ctx = this.ctx;
    const hit = predictImpact(plane, wind, world);
    const raw = this.project(hit.x, hit.y + 1.4, hit.z);
    if (!raw) return;
    // The sight often sits under the nose: clamp it to the screen edge so
    // the pilot can still steer it onto the village rings.
    const p = { ...raw,
      x: clamp(raw.x, 440, this.W - 440),
      y: clamp(raw.y, 200, this.H - 150) };
    const clamped = p.x !== raw.x || p.y !== raw.y;
    const onTarget = world.drops.some((z) => !z.done &&
      Math.hypot(hit.x - z.x, hit.z - z.z) <= z.radius);
    const pulse = 1 + Math.sin(time * 5) * 0.12;
    const r = clamp(p.s * 17, 12, 44) * pulse;
    ctx.strokeStyle = onTarget ? '#5ee08a' : '#ffb35c';
    ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - r * 0.62, p.y - r * 0.62); ctx.lineTo(p.x + r * 0.62, p.y + r * 0.62);
    ctx.moveTo(p.x + r * 0.62, p.y - r * 0.62); ctx.lineTo(p.x - r * 0.62, p.y + r * 0.62);
    ctx.stroke();
    ctx.font = `800 ${clamp(r * 0.62, 11, 22)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = onTarget ? '#5ee08a' : '#ffb35c';
    ctx.fillText(onTarget ? 'DROP!' : clamped ? '▼ sight' : 'sight', p.x, p.y - r - 13);
  }

  drawRings(world, plane, mission, time) {
    const ctx = this.ctx;
    const order = world.rings.map((ring, i) => ({ ring, i }))
      .sort((a, b) => Math.hypot(b.ring.x - plane.x, b.ring.z - plane.z) -
                      Math.hypot(a.ring.x - plane.x, a.ring.z - plane.z));
    for (const { ring, i } of order) {
      const isNext = i === plane.ringIndex;
      const rightX = Math.cos(ring.heading), rightZ = -Math.sin(ring.heading);
      const pts = [];
      for (let k = 0; k <= 42; k++) {
        const a = (k / 42) * Math.PI * 2;
        const p = this.project(
          ring.x + rightX * Math.cos(a) * ring.radius,
          ring.y + Math.sin(a) * ring.radius,
          ring.z + rightZ * Math.cos(a) * ring.radius);
        if (p) pts.push(p);
      }
      if (pts.length < 8) continue;
      const centre = this.project(ring.x, ring.y, ring.z);
      if (!centre) continue;
      // Beacon pillar on the next ring so it reads across the strait.
      if (isNext) {
        const top = this.project(ring.x, ring.y + 190, ring.z);
        const bot = this.project(ring.x, Math.max(0, world.heightAt(ring.x, ring.z)), ring.z);
        if (top && bot) {
          const grad = ctx.createLinearGradient(0, top.y, 0, bot.y);
          grad.addColorStop(0, 'rgba(124,252,154,0)');
          grad.addColorStop(0.5, 'rgba(124,252,154,0.20)');
          grad.addColorStop(1, 'rgba(124,252,154,0.05)');
          ctx.fillStyle = grad;
          const w = Math.max(3, centre.s * 7);
          ctx.fillRect(centre.x - w / 2, top.y, w, bot.y - top.y);
        }
      }
      const pulse = 1 + Math.sin(time * 3.4 + ring.pulse) * 0.045;
      ctx.save();
      ctx.translate(centre.x, centre.y); ctx.scale(pulse, pulse); ctx.translate(-centre.x, -centre.y);
      if (isNext) {
        ctx.fillStyle = 'rgba(124,252,154,0.13)';
        ctx.beginPath();
        pts.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.closePath(); ctx.fill();
      }
      const stroke = (width, style) => {
        ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.closePath(); ctx.stroke();
      };
      const base = clamp(centre.s * 3.4, 2.2, 30);
      if (ring.done) {
        stroke(base * 0.8, 'rgba(94,224,138,0.5)');
      } else if (isNext) {
        stroke(base * 2.5, 'rgba(124,252,154,0.28)');
        stroke(base, PALETTE.ringNext);
        stroke(base * 0.42, '#eaffef');
      } else {
        stroke(base * 1.9, 'rgba(255,209,102,0.22)');
        stroke(base * 0.82, PALETTE.ring);
      }
      // Ring number tab at the top of the hoop (done rings stay quiet).
      if (ring.done) { ctx.restore(); continue; }
      const tab = pts.reduce((best, p) => p.y < best.y ? p : best, pts[0]);
      const label = String(i + 1);
      ctx.font = `800 ${clamp(centre.s * 13, 12, 34)}px ${'system-ui, sans-serif'}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(8,20,32,0.82)';
      const tw = ctx.measureText(label).width + 14;
      ctx.beginPath(); ctx.roundRect(tab.x - tw / 2, tab.y - 15, tw, 30, 9); ctx.fill();
      ctx.fillStyle = isNext ? PALETTE.ringNext : PALETTE.ring;
      ctx.fillText(label, tab.x, tab.y + 1);
      ctx.restore();
    }
  }

  drawParticles(particles) {
    const ctx = this.ctx;
    for (const pt of particles) {
      const p = this.project(pt.x, pt.y, pt.z);
      if (!p) continue;
      const r = Math.max(1, pt.size * p.s * (1 + pt.age * 1.6));
      ctx.globalAlpha = clamp(1 - pt.age / pt.life, 0, 1) * (pt.alpha ?? 0.7);
      ctx.fillStyle = pt.colour;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** The Skylark from behind: cream fuselage, red wings, spinning prop. */
  drawPlane(plane, time, mode) {
    const ctx = this.ctx;
    const p = this.project(plane.x, plane.y, plane.z);
    if (!p) return;
    const s = mode === 'tower' ? p.s * 2.6 : 1.62;
    ctx.save();
    ctx.translate(p.x, p.y + (mode === 'chase' ? 26 : 0));
    ctx.rotate(-plane.roll * 0.62);
    ctx.scale(s, s);
    const bob = Math.sin(time * 7) * (plane.onGround ? plane.speed * 0.012 : 0.7);
    ctx.translate(0, bob);
    // Shadow blob when low.
    if (plane.groundClearance < 60 && mode === 'chase') {
      ctx.fillStyle = 'rgba(6,18,26,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 66 + plane.groundClearance * 0.5, 120, 15, 0, 0, 6.283);
      ctx.fill();
    }
    const wing = (side) => {
      const flex = Math.sin(time * 5.2) * 2.2 + Math.abs(plane.roll) * 7;
      ctx.beginPath();
      ctx.moveTo(side * 16, -6);
      ctx.lineTo(side * 148, -20 - flex);
      ctx.quadraticCurveTo(side * 158, -18 - flex, side * 156, -9 - flex);
      ctx.lineTo(side * 22, 12);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -24, 0, 14);
      g.addColorStop(0, '#e8564a'); g.addColorStop(1, '#b02e26');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(90,16,12,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
      // Cream tip + registration stripe + aileron line.
      ctx.fillStyle = PALETTE.planeCream;
      ctx.beginPath();
      ctx.moveTo(side * 122, -17.5 - flex); ctx.lineTo(side * 148, -20 - flex);
      ctx.lineTo(side * 156, -9 - flex); ctx.lineTo(side * 124, -4.5 - flex * 0.7);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,16,12,0.4)';
      ctx.beginPath();
      ctx.moveTo(side * 44, 4); ctx.lineTo(side * 140, -8 - flex);
      ctx.stroke();
      // Nav light.
      const blink = (time % 1.1) < 0.12;
      ctx.fillStyle = side < 0 ? '#ff4b3e' : '#3eff7a';
      ctx.globalAlpha = blink ? 1 : 0.55;
      ctx.beginPath(); ctx.arc(side * 154, -13 - flex, blink ? 5 : 3.4, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
    };
    wing(-1); wing(1);
    // Wing struts and a stencilled registration on each wing.
    ctx.strokeStyle = 'rgba(70,40,30,0.8)'; ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 18, 16); ctx.lineTo(side * 74, -10);
      ctx.moveTo(side * 18, 20); ctx.lineTo(side * 104, -12);
      ctx.stroke();
      ctx.save();
      ctx.translate(side * 82, -9); ctx.rotate(side * -0.045);
      ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,243,214,0.92)';
      ctx.fillText('SKY-1', 0, 0);
      ctx.restore();
    }
    // Tailplane + fin.
    ctx.fillStyle = '#c23a30';
    ctx.beginPath();
    ctx.moveTo(-52, 40); ctx.lineTo(-14, 33); ctx.lineTo(14, 33); ctx.lineTo(52, 40);
    ctx.lineTo(48, 48); ctx.lineTo(-48, 48); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-4, 44); ctx.lineTo(0, 6); ctx.quadraticCurveTo(14, 12, 13, 44);
    ctx.closePath();
    ctx.fillStyle = '#d8433a'; ctx.fill();
    ctx.fillStyle = PALETTE.planeCream;
    ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('S', 4, 34);
    // Fuselage: tapered body seen from behind-above, cream with red cheatline.
    const body = ctx.createLinearGradient(-24, 0, 24, 0);
    body.addColorStop(0, '#c9b896'); body.addColorStop(0.5, '#f7efdb'); body.addColorStop(1, '#c9b896');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.quadraticCurveTo(23, -46, 24, -8);
    ctx.quadraticCurveTo(23, 30, 10, 50);
    ctx.quadraticCurveTo(0, 56, -10, 50);
    ctx.quadraticCurveTo(-23, 30, -24, -8);
    ctx.quadraticCurveTo(-23, -46, 0, -64);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,80,50,0.45)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#d8433a';
    ctx.beginPath();
    ctx.moveTo(-24, 8); ctx.quadraticCurveTo(0, 16, 24, 8);
    ctx.lineTo(23, 20); ctx.quadraticCurveTo(0, 28, -23, 20);
    ctx.closePath(); ctx.fill();
    // Canopy glass with a sky reflection streak.
    const glass = ctx.createLinearGradient(-14, -46, 14, -14);
    glass.addColorStop(0, '#bfe6f7'); glass.addColorStop(0.45, '#3d7ea6'); glass.addColorStop(1, '#173d57');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(0, -50);
    ctx.quadraticCurveTo(15, -38, 14, -16);
    ctx.quadraticCurveTo(0, -8, -14, -16);
    ctx.quadraticCurveTo(-15, -38, 0, -50);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-8, -42); ctx.quadraticCurveTo(-3, -30, -6, -18); ctx.stroke();
    ctx.fillStyle = 'rgba(20,34,46,0.9)';
    ctx.beginPath(); ctx.arc(0, -27, 6.4, 0, 6.283); ctx.fill(); // pilot helmet
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(0, -29.5, 6.4, Math.PI, 0); ctx.fill();
    // Engine cowling + prop blur disc + spinner.
    ctx.fillStyle = '#a52c24';
    ctx.beginPath(); ctx.ellipse(0, -60, 17, 12, 0, 0, 6.283); ctx.fill();
    if (plane.throttle > 0.03 || plane.speed > 8) {
      ctx.fillStyle = 'rgba(230,238,244,0.20)';
      ctx.beginPath(); ctx.ellipse(0, -66, 56, 13, 0, 0, 6.283); ctx.fill();
      ctx.strokeStyle = 'rgba(240,246,250,0.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, -66, 56, 13, 0, 0, 6.283); ctx.stroke();
      const a = plane.propAngle;
      ctx.strokeStyle = 'rgba(52,40,34,0.75)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -52, -66 + Math.sin(a) * -11);
      ctx.lineTo(Math.cos(a) * 52, -66 + Math.sin(a) * 11);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#4a382c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-38, -58); ctx.lineTo(38, -74); ctx.stroke();
    }
    ctx.fillStyle = '#f4ead5';
    ctx.beginPath(); ctx.arc(0, -66, 6.5, 0, 6.283); ctx.fill();
    // Gear legs and wheels.
    if (plane.gearDown) {
      ctx.strokeStyle = '#3c4650'; ctx.lineWidth = 4.4;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(side * 15, 18); ctx.lineTo(side * 27, 46); ctx.stroke();
        ctx.fillStyle = '#1d232a';
        ctx.beginPath(); ctx.ellipse(side * 28, 52, 7, 10, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#9fb2bf';
        ctx.beginPath(); ctx.arc(side * 28, 52, 3, 0, 6.283); ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(0, 46); ctx.lineTo(0, 58); ctx.stroke();
      ctx.fillStyle = '#1d232a';
      ctx.beginPath(); ctx.ellipse(0, 62, 4.6, 6.6, 0, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }

  drawCockpit(plane, time) {
    const ctx = this.ctx, { W, H } = this;
    // Nose + prop arc ahead, canopy frame pillars, glareshield.
    ctx.fillStyle = 'rgba(232,240,246,0.16)';
    ctx.beginPath(); ctx.ellipse(W / 2, H * 0.56, W * 0.17, H * 0.045, 0, 0, 6.283); ctx.fill();
    const nose = ctx.createLinearGradient(0, H * 0.55, 0, H * 0.86);
    nose.addColorStop(0, '#c23a30'); nose.addColorStop(1, '#7e2019');
    ctx.fillStyle = nose;
    ctx.beginPath();
    ctx.moveTo(W / 2 - W * 0.038, H * 0.615);
    ctx.quadraticCurveTo(W / 2, H * 0.565, W / 2 + W * 0.038, H * 0.615);
    ctx.lineTo(W / 2 + W * 0.095, H * 0.88);
    ctx.lineTo(W / 2 - W * 0.095, H * 0.88);
    ctx.closePath(); ctx.fill();
    // Cream cheatline down the cowling.
    ctx.strokeStyle = 'rgba(244,234,213,0.85)'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(W / 2 - W * 0.052, H * 0.86); ctx.lineTo(W / 2 - W * 0.03, H * 0.63);
    ctx.moveTo(W / 2 + W * 0.052, H * 0.86); ctx.lineTo(W / 2 + W * 0.03, H * 0.63);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(18,28,38,0.92)'; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(W * 0.06, H); ctx.lineTo(W * 0.30, H * 0.40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W * 0.94, H); ctx.lineTo(W * 0.70, H * 0.40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W * 0.30, H * 0.40); ctx.quadraticCurveTo(W / 2, H * 0.30, W * 0.70, H * 0.40); ctx.stroke();
    const dash = ctx.createLinearGradient(0, H * 0.78, 0, H);
    dash.addColorStop(0, '#22303e'); dash.addColorStop(1, '#0d1620');
    ctx.fillStyle = dash;
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, H * 0.86);
    ctx.quadraticCurveTo(W / 2, H * 0.74, W, H * 0.86);
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(140,220,255,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.86); ctx.quadraticCurveTo(W / 2, H * 0.74, W, H * 0.86);
    ctx.stroke();
    // Lit six-dial panel on the glareshield: airspeed, attitude, altitude,
    // heading, vertical speed and rpm, needles live off the flight model.
    const dials = [
      { label: 'KT', value: plane.knots, min: 0, max: 220 },
      { label: 'ATT', attitude: true },
      { label: 'FT', value: plane.feet, min: 0, max: 2400 },
      { label: 'HDG', value: ((plane.heading * 180 / Math.PI) % 360 + 360) % 360, min: 0, max: 360 },
      { label: 'VSI', value: plane.verticalFpm, min: -2000, max: 2000 },
      { label: 'RPM', value: plane.throttle * 2600, min: 0, max: 2800 },
    ];
    dials.forEach((dial, i) => {
      const cx = W / 2 + (i - 2.5) * Math.min(94, W * 0.08);
      const cy = H * 0.905, r = Math.min(40, W * 0.034);
      ctx.fillStyle = '#0a141f';
      ctx.strokeStyle = 'rgba(255,200,87,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.fill(); ctx.stroke();
      if (dial.attitude) {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, cy, r - 4, 0, 6.283); ctx.clip();
        ctx.translate(cx, cy); ctx.rotate(plane.roll);
        const py = clamp(plane.pitch * r * 1.5, -r, r);
        ctx.fillStyle = '#3d8fc4'; ctx.fillRect(-r * 1.6, -r * 1.6 + py, r * 3.2, r * 1.6);
        ctx.fillStyle = '#8a6a44'; ctx.fillRect(-r * 1.6, py, r * 3.2, r * 1.6);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-r, py); ctx.lineTo(r, py); ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = PALETTE.accent; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy);
        ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy);
        ctx.stroke();
      } else {
        for (let k = 0; k <= 10; k++) {
          const a = Math.PI * 0.75 + (k / 10) * Math.PI * 1.5;
          ctx.strokeStyle = 'rgba(220,238,250,0.8)'; ctx.lineWidth = k % 5 === 0 ? 2.4 : 1.3;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
          ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
          ctx.stroke();
        }
        const frac = clamp((dial.value - dial.min) / (dial.max - dial.min), 0, 1);
        const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
        ctx.strokeStyle = '#ffc857'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74);
        ctx.stroke();
        ctx.fillStyle = '#eef7ff';
        ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, 6.283); ctx.fill();
      }
      ctx.font = `800 ${Math.max(10, r * 0.3)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,214,140,0.95)';
      ctx.fillText(dial.label, cx, cy + r * 0.58);
    });
    // Yoke that moves with the controls.
    const yokeX = W / 2 + Math.sin(plane.roll) * 26;
    const yokeY = H * 0.93 - plane.pitch * 30;
    ctx.strokeStyle = '#10181f'; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.arc(yokeX, yokeY, 44, Math.PI * 0.08, Math.PI * 0.92); ctx.stroke();
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(yokeX, yokeY + 40); ctx.lineTo(W / 2, H); ctx.stroke();
    void time;
  }

  drawRain(time) {
    const ctx = this.ctx, { W, H } = this;
    ctx.strokeStyle = 'rgba(205,225,240,0.4)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 150; i++) {
      const x = (hash2(i, 5) * W + time * 260) % W;
      const y = (hash2(i, 9) * H + time * 940) % H;
      ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 24);
    }
    ctx.stroke();
  }
}
