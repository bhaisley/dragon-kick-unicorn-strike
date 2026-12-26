// Signal processing core for the synthesiser. Plain JavaScript on Float32Arrays, no WebAudio, so the
// same code runs in a worker, on the main thread in small slices, or in node.
//
// A "clip" is { l, r, n }: two channels (r may be the same array as l for mono) and a length.
// Effects are generators: they yield now and then so the main thread can take a break. They treat the clip as
// a circle: the last `warm` samples run through first, so a loop has no seam at all.

export const SR = 44100;
export const TAU = Math.PI * 2;
export const hz = midi => 440 * 2 ** ((midi - 69) / 12);
export const db = d => 10 ** (d / 20);
export const cents = c => { const x = c * 5.776226504666211e-4; return 1 + x * (1 + x * (.5 + x * (.16666667 + x * .04166667))); };     // 2^(c/1200), fast
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const samples = sec => Math.max(1, Math.round(sec * SR));

// Seeded random numbers, so every render of a sound is the same.
export function rng(seed = 1) {
  let s = (Math.imul(seed, 2654435761) >>> 0) || 1;
  const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r();
  r.pick = a => a[Math.floor(r() * a.length)];
  return r;
}

export const stereo = n => ({ l: new Float32Array(n), r: new Float32Array(n), n });
export const mono = n => { const l = new Float32Array(n); return { l, r: l, n }; };

// Sine by table, phase in turns.
const TABLE = 8192, SINE = new Float32Array(TABLE + 1);
for (let i = 0; i <= TABLE; i++) SINE[i] = Math.sin(i / TABLE * TAU);
export function sin(p) { const x = (p - Math.floor(p)) * TABLE, i = x | 0; return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i); }

// Band-limited saw and pulse (polyBLEP). p: phase 0..1, d: phase step per sample.
export function saw(p, d) {
  let v = 2 * p - 1;
  if (p < d) { const t = p / d; v -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; v -= t * t + t + t + 1; }
  return v;
}
export function pulse(p, d, w = .5) { let q = p + 1 - w; q -= Math.floor(q); return saw(p, d) - saw(q, d) + 1 - 2 * w; }

// Fast white noise.
export function noise(seed = 1) { let s = (Math.imul(seed + 7, 2654435761) | 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s / 2147483648; }; }

// State-variable filter: run(x), then read lp, bp (peak = q), hp.
export class Svf {
  constructor(fc = 1000, q = .707) { this.a = 0; this.b = 0; this.lp = 0; this.bp = 0; this.hp = 0; this.set(fc, q); }
  set(fc, q = .707) { const g = Math.tan(Math.PI * clamp(fc, 5, SR * .45) / SR); this.g = g; this.k = 1 / q; this.d = 1 / (1 + g * (g + this.k)); return this; }
  run(x) {
    const hp = (x - (this.k + this.g) * this.a - this.b) * this.d, v1 = this.g * hp, bp = v1 + this.a, v2 = this.g * bp, lp = v2 + this.b;
    this.a = bp + v1; this.b = lp + v2; this.lp = lp; this.bp = bp; this.hp = hp; return lp;
  }
}
export class OnePole { constructor(fc) { this.z = 0; this.set(fc); } set(fc) { this.c = 1 - Math.exp(-TAU * Math.min(fc, SR * .45) / SR); return this; } run(x) { return this.z += (x - this.z) * this.c; } }

// Attack, hold/decay to sustain, release. Times in seconds; decay and release are exponential time constants.
export function adsr(t, dur, a, d, s, r) {
  const on = x => x < a ? x / a : s + (1 - s) * Math.exp(-(x - a) / d);
  return t < dur ? on(t) : on(dur) * Math.exp(-(t - dur) / r);
}

// Add a clip into another one. With wrap the tail continues at the start, which makes loops seamless.
export function mix(dst, src, at, gain = 1, pan = 0, wrap = true) {
  const gl = gain * (pan > 0 ? Math.cos(pan * Math.PI / 2) : 1), gr = gain * (pan < 0 ? Math.cos(pan * Math.PI / 2) : 1);
  const { l, r } = dst, a = src.l, b = src.r, N = dst.n; let j = Math.round(at), i = 0; const n = wrap ? src.n : Math.min(src.n, N - j);
  if (wrap) j = ((j % N) + N) % N; else if (j < 0) { i = -j; j = 0; }
  for (; i < n; i++) { l[j] += a[i] * gl; r[j] += b[i] * gr; if (++j === N) j = 0; }
}

// Copy at another speed. rate may be a number or a function of time in seconds.
export function resample(src, rate, n = null) {
  const fn = typeof rate === 'function' ? rate : null; n ??= Math.floor(src.n / rate); const out = src.l === src.r ? mono(n) : stereo(n); let p = 0;
  for (let i = 0; i < n; i++) {
    const k = p | 0, f = p - k; if (k + 1 >= src.n) break;
    out.l[i] = src.l[k] + (src.l[k + 1] - src.l[k]) * f; if (out.r !== out.l) out.r[i] = src.r[k] + (src.r[k + 1] - src.r[k]) * f;
    p += fn ? fn(i / SR) : rate;
  }
  return out;
}

// ---------------------------------------------------------------- effects (circular, sliced)

const BLOCK = 8192;
const TINY = 1e-15;                   // filters that ring down past this are set to zero: denormal numbers are very slow
const biquad = ({ type = 'peak', f, q = .8, gain = 0 }) => {
  const A = 10 ** (gain / 40), w = TAU * Math.min(f, SR * .46) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), sq = 2 * Math.sqrt(A) * al; let b0, b1, b2, a0, a1, a2;
  if (type === 'peak') { b0 = 1 + al * A; b1 = a1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  else if (type === 'low') { b0 = A * (A + 1 - (A - 1) * c + sq); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - sq); a0 = A + 1 + (A - 1) * c + sq; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - sq; }
  else if (type === 'high') { b0 = A * (A + 1 + (A - 1) * c + sq); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - sq); a0 = A + 1 - (A - 1) * c + sq; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - sq; }
  else if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b1 = -(1 + c); b0 = b2 = -b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }          // hp
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
};

// bands: [{ type: 'peak'|'low'|'high'|'lp'|'hp', f, q, gain }]
export function* eq(c, bands, warm = 4096) {
  for (const band of bands) {
    const k = biquad(band);
    for (const x of c.l === c.r ? [c.l] : [c.l, c.r]) { const z = [0, 0]; for (let j = -Math.min(warm, c.n); j < c.n; j += BLOCK) { biquadBlock(x, k, z, j, Math.min(j + BLOCK, c.n)); yield; } }
  }
}
function biquadBlock(x, k, z, from, to) {
  const [b0, b1, b2, a1, a2] = k, n = x.length; let z1 = z[0], z2 = z[1];
  for (let j = from; j < to; j++) { const i = j < 0 ? j + n : j, v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; if (z1 < TINY && z1 > -TINY) z1 = 0; if (z2 < TINY && z2 > -TINY) z2 = 0; if (j >= 0) x[i] = y; }
  z[0] = z1; z[1] = z2;
}

// Warm saturation. amount 0..5 is input drive; a little asymmetry adds even harmonics like tape or tubes.
export function* drive(c, amount, asym = .1) {
  const g = 1 + amount, o = Math.tanh(asym), k = 1 / Math.max(.3, Math.tanh(g * .7) / .7);
  for (const x of c.l === c.r ? [c.l] : [c.l, c.r]) for (let j = 0; j < c.n; j += BLOCK) { const e = Math.min(c.n, j + BLOCK); for (let i = j; i < e; i++) x[i] = (Math.tanh(x[i] * g + asym) - o) * k; yield; }
}

export function* gain(c, g) { for (const x of c.l === c.r ? [c.l] : [c.l, c.r]) for (let j = 0; j < c.n; j += BLOCK * 4) { const e = Math.min(c.n, j + BLOCK * 4); for (let i = j; i < e; i++) x[i] *= g; yield; } }
export function* add(dst, src, g = 1) { for (let j = 0; j < dst.n; j += BLOCK * 2) { const e = Math.min(dst.n, j + BLOCK * 2), { l, r } = dst, a = src.l, b = src.r; for (let i = j; i < e; i++) { l[i] += a[i] * g; r[i] += b[i] * g; } yield; } }
export function* clear(c) { for (let j = 0; j < c.n; j += BLOCK * 8) { c.l.fill(0, j, j + BLOCK * 8); c.r.fill(0, j, j + BLOCK * 8); yield; } }

// Slow modulation always makes a whole number of turns per loop.
const lfoStep = (rate, n) => Math.max(1, Math.round(rate * n / SR)) / n;

// Stereo auto-pan, the classic electric-piano movement.
export function* autopan(c, rate, depth) {
  const s = lfoStep(rate, c.n);
  for (let j = 0; j < c.n; j += BLOCK) { const e = Math.min(c.n, j + BLOCK); for (let i = j; i < e; i++) { const m = sin(i * s) * depth; c.l[i] *= 1 - depth * .5 + m * .5; c.r[i] *= 1 - depth * .5 - m * .5; } yield; }
}

// Modulated delay: chorus (blend .5, a few ms) or tape wow (blend 1). `flutter` adds a faster wobble.
export function* wobble(c, { rate = .6, depth = .002, base = .008, blend = .5, spread = .25, flutter = 0 } = {}) {
  const n = c.n, M = 4095, bl = new Float32Array(M + 1), br = new Float32Array(M + 1), s = lfoStep(rate, n), s2 = lfoStep(rate * 11.3, n); let w = 0;
  for (let k = -Math.min(n, M + 1); k < n; k += BLOCK) {
    const e = Math.min(n, k + BLOCK);
    for (let j = k; j < e; j++) {
      const i = j < 0 ? j + n : j; bl[w] = c.l[i]; br[w] = c.r[i]; const f = flutter ? sin(i * s2) * flutter : 0;
      if (j >= 0) {
        const dl = (base + depth * sin(i * s) + f) * SR, dr = (base + depth * sin(i * s + spread) + f) * SR; let a = w - dl + M + 1, q = a | 0, t = a - q;
        c.l[i] += blend * (bl[q & M] + (bl[q + 1 & M] - bl[q & M]) * t - c.l[i]); a = w - dr + M + 1; q = a | 0; t = a - q; c.r[i] += blend * (br[q & M] + (br[q + 1 & M] - br[q & M]) * t - c.r[i]);
      }
      w = w + 1 & M;
    }
    yield;
  }
}

// Ping-pong echo added on top.
export function* echo(c, { time, feedback = .35, level = .3, lp = 4200, hp = 300 }) {
  const n = c.n, D = samples(time), bl = new Float32Array(D), br = new Float32Array(D), fl = new OnePole(lp), fr = new OnePole(lp), hl = new OnePole(hp), hr = new OnePole(hp); let w = 0;
  const warm = Math.min(n, Math.ceil(Math.log(.001) / Math.log(Math.max(.01, feedback))) * D);
  for (let k = -warm; k < n; k += BLOCK) {
    const e = Math.min(n, k + BLOCK);
    for (let j = k; j < e; j++) {
      const i = j < 0 ? j + n : j, x = (c.l[i] + c.r[i]) * .5 + TINY, a = bl[w], b = br[w]; let u = fl.run(x + b * feedback), v = fr.run(a * feedback * 1.02); u -= hl.run(u); v -= hr.run(v); bl[w] = u; br[w] = v;
      if (j >= 0) { c.l[i] += a * level; c.r[i] += (b + a * .15) * level; } if (++w === D) w = 0;
    }
    yield;
  }
}

// Reverb: input diffusion into eight feedback delay lines. `send` is replaced by the wet signal.
export function* reverb(send, { decay = 1.8, size = 1, damp = 5200, low = 220, pre = .018, width = 1 } = {}) {
  const n = send.n, { l, r } = send, M = 8191, lens = [1129, 1327, 1511, 1733, 1949, 2153, 2389, 2617].map(d => Math.round(d * size)), lines = lens.map(() => new Float32Array(M + 1));
  const g = lens.map(d => 10 ** (-3 * d / (decay * SR))), z = new Float64Array(8), y = new Float64Array(8), c = 1 - Math.exp(-TAU * damp / SR), hl = new OnePole(low), hr = new OnePole(low);
  const PM = 4095, pl = new Float32Array(PM + 1), pr = new Float32Array(PM + 1), pd = Math.min(PM, samples(pre));
  const ap = [142, 379, 107, 277, 151, 389, 113, 283].map(d => ({ b: new Float32Array(d), i: 0, d })), diff = (a, x, k) => { const d = a.b[a.i], v = x - d * k; a.b[a.i] = v; if (++a.i === a.d) a.i = 0; return d + v * k; };
  const s1 = lfoStep(.31, n), s2 = lfoStep(.43, n), warm = Math.min(n, samples(decay * 1.4)); let w = 0;
  for (let k = -warm; k < n; k += BLOCK >> 1) {
    const e = Math.min(n, k + (BLOCK >> 1));
    for (let j = k; j < e; j++) {
      const i = j < 0 ? j + n : j, m = w & PM; pl[m] = l[i] + TINY; pr[m] = r[i] - TINY; let a = pl[m - pd & PM], b = pr[m - pd & PM]; a -= hl.run(a); b -= hr.run(b);
      a = diff(ap[1], diff(ap[0], a, .7), .6); a = diff(ap[3], diff(ap[2], a, .7), .6); b = diff(ap[5], diff(ap[4], b, .7), .6); b = diff(ap[7], diff(ap[6], b, .7), .6);
      const o1 = 6 + 5 * sin(i * s1), o2 = 6 + 5 * sin(i * s2 + .3), f1 = o1 | 0, f2 = o2 | 0, t1 = o1 - f1, t2 = o2 - f2; let sum = 0;
      for (let q = 0; q < 8; q++) {
        const L = lines[q], p = w - lens[q]; let v; if (q === 0 || q === 5) v = L[p - f1 & M] * (1 - t1) + L[p - f1 - 1 & M] * t1;
        else if (q === 2 || q === 7) v = L[p - f2 & M] * (1 - t2) + L[p - f2 - 1 & M] * t2; else v = L[p & M];
        v = z[q] += (v * g[q] - z[q]) * c; y[q] = v; sum += v;
      }
      sum *= .25; for (let q = 0; q < 8; q++) lines[q][w & M] = y[q] - sum + (q & 1 ? b : a) * .5;
      if (j >= 0) { const A = y[0] - y[2] + y[4] - y[6], B = y[1] - y[3] + y[5] - y[7], mid = (A + B) * .5, side = (A - B) * .5 * width; l[i] = (mid + side) * .7; r[i] = (mid - side) * .7; }
      w++;
    }
    yield;
  }
}

// Level detector and gain ride in steps of 16 samples: compressor. thr in dBFS (RMS).
export function* compress(c, { thr = -18, ratio = 2, att = .01, rel = .15, knee = 6, makeup = 0 }) {
  const S = 16, nb = Math.ceil(c.n / S), ka = 1 - Math.exp(-S / (att * SR)), kr = 1 - Math.exp(-S / (rel * SR)), g = new Float32Array(nb + 1), warm = Math.min(nb, Math.ceil(rel * 5 * SR / S)); let e = 0;
  for (let b = -warm; b < nb; b++) {
    const i0 = (b < 0 ? b + nb : b) * S, i1 = Math.min(c.n, i0 + S); let p = 0; for (let i = i0; i < i1; i++) p += c.l[i] * c.l[i] + c.r[i] * c.r[i];
    const lev = 10 * Math.log10(p / (2 * S) + 1e-9), o = lev - thr, red = o < -knee / 2 ? 0 : o > knee / 2 ? o * (1 - 1 / ratio) : (o + knee / 2) ** 2 / (2 * knee) * (1 - 1 / ratio);
    e += (red - e) * (red > e ? ka : kr); if (b >= 0) g[b] = db(makeup - e); if ((b & 1023) === 0) yield;
  }
  g[nb] = g[0]; yield* applySteps(c, g, S);
}
function* applySteps(c, g, S) {
  for (let b = 0; b * S < c.n; b++) { const i0 = b * S, i1 = Math.min(c.n, i0 + S), a = g[b], d = (g[b + 1] - a) / S; for (let i = i0, k = 0; i < i1; i++, k++) { const v = a + d * k; c.l[i] *= v; if (c.r !== c.l) c.r[i] *= v; } if ((b & 1023) === 0) yield; }
}

// Look-ahead limiter: the peak never passes `ceiling`.
export function* limit(c, ceiling = .85, rel = .09) {
  const S = 32, nb = Math.ceil(c.n / S), need = new Float32Array(nb), g = new Float32Array(nb + 1), kr = 1 - Math.exp(-S / (rel * SR)), LA = 7;
  for (let b = 0; b < nb; b++) { let p = 0; for (let i = b * S, e = Math.min(c.n, i + S); i < e; i++) { const a = Math.abs(c.l[i]), d = Math.abs(c.r[i]); if (a > p) p = a; if (d > p) p = d; } need[b] = p > ceiling ? ceiling / p : 1; if ((b & 1023) === 0) yield; }
  const hold = b => Math.min(need[b], need[(b + nb - 1) % nb]); let v = 1;
  for (let k = -Math.min(nb, 800); k < nb; k++) { const b = k < 0 ? k + nb : k; v = Math.min(hold(b), v + (1 - v) * kr); g[b] = v; }
  for (let k = nb + LA; k >= 0; k--) { const b = k % nb, x = g[(b + 1) % nb] + 1 / LA * .6; if (x < g[b]) g[b] = x; }
  g[nb] = g[0]; yield* applySteps(c, g, S);
}

// Sidechain by score instead of by detector: duck at each time in `hits` (seconds), then swell back.
export function* pump(c, hits, { depth = .7, rel = .22 } = {}) {
  const A = samples(.006), R = samples(rel), g = new Float32Array(c.n).fill(1);
  for (const t of hits) { const at = Math.round(t * SR) - A; for (let i = 0; i < A + R; i++) { const j = ((at + i) % c.n + c.n) % c.n, x = i < A ? i / A : 1 - (i - A) / R, v = 1 - depth * (i < A ? x : x * x * (3 - 2 * x)); if (v < g[j]) g[j] = v; } yield; }
  for (let j = 0; j < c.n; j += BLOCK) { const e = Math.min(c.n, j + BLOCK); for (let i = j; i < e; i++) { c.l[i] *= g[i]; c.r[i] *= g[i]; } yield; }
}

// Old-sampler grit: lower sample rate and bit depth.
export function* crush(c, { rate = 26000, bits = 12 }) {
  const step = rate / SR, q = 2 ** (bits - 1);
  for (const x of c.l === c.r ? [c.l] : [c.l, c.r]) { let p = 1, h = 0; for (let j = 0; j < c.n; j += BLOCK) { const e = Math.min(c.n, j + BLOCK); for (let i = j; i < e; i++) { p += step; if (p >= 1) { p -= 1; h = Math.round(x[i] * q) / q; } x[i] = h; } yield; } }
}

// Integrated loudness (ITU-R BS.1770, gated), in LUFS: out.lufs, and the loudest 400 ms: out.max.
const HOP = 4410;
function kWeighted(x, e, z, b0, b1) {
  let [a, b, c, d] = z;
  for (let k = b0; k < b1; k++) { let s = 0; for (let i = k * HOP, q = Math.min(x.length, i + HOP); i < q; i++) { const v = x[i], y = 1.5308412300503478 * v + a; a = -2.6509799951547297 * v + 1.6636551132560204 * y + b; b = 1.169079079921587 * v - .7125954280732254 * y; const w = y + c; c = -2 * y + 1.9891696736297957 * w + d; d = y - .9891990357870394 * w; if (a < TINY && a > -TINY) a = 0; if (b < TINY && b > -TINY) b = 0; if (c < TINY && c > -TINY) c = 0; if (d < TINY && d > -TINY) d = 0; s += w * w; } e[k] += s / HOP; }
  z[0] = a; z[1] = b; z[2] = c; z[3] = d;
}
export function* loudness(c, out) {
  const nb = Math.max(1, Math.floor(c.n / HOP)), e = new Float64Array(nb);
  for (const x of [c.l, c.r]) { const z = [0, 0, 0, 0]; for (let k = 0; k < nb; k += 4) { kWeighted(x, e, z, k, Math.min(nb, k + 4)); yield; } }
  const win = []; for (let b = 0; b + 4 <= nb || b === 0; b++) { let s = 0, k = 0; for (; k < 4 && b + k < nb; k++) s += e[b + k]; win.push(s / k); }
  const L = p => -.691 + 10 * Math.log10(p + 1e-12), mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length), g1 = win.filter(p => L(p) > -70), rel = L(mean(g1)) - 10, g2 = g1.filter(p => L(p) > rel);
  out.lufs = L(mean(g2)); out.max = L(Math.max(...win)); return out;
}

// Run a generator to the end at once (workers, node, short clips).
export function finish(gen) { let s; do s = gen.next(); while (!s.done); return s.value; }

// Tidy a one-shot: remove rumble and DC, trim silence, fade the ends, set the peak.
export function trim(c, peak = .9, { hp = 28, fadeIn = .0008, fadeOut = .012 } = {}) {
  finish(eq(c, [{ type: 'hp', f: hp }], 0)); let p = 0; const abs = i => Math.max(Math.abs(c.l[i]), Math.abs(c.r[i])); for (let i = 0; i < c.n; i++) p = Math.max(p, abs(i));
  let e = c.n - 1; while (e > 400 && abs(e) < p * .0012) e--; const n = Math.min(c.n, e + 1), l = c.l.slice(0, n), r = c.r === c.l ? l : c.r.slice(0, n), g = peak / (p || 1), a = samples(fadeIn), b = Math.min(n, samples(fadeOut));
  for (const x of l === r ? [l] : [l, r]) for (let i = 0; i < n; i++) x[i] *= g * Math.min(1, i / a) * Math.min(1, (n - 1 - i) / b);
  return { l, r, n };
}
