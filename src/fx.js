import { BOARD_SIZE } from './constants.js';

export class FxLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.effects = [];
    this.running = false;
    this.flipped = false;
    this._raf = null;
  }

  setFlipped(flipped) {
    this.flipped = flipped;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = rect.width;
    this.h = rect.height;
  }

  cellCenter(r, c) {
    const dr = this.flipped ? BOARD_SIZE - 1 - r : r;
    const dc = this.flipped ? BOARD_SIZE - 1 - c : c;
    const cw = (this.w || this.canvas.clientWidth) / BOARD_SIZE;
    const ch = (this.h || this.canvas.clientHeight) / BOARD_SIZE;
    return { x: (dc + 0.5) * cw, y: (dr + 0.5) * ch, cell: Math.min(cw, ch) };
  }

  _start() {
    if (this.running) return;
    this.running = true;
    const tick = (now) => {
      this._render(now);
      if (this.effects.length > 0) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this.running = false;
        this.ctx.clearRect(0, 0, this.w || 800, this.h || 800);
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  spawnProjectile(fromR, fromC, toR, toC, { stealth = false, owner = 'blue' } = {}) {
    this.resize();
    const a = this.cellCenter(fromR, fromC);
    const b = this.cellCenter(toR, toC);
    this.effects.push({
      kind: 'projectile',
      start: performance.now(),
      dur: stealth ? 360 : 320,
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      stealth,
      color: stealth ? '#a78bfa' : owner === 'blue' ? '#fde047' : '#fb7185',
    });
    this._start();
  }

  spawnExplosion(r, c, { big = false, color = '#fb7185' } = {}) {
    this.resize();
    const p = this.cellCenter(r, c);
    const particles = [];
    const count = big ? 26 : 14;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (big ? 1.0 : 0.65) * p.cell * (0.45 + Math.random() * 0.75);
      particles.push({
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: (big ? 4.2 : 2.8) + Math.random() * 2.4,
        hue: Math.random() < 0.45 ? '#fde047' : color,
      });
    }
    this.effects.push({
      kind: 'explosion',
      start: performance.now(),
      dur: big ? 680 : 460,
      x: p.x,
      y: p.y,
      radius: p.cell * (big ? 1.15 : 0.75),
      particles,
      color,
    });
    this._start();
  }

  spawnRipple(r, c, { color = '#38bdf8', maxScale = 1.15, rings = 2 } = {}) {
    this.resize();
    const p = this.cellCenter(r, c);
    this.effects.push({
      kind: 'ripple',
      start: performance.now(),
      dur: 760,
      x: p.x,
      y: p.y,
      maxR: p.cell * maxScale,
      color,
      rings,
    });
    this._start();
  }

  spawnFloatText(r, c, text, color = '#f8fafc') {
    this.resize();
    const p = this.cellCenter(r, c);
    this.effects.push({
      kind: 'text',
      start: performance.now(),
      dur: 1150,
      x: p.x,
      y: p.y - p.cell * 0.15,
      text,
      color,
    });
    this._start();
  }

  _render(now) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w || 800, this.h || 800);

    const alive = [];
    for (const fx of this.effects) {
      const t = (now - fx.start) / fx.dur;
      if (t >= 1) continue;
      alive.push(fx);

      if (fx.kind === 'projectile') {
        const ease = 1 - Math.pow(1 - t, 2);
        const arc = fx.stealth ? 0 : Math.sin(t * Math.PI) * 34;
        const x = fx.ax + (fx.bx - fx.ax) * ease;
        const y = fx.ay + (fx.by - fx.ay) * ease - arc;
        const tailT = Math.max(0, ease - 0.22);
        const tx = fx.ax + (fx.bx - fx.ax) * tailT;
        const ty = fx.ay + (fx.by - fx.ay) * tailT - (fx.stealth ? 0 : Math.sin(tailT * Math.PI) * 34);

        ctx.save();
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.stealth ? 2.6 : 3.2;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.85;
        ctx.setLineDash(fx.stealth ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = fx.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(x, y, fx.stealth ? 3.5 : 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (fx.kind === 'explosion') {
        ctx.save();
        // Shockwave ring
        const r = fx.radius * Math.pow(t, 0.55);
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3 * (1 - t);
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.stroke();

        // Core flash
        if (t < 0.35) {
          ctx.fillStyle = '#fff7ed';
          ctx.globalAlpha = (1 - t / 0.35) * 0.9;
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, fx.radius * 0.42 * (1 - t), 0, Math.PI * 2);
          ctx.fill();
        }

        // Particles
        for (const pt of fx.particles) {
          const px = fx.x + pt.vx * Math.pow(t, 0.65);
          const py = fx.y + pt.vy * Math.pow(t, 0.65);
          ctx.fillStyle = pt.hue;
          ctx.globalAlpha = Math.max(0, 1 - t * 1.05);
          ctx.beginPath();
          ctx.arc(px, py, pt.size * (1 - t * 0.6), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (fx.kind === 'ripple') {
        ctx.save();
        for (let i = 0; i < fx.rings; i++) {
          const rt = t - i * 0.18;
          if (rt <= 0 || rt >= 1) continue;
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 2.4 * (1 - rt);
          ctx.globalAlpha = (1 - rt) * 0.85;
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, fx.maxR * rt, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (fx.kind === 'text') {
        ctx.save();
        const y = fx.y - t * 34;
        const alpha = t < 0.15 ? t / 0.15 : t > 0.7 ? (1 - t) / 0.3 : 1;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = '700 13px "JetBrains Mono", "Segoe UI", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(7, 17, 29, 0.92)';
        ctx.strokeText(fx.text, fx.x, y);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, y);
        ctx.restore();
      }
    }

    this.effects = alive;
  }
}
