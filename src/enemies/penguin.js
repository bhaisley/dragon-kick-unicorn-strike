// Robo Penguin, first boss of the Ice Adventure: a fat round toy robot with a rocket pack, flown by a small alien.
//
//   const { group, parts, anchors, update, tris } = createPenguin();   front looks to -z; 14 high (16 with the glass dome), 14 from flipper to flipper
//
// fire      the right flipper unfolds a snow cannon and points it at s.target; pass s.shots for the kick of every shot
// missiles  both shoulder tubes open by .1, a robot fish peeks out, leaves with every shot (right, left, right ...) and the next one pops up
// punch     belly slide: leans back to .42, lies flat from .5 to .72 (head first, about 80 degrees), upright again by .9; the game moves the group
// laser     the iris in the belly opens and gathers to .34, beam .34-.95
// stagger   dizzy with stars around the head, iris wide open .1-.8
// defeat    shakes to .5, then the pilot leaves by parachute and the machine goes dark
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import {
  AMBER, Beats, CYAN, DARK, Escape, FRONT, GOLD, GUN, Kit, NONE, PI, Rig, SIDES, STEEL, Shape, Springs, V, ZERO, ball, blade, bolts, buildPilot, flameShape,
  greebles, hump, lathe, lights, onSkin, orbShape, panels, parachute, pipe, posePilot, seg, step, thruster, vent,
} from './bosskit.js';

const NAVY = '#1d45b4', DEEP = '#16338c', ICE = '#bcd6ef', FROST = '#a9cdec', ORANGE = '#ff7d12', PEEL = '#ffa21c', RED = '#d8182f', SUN = '#ffc21f',
  WOOL = '#b3122a', LEATHER = '#8a4520', BRASS = '#e3a02c', SEAM = '#131b3c', TEAL = '#10b3a6', INK = '#0b1030';

// ───────────────────────────── shapes ─────────────────────────────
// Smooth closed skin through loops of points: fn(row, angle) returns a point. A loop of size zero becomes a tip.
function loft(rows, cols, fn) {
  const g = new Shape(), ids = [], c = new V(), a = new V(), b = new V(), n = new V(); let count = 0;
  for (const r of rows) {
    const pts = [...Array(cols)].map((_, j) => fn(r, j / cols * TAU)), q = pts[cols >> 1],
      tip = Math.hypot(pts[0][0] - q[0], pts[0][1] - q[1], pts[0][2] - q[2]) < 1e-4;
    ids.push(tip ? Array(cols).fill(g.v(...pts[0], 0, 0, 0)) : pts.map(p => g.v(...p, 0, 0, 0)));
  }
  for (let i = 1; i < rows.length; i++) for (let j = 0; j < cols; j++) {
    const k = (j + 1) % cols, A = ids[i - 1][j], B = ids[i - 1][k], C = ids[i][k], D = ids[i][j]; if (A !== B) g.i.push(A, B, C);
    if (C !== D) g.i.push(A, C, D);
  }
  const at = i => [g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]]; for (let i = 0; i < g.e.length; i++) { c.add(n.set(...at(i))); count++;
    } c.divideScalar(count);
  for (let t = 0; t < g.i.length; t += 3) {
    const [x, y, z] = [g.i[t], g.i[t + 1], g.i[t + 2]]; n.set(...at(x)); a.set(...at(y)).sub(n); b.set(...at(z)).sub(n); a.cross(b);
    for (const i of [x, y, z]) { g.n[i * 3] += a.x; g.n[i * 3 + 1] += a.y; g.n[i * 3 + 2] += a.z; }
  }
  let out = 0; for (let i = 0; i < g.e.length; i++) out += n.fromArray(g.n, i * 3).dot(a.set(...at(i)).sub(c));
  for (let i = 0; i < g.n.length; i++) if (out < 0) g.n[i] *= -1;
  return g;
}
// Raised cushion on a curved skin: at(x, y, h) is the skin, edge(angle) the outline around (cx, cy).
const cushion = (at, cx, cy, edge, h = .2, lip = .06, cols = 44) => loft([[0, h], [.4, h], [.75, h], [1 - lip, h], [1 - lip * .6, h * .92],
  [1 - lip * .25, h * .68], [1, h * .2],
  [1.001, -.12]], cols, ([r, d], a) => { const [x, y] = edge(a); return at(cx + x * r, cy + y * r, d); });
const oval = (w, h, p = 1) => a => [curve(Math.sin(a), p) * w, curve(Math.cos(a), p) * h];
const outline = (at, cx, cy, edge, h, n = 40) => [...Array(n + 1)].map((_, i) => { const [x, y] = edge(i / n * TAU); return at(cx + x, cy + y, h); });
// Flat rounded piece hanging down -y: from y0 to y1, half width along z, half thickness along x.
const curve = (c, p) => Math.sign(c) * Math.abs(c) ** p;
const paddle = (x, y0, y1, w0, w1, t0, t1, { r = .16, z = 0, cols = 24, mid = 0 } = {}) => {
  const rows = [[0, .02], [0, .72], [.35, .93], [1, 1]].map(([d, s]) => [y0 - d * r, s, 0]);
  for (const v of [.33, .66]) rows.push([lerp(y0 - r, y1 + r, v), 1, v]);
  for (const [d, s] of [[1, 1], [.35, .93], [0, .72], [0, .02]]) rows.push([y1 + d * r, s, 1]);
  return loft(rows, cols, ([y, s, v], a) => {
    const w = lerp(w0, w1, v) + Math.sin(v * PI) * mid, t = lerp(t0, t1, v);
    return [x + curve(Math.cos(a), .75) * t * s, y, z + curve(Math.sin(a), .75) * w * s];
  });
};
// The egg of the body and the ball of the head as skins: x is an angle around the body (0 = front), y a height.
const MID = -2.3, FAT = 4.5, fat = y => FAT * Math.max(.0004, 1 - ((y - MID) / (y < MID ? 3.75 : 5.7)) ** 2) ** (y < MID ? .5 : .6);
const bodyAt = (a, y, h) => {
  const r = fat(y), s = (fat(y + .02) - fat(y - .02)) / .04, l = Math.hypot(1, s), R = r + h / l;
  return [Math.sin(a) * R, y - h * s / l, -Math.cos(a) * R * .94];
};
const HEAD = [0, 3.5, 0], headAt = (a, b, h) => [Math.sin(a) * Math.cos(b) * (3.55 + h), HEAD[1] + Math.sin(b) * (3.3 + h),
  -Math.cos(a) * Math.cos(b) * (3.3 + h)];
// Heart shaped face: the outline around three overlapping circles.
const heart = a => {
  const x = Math.sin(a), y = Math.cos(a); let r = 0;
  for (const [cx, cy, q] of [[-.36, .16, .46], [.36, .16, .46], [0, -.3, .48]]) { const d = x * cx + y * cy;
    r = Math.max(r, d + Math.sqrt(q * q - cx * cx - cy * cy + d * d)); }
  return [x * r, y * r];
};
const star = (R, r, n = 5) => [...Array(n * 2)].map((_, i) => { const a = i / n * PI, q = i & 1 ? r : R; return [Math.sin(a) * q, Math.cos(a) * q]; });

// ───────────────────────────── the machine ─────────────────────────────
const CORE = -2.35, EYE = [1.24, 4.18, -2.68], ARM = [3.85, .85, .1], TUBE = [5.0, 2.95, .3];

function buildBody(k) {
  k.bone('body', null, 0, -1, 0); k.bone('belly', 'body', 0, CORE, -1); k.bone('core', 'belly', 0, CORE, -4.3); k.bone('coreFx', 'core', 0, CORE, -4.8);
  k.bone('chute', null, 0, 0, 0); k.on('body', 'body');
  // dark inner shell, seen in the gaps between the plates
  k.lathe('panel', SEAM, [...Array(19)].map((_, i) => { const y = lerp(MID - 3.745, 2.2, i / 18); return [fat(y), y];
    }), [0, 0, 0], { sides: 40, s: [1, 1, .94] });
  k.both(() => {
    // glossy plates over the back and the sides
    const back = (u, v, h) => { const y = lerp(-5.35, 1.35, v), e = (1 - Math.min(1, Math.abs(y + 2.2) / 3.3) ** 2.4) ** .42;
      return bodyAt(lerp(Math.max(.12, e * .98 - .06), PI, u), y, h); };
    panels(k, back, { w: 9.4, h: 6.7, max: 2.9, grid: .95, colors: [NAVY, NAVY, DEEP], d: .2, gap: .07, mat: 'smooth', detail: .75 });
    // rows of tiny windows make him look enormous
    for (const [y, n] of [[-3.1, 6], [-3.45, 6], [-.5, 4]]) for (let i = 0; i < n; i++) onSkin(k, bodyAt, 1.2 + i * .075, y, .26,
      () => k.bar('glow', '#ffe2a0', [0, 0, 0], [.17, .2, .08], { lamp: 'windows' }));
    onSkin(k, bodyAt, 1.75, -1.5, .3, () => vent(k, [0, 0, 0], 1.5, 1, 5, { frame: BRASS }));
    onSkin(k, bodyAt, 1.4, -1.55, .3, () => bolts(k, GOLD, [[-.5, .6, 0], [.35, .6, 0], [-.5, -.6, 0], [.35, -.6, 0]], .09));
  });
  // bottom hatch
  k.lathe('metal', GUN, [[0, -.35], [1.5, -.3], [1.9, 0], [2.1, .4]], [0, -5.95, 0], { sides: 28 });
  k.torus('metal', GOLD, [0, -5.72, 0], 2.05, .11, { sides: 22 });
  // tail
  k.bone('tail', 'body', 0, -4.6, 3.1); k.on('tail');
  const tail = (l, w, h, y) => loft([0, .15, .5, .8, .95, 1], 16, (t, a) => {
    const q = Math.sqrt(Math.max(0, 1 - t ** 3)); return [Math.cos(a) * w * q, y - t * .5 + Math.sin(a) * h * q, 2.8 + t * l];
  });
  k.add('smooth', DEEP, tail(2.7, 1.25, .42, -4.5)); k.add('smooth', ORANGE, tail(2.95, .7, .34, -4.62));

  // white belly with golden piping, seams and rivets
  k.on('belly'); const edge = oval(1.0, 3.3, .82), belly = (x, y, h) => bodyAt(x, y, h);
  k.add('smooth', ICE, cushion(belly, 0, -2.2, edge, .32, .05, 56), [0, 0, 0], { tone: 0 });
  k.pipe('metal', GOLD, outline(belly, 0, -2.2, oval(1.01, 3.33, .82), .16, 48), .11, { n: 64, sides: 6 });
  for (const [y, w] of [[-4.35, .72], [-.35, .8]]) k.pipe('metal', '#5f86b8', [...Array(13)].map((_, i) => bodyAt(lerp(-w, w, i / 12),
    y + Math.cos((i / 6 - 1) * 1.3) * .12, .32)), .05,
    { n: 20, sides: 5 });
  k.both(() => {
    for (let i = 0; i < 7; i++) { const a = .45 + i * .34, [x, y] = oval(.92, 3.05, .82)(a);
      onSkin(k, bodyAt, x, -2.2 + y, .32, () => bolts(k, BRASS, [[0, 0, 0]], .1)); }
    onSkin(k, bodyAt, .64, -2.35, .34, () => { k.box('smooth', FROST, [0, 0, 0], [.62, 1.7, .14], { c: .06 });
      lights(k, [0, -.5, -.08], [0, .5, 0], 3, [.3, .2, .06], CYAN); });
  });

  // porthole reactor
  k.on('belly', 'chest'); const at = [0, CORE, -4.35];
  k.lathe('metal', GUN, [[1.3, 1.2], [2.0, 1.1], [2.15, .3], [2.1, .05], [1.85, -.22], [1.6, -.3], [1.42, -.2], [1.35, .2]], at, { rot: FRONT, sides: 36 });
  k.lathe('metal', GOLD, [[1.62, -.2], [1.72, -.42], [1.95, -.4], [2.14, -.12], [2.2, .12], [2.1, .2]], at, { rot: FRONT, sides: 36 });
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU; k.lathe('metal', STEEL, [[.13, .1], [.13, -.06], [.08, -.12], [0, -.12]],
      [Math.sin(a) * 1.9, CORE + Math.cos(a) * 1.9, at[2] - .33], { rot: FRONT, sides: 6 });
  }
  k.on('core'); k.lathe('glow', AMBER, [[1.4, .3], [1.25, 0], [.8, -.22], [0, -.32]], at, { rot: FRONT, sides: 28, lamp: 'reactor' });
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; k.box('metal', GUN, [Math.sin(a) * 1.0, CORE + Math.cos(a) * 1.0, at[2] - .14], [.1, .7, .16],
    { rot: [0, 0, -a], c: .02 }); }
  k.torus('metal', GOLD, [0, CORE, at[2] - .27], .62, .08, { rot: FRONT, sides: 20 });
  k.on('coreFx'); k.add('energy', AMBER, orbShape(1.9), [0, CORE, -4.8], { lamp: 'reactorFx' });
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) / 6 * TAU, n = 'petal' + i, x = Math.sin(a) * 1.55, y = CORE + Math.cos(a) * 1.55; k.bone(n, 'belly', x, y, at[2] - .3); k.on(n);
    k.within([x, y, at[2] - .3], [0, 0, -a], () => {
      k.plate('smooth', NAVY, [[-.78, .1], [.78, .1], [.36, -.74], [-.36, -.74]], .2, [0, 0, -.08], { c: .06, edge: GOLD, tone: 0 });
      k.bar('glow', '#ff5a1e', [0, -.3, -.2], [.5, .1, .04], { lamp: 'run' });
    });
  }

  // feet: three fat toes each, on short ankles
  k.both((S, s) => {
    k.bone('foot' + S, 'body', 1.85 * s, -5.35, -.2); k.on('foot' + S, 'body');
    k.lathe('metal', GUN, [[.7, .6], [.72, 0], [.62, -.5], [.8, -.8]], [1.85, -5.4, -.2], { sides: 16 });
    for (let i = 0; i < 2; i++) k.torus('metal', STEEL, [1.85, -5.35 - i * .3, -.2], .74, .1, { sides: 18 });
    k.lathe('smooth', PEEL, [[.7, .3], [1.0, .2], [1.12, -.1], [1.0, -.35], [.7, -.4]], [1.85, -5.85, -.2], { sides: 22 });
    k.ball('smooth', ORANGE, [1.9, -6.35, -.7], 1, { s: [1.42, .62, 1.65], sides: 24, rings: 12, tone: 0 });
    for (let i = -1; i < 2; i++) {
      const z = -2.0 + Math.abs(i) * .32, x = 1.9 + i * .92;
      k.within([x, -6.45, z], [0, -i * .2, 0], () => {
        k.ball('smooth', ORANGE, [0, 0, 0], 1, { s: [.62, .52, 1.25], sides: 18, rings: 12, tone: 0 });
        k.ball('smooth', SUN, [0, .02, -.62], .5, { s: [1.02, .84, 1.4], sides: 14, rings: 10, tone: 0 });
      });
    }
  });
}

function buildHead(k) {
  k.bone('head', 'body', 0, 2.6, 0, 'YXZ'); k.on('head', 'head');
  k.ball('smooth', NAVY, HEAD, 3.3, { s: [1.075, 1, 1], sides: 44, rings: 26, tone: 0 });
  // heart shaped white face with golden piping, sunny cheeks
  k.add('smooth', ICE, cushion(headAt, 0, .05, heart, .13, .05, 64), [0, 0, 0], { tone: 0 });
  k.pipe('metal', GOLD, outline(headAt, 0, .05, a => heart(a).map(x => x * 1.015), .05, 72), .075, { n: 90, sides: 5 });
  k.both(() => {
    k.add('smooth', PEEL, cushion(headAt, 1.12, -.28, a => [Math.sin(a) * .2 + Math.cos(a) * .06, Math.cos(a) * .42], .12, .16, 26), [0, 0, 0], { tone: 0 });
    // back of the head: raised plates with lights
    const nape = (u, v, h) => headAt(lerp(1.75, PI, u), lerp(-.55, .12, v), h);
    panels(k, nape, { w: 3.9, h: 2, max: 1.7, grid: .7, colors: [NAVY, DEEP], d: .1, mat: 'smooth', detail: .9 });
  });

  // aviator goggles on a leather strap
  k.lathe('cloth', LEATHER, [[3.0, 3.8], [3.36, 3.82], [3.36, 4.2], [3.28, 4.58], [3.0, 4.6]], [0, 0, 0],
    { sides: 40, start: -2.25, arc: 4.5, s: [1.075, 1, 1] });
  k.box('metal', GOLD, [0, 4.28, -3.36], [.5, .3, .34], { c: .1 });
  k.both((S, s) => {
    k.bone('eye' + S, 'head', EYE[0] * s, EYE[1], EYE[2]); k.bone('lidU' + S, 'head', EYE[0] * s, EYE[1], EYE[2], 'ZYX');
    k.bone('lidD' + S, 'head', EYE[0] * s, EYE[1], EYE[2], 'ZYX');
    k.within(EYE, [.04, -.2, 0], () => {
      k.lathe('cloth', LEATHER, [[1.1, .3], [1.5, .25], [1.6, -.05], [1.5, -.3], [1.2, -.35]], [0, 0, -.45], { rot: FRONT, sides: 30 });
      k.lathe('metal', GOLD, [[1.16, .1], [1.44, .08], [1.5, -.12], [1.42, -.34], [1.28, -.42], [1.16, -.34], [1.12, 0]], [0, 0, -.72],
        { rot: FRONT, sides: 34 });
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + .5; bolts(k, STEEL, [[Math.sin(a) * 1.36, Math.cos(a) * 1.36, -1.12]], .07); }
      // glowing eyeball
      k.add('glow', CYAN, ball(1.27, 28, 10, 0, .5), [0, 0, 0], { rot: FRONT, lamp: 'eyes' + S, tone: 0 });
      k.on('eye' + S); k.add('smooth', INK, ball(1.31, 24, 6, 0, .165), [0, 0, 0], { rot: FRONT, tone: 0 });
      k.within([0, 0, 0], [.36, .3, 0], () => k.add('glow', '#ffffff', ball(1.335, 14, 3, 0, .06), [0, 0, 0], { rot: FRONT, lamp: 'spark', tone: 0 }));
      k.within([0, 0, 0], [-.26, -.24, 0], () => k.add('glow', '#ffffff', ball(1.335, 10, 2, 0, .03), [0, 0, 0], { rot: FRONT, lamp: 'spark', tone: 0 }));
      // lids: half shells that turn around the eye
      k.on('lidU' + S); k.add('smooth', NAVY, ball(1.36, 28, 8, .5, 1), [0, 0, 0], { tone: 0 });
      k.on('lidD' + S); k.add('smooth', NAVY, ball(1.35, 28, 8, 0, .5), [0, 0, 0], { tone: 0 }); k.on('head');
    }, .87);
    // earmuff over the end of the strap
    k.armour('ear' + S, 'head', 3.6 * s, 4.15, .2, s > 0 ? .45 : .7, 'head');
    k.within([3.48, 4.15, .2], [0, 0, -PI / 2], () => {
      k.lathe('smooth', RED, [[0, .42], [.6, .4], [.9, .26], [1.0, .05], [.95, -.2]], [0, 0, 0], { sides: 24, tone: 0 });
      k.torus('metal', GOLD, [0, .1, 0], 1.0, .1, { sides: 22 });
      k.lathe('metal', GOLD, [[0, .54], [.3, .52], [.38, .38]], [0, 0, 0], { sides: 14 }); k.on('ear' + S);
    });
    // sweeping yellow brows, the crest of a rockhopper penguin
    k.bone('brow' + S, 'head', 1.25 * s, 5.36, -2.95); k.on('brow' + S, 'head');
    k.within([1.25, 5.36, -3.2], [.1, -.3, 0], () => {
      k.plate('smooth', SUN, blade([[-1.0, -.16, .16], [-.4, .02, .34], [.4, .12, .36], [1.05, .3, .26], [1.6, .62, .03]], 5), .55, [0, 0, 0],
        { c: .16, tone: 0 });
      k.plate('smooth', PEEL, blade([[.2, .0, .2], [.95, .02, .24], [1.5, .14, .16], [1.95, .3, .02]], 5), .42, [0, -.1, .14], { c: .13, tone: 0 });
    });
    k.on('head', 'head');
  });

  // big beak: a hooked upper half and a jaw, with a tongue and a cold glow inside
  const bill = (y, z, l, w, up, down, hook) => loft([0, .12, .3, .5, .68, .82, .92, .98, 1], 28, (t, a) => {
    const q = Math.sqrt(Math.max(0, 1 - t ** 2.3)), s = Math.sin(a); return [curve(Math.cos(a), .9) * w * q,
      y - hook * t * t + (s > 0 ? s * up : s * down) * q, z - t * l];
  });
  k.bone('beak', 'head', 0, 2.75, -2.85); k.bone('jaw', 'head', 0, 2.35, -2.65); k.on('head');
  k.ball('smooth', '#7a1230', [0, 2.45, -2.6], 1, { s: [1.25, .75, .75], sides: 20, rings: 10 });
  k.ball('glow', '#8ff0ff', [0, 2.5, -3.2], .5, { lamp: 'mouth', s: [1.3, .7, .5] });
  k.on('beak'); k.add('smooth', ORANGE, bill(2.72, -2.55, 3.25, 1.55, .98, .16, .45), [0, 0, 0], { tone: 0 });
  k.add('smooth', PEEL, bill(2.98, -2.57, 2.5, .62, .84, .1, .2), [0, 0, 0], { tone: 0 });
  k.both(() => { k.ball('smooth', '#8c3208', [.6, 3.42, -3.6], .14, { s: [.7, .7, 1.5], sides: 8, rings: 6 }); });
  k.on('jaw'); k.add('smooth', ORANGE, bill(2.42, -2.55, 2.6, 1.32, .1, .62, .0), [0, 0, 0], { tone: 0 });
  k.ball('smooth', '#ff5c80', [0, 2.52, -3.6], 1, { s: [.72, .2, 1.05], sides: 16, rings: 8, tone: 0 });

  // glass dome with the pilot
  k.bone('seat', 'head', 0, 6.05, .45); k.bone('lid', 'head', 0, 6.45, 2.4); k.on('head', 'body');
  k.within([0, -.54, .35], null, () => { // scaled around the top of his head
  k.lathe('metal', GOLD, [[1.5, -.35], [1.95, -.4], [2.12, -.1], [2.05, .16], [1.86, .26], [1.62, .22], [1.55, -.1]], [0, 6.0, .1], { sides: 36 });
  k.lathe('metal', DARK, [[1.6, .1], [1.4, -.3], [0, -.4]], [0, 6.0, .1], { sides: 20, flip: true });
  for (let i = 0; i < 14; i++) { const a = (i + .5) / 14 * TAU; k.bar('glow', i & 1 ? CYAN : '#ff8a3a', [Math.sin(a) * 2.09, 6.0, .1 + Math.cos(a) * 2.09],
    [.22, .16, .1], { rot: [0, a, 0], lamp: 'run', blink: true }); }
  k.box('smooth', RED, [0, 6.5, 1.15], [1.5, 1.3, .35], { c: .15 });
  k.box('glow', CYAN, [0, 6.12, -1.05], [1.1, .3, .08], { lamp: 'cockpit', rot: [-.5, 0, 0], power: .5 });
  k.on('lid'); k.add('glass', '#ffffff', ball(1.72, 30, 12, .5, 1), [0, 6.12, .1], { s: [1, 1.12, 1] });
  k.torus('metal', GOLD, [0, 6.2, .1], 1.74, .07, { sides: 22 }); k.ball('metal', GOLD, [0, 8.05, .1], .16, { sides: 10, rings: 6 }); }, 1.14);

  // stars that circle around his head when he is dizzy
  k.bone('stars', 'head', 0, 6.7, 0); k.on('stars');
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU, x = Math.sin(a) * 3.9, z = Math.cos(a) * 3.9, y = 6.7 + (i % 2) * .5; k.bone('star' + i, 'stars', x, y, z); k.on('star' + i);
    k.plate('glow', '#ffd23a', star(.85, .4), .3, [x, y, z], { c: .1, lamp: 'stars', tone: 0 });
  }
}

// Thick knitted scarf: a lumpy ring, a knot and two tails on chains of bones.
function buildScarf(k) {
  k.on('body', 'body');
  const ring = (y, R, r, n) => loft([...Array(17)].map((_, i) => i / 16 * TAU), 40, (b, a) => {
    const q = r * (1 + .1 * Math.sin(a * n)); return [Math.sin(a) * (R + Math.cos(b) * q), y + Math.sin(b) * q * .95 + Math.sin(a * 2 + 1) * .05,
      -Math.cos(a) * (R + Math.cos(b) * q) * .96];
  });
  const add = (y, R, r, n, c) => {
    const g = ring(y, R, r, n); for (let i = 0; i < g.e.length; i++) { // normals of a ring point away from its tube, not from its middle
      const x = g.p[i * 3], z = g.p[i * 3 + 2] / .96, l = Math.hypot(x, z) || 1, nx = x - x / l * R, ny = g.p[i * 3 + 1] - y, nz = z - z / l * R,
        m = Math.hypot(nx, ny, nz) || 1;
      g.n[i * 3] = nx / m; g.n[i * 3 + 1] = ny / m; g.n[i * 3 + 2] = nz / m;
    }
    k.add('cloth', c, g, [0, 0, 0], { tone: 0 });
  };
  add(1.0, 3.22, .5, 9, WOOL); add(1.62, 2.98, .5, 7, '#c4203a');
  const kx = -2.25, ky = 1.0, kz = -2.75;
  k.add('cloth', '#c4203a', loft([0, .15, .4, .6, .85, 1], 16, (t, a) => { const q = Math.sin(t * PI) ** .6;
    return [kx + (t - .5) * 1.5, ky + Math.sin(a) * .72 * q, kz + Math.cos(a) * .6 * q]; }), [0, 0, 0], { tone: 0 });
  // Tails lie along -x in the rest pose.
  for (const [n, l, w, y0, z0] of [['a', 5, .78, ky + .1, kz - .15], ['b', 4.0, .66, ky - .3, kz - .3]]) {
    const step = l / 5, x0 = kx - .3; for (let i = 0; i < 5; i++) k.bone(n + i, i ? n + (i - 1) : 'body', x0 - i * step, y0, z0);
    const skin = x => { const t = clamp((x0 - x) / step - .5, 0, 3.999), i = Math.floor(t); return [n + i, n + (i + 1), smooth(0, 1, t - i)]; };
    const strip = (a0, a1, g, c) => k.add('cloth', c, loft([a0, a0, ...[...Array(9)].map((_, i) => lerp(a0, a1, (i + .5) / 9)), a1,
      a1].map((x, i, r) => [x, i === 0 || i === r.length - 1 ? .001 : 1]), 14,
      ([x, q], a) => [x0 - x * l, y0 + curve(Math.sin(a), .6) * w * (.62 + x * .4) * q * g, z0 + curve(Math.cos(a), .7) * .13 * q * g]), [0, 0, 0],
        { skin, tone: 0 });
    strip(0, 1, 1, WOOL); for (const e of [.7, .84]) strip(e, e + .07, 1.12, '#ffd9a0');
    for (let i = 0; i < 6; i++) k.box('cloth', '#ffd9a0', [x0 - l - .18, y0 + (i - 2.5) / 2.5 * w * .86, z0], [.5, w * .2, .16], { skin, c: .05 });
  }
}

function buildFlippers(k) {
  const [X, Y, Z] = ARM;
  k.both((S, s) => {
    const part = s > 0 ? 'cannon' : 'flipper'; k.bone('arm' + S, 'body', X * s, Y, Z, 'XZY'); k.bone('fore' + S, 'arm' + S, X * s, Y - 2.4, Z);
    k.on('body', 'body');
    k.ball('metal', GUN, [X - .35, Y, Z], 1.15, { sides: 20, rings: 12 }); k.on('arm' + S, part);
    k.ball('metal', STEEL, [X, Y, Z], .98, { sides: 18, rings: 12 });
    // three overlapping glossy plates with golden hems
    const plate = (y0, y1, w0, w1, t0, t1, c, mid) => {
      k.add('smooth', c, paddle(X, Y + y0, Y + y1, w0, w1, t0, t1, { z: Z, mid }), [0, 0, 0], { tone: 0 });
      k.add('metal', GOLD, paddle(X, Y + y1 + .2, Y + y1 - .02, w1 * 1.03, w1 * 1.03, t1 * 1.08, t1 * 1.08, { z: Z, r: .06 }));
    };
    plate(.35, -1.35, 1.0, 1.55, .72, .78, NAVY, .1); plate(-1.05, -2.5, 1.4, 1.66, .6, .68, DEEP, .06);
    lights(k, [X + .8, Y - .95, Z - .8], [0, 0, .42], 5, [.08, .16, .2], '#ffe2a0', 'windows');
    k.on('fore' + S); plate(-2.2, -3.7, 1.42, 1.5, .55, .6, NAVY, .1);
    k.bar('glow', CYAN, [X + .62, Y - 2.95, Z], [.08, .7, .16], { lamp: 'run' });
    k.bar('glow', CYAN, [X - .62, Y - 2.95, Z], [.08, .7, .16], { lamp: 'run' });
    // orange tip in two halves, which open like a flower for the cannon
    for (const [n, e] of [['A', -1], ['B', 1]]) {
      const id = 'tip' + n + S; k.bone(id, 'fore' + S, X * s, Y - 3.6, Z + e * .55); k.on(id);
      k.add('smooth', ORANGE, loft([[0, .02], [0, .75], [.05, .95], [.12, 1], [.3, .97], [.5, .84], [.7, .64], [.86, .42], [.96, .2], [1, .01]], 20,
        ([t, q], a) => {
        const c = Math.sin(a), w = c * e > 0 ? 1.42 : .02; return [X + curve(Math.cos(a), .8) * .58 * Math.sqrt(q), Y - 3.5 - t * 2.15,
          Z + e * .03 + curve(c, .8) * w * q];
      }), [0, 0, 0], { tone: 0 });
      k.box('smooth', SUN, [X, Y - 3.95, Z + e * .7], [1.24, .2, 1.1], { c: .08, tone: 0 });
    }
    k.armour('cap' + S + '0', 'arm' + S, X * s, Y, Z, s > 0 ? .3 : .6, part);
    k.lathe('smooth', NAVY, [[1.32, -.25], [1.34, .05], [1.12, .62], [.6, .98], [0, 1.08]], [X + .12, Y, Z], { sides: 26, rot: [0, 0, -.6], tone: 0 });
    k.within([X + .12, Y, Z], [0, 0, -.6], () => { k.torus('metal', GOLD, [0, -.12, 0], 1.33, .1, { sides: 22 });
      k.lathe('metal', GOLD, [[.42, .95], [.4, 1.12], [.2, 1.22], [0, 1.24]], [0, 0, 0], { sides: 14 }); });
  });

  // snow cannon, folded away inside the right flipper
  k.bone('barrel', 'foreR', X, Y - 3.4, Z); k.bone('drum', 'barrel', X, Y - 4.1, Z); k.bone('charge', 'barrel', X, Y - 6.3, Z); k.on('barrel', 'cannon');
  const y = Y - 3.4;
  k.lathe('smooth', ICE, [[.5, .5], [.62, .3], [.66, -.6], [.6, -.75], [.6, -1.75], [.72, -1.95], [1.02, -2.5], [1.08, -2.72], [.98, -2.84], [.82, -2.8],
    [.62, -2.1], [.5, -1.7]], [X, y, Z],
    { sides: 28, tone: 0 });
  k.lathe('glow', '#7fe6ff', [[.66, 0], [0, .15]], [X, y - 2.25, Z], { lamp: 'muzzle', sides: 18, flip: true });
  for (const [q, r, c] of [[-.35, .7, GOLD], [-1.0, .66, RED], [-1.35, .66, RED], [-1.7, .68, GOLD], [-2.72, 1.04, GOLD]]) k.torus('metal', c, [X, y + q, Z],
    r, .1, { sides: 22 });
  for (let i = 0; i < 3; i++) k.torus('glow', '#58d8ff', [X, y - .82 - i * .35, Z], .6, .09, { lamp: 'coil' + i, sides: 18 });
  // ring of snowballs that turns while he shoots
  k.on('drum'); for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU; k.ball('smooth', ICE, [X + Math.sin(a) * 1.0, y - .7, Z + Math.cos(a) * 1.0], .4, { sides: 12, rings: 8 });
  }
  k.torus('metal', GOLD, [X, y - .98, Z], 1.0, .09, { sides: 22 }); k.torus('metal', GOLD, [X, y - .42, Z], 1.0, .09, { sides: 22 });
  k.on('charge'); k.add('energy', '#46cfff', orbShape(1.1), [X, Y - 6.3, Z], { lamp: 'charge' });
  k.add('energy', '#d8f6ff', orbShape(.65), [X, Y - 6.3, Z], { lamp: 'charge' });
}

// Shoulder tubes with robot fish in them.
function buildTubes(k) {
  const [X, Y, Z] = TUBE;
  k.both((S, s) => {
    k.bone('tube' + S, 'body', (X - .9) * s, Y - .9, Z + .3); k.bone('cap' + S, 'tube' + S, X * s, Y + 1.32, Z - 1.75);
    k.bone('fish' + S, 'tube' + S, X * s, Y, Z);
    k.on('body', 'body'); k.pipe('metal', GUN, [[2.6, .9, .9], [3.3, 1.5, .8], [3.9, 2.1, .7]], .5, { sides: 10, n: 6 });
    k.on('tube' + S, 'missiles' + S);
    k.within([X, Y, Z], [.1, -.12, 0], () => {
      k.lathe('smooth', ICE, [[0, 2.3], [.7, 2.2], [1.05, 1.9], [1.16, 1.5], [1.16, -1.3], [1.0, -1.35]], [0, 0, 0], { rot: FRONT, sides: 30, tone: 0 });
      k.lathe('metal', GOLD, [[1.0, -1.2], [1.3, -1.25], [1.36, -1.5], [1.3, -1.78], [1.12, -1.84], [1.0, -1.74]], [0, 0, 0], { rot: FRONT, sides: 32 });
      k.lathe('metal', SEAM, [[1.02, -1.75], [.98, .4], [0, .5]], [0, 0, 0], { rot: FRONT, sides: 22, flip: true });
      for (const z of [-.75, .55]) k.lathe('smooth', RED, [[1.1, -.22], [1.22, -.18], [1.22, .18], [1.1, .22]], [0, 0, z],
        { rot: FRONT, sides: 30, tone: 0 });
      k.torus('metal', GOLD, [0, 0, 1.45], 1.17, .09, { rot: FRONT, sides: 22 });
      for (let i = 0; i < 3; i++) k.within([0, 0, 0], [0, 0, i * TAU / 3], () => k.box('smooth', ORANGE, [0, 1.3, 1.5], [.22, .8, 1.2],
        { c: .1, rot: [-.35, 0, 0], tone: 0 }));
      lights(k, [1.2, .1, -.35], [0, 0, .18], 4, [.08, .16, .1], CYAN); k.box('metal', GUN, [-.75, -.85, .3], [.9, .7, 1.5], { c: .15 });
      // fish
      k.on('fish' + S);
      k.ball('smooth', TEAL, [0, 0, -.5], .86, { s: [1, 1, 1.35], sides: 26, rings: 16, tone: 0 });
      k.ball('smooth', '#ffe27a', [0, -.2, -.52], .84, { s: [.86, .84, 1.32], sides: 20, rings: 12, tone: 0 });
      for (const x of [-1, 1]) {
        k.ball('glow', '#fff3b0', [x * .5, .38, -1.18], .36, { lamp: 'fish', sides: 16, rings: 10, tone: 0 });
        k.ball('smooth', INK, [x * .53, .4, -1.42], .2, { sides: 12, rings: 8, tone: 0 });
        k.plate('smooth', PEEL, blade([[0, 0, .2], [.35, .1, .3], [.7, .25, .05]]), .14, [x * .7, -.2, -.6], { s: [x, 1, 1], c: .04, rot: [0, x * .5, 0] });
      }
      k.torus('smooth', ORANGE, [0, -.16, -1.58], .3, .13, { rot: FRONT, sides: 18, tube: 7, tone: 0 });
      k.ball('smooth', '#5a1026', [0, -.16, -1.5], .27, { s: [1, 1, .4], sides: 12, rings: 6 });
      k.box('smooth', PEEL, [0, .85, -.7], [.16, .6, .8], { c: .07, rot: [-.4, 0, 0] });
      // round cap with a fish sign, hinged on top
      k.on('cap' + S); k.lathe('smooth', NAVY, [[0, -.2], [.8, -.16], [1.18, -.02], [1.2, .1], [0, .12]], [0, 0, -1.92], { rot: FRONT, sides: 30, tone: 0 });
      k.torus('metal', GOLD, [0, 0, -1.94], 1.17, .09, { rot: FRONT, sides: 22 }); k.box('metal', GOLD, [0, 1.26, -1.8], [.7, .26, .34], { c: .08 });
      k.ball('smooth', PEEL, [-.12, 0, -2.08], 1, { s: [.52, .32, .1], sides: 16, rings: 8, tone: 0 });
      k.plate('smooth', PEEL, [[.28, 0], [.68, .34], [.68, -.34]], .12, [0, 0, -2.08], { c: .04, tone: 0 });
      k.ball('glow', '#ff5a1e', [-.36, .08, -2.18], .08, { lamp: 'hatch', sides: 8, rings: 5 });
    });
  });
}

// Brass rocket pack with two bells and two flames.
function buildPack(k) {
  k.bone('pack', 'body', 0, -.5, 3.9); k.on('pack', 'body'); k.box('smooth', DEEP, [0, -.9, 4.5], [2.6, 3.6, 1.7], { c: .3 });
  greebles(k, [0, -1.6, 5.36], 2.0, 1.6, 12, { rot: [0, PI, 0] }); k.lathe('metal', GOLD, [[0, .1], [.75, .1], [.8, -.1], [.62, -.14]], [0, .25, 5.4],
    { rot: [PI / 2, 0, 0], sides: 22 });
  k.ball('glow', CYAN, [0, .25, 5.42], .55, { s: [1, 1, .35], lamp: 'run' });
  k.both((S, s) => {
    k.lathe('metal', BRASS, [[.5, -3.1], [1.2, -2.8], [1.38, -2.3], [1.38, .7]], [2.0, 0, 4.7], { sides: 28 });
    k.lathe('smooth', RED, [[1.42, .55], [1.44, .85], [1.3, 1.5], [.9, 2.1], [.35, 2.5], [0, 2.6]], [2.0, 0, 4.7], { sides: 28, tone: 0 });
    for (const y of [-2.2, -.9, .55]) k.torus('metal', y > 0 ? GOLD : STEEL, [2.0, y, 4.7], 1.4, .11, { sides: 22 });
    bolts(k, STEEL, [-1.8, -1.3, -.4, .1].map(y => [2.0, y, 6.1]), .1, [PI / 2, 0, 0]);
    k.pipe('metal', RED, [[1.0, .6, 5.2], [.5, 1.5, 5.4], [0, 1.2, 5.3]], .16, { ribs: 9 });
    k.pipe('metal', GUN, [[1.4, -2.7, 5.4], [.6, -3.2, 5.3], [0, -2.7, 5.1]], .2, { ribs: 9 });
    k.armour('fin' + S, 'pack', 3.4 * s, -1.4, 4.8, s > 0 ? .25 : .5);
    k.plate('smooth', RED, [[0, .8], [1.0, .1], [1.9, -1.4], [1.9, -2.5], [1.1, -2.2], [0, -1.6]], .3, [3.3, -1.0, 4.7],
      { c: .1, edge: GOLD, rot: [0, -.35, 0], tone: 0 });
    k.on('pack'); const at = [2.25, -3.25, 4.6], rot = [-.12, 0, .3]; thruster(k, at, 1.3, { rot, glow: '#ffb03a' });
    k.bone('fire' + S, 'pack', 2.45 * s, -4.3, 4.75); k.on('fire' + S);
    k.within([2.45, -4.25, 4.75], rot, () => { k.add('energy', '#ff7a14', flameShape(1.3, 8), [0, 0, 0], { lamp: 'flame' });
      k.add('energy', '#ffe08a', flameShape(.72, 5), [0, 0, 0], { lamp: 'flame' }); });
  });
}

function buildPenguin() {
  const k = new Kit(23); buildBody(k); buildHead(k); buildScarf(k); buildFlippers(k); buildTubes(k); buildPack(k);
  parachute(k, 'chute', '#ffc21f', '#e2293c'); return k;
}

// ───────────────────────────── poses ─────────────────────────────
// name: [speed, damping, start]
const SPRINGS = {
  x: [.5, .7], y: [.6, .6], z: [.8, .6], pitch: [.9, .5], slide: [3.4, .74], yaw: [.8, .6], roll: [.9, .45], headX: [2, .5], headY: [1.4, .5],
    headZ: [1.2, .35], jaw: [4, .4],
  brow: [3, .5], lidR: [6, .8], lidL: [6, .8], smile: [4, .7], eyeX: [4, .7], eyeY: [4, .7], aRx: [1.5, .45], aRz: [1.5, .4, .5], aRt: [1.5, .5, .8],
    eR: [1.7, .35], tR: [2, .3], aLx: [1.5, .45],
  aLz: [1.5, .4, .5], aLt: [1.5, .5, .8], eL: [1.7, .35], tL: [2, .3], aim: [1.8, .9], gun: [2.4, .5], petals: [2, .45], hatch: [2.2, .4], fish: [2.6, .4],
    fR: [2, .35, -.35], fL: [2, .35, -.35],
  stepR: [3, .5], stepL: [3, .5], puff: [2, .4], tail: [2, .3], blow: [.9, .5], lift: [.8, .4], swell: [3, .5],
};
const REST = {
  x: 0, y: 0, z: 0, pitch: 0, slide: 0, yaw: 0, roll: 0, headX: 0, headY: 0, headZ: 0, jaw: .08, brow: .35, lidR: .12, lidL: .12, smile: .1, eyeX: 0, eyeY: 0,
    aRx: .1, aRz: .62, aRt: 1.0, eR: .22,
  tR: .25, aLx: .1, aLz: .62, aLt: 1.0, eL: .22, tL: .25, aim: 0, gun: 0, petals: .3, hatch: .6, fish: .55, fR: -.32, fL: -.32, stepR: 0, stepL: 0, puff: 0,
    tail: 0, blow: 0, lift: 0, swell: 0,
};
const LOOK = {
  run: 1, eyes: .62, mouth: .4, reactor: .7, core: .25, coil: 0, charge: 0, muzzle: .3, spin: 0, hatch: .5, thrust: .9, hiss: 0, breath: 0, puff: 0, spray: 0,
    stars: 0, dead: 0, eject: 0, shake: 0,
  mood: .3, laugh: 0, flail: 0, flap: 0, dizzy: 0,
};
const both = (p, x, z, t, e, tip = e) => { p.aRx = p.aLx = x; p.aRz = p.aLz = z; p.aRt = p.aLt = t; p.eR = p.eL = e; p.tR = p.tL = tip; };

// Poses shared by a warning and the attack that follows it. u: 0..1 how far into the pose.
const posture = {
  // Right flipper points at the target, one eye shut to take aim, the other flipper held out for balance.
  cannon(p, f, u) {
    p.aim = p.gun = u; p.aRx = lerp(p.aRx, 1.2, u); p.aRz = lerp(p.aRz, .2, u); p.eR = lerp(p.eR, 0, u); p.tR = 0; p.aLx = lerp(p.aLx, -.35, u);
    p.aLz = lerp(p.aLz, 1.15, u); p.yaw += .22 * u;
    p.roll = -.07 * u; p.headZ = .14 * u; p.lidL = lerp(p.lidL, .82, u); p.brow = 1; p.lidR = .3; p.fR = -.1; p.fL = -.7; f.mood = 1;
  },
  // Bows down so that the tubes point at the players; the fish come out.
  tubes(p, f, u, t) {
    p.hatch = lerp(p.hatch, 1, u); p.fish = lerp(p.fish, 1, u); p.pitch = -.2 * u; p.headX += .12 * u; p.brow = .8; p.smile = .5; p.jaw = .35 * u;
    f.laugh = .5; f.mood = .7;
    p.aRx = p.aLx = lerp(.1, -.55, u); p.aRz = p.aLz = lerp(.62, .95, u); p.eR = p.eL = .5; p.fR = p.fL = -.7; f.hatch = Math.sin(t * 20) > 0 ? 1.8 : .3;
  },
  // Leans back, winds up with both flippers, feet up in the air.
  windup(p, f, u, t) {
    p.slide = -.36 * u; p.headX = lerp(p.headX, -.42, u); p.brow = 1.1; p.lidR = p.lidL = .46; p.jaw = .1;
    both(p, lerp(.1, -1.0 + Math.sin(t * 13) * .35, u), lerp(.62, 1.35, u), .5, .35, .5);
    p.fR = lerp(-.3, .55 + Math.sin(t * 17) * .3, u); p.fL = lerp(-.3, .55 - Math.sin(t * 17) * .3, u); p.z = 1.4 * u; f.mood = 1; f.thrust = .9 + u * .6;
    f.flap = u;
  },
  // Belly out, flippers wide, iris open.
  belly(p, f, u) {
    p.petals = lerp(p.petals, 1, u); p.lift = u; p.pitch = .17 * u; p.puff = u; both(p, lerp(.1, -.25, u), lerp(.62, 1.42, u), 1.25, .2, .35);
    p.headX = -.12 * u; p.jaw = .15 + .3 * u; p.brow = 1; p.fR = p.fL = -.15;
    f.mood = 1;
  },
};
// What he does while action is 'aim'. s.next names the attack.
const warn = {
  fire(p, f, k) {
    const c = seg(k, .2, 1); posture.cannon(p, f, step(k, 0, .22)); f.coil = seg(k, .1, .9); f.charge = c; f.muzzle = .4 + c; f.spin = 2 + c * 10;
    f.shake = c * c * .1; p.jaw = .05;
  },
  missiles(p, f, k, t) { const u = step(k, 0, .3); posture.tubes(p, f, u, t); p.y -= 1.1 * u; p.pitch = -.3 * u; p.headX += .12 * u; p.aRx = p.aLx = -.2;
    p.aRz = p.aLz = lerp(.62, 1.3, u); p.eR = p.eL = -1.1 * u;
    p.stepR = p.stepL = .5 * u; p.swell = u * (.16 + Math.sin(t * 16) * .09); p.hatch = .55 + Math.sin(t * 16) * .3 * u;
    p.fish = .6 + Math.sin(t * 16 - .6) * .35 * u; f.hiss = k; f.shake = k * .07; },
  punch(p, f, k, t) { posture.windup(p, f, step(k, 0, .35) * .85, t); f.shake = k * .09; },
  laser(p, f, k, t) { posture.belly(p, f, step(k, 0, .35) * .6); f.reactor = .8 + k * .6 + Math.sin(t * 24) * .15; f.core = .3 + k * .45; f.shake = k * .06;
    },
};
const acts = {
  idle(p, f, k, t) {
    // looks around, chatters, flaps for joy now and then
    const joy = smooth(.75, .95, Math.sin(t * .55 + .4)); p.jaw += Math.max(0, Math.sin(t * 11)) * .22 * smooth(.5, .8, Math.sin(t * .8 + 2)) + joy * .35;
    p.smile += joy * .6; f.flap = joy * .8; f.laugh = joy * .6;
    p.fish = .6 + .4 * smooth(.2, .7, Math.sin(t * .9)); p.hatch = .6 + .2 * smooth(.2, .7, Math.sin(t * .9));
  },
  // Rises fast asleep, wakes up, shakes himself, then calls with wide flippers.
  intro(p, f, k, t) {
    const nap = 1 - step(k, .4, .54), roar = hump(k, .6, .68, .92, 1), shake = hump(k, .46, .5, .56, .62);
    p.y -= (1 - ease.outCubic(seg(k, 0, .45))) * 17; p.pitch = -.22 * nap + .14 * roar; p.headX = lerp(p.headX, -.5, nap) + .06 * roar;
    p.headZ += .25 * nap + Math.sin(t * 30) * .22 * shake;
    p.roll += Math.sin(t * 30 + 1) * .06 * shake; p.jaw = .05 + roar * (1.2 + Math.sin(t * 24) * .12) + .1 * nap * (1 + Math.sin(t * 3));
    p.brow = lerp(.6 * roar, -.3, nap);
    both(p, lerp(.1, .5, nap) - .3 * roar, lerp(.62, .22, nap) + roar * .85, lerp(1, .3, nap), lerp(.22, -.35, nap) + .15 * roar);
    p.lidR = p.lidL = lerp(.02, 1, step(nap, .1, .5)); if (k > .36 && k < .42) p.lidR = .4;
    p.hatch = roar; p.fish = roar * (.8 + Math.sin(t * 20) * .2); p.petals = .3 + .5 * roar; p.puff = p.lift = roar;
    p.fR = -.3 - .3 * nap + Math.sin(t * 14) * .3 * roar; p.fL = -.3 - .3 * nap - Math.sin(t * 14) * .3 * roar; p.z = -roar * 1.2;
    const wake = seg(k, .28, .5); f.run = smooth(.2, .8, wake); f.eyes = .25 + wake * .4 + roar * .35; f.reactor = .1 + wake * .6 + roar * .6;
    f.core = roar * .6; f.thrust = .6 + .4 * wake; f.mouth = .3 + roar;
    f.breath = roar; f.hiss = hump(k, .46, .5, .7, .9); f.laugh = roar; f.mood = .7; f.shake = roar * .28; f.flap = roar * .6;
  },
  aim(p, f, k, t, s) { (warn[s.next] ?? warn.fire)(p, f, k, t); },
  fire(p, f, k, t, s, m) {
    const up = 1 - step(k, .96, 1), again = smooth(.1, .45, m.since), q = m.kick; posture.cannon(p, f, up); p.yaw -= .3 * q; p.z = q * 1.5; p.pitch = .16 * q;
    p.roll += .08 * q; p.jaw = .2 + q * .4; p.lidL = .7;
    p.fR = -.1 + q * .5; p.fL = -.7 + q * .4; f.coil = Math.max(q, again) * up; f.charge = again * .55 * up; f.muzzle = .6 + 2 * q; f.puff = q; f.spin = 9;
    f.laugh = .5; f.shake = q > .9 ? .5 : 0;
  },
  missiles(p, f, k, t, s, m) {
    posture.tubes(p, f, 1 - step(k, .96, 1), t); p.pitch += .1 * m.kick; p.z = .8 * m.kick; p.roll += (m.count & 1 ? -.1 : .1) * m.kick;
    f.hiss = hump(k, .03, .1, .7, .9) * .7; f.shake = m.kick > .85 ? .25 : 0;
    p.headY += Math.sin(t * 4) * .15;
  },
  // Leans back, throws himself on his belly, slides head first, comes back and stands up.
  punch(p, f, k, t, s, m) {
    const wind = hump(k, m.warned ? -.4 : 0, .3, .385, .43), flat = hump(k, .385, .46, .71, .86), glee = hump(k, .42, .49, .74, .84),
      proud = hump(k, .84, .9, .96, 1); posture.windup(p, f, wind, t);
    p.slide = flat - .36 * wind; p.headX += flat * .95; p.jaw = Math.max(p.jaw, glee * (.8 + Math.sin(t * 21) * .12), proud * .6);
    p.smile = Math.max(glee, proud) * .5; p.brow = lerp(p.brow, .6, flat);
    if (glee > .01) { both(p, lerp(p.aRx, -.35, glee), lerp(p.aRz, .98 + Math.sin(t * 26) * .06, glee), lerp(p.aRt, 1.3, glee), .1, .1);
      p.fR = -1.35 + Math.sin(t * 24) * .12; p.fL = -1.35 - Math.sin(t * 24) * .12; }
    p.lidR = p.lidL = lerp(p.lidR, .05, glee); p.blow = glee; f.thrust = Math.max(f.thrust, .9 + glee * .9); f.spray = glee;
    f.shake = wind * .1 + hump(k, .42, .46, .6, .7) * .35; f.laugh = glee; f.flap = proud;
    f.eyes = .62 + flat * .2; p.z = lerp(p.z, 0, flat);
  },
  laser(p, f, k, t, s, m) {
    const on = hump(k, .33, .37, .93, .97), gather = seg(k, 0, .34); posture.belly(p, f, step(k, m.warned ? -.1 : 0, .16)); p.pitch -= .1 * on;
    p.z = on * 1.2; p.jaw = .35 + on * .5; p.puff = gather * 1.6 - on * .7;
    p.lidR = p.lidL = .12 + on * .2; f.reactor = .8 + gather * .4 + on * .2; f.core = .35 + gather * .4 + on * .3 + Math.sin(t * 40) * .08 * on;
    f.laugh = on * .8; f.hiss = on * .4; f.shake = .08 * gather + .3 * on;
    p.aRz += Math.sin(t * 26) * .05 * on; p.aLz += Math.cos(t * 24) * .05 * on; f.breath = on * .4;
  },
  stagger(p, f, k, t) {
    const w = hump(k, 0, .1, .8, 1); p.z = 2.6 * w; p.pitch = .06 * w; p.roll = Math.sin(t * 1.9) * .2 * w; p.headX = -.05 * w;
    p.headY = Math.cos(t * 3.4) * .35 * w; p.headZ = Math.sin(t * 3.4) * .32 * w; p.jaw = .7 * w;
    p.brow = lerp(p.brow, -1.1, w); p.petals = Math.max(.3, w); both(p, .15 + Math.sin(t * 2.6) * .2, .4 + Math.sin(t * 2.1) * .12, 1, -.15, -.2);
    p.aLz = .5 - Math.sin(t * 2.4) * .14; p.fR = -.6 + Math.sin(t * 3) * .3;
    p.fL = -.6 - Math.sin(t * 3) * .3; p.hatch = .8; p.fish = .5; p.lidR = .05; p.lidL = .05 + .25 * w; f.dizzy = w; f.stars = w;
    f.reactor = 1.15 + Math.sin(t * 9) * .35; f.core = .55; f.eyes = .55;
    f.run = Math.sin(t * 31) > -.2 ? .8 : .2; f.thrust = .55 + .25 * Math.sin(t * 17); f.mood = -1; f.flail = w * .8; f.hiss = w * .6;
    f.shake = k < .12 ? .8 : 0;
  },
  defeat(p, f, k, t) {
    const fit = 1 - step(k, .4, .56), fall = step(k, .52, 1); p.y = -k * 1.2 - fall * fall * 6; p.pitch = .2 * fit * Math.sin(t * 8) - .35 * fall;
    p.roll = Math.sin(t * 7) * .12 * fit + .3 * fall; p.headX = .3 * fit - .4 * fall;
    p.headZ = Math.sin(t * 11) * .25 * fit + .3 * fall; p.jaw = lerp(.8, .3, fall); p.brow = -1; p.petals = 1; p.hatch = .9; p.fish = fit;
    both(p, .2, lerp(.8 + Math.sin(t * 15) * .5 * fit, .18, fall), 1, -.1, -.1); p.aLz += Math.cos(t * 13) * .4 * fit;
    p.lidR = p.lidL = lerp(.1, .72, step(k, .5, .7)); p.fR = p.fL = -.8; f.dizzy = 1; f.stars = fit * .9; f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1);
    f.reactor = 1.4 * fit * (.6 + .4 * Math.sin(t * 30)) + .05;
    f.core = fit * .8; f.eyes = .06 + fit * (Math.sin(t * 40) > 0 ? .7 : .1); f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1);
    f.thrust = fit * (.5 + .5 * Math.sin(t * 19)); f.mood = -1; f.flail = 1; f.hiss = 1; f.mouth = fit; f.shake = .45 * fit;
  },
};

export function createPenguin() {
  const kit = buildPenguin(), rig = new Rig(kit, { tex: 'panel', scale: .3, bump: 1.6 }), { group, root, b, rest } = rig,
    pilot = buildPilot({ skin: '#8fe03c', belly: '#d8f79a', suit: '#ff6a1e' });
  const escape = new Escape(rig, pilot, [0, .12, 0], 1.2), S = new Springs(SPRINGS), { g: p, v } = S, f = {}, m = new Beats(), [X, Y, Z] = ARM;
  // Steam and snow: beak, pack, neck, muzzle, belly. Smoke: one for every hit part.
  const breath = rig.emitter('jaw', [0, .1, -2.2], [0, -.1, -1], 1.1, 6), vents = [1,
    -1].map(s => rig.emitter('body', [4.4 * s, .3, 1.5], [s, .3, 0], 1.1, 5)), muzzle = rig.emitter('barrel', [0, -2.9, 0], [0, -1, 0], 1.3, 7),
    spray = [1, -1].map(s => rig.emitter('body', [2.2 * s, 1.5, -4.2], [s * .8, -.6, -.5], 1.7, 8));
  const smoke = { chest: ['belly', [.4, 1.2, -3.6], [0, .6, -1]], head: ['head', [1, 3.0, -1.2], [.2, 1, 0]], cannon: ['foreR', [0, -.6, 0], [.3, 1, 0]],
    flipper: ['foreL', [0, -.6, 0], [-.3, 1, 0]],
    missilesL: ['tubeL', [-.9, 1.6, -.5], [0, 1, 0]], missilesR: ['tubeR', [.9, 1.6, -.5], [0, 1, 0]] };
  for (const n in smoke) smoke[n] = rig.emitter(...smoke[n], 1.6, 3, 1); rig.finish();

  const at = (bone, x, y, z) => rig.anchor(bone, x, y, z), part = (name, object, radius, weak = false) => ({ name, object, radius, weak });
  const anchors = { mouth: at('jaw', 0, 2.6, -4.9), cannon: at('barrel', X, Y - 6.3, Z), chest: at('core', 0, CORE, -5),
    missilesL: at('tubeL', -TUBE[0], TUBE[1], TUBE[2] - 2.3), missilesR: at('tubeR', TUBE[0], TUBE[1], TUBE[2] - 2.3),
    cockpit: at('head', 0, 7.1, .45), fist: at('head', 0, 5.8, -1.8) };
  const parts = [part('chest', at('core', 0, CORE, -4.4), 2.1, true), part('head', at('head', 0, 4.1, -1), 3), part('cannon', at('foreR', X, Y - 2.6, Z), 2),
    part('flipper', at('foreL', -X, Y - 2.6, Z), 2),
    part('missilesL', at('tubeL', -TUBE[0], TUBE[1], TUBE[2] - .3), 1.8), part('missilesR', at('tubeR', TUBE[0], TUBE[1], TUBE[2] - .3), 1.8)];
  const aimAt = new V(0, 0, -60), tgt = new V(), axis = new V(), idle = { action: 'idle', k: 0 }, reload = { R: 9, L: 9 };
  let drum = 0, spin = 0, blink = 0, shots = 0;

  function pose(t) {
    const flap = Math.sin(t * 15) * f.flap;
    root.position.set(v.x + m.jx, v.y + m.jy, v.z); b.body.rotation.set(v.pitch - v.slide * 1.4, v.yaw, v.roll + m.jx * .06);
    b.body.position.y = rest.body.y + v.slide * .8;
    b.belly.scale.setScalar(1 + v.puff * .035 + Math.sin(t * 2.1) * .008); b.head.rotation.set(v.headX, v.headY, v.headZ + m.jy * .08);
    b.beak.rotation.x = v.jaw * .2; b.jaw.rotation.x = -Math.max(0, v.jaw) * .62;
    for (const [n, e] of SIDES) {
      const right = e > 0, lid = clamp(Math.max(right ? v.lidR : v.lidL, blink)), dz = right ? 0 : 2.4;
      b['eye' + n].rotation.set(v.eyeX + Math.sin(t * 6 + dz) * .32 * f.dizzy, v.eyeY + Math.cos(t * 6 + dz) * .32 * f.dizzy, 0);
      b['lidU' + n].rotation.set(lerp(1.25, -.5, lid), 0, e * clamp(v.brow, -1, 1) * .34 * (1 - lid * .6));
      b['lidD' + n].rotation.set(-lerp(1.3, .35, Math.max(clamp(v.smile), lid)), 0, 0);
      b['brow' + n].rotation.z = e * (v.brow * .27 - .08); b['brow' + n].position.y = rest.browR.y - v.brow * .16 - lid * .12 + Math.max(0, v.jaw - .5) * .15;
      b['arm' + n].rotation.set(right ? v.aRx : v.aLx, (right ? v.aRt : v.aLt) * e, e * ((right ? v.aRz : v.aLz) + flap * .3));
      b['fore' + n].rotation.set(0, 0, 0);
      b['fore' + n].rotation.z = e * ((right ? v.eR : v.eL) + Math.sin(t * 15 - .9) * f.flap * .22) * .7; b['fore' + n].rotation.x = 0;
      const curl = e * ((right ? v.tR : v.tL) + Math.sin(t * 15 - 1.7) * f.flap * .25), open = right ? v.gun : 0;
      b['tipA' + n].rotation.set(open * 1.5, 0, curl * .7); b['tipB' + n].rotation.set(open * -1.5, 0, curl * .7);
      b['foot' + n].rotation.set(right ? v.fR : v.fL, e * -.18, 0); b['foot' + n].position.y = rest.footR.y + (right ? v.stepR : v.stepL);
      // tubes: the cap turns up, the fish slides out and hides again for a moment after it was shot
      const gone = f.broken?.['missiles' + n], back = smooth(.12, .4, reload[n]), fish = b['fish' + n];
      b['cap' + n].rotation.x = gone ? 1.1 + Math.sin(t * 5) * .1 : clamp(v.hatch, 0, 1.2) * 2.25;
      b['tube' + n].rotation.set(gone ? -.35 : -v.pitch * .5, 0, e * (gone ? -.4 : Math.sin(t * 2.2 + e) * .02));
      b['tube' + n].scale.setScalar(1 + v.swell + (reload[n] < .3 ? (1 - reload[n] / .3) * .14 : 0));
      fish.position.z = rest['fish' + n].z + .9 - 1.75 * clamp(v.fish, 0, 1.15) * back; fish.scale.setScalar(gone || back < .02 ? 1e-4 : 1);
      fish.rotation.set(Math.sin(t * 5 + e) * .06, Math.sin(t * 3.7 + e * 2) * .12, Math.sin(t * 4.3 + e) * .12);
    }
    // folded cannon: small and pulled in, then it shoots out bigger than the flipper
    b.barrel.position.y = rest.barrel.y + (1 - v.gun) * 1.5 + m.kick * .9 * v.gun; b.barrel.scale.setScalar(lerp(.4, 1.4, clamp(v.gun, 0, 1.1)));
    b.drum.scale.setScalar(Math.max(.01, clamp(v.gun, 0, 1.1)));
    b.tail.rotation.set(.1 + v.tail, Math.sin(t * 6.5) * .25, 0);
    for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * TAU; b['petal' + i].quaternion.setFromAxisAngle(axis.set(Math.cos(a), -Math.sin(a), 0),
      -v.petals * 2.0); }
    // scarf: streams to his left, and along the body while he slides
    for (const [n, a0, w] of [['a', .06, 1], ['b', .75, .75]]) for (let i = 0; i < 5; i++) {
      const wave = Math.sin(t * 5.4 - i * .95 + (n === 'b' ? 1.3 : 0)) * (.12 + i * .05) * w, lag = clamp(S.s.roll * .12 - S.s.y * .02, -.25, .25);
      b[n + i].rotation.set(0, (i ? 0 : -.12) + Math.sin(t * 4.1 - i * .8) * .1 + clamp(S.s.z * .02, -.15, .15),
        (i ? .03 - v.lift * .1 : lerp(a0, 1.35, clamp(v.blow)) - v.lift * .5) + wave + lag);
    }
    b.stars.rotation.y = t * 3.2; b.stars.scale.setScalar(Math.max(1e-3, f.stars)); for (let i = 0; i < 5;
      i++) { b['star' + i].rotation.set(0, -t * 3.2, Math.sin(t * 5 + i) * .4); b['star' + i].position.y = rest['star' + i].y + Math.sin(t * 4 + i * 2) * .25;
    }
  }
  function light(t, s, br) {
    const L = (n, x) => rig.setLamp(n, x), night = s.night ?? 0, on = f.run; L('run', on * (.75 + night * .3)); L('windows', on * .5); L('eyesR', f.eyes);
    L('eyesL', f.eyes * (br.head ? (Math.sin(t * 23) + Math.sin(t * 7) > .4 ? .6 : .1) : 1));
    L('spark', .2 + Math.min(1, f.eyes) * .5); L('mouth', f.mouth); L('cockpit', on * .7); L('vents', .3 + f.hiss * .8); L('reactor', f.reactor);
    L('reactorFx', f.core); L('thrust', f.thrust); L('flame', f.thrust * .75); L('hatch', f.hatch * on);
    L('fish', .3 + .25 * on); L('stars', .75); L('muzzle', f.muzzle * on); L('charge', f.charge * v.gun * .85); for (let i = 0; i < 3;
      i++) L('coil' + i, on * (.1 + clamp(f.coil * 3 - i) * 1.1));
    b.coreFx.scale.setScalar(.7 + f.core * .7); b.charge.scale.setScalar(Math.max(1e-3, f.charge * v.gun * (1.35 + Math.sin(t * 31) * .1)));
    b.core.rotation.z = t * (.5 + v.petals * 2.2);
    const flicker = f.thrust * (1 + Math.sin(t * 47) * .08 + Math.sin(t * 31) * .06) * (1 + clamp(S.s.y * .08, -.3, .3));
    b.fireR.scale.set(1, Math.max(.01, flicker), 1); b.fireL.scale.set(1, Math.max(.01, flicker * (1 + Math.sin(t * 39) * .05)), 1);
  }
  function wear(dt, k, hp, br) {
    for (const n in smoke) {
      const on = br[n] ? 1 : 0, e = smoke[n]; rig.setBurn(n, damp(rig.getBurn(n), on * (n === 'head' ? .45 : n === 'chest' ? .8 : 1), 4, dt));
      e.power = damp(e.power, on || f.dead && (n === 'chest' || n === 'head') && k > .2 ? .8 : 0, 2, dt);
      e.spark = on || f.dead && f.dead < .7 ? 1 : 0;
    }
    rig.setBurn('body', damp(rig.getBurn('body'), smooth(.5, 0, hp) * .3 + (f.dead ? step(k, .3, .8) * .4 : 0), 3, dt));
    for (const e of vents) e.power = damp(e.power, clamp(f.hiss) * .7, f.hiss > e.power ? 9 : 2, dt);
    breath.power = damp(breath.power, clamp(f.breath) * .8, f.breath > breath.power ? 9 : 3, dt);
    for (const e of spray) e.power = damp(e.power, clamp(f.spray), f.spray > e.power ? 12 : 4, dt);
    muzzle.power = f.puff > .02 ? clamp(f.puff * 1.6) : damp(muzzle.power, 0, 4, dt);
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s); f.broken = br;
    if (m.fresh) { shots = 0; if (a === 'intro') rig.repair(); } reload.R += dt; reload.L += dt; if (a === 'missiles' && m.count > shots) { shots = m.count;
      reload[shots & 1 ? 'R' : 'L'] = 0; }
    rig.local(s.target ?? ZERO, tgt); aimAt.lerp(tgt, 1 - Math.exp(-6 * dt));
    const lookY = clamp(Math.atan2(-aimAt.x, -aimAt.z), -.6, .6), lookX = clamp(Math.atan2(aimAt.y - 4, Math.hypot(aimAt.x, aimAt.z)), -.4, .4);
    // Waddling hover, shared by every action: he rocks from foot to foot and his head follows late.
    const w = Math.sin(t * 2.3); Object.assign(p, REST); Object.assign(f, LOOK); p.x = Math.sin(t * .41) * .5; p.y = Math.sin(t * 1.15) * .45;
    p.roll = w * .075; p.pitch = Math.sin(t * 1.15 + 1) * .03; p.yaw = lookY * .3 + Math.sin(t * 1.15) * .04;
    p.headY = lookY * .6; p.headX = lookX * .7; p.headZ = -w * .1; p.eyeY = lookY * .5 + Math.sin(t * .7) * .05; p.eyeX = lookX * .5;
    p.stepR = Math.max(0, w) * .28; p.stepL = Math.max(0, -w) * .28; p.fR += Math.max(0, w) * .3; p.fL += Math.max(0, -w) * .3;
    p.aRz += Math.sin(t * 2.3 + .5) * .08; p.aLz -= Math.sin(t * 2.3 + .5) * .08; p.tail = Math.sin(t * 2.3) * .1; f.reactor += .14 * Math.sin(t * 2.6);
    f.breath = Math.max(0, Math.sin(t * .8) - .8) * 2.5; f.hiss = Math.max(0, Math.sin(t * .6 + 2) - .85) * 4;
    acts[a]?.(p, f, k, t, s, m); if (hp < .35) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .15; f.hiss += .25; p.brow -= .2; }
    if (br.head && !f.dizzy) p.lidL = Math.max(p.lidL, .42); if (br.cannon && a !== 'fire') { p.aRz = Math.min(p.aRz, .3); p.eR = -.2;
      } if (br.flipper) { p.aLz = Math.min(p.aLz, .3); p.eL = -.2; }
    // a blink every few seconds, sometimes two
    const c = t % 3.7; blink = f.dizzy > .1 || a === 'fire' || a === 'intro' && k < .5 ? 0 : hump(c, 3.3, 3.37, 3.41,
      3.5) + (t % 7.4 > 3.7 ? hump(c, 3.52, 3.57, 3.6, 3.68) : 0); S.step(dt); m.shiver(dt, t, f.shake, s.hurt ?? 0);
    pose(t); rig.aim(b.armR, s.target ?? ZERO, v.aim); spin = damp(spin, f.spin, 3, dt); drum += spin * dt; b.drum.rotation.y = drum; light(t, s, br);
    wear(dt, k, hp, br);
    posePilot(pilot, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .9) * .6 + v.roll * 2, look: lookY * .5, flail: f.flail });
    escape.update(dt, t, f.eject); rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + pilot.tris };
}
