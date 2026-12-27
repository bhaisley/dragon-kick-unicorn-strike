// Mega Yeti, the big boss of the Ice Adventure: a giant mechanical snowman-gorilla with shaggy fur of big chunky tufts,
// a deep blue metal face, ram horns, ice crystals on his shoulders and the Octopus King in a glass dome on his back.
//
// update(dt, s) plays s.action from s.k = 0 to 1, with the same moments as the Mega Mech in bosses.js:
//   intro    rises to .45, eyes wake .28-.5, beats his chest and roars .6-.92      aim     warning for the attack in s.next
//   fire     throws a snowball with his right hand for every shot in s.shots       missiles  shoulder crystals leave as s.shots counts up
//   punch    ice grows around the left fist to .42, the ice fist flies and hits at .55, stays to .68, melts there, grows back on the arm
//   laser    ribs open and frost gathers in the mouth to .34, icy roar .34-.95     stagger   dizzy, furnace heart wide open .1-.8
//   defeat   shakes to .5, then the king bails out by parachute and the yeti slumps and goes dark
//
// The fur is one small tuft shape placed many times. Its root hangs on a body bone, its tip on a "sway" bone that lags behind.
import * as THREE from '../../vendor/three.js';
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import {
  Beats, CYAN, DOWN, Escape, FRONT, GOLD, GUN, Kit, NONE, PI, Rig, SIDES, Shape, Springs, V, ZERO, _q2, ball, bolts, box, buildPilot, flameShape, hump,
  lathe, lights, orbShape, panels, parachute, posePilot, rim, seg, step, thruster, vent,
} from './bosskit.js';

// ───────────────────────────── colours ─────────────────────────────
const SKIN = '#1f55cf', DEEP = '#15358f', NAVY = '#0e1c52', LIP = '#3f86ee', UNDER = '#2a5fb8', HORN = '#6878ba', TUSK = '#f0dcae', PLUM = '#7a22b8',
  ROSE = '#c22a6a', FUR = 'cloth';
const col = c => new THREE.Color(c), FURS = [['#1f5cc0', '#7ab6ee', '#d2e6f5'], ['#1a50b0', '#68a8e6', '#bfdcf3'], ['#2868c8', '#8cc4f0',
  '#dae9f4']].map(r => r.map(col)),
  ICE = ['#0a4fe0', '#1496ff', '#6fe2ff'].map(col), MANE = [['#2f74d0', '#a6d2f4', '#dfe8f2'], ['#2a6ac6', '#94c8f0', '#d8e7f3']].map(r => r.map(col)),
  NIGHTFUR = [['#143a94', '#3478d2', '#7db8ec'], ['#183f9c', '#3f86da', '#8fc6f0']].map(r => r.map(col));
const ramp = ([a, b, c], t, out) => t < .5 ? out.lerpColors(a, b, t * 2) : out.lerpColors(b, c, t * 2 - 1);

// ───────────────────────────── fur, ice and frames ─────────────────────────────
const _x = new V(), _z = new V(), _d = new V(), _k = new THREE.Color();
// Work in a frame at p whose y axis points along dir and whose front (-z) looks along nrm.
function frame(k, p, dir, nrm, fn) {
  const y = _d.set(...dir).normalize(), z = _z.set(...nrm).multiplyScalar(-1); z.addScaledVector(y, -z.dot(y));
  if (z.lengthSq() < 1e-6) z.set(y.y, -y.x, .3).addScaledVector(y, -.3 * y.z); z.normalize(); _x.crossVectors(y, z);
  const m = new THREE.Matrix4().makeBasis(_x, y, z).setPosition(...p); k.stack.push(m.premultiply(k.stack.at(-1))); fn(); k.stack.pop();
}
// One tuft: a fat flattened drop, 1 long along +y, bent forward at the tip. Most tufts are clumps with two shorter locks beside
// the big one, so the coat looks shaggy. The hidden back is left open. Six versions lean to different sides.
const DROP = [[.34, -.08], [.5, .26], [.46, .54], [.26, .83], [0, 1]], LOCK = [[.4, -.05], [.5, .4], [.27, .78], [0, 1]];
const makeTufts = () => [[-.2, 0], [.16, 0], [-.14, .8], [.12, .72], [.02, .86], [-.04, .68]].map(([side, lock], i) => {
  const out = new Shape(), add = (prof, sides, x0, turn, w, l, z0) => {
    const g = lathe(prof, sides, { start: PI / 2 - .25, arc: PI + .5 }), o = out.e.length, c = Math.cos(turn), q = Math.sin(turn);
    g.deform((x, y, z) => { const X = x * w, Y = y * l; return [x0 + X * c + Y * q, Y * c - X * q, z * .46 * w + z0]; });
    for (let j = 0; j < g.e.length; j++) out.v(...g.p.slice(j * 3, j * 3 + 3), ...g.n.slice(j * 3, j * 3 + 3)); for (const t of g.i) out.i.push(t + o);
  };
  add(DROP, 4, 0, 0, 1, 1, 0); if (lock) { add(LOCK, 3, .2, .32, .66, lock, .05); add(LOCK, 3, -.2, -.34, .66, lock - .12 + i * .03, .05); }
  out.tip = []; for (let j = 0; j < out.e.length; j++) out.tip.push(clamp(out.p[j * 3 + 1]));
  return out.deform((x, y, z) => { const t = clamp(y); return [x + side * t * t, y, z - (.16 + i * .02) * Math.sin(t * 2.6) + .1 * t]; });
});
let tufts = null;
// root, tip: bones. w, l: size. cols: list of three-colour ramps. shade: 0 normal .. 1 dark.
function tuft(k, p, dir, nrm, w, l, { tip, cols = FURS, shade = 0, thick = 1, mat = FUR }) {
  const g = k.r.pick(tufts), n = g.tip.length, c = k.r.pick(cols), light = (1 + (k.r() - .5) * .14) * (1 - shade); g.c = new Array(n * 3);
  for (let i = 0; i < n; i++) { ramp(c, g.tip[i] ** 1.35, _k).multiplyScalar(light); g.c[i * 3] = _k.r; g.c[i * 3 + 1] = _k.g; g.c[i * 3 + 2] = _k.b; }
  let i = 0; const root = k.bones[k.cur].name, skin = tip ? () => { const t = g.tip[i++]; return [root, tip, t * t * .95]; } : undefined;
  frame(k, p, dir, nrm, () => k.add(mat, '#ffffff', g, [0, 0, 0], { s: [w, l, w * thick], skin }));
}
// Rows of tufts on a skin at(u, v, h), hanging towards v = 0. skip(p) leaves places free. lift: how far tips stand off.
const _p = new V(), _n = new V(), _q0 = new V();
function fur(k, at, { rows, w, l, lift = .3, v0 = .08, v1 = 1, skip, closed = true, gap = .86, ...o }) {
  for (let i = 0; i < rows; i++) {
    const v = lerp(v0, v1, rows > 1 ? i / (rows - 1) : 0); let len = 0; _q0.set(...at(0, v, 0));
    for (let j = 1; j <= 12; j++) { _p.set(...at(j / 12, v, 0)); len += _p.distanceTo(_q0); _q0.copy(_p); }
    const n = Math.max(3, Math.round(len / (w * gap)));
    for (let j = 0; j < n; j++) {
      const u = (j + .5 + (i & 1 ? .25 : -.25) + (k.r() - .5) * .25) / n, p = at(closed ? u : clamp(u), v + (k.r() - .5) * .3 / rows, -.06);
      if (skip?.(p)) continue;
      _p.set(...p); _n.set(...at(u, v, .2)).sub(_q0.set(...at(u, v, 0))).normalize();
      _q0.set(...at(u, Math.max(-.02, v - .06), 0)).sub(_p.set(...at(u, v + .02, 0))).normalize();
      const L = lift + (k.r() - .5) * .16, s = 1 + (k.r() - .5) * .3;
      tuft(k, p, [_q0.x + _n.x * L + (k.r() - .5) * .2, _q0.y + _n.y * L, _q0.z + _n.z * L], [_n.x, _n.y, _n.z], w * s, l * (1 + (k.r() - .5) * .35), o);
    }
  }
}
// Skin of an egg: u around (0 = front), v from bottom to top.
const egg = (x, y, z, a, b, c, e0 = -PI / 2, e1 = PI / 2, u0 = 0, u1 = TAU) => (u, v, h) => {
  const t = lerp(u0, u1, u), e = lerp(e0, e1, v), q = Math.cos(e); return [x + Math.sin(t) * q * (a + h), y + Math.sin(e) * (b + h),
    z - Math.cos(t) * q * (c + h)];
};
const tube = (x, z, y0, y1, r0, r1, bulge = 0) => (u, v, h) => {
  const r = lerp(r0, r1, v) + Math.sin(v * PI) * bulge + h, a = u * TAU; return [x + Math.sin(a) * r, lerp(y0, y1, v), z - Math.cos(a) * r];
};
// Flat facets, for ice.
function facet(g) {
  const o = new Shape(), a = new V(), b = new V(), c = new V(), n = new V();
  for (let t = 0; t < g.i.length; t += 3) {
    const [i, j, l] = [g.i[t], g.i[t + 1], g.i[t + 2]]; a.fromArray(g.p, i * 3); b.fromArray(g.p, j * 3); c.fromArray(g.p, l * 3);
    n.crossVectors(_p.copy(b).sub(a), _n.copy(c).sub(a)); if (n.lengthSq() < 1e-10) continue; n.normalize();
    if (n.x * g.n[i * 3] + n.y * g.n[i * 3 + 1] + n.z * g.n[i * 3 + 2] < 0) n.negate();
    const s = o.e.length; for (const q of [a, b, c]) o.v(q.x, q.y, q.z, n.x, n.y, n.z); o.i.push(s, s + 1, s + 2);
  }
  return o;
}
// Colour a shape by height: f(x, y, z) gives 0..1 on the ramp.
function tint(g, cols, f) {
  g.c = []; for (let i = 0; i < g.e.length; i++) { ramp(cols, clamp(f(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2])), _k); g.c.push(_k.r, _k.g, _k.b);
    } return g;
}
function crystal(k, p, dir, r, h, lamp, sides = 6) {
  const g = facet(lathe([[r * .7, -.1 * h], [r, h * .2], [r * .82, h * .7], [0, h]], sides, { start: k.r() * 3 }));
  frame(k, p, dir, [0, .01, -1], () => k.add('glow', CYAN, tint(g, ICE, (x, y) => y / h + (k.r() - .5) * .12), [0, 0, 0], { lamp }));
}

// ───────────────────────────── body ─────────────────────────────
const HEAD = [0, 4.3, -3.7], BIG = 1.16, CORE = [0, -.5, -3.2], DOME = [0, 9.5, .6], ARM = 5.75, RACK = [5.5, 6.9, .7];
function buildYeti() {
  const k = new Kit(23); tufts = makeTufts();
  k.bone('hips', null, 0, -2.6, .3); k.bone('chest', 'hips', 0, -1.0, .4); k.bone('furB', 'chest', 0, 1.8, .5); k.bone('furH', 'hips', 0, -2.4, .3);
  k.bone('seat', 'chest', ...DOME); k.bone('lid', 'chest', DOME[0], DOME[1], DOME[2] + 2.1); k.bone('chute', null);
  k.bone('core', 'chest', ...CORE); k.bone('coreFx', 'core', CORE[0], CORE[1], CORE[2] - .3);

  // ── hips and king's belt ──
  k.on('hips', 'body'); k.ball(FUR, UNDER, [0, -2.9, .4], 1, { s: [3.1, 1.9, 2.7], sides: 18, rings: 8 });
  fur(k, egg(0, -2.8, .4, 3.2, 2.0, 2.8, -1.1, .5), { rows: 3, w: 1.7, l: 2.0, lift: .3, tip: 'furH', cols: NIGHTFUR.concat(FURS) });

  // champion's belt with the king's crown on the buckle
  k.within([0, -3.6, .4], [.06, 0, 0], () => {
    k.lathe('paint', PLUM, [[3.45, -.55], [3.6, -.5], [3.6, .5], [3.45, .55]], [0, 0, 0], { sides: 30, s: [1.02, 1, .9] });
    for (const y of [-.5, .5]) k.torus('metal', GOLD, [0, y, 0], 3.58, .13, { sides: 22, s: [1.02, 1, .9] });
    k.lathe('metal', GOLD, [[0, -.3], [.88, -.3], [1.1, -.12], [1.16, .15], [1.0, .3]], [0, 0, -3.3], { rot: FRONT, sides: 26 });
    k.lathe('paint', PLUM, [[0, -.1], [.84, -.1], [.9, .1]], [0, 0, -3.56], { rot: FRONT, sides: 22 });
    k.plate('metal', GOLD, [[-.58, -.42], [.58, -.42], [.72, .42], [.34, .05], [0, .55], [-.34, .05], [-.72, .42]], .16, [0, .02, -3.7], { c: .05 });
    for (const x of [-.36, 0, .36]) k.ball('glow', x ? CYAN : '#ff4a6a', [x, -.26, -3.8], .11, { lamp: 'run' });
    k.both(() => { for (const a of [.62, .98]) k.within([Math.sin(a) * 3.68, 0, -Math.cos(a) * 3.25], [0, -a, 0],
      () => { k.lathe('metal', GOLD, [[0, -.12], [.34, -.12], [.42, 0], [.42, .15]], [0, 0, 0], { rot: FRONT, sides: 14 });
      k.ball('glow', CYAN, [0, 0, -.12], .16, { lamp: 'run', s: [1, 1, .6] }); }); });
  });

  // ── torso: a big shaggy barrel ──
  k.on('chest'); const T = [0, 1.7, .5, 4.7, 4.5, 3.75];
  k.ball(FUR, UNDER, [T[0], T[1], T[2]], 1, { s: [T[3] - .1, T[4] - .1, T[5] - .1], sides: 24, rings: 14 });
  const onPlate = p => p[2] < -.8 && Math.abs(p[0]) < 2.55 - Math.abs(p[1] - .3) * .12 && p[1] > -2.1;
  fur(k, egg(...T, -1.0, 1.15), { rows: 7, w: 1.85, l: 2.5, lift: .22, tip: 'furB', skip: onPlate });
  // chest plate of blue metal panels with a gold rim, seen between the fur
  const plateSkin = egg(...T, -.86, .5, -.62, .62);
  panels(k, plateSkin, { w: 4.6, h: 5.4, max: 1.7, grid: .8, colors: [SKIN, SKIN, DEEP], d: .3, detail: .75 }); rim(k, plateSkin, .13, .3, 10);
  k.both(() => {
    k.ball('paint', SKIN, [1.25, 2.35, -2.65], 1, { s: [1.35, 1.05, 1.0], sides: 18, rings: 10 }); k.torus('metal', GOLD, [1.3, 2.3, -3.62], .4, .08,
      { rot: [PI / 2 - .1, 0, -.2] });
    k.ball('glow', CYAN, [1.3, 2.3, -3.6], .3, { lamp: 'run', s: [1, 1, .5] });
  });

  // ── furnace heart (weak spot) behind six steel ribs ──
  k.on('chest', 'chest'); const [CX, CY, CZ] = CORE;
  k.lathe('metal', GUN, [[1.2, .7], [2.05, .7], [2.15, .3], [2.0, -.05], [1.72, -.22], [1.5, -.15], [1.4, .3]], CORE, { rot: FRONT, sides: 30 });
  k.torus('metal', GOLD, [CX, CY, CZ - .16], 1.86, .15, { rot: FRONT, sides: 22 });
  k.on('core'); k.lathe('glow', '#ff7a12', [[1.45, .25], [1.25, -.18], [.8, -.42], [0, -.52]], CORE, { rot: FRONT, sides: 24, lamp: 'core' });
  for (let i = 0; i < 3; i++) k.box('metal', GUN, [CX, CY, CZ - .3], [2.5, .14, .2], { rot: [0, 0, i * PI / 3], c: .04 });
  k.lathe('metal', GOLD, [[0, -.12], [.42, -.12], [.52, 0], [.52, .2]], [CX, CY, CZ - .5], { rot: FRONT, sides: 16 });
  k.ball('glow', '#ffd23a', [CX, CY, CZ - .62], .34, { lamp: 'core' });
  k.on('coreFx'); k.add('energy', '#ff9a1e', orbShape(1.9), [CX, CY, CZ - .4], { lamp: 'coreFx' });
  k.both((S, s) => {
    for (let i = 0; i < 3; i++) {
      const y = CY + (i - 1) * 1.12, w = i === 1 ? 2.15 : 1.75; k.bone('rib' + i + S, 'chest', w * s, y, CZ - .15); k.on('rib' + i + S);
      k.ball('metal', GOLD, [w, y, CZ - .15], .42, { sides: 12, rings: 8 });
      k.pipe('metal', '#a9b6d6', [[w, y, CZ - .15], [w - .25, y - .02, CZ - .75], [w * .55, y - .08, CZ - 1.15], [.42, y - .14, CZ - 1.2]],
        t => .34 - t * .08, { sides: 8, n: 8 });
      k.ball('metal', '#a9b6d6', [.42, y - .14, CZ - 1.2], .29, { sides: 10, rings: 8 });
      k.within([w * .62, y - .06, CZ - 1.1], [0, .5, PI / 2], () => k.torus('metal', GOLD, [0, 0, 0], .33, .07, { sides: 12 }));
    }
  });

  // ── cockpit on the back: collar with little windows, throne, glass dome ──
  k.on('chest', 'body'); const [, DY, DZ] = DOME;
  k.lathe('paint', PLUM, [[3.3, -4.2], [2.7, -2.4], [2.5, -1.1], [2.4, -.45], [1.4, -.4]], DOME, { sides: 28 });
  for (const [y, r] of [[-1.45, 2.64], [-.45, 2.44]]) k.torus('metal', GOLD, [0, DY + y, DZ], r, .14, { sides: 22 });
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; k.bar('glow', '#ffd98a', [Math.sin(a) * 2.51, DY - .95, DZ + Math.cos(a) * 2.51], [.34, .42, .1],
    { lamp: 'windows', rot: [0, a, 0] }); }
  k.lathe('metal', NAVY, [[2.0, .02], [1.8, -.35], [0, -.42]], DOME, { sides: 20, flip: true });
  k.lathe('metal', GOLD, [[1.95, -.2], [2.4, -.18], [2.45, .06], [2.25, .24], [2.0, .2]], DOME, { sides: 30 });
  k.box('paint', ROSE, [0, DY + 1.0, DZ + 1.25], [2.3, 2.7, .4], { c: .18, edge: GOLD }); k.box('glow', CYAN, [0, DY + .1, DZ - 1.5], [1.3, .3, .1],
    { lamp: 'cockpit', rot: [-.5, 0, 0], power: .5 });
  k.on('lid'); k.add('glass', '#ffffff', ball(2.2, 28, 14, .46, 1), DOME);
  k.lathe('metal', GOLD, [[0, 2.45], [.2, 2.35], [.3, 2.17], [0, 2.15]], DOME, { sides: 12 }); k.ball('glow', '#ff4a6a', [0, DY + 2.55, DZ], .17,
    { lamp: 'run', blink: true });

  // ── back: exhausts and vents ──
  k.on('chest'); vent(k, [0, 2.6, 4.5], 2.4, 1.6, 6, { rot: [0, PI, 0], glow: CYAN });
  k.both(() => {
    for (let i = 0; i < 2; i++) k.lathe('metal', i ? HORN : GUN, [[.34, 0], [.34, 2.2 - i * .4], [.46, 2.25 - i * .4], [.46, 2.6 - i * .4],
      [.3, 2.6 - i * .4], [.28, 2]],
      [1.7 + i * .85, 4.0, 3.3 - i * .3], { sides: 12, rot: [.45, 0, -.25] });
  });

  // ── legs: short and shaggy, big blue feet with ice boots ──
  k.both((S, s) => {
    k.bone('leg' + S, 'hips', 2.0 * s, -3.1, .3); k.bone('shin' + S, 'leg' + S, 2.25 * s, -5.0, .1); k.bone('foot' + S, 'shin' + S, 2.3 * s, -7.0, .2);
    k.bone('furL' + S, 'shin' + S, 2.25 * s, -5.0, .1); k.bone('fire' + S, 'foot' + S, 2.3 * s, -8.3, .6);
    k.on('leg' + S, 'body'); k.lathe(FUR, UNDER, [[0, .6], [1.4, .2], [1.75, -.8], [1.5, -2.2]], [2.1, -3.1, .3], { sides: 14 });
    fur(k, tube(2.15, .25, -5.0, -3.4, 1.75, 1.8), { rows: 2, w: 1.55, l: 1.9, lift: .3, tip: 'furL' + S, cols: NIGHTFUR });
    k.on('shin' + S); k.lathe(FUR, UNDER, [[1.4, .4], [1.7, -.6], [1.75, -1.9], [.9, -2.1]], [2.25, -5.0, .1], { sides: 14 });
    fur(k, tube(2.28, .1, -6.5, -5.0, 1.75, 1.6), { rows: 3, w: 1.5, l: 1.75, lift: .34, tip: 'furL' + S, cols: NIGHTFUR.concat(FURS) });
    k.on('foot' + S); k.lathe('metal', GUN, [[1.0, .4], [1.25, 0], [1.1, -.5]], [2.3, -6.9, .1], { sides: 16 });
    const sole = (x, y, z) => { const t = clamp((1.4 - z) / 3.4); return [x * (.78 + t * .34), y * (1.1 - t * .3) - t * .1, z]; };
    k.box('paint', SKIN, [2.35, -7.4, -.45], [2.9, 1.25, 3.4], { c: .42, seg: [2, 1, 4], fn: sole }); k.box('metal', DEEP, [2.35, -8.0, -.4], [3.0, .4, 3.5],
      { c: .14, seg: [2, 1, 4], fn: sole });
    for (let i = 0; i < 3; i++) {
      const x = 2.4 + (i - 1) * 1.02, z = -2.35 - (i === 1 ? .2 : 0); k.ball('paint', LIP, [x, -7.55, z], .62, { s: [.88, .88, 1.1], sides: 14, rings: 9 });
      k.ball('smooth', TUSK, [x, -7.5, z - .5], .3, { s: [1, .7, .8], sides: 10, rings: 6 });
    }
    k.torus('metal', GOLD, [2.33, -6.75, .1], 1.32, .15, { sides: 20 }); thruster(k, [2.3, -7.75, .7], .8, { glow: '#46c8ff' });
    k.on('fire' + S); k.add('energy', '#3ab4ff', flameShape(.62, 3.2), [2.3, -8.45, .7], { lamp: 'flame' }); k.add('energy', '#c8f4ff', flameShape(.34, 1.9),
      [2.3, -8.45, .7], { lamp: 'flame' });
  });

  buildHead(k); k.both((S, s) => { buildArm(k, S, s); buildRack(k, S, s); }); buildIceFist(k); parachute(k, 'chute', '#d9d4c6', '#8a35d8'); return k;
}

// ───────────────────────────── head ─────────────────────────────
function buildHead(k) {
  k.shift(HEAD, () => {
    k.bone('head', 'chest', 0, -.4, 1.4, 'YXZ'); k.bone('mane', 'head', 0, .2, .6); k.bone('jaw', 'head', 0, -.75, -.4);
    k.bone('beard', 'jaw', 0, -1.4, -1.6);
    k.bone('breath', 'head', 0, -1.15, -3.0);
    k.on('breath', 'head'); k.add('energy', '#58ccff', orbShape(1.0), [0, -1.15, -3.0], { lamp: 'breath' });
    k.on('head', 'head'); k.ball(FUR, UNDER, [0, .35, .4], 1, { s: [2.75, 2.65, 2.4], sides: 20, rings: 12 });
    // mask of deep blue metal, lighter muzzle, nose
    k.ball('paint', SKIN, [0, .3, -.9], 1, { s: [2.5, 2.3, 1.6], sides: 28, rings: 16 });
    k.ball('paint', LIP, [0, -.45, -1.75], 1, { s: [2.15, 1.15, 1.45], sides: 26, rings: 10, from: .36 });
    k.lathe('smooth', NAVY, [[0, 0], [2.0, 0]], [0, -.83, -1.72], { sides: 24, s: [1, 1, .68], flip: true });
    k.ball('smooth', NAVY, [0, .28, -3.0], .5, { s: [1.35, .82, .7], sides: 16, rings: 10 }); k.ball('glow', '#bfeaff', [.22, .47, -3.27], .1,
      { lamp: 'glint', s: [1.6, .8, .5] });
    k.box('paint', DEEP, [0, 1.35, -2.42], [.42, 1.5, .4], { c: .16, rot: [.12, 0, 0] });
    // mouth: dark cave, blue frost light, tongue, blunt teeth
    k.ball('smooth', NAVY, [0, -1.0, -1.1], 1, { s: [1.75, .95, 1.1], sides: 18, rings: 10 }); k.ball('glow', '#2aa8ff', [0, -1.15, -1.55], 1,
      { lamp: 'mouth', s: [1.25, .55, .85], sides: 18, rings: 10 });
    for (let i = 0; i < 4; i++) k.box('smooth', TUSK, [(i - 1.5) * .56, -.98, -2.92 + Math.abs(i - 1.5) * .1], [.46, .42, .3],
      { c: .13, rot: [0, (i - 1.5) * .16, 0], tone: .05 });
    k.on('jaw');
    k.ball('paint', LIP, [0, -.95, -1.7], 1, { s: [2.2, 1.15, 1.65], sides: 26, rings: 8, to: .5 }); k.lathe('smooth', NAVY, [[0, 0], [2.0, 0]],
      [0, -1.08, -1.66], { sides: 24, s: [1, 1, .72] });
    k.pipe('paint', SKIN, [...Array(9)].map((_, i) => { const a = (i / 8 - .5) * 2.7; return [Math.sin(a) * 2.18, -1.03 + (i / 4 - 1) ** 2 * .42,
      -1.72 - Math.cos(a) * 1.6]; }), .19, { sides: 8, n: 16 });
    k.ball('smooth', '#e0508a', [0, -1.05, -1.95], 1, { s: [.85, .2, 1.0], sides: 14, rings: 8 });
    k.both(() => {
      k.within([1.3, -1.1, -3.0], [-.1, 0, -.16], () => {
        k.lathe('smooth', TUSK, [[.42, -.1], [.44, .4], [.38, .95], [.25, 1.35], [0, 1.52]], [0, 0, 0], { sides: 14, tone: .04 });
        k.torus('metal', GOLD, [0, .12, 0], .46, .12, { sides: 16, tube: 6 });
      });
    });
    bolts(k, GOLD, [[-.45, -1.6, -3.05], [.45, -1.6, -3.05]], .12);
    k.on('beard'); for (let r = 0; r < 2; r++) for (let i = 0; i < 6 - r; i++) {
      const a = (i - (5 - r) / 2) * .42; tuft(k, [Math.sin(a) * 1.7, -1.65 - r * .1, -1.6 - Math.cos(a) * (1.05 - r * .5)], [Math.sin(a) * .5, -1,
        -.35 - r * .1], [Math.sin(a) * .4, -.2, -1], .9, 1.25 - Math.abs(a) * .35 + r * .15, { cols: MANE });
    }
    k.on('head');
    k.both((S, s) => {
      // eye: glowing ball in a dark socket, dark pupil, metal eyelid; each on its own bone
      const E = [1.02, .98, -1.8], R = .92; k.bone('eye' + S, 'head', E[0] * s, E[1], E[2]); k.bone('blink' + S, 'head', E[0] * s, E[1], E[2]);
      k.bone('brow' + S, 'head', 1.05 * s, 2.0, -2.45);
      k.torus('metal', NAVY, [E[0], E[1], E[2] - .42], .9, .2, { rot: [PI / 2, 0, -.12], sides: 22, tube: 8 });
      k.ball('glow', '#54dcff', E, R, { lamp: 'eyes', sides: 22, rings: 14, tone: 0 });
      k.on('eye' + S); k.ball('smooth', '#0a1440', [E[0], E[1], E[2] - .65], .37, { s: [1, 1.12, .8], sides: 16, rings: 10, tone: 0 });
      k.ball('glow', '#e8fbff', [E[0] - .12, E[1] + .17, E[2] - .89], .12, { lamp: 'glint', s: [1, 1, .5], sides: 8, rings: 6 });
      k.on('blink' + S); k.ball('paint', SKIN, E, R + .07, { sides: 20, rings: 8, from: .5 }); k.torus('paint', DEEP, E, R + .04, .07, { sides: 20 });
      // heavy brow of steel with fur on it
      k.on('brow' + S); k.box('paint', DEEP, [1.1, 1.98, -2.5], [2.1, .55, .8], { c: .25, seg: [4, 1, 1], fn: (x, y, z) => [x, y - x * x * .07,
        z + x * x * .13] });
      for (let i = 0; i < 4; i++) tuft(k, [.35 + i * .48, 2.0 - i * .02, -2.78 + i * i * .05], [.75 + i * .1, .42 - i * .1, -.2], [.1, .5, -1], .82,
        1.15 - i * .06, { cols: MANE, thick: 1.3 });
      k.on('head'); bolts(k, GOLD, [[2.02, .35, -2.0], [2.12, .0, -1.75]], .13);
      // cheek vents
      for (let i = 0; i < 3; i++) k.box('glow', CYAN, [1.92 - i * .05, -.25 - i * .27, -2.36 + i * .02], [.5, .12, .12], { lamp: 'run', rot: [0, -.75, .15],
        c: .04 });
      // ram horn: a big steel curl with gold rings and a gold tip
      const pts = [[1.5, 2.1, .1], [2.6, 3.15, .1], [3.95, 3.3, -.1], [4.95, 2.4, -.45], [5.0, 1.1, -.85], [4.15, .3, -1.2], [3.25, .65, -1.5],
        [3.1, 1.4, -1.75]], c = new THREE.CatmullRomCurve3(pts.map(p => new V(...p)));
      const R0 = t => lerp(.98, .2, t ** 1.15); k.pipe('metal', HORN, pts, R0, { sides: 11, n: 32 }); const q = new V(), d = new V();
      for (const t of [.04, .24, .42, .59, .74]) { c.getPointAt(t, q); c.getTangentAt(t, d); frame(k, q.toArray(), d.toArray(), [0, 0, -1],
        () => k.torus('metal', GOLD, [0, 0, 0], R0(t) + .02, .15, { sides: 18, tube: 6 })); }
      c.getPointAt(1, q); k.ball('metal', GOLD, q.toArray(), .32, { sides: 12, rings: 8 });
    });
    // mane: three rings of tufts around the mask, longest at the back, and a proud crest on top
    k.within([0, .3, 0], null, () => {
      for (const [r, z, n, w, l, f, cols] of [[2.2, -1.25, 17, 1.05, 1.35, -.45, MANE], [2.35, -.3, 15, 1.4, 1.9, -.1, FURS], [2.2, .9, 13, 1.7, 2.3, .35,
        FURS]])
        for (let i = 0; i < n; i++) {
          const a = (i + (n & 2 ? .5 : 0)) / n * TAU, x = Math.sin(a), y = Math.cos(a); if (y < -.62 && z < 0) continue;
          tuft(k, [x * r * 1.05, y * r * .98, z], [x + (k.r() - .5) * .25, y - .25, f], [x * .4, y * .4, -1], w, l * (1 + y * .12),
            { tip: 'mane', cols, thick: 1.2 });
        }
      for (let i = 0; i < 7; i++) { const x = (i - 3) / 3; tuft(k, [x * .9, 2.25 - x * x * .25, -.9 + (i & 1) * .5], [x * .8, 1, -.45 + (i & 1) * .3],
        [0, .2, -1], 1.05, 1.3 - Math.abs(x) * .3, { tip: 'mane', cols: MANE, thick: 1.4 }); }
    });
  });
}

// ───────────────────────────── arms ─────────────────────────────
function buildArm(k, S, s) {
  const X = ARM, part = S === 'R' ? 'cannon' : 'fist'; k.bone('sho' + S, 'chest', 4.8 * s, 4.6, .3); k.bone('furS' + S, 'sho' + S, 4.8 * s, 4.6, .3);
  k.bone('arm' + S, 'chest', 5.4 * s, 4.2, .2); k.bone('el' + S, 'arm' + S, X * s, .5, .2); k.bone('furA' + S, 'el' + S, X * s, .5, .2);
  k.bone('hand' + S, 'el' + S, X * s, -4.0, .2);
  // huge round shoulder
  k.on('sho' + S, 'body'); k.ball(FUR, UNDER, [5.4, 4.5, .3], 2.75, { sides: 20, rings: 12, s: [1.02, 1, 1.05] });
  fur(k, egg(5.4, 4.5, .3, 2.85, 2.8, 2.95, -.55, 1.2), { rows: 5, w: 1.95, l: 2.5, lift: .24, tip: 'furS' + S, skip: p => p[0] < 3.2 && p[1] < 5 });
  // upper arm with a steel elbow
  k.on('arm' + S, part); k.lathe(FUR, UNDER, [[1.2, .5], [1.6, -.6], [1.5, -2.6], [1.0, -3.6]], [5.55, 4.2, .2], { sides: 14 });
  fur(k, tube(5.65, .2, 1.5, 3.0, 1.6, 1.6), { rows: 2, w: 1.5, l: 2.0, lift: .26, tip: 'furA' + S });
  k.on('el' + S); k.lathe('metal', GUN, [[0, -1.5], [.8, -1.5], [1.0, -1.25], [1.0, 1.25], [.8, 1.5], [0, 1.5]], [X, .5, .2], { rot: [0, 0, PI / 2],
    sides: 18 });
  for (const x of [-1.5, 1.5]) { k.torus('metal', GOLD, [X + x, .5, .2], .62, .13, { rot: [0, 0, PI / 2], sides: 16 });
    k.ball('glow', CYAN, [X + x * 1.02, .5, .2], .3, { lamp: 'run', s: [.5, 1, 1] }); }
  // massive forearm: shaggy sleeve that widens to the wrist, with icicles under its hem
  k.lathe(FUR, UNDER, [[1.1, .3], [1.6, -.6], [2.15, -2.6], [2.2, -3.6], [1.5, -3.9]], [X, .2, .2], { sides: 18 });
  fur(k, tube(X, .2, -3.0, .1, 2.2, 1.55, .15), { rows: 5, w: 1.75, l: 2.15, lift: .26, tip: 'furA' + S });
  k.on('furA' + S); for (let i = 0; i < 9; i++) { const a = (i + .5) / 9 * TAU, h = 1.5 + (i * 7 % 4) * .32;
    crystal(k, [X + Math.sin(a) * 2.12, -3.55, .2 - Math.cos(a) * 2.12], [Math.sin(a) * .12, -1, -Math.cos(a) * .12], .3, h, 'icicle', 5); }
  // gold cuff and a big blue metal hand
  k.on('hand' + S); k.lathe('metal', GUN, [[1.0, .6], [1.45, .3], [1.45, -.15], [1.1, -.3]], [X, -4.0, .2], { sides: 18 });
  k.torus('metal', GOLD, [X, -4.0, .2], 1.5, .19, { sides: 22, tube: 6 });
  k.box('paint', SKIN, [X, -5.05, .15], [3.1, 1.9, 2.0], { c: .55, seg: [2, 2, 2] }); k.box('paint', DEEP, [X, -4.9, -.9], [2.2, 1.1, .34],
    { c: .15, edge: GOLD });
  lights(k, [X - .6, -4.9, -1.1], [.4, 0, 0], 4, [.24, .3, .06], CYAN, 'run');
  for (let f = 0; f < 4; f++) {
    const x = X - 1.17 + f * .78, y = -5.75; k.bone('fA' + f + S, 'hand' + S, x * s, y, -.15); k.bone('fB' + f + S, 'fA' + f + S, x * s, y - 1.0, -.15);
    k.on('fA' + f + S); k.ball('metal', LIP, [x, y, -.2], .5, { sides: 10, rings: 6 }); k.box('paint', SKIN, [x, y - .52, -.15], [.72, 1.05, .82],
      { c: .24 });
    k.on('fB' + f + S); k.ball('paint', SKIN, [x, y - 1.0, -.15], .4, { sides: 10, rings: 6 }); k.box('paint', LIP, [x, y - 1.5, -.15], [.7, 1.0, .78],
      { c: .27 });
    k.ball('smooth', TUSK, [x, y - 1.82, -.42], .27, { s: [1, 1, .7], sides: 10, rings: 6 });
  }
  k.bone('thA' + S, 'hand' + S, (X - 1.45) * s, -4.7, .1); k.bone('thB' + S, 'thA' + S, (X - 1.95) * s, -5.6, 0); k.on('thA' + S);
  k.ball('metal', LIP, [X - 1.45, -4.7, .1], .52, { sides: 12, rings: 8 });
  k.box('paint', SKIN, [X - 1.7, -5.15, .05], [.8, 1.1, .85], { c: .26, rot: [0, 0, -.45] }); k.on('thB' + S); k.box('paint', LIP, [X - 2.05, -6.0, 0],
    [.78, 1.05, .82], { c: .28, rot: [0, 0, -.1] });
  if (S === 'R') {
    // snowball in the palm
    k.bone('snow', 'handR', X, -5.9, 1.5); k.on('snow'); const lump = (x, y, z) => { const n = 1 + .07 * Math.sin(x * 4 + y * 3) * Math.cos(z * 4 - y * 2);
      return [x * n, y * n, z * n]; };
    k.ball(FUR, '#dbe8f3', [X, -6.1, 1.7], 1.95, { sides: 20, rings: 14, fn: lump, tone: 0 });
    for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 1 - (i + .5) / 4.5, r = Math.sqrt(1 - y * y);
      crystal(k, [X + Math.sin(a) * r * 1.8, -6.1 + y * 1.8, 1.7 + Math.cos(a) * r * 1.8], [Math.sin(a) * r, y, Math.cos(a) * r], .34, .7, 'ball', 5); }
    k.add('energy', '#4ac8ff', orbShape(2.5), [X, -6.1, 1.7], { lamp: 'ballFx' });
  }
}

// Nine ice crystals in a gold-rimmed launcher on the shoulder; each one is a missile.
function buildRack(k, S, s) {
  const [X, Y, Z] = RACK; k.bone('rack' + S, 'chest', X * s, Y, Z); k.on('rack' + S, 'missiles' + S);
  k.within(RACK, [.12, 0, -.3], () => {
    k.lathe('paint', PLUM, [[2.0, -1.2], [1.95, .35], [1.7, .55], [0, .5]], [0, 0, 0], { sides: 22 }); for (const y of [.42, -.2]) k.torus('metal', GOLD,
      [0, y, 0], 1.95, .16, { sides: 22, tube: 6 });
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; k.bar('glow', CYAN, [Math.sin(a) * 1.97, .1, Math.cos(a) * 1.97], [.3, .2, .1],
      { lamp: 'hatch', rot: [0, a, 0] }); }
  });
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + .6, r = i ? .8 + (i & 1) * .75 : 0, h = i ? 3.2 - (i & 1) * 1.0 + (i * 5 % 3) * .35 : 4.6, w = i ? .68 - (i & 1) * .08 : .95,
      x = Math.sin(a) * r, z = Math.cos(a) * r;
    const p = [X + x + .1, Y + .35 - x * .3, Z + z]; k.bone('ice' + i + S, 'rack' + S, p[0] * s, p[1], p[2]); k.on('ice' + i + S);
    crystal(k, p, [x * .36 + .3, 1, z * .36 + .1], w, h, 'crystal' + S);
  }
}

// The ice fist: blocks of glowing ice around the left hand. `icefist` flies, `icegrow` below it scales the ice.
function buildIceFist(k) {
  const X = ARM, Z = .2; k.side = -1; k.bone('icefist', 'elL', -X, -3.9, Z); k.bone('icegrow', 'icefist', -X, -4.2, Z);
  k.bone('icetrail', 'icefist', -X, -3.6, Z); k.on('icegrow', 'fist');
  const block = (p, d, c, rot, f) => { const g = facet(box(...d, c)); k.add('glow', CYAN, tint(g, ICE, (x, y, z) => f - y / d[1] * .35 + (k.r() - .5) * .3),
    p, { rot, lamp: 'ice' }); };
  block([X, -5.5, Z], [4.3, 3.0, 3.5], .75, [0, 0, 0], .3); block([X, -4.1, Z], [3.5, 1.2, 3.0], .4, [0, .2, 0], .1);
  for (let f = 0; f < 4; f++) block([X - 1.65 + f * 1.1, -7.15, Z - .25], [1.05, 1.7, 2.9], .32, [.04 * f, 0, (f - 1.5) * .05], .62);
  block([X - 1.0, -6.3, Z - 1.95], [2.6, 1.05, 1.1], .32, [0, 0, .2], .5);
  for (let f = 0; f < 4; f++) crystal(k, [X - 1.65 + f * 1.1, -7.8, Z - .3], [(f - 1.5) * .12, -1, -.1], .48, 1.5, 'ice');
  for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; crystal(k, [X + Math.sin(a) * 1.7, -4.2, Z - Math.cos(a) * 1.5], [Math.sin(a) * .8, .75,
    -Math.cos(a) * .8], .42, 1.7 + (i & 1) * .6, 'ice'); }
  k.add('energy', '#3ab8ff', orbShape(3.4), [X, -5.8, Z], { lamp: 'iceFx' });
  k.on('icetrail'); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; k.within([X + Math.sin(a), -3.9, Z + Math.cos(a)], [PI, 0, 0],
    () => k.add('energy', '#5ad4ff', flameShape(.85, 6), [0, 0, 0], { lamp: 'trail' })); }
  k.side = 1;
}

// ───────────────────────────── poses ─────────────────────────────
// Springs: [frequency in Hz, damping (low = more swing), start value]
const SPRINGS = {
  x: [.5, .8], y: [.5, .7], z: [.7, .7], pitch: [.6, .55], yaw: [.6, .7], roll: [.6, .55], bend: [.95, .5], twist: [1, .5], lean: [.8, .5],
  headY: [1.2, .6], headX: [1.4, .5], headZ: [1, .4], jaw: [3.2, .45], brow: [3, .5], squash: [2, .3],
  aRx: [1.7, .5, .2], aRz: [1.5, .5, .2], eR: [2, .5, .4], iR: [2.8, .55, .1], aLx: [1.6, .5, .2], aLz: [1.5, .5, .2], eL: [2, .5, .4], iL: [2.8, .55, .1],
  gripR: [3, .6, .3], gripL: [3, .6, .5], ribs: [1.8, .4], rise: [1.8, .4], legs: [.8, .4], knees: [.9, .45], lagX: [1.6, .22], lagZ: [1.6, .22],
};
const REST = {
  x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, bend: .1, twist: 0, lean: 0, headY: 0, headX: 0, headZ: 0, jaw: .1, brow: .35, squash: 0,
  aRx: .22, aRz: .2, eR: .5, iR: .12, aLx: .22, aLz: .2, eL: .5, iL: .12, gripR: .45, gripL: .55, ribs: 0, rise: 0, legs: .1, knees: -.2, lagX: 0, lagZ: 0,
};
// Lights, faces and effects of one frame; every action starts from these values.
const LOOK = {
  run: 1, eyes: .8, mouth: .5, breath: 0, core: .75, coreFx: .3, crystal: .4, hatch: .5, ball: 1, ballFx: 0, ice: 0, iceGlow: .3, fly: 0, trail: 0, gone: 0,
    cold: 0, puff: 0,
  thrust: .8, hiss: 0, dead: 0, eject: 0, shake: 0, mood: .3, laugh: 0, flail: 0, lids: .12, dizzy: 0,
};
// Poses shared by a warning and the attack that follows it. u: how far into the pose.
const poses = {
  // right arm cocked high with a snowball, left arm points at the target
  throw(p, f, u) {
    p.aRx = lerp(p.aRx, 1.9, u); p.aRz = lerp(p.aRz, 1.15, u); p.eR = lerp(p.eR, 1.1, u); p.iR = lerp(p.iR, .1, u); p.aLx = lerp(p.aLx, 1.05, u);
    p.aLz = lerp(p.aLz, .35, u); p.eL = lerp(p.eL, .3, u);
    p.twist = -.3 * u; p.lean = .1 * u; p.brow = .9; p.gripR = .5; p.gripL = lerp(p.gripL, .1, u); f.mood = 1;
  },
  // left fist pulled back, right arm guards
  fist(p, f, u) {
    p.aLx = lerp(p.aLx, .25, u); p.aLz = lerp(p.aLz, 1.35, u); p.eL = lerp(p.eL, 1.5, u); p.iL = lerp(p.iL, .1, u); p.aRx = lerp(p.aRx, .75, u);
    p.aRz = lerp(p.aRz, .3, u); p.eR = lerp(p.eR, 1.0, u); p.iR = lerp(p.iR, .5, u);
    p.twist = .35 * u; p.lean = .08 * u; p.gripL = 1; p.gripR = .9; p.brow = 1; f.mood = 1;
  },
  // arms spread wide, ribs open, head back
  roar(p, f, u) {
    p.ribs = u; p.aRz = lerp(p.aRz, 1.05, u); p.aLz = lerp(p.aLz, 1.05, u); p.aRx = lerp(p.aRx, -.15, u); p.aLx = lerp(p.aLx, -.15, u);
    p.eR = lerp(p.eR, .9, u); p.eL = lerp(p.eL, .9, u);
    p.iR = p.iL = .1; p.gripR = p.gripL = lerp(.5, .15, u); p.bend = lerp(p.bend, -.22, u); p.brow = 1; f.mood = 1;
  },
  // hunches and presents the shoulders, fists on the ground
  racks(p, f, u, t) {
    p.rise = u; p.bend = lerp(p.bend, .3, Math.min(1, u * 1.5)); p.headX += .1 * u; p.aRx = p.aLx = lerp(.22, .5, u); p.aRz = p.aLz = lerp(.2, .55, u);
    p.eR = p.eL = lerp(.5, .5, u); p.iR = p.iL = .75 * u; p.gripR = p.gripL = 1;
    p.brow = .9; f.crystal = .46 + u * .3 + Math.max(0, Math.sin(t * 20)) * .25; f.hatch = Math.sin(t * 20) > 0 ? 1.8 : .3; f.mood = .7; f.laugh = .4;
  },
};
const warn = {
  fire(p, f, k, t) { poses.throw(p, f, step(k, 0, .3)); f.ballFx = seg(k, .1, .9) * .8; f.ball = 1 + .25 * step(k, .1, .8);
    p.aRz += Math.sin(t * 9) * .05 * k; f.eyes = .9 + k * .4; f.shake = k * k * .1; },
  punch(p, f, k) { poses.fist(p, f, step(k, 0, .4) * .75); f.ice = .45 * step(k, .1, .95); f.iceGlow = .35 + k * .4; f.shake = k * .1; },
  laser(p, f, k, t) { poses.roar(p, f, step(k, 0, .4) * .45); f.core = .8 + k * .4; p.jaw = .35 * k; f.breath = .35 * k; f.cold = k; f.mouth = .6 + k;
    f.shake = k * .08; },
  missiles(p, f, k, t) { poses.racks(p, f, .5 * step(k, 0, .3) + Math.sin(t * 34) * .05, t); f.hiss = k; f.shake = k * .08; },
};
const acts = {
  // Curled up and dark like a snowdrift; wakes, rises, then beats his chest with both fists and roars.
  intro(p, f, k, t) {
    const curl = 1 - step(k, .48, .6), wake = seg(k, .28, .5), roar = hump(k, .6, .68, .9, .98), beat = Math.sin(t * 12), hit = i => smooth(-.2, .5,
      i * beat), mix = (rest, tight, up) => lerp(lerp(rest, up, roar), tight, curl);
    p.y -= (1 - ease.outCubic(seg(k, 0, .45))) * 14; p.z = -roar * 1.2; p.bend = .55 * curl + lerp(p.bend, -.12, roar) * (1 - curl);
    p.headX = lerp(p.headX, .5, curl) - .28 * roar; p.jaw = .1 + roar * .85;
    p.legs = .5 * curl; p.knees = -.9 * curl - .2; p.brow = lerp(.35, .8, roar) - curl * .6;
    p.aRx = mix(p.aRx, .8, .62); p.aLx = mix(p.aLx, .8, .62); p.aRz = mix(p.aRz, .1, 1.0 - hit(1) * .75); p.aLz = mix(p.aLz, .1, 1.0 - hit(-1) * .75);
    p.eR = mix(p.eR, 1.4, .95); p.eL = mix(p.eL, 1.4, .95); p.iR = mix(p.iR, .9, .6 + hit(1) * .6); p.iL = mix(p.iL, .9, .6 + hit(-1) * .6);
    p.gripR = p.gripL = 1; p.roll += beat * .05 * roar;
    f.eyes = wake < .75 ? 0 : wake < .9 ? (Math.sin(t * 60) > 0 ? 1.5 : .1) : .8 + roar * .5; f.lids = curl > .5 ? lerp(1, .5, wake) : .1;
    f.core = .1 + wake * .6 + roar * .5; f.coreFx = wake * .3 + roar * .5; f.run = smooth(.3, .8, wake);
    f.thrust = .5 + .4 * wake; f.crystal = .12 + wake * .34 + roar * .3; f.mouth = .3 * wake + roar * 1.3; f.cold = roar; f.hiss = hump(k, .5, .56, .8, .95);
    f.laugh = roar; f.mood = .8; f.shake = roar * .3; f.ball = 0;
  },
  aim(p, f, k, t, s) { (warn[s.next] ?? warn.fire)(p, f, k, t); },
  // Every shot whips the arm down past the head; then it swings back up with a fresh snowball.
  fire(p, f, k, t, s, m) {
    const up = 1 - step(k, .96, 1), swing = m.count ? 1 - smooth(.1, .32, m.since) : 0; poses.throw(p, f, up);
    p.aRx = lerp(p.aRx, .95, swing); p.aRz = lerp(p.aRz, .3, swing); p.eR = lerp(p.eR, .15, swing); p.iR = lerp(p.iR, .35, swing);
    p.twist = lerp(p.twist, .45, swing); p.bend = lerp(p.bend, .32, swing); p.gripR = lerp(.5, 0, swing);
    p.z = -1.2 * swing + m.kick * .8; f.ball = m.count ? smooth(.14, .38, m.since) * 1.1 : 1.2; f.ballFx = f.ball * .5 * up; f.puff = m.kick;
    p.jaw = .15 + m.kick * .5; f.laugh = .5; f.shake = m.kick > .9 ? .45 : 0;
  },
  // Crystals rise out of the shoulders and leave one by one, left and right in turn.
  missiles(p, f, k, t, s, m) {
    poses.racks(p, f, step(k, 0, .1) * (1 - step(k, .97, 1)), t); f.gone = s.shots ?? Math.floor(seg(k, .2, .9) * 18); p.z = .4 * m.kick;
    p.squash = -.12 * m.kick; p.jaw = .3 + .25 * m.kick;
    f.hiss = hump(k, .05, .12, .7, .9) * .7; f.shake = m.kick > .8 ? .3 : 0;
  },
  // Ice grows around the fist (to .42), flies to the target (.55), stays to .68, melts there and a small piece grows back.
  punch(p, f, k, t, s, m) {
    const wind = hump(k, m.warned ? -.5 : 0, .25, .4, .45), jab = hump(k, .4, .46, .7, .9), out = seg(k, .42, .55), melt = step(k, .68, .77),
      again = hump(k, .8, .92, .94, 1); poses.fist(p, f, wind);
    p.aLx = lerp(p.aLx, 1.5, jab); p.aLz = lerp(p.aLz, .15, jab); p.eL = lerp(p.eL, .05, jab); p.iL = lerp(p.iL, 0, jab); p.gripL = 1;
    p.twist = lerp(p.twist, -.5, jab); p.bend += .2 * jab; p.z = -1.6 * jab; p.jaw = .2 + .5 * jab;
    f.fly = k < .78 ? Math.pow(out, 1.5) : 0; f.ice = k < .78 ? lerp(m.warned ? .45 : 0, 1, ease.outCubic(seg(k, 0, .36))) * (1 - melt) : again * .9;
    f.iceGlow = .35 + wind * .35 + f.fly * .4; f.trail = hump(k, .42, .45, .55, .62);
    f.laugh = step(k, .6, .8) * .5; f.shake = out > 0 && out < .3 ? .7 : out > .97 && k < .6 ? .3 : wind > .5 ? .12 : 0;
  },
  // Ribs open and frost gathers in the mouth (to .34), icy roar (.34 to .95).
  laser(p, f, k, t, s, m) {
    const on = hump(k, .33, .37, .93, .97), gather = seg(k, 0, .34), off = 1 - step(k, .95, 1); poses.roar(p, f, step(k, m.warned ? -.12 : 0, .16) * off);
    p.bend = lerp(p.bend, .2, on); p.headX = lerp(p.headX - .3 * gather * off, p.headX, on);
    p.jaw = lerp(.35 + gather * .25, 1.05, on) * off; p.z = on * 1.2; f.mouth = .8 + gather + on * 1.2;
    f.breath = (gather * .7 + on * .75 + Math.sin(t * 40) * .06 * on) * off; f.cold = off; f.core = .9 + gather * .4 + on * .5;
    f.coreFx = .4 + gather * .4 + on * .4;
    f.eyes = .9 + on * .5; f.laugh = on * .8; f.crystal = .46 + on * .25; f.shake = .1 * gather + .35 * on; f.ball = 0;
  },
  // Knocked back and dizzy: arms dangle, head and eyes roll, the heart is wide open.
  stagger(p, f, k, t) {
    const w = hump(k, 0, .1, .8, 1); p.z = 3.2 * w; p.pitch = .14 * w; p.roll = Math.sin(t * 1.9) * .13 * w; p.bend = lerp(-.3, -.1, step(k, .08, .3)) * w;
    p.headX = .12 * w; p.headY = Math.cos(t * 3.4) * .4 * w; p.headZ = Math.sin(t * 3.4) * .34 * w;
    p.jaw = .55 * w; p.brow = -1.1 * w; p.ribs = w * 1.1; p.legs = .3; p.knees = -.5; p.aRx = .1 + Math.sin(t * 2.6) * .15;
    p.aLx = .1 + Math.cos(t * 2.3) * .15; p.aRz = p.aLz = .42; p.eR = p.eL = .25; p.iR = p.iL = 0; p.gripR = p.gripL = .1;
    f.core = 1.2 + Math.sin(t * 9) * .4; f.coreFx = .75; f.dizzy = w; f.eyes = .75 + Math.sin(t * 23) * .12; f.lids = .3 * w;
    f.run = Math.sin(t * 31) > -.2 ? .8 : .2; f.thrust = .5 + .3 * Math.sin(t * 17); f.mood = -1; f.flail = w * .8; f.hiss = w * .7;
    f.shake = k < .15 ? .9 : 0; f.ball = 0;
  },
  // Convulsions, the king bails out at .5, then the giant goes dark and slumps like a melting snowman.
  defeat(p, f, k, t) {
    const fit = 1 - step(k, .4, .6), fall = step(k, .55, 1); p.y = -k * 1.5 - fall * fall * 6; p.pitch = -.12 * fall;
    p.roll = Math.sin(t * 7) * .08 * fit + .16 * fall; p.bend = -.25 * fit * (.6 + .4 * Math.sin(t * 9)) + .75 * fall; p.headX = -.3 * fit - .85 * fall;
    p.headZ = Math.sin(t * 11) * .25 * fit + .3 * fall; p.jaw = .5 + .3 * fit; p.brow = -1; p.ribs = 1; p.legs = .3 + fall * 1.0; p.knees = -.6 - fall * .7;
    p.gripR = p.gripL = .05; p.squash = -.12 * fall;
    p.aRx = lerp(.3 + Math.sin(t * 8) * .4 * fit, .15, fall); p.aLx = lerp(.3 + Math.cos(t * 9) * .4 * fit, .15, fall); p.aRz = p.aLz = lerp(1.1 * fit, .2,
      fall); p.eR = p.eL = .3; p.iR = p.iL = 0;
    f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.core = 1.5 * fit * (.6 + .4 * Math.sin(t * 30)) + .04; f.coreFx = fit * .9;
    f.eyes = fit * (Math.sin(t * 40) > 0 ? 1.1 : .1); f.lids = lerp(.2, .85, fall); f.dizzy = fit; f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1);
    f.thrust = fit * (.5 + .4 * Math.sin(t * 19)); f.crystal = .06 + fit * .3; f.mouth = fit; f.mood = -1; f.flail = 1; f.hiss = 1; f.shake = .5 * fit;
    f.ball = 0;
  },
};

export function createYeti() {
  const kit = buildYeti(), rig = new Rig(kit, { tex: 'panel', scale: .3, bump: 1.6 }), { group, root, b, rest } = rig,
    king = buildPilot({ skin: '#8fdc3c', suit: '#7a1fae', king: true });
  const escape = new Escape(rig, king, [0, -.3, .1], 1.55), S = new Springs(SPRINGS), { g: p, v } = S, f = {}, m = new Beats(), size = { ice: 0, ball: 0,
    R: new Float32Array(9).fill(1), L: new Float32Array(9).fill(1) };
  // steam from the back and the elbows, frosty breath, snow dust from the throwing hand and the ice fist; smoke from broken parts
  const vents = [['chest', [1.9, 7, 4.2], [.3, 1, .4], 1.4], ['chest', [-1.9, 7, 4.2], [-.3, 1, .4], 1.4], ['elR', [1.6, 0, 0], [1, .2, -.3], 1.1],
    ['elL', [-1.6, 0, 0], [-1, .2, -.3], 1.1]].map(a => rig.emitter(...a, 5));
  const breath = rig.emitter('jaw', [0, .1, -3], [0, -.1, -1], 1.7, 8), dust = rig.emitter('handR', [0, -2, 1.5], [0, -.4, -1], 1.6, 5),
    frost = rig.emitter('icefist', [0, -1.5, 0], [0, 1, 0], 2, 4);
  const smoke = { chest: ['core', [.4, .8, -.8], [0, .8, -1]], head: ['head', [.6, 3, -1], [.2, 1, 0]], cannon: ['elR', [0, -2.5, 0], [.3, 1, 0]],
    fist: ['elL', [0, -2.5, 0], [-.3, 1, 0]],
    missilesL: ['rackL', [0, .8, 0], [0, 1, 0]], missilesR: ['rackR', [0, .8, 0], [0, 1, 0]] };
  for (const n in smoke) smoke[n] = rig.emitter(...smoke[n], 1.8, 3, 1); rig.finish();

  const at = (bone, x, y, z) => rig.anchor(bone, x, y, z), part = (name, object, radius, weak = false) => ({ name, object, radius, weak }),
    [HX, HY, HZ] = HEAD, [RX, RY, RZ] = RACK, mouth = at('breath', HX, HY - 1.2, HZ - 3.2);
  const anchors = { mouth, cannon: at('snow', ARM, -6.1, 1.7), chest: at('core', CORE[0], CORE[1], CORE[2] - .9), missilesL: at('rackL', -RX - .3, RY + 1.8,
    RZ - .8), missilesR: at('rackR', RX + .3, RY + 1.8, RZ - .8),
    cockpit: at('chest', DOME[0], DOME[1] + 1, DOME[2]), fist: at('icefist', -ARM, -8.9, .2) };
  const parts = [part('chest', at('core', CORE[0], CORE[1], CORE[2] - .4), 2.1, true), part('head', at('head', HX, HY + .4, HZ - .8), 2.9),
    part('cannon', at('elR', ARM, -3.9, .1), 2.9), part('fist', at('elL', -ARM, -3.9, .1), 2.9),
    part('missilesL', at('rackL', -RX - .3, RY + 1.3, RZ), 2.2), part('missilesR', at('rackR', RX + .3, RY + 1.3, RZ), 2.2)];
  const aimAt = new V(0, 0, -60), lane = new V(), tgt = new V(), axis = new V(), idle = { action: 'idle', k: 0 }, home = new V();

  function pose(t) {
    root.position.set(v.x + m.jx, v.y + m.jy, v.z); const breathe = Math.sin(t * 1.5) * .012 + v.squash * .4;
    b.hips.rotation.set(v.pitch - v.bend * .25, v.yaw - v.twist * .3, v.roll); b.chest.rotation.set(-v.bend * .75 + m.jy * .05, v.twist * .9,
      v.lean + m.jx * .05); b.chest.scale.set(1 - breathe * .6, 1 + breathe, 1 - breathe * .9);
    b.head.scale.setScalar(BIG); b.head.position.y = rest.head.y + clamp(v.jaw, 0, 1.2) * .8; b.head.rotation.set(v.headX + v.bend * .75,
      v.headY - v.twist * .6, v.headZ - v.lean * .6); b.jaw.rotation.x = -Math.max(0, v.jaw) * .62; b.jaw.position.y = rest.jaw.y - Math.max(0, v.jaw) * .28;
      b.jaw.position.z = rest.jaw.z + Math.max(0, v.jaw) * .15;
    // fur lags behind the bodies it grows on
    const lx = v.lagX, lz = v.lagZ, w = Math.sin(t * 1.7) * .025; b.furB.rotation.set(lx * .5, 0, lz * .5 + w); b.furH.rotation.set(lx * .9 + w, 0, lz * .9);
    b.mane.rotation.set(lx * .5 - S.s.headX * .035 + w, -S.s.headY * .04, lz * .5 - S.s.headZ * .04);
    b.beard.rotation.set(lx + w * 2 - S.s.jaw * .02, 0, lz + Math.sin(t * 2.1) * .04);
    for (const [E, e] of SIDES) {
      const right = e > 0, rx = right ? v.aRx : v.aLx, rz = right ? v.aRz : v.aLz, brow = b['brow' + E], grip = right ? v.gripR : v.gripL,
        sx = right ? S.s.aRx : S.s.aLx, sz = right ? S.s.aRz : S.s.aLz, se = right ? S.s.eR : S.s.eL;
      brow.rotation.z = e * (v.brow * .3 - .06); brow.position.y = rest.browR.y - v.brow * .16 + .1; brow.position.z = rest.browR.z - Math.max(0,
        v.brow) * .08;
      b['sho' + E].rotation.set(rx * .16, 0, e * (rz * .3 - .05)); b['furS' + E].rotation.set(lx * .5 - sx * .015, 0, lz * .5 - e * sz * .02 + w);
      b['arm' + E].rotation.set(rx, 0, e * rz); b['el' + E].rotation.set(right ? v.eR : v.eL, 0, -e * (right ? v.iR : v.iL));
      b['furA' + E].rotation.set(lx * .8 - (sx + se) * .018, 0, lz * .8 - e * sz * .03 + w);
      b['hand' + E].rotation.set(right ? -.1 - v.gripR * .2 : -.1 - v.gripL * .1, 0, 0);
      for (let i = 0; i < 4; i++) { b['fA' + i + E].rotation.set(-.12 - grip * 1.35 - Math.sin(t * 1.3 + i * .6) * .05 * (1 - grip), 0,
        (i - 1.5) * .1 * e * (1 - grip)); b['fB' + i + E].rotation.x = -.2 - grip * 1.45; }
      b['thA' + E].rotation.set(-.25 - grip * .7, 0, e * (grip * .5 - .25)); b['thB' + E].rotation.set(-grip * .7, 0, e * grip * .8);
      b['leg' + E].rotation.set(v.legs + (right ? -.08 : .1), 0, e * .1 - v.roll * .4); b['shin' + E].rotation.x = v.knees - (right ? .05 : .18);
      b['foot' + E].rotation.x = .1 - v.knees * .4 - v.legs * .3; b['furL' + E].rotation.set(lx * .8 + w, 0, lz * .8);
      for (let i = 0; i < 3; i++) b['rib' + i + E].rotation.y = -e * (Math.max(0, v.ribs) * (1.75 + (i === 1 ? .15 : 0)) + .02 * Math.sin(t * 2.6 + i));
    }
  }
  // The ice fist leaves the arm for a point in rig space. Its knuckles are 5 units ahead of its bone.
  function launch(fly) {
    const g = b.icefist; g.position.copy(rest.icefist); g.quaternion.identity(); if (fly < .001) return;
    b.elL.updateWorldMatrix(true, false); b.elL.worldToLocal(rig.world(lane, home)); axis.copy(home).sub(rest.icefist).normalize();
    home.addScaledVector(axis, -5); g.position.lerp(home, fly);
    g.quaternion.setFromUnitVectors(DOWN, axis).slerp(_q2.identity(), 1 - Math.min(1, fly * 6));
  }
  function face(dt, t, lookX, lookY, br) {
    // pupils follow the target, roll when he is dizzy; eyelids blink every few seconds
    const c = t % 4.3, blink = c < .16 && f.mood < 1 ? Math.sin(c / .16 * PI) : 0;
    for (const [E, e] of SIDES) {
      const d = f.dizzy; b['eye' + E].rotation.set(lerp(lookX * .7, Math.sin(t * 7 * e) * .45, d), lerp(lookY * .8 + e * .1, Math.cos(t * 7 * e) * .45, d),
        0);
      const shut = br.head && e < 0 ? .75 : 0, l = Math.max(f.lids, blink, shut); b['blink' + E].rotation.set(lerp(1.05, -.95, l), 0,
        e * (v.brow > 0 ? v.brow * .28 : v.brow * .22));
    }
  }
  function light(dt, t, s, br) {
    const L = (n, x) => rig.setLamp(n, x), night = s.night ?? 0, on = f.run; L('run', on * (.7 + night * .3)); L('windows', on * .55);
    L('eyes', f.eyes * .62); L('glint', on * .7); L('mouth', f.mouth * .6); L('cockpit', on * .7); L('vents', .35 + f.hiss * .8); L('thrust', f.thrust);
    L('flame', f.thrust * .5); L('core', f.core * .8); L('coreFx', f.coreFx * .55); L('hatch', f.hatch * on); L('icicle', .3 - night * .06);
    L('ball', .5 + f.ballFx * .4); L('ballFx', f.ballFx * .1); for (const E of ['L', 'R']) L('crystal' + E, br['missiles' + E] ? .07 : f.crystal);
    L('ice', f.iceGlow * .72); L('iceFx', f.iceGlow * .14 * Math.min(1, size.ice)); L('trail', f.trail * .9); L('breath', f.breath * .7);
    b.coreFx.scale.setScalar(.75 + f.coreFx * .3); b.core.rotation.z = t * (.5 + v.ribs * .2);
    const g = f.thrust * (1 + Math.sin(t * 47) * .08 + Math.sin(t * 31) * .06) * (1 + S.s.y * .12); for (const n of ['fireL', 'fireR']) b[n].scale.set(1,
      Math.max(.01, g), 1);
    // ice and snow that grow, leave and grow back
    const tiny = x => Math.max(1e-3, x); size.ice = damp(size.ice, f.ice, 16, dt);
    b.icegrow.scale.setScalar(tiny(size.ice * (1 - f.fly * .36 + Math.sin(t * 30) * .015))); b.icetrail.scale.setScalar(tiny(f.trail));
    size.ball = f.ball < size.ball ? f.ball : damp(size.ball, f.ball, 14, dt); b.snow.scale.setScalar(tiny(size.ball));
    for (const [E, e] of SIDES) for (let i = 0; i < 9; i++) {
      const a = size[E], away = i < (f.gone + (e > 0 ? 1 : 0)) >> 1; a[i] = away ? 0 : damp(a[i], br['missiles' + E] ? .45 : 1, 3.5, dt);
      const h = a[i] * (1 + v.rise * .42 + Math.sin(t * 2 + i * 2) * .02); b['ice' + i + E].scale.set(tiny(a[i] * (1 + v.rise * .12)), tiny(h),
        tiny(a[i] * (1 + v.rise * .12)));
    }
    b.breath.scale.setScalar(tiny(f.breath * (1.15 + Math.sin(t * 31) * .1)));
  }
  function wear(dt, k, hp, br) {
    for (const n in smoke) {
      const on = br[n] ? 1 : 0, e = smoke[n]; rig.setBurn(n, damp(rig.getBurn(n), on * (n === 'head' ? .5 : .85), 4, dt));
      e.power = damp(e.power, on || f.dead && (n === 'chest' || n === 'head') && k > .2 ? .8 : 0, 2, dt); e.spark = on || f.dead && f.dead < .7 ? 1 : 0;
    }
    rig.setBurn('body', damp(rig.getBurn('body'), smooth(.5, 0, hp) * .25 + (f.dead ? step(k, .3, .8) * .4 : 0), 3, dt));
    for (const e of vents) e.power = damp(e.power, clamp(f.hiss) * .8, f.hiss > e.power ? 9 : 2, dt);
    breath.power = damp(breath.power, clamp(f.cold) * .9, 6, dt); dust.power = f.puff > .02 ? clamp(f.puff * 1.6) : damp(dust.power, 0, 4, dt);
    frost.power = damp(frost.power, f.ice > .2 ? .7 : 0, 5, dt);
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s);
    if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') rig.repair(); }
    rig.local(s.target ?? ZERO, tgt); aimAt.lerp(tgt, 1 - Math.exp(-6 * dt)); const lookY = clamp(Math.atan2(-aimAt.x, -aimAt.z), -.6, .6),
      lookX = clamp(Math.atan2(aimAt.y - HY, Math.hypot(aimAt.x, aimAt.z)), -.4, .4);
    // breathing hover, shared by every action
    Object.assign(p, REST); Object.assign(f, LOOK); p.x = Math.sin(t * .37) * .6; p.y = Math.sin(t * .9) * .5; p.roll = Math.sin(t * .37 + 1) * .04;
    p.pitch = Math.sin(t * .9 + 1) * .02; p.yaw = lookY * .4; p.headY = lookY * .6; p.headX = lookX; p.headZ = Math.sin(t * .55) * .06;
    p.twist = Math.sin(t * .45) * .06;
    p.bend += Math.sin(t * 1.5) * .03; p.aRx += Math.sin(t * .9 + .6) * .08; p.aLx += Math.sin(t * .9 + .2) * .08; p.aRz += Math.sin(t * 1.5) * .03;
    p.aLz += Math.sin(t * 1.5) * .03; p.legs += Math.sin(t * .9 - .7) * .06; p.jaw += Math.max(0, Math.sin(t * .8)) * .1;
    f.core += .14 * Math.sin(t * 2.6); f.cold = Math.max(0, Math.sin(t * .8) - .75) * 2.4; f.crystal += .04 * Math.sin(t * 2); f.ball = 0;
    acts[a]?.(p, f, k, t, s, m); if (hp < .35) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .15; f.hiss += .25; }
    p.lagX = clamp(S.s.z * .05 + S.s.bend * .12 - S.s.y * .02, -.45, .45); p.lagZ = clamp(-S.s.x * .06 - S.s.roll * .3 - S.s.lean * .2, -.4, .4); S.step(dt);
    m.shiver(dt, t, f.shake, s.hurt ?? 0);
    pose(t); launch(f.fly); face(dt, t, lookX, lookY, br); light(dt, t, s, br); wear(dt, k, hp, br);
    posePilot(king, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .37) + v.twist, look: lookY * .5, flail: f.flail }); escape.update(dt, t, f.eject);
    rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + king.tris };
}
