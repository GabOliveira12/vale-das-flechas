const ASSETS = {
  music: {
    regular: { src: 'assets/audio/music_regular.mp3', vol: 0.5 },
    battle: { src: 'assets/audio/music_battle.mp3', vol: 0.55 },
  },
  ambient: {
    wind: { src: 'assets/audio/ambient_wind.mp3', vol: 0.16 },
    birds: { src: 'assets/audio/ambient_birds.mp3', vol: 0.12 },
    crickets: { src: 'assets/audio/ambient_crickets.mp3', vol: 0.14 },
  },
  sfx: {
    step_grass_1: 'assets/audio/step_grass_1.mp3',
    step_grass_2: 'assets/audio/step_grass_2.mp3',
    step_grass_3: 'assets/audio/step_grass_3.mp3',
    step_dirt_1: 'assets/audio/step_dirt_1.mp3',
    step_dirt_2: 'assets/audio/step_dirt_2.mp3',
    step_dirt_3: 'assets/audio/step_dirt_3.mp3',
    step_stone_1: 'assets/audio/step_stone_1.mp3',
    step_stone_2: 'assets/audio/step_stone_2.mp3',
    step_stone_3: 'assets/audio/step_stone_3.mp3',
    land_grass: 'assets/audio/land_grass.mp3',
    land_stone: 'assets/audio/land_stone.mp3',
    hit_wood: 'assets/audio/hit_wood.mp3',
    hit_brick: 'assets/audio/hit_brick.mp3',
  },
};

class SfxPool {
  constructor(src, size = 2) {
    this.els = [];
    for (let i = 0; i < size; i++) {
      const el = new Audio(src);
      el.preload = 'auto';
      el.volume = 0;
      this.els.push(el);
    }
    this.idx = 0;
  }

  play(vol, rate = 1) {
    const el = this.els[this.idx++ % this.els.length];
    if (!el) return;
    el.volume = Math.max(0, Math.min(1, vol));
    el.playbackRate = rate;
    try {
      el.currentTime = 0;
      el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

function makeLoop(src) {
  const el = new Audio(src);
  el.loop = true;
  el.preload = 'auto';
  el.volume = 0;
  return el;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.enabled = true;
    this.pools = {};
    this.music = { regular: null, battle: null };
    this.ambient = { wind: null, birds: null, crickets: null };
    this.combat = false;
    this.musicRegularLevel = 0;
    this.musicBattleLevel = 0;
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

    // Ruído base para efeitos procedurais.
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.buildPools();
    this.buildLoops();
  }

  buildPools() {
    for (const [key, src] of Object.entries(ASSETS.sfx)) {
      this.pools[key] = new SfxPool(src, 2);
    }
  }

  buildLoops() {
    this.music.regular = makeLoop(ASSETS.music.regular.src);
    this.music.battle = makeLoop(ASSETS.music.battle.src);
    this.ambient.wind = makeLoop(ASSETS.ambient.wind.src);
    this.ambient.birds = makeLoop(ASSETS.ambient.birds.src);
    this.ambient.crickets = makeLoop(ASSETS.ambient.crickets.src);

    const start = (el) => {
      if (el) el.play().catch(() => {});
    };
    start(this.music.regular);
    start(this.music.battle);
    start(this.ambient.wind);
    start(this.ambient.birds);
    start(this.ambient.crickets);
    this.applyLoopVolumes();
  }

  setEnabled(v) {
    this.enabled = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }
    this.applyLoopVolumes();
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  setCombat(on) {
    this.combat = on;
  }

  setElVol(el, v) {
    if (el) el.volume = Math.max(0, Math.min(1, v));
  }

  applyLoopVolumes() {
    const on = this.enabled;
    this.setElVol(this.music.regular, on ? this.musicRegularLevel : 0);
    this.setElVol(this.music.battle, on ? this.musicBattleLevel : 0);
    this.setElVol(this.ambient.wind, on ? ASSETS.ambient.wind.vol : 0);
    this.setElVol(this.ambient.birds, on ? ASSETS.ambient.birds.vol : 0);
    this.setElVol(this.ambient.crickets, on ? ASSETS.ambient.crickets.vol : 0);
  }

  updateAmbient(time, dt = 0.016) {
    if (!this.music.regular || !this.music.battle) return;
    const targetRegular = this.combat ? 0 : ASSETS.music.regular.vol;
    const targetBattle = this.combat ? ASSETS.music.battle.vol : 0;
    const k = 1 - Math.exp(-dt * 2.2);
    this.musicRegularLevel += (targetRegular - this.musicRegularLevel) * k;
    this.musicBattleLevel += (targetBattle - this.musicBattleLevel) * k;
    this.applyLoopVolumes();
  }

  playBuffer(key, vol = 1, rate = 1) {
    const pool = this.pools[key];
    if (!pool) return false;
    pool.play(this.enabled ? vol : 0, rate);
    return true;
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
    this.noise({ dur: 0.12, vol: 0.2 * vol, freq: 2600, q: 0.6 });
    this.tone({ freq: 190, end: 90, type: 'sine', dur: 0.12, vol: 0.15 * vol });
  }

  enemyShoot(vol = 1) {
    this.noise({ dur: 0.14, vol: 0.14 * vol, freq: 1600, q: 0.7 });
    this.tone({ freq: 130, end: 70, type: 'triangle', dur: 0.16, vol: 0.13 * vol });
  }

  hit(vol = 1) {
    if (this.playBuffer('hit_wood', 0.8 * vol, 0.95 + Math.random() * 0.15)) {
      /* usa o arquivo */
    } else {
      this.noise({ dur: 0.05, vol: 0.12 * vol, freq: 4200, q: 1 });
    }
    this.tone({ freq: 840, end: 340, type: 'triangle', dur: 0.08, vol: 0.12 * vol });
  }

  hurt() {
    if (this.playBuffer('hit_brick', 0.75, 0.95 + Math.random() * 0.1)) {
      /* usa o arquivo */
    }
    this.tone({ freq: 130, end: 60, type: 'sawtooth', dur: 0.28, vol: 0.2 });
    this.noise({ dur: 0.16, vol: 0.15, freq: 420, q: 0.8 });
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

  step(surface = 'grass', vol = 1) {
    const n = 1 + Math.floor(Math.random() * 3);
    const key = `step_${surface}_${n}`;
    if (this.playBuffer(key, 0.7 * vol, 0.92 + Math.random() * 0.18)) return;
    this.noise({ dur: 0.06, vol: 0.03 * vol, freq: 300, q: 0.8 });
  }

  landing(surface = 'grass', vol = 1) {
    const key = surface === 'stone' ? 'land_stone' : 'land_grass';
    if (this.playBuffer(key, 0.7 * vol, 0.9 + Math.random() * 0.2)) return;
    this.noise({ dur: 0.1, vol: 0.08 * vol, freq: 400, q: 0.6 });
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

  dash() {
    this.noise({ dur: 0.22, vol: 0.13, freq: 900, q: 0.6 });
    this.tone({ freq: 220, end: 90, type: 'sine', dur: 0.22, vol: 0.12 });
  }

  faint() {
    this.noise({ dur: 0.3, vol: 0.16, freq: 250, q: 0.7 });
    this.tone({ freq: 160, end: 55, type: 'sawtooth', dur: 0.4, vol: 0.16 });
  }

  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.32, vol: 0.2, delay: i * 0.14 }));
  }

  lose() {
    const notes = [392, 330, 262, 196];
    notes.forEach((f, i) => this.tone({ freq: f, end: f * 0.9, type: 'triangle', dur: 0.4, vol: 0.18, delay: i * 0.18 }));
  }
}
