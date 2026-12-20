// Flight model: throttle, pitch, roll and rudder with lift, stall, wind,
// turbulence, fuel, gear drag, ground roll, landing judgement and damage.
// Arcade-honest: speed is energy — climb bleeds it, dive buys it back,
// bank turns you, and slow + nose-up stalls. Events bubble up for sound/score.
import { clamp, angleDelta } from './random.js';
import { PLANE, WORLD, DROP } from './config.js';

export const EV = { LIFTOFF: 1, TOUCHDOWN: 2, CRASH: 4, STALL: 8, RING: 16, GEAR: 32, SCRAPE: 64, DROP: 128 };

/** A supply parcel under a parachute: thrown forward at aircraft speed, then
 *  the canopy bites, it slows to a gentle sink and drifts with the wind. */
export function makeParcel(plane) {
  return {
    x: plane.x, y: plane.y - 2.4, z: plane.z,
    vx: Math.sin(plane.heading) * plane.speed,
    vy: Math.min(plane.vy, 0),
    vz: Math.cos(plane.heading) * plane.speed,
    age: 0, landed: false, score: 0, zone: null, missBy: Infinity,
  };
}

/** Advance one parcel; on touchdown score it against the nearest drop zone. */
export function stepParcel(parcel, dt, wind, world) {
  if (parcel.landed) return parcel;
  parcel.age += dt;
  const canopy = clamp(parcel.age / 1.1, 0, 1); // chute opens over ~1 s
  const drag = 0.22 + canopy * 0.85;
  parcel.vx += (wind.x - parcel.vx) * drag * dt;
  parcel.vz += (wind.z - parcel.vz) * drag * dt;
  const sinkTarget = -12.5 * canopy - 2;
  parcel.vy += clamp(sinkTarget - parcel.vy, -14 * dt, 14 * dt);
  parcel.x += parcel.vx * dt;
  parcel.z += parcel.vz * dt;
  parcel.y += parcel.vy * dt;
  const ground = Math.max(0, world.heightAt(parcel.x, parcel.z));
  if (parcel.y <= ground + 0.6) {
    parcel.y = ground + 0.6;
    parcel.landed = true;
    let best = null, bestD = Infinity;
    for (const zone of world.drops) {
      if (zone.done) continue;
      const d = Math.hypot(parcel.x - zone.x, parcel.z - zone.z);
      if (d < bestD) { bestD = d; best = zone; }
    }
    parcel.missBy = bestD;
    if (best && bestD <= DROP.bullseye) parcel.score = DROP.points;
    else if (best && bestD <= zoneRadius(best)) {
      parcel.score = 200 + Math.round(550 * (1 - bestD / zoneRadius(best)));
    } else if (best && bestD <= DROP.nearMiss) parcel.score = 150;
    if (best && bestD <= zoneRadius(best)) {
      best.done = true; best.score = parcel.score; parcel.zone = best;
    }
  }
  return parcel;
}
function zoneRadius(zone) { return zone.radius ?? DROP.radius; }

/** Where a parcel dropped right now would land — the pilot's drop sight. */
export function predictImpact(plane, wind, world) {
  const ghost = makeParcel(plane);
  // Copy the zones: the ghost must never mark a real zone delivered.
  const probe = { drops: world.drops.map((z) => ({ ...z })),
                  heightAt: (x, z) => world.heightAt(x, z) };
  for (let t = 0; t < 30 && !ghost.landed; t += 0.08) stepParcel(ghost, 0.08, wind, probe);
  return { x: ghost.x, y: ghost.y, z: ghost.z };
}

export class Plane {
  constructor(world, mission) {
    this.world = world;
    this.reset(mission);
  }
  reset(mission) {
    const rw = this.world.runway;
    this.x = rw.x; this.z = rw.z - rw.length / 2 + 40;
    this.y = rw.elev + 2.2;
    this.heading = 0; this.pitch = 0; this.roll = 0;
    this.speed = 0; this.vy = 0; this.throttle = 0;
    this.fuel = mission.fuel; this.damage = 0;
    this.gearDown = true; this.onGround = true; this.airborneOnce = false;
    this.stalled = false; this.gForce = 1; this.propAngle = 0;
    this.landing = null; this.crashed = false; this.crashReason = '';
    this.ringIndex = 0; this.score = 0; this.ringsHit = 0; this.centreHits = 0;
    this.bestStreak = 0; this.streak = 0; this.time = 0;
    this.flaps = 0; // 0 up, 1 approach, 2 full — lift and drag for slow flight
    this.parcels = (mission.drops ?? 0) + 1; // one spare for a missed drop
    this.dropsHit = 0; this.dropScore = 0;
  }
  /** Stall speed with the current flap setting, m/s. */
  get stallSpeed() { return PLANE.stallSpeed - this.flaps * 4; }
  get altitude() { return this.y; }
  get groundClearance() { return this.y - Math.max(0, this.world.heightAt(this.x, this.z)); }
  get knots() { return this.speed * 1.944; }
  get feet() { return this.y * 3.281; }
  get verticalFpm() { return this.vy * 196.85; }

  /**
   * input: {pitch -1..1 (pull), roll -1..1, yaw -1..1, throttleDelta, brake}
   * Returns an EV bitmask. Wind is a vector in m/s.
   */
  step(dt, input, wind, mission, rngNoise) {
    let ev = 0;
    this.time += dt;
    this.propAngle += dt * (4 + this.throttle * 55);
    // --- controls -------------------------------------------------------
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.55, 0, 1);
    if (this.fuel <= 0) this.throttle = Math.max(0, this.throttle - dt * 0.4);
    const authority = clamp(this.speed / 46, 0.12, 1);
    const pitchTarget = input.pitch * PLANE.maxPitch;
    this.pitch += clamp(pitchTarget - this.pitch, -PLANE.pitchRate * dt, PLANE.pitchRate * dt) *
      (this.onGround ? clamp(this.speed / PLANE.rotateSpeed, 0, 1) : 1);
    if (this.onGround) this.pitch = clamp(this.pitch, -0.04, 0.3);
    const rollTarget = this.onGround ? 0 : input.roll * PLANE.maxRoll;
    this.roll += clamp(rollTarget - this.roll, -PLANE.rollRate * dt, PLANE.rollRate * dt);
    if (!this.onGround) {
      // Banked lift turns the aeroplane; rudder skids it a little.
      this.heading += (Math.sin(this.roll) * PLANE.turnRate * authority +
        input.yaw * PLANE.yawRate * authority) * dt;
      this.heading = ((this.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    } else if (this.speed > 2) {
      this.heading += input.yaw * 0.35 * dt * clamp(this.speed / 20, 0, 1);
    }
    // --- energy ---------------------------------------------------------
    const thrust = this.throttle * (5.2 + this.speed * 0.108) * (this.fuel > 0 ? 1 : 0);
    const drag = 0.00155 * this.speed * this.speed *
      (1 + (this.gearDown ? PLANE.gearDrag : 0) + this.flaps * 0.24) +
      Math.abs(Math.sin(this.roll)) * 0.55;
    // Flaps overspeed: above ~135 kt the hinges complain and paint suffers.
    if (this.flaps > 0 && this.speed > 69 && !this.onGround) {
      this.damage += dt * 2.4; ev |= EV.SCRAPE;
      if (this.damage >= 100) return this.crash('The flaps tore away at speed and she rolled in.', ev);
    }
    const gravityAlongPath = -Math.sin(this.pitch) * PLANE.gravity * (this.onGround ? 0.25 : 1);
    this.speed = clamp(this.speed + (thrust - drag + gravityAlongPath) * dt, 0, 132);
    if (input.brake) this.speed = Math.max(0, this.speed - (this.onGround ? 13 : 6.5) * dt);
    this.fuel = Math.max(0, this.fuel - this.throttle * PLANE.fuelBurn * dt *
      (mission.fuel > 500 ? 0 : 1));
    // --- lift, stall, vertical -----------------------------------------
    const liftFactor = clamp((this.speed - 13) / (this.stallSpeed - 13), 0, 1.25);
    const wasStalled = this.stalled;
    this.stalled = !this.onGround && this.speed < this.stallSpeed && this.pitch > 0.06;
    if (this.stalled && !wasStalled) ev |= EV.STALL;
    let targetVy = clamp(Math.sin(this.pitch) * this.speed * liftFactor * 0.78, -16, 15);
    if (!this.onGround && liftFactor < 1) targetVy -= (1 - liftFactor) * 11;
    if (this.stalled) targetVy -= 5;
    // Ground effect: the cushion of air under the wing in the last metres
    // softens the sink, so a held-off flare settles instead of dropping.
    if (!this.onGround && targetVy < 0 && this.groundClearance < 13) targetVy *= 0.52;
    const turbulence = mission.turbulence * (rngNoise() - 0.5) * 7;
    this.vy += clamp(targetVy + turbulence - this.vy, -26 * dt, 26 * dt);
    this.gForce = 1 + Math.abs(Math.sin(this.roll)) * clamp(this.speed / 60, 0, 1.4) +
      (this.stalled ? -0.55 : 0);
    // --- move -----------------------------------------------------------
    const vx = Math.sin(this.heading) * this.speed + wind.x;
    const vz = Math.cos(this.heading) * this.speed + wind.z;
    if (this.onGround) {
      this.x += Math.sin(this.heading) * this.speed * dt;
      this.z += Math.cos(this.heading) * this.speed * dt;
      const ground = Math.max(0, this.world.heightAt(this.x, this.z));
      const onRunway = this.world.runwayAt(this.x, this.z) >= 0;
      this.y = (onRunway ? this.world.runway.elev : ground) + 2.2;
      this.vy = 0;
      if (!onRunway && this.speed > 16 && ground <= 0.5) return this.crash('You ran off the strip into the sea.', ev);
      if (!onRunway && this.speed > 26) { this.damage += dt * 9; ev |= EV.SCRAPE; }
      if (this.speed > PLANE.rotateSpeed && this.pitch > 0.07 && liftFactor > 0.95) {
        this.onGround = false; this.airborneOnce = true; ev |= EV.LIFTOFF;
        this.vy = 2.5;
      }
      if (this.damage >= 100) return this.crash('The undercarriage gave up on the rough ground.', ev);
    } else {
      this.x += vx * dt; this.z += vz * dt; this.y += this.vy * dt;
      this.x = clamp(this.x, -WORLD.size / 2, WORLD.size / 2);
      this.z = clamp(this.z, -WORLD.size / 2, WORLD.size / 2);
      if (this.y > WORLD.ceiling) { this.y = WORLD.ceiling; this.vy = Math.min(this.vy, 0); }
      // Ring capture: pass within the hoop of the next ring.
      const ring = this.world.rings[this.ringIndex];
      if (ring) {
        const d = Math.hypot(this.x - ring.x, this.y - ring.y, this.z - ring.z);
        if (d < ring.radius + 7) {
          ring.done = true; this.ringIndex++; this.ringsHit++; this.streak++;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          const centre = d < 15;
          if (centre) this.centreHits++;
          this.score += 500 + (centre ? 500 : Math.round(320 * (1 - d / (ring.radius + 7)))) +
            Math.min(300, this.streak * 40);
          ev |= EV.RING;
        }
      }
      // Balloon strike.
      for (const b of this.world.balloons) {
        if (Math.hypot(this.x - b.x, this.y - b.y, this.z - b.z) < 17) {
          this.damage += 34; this.speed *= 0.72; ev |= EV.SCRAPE;
          b.y += 26; b.x += 30;
          if (this.damage >= 100) return this.crash('You clipped a balloon and lost a wing strut.', ev);
        }
      }
      // Ground contact.
      const ground = this.world.heightAt(this.x, this.z);
      const onRunway = this.world.runwayAt(this.x, this.z) >= 0;
      const surface = onRunway ? this.world.runway.elev : Math.max(0, ground);
      if (this.y <= surface + 2.2) {
        this.y = surface + 2.2;
        ev |= EV.TOUCHDOWN;
        const sink = -this.vy;
        const aligned = Math.abs(angleDelta(this.heading, 0)) < 0.42 ||
                        Math.abs(angleDelta(this.heading, Math.PI)) < 0.42;
        if (ground <= 0.5 && !onRunway) return this.crash('You ditched in the sea short of the strip.', ev);
        if (!this.gearDown) return this.crash('Belly landing — the gear was still up. Press G next time.', ev);
        if (sink > 7.5) return this.crash(`You arrived at ${Math.round(sink * 197)} ft/min. The Skylark folded.`, ev);
        if (Math.abs(this.roll) > 0.5) return this.crash('A wingtip dug in and she cartwheeled.', ev);
        if (!onRunway && this.speed > 34) return this.crash('Rough-field landing at speed tore the gear off.', ev);
        this.onGround = true;
        this.landing = {
          sink, onRunway, aligned, speed: this.speed,
          quality: !onRunway ? 'Rough field' : sink < 1.2 ? 'Greaser!' : sink < 2.6 ? 'Smooth' :
                   sink < 4.5 ? 'Firm' : 'Heavy arrival',
          points: onRunway ? Math.round(clamp(1500 - sink * 190, 150, 1500)) : 250,
        };
        this.score += this.landing.points;
        this.pitch = 0; this.roll = 0; this.vy = 0;
      }
    }
    return ev;
  }
  crash(reason, ev) {
    this.crashed = true; this.crashReason = reason; this.streak = 0;
    return ev | EV.CRASH;
  }
  toggleGear() {
    if (this.onGround) return false;
    this.gearDown = !this.gearDown;
    return true;
  }
  /** Cycle flaps up → approach → full → up. Returns the new setting. */
  cycleFlaps() {
    this.flaps = (this.flaps + 1) % 3;
    return this.flaps;
  }
}
