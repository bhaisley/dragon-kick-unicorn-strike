// Sound lab: tools/stage.html?demo=audio&live=1 opens a board with every track and sound to click and hear.
// The measuring and drawing functions are also used by tools/render_audio.mjs.
import { SR, Svf, finish, loudness, sin } from '../src/audio/dsp.js';
import { SOUNDS } from '../src/audio/sounds.js';
import { SONGS, STINGERS } from '../src/audio/songs.js';

// ---------------------------------------------------------------- measuring

// In-place radix-2 FFT.
export function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]];[im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const h = len >> 1; for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) { const a = -k / len, wr = sin(a + .25), wi = sin(a), x = i + k, y = x + h, tr = re[y] * wr - im[y] * wi, ti = re[y] * wi + im[y] * wr; re[y] = re[x] - tr; im[y] = im[x] - ti; re[x] += tr; im[x] += ti; } }
}
// Magnitude frames of the mono sum.
export function frames(c, size = 4096, hop = 2048) {
  const out = [], win = Float32Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / size));
  for (let at = 0; at + size <= Math.max(c.n, size); at += hop) { const re = new Float64Array(size), im = new Float64Array(size); for (let i = 0; i < size && at + i < c.n; i++) re[i] = (c.l[at + i] + c.r[at + i]) * .5 * win[i]; fft(re, im); const m = new Float32Array(size / 2); for (let i = 0; i < m.length; i++) m[i] = Math.hypot(re[i], im[i]) / size * 4; out.push(m); }
  return out;
}
const dB = x => 20 * Math.log10(x + 1e-9), round = (x, k = 10) => Math.round(x * k) / k, SCALE = [0, 2, 4, 5, 7, 9, 11];

// Left-right correlation above the bass: 1 is mono, .3 to .8 is a healthy wide mix.
function spread(c) { const l = new Svf(300), r = new Svf(300); let a = 0, b = 0, m = 0; for (let i = 0; i < c.n; i++) { l.run(c.l[i]); r.run(c.r[i]); m += l.hp * r.hp; a += l.hp * l.hp; b += r.hp * r.hp; } return m / Math.sqrt(a * b + 1e-12); }

export function measure(c, { bpm = 0, root = null, loop = false } = {}) {
  let peak = 0, dcL = 0, dcR = 0, ll = 0, rr = 0, bad = 0; for (let i = 0; i < c.n; i++) { const a = c.l[i], b = c.r[i]; if (!Number.isFinite(a + b)) bad++; peak = Math.max(peak, Math.abs(a), Math.abs(b)); dcL += a; dcR += b; ll += a * a; rr += b * b; }
  const L = finish(loudness(c, {})), F = frames(c), hz = SR / 4096, band = (a, b) => { let s = 0; for (const f of F) for (let i = Math.ceil(a / hz); i < Math.min(f.length, b / hz); i++) s += f[i] ** 2; return s; }, all = band(20, 20000), share = (a, b) => round(10 * Math.log10(band(a, b) / all + 1e-9));
  const r = { sec: round(c.n / SR, 1000), peak: round(dB(peak)), rms: round(10 * Math.log10((ll + rr) / 2 / c.n + 1e-12)), lufs: round(L.lufs), loudest: round(L.max), dc: round(Math.max(Math.abs(dcL), Math.abs(dcR)) / c.n, 1e5), width: round(spread(c), 100), sub: share(20, 60), low: share(60, 250), mid: share(250, 2000), high: share(2000, 6000), air: share(6000, 20000), bad };
  if (loop) {                      // seam: the step and the bend across the loop point against the busiest moments nearby
    const at = i => c.l[(i + c.n) % c.n], step = i => Math.abs(at(i) - at(i - 1)), bend = i => Math.abs(at(i + 1) - 2 * at(i) + at(i - 1)); let s = 0, b = 0; for (let i = -2000; i < 2000; i++) if (Math.abs(i) > 3) { s = Math.max(s, step(i)); b = Math.max(b, bend(i)); } r.seam = round(Math.max(step(0) / s, Math.max(bend(0), bend(-1)) / b), 100);
  }
  if (bpm) {                       // onset strength, then the best autocorrelation lag around one beat
    const G = frames(c, 1024, 441), on = new Float32Array(G.length); for (let k = 1; k < G.length; k++) { let s = 0; for (let i = 1; i < 300; i++) s += Math.max(0, Math.log(1 + 200 * G[k][i]) - Math.log(1 + 200 * G[k - 1][i])); on[k] = s; } const m = on.reduce((a, b) => a + b) / on.length; for (let k = 0; k < on.length; k++) on[k] -= m;
    let best = [0, 0]; for (let b = 70; b <= 180; b += .25) { let s = 0; for (const mul of [1, 2, 4]) { const lag = 60 / b * 100 * mul, i = Math.floor(lag), t = lag - i; for (let k = 0; k + i + 1 < on.length; k += 1) s += on[k] * (on[k + i] * (1 - t) + on[k + i + 1] * t); } s *= Math.exp(-.5 * (Math.log2(b / bpm) / .6) ** 2); if (s > best[0]) best = [s, b]; } r.tempo = best[1];
  }
  if (root !== null) {             // how much of the tonal energy lies on the notes of the scale
    const ch = new Float64Array(12), B = frames(c, 16384, 16384); for (const f of B) for (let i = 40; i < 1500; i++) if (f[i] > f[i - 1] && f[i] > f[i + 1] && f[i] > .002) { const n = 69 + 12 * Math.log2(i * SR / 16384 / 440); if (Math.abs(n - Math.round(n)) < .3) ch[((Math.round(n) - root) % 12 + 12) % 12] += f[i]; } const s = ch.reduce((a, b) => a + b, 0); r.inKey = round(SCALE.reduce((a, k) => a + ch[k], 0) / s, 100);
  }
  return r;
}

// ---------------------------------------------------------------- drawing

const HEAT = Array.from({ length: 256 }, (_, i) => { const t = i / 255, s = (a, b) => Math.max(0, Math.min(1, (t - a) / (b - a))); return [255 * (s(.25, .7) ** 1.1), 255 * (s(.5, .95) ** 1.2), 255 * (.1 * s(0, .05) + .6 * s(.05, .4) - .55 * s(.5, .8) + .7 * s(.85, 1))]; });
// Waveform on top, log-frequency spectrogram below.
export function picture(g, c, x, y, w, h, title = '', bars = 0) {
  const wh = Math.round(h * .26), sh = h - wh - 2; g.fillStyle = '#0b0d18'; g.fillRect(x, y, w, h); g.fillStyle = '#5ad1ff';
  for (let i = 0; i < w; i++) { let lo = 0, hi = 0, e = 0; const a = Math.floor(i / w * c.n), b = Math.floor((i + 1) / w * c.n); for (let k = a; k < b; k++) { const v = c.l[k]; if (v < lo) lo = v; if (v > hi) hi = v; e += v * v; } g.globalAlpha = .55; g.fillRect(x + i, y + wh / 2 - hi * wh / 2, 1, Math.max(1, (hi - lo) * wh / 2)); const q = Math.sqrt(e / Math.max(1, b - a)); g.globalAlpha = 1; g.fillRect(x + i, y + wh / 2 - q * wh / 2, 1, q * wh); }
  const N = 4096, F = frames(c, N, Math.max(64, Math.floor(c.n / w))), img = g.createImageData(w, sh); for (let i = 0; i < w; i++) { const f = F[Math.min(F.length - 1, Math.floor(i / w * F.length))]; for (let j = 0; j < sh; j++) { const lo = 30 * (17000 / 30) ** (1 - (j + 1) / sh) * N / SR, hi = 30 * (17000 / 30) ** (1 - j / sh) * N / SR; let v = 0; if (hi - lo < 1) { const k = Math.floor(lo), t = lo - k; v = f[k] * (1 - t) + f[k + 1] * t; } else for (let k = Math.floor(lo); k <= hi; k++) v = Math.max(v, f[k]); const q = Math.max(0, Math.min(255, (dB(v) + 78 + 9 * (1 - j / sh)) / 66 * 255)) | 0, o = (j * w + i) * 4;[img.data[o], img.data[o + 1], img.data[o + 2]] = HEAT[q]; img.data[o + 3] = 255; } }
  g.putImageData(img, x, y + wh + 2); g.fillStyle = 'rgba(255,255,255,.22)'; for (let b = 4; b < bars; b += 4) g.fillRect(x + b / bars * w, y, 1, b % 8 ? 6 : h); for (const f of [100, 1000, 10000]) { const yy = y + wh + 2 + sh * (1 - Math.log(f / 30) / Math.log(17000 / 30)); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, yy, w, 1); g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '9px sans-serif'; g.fillText(f < 1000 ? f : f / 1000 + 'k', x + 2, yy - 2); }
  g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.shadowColor = '#000'; g.shadowBlur = 4; g.fillText(title, x + 6, y + 13); g.shadowBlur = 0;
}

// ---------------------------------------------------------------- the board

export default async stage => {
  const { createAudio } = await import('../src/audio/audio.js'), audio = createAudio(), el = (tag, css, text = '', parent = null) => { const e = document.createElement(tag); e.style.cssText = css; e.textContent = text; parent?.append(e); return e; };
  const board = el('div', 'position:fixed;inset:0;padding:18px 22px;overflow:auto;font:600 14px system-ui;color:#fff;background:linear-gradient(#141836ee,#2b1747ee)', '', document.body), row = t => { el('div', 'margin:12px 0 6px;opacity:.75;letter-spacing:.06em', t, board); return el('div', 'display:flex;flex-wrap:wrap;gap:7px', '', board); };
  const button = (p, text, color, go) => { const b = el('button', `all:unset;cursor:pointer;padding:9px 13px;border-radius:12px;background:${color};box-shadow:inset 0 -3px #0004`, text, p); b.onclick = () => { audio.unlock(); go(); }; return b; };
  const bar = el('div', 'height:6px;border-radius:3px;background:linear-gradient(90deg,#ff6ec7,#22c8ff);width:0', '', board); audio.onProgress = p => { bar.style.width = p * 100 + '%'; };
  let r = row('Music (changes on the next bar)'); for (const n of Object.keys(SONGS)) button(r, n, '#7a3cff', () => audio.music(n)); button(r, 'stop', '#555', () => audio.music(null)); button(r, 'pause sound', '#555', () => { audio.behind = !audio.behind; audio.muffle(audio.behind ? 1 : 0); });
  r = row('Stingers'); for (const n of Object.keys(STINGERS)) button(r, n, '#c2378f', () => audio.stinger(n)); r = row('Sounds'); for (const n of Object.keys(SOUNDS)) button(r, n, '#1c6fb8', () => audio.play(n, { pan: Math.random() * .8 - .4 }));
  r = row('Voices'); for (const [who, t] of [['yuki', 'Unicorn power!'], ['preston', 'Dragon fireball!'], ['announcer', 'Mega Mech is coming!']]) button(r, who, '#b8761c', () => audio.say(t, who)); if (!stage.params.has('live')) await audio.ready; return { update() { } };
};
