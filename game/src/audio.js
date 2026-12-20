// Synthesized sound only: a puttering mail-plane engine (saw + filtered noise),
// wind that rises with airspeed, ring chimes, gear clunks, touchdown thumps,
// stall buzzer, rain hiss and a little title-screen chord pad. No audio files.
export class SoundBank {
  constructor() { this.ctx = null; this.muted = false; }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineOsc = ctx.createOscillator(); this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator(); this.engineOsc2.type = 'square';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 520;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineOsc.connect(engineFilter); this.engineOsc2.connect(engineFilter);
    engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start();
    // Wind / rain: looped noise buffer through a bandpass.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    const noise = ctx.createBufferSource(); noise.buffer = buffer; noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 640; windFilter.Q.value = 0.45;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(windFilter); windFilter.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
  }
  setFlight(throttle, speed, rain, stalled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 46 + throttle * 88 + speed * 0.22;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.028 + throttle * 0.075, t, 0.1);
    this.windGain.gain.setTargetAtTime(
      this.muted ? 0 : Math.min(0.16, speed / 620) + rain * 0.05 + (stalled ? 0.05 : 0), t, 0.15);
  }
  tone(freq, dur, type = 'sine', gain = 0.16, delay = 0, slide = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  noiseBurst(dur, gain, freq) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(); src.stop(ctx.currentTime + dur + 0.02);
  }
  ring(centre) {
    this.tone(centre ? 1046 : 880, 0.34, 'sine', 0.18);
    this.tone(centre ? 1568 : 1318, 0.42, 'sine', 0.14, 0.07);
    if (centre) this.tone(2093, 0.5, 'triangle', 0.1, 0.14);
  }
  gear() { this.noiseBurst(0.16, 0.14, 700); this.tone(140, 0.14, 'square', 0.06, 0.05); }
  flaps() { this.noiseBurst(0.22, 0.1, 520); this.tone(210, 0.18, 'triangle', 0.07, 0.03); }
  drop() { this.tone(1500, 0.85, 'sine', 0.07, 0, -1050); } // parcel whistle away
  delivered(bullseye) {
    this.tone(bullseye ? 784 : 659, 0.3, 'triangle', 0.16);
    this.tone(bullseye ? 1175 : 880, 0.45, 'triangle', 0.14, 0.1);
    if (bullseye) this.tone(1568, 0.55, 'sine', 0.12, 0.2);
  }
  touchdown(sink) { this.noiseBurst(0.28, Math.min(0.4, 0.12 + sink * 0.05), 420); }
  crash() { this.noiseBurst(0.9, 0.5, 300); this.tone(70, 0.9, 'sawtooth', 0.2, 0, -40); }
  stall() { this.tone(1180, 0.14, 'square', 0.05); }
  click() { this.tone(660, 0.07, 'triangle', 0.1); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.16, i * 0.13)); }
  sadTrombone() { [392, 370, 349, 311].forEach((f, i) => this.tone(f, 0.42, 'sawtooth', 0.07, i * 0.24, -18)); }
  pad() { [261, 329, 392].forEach((f) => this.tone(f, 2.6, 'triangle', 0.045)); }
}
