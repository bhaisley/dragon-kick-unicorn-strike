// All effect textures are computed once at start-up from distance functions and noise; nothing is downloaded.
import * as THREE from '../../vendor/three.js';
import { rng, clamp, smooth, fbm, TAU } from '../lib/util.js';

function dataTexture(data, w, h, wrap = false) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

// ---- 3D noise --------------------------------------------------------------------------------------------------
// 48^3, tiling. R soft cloud noise, G billowy (inverted cell) noise, B a second soft noise, A fine cells.
export function makeNoiseVolume(N = 48) {
  const r = rng(9), data = new Uint8Array(N * N * N * 4);
  const lattice = P => { const g = new Float32Array(P * P * P * 3); for (let i = 0; i < g.length; i++) g[i] = r() * 2 - 1; return g; };
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (g, P, x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z, u = fade(fx), v = fade(fy), w = fade(fz); let s = 0;
    for (let c = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const i = (((X + a) % P) + P * (((Y + b) % P) + P * ((Z + c) % P))) * 3;
      s += (g[i] * (fx - a) + g[i + 1] * (fy - b) + g[i + 2] * (fz - c)) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
    } return s;
  };
  const cells = P => { const g = new Float32Array(P * P * P * 3); for (let i = 0; i < g.length; i++) g[i] = r(); return g; };
  const worley = (g, P, x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const i = (((X + a + P) % P) + P * (((Y + b + P) % P) + P * ((Z + c + P) % P))) * 3, dx = X + a + g[i] - x, dy = Y + b + g[i + 1] - y,
        dz = Z + c + g[i + 2] - z;
      m = Math.min(m, dx * dx + dy * dy + dz * dz);
    } return 1 - Math.min(1, Math.sqrt(m));
  };
  const p4 = lattice(4), p8 = lattice(8), p16 = lattice(16), q5 = lattice(5), q10 = lattice(10), w4 = cells(4), w8 = cells(8), w12 = cells(12); let o = 0;
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, z = k / N, W = (g, P) => worley(g, P, x * P, y * P, z * P), S = (g, P) => perlin(g, P, x * P, y * P, z * P);
    data[o++] = 255 * clamp(.5 + .75 * (S(p4, 4) + .5 * S(p8, 8) + .3 * S(p16, 16)));
    data[o++] = 255 * clamp((W(w4, 4) * .62 + W(w8, 8) * .38 - .18) * 1.45);
    data[o++] = 255 * clamp(.5 + .8 * (S(q5, 5) + .5 * S(q10, 10)));
    data[o++] = 255 * W(w12, 12);
  }
  const t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

// ---- smoke and fire puffs ----------------------------------------------------------------------------------------
// 2x2 cauliflower clouds made of many balls. RG = surface normal, B = thickness (0 at the edge), A = fine detail.
export function makePuffAtlas(S = 160) {
  const W = S * 2, data = new Uint8Array(W * W * 4), H = new Float32Array(S * S);
  for (let v = 0; v < 4; v++) {
    const r = rng(40 + v), balls = [[0, 0, 0, .5]];
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * TAU + r() * .5, d = r.range(.3, .5); balls.push([Math.cos(a) * d, Math.sin(a) * d, r.range(-.1, .2), r.range(.2, .33)]);
    }
    for (let i = 0; i < 46; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * .66, h = Math.sqrt(Math.max(0, .5 - d * d)) * .8;
      balls.push([Math.cos(a) * d, Math.sin(a) * d, h * r.range(.55, 1), r.range(.08, .17)]);
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      let x = (i + .5) / S * 2 - 1, y = (j + .5) / S * 2 - 1, sum = 0;
      const wx = fbm(x * 3 + v * 9, y * 3, 1, 3) * .16, wy = fbm(x * 3, y * 3 + v * 9, 5, 3) * .16; x += wx; y += wy;
      for (const b of balls) { const q = b[3] * b[3] - (x - b[0]) ** 2 - (y - b[1]) ** 2; if (q > 0) sum += Math.exp(16 * (b[2] + Math.sqrt(q))) - 1; }
      H[j * S + i] = Math.log(1 + sum) / 16;
    }
    const at = (i, j) => H[clamp(j, 0, S - 1) * S + clamp(i, 0, S - 1)], ox = (v & 1) * S, oy = (v >> 1) * S;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const h = at(i, j), k = S * .5 / 2, nx = (at(i - 1, j) - at(i + 1, j)) * k, ny = (at(i, j - 1) - at(i, j + 1)) * k, l = Math.hypot(nx, ny, 1.1),
        o = ((oy + j) * W + ox + i) * 4;
      data[o] = 127.5 + 127 * nx / l; data[o + 1] = 127.5 + 127 * ny / l;
      data[o + 2] = 255 * clamp(h / .82) * smooth(1, .86, Math.max(Math.abs(i / S * 2 - 1), Math.abs(j / S * 2 - 1)));
      data[o + 3] = 255 * clamp(.5 + fbm(i / S * 9, j / S * 9, v * 7, 4) * 1.1);
    }
  }
  return dataTexture(data, W, W);
}

// ---- sprite shapes -----------------------------------------------------------------------------------------------
export const SHAPE = { dot: 0, sparkle: 1, star: 2, heart: 3, spark: 4, gear: 5, feather: 6, bubble: 7, confetti: 8, plasma: 9, flare: 10, ring: 11, lick: 12, twinkle: 13, note: 14, blob: 15 };
// Distance functions, about -1..1 space, negative inside.
const starSDF = (x, y, n, R, inner) => {
  const a = Math.atan2(x, y), s = TAU / n, k = Math.abs(((a % s) + s) % s - s / 2) / (s / 2), l = Math.hypot(x, y), px = l * Math.sin((1 - k) * s / 2),
    py = l * Math.cos((1 - k) * s / 2), ix = R * inner * Math.sin(s / 2), iy = R * inner * Math.cos(s / 2), ex = ix, ey = iy - R, L = Math.hypot(ex, ey);
  return ((px) * -ey + (py - R) * ex) / L;
};
const heartSDF = (x, y) => {
  y = y * 1.05 + .42; x = Math.abs(x) * 1.02; if (y + x > 1) return Math.hypot(x - .25, y - .75) - Math.SQRT2 / 4; const m = Math.max(x + y, 0) * .5;
  return Math.sqrt(Math.min(x * x + (y - 1) ** 2, (x - m) ** 2 + (y - m) ** 2)) * Math.sign(x - y);
};
// Each shape returns [mask, shade, glow, highlight], all 0..1.
const solid = (d, bevel = .22, soft = .035) => {
  const m = smooth(soft, -soft, d), e = clamp(-d / bevel); return [m, .32 + .68 * smooth(.12, .95, e), Math.exp(-Math.max(d, 0) * 4.2) * .55];
};
const SHAPES = {
  dot: (x, y, l) => [smooth(.5, .05, l), 1, Math.exp(-l * l * 5), smooth(.22, 0, l) * .35],
  sparkle: (x, y, l) => {
    const c = 1 / (1 + 260 * x * x * (1 + 6 * y * y)) * smooth(1, .1, Math.abs(y)), d = 1 / (1 + 260 * y * y * (1 + 6 * x * x)) * smooth(1, .1, Math.abs(x)),
      m = clamp((c + d) * 1.25 + Math.exp(-l * l * 60));
    return [m, 1, Math.exp(-l * l * 9) * .7, m * m];
  },
  star: (x, y) => { const d = starSDF(x, y, 5, .82, .52) - .06, s = solid(d, .3); return [...s, smooth(.35, 0, Math.hypot(x + .16, (y - .22) * 1.4)) * .8]; },
  heart: (x, y) => { const d = heartSDF(x, y) - .04, s = solid(d * 1.1, .34); return [...s, smooth(.16, .02, Math.hypot((x + .3) * .9, (y - .24) * 1.3)) * .95]; },
  spark: (x, y) => {
    const t = y * .5 + .5, w = .32 * Math.pow(clamp(t), .8) * Math.sqrt(clamp((1 - t) * 6)) + .01,
      k = Math.exp(-((x / w) ** 2) * 1.6) * smooth(0, .35, t) * smooth(1, .93, t);
    return [k, 1, Math.exp(-x * x * 7) * smooth(0, .6, t) * smooth(1, .75, t) * .6, k * k * smooth(.5, .9, t)];
  },
  gear: (x, y, l) => {
    const a = Math.atan2(y, x), t = smooth(-.35, .35, Math.cos(a * 8)), d = Math.max(l - (.62 + .2 * t), .24 - l), s = solid(d, .16);
    return [...s, clamp(.5 + (y - x) * .6) * .5 * s[0]];
  },
  feather: (x, y) => {
    const c = .16 * Math.sin(y * 2.2), w = .3 * Math.sqrt(clamp(1 - ((y - .12) / .82) ** 2)) * (y > -.6 ? 1 : .2), d = Math.abs(x - c) - w, q = Math.abs(x - c),
      barb = .85 + .15 * Math.sin((y * 1.2 - q) * 46), s = solid(d, .14, .05);
    return [Math.max(s[0], smooth(.03, .01, q) * smooth(-.95, -.9, y) * smooth(.8, .7, y)), s[1] * barb, s[2] * .5, smooth(.05, .0, q) * .7];
  },
  bubble: (x, y, l) => {
    const rim = smooth(.86, .8, l) * smooth(.45, .84, l), hl = smooth(.17, .06, Math.hypot(x + .34, y - .38)), h2 = smooth(.08, .02, Math.hypot(x - .4, y + .42));
    return [clamp(rim * .75 + hl + h2 * .7 + .1 * smooth(.86, .8, l)), .6 + .4 * rim, smooth(1, .7, l) * .12, clamp(hl + h2)];
  },
  confetti: (x, y) => { const d = Math.max(Math.abs(x) - .5, Math.abs(y) - .72), m = smooth(.03, -.03, d); return [m, .72 + .28 * smooth(-.7, .7, y), 0, .12 * m]; },
  plasma: (x, y, l) => {
    let k = 0;
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 + .6, c = Math.cos(a), s = Math.sin(a), u = x * c + y * s, w = -x * s + y * c + fbm(u * 3.2, i * 7, 2, 3) * .75 * clamp(u * 2.4);
      if (u > -.05) k = Math.max(k, Math.exp(-Math.abs(w) * 26) * smooth(.95, .25, u));
    } const c = Math.exp(-l * l * 26);
    return [clamp(k + c), 1, Math.exp(-l * l * 5) * .7, clamp(k * k + c)];
  },
  flare: (x, y, l) => {
    const a = Math.atan2(y, x); let rays = 0;
    for (let i = 0; i < 5; i++) rays += Math.pow(.5 + .5 * Math.cos(a * (5 + i * 4) + i * 2.1), 14) * (.35 + .13 * (i % 3));
    const c = Math.exp(-l * l * 34), f = smooth(1, .15, l); return [clamp(c * 1.3), 1, clamp(Math.exp(-l * 5.2) * .9 * f + rays * Math.exp(-l * 3.4) * f), c];
  },
  ring: (x, y, l) => { const k = Math.exp(-(((l - .74) / .05) ** 2)); return [k, 1, Math.exp(-Math.abs(l - .74) * 9) * .5 * smooth(1, .86, l), k * k]; },
  lick: (x, y) => {
    const t = clamp(y * .5 + .5), c = .22 * Math.sin(t * 4.2), w = .5 * Math.sqrt(clamp(t * 3.4)) * Math.pow(1 - t, .8) + .001, q = Math.abs(x - c * t) / w,
      m = smooth(1, .55, q);
    return [m, 1 - .6 * q * q * t, Math.exp(-q * 1.1) * .4 * smooth(1, .6, t), smooth(.6, 0, q) * smooth(.75, .1, t) * .3];
  },
  twinkle: (x, y, l) => {
    const a = Math.atan2(y, x), k = Math.pow(Math.abs(Math.cos(a * 3)), 40) * Math.exp(-l * 3.6) * smooth(1, .5, l) + Math.exp(-l * l * 50);
    return [clamp(k), 1, Math.exp(-l * l * 8) * .5, clamp(k * k)];
  },
  note: (x, y) => {
    const d = Math.min(Math.hypot((x + .2) * .82, (y + .5)) - .26, Math.max(Math.abs(x - .06) - .05, Math.abs(y) - .62), Math.max(Math.abs(x - .24) - .22, Math.abs(y - .56 + x * .5) - .12)),
      s = solid(d, .14);
    return [...s, .1];
  },
  blob: (x, y, l) => { const n = fbm(x * 2.4, y * 2.4, 3, 4), k = smooth(.95, .1, l + n * .5); return [k, .75 + n * .5, k * .3, 0]; },
};
// 4x4 atlas. R mask, G shading, B glow around the shape, A highlight.
export function makeSpriteAtlas(S = 128) {
  const W = S * 4, data = new Uint8Array(W * W * 4);
  for (const [name, n] of Object.entries(SHAPE)) {
    const f = SHAPES[name], ox = (n & 3) * S, oy = (n >> 2) * S;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = ((i + .5) / S * 2 - 1) * 1.06, y = ((j + .5) / S * 2 - 1) * 1.06, v = f(x, y, Math.hypot(x, y)), o = ((oy + j) * W + ox + i) * 4;
      const e = smooth(1.04, .9, Math.max(Math.abs(x), Math.abs(y)));                        // nothing may touch the tile border
      for (let k = 0; k < 4; k++) data[o + k] = 255 * clamp(v[k]) * (k === 1 ? 1 : e);
    }
  }
  const t = dataTexture(data, W, W); t.anisotropy = 4; return t;
}
