export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambient = null;
    this.noiseBuf = null;
    this.enabled = true;
    this.nextBird = 3;
    this.lastAmbient = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.55 : 0;
    this.master.connect(this.ctx.destination);

    // Ruído base para vento e impactos.
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Vento ambiente suave.
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.022;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    this.ambient = gain;
  }

  setEnabled(v) {
    this.enabled = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  tone({ freq = 440, end = null, type = 'sine', dur = 0.2, vol = 0.2, delay = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (end) osc.frequency.exponentialRampToValueAtTime(Math.max(1, end), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise({ dur = 0.2, vol = 0.2, freq = 1000, q = 0.7, delay = 0, type = 'lowpass' }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  shoot(vol = 1) {
    this.noise({ dur: 0.12, vol: 0.22 * vol, freq: 2600, q: 0.6 });
    this.tone({ freq: 190, end: 90, type: 'sine', dur: 0.12, vol: 0.16 * vol });
  }

  enemyShoot(vol = 1) {
    this.noise({ dur: 0.14, vol: 0.16 * vol, freq: 1600, q: 0.7 });
    this.tone({ freq: 130, end: 70, type: 'triangle', dur: 0.16, vol: 0.14 * vol });
  }

  hit(vol = 1) {
    this.tone({ freq: 840, end: 340, type: 'triangle', dur: 0.08, vol: 0.16 * vol });
    this.noise({ dur: 0.05, vol: 0.12 * vol, freq: 4200, q: 1 });
  }

  hurt() {
    this.tone({ freq: 130, end: 60, type: 'sawtooth', dur: 0.28, vol: 0.22 });
    this.noise({ dur: 0.16, vol: 0.18, freq: 420, q: 0.8 });
  }

  alert(vol = 1) {
    this.tone({ freq: 620, end: 620, type: 'square', dur: 0.07, vol: 0.08 * vol });
    this.tone({ freq: 820, end: 820, type: 'square', dur: 0.07, vol: 0.08 * vol, delay: 0.09 });
  }

  kill() {
    this.tone({ freq: 392, end: 392, type: 'triangle', dur: 0.16, vol: 0.2 });
    this.tone({ freq: 523, end: 523, type: 'triangle', dur: 0.16, vol: 0.2, delay: 0.1 });
    this.tone({ freq: 659, end: 659, type: 'triangle', dur: 0.24, vol: 0.2, delay: 0.2 });
    this.noise({ dur: 0.3, vol: 0.1, freq: 900, q: 0.5 });
  }

  step(vol = 1) {
    this.noise({ dur: 0.06, vol: 0.035 * vol, freq: 300, q: 0.8 });
  }

  jump() {
    this.noise({ dur: 0.12, vol: 0.08, freq: 700, q: 0.6 });
    this.tone({ freq: 200, end: 320, type: 'sine', dur: 0.12, vol: 0.08 });
  }

  splash() {
    this.noise({ dur: 0.2, vol: 0.14, freq: 1200, q: 0.5 });
  }

  draw() {
    this.noise({ dur: 0.05, vol: 0.05, freq: 900, q: 8, type: 'bandpass' });
  }

  shove() {
    this.noise({ dur: 0.18, vol: 0.16, freq: 520, q: 0.6 });
    this.tone({ freq: 95, end: 40, type: 'sine', dur: 0.16, vol: 0.14 });
  }

  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.32, vol: 0.2, delay: i * 0.14 }));
  }

  lose() {
    const notes = [392, 330, 262, 196];
    notes.forEach((f, i) => this.tone({ freq: f, end: f * 0.9, type: 'triangle', dur: 0.4, vol: 0.18, delay: i * 0.18 }));
  }

  updateAmbient(time) {
    if (!this.ctx) return;
    if (time > this.nextBird) {
      this.nextBird = time + 4 + Math.random() * 6;
      const base = 1800 + Math.random() * 800;
      for (let i = 0; i < 3; i++) {
        this.tone({ freq: base * (1 + i * 0.3), type: 'sine', dur: 0.1, vol: 0.025, delay: i * 0.12 });
      }
    }
  }
}
