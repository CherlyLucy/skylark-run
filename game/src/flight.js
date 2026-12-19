// Flight model: throttle, pitch, roll and rudder with lift, stall, wind,
// turbulence, fuel, gear drag, ground roll, landing judgement and damage.
// Arcade-honest: speed is energy — climb bleeds it, dive buys it back,
// bank turns you, and slow + nose-up stalls. Events bubble up for sound/score.
import { clamp, angleDelta } from './random.js';
import { PLANE, WORLD } from './config.js';

export const EV = { LIFTOFF: 1, TOUCHDOWN: 2, CRASH: 4, STALL: 8, RING: 16, GEAR: 32, SCRAPE: 64 };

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
  }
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
    const drag = 0.00155 * this.speed * this.speed * (1 + (this.gearDown ? PLANE.gearDrag : 0)) +
      Math.abs(Math.sin(this.roll)) * 0.55;
    const gravityAlongPath = -Math.sin(this.pitch) * PLANE.gravity * (this.onGround ? 0.25 : 1);
    this.speed = clamp(this.speed + (thrust - drag + gravityAlongPath) * dt, 0, 132);
    if (input.brake) this.speed = Math.max(0, this.speed - (this.onGround ? 13 : 6.5) * dt);
    this.fuel = Math.max(0, this.fuel - this.throttle * PLANE.fuelBurn * dt *
      (mission.fuel > 500 ? 0 : 1));
    // --- lift, stall, vertical -----------------------------------------
    const liftFactor = clamp((this.speed - 13) / (PLANE.stallSpeed - 13), 0, 1.25);
    const wasStalled = this.stalled;
    this.stalled = !this.onGround && this.speed < PLANE.stallSpeed && this.pitch > 0.06;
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
}
