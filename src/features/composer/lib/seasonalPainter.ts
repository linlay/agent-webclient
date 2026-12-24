/*!
 * Canvas renderer adapted from Seasonal Touches 1.0.0, YttriumWillow.
 * https://github.com/YttriumWillow/agent-seasonal-animation
 * Adapted particle simulation, drift and frost. React owns
 * the elements, input, sizing, accessibility, settings and animation loop.
 *
 * MIT License
 *
 * Copyright (c) 2026 YttriumWillow
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { seasonArt, stamp, type Season } from "./seasonalArtwork";
export type { Season };

type Pen = CanvasRenderingContext2D;
type Particle = {
  x: number; y: number; size: number; alpha: number; speed: number;
  phase: number; angle: number; spin: number; shape: "small" | "medium" | "accent";
  perch: number;
};
type Puff = { x: number; y: number; vx: number; vy: number; size: number; life: number; ttl: number };

const TAU = 2 * Math.PI;
const unit = (v: number) => Math.max(0, Math.min(1, v));
const palettes = {
  spring: { count: 36, drift: ["#fff1f7", "#fa7ba5"], light: "#cf3d72", dark: "#ffb6cf", tint: "#fc74a5" },
  summer: { count: 28, drift: ["#fcffc7", "#72bf78"], light: "#418851", dark: "#d8fd72", tint: "#9ad657" },
  autumn: { count: 27, drift: ["#ffdd81", "#e97c26"], light: "#bb541b", dark: "#ffb864", tint: "#f89a29" },
  winter: { count: 58, drift: ["#ffffff", "#89caff"], light: "#337ac7", dark: "#dcf7ff", tint: "#70baff" },
};

function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A single path per branch keeps the feathery frost crisp on a high DPI screen.
function fern(ctx: Pen, x: number, y: number, angle: number, length: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = "round";
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(length, 0);
  for (let i = 1; i <= 6; i++) {
    const d = length * i / 8;
    const arm = (length - d) * 0.38;
    for (const side of [-1, 1]) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + arm, side * arm);
      if (arm > 4) {
        ctx.moveTo(d + arm * 0.48, side * arm * 0.48);
        ctx.lineTo(d + arm * 0.48, side * arm * 0.92);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

export class SeasonalPainter {
  private readonly rand = prng(99165);
  private readonly art: ReturnType<typeof seasonArt>;
  private readonly palette: typeof palettes[Season];
  private readonly ink: string;
  private width = 0;
  private height = 0;
  private ground = 0;
  private radius = 0;
  private time = 0;
  private growth: number;
  private target: number;
  private lastPuff = -1;
  private readonly particles: Particle[] = [];
  private readonly puffs: Puff[] = [];
  private readonly resting: Particle[] = [];
  private depth = new Float32Array(0);
  private base = new Float32Array(0);
  private cap = new Float32Array(0);
  private ridge?: Path2D;
  private fill!: CanvasGradient;
  private nextRecovery = 0;

  constructor(private sky: Pen, private card: Pen, private season: Season,
    private dark: boolean, private length: number) {
    this.art = seasonArt(season, dark);
    this.palette = palettes[season];
    this.ink = dark ? this.palette.dark : this.palette.light;
    this.growth = this.target = this.growthFor(length);
  }

  private growthFor(length: number) {
    return 1 - unit(length / 24) * 0.88;
  }

  resize(width: number, height: number, radius: number, above: number) {
    this.height = height;
    if (this.width !== width || this.radius !== radius || this.ground !== above) {
      this.width = width;
      this.radius = radius;
      this.ground = above;
      this.resetRidge();
      this.particles.length = this.puffs.length = this.resting.length = 0;
      const count = Math.round(this.palette.count * Math.max(0.42, width / 800));
      for (let i = 0; i < count; i++) {
        // Spread the first frame across the full composer even at a narrow width.
        const p = this.spawn(i);
        p.x = (i + this.rand()) * width / count;
        p.y = 8 + this.rand() * (above - 19);
        this.particles.push(p);
      }
      if (this.season === "spring" || this.season === "autumn") {
        for (let x = 28; x < width - 18; x += 21 + this.rand() * 35) {
          const petal = this.spawn(1);
          this.resting.push({ ...petal, x: Math.round(x), angle: 1.2 + this.rand() * 0.7, size: 4 + this.rand() * 3 });
        }
      }
    }
    this.paintCard();
    this.paintSky();
  }

  private resetRidge() {
    const { width, radius, season, ground } = this;
    this.ridge = undefined;
    this.base = new Float32Array(width);
    this.depth = new Float32Array(width);
    this.cap = new Float32Array(width);
    const height = season === "winter" ? 11 : season === "summer" ? 1.1 : 3.5;
    this.fill = this.sky.createLinearGradient(0, ground - height * 0.7, 0, ground + 1);
    this.fill.addColorStop(0, this.palette.drift[0]);
    this.fill.addColorStop(1, this.palette.drift[1]);
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x, width - 1 - x);
      const dx = Math.max(0, radius - edge);
      this.base[x] = ground + radius - Math.sqrt(Math.max(0, radius * radius - dx * dx));
      const wind = 0.72 + 0.22 * Math.sin(x * 0.046) + 0.11 * Math.sin(x * 0.12 + 2) + 0.035 * Math.sin(x * 0.41);
      this.cap[x] = height * wind * unit((edge + 1) / (radius + 9));
      this.depth[x] = this.cap[x] * 0.68;
    }
  }

  private spawn(i: number): Particle {
    const rand = this.rand;
    const phase = rand() * TAU;
    const summer = this.season === "summer";
    const winter = this.season === "winter";
    const near = i % (winter ? 7 : 5) === 0;
    const shape = near ? (summer ? "medium" : "accent") : winter || summer || i % 2 ? "small" : "medium";
    const size = summer ? 10 + rand() * 9 : near ? 7.4 + rand() * 3.8
      : winter ? 2.4 + rand() * 3.1 : this.season === "autumn" ? 5.8 + rand() * 4.4 : 4.8 + rand() * 3.5;
    return {
      x: rand() * this.width, y: -size, size, shape,
      alpha: near ? 0.97 : 0.63 + rand() * 0.35,
      speed: (near ? 25 : 13) + 17 * rand(),
      angle: rand() * TAU, phase, spin: (rand() - 0.5) * 2.6, perch: 0,
    };
  }

  updateText(length: number, animate: boolean) {
    const clearing = length === 0;
    if (this.length === length) return;
    this.length = length;
    this.target = this.growthFor(length);
    if (!this.width) return;
    if (!animate) {
      this.growth = this.target;
      this.paintCard();
      return;
    }
    if (!clearing && this.time - this.lastPuff < 0.1) return;
    this.lastPuff = this.time;
    // Melt some of the ridge on each keystroke without erasing the entire edge.
    const scale = clearing ? 0.06 : 0.81;
    for (let i = 0; i < this.width; i++) this.depth[i] *= scale;
    this.ridge = undefined;
    this.resting.length = Math.floor(this.resting.length * scale);
    for (const p of this.particles) {
      if (p.perch > 0 && (clearing || this.rand() < 0.45)) p.perch = -1;
    }
    for (let i = 0; i < (clearing ? 22 : 4) && this.puffs.length < 56; i++) {
      const x = Math.floor(this.rand() * this.width);
      this.puffs.push({ x, y: this.base[x] - 2, vx: (this.rand() - 0.5) * 84,
        vy: -(19 + this.rand() * (clearing ? 62 : 31)), size: 2.5 + this.rand() * 3,
        life: 0, ttl: 0.65 + this.rand() * 0.55 });
    }
  }

  private fly(p: Particle, dt: number) {
    const phase = this.time + p.phase;
    if (p.perch > 0) {
      p.perch -= dt;
      if (p.perch <= 0) p.perch = -1;
      return;
    }
    const takeoff = p.perch < 0;
    if (takeoff) p.perch = Math.min(0, p.perch + dt);
    p.x = (p.x + dt * (Math.sin(phase * 1.4) * 18 + Math.cos(phase * 0.55) * 10) + this.width) % this.width;
    p.y += dt * (takeoff ? -38 : Math.cos(phase * 1.6) * 17 + Math.sin(phase * 0.63) * 8);
    p.y = Math.max(10, p.y);
    if (p.y >= this.ground - 4) {
      p.y = this.ground - 4;
      p.perch = 0.45 + this.rand() * 1.5;
    }
  }

  private fall(p: Particle, i: number, dt: number) {
    p.x += (Math.sin(this.time * 1.45 + p.phase) * (this.season === "winter" ? 9 : 19)
      + Math.sin(this.time * 0.52) * 12) * dt;
    p.y += p.speed * dt * (1 + (this.season === "winter" ? 0.09 : 0.34) * Math.cos(p.angle * 2));
    p.angle += p.spin * dt;
    const column = Math.floor(p.x);
    if (column >= 0 && column < this.width && p.y >= this.base[column] - this.depth[column]) {
      for (let j = Math.max(0, column - 6); j <= Math.min(this.width - 1, column + 6); j++) {
        const addition = 0.24 * p.size * Math.exp(-((column - j) ** 2) / 12);
        this.depth[j] = Math.min(this.cap[j], this.depth[j] + addition);
      }
      this.ridge = undefined;
      if (this.season !== "winter" && this.rand() < 0.43) {
        if (this.resting.length >= Math.ceil(this.width / 22)) this.resting.shift();
        this.resting.push({ ...p, x: column, size: p.size * 0.85 });
      }
      this.particles[i] = this.spawn(i);
    } else if (p.y > this.ground + 8 || p.x < -12 || p.x > this.width + 12) {
      this.particles[i] = this.spawn(i);
    }
  }

  frame(dt: number) {
    if (!this.width) return;
    this.time += dt;
    // A cleared draft should visibly recover in seconds, even in summer
    // when hovering fireflies never deposit material on the edge.
    if (!this.length && this.lastPuff >= 0 && this.time >= this.nextRecovery && this.time - this.lastPuff < 6) {
      this.nextRecovery = this.time + 0.09;
      for (let x = 0; x < this.width; x++) {
        this.depth[x] += Math.max(0, this.cap[x] * 0.68 - this.depth[x]) * 0.08;
      }
      this.ridge = undefined;
    }
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (this.season === "summer") this.fly(p, dt);
      else this.fall(p, i, dt);
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life += dt;
      if (p.life >= p.ttl) { this.puffs.splice(i, 1); continue; }
      p.vy += 102 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    const diff = this.target - this.growth;
    if (diff) {
      this.growth = Math.abs(diff) < 0.004 ? this.target : this.growth + diff * Math.min(1, dt * (diff > 0 ? 1.5 : 4));
      this.paintCard();
    }
    this.paintSky();
  }

  private paintSky() {
    const { sky: ctx, width, ground, radius, art, season } = this;
    ctx.clearRect(0, 0, width, ground + radius + 12);
    for (const p of this.particles) {
      const phase = this.time * 2.5 + p.phase;
      const edge = unit((Math.min(p.x, width - p.x) - p.size * 0.4) / 12);
      const summer = season === "summer";
      const pulse = summer ? 0.68 + 0.32 * Math.sin(phase) : 1;
      const angle = summer ? Math.sin(phase) * 0.48 : p.angle;
      const tilt = season === "winter" || summer ? 1 : 0.81 + 0.19 * Math.cos(phase);
      ctx.globalAlpha = p.alpha * edge * unit(p.y / 17) * pulse;
      stamp(ctx, art[p.shape], p.x, p.y, p.size * (0.85 + 0.15 * pulse), angle, tilt);
    }
    for (const p of this.puffs) {
      ctx.globalAlpha = unit(1 - p.life / p.ttl);
      stamp(ctx, art.small, p.x, p.y, season === "summer" ? p.size * 2 : p.size, p.life * 6);
    }
    ctx.globalAlpha = 1;
    if (!this.ridge) {
      const ridge = new Path2D();
      ridge.moveTo(0, this.base[0]);
      for (let x = 0; x < width; x++) ridge.lineTo(x, this.base[x] - this.depth[x]);
      for (let x = width - 1; x >= 0; x--) ridge.lineTo(x, this.base[x] + 0.6);
      ridge.closePath();
      this.ridge = ridge;
    }
    ctx.fillStyle = this.fill;
    ctx.fill(this.ridge);
    ctx.strokeStyle = this.ink + (this.dark ? "65" : "99");
    ctx.lineWidth = 0.75;
    ctx.stroke(this.ridge);
    for (const p of this.resting) {
      stamp(ctx, art[p.shape], p.x, this.base[p.x] - this.depth[p.x] - 1, p.size, p.angle, 0.6);
    }
  }

  private paintCard() {
    const { card: ctx, width, height, season, palette, growth, art } = this;
    ctx.clearRect(0, 0, width, height);
    // The upper corner is the focal point. Keep the small opposite accent
    // below the attachment controls, and scale both down on a one-line chat.
    const scale = Math.min(1, width / 570, height / 142) * (0.45 + 0.55 * growth);
    const rand = prng(824);
    const corner = (primary: boolean) => {
      ctx.save();
      ctx.translate(primary ? width : 0, primary ? 0 : height);
      const k = primary ? scale : scale * 0.37;
      ctx.scale(primary ? -k : k, primary ? k : -k);

      const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 158);
      haze.addColorStop(0, palette.tint + (this.dark ? "70" : "61"));
      haze.addColorStop(0.54, palette.tint + "1a");
      haze.addColorStop(1, palette.tint + "00");
      ctx.globalAlpha = growth;
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, 160, 160);
      ctx.fillStyle = this.ink;
      for (let i = 0; i < 180; i++) {
        const d = 134 * Math.sqrt(rand());
        const a = rand() * Math.PI * 0.5;
        const size = 0.7 + rand() * 1.4;
        ctx.globalAlpha = (1 - d / 150) * growth * 0.6;
        ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.72, size, size);
      }

      ctx.strokeStyle = this.ink;
      if (season === "winter") {
        for (let d = 11; d < 158; d += 7 + rand() * 7) {
          const strength = 1 - d / 166;
          ctx.globalAlpha = (0.22 + 0.49 * strength) * growth;
          const length = 6 + strength * (8 + rand() * 26);
          fern(ctx, d, 0, 0.65 + rand(), length);
          if (d < 92) fern(ctx, 0, d, rand() * 0.68, length * 0.7);
        }
        ctx.globalAlpha = growth * 0.92;
        stamp(ctx, art.accent, 49, 21, 17, 0.18);
        stamp(ctx, art.medium, 15, 50, 11, -0.45);
        stamp(ctx, art.accent, 95, 12, 8, 0.12);
      } else if (season === "summer") {
        ctx.globalAlpha = 0.76 * growth;
        ctx.lineWidth = 1.5;
        ctx.stroke(new Path2D("M1 69Q8 11 113 2M32 22Q31 34 21 41M59 12Q70 15 75 25"));
        for (const [x, y, r, angle] of [[12,42,14,0.75],[22,41,12,-0.54],[26,17,14,-0.83],
          [48,20,13,0.43],[71,21,10,-0.88],[87,8,9,1.1]]) {
          stamp(ctx, art.accent, x, y, r, angle);
        }
        ctx.globalAlpha = growth;
        stamp(ctx, art.medium, 42, 42, 22, 0.2);
        stamp(ctx, art.small, 103, 18, 17);
        stamp(ctx, art.small, 14, 71, 12);
      } else {
        ctx.globalAlpha = (this.dark ? 0.7 : 0.56) * growth;
        ctx.lineWidth = 1.4;
        ctx.stroke(new Path2D("M0 42Q24 13 114 1M37 17Q42 22 57 25M16 28Q17 37 9 61M81 6L91 15"));
        ctx.globalAlpha = growth * 0.96;
        if (season === "spring") {
          stamp(ctx, art.accent, 38, 17, 15, 0.27);
          stamp(ctx, art.accent, 17, 35, 11, -0.35);
          stamp(ctx, art.accent, 61, 26, 10, 0.65);
          stamp(ctx, art.accent, 91, 15, 7.5, -0.3);
          stamp(ctx, art.medium, 13, 59, 7, -0.42);
          stamp(ctx, art.small, 73, 5, 6, 1.2);
        } else {
          stamp(ctx, art.accent, 51, 22, 19, -0.55);
          stamp(ctx, art.medium, 20, 36, 15, 0.78);
          stamp(ctx, art.small, 90, 17, 11, 0.65);
          stamp(ctx, art.accent, 11, 64, 9, -0.3);
          stamp(ctx, art.medium, 117, 7, 8, 1.4);
        }
      }
      ctx.restore();
    };
    corner(true);
    corner(false);
  }
}
