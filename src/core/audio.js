/** Small synthesised sound set. Nothing is loaded, and nothing plays until the first click. */
export class Sound {
  constructor(muted) {
    this.muted = muted;
    this.ctx = null;
    this.chain = 0;
    this.lastCoin = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.out = this.ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.5;
    const comp = this.ctx.createDynamicsCompressor();
    this.out.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, len);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  tone(type, from, to, time, vol, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + time + 0.02);
  }

  hiss(freqA, freqB, time, vol, q = 0.8, type = 'bandpass') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freqA, t);
    f.frequency.exponentialRampToValueAtTime(freqB, t + time);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + time + 0.02);
  }

  coin(now) {
    this.chain = now - this.lastCoin < 0.5 ? Math.min(this.chain + 1, 14) : 0;
    this.lastCoin = now;
    const f = 880 * 2 ** (this.chain / 12);
    this.tone('triangle', f, f, 0.09, 0.14);
    this.tone('triangle', f * 1.5, f * 1.5, 0.16, 0.1, 0.04);
  }

  step() { this.hiss(900, 300, 0.05, 0.05); }
  thud() { this.hiss(180, 60, 0.12, 0.35, 0.7, 'lowpass'); }
  jump() { this.hiss(500, 1500, 0.16, 0.09); }
  land() { this.hiss(420, 90, 0.14, 0.3, 0.7, 'lowpass'); }
  slide() { this.hiss(1600, 500, 0.45, 0.1); }
  turn() { this.hiss(700, 2100, 0.2, 0.09); }
  smash() { this.hiss(1400, 90, 0.5, 0.55, 0.6, 'lowpass'); }
  growl() {
    this.tone('sawtooth', 86, 42, 1.1, 0.3);
    this.tone('square', 57, 34, 1.2, 0.18, 0.05);
    this.hiss(320, 110, 1.1, 0.3, 1.4);
  }
  relic() { for (let i = 0; i < 4; i++) this.tone('sine', 520 * 2 ** ((i * 5) / 12), 520 * 2 ** ((i * 5) / 12), 0.24, 0.12, i * 0.06); }
  activate() { this.tone('sawtooth', 160, 980, 0.4, 0.12); this.hiss(400, 3200, 0.5, 0.12); }
  deny() { this.tone('square', 160, 120, 0.12, 0.08); }
  buy() { this.tone('triangle', 660, 660, 0.12, 0.16); this.tone('triangle', 990, 990, 0.24, 0.16, 0.09); }
  over() { this.tone('sine', 220, 55, 1.4, 0.3); }
}
