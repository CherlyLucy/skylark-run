// Deterministic screenshot scenes behind ?shot=play|start|win|loss&seed=N.
// Each stages the real game — same world, physics and renderer — then flies
// it forward with a simple autopilot (steer for the ring, hold altitude,
// keep cruise speed), so every frame is a moment a player could reach.
import { clamp, angleDelta } from './random.js';
import { EV } from './flight.js';

/** One autopilot control vector toward a point in the sky. */
export function autopilot(plane, target, cruiseSpeed = 60) {
  const bearing = Math.atan2(target.x - plane.x, target.z - plane.z);
  const turn = angleDelta(plane.heading, bearing);
  // Terrain avoidance: never aim below the ground ahead plus a margin.
  const aheadX = plane.x + Math.sin(plane.heading) * 260;
  const aheadZ = plane.z + Math.cos(plane.heading) * 260;
  const floor = Math.max(0, plane.world.heightAt(aheadX, aheadZ)) + 42;
  const dist = Math.max(60, Math.hypot(target.x - plane.x, target.z - plane.z));
  const aimY = dist < 380 ? target.y : Math.max(target.y, Math.min(floor, target.y + 85));
  let climb = clamp((aimY - plane.y) / 105, -0.72, 0.78);
  if (plane.y < floor - 14 && dist >= 380) climb = Math.max(climb, 0.72);
  return {
    pitch: clamp(climb, -1, 1),
    roll: clamp(turn * 1.5, -1, 1),
    yaw: clamp(turn * 0.7, -0.6, 0.6),
    throttleDelta: clamp((cruiseSpeed - plane.speed) / 14, -1, 1),
    brake: false,
  };
}

/** Place the Skylark airborne on approach to a ring, then fly her in. */
function approachRing(game, missionIndex, ringIndex, distance, seconds) {
  game.startMission(missionIndex, { airborne: true });
  const { plane, world } = game;
  for (let i = 0; i < ringIndex; i++) world.rings[i].done = true;
  plane.ringIndex = ringIndex;
  plane.ringsHit = ringIndex;
  plane.centreHits = Math.max(0, ringIndex - 1);
  plane.streak = ringIndex; plane.bestStreak = ringIndex;
  plane.score = ringIndex * 1180 + 350;
  const ring = world.rings[ringIndex];
  plane.x = ring.x - Math.sin(ring.heading) * distance;
  plane.z = ring.z - Math.cos(ring.heading) * distance;
  plane.y = ring.y - 4;
  plane.heading = ring.heading;
  plane.speed = 63; plane.throttle = 0.74; plane.gearDown = false;
  plane.fuel = game.mission.fuel * 0.78;
  game.flyAutopilot(seconds, () => world.rings[plane.ringIndex] ?? ring);
}

export function stageShot(name, game) {
  if (name === 'play') {
    // Cover shot: sunset Grand Tour, banked toward the fifth ring.
    approachRing(game, 4, 4, 360, 1.15);
    game.plane.roll = 0.36;
    game.screen = 'play';
    game.message = '◎ Dead-centre pays double!';
    game.messageAge = 0.4;
  } else if (name === 'win') {
    // Sunset Grand Archipelago, home on the strip, S-grade debrief.
    game.startMission(4, { airborne: true });
    const { plane, world } = game;
    world.rings.forEach((r) => { r.done = true; });
    plane.ringIndex = world.rings.length;
    plane.ringsHit = world.rings.length;
    plane.centreHits = 7; plane.bestStreak = 10; plane.streak = 10;
    plane.x = world.runway.x; plane.z = world.runway.z + 60;
    plane.y = world.runway.elev + 2.2;
    plane.heading = 0; plane.pitch = 0; plane.roll = 0;
    plane.speed = 0; plane.throttle = 0; plane.gearDown = true;
    plane.onGround = true; plane.airborneOnce = true;
    plane.fuel = 21; plane.damage = 4;
    plane.landing = { sink: 0.9, onRunway: true, aligned: true, speed: 34, quality: 'Greaser!', points: 1329 };
    plane.score = 9840;
    game.timeLeft = 96; game.timeUsed = 324;
    game.finish(true, '');
  } else if (name === 'loss') {
    // Storm Post gone wrong: down in a field, smoke rising, honest debrief.
    approachRing(game, 2, 3, 420, 0.8);
    const { plane, world } = game;
    plane.x = world.runway.x + 330; plane.z = world.runway.z + 520;
    plane.y = Math.max(2, world.heightAt(plane.x, plane.z)) + 2.2;
    plane.heading = 0.7; plane.roll = 0.42; plane.pitch = -0.08;
    plane.speed = 0; plane.throttle = 0; plane.gearDown = true;
    plane.onGround = true; plane.damage = 100; plane.fuel = 18;
    plane.crashed = true;
    plane.crashReason = 'You arrived at 1,480 ft/min in the squall. The Skylark folded.';
    game.timeLeft = 141; game.timeUsed = 189;
    game.seedCrashParticles();
    game.finish(false, plane.crashReason);
  } else {
    // Title: dawn sortie selected, Skylark cruising behind the menu.
    game.startMission(0, { airborne: true, scenic: true });
    const { plane, world } = game;
    const ring = world.rings[0];
    plane.x = ring.x - Math.sin(ring.heading) * 520;
    plane.z = ring.z - Math.cos(ring.heading) * 520;
    plane.y = ring.y + 26;
    plane.heading = ring.heading;
    plane.speed = 58; plane.throttle = 0.68; plane.gearDown = false;
    game.flyAutopilot(1.4, () => ring);
    game.screen = 'title';
    game.selected = 0;
    game.unlocked = 5;
  }
  game.frozenTime = 12.35;
  return game;
}
export { EV };
