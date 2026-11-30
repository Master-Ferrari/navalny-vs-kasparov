// Procedural Web Audio synthesizer — zero external audio assets needed

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _noise(ctx, duration, filterFreq = 800, gainPeak = 0.25, delay = 0) {
    const sampleRate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sampleRate * duration));
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime + delay);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + delay);
  }

  _tone(ctx, freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.16, delay = 0) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playSelect() {
    const ctx = this._ensure();
    if (!ctx) return;
    this._tone(ctx, 520, 680, 0.07, 'triangle', 0.07);
  }

  playMove() {
    const ctx = this._ensure();
    if (!ctx) return;
    this._noise(ctx, 0.18, 600, 0.09);
    this._tone(ctx, 220, 150, 0.14, 'sine', 0.07);
  }

  playFire(isTorpedo = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    if (isTorpedo) {
      this._tone(ctx, 340, 110, 0.28, 'sine', 0.14);
      this._noise(ctx, 0.25, 900, 0.1);
    } else {
      this._noise(ctx, 0.22, 1100, 0.2);
      this._tone(ctx, 180, 55, 0.2, 'sawtooth', 0.11);
    }
  }

  playHit(sunk = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    this._noise(ctx, sunk ? 0.65 : 0.35, sunk ? 700 : 1200, sunk ? 0.32 : 0.24, 0.08);
    this._tone(ctx, sunk ? 140 : 210, 36, sunk ? 0.55 : 0.28, 'sawtooth', sunk ? 0.18 : 0.12, 0.08);
    if (sunk) {
      this._tone(ctx, 440, 220, 0.35, 'triangle', 0.11, 0.18);
    }
  }

  playSonar(contact = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    if (contact) {
      // Double urgent ping
      this._tone(ctx, 1180, 1140, 0.26, 'sine', 0.13, 0.06);
      this._tone(ctx, 1480, 1420, 0.32, 'sine', 0.12, 0.22);
    } else {
      // Soft water splash + calm clear ping
      this._noise(ctx, 0.18, 1600, 0.09, 0.04);
      this._tone(ctx, 760, 720, 0.28, 'sine', 0.08, 0.1);
    }
  }

  playMine() {
    const ctx = this._ensure();
    if (!ctx) return;
    this._noise(ctx, 0.5, 950, 0.28);
    this._tone(ctx, 260, 42, 0.4, 'square', 0.13);
  }

  playRam() {
    const ctx = this._ensure();
    if (!ctx) return;
    this._noise(ctx, 0.32, 1800, 0.25);
    this._tone(ctx, 320, 90, 0.26, 'sawtooth', 0.15);
    this._tone(ctx, 640, 290, 0.18, 'triangle', 0.1, 0.03);
  }

  playAlert() {
    const ctx = this._ensure();
    if (!ctx) return;
    this._tone(ctx, 620, 880, 0.18, 'sawtooth', 0.09, 0);
    this._tone(ctx, 620, 880, 0.18, 'sawtooth', 0.09, 0.22);
  }

  playPromote() {
    const ctx = this._ensure();
    if (!ctx) return;
    [523, 659, 784, 1046].forEach((f, i) => {
      this._tone(ctx, f, f, 0.18, 'triangle', 0.11, i * 0.07);
    });
  }

  playVictory(won = true) {
    const ctx = this._ensure();
    if (!ctx) return;
    if (won) {
      [392, 523, 659, 784].forEach((f, i) => {
        this._tone(ctx, f, f, 0.38, 'triangle', 0.13, i * 0.11);
      });
    } else {
      [293, 261, 220, 174].forEach((f, i) => {
        this._tone(ctx, f, f * 0.96, 0.42, 'sawtooth', 0.09, i * 0.14);
      });
    }
  }
}

export const sound = new SoundEngine();
