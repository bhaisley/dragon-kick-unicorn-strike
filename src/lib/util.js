// Small shared helpers. No imports from the rest of the game.
import * as THREE from '../../vendor/three.js';

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// Frame-rate independent approach of `a` towards `b`. Larger `rate` is faster.
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const wave = (t, freq = 1, phase = 0) => Math.sin((t * freq + phase) * TAU);

export const ease = {
  outCubic: t => 1 - (1 - t) ** 3,
  inCubic: t => t ** 3,
  inOut: t => t * t * (3 - 2 * t),
  outBack: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  outElastic: t => t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - .75) * TAU / 3) + 1,
};

// Seeded random: const r = rng(7); r() in 0..1, r.range(a,b), r.pick(arr), r.int(n), r.sign()
export function rng(seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r();
  r.int = n => Math.floor(r() * n);
  r.pick = a => a[Math.floor(r() * a.length)];
  r.sign = () => r() < .5 ? -1 : 1;
  return r;
}

// Value/gradient noise on the CPU (for terrain, sculpting, scattering).
const P = (() => { const r = rng(1234), p = new Uint8Array(512), a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = r.int(i + 1);[a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) p[i] = a[i & 255]; return p; })();
const grad = (h, x, y, z) => { const u = (h & 15) < 8 ? x : y, v = (h & 15) < 4 ? y : ((h & 15) === 12 || (h & 15) === 14) ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
export function noise3(x, y = 0, z = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); x -= X; y -= Y; z -= Z;
  const f = t => t * t * t * (t * (t * 6 - 15) + 10), u = f(x), v = f(y), w = f(z);
  const A = P[X & 255] + (Y & 255), AA = P[A & 511] + (Z & 255), AB = P[(A + 1) & 511] + (Z & 255), B = P[(X + 1) & 255] + (Y & 255), BA = P[B & 511] + (Z & 255), BB = P[(B + 1) & 511] + (Z & 255);
  const g = (i, a, b, c) => grad(P[i & 511], a, b, c);
  return lerp(lerp(lerp(g(AA, x, y, z), g(BA, x - 1, y, z), u), lerp(g(AB, x, y - 1, z), g(BB, x - 1, y - 1, z), u), v),
    lerp(lerp(g(AA + 1, x, y, z - 1), g(BA + 1, x - 1, y, z - 1), u), lerp(g(AB + 1, x, y - 1, z - 1), g(BB + 1, x - 1, y - 1, z - 1), u), v), w);
}
export function fbm(x, y = 0, z = 0, oct = 4, gain = .5, lac = 2.03) { let a = .5, s = 0; for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z); x *= lac; y *= lac; z *= lac; a *= gain; } return s; }
export function ridged(x, y = 0, z = 0, oct = 4) { let a = .5, s = 0, w = 1; for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(noise3(x, y, z)); n *= n * w; w = clamp(n * 2); s += a * n; x *= 2.07; y *= 2.07; z *= 2.07; a *= .5; } return s; }

export const col = c => new THREE.Color(c);
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// A canvas-drawn texture. draw(ctx, size)
export function canvasTexture(size, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
