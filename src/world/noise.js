// Tiling noise textures shared by the sky, water, clouds and ground.
import * as THREE from '../../vendor/three.js';
import { clamp, rng } from '../lib/util.js';

// Gradient noise that repeats every `per` cells.
function periodic(seed) {
  const r = rng(seed), g = Array.from({ length: 256 }, () => { const a = r() * 6.2832; return [Math.cos(a), Math.sin(a)]; }), p = Array.from({ length: 256 }, () => r.int(256));
  const h = (x, y) => g[(p[x & 255] + y * 37) & 255], f = t => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y, per) => {
    const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, m = a => ((a % per) + per) % per, X0 = m(X), X1 = m(X + 1), Y0 = m(Y), Y1 = m(Y + 1);
    const a = h(X0, Y0), b = h(X1, Y0), c = h(X0, Y1), d = h(X1, Y1), n0 = a[0] * u + a[1] * v, n1 = b[0] * (u - 1) + b[1] * v,
      n2 = c[0] * u + c[1] * (v - 1), n3 = d[0] * (u - 1) + d[1] * (v - 1), s = f(u), t = f(v);
    return ((n0 + (n1 - n0) * s) * (1 - t) + (n2 + (n3 - n2) * s) * t) * 1.5;
  };
}
function dataTexture(size, fn) {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x / size, y / size), i = (y * size + x) * 4;
    for (let k = 0; k < 4; k++) d[i + k] = clamp(c[k] * 255, 0, 255);
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let _noise, _waves;
// R smooth fbm, G billows, B fine fbm, A large soft shapes. All 0..1 around .5.
export function noiseTexture() {
  if (_noise) return _noise;
  const n = periodic(3), sum = (x, y, f, o, fn) => {
    let a = .5, s = 0;
    for (let i = 0; i < o; i++) {
      s += a * fn(n(x * f + i * 7.3, y * f + i * 3.1, f));
      a *= .5;
      f *= 2;
    }
    return s;
  };
  return _noise = dataTexture(256, (x, y) => [sum(x, y, 4, 5, v => v) * .75 + .5, 1 - sum(x, y, 5, 5, v => Math.abs(v)) * 1.7, sum(x, y, 16, 4, v => v) * .75 + .5, sum(x, y, 2, 3, v => v) * .75 + .5]);
}
// RG slope of small water waves, B height, A foam cells.
export function waveTexture() {
  if (_waves) return _waves; const S = 256, r = rng(11), H = new Float32Array(S * S), n = periodic(8);
  const dirs = Array.from({ length: 26 }, (_, i) => {
    const k = 2 + i * .75, a = r.range(-1.3, 1.3);
    return [Math.round(Math.sin(a) * k), Math.round(Math.cos(a) * k) || 1, r() * 6.28, 1 / (1.5 + k)];
  });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0;
    const u = x / S + n(x / S * 3, y / S * 3, 3) * .06, v = y / S + n(x / S * 3 + 9, y / S * 3, 3) * .06;
    for (const [a, b, p, w] of dirs) h += w * (1 - Math.abs(Math.sin((a * u + b * v) * 3.1416 * 2 + p)));
    H[y * S + x] = h;
  }
  const at = (x, y) => H[((y + S) % S) * S + (x + S) % S], pts = Array.from({ length: 90 }, () => [r(), r()]);
  return _waves = dataTexture(S, (u, v) => {
    const x = Math.round(u * S), y = Math.round(v * S);
    let a = 9, b = 9;
    for (const [px, py] of pts) {
      let dx = Math.abs(px - u), dy = Math.abs(py - v);
      dx = Math.min(dx, 1 - dx);
      dy = Math.min(dy, 1 - dy);
      const d = Math.hypot(dx, dy);
      if (d < a) {
        b = a;
        a = d;
      } else if (d < b) b = d;
    }
    return [(at(x + 1, y) - at(x - 1, y)) * 2.2 + .5, (at(x, y + 1) - at(x, y - 1)) * 2.2 + .5, at(x, y) / 3.4, 1 - clamp((b - a) * 16)];
  });
}

// Tiling 3D noise for the volumetric clouds: R soft lumps, G fine cauliflower detail.
let _volume;
export function volumeTexture() {
  if (_volume) return _volume; const S = 64, d = new Uint8Array(S * S * S * 4);
  const worley = (cells, seed) => {
    const r = rng(seed), p = new Float32Array(cells ** 3 * 3).map(() => r()), w = i => (i + cells) % cells;
    return (x, y, z) => { x *= cells; y *= cells; z *= cells; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let b = 9;
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        const q = (w(X + i) + cells * (w(Y + j) + cells * w(Z + k))) * 3, dx = X + i + p[q] - x, dy = Y + j + p[q + 1] - y, dz = Z + k + p[q + 2] - z, e = dx * dx + dy * dy + dz * dz;
        if (e < b) b = e;
      }
      return 1 - Math.min(1, Math.sqrt(b)); };
  };
  const a = worley(4, 1), b = worley(8, 2), c = worley(16, 3), n = periodic3(5);
  for (let z = 0, i = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) {
    const u = x / S, v = y / S, w = z / S, B = b(u, v, w), soft = n(u * 4, v * 4, w * 4, 4) * .6 + n(u * 8, v * 8, w * 8, 8) * .3 + .5;
    d[i] = clamp((soft * .55 + a(u, v, w) * .6 - .1) * 255, 0, 255); d[i + 1] = clamp((B * .62 + c(u, v, w) * .38) * 255, 0, 255); d[i + 3] = 255;
  }
  const t = new THREE.Data3DTexture(d, S, S, S);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return _volume = t;
}
function periodic3(seed) {
  const r = rng(seed), g = Array.from({ length: 256 }, () => {
    const z = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - z * z);
    return [Math.cos(a) * q, Math.sin(a) * q, z];
  }), p = Array.from({ length: 256 }, () => r.int(256)), f = t => t * t * (3 - 2 * t);
  return (x, y, z, per) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = x - X, v = y - Y, w = z - Z, U = f(u), V = f(v), W = f(w); let s = 0;
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const e = g[(p[(p[(X + i) % per] + (Y + j) % per * 17) & 255] + (Z + k) % per * 57) & 255];
      s += (e[0] * (u - i) + e[1] * (v - j) + e[2] * (w - k)) * (i ? U : 1 - U) * (j ? V : 1 - V) * (k ? W : 1 - W);
    }
    return s * 1.6;
  };
}
