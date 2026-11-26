// The sound of Rika's room, synthesized live (no audio files):
//   day and sunset: evening cicadas trilling "kana-kana" in the distance,
//   a faint summer chorus, and wind chimes now and then;
//   night: crickets and a soft breeze.
// Kept quiet so it sits under conversation.

const rand = (a, b) => a + Math.random() * (b - a);

export class Ambience {
  constructor() {
    this.ctx = null;
    this.phase = 'morning';
    this.on = false;
    this.timers = [];
  }

  /** Must be called from a user gesture the first time (browser autoplay rules). */
  start() {
    if (this.on) return;
    try {
      this.ctx ??= new AudioContext();
    } catch { return; }
    this.ctx.resume?.();
    this.on = true;
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.gain.linearRampToValueAtTime(0.5, c.currentTime + 3);
    this.master.connect(c.destination);
    this.noise = this._noiseBuffer();
    this._bed();
    this._schedule();
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    const c = this.ctx;
    this.master.gain.cancelScheduledValues(c.currentTime);
    this.master.gain.linearRampToValueAtTime(0, c.currentTime + 1);
    const m = this.master;
    setTimeout(() => m.disconnect(), 1200);
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  setPhase(p) {
    if (p === this.phase) return;
    this.phase = p;
    if (this.on) { this.stop(); setTimeout(() => this.start(), 1300); }
  }

  _noiseBuffer() {
    const c = this.ctx, len = c.sampleRate * 2;
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _noise(filterType, freq, q, gain) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    return { src, f, g };
  }

  // Continuous background: a distant cicada chorus by day, breeze at night.
  _bed() {
    const c = this.ctx;
    if (this.phase === 'night') {
      const wind = this._noise('lowpass', 400, 0.5, 0.05);
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 0.07; lg.gain.value = 0.03;
      lfo.connect(lg).connect(wind.g.gain); lfo.start();
    } else {
      const chorus = this._noise('bandpass', 5200, 6, this.phase === 'sunset' ? 0.012 : 0.02);
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 0.15; lg.gain.value = 0.008;
      lfo.connect(lg).connect(chorus.g.gain); lfo.start();
    }
  }

  _schedule() {
    const later = (fn, s) => this.timers.push(setTimeout(() => this.on && fn(), s * 1000));
    if (this.phase === 'night') {
      const cricket = (pan) => { this._cricket(pan); later(() => cricket(pan), rand(0.5, 1.1)); };
      later(() => cricket(-0.6), 0.5);
      later(() => cricket(0.5), 1.3);
      const chime = () => { this._chime(); later(chime, rand(40, 90)); };
      later(chime, rand(20, 40));
    } else {
      const higurashi = () => { this._higurashi(rand(-0.7, 0.7)); later(higurashi, rand(this.phase === 'sunset' ? 6 : 14, this.phase === 'sunset' ? 14 : 30)); };
      later(higurashi, rand(2, 5));
      const chime = () => { this._chime(); later(chime, rand(25, 60)); };
      later(chime, rand(8, 20));
    }
  }

  // An evening cicada: a bright trill that stutters down in pitch and fades.
  _higurashi(pan) {
    const c = this.ctx, t0 = c.currentTime;
    const dur = rand(3, 5.5), base = rand(4300, 4900);
    const o = c.createOscillator(); o.type = 'sine';
    const trem = c.createOscillator(); trem.frequency.value = rand(11, 14);
    const tg = c.createGain(); tg.gain.value = 0.5;
    const amp = c.createGain(); amp.gain.value = 0;
    const p = c.createStereoPanner(); p.pan.value = pan;
    trem.connect(tg).connect(amp.gain);
    o.connect(amp).connect(p).connect(this.master);
    o.frequency.setValueAtTime(base, t0);
    o.frequency.exponentialRampToValueAtTime(base * 0.78, t0 + dur);
    const peak = rand(0.012, 0.022);
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + 0.25);
    amp.gain.setValueAtTime(peak, t0 + dur * 0.35);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    trem.frequency.linearRampToValueAtTime(7, t0 + dur);
    o.start(t0); trem.start(t0); o.stop(t0 + dur + 0.1); trem.stop(t0 + dur + 0.1);
  }

  // A cricket: three or four quick chirps.
  _cricket(pan) {
    const c = this.ctx;
    let t = c.currentTime;
    const f = rand(4100, 4500), n = Math.random() < 0.5 ? 3 : 4;
    const p = c.createStereoPanner(); p.pan.value = pan; p.connect(this.master);
    for (let i = 0; i < n; i++) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      o.connect(g).connect(p);
      o.start(t); o.stop(t + 0.04);
      t += 0.05;
    }
  }

  // A glass wind chime (furin) caught by the breeze.
  _chime() {
    const c = this.ctx;
    let t = c.currentTime;
    const notes = [2093, 2637, 3136, 3520];
    for (let i = 0; i < (Math.random() < 0.5 ? 1 : 2); i++) {
      const f = notes[Math.floor(Math.random() * notes.length)];
      for (const [mult, vol] of [[1, 0.02], [2.76, 0.006], [5.4, 0.003]]) {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2 / mult);
        o.connect(g).connect(this.master);
        o.start(t); o.stop(t + 2.5);
      }
      t += rand(0.25, 0.6);
    }
  }
}
