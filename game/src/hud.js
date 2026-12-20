// Instruments and screens: heading tape, airspeed and altitude tapes,
// artificial horizon, throttle/fuel/G gauges, minimap with the ring course,
// objective bar, warnings, title screen with mission cards, pause/help and
// the debrief panels. Everything is drawn big enough to read at a glance.
import { clamp, deg, formatTime, angleDelta } from './random.js';
import { PALETTE, FONT, MISSIONS } from './config.js';

function panel(ctx, x, y, w, h, r = 14) {
  ctx.fillStyle = PALETTE.panel;
  ctx.strokeStyle = PALETTE.panelLine;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.stroke();
}
function text(ctx, str, x, y, size, colour = PALETTE.text, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

export function drawHud(ctx, W, H, state) {
  const { plane, world, mission, timeLeft, message, messageAge } = state;
  const heading = deg(plane.heading);
  // --- heading tape -----------------------------------------------------
  panel(ctx, W / 2 - 230, 14, 460, 52);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(W / 2 - 224, 18, 448, 44, 10); ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const hd = Math.round((heading + d) / 5) * 5;
    const x = W / 2 + (hd - heading) * 3.6;
    const norm = ((hd % 360) + 360) % 360;
    const major = norm % 30 === 0;
    ctx.strokeStyle = major ? '#eef7ff' : 'rgba(180,215,235,0.55)';
    ctx.lineWidth = major ? 2.4 : 1.4;
    ctx.beginPath(); ctx.moveTo(x, 52); ctx.lineTo(x, major ? 36 : 44); ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] ?? String(norm / 10).padStart(2, '0');
      text(ctx, label, x, 28, 17, norm % 90 === 0 ? PALETTE.accent : PALETTE.text, 'center', 800);
    }
  }
  ctx.restore();
  ctx.fillStyle = PALETTE.accent;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 9, 12); ctx.lineTo(W / 2 + 9, 12); ctx.lineTo(W / 2, 26);
  ctx.closePath(); ctx.fill();
  text(ctx, `${String(Math.round(heading)).padStart(3, '0')}°`, W / 2, 82, 19, PALETTE.text, 'center', 800);

  // --- objective bar ----------------------------------------------------
  const ring = world.rings[plane.ringIndex];
  panel(ctx, W / 2 - 300, 96, 600, 46);
  let objective;
  if (plane.crashed) objective = '✕  Sortie over';
  else if (ring) {
    const dist = Math.round(Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z));
    objective = `◎  Ring ${plane.ringIndex + 1} of ${world.rings.length}   ·   ${dist} m`;
  } else if (!plane.onGround || !plane.airborneOnce) objective = '🛬  Bring her home — land on the strip';
  else objective = '✓  Home safe';
  if (world.drops.length && !plane.crashed) {
    objective += `   ·   📦 ${plane.dropsHit}/${world.drops.length} delivered`;
  }
  text(ctx, objective, W / 2, 119, 22, ring ? PALETTE.ringNext : PALETTE.accent, 'center', 800);
  // Ring pips.
  world.rings.forEach((r, i) => {
    const x = W / 2 + (i - (world.rings.length - 1) / 2) * 26;
    ctx.fillStyle = r.done ? PALETTE.good : i === plane.ringIndex ? PALETTE.ringNext : 'rgba(255,209,102,0.45)';
    ctx.beginPath(); ctx.arc(x, 158, i === plane.ringIndex ? 8 : 6, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(8,20,32,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  });

  // --- score / clock / wind (top corners) --------------------------------
  panel(ctx, 16, 14, 242, 96);
  text(ctx, 'SCORE', 34, 36, 14, PALETTE.muted, 'left', 800);
  text(ctx, plane.score.toLocaleString('en-US'), 34, 66, 36, PALETTE.text, 'left', 900);
  text(ctx, `◎ ${plane.ringsHit}/${world.rings.length} rings · ×${plane.streak} · 📦 ${plane.parcels} aboard`, 34, 95, 14.5, PALETTE.muted);
  panel(ctx, W - 234, 14, 218, 96);
  text(ctx, mission.id === 'free' ? 'FREE FLIGHT' : 'TIME LEFT', W - 34, 36, 14, PALETTE.muted, 'right', 800);
  text(ctx, mission.id === 'free' ? '∞' : formatTime(timeLeft), W - 34, 66, 36,
    timeLeft < 45 && mission.id !== 'free' ? PALETTE.bad : PALETTE.text, 'right', 900);
  const windFrom = (mission.windDir + 180) % 360;
  text(ctx, `wind ${String(windFrom).padStart(3, '0')}° · ${Math.round(mission.wind * 1.94)} kt`,
    W - 34, 95, 15, PALETTE.muted, 'right');

  // --- airspeed tape (left) ----------------------------------------------
  tape(ctx, 26, H / 2 - 170, 86, 340, plane.knots, 0, 240, 20, 'KT',
    plane.stalled ? PALETTE.bad : PALETTE.text, 48, 195);
  // --- altitude tape (right) ----------------------------------------------
  tape(ctx, W - 112, H / 2 - 170, 86, 340, plane.feet, 0, 2200, 200, 'FT',
    PALETTE.text, null, null);
  // Vertical speed readout under altitude.
  panel(ctx, W - 112, H / 2 + 182, 86, 44);
  const vs = Math.round(plane.verticalFpm / 50) * 50;
  text(ctx, `${vs > 0 ? '+' : ''}${vs}`, W - 69, H / 2 + 198, 19,
    vs < -700 ? PALETTE.bad : PALETTE.text, 'center', 800);
  text(ctx, 'FT/MIN', W - 69, H / 2 + 217, 11, PALETTE.muted, 'center', 800);

  // --- artificial horizon + gauges (bottom left) --------------------------
  drawHorizon(ctx, 104, H - 104, 78, plane);
  panel(ctx, 196, H - 182, 196, 166);
  gauge(ctx, 220, H - 146, 150, 'THROTTLE', plane.throttle, PALETTE.accent,
    `${Math.round(plane.throttle * 100)}%`);
  const fuelFrac = mission.fuel > 500 ? 1 : plane.fuel / mission.fuel;
  gauge(ctx, 220, H - 104, 150, 'FUEL', fuelFrac,
    fuelFrac < 0.18 ? PALETTE.bad : PALETTE.good,
    mission.fuel > 500 ? 'FULL' : `${Math.ceil(plane.fuel)}`);
  gauge(ctx, 220, H - 62, 150, 'HULL', 1 - plane.damage / 100,
    plane.damage > 55 ? PALETTE.bad : PALETTE.good, `${Math.round(100 - plane.damage)}%`);
  text(ctx, `G ${plane.gForce.toFixed(1)}   GEAR ${plane.gearDown ? '▼ DOWN' : '▲ UP'}   FLAPS ${['▲ UP', '▽ APPR', '▼ FULL'][plane.flaps]}`,
    294, H - 30, 14.5, plane.gearDown ? PALETTE.good : PALETTE.accent, 'center', 800);

  // --- minimap (bottom right) ---------------------------------------------
  drawMinimap(ctx, W - 252, H - 252, 236, state);

  // --- target arrow toward the next ring / runway --------------------------
  const target = ring ?? { x: world.runway.x, y: world.runway.elev + 30, z: world.runway.z };
  const bearing = Math.atan2(target.x - plane.x, target.z - plane.z);
  const rel = angleDelta(plane.heading, bearing);
  if (!plane.crashed && Math.abs(rel) > 0.12) {
    const ax = W / 2 + Math.sin(rel) * 190, ay = H / 2 - Math.cos(rel) * 150 + 40;
    ctx.save();
    ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = ring ? PALETTE.ringNext : PALETTE.accent;
    ctx.strokeStyle = 'rgba(8,20,32,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // Flight-path marker.
  ctx.strokeStyle = 'rgba(124,252,154,0.9)'; ctx.lineWidth = 2.6;
  const fpmY = H / 2 - plane.pitch * 210 + clamp(-plane.vy * 2.2, -46, 46);
  ctx.beginPath(); ctx.arc(W / 2, fpmY, 13, 0, 6.283); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, fpmY); ctx.lineTo(W / 2 - 15, fpmY);
  ctx.moveTo(W / 2 + 15, fpmY); ctx.lineTo(W / 2 + 30, fpmY);
  ctx.moveTo(W / 2, fpmY - 13); ctx.lineTo(W / 2, fpmY - 24);
  ctx.stroke();

  // --- warnings + toast -----------------------------------------------------
  if (plane.stalled) banner(ctx, W, H * 0.30, '⚠ STALL — nose down, add power', PALETTE.bad);
  else if (plane.fuel <= 0 && mission.fuel <= 500) banner(ctx, W, H * 0.30, '⛽ TANKS DRY — glide her home', PALETTE.bad);
  else if (plane.flaps > 0 && plane.speed > 69 && !plane.onGround) {
    banner(ctx, W, H * 0.30, '⚠ FLAP OVERSPEED — press F, slow down', PALETTE.bad);
  } else if (!plane.gearDown && !ring && plane.groundClearance < 90 && !plane.onGround) {
    banner(ctx, W, H * 0.30, '⚠ GEAR UP — press G', PALETTE.accent);
  } else if (plane.onGround && !plane.airborneOnce) {
    banner(ctx, W, H * 0.30, 'W full throttle · pull ↓ at 60 kt to rotate', PALETTE.text);
  }
  if (message && messageAge < 2.6) {
    ctx.globalAlpha = clamp(2.6 - messageAge, 0, 1);
    text(ctx, message, W / 2, H * 0.385, 30, PALETTE.accent, 'center', 900);
    ctx.globalAlpha = 1;
  }
}

function banner(ctx, W, y, str, colour) {
  const w = ctx.measureText(str).width;
  ctx.font = `900 25px ${FONT}`;
  const tw = ctx.measureText(str).width + 44;
  panel(ctx, W / 2 - tw / 2, y - 26, tw, 52, 12);
  text(ctx, str, W / 2, y, 25, colour, 'center', 900);
  void w;
}

function tape(ctx, x, y, w, h, value, min, max, step, unit, colour, redBelow, redAbove) {
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 11); ctx.clip();
  const pxPerUnit = h / ((max - min) / 2.6);
  const start = Math.floor((value - h / 2 / pxPerUnit) / step) * step;
  for (let v = start; v < value + h / 2 / pxPerUnit + step; v += step) {
    if (v < min || v > max) continue;
    const yy = y + h / 2 - (v - value) * pxPerUnit;
    const major = v % (step * 2) === 0;
    ctx.strokeStyle = (redBelow !== null && v < redBelow) || (redAbove !== null && v > redAbove)
      ? PALETTE.bad : 'rgba(190,220,240,0.75)';
    ctx.lineWidth = major ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 26 : 16), yy); ctx.lineTo(x + w - 6, yy);
    ctx.stroke();
    if (major) text(ctx, String(v), x + w - 32, yy, 15, PALETTE.muted, 'right', 700);
  }
  ctx.restore();
  // Current-value box.
  ctx.fillStyle = '#0a1a29';
  ctx.strokeStyle = PALETTE.accent; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 24, w - 12, 48, 9); ctx.fill(); ctx.stroke();
  text(ctx, String(Math.round(value)), x + w / 2, y + h / 2 - 5, 27, colour, 'center', 900);
  text(ctx, unit, x + w / 2, y + h / 2 + 15, 11, PALETTE.muted, 'center', 800);
}

function gauge(ctx, x, y, w, label, frac, colour, value) {
  text(ctx, label, x, y - 13, 12.5, PALETTE.muted, 'left', 800);
  text(ctx, value, x + w, y - 13, 13.5, PALETTE.text, 'right', 800);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.roundRect(x, y, Math.max(8, w * clamp(frac, 0, 1)), 13, 6); ctx.fill();
}

function drawHorizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll);
  const pitchPx = clamp(plane.pitch * 130, -r, r);
  ctx.fillStyle = '#3d8fc4'; ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6a44'; ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2;
  for (const d of [-30, -15, 15, 30]) {
    const yy = pitchPx - d * 1.45, w = d % 30 === 0 ? 30 : 18;
    ctx.beginPath(); ctx.moveTo(-w, yy); ctx.lineTo(w, yy); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = PALETTE.panelLine; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = PALETTE.accent; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 44, cy); ctx.lineTo(cx - 14, cy); ctx.lineTo(cx - 14, cy + 9);
  ctx.moveTo(cx + 44, cy); ctx.lineTo(cx + 14, cy); ctx.lineTo(cx + 14, cy + 9);
  ctx.stroke();
  ctx.fillStyle = PALETTE.accent;
  ctx.beginPath(); ctx.arc(cx, cy, 4.4, 0, 6.283); ctx.fill();
  text(ctx, 'ATTITUDE', cx, cy + r + 13, 11, PALETTE.muted, 'center', 800);
}

function drawMinimap(ctx, x, y, size, state) {
  const { plane, world } = state;
  panel(ctx, x, y, size, size);
  const scale = size / 5600;
  const mx = (wx) => x + size / 2 + wx * scale;
  const my = (wz) => y + size / 2 - wz * scale;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 4, size - 8, size - 8, 11); ctx.clip();
  ctx.fillStyle = 'rgba(16,74,104,0.9)'; ctx.fillRect(x, y, size, size);
  for (const isl of world.islands) {
    ctx.fillStyle = isl.h > 150 ? '#6f9a58' : isl.h > 90 ? '#4d9a4e' : '#57a653';
    ctx.beginPath(); ctx.arc(mx(isl.x), my(isl.z), isl.r * scale * 0.92, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(227,205,150,0.85)';
    ctx.beginPath(); ctx.arc(mx(isl.x), my(isl.z), isl.r * scale * 0.99, 0, 6.283);
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(227,205,150,0.5)'; ctx.stroke();
  }
  // Course line + rings.
  ctx.strokeStyle = 'rgba(255,209,102,0.55)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(mx(world.runway.x), my(world.runway.z));
  for (const ring of world.rings) ctx.lineTo(mx(ring.x), my(ring.z));
  ctx.lineTo(mx(world.runway.x), my(world.runway.z));
  ctx.stroke(); ctx.setLineDash([]);
  world.rings.forEach((ring, i) => {
    ctx.fillStyle = ring.done ? PALETTE.good : i === plane.ringIndex ? PALETTE.ringNext : PALETTE.ring;
    ctx.beginPath(); ctx.arc(mx(ring.x), my(ring.z), i === plane.ringIndex ? 6.5 : 4.6, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#0b1622'; ctx.lineWidth = 1.6; ctx.stroke();
  });
  // Supply-drop zones: orange squares, green once delivered.
  for (const zone of world.drops ?? []) {
    ctx.fillStyle = zone.done ? PALETTE.good : '#ffb35c';
    ctx.strokeStyle = '#0b1622'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(mx(zone.x) - 5, my(zone.z) - 5, 10, 10, 3);
    ctx.fill(); ctx.stroke();
  }
  // Runway.
  ctx.fillStyle = '#eef7ff';
  ctx.fillRect(mx(world.runway.x) - 2.4, my(world.runway.z) - 13, 4.8, 26);
  text(ctx, '⌂', mx(world.runway.x) + 12, my(world.runway.z), 15, '#eef7ff', 'left', 900);
  // Plane wedge.
  ctx.save();
  ctx.translate(mx(plane.x), my(plane.z));
  ctx.rotate(plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d8433a'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N ↑', x + size - 26, y + 20, 14, PALETTE.text, 'center', 900);
  text(ctx, 'ARCHIPELAGO', x + 12, y + size - 16, 11, 'rgba(220,240,255,0.75)', 'left', 800);
}

/** Title screen over the live scene. Returns click regions for missions. */
export function drawTitle(ctx, W, H, state) {
  const { bests, unlocked, selected } = state;
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(5,14,24,0.78)');
  grad.addColorStop(0.55, 'rgba(5,14,24,0.34)');
  grad.addColorStop(1, 'rgba(5,14,24,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  text(ctx, '✈  ARCHIPELAGO AIR MAIL', 56, 74, 21, PALETTE.accent, 'left', 900);
  ctx.font = `900 96px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(6,16,26,0.55)';
  ctx.fillText('SKYLARK', 60, 152);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('SKYLARK', 56, 148);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText('RUN', 58, 240);
  text(ctx, 'Thread the delivery rings over eleven islands,', 58, 306, 24, '#eaf6ff', 'left', 650);
  text(ctx, 'parachute parcels to the villages, mind the wind', 58, 338, 24, '#eaf6ff', 'left', 650);
  text(ctx, 'and the tank — then grease the landing.', 58, 370, 24, '#eaf6ff', 'left', 650);
  // Controls card.
  panel(ctx, 56, 398, 520, 188);
  const rows = [
    ['W / S', 'throttle'], ['↓ pull · ↑ push', 'pitch (or mouse)'],
    ['A / D · ← →', 'bank & turn'], ['Q / E', 'rudder'],
    ['Space drop · F flaps', 'G gear · B brake · C camera'],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, 80, 424 + i * 33, 18.5, PALETTE.accent, 'left', 850);
    text(ctx, v, 318, 424 + i * 33, 18.5, PALETTE.text, 'left', 600);
  });
  // Mission cards along the bottom.
  const regions = [];
  const cardW = Math.min(196, (W - 90) / MISSIONS.length - 10), cardH = 172;
  const startX = (W - (cardW * MISSIONS.length + 10 * (MISSIONS.length - 1))) / 2, y = H - cardH - 26;
  MISSIONS.forEach((m, i) => {
    const x = startX + i * (cardW + 10);
    const locked = i > unlocked && m.id !== 'free';
    ctx.fillStyle = i === selected ? 'rgba(255,200,87,0.92)' : 'rgba(8,20,32,0.84)';
    ctx.strokeStyle = i === selected ? '#fff2cf' : PALETTE.panelLine;
    ctx.lineWidth = i === selected ? 3 : 1.6;
    ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 16); ctx.fill(); ctx.stroke();
    const ink = i === selected ? '#23180a' : PALETTE.text;
    const sub = i === selected ? '#5c4514' : PALETTE.muted;
    text(ctx, locked ? '🔒' : ['🌅', '🏝️', '⛈️', '🌙', '🌇', '🛟', '🕊️'][i], x + 16, y + 30, 27, ink, 'left', 900);
    text(ctx, (m.name.split('· ')[1] ?? m.name).replace('Grand Archipelago', 'Grand Tour'), x + 16, y + 64, 18.5, ink, 'left', 900);
    wrapText(ctx, locked ? 'Finish the previous sortie to unlock.' : m.brief,
      x + 16, y + 88, cardW - 30, 14.5, sub, 3);
    const best = bests[m.id];
    text(ctx, best ? `★ best ${best.score.toLocaleString('en-US')} · ${best.grade}` :
      `${m.rings} rings · 📦${m.drops} · ${m.id === 'free' ? '∞' : formatTime(m.time)}`,
      x + 16, y + cardH - 20, 14.5, sub, 'left', 800);
    regions.push({ x, y, w: cardW, h: cardH, action: `mission${i + 1}` });
  });
  text(ctx, 'Click a sortie (or press 1–7), then ENTER to take off',
    W / 2, y - 28, 20, '#ffffff', 'center', 850);
  return regions;
}

function wrapText(ctx, str, x, y, maxW, size, colour, maxLines) {
  ctx.font = `600 ${size}px ${FONT}`;
  const words = str.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    if (ctx.measureText(`${line} ${word}`).width > maxW && line) {
      text(ctx, line, x, y + lines * (size + 5), size, colour, 'left', 600);
      line = word; lines++;
      if (lines >= maxLines) return;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line && lines < maxLines) text(ctx, line, x, y + lines * (size + 5), size, colour, 'left', 600);
}

/** Debrief after a landing (win) or a crash / timeout (loss). */
export function drawDebrief(ctx, W, H, state) {
  const { plane, mission, won, grade, reason, timeUsed } = state;
  ctx.fillStyle = 'rgba(4,10,18,0.46)'; ctx.fillRect(0, 0, W, H);
  const w = 640, h = 548, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 22);
  text(ctx, won ? '📬  MAIL DELIVERED' : '✕  SORTIE LOST', W / 2, y + 56, 40,
    won ? PALETTE.good : PALETTE.bad, 'center', 900);
  text(ctx, mission.name, W / 2, y + 98, 20, PALETTE.muted, 'center', 750);
  if (won) {
    // Big grade stamp.
    ctx.save();
    ctx.translate(x + w - 96, y + 118); ctx.rotate(-0.16);
    ctx.strokeStyle = grade === 'S' ? PALETTE.accent : PALETTE.good; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, 6.283); ctx.stroke();
    text(ctx, grade, 0, 4, 54, grade === 'S' ? PALETTE.accent : PALETTE.good, 'center', 900);
    ctx.restore();
  }
  const rows = [
    ['Rings threaded', `${plane.ringsHit} / ${state.ringTotal}  (${plane.centreHits} dead-centre)`],
    ['Parcels delivered', `${plane.dropsHit} / ${state.dropTotal ?? 0}  (+${plane.dropScore})`],
    ['Best streak', `×${plane.bestStreak}`],
    ['Landing', plane.landing ? `${plane.landing.quality} · ${Math.round(plane.landing.sink * 197)} ft/min · +${plane.landing.points}` : '—'],
    ['Fuel remaining', mission.fuel > 500 ? '—' : `${Math.ceil(plane.fuel)} units`],
    ['Hull', `${Math.round(100 - plane.damage)}%`],
    ['Time', formatTime(timeUsed)],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, x + 52, y + 164 + i * 38, 20, PALETTE.muted, 'left', 700);
    text(ctx, v, x + w - 52, y + 164 + i * 38, 20, PALETTE.text, 'right', 800);
  });
  if (!won && reason) {
    wrapText(ctx, reason, x + 52, y + 442, w - 104, 19, '#ffd9d4', 2);
  }
  text(ctx, 'SCORE', x + 52, y + h - 78, 15, PALETTE.muted, 'left', 850);
  text(ctx, plane.score.toLocaleString('en-US'), x + 52, y + h - 42, 38, PALETTE.accent, 'left', 900);
  const regions = [];
  const buttons = [['↻ Fly again (R)', 'restart'], ['Sorties (Esc)', 'title']];
  buttons.forEach(([label, action], i) => {
    const bx = x + w - 44 - (i === 0 ? 386 : 190), by = y + h - 70;
    ctx.fillStyle = i === 0 ? PALETTE.accent : 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(bx, by, 186, 54, 13); ctx.fill();
    text(ctx, label, bx + 93, by + 28, 18.5, i === 0 ? '#23180a' : PALETTE.text, 'center', 850);
    regions.push({ x: bx, y: by, w: 186, h: 54, action });
  });
  return regions;
}

export function drawOverlay(ctx, W, H, kind) {
  ctx.fillStyle = 'rgba(4,10,18,0.62)'; ctx.fillRect(0, 0, W, H);
  const w = 640, h = kind === 'help' ? 560 : 300;
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 22);
  if (kind === 'pause') {
    text(ctx, '⏸  PAUSED', W / 2, y + 84, 44, PALETTE.text, 'center', 900);
    text(ctx, 'P or Esc to resume · R to restart · M sound on/off', W / 2, y + 150, 20, PALETTE.muted, 'center', 700);
    text(ctx, 'The mail can wait. The wind cannot.', W / 2, y + 204, 19, PALETTE.accent, 'center', 700);
    return;
  }
  text(ctx, 'HOW TO FLY THE SKYLARK', W / 2, y + 52, 32, PALETTE.accent, 'center', 900);
  const lines = [
    'Take off: W for full throttle, pull ↓ (or mouse down) at ~60 kt.',
    'Speed is energy: climbing bleeds it, diving buys it back.',
    'Bank with A/D to turn; Q/E rudder tightens the turn.',
    'Thread each glowing ring in order — dead-centre pays double.',
    'Space drops a parcel: put the orange sight on a village ring.',
    'F cycles flaps for slow, steep approaches — not at speed!',
    'Watch the tank: full throttle drinks, cruise sips.',
    'Slow + nose-up = stall. Nose down, add power, recover.',
    'Land: gear down (G), flaps set, gentle sink, brake with B.',
    'C cycles chase / cockpit / tower cameras. M mutes.',
    'Touch: left thumb is the stick, right thumb is the throttle.',
  ];
  lines.forEach((line, i) => text(ctx, line, x + 48, y + 106 + i * 40, 20, PALETTE.text, 'left', 620));
  text(ctx, 'H or Esc to close', W / 2, y + h - 36, 17, PALETTE.muted, 'center', 750);
}
