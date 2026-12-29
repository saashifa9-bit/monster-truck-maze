/* ============================================================================
   Monster Truck Maze — Modular 2D HTML5 Canvas Game
   Architecture:
     1. CONFIG        — Dimensions, physics tuning, palette, storage keys
     2. LEVELS        — Handcrafted 16x10 maze definitions (easy to extend!)
     3. AudioManager  — Procedural Web Audio sound effects (zero external assets)
     4. InputManager  — Keyboard & touch input state
     5. ParticlePool  — Dust, mud splashes, nitro flames, wood splinters, confetti
     6. Maze          — Grid parser, offscreen terrain cache, tile queries
     7. MonsterTruck  — Top-down 2D physics, collision sliding, detailed renderer
     8. GameEngine    — Loop, state machine, HUD sync, persistence, DPR scaling
   ============================================================================ */

(() => {
  'use strict';

  /* --------------------------------------------------------------------------
     1. CONFIG
     -------------------------------------------------------------------------- */
  const CONFIG = {
    logicalWidth: 960,
    logicalHeight: 600,
    cols: 16,
    rows: 10,
    tileSize: 60, // 16 * 60 = 960, 10 * 60 = 600
    maxDt: 0.05,
    storageKey: 'monster_truck_maze_records_v1',

    truck: {
      radius: 15,         // Circular hitbox radius for snag-free maze driving
      accel: 510,         // Strong forward torque (px/s^2)
      reverseAccel: 320,  // Reverse acceleration (px/s^2)
      brakeForce: 620,    // Active braking force when reversing direction
      maxSpeed: 245,      // Normal top speed (px/s)
      maxReverse: 115,    // Reverse top speed (px/s)
      boostSpeed: 385,    // Nitro / boost pad top speed (px/s)
      boostAccel: 820,    // Acceleration while nitro active
      mudFactor: 0.48,    // Speed multiplier in mud pits
      turnRate: 2.85,     // Heavy, controllable steering rate (rad/s)
      steerResponse: 10,  // Steering wheel smoothing (higher = snappier)
      drag: 1.55,         // Lower rolling friction for weighty momentum
      lateralGrip: 6.2,   // Tire grip (lower = heavier drift feel)
      wallBounce: 0.22,   // Heavy rebound off arena walls
      nitroMax: 100,
      nitroDrain: 38,     // Per second while boosting
      nitroRegen: 9,      // Passive recharge per second
      nitroStarBonus: 32, // Bonus nitro from picking up a star
      padImpulse: 350,    // Launch speed from chevron boost pad
    },

    palette: {
      ink: '#1e2530',
      grassLight: '#6ad94e',
      grassDark: '#4bb83b',
      dirtBase: '#f2ba6b',
      dirtLight: '#f8cc85',
      dirtDark: '#d99848',
      wallTop: '#5ad149',
      wallSide: '#3ca333',
      wallEdge: '#1e2530',
      stripeA: '#ff4b3e',
      stripeB: '#fffdf7',
      mudBase: '#7c4d2b',
      mudHighlight: '#a56e43',
      star: '#ffd23f',
      starGlow: '#ff9f1c',
      boost: '#2ec4f1',
      crate: '#e09a48',
      crateDark: '#8c531c',
      truckBody: '#ff4433',
      truckAccent: '#ffe047',
    },
  };

  /* --------------------------------------------------------------------------
     2. LEVELS (16 columns x 10 rows)
     Legend:
       # = Stadium barrier wall
       . = Dirt track
       S = Start position
       F = Finish arch
       * = Collectible star
       M = Mud pit (slows truck, splashes mud)
       B = Boost pad (launches forward, refills nitro)
       C = Crushable wooden crate (medium smash!)
       K = Destructible rock / boulder (heavy smash!)
       L = Lightweight racing barrier (easy smash!)
     -------------------------------------------------------------------------- */
  const LEVELS = [
    {
      name: 'Level 1 · Rookie Track',
      startAngle: 0,
      grid: [
        '################',
        '#S.L..C..*..B.K#',
        '#.####.###.###.#',
        '#o..*..#o..#..o#',
        '###.##.#.#.#.#.#',
        '#...#..#C#.P.#.#',
        '#.###.####.###.#',
        '#.*..M..L...=.$#',
        '#.######..##..F#',
        '################',
      ],
    },
    {
      name: 'Level 2 · Mud Bog Canyon',
      startAngle: 0,
      grid: [
        '################',
        '#S.M.K...C..M.*#',
        '###.##.#.#####.#',
        '#o..#..#.T.K..P#',
        '#.###.####.#.###',
        '#.#.*..#.B.X.K.#',
        '#.#.#.##.#.###.#',
        '#..K#.#M..C#=.H#',
        '#.###.#.##.*..F#',
        '################',
      ],
      movingWalls: [
        { c1: 6, r1: 1, c2: 8, r2: 1, speed: 1.05, phase: 0 },
        { c1: 12, r1: 3, c2: 14, r2: 3, speed: 0.9, phase: Math.PI * 0.7 },
      ],
      enemies: [
        { c1: 6, r1: 7, c2: 9, r2: 7, speed: 1.15, phase: 0 },
      ],
    },
    {
      name: 'Level 3 · Monster Gauntlet',
      startAngle: Math.PI / 2,
      grid: [
        '################',
        '#S#o..*..#..$*.#',
        '#.#.####.#.###.#',
        '#L#.C..#.#.#M#.#',
        '#.####.#.#.#.#.#',
        '#..PB..#C..#.K.#',
        '###.##.#####.#.#',
        '#..M.#.T.*.=L#.#',
        '#.#..###.###.HF#',
        '################',
      ],
      enemies: [
        { c1: 1, r1: 5, c2: 5, r2: 5, speed: 1.25, phase: 0.4 },
        { c1: 12, r1: 1, c2: 12, r2: 3, speed: 1.1, phase: 1.5 },
      ],
    },
  ];

  /* --------------------------------------------------------------------------
     3. AudioManager — Procedural Web Audio Synthesizer
     -------------------------------------------------------------------------- */
  class AudioManager {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.engineOsc = null;
      this.engineGain = null;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this._setupEngine();
        this._startMusic();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    _startMusic() {
      if (!this.ctx || this.musicTimer) return;
      // Upbeat procedural cartoon racing loop (bass + bouncy lead)
      const bass = [130.8, 130.8, 164.8, 196.0, 146.8, 146.8, 196.0, 174.6];
      const lead = [523.3, 659.3, 587.3, 784.0, 659.3, 523.3, 587.3, 392.0];
      let step = 0;
      this.musicTimer = setInterval(() => {
        if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        const bFreq = bass[step % bass.length];
        const lFreq = lead[step % lead.length];

        const bOsc = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        bOsc.type = 'triangle';
        bOsc.frequency.setValueAtTime(bFreq, now);
        bGain.gain.setValueAtTime(0.022, now);
        bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        bOsc.connect(bGain);
        bGain.connect(this.ctx.destination);
        bOsc.start(now);
        bOsc.stop(now + 0.2);

        if (step % 2 === 0) {
          const lOsc = this.ctx.createOscillator();
          const lGain = this.ctx.createGain();
          lOsc.type = 'square';
          lOsc.frequency.setValueAtTime(lFreq, now);
          lGain.gain.setValueAtTime(0.008, now);
          lGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
          lOsc.connect(lGain);
          lGain.connect(this.ctx.destination);
          lOsc.start(now);
          lOsc.stop(now + 0.14);
        }
        step++;
      }, 220);
    }

    _setupEngine() {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.value = 46;

      filter.type = 'lowpass';
      filter.frequency.value = 170;

      gain.gain.value = 0;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();

      this.engineOsc = osc;
      this.engineGain = gain;
    }

    setMuted(flag) {
      this.muted = flag;
      if (this.muted && this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
    }

    updateEngine(speedRatio, isBoosting, active) {
      if (!this.ctx || !this.engineOsc || !this.engineGain) return;
      const now = this.ctx.currentTime;
      if (!active || this.muted) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
        return;
      }
      const targetFreq = 44 + speedRatio * 58 + (isBoosting ? 24 : 0);
      const targetGain = 0.018 + speedRatio * 0.028 + (isBoosting ? 0.016 : 0);
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.05);
      this.engineGain.gain.setTargetAtTime(targetGain, now, 0.05);
    }

    playStar() {
      this._toneSequence([660, 880, 1174], 0.065, 'triangle', 0.09);
    }

    playBoostPad() {
      this._sweep(220, 620, 0.19, 'sawtooth', 0.06);
    }

    playCrateSmash() {
      this._noiseBurst(0.11, 0.11, 700);
      this._sweep(150, 55, 0.11, 'square', 0.07);
    }

    playWallThud(intensity) {
      const vol = Math.min(0.12, 0.03 + intensity * 0.08);
      this._sweep(110, 42, 0.09, 'triangle', vol);
    }

    playFinish() {
      this._toneSequence([523, 659, 784, 1046], 0.11, 'triangle', 0.11);
    }

    _sweep(fromHz, toHz, duration, type, volume) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fromHz, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    _toneSequence(notes, step, type, volume) {
      if (this.muted || !this.ctx) return;
      const start = this.ctx.currentTime;
      notes.forEach((hz, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const t = start + i * step;
        osc.type = type;
        osc.frequency.setValueAtTime(hz, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(volume, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + step * 1.45);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + step * 1.6);
      });
    }

    _noiseBurst(duration, volume, filterHz) {
      if (this.muted || !this.ctx) return;
      const sampleCount = Math.floor(this.ctx.sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterHz;

      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      source.start(now);
    }
  }

  /* --------------------------------------------------------------------------
     4. InputManager — Unified Keyboard & Touch Controls
     -------------------------------------------------------------------------- */
  class InputManager {
    constructor() {
      this.keys = new Set();
      this.touch = {
        up: false,
        down: false,
        left: false,
        right: false,
        boost: false,
      };
      this.onAction = null; // Callback for discrete shortcuts (restart, pause, mute, confirm)
      this._bindKeyboard();
      this._bindTouch();
    }

    _bindKeyboard() {
      const preventList = new Set([
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
      ]);

      window.addEventListener('keydown', (e) => {
        if (preventList.has(e.code)) e.preventDefault();
        const isFirstPress = !this.keys.has(e.code);
        this.keys.add(e.code);

        if (isFirstPress && this.onAction) {
          if (e.code === 'KeyR') this.onAction('restart');
          else if (e.code === 'KeyP' || e.code === 'Escape') this.onAction('pause');
          else if (e.code === 'KeyM') this.onAction('mute');
          else if (e.code === 'Enter') this.onAction('confirm');
        }
      });

      window.addEventListener('keyup', (e) => {
        this.keys.delete(e.code);
      });

      window.addEventListener('blur', () => {
        this.keys.clear();
        Object.keys(this.touch).forEach((k) => {
          this.touch[k] = false;
        });
      });
    }

    _bindTouch() {
      const container = document.getElementById('touchControls');
      if (!container) return;

      container.querySelectorAll('[data-control]').forEach((btn) => {
        const control = btn.dataset.control;
        const press = (e) => {
          e.preventDefault();
          this.touch[control] = true;
          btn.classList.add('active');
        };
        const release = (e) => {
          e.preventDefault();
          this.touch[control] = false;
          btn.classList.remove('active');
        };
        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointerleave', release);
        btn.addEventListener('pointercancel', release);
      });
    }

    getState() {
      return {
        up: this.keys.has('ArrowUp') || this.keys.has('KeyW') || this.touch.up,
        down: this.keys.has('ArrowDown') || this.keys.has('KeyS') || this.touch.down,
        left: this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.touch.left,
        right: this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touch.right,
        boost:
          this.keys.has('Space') ||
          this.keys.has('ShiftLeft') ||
          this.keys.has('ShiftRight') ||
          this.touch.boost,
      };
    }
  }

  /* --------------------------------------------------------------------------
     5. ParticleSystem — Lightweight Visual Juice
     -------------------------------------------------------------------------- */
  class ParticleSystem {
    constructor() {
      this.items = [];
    }

    clear() {
      this.items.length = 0;
    }

    spawn(opts) {
      this.items.push({
        x: opts.x,
        y: opts.y,
        vx: opts.vx || 0,
        vy: opts.vy || 0,
        size: opts.size || 4,
        grow: opts.grow || 0,
        life: opts.life || 0.4,
        maxLife: opts.life || 0.4,
        color: opts.color || '#d2b48c',
        drag: opts.drag ?? 3,
        shape: opts.shape || 'circle',
        angle: Math.random() * Math.PI * 2,
        spin: opts.spin || 0,
      });
      if (this.items.length > 260) {
        this.items.splice(0, this.items.length - 260);
      }
    }

    burstDust(x, y, angle, count, color) {
      for (let i = 0; i < count; i++) {
        const spread = angle + Math.PI + (Math.random() - 0.5) * 1.1;
        const speed = 25 + Math.random() * 65;
        this.spawn({
          x,
          y,
          vx: Math.cos(spread) * speed,
          vy: Math.sin(spread) * speed,
          size: 3 + Math.random() * 4,
          grow: 9,
          life: 0.28 + Math.random() * 0.24,
          color,
          drag: 4,
        });
      }
    }

    burstNitro(x, y, angle) {
      for (let i = 0; i < 2; i++) {
        const spread = angle + Math.PI + (Math.random() - 0.5) * 0.45;
        const speed = 90 + Math.random() * 90;
        this.spawn({
          x,
          y,
          vx: Math.cos(spread) * speed,
          vy: Math.sin(spread) * speed,
          size: 4 + Math.random() * 3.5,
          grow: -8,
          life: 0.16 + Math.random() * 0.12,
          color: Math.random() < 0.5 ? '#2ec4f1' : '#ffe66d',
          drag: 2,
        });
      }
    }

    burstStar(x, y) {
      for (let i = 0; i < 16; i++) {
        const a = (Math.PI * 2 * i) / 16 + Math.random() * 0.2;
        const spd = 65 + Math.random() * 115;
        this.spawn({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 3 + Math.random() * 3.5,
          life: 0.4 + Math.random() * 0.28,
          color: i % 2 === 0 ? '#ffd166' : '#ffffff',
          drag: 3.5,
          shape: 'rect',
          spin: (Math.random() - 0.5) * 12,
        });
      }
    }

    burstObstacle(x, y, type) {
      const palettes = {
        crate: ['#8c531c', '#e09a48', '#f2bd6d'],
        rock: ['#475569', '#94a3b8', '#cbd5e1'],
        barrier: ['#ff5714', '#ffffff', '#1e2530'],
      };
      const colors = palettes[type] || palettes.crate;
      const count = type === 'rock' ? 16 : 13;
      const spdMax = type === 'rock' ? 130 : 165;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * spdMax;
        this.spawn({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: (type === 'rock' ? 6 : 5) + Math.random() * 5,
          life: 0.35 + Math.random() * 0.35,
          color: colors[i % colors.length],
          drag: type === 'rock' ? 5.2 : 4.2,
          shape: type === 'rock' ? 'circle' : 'rect',
          spin: (Math.random() - 0.5) * 16,
        });
      }
    }

    burstConfetti(x, y) {
      const colors = ['#ffd166', '#ff4f17', '#2ec4f1', '#38d39f', '#ffffff'];
      for (let i = 0; i < 48; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 210;
        this.spawn({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 5 + Math.random() * 4,
          life: 0.9 + Math.random() * 0.65,
          color: colors[i % colors.length],
          drag: 2.2,
          shape: 'rect',
          spin: (Math.random() - 0.5) * 14,
        });
      }
    }

    update(dt) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const p = this.items[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.items.splice(i, 1);
          continue;
        }
        const damp = Math.max(0, 1 - p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.size = Math.max(0.5, p.size + p.grow * dt);
        p.angle += p.spin * dt;
      }
    }

    draw(ctx) {
      for (const p of this.items) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.shape === 'rect') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  /* --------------------------------------------------------------------------
     6. Maze — Level Loader & Offscreen Cached Arena Renderer
     -------------------------------------------------------------------------- */
  class Maze {
    constructor(levelData) {
      this.name = levelData.name;
      this.startAngle = levelData.startAngle || 0;
      this.rows = CONFIG.rows;
      this.cols = CONFIG.cols;
      this.ts = CONFIG.tileSize;
      this.tiles = [];
      this.stars = [];
      this.crates = [];
      this.boostPads = [];
      this.mudPits = [];
      this.coins = [];
      this.bonuses = [];
      this.powerups = [];
      this.repairs = [];
      this.bridges = [];
      this.traps = [];
      this.enemies = (levelData.enemies || []).map((e) => ({
        x1: e.c1 * this.ts + this.ts * 0.5,
        y1: e.r1 * this.ts + this.ts * 0.5,
        x2: e.c2 * this.ts + this.ts * 0.5,
        y2: e.r2 * this.ts + this.ts * 0.5,
        x: e.c1 * this.ts + this.ts * 0.5,
        y: e.r1 * this.ts + this.ts * 0.5,
        angle: 0,
        speed: e.speed || 1.2,
        phase: e.phase || 0,
        radius: 15,
      }));
      this.movingWalls = (levelData.movingWalls || []).map((w) => ({
        x1: w.c1 * this.ts,
        y1: w.r1 * this.ts,
        x2: w.c2 * this.ts,
        y2: w.r2 * this.ts,
        w: this.ts - 6,
        h: this.ts - 6,
        x: w.c1 * this.ts + 3,
        y: w.r1 * this.ts + 3,
        speed: w.speed || 1,
        phase: w.phase || 0,
      }));
      this.start = { x: this.ts * 1.5, y: this.ts * 1.5 };
      this.finish = { col: this.cols - 2, row: this.rows - 2, x: 0, y: 0 };

      this._parse(levelData.grid);
      this.staticCanvas = document.createElement('canvas');
      this.staticCanvas.width = CONFIG.logicalWidth;
      this.staticCanvas.height = CONFIG.logicalHeight;
      this._bakeStaticLayer();
    }

    _parse(grid) {
      for (let r = 0; r < this.rows; r++) {
        const row = [];
        const line = grid[r];
        for (let c = 0; c < this.cols; c++) {
          const ch = line[c] || '#';
          const cx = c * this.ts + this.ts * 0.5;
          const cy = r * this.ts + this.ts * 0.5;
          row.push(ch);

          if (ch === 'S') {
            this.start = { x: cx, y: cy };
          } else if (ch === 'F') {
            this.finish = { col: c, row: r, x: cx, y: cy };
          } else if (ch === '*') {
            this.stars.push({ x: cx, y: cy, collected: false, phase: c * 0.9 + r * 0.5 });
          } else if (ch === 'C') {
            this.crates.push({ col: c, row: r, x: cx, y: cy, type: 'crate', radius: 17, hp: 2, maxHp: 2, slowdown: 0.8, shake: 6, hitCooldown: 0, broken: false });
          } else if (ch === 'K') {
            this.crates.push({ col: c, row: r, x: cx, y: cy, type: 'rock', radius: 15, hp: 3, maxHp: 3, slowdown: 0.62, shake: 10, hitCooldown: 0, broken: false });
          } else if (ch === 'L') {
            this.crates.push({ col: c, row: r, x: cx, y: cy, type: 'barrier', radius: 14, hp: 1, maxHp: 1, slowdown: 0.92, shake: 3.5, hitCooldown: 0, broken: false });
          } else if (ch === 'X') {
            this.crates.push({ col: c, row: r, x: cx, y: cy, type: 'steel', radius: 18, hp: 4, maxHp: 4, slowdown: 0.5, shake: 12, hitCooldown: 0, broken: false });
          } else if (ch === 'B') {
            this.boostPads.push({ col: c, row: r, x: cx, y: cy, cooldown: 0 });
          } else if (ch === 'M') {
            this.mudPits.push({ col: c, row: r, x: cx, y: cy });
          } else if (ch === 'o') {
            this.coins.push({ x: cx, y: cy, collected: false, phase: c * 0.7 + r });
          } else if (ch === '$') {
            this.bonuses.push({ x: cx, y: cy, collected: false, phase: c * 1.1 });
          } else if (ch === 'P') {
            this.powerups.push({ x: cx, y: cy, collected: false, phase: r * 0.9 });
          } else if (ch === 'H') {
            this.repairs.push({ x: cx, y: cy, collected: false, phase: c * 0.6 });
          } else if (ch === '=') {
            this.bridges.push({ x: cx, y: cy, state: 'intact', timer: 0 });
          } else if (ch === 'T') {
            this.traps.push({ x: cx, y: cy, phase: (c + r) * 0.8, active: false });
          }
        }
        this.tiles.push(row);
      }
    }

    isWall(col, row) {
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return true;
      return this.tiles[row][col] === '#';
    }

    isMudAt(x, y) {
      const col = Math.floor(x / this.ts);
      const row = Math.floor(y / this.ts);
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
      return this.tiles[row][col] === 'M';
    }

    _bakeStaticLayer() {
      const ctx = this.staticCanvas.getContext('2d');
      const ts = this.ts;
      const p = CONFIG.palette;

      // 1. Warm sunny cartoon dirt track with soft alternating tiles
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const x = c * ts;
          const y = r * ts;
          ctx.fillStyle = (r + c) % 2 === 0 ? p.dirtBase : '#e8ac5c';
          ctx.fillRect(x, y, ts, ts);
        }
      }

      // 2. Cartoon dirt pebbles & sandy highlights
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 420; i++) {
        const px = rand() * CONFIG.logicalWidth;
        const py = rand() * CONFIG.logicalHeight;
        const rad = 1.5 + rand() * 3.2;
        ctx.fillStyle = rand() > 0.45 ? 'rgba(255, 245, 210, 0.35)' : 'rgba(168, 108, 42, 0.22)';
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Glossy cartoon mud puddles with dark ink outlines
      for (const m of this.mudPits) {
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.fillStyle = p.mudBase;
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 0, ts * 0.44, ts * 0.38, 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(-10, 8, ts * 0.24, ts * 0.2, -0.3, 0, Math.PI * 2);
        ctx.fill();

        // Glossy highlights & bubbles
        ctx.fillStyle = p.mudHighlight;
        ctx.beginPath();
        ctx.ellipse(-8, -8, 11, 4.5, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 245, 225, 0.5)';
        ctx.beginPath();
        ctx.arc(-12, -10, 3, 0, Math.PI * 2);
        ctx.arc(12, 8, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Clear START launch bay with directional arrow
      ctx.save();
      ctx.translate(this.start.x, this.start.y);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.roundRect(-24, -24, 48, 48, 9);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Directional arrow matching startAngle
      ctx.save();
      ctx.rotate(this.startAngle);
      ctx.fillStyle = '#2dd47a';
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(10, -8);
      ctx.lineTo(10, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = p.ink;
      ctx.font = '900 9px "Trebuchet MS", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('START', 0, -21);
      ctx.restore();

      // 5. Soft cartoon drop shadows under maze hedges/barriers
      ctx.fillStyle = 'rgba(30, 37, 48, 0.25)';
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.tiles[r][c] === '#') {
            ctx.beginPath();
            ctx.roundRect(c * ts + 4, r * ts + 7, ts, ts, 12);
            ctx.fill();
          }
        }
      }

      // 6. Chunky cartoon grassy maze walls with red/white racing curbs
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.tiles[r][c] !== '#') continue;
          const x = c * ts;
          const y = r * ts;

          // Dark ink outline base
          ctx.fillStyle = p.wallEdge;
          ctx.beginPath();
          ctx.roundRect(x + 1, y + 1, ts - 2, ts - 2, 10);
          ctx.fill();

          // Deeper green shrub side
          ctx.fillStyle = p.wallSide;
          ctx.beginPath();
          ctx.roundRect(x + 4, y + 4, ts - 8, ts - 8, 8);
          ctx.fill();

          // Bright sunny grass top
          ctx.fillStyle = p.wallTop;
          ctx.beginPath();
          ctx.roundRect(x + 4, y + 4, ts - 8, ts - 14, 7);
          ctx.fill();

          // Glossy highlight dot cluster
          ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.beginPath();
          ctx.arc(x + 16, y + 15, 5, 0, Math.PI * 2);
          ctx.arc(x + 28, y + 13, 3.2, 0, Math.PI * 2);
          ctx.fill();

          // Cute cartoon flower or racing tire stripe accent
          if ((r + c) % 3 === 0) {
            ctx.fillStyle = (r * 3 + c) % 2 === 0 ? '#ffe066' : '#ff6b6b';
            ctx.beginPath();
            ctx.arc(x + 42, y + 32, 3.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fffdf7';
            ctx.beginPath();
            ctx.arc(x + 42, y + 32, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }

          // Bright red/white racing curb bumper along exposed edges
          const drawEdgeStripe = (side) => {
            const count = 4;
            const seg = (ts - 12) / count;
            for (let i = 0; i < count; i++) {
              ctx.fillStyle = i % 2 === 0 ? p.stripeA : p.stripeB;
              if (side === 'top') ctx.fillRect(x + 6 + i * seg, y + 2, seg, 5);
              if (side === 'bottom') ctx.fillRect(x + 6 + i * seg, y + ts - 7, seg, 5);
              if (side === 'left') ctx.fillRect(x + 2, y + 6 + i * seg, 5, seg);
              if (side === 'right') ctx.fillRect(x + ts - 7, y + 6 + i * seg, 5, seg);
            }
          };

          if (r > 0 && this.tiles[r - 1][c] !== '#') drawEdgeStripe('top');
          if (r < this.rows - 1 && this.tiles[r + 1][c] !== '#') drawEdgeStripe('bottom');
          if (c > 0 && this.tiles[r][c - 1] !== '#') drawEdgeStripe('left');
          if (c < this.cols - 1 && this.tiles[r][c + 1] !== '#') drawEdgeStripe('right');
        }
      }
    }

    update(time, dt = 0.016) {
      for (const mw of this.movingWalls) {
        const t = 0.5 + 0.5 * Math.sin(time * mw.speed + mw.phase);
        mw.x = mw.x1 + (mw.x2 - mw.x1) * t + 3;
        mw.y = mw.y1 + (mw.y2 - mw.y1) * t + 3;
      }
      // Update patrolling enemy hazard vehicles
      for (const e of this.enemies) {
        const prevX = e.x;
        const prevY = e.y;
        const t = 0.5 + 0.5 * Math.sin(time * e.speed + e.phase);
        e.x = e.x1 + (e.x2 - e.x1) * t;
        e.y = e.y1 + (e.y2 - e.y1) * t;
        if (Math.hypot(e.x - prevX, e.y - prevY) > 0.01) {
          e.angle = Math.atan2(e.y - prevY, e.x - prevX);
        }
      }
      // Update periodic trap zones
      for (const tr of this.traps) {
        tr.active = Math.sin(time * 2.1 + tr.phase) > 0.25;
      }
      // Update collapsing bridges
      for (const br of this.bridges) {
        if (br.state === 'cracking') {
          br.timer -= dt;
          if (br.timer <= 0) {
            br.state = 'gone';
          }
        }
      }
    }

    drawStatic(ctx) {
      ctx.drawImage(this.staticCanvas, 0, 0);
    }

    drawDynamic(ctx, time) {
      // Boost pads (animated glowing chevrons)
      for (const pad of this.boostPads) {
        const pulse = 0.55 + Math.sin(time * 7) * 0.35;
        ctx.save();
        ctx.translate(pad.x, pad.y);
        ctx.fillStyle = 'rgba(16, 42, 58, 0.85)';
        ctx.beginPath();
        ctx.roundRect(-22, -22, 44, 44, 8);
        ctx.fill();
        ctx.strokeStyle = `rgba(46, 196, 241, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Three animated chevrons
        for (let i = -1; i <= 1; i++) {
          const offset = ((time * 36 + (i + 1) * 11) % 33) - 16.5;
          ctx.strokeStyle = `rgba(130, 232, 255, ${0.4 + pulse * 0.55})`;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(offset - 6, -9);
          ctx.lineTo(offset + 4, 0);
          ctx.lineTo(offset - 6, 9);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Breakable bridges / collapsing platforms
      for (const br of this.bridges) {
        ctx.save();
        ctx.translate(br.x, br.y);
        if (br.state === 'gone') {
          ctx.fillStyle = '#1e2530';
          ctx.beginPath();
          ctx.roundRect(-24, -24, 48, 48, 6);
          ctx.fill();
        } else if (obs.type === 'steel') {
          // Grounded shadow
          ctx.fillStyle = 'rgba(20, 28, 36, 0.35)';
          ctx.beginPath();
          ctx.roundRect(-18, -14, 40, 34, 5);
          ctx.fill();

          // Reinforced heavy steel barrier with yellow/black hazard stripes
          ctx.fillStyle = '#475569';
          ctx.strokeStyle = ink;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.roundRect(-19, -15, 38, 30, 5);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffd23f';
          ctx.fillRect(-15, -5, 30, 10);
          ctx.fillStyle = '#1e2530';
          ctx.fillRect(-9, -5, 6, 10);
          ctx.fillRect(3, -5, 6, 10);

          // Heavy corner rivets
          ctx.fillStyle = '#e2e8f0';
          for (const [rx, ry] of [[-14, -10], [14, -10], [-14, 10], [14, 10]]) {
            ctx.beginPath();
            ctx.arc(rx, ry, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const shake = br.state === 'cracking' ? (Math.sin(time * 40) * 2.5) : 0;
          ctx.translate(shake, 0);
          ctx.fillStyle = br.state === 'cracking' ? '#b45309' : '#d97706';
          ctx.strokeStyle = CONFIG.palette.ink;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.roundRect(-24, -22, 48, 44, 5);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 2;
          for (let py = -12; py <= 12; py += 12) {
            ctx.beginPath();
            ctx.moveTo(-22, py);
            ctx.lineTo(22, py);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Periodic hazard trap zones
      for (const tr of this.traps) {
        ctx.save();
        ctx.translate(tr.x, tr.y);
        ctx.fillStyle = tr.active ? '#ef4444' : '#475569';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(-21, -21, 42, 42, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = tr.active ? '#fef08a' : '#94a3b8';
        for (const [sx, sy] of [[-10, -10], [10, -10], [-10, 10], [10, 10], [0, 0]]) {
          ctx.beginPath();
          ctx.arc(sx, sy, tr.active ? 5 : 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Collectible coins
      for (const c of this.coins) {
        if (c.collected) continue;
        const bob = Math.sin(time * 5 + c.phase) * 2.5;
        ctx.save();
        ctx.translate(c.x, c.y + bob);
        ctx.fillStyle = '#ffd23f';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff9c4';
        ctx.beginPath();
        ctx.arc(-2.5, -2.5, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Hidden bonus gems ($)
      for (const b of this.bonuses) {
        if (b.collected) continue;
        const bob = Math.sin(time * 4 + b.phase) * 3;
        ctx.save();
        ctx.translate(b.x, b.y + bob);
        ctx.fillStyle = '#a855f7';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(11, 0);
        ctx.lineTo(0, 13);
        ctx.lineTo(-11, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e9d5ff';
        ctx.beginPath();
        ctx.arc(-2, -4, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Speed boost power-ups (P)
      for (const p of this.powerups) {
        if (p.collected) continue;
        const pulse = 1 + Math.sin(time * 6 + p.phase) * 0.1;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffe066';
        ctx.font = '900 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚡', 0, 1);
        ctx.restore();
      }

      // Repair wrench pickups (H)
      for (const rp of this.repairs) {
        if (rp.collected) continue;
        ctx.save();
        ctx.translate(rp.x, rp.y + Math.sin(time * 4 + rp.phase) * 2);
        ctx.fillStyle = '#22c55e';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-3, -7, 6, 14);
        ctx.fillRect(-7, -3, 14, 6);
        ctx.restore();
      }

      // Patrolling enemy hazard vehicles
      for (const e of this.enemies) {
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.angle);
        ctx.fillStyle = 'rgba(20, 28, 36, 0.3)';
        ctx.beginPath();
        ctx.roundRect(-18, -14, 38, 30, 6);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-13, -15, 10, 6);
        ctx.fillRect(3, -15, 10, 6);
        ctx.fillRect(-13, 9, 10, 6);
        ctx.fillRect(3, 9, 10, 6);
        ctx.fillStyle = '#7c3aed';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-16, -11, 32, 22, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = Math.sin(time * 12) > 0 ? '#ef4444' : '#fde047';
        ctx.beginPath();
        ctx.arc(-2, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Checkered finish arch tile
      this._drawFinish(ctx, time);

      // Shifting maze walls (animated purple & yellow cartoon sliding gates)
      for (const mw of this.movingWalls) {
        ctx.save();
        ctx.fillStyle = 'rgba(20, 28, 36, 0.32)';
        ctx.beginPath();
        ctx.roundRect(mw.x + 4, mw.y + 6, mw.w, mw.h, 9);
        ctx.fill();

        ctx.fillStyle = '#7c3aed';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(mw.x, mw.y, mw.w, mw.h, 9);
        ctx.fill();
        ctx.stroke();

        // Hazard diagonal stripe bar
        ctx.fillStyle = '#ffd23f';
        ctx.fillRect(mw.x + 6, mw.y + mw.h * 0.5 - 6, mw.w - 12, 12);
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(mw.x + 6, mw.y + mw.h * 0.5 - 6, mw.w - 12, 12);

        // Corner bolts
        ctx.fillStyle = '#e2e8f0';
        for (const [bx, by] of [[mw.x + 9, mw.y + 9], [mw.x + mw.w - 9, mw.y + 9], [mw.x + 9, mw.y + mw.h - 9], [mw.x + mw.w - 9, mw.y + mw.h - 9]]) {
          ctx.beginPath();
          ctx.arc(bx, by, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Destructible obstacles (wooden crates, rocks, lightweight barriers)
      for (const obs of this.crates) {
        if (obs.broken) {
          if (obs.breakAnim && obs.breakAnim > 0) {
            const p = 1 - obs.breakAnim / 0.22;
            ctx.save();
            ctx.translate(obs.x, obs.y);
            ctx.globalAlpha = 1 - p;
            ctx.strokeStyle = obs.type === 'rock' ? '#ffe066' : (obs.type === 'barrier' ? '#ff5714' : '#ffffff');
            ctx.lineWidth = 4 * (1 - p);
            ctx.beginPath();
            ctx.arc(0, 0, obs.radius * (0.7 + p * 1.4), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          continue;
        }
        ctx.save();
        ctx.translate(obs.x, obs.y);
        const ink = CONFIG.palette.ink;

        if (obs.type === 'rock') {
          // Grounded shadow
          ctx.fillStyle = 'rgba(20, 28, 36, 0.3)';
          ctx.beginPath();
          ctx.ellipse(3, 5, 16, 13, 0.15, 0, Math.PI * 2);
          ctx.fill();

          // Chunky cartoon boulder body
          ctx.fillStyle = '#7f8c9a';
          ctx.strokeStyle = ink;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(-14, 2);
          ctx.lineTo(-11, -11);
          ctx.lineTo(2, -15);
          ctx.lineTo(13, -9);
          ctx.lineTo(15, 4);
          ctx.lineTo(7, 13);
          ctx.lineTo(-7, 12);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Light top facet & dark lower facet
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.moveTo(-9, -8);
          ctx.lineTo(1, -12);
          ctx.lineTo(9, -6);
          ctx.lineTo(1, -1);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#52606d';
          ctx.beginPath();
          ctx.moveTo(-6, 9);
          ctx.lineTo(6, 10);
          ctx.lineTo(11, 3);
          ctx.lineTo(1, 2);
          ctx.closePath();
          ctx.fill();
        } else if (obs.type === 'barrier') {
          // Grounded shadow
          ctx.fillStyle = 'rgba(20, 28, 36, 0.25)';
          ctx.beginPath();
          ctx.roundRect(-19, -5, 40, 14, 4);
          ctx.fill();

          // Dark rubber feet
          ctx.fillStyle = '#1e2530';
          ctx.fillRect(-15, -9, 5, 18);
          ctx.fillRect(10, -9, 5, 18);

          // Bright orange & white striped lightweight barrier bar
          ctx.fillStyle = '#ff5714';
          ctx.strokeStyle = ink;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.roundRect(-19, -6, 38, 12, 4);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-11, -4.8, 6, 9.6);
          ctx.fillRect(5, -4.8, 6, 9.6);
        } else {
          // Wooden crate (default)
          ctx.fillStyle = 'rgba(20, 28, 36, 0.3)';
          ctx.beginPath();
          ctx.roundRect(-15, -13, 34, 34, 4);
          ctx.fill();

          ctx.fillStyle = CONFIG.palette.crate;
          ctx.strokeStyle = ink;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.roundRect(-17, -17, 34, 34, 4);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = CONFIG.palette.crateDark;
          ctx.lineWidth = 3.5;
          ctx.strokeRect(-13, -13, 26, 26);

          // Diagonal plank brace
          ctx.beginPath();
          ctx.moveTo(-12, -12);
          ctx.lineTo(12, 12);
          ctx.moveTo(12, -12);
          ctx.lineTo(-12, 12);
          ctx.stroke();

          // Corner nails
          ctx.fillStyle = '#fff3d6';
          for (const [nx, ny] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
            ctx.beginPath();
            ctx.arc(nx, ny, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Visible crack overlay & mini durability pips on damaged obstacles
        if (obs.hp < obs.maxHp) {
          ctx.strokeStyle = '#1e2530';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-6, -8);
          ctx.lineTo(0, -1);
          ctx.lineTo(-4, 7);
          ctx.moveTo(0, -1);
          ctx.lineTo(8, 3);
          ctx.stroke();

          // Tiny durability pip bar showing remaining HP
          const bw = obs.maxHp * 7;
          ctx.fillStyle = 'rgba(30, 37, 48, 0.8)';
          ctx.fillRect(-bw * 0.5 - 1, -24, bw + 2, 6);
          for (let i = 0; i < obs.maxHp; i++) {
            ctx.fillStyle = i < obs.hp ? '#4ade80' : '#475569';
            ctx.fillRect(-bw * 0.5 + i * 7 + 1, -23, 5, 4);
          }
        }
        ctx.restore();
      }

      // Collectible stars
      for (const star of this.stars) {
        if (star.collected) continue;
        const bob = Math.sin(time * 4 + star.phase) * 3;
        const scale = 1 + Math.sin(time * 5 + star.phase) * 0.08;
        ctx.save();
        ctx.translate(star.x, star.y + bob);
        ctx.scale(scale, scale);

        // Soft aura
        const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
        grad.addColorStop(0, 'rgba(255, 209, 102, 0.65)');
        grad.addColorStop(1, 'rgba(255, 159, 28, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();

        // 5-point star shape
        ctx.rotate(Math.sin(time * 2 + star.phase) * 0.18);
        this._drawStarPath(ctx, 0, 0, 5, 13, 6);
        ctx.fillStyle = CONFIG.palette.star;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff8dc';
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawFinish(ctx, time) {
      const f = this.finish;
      const ts = this.ts;
      const x0 = f.x - ts * 0.48;
      const y0 = f.y - ts * 0.48;
      const cells = 6;
      const cw = (ts * 0.96) / cells;

      ctx.save();
      for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#141920';
          ctx.fillRect(x0 + c * cw, y0 + r * cw, cw + 0.5, cw + 0.5);
        }
      }
      const glow = 0.65 + Math.sin(time * 6) * 0.35;
      ctx.strokeStyle = `rgba(255, 210, 63, ${glow})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(x0, y0, ts * 0.96, ts * 0.96);

      // Corner arch poles (cartoon red & gold)
      const poles = [
        [x0 + 3, y0 + 3],
        [x0 + ts * 0.96 - 3, y0 + 3],
      ];
      for (const [px, py] of poles) {
        ctx.fillStyle = '#ff4b3e';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Floating FINISH badge
      const bob = Math.sin(time * 4) * 2;
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = CONFIG.palette.ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(f.x - 24, y0 - 15 + bob, 48, 16, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = CONFIG.palette.ink;
      ctx.font = '900 9px "Trebuchet MS", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH', f.x, y0 - 6.5 + bob);
      ctx.restore();
    }

    _drawStarPath(ctx, cx, cy, spikes, outerR, innerR) {
      let rot = (Math.PI / 2) * 3;
      const step = Math.PI / spikes;
      ctx.beginPath();
      ctx.moveTo(cx, cy - outerR);
      for (let i = 0; i < spikes; i++) {
        ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
        rot += step;
        ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
        rot += step;
      }
      ctx.closePath();
    }
  }

  /* --------------------------------------------------------------------------
     7. MonsterTruck — Top-Down Physics, Collision Sliding & Rendering
     -------------------------------------------------------------------------- */
  class MonsterTruck {
    constructor(x, y, angle) {
      this.reset(x, y, angle);
    }

    reset(x, y, angle = 0) {
      this.x = x;
      this.y = y;
      this.vx = 0;
      this.vy = 0;
      this.angle = angle;
      this.steerVisual = 0;
      this.wheelSpin = 0;
      this.nitro = CONFIG.truck.nitroMax;
      this.boosting = false;
      this.inMud = false;
      this.dustTimer = 0;
      this.bouncePulse = 0;
      this.hp = 100;
      this.invuln = 0;
      this.turboTimer = 0;
      this.skids = [];
    }

    update(dt, input, maze, particles, audio, onShake) {
      const cfg = CONFIG.truck;
      this.inMud = maze.isMudAt(this.x, this.y);

      const throttle = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      // Smooth steering input with slight wheel inertia (feels weighty)
      const steerTarget = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      this.steerVisual += (steerTarget * 0.48 - this.steerVisual) * Math.min(1, dt * cfg.steerResponse);

      // Nitro state
      this.boosting = Boolean(input.boost && this.nitro > 1 && throttle >= 0);
      if (this.boosting) {
        this.nitro = Math.max(0, this.nitro - cfg.nitroDrain * dt);
      } else {
        this.nitro = Math.min(cfg.nitroMax, this.nitro + cfg.nitroRegen * dt);
      }

      // Forward & right unit vectors
      const fx = Math.cos(this.angle);
      const fy = Math.sin(this.angle);
      const rx = -fy;
      const ry = fx;

      let forwardVel = this.vx * fx + this.vy * fy;
      let lateralVel = this.vx * rx + this.vy * ry;

      // Torque-based acceleration & active braking for heavy momentum feel
      if (this.boosting) {
        forwardVel += cfg.boostAccel * dt;
      } else if (throttle > 0) {
        // Active brake if currently rolling backward
        forwardVel += (forwardVel < -10 ? cfg.brakeForce : cfg.accel) * dt;
      } else if (throttle < 0) {
        // Active brake if currently rolling forward
        forwardVel -= (forwardVel > 10 ? cfg.brakeForce : cfg.reverseAccel) * dt;
      }

      // Rolling friction (low drag keeps momentum gliding naturally)
      const dragFactor = this.inMud ? cfg.drag * 2.5 : cfg.drag;
      if (throttle === 0 && !this.boosting) {
        forwardVel *= Math.max(0, 1 - dragFactor * dt);
        if (Math.abs(forwardVel) < 3) forwardVel = 0;
      } else {
        forwardVel *= Math.max(0, 1 - dragFactor * 0.25 * dt);
      }

      // Clamp speed
      const mudMult = this.inMud ? cfg.mudFactor : 1;
      const maxFwd = (this.boosting ? cfg.boostSpeed : cfg.maxSpeed) * mudMult;
      const maxRev = cfg.maxReverse * mudMult;
      forwardVel = Math.max(-maxRev, Math.min(maxFwd, forwardVel));

      // Weighty steering (uses smoothed steer angle so turns feel solid)
      const speedAbs = Math.abs(forwardVel);
      const steerAuthority = Math.min(1, 0.3 + speedAbs / 135);
      const reverseDir = forwardVel < -12 ? -1 : 1;
      this.angle += (this.steerVisual / 0.48) * cfg.turnRate * steerAuthority * reverseDir * dt;

      // Lateral tire grip (reduces sideways sliding)
      const grip = this.inMud ? cfg.lateralGrip * 0.68 : cfg.lateralGrip;
      lateralVel *= Math.max(0, 1 - grip * dt);

      // Recombine world velocity
      const nfx = Math.cos(this.angle);
      const nfy = Math.sin(this.angle);
      const nrx = -nfy;
      const nry = nfx;
      this.vx = nfx * forwardVel + nrx * lateralVel;
      this.vy = nfy * forwardVel + nry * lateralVel;

      // Integrate position
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.wheelSpin += forwardVel * dt * 0.14;
      this.bouncePulse = Math.max(0, this.bouncePulse - dt * 4);

      // Resolve wall collisions (circle vs tile grid for smooth sliding)
      const wallImpact = this._resolveWallCollisions(maze);
      if (wallImpact > 75) {
        audio.playWallThud(wallImpact / 260);
        onShake(Math.min(5, wallImpact / 60));
        this.bouncePulse = 0.25;
      }

      // Fade & record tire skid marks during sharp turns or hard braking
      for (let i = this.skids.length - 1; i >= 0; i--) {
        this.skids[i].life -= dt;
        if (this.skids[i].life <= 0) this.skids.splice(i, 1);
      }
      const isDrifting = (Math.abs(lateralVel) > 22 && speedAbs > 65) || (throttle < 0 && forwardVel > 70);
      if (isDrifting) {
        const rearX = this.x - nfx * 13;
        const rearY = this.y - nfy * 13;
        this.skids.push({ x: rearX + nrx * 14, y: rearY + nry * 14, angle: this.angle, life: 1.6, maxLife: 1.6 });
        this.skids.push({ x: rearX - nrx * 14, y: rearY - nry * 14, angle: this.angle, life: 1.6, maxLife: 1.6 });
        if (this.skids.length > 140) this.skids.splice(0, this.skids.length - 140);
      }

      // Dust / Mud / Nitro particles
      this.dustTimer -= dt;
      if (this.dustTimer <= 0 && (speedAbs > 32 || this.boosting)) {
        const rearX = this.x - nfx * 16;
        const rearY = this.y - nfy * 16;
        if (this.boosting) {
          particles.burstNitro(rearX - nrx * 6, rearY - nry * 6, this.angle);
          particles.burstNitro(rearX + nrx * 6, rearY + nry * 6, this.angle);
        }
        const dirtColor = this.inMud ? '#4e331e' : 'rgba(218, 186, 142, 0.72)';
        particles.burstDust(rearX + nrx * 12, rearY + nry * 12, this.angle, 1, dirtColor);
        particles.burstDust(rearX - nrx * 12, rearY - nry * 12, this.angle, 1, dirtColor);
        this.dustTimer = this.boosting ? 0.032 : 0.055;
      }

      return speedAbs / cfg.boostSpeed;
    }

    _resolveWallCollisions(maze) {
      const r = CONFIG.truck.radius;
      const ts = maze.ts;
      const minC = Math.floor((this.x - r) / ts) - 1;
      const maxC = Math.floor((this.x + r) / ts) + 1;
      const minR = Math.floor((this.y - r) / ts) - 1;
      const maxR = Math.floor((this.y + r) / ts) + 1;
      let maxImpact = 0;

      for (let row = minR; row <= maxR; row++) {
        for (let col = minC; col <= maxC; col++) {
          if (!maze.isWall(col, row)) continue;

          const rx = col * ts;
          const ry = row * ts;
          const closestX = Math.max(rx, Math.min(this.x, rx + ts));
          const closestY = Math.max(ry, Math.min(this.y, ry + ts));
          const dx = this.x - closestX;
          const dy = this.y - closestY;
          const distSq = dx * dx + dy * dy;

          if (distSq < r * r) {
            const dist = Math.sqrt(distSq);
            let nx = 0;
            let ny = 0;
            let overlap = 0;

            if (dist > 0.0001) {
              nx = dx / dist;
              ny = dy / dist;
              overlap = r - dist;
        } else {
              // Fallback if center is strictly inside a tile
              const toLeft = Math.abs(this.x - rx);
              const toRight = Math.abs(rx + ts - this.x);
              const toTop = Math.abs(this.y - ry);
              const toBottom = Math.abs(ry + ts - this.y);
              const minD = Math.min(toLeft, toRight, toTop, toBottom);
              if (minD === toLeft) nx = -1;
              else if (minD === toRight) nx = 1;
              else if (minD === toTop) ny = -1;
              else ny = 1;
              overlap = r;
            }

            this.x += nx * overlap;
            this.y += ny * overlap;

            const vn = this.vx * nx + this.vy * ny;
            if (vn < 0) {
              maxImpact = Math.max(maxImpact, -vn);
              const bounce = 1 + CONFIG.truck.wallBounce;
              this.vx -= bounce * vn * nx;
              this.vy -= bounce * vn * ny;
            }
          }
        }
      }
      // Resolve collisions against animated shifting maze walls
      for (const mw of maze.movingWalls) {
        const closestX = Math.max(mw.x, Math.min(this.x, mw.x + mw.w));
        const closestY = Math.max(mw.y, Math.min(this.y, mw.y + mw.h));
        const dx = this.x - closestX;
        const dy = this.y - closestY;
        const distSq = dx * dx + dy * dy;
        if (distSq < r * r) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 0.0001 ? dx / dist : 0;
          const ny = dist > 0.0001 ? dy / dist : -1;
          const overlap = r - dist;
          this.x += nx * overlap;
          this.y += ny * overlap;
          const vn = this.vx * nx + this.vy * ny;
          if (vn < 0) {
            maxImpact = Math.max(maxImpact, -vn);
            const bounce = 1 + CONFIG.truck.wallBounce;
            this.vx -= bounce * vn * nx;
            this.vy -= bounce * vn * ny;
          }
        }
      }

      // Hard outer arena bounds safety clamp (prevents any tunneling on high-speed boosts)
      const minX = ts + r;
      const maxX = CONFIG.logicalWidth - ts - r;
      const minY = ts + r;
      const maxY = CONFIG.logicalHeight - ts - r;
      if (this.x < minX) { this.x = minX; if (this.vx < 0) this.vx *= -CONFIG.truck.wallBounce; }
      if (this.x > maxX) { this.x = maxX; if (this.vx > 0) this.vx *= -CONFIG.truck.wallBounce; }
      if (this.y < minY) { this.y = minY; if (this.vy < 0) this.vy *= -CONFIG.truck.wallBounce; }
      if (this.y > maxY) { this.y = maxY; if (this.vy > 0) this.vy *= -CONFIG.truck.wallBounce; }

      return maxImpact;
    }

    draw(ctx) {
      // Tire skid marks left on the dirt track
      for (const s of this.skids) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, (s.life / s.maxLife) * 0.38);
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.fillStyle = '#3b2817';
        ctx.fillRect(-5, -3.5, 10, 7);
        ctx.restore();
      }

      const ink = CONFIG.palette.ink;
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);

      const scale = 1 + this.bouncePulse * 0.14;
      ctx.scale(scale, scale);

      // 1. Grounded cartoon drop shadow (under oversized tires & lifted chassis)
      ctx.fillStyle = 'rgba(20, 28, 36, 0.34)';
      ctx.beginPath();
      ctx.roundRect(-24, -22, 50, 48, 10);
      ctx.fill();

      // 2. Heavy-duty suspension axles connecting the big wheels
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.fillRect(9, -19, 6, 38);
      ctx.strokeRect(9, -19, 6, 38);
      ctx.fillRect(-15, -19, 6, 38);
      ctx.strokeRect(-15, -19, 6, 38);

      // 3. Large protruding monster truck tires with visible treads & hubs
      const wheelOffsets = [
        { x: 12, y: -17.5, steer: this.steerVisual },
        { x: 12, y: 17.5, steer: this.steerVisual },
        { x: -12, y: -17.5, steer: 0 },
        { x: -12, y: 17.5, steer: 0 },
      ];
      for (const w of wheelOffsets) {
        ctx.save();
        ctx.translate(w.x, w.y);
        ctx.rotate(w.steer);

        // Thick outer knobby tire body
        ctx.fillStyle = '#1f2937';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(-10, -7, 20, 14, 4);
        ctx.fill();
        ctx.stroke();

        // Deep animated tire tread lugs
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2.2;
        const treadShift = ((this.wheelSpin % 5) + 5) % 5;
        for (let tx = -7 + treadShift * 0.8; tx <= 7; tx += 4.5) {
          ctx.beginPath();
          ctx.moveTo(tx, -6);
          ctx.lineTo(tx, 6);
          ctx.stroke();
        }

        // Visible bright rubber rim lip on outer sidewall
        ctx.fillStyle = '#ffe047';
        ctx.fillRect(-4, w.y < 0 ? -6.5 : 4.5, 8, 2);
        ctx.restore();
      }

      // 4. Aggressive front bullbar bumper & rear bumper
      ctx.fillStyle = '#94a3b8';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(18, -12, 6, 24, 3);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-23, -11, 5, 22, 2.5);
      ctx.fill();
      ctx.stroke();

      // 5. Powerful wide monster truck body shell (cherry red + ink outline)
      ctx.fillStyle = CONFIG.palette.truckBody;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(-20, -13, 40, 26, 6);
      ctx.fill();
      ctx.stroke();

      // Side fender flares for extra muscle
      ctx.fillStyle = '#d62828';
      ctx.beginPath();
      ctx.roundRect(4, -14.5, 13, 3, 1.5);
      ctx.roundRect(4, 11.5, 13, 3, 1.5);
      ctx.roundRect(-17, -14.5, 12, 3, 1.5);
      ctx.roundRect(-17, 11.5, 12, 3, 1.5);
      ctx.fill();

      // Bold sunny yellow twin racing stripes down the center
      ctx.fillStyle = CONFIG.palette.truckAccent;
      ctx.fillRect(-19, -4.5, 38, 9);
      ctx.fillStyle = '#ff9f1c';
      ctx.fillRect(-19, -1, 38, 2);

      // Glossy top-down paint highlight on hood
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.beginPath();
      ctx.roundRect(6, -10.5, 11, 4, 2);
      ctx.fill();

      // Raised chrome engine blower / air scoop on the hood
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(9, -4.2, 7.5, 8.4, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e2530';
      ctx.fillRect(14.5, -2.5, 1.8, 5);

      // 6. Truck bed with dark liner & roll-cage bars
      ctx.fillStyle = '#28313e';
      ctx.beginPath();
      ctx.roundRect(-18, -9.5, 9, 19, 2);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-17, -7);
      ctx.lineTo(-9, -7);
      ctx.moveTo(-17, 7);
      ctx.lineTo(-9, 7);
      ctx.stroke();

      // 7. Tinted cartoon windshield with shiny diagonal reflection
      ctx.fillStyle = '#56ccf2';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(1, -9.5, 7, 19, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(2.2, -7.5, 2, 7);

      // 8. Elevated cab roof with thick outline & bright roof light bar
      ctx.fillStyle = '#ff5e4d';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-9.5, -9.5, 11.5, 19, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = CONFIG.palette.truckAccent;
      ctx.fillRect(-8.5, -3.5, 9.5, 7);

      // Roof light bar
      ctx.fillStyle = '#fff9c4';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.fillRect(-0.5, -7.5, 3, 15);
      ctx.strokeRect(-0.5, -7.5, 3, 15);

      // 9. Bright headlights & red taillights
      ctx.fillStyle = '#fff9a6';
      ctx.fillRect(18, -10, 3, 5);
      ctx.fillRect(18, 5, 3, 5);
      ctx.fillStyle = '#ff2a2a';
      ctx.fillRect(-20.5, -9.5, 2.2, 4.5);
      ctx.fillRect(-20.5, 5, 2.2, 4.5);

      // 10. Dual chrome exhaust stacks
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-11, -7.5, 2.6, 0, Math.PI * 2);
      ctx.arc(-11, 7.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Nitro exhaust glow streaks while boosting
      if (this.boosting) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-23, -8);
        ctx.lineTo(-33, -5);
        ctx.moveTo(-23, 8);
        ctx.lineTo(-33, 5);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  /* --------------------------------------------------------------------------
     8. GameEngine — Main Loop, State Machine, UI Sync & Storage
     -------------------------------------------------------------------------- */
  class GameEngine {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.ctx = this.canvas.getContext('2d');
      this.audio = new AudioManager();
      this.input = new InputManager();
      this.particles = new ParticleSystem();

      this.state = 'TITLE'; // TITLE | PLAYING | PAUSED | LEVEL_CLEAR | VICTORY
      this.levelIndex = 0;
      this.maze = null;
      this.truck = null;

      this.levelTime = 0;
      this.totalTime = 0;
      this.totalStars = 0;
      this.bonusScore = 0;
      this.starsCollected = 0;
      this.clockTime = 0;
      this.shakeMag = 0;
      this.popups = [];
      this.tutorial = { step: 0, dismissed: false, timer: 0, smashed: false };
      this.lastFrame = 0;

      this.records = this._loadRecords();
      this._cacheUI();
      this._bindUI();
      this._setupResize();

      this.loadLevel(0, false);
      this._setOverlay('TITLE');
      this._syncHUD();

      this.input.onAction = (action) => this._handleShortcut(action);

      requestAnimationFrame((t) => {
        this.lastFrame = t;
        this._loop(t);
      });
    }

    _cacheUI() {
      this.ui = {
        level: document.getElementById('hudLevel'),
        timer: document.getElementById('hudTimer'),
        stars: document.getElementById('hudStars'),
        smash: document.getElementById('hudSmash'),
        smashPill: document.getElementById('hudSmashPill'),
        score: document.getElementById('hudScore'),
        hp: document.getElementById('hudHp'),
        nitro: document.getElementById('hudNitro'),
        trackName: document.getElementById('hudTrackName'),
        iconSoundOn: document.getElementById('iconSoundOn'),
        iconSoundOff: document.getElementById('iconSoundOff'),
        overlayTitle: document.getElementById('overlayTitle'),
        overlayPause: document.getElementById('overlayPause'),
        overlayClear: document.getElementById('overlayLevelClear'),
        overlayVictory: document.getElementById('overlayVictory'),
        clearSubtitle: document.getElementById('clearSubtitle'),
        clearScore: document.getElementById('clearScore'),
        clearTime: document.getElementById('clearTime'),
        clearBest: document.getElementById('clearBest'),
        clearStars: document.getElementById('clearStars'),
        victoryTime: document.getElementById('victoryTime'),
        victoryStars: document.getElementById('victoryStars'),
        tutorialBanner: document.getElementById('tutorialBanner'),
        tutorialStep: document.getElementById('tutorialStep'),
        tutorialText: document.getElementById('tutorialText'),
      };
    }

    _bindUI() {
      const bind = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
      };

      bind('btnPlay', () => {
        this.audio.unlock();
        this.totalTime = 0;
        this.totalStars = 0;
        this.loadLevel(0, true);
      });
      bind('btnMute', () => this.toggleMute());
      bind('btnRestart', () => {
        if (this.state === 'PLAYING' || this.state === 'PAUSED') {
          this.loadLevel(this.levelIndex, true);
        }
      });
      bind('btnPause', () => this.togglePause());
      bind('btnResume', () => this.resume());
      bind('btnPauseRestart', () => this.loadLevel(this.levelIndex, true));
      bind('btnPauseTitle', () => {
        this.state = 'TITLE';
        this.loadLevel(0, false);
        this._setOverlay('TITLE');
      });
      bind('btnNextLevel', () => {
        if (this.levelIndex + 1 < LEVELS.length) {
          this.loadLevel(this.levelIndex + 1, true);
        }
      });
      bind('btnClearReplay', () => this.loadLevel(this.levelIndex, true));
      bind('btnPlayAgain', () => {
        this.totalTime = 0;
        this.totalStars = 0;
        this.loadLevel(0, true);
      });
      bind('btnTutorialClose', () => {
        this.tutorial.dismissed = true;
        this._syncTutorial();
      });
    }

    _setupResize() {
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      const applyScale = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.viewW = window.innerWidth;
        this.viewH = window.innerHeight;
        this.canvas.width = Math.max(1, Math.floor(this.viewW * dpr));
        this.canvas.height = Math.max(1, Math.floor(this.viewH * dpr));
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      applyScale();
      window.addEventListener('resize', applyScale);
    }

    _loadRecords() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKey);
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    }

    _saveRecords() {
      try {
        localStorage.setItem(CONFIG.storageKey, JSON.stringify(this.records));
      } catch {
        // Ignore storage errors in restricted browsing contexts
      }
    }

    _handleShortcut(action) {
      if (action === 'mute') {
        this.toggleMute();
      } else if (action === 'restart') {
        if (this.state === 'PLAYING' || this.state === 'PAUSED' || this.state === 'LEVEL_CLEAR') {
          this.loadLevel(this.levelIndex, true);
        }
      } else if (action === 'pause') {
        if (this.state === 'PLAYING') this.pause();
        else if (this.state === 'PAUSED') this.resume();
      } else if (action === 'confirm') {
        if (this.state === 'TITLE') {
          this.audio.unlock();
          this.totalTime = 0;
          this.totalStars = 0;
          this.loadLevel(0, true);
        } else if (this.state === 'LEVEL_CLEAR') {
          if (this.levelIndex + 1 < LEVELS.length) this.loadLevel(this.levelIndex + 1, true);
        } else if (this.state === 'VICTORY') {
          this.totalTime = 0;
          this.totalStars = 0;
          this.loadLevel(0, true);
        }
      }
    }

    toggleMute() {
      this.audio.unlock();
      const nextMuted = !this.audio.muted;
      this.audio.setMuted(nextMuted);
      this.ui.iconSoundOn.classList.toggle('hidden', nextMuted);
      this.ui.iconSoundOff.classList.toggle('hidden', !nextMuted);
    }

    pause() {
      if (this.state !== 'PLAYING') return;
      this.state = 'PAUSED';
      this.audio.updateEngine(0, false, false);
      this._setOverlay('PAUSED');
    }

    resume() {
      if (this.state !== 'PAUSED') return;
      this.state = 'PLAYING';
      this._setOverlay(null);
    }

    togglePause() {
      if (this.state === 'PLAYING') this.pause();
      else if (this.state === 'PAUSED') this.resume();
    }

    loadLevel(index, startPlaying) {
      this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
      this.maze = new Maze(LEVELS[this.levelIndex]);
      this.truck = new MonsterTruck(
        this.maze.start.x,
        this.maze.start.y,
        this.maze.startAngle
      );
      this.particles.clear();
      this.popups = [];
      this.levelTime = 0;
      this.bonusScore = 0;
      this.tutorial = { step: 0, dismissed: false, timer: 0, smashed: false };
      this.starsCollected = 0;
      this.shakeMag = 0;

      if (startPlaying) {
        this.audio.unlock();
        this.state = 'PLAYING';
        this._setOverlay(null);
      }
      this._syncHUD();
    }

    _setOverlay(which) {
      this.ui.overlayTitle.classList.toggle('hidden', which !== 'TITLE');
      this.ui.overlayPause.classList.toggle('hidden', which !== 'PAUSED');
      this.ui.overlayClear.classList.toggle('hidden', which !== 'LEVEL_CLEAR');
      this.ui.overlayVictory.classList.toggle('hidden', which !== 'VICTORY');
    }

    _formatTime(sec) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      const whole = Math.floor(s);
      const tenths = Math.floor((s - whole) * 10);
      return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
    }

    _syncHUD() {
      const totalLevelStars = this.maze.stars.length;
      this.ui.level.textContent = `${this.levelIndex + 1} / ${LEVELS.length}`;
      this.ui.timer.textContent = this._formatTime(this.levelTime);
      this.ui.stars.textContent = `${this.starsCollected} / ${totalLevelStars}`;
      if (this.ui.smash) {
        const totalObs = this.maze.crates.length;
        const smashedObs = this.maze.crates.filter((o) => o.broken).length;
        this.ui.smash.textContent = `${smashedObs} / ${totalObs}`;
        if (this.ui.smashPill) {
          this.ui.smashPill.classList.toggle('done', totalObs > 0 && smashedObs === totalObs);
        }
      }
      this.ui.trackName.textContent = this.maze.name;

      const nitroPct = Math.round((this.truck.nitro / CONFIG.truck.nitroMax) * 100);
      this.ui.nitro.style.width = `${nitroPct}%`;
      this.ui.nitro.classList.toggle('low', nitroPct < 25);

      if (this.ui.score) {
        const smashedObs = this.maze.crates.filter((o) => o.broken).length;
        this.ui.score.textContent = String(this.bonusScore + this.starsCollected * 250 + smashedObs * 100);
      }
      if (this.ui.hp) {
        const hpPct = Math.max(0, Math.round(this.truck.hp));
        this.ui.hp.style.width = `${hpPct}%`;
        this.ui.hp.classList.toggle('mid', hpPct <= 60 && hpPct > 30);
        this.ui.hp.classList.toggle('low', hpPct <= 30);
      }
    }

    _checkInteractions(dt) {
      const tx = this.truck.x;
      const ty = this.truck.y;
      const r = CONFIG.truck.radius;

      // Collectible stars
      for (const star of this.maze.stars) {
        if (star.collected) continue;
        const dist = Math.hypot(tx - star.x, ty - star.y);
        if (dist < r + 15) {
          star.collected = true;
          this.starsCollected += 1;
          this.truck.nitro = Math.min(
            CONFIG.truck.nitroMax,
            this.truck.nitro + CONFIG.truck.nitroStarBonus
          );
          this.particles.burstStar(star.x, star.y);
          this.audio.playStar();
        }
      }

      // Destructible obstacles — momentum-based smashing!
      for (const obs of this.maze.crates) {
        if (obs.broken) continue;
        if (obs.hitCooldown > 0) obs.hitCooldown -= dt;
        const dx = tx - obs.x;
        const dy = ty - obs.y;
        const dist = Math.hypot(dx, dy);
        if (dist < r + obs.radius && obs.hitCooldown <= 0) {
          const impactSpeed = Math.hypot(this.truck.vx, this.truck.vy);
          const damage = (this.truck.boosting || impactSpeed >= 240) ? 3 : (impactSpeed >= 130 ? 2 : 1);
          obs.hp -= damage;
          obs.hitCooldown = 0.28;

          if (obs.hp <= 0) {
            obs.broken = true;
            obs.breakAnim = 0.22;
            this.tutorial.smashed = true;
            const speedBonus = Math.min(1.4, Math.max(0.75, impactSpeed / 220));
            this.truck.vx *= obs.slowdown;
            this.truck.vy *= obs.slowdown;
            this.shakeMag = Math.max(this.shakeMag, obs.shake * speedBonus);
            this.particles.burstObstacle(obs.x, obs.y, obs.type);
            this.audio.playCrateSmash();
            this._spawnPopup(
              obs.x,
              obs.y - 10,
              obs.type === 'rock' ? 'CRUSH!' : (damage >= 3 ? 'SMASH!' : 'POW!'),
              obs.type === 'rock' ? '#ffe066' : '#ffffff'
            );
        } else {
            // Partial impact: crack obstacle and push truck back slightly
            const nx = dist > 0.001 ? dx / dist : 1;
            const ny = dist > 0.001 ? dy / dist : 0;
            this.truck.x = obs.x + nx * (r + obs.radius + 1);
            this.truck.y = obs.y + ny * (r + obs.radius + 1);
            this.truck.vx = -this.truck.vx * 0.35;
            this.truck.vy = -this.truck.vy * 0.35;
            this.shakeMag = Math.max(this.shakeMag, 4);
            this.audio.playWallThud(0.6);
            this._spawnPopup(obs.x, obs.y - 10, 'CRACK!', '#ffb703');
          }
        }
      }

      // Boost pads
      for (const pad of this.maze.boostPads) {
        if (pad.cooldown > 0) pad.cooldown -= dt;
        const dist = Math.hypot(tx - pad.x, ty - pad.y);
        if (dist < r + 14 && pad.cooldown <= 0) {
          pad.cooldown = 0.55;
          const fx = Math.cos(this.truck.angle);
          const fy = Math.sin(this.truck.angle);
          this.truck.vx = fx * CONFIG.truck.padImpulse;
          this.truck.vy = fy * CONFIG.truck.padImpulse;
          this.truck.nitro = Math.min(CONFIG.truck.nitroMax, this.truck.nitro + 35);
          this.particles.burstNitro(pad.x, pad.y, this.truck.angle);
          this.audio.playBoostPad();
          this.shakeMag = Math.max(this.shakeMag, 3.5);
        }
      }

      // Collectible coins (+50)
      for (const c of this.maze.coins) {
        if (c.collected) continue;
        if (Math.hypot(tx - c.x, ty - c.y) < r + 12) {
          c.collected = true;
          this.bonusScore += 50;
          this.audio.playStar();
          this._spawnPopup(c.x, c.y - 8, '+50', '#ffe066');
        }
      }

      // Hidden bonus rewards (+300 + full nitro)
      for (const b of this.maze.bonuses) {
        if (b.collected) continue;
        if (Math.hypot(tx - b.x, ty - b.y) < r + 14) {
          b.collected = true;
          this.bonusScore += 300;
          this.truck.nitro = CONFIG.truck.nitroMax;
          this.particles.burstStar(b.x, b.y);
          this.audio.playStar();
          this._spawnPopup(b.x, b.y - 10, '+300!', '#d8b4fe');
        }
      }

      // Speed boost power-ups
      for (const p of this.maze.powerups) {
        if (p.collected) continue;
        if (Math.hypot(tx - p.x, ty - p.y) < r + 14) {
          p.collected = true;
          this.truck.nitro = CONFIG.truck.nitroMax;
          this.truck.turboTimer = 4;
          this.audio.playBoostPad();
          this._spawnPopup(p.x, p.y - 10, 'TURBO!', '#38bdf8');
        }
      }

      // Repair wrench pickups (+40 HP)
      for (const rp of this.maze.repairs) {
        if (rp.collected) continue;
        if (Math.hypot(tx - rp.x, ty - rp.y) < r + 14) {
          rp.collected = true;
          this.truck.hp = Math.min(100, this.truck.hp + 40);
          this.audio.playStar();
          this._spawnPopup(rp.x, rp.y - 10, 'REPAIR!', '#4ade80');
        }
      }

      // Breakable bridges
      for (const br of this.maze.bridges) {
        if (br.state === 'intact' && Math.hypot(tx - br.x, ty - br.y) < r + 16) {
          br.state = 'cracking';
          br.timer = 0.65;
          this._spawnPopup(br.x, br.y - 10, 'CRACK!', '#fbbf24');
        }
      }

      // Vehicle damage helper (enemy vehicles & active trap zones)
      const takeDamage = (amt, sx, sy, label) => {
        if (this.truck.invuln > 0) return;
        this.truck.hp = Math.max(0, this.truck.hp - amt);
        this.truck.invuln = 1.1;
        this.shakeMag = Math.max(this.shakeMag, 8);
        this.audio.playWallThud(1);
        this._spawnPopup(sx, sy - 12, label, '#ff6b6b');
        if (this.truck.hp <= 0) {
          this.loadLevel(this.levelIndex, true);
        }
      };

      for (const e of this.maze.enemies) {
        if (Math.hypot(tx - e.x, ty - e.y) < r + e.radius) {
          this.truck.vx = -this.truck.vx * 0.65;
          this.truck.vy = -this.truck.vy * 0.65;
          takeDamage(25, tx, ty, 'OUCH!');
        }
      }

      for (const tr of this.maze.traps) {
        if (tr.active && Math.hypot(tx - tr.x, ty - tr.y) < r + 14) {
          takeDamage(20, tx, ty, 'TRAP!');
        }
      }

      // Check finish tile
      const distFinish = Math.hypot(tx - this.maze.finish.x, ty - this.maze.finish.y);
      if (distFinish < r + 14) {
        this._completeLevel();
      }
    }

    _completeLevel() {
      this.audio.playFinish();
      this.audio.updateEngine(0, false, false);
      this.particles.burstConfetti(this.maze.finish.x, this.maze.finish.y);

      const levelKey = `lvl_${this.levelIndex}`;
      const prevBest = this.records[levelKey];
      if (prevBest === undefined || this.levelTime < prevBest) {
        this.records[levelKey] = this.levelTime;
        this._saveRecords();
      }
      const bestTime = this.records[levelKey];

      this.totalTime += this.levelTime;
      this.totalStars += this.starsCollected;

      if (this.levelIndex + 1 < LEVELS.length) {
        const smashedObs = this.maze.crates.filter((o) => o.broken).length;
        const timeBonus = Math.max(0, Math.round((60 - this.levelTime) * 15));
        const stageScore = this.bonusScore + this.starsCollected * 250 + smashedObs * 100 + timeBonus;
        this.state = 'LEVEL_CLEAR';
        this.ui.clearSubtitle.textContent = `STAGE ${this.levelIndex + 1} CLEARED`;
        if (this.ui.clearScore) this.ui.clearScore.textContent = String(stageScore);
        this.ui.clearTime.textContent = this._formatTime(this.levelTime);
        this.ui.clearBest.textContent = this._formatTime(bestTime);
        this.ui.clearStars.textContent = `${this.starsCollected} / ${this.maze.stars.length}`;
        this._setOverlay('LEVEL_CLEAR');
      } else {
        const allStars = LEVELS.reduce(
          (sum, lvl) => sum + lvl.grid.join('').split('*').length - 1,
          0
        );
        this.state = 'VICTORY';
        this.ui.victoryTime.textContent = this._formatTime(this.totalTime);
        this.ui.victoryStars.textContent = `${this.totalStars} / ${allStars}`;
        this._setOverlay('VICTORY');
      }
    }

    _spawnPopup(x, y, text, color) {
      this.popups.push({ x, y, text, color, life: 0.65, maxLife: 0.65 });
    }

    _syncTutorial(inputState, dt) {
      const banner = this.ui.tutorialBanner;
      if (!banner) return;
      const show = this.levelIndex === 0 && this.state === 'PLAYING' && !this.tutorial.dismissed && this.tutorial.step < 4;
      banner.classList.toggle('hidden', !show);
      if (!show || !inputState) return;

      if (this.tutorial.step === 0) {
        this.ui.tutorialStep.textContent = 'STEP 1 / 3';
        this.ui.tutorialText.innerHTML = 'Press <kbd>W</kbd> / <kbd>↑</kbd> to drive forward, <kbd>S</kbd> / <kbd>↓</kbd> to reverse!';
        if (inputState.up || inputState.down) {
          this.tutorial.timer += dt;
          if (this.tutorial.timer > 0.65) { this.tutorial.step = 1; this.tutorial.timer = 0; }
        }
      } else if (this.tutorial.step === 1) {
        this.ui.tutorialStep.textContent = 'STEP 2 / 3';
        this.ui.tutorialText.innerHTML = 'Press <kbd>A</kbd> / <kbd>←</kbd> and <kbd>D</kbd> / <kbd>→</kbd> to steer around turns!';
        if (inputState.left || inputState.right) {
          this.tutorial.timer += dt;
          if (this.tutorial.timer > 0.55) { this.tutorial.step = 2; this.tutorial.timer = 0; }
        }
      } else if (this.tutorial.step === 2) {
        this.ui.tutorialStep.textContent = 'STEP 3 / 3';
        this.ui.tutorialText.innerHTML = 'Hold <kbd>SPACE</kbd> (Nitro) to build speed and <b>SMASH</b> crates & rocks!';
        if (inputState.boost || this.tutorial.smashed) {
          this.tutorial.step = 3;
          this.tutorial.timer = 0;
        }
      } else if (this.tutorial.step === 3) {
        this.ui.tutorialStep.textContent = 'GO!';
        this.ui.tutorialText.innerHTML = 'Awesome! Collect stars and race to the checkered <b>FINISH</b>!';
        this.tutorial.timer += dt;
        if (this.tutorial.timer > 3.5) {
          this.tutorial.step = 4;
          banner.classList.add('hidden');
        }
      }
    }

    _update(dt) {
      this.clockTime += dt;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 18);
      if (this.maze) this.maze.update(this.clockTime, dt);
      if (this.truck) {
        if (this.truck.invuln > 0) this.truck.invuln = Math.max(0, this.truck.invuln - dt);
        if (this.truck.turboTimer > 0) {
          this.truck.turboTimer = Math.max(0, this.truck.turboTimer - dt);
          this.truck.nitro = CONFIG.truck.nitroMax;
        }
      }

      for (const obs of this.maze.crates) {
        if (obs.breakAnim && obs.breakAnim > 0) {
          obs.breakAnim = Math.max(0, obs.breakAnim - dt);
        }
      }

      for (let i = this.popups.length - 1; i >= 0; i--) {
        const p = this.popups[i];
        p.life -= dt;
        p.y -= 36 * dt;
        if (p.life <= 0) this.popups.splice(i, 1);
      }

      if (this.state === 'PLAYING') {
        this.levelTime += dt;
        const inputState = this.input.getState();
        const speedRatio = this.truck.update(
          dt,
          inputState,
          this.maze,
          this.particles,
          this.audio,
          (amount) => {
            this.shakeMag = Math.max(this.shakeMag, amount);
          }
        );
        this.audio.updateEngine(speedRatio, this.truck.boosting, true);
        this._checkInteractions(dt);
        this._syncTutorial(inputState, dt);
        this.particles.update(dt);
        this._syncHUD();
      } else {
        this.audio.updateEngine(0, false, false);
        this._syncTutorial(null, dt);
        // Keep confetti and star idle animations alive on overlays
        this.particles.update(dt);
      }
    }

    _drawCartoonBackdrop(ctx, w, h, time) {
      // Sunny cartoon meadow base
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, '#7ce85a');
      grad.addColorStop(0.65, '#52c43f');
      grad.addColorStop(1, '#349830');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Playful diagonal sunlit grass stripes
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      const stripeW = 54;
      for (let x = -h; x < w + h; x += stripeW * 2) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + stripeW, 0);
        ctx.lineTo(x + stripeW - h * 0.35, h);
        ctx.lineTo(x - h * 0.35, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Decorative cartoon pine trees & bunting around the edges
      const sway = Math.sin(time * 2.2) * 3;
      const trees = [
        [w * 0.05, h * 0.18, 22], [w * 0.07, h * 0.42, 26], [w * 0.04, h * 0.72, 24],
        [w * 0.94, h * 0.22, 25], [w * 0.96, h * 0.5, 22], [w * 0.93, h * 0.78, 26],
      ];
      for (const [tx, ty, tr] of trees) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.fillStyle = 'rgba(22, 60, 20, 0.22)';
        ctx.beginPath();
        ctx.ellipse(5, 8, tr, tr * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2d8a32';
        ctx.strokeStyle = '#1e2530';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sway * 0.4, 0, tr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5ee053';
        ctx.beginPath();
        ctx.arc(-tr * 0.25 + sway * 0.6, -tr * 0.22, tr * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _render() {
      const ctx = this.ctx;
      const vw = this.viewW || CONFIG.logicalWidth;
      const vh = this.viewH || CONFIG.logicalHeight;

      ctx.save();
      this._drawCartoonBackdrop(ctx, vw, vh, this.clockTime);

      // Fit maze cleanly inside viewport with breathing room for floating HUD
      const padX = 28;
      const padTop = 74;
      const padBottom = 38;
      const availW = Math.max(240, vw - padX * 2);
      const availH = Math.max(180, vh - padTop - padBottom);
      const scale = Math.min(availW / CONFIG.logicalWidth, availH / CONFIG.logicalHeight);
      const drawW = CONFIG.logicalWidth * scale;
      const drawH = CONFIG.logicalHeight * scale;
      const ox = (vw - drawW) * 0.5;
      const oy = padTop + (availH - drawH) * 0.5;

      // Chunky cartoon board frame shadow + bold ink border around the maze arena
      ctx.save();
      ctx.fillStyle = 'rgba(20, 40, 20, 0.35)';
      ctx.beginPath();
      ctx.roundRect(ox - 8 + 6, oy - 8 + 10, drawW + 16, drawH + 16, 20);
      ctx.fill();
      ctx.fillStyle = '#ffe066';
      ctx.strokeStyle = CONFIG.palette.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(ox - 8, oy - 8, drawW + 16, drawH + 16, 18);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Clip & transform into logical 960x600 maze coordinates
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(ox, oy, drawW, drawH, 12);
      ctx.clip();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      if (this.shakeMag > 0.1) {
        const sx = (Math.random() - 0.5) * this.shakeMag * 2;
        const sy = (Math.random() - 0.5) * this.shakeMag * 2;
        ctx.translate(sx, sy);
      }

      this.maze.drawStatic(ctx);
      this.maze.drawDynamic(ctx, this.clockTime);
      this.particles.draw(ctx);
      this.truck.draw(ctx);

      // Cartoon floating impact popups (SMASH!, CRUSH!, CRACK!)
      for (const p of this.popups) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '900 15px "Trebuchet MS", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = CONFIG.palette.ink;
        ctx.lineWidth = 4;
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      }

      ctx.restore();
      ctx.restore();
    }

    _loop(timestamp) {
      const dt = Math.min(CONFIG.maxDt, Math.max(0, (timestamp - this.lastFrame) / 1000));
      this.lastFrame = timestamp;

      this._update(dt);
      this._render();

      requestAnimationFrame((t) => this._loop(t));
    }
  }

  // Boot the game once DOM is ready
  window.addEventListener('DOMContentLoaded', () => {
    window.monsterTruckMaze = new GameEngine();
  });
})();
