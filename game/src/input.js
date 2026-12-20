// Keyboard, mouse and touch flight controls.
//   W/S or Shift/Ctrl  throttle      ↑/↓ or mouse Y   pitch (pull = climb)
//   A/D or ←/→         roll          Q/E               rudder
//   Space              drop parcel   F flaps · B brake
//   G gear · C camera · P pause · H help · M mute
// Touch: left half drag = stick, right side vertical drag = throttle,
//        double-tap the right side = drop a parcel.
import { clamp } from './random.js';

export class Input {
  constructor(canvas, onAction) {
    this.keys = new Set();
    this.mousePitch = 0; this.mouseRoll = 0; this.mouseActive = false;
    this.touchStick = null; this.touchThrottle = null;
    this.onAction = onAction;
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!e.repeat) {
        if (k === 'g') onAction('gear');
        else if (k === 'f') onAction('flaps');
        else if (k === ' ') onAction('drop');
        else if (k === 'c') onAction('camera');
        else if (k === 'p' || k === 'escape') onAction('pause');
        else if (k === 'h') onAction('help');
        else if (k === 'm') onAction('mute');
        else if (k === 'r') onAction('restart');
        else if (k === 'enter') onAction('confirm');
        else if (/^[1-7]$/.test(k)) onAction(`mission${k}`);
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = canvas.getBoundingClientRect();
      this.mouseRoll = clamp(((e.clientX - r.left) / r.width - 0.5) * 2.4, -1, 1);
      this.mousePitch = clamp((0.5 - (e.clientY - r.top) / r.height) * 2.4, -1, 1);
      this.mouseActive = true;
    });
    canvas.addEventListener('pointerdown', (e) => {
      onAction('pointer', e);
      if (e.pointerType === 'touch') {
        const r = canvas.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        if (x < 0.55) this.touchStick = { id: e.pointerId, x0: x, y0: y, dx: 0, dy: 0 };
        else this.touchThrottle = { id: e.pointerId, y0: y, dy: 0 };
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (this.touchStick && e.pointerId === this.touchStick.id) {
        this.touchStick.dx = clamp((x - this.touchStick.x0) * 4, -1, 1);
        this.touchStick.dy = clamp((this.touchStick.y0 - y) * 4, -1, 1);
      }
      if (this.touchThrottle && e.pointerId === this.touchThrottle.id) {
        this.touchThrottle.dy = clamp((this.touchThrottle.y0 - y) * 3, -1, 1);
      }
    });
    const release = (e) => {
      if (this.touchStick && e.pointerId === this.touchStick.id) this.touchStick = null;
      if (this.touchThrottle && e.pointerId === this.touchThrottle.id) this.touchThrottle = null;
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }
  /** The control vector for this frame. Keyboard overrides mouse per axis. */
  read() {
    const k = this.keys;
    let pitch = this.mouseActive ? this.mousePitch : 0;
    let roll = this.mouseActive ? this.mouseRoll : 0;
    if (k.has('arrowup')) pitch = -1;
    if (k.has('arrowdown')) pitch = 1;
    if (k.has('a') || k.has('arrowleft')) roll = -1;
    if (k.has('d') || k.has('arrowright')) roll = 1;
    if (this.touchStick) { roll = this.touchStick.dx; pitch = this.touchStick.dy; }
    let throttleDelta = 0;
    if (k.has('w') || k.has('shift')) throttleDelta += 1;
    if (k.has('s') || k.has('control')) throttleDelta -= 1;
    if (this.touchThrottle) throttleDelta += this.touchThrottle.dy;
    return {
      pitch, roll,
      yaw: (k.has('q') ? -1 : 0) + (k.has('e') ? 1 : 0),
      throttleDelta,
      brake: k.has('b'),
    };
  }
}
