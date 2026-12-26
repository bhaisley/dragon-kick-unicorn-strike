// The band. Every instrument is a function (midi, dur in seconds, velocity 0..1, options) -> clip.
// Drums are functions (variant, velocity) -> clip. Levels are roughly matched; the songs do the mixing.
import { SR, hz, cents, clamp, lerp, samples, rng, stereo, mono, sin, saw, pulse, noise, Svf, OnePole, adsr, finish, eq, resample, trim } from './dsp.js';

// ---------------------------------------------------------------- keys

// Electric piano: two-operator FM with a short bright tine and a second, slightly detuned voice.
export function rhodes(m, dur, vel) {
  const f = hz(m), n = samples(dur + .5), c = stereo(n), low = clamp((m - 40) / 50), tau = lerp(2.4, .9, low), idx = (.12 + .95 * vel * vel) * lerp(1, .55, low), tr = Math.min(14, Math.floor(13000 / f));
  let p = 0, q = 0, t2 = 0; const d = f / SR, e = f * cents(4) / SR;
  let slow = 1, fast = 1, mid = 1, ping = 1; const s1 = Math.exp(-1 / SR / tau), s2 = Math.exp(-1 / SR / .12), s3 = Math.exp(-1 / SR / .35), s4 = Math.exp(-1 / SR / .07);
  for (let i = 0; i < n; i++) {
    const t = i / SR, a = Math.min(1, t / .0025) * (.28 * fast + .72 * slow) * (t < dur ? 1 : Math.exp(-(t - dur) / .09)), k = idx * (mid * .7 + .3 * slow), tine = .055 * vel * ping; slow *= s1; fast *= s2; mid *= s3; ping *= s4;
    p += d; q += e; t2 += d * tr;
    const x = sin(p + k * .3 * sin(p)) + .16 * sin(p * 2) * k, y = sin(q + .1 + k * .3 * sin(q + .1)) + .16 * sin(q * 2) * k, z = tine * sin(t2);
    c.l[i] = a * (x * .75 + y * .3 + z) * .42; c.r[i] = a * (y * .75 + x * .3 + z * .8) * .42;
  }
  return c;
}

// Upright or house piano: stretched partials, two strings per note, hammer noise.
export function piano(m, dur, vel) {
  const f = hz(m), n = samples(dur + .45), c = stereo(n), B = .00038 * 2 ** ((m - 60) / 14), low = clamp((m - 30) / 70), nz = noise(m), lp = new OnePole(900 + 2500 * vel);
  for (let k = 1; k <= 14; k++) {
    const fk = f * k * Math.sqrt(1 + B * k * k); if (fk > 11000) break;
    const amp = Math.abs(Math.sin(k * Math.PI * .12)) ** .8 * k ** (-1.05 - .55 * (1 - vel)) * 1.5, tau = lerp(3.2, .7, low) / (1 + .32 * (k - 1)), d1 = fk / SR, d2 = fk * cents(1.6) / SR, pan = (k % 3 - 1) * .18;
    let p = k * .13, q = k * .31, e1 = amp * .35, e2 = amp * .65; const m1 = Math.exp(-1 / SR / (tau * .22)), m2 = Math.exp(-1 / SR / tau);
    for (let i = 0; i < n; i++) { const a = e1 + e2; e1 *= m1; e2 *= m2; const u = a * sin(p += d1), v = a * sin(q += d2); c.l[i] += u * (.6 + pan) + v * .35; c.r[i] += v * (.6 - pan) + u * .35; }
  }
  for (let i = 0; i < n; i++) { const t = i / SR, e = Math.min(1, t / .0015) * (t < dur ? 1 : Math.exp(-(t - dur) / .07)) * .34, h = lp.run(nz()) * Math.exp(-t / .012) * .5 * vel; c.l[i] = (c.l[i] + h) * e; c.r[i] = (c.r[i] + h) * e; }
  return c;
}

// Vibraphone: three bar modes and slow tremolo.
export function vibes(m, dur, vel) {
  const f = hz(m), n = samples(dur + 1.1), c = stereo(n), d = f / SR; let p = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, r = t < dur ? 1 : Math.exp(-(t - dur) / .35), a = Math.min(1, t / .002) * r, tr = sin(t * 4.6) * .22; p += d; const x = a * (Math.exp(-t / 1.7) * sin(p) + .28 * vel * Math.exp(-t / .38) * sin(p * 4) + .1 * vel * Math.exp(-t / .06) * sin(p * 9.8)) * .5; c.l[i] = x * (.8 + tr); c.r[i] = x * (.8 - tr); }
  return c;
}

// Glassy bell for sparkle on top of pop arrangements.
export function bell(m, dur, vel, { decay = .5 } = {}) {
  const f = hz(m), n = samples(Math.min(Math.max(dur, .3) + 1, decay * 6)), c = stereo(n), d = f / SR; let p = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, a = Math.min(1, t / .0015) * Math.exp(-t / decay), k = .36 * vel * Math.exp(-t / decay / .4); p += d; c.l[i] = a * (sin(p + k * sin(p * 3.5)) + .25 * sin(p * 2.003)) * .4; c.r[i] = a * (sin(p * 1.0015 + k * sin(p * 3.5 + .2)) + .25 * sin(p * 2)) * .4; }
  return c;
}

// ---------------------------------------------------------------- plucked strings

// Plucked string (Karplus-Strong) with pick position and a bright, dry koto body.
export function koto(m, dur, vel, { decay = 1, bright = 1, bend = 0, pick = .13 } = {}) {
  const f = hz(m), n = samples(Math.min(dur + .6, 3.2) + (bend ? .1 : 0)), c = mono(n), N = SR / f, len = Math.floor(N - .5), frac = N - .5 - len, ap = (1 - frac) / (1 + frac), buf = new Float32Array(len), nz = noise(m * 7 + Math.round(vel * 9)), lp = new OnePole(1400 + 6500 * vel * bright), g = 10 ** (-3 / (f * (1.4 + 2.2 * clamp((84 - m) / 40)) * decay)), pk = Math.max(1, Math.round(len * pick));
  let s = 0; for (let i = 0; i < len; i++) { buf[i] = lp.run(nz()); s += buf[i]; } s /= len; for (let i = 0; i < len; i++) buf[i] -= s;
  let w = 0, last = 0, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) { const x = buf[w], o = (x + last) * .5 * g; last = x; const y = ap * o + x1 - ap * y1; x1 = o; y1 = y; const comb = x - buf[(w + len - pk) % len] * .9; buf[w] = y; if (++w === len) w = 0; const t = i / SR; c.l[i] = comb * (t < dur ? 1 : Math.exp(-(t - dur) / .12)); }
  finish(eq(c, [{ type: 'hp', f: f * .7 }, { f: 430, q: 1.2, gain: 3 }, { f: 2600, q: 1, gain: 4 }, { type: 'high', f: 7000, gain: -4 }], 0));
  let pkv = 1e-6; for (let i = 0; i < n; i++) pkv = Math.max(pkv, Math.abs(c.l[i])); const k = .55 * (.45 + .55 * vel) / pkv; for (let i = 0; i < n; i++) c.l[i] *= k;
  return bend ? resample(c, t => cents(bend * (t < .12 ? 0 : clamp((t - .12) / .1)) + 14 * Math.exp(-t / .03)), n) : c;       // press the string: the note bends up
}

// Upright bass: plucked partials, soft finger thump, a little slide into the note.
export function upright(m, dur, vel) {
  const f = hz(m), n = samples(dur + .22), c = mono(n), nz = noise(m + 3), th = new OnePole(260), fi = new Svf(1500, 1.2), pitch = Float32Array.from({ length: n }, (_, i) => f * cents(-22 * Math.exp(-i / SR / .022)) / SR);
  for (let k = 1; k <= 11; k++) {
    const fall = Math.exp(-(.9 + .75 * (k - 1)) / SR), up = k * (1 + .00006 * k * k); let a = Math.sin(k * .9) * k ** -.95 * (k > 1 ? .75 + .45 * vel : 1), p = 0;
    for (let i = 0; i < n; i++) { p += pitch[i] * up; c.l[i] += a * sin(p); a *= fall; }
  }
  for (let i = 0; i < n; i++) { const t = i / SR, e = nz(); fi.run(e); c.l[i] = (c.l[i] * Math.min(1, t / .005) + th.run(e) * 1.8 * Math.exp(-t / .025) + fi.bp * .06 * Math.exp(-t / .01)) * (t < dur ? 1 : Math.exp(-(t - dur) / .045)) * (.35 + .4 * vel); }
  return c;
}

// Short muted pop guitar / marimba-like pluck.
export const muted = (m, dur, vel) => koto(m, Math.min(dur, .22), vel, { decay: .16, bright: .55, pick: .22 });

// ---------------------------------------------------------------- winds and voices

// Bamboo flute: breath, scoop into the note, vibrato that arrives late.
export function flute(m, dur, vel, { from = null, scoop = 45 } = {}) {
  const f = hz(m), n = samples(dur + .22), c = stereo(n), nz = noise(m * 3 + 1), bp = new Svf(f, 5), air = new Svf(f * 2.6, 1.1), slide = from === null ? -scoop / 100 : from - m; let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, late = clamp((t - .22) / .4), vib = sin(t * 5.1 + .5) * late * 17, d = f * cents(vib + slide * 100 * Math.exp(-t / (from === null ? .035 : .022))) / SR; p += d;
    const a = adsr(t, dur, from === null ? .045 : .02, .35, .82, .06) * (1 + .1 * late * sin(t * 5.1 + .4)), e = nz(), b = .55 + .45 * vel; bp.run(e); air.run(e);
    const chiff = Math.exp(-t / .03) * .7, tone = sin(p) + .3 * b * sin(p * 2 + .1) + .16 * b * b * sin(p * 3) + .05 * b * sin(p * 4), wind = bp.bp * .035 + air.bp * (.035 + .16 * chiff) * b;
    const x = a * (tone * .42 + wind); c.l[i] = x + a * air.lp * .01; c.r[i] = x - a * air.lp * .01;
  }
  return c;
}

// Sung vowels: buzz through five formants. Good for chops, choirs and shouts.
const VOWEL = { a: [[850, 1], [1300, .55], [2800, .22], [3900, .12]], o: [[480, 1], [850, .5], [2700, .1], [3700, .06]], e: [[560, 1], [2000, .4], [2900, .25], [3900, .12]], i: [[330, 1], [2500, .32], [3300, .24], [4000, .1]], u: [[370, 1], [760, .28], [2500, .06], [3600, .04]] };
export function vox(m, dur, vel, { v = 'a', to = v, voices = 3, size = 1, attack = .03, from = null, breath = .06 } = {}) {
  const n = samples(dur + .25), c = stereo(n), A = VOWEL[v], B = VOWEL[to];
  for (let w = 0; w < voices; w++) {
    const f = hz(m) * cents((w - (voices - 1) / 2) * 11), r = rng(w * 13 + m), nz = noise(w + m), fs = A.map(([q]) => new Svf(q * size, 9)), pan = voices > 1 ? (w / (voices - 1) - .5) * 1.2 : 0, gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4), lag = r() * .015 * (voices > 1), rate = 5.2 + r() * .8, tilt = new OnePole(3000 + 3500 * vel);
    let p = r();
    for (let i = 0; i < n; i++) {
      const t = i / SR - lag; if (t < 0) continue;
      if ((i & 31) === 0) { const k = clamp(t / Math.max(.06, dur * .5)); for (let q = 0; q < 4; q++) fs[q].set(lerp(A[q][0], B[q][0], k) * size, 7 + q * 2); }
      const vib = sin(t * rate) * 22 * clamp((t - .18) / .3), d = f * cents(vib + (from === null ? -120 * Math.exp(-t / .025) : (from - m) * 100 * Math.exp(-t / .03))) / SR; p += d; if (p >= 1) p -= 1;
      const x = tilt.run(saw(p, d)) + nz() * breath, k = clamp(t / Math.max(.06, dur * .5)); let o = 0; for (let q = 0; q < 4; q++) { fs[q].run(x); o += fs[q].bp * fs[q].k * lerp(A[q][1], B[q][1], k) * (q ? 1.5 : 1); }
      o *= adsr(t, dur, attack, .3, .8, .05) * 1.5; c.l[i] += o * gl; c.r[i] += o * gr;
    }
  }
  return c;
}

// ---------------------------------------------------------------- synths

// Stack of detuned saws through a moving low-pass: strings, chords, stabs and leads all start here.
function saws(m, dur, { voices = 5, detune = 16, width = .9, cut = 5000, env = 0, decay = .2, q = .7, a = .005, d = .3, s = .8, r = .12, sub = 0, square = 0, from = null, glide = .03, vib = 0, vibRate = 5.5, drift = 1, scoop = 0, floor = 0 }) {
  const f = hz(m), n = samples(dur + r * 5), c = stereo(n), R = rng(m * 11 + voices), V = []; let ps = 0;
  for (let k = 0; k < voices; k++) { const u = voices > 1 ? k / (voices - 1) * 2 - 1 : 0, pan = u * width * (k & 1 ? -1 : 1); V.push({ p: R(), m: cents(u * detune * (.92 + .16 * R() * drift)), l: Math.cos((pan + 1) * Math.PI / 4), r: Math.sin((pan + 1) * Math.PI / 4) }); }
  const fl = new Svf(cut, q), fr = new Svf(cut, q), g = .62 / Math.sqrt(voices), top = 9.5 * f;
  for (let i = 0; i < n; i++) {
    const t = i / SR; if ((i & 15) === 0) { const fc = floor + cut * (1 + env * Math.exp(-t / decay)) * (floor ? 1 - Math.exp(-t / .02) : 1); fl.set(fc, q); fr.set(fc, q); }
    const bendy = (from === null ? 0 : (from - m) * 100 * Math.exp(-t / glide)) - scoop * Math.exp(-t / .03) + (vib ? sin(t * vibRate) * vib * clamp((t - .15) / .25) : 0), base = f * (bendy ? cents(bendy) : 1) / SR;
    let l = 0, rr = 0;
    for (let k = 0; k < voices; k++) { const o = V[k], d = base * o.m; let p = o.p + d; if (p >= 1) p -= 1; o.p = p; const x = square ? lerp(saw(p, d), pulse(p, d, .5), square) : saw(p, d); l += x * o.l; rr += x * o.r; }
    if (sub) { ps += base * .5; const x = sub * sin(ps * (sub > 0 ? 2 : 1)) * 1.6; l += x; rr += x; }
    const e = adsr(t, dur, a, d, s, r) * g; c.l[i] = fl.run(l) * e; c.r[i] = fr.run(rr) * e;
  }
  return c;
}

export const strings = (m, dur, vel, o) => saws(m, dur, { voices: 6, detune: 13, cut: 1500 + 1700 * vel, a: .28, d: 1, s: .95, r: .22, vib: 5, ...o });
export const pad = (m, dur, vel, o) => saws(m, dur, { voices: 5, detune: 18, cut: 900 + 900 * vel, a: .35, d: 1, s: .9, r: .3, ...o });
export const superSaw = (m, dur, vel, o) => saws(m, dur, { voices: 7, detune: 21, cut: 3200 + 4200 * vel, env: .5, decay: .15, a: .004, d: .35, s: .75, r: .07, ...o });
export const pluckSynth = (m, dur, vel, o) => saws(m, Math.min(dur, .3), { voices: 3, detune: 9, cut: 650 + 500 * vel, env: 6 * vel, decay: .06, q: 1.3, a: .002, d: .14, s: .12, r: .07, square: .35, ...o });
export const lead = (m, dur, vel, o) => saws(m, dur, { voices: 4, detune: 10, width: .6, cut: 4200 + 3200 * vel, env: .35, decay: .1, q: .9, a: .004, d: .3, s: .82, r: .05, square: .45, vib: 14, sub: .22, ...o });
// Brass section: the filter opens a moment after the note starts, and the pitch scoops up.
export const brass = (m, dur, vel, o) => saws(m, dur, { voices: 5, detune: 11, width: .8, cut: 1500 + 3300 * vel, env: .7 * vel, decay: .13, floor: 260, q: .8, a: .014, d: .25, s: .72, r: .05, vib: 9, scoop: 55, ...o });

// Pop synth bass: saw and square growl over a clean sine.
export function synthBass(m, dur, vel, { cut = 420, env = 5, decay = .09, from = null } = {}) {
  const f = hz(m), n = samples(dur + .06), c = mono(n), fl = new Svf(cut, 1.4); let p = 0, q = .3, s = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR; if ((i & 15) === 0) fl.set(cut * (1 + env * vel * Math.exp(-t / decay)), 1.3);
    const d = f * (from === null ? 1 : cents((from - m) * 100 * Math.exp(-t / .025))) / SR; p += d; if (p >= 1) p -= 1; q += d * 1.004; if (q >= 1) q -= 1; s += d;
    const x = fl.run(saw(p, d) * .5 + pulse(q, d * 1.004, .42) * .32); c.l[i] = (Math.tanh(x * 1.6) * .55 + sin(s) * .5) * Math.min(1, t / .003) * (t < dur ? .8 + .2 * Math.exp(-t / .15) : Math.exp(-(t - dur) / .012));
  }
  return c;
}

// Long booming sub that can slide between notes.
export function sub808(m, dur, vel, { from = null, grit = .8 } = {}) {
  const f = hz(m), n = samples(dur + .1), c = mono(n); let p = 0;
  for (let i = 0; i < n; i++) { const t = i / SR; p += f * cents((from === null ? 0 : (from - m) * 100 * Math.exp(-t / .05)) + 900 * Math.exp(-t / .012)) / SR; c.l[i] = Math.tanh(sin(p) * (1 + grit * (1 + vel)) + .08) * .72 * Math.min(1, t / .002) * Math.exp(-t / 1.1) * (t < dur ? 1 : Math.exp(-(t - dur) / .025)); }
  return c;
}

// ---------------------------------------------------------------- drums

// One membrane: a sine that drops from `f0` to `f1`, plus click and skin noise.
function drum({ f0, f1, sweep, decay, click = .3, clickHz = 3000, skin = 0, skinHz = 800, len, hold = 0, warm = 1.4, seed = 1, second = 0 }) {
  const n = samples(len), c = mono(n), nz = noise(seed), lc = new Svf(clickHz, .8), ls = new Svf(skinHz, .9); let p = 0, q = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, f = f1 + (f0 - f1) * Math.exp(-t / sweep), e = nz(), a = t < hold ? 1 : Math.exp(-(t - hold) / decay); p += f / SR; q += f * 1.593 / SR; lc.run(e); ls.run(e); c.l[i] = Math.tanh((sin(p) * a + second * sin(q) * a * a) * warm) * Math.min(1, t / .0012) + lc.bp * click * Math.exp(-t / .004) + ls.bp * skin * Math.exp(-t / (decay * .35)); }
  return c;
}

// Six clashing square waves: the classic recipe for cymbals and hats.
function metal(len, { base = 420, hp = 7000, decay = .04, nz: nl = .5, seed = 1, wide = .3, attack = 0, bp = 0 }) {
  const n = samples(len), c = stereo(n), z1 = noise(seed), z2 = noise(seed + 9), R = rng(seed + 40), set = [1, 1.342, 1.523, 1.94, 2.47, 3.13].map(k => [R(), base * k * (1 + (R() - .5) * .02) / SR, R() < .5]), hl = new Svf(hp, .8), hr = new Svf(hp, .8), pl = bp ? new Svf(bp, 1.4) : null;
  for (let i = 0; i < n; i++) {
    const t = i / SR; let l = 0, r = 0; for (const o of set) { o[0] += o[1]; if (o[0] >= 1) o[0] -= 1; const x = pulse(o[0], o[1]) * .16; if (o[2]) { l += x; r += x * (1 - wide); } else { r += x; l += x * (1 - wide); } }
    const a = z1(), b = z2(); l += nl * (a + (b - a) * wide * .5); r += nl * (b + (a - b) * wide * .5); if (pl) { pl.run(l); l += pl.bp; r += pl.bp; } hl.run(l); hr.run(r);
    const e = (attack ? Math.min(1, t / attack) : 1) * (typeof decay === 'function' ? decay(t) : Math.exp(-t / decay)); c.l[i] = hl.hp * e; c.r[i] = hr.hp * e;
  }
  return c;
}

function burst(len, { hits = [0], hp = 700, lp = 9000, center = 1300, q = 1, body = 1, decay = .1, tight = .006, seed = 1, wide = .5 }) {
  const n = samples(len), c = stereo(n), a = noise(seed), b = noise(seed + 5), bl = new Svf(center, q), br = new Svf(center * 1.06, q), hl = new Svf(hp, .7), hr = new Svf(hp, .7), pl = new OnePole(lp), pr = new OnePole(lp), last = hits[hits.length - 1];
  for (let i = 0; i < n; i++) { const t = i / SR; let e = 0; for (const h of hits) if (t >= h) e = Math.max(e, Math.exp(-(t - h) / (h === last ? decay : tight))); const u = a(), v = b(), l = u, r = u + (v - u) * wide; bl.run(l); br.run(r); hl.run(pl.run(l * .35 + bl.bp * body)); hr.run(pr.run(r * .35 + br.bp * body)); c.l[i] = hl.hp * e; c.r[i] = hr.hp * e; }
  return c;
}
const layer = (...parts) => { const n = Math.max(...parts.map(([c, , at = 0]) => c.n + samples(at + 1e-6))), o = stereo(n); for (const [c, g, at = 0] of parts) { const k = Math.round(at * SR); for (let i = 0; i < c.n; i++) { o.l[i + k] += c.l[i] * g; o.r[i + k] += c.r[i] * g; } } return o; };
const level = (c, g) => trim(c, g, { hp: 24 });

export const drums = {
  // Dusty kit for the hip-hop tracks.
  kickDust: v => level(drum({ f0: 135 + v * 3, f1: 53, sweep: .028, decay: .15, click: .5, clickHz: 1700, skin: .25, skinHz: 300, len: .5, warm: 1.7, seed: 11 + v }), .95),
  snareDust: v => level(layer([drum({ f0: 260, f1: 188 + v * 2, sweep: .012, decay: .07, click: .3, clickHz: 2300, len: .4, second: .5, seed: 21 + v }), .5], [burst(.4, { center: 2100, hp: 500, lp: 7500, decay: .085 + v * .006, body: .8, seed: 25 + v, wide: .25 }), .62], [burst(.4, { hits: [.004], center: 900, hp: 300, lp: 3000, decay: .13, seed: 28 + v, wide: .7 }), .18]), .8),
  rim: v => level(layer([drum({ f0: 900, f1: 820, sweep: .01, decay: .016, click: .5, clickHz: 2600, len: .12, second: .8, seed: 31 + v }), .6], [burst(.12, { center: 1900, decay: .02, q: 2, seed: 33 + v, wide: .2 }), .4]), .6),
  hatDust: v => level(metal(.16, { base: 440 + v * 6, hp: 6200, decay: .022 + v * .003, nz: .7, seed: 41 + v }), .5),
  openDust: v => level(metal(.5, { base: 430, hp: 5600, decay: .11, nz: .8, seed: 51 + v }), .45),
  ride: v => level(metal(1.2, { base: 510, hp: 5200, nz: .22, seed: 61 + v, wide: .5, bp: 4300, decay: t => .55 * Math.exp(-t / .02) + .4 * Math.exp(-t / .38) }), .4),
  shaker: v => level(burst(.16, { center: 6500, hp: 4200, lp: 12000, q: .8, decay: .026 + v * .003, seed: 71 + v, wide: .4 }), .4),
  // Big clean kit for the pop tracks.
  kick: v => level(layer([drum({ f0: 310, f1: 49, sweep: .017, decay: .17, hold: .035, click: .55, clickHz: 3800, len: .55, warm: 2.1, seed: 111 + v }), 1], [burst(.03, { center: 3200, hp: 1500, decay: .005, seed: 113, wide: 0 }), .2]), .97),
  clap: v => level(burst(.45, { hits: [0, .010, .021, .031 + v * .001], center: 1500, hp: 650, lp: 10000, q: .9, decay: .085, seed: 121 + v, wide: .8 }), .8),
  snare: v => level(layer([drum({ f0: 330, f1: 196, sweep: .014, decay: .085, click: .5, clickHz: 3500, len: .5, second: .45, warm: 1.8, seed: 131 + v }), .62], [burst(.5, { center: 3200, hp: 900, lp: 11000, decay: .11, body: .6, seed: 135 + v, wide: .5 }), .75]), .85),
  hat: v => level(metal(.14, { base: 540, hp: 8200, decay: .018 + v * .002, nz: .45, seed: 141 + v }), .5),
  openHat: v => level(metal(.4, { base: 540, hp: 7400, decay: .085, nz: .55, seed: 151 + v, wide: .5 }), .5),
  tamb: v => level(metal(.3, { base: 2100, hp: 6800, nz: .5, seed: 161 + v, wide: .6, decay: t => Math.exp(-t / .05) * (1 + .5 * Math.sin(t * 380)) }), .42),
  snap: v => level(burst(.22, { hits: [0, .008], center: 2100, hp: 1000, lp: 9000, q: 1.6, decay: .032, tight: .003, seed: 171 + v, wide: .6 }), .6),
  crash: v => level(metal(3, { base: 390, hp: 3300, nz: .8, seed: 181 + v, wide: .9, bp: 5200, decay: t => .4 * Math.exp(-t / .09) + .6 * Math.exp(-t / .7) }), .6),
  tom: (v, x = 0) => level(drum({ f0: 200 - x * 26, f1: 118 - x * 17, sweep: .04, decay: .2, click: .35, clickHz: 2600, skin: .3, skinHz: 900, len: .8, second: .25, warm: 1.5, seed: 191 + v }), .85),
  taiko: v => level(layer([drum({ f0: 128, f1: 62, sweep: .045, decay: .34, click: .4, clickHz: 1500, skin: .8, skinHz: 420, len: 1.4, second: .55, warm: 1.7, seed: 201 + v }), 1], [burst(.5, { center: 520, hp: 150, lp: 2500, decay: .09, seed: 205 + v, wide: .7 }), .4]), .95),
};

// ---------------------------------------------------------------- transitions and texture

export const fx = {
  riser(sec) { const n = samples(sec), c = stereo(n), a = noise(5), b = noise(6), l = new Svf(300, 2.2), r = new Svf(300, 2.2); let p = 0; for (let i = 0; i < n; i++) { const k = i / n; if ((i & 15) === 0) { const f = 300 * 24 ** (k * k * .4 + k * .6); l.set(f, 1.8); r.set(f * 1.05, 1.8); } l.run(a()); r.run(b()); p += 220 * 4 ** k / SR; const t = saw(p % 1, 220 * 4 ** k / SR) * .05 * k, e = k ** 1.7 * Math.min(1, (n - i) / 300); c.l[i] = (l.bp * .3 + t) * e; c.r[i] = (r.bp * .3 + t) * e; } return trim(c, .6); },
  fall(sec) { const n = samples(sec), c = stereo(n), a = noise(15), b = noise(16), l = new Svf(300, 1), r = new Svf(300, 1); for (let i = 0; i < n; i++) { const k = i / n; if ((i & 15) === 0) { const f = 9000 * .03 ** k; l.set(f, 1); r.set(f * .93, 1); } l.run(a()); r.run(b()); const e = (1 - k) ** 2; c.l[i] = l.lp * e; c.r[i] = r.lp * e; } return trim(c, .55); },
  boom() { return level(layer([drum({ f0: 120, f1: 36, sweep: .09, decay: .7, click: .2, skin: .3, skinHz: 200, len: 2.4, warm: 2.2, seed: 301 }), 1], [burst(1.6, { center: 300, hp: 60, lp: 1800, decay: .4, seed: 303, wide: 1 }), .5]), .95); },
  // Vinyl: soft hiss, dust and a few bigger pops, laid over the whole loop.
  vinyl(n, seed = 9) {
    const c = stereo(n), R = rng(seed), a = noise(seed), b = noise(seed + 1), hl = new Svf(1800, .6), hr = new Svf(1800, .6); for (let i = 0; i < n; i++) { hl.run(a()); hr.run(b()); c.l[i] = hl.bp * .006; c.r[i] = hr.bp * .006; }
    for (let t = 0; t < n / SR; t += -Math.log(1 - R()) / 13) { const at = Math.floor(t * SR), big = R() < .07, g = (big ? .22 : .06) * (.3 + R()), f = 1200 + R() * 3500, d = .0004 + R() * .0008, pan = R() * .8 + .1, len = Math.min(400, n - at); for (let i = 0; i < len; i++) { const x = g * Math.exp(-i / SR / d) * Math.cos(i / SR * f * 6.28) * Math.min(1, i / 3); c.l[at + i] += x * (1 - pan); c.r[at + i] += x * pan; } }
    return c;
  },
};
