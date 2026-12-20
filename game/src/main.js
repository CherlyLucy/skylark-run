// Skylark Run — game state machine and main loop.
// Screens: title (mission cards over a live dawn cruise) → play (take off,
// thread the rings, land) → debrief, with pause/help overlays. Fixed-step
// simulation, synthesized sound, localStorage bests and unlocks.
import { MISSIONS, STEP, BEST_KEY, UNLOCK_KEY } from './config.js';
import { World } from './world.js';
import { Plane, EV, makeParcel, stepParcel } from './flight.js';
import { Renderer } from './render.js';
import { drawHud, drawTitle, drawDebrief, drawOverlay } from './hud.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { makeRng, clamp } from './random.js';
import { stageShot, autopilot } from './shots.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 1;
const shot = params.get('shot');

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = new Renderer(canvas);
const sound = new SoundBank();

const game = {
  screen: 'title',
  selected: 0,
  mission: MISSIONS[0],
  world: null,
  plane: null,
  cameraMode: 'chase',
  time: 0,
  frozenTime: null,
  timeLeft: 0,
  timeUsed: 0,
  message: '',
  messageAge: 99,
  particles: [],
  parcels: [],      // supply parcels currently falling under parachutes
  dropCooldown: 0,
  clickRegions: [],
  bests: loadJson(BEST_KEY, {}),
  unlocked: loadJson(UNLOCK_KEY, 0),
  won: false,
  grade: 'C',
  reason: '',
  endTimer: 0,
  stallBeep: 0,
  rng: makeRng(seed * 104729 + 7),

  startMission(index, opts = {}) {
    this.selected = index;
    this.mission = MISSIONS[index];
    this.world = new World(seed + index * 17, this.mission);
    this.plane = new Plane(this.world, this.mission);
    this.timeLeft = this.mission.time;
    this.timeUsed = 0;
    this.particles = [];
    this.parcels = [];
    this.dropCooldown = 0;
    this.message = ''; this.messageAge = 99;
    this.won = false; this.reason = ''; this.endTimer = 0;
    this.cameraMode = 'chase';
    if (opts.airborne) {
      this.plane.onGround = false;
      this.plane.airborneOnce = true;
    }
    this.screen = 'play';
    announce(`${this.mission.name}. ${this.mission.brief}`);
  },

  wind() {
    const dir = (this.mission.windDir * Math.PI) / 180;
    const gust = 1 + this.mission.turbulence * 0.45 * Math.sin(this.time * 0.9 + 2);
    return {
      x: Math.sin(dir) * this.mission.wind * gust,
      z: Math.cos(dir) * this.mission.wind * gust,
    };
  },

  /** Drop one supply parcel from the belly hatch. Returns true if it went. */
  dropParcel() {
    const plane = this.plane;
    if (this.screen !== 'play' || plane.onGround || plane.crashed ||
        plane.parcels <= 0 || this.dropCooldown > 0) return false;
    plane.parcels--;
    this.dropCooldown = 0.9;
    this.parcels.push(makeParcel(plane));
    sound.drop();
    this.say(`📦 Parcel away — ${plane.parcels} left in the hold`);
    return true;
  },

  /** Advance the simulation one fixed step with a control vector. */
  simulate(dt, input) {
    const wind = this.wind();
    const ev = this.plane.step(dt, input, wind, this.mission, this.rng);
    this.world.update(dt, wind.x, wind.z, this.time);
    this.handleEvents(ev);
    this.updateParcels(dt, wind);
    this.updateParticles(dt);
    // Exhaust puffs scale with throttle.
    if (this.plane.throttle > 0.15 && this.rng() < 0.75) {
      this.particles.push({
        x: this.plane.x - Math.sin(this.plane.heading) * 9,
        y: this.plane.y - 0.6, z: this.plane.z - Math.cos(this.plane.heading) * 9,
        vx: -Math.sin(this.plane.heading) * 6, vy: 0.6, vz: -Math.cos(this.plane.heading) * 6,
        age: 0, life: 0.85, size: 0.34, colour: '#e8eef2', alpha: 0.4,
      });
    }
    return ev;
  },

  /** Falling parcels: chute physics, then score the touchdown on a zone. */
  updateParcels(dt, wind) {
    this.dropCooldown = Math.max(0, this.dropCooldown - dt);
    for (const parcel of this.parcels) {
      const wasFalling = !parcel.landed;
      if (parcel.landed) parcel.age += dt;
      stepParcel(parcel, dt, wind, this.world);
      if (wasFalling && parcel.landed && this.screen === 'play') {
        const plane = this.plane;
        plane.score += parcel.score;
        plane.dropScore += parcel.score;
        if (parcel.zone) {
          plane.dropsHit++;
          sound.delivered(parcel.score >= 900);
          this.say(parcel.score >= 900
            ? `🎯 Bullseye at ${parcel.zone.name}! +${parcel.score}`
            : `📦 Delivered to ${parcel.zone.name} — ${Math.round(parcel.missBy)} m from centre, +${parcel.score}`);
        } else if (parcel.score > 0) {
          this.say(`📦 Close — ${Math.round(parcel.missBy)} m short of the rings, +${parcel.score}`);
        } else {
          this.say('📦 That parcel is feeding the gulls. Watch the orange sight.');
        }
        for (let i = 0; i < 22; i++) {
          this.particles.push({
            x: parcel.x + (this.rng() - 0.5) * 8, y: parcel.y + this.rng() * 5,
            z: parcel.z + (this.rng() - 0.5) * 8,
            vx: (this.rng() - 0.5) * 6, vy: 2.5 + this.rng() * 3, vz: (this.rng() - 0.5) * 6,
            age: 0, life: 1.0, size: 0.55,
            colour: parcel.zone ? '#ffb35c' : '#cfd8de', alpha: 0.9,
          });
        }
      }
    }
    // Landed parcels stay visible on the ground a while, then fade out.
    this.parcels = this.parcels.filter((p) => !p.landed || p.age < 26);
  },

  flyAutopilot(seconds, targetFn) {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) {
      this.time += STEP;
      this.simulate(STEP, autopilot(this.plane, targetFn()));
    }
  },

  handleEvents(ev) {
    const plane = this.plane;
    if (ev & EV.RING) {
      const centre = plane.centreHits > 0 && plane.streak > 0;
      sound.ring(centre);
      this.say(plane.ringIndex >= this.world.rings.length
        ? '📬 All rings! Bring her home to the strip.'
        : `◎ Ring ${plane.ringIndex} threaded — streak ×${plane.streak}`);
      for (let i = 0; i < 42; i++) {
        const a = this.rng() * 6.283, sp = 7 + this.rng() * 15;
        this.particles.push({
          x: plane.x, y: plane.y, z: plane.z,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (this.rng() - 0.5) * 12,
          age: 0, life: 0.9, size: 0.5,
          colour: ['#7CFC9A', '#ffd166', '#ffffff'][i % 3], alpha: 0.95,
        });
      }
    }
    if (ev & EV.LIFTOFF) { this.say('🛫 Airborne! Gear up with G for speed.'); }
    if (ev & EV.TOUCHDOWN && plane.landing) {
      sound.touchdown(plane.landing.sink);
      this.say(`🛬 ${plane.landing.quality} +${plane.landing.points}`);
      for (let i = 0; i < 26; i++) {
        this.particles.push({
          x: plane.x + (this.rng() - 0.5) * 9, y: plane.y - 1.6,
          z: plane.z + (this.rng() - 0.5) * 9,
          vx: (this.rng() - 0.5) * 9, vy: 1.6 + this.rng() * 2.4, vz: (this.rng() - 0.5) * 9,
          age: 0, life: 1.1, size: 0.8, colour: '#f2ede0', alpha: 0.65,
        });
      }
    }
    if (ev & EV.SCRAPE) { sound.noiseBurst(0.3, 0.3, 900); this.say('⚠ That cost some paint — hull damaged!'); }
    if (ev & EV.CRASH) {
      sound.crash();
      this.seedCrashParticles();
      this.endTimer = 1.5;
    }
  },

  seedCrashParticles() {
    const plane = this.plane;
    for (let i = 0; i < 46; i++) {
      this.particles.push({
        x: plane.x + (this.rng() - 0.5) * 13, y: plane.y + this.rng() * 9,
        z: plane.z + (this.rng() - 0.5) * 13,
        vx: (this.rng() - 0.5) * 4, vy: 3.5 + this.rng() * 6, vz: (this.rng() - 0.5) * 4,
        age: this.rng() * 0.8, life: 1.9, size: 0.55,
        colour: i % 3 === 0 ? '#ff8a3c' : i % 3 === 1 ? '#4a4a4a' : '#2c2c2c',
        alpha: 0.8,
      });
    }
  },

  updateParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy += (p.colour === '#ff8a3c' ? 2.2 : -0.7) * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  },

  say(message) {
    this.message = message;
    this.messageAge = 0;
    announce(message);
  },

  finish(won, reason) {
    this.won = won;
    this.reason = reason;
    if (won && this.mission.id !== 'free') {
      this.plane.score += Math.round(this.timeLeft) * 8 +
        (this.mission.fuel > 500 ? 0 : Math.ceil(this.plane.fuel) * 12);
    }
    const [s, a, b] = this.mission.grade;
    this.grade = !won ? '—' : this.plane.score >= s ? 'S' :
      this.plane.score >= a ? 'A' : this.plane.score >= b ? 'B' : 'C';
    this.screen = won ? 'win' : 'loss';
    if (won) {
      sound.fanfare();
      const prev = this.bests[this.mission.id];
      if (!prev || this.plane.score > prev.score) {
        this.bests[this.mission.id] = { score: this.plane.score, grade: this.grade };
        saveJson(BEST_KEY, this.bests);
      }
      const next = Math.min(MISSIONS.length - 2, this.selected + 1);
      if (next > this.unlocked) {
        this.unlocked = next;
        saveJson(UNLOCK_KEY, this.unlocked);
      }
    } else sound.sadTrombone();
    announce(won ? `Mail delivered. Grade ${this.grade}, score ${this.plane.score}.`
                 : `Sortie lost. ${reason}`);
  },

  /** Per-step game rules while playing. */
  tick(dt, input) {
    this.time += dt;
    this.messageAge += dt;
    if (this.screen === 'title') {
      // Scenic cruise behind the menu: circle the home island.
      const ring = this.world.rings[0];
      const target = {
        x: Math.sin(this.time * 0.05) * 900, y: 215,
        z: -350 + Math.cos(this.time * 0.05) * 900,
      };
      void ring;
      this.simulate(dt, autopilot(this.plane, target, 57));
      this.plane.ringIndex = Math.min(this.plane.ringIndex, this.world.rings.length);
      return;
    }
    if (this.screen !== 'play') {
      this.updateParticles(dt);
      if (this.screen === 'loss') this.seedCrashParticlesLight(dt);
      return;
    }
    this.timeUsed += dt;
    if (this.mission.id !== 'free') this.timeLeft -= dt;
    this.simulate(dt, input);
    const plane = this.plane;
    sound.setFlight(plane.throttle, plane.speed, this.mission.rain, plane.stalled);
    if (plane.stalled) {
      this.stallBeep -= dt;
      if (this.stallBeep <= 0) { sound.stall(); this.stallBeep = 0.55; }
    }
    if (plane.crashed) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.finish(false, plane.crashReason);
      return;
    }
    if (this.timeLeft <= 0 && this.mission.id !== 'free') {
      this.finish(false, 'The light went and the mail window closed. The islands keep their letters tonight.');
      return;
    }
    // Win: every ring threaded, safely down, rolled to a stop.
    if (plane.ringIndex >= this.world.rings.length && plane.onGround &&
        plane.airborneOnce && plane.speed < 4 && plane.landing) {
      if (plane.landing.onRunway) this.finish(true, '');
      else this.finish(false, 'Down safe in a field, but the mail needs the home strip. Taxi her home next time.');
    }
  },

  seedCrashParticlesLight(dt) {
    if (this.rng() < dt * 22) {
      const plane = this.plane;
      this.particles.push({
        x: plane.x + (this.rng() - 0.5) * 8, y: plane.y + 2,
        z: plane.z + (this.rng() - 0.5) * 8,
        vx: 0.6, vy: 4.4, vz: 0.3, age: 0, life: 1.7, size: 0.9,
        colour: this.rng() < 0.3 ? '#ff8a3c' : '#3a3a3a', alpha: 0.75,
      });
    }
  },

  draw() {
    const { ctx, W, H } = renderer;
    const renderTime = this.frozenTime ?? this.time;
    renderer.drawScene({
      world: this.world, plane: this.plane, mission: this.mission,
      time: renderTime, cameraMode: this.cameraMode, particles: this.particles,
      parcels: this.parcels, wind: this.wind(),
      showSight: this.screen === 'play',
    });
    this.clickRegions = [];
    if (this.screen === 'title') {
      this.clickRegions = drawTitle(ctx, W, H, this);
    } else {
      drawHud(ctx, W, H, this);
      if (this.screen === 'win' || this.screen === 'loss') {
        this.clickRegions = drawDebrief(ctx, W, H, {
          ...this, ringTotal: this.world.rings.length,
          dropTotal: this.world.drops.length,
        });
      } else if (this.screen === 'pause' || this.screen === 'help') {
        drawOverlay(ctx, W, H, this.screen);
      }
    }
  },
};

function loadJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}
function announce(message) { if (status) status.textContent = message; }

function act(action, event) {
  sound.ensure();
  if (action === 'pointer') {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (renderer.W / rect.width);
    const y = (event.clientY - rect.top) * (renderer.H / rect.height);
    const region = game.clickRegions.find((r) =>
      x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (region) act(region.action);
    return;
  }
  if (/^mission[1-7]$/.test(action)) {
    const index = Number(action.slice(7)) - 1;
    if (index > game.unlocked && MISSIONS[index].id !== 'free') {
      sound.click();
      return;
    }
    if (game.screen === 'title' && game.selected === index && event === undefined) {
      // Second click / same number again: take off.
      game.startMission(index);
      sound.pad();
      return;
    }
    game.selected = index;
    game.startMission(index, { airborne: true, scenic: true });
    game.screen = 'title';
    // Reposition for the scenic cruise behind the menu.
    const plane = game.plane, ring = game.world.rings[0];
    plane.x = ring.x - Math.sin(ring.heading) * 520;
    plane.z = ring.z - Math.cos(ring.heading) * 520;
    plane.y = ring.y + 26; plane.heading = ring.heading;
    plane.speed = 58; plane.throttle = 0.68; plane.gearDown = false;
    sound.click();
    return;
  }
  switch (action) {
    case 'confirm':
      if (game.screen === 'title') { game.startMission(game.selected); sound.pad(); }
      break;
    case 'restart':
      if (game.screen !== 'title') game.startMission(game.selected);
      break;
    case 'title':
      game.startMission(game.selected, { airborne: true, scenic: true });
      game.screen = 'title';
      break;
    case 'pause':
      if (game.screen === 'play') game.screen = 'pause';
      else if (game.screen === 'pause' || game.screen === 'help') game.screen = 'play';
      else if (game.screen === 'win' || game.screen === 'loss') act('title');
      break;
    case 'help':
      if (game.screen === 'play') game.screen = 'help';
      else if (game.screen === 'help') game.screen = 'play';
      break;
    case 'gear':
      if (game.screen === 'play' && game.plane.toggleGear()) {
        sound.gear();
        game.say(game.plane.gearDown ? '▼ Gear down — three greens' : '▲ Gear up — clean and quick');
      }
      break;
    case 'flaps':
      if (game.screen === 'play') {
        const setting = game.plane.cycleFlaps();
        sound.flaps();
        game.say(['▲ Flaps up — clean wing', '▽ Approach flaps — slower, draggier',
                  '▼ Full flaps — steep and slow, mind the speed'][setting]);
      }
      break;
    case 'drop':
      game.dropParcel();
      break;
    case 'camera': {
      const modes = ['chase', 'cockpit', 'tower'];
      game.cameraMode = modes[(modes.indexOf(game.cameraMode) + 1) % modes.length];
      game.say(`📷 ${game.cameraMode} camera`);
      break;
    }
    case 'mute':
      sound.muted = !sound.muted;
      game.say(sound.muted ? '🔇 Sound off' : '🔊 Sound on');
      break;
    default:
      break;
  }
}

const input = new Input(canvas, act);

// Boot: title over a dawn cruise, or a staged screenshot scene.
game.startMission(0, { airborne: true, scenic: true });
{
  const plane = game.plane, ring = game.world.rings[0];
  plane.x = ring.x - Math.sin(ring.heading) * 520;
  plane.z = ring.z - Math.cos(ring.heading) * 520;
  plane.y = ring.y + 26; plane.heading = ring.heading;
  plane.speed = 58; plane.throttle = 0.68; plane.gearDown = false;
  game.flyAutopilot(1.2, () => ring);
  game.screen = 'title';
}
if (shot) stageShot(shot, game);

// Exposed for headless playtests (read-only handle on the live game).
window.__skylark = game;

let last = performance.now();
let accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!shot) {
    accumulator += elapsed;
    const controls = input.read();
    while (accumulator >= STEP) {
      if (game.screen !== 'pause' && game.screen !== 'help') game.tick(STEP, controls);
      accumulator -= STEP;
    }
  }
  game.draw();
}
requestAnimationFrame(frame);
void clamp;
