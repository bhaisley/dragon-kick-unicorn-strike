// The score. All melodies are original. One seven-note theme ties the game together (scale steps 6 1 2 5 3 2 1):
// a flute sings it on the title screen, it opens up in flight, dances in battle, turns minor for the bosses
// and comes back as a fanfare at the end.
import { Song, chord, midi } from './song.js';
import * as I from './instruments.js';

const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

// ================================================================ hip hop

// Walking-ish bass bar: roots and fifths, then a half-step approach into the next root.
function bassBar(layer, bar, root, next, style, vel = .8) {
  const at = (s, len, m, v = 1) => layer.note(bar * 16 + s, len, m, vel * v, I.upright), up = next > root ? next - 1 : next + 1, five = root + 7 > 47 ? root - 5 : root + 7;
  if (style === 0) { at(0, 5, root); at(6, 2, five, .75); at(8, 2.5, root, .85); at(11, 1, root + 12, .6); at(12, 2, five, .75); at(14, 2, up, .85); }
  else if (style === 1) { at(0, 2.6, root); at(3, 3, root, .7); at(7, 1, five, .6); at(8, 2, root + 12, .8); at(10, 3, root, .9); at(14, 2, up, .85); }
  else if (style === 2) { at(0, 6, root); at(7, 1, root, .6); at(10, 4, root, .9); at(14, 1, five, .7); at(15, 1, up, .75); }
  else at(0, 14, root, .9);
}
function bassHalves(layer, bar, a, b, next, vel = .8) { const at = (s, len, m, v = 1) => layer.note(bar * 16 + s, len, m, vel * v, I.upright); at(0, 4, a); at(6, 2, a + 7 > 47 ? a - 5 : a + 7, .7); at(8, 4, b, .95); at(12, 1.6, b + 7 > 47 ? b - 5 : b + 7, .7); at(14, 2, next > b ? next - 1 : next + 1, .8); }

const LOFI_KIT = { human: .004, crush: { rate: 29000, bits: 12 }, drive: .7, comp: { thr: -20, ratio: 2.5, att: .012, rel: .1, makeup: 1.5 }, eq: [{ type: 'high', f: 9000, gain: -2 }, { f: 90, q: 1, gain: 1.5 }] };
const LOFI_MASTER = { wet: .9, reverb: { decay: 1.7, damp: 3600, low: 260, pre: .022 }, wow: { rate: .37, depth: .00055, base: .003, flutter: .00003 }, drive: .35, eq: [{ type: 'high', f: 8500, gain: -1.5 }] };

// Title screen: "Paper Lanterns". E flat major, 88 bpm.
function menu() {
  const s = new Song({ bpm: 88, bars: 32, swing: .59, human: .006, root: 3, lufs: -18, seed: 11, master: LOFI_MASTER });
  const kit = s.layer('kit', { ...LOFI_KIT, lv: -21.5, verb: .07 }), hats = s.layer('hats', { ...LOFI_KIT, lv: -31, late: .003, verb: .05, pan: .12 }), bass = s.layer('bass', { lv: -24, late: .006, pump: { depth: .45, rel: .13 }, drive: .5, eq: [{ f: 95, q: .8, gain: 2 }, { f: 700, q: 1, gain: 2 }, { type: 'lp', f: 2800 }] });
  const keys = s.layer('rhodes', { lv: -23.5, verb: .22, keyPan: .25, drive: .5, eq: [{ type: 'hp', f: 130 }, { f: 320, q: .8, gain: -2.5 }, { type: 'high', f: 4200, gain: -3 }], autopan: [1.47, .32], chorus: { rate: .7, depth: .0014, blend: .3 } });
  const flute = s.layer('flute', { lv: -22.5, verb: .5, eq: [{ type: 'hp', f: 260 }, { f: 2600, gain: -1.5 }], echo: { steps: 6, feedback: .32, level: .2, lp: 2600 } });
  const koto = s.layer('koto', { lv: -24, verb: .38, pan: .22, echo: { steps: 3, feedback: .3, level: .22, lp: 3200 } }), vib = s.layer('vibes', { lv: -28.5, verb: .45, pan: -.25, eq: [{ type: 'hp', f: 300 }] });
  const strings = s.layer('strings', { lv: -31, verb: .5, eq: [{ type: 'hp', f: 240 }, { type: 'lp', f: 3600 }], chorus: { rate: .5, depth: .002, blend: .5 } });
  s.layer('vinyl', { gain: 1.5, fill: (bus, song) => { const v = I.fx.vinyl(bus.n, song.seed); bus.l.set(v.l); bus.r.set(v.r); } });

  const A = [['Ab1', 'C4 Eb4 G4 Bb4'], ['G1', 'Bb3 D4 F4 Bb4'], ['C2', 'Bb3 D4 Eb4 G4'], ['Bb1', 'Ab3 C4 Db4 F4', 'Eb2', 'G3 C4 Db4 F4'], ['Ab1', 'C4 Eb4 G4 Bb4'], ['G1', 'B3 Eb4 F4 Bb4'], ['C2', 'Bb3 D4 Eb4 G4'], ['F1', 'Ab3 C4 Eb4 G4', 'Bb1', 'Ab3 C4 D4 G4']];
  const B = [['Db2', 'C4 Eb4 F4 Ab4'], ['C2', 'Bb3 D4 Eb4 G4'], ['Bb1', 'Ab3 C4 Db4 F4'], ['Eb2', 'Ab3 Db4 F4 C5', 'Eb2', 'G3 Db4 F4 C5'], ['Ab1', 'G3 Bb3 C4 Eb4'], ['D2', 'Ab3 C4 D4 F4', 'G1', 'Ab3 B3 Eb4 F4'], ['C2', 'Bb3 D4 Eb4 G4'], ['Bb1', 'Ab3 C4 Db4 F4', 'Eb2', 'G3 C4 Db4 F4']];
  const T = [['F1', 'Ab3 C4 Eb4 G4'], ['G1', 'Bb3 D4 F4 Bb4'], ['Ab1', 'C4 Eb4 G4 Bb4'], ['Bb1', 'Ab3 C4 Db4 F4', 'Eb2', 'G3 B3 Db4 Gb4']];
  const form = [...A.slice(0, 4), ...A, ...B, ...A, ...T], comps = ['X-----.x-.x---..', 'X---..x--.X-----', 'x-----.X-----g-.', 'X--.x-----.x--..'];
  form.forEach(([r1, v1, r2, v2], b) => {
    const nx = midi(form[(b + 1) % 32][0]), intro = b < 4, a = midi(r1);
    if (v2) { keys.comp(b, v1, intro ? 'X-------' : 'X-----x-', I.rhodes, .62, { strum: .012 }); keys.comp(b, v2, intro ? 'x-------' : 'X----.x-', I.rhodes, .6, { strum: .012, from: 8 }); if (b > 1) bassHalves(bass, b, a, midi(r2), nx); }
    else { keys.comp(b, v1, intro ? 'X---------x-----' : comps[b % 4], I.rhodes, .64, { strum: .014 }); if (b > 1) bassBar(bass, b, a, nx, intro ? 3 : [0, 2, 1][b % 3]); }
    if (b >= 20 && b < 28) { const top = chord(v1).slice(1); top.forEach((m, i) => strings.note(b * 16, v2 ? 8 : 15.5, m + (i === 0 ? 12 : 0), .5, I.strings)); if (v2) chord(v2).slice(1).forEach((m, i) => strings.note(b * 16 + 8, 7.5, m + (i === 0 ? 12 : 0), .5, I.strings)); }
  });

  const fill = b => b % 4 === 3;
  for (let b = 2; b < 32; b++) {
    if (b < 4) { hats.hits(b, 'x...x...x...x.o.', 'hatDust', .8); if (b === 3) { kit.hits(b, '..........x....x', 'kickDust', .9); kit.hits(b, '............x.og', 'snareDust', .8); } continue; }
    const quiet = b >= 28 && b < 31;
    kit.hits(b, fill(b) ? 'X..x..x...X....x' : b % 2 ? 'X..x......Xx....' : 'X......x..X.....', 'kickDust', .95);
    if (quiet) kit.hits(b, '....x.......x...', 'rim', .8); else kit.hits(b, b === 31 ? '....X..g.gx.X.xx' : fill(b) ? '....X..g.g..X.gx' : '....X..g.g..X..g', 'snareDust', .92);
    if (b >= 12 && b < 20) { hats.hits(b, 'x...x.x.x...x.x.', 'ride', .9); hats.hits(b, '..o...o...o...o.', 'hatDust', .7); } else hats.hits(b, fill(b) ? 'x.xox.x.x.xox...' : 'x.xox.x.x.x.x.xo', 'hatDust', .9);
    if (fill(b)) hats.hits(b, '..............x.', 'openDust', .8); if (b >= 20 && b < 28) hats.hits(b, 'ogxgogxgogxgogxg', 'shaker', .55, { pan: -.4 });
  }

  const F = (b, t, v = .72) => flute.line(b, t, I.flute, v), K = (b, t, v = .7) => koto.line(b, t, I.koto, v), V = (b, t, v = .6) => vib.line(b, t, I.vibes, v);
  K(1, '_/8 G4/1, Bb4/1, C5/1, Eb5/1 F5/4', .6); K(3, '_/4 F5/1 Eb5/1 C5/1 Bb4/1 G4/2 Bb4/2 C5/4', .6);
  F(4, 'C5/3 Eb5/3 F5/2 Bb5/8'); F(5, '_/2 G5/2 F5/4 ~Eb5/2 ~F5/6'); F(6, 'Eb5/3 ~C5/3 Bb4/2 C5/8'); F(7, '_/4 Bb4/2 C5/2 Db5/4 ~C5/4');
  F(8, 'C5/3 Eb5/3 F5/2 Bb5/6 ~C6/2'); F(9, 'Bb5/3 ~G5/3 Eb5/2 F5/8'); F(10, 'G5/6 ~F5/2 Eb5/2 D5/2 Eb5/4'); F(11, 'C5/12 _/4');
  V(5, '_/12 Bb4/2 D5/2'); V(7, '_/12 F5/2 Db5/2'); V(9, '_/10 Bb4/2 Eb5/2 F5/2'); V(11, '_/6 G4/2 C5/2 D5/2 G5/4');
  K(12, '_/2 Ab4/1 C5/1 Eb5/2 F5/2! Eb5/4 C5/4'); K(13, '_/2 G4/1 Bb4/1 D5/2 Eb5/2! D5/4 Bb4/4'); K(14, '_/2 F4/1 Ab4/1 C5/2 Db5/2! C5/2 Ab4/2 F4/4'); K(15, '_/2 G4/1 Bb4/1 C5/2 F5/2! Eb5/8');
  K(16, '_/2 Eb5/1 G5/1 Bb5/2 C6/2! Bb5/4 G5/4'); K(17, 'F5/3 D5/3 C5/2 B4/3 Eb5/3 F5/2'); K(18, 'G5/2! Eb5/1 D5/1 C5/4 _/2 G4/1 Bb4/1 C5/4'); K(19, 'Db5/3 C5/3 Bb4/2 C5/8');
  F(14, '_/8 F5/3, ~Ab5/5,', .5); F(15, 'G5/12, _/4', .5); F(18, '_/8 Eb5/2, ~G5/6,', .5); F(19, 'F5/8, ~Eb5/4, _/4', .5);
  F(20, 'C5/3 Eb5/3 F5/2 Bb5/5 ~C6/3'); F(21, 'Bb5/2 ~G5/2 F5/4 _/2 D5/2 F5/4'); F(22, 'Eb5/2 F5/2 ~Eb5/2 C5/2 Bb4/2 C5/6'); F(23, '_/2 F5/2 Db5/2 Bb4/2 C5/3 ~Db5/3 ~C5/2');
  F(24, 'Eb5/3 G5/3 Bb5/2 C6/6! ~Bb5/2'); F(25, 'Bb5/2 ~G5/2 F5/2 Eb5/2 B4/4 Eb5/4'); F(26, 'D5/2 ~Eb5/6 G5/2 F5/2 Eb5/4'); F(27, 'F5/3 ~G5/3 C5/10');
  V(21, '_/8 Bb4/1 D5/1 F5/2 D5/4'); V(22, '_/12 G5/2 D5/2'); V(25, '_/12 F5/1 Eb5/1 B4/2'); V(27, '_/8 D5/2 G5/2 C6/4');
  const solo = (b, t) => keys.line(b, t, I.rhodes, .74); solo(28, 'Ab4/2 C5/2 Eb5/2 G5/4 F5/2 Eb5/2 C5/2'); solo(29, 'D5/3 F5/3 Bb5/4 G5/2 F5/2 D5/2'); solo(30, 'Eb5/3 C5/3 Eb5/2 G5/8');
  solo(31, 'F5/2 Db5/2 C5/2 Bb4/2 B4/4 G4/4');
  K(29, '_/8 F5/1 D5/1 Bb4/1 F4/1 D5/4', .5); K(30, '_/8 C5/1, Eb5/1, G5/1, Bb5/1 C6/4', .55);
  return s.makeRoom(['flute', 'koto'], ['rhodes', 'strings', 'vibes']);
}

// Flight: "Wind Road". F major, 90 bpm, a busier break beat and an open, longing tune.
function fly() {
  const s = new Song({ bpm: 90, bars: 32, swing: .57, human: .005, root: 5, lufs: -17.5, seed: 23, master: { ...LOFI_MASTER, eq: [{ type: 'high', f: 8500, gain: -.5 }], reverb: { decay: 2, damp: 4400, low: 260, pre: .025 } } });
  const kit = s.layer('kit', { ...LOFI_KIT, lv: -21, verb: .08 }), hats = s.layer('hats', { ...LOFI_KIT, lv: -30, verb: .06, pan: .12 }), bass = s.layer('bass', { lv: -24, late: .004, pump: { depth: .45, rel: .13 }, drive: .6, eq: [{ f: 95, q: .8, gain: 1.5 }, { f: 800, q: 1, gain: 2.5 }, { type: 'lp', f: 3200 }] });
  const keys = s.layer('rhodes', { lv: -24.5, verb: .22, keyPan: .25, drive: .5, eq: [{ type: 'hp', f: 140 }, { f: 320, q: .8, gain: -3 }, { type: 'high', f: 4600, gain: -2 }], autopan: [1.5, .3], chorus: { rate: .7, depth: .0014, blend: .3 } });
  const flute = s.layer('flute', { lv: -22, verb: .5, eq: [{ type: 'hp', f: 260 }, { f: 2800, gain: -1 }], echo: { steps: 6, feedback: .34, level: .22, lp: 2800 } }), vib = s.layer('vibes', { lv: -29, verb: .4, pan: -.2, eq: [{ type: 'hp', f: 300 }] });
  const koto = s.layer('koto', { lv: -23.5, verb: .35, pan: .2, echo: { steps: 3, feedback: .3, level: .2, lp: 3400 } }), arp = s.layer('arp', { lv: -29, verb: .4, pan: -.3, echo: { steps: 3, feedback: .4, level: .3, lp: 3000 } });
  const strings = s.layer('strings', { lv: -28.5, verb: .5, eq: [{ type: 'hp', f: 220 }, { type: 'lp', f: 4600 }], chorus: { rate: .5, depth: .002, blend: .5 } });
  s.layer('vinyl', { gain: 1, fill: (bus, song) => { const v = I.fx.vinyl(bus.n, song.seed); bus.l.set(v.l); bus.r.set(v.r); } });

  const A = [['Bb1', 'D4 F4 A4 C5'], ['C2', 'Bb3 D4 F4 A4'], ['A1', 'G3 C4 E4 A4'], ['D2', 'C4 E4 F4 A4'], ['Bb1', 'D4 F4 A4 C5'], ['C2', 'Bb3 D4 F4 A4'], ['F1', 'A3 C4 E4 G4'], ['C2', 'Bb3 D4 Eb4 G4', 'F1', 'A3 D4 Eb4 G4']];
  const B = [['G1', 'Bb3 D4 F4 A4'], ['A1', 'G3 C#4 F4 A4'], ['D2', 'C4 E4 F4 A4'], ['G1', 'F3 B3 E4 A4'], ['G1', 'Bb3 D4 F4 A4'], ['C2', 'Bb3 E4 A4 D5'], ['F1', 'A3 C4 E4 G4'], ['C2', 'Bb3 D4 Eb4 G4', 'F1', 'A3 D4 Eb4 G4']];
  const C = [['D2', 'C4 E4 F4 A4'], ['A1', 'G3 C4 E4 A4'], ['Bb1', 'A3 C4 D4 F4'], ['F1', 'A3 C4 E4 G4'], ['G1', 'Bb3 D4 F4 A4'], ['A1', 'C4 E4 G4 C5'], ['Bb1', 'D4 F4 A4 C5'], ['C2', 'D4 F4 A4 C5', 'C2', 'C4 E4 Bb4 D5']];
  const form = [...A, ...B, ...A, ...C], comps = ['X--.x-----.x--..', 'x-----.X-----g-.', 'X---..x--.X-----', 'X-----.x-.x---..'];
  form.forEach(([r1, v1, r2, v2], b) => {
    const nx = midi(form[(b + 1) % 32][0]), a = midi(r1), calm = b >= 24 && b < 28;
    if (v2) { keys.comp(b, v1, 'X-----x-', I.rhodes, .66, { strum: .01 }); keys.comp(b, v2, 'X----.x-', I.rhodes, .64, { strum: .01, from: 8 }); bassHalves(bass, b, a, midi(r2), nx, .85); }
    else { keys.comp(b, v1, calm ? 'X---------x-----' : comps[b % 4], I.rhodes, .66, { strum: .012 }); bassBar(bass, b, a, nx, calm ? 2 : [1, 0, 1, 2][b % 4], .85); }
    const v = chord(v1), w = v2 ? chord(v2) : v;
    if (b >= 16) { const up = [0, 1, 2, 3, 2, 1, 3, 2]; for (const i of range(0, 16)) if (i % 8 !== 7 || b % 2) arp.note(b * 16 + i, 1.5, (i < 8 ? v : w)[up[i % 8]] + 12, i % 4 === 0 ? .62 : .42, I.koto, { bright: .7 }); }
    if (b >= 12) [1, 2, 3].forEach(i => { strings.note(b * 16, v2 ? 8 : 15.6, v[i] + (i === 1 ? 12 : 0), .62, I.strings); if (v2) strings.note(b * 16 + 8, 7.6, w[i] + (i === 1 ? 12 : 0), .62, I.strings); });
  });
  for (const b of range(0, 32)) {
    const calm = b >= 24 && b < 28, end = b % 8 === 7, four = b % 4 === 3;
    if (calm) { kit.hits(b, b === 24 ? 'X...............' : '................', 'kickDust'); kit.hits(b, '....x..g....x...', 'rim', .7); hats.hits(b, 'x.o.x.o.x.o.x.oo', 'shaker', .8, { pan: -.3 }); if (b === 27) kit.hits(b, '........g.o.x.xX', 'snareDust', .9); continue; }
    kit.hits(b, end ? 'X.x...x...X..x..' : four ? 'X..x..x...X.....' : b % 2 ? 'X.x....x..X.....' : 'X.x......xX.....', 'kickDust', .95);
    kit.hits(b, end ? '....X..g.gx.X.xx' : '....X..g.g..X..g', 'snareDust', .95);
    hats.hits(b, b % 2 ? 'x.x.x.xox.x.x.x.' : 'x.xox.x.x.xox.xo', 'hatDust', .9); if (b >= 8 && b < 24) hats.hits(b, 'x...o...x...o.o.', 'ride', .8, { pan: .3 }); if (four) hats.hits(b, '..............x.', 'openDust', .9);
    if (b === 0 || b === 16 || b === 28) hats.clip(b * 16, () => I.drums.crash(0), .7, -.2); if (b >= 16) hats.hits(b, 'ogxgogxgogxgogxg', 'shaker', .5, { pan: -.4 });
  }
  const F = (b, t, v = .75) => flute.line(b, t, I.flute, v), K = (b, t, v = .75) => koto.line(b, t, I.koto, v), V = (b, t, v = .6) => vib.line(b, t, I.vibes, v);
  const hook = ['D5/3 F5/3 G5/2 C6/6! ~A5/2', 'G5/6 ~F5/2 G5/2 ~A5/6', 'C6/3 ~A5/3 G5/2 E5/8', '_/2 D5/2 E5/2 F5/2 A5/8', 'D5/3 F5/3 G5/2 C6/4! ~D6/4', 'C6/3 ~A5/3 G5/2 F5/2 ~G5/6', 'A5/8 _/2 E5/2 F5/2 G5/2', 'G5/3 ~F5/3 Eb5/2 D5/4 F5/4'];
  hook.forEach((t, i) => { F(i, t); F(16 + i, i === 6 ? 'A5/4 ~C6/6 A5/2 ~G5/2 F5/2' : i === 3 ? '_/2 D5/2 F5/2 A5/2 ~C6/8' : t, .8); V(16 + i, t.replace(/[~!]/g, ''), .5); });
  V(1, '_/10 D5/2 F5/2 A5/2'); V(3, '_/10 C5/2 E5/2 A5/2'); V(5, '_/12 D5/2 Bb4/2'); V(6, '_/8 C5/1 E5/1 G5/2 E5/4');
  ['Bb4/2 D5/2 F5/2 A5/2! G5/4 F5/2 D5/2', 'C#5/2 F5/2 G5/2 A5/2! F5/4 C#5/4', 'D5/3 E5/3 F5/2 A5/4! C6/4', 'B5/3 A5/3 G5/2 E5/8', '_/2 Bb5/2! A5/2 G5/2 F5/2 D5/2 F5/4', 'E5/3 F5/3 G5/2 A5/8!', 'C6/4! A5/2 G5/2 A5/2 F5/2 E5/2 C5/2', 'Eb5/3 D5/3 C5/2 A4/3 C5/3 D5/2'].forEach((t, i) => K(8 + i, t));
  F(10, '_/8 A5/2, ~C6/6,', .55); F(11, 'B5/10, _/6', .55); F(13, '_/6 E5/2, G5/2, ~A5/6,', .55); F(14, 'G5/8, _/8', .55);
  F(25, '_/8 E5/3 G5/5', .6); F(26, 'F5/12 _/4', .6); F(28, '_/8 A5/3 ~Bb5/3 A5/2', .7); F(29, 'G5/8 E5/2 G5/2 C6/4', .72); F(30, 'D6/6! ~C6/2 A5/8', .8); F(31, 'G5/6 ~A5/2 G5/2 ~E5/6', .75);
  return s.makeRoom(['flute', 'koto'], ['rhodes', 'strings', 'arp']);
}

// ================================================================ pop

const POP_BASS = { drive: .4, eq: [{ type: 'hp', f: 32 }, { f: 1100, q: .8, gain: 2 }], comp: { thr: -16, ratio: 3, att: .004, rel: .08 } };
const strip = t => t.replace(/[~!,]/g, '');

// Battle: "Rainbow Kick". D major, 124 bpm.
function battle() {
  const s = new Song({ bpm: 124, bars: 48, root: 2, lufs: -16.5, seed: 31, human: .001, master: { wet: .8, reverb: { decay: 1.5, damp: 6500, low: 320, pre: .02 }, pumpVerb: { depth: .5, rel: .25 }, drive: .5, comp: { thr: -20, ratio: 2, att: .02, rel: .12 }, eq: [{ type: 'low', f: 110, gain: -.5 }, { f: 380, q: .8, gain: -1.5 }, { type: 'high', f: 9000, gain: 0 }] } });
  const kick = s.layer('kick', { lv: -20 }), kit = s.layer('kit', { lv: -21, verb: .16, comp: { thr: -16, ratio: 2.5, att: .008, rel: .09 } }), hats = s.layer('hats', { lv: -28.5, verb: .05 }), bass = s.layer('bass', { ...POP_BASS, lv: -22.5, pump: { depth: .75, rel: .16 } });
  const chords = s.layer('chords', { lv: -22.5, verb: .2, pump: { depth: .72, rel: .23 }, eq: [{ type: 'hp', f: 220 }, { f: 500, q: .8, gain: -2 }, { type: 'high', f: 6500, gain: 2 }], chorus: { rate: .8, depth: .0015, blend: .3 } });
  const hook = s.layer('hook', { lv: -20.5, verb: .22, eq: [{ type: 'hp', f: 260 }, { f: 2500, q: .9, gain: 2 }], echo: { steps: 3, feedback: .28, level: .16, lp: 5000 } }), chop = s.layer('chops', { lv: -24, verb: .3, eq: [{ type: 'hp', f: 300 }], echo: { steps: 3, feedback: .3, level: .22, lp: 4500 } });
  const bells = s.layer('bells', { lv: -29, verb: .35, eq: [{ type: 'hp', f: 600 }] }), pluck = s.layer('pluck', { lv: -28, verb: .22, pan: .3, pump: { depth: .4, rel: .18 }, eq: [{ type: 'hp', f: 250 }], echo: { steps: 3, feedback: .38, level: .3, lp: 4500 } }), piano = s.layer('piano', { lv: -22, verb: .22, eq: [{ type: 'hp', f: 180 }, { type: 'high', f: 4000, gain: 2.5 }], pump: { depth: .35, rel: .2 } });
  const strings = s.layer('strings', { lv: -28.5, verb: .4, pump: { depth: .5, rel: .22 }, eq: [{ type: 'hp', f: 280 }] }), brass = s.layer('brass', { lv: -21.5, verb: .25, eq: [{ type: 'hp', f: 180 }] }), sweep = s.layer('sweeps', { gain: .3, verb: .25 });

  const H = [['G1', 'B3 D4 F#4 A4'], ['A1', 'C#4 E4 A4 B4'], ['F#1', 'C#4 E4 F#4 A4'], ['B1', 'D4 F#4 A4 B4'], ['E1', 'D4 F#4 G4 B4'], ['F#1', 'C#4 E4 F#4 A4'], ['G1', 'B3 D4 F#4 A4'], ['A1', 'C#4 E4 A4 B4']];
  const verse = [['B1', 'D4 F#4 A4'], ['B1', 'D4 F#4 A4'], ['G1', 'D4 F#4 B4'], ['G1', 'D4 F#4 B4'], ['E1', 'D4 G4 B4'], ['E1', 'D4 G4 B4'], ['A1', 'D4 E4 A4'], ['A1', 'C#4 E4 A4']];
  const pre = [['G1', 'B3 D4 F#4 A4'], ['A1', 'C#4 E4 A4 B4'], ['B1', 'D4 F#4 A4 B4'], ['F#1', 'D4 F#4 A4 D5'], ['G1', 'B3 D4 F#4 A4'], ['A1', 'C#4 E4 A4 B4'], ['E1', 'D4 F#4 G4 B4'], ['A1', 'D4 E4 A4 D5', 'A1', 'C#4 E4 A4 C#5']];
  const drop = [['B1', 'B3 D4 F#4'], ['B1', 'B3 D4 F#4'], ['G1', 'B3 D4 G4'], ['A1', 'C#4 E4 A4'], ['B1', 'B3 D4 F#4'], ['B1', 'B3 D4 F#4'], ['E1', 'B3 E4 G4'], ['A1', 'C#4 E4 A4']];
  const form = [...H, ...verse, ...pre, ...H, ...H, ...drop];

  const isHook = b => b < 8 || (b >= 24 && b < 40), K = (b, p, v = 1) => kick.hits(b, p, 'kick', v);
  form.forEach(([r, v, , v2], b) => {
    const root = midi(r), B = (st, len, m, vel = .85, o) => bass.note(b * 16 + st, len, m, vel, I.synthBass, o), eight = b % 8;
    if (isHook(b)) {
      chords.comp(b, v, eight === 7 ? 'X-.x-.X-..x-----' : 'X-.x-.X-..x-.X-.', I.superSaw, .85); if (b >= 24) chords.comp(b, chord(v).map(m => m + 12).slice(1, 3), 'X-.x-.X-..x-.X-.', I.superSaw, .55);
      for (const st of [0, 2, 4, 6, 8, 10, 12, 14]) B(st, 1.7, st % 4 === 2 ? root + 12 : root, st % 4 === 2 ? .95 : .75); if (eight === 3) B(15, 1, root - 1, .7);
      K(b, 'X...X...X...X...'); kit.hits(b, '....X.......X...', 'clap', .95); kit.hits(b, '....x.......x...', 'snare', .8); hats.hits(b, '..X...X...X...X.', 'openHat', .95);
      hats.hits(b, 'xoxoxoxoxoxoxoxo', 'hat', .7, { pan: .15 }); if (b >= 24) hats.hits(b, 'o.x.o.x.o.x.o.x.', 'tamb', .8, { pan: -.35 });
      if (eight === 7) { kit.hits(b, '..........x.xxXX', 'snare', .8); kit.hits(b, '..........x.....', 'tom', .8, { arg: 0, pan: .3 }); kit.hits(b, '...........x....', 'tom', .8, { arg: 2, pan: -.3 }); }
      if (b >= 24) { const a = chord(v), seq = [0, 2, 3, 1, 2, 3, 0, 2]; for (const i of range(0, 16)) pluck.note(b * 16 + i, 1, a[seq[i % 8]] + 12, i % 4 === 0 ? .8 : .5, I.pluckSynth); chord(v).slice(1, 3).forEach(m => strings.note(b * 16, 15.8, m + 12, .7, I.strings)); }
    } else if (b < 16) {                                                                      // verse: dry and funky
      for (const [st, len, d, ve] of eight % 2 ? [[0, 2, 0, .95], [3, 1.4, 0, .8], [6, 1.6, 12, .9], [8, 1.2, 0, .8], [10, 1.6, 10, .85], [12, 1.4, 12, .9], [14, 1.6, 7, .8]] : [[0, 2, 0, .95], [3, 1.4, 0, .8], [6, 2.4, 12, .9], [10, 1.4, 0, .85], [11, 1, 0, .7], [14, 1.6, 7, .8]]) B(st, len, root + d, ve);
      K(b, eight % 2 ? 'X..x..X...X.....' : 'X.....X...X.....'); kit.hits(b, '....X.......X...', 'snap', 1); kit.hits(b, '....o.......o..g', 'clap', .8);
      hats.hits(b, 'x.oox.oox.oox.oo', 'hat', .8, { pan: .15 }); if (b >= 12) hats.hits(b, '..x...x...x...x.', 'openHat', .6);
      const g = chord(v); pluck.comp(b, g, '..x..x....x..x..', I.muted, .9, { strum: .006 }); if (b >= 12) chords.comp(b, v, '..........X-----', I.superSaw, .5, { inst: { cut: 2200 } });
      if (b === 15) { kit.hits(b, '........x.x.xxXX', 'snare', .75); }
    } else if (b < 24) {                                                                      // pre-chorus: lift
      const k = b - 16; piano.comp(b, v, v2 ? 'X-------' : 'X--x--X-X--x--X-', I.piano, .8); if (v2) piano.comp(b, v2, 'X-------', I.piano, .8, { from: 8 });
      chord(v).slice(0, 3).forEach(m => strings.note(b * 16, 15.8, m + 12, .5 + k * .05, I.strings, { cut: 1500 + k * 450 })); B(0, 15, root, .7); if (k > 3) for (const st of [4, 8, 12]) B(st, 3, root, .7);
      K(b, k < 4 ? 'X.......X.......' : k < 6 ? 'X...X...X...X...' : k === 6 ? 'X.X.X.X.X.X.X.X.' : 'X...............');
      kit.hits(b, k < 4 ? '....X.......X...' : k < 6 ? 'x...X...x...X...' : k === 6 ? 'x.x.x.x.x.x.x.x.' : 'xxxxxxxx........', k < 6 ? 'clap' : 'snare', .6 + k * .05);
      hats.hits(b, k < 7 ? 'x.x.x.x.x.x.x.x.' : 'x...............', 'tamb', .5 + k * .05, { pan: -.2 });
    } else {                                                                                  // dance break: half time, sub bass and brass
      const k = b - 40, sub = (st, len, m, o) => bass.note(b * 16 + st, len, m, .95, I.sub808, o); sub(0, 5, root); sub(6, 2, root); if (k % 2) { sub(10, 3, root); sub(13, 3, root + 12, { from: root }); } else sub(10, 5, root);
      K(b, k % 2 ? 'X.....x...x.....' : 'X.....x...x..x..');
      if (k < 6) { kit.hits(b, '........X.......', 'snare', 1); kit.hits(b, '........X.......', 'clap', 1); } else kit.hits(b, k === 6 ? 'x...x...x...x...' : 'x.x.x.x.xxxxXXXX', 'snare', .7);
      hats.hits(b, k % 2 ? 'x.x.x.xxx.x.xxxx' : 'x.x.xxx.x.x.x.x.', 'hat', .85, { pan: .15 }); hats.hits(b, '..............x.', 'openHat', .8);
      brass.comp(b, v, k === 7 ? 'X-------........' : k % 2 ? 'X-....x-..X--...' : 'X-.x-.......x-x-', I.brass, .85);
      brass.comp(b, [chord(v)[0] - 12], k === 7 ? 'X-------........' : k % 2 ? 'X-....x-..X--...' : 'X-.x-.......x-x-', I.brass, .8);
    }
  });

  const tune = ['B4/3 D5/3 E5/2 A5/4! ~F#5/2 E5/2', 'E5/3 D5/3 E5/2 C#5/4 _/2 A4/2', 'C#5/3 E5/3 F#5/2 A5/4! B5/2 A5/2', 'F#5/3 E5/3 D5/2 B4/6 _/2', 'B4/3 D5/3 E5/2 G5/4! ~F#5/2 E5/2', 'F#5/3 E5/3 F#5/2 A5/6 _/2', 'B5/3! A5/3 F#5/2 D5/4 E5/2 F#5/2', 'E5/10 _/2 A5/2 C#6/2'];
  const high = ['D6/3! B5/3 A5/2 F#5/4 A5/2 B5/2', 'C#6/3 B5/3 A5/2 E5/4 _/2 A5/2', 'A5/3 F#5/3 A5/2 C#6/4! ~B5/2 A5/2', 'B5/3 A5/3 F#5/2 D5/6 _/2', 'B4/3 D5/3 E5/2 G5/4! B5/2 G5/2', 'A5/3 G5/3 F#5/2 C#6/6! _/2', 'D6/3! B5/3 A5/2 F#5/4 G5/2 A5/2', 'A5/6 ~B5/2 A5/4 _/4'];
  const lead = (b, t, v = .85) => { hook.line(b, t, I.lead, v, { gate: .92 }); bells.line(b, strip(t), I.bell, .7, { shift: 12 }); };
  tune.forEach((t, i) => { lead(i, t); lead(24 + i, t); chop.line(24 + i, strip(t), I.vox, .7, { gate: .85, inst: { v: 'a', to: 'e', size: 1.12 } }); });
  high.forEach((t, i) => { lead(32 + i, t, .88); chop.line(32 + i, strip(t), I.vox, .7, { gate: .85, shift: -12, inst: { v: 'o', to: 'a', size: 1.1 } }); });
  tune.forEach((t, i) => i % 2 === 0 && chop.line(i, i % 4 ? '_/8 A4/2 _/2 A4/2 _/2' : '_/8 D5/2 _/2 E5/2 _/2', I.vox, .6, { inst: { v: 'e', to: 'i', size: 1.15 } }));
  const C = (b, t, v = 'a', to = 'o') => chop.line(b, t, I.vox, .8, { gate: .8, inst: { v, to, size: 1.12 } });
  C(8, '_/2 F#5/1 _/1 F#5/2 E5/2 _/2 D5/2 B4/4'); C(10, '_/2 F#5/1 _/1 A5/2 F#5/2 _/2 E5/2 D5/4'); C(12, '_/2 G5/1 _/1 G5/2 F#5/2 _/2 E5/2 B4/4', 'o', 'a'); C(14, '_/2 A5/1 _/1 A5/2 E5/2 _/2 D5/2 E5/4', 'o', 'a');
  const P = (b, t) => hook.line(b, t, I.pluckSynth, .9); P(9, '_/8 B4/1 D5/1 F#5/2 E5/2 D5/2'); P(11, '_/8 D5/1 F#5/1 B5/2 A5/2 F#5/2'); P(13, '_/8 E5/1 G5/1 B5/2 A5/2 G5/2'); P(15, '_/4 A4/1 C#5/1 E5/1 A5/1 C#6/2 E6/2 _/4');
  ['B4/4 D5/4 F#5/6 E5/2', 'E5/4 C#5/4 A4/8', 'B4/4 D5/4 A5/6 ~F#5/2', 'F#5/4 E5/4 D5/8', 'G5/4 F#5/4 G5/4 A5/4', 'A5/4 G5/2 A5/2 B5/8', 'G5/2 A5/2 B5/4 G5/2 A5/2 B5/4', 'D6/8! C#6/4 _/4'].forEach((t, i) => { hook.line(16 + i, t, I.lead, .6 + i * .03, { gate: .95, inst: { cut: 2600 + i * 500 } }); chop.line(16 + i, strip(t), I.vox, .6, { gate: .95, inst: { v: 'o', to: 'a', size: 1.1 } }); });
  // Dance break: brass riff and crowd shouts.
  ['F#5/2! _/1 E5/2 _/1 D5/2 B4/4 _/4', '_/4 B4/2 D5/2 E5/2 F#5/2 _/4', 'G5/2! _/1 F#5/2 _/1 D5/2 B4/4 _/4', '_/4 C#5/2 E5/2 A5/4 _/4', 'F#5/2! _/1 E5/2 _/1 D5/2 B4/4 _/4', '_/4 B4/2 D5/2 F#5/2 B5/2 _/4', 'G5/4! A5/4 B5/4 G5/4', 'A5/8! _/8'].forEach((t, i) => { brass.line(40 + i, t, I.brass, .95); hook.line(40 + i, strip(t), I.lead, .6, { shift: 0, gate: .8 }); });
  for (const b of [41, 43, 45]) for (const m of ['F#4', 'B4', 'D5']) chop.note(b * 16 + 12, 2, midi(m), .95, I.vox, { v: 'e', to: 'i', voices: 5, attack: .012, breath: .2 });
  for (const b of [0, 8, 24, 32, 40]) sweep.clip(b * 16, () => I.drums.crash(b === 24 ? 1 : 0), 1); sweep.clip(24 * 16, I.fx.boom, .5); sweep.clip(40 * 16, I.fx.boom, .6); sweep.clip(8 * 16, () => I.fx.fall(1.6), .6);
  sweep.clip(20 * 16, () => I.fx.riser(4 * 16 * s.step), 1.1); sweep.clip(46 * 16, () => I.fx.riser(2 * 16 * s.step), .9);
  return s.makeRoom(['hook', 'brass'], ['chords', 'strings', 'piano', 'pluck']);
}

// Night battle: "Neon Lanterns". C minor, 128 bpm, a bouncing two-step beat with koto and electric piano.
function night() {
  const s = new Song({ bpm: 128, bars: 40, swing: .56, root: 3, lufs: -16.5, seed: 53, human: .002, master: { wet: .85, reverb: { decay: 1.8, damp: 5600, low: 300, pre: .022 }, pumpVerb: { depth: .4, rel: .25 }, drive: .5, comp: { thr: -20, ratio: 2, att: .02, rel: .12 }, eq: [{ f: 350, q: .8, gain: -1.5 }] } });
  const kick = s.layer('kick', { lv: -20.5 }), kit = s.layer('kit', { lv: -21, verb: .18, comp: { thr: -16, ratio: 2.5, att: .008, rel: .09 } }), hats = s.layer('hats', { lv: -29, verb: .06 }), bass = s.layer('bass', { ...POP_BASS, lv: -22, pump: { depth: .6, rel: .15 } });
  const keys = s.layer('rhodes', { lv: -23, verb: .22, keyPan: .3, drive: .5, eq: [{ type: 'hp', f: 180 }, { type: 'high', f: 3500, gain: 1.5 }], chorus: { rate: .8, depth: .0018, blend: .4 }, pump: { depth: .35, rel: .2 } }), chords = s.layer('chords', { lv: -24, verb: .22, pump: { depth: .75, rel: .24 }, eq: [{ type: 'hp', f: 230 }, { f: 500, q: .8, gain: -2 }], chorus: { rate: .7, depth: .0016, blend: .35 } });
  const koto = s.layer('koto', { lv: -21.5, verb: .3, eq: [{ type: 'hp', f: 250 }], echo: { steps: 3, feedback: .32, level: .25, lp: 4200 } }), hook = s.layer('hook', { lv: -22, verb: .25, eq: [{ type: 'hp', f: 280 }], echo: { steps: 3, feedback: .28, level: .16, lp: 4800 } }), choir = s.layer('voices', { lv: -25.5, verb: .4, eq: [{ type: 'hp', f: 300 }], echo: { steps: 6, feedback: .3, level: .2, lp: 4000 } });
  const flute = s.layer('flute', { lv: -21.5, verb: .45, eq: [{ type: 'hp', f: 280 }], echo: { steps: 6, feedback: .3, level: .2, lp: 3200 } }), arp = s.layer('arp', { lv: -29, verb: .3, pan: -.35, pump: { depth: .4, rel: .18 }, echo: { steps: 3, feedback: .4, level: .3, lp: 4200 } }), strings = s.layer('strings', { lv: -28, verb: .4, pump: { depth: .4, rel: .22 }, eq: [{ type: 'hp', f: 260 }] }), bells = s.layer('bells', { lv: -30, verb: .4 }), sweep = s.layer('sweeps', { gain: .28, verb: .25 });

  const A = [['C2', 'Bb3 D4 Eb4 G4'], ['Ab1', 'C4 Eb4 G4 Bb4'], ['Eb2', 'Bb3 D4 F4 G4'], ['Bb1', 'Bb3 C4 D4 F4'], ['C2', 'Bb3 D4 Eb4 G4'], ['Ab1', 'C4 Eb4 G4 Bb4'], ['F1', 'Ab3 C4 Eb4 G4'], ['G1', 'Ab3 B3 D4 F4']];
  const B = [['Ab1', 'C4 Eb4 G4 Bb4'], ['Bb1', 'D4 F4 Ab4 C5'], ['C2', 'Eb4 G4 Bb4 D5'], ['G1', 'D4 F4 Bb4 C5'], ['Ab1', 'C4 Eb4 G4 Bb4'], ['Bb1', 'D4 F4 Ab4 C5'], ['F1', 'C4 Eb4 G4 Ab4'], ['G1', 'B3 D4 F4 Ab4']];
  const form = [...A, ...A, ...B, ...A, ...A], K = (b, p) => kick.hits(b, p, 'kick');
  form.forEach(([r, v], b) => {
    const root = midi(r), e = b % 8, N = (st, len, d, ve = .85, o) => bass.note(b * 16 + st, len, root + d, ve, I.synthBass, { cut: 300, env: 3.2, ...o }), part = b < 8 ? 'hook' : b < 16 ? 'verse' : b < 24 ? 'lift' : 'drop', end = e === 7;
    if (part === 'lift') {
      const k = b - 16; keys.comp(b, v, 'X-----x---X-----', I.rhodes, .75, { strum: .008 });
      chord(v).slice(0, 3).forEach(m => strings.note(b * 16, 15.8, m + 12, .5 + k * .05, I.strings, { cut: 1500 + k * 400 })); N(0, 14, 0, .75); if (k > 3) for (const st of [4, 8, 12]) N(st, 2.5, 0, .7);
      K(b, k < 4 ? 'X.........x.....' : k < 6 ? 'X...X...X...X...' : k === 6 ? 'X.X.X.X.X.X.X.X.' : 'X...............');
      kit.hits(b, k < 4 ? '....X.......X...' : k < 6 ? 'x...X...x...X...' : k === 6 ? 'x.x.x.x.x.x.x.x.' : 'xxxxxxxxxx......', k < 6 ? 'clap' : 'snare', .6 + k * .05);
      hats.hits(b, k < 7 ? 'x.xox.xox.xox.xo' : 'x...............', 'shaker', .8, { pan: -.2 });
    } else {
      const full = part === 'drop';
      keys.comp(b, v, e % 2 ? 'X--.x--...X-.x--' : 'X--.x--.x-...x--', I.rhodes, full ? .7 : .8, { strum: .006 });
      if (full) chords.comp(b, chord(v).map(m => m + (m < 62 ? 12 : 0)), e % 2 ? 'X-.X-.X---..X---' : 'X-.X-.X---..x-X-', I.superSaw, .8);
      for (const [st, len, d, ve] of e % 2 ? [[0, 3, 0, .95], [3, 2, 0, .7], [7, 1, 12, .75], [8, 2, 0, .9], [11, 2, 7, .75], [14, 2, 12, .85]] : [[0, 3, 0, .95], [6, 2, 12, .8], [8, 1, 0, .7], [10, 3, 0, .9], [13, 1, 7, .7], [14, 2, 12, .8]]) N(st, len * .9, d - (root + d > 50 ? 12 : 0), ve);
      K(b, full && b >= 32 ? 'X...X...X...X...' : e % 2 ? 'X.....x...x.....' : 'X.........x..x..'); kit.hits(b, end ? '....X.......X.xx' : '....X.......X...', 'clap', 1);
      kit.hits(b, end ? '....X..g..g.X.xX' : e % 2 ? '....X..g..g.X..g' : '....X....g..X..g', 'snare', .8);
      hats.hits(b, e % 2 ? 'x.xxx.xox.xxx.xx' : 'x.xxx.xox.xox.xo', 'hat', .85, { pan: .15 }); hats.hits(b, '..x...x...x...x.', 'openHat', full ? .85 : .6);
      if (full) hats.hits(b, 'ogxgogxgogxgogxg', 'shaker', .8, { pan: -.35 }); if (part === 'verse') kit.hits(b, '..g...g..x....g.', 'rim', .7, { pan: -.2 });
      if (part !== 'hook') { const a = chord(v), q = [0, 2, 1, 3, 2, 1, 3, 2]; for (const i of range(0, 16)) if (full || i % 4 !== 3) arp.note(b * 16 + i, 1.2, a[q[i % 8]] + 12, i % 4 === 0 ? .75 : .5, full ? I.pluckSynth : I.muted); } if (full) chord(v).slice(1, 3).forEach(m => strings.note(b * 16, 15.8, m + 12, .65, I.strings));
    }
  });
  const tune = ['C5/2 _/1 Eb5/2 _/1 F5/2 Bb5/4! G5/2 F5/2', 'Eb5/3 F5/3 Eb5/2 C5/6 _/2', 'Bb4/2 _/1 C5/2 _/1 Eb5/2 G5/4! F5/2 Eb5/2', 'F5/3 Eb5/3 D5/2 Bb4/6 _/2', 'C5/2 _/1 Eb5/2 _/1 F5/2 Bb5/4! C6/2 Bb5/2', 'G5/3 Eb5/3 F5/2 G5/6 _/2', 'Ab5/3 G5/3 Eb5/2 F5/4 Eb5/2 C5/2', 'D5/3 Eb5/3 F5/2 G5/6 _/2'];
  const high = ['G5/3 Bb5/3 C6/2 Eb6/4! C6/2 Bb5/2', 'C6/3 Bb5/3 G5/2 Eb5/6 _/2', 'D5/3 F5/3 G5/2 Bb5/4! G5/2 F5/2', 'D5/3 F5/3 Bb5/2 D6/6 _/2', 'Eb6/3! D6/3 C6/2 G5/4 Bb5/2 C6/2', 'Bb5/3 G5/3 Eb5/2 C5/6 _/2', 'Ab5/3 C6/3 Eb6/2 D6/4 C6/4', 'B5/4 D6/4 F6/4! _/4'];
  tune.forEach((t, i) => { koto.line(i, t, I.koto, .85); choir.line(i, strip(t), I.vox, .6, { gate: .9, inst: { v: 'u', to: 'o', size: 1.1, breath: .14 } }); koto.line(24 + i, t, I.koto, .85); hook.line(24 + i, t, I.lead, .8, { gate: .9 }); bells.line(24 + i, strip(t), I.bell, .7, { shift: 12 }); });
  high.forEach((t, i) => { koto.line(32 + i, t, I.koto, .8); hook.line(32 + i, t, I.lead, .85, { gate: .92 }); choir.line(32 + i, strip(t), I.vox, .7, { shift: -12, gate: .9, inst: { v: 'o', to: 'a', size: 1.1 } }); bells.line(32 + i, strip(t), I.bell, .6, { shift: 12 }); });
  ['_/4 G5/4 ~F5/2 ~Eb5/6', 'C5/12 _/4', '_/4 Bb4/2 Eb5/2 G5/4 ~F5/4', 'D5/12 _/4', '_/4 Eb5/2 G5/2 Bb5/6! ~C6/2', 'Bb5/4 ~G5/4 Eb5/8', '_/2 C5/2 Eb5/2 G5/2 Ab5/4 ~G5/4', 'F5/6 ~D5/2 B4/8'].forEach((t, i) => flute.line(8 + i, t, I.flute, .78));
  ['C5/8 Eb5/8', 'D5/8 F5/8', 'Eb5/8 G5/8', 'D5/8 Bb5/8', 'C6/8 Bb5/4 Ab5/4', 'Bb5/8 F5/4 G5/4', 'Ab5/4 G5/4 F5/4 Eb5/4', 'D5/4 F5/4 B5/8!'].forEach((t, i) => { choir.line(16 + i, t, I.vox, .6 + i * .03, { gate: .97, inst: { v: 'o', to: 'a', attack: .07 } }); hook.line(16 + i, t, I.lead, .5 + i * .04, { gate: .97, inst: { cut: 2000 + i * 500, a: .03 } }); });
  for (const b of [0, 8, 24, 32]) sweep.clip(b * 16, () => I.drums.crash(b % 3), .9); sweep.clip(24 * 16, I.fx.boom, .5); sweep.clip(20 * 16, () => I.fx.riser(4 * 16 * s.step), 1.1); sweep.clip(39 * 16, () => I.fx.fall(1.7), .4);
  return s.makeRoom(['hook', 'koto', 'flute'], ['rhodes', 'chords', 'strings', 'arp']);
}

// Boss: "Mega Mech Stomp". E minor, 130 bpm, half-time stomp against a dance chorus.
function boss() {
  const s = new Song({ bpm: 130, bars: 40, root: 7, lufs: -16, seed: 47, human: .001, master: { wet: .85, reverb: { decay: 1.8, damp: 5600, low: 260, pre: .022 }, pumpVerb: { depth: .4, rel: .25 }, drive: .7, comp: { thr: -20, ratio: 2.2, att: .02, rel: .12 }, eq: [{ f: 330, q: .8, gain: -1.5 }, { type: 'high', f: 8500, gain: 1.5 }] } });
  const kick = s.layer('kick', { lv: -20 }), kit = s.layer('kit', { lv: -21, verb: .2, comp: { thr: -16, ratio: 2.5, att: .01, rel: .1 } }), perc = s.layer('taiko', { lv: -23, verb: .3 }), hats = s.layer('hats', { lv: -29, verb: .05 }), bass = s.layer('bass', { ...POP_BASS, drive: .8, lv: -22, pump: { depth: .7, rel: .15 } });
  const brass = s.layer('brass', { lv: -21, verb: .28, eq: [{ type: 'hp', f: 110 }, { f: 1800, q: .8, gain: 1.5 }] }), low = s.layer('low brass', { lv: -26, verb: .2, eq: [{ type: 'hp', f: 70 }, { f: 300, gain: -2 }] }), chords = s.layer('chords', { lv: -23.5, verb: .2, pump: { depth: .72, rel: .22 }, eq: [{ type: 'hp', f: 220 }, { type: 'high', f: 6500, gain: 1.5 }] });
  const hook = s.layer('hook', { lv: -21, verb: .22, eq: [{ type: 'hp', f: 260 }, { f: 2400, gain: 1.5 }], echo: { steps: 3, feedback: .28, level: .16, lp: 5000 } }), choir = s.layer('choir', { lv: -25, verb: .45, eq: [{ type: 'hp', f: 220 }] }), arp = s.layer('arp', { lv: -28.5, verb: .2, pan: .25, pump: { depth: .45, rel: .17 }, eq: [{ type: 'hp', f: 240 }], echo: { steps: 3, feedback: .35, level: .25, lp: 4200 } });
  const strings = s.layer('strings', { lv: -26, verb: .35, eq: [{ type: 'hp', f: 200 }], pump: { depth: .35, rel: .2 } }), sweep = s.layer('sweeps', { gain: .32, verb: .25 });

  const A = [['E2', 'E4 G4 B4'], ['E2', 'E4 G4 B4'], ['C2', 'E4 G4 C5'], ['B1', 'D#4 F#4 A4 B4'], ['E2', 'E4 G4 B4'], ['E2', 'E4 G4 B4'], ['A1', 'E4 A4 C5'], ['B1', 'D#4 F#4 A4 B4']];
  const B = [['E1', 'D4 E4 G4 B4'], ['C2', 'E4 G4 B4 D5'], ['A1', 'E4 G4 A4 C5'], ['B1', 'D#4 F#4 A4 B4'], ['E1', 'D4 E4 G4 B4'], ['C2', 'E4 G4 B4 D5'], ['D2', 'D4 F#4 A4 D5'], ['B1', 'D#4 F#4 A4 B4']];
  const C = [['C2', 'E4 G4 C5'], ['D2', 'F#4 A4 D5'], ['E2', 'G4 B4 E5'], ['E2', 'G4 B4 E5'], ['C2', 'E4 G4 C5'], ['D2', 'F#4 A4 D5'], ['B1', 'F#4 B4 E5'], ['B1', 'F#4 B4 D#5']];
  const form = [...A, ...B, ...C, ...A, ...B], K = (b, p) => kick.hits(b, p, 'kick');
  const riff = ['E4/2! _/1 E4/2 _/1 B4/3! _/3 A4/2 G4/2', 'A4/2 _/1 G4/2 _/1 E4/6 _/4', 'C4/2! _/1 E4/2 _/1 G4/3! _/3 A4/2 B4/2', 'B4/3 A4/3 F#4/2 D#4/6 _/2', 'E4/2! _/1 E4/2 _/1 B4/3! _/3 A4/2 G4/2', 'A4/2 _/1 B4/2 _/1 E5/6! _/4', 'C5/2! _/1 B4/2 _/1 A4/3 _/3 G4/2 A4/2', 'B4/3 C5/3 D#5/2 F#5/6! _/2'];
  form.forEach(([r, v], b) => {
    const root = midi(r), e = b % 8, again = b >= 24, part = b < 8 || (b >= 24 && b < 32) ? 'stomp' : b >= 16 && b < 24 ? 'break' : 'dance', N = (st, len, m, ve = .9, o) => bass.note(b * 16 + st, len, m, ve, I.sub808, o);
    if (part === 'stomp') {
      const lo = root > 38 ? root - 12 : root; N(0, 5, lo); N(6, 2, lo); if (e % 2) { N(10, 3, lo); N(13, 3, lo + 12, .9, { from: lo }); } else { N(8, 5, lo); N(14, 2, lo + 7, .8, { from: lo }); }
      K(b, e % 2 ? 'X.....x...x.....' : 'X..x..x.......x.'); kit.hits(b, '........X.......', 'snare', 1); kit.hits(b, '........X.......', 'clap', 1); if (again) kit.hits(b, '....g..g......gg', 'snare', .9);
      perc.hits(b, e % 2 ? 'X.....x...x.x.xx' : 'X..x..x.....x...', 'taiko', .9, { pan: -.15 }); hats.hits(b, e % 2 ? 'x.x.x.xxx.x.xxxx' : 'x.x.xxx.x.x.x.x.', 'hat', .85, { pan: .15 });
      brass.line(b, riff[e], I.brass, .92); low.line(b, strip(riff[e]), I.brass, .85, { shift: -12, inst: { cut: 1700, scoop: 80 } }); chords.comp(b, v, e % 2 ? 'X-....X-..X---..' : 'X-.X-.X-.....X-.', I.superSaw, .65);
      if (again) { hook.line(b, strip(riff[e]), I.lead, .7, { shift: 12, gate: .85 }); } if (e === 3 || e === 7) kit.hits(b, '..........x.xxXX', 'snare', .75);
      if (e % 2) for (const m of chord(v)) choir.note(b * 16 + 12, 2, m, .95, I.vox, { v: 'e', to: 'i', voices: 5, attack: .012, breath: .2 });
    } else if (part === 'dance') {
      for (const st of [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]) bass.note(b * 16 + st, st % 4 === 0 ? 1.6 : .9, root + (st % 4 === 2 ? 12 : 0), st % 4 === 3 ? .65 : .88, I.synthBass);
      K(b, 'X...X...X...X...'); kit.hits(b, '....X.......X...', 'clap', 1); kit.hits(b, '....X.......X...', 'snare', .85); hats.hits(b, '..X...X...X...X.', 'openHat', .95);
      hats.hits(b, 'xoxoxoxoxoxoxoxo', 'hat', .75, { pan: .15 }); if (again) { hats.hits(b, 'o.x.o.x.o.x.o.x.', 'tamb', .8, { pan: -.3 }); perc.hits(b, 'x..x..x...x..x..', 'taiko', .6); }
      chords.comp(b, v, 'X-.x-.X-..x-.X-.', I.superSaw, .82); const a = chord(v), q = [0, 1, 2, 1, 0, 2, 1, 2]; for (const i of range(0, 16)) arp.note(b * 16 + i, 1, a[q[i % 8]] + 12, i % 4 === 0 ? .8 : .5, I.pluckSynth);
      if (again) { chord(v).slice(0, 3).forEach(m => choir.note(b * 16, 15, m, .6, I.vox, { v: 'o', to: 'a', attack: .09 })); brass.comp(b, v, e % 2 ? '..........x-.x-.' : 'X-.x-...........', I.brass, .75); } if (e === 7) { kit.hits(b, '........x.x.xxXX', 'snare', .8); kit.hits(b, '........x.......', 'tom', .9, { arg: 0, pan: .3 }); kit.hits(b, '..........x.x...', 'tom', .9, { arg: 2, pan: -.3 }); }
    } else {
      const k = b - 16; if (k % 2 === 0) { K(b, 'X...............'); N(0, 14, root > 38 ? root - 12 : root, .9); } else N(0, 14, root > 38 ? root - 12 : root, .8);
      perc.hits(b, k < 4 ? (k % 2 ? 'X..x..x.X..x..x.' : 'X.....x.x.....x.') : k < 7 ? 'X.xxX.xxX.xxX.xx' : 'xxxxxxxxXXXXXXXX', 'taiko', k < 4 ? .85 : .95, { pan: .1 });
      if (k >= 4) kit.hits(b, k < 6 ? 'x...x...x...x...' : k === 6 ? 'x.x.x.x.x.x.x.x.' : 'xxxxxxxxxxxxxxxx', 'snare', .45 + k * .05); hats.hits(b, 'x...x...x...x...', 'tamb', .7, { pan: -.3 });
      const a = chord(v); for (const i of range(0, 8)) strings.note(b * 16 + i * 2, 1.2, a[[0, 1, 2, 1, 0, 2, 1, 2][i]], i % 4 === 0 ? .95 : .7, I.strings, { a: .012, r: .06, cut: 2600 });
      a.forEach(m => choir.note(b * 16, 15, m - (m > 74 ? 12 : 0), .72, I.vox, { v: 'o', to: 'a', attack: .12 }));
    }
  });
  const tune = ['E5/3 G5/3 A5/2 D6/4! ~B5/2 A5/2', 'G5/3 A5/3 G5/2 E5/6 _/2', 'A5/3 B5/3 C6/2 E6/4! ~D6/2 C6/2', 'B5/3 A5/3 F#5/2 D#5/6 _/2', 'E5/3 G5/3 A5/2 D6/4! B5/2 D6/2', 'E6/6! ~D6/2 C6/4 B5/4', 'A5/3 B5/3 A5/2 F#5/4 D5/4', 'D#5/3 F#5/3 A5/2 B5/8!'];
  tune.forEach((t, i) => { hook.line(8 + i, t, I.lead, .86, { gate: .92 }); hook.line(32 + i, t, I.lead, .88, { gate: .92 }); brass.line(32 + i, strip(t), I.brass, .7, { shift: -12, gate: .9 }); });
  ['G4/8 E4/4 G4/4', 'A4/8 F#4/4 A4/4', 'B4/12 G4/4', 'E5/12 _/4', 'G4/8 C5/4 E5/4', 'F#5/8 D5/4 A4/4', 'B4/6 E5/6 F#5/4', 'D#5/8 F#5/4 B5/4'].forEach((t, i) => brass.line(16 + i, t, I.brass, .6 + i * .04, { inst: { a: .05 } }));
  for (const b of [0, 8, 16, 24, 32]) { sweep.clip(b * 16, () => I.drums.crash(b % 3), 1); if (b % 16 === 0 || b === 24) sweep.clip(b * 16, I.fx.boom, .65); } sweep.clip(20 * 16, () => I.fx.riser(4 * 16 * s.step), 1.1); sweep.clip(38 * 16, () => I.fx.riser(2 * 16 * s.step), .8); sweep.clip(6 * 16, () => I.fx.riser(2 * 16 * s.step), .6);
  return s.makeRoom(['hook', 'brass'], ['chords', 'strings', 'choir', 'arp']);
}

// Victory: the theme as a fanfare, then a little parade. D major, 124 bpm.
function victory({ sting = false } = {}) {
  const s = new Song({ bpm: 124, bars: sting ? 3 : 16, tail: sting ? 2.4 : 0, root: 2, lufs: -16.5, seed: 61, human: .001, master: { wet: .9, reverb: { decay: 1.7, damp: 6000, low: 300 }, pumpVerb: { depth: .3, rel: .25 }, drive: .4, eq: [{ f: 380, q: .8, gain: -1.5 }, { type: 'high', f: 9000, gain: 1.5 }] } });
  const kick = s.layer('kick', { lv: -20.5 }), kit = s.layer('kit', { lv: -21.5, verb: .2 }), hats = s.layer('hats', { lv: -28, verb: .05 }), bass = s.layer('bass', { ...POP_BASS, lv: -22.5, pump: { depth: .6, rel: .16 } }), brass = s.layer('brass', { lv: -21, verb: .3, eq: [{ type: 'hp', f: 150 }] }), hook = s.layer('hook', { lv: -21, verb: .25, eq: [{ type: 'hp', f: 260 }], echo: { steps: 3, feedback: .28, level: .16 } });
  const piano = s.layer('piano', { lv: -23.5, verb: .2, eq: [{ type: 'hp', f: 180 }, { type: 'high', f: 4000, gain: 2 }] }), bells = s.layer('bells', { lv: -27.5, verb: .4 }), strings = s.layer('strings', { lv: -27.5, verb: .4, pump: { depth: .3, rel: .2 }, eq: [{ type: 'hp', f: 240 }] }), chop = s.layer('chops', { lv: -25, verb: .3, eq: [{ type: 'hp', f: 300 }] }), sweep = s.layer('sweeps', { gain: .3, verb: .25 });
  const K = (b, p) => kick.hits(b, p, 'kick'), tune = (b, t, v = .85) => { hook.line(b, t, I.lead, v, { gate: .92 }); bells.line(b, strip(t), I.bell, .75, { shift: 12 }); };
  const fan = (b, root, v, t, pat) => { brass.line(b, t, I.brass, .95); brass.comp(b, v, pat, I.brass, .7); bass.note(b * 16, 7, midi(root), .9, I.synthBass); bass.note(b * 16 + 8, 7, midi(root), .9, I.synthBass); chord(v).forEach(m => strings.note(b * 16, 15.5, m + 12, .8, I.strings)); bells.line(b, strip(t), I.bell, .7, { shift: 12 }); K(b, 'X..x..x.X.......'); kit.hits(b, 'x..x..x.X...x.xx', 'snare', .8); };
  if (sting) {
    fan(0, 'G1', 'B3 D4 G4', 'B4/3 D5/3 E5/2 A5/8!', 'X-.x-.x-X-------'); fan(1, 'A1', 'C#4 E4 A4', 'F#5/2 E5/2 F#5/2 A5/2 C#6/2 E6/6!', 'X-.x-.x-X-------');
    bass.note(32, 14, midi('D2'), .9, I.synthBass); K(2, 'X...............');
    for (const m of chord('D4 F#4 A4 D5 F#5')) { brass.note(32, 12, m, .85, I.brass); strings.note(32, 14, m + 12, .7, I.strings); } ['D5', 'F#5', 'A5', 'D6', 'F#6', 'A6'].forEach((m, i) => bells.note(32 + i, 4, midi(m) + 12, .8, I.bell));
    kit.hits(2, 'X...............', 'clap'); sweep.clip(32, () => I.drums.crash(0), 1.1); sweep.clip(32, I.fx.boom, .5); return s;
  }
  fan(0, 'G1', 'B3 D4 G4', 'B4/3 D5/3 E5/2 A5/8!', 'X-.x-.x-X-------'); fan(1, 'A1', 'C#4 E4 A4', 'F#5/3 E5/3 C#5/2 E5/8', 'X-.x-.x-X-------');
  fan(2, 'B1', 'D4 F#4 B4', 'B4/3 D5/3 E5/2 B5/8!', 'X-.x-.x-X-------'); fan(3, 'A1', 'C#4 E4 A4', 'A5/4 C#6/4 E6/8!', 'X---x---X-------');
  const P = [['D2', 'D4 F#4 A4'], ['C#2', 'C#4 E4 A4'], ['B1', 'D4 F#4 B4'], ['G1', 'D4 G4 B4'], ['D2', 'D4 F#4 A4'], ['A1', 'C#4 E4 A4'], ['G1', 'B3 D4 G4'], ['A1', 'C#4 E4 A4'], ['G1', 'B3 D4 G4'], ['A1', 'C#4 E4 A4'], ['F#1', 'C#4 F#4 A4'], ['A1', 'D4 E4 A4']];
  P.forEach(([r, v], i) => { const b = 4 + i, root = midi(r); piano.comp(b, v, 'X-.x-.X-..x-.X-.', I.piano, .8); piano.comp(b, [root + 12], 'X---x---X---x---', I.piano, .6); for (const st of [0, 3, 6, 8, 11, 14]) bass.note(b * 16 + st, 2, root + (st === 6 || st === 14 ? 12 : 0), .85, I.synthBass); K(b, 'X...X...X...X...'); kit.hits(b, '....X.......X...', 'clap', 1); hats.hits(b, '..X...X...X...X.', 'openHat', .9); hats.hits(b, 'x.oox.oox.oox.oo', 'tamb', .8, { pan: -.25 }); chord(v).slice(0, 2).forEach(m => strings.note(b * 16, 15.8, m + 12, .6, I.strings)); if (i % 4 === 3) kit.hits(b, '..........x.xxXX', 'snare', .7); if (i >= 8) brass.comp(b, v, 'X-.x-.......X-..', I.brass, .7); });
  ['F#5/3 A5/3 B5/2 D6/4! B5/2 A5/2', 'A5/3 F#5/3 E5/2 C#5/6 _/2', 'B4/3 D5/3 F#5/2 B5/4! A5/2 F#5/2', 'G5/3 F#5/3 E5/2 D5/6 _/2', 'F#5/3 A5/3 B5/2 D6/4! B5/2 D6/2', 'E6/3! C#6/3 A5/2 E5/6 _/2', 'B5/3 A5/3 G5/2 D5/4 G5/4', 'A5/4 C#6/4 E6/6! _/2', 'D6/3 B5/3 G5/2 B5/8', 'C#6/3 A5/3 E5/2 A5/8', 'A5/3 F#5/3 C#5/2 F#5/4 A5/4', 'E5/3 F#5/3 A5/10!'].forEach((t, i) => tune(4 + i, t));
  for (const i of [1, 3, 5, 7, 9]) for (const m of chord(P[i][1])) chop.note((4 + i) * 16 + 14, 2, m, .8, I.vox, { v: 'e', to: 'i', voices: 3, attack: .012, breath: .15 });
  for (const b of [0, 4, 12]) sweep.clip(b * 16, () => I.drums.crash(b % 3), 1);
  return s.makeRoom(['hook', 'brass'], ['piano', 'strings']);
}

// ================================================================ stingers

// A boss approaches: drums, low brass and the theme's first notes in minor.
function bossSting() {
  const s = new Song({ bpm: 130, bars: 2, tail: 2.2, root: 7, lufs: -16, seed: 71, master: { wet: 1, reverb: { decay: 2.4, damp: 4500, low: 160 }, drive: .5 } }), d = s.layer('taiko', { gain: .55, verb: .4 }), b = s.layer('brass', { gain: .36, verb: .4, eq: [{ type: 'hp', f: 70 }] }), x = s.layer('fx', { gain: .4, verb: .3 });
  d.hits(0, 'X.....x.X.x.xxXX', 'taiko', 1); d.hits(1, 'X...............', 'taiko', 1); b.line(0, 'E4/3 G4/3 A4/2 D5/4! B4/2 A4/2', I.brass, .95, { gate: .95 }); b.line(0, 'E3/6 E3/2 G3/4 F#3/4', I.brass, .9);
  for (const m of ['E2', 'E3', 'B3', 'E4', 'G4', 'B4']) b.note(16, 12, midi(m), .92, I.brass, { cut: 3600 });
  x.clip(0, () => I.fx.riser(16 * s.step), .7); x.clip(16, I.fx.boom, 1); x.clip(16, () => I.drums.crash(1), .8); return s;
}
// Game over: a soft sigh that ends on a hopeful chord. Never sad for long.
function gameOver() {
  const s = new Song({ bpm: 84, bars: 2, tail: 2.4, swing: .56, human: .008, root: 3, lufs: -18, seed: 73, master: LOFI_MASTER }), k = s.layer('rhodes', { gain: .6, verb: .35, autopan: [1.6, .3] }), f = s.layer('flute', { gain: .32, verb: .5 }), o = s.layer('koto', { gain: .5, verb: .4 }), b = s.layer('bass', { gain: .45 });
  k.comp(0, 'Ab3 C4 Eb4 G4', 'X-------', I.rhodes, .65, { strum: .02 }); k.comp(0, 'G3 C4 Db4 F4', 'x-------', I.rhodes, .6, { from: 8, strum: .02 });
  k.comp(1, 'G3 C4 Eb4 Bb4 D5', 'X---------------', I.rhodes, .7, { strum: .045 });
  b.note(0, 7, midi('F1'), .8, I.upright); b.note(8, 7, midi('Bb1'), .8, I.upright); b.note(16, 14, midi('Eb1'), .85, I.upright); f.line(0, 'G5/3 ~F5/3 Eb5/2 C5/3 ~Db5/3 ~C5/2', I.flute, .7);
  f.line(1, 'Bb4/4 C5/2 Eb5/2 G5/8', I.flute, .75); o.line(1, '_/4 G4/1 Bb4/1 D5/1 Eb5/1 G5/2 Bb5/6', I.koto, .6); return s;
}
// Lift-off: koto sweep, cymbal and a bright chord.
function start() {
  const s = new Song({ bpm: 120, bars: 1, tail: 2.2, root: 2, lufs: -16.5, seed: 79, human: .001, master: { wet: 1, reverb: { decay: 1.9, damp: 6000, low: 250 } } }), k = s.layer('koto', { gain: .6, verb: .4 }), c = s.layer('chord', { gain: .3, verb: .35 }), b = s.layer('bells', { gain: .25, verb: .4 }), d = s.layer('drums', { gain: .5, verb: .3 });
  ['D4', 'E4', 'F#4', 'A4', 'B4', 'D5', 'E5', 'F#5', 'A5', 'B5', 'D6'].forEach((m, i) => k.note(i * .62, 5, midi(m), .5 + i * .045, I.koto));
  for (const m of chord('D4 F#4 A4 B4 E5')) c.note(7, 9, m, .85, I.superSaw); b.note(7, 6, midi('A6'), .8, I.bell); b.note(8, 6, midi('D7'), .7, I.bell); d.note(7, 1, 0, 1, () => I.drums.crash(0));
  d.hits(0, '.......X........', 'taiko', .9); return s;
}
// A checkpoint or a new stage.
function level() {
  const s = new Song({ bpm: 124, bars: 1, tail: 1.8, root: 2, lufs: -17, seed: 83, human: .001, master: { wet: 1, reverb: { decay: 1.6, damp: 6500, low: 300 } } }), h = s.layer('hook', { gain: .3, verb: .3, eq: [{ type: 'hp', f: 200 }] }), b = s.layer('bells', { gain: .3, verb: .4 }), k = s.layer('drums', { gain: .5, verb: .2 });
  h.line(0, 'B4/2 D5/2 E5/2 A5/10!', I.lead, .8); b.line(0, 'B5/2 D6/2 E6/2 A6/10', I.bell, .8); for (const m of chord('D4 F#4 A4')) h.note(6, 9, m, .75, I.superSaw); h.note(6, 9, midi('D3'), .8, I.superSaw);
  k.hits(0, 'x.x.x.X.........', 'clap', .9); k.hits(0, '......X.........', 'kick', .9); return s;
}

export const SONGS = { menu, fly, battle, battleWords: battle, night, boss, victory };
export const STINGERS = { victory: () => victory({ sting: true }), boss: bossSting, gameOver, start, level };
