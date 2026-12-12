/**
 * Paints terrain tiles procedurally on a canvas (relief shading from noise heightmaps,
 * tree canopies, field parcels, ...). The game uses the painted gold field, fog and
 * village tiles and the beach sand (`npm run tiles`, see studio.ts); the six main
 * terrains are rendered in Blender instead (`npm run tiles:blender`).
 *
 * The canvas covers a pointy-top hex exactly: W x H with the hex's corners on the
 * top/bottom edge and its flat sides on the left/right edge. Light comes from the top-left.
 */

export const W = 360;
export const H = 416;
const CX = W / 2;
const CY = H / 2;
/** Radius around the centre kept clear of objects: the number token sits there. */
const TOKEN = 78;

export const TILE_TERRAINS = ['hills', 'forest', 'pasture', 'fields', 'mountains', 'desert', 'gold', 'fog', 'village'] as const;
export type TileTerrain = (typeof TILE_TERRAINS)[number];
export const TILE_VARIANTS = 2;

// ------------------------------------------------------------------ randomness and noise

export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return (a >>> 0) / 2 ** 32;
  };
}

export type Noise = (x: number, y: number) => number;

/** 2D Perlin noise, roughly in [-1, 1]. */
export function perlin(seed: number): Noise {
  const r = rng(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  // Gradients at uneven angles: axis-aligned ones leave straight creases in ridged noise.
  const G = Array.from({ length: 16 }, (_, i) => [Math.cos(i * 0.3927 + 0.21), Math.sin(i * 0.3927 + 0.21)]);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const g = (ix: number, iy: number, dx: number, dy: number) => {
      const v = G[perm[ix + perm[iy]] & 15];
      return v[0] * dx + v[1] * dy;
    };
    const n00 = g(X, Y, xf, yf), n10 = g(X + 1, Y, xf - 1, yf);
    const n01 = g(X, Y + 1, xf, yf - 1), n11 = g(X + 1, Y + 1, xf - 1, yf - 1);
    const u = fade(xf), v = fade(yf);
    return 1.41 * ((n00 + (n10 - n00) * u) + ((n01 + (n11 - n01) * u) - (n00 + (n10 - n00) * u)) * v);
  };
}

export function fbm(n: Noise, x: number, y: number, oct = 5, gain = 0.5) {
  let s = 0, a = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * n(x * f, y * f);
    norm += a;
    a *= gain;
    f *= 2.03;
  }
  return s / norm;
}

function ridged(n: Noise, x: number, y: number, oct = 5) {
  let s = 0, a = 0.5, f = 1, prev = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(n(x * f, y * f));
    v *= v;
    s += v * a * prev;
    prev = v;
    a *= 0.5;
    f *= 2.1;
  }
  return s;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
type RGB = [number, number, number];
const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Inside the hex, `margin` pixels in from its edge. */
function inHex(x: number, y: number, margin = 0) {
  const dx = Math.abs(x - CX), dy = Math.abs(y - CY);
  const R = H / 2 - margin * 1.15;
  return dx <= (W / 2 - margin) && dy <= R - dx * 0.57735;
}

/** Random points inside the hex, spaced apart and clear of the token. */
function places(r: () => number, n: number, gap: number, opts: { margin?: number; token?: number; avoid?: (x: number, y: number) => boolean } = {}) {
  const out: [number, number][] = [];
  const tok = opts.token ?? TOKEN;
  for (let tries = 0; out.length < n && tries < n * 200; tries++) {
    const x = r() * W, y = r() * H;
    if (!inHex(x, y, opts.margin ?? 14)) continue;
    if (Math.hypot(x - CX, y - CY - 8) < tok) continue;
    if (opts.avoid?.(x, y)) continue;
    if (out.some(([a, b]) => Math.hypot(a - x, b - y) < gap)) continue;
    out.push([x, y]);
  }
  return out;
}

// ------------------------------------------------------------------ pixel fields

const LIGHT = (() => {
  const v = [-0.55, -0.65, 0.75];
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
})();

/**
 * Fills the canvas pixel by pixel from a heightmap and a colour function, with
 * relief shading. `relief` scales how steep the heights look.
 */
function shadeField(
  g: CanvasRenderingContext2D,
  height: (x: number, y: number) => number,
  color: (x: number, y: number, h: number, slope: number, light: number) => RGB,
  relief: number,
  ambient = 0.42,
  gain = 1.2,
) {
  const hm = new Float32Array((W + 2) * (H + 2));
  for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) hm[(y + 1) * (W + 2) + x + 1] = height(x, y);
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y + 1) * (W + 2) + x + 1;
      const dx = (hm[i + 1] - hm[i - 1]) * relief;
      const dy = (hm[i + W + 2] - hm[i - W - 2]) * relief;
      const nl = Math.hypot(dx, dy, 1);
      const lam = (-dx * LIGHT[0] - dy * LIGHT[1] + LIGHT[2]) / nl;
      const light = ambient + (1 - ambient) * gain * Math.max(0, lam);
      const c = color(x, y, hm[i], Math.hypot(dx, dy), light);
      const o = (y * W + x) * 4;
      d[o] = clamp(c[0] * light, 0, 255);
      d[o + 1] = clamp(c[1] * light, 0, 255);
      d[o + 2] = clamp(c[2] * light, 0, 255);
      d[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
}

/** Fine grain over everything, so flat areas don't look like vector fills. */
function grain(g: CanvasRenderingContext2D, seed: number, amount = 10) {
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  const r = rng(seed);
  for (let i = 0; i < d.length; i += 4) {
    const v = (r() - 0.5) * amount;
    d[i] += v;
    d[i + 1] += v;
    d[i + 2] += v;
  }
  g.putImageData(img, 0, 0);
}

/** Draws soft cast shadows: `draw` paints shapes in black on a layer that is blurred and laid down. */
function shadows(g: CanvasRenderingContext2D, blur: number, alpha: number, draw: (s: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const s = c.getContext('2d')!;
  s.fillStyle = '#000';
  draw(s);
  g.save();
  g.globalAlpha = alpha;
  g.filter = `blur(${blur}px)`;
  g.drawImage(c, 0, 0);
  g.restore();
}

function blob(g: CanvasRenderingContext2D, n: Noise, x: number, y: number, r: number, wobble: number, k = 0) {
  g.beginPath();
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const rr = r * (1 + wobble * n(Math.cos(a) * 1.3 + k, Math.sin(a) * 1.3 + k));
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.closePath();
}

function litGradient(g: CanvasRenderingContext2D, x: number, y: number, r: number, light: string, mid: string, dark: string) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.05);
  gr.addColorStop(0, light);
  gr.addColorStop(0.55, mid);
  gr.addColorStop(1, dark);
  return gr;
}

const hsl = (h: number, s: number, l: number) => `hsl(${h},${s}%,${l}%)`;

/** A dirt track: a smooth curve through the given points. */
function track(g: CanvasRenderingContext2D, pts: [number, number][], width: number, color: string, edge: string) {
  const path = () => {
    g.beginPath();
    g.moveTo(...pts[0]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    g.lineTo(...pts[pts.length - 1]);
  };
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  path();
  g.strokeStyle = edge;
  g.lineWidth = width + 4;
  g.stroke();
  path();
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
  path();
  g.strokeStyle = 'rgba(255,240,210,0.18)';
  g.lineWidth = width * 0.35;
  g.setLineDash([3, 5]);
  g.stroke();
  g.restore();
}

// ------------------------------------------------------------------ terrains

function forest(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const dark = hex('#24421f'), moss = hex('#3d6230');
  shadeField(g, (x, y) => fbm(n, x / 60, y / 60, 4), (x, y, h) => mix(dark, moss, clamp(h + 0.5)), 30, 0.7);
  const r = rng(seed * 7 + 1);
  const trees: { x: number; y: number; s: number; kind: number; hue: number; light: number }[] = [];
  for (let tries = 0; tries < 14000 && trees.length < 520; tries++) {
    const x = r() * (W + 30) - 15, y = r() * (H + 30) - 15;
    const s = 9 + r() * 9;
    if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < (t.s + s) * 0.55)) continue;
    const autumn = r() < 0.05;
    trees.push({ x, y, s, kind: autumn ? 2 : r() < 0.55 ? 0 : 1, hue: autumn ? 30 + r() * 18 : 95 + r() * 40, light: r() });
  }
  trees.sort((a, b) => a.y - b.y);
  shadows(g, 4, 0.6, (s) => {
    for (const t of trees) {
      s.beginPath();
      s.ellipse(t.x + t.s * 0.55, t.y + t.s * 0.65, t.s * 1.05, t.s * 0.95, 0, 0, Math.PI * 2);
      s.fill();
    }
  });
  for (const t of trees) {
    const l = 20 + t.light * 10;
    if (t.kind === 0) {
      // Conifer from above: a spiky star with layered branches.
      for (let layer = 0; layer < 3; layer++) {
        const rr = t.s * (1 - layer * 0.3);
        const pts = 9;
        g.beginPath();
        for (let i = 0; i <= pts * 2; i++) {
          const a = (i / (pts * 2)) * Math.PI * 2 + layer * 0.4 + t.light * 3;
          const rad = i % 2 ? rr * 0.62 : rr;
          const px = t.x + Math.cos(a) * rad, py = t.y + Math.sin(a) * rad;
          if (i) g.lineTo(px, py);
          else g.moveTo(px, py);
        }
        g.fillStyle = litGradient(g, t.x, t.y, rr, hsl(t.hue, 40, l + 22 + layer * 4), hsl(t.hue, 45, l + 6 + layer * 3), hsl(t.hue, 50, l - 8));
        g.fill();
      }
    } else {
      // Broadleaf crown: a clump of rounded puffs.
      const puffs = 6;
      const sat = t.kind === 2 ? 70 : 42;
      const ll = t.kind === 2 ? 42 : l + 4;
      for (let i = 0; i < puffs; i++) {
        const a = (i / puffs) * Math.PI * 2 + t.light * 5;
        const px = t.x + Math.cos(a) * t.s * 0.45, py = t.y + Math.sin(a) * t.s * 0.45;
        const pr = t.s * 0.55;
        g.beginPath();
        g.arc(px, py, pr, 0, Math.PI * 2);
        g.fillStyle = litGradient(g, px, py, pr, hsl(t.hue, sat, ll + 22), hsl(t.hue, sat, ll + 6), hsl(t.hue, sat + 5, ll - 10));
        g.fill();
      }
      g.beginPath();
      g.arc(t.x - t.s * 0.1, t.y - t.s * 0.12, t.s * 0.5, 0, Math.PI * 2);
      g.fillStyle = litGradient(g, t.x - t.s * 0.1, t.y - t.s * 0.12, t.s * 0.5, hsl(t.hue, sat, ll + 26), hsl(t.hue, sat, ll + 10), hsl(t.hue, sat, ll));
      g.fill();
    }
  }
  grain(g, seed, 8);
}

function fields(g: CanvasRenderingContext2D, seed: number) {
  const r = rng(seed * 13 + 5);
  const n = perlin(seed + 3);
  g.fillStyle = '#8a7a3a';
  g.fillRect(0, 0, W, H);
  const palette = [
    { c: '#e4b94a', w: 4, stub: false },
    { c: '#efd27a', w: 3, stub: true },
    { c: '#d49a35', w: 2, stub: false },
    { c: '#c9a54e', w: 2, stub: true },
    { c: '#9fb04a', w: 1.2, stub: false },
    { c: '#a8754a', w: 0.8, stub: false },
  ];
  const pick = () => {
    let t = r() * palette.reduce((s, p) => s + p.w, 0);
    for (const p of palette) if ((t -= p.w) <= 0) return p;
    return palette[0];
  };
  const angle = -0.32 + (r() - 0.5) * 0.3;
  const bales: [number, number][] = [];
  const hedges: [number, number, number, number][] = [];
  g.save();
  g.translate(CX, CY);
  g.rotate(angle);
  for (let x = -330; x < 330; ) {
    const cw = 70 + r() * 60;
    for (let y = -330; y < 330; ) {
      const ch = 55 + r() * 90;
      const p = pick();
      g.fillStyle = p.c;
      g.fillRect(x, y, cw, ch);
      // Crop rows, along or across the parcel.
      const along = r() < 0.5;
      const step = 4 + r() * 3;
      g.save();
      g.beginPath();
      g.rect(x, y, cw, ch);
      g.clip();
      g.lineWidth = step * 0.45;
      for (let k = 0; k < (along ? ch : cw); k += step) {
        g.strokeStyle = k % (step * 2) < step ? 'rgba(255,245,200,0.22)' : 'rgba(110,70,10,0.18)';
        g.beginPath();
        if (along) {
          g.moveTo(x, y + k);
          g.lineTo(x + cw, y + k);
        } else {
          g.moveTo(x + k, y);
          g.lineTo(x + k, y + ch);
        }
        g.stroke();
      }
      g.restore();
      g.strokeStyle = 'rgba(80,55,15,0.45)';
      g.lineWidth = 1.6;
      g.strokeRect(x, y, cw, ch);
      if (p.stub) for (let b = 0; b < 3; b++) bales.push([x + 12 + r() * (cw - 24), y + 12 + r() * (ch - 24)]);
      if (r() < 0.35) hedges.push([x, y, x + cw, y]);
      if (r() < 0.25) hedges.push([x, y, x, y + ch]);
      y += ch;
    }
    x += cw;
  }
  g.restore();
  // Map parcel-space points back to the canvas.
  const toCanvas = ([x, y]: [number, number]): [number, number] => [CX + x * Math.cos(angle) - y * Math.sin(angle), CY + x * Math.sin(angle) + y * Math.cos(angle)];

  // Light/shade variation over the whole patchwork.
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = 1 + fbm(n, x / 80, y / 80, 4) * 0.16 + n(x / 3.5, y / 3.5) * 0.05;
      const o = (y * W + x) * 4;
      d[o] *= v;
      d[o + 1] *= v;
      d[o + 2] *= v;
    }
  g.putImageData(img, 0, 0);

  const ty = r() * 120 + 60;
  track(g, [[-20, ty], [120, ty + 40 + r() * 30], [240, ty + 120], [W + 20, ty + 170]], 8, '#c9a36a', 'rgba(90,65,30,0.5)');

  const bushes: [number, number, number][] = [];
  for (const [x1, y1, x2, y2] of hedges) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    for (let k = 0; k < len; k += 6 + r() * 3) {
      const [px, py] = toCanvas([x1 + ((x2 - x1) * k) / len, y1 + ((y2 - y1) * k) / len]);
      if (px > -10 && px < W + 10 && py > -10 && py < H + 10) bushes.push([px, py, 3.5 + r() * 3]);
    }
  }
  const baleAt = bales.map(toCanvas).filter(([x, y]) => inHex(x, y, 16) && Math.hypot(x - CX, y - CY - 8) > TOKEN);
  shadows(g, 2.5, 0.55, (s) => {
    for (const [x, y, rr] of bushes) {
      s.beginPath();
      s.arc(x + rr * 0.6, y + rr * 0.7, rr, 0, Math.PI * 2);
      s.fill();
    }
    for (const [x, y] of baleAt) {
      s.beginPath();
      s.ellipse(x + 4, y + 4.5, 7, 6.5, 0, 0, Math.PI * 2);
      s.fill();
    }
  });
  for (const [x, y, rr] of bushes) {
    g.beginPath();
    g.arc(x, y, rr, 0, Math.PI * 2);
    g.fillStyle = litGradient(g, x, y, rr, '#6f9a3c', '#3f6a24', '#24451a');
    g.fill();
  }
  for (const [x, y] of baleAt) {
    g.beginPath();
    g.arc(x, y, 6.5, 0, Math.PI * 2);
    g.fillStyle = litGradient(g, x, y, 6.5, '#fff0b0', '#e2bc5c', '#a77f2a');
    g.fill();
    g.strokeStyle = 'rgba(140,100,30,0.6)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.arc(x, y, 3.5, 0, Math.PI * 2);
    g.stroke();
  }
  grain(g, seed, 9);
}

function sheep(g: CanvasRenderingContext2D, x: number, y: number, a: number, s = 1) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(s, s);
  g.beginPath();
  g.ellipse(0, 0, 7.5, 5.2, 0, 0, Math.PI * 2);
  g.fillStyle = litGradient(g, 0, 0, 7.5, '#ffffff', '#f1eee4', '#c9c3b2');
  g.fill();
  g.beginPath();
  g.ellipse(8, 0, 2.8, 2.2, 0, 0, Math.PI * 2);
  g.fillStyle = '#2b2622';
  g.fill();
  g.restore();
}

function pasture(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const n2 = perlin(seed + 9);
  const light = hex('#a6d264'), mid = hex('#7fb44a'), dark = hex('#4f8a32');
  shadeField(
    g,
    (x, y) => fbm(n, x / 120, y / 120, 4) * 1.2,
    (x, y, h) => {
      const v = fbm(n2, x / 45, y / 45, 4) + n2(x / 6, y / 6) * 0.25;
      return v > 0 ? mix(mid, light, clamp(v * 1.6)) : mix(mid, dark, clamp(-v * 1.3));
    },
    14,
    0.6,
  );
  const r = rng(seed * 3 + 11);
  // Pond
  const pond: [number, number] = r() < 0.5 ? [CX + 85, CY - 95] : [CX - 85, CY + 100];
  const pr = 22 + r() * 8;
  blob(g, n, pond[0], pond[1], pr + 6, 0.25, 3);
  g.fillStyle = '#5d8a35';
  g.fill();
  blob(g, n, pond[0], pond[1], pr, 0.25, 3);
  const wg = g.createRadialGradient(pond[0] - pr * 0.3, pond[1] - pr * 0.3, 2, pond[0], pond[1], pr);
  wg.addColorStop(0, '#7cc0d8');
  wg.addColorStop(0.6, '#3f88aa');
  wg.addColorStop(1, '#2c6684');
  g.fillStyle = wg;
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 1.2;
  g.stroke();
  const nearPond = (x: number, y: number) => Math.hypot(x - pond[0], y - pond[1]) < pr + 18;

  // Dry-stone wall across the meadow.
  const wall: [number, number][] = [];
  const wy = r() * 80 + 40;
  for (let t = 0; t <= 1; t += 0.006 + r() * 0.006) {
    const x = -10 + t * (W + 20) + (r() - 0.5) * 2;
    const y = wy + t * 140 + Math.sin(t * 5 + seed) * 22 + (r() - 0.5) * 3;
    wall.push([x, y]);
  }
  const bushes = places(r, 9, 30, { avoid: nearPond, token: 60 }).map(([x, y]) => [x, y, 6 + r() * 6] as [number, number, number]);
  const flock = places(r, 11, 16, { avoid: nearPond, margin: 22 });
  shadows(g, 2, 0.5, (s) => {
    for (const [x, y] of wall) {
      s.beginPath();
      s.arc(x + 2, y + 2.5, 3, 0, Math.PI * 2);
      s.fill();
    }
    for (const [x, y, rr] of bushes) {
      s.beginPath();
      s.arc(x + rr * 0.6, y + rr * 0.7, rr, 0, Math.PI * 2);
      s.fill();
    }
    for (const [x, y] of flock) {
      s.beginPath();
      s.ellipse(x + 3, y + 3.5, 8, 5.5, 0, 0, Math.PI * 2);
      s.fill();
    }
  });
  for (const [x, y] of wall) {
    g.beginPath();
    g.arc(x, y, 2.4 + r() * 1.2, 0, Math.PI * 2);
    g.fillStyle = litGradient(g, x, y, 3, '#d8d4c8', '#9d988a', '#6b675d');
    g.fill();
  }
  for (const [x, y, rr] of bushes) {
    for (let i = 0; i < 4; i++) {
      const px = x + Math.cos(i * 1.7) * rr * 0.4, py = y + Math.sin(i * 1.7) * rr * 0.4;
      g.beginPath();
      g.arc(px, py, rr * 0.65, 0, Math.PI * 2);
      g.fillStyle = litGradient(g, px, py, rr * 0.65, '#6fa142', '#3f7228', '#244a18');
      g.fill();
    }
  }
  // Flowers
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = r() * H;
    g.fillStyle = ['rgba(255,255,255,0.8)', 'rgba(255,230,90,0.8)', 'rgba(200,160,230,0.7)'][i % 3];
    g.fillRect(x, y, 1.3, 1.3);
  }
  const heading = r() * Math.PI * 2;
  for (const [x, y] of flock) sheep(g, x, y, heading + (r() - 0.5) * 1.6, 0.95 + r() * 0.2);
  grain(g, seed, 7);
}

function mountains(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const n2 = perlin(seed + 4);
  const r = rng(seed * 5 + 2);
  const peaks = Array.from({ length: 4 }, (_, i) => {
    const a = (i / 4) * Math.PI * 2 + r() * 0.8;
    const d = 80 + r() * 60;
    return { x: CX + Math.cos(a) * d, y: CY + Math.sin(a) * d * 1.1, h: 0.75 + r() * 0.35, s: 75 + r() * 35 };
  });
  const raw = (x: number, y: number) => {
    let keep = 0.92;
    for (const p of peaks) keep *= 1 - Math.min(0.97, p.h * Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) / (2 * p.s * p.s)));
    const env = 1 - keep;
    const wx = x + fbm(n2, x / 150, y / 150, 3) * 40, wy = y + fbm(n2, x / 150 + 5, y / 150, 3) * 40;
    return env * 0.75 + env * ridged(n, wx / 95, wy / 95, 5) * 0.4 + fbm(n2, x / 40, y / 40, 3) * 0.01;
  };
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < H; y += 6) for (let x = 0; x < W; x += 6) { const v = raw(x, y); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const height = (x: number, y: number) => (raw(x, y) - lo) / (hi - lo);
  const low = hex('#7a8a4c'), scree = hex('#b3a590'), rock = hex('#9b9083'), rockDark = hex('#70675e'), snow = hex('#f6f8fa');
  shadeField(
    g,
    height,
    (x, y, h, slope) => {
      const v = fbm(n2, x / 30, y / 30, 3);
      let c = mix(rock, rockDark, clamp(v + 0.5));
      c = mix(c, scree, clamp(0.5 - slope * 0.05) * 0.5);
      c = mix(low, c, smooth(0.12, 0.32, h + v * 0.05));
      const snowLine = 0.76 + v * 0.08;
      return mix(c, snow, smooth(snowLine, snowLine + 0.08, h) * clamp(1.3 - slope * 0.05));
    },
    70,
    0.52,
    1.05,
  );
  grain(g, seed, 9);
}

function hills(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const n2 = perlin(seed + 7);
  const r = rng(seed * 11 + 3);
  const pit = { x: CX + (r() < 0.5 ? -1 : 1) * (60 + r() * 20), y: CY - 70 - r() * 30, rad: 62 + r() * 12 };
  const pit2 = { x: CX + (pit.x > CX ? -1 : 1) * 70, y: CY + 95, rad: 44 };
  const terr = (p: typeof pit, x: number, y: number) => {
    const dd = Math.hypot((x - p.x) / 1.15, y - p.y) / p.rad;
    if (dd >= 1) return 0;
    const steps = 5;
    const t = (1 - dd) * steps;
    const f = Math.floor(t);
    const frac = t - f;
    return -(f + smooth(0.75, 1, frac)) / steps * 0.55;
  };
  const height = (x: number, y: number) => fbm(n, x / 130, y / 130, 4) * 0.6 + terr(pit, x, y) + terr(pit2, x, y);
  const clay = hex('#bf6a3c'), clayLight = hex('#dc9563'), clayDark = hex('#8a4224'), grass = hex('#80913f');
  shadeField(
    g,
    height,
    (x, y, h) => {
      const v = fbm(n2, x / 40, y / 40, 4);
      let c = mix(clay, h > 0 ? clayLight : clayDark, clamp(Math.abs(h) * 1.6));
      c = mix(c, clayDark, clamp(v * 0.6));
      const inPit = terr(pit, x, y) < 0 || terr(pit2, x, y) < 0;
      if (!inPit) c = mix(c, grass, smooth(0.12, 0.3, fbm(n2, x / 70 + 9, y / 70, 4)) * 0.8);
      return c;
    },
    60,
    0.45,
  );
  track(g, [[pit.x, pit.y + pit.rad * 0.4], [pit.x + (CX - pit.x) * 0.3, CY - 10], [CX + (pit.x > CX ? -1 : 1) * 40, CY + 60], [pit2.x, pit2.y]], 7, '#c99a6c', 'rgba(90,45,20,0.45)');
  // Brick stacks drying by the pits.
  const stacks = places(r, 4, 40, { token: 74, avoid: (x, y) => Math.hypot(x - pit.x, y - pit.y) < pit.rad + 4 || Math.hypot(x - pit2.x, y - pit2.y) < pit2.rad + 4 });
  shadows(g, 2, 0.55, (s) => {
    for (const [x, y] of stacks) s.fillRect(x - 12 + 4, y - 8 + 5, 24, 16);
  });
  for (const [x, y] of stacks) {
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 3; col++) {
        const bx = x - 12 + col * 8, by = y - 8 + row * 4;
        g.fillStyle = (row + col) % 2 ? '#b3532d' : '#c4623a';
        g.fillRect(bx, by, 7.4, 3.5);
        g.fillStyle = 'rgba(255,210,170,0.35)';
        g.fillRect(bx, by, 7.4, 1);
      }
  }
  grain(g, seed, 9);
}

function desert(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const n2 = perlin(seed + 5);
  const a = 0.5 + (seed % 3) * 0.2;
  const ca = Math.cos(a), sa = Math.sin(a);
  const height = (x: number, y: number) => {
    const u = (x * ca + y * sa + fbm(n, x / 200, y / 200, 3) * 160) / 72;
    const f = u - Math.floor(u);
    const dune = f < 0.78 ? smooth(0, 0.78, f) : 1 - smooth(0.78, 1, f) * 0.85;
    const ripples = Math.sin((x * -sa + y * ca) / 3.2 + n2(x / 30, y / 30) * 4) * 0.012;
    return dune * 0.55 + fbm(n2, x / 90, y / 90, 4) * 0.35 + ripples;
  };
  const sand = hex('#e8c98a'), sandLight = hex('#f6e3b4'), sandDark = hex('#c9a062');
  shadeField(g, height, (x, y, h) => mix(mix(sandDark, sand, clamp(h + 0.4)), sandLight, clamp(fbm(n2, x / 25, y / 25, 3) * 0.8)), 26, 0.68, 1.05);
  const r = rng(seed * 17 + 9);
  const rocks = places(r, 7, 28, { token: 70 });
  const shrubs = places(r, 14, 18, { token: 70 });
  shadows(g, 2, 0.5, (s) => {
    for (const [x, y] of rocks) {
      s.beginPath();
      s.ellipse(x + 3, y + 3, 6, 4.5, 0.3, 0, Math.PI * 2);
      s.fill();
    }
    for (const [x, y] of shrubs) {
      s.beginPath();
      s.arc(x + 2, y + 2.5, 3, 0, Math.PI * 2);
      s.fill();
    }
  });
  for (const [x, y] of rocks) {
    for (let i = 0; i < 3; i++) {
      const px = x + (i - 1) * 4, py = y + (i % 2) * 3, rr = 4.5 - i;
      g.beginPath();
      g.ellipse(px, py, rr * 1.3, rr, 0.4, 0, Math.PI * 2);
      g.fillStyle = litGradient(g, px, py, rr * 1.3, '#d6c2a0', '#a08460', '#6e5638');
      g.fill();
    }
  }
  for (const [x, y] of shrubs) {
    g.beginPath();
    g.arc(x, y, 2.6, 0, Math.PI * 2);
    g.fillStyle = litGradient(g, x, y, 2.6, '#a3a060', '#7a7a3c', '#55552a');
    g.fill();
  }
  grain(g, seed, 8);
}

function gold(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const n2 = perlin(seed + 6);
  const rockA = hex('#a8946c'), rockB = hex('#75654e'), ochre = hex('#c49a48');
  shadeField(
    g,
    (x, y) => ridged(n, x / 70, y / 70, 5) * 0.6 + fbm(n2, x / 25, y / 25, 3) * 0.05,
    (x, y, h) => mix(mix(rockB, rockA, clamp(h * 1.4)), ochre, clamp(fbm(n2, x / 50, y / 50, 3) * 1.2)),
    110,
    0.42,
  );
  const r = rng(seed * 19 + 1);
  const river: [number, number][] = [];
  const y0 = 60 + r() * 60;
  for (let t = 0; t <= 1.0001; t += 0.05) river.push([-20 + t * (W + 40), y0 + t * 240 + Math.sin(t * 7 + seed) * 35]);
  track(g, river, 30, '#d8c08a', 'rgba(70,55,30,0.5)');
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const line = (w: number, c: string) => {
    g.beginPath();
    g.moveTo(...river[0]);
    for (let i = 1; i < river.length - 1; i++) g.quadraticCurveTo(river[i][0], river[i][1], (river[i][0] + river[i + 1][0]) / 2, (river[i][1] + river[i + 1][1]) / 2);
    g.lineTo(...river[river.length - 1]);
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke();
  };
  line(20, '#3f86ad');
  line(12, '#57a2c7');
  g.setLineDash([6, 9]);
  line(3, 'rgba(255,255,255,0.55)');
  g.restore();
  // Gold glints, thickest along the riverbanks.
  for (let i = 0; i < 70; i++) {
    let x: number, y: number;
    if (i < 45) {
      const p = river[Math.floor(r() * river.length)];
      x = p[0] + (r() - 0.5) * 50;
      y = p[1] + (r() - 0.5) * 40;
    } else {
      x = r() * W;
      y = r() * H;
    }
    if (Math.hypot(x - CX, y - CY - 8) < TOKEN - 10) continue;
    const s = 1.5 + r() * 2.5;
    const glow = g.createRadialGradient(x, y, 0, x, y, s * 3);
    glow.addColorStop(0, 'rgba(255,230,120,0.7)');
    glow.addColorStop(1, 'rgba(255,230,120,0)');
    g.fillStyle = glow;
    g.fillRect(x - s * 3, y - s * 3, s * 6, s * 6);
    g.beginPath();
    g.moveTo(x - s, y);
    g.lineTo(x, y - s * 1.2);
    g.lineTo(x + s, y);
    g.lineTo(x, y + s);
    g.closePath();
    g.fillStyle = '#ffd23a';
    g.fill();
    g.fillStyle = '#fffbe0';
    g.fillRect(x - 0.6, y - s * 0.6, 1.2, 1.2);
  }
  grain(g, seed, 8);
}

function fog(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const base = hex('#7f8f9c'), white = hex('#f7f9fb'), shade = hex('#c4ced7');
  shadeField(
    g,
    (x, y) => Math.max(0, fbm(n, x / 110, y / 110, 4) + 0.15),
    (x, y, h) => mix(base, mix(shade, white, smooth(0.15, 0.45, h)), smooth(0, 0.22, h)),
    35,
    0.65,
  );
  grain(g, seed, 5);
}

function village(g: CanvasRenderingContext2D, seed: number) {
  const n = perlin(seed);
  const grass = hex('#8db552'), dirt = hex('#b9a06c');
  shadeField(g, (x, y) => fbm(n, x / 100, y / 100, 4), (x, y) => mix(grass, dirt, smooth(0.05, 0.4, fbm(n, x / 50 + 3, y / 50, 4))), 30, 0.65);
  const r = rng(seed * 23 + 4);
  track(g, [[-10, CY - 40], [CX - 40, CY - 70], [CX + 60, CY - 30], [W + 10, CY - 80]], 10, '#c8ad7a', 'rgba(90,70,40,0.45)');
  track(g, [[CX - 10, -10], [CX - 30, CY - 60], [CX + 20, CY + 80], [CX - 20, H + 10]], 9, '#c8ad7a', 'rgba(90,70,40,0.45)');
  const houses = places(r, 8, 44, { token: 70 }).map(([x, y]) => ({ x, y, a: (r() - 0.5) * 0.9, w: 24 + r() * 10, h: 16 + r() * 5, thatch: r() < 0.5 }));
  shadows(g, 2.5, 0.55, (s) => {
    for (const h of houses) {
      s.save();
      s.translate(h.x + 5, h.y + 6);
      s.rotate(h.a);
      s.fillRect(-h.w / 2, -h.h / 2, h.w, h.h);
      s.restore();
    }
  });
  for (const h of houses) {
    g.save();
    g.translate(h.x, h.y);
    g.rotate(h.a);
    const [lightC, darkC] = h.thatch ? ['#e2c272', '#a8873e'] : ['#c4643e', '#8a3c22'];
    g.fillStyle = lightC;
    g.fillRect(-h.w / 2, -h.h / 2, h.w, h.h / 2);
    g.fillStyle = darkC;
    g.fillRect(-h.w / 2, 0, h.w, h.h / 2);
    g.strokeStyle = 'rgba(40,25,10,0.5)';
    g.lineWidth = 1;
    g.strokeRect(-h.w / 2, -h.h / 2, h.w, h.h);
    g.beginPath();
    g.moveTo(-h.w / 2, 0);
    g.lineTo(h.w / 2, 0);
    g.stroke();
    g.restore();
  }
  grain(g, seed, 7);
}

const PAINTERS: Record<TileTerrain, (g: CanvasRenderingContext2D, seed: number) => void> = {
  hills, forest, pasture, fields, mountains, desert, gold, fog, village,
};

/** A small grainy sand texture; plain per-pixel noise, so it repeats without seams. */
export function paintSand(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  const r = rng(77);
  const base = hex('#ead8a6');
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (r() - 0.5) * 26 + (r() < 0.04 ? -40 : 0) + (r() < 0.03 ? 30 : 0);
    img.data[i] = base[0] + v;
    img.data[i + 1] = base[1] + v;
    img.data[i + 2] = base[2] + v * 0.8;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Paints one tile variant onto a new W x H canvas. */
export function paintTile(t: TileTerrain, variant: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  PAINTERS[t](g, 1000 + TILE_TERRAINS.indexOf(t) * 97 + variant * 31);
  return c;
}
