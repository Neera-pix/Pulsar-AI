// =====================================================
// LOCUS — Pulsar
// Независимый визуальный модуль. Не знает про AI/UI.
// Экспорт: class Pulsar
// =====================================================

const PALETTES = {
  cyan:    [[0, 255, 240], [56, 189, 248], [168, 85, 247], [0, 255, 240], [125, 211, 252]],
  magenta: [[255, 43, 214], [255, 0, 128], [168, 85, 247], [255, 43, 214], [255, 107, 157]],
  amber:   [[255, 184, 0], [255, 120, 0], [255, 43, 214], [255, 184, 0], [255, 210, 50]],
  lime:    [[163, 255, 18], [0, 255, 240], [255, 184, 0], [163, 255, 18], [200, 255, 100]],
  mixed:   [[0, 255, 240], [168, 85, 247], [255, 43, 214], [255, 0, 128], [163, 255, 18]]
};

const DEFAULT_DENSITY = 0.30;
const MAX_PARTICLES = 420;
const MIN_PARTICLES = 40;
const MAX_DPR = 2;

// ---------- Общий RAF-цикл для всех пульсаров ----------
const pool = new Set();
let rafId = null;
let lastTime = 0;
let isPaused = false;

function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  for (const p of pool) {
    if (p._width >= 2 && p._height >= 2) p._render(dt);
  }
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (rafId != null) return;
  lastTime = performance.now();
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId == null) return;
  cancelAnimationFrame(rafId);
  rafId = null;
}

function maybeStopLoop() {
  if (pool.size === 0) stopLoop();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    isPaused = true;
    stopLoop();
  } else if (!isPaused) {
    // продолжение
  } else {
    isPaused = false;
    if (pool.size > 0) startLoop();
  }
});

// =====================================================
// Класс Pulsar
// =====================================================
export class Pulsar {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} opts
   * @param {string} opts.color   'cyan' | 'magenta' | 'amber' | 'lime' | 'mixed'
   * @param {number} opts.energy  базовая энергия 0..1 (по умолчанию 0.25)
   * @param {number} opts.density множитель количества частиц (по умолчанию 0.30)
   * @param {number} opts.count   точное число частиц (переопределяет density)
   */
  constructor(canvas, opts = {}) {
    if (!canvas) throw new Error('Pulsar: canvas required');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });

    this._paletteName = opts.color || 'cyan';
    this._palette = PALETTES[this._paletteName] || PALETTES.cyan;
    this._curRGB = this._palette[0].slice();

    this._energy = opts.energy != null ? opts.energy : 0.25;
    this._targetEnergy = this._energy;

    this._density = opts.density != null ? opts.density : DEFAULT_DENSITY;
    this._count = opts.count != null ? opts.count : 0;
    this._particles = [];

    this._width = 0;
    this._height = 0;
    this._radius = 0;
    this._time = Math.random() * 100;
    this._rotY = Math.random() * Math.PI * 2;
    this._rotX = 0.15;

    this._destroyed = false;
    this._ro = null;

    this._initParticles();
    this._resize();

    // ResizeObserver на родителя
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(canvas.parentElement);
    }

    pool.add(this);
    if (rafId == null && !document.hidden) startLoop();
  }

  // ---------- публичный API ----------
  setEnergy(v) {
    this._targetEnergy = Math.max(0, Math.min(1.5, v));
  }

  pulse(strength = 0.6) {
    this._targetEnergy = Math.min(1.5, this._targetEnergy + strength);
    setTimeout(() => {
      if (!this._destroyed) this._targetEnergy = Math.max(0, this._targetEnergy - strength);
    }, 420);
  }

  setColor(name) {
    if (!PALETTES[name] || name === this._paletteName) return;
    this._paletteName = name;
    this._palette = PALETTES[name];
  }

  resize() { this._resize(); }

  destroy() {
    this._destroyed = true;
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    pool.delete(this);
    maybeStopLoop();
  }

  // ---------- внутренности ----------
  _initParticles() {
    const n = this._count > 0
      ? this._count
      : Math.max(
          MIN_PARTICLES,
          Math.min(MAX_PARTICLES, Math.round(this._radius * this._radius * this._density))
        );
    const golden = (1 + Math.sqrt(5)) / 2;
    const arr = new Array(n);
    for (let i = 0; i < n; i++) {
      const theta = (2 * Math.PI * i) / golden;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / n);
      const r = 0.82 + Math.random() * 0.18;
      arr[i] = {
        ox: Math.sin(phi) * Math.cos(theta) * r,
        oy: Math.sin(phi) * Math.sin(theta) * r,
        oz: Math.cos(phi) * r,
        size: 0.7 + Math.random() * 0.7,
        phase: Math.random() * Math.PI * 2
      };
    }
    this._particles = arr;
  }

  _resize() {
    if (this._destroyed) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) {
      this._width = 0;
      this._height = 0;
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this._width = rect.width;
    this._height = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._radius = Math.min(rect.width, rect.height) * 0.36;

    // Пересоздать частицы, если размер сильно изменился
    if (this._count === 0) {
      const targetN = Math.max(
        MIN_PARTICLES,
        Math.min(MAX_PARTICLES, Math.round(this._radius * this._radius * this._density))
      );
      if (Math.abs(targetN - this._particles.length) > this._particles.length * 0.3) {
        this._initParticles();
      }
    }
  }

  _render(dt) {
    if (this._destroyed) return;
    const ctx = this.ctx;
    const cx = this._width / 2;
    const cy = this._height / 2;

    // Плавно подтягиваем энергию
    this._energy += (this._targetEnergy - this._energy) * 0.06;
    const t = this._time += dt;

    // Вращение
    this._rotY += 0.004 + this._energy * 0.02;
    this._rotX = Math.sin(t * 0.35) * 0.22;

    // Пульсация размера
    const pulse = Math.sin(t * 1.6) * 0.06 + 0.06;
    const totalE = this._energy + pulse;

    // Цвет из палитры по энергии
    const idx = Math.min(
      this._palette.length - 1,
      Math.floor(totalE * (this._palette.length - 1) * 1.1)
    );
    const target = this._palette[idx];
    for (let c = 0; c < 3; c++) {
      this._curRGB[c] += (target[c] - this._curRGB[c]) * 0.05;
    }
    const cr = Math.round(this._curRGB[0]);
    const cg = Math.round(this._curRGB[1]);
    const cb = Math.round(this._curRGB[2]);

    // Очистка
    ctx.clearRect(0, 0, this._width, this._height);

    // Внешнее свечение
    const glowR = this._radius * (1.6 + totalE * 0.6);
    const glow = ctx.createRadialGradient(cx, cy, this._radius * 0.4, cx, cy, glowR);
    glow.addColorStop(0, `rgba(${cr},${cg},${cb},${(0.18 + totalE * 0.32).toFixed(3)})`);
    glow.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this._width, this._height);

    // «Тело» сферы
    const body = ctx.createRadialGradient(
      cx - this._radius * 0.3,
      cy - this._radius * 0.3,
      0,
      cx,
      cy,
      this._radius
    );
    body.addColorStop(0, `rgba(${cr},${cg},${cb},${(0.10 + totalE * 0.12).toFixed(3)})`);
    body.addColorStop(0.8, `rgba(${cr},${cg},${cb},${(0.02 + totalE * 0.05).toFixed(3)})`);
    body.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, this._radius * (1 + totalE * 0.1), 0, Math.PI * 2);
    ctx.fill();

    // Частицы
    const cosY = Math.cos(this._rotY);
    const sinY = Math.sin(this._rotY);
    const cosX = Math.cos(this._rotX);
    const sinX = Math.sin(this._rotX);
    const fov = this._radius * 3.8;
    const r = this._radius * (1 + totalE * 0.12);

    ctx.globalCompositeOperation = 'lighter';
    const parts = this._particles;
    const n = parts.length;
    for (let i = 0; i < n; i++) {
      const p = parts[i];
      const breathe = Math.sin(t * 1.8 + p.phase) * 0.025;
      const rr = r * (1 + breathe);
      const px = p.ox * rr;
      const py = p.oy * rr;
      const pz = p.oz * rr;

      const x1 = px * cosY - pz * sinY;
      const z1 = pz * cosY + px * sinY;
      const y2 = py * cosX - z1 * sinX;
      const z2 = z1 * cosX + py * sinX;

      const sc = fov / (fov + z2 + r * 0.5);
      if (sc <= 0.05) continue;

      const sx = cx + x1 * sc;
      const sy = cy + y2 * sc;
      const depth = Math.max(0, Math.min(1, (r - z2) / (r * 2)));
      const alpha = 0.12 + depth * 0.88;
      const dotR = Math.max(0.4, p.size * sc * (0.8 + depth * 0.4 + totalE * 0.4));

      ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(2)})`;
      ctx.fillRect(sx - dotR, sy - dotR, dotR * 2, dotR * 2);
    }
    ctx.globalCompositeOperation = 'source-over';

    // Центральное свечение
    const center = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.3);
    center.addColorStop(0, `rgba(255,255,255,${(0.22 + totalE * 0.4).toFixed(2)})`);
    center.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = center;
    ctx.fillRect(0, 0, this._width, this._height);
  }
}
