// A small sequencer and mixing desk. A song is a list of layers; each layer has notes and a channel strip.
//
//   const s = new Song({ bpm: 88, bars: 32, swing: .58, root: 3, lufs: -18 });
//   const flute = s.layer('flute', { lv: -22, verb: .3, eq: [...] });          // lv: loudness in LUFS, verb: reverb send
//   flute.line(4, 'C5/3 Eb5/3 F5/2 Bb5/8', I.flute, .7);       // bar, note/sixteenths; _ rest, ~ slide, ! loud, , soft
//   keys.comp(0, 'C4 Eb4 G4 Bb4', 'X-----.x-.x---..', I.rhodes);   // X x o g are hits from loud to ghost, - holds
//   kit.hits(0, 'X......x..X.....', 'kickDust');
//   const clip = finish(s.render());
//
// Channel strip, in order: fill, eq, crush, drive, comp, autopan, chorus, echo, post (eq), pump, then lv and verb.
import * as D from './dsp.js';
import { drums } from './instruments.js';

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function midi(name) { const m = /^([A-G])([#b]*)(-?\d)$/.exec(name); if (!m) throw new Error('bad note ' + name); let v = PITCH[m[1]]; for (const c of m[2]) v += c === '#' ? 1 : -1; return v + (+m[3] + 1) * 12; }
export const chord = text => text.split(' ').map(midi);
const HIT = { X: 1, x: .78, o: .55, g: .3 };

class Layer {
  constructor(song, name, strip) { this.song = song; this.name = name; this.strip = strip; this.notes = []; }

  // One note. step and len are in sixteenths from the start of the song.
  note(step, len, m, vel, inst, opts) { this.notes.push({ step, len, m, vel, inst, opts }); return this; }

  line(bar, text, inst, vel = .75, opts = {}) {
    let step = bar * 16, prev = null;
    for (const tok of text.trim().split(/\s+/)) {
      const [, slide, name, len, mark] = /^(~?)([A-G_][#b]*-?\d?)\/([\d.]+)([!,]?)$/.exec(tok) || (() => { throw new Error('bad token ' + tok); })(); const L = +len;
      if (name !== '_') { const m = midi(name) + (opts.shift || 0), v = D.clamp(vel * (mark === '!' ? 1.25 : mark === ',' ? .7 : 1)), o = { ...opts.inst }; if (slide && prev !== null) o.from = prev; this.note(step, L * (opts.gate ?? 1), m, v, inst, o); prev = m; } else prev = null;
      step += L;
    }
    if (Math.abs(step / 16 - Math.round(step / 16)) > 1e-6) throw new Error(`${this.name}: bar ${bar} is ${step - bar * 16} sixteenths long`);
    return this;
  }

  // Chord played with a rhythm pattern. strum: seconds between notes, bottom to top.
  comp(bar, voicing, pattern, inst, vel = .7, { strum = 0, inst: opts, from = 0 } = {}) {
    const notes = typeof voicing === 'string' ? chord(voicing) : voicing;
    for (const h of beats(pattern)) notes.forEach((m, i) => this.notes.push({ step: bar * 16 + from + h.at, len: h.len, m, vel: vel * h.v * (i === notes.length - 1 ? 1 : .86), inst, opts, delay: strum * i }));
    return this;
  }

  hits(bar, pattern, drum, vel = 1, { pan = 0, arg, vary = 3, from = 0 } = {}) { for (const h of beats(pattern)) this.notes.push({ step: bar * 16 + from + h.at, len: 1, drum, vel: vel * h.v, pan, arg, vary }); return this; }
  // A ready-made clip at a step (risers, crashes).
  clip(step, make, vel = 1, pan = 0) { this.notes.push({ step, len: 1, make, vel, pan }); return this; }
}

function beats(pattern) {
  const p = pattern.replace(/[\s|]/g, ''), out = [];
  for (let i = 0; i < p.length; i++) if (HIT[p[i]]) { let e = i + 1; while (p[e] === '-') e++; out.push({ at: i, len: e - i, v: HIT[p[i]] }); }
  return out;
}

// The last three milliseconds of every note fade to nothing, so no tail ends in a click.
function soften(c) { const k = Math.min(128, c.n); for (const x of c.l === c.r ? [c.l] : [c.l, c.r]) for (let i = 0; i < k; i++) x[c.n - 1 - i] *= i / k; return c; }

const ids = new Map(), idOf = f => ids.get(f) ?? ids.set(f, ids.size).get(f);       // instruments as cache keys

export class Song {
  constructor({ bpm, bars, swing = .5, human = .002, root = 0, lufs = -18, tail = 0, seed = 1, master = {} }) {
    Object.assign(this, { bpm, bars, swing, human, root, lufs, tail, seed, master }); this.layers = []; this.step = 15 / bpm;
    this.loopLen = Math.round(bars * 16 * this.step * D.SR); this.n = this.loopLen + D.samples(tail); this.stats = {};
  }
  layer(name, strip = {}) { const l = new Layer(this, name, { gain: 1, ...strip }); this.layers.push(l); return l; }
  // Seconds of a step, with swung sixteenths.
  time(step) { const pair = Math.floor(step / 2), p = step - pair * 2, sw = this.swing * 2; return (pair * 2 + (p < 1 ? p * sw : sw + (p - 1) * (2 - sw))) * this.step; }

  // Arranger's rule: while a tune note is held, a chord note a semitone (or a minor ninth) below it, or right
  // above it, is left out. Keeps jazzy voicings from rubbing against the melody.
  makeRoom(tunes, chords) {
    const notes = names => this.layers.filter(l => names.includes(l.name)), held = notes(tunes).flatMap(l => l.notes.filter(n => n.m && n.len > 1.4).map(n => ({ ...n, layer: l })));
    const by = new Map(); for (const n of held) for (let b = Math.floor(n.step / 16); b <= Math.floor((n.step + n.len - .01) / 16); b++) by.set(b, [...(by.get(b) || []), n]);
    for (const l of notes(chords)) l.notes = l.notes.filter(c => { if (!c.m) return true; for (let b = Math.floor(c.step / 16); b <= Math.floor((c.step + c.len - .01) / 16); b++) for (const n of by.get(b) || []) { const d = n.m - c.m; if (n.layer !== l && (d === -1 || (d > 0 && d % 12 === 1)) && Math.min(n.step + n.len, c.step + c.len) - Math.max(n.step, c.step) > 1.4) return false; } return true; });
    return this;
  }

  * render() {
    const { n } = this, wrap = !this.tail, out = D.stereo(n), send = D.stereo(n), bus = D.stereo(n), R = D.rng(this.seed);
    // Every solid kick drum ducks the layers that ask for `pump`.
    const kicks = [...new Set(this.layers.flatMap(l => l.notes.filter(e => e.drum?.startsWith('kick') && e.vel > .5).map(e => this.time(e.step))))];
    for (const layer of this.layers) {
      const st = layer.strip, cache = new Map(); let used = 0; yield* D.clear(bus);
      for (const e of layer.notes) {
        const t = this.time(e.step), dur = this.time(e.step + e.len) - t; let clip, g = st.vol ?? 1, pan = (e.pan ?? 0) + (st.pan ?? 0);
        if (e.drum) { const v = Math.floor(R() * e.vary), key = e.drum + v + (e.arg ?? ''); clip = cache.get(key) || cache.set(key, drums[e.drum](v, e.arg)).get(key); g *= e.vel ** 1.5 * R.range(.93, 1.05); }
        else if (e.make) { clip = e.make(); g *= e.vel; }
        else {
          const v = Math.round(e.vel * 12) / 12, dd = Math.round(dur * 100) / 100, key = `${idOf(e.inst)}|${e.m}|${v}|${dd}|${e.opts ? JSON.stringify(e.opts) : ''}`;
          clip = cache.get(key) || cache.set(key, soften(e.inst(e.m, dd, v, e.opts))).get(key); g *= .35 + .65 * e.vel; if (st.keyPan) pan += D.clamp((e.m - 66) / 40, -1, 1) * st.keyPan;
        }
        const at = t + (e.delay || 0) + (st.late || 0) + (R() - .5) * 2 * (st.human ?? this.human); D.mix(bus, clip, at * D.SR, g, D.clamp(pan, -1, 1), wrap); used++;
        yield;
      }
      if (st.fill) st.fill(bus, this);
      if (st.eq) yield* D.eq(bus, st.eq);
      if (st.crush) yield* D.crush(bus, st.crush);
      if (st.drive) yield* D.drive(bus, st.drive, st.asym);
      if (st.comp) yield* D.compress(bus, st.comp);
      if (st.autopan) yield* D.autopan(bus, ...st.autopan);
      if (st.chorus) yield* D.wobble(bus, st.chorus);
      if (st.echo) yield* D.echo(bus, { ...st.echo, time: st.echo.steps * this.step });
      if (st.post) yield* D.eq(bus, st.post);
      if (st.pump) yield* D.pump(bus, kicks, st.pump);
      // Faders are set in loudness: `lv` is how loud this layer should be while it plays.
      const g = st.lv === undefined ? st.gain : D.db(st.lv - (yield* D.loudness(bus, {})).lufs);
      yield* D.add(out, bus, g); if (st.verb) yield* D.add(send, bus, g * st.verb); this.stats[layer.name] = { gain: g, notes: used };
    }
    const m = this.master;
    yield* D.reverb(send, m.reverb || {}); if (m.pumpVerb) yield* D.pump(send, kicks, m.pumpVerb); yield* D.add(out, send, m.wet ?? 1);
    if (m.wow) yield* D.wobble(out, { blend: 1, spread: 0, ...m.wow });
    yield* D.eq(out, [{ type: 'hp', f: 26 }, ...(m.eq || [])]);
    // Level first, so the compressor always sees the same loudness; then glue, tape and the final trim.
    let L = yield* D.loudness(out, {}); yield* D.gain(out, D.db(-18 - L.lufs));
    yield* D.compress(out, { thr: -19, ratio: 1.8, att: .018, rel: .16, ...m.comp }); if (m.drive) yield* D.drive(out, m.drive, 0);
    L = yield* D.loudness(out, {}); yield* D.gain(out, D.db(this.lufs - L.lufs)); yield* D.limit(out, .84);
    if (this.tail) { const f = Math.min(out.n, D.samples(this.tail * .5)); for (let i = 0; i < f; i++) { const g = i / f, j = out.n - 1 - i; out.l[j] *= g; out.r[j] *= g; } }
    return out;
  }
}
