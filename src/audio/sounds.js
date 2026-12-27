// Every sound effect, built from layers. make(v) returns a clip; v is the variant number, so repeats never sound
// identical. Tonal sounds are written in C: the mixer shifts them into the key of the music that is playing.
import { SR, hz, db, clamp, lerp, samples, rng, stereo, mono, sin, saw, pulse, noise, Svf, OnePole, finish, drive, eq, reverb, mix, trim } from './dsp.js';
import * as I from './instruments.js';

// ---------------------------------------------------------------- building blocks

// Curve through [time, value] points; `exp` interpolates pitch-like values smoothly.
const curve = (pts, exp = false) => t => {
  if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i], k = (t - a) / (b - a); return exp ? x * (y / x) ** k : x + (y - x) * k; } return pts[pts.length - 1][1];
};
// Percussive envelope: quick rise, exponential fall.
const perc = (a, d) => t => t < a ? t / a : Math.exp(-(t - a) / d);

// A pitched sound. f, amp: functions of time. fm: [ratio, depth function]. wide: detune between left and right.
function tone(len, f, amp, { fm = null, shape = 'sin', wide = 0, cut = null, q = .8, harm = 0 } = {}) {
  const n = samples(len), c = wide ? stereo(n) : mono(n), fl = new Svf(1000), fr = new Svf(1000); let p = 0, r = 0, m = 0;
  const wave = (x, d) => shape === 'saw' ? saw(x - Math.floor(x), d) : shape === 'square' ? pulse(x - Math.floor(x), d) : sin(x) + (harm ? harm * sin(x * 2) + harm * .5 * sin(x * 3) : 0);
  for (let i = 0; i < n; i++) {
    const t = i / SR, d = f(t) / SR, k = fm ? fm[1](t) * sin(m) : 0, a = amp(t); if (fm) m += d * fm[0]; p += d; if (cut && (i & 15) === 0) { const x = cut(t); fl.set(x, q); fr.set(x, q); }
    let l = wave(p + k, d); if (cut) l = fl.run(l); c.l[i] = l * a; if (wide) { r += d * (1 + wide); let y = wave(r + k, d); if (cut) y = fr.run(y); c.r[i] = y * a; }
  }
  return c;
}
// Moving band of noise: wind, whoosh, fire. f, amp, pan: functions of time.
function air(len, f, amp, { q = 1.2, low = 0, seed = 1, wide = .7, pan = null, flutter = 0 } = {}) {
  const n = samples(len), c = stereo(n), a = noise(seed), b = noise(seed + 77), l = new Svf(500, q), r = new Svf(500, q), fl = new OnePole(26); let u = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR; if ((i & 15) === 0) { const x = f(t); l.set(x, q); r.set(x * 1.04, q); } const x = a(), y = b(); l.run(x); r.run(x + (y - x) * wide);
    if (flutter) u = fl.run(y) * 9 * flutter; const e = amp(t) * (1 + u), p = pan ? pan(t) : 0; c.l[i] = (l.bp + low * l.lp) * e * (1 - Math.max(0, p)); c.r[i] = (r.bp + low * r.lp) * e * (1 + Math.min(0, p));
  }
  return c;
}
// Random little pops: crackling fire, falling debris, sparkles. density: pops per second over time.
function crackle(len, density, { f = [800, 4000], d = [.001, .004], amp = () => 1, seed = 1, tonal = 0 } = {}) {
  const c = stereo(samples(len)), R = rng(seed); let t = .002;
  while (t < len) { const fq = f[0] * (f[1] / f[0]) ** R(), dc = R.range(...d), a = amp(t) * R.range(.3, 1), pan = R(), i0 = Math.floor(t * SR), m = Math.min(c.n - i0, samples(dc * 6)), nz = noise(i0); let ph = 0; for (let i = 0; i < m; i++) { const e = a * Math.exp(-i / SR / dc) * Math.min(1, i / 6), x = e * ((1 - tonal) * nz() + (tonal ? tonal * sin(ph += fq / SR) : sin(ph += fq / SR) * .5)); c.l[i0 + i] += x * (1 - pan * .8); c.r[i0 + i] += x * (.2 + pan * .8); } t += -Math.log(1 - R() * .999) / Math.max(1, density(t)); }
  return c;
}
// Layers: [clip, gain, start seconds, pan].
function stack(...parts) { const o = stereo(Math.max(...parts.map(([c, , at = 0]) => c.n + samples(at) + 1))); for (const [c, g, at = 0, pan = 0] of parts) mix(o, c, at * SR, g, pan, false); return o; }
const warm = (c, amount = .6) => { finish(drive(c, amount)); return c; };
const shape = (c, bands) => { finish(eq(c, bands, 0)); return c; };
const pad = (c, sec) => { const o = stereo(c.n + samples(sec)); mix(o, c, 0, 1, 0, false); return o; };
// Print a little room into a sound (the mixer adds the shared reverb on top).
function room(c, amount, o = {}) { const w = pad(c, (o.decay || 1) * .9), s = { l: w.l.slice(), r: w.r.slice(), n: w.n }; finish(reverb(s, { decay: 1, damp: 5500, low: 250, pre: .01, ...o })); mix(w, s, 0, amount, 0, false); return w; }
const N = name => ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[name[0]] + (+name[1] + 1) * 12;        // plain notes only: 'G5'
const chime = (notes, gap, inst = I.bell, vel = .8, len = .4, opts) => stack(...notes.map((m, i) => [inst(typeof m === 'string' ? N(m) : m, len, vel, opts), 1, i * gap, notes.length > 1 ? (i / (notes.length - 1) - .5) * .5 : 0]));

// A voice or animal: glottal buzz with breath through moving formants.
//   pitch, amp, breath: curves in time. form: [[time, [F1, F2, F3]], ...]. rough: growl. size: 1 child, .5 huge.
//   bright: strength of the upper formants. A shout has about twice as much there as a calm voice.
function voice({ len, pitch, amp, breath = () => .08, form, size = 1, rough = 0, roughHz = 0, q = 8, seed = 1, tilt = 5200, wide = .15, bright = 1.6 }) {
  const n = samples(len), c = stereo(n), nz = noise(seed), F = [0, 1, 2].map(k => curve(form.map(([t, f]) => [t, f[k] * size]))), fs = [new Svf(), new Svf(), new Svf(), new Svf(3900 * size, 7)], g = [1, .62 * bright, .4 * bright, .22 * bright], body = new OnePole(420 * size), lp = new OnePole(tilt), jit = new OnePole(40), am = new OnePole(roughHz || 90);
  let p = 0, d2 = 0;
  const D = new Float32Array(1024); let w = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, e = nz(); if ((i & 15) === 0) for (let k = 0; k < 3; k++) fs[k].set(F[k](t), q * (1 + k * .5)); jit.run(e);
    const f = pitch(t) * (1 + jit.z * .25 * (1 + rough * 3)), d = f / SR; p += d; if (p >= 1) { p -= 1; d2 ^= 1; }
    const sub = 1 - rough * .45 * d2, gr = 1 + rough * am.run(e) * 6, x = lp.run(saw(p, d)) * sub * gr + e * breath(t); let o = lp.z * .1; for (let k = 0; k < 4; k++) { fs[k].run(x); o += fs[k].bp * fs[k].k * g[k]; }
    o = (o - body.run(o) * .55) * amp(t); D[w] = o; c.l[i] = o; c.r[i] = o * (1 - wide) + D[w - 420 & 1023] * wide; w = w + 1 & 1023;
  }
  return c;
}
const AH = [900, 1500, 2900], EE = [380, 2500, 3300], OH = [560, 950, 2700], OO = [380, 800, 2500], EH = [680, 1950, 2850];

// Metal struck once: inharmonic partials.
function clang(f, d, { seed = 1, count = 7, bright = 1 } = {}) { const n = samples(d * 5), c = stereo(n), R = rng(seed); for (let k = 0; k < count; k++) { const fk = f * [1, 1.47, 2.09, 2.76, 3.41, 4.18, 5.43, 6.8][k] * R.range(.985, 1.015), a = R.range(.5, 1) / (1 + k * .5 / bright), dk = d / (1 + k * .45), pan = R(); let p = R(); for (let i = 0; i < n; i++) { const x = a * sin(p += fk / SR) * Math.exp(-i / SR / dk) * Math.min(1, i / 30); c.l[i] += x * (1 - pan * .6); c.r[i] += x * (.4 + pan * .6); } } return c; }
const thud = (f0, f1, sweep, decay, len = decay * 5) => tone(len, t => f1 + (f0 - f1) * Math.exp(-t / sweep), perc(.0015, decay));
// Band noise is quiet for its peak, so slaps are driven hard: this is what makes a hit read on small speakers.
const slap = (f, d, seed = 1) => { const c = air(.05 + d * 6, () => f, perc(.0006, d), { q: .8, seed, low: .4, wide: .35 }); for (let i = 0; i < c.n; i++) { c.l[i] = Math.tanh(c.l[i] * 3.2); c.r[i] = Math.tanh(c.r[i] * 3.2); } return c; };

// ---------------------------------------------------------------- the sounds

const PENTA = [84, 86, 88, 91, 93, 96];           // C6 D6 E6 G6 A6 C7
const make = {
  // Heroes' shots: heard constantly, so short, soft and tuneful.
  magic: v => {
    const a = PENTA[[2, 3, 4, 1][v]];
    return stack(
      [I.bell(a, .06, .55, { decay: .055 }), .55, 0, -.2],
      [I.bell(a + [3, 2, 3, 2][v], .08, .5, { decay: .075 }), .45, .038, .25],
      [tone(.2, t => 700 + 1500 * Math.exp(-t / .045), perc(.004, .045), { wide: .004 }), .34],
      [air(.22, curve([[0, 6500], [.2, 2600]]), perc(.008, .05), { seed: 5 + v }), .3],
      [thud(330, 170, .02, .035), .3]
    );
  },
  tech: v => {
    const f = [1, 1.06, .94, 1.12][v];
    return warm(stack(
      [tone(.24, t => (230 + 1250 * Math.exp(-t / .034)) * f, perc(.002, .06), { fm: [.5, t => .35 * Math.exp(-t / .05)], wide: .006 }), .6],
      [tone(.16, t => (460 + 2100 * Math.exp(-t / .022)) * f, perc(.001, .03), { shape: 'square', cut: () => 2600 }), .16],
      [slap(3000, .014, 11 + v), .3],
      [thud(210, 105, .016, .045), .4]
    ), .5);
  },
  missile: v => stack(
    [air(.95, curve([[0, 500], [.12, 1900], [.9, 650]], true), curve([[0, 0], [.03, 1], [.2, .75], [.95, 0]]), { q: .9, low: .6, seed: 21 + v, flutter: .5, pan: curve([[0, -.3], [.9, .4]]) }), .55],
    [tone(.8, curve([[0, 320], [.1, 900], [.8, 1350]], true), curve([[0, 0], [.05, .5], [.8, 0]]), { wide: .008 }), .1],
    [thud(170, 60, .03, .1), .75],
    [slap(1400, .02, 23 + v), .35]
  ),

  hit: v => stack(
    [thud(420 - v * 40, 200 - v * 12, .012, .032), .5],
    [clang(980 + v * 130, .05, { seed: 31 + v, count: 6, bright: 1.6 }), .3],
    [slap(2600, .014, 33 + v), .6]
  ),
  bigHit: v => warm(stack(
    [thud(270, 74, .026, .12), .85],
    [clang(360 + v * 50, .17, { seed: 41 + v }), .3],
    [slap(1700, .035, 43 + v), .75],
    [slap(650, .06, 44 + v), .45],
    [air(.4, curve([[0, 3000], [.35, 520]], true), perc(.002, .09), { low: .6, seed: 45 + v }), 1.2],
    [crackle(.4, () => 45, { seed: 47 + v, amp: t => Math.exp(-t / .12) }), .22]
  ), .8),
  explode: v => room(warm(stack(
    [thud(210 - v * 12, 50, .05, .16, 1.1), .85],
    [air(1, curve([[0, 4200], [.14, 1500], [.9, 320]], true), perc(.002, .2), { low: .8, q: .7, seed: 51 + v }), 2.1],
    [slap(2200, .03, 53 + v), .7],
    [slap(700, .07, 54 + v), .4],
    [crackle(.9, t => 90 * Math.exp(-t / .3), { seed: 55 + v, amp: t => .3 + .7 * Math.exp(-t / .3) }), .5],
    [clang(520 + v * 70, .12, { seed: 57 + v }), .12, .03]
  ), 1), .18, { decay: .8 }),
  explodeBig: v => room(warm(stack(
    [thud(170, 38, .09, .42, 2.6), .95],
    [thud(130, 44, .06, .3, 1.6), .6, .17],
    [air(2.6, curve([[0, 3600], [.2, 1100], [2.4, 130]], true), t => perc(.003, .5)(t) + (t > .17 ? .6 * Math.exp(-(t - .17) / .5) : 0), { low: 1, q: .7, seed: 61 + v, flutter: .35 }), 1.7],
    [slap(1900, .05, 63 + v), .8],
    [slap(500, .12, 64 + v), .45, .01],
    [crackle(2.4, t => 110 * Math.exp(-t / .8), { seed: 65 + v, d: [.001, .008], amp: t => .25 + .75 * Math.exp(-t / .7) }), .3],
    [clang(230, .5, { seed: 67 + v }), .16, .04],
    [clang(410, .3, { seed: 69 + v }), .1, .3, .4]
  ), 1.2), .25, { decay: 1.8, damp: 3800 }),

  kick: v => warm(stack(
    [air(.16, curve([[0, 700], [.07, 2700 + v * 200], [.15, 900]], true), curve([[0, 0], [.06, 1], [.075, .3], [.16, 0]]), { q: 1.6, seed: 71 + v }), 1],
    [thud(260 - v * 15, 84, .022, .08), .8, .062],
    [slap(2000 + v * 250, .02, 73 + v), .95, .062],
    [slap(720, .04, 75 + v), .6, .064],
    [thud(700, 300, .01, .02), .35, .062]
  ), .9),
  punch: v => warm(stack(
    [air(.1, curve([[0, 900], [.045, 2500], [.1, 900]], true), curve([[0, 0], [.036, .8], [.05, .2], [.1, 0]]), { q: 1.6, seed: 81 + v }), .8],
    [thud(300 - v * 20, 104, .016, .05), .75, .038],
    [slap(2400 + v * 220, .015, 83 + v), .95, .038],
    [slap(900, .028, 85 + v), .6, .04]
  ), .9),
  // "Hi-YAH!" in a child's voice.
  hiya: v => { const p = [1, 1.09, .95, 1.04][v], long = [.52, .44, .5, .6][v]; return room(voice({ len: long + .1, seed: 91 + v, size: 1.08, q: 6, wide: .2, tilt: 9000, bright: 2.6, pitch: curve([[0, 390 * p], [.09, 500 * p], [.15, 430 * p], [.21, 610 * p], [.3, 660 * p], [long, 430 * p]], true), amp: curve([[0, 0], [.03, .35], [.07, .8], [.13, .62], [.17, .5], [.22, 1], [long * .7, .85], [long, 0]]), breath: curve([[0, 1.6], [.045, .9], [.075, .08], [.3, .07], [long, .4]]), form: [[0, AH], [.06, AH], [.13, EE], [.175, EE], [.235, AH], [long, [820, 1400, 2850]]] }), .16, { decay: .6 }); },
  swoosh: v => air(.42, curve([[0, 420], [.17, 1700 + v * 350], [.4, 480]], true), t => Math.sin(clamp(t / .42) * Math.PI) ** 2.2, { q: 1.5, seed: 101 + v, low: .15, pan: v & 1 ? curve([[0, .7], [.42, -.7]]) : curve([[0, -.7], [.42, .7]]) }),

  // Blaster Corn: three seconds of rising rainbow.
  rainbow: () => {
    const L = 3, ch = [48, 55, 60, 64, 67, 71, 74], up = curve([[0, -5], [.35, 0], [2.6, 7], [3, 7]]), amp = curve([[0, 0], [.12, .8], [.4, .7], [2.5, 1], [3, 0]]), parts = ch.map((m, i) => [tone(L, t => hz(m + up(t)) * (1 + .004 * sin(t * 6 + i * .3)), amp, { shape: 'saw', wide: .009, cut: t => 700 + 5200 * (t / L) ** 1.3 + 900 * sin(t * 7), q: 1.2 }), .16, 0, (i / 6 - .5) * .7]);
    const run = [];
    for (let i = 0, t = .1; t < 2.75; i++) { run.push([I.bell(72 + [0, 2, 4, 7, 9, 12, 14, 16][i % 8] + Math.round(up(t)) + (t > 1.4 ? 12 : 0), .12, .75), .2 + .12 * t / 3, t, Math.sin(i * 1.9) * .7]); t += lerp(.105, .058, t / 3); }
    return room(warm(stack(...parts, ...run, [air(L, curve([[0, 900], [2.6, 7000], [3, 4000]], true), amp, { q: 1, seed: 111, flutter: .4 }), .22], [tone(L, t => hz(36 + up(t)), amp, { harm: .4 }), .5], [thud(200, 46, .05, .25), .8], [I.bell(96, .6, .9), .35, 2.62], [I.bell(103, .6, .8), .3, 2.7]), .5), .3, { decay: 1.6, damp: 7000 });
  },
  fireCharge: () => {
    const L = 1.5, a = curve([[0, 0], [.2, .35], [1.35, 1], [1.5, 0]]);
    return warm(stack(
      [air(L, curve([[0, 260], [1.45, 1500]], true), a, { q: .8, low: 1, seed: 121, flutter: 1.1 }), .6],
      [tone(L, curve([[0, 62], [1.45, 165]], true), a, { shape: 'saw', wide: .008, cut: t => 260 + 900 * (t / L) ** 2, q: 1.5 }), .42],
      [crackle(L, t => 25 + 90 * t, { seed: 123, amp: t => .3 + .6 * t / L }), .35],
      [tone(L, curve([[0, 330], [1.45, 880]], true), t => a(t) * .5 * (1 + .4 * sin(t * (6 + t * 8))), { wide: .01 }), .16]
    ), .8);
  },
  fireball: v => room(warm(stack(
    [thud(170, 40, .07, .34, 1.8), 1],
    [air(1.8, curve([[0, 500], [.1, 2400], [.5, 900], [1.7, 220]], true), curve([[0, 0], [.025, 1], [.35, .8], [1.8, 0]]), { q: .7, low: 1, seed: 131 + v, flutter: .9, pan: curve([[0, -.15], [1.5, .15]]) }), .85],
    [crackle(1.6, t => 80 * Math.exp(-t / .6), { seed: 133 + v }), .3],
    [tone(.7, curve([[0, 240], [.08, 420], [.7, 90]], true), perc(.01, .2), { shape: 'saw', cut: () => 900, wide: .01 }), .3]
  ), 1), .2, { decay: 1.1, damp: 3600 }),
  // The friendly dragon: a big round "rrrAAwr" that curls up at the end.
  roar: v => {
    const p = [1, .9][v];
    return room(shape(warm(stack(
      [voice({ len: 1.35, seed: 141 + v, size: .62, rough: .85, roughHz: 45, q: 5, tilt: 4200, bright: 1.9, pitch: curve([[0, 78 * p], [.25, 128 * p], [.6, 138 * p], [1.05, 92 * p], [1.3, 104 * p]], true), amp: curve([[0, 0], [.08, .55], [.28, 1], [.7, .95], [1.1, .5], [1.35, 0]]), breath: curve([[0, .5], [.3, .32], [1.3, .5]]), form: [[0, OO], [.22, OH], [.42, AH], [.8, AH], [1.15, OH], [1.35, OO]] }), 1],
      [voice({ len: 1.3, seed: 143 + v, size: .8, rough: .6, q: 6, pitch: curve([[0, 156 * p], [.3, 258 * p], [.6, 276 * p], [1.1, 180 * p]], true), amp: curve([[0, 0], [.2, .5], [.7, .45], [1.2, 0]]), breath: () => .3, form: [[0, OH], [.4, AH], [1.2, OH]] }), .42],
      [air(1.3, curve([[0, 200], [.4, 620], [1.3, 180]], true), curve([[0, 0], [.3, .8], [1.3, 0]]), { low: 1.2, seed: 145 + v, flutter: .8 }), .7]
    ), 1.3), [{ type: 'low', f: 200, gain: 5 }]), .2, { decay: 1.2, damp: 3200 });
  },
  // Unicorn whinny: high, then tumbling down in quick shakes, with a soft snort.
  neigh: v => {
    const p = [1, 1.08][v], shake = curve([[0, 0], [.18, .02], [.4, .1], [1, .07]]), fall = curve([[0, 520 * p], [.16, 1010 * p], [.32, 1080 * p], [1, 430 * p]], true), rate = t => 13 - 3.5 * t;
    return room(stack(
      [voice({ len: 1.12, seed: 151 + v, size: 1.05, q: 5, rough: .22, tilt: 6000, bright: 2, pitch: t => fall(t) * (1 + shake(t) * sin(t * rate(t))), amp: t => curve([[0, 0], [.05, .5], [.2, 1], [.8, .7], [1.1, 0]])(t) * (1 - 3.6 * shake(t) * (.5 + .5 * sin(t * rate(t) + .3))), breath: () => .16, form: [[0, EE], [.2, EH], [.55, [640, 1700, 2800]], [1.1, OH]] }), .9],
      [air(.36, () => 520, t => Math.sin(clamp(t / .36) * Math.PI) * (.5 + .5 * sin(t * 27)), { low: 1.2, seed: 153, q: .8 }), .32, 1.02]
    ), .2, { decay: .9 });
  },
  bark: v => {
    const p = [1, 1.12, .93][v], one = s => voice({ len: .19, seed: s, size: 1.02, q: 5, rough: .3, tilt: 7000, bright: 2.2, pitch: curve([[0, 400 * p], [.035, 800 * p], [.09, 690 * p], [.18, 360 * p]], true), amp: curve([[0, 0], [.008, .9], [.06, 1], [.12, .5], [.19, 0]]), breath: curve([[0, .7], [.03, .2], [.19, .3]]), form: [[0, OH], [.03, AH], [.1, [820, 1350, 2800]], [.19, OO]] });
    return room(stack(
      [one(161 + v), 1],
      [thud(300, 180, .02, .03), .4],
      ...(v === 2 ? [] : [[one(165 + v), .85, .21]])
    ), .12, { decay: .5 });
  },
  jet: v => stack(
    [air(1.1, curve([[0, 380], [.16, 1500], [1, 520]], true), curve([[0, 0], [.07, 1], [.4, .7], [1.1, 0]]), { q: .7, low: .8, seed: 171 + v, flutter: .45, pan: curve([[0, -.2], [1, .2]]) }), .8],
    [tone(1, curve([[0, 90], [.15, 210], [1, 120]], true), curve([[0, 0], [.08, .7], [1, 0]]), { shape: 'saw', wide: .012, cut: () => 520 }), .4],
    [thud(150, 55, .03, .1), .6]
  ),

  // Rewards: all in the key of the song.
  star: v => stack(
    [chime(['G5', 'C6'], .045, I.bell, .72, .16, { decay: .24 }), .75],
    [chime([96], 0, I.bell, .5, .2, { decay: .3 }), .3, .09],
    [I.koto(84, .2, .7), .45, .045],
    [air(.25, curve([[0, 5000], [.25, 9000]]), perc(.01, .07), { seed: 181 + v }), .07]
  ),
  gem: () => room(stack(
    [chime(['C6', 'E6', 'B6', 'D7'], .05, I.bell, .75, .5), .6],
    [chime(['C5', 'G5'], .05, I.vibes, .8, .5), .6],
    [crackle(.7, () => 26, { f: [3000, 8000], d: [.02, .05], tonal: 1, seed: 191, amp: t => .5 * Math.exp(-t / .3) }), .25]
  ), .3, { decay: 1.3, damp: 8000 }),
  heart: () => room(stack(
    [chime(['C5', 'E5', 'G5', 'C6'], .07, I.vibes, .8, .5), .8],
    [chime(['E6', 'G6'], .07, I.bell, .5, .4), .3, .21],
    [stack(...[60, 64, 67].map(m => [I.strings(m, .5, .6, { a: .06 }), .3])), .8],
    [thud(120, 62, .03, .1), .5]
  ), .25, { decay: 1.2 }),
  ring: () => room(stack(
    [air(.7, curve([[0, 600], [.25, 3800], [.7, 1200]], true), t => Math.sin(clamp(t / .7) * Math.PI) ** 1.6, { seed: 201, pan: curve([[0, -.6], [.7, .6]]) }), .4],
    [chime(['C5', 'E5', 'G5', 'A5', 'C6', 'E6', 'G6'], .042, I.bell, .7, .4), .5],
    [stack(...[60, 67, 72, 76].map(m => [I.superSaw(m, .35, .7, { a: .05, r: .16 }), .22])), .9, .05]
  ), .3, { decay: 1.4, damp: 7500 }),
  ready: () => room(stack(
    [air(.3, curve([[0, 800], [.28, 6000]], true), curve([[0, 0], [.27, 1], [.3, 0]]), { seed: 211 }), .3],
    [stack(...[60, 64, 67, 71, 74].map((m, i) => [I.superSaw(m, .55, .85, { r: .2 }), .26, 0, (i - 2) * .2])), 1, .26],
    [chime(['C6', 'E6', 'G6', 'B6', 'D7', 'G7'], .05, I.bell, .8, .5), .4, .28],
    [thud(180, 60, .03, .14), .8, .26],
    [slap(2200, .03, 213), .3, .26]
  ), .3, { decay: 1.5, damp: 7500 }),
  levelUp: () => room(stack(
    [chime(['C5', 'E5', 'G5', 'C6', 'E6'], .085, I.lead, .75, .1), .42],
    [chime(['C6', 'E6', 'G6', 'C7', 'E7'], .085, I.bell, .75, .4), .45],
    [stack(...[60, 64, 67, 72].map(m => [I.brass(m, .5, .85), .34])), 1, .42],
    [chime(['G6', 'C7'], .06, I.bell, .8, .6), .4, .45],
    [thud(170, 58, .03, .14), .8, .42]
  ), .3, { decay: 1.4 }),

  // Trouble, but the soft kind.
  hurt: v => warm(stack(
    [thud(330, 120, .03, .09), .9],
    [slap(1100, .03, 221 + v), .5],
    [tone(.5, t => (520 - 520 * t) * (1 + .09 * sin(t * 17)), perc(.012, .15), { harm: .4, wide: .006 }), .42, .03]
  ), .6),
  bubble: v => stack(
    ...[0, .085, .16, .25, .33].map((at, i) => [tone(.2, t => (260 + i * 85) * (1 + 1.5 * clamp(t / .11)), t => Math.sin(clamp(t / .15) * Math.PI) ** .8, { harm: .15, wide: .004 }), .5 - i * .04, at, (i % 2 - .5) * .6]),
    [stack(...[67, 72, 76].map(m => [I.vibes(m, .4, .5), .2])), .9, .34],
    [air(.6, curve([[0, 700], [.5, 2600]], true), t => Math.sin(clamp(t / .6) * Math.PI), { seed: 231 + v }), .1]
  ),
  // Wah, wah, wah, waaah: a life is lost
  lifeLost: () => stack(...[[58, .3, 0], [57, .3, .32], [56, .3, .64], [55, .75, .96]].map(([m, d, at]) => [I.brass(m, d, .55), .5, at])),
  bubblePop: v => stack(
    [tone(.1, t => (420 + v * 50) * (1 + 3.2 * clamp(t / .035)), perc(.001, .022), { harm: .2 }), .9],
    [slap(3000, .008, 241 + v), .5],
    [crackle(.3, () => 40, { f: [1200, 3600], d: [.01, .02], tonal: 1, seed: 243 + v, amp: t => .6 * Math.exp(-t / .1) }), .3, .02],
    [thud(260, 140, .01, .03), .4]
  ),
  warn: () => {
    const beep = f => tone(.2, () => f, curve([[0, 0], [.012, 1], [.13, .85], [.2, 0]]), { shape: 'square', wide: .005, cut: () => 1500, q: 1 });
    return room(stack(
      [beep(659), .5],
      [beep(523), .5, .2],
      [beep(659), .5, .46],
      [beep(523), .5, .66],
      [tone(.9, () => 131, curve([[0, 0], [.05, .5], [.9, 0]]), { shape: 'saw', cut: () => 420, wide: .01 }), .35]
    ), .2, { decay: .8 });
  },
  // Giant robot horn: brass cluster, growl and grinding metal.
  bossRoar: () => {
    const a = curve([[0, 0], [.12, .8], [.5, 1], [1.5, .8], [2.3, 0]]);
    return room(warm(stack(
      ...[28, 35, 40, 41].map((m, i) => [tone(2.3, t => hz(m) * (1 + .06 * Math.exp(-t / .12) - .05 * clamp((t - 1.4) / .9)), a, { shape: 'saw', wide: .011, cut: curve([[0, 300], [.45, 3400], [1.4, 2100], [2.3, 300]], true), q: 1.3 }), .42 - i * .03]),
      [voice({ len: 2.3, seed: 251, size: .42, rough: 1, roughHz: 32, q: 5, tilt: 3000, bright: 1.7, pitch: curve([[0, 58], [.5, 92], [1.4, 82], [2.3, 46]], true), amp: a, breath: () => .4, form: [[0, OO], [.5, AH], [1.5, AH], [2.3, OO]] }), .8],
      [tone(2.2, curve([[0, 190], [.6, 330], [2.2, 120]], true), t => a(t) * (.5 + .5 * sin(t * 31)), { shape: 'square', cut: () => 2200, wide: .02 }), .2],
      [thud(120, 36, .08, .6, 2.2), .9],
      [clang(170, .6, { seed: 253 }), .16]
    ), 1.4), .28, { decay: 2, damp: 3200 });
  },
  laser: v => warm(stack(
    [tone(1.25, curve([[0, 900], [.07, 210], [1.2, 175]], true), curve([[0, 0], [.008, 1], [.9, .75], [1.25, 0]]), { shape: 'saw', wide: .014, cut: curve([[0, 5200], [.12, 1700], [1.2, 800]], true), q: 1.6 }), .42],
    [tone(1.2, () => 87.5, curve([[0, 0], [.02, 1], [.9, .8], [1.2, 0]]), { fm: [2.01, t => .5 + .2 * sin(t * 19)], harm: .4 }), .6],
    [air(1.2, () => 2600, curve([[0, 0], [.01, .9], [.2, .45], [1.2, 0]]), { seed: 261 + v, flutter: .9 }), .2],
    [thud(240, 60, .025, .12), .8]
  ), .8),
  // Out pops the alien: slide whistle up, down, and a tiny parachute "fwump".
  eject: v => {
    const top = [1650, 1850][v], f = curve([[0, 420], [.34, top], [.42, top * .97], [1.05, 380]], true);
    return stack(
      [thud(300, 130, .02, .05), .7],
      [slap(2400, .012, 271), .5],
      [tone(1.08, t => f(t) * (1 + .018 * sin(t * 7.5)), curve([[0, 0], [.03, .8], [.34, 1], [.9, .7], [1.08, 0]]), { harm: .12, wide: .003 }), .5, .02],
      [air(1.05, t => f(t) * 1.02, curve([[0, 0], [.05, .8], [1.05, 0]]), { q: 6, seed: 273 }), .1, .02],
      [air(.3, curve([[0, 1200], [.25, 300]], true), perc(.02, .08), { low: .8, seed: 275 }), .5, 1.02]
    );
  },

  // Menus: little wooden and glass sounds.
  select: v => stack([I.koto([84, 86, 88][v], .12, .6), .7], [thud(900, 620, .006, .014), .35], [slap(3200, .004, 281 + v), .18]),
  confirm: () => stack([chime(['G5', 'D6'], .075, I.koto, .85, .3), .8], [chime(['G6', 'D7'], .075, I.bell, .6, .3), .3], [thud(300, 150, .015, .04), .5]),
  back: () => stack([chime(['D6', 'G5'], .07, I.koto, .7, .2), .7], [thud(260, 130, .015, .04), .4]),
  pause: () => stack([chime(['C6', 'G5', 'E5'], .08, I.vibes, .7, .2), .8], [thud(220, 110, .02, .05), .4]),
  count: () => stack([I.vibes(76, .12, .9), .8], [I.koto(76, .15, .8), .4], [thud(500, 300, .01, .03), .4]),
  lock: () => stack(
    [tone(.07, () => 1568, curve([[0, 0], [.004, 1], [.05, .8], [.07, 0]]), { harm: .3 }), .3],
    [tone(.09, () => 2093, curve([[0, 0], [.004, 1], [.06, .7], [.09, 0]]), { harm: .3 }), .3, .06]
  ),
};

// Per sound: v variants, g level in dB, verb send, max voices, gap seconds between starts, duck (music dips by this share),
// key: follow the song's key, jit: random pitch in semitones, pri: higher survives when voices run out.
const T = (v, g, verb, voices, gap, o = {}) => ({ v, g, verb, voices, gap, duck: 0, key: 0, jit: .35, pri: 1, ...o });
const TABLE = {
  magic: T(4, -8.5, .16, 4, .045, { key: 1, jit: 0, pri: 0 }), tech: T(4, -11, .12, 4, .045, { jit: .5, pri: 0 }), missile: T(2, -9, .15, 3, .09),
  hit: T(3, -8, .08, 4, .03, { jit: 1, pri: 0 }), bigHit: T(3, -5, .16, 3, .06, { jit: .8, duck: .12, pri: 2 }), explode: T(3, -6, .2, 4, .05, { jit: 2, duck: .18, pri: 2 }), explodeBig: T(2, -5, .3, 2, .15, { duck: .45, pri: 4 }),
  kick: T(3, -4, .1, 3, .06, { jit: .7, duck: .1, pri: 2 }), punch: T(3, -5, .08, 3, .05, { jit: .8, pri: 2 }), hiya: T(4, -3, .2, 2, .12, { jit: .5, pri: 3 }), swoosh: T(3, -9, .12, 3, .05, { jit: 1.2 }),
  rainbow: T(1, -5, .25, 1, .5, { key: 1, jit: 0, duck: .4, pri: 5 }), fireCharge: T(1, -5, .15, 2, .3, { duck: .15, pri: 4 }), fireball: T(2, -5, .2, 2, .2, { duck: .35, pri: 5 }), roar: T(2, -3, .25, 2, .3, { duck: .25, pri: 4 }), neigh: T(2, -6, .25, 2, .3, { pri: 3 }), bark: T(3, -6, .15, 3, .1, { jit: .8, pri: 3 }), jet: T(2, -11, .1, 2, .15, { jit: .8 }),
  star: T(2, -8, .22, 4, .04, { key: 1, jit: 0, pri: 2 }), gem: T(1, -7, .3, 2, .08, { key: 1, jit: 0, pri: 3 }), heart: T(1, -5, .25, 2, .1, { key: 1, jit: 0, pri: 3 }), ring: T(1, -5.5, .3, 2, .1, { key: 1, jit: 0, pri: 3 }), ready: T(1, -4, .28, 2, .2, { key: 1, jit: 0, duck: .2, pri: 4 }), levelUp: T(1, -4, .28, 1, .2, { key: 1, jit: 0, duck: .3, pri: 4 }),
  hurt: T(2, -5, .1, 2, .1, { duck: .2, pri: 4 }), bubble: T(2, -7, .2, 2, .15, { key: 1, jit: 0, pri: 3 }), lifeLost: T(1, -7, .15, 1, .5, { jit: 0, duck: .6, pri: 5 }), bubblePop: T(3, -4, .15, 3, .05, { jit: 1.2, pri: 2 }), warn: T(1, -9, .15, 1, .5, { jit: 0, pri: 4 }), bossRoar: T(1, -2, .3, 1, .5, { jit: .3, duck: .5, pri: 5 }), laser: T(2, -6, .15, 2, .15, { duck: .12, pri: 3 }), eject: T(2, -8, .2, 3, .1, { jit: 1.2, pri: 2 }),
  select: T(3, -8, .1, 3, .03, { key: 1, jit: 0, pri: 3 }), confirm: T(1, -6.5, .2, 2, .05, { key: 1, jit: 0, pri: 4 }), back: T(1, -8, .15, 2, .05, { key: 1, jit: 0, pri: 4 }), pause: T(1, -9, .2, 1, .05, { key: 1, jit: 0, pri: 5 }), count: T(1, -9, .15, 1, .05, { key: 1, jit: 0, pri: 4 }), lock: T(1, -15, .1, 2, .08, { key: 1, jit: 0 }),
};

// The table is safe to use anywhere; makeSound does the actual work.
export const SOUNDS = Object.fromEntries(Object.entries(TABLE).map(([name, t]) => [name, { ...t, gain: db(t.g) }]));
export const makeSound = (name, v = 0) => trim(make[name](v), .89);
