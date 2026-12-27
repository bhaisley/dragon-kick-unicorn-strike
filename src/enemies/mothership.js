// The Octopus King's Mothership: a robot octopus the size of a castle, with a flying saucer around its waist, the king in
// a glass dome on its forehead and eight tentacles. It is the last boss of the game.
//
// Built like the bosses in bosses.js: parts on bones, one mesh per material. The tentacles are not a chain of bones: their
// bones lie side by side on the hull, and every frame a smooth curve is computed for each arm and its bones are laid along it.
// So an arm can wave, curl, aim, go limp or stretch far out to the players without any joint popping.
//
// Arms: 0 front right (cannon), 1 front left (claw, the slam), 2 and 3 upper (missile pods), 4 and 5 sides, 6 and 7 back.
import * as THREE from '../../vendor/three.js';
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import {
  AMBER, Beats, CYAN, DARK, Escape, FRONT, GOLD, GUN, Kit, NONE, PI, Rig, SIDES, STEEL, Springs, V, ZERO, ball, blade, bolts, box, buildPilot, flameShape,
  hump, lathe, lights, orbShape, parachute, posePilot, seg, step, thruster, torus,
} from './bosskit.js';

const ROYAL = '#5b1cc0', VIOLET = '#7a34ea', DEEP = '#32107c', NIGHT = '#1f0c52', MAGENTA = '#cc1c98', PINK = '#ff5cb0', LILAC = '#b592ff', LAMP = '#ffd27a';

// ───────────────────────────── the hull ─────────────────────────────
// Outline of the mantle from the saucer ring to the top: [radius, y]
const OUTLINE = [[5.1, -2.9], [5.5, -1.4], [5.92, .6], [6.1, 2.5], [5.85, 4.3], [5.1, 6], [3.85, 7.4], [2.1, 8.35], [.02, 8.65]];
const outline = (() => {
  const c = new THREE.CatmullRomCurve3(OUTLINE.map(([r, y]) => new V(r, y, 0))), n = 80, list = [];
  for (let i = 0; i <= n; i++) { const p = c.getPoint(i / n), t = c.getTangent(i / n); list.push([p.x, p.y, t.y, -t.x]); } return list;
})();
// Point on the mantle: a = angle from the front (to +x), y = height, h = distance above the surface
const skin = (a, y, h = 0) => {
  let i = 0; while (i < outline.length - 2 && outline[i + 1][1] < y) i++; const p = outline[i], q = outline[i + 1], t = clamp((y - p[1]) / (q[1] - p[1] || 1)),
    r = lerp(p[0], q[0], t) + lerp(p[2], q[2], t) * h, z = -Math.cos(a) * r;
  return [Math.sin(a) * r, y + lerp(p[3], q[3], t) * h, z > 0 ? z * 1.1 : z];
};
// Curved, bevelled armour panel lying on the mantle
const armour = (k, color, a0, a1, y0, y1, d, o = {}) => {
  const W = (a1 - a0) * 5.4, H = y1 - y0;
  return k.add(o.mat ?? 'paint', color, box(W, H, d, o.c ?? .1, { seg: [o.nx ?? Math.max(2, Math.round(W / 1.05)), o.ny ?? Math.max(1, Math.round(H / 1.05)),
    1], edge: !!o.edge })
    .deform((x, y, z) => skin(lerp(a0, a1, x / W + .5), lerp(y0, y1, y / H + .5), (o.h ?? 0) + d / 2 - z)), [0, 0, 0], { tone: .1, ...o });
};
// Frame standing on the mantle: -z looks outwards
const standing = (k, a, y, h, fn) => {
  const p = skin(a, y, h), q = skin(a, y, h + .1); k.within(p, [Math.atan2(q[1] - p[1], Math.hypot(q[0] - p[0], q[2] - p[2])), -a, 0], fn);
};

const DOME = [0, 6.22, -4.2], TILT = -.98, DOME_R = 2.75;                    // the king's glass dome and where it looks
const EYE = [2.72, 2.1, -5.36], EYE_R = 1.75, MOUTH = [0, -.78, -6.1];
const COLUMNS = [.7, 1.31, 1.92, 2.53, PI];                                  // edges of the mantle's armour panels

function buildHull(k) {
  k.bone('hull', null, 0, 0, 0); k.bone('ring', 'hull', 0, -2.95, 0); k.bone('seat', 'hull', 0, 4.95, -4.2); k.bone('chute', null, 0, 0, 0);
  k.on('hull', 'body');
  // ── inner shell with the hollow for the cockpit ──
  const n = new V(0, Math.cos(TILT), Math.sin(TILT)), C = new V(...DOME), q = new V(), hollow = p => {
    q.set(...p).sub(C); const l = q.dot(n); q.addScaledVector(n, -l); return p[1] > 3 && p[2] < 0 && q.lengthSq() < DOME_R ** 2 ? q : null;
  };
  const shell = lathe(outline.filter((_, i) => i % 3 === 0 || i > 78), 48); shell.c = [];
  const wasIn = []; for (let i = 0; i < shell.p.length; i += 3) wasIn.push(!!hollow([shell.p[i], shell.p[i + 1], shell.p[i + 2]]));
  shell.deform((x, y, z) => {
    if (z > 0) return [x, y, z * 1.1]; const o = hollow([x, y, z]); if (!o) return [x, y, z];
    const e = Math.sqrt(DOME_R ** 2 - o.lengthSq()); o.addScaledVector(n, -e).add(C); return o.toArray();
  });
  const c1 = new THREE.Color(NIGHT), c2 = new THREE.Color('#3a1a86'); for (const w of wasIn) shell.c.push(...(w ? c2 : c1).toArray());
  k.add('paint', NIGHT, shell);
  // ── armour in rows; the front column is the face ──
  const rows = [[-2.55, .05, ROYAL], [.2, 3.3, VIOLET], [4.35, 6.15, ROYAL], [6.3, 7.75, VIOLET]];
  k.both((S, s) => {
    for (let c = 0; c < 4; c++) rows.forEach(([y0, y1, color], r) => {
      if (r === 2 && c === 1) k.armour('plate' + S, 'hull', s * 5, 5.4, -1.3, s > 0 ? .5 : .3); else k.on('hull', 'body');
      const g = .035 + r * .008; armour(k, r === 1 && c & 1 ? MAGENTA : color, COLUMNS[c] + g, COLUMNS[c + 1] - g, y0, y1, .3,
        { edge: r % 2 ? LILAC : null, rim: .09, c: .12 });
    });
    k.on('hull', 'body');
    // gold ribs from the saucer to the crown
    for (let c = 0; c < 4; c++) k.pipe('metal', GOLD, [...Array(13)].map((_, i) => skin(COLUMNS[c], lerp(c ? -2.6 : -2.4, c ? 8 : 3.6, i / 12), .24)),
      c ? .13 : .15, { n: 12, sides: 5 });
    // band of tiny windows between the rows
    for (let c = 0; c < 4; c++) for (let j = 0; j < 7; j++) for (const y of [3.62, 3.98]) {
      const a = lerp(COLUMNS[c] + .07, COLUMNS[c + 1] - .07, j / 6);
      standing(k, a, y, .05, () => k.bar('glow', (j * 7 + c * 3 + (y > 3.7)) % 5 ? LAMP : CYAN, [0, 0, 0], [.26, .25, .1], { lamp: 'windows', blink: true }));
    }
    for (const y of [3.42, 4.2]) k.add('metal', GOLD, box(12.6, .11, .16, 0, { seg: [22, 1, 1] }).deform((x, yy, z) => skin(lerp(.7, PI, x / 12.6 + .5),
      y + yy, .1 - z)));
    // round octopus spots
    for (const [a, y, r] of [[1.0, 5.3, .78], [1.02, 7.0, .5], [1.62, 1.8, .95], [2.25, 5.2, .8], [2.2, 1.1, .6], [1.6, 6.95, .6], [2.85, 2.2, .9],
      [1.03, -1.4, .55]])
      standing(k, a, y, .24, () => {
        k.lathe('smooth', PINK, [[0, -.26], [r * .55, -.21], [r * .95, .04]], [0, 0, 0], { rot: FRONT, sides: 14 });
        k.lathe('metal', GOLD, [[r * .94, -.06], [r * 1.12, -.08], [r * 1.18, .1]], [0, 0, 0], { rot: FRONT, sides: 14 });
      });
    // face: cheeks, blush and little lights
    armour(k, VIOLET, .025, .665, -2.55, 3.55, .34, { ny: 8, nx: 4, edge: LILAC, rim: .08 });
    standing(k, .62, -.55, .36, () => {
      k.lathe('smooth', PINK, [[0, -.34], [.45, -.3], [.8, -.12], [.9, .1]], [0, 0, 0], { rot: FRONT, sides: 18, s: [1.12, .82, 1] });
      lights(k, [-.28, 0, -.33], [.28, 0, 0], 3, [.13, .13, .06], '#fff0c0', 'run');
    });
    bolts(k, GOLD, [.12, .5].flatMap(a => [3.2, -2.2].map(y => skin(a, y, .34))), .11);
  });
  k.pipe('metal', GOLD, [...Array(13)].map((_, i) => skin(PI, lerp(-2.6, 8, i / 12), .24)), .13, { n: 12, sides: 5 });
  // ── cockpit: collar, throne, console ──
  k.on('hull', 'head');
  k.within(DOME, [TILT, 0, 0], () => {
    k.lathe('paint', MAGENTA, [[2.5, -.3], [2.55, .12], [2.78, .22], [3.06, .08], [3.25, -.4], [3.45, -1.5]], [0, 0, 0], { sides: 36 });
    k.add('metal', GOLD, torus(2.62, .17, 32, 5), [0, .22, 0]); k.add('metal', GOLD, torus(3.2, .1, 32, 5), [0, -.22, 0]);
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * TAU; k.ball('glow', i & 1 ? CYAN : LAMP, [Math.sin(a) * 2.92, .2, Math.cos(a) * 2.92], .14,
        { lamp: 'chase' + i % 4, sides: 6, rings: 4 });
    }
    k.add('glow', '#ff9ae8', torus(2.42, .06, 32, 4), [0, .02, 0], { lamp: 'cockpit' });
  }, 1.1);
  k.ball('glow', '#ff2f8f', [0, 6.15, -2.75], 1.62, { s: [1, 1.3, .42], sides: 16, rings: 8, lamp: 'cockpit', power: .42, tone: 0 });
    k.add('metal', GOLD, torus(1.62, .14, 22, 5), [0, 6.15, -2.8], { rot: FRONT, s: [1, 1, 1.3] });
  k.box('panel', GUN, [0, 4.25, -5.35], [2.6, .5, .7], { c: .12, rot: [-.5, 0, 0] });
  lights(k, [-.9, 4.55, -5.35], [.3, 0, 0], 7, [.17, .1, .17], CYAN, 'cockpit');
  const up = [0, DOME[1] - Math.sin(TILT) * 2.6, DOME[2] + Math.cos(TILT) * 2.6]; k.bone('lid', 'hull', ...up); k.on('lid');
  k.within(DOME, [TILT, 0, 0], () => {
    k.add('glass', '#ffffff', ball(2.5, 28, 12, .5, 1)); k.add('metal', GOLD, torus(2.5, .09, 32, 5), [0, .34, 0]);
  }, 1.1);
  // ── belly below the saucer, engine and tentacle sockets ──
  k.on('hull', 'body');
  k.lathe('panel', '#4a3a86', [[5.1, -2.8], [5.35, -3.3], [5.1, -4.1], [4.1, -5.1], [2.6, -5.7], [1.7, -5.9]], [0, 0, 0], { sides: 40 });
  k.add('metal', GOLD, torus(3.1, .16, 26, 5), [0, -5.55, 0]); k.add('glow', '#ff5ad0', torus(2.3, .12, 26, 5), [0, -5.82, 0], { lamp: 'run' });
  thruster(k, [0, -6.5, 0], 1.6); k.bone('fireC', 'hull', 0, -7.6, 0); k.on('fireC');
  k.add('energy', '#b04aff', flameShape(1.35, 7.5), [0, -7.6, 0], { lamp: 'flame' }); k.add('energy', '#ffd0ff', flameShape(.7, 4.2), [0, -7.6, 0],
    { lamp: 'flame' });
  k.bone('fire', 'hull', 0, -4.95, 0);
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2, x = Math.sin(a) * 6.15, z = -Math.cos(a) * 6.15; k.on('hull');
    k.lathe('paint', MAGENTA, [[.55, .75], [1.0, .5], [1.05, 0], [.8, -.2]], [x, -4.05, z], { sides: 16 });
    thruster(k, [x, -4.35, z], .72, { glow: '#ff8ae8' }); k.on('fire');
    k.add('energy', '#c050ff', flameShape(.6, 3.8), [x, -4.95, z], { lamp: 'flame' }); k.add('energy', '#ffd8ff', flameShape(.32, 2.1), [x, -4.95, z],
      { lamp: 'flame' });
  }
  buildRing(k); buildEyes(k); buildMouth(k); buildCrown(k);
}

// Flying saucer around the waist. It turns, so every light and plate on it is seen in turn.
function buildRing(k) {
  k.on('ring', 'body'); const at = [0, -2.95, 0], N = 16;
  k.lathe('panel', '#4a3a86', [[5.1, .3], [5.5, .42], [7.2, 0], [7.5, -.3], [7.1, -.62], [5.7, -.7], [5.1, -.5]], at, { sides: 64 });
  for (let i = 0; i < N; i++) {
    const g = .025, o = { arc: TAU / N - g * 2, start: i / N * TAU + g, sides: 4 }, c = i & 1 ? MAGENTA : ROYAL;
    k.lathe('paint', c, [[5.62, .4], [5.68, .56], [5.85, .6], [6.95, .3], [7.1, .22], [7.14, .04]], at, o);
    k.lathe('paint', i & 1 ? ROYAL : DEEP, [[7.1, -.6], [6.95, -.74], [6.0, -.82], [5.8, -.78], [5.75, -.66]], at, o);
    for (let j = 0; j < 4; j++) {
      const a = (i + (j + 1) / 5) / N * TAU; k.within(at, [0, a, 0], () => k.bar('glow', LAMP, [0, .47, 6.4], [.3, .12, .2],
        { lamp: 'windows', blink: true, rot: [.27, 0, 0] }));
    }
  }
  k.add('metal', GOLD, torus(7.46, .27, 48, 5), [0, -3.22, 0]); k.add('metal', GOLD, torus(5.5, .14, 38, 5), [0, -2.42, 0]);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * TAU, p = [Math.sin(a) * 7.68, -3.22, Math.cos(a) * 7.68];
    k.lathe('metal', GUN, [[.2, 0], [.34, .02], [.3, .16], [.2, .16]], p, { rot: [PI / 2, 0, -a], sides: 8 });
    k.ball('glow', i % 2 ? '#ffb02a' : CYAN, p, .27, { lamp: 'chase' + i % 4, sides: 7, rings: 4 });
  }
  k.add('glow', '#ff5ad0', torus(6.45, .1, 51, 5), [0, -3.78, 0], { lamp: 'run' });
}

// Big round eyes: socket, glowing ball, iris and pupil that turn, an eyelid and a brow.
function buildEyes(k) {
  k.both((S, s) => {
    const [x, y, z] = EYE, oval = [1, 1.1, 1]; k.on('hull', 'head');
    k.within(EYE, [.03, -.37, 0], () => {
      k.lathe('paint', NIGHT, [[1.5, -.05], [1.95, -.42], [2.2, -.38], [2.42, .1], [2.65, 1.9]], [0, 0, 0], { rot: FRONT, sides: 32, s: [1, 1, 1.1] });
      k.add('metal', GOLD, torus(2.12, .16, 29, 5), [0, 0, -.4], { rot: FRONT, s: [1, 1, 1.1] });
      k.ball('glow', '#5af2ff', [0, 0, 0], EYE_R, { sides: 24, rings: 12, s: oval, lamp: 'eyes' + S, tone: 0 });
    });
    k.bone('pupil' + S, 'hull', x * s, y, z); k.on('pupil' + S);
    k.within(EYE, [.03, -.37, 0], () => {
      const cap = (mat, c, r, to, o) => k.add(mat, c, ball(r, 22, 4, 0, to), [0, 0, 0], { rot: FRONT, s: [1, 1, 1.1], tone: 0, ...o });
      cap('glow', '#0a5cff', EYE_R + .06, .29, { lamp: 'eyes' + S }); cap('smooth', '#12062e', EYE_R + .1, .2);
      k.ball('glow', '#ffffff', [-.42, .66, -1.66], .27, { lamp: 'glint', sides: 12, rings: 6, tone: 0, s: [1, 1, .6] });
        k.ball('glow', '#ffffff', [.42, -.42, -1.76], .13, { lamp: 'glint', sides: 8, rings: 5, tone: 0 });
    });
    k.bone('eyelid' + S, 'hull', x * s, y, z); k.on('eyelid' + S);
    k.within(EYE, [0, -.37, 0], () => {
      k.add('smooth', VIOLET, ball(EYE_R + .22, 24, 7, .5, 1), [0, 0, 0], { s: oval, tone: 0 });
      k.add('smooth', PINK, torus(EYE_R + .19, .11, 26, 5), [0, 0, 0]);
    });
    k.bone('brow' + S, 'hull', x * s, y + 2.05, z - 1.35); k.on('brow' + S);
    k.within([x, y + 2.05, z - 1.35], [-.1, -.3, 0], () => {
      k.plate('paint', MAGENTA, blade([[-1.75, -.42, .3], [-.7, .02, .48], [.7, .16, .42], [1.95, -.18, .12]], 5), .75, [0, 0, 0],
        { c: .2, edge: GOLD, rim: .16 });
    });
  });
}

// Round mouth with a glowing reactor inside. Eight petals cover its rim and fold open like a flower.
function buildMouth(k) {
  const [x, y, z] = MOUTH; k.on('hull', 'chest');
  k.lathe('paint', NIGHT, [[1.3, .9], [1.5, -.1], [1.78, -.42], [2.02, -.3], [2.2, .3], [2.45, 1.7]], MOUTH, { rot: FRONT, sides: 32 });
  k.add('metal', GOLD, torus(1.78, .2, 29, 5), [x, y, z - .32], { rot: FRONT });
  k.lathe('metal', DARK, [[1.5, -.1], [1.4, 1.0], [0, 1.2]], MOUTH, { rot: FRONT, sides: 24, flip: true });
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; k.ball('glow', AMBER, [Math.sin(a) * 2.06, y + Math.cos(a) * 2.06, z - .2], .11,
    { lamp: 'run', sides: 6, rings: 4 }); }
  k.bone('core', 'hull', x, y, z + .3); k.on('core');
  k.ball('glow', '#ff7a12', [x, y, z + .3], .95, { lamp: 'core', sides: 20, rings: 12 });
    k.ball('glow', '#fff0a0', [x, y, z - .32], .46, { lamp: 'core', sides: 14, rings: 8 });
  k.add('metal', GOLD, torus(1.02, .09, 19, 5), [x, y, z + .3], { rot: FRONT });
  for (let i = 0; i < 6; i++) k.within([x, y, z + .3], [0, 0, i / 6 * TAU], () => k.box('metal', GOLD, [0, 1.12, -.1], [.2, .3, .3], { c: .05 }));
  k.bone('coreFx', 'hull', x, y, z - .5); k.on('coreFx'); k.add('energy', '#ff7a1a', orbShape(1.5), [x, y, z - .5], { lamp: 'coreFx' });
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU, px = Math.sin(a) * 1.55, py = Math.cos(a) * 1.55; k.bone('petal' + i, 'hull', x + px, y + py, z - .35); k.on('petal' + i);
    k.within([x + px, y + py, z - .4], [0, 0, -a], () => {
      k.plate('paint', i & 1 ? MAGENTA : PINK, [[-.56, .06], [.56, .06], [.3, -.72], [0, -.92], [-.3, -.72]], .22, [0, 0, 0],
        { c: .06, edge: GOLD, rot: [-.2, 0, 0] });
      k.plate('glow', '#ff8a2a', [[-.36, -.05], [.36, -.05], [0, -.68]], .06, [0, 0, .14], { c: .01, lamp: 'core', power: .5, rot: [-.2, 0, 0] });
    });
  }
}

// The giant crown. It tumbles off when the ship is beaten.
function buildCrown(k) {
  k.armour('crown', 'hull', 0, 8.25, .7, -1); k.on('crown', 'body');
  k.within([0, 8.3, .7], [.06, 0, 0], () => {
    k.lathe('metal', GOLD, [[2.5, -.35], [2.78, -.3], [2.86, -.1], [2.74, .02], [2.8, .75], [2.95, .9], [2.72, 1.08], [2.5, 1.0]], [0, 0, 0], { sides: 32 });
    k.lathe('cloth', '#e0205a', [[2.55, .7], [2.5, 1.3], [1.9, 1.95], [1.0, 2.3], [0, 2.35]], [0, 0, 0], { sides: 24 });
    for (let i = 0; i < 8; i++) k.within([0, 0, 0], [0, (i + .5) / 8 * TAU, 0], () => {
      k.plate('metal', GOLD, [[-.98, 0], [.98, 0], [.62, .75], [.26, 1.7], [0, 2.35], [-.26, 1.7], [-.62, .75]], .34, [0, .95, -2.72],
        { c: .11, rot: [-.16, 0, 0] });
      k.ball('smooth', i & 1 ? '#ff2f6a' : '#2fb8ff', [0, 3.42, -3.13], .44, { sides: 10, rings: 6 });
      k.ball('glow', i & 1 ? '#40e8ff' : '#ff4fa0', [0, .4, -2.86], .27, { lamp: 'jewel', sides: 9, rings: 5, s: [1.1, 1, .6] });
      k.ball('glow', '#ff4fa0', [0, 1.6, -3.02], .2, { lamp: 'jewel', sides: 8, rings: 5, s: [1, 1.4, .6] });
    });
  });
}

// ───────────────────────────── the arms ─────────────────────────────
const JOINTS = 9, CUFFS = 14, LINK = 1.52, ROOT_R = 4.25, ROOT_Y = -4.1, BEND = .64;
const KIND = [0, 0, 1, 1, 2, 2, 3, 3], ANGLE = [.44, 1.18, 1.98, 2.72], GIRTH = [1.12, 1, .95, .95];
const girth = (kind, u) => GIRTH[kind] * lerp(1.22, .6, u ** .85);
const rootOf = kind => [Math.sin(ANGLE[kind]) * ROOT_R, ROOT_Y, -Math.cos(ANGLE[kind]) * ROOT_R];
const mixed = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

// Every arm is modelled hanging straight down from its socket: +z is its back, -z the side with the suction cups.
function buildArm(k, kind, s) {
  const j = kind * 2 + (s > 0 ? 0 : 1), [X, Y, Z] = rootOf(kind), name = i => `a${j}_${Math.min(i, JOINTS - 1)}`, L = LINK, end = Y - JOINTS * L;
  k.on('hull', 'body'); const out = [X * 1.02, Y + .1, Z * 1.02];
  k.ball('paint', DEEP, out, 1.62, { sides: 12, rings: 5 }); k.add('metal', GOLD, torus(1.5, .17, 14, 4), [out[0], out[1] - .55, out[2]]);
  for (let i = 0; i < JOINTS; i++) k.bone(name(i), 'hull', X * s, Y - i * L, Z);
  const along = (x, y) => { const q = clamp((Y - y) / L, 0, JOINTS - .01), i = Math.floor(q); return i >= JOINTS - 1 ? [name(i), name(i), 0] : [name(i),
    name(i + 1), q - i]; };
  // soft inner tube: stretches when the arm shoots out
  const prof = []; for (let i = 0; i <= JOINTS * 2; i++) prof.push([girth(kind, i / JOINTS / 2) * (i & 1 ? .94 : .86), -i * L / 2]);
  k.on(name(0)); k.lathe('smooth', '#c23a86', prof, [X, Y, Z], { sides: 8, skin: along });
  const hurt = { 0: s > 0 ? 'cannon' : 'fist', 1: s > 0 ? 'missilesR' : 'missilesL' }[kind] ?? 'body', h = JOINTS * L / CUFFS;
  for (let i = 0; i < CUFFS; i++) {
    const u = i / CUFFS, r = girth(kind, u), y = Y - i * h, c = mixed(mixed(ROYAL, VIOLET, Math.min(1, u * 2)), MAGENTA, clamp(u * 1.7 - .55)),
      bones = along(0, y - h * .5),
      o = { sides: 10, arc: 4.3, start: -2.15, skin: () => bones };
    k.on(name(0), u > .7 ? hurt : 'body');
    k.lathe('paint', c, [[r * 1.0, .02], [r * 1.12, -.12], [r * 1.2, -h * 1.0]], [X, y, Z], o);
    k.lathe('metal', GOLD, [[r * 1.18, -h * .9], [r * 1.27, -h * 1.0], [r * 1.0, -h * 1.14]], [X, y, Z], o);
    // suction cup
    const R = r * .6, at = [X, y - h * .55, Z - r * .9], q = { rot: FRONT, skin: o.skin };
    k.lathe('smooth', '#f0559f', [[R * .66, -.04], [R * .9, -.2], [R * 1.1, .16]], at, { ...q, sides: 9 });
    k.lathe('glow', '#38f0ff', [[0, -.07], [R * .74, -.05]], at, { ...q, sides: 8, lamp: 'cup' + Math.floor(u * JOINTS) });
  }
  k.on(name(JOINTS - 1), hurt);
  k.within([X, end, Z], null, () => [s > 0 ? cannonTip : clawTip, podTip, pincer, pincer][kind](k, [X * s, end, Z], name(JOINTS - 1), s,
    S => S + (s > 0 ? 'R' : 'L')));
}

// Cannon: fat barrel with glowing coils and a wide golden bell
function cannonTip(k, [x, y, z], bone) {
  k.lathe('metal', GOLD, [[.7, .5], [.98, .35], [1.05, .1], [.9, 0]], [0, 0, 0], { sides: 22 });
  k.bone('barrel', bone, x, y, z); k.on('barrel', 'cannon');
  k.lathe('paint', ROYAL, [[.7, .1], [1.2, -.05], [1.38, -.4], [1.38, -1.0], [1.15, -1.25]], [0, 0, 0], { sides: 24 });
  k.lathe('metal', DARK, [[.95, -1.1], [.95, -2.7]], [0, 0, 0], { sides: 18 });
  for (let i = 0; i < 3; i++) {
    k.add('glow', '#ff5a1e', torus(1.0, .14, 18, 5), [0, -1.4 - i * .46, 0], { lamp: 'coil' + i });
    k.lathe('metal', i & 1 ? GOLD : STEEL, [[.95, .1], [1.2, .07], [1.2, -.07], [.95, -.1]], [0, -1.63 - i * .46, 0], { sides: 22 });
  }
  for (let i = 0; i < 4; i++) k.within([0, 0, 0], [0, i * PI / 2 + PI / 4, 0], () => k.box('paint', MAGENTA, [0, -1.65, -1.28], [.62, 2.3, .34],
    { c: .13, edge: GOLD, rim: .1 }));
  k.lathe('paint', MAGENTA, [[1.0, -2.45], [1.35, -2.6], [1.72, -3.2], [1.82, -3.6]], [0, 0, 0], { sides: 26 });
  k.lathe('metal', GOLD, [[1.78, -3.5], [1.98, -3.6], [1.98, -3.85], [1.78, -3.95], [1.6, -3.88]], [0, 0, 0], { sides: 26 });
  k.lathe('smooth', '#ff9a2e', [[1.62, -3.9], [1.45, -3.5], [1.12, -3.02]], [0, 0, 0], { sides: 22, flip: true });
  k.lathe('glow', '#ff6a1e', [[1.12, 0], [0, .15]], [0, -3.05, 0], { lamp: 'muzzle', sides: 18, flip: true });
  for (let i = 0; i < 8; i++) k.within([0, 0, 0], [0, i / 8 * TAU, 0], () => k.ball('glow', '#ffc23a', [0, -3.3, -1.8], .15,
    { lamp: 'muzzle', sides: 6, rings: 4 }));
  k.bone('charge', 'barrel', x, y - 4.1, z); k.on('charge'); k.add('energy', '#ff4a1e', orbShape(1.5), [0, -4.1, 0], { lamp: 'charge' });
  k.add('energy', '#ffc060', orbShape(.8), [0, -4.1, 0], { lamp: 'charge' });
}
// Claw: four fat fingers around a glowing palm; closed it is the fist of the slam
function clawTip(k, [x, y, z], bone, s) {
  k.lathe('metal', GOLD, [[.7, .5], [1.0, .35], [1.1, .1], [.95, -.05]], [0, 0, 0], { sides: 22 });
  k.lathe('paint', ROYAL, [[.8, .05], [1.35, -.15], [1.6, -.6], [1.55, -1.0], [1.2, -1.25], [0, -1.3]], [0, 0, 0], { sides: 24 });
  k.add('metal', GOLD, torus(1.56, .13, 21, 5), [0, -.75, 0]);
  k.ball('glow', '#ff3a2a', [0, -1.35, 0], .95, { lamp: 'fist', sides: 18, rings: 10 });
  for (let i = 0; i < 8; i++) k.within([0, 0, 0], [0, i / 8 * TAU, 0], () => k.ball('glow', '#ff5a3a', [0, -.42, -1.52], .14,
    { lamp: 'fist', sides: 6, rings: 4 }));
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) / 4 * TAU; k.bone('claw' + i, bone, x + Math.sin(a) * 1.15 * s, y - .85, z + Math.cos(a) * 1.15); k.on('claw' + i);
    k.within([0, 0, 0], [0, a, 0], () => {
      k.ball('metal', GOLD, [0, -.85, 1.2], .56, { sides: 11, rings: 6 });
      k.pipe('paint', MAGENTA, [[0, -.85, 1.2], [0, -1.6, 1.85], [0, -2.5, 1.95]], t => .5 + .1 * Math.sin(t * PI), { sides: 9, n: 5 });
      k.ball('metal', GOLD, [0, -2.55, 1.95], .56, { sides: 11, rings: 6 });
      k.pipe('smooth', '#ffc84a', [[0, -2.55, 1.95], [0, -3.3, 1.65], [0, -3.95, .85]], t => .5 * (1 - t) ** .7 + .05, { sides: 9, n: 6 });
      k.box('metal', GOLD, [0, -1.75, 2.42], [.34, .9, .2], { c: .07, rot: [.15, 0, 0] });
    });
  }
  k.bone('fistFx', bone, x, y - 1.8, z); k.on('fistFx'); k.add('energy', '#ff3a1a', orbShape(2.1), [0, -1.8, 0], { lamp: 'fistFx' });
}
// Missile pod: a drum with seven rockets behind four doors that close to a round nose
function podTip(k, [x, y, z], bone, s, N) {
  const part = N('missiles'), front = -2.1;
  k.lathe('metal', GOLD, [[.65, .5], [.9, .35], [1.0, .1], [.9, 0]], [0, 0, 0], { sides: 22 });
  k.lathe('paint', ROYAL, [[.8, .08], [1.35, -.2], [1.6, -.6], [1.64, front]], [0, 0, 0], { sides: 26 });
  k.lathe('metal', GOLD, [[1.6, front + .25], [1.78, front + .22], [1.78, front - .04], [1.5, front - .06], [1.48, front + .3]], [0, 0, 0], { sides: 26 });
  k.lathe('metal', DARK, [[1.5, front], [1.46, front + .35], [0, front + .35]], [0, 0, 0], { sides: 22, flip: true });
  for (let i = 0; i < 4; i++) k.within([0, 0, 0], [0, i * PI / 2, 0], () => {
    k.box('paint', MAGENTA, [0, -1.15, -1.6], [.8, 1.35, .3], { c: .12, edge: GOLD, rim: .09 }); lights(k, [0, -1.5, -1.76], [0, .32, 0], 3, [.34, .14, .06],
      '#ff5a3a', 'hatch');
  });
  const holes = [[0, 0], ...[...Array(6)].map((_, i) => [Math.sin(i / 6 * TAU) * .94, Math.cos(i / 6 * TAU) * .94])];
  for (const [a, b] of holes) k.lathe('glow', '#ff7a2a', [[.44, 0], [.3, -.05]], [a, front + .3, b], { sides: 9, lamp: 'hatch' });
  k.bone(N('rockets'), bone, x, y + front, z); k.on(N('rockets'));
  for (const [a, b] of holes) k.lathe('smooth', '#ff3b2f', [[.29, .1], [.27, -.12], [.17, -.4], [0, -.56]], [a, front, b], { sides: 9 });
  for (const [a, b] of holes) k.lathe('smooth', '#ffdf9a', [[.3, .16], [.33, 0]], [a, front, b], { sides: 9 });
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) / 4 * TAU, o = { arc: PI / 2 - .05, start: a - PI / 4 + .025, sides: 7, s: [1, .9, 1] };
    k.bone(N('door' + i), bone, x + Math.sin(a) * 1.66 * s, y + front, z + Math.cos(a) * 1.66); k.on(N('door' + i));
    k.add('paint', i & 1 ? MAGENTA : VIOLET, lathe([...Array(6)].map((_, q) => [Math.cos(q / 5 * PI / 2) * 1.68, -Math.sin(q / 5 * PI / 2) * 1.68]), 7, o),
      [0, front, 0], { s: o.s });
    k.add('smooth', i & 1 ? PINK : '#ff9a4a', lathe([...Array(5)].map((_, q) => [Math.cos(q / 4 * PI / 2) * 1.58, -Math.sin(q / 4 * PI / 2) * 1.58]), 7,
      { ...o, flip: true }), [0, front, 0], { s: o.s });
    k.within([0, front, 0], [0, a, 0], () => {
      k.box('metal', GOLD, [0, -.18, 1.68], [.8, .3, .24], { c: .06 });
      k.pipe('metal', GOLD, [...Array(6)].map((_, q) => { const e = lerp(.12, .97, q / 5) * PI / 2; return [0, -Math.sin(e) * 1.55, Math.cos(e) * 1.72]; }),
        .07, { sides: 5, n: 8 });
    });
  }
  return part;
}
// Three-fingered pincer around a small lamp, for the arms that only wave
function pincer(k) {
  k.lathe('metal', GOLD, [[.6, .4], [.85, .3], [.9, .05], [.75, -.1]], [0, 0, 0], { sides: 18 });
  k.ball('paint', MAGENTA, [0, -.35, 0], .92, { sides: 12, rings: 7 }); k.ball('glow', '#ffb02a', [0, -1.0, 0], .5, { lamp: 'run', sides: 10, rings: 6 });
  for (let i = 0; i < 3; i++) k.within([0, 0, 0], [0, i / 3 * TAU + PI, 0], () => {
    k.pipe('smooth', '#ffc84a', [[0, -.5, .7], [0, -1.2, 1.25], [0, -1.95, 1.0], [0, -2.4, .4]], t => .36 * (1 - t) ** .6 + .05, { sides: 6, n: 5 });
    k.ball('metal', GOLD, [0, -.55, .78], .4, { sides: 9, rings: 5 });
  });
}

// ───────────────────────────── poses ─────────────────────────────
const SHIP_SPRINGS = {
  x: [.5, .8], y: [.55, .65], z: [.8, .6], pitch: [.8, .5], yaw: [.7, .6], roll: [.7, .5], puff: [1.6, .3], petals: [2.2, .45], lid: [4, .7, .8],
    brow: [3, .5, .2],
  lookX: [2.4, .7], lookY: [2.4, .7], dizzy: [2, .8], doors: [2, .5], rockets: [2.4, .5], claw: [3, .55, .3], recoil: [4, .45], crown: [1.4, .22],
    spin: [.6, 1, .5],
};
const SHIP_REST = {
  x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, puff: 0, petals: .1, lid: .82, brow: .2, lookX: 0, lookY: 0, dizzy: 0, doors: 0, rockets: 0, claw: .25,
    recoil: 0, crown: 0,
  spin: .5,
};
const SHIP_LOOK = {
  run: 1, eyes: .62, core: .8, coreFx: .3, thrust: 1, cups: .55, pulse: 0, coil: 0, charge: 0, muzzle: .4, fist: .5, fistFx: 0, hatch: .5, cockpit: .8,
    hiss: 0, puffs: 0, fly: 0,
  dead: 0, eject: 0, shake: 0, mood: .3, laugh: 0, flail: 0,
};
// Directions of an arm at 0, 1/4, 1/2, 3/4 and 1 of its length, for the right side: x outwards, y up, -z to the players.
const D = rows => rows.map(r => r.map(p => new V(...p).normalize()));
const ARMS = {
  idle: D([[[.55, -.75, -.4], [.95, -.35, -.35], [.85, .35, -.35], [.3, .85, -.5], [-.1, .4, -.9]], [[.85, -.5, 0], [1, .25, .05], [.6, .9, .05], [.15, 1, 0],
    [-.1, .95, -.3]],
    [[.7, -.7, .2], [.95, -.35, .1], [.95, .1, 0], [.65, .75, -.2], [-.1, .95, -.3]], [[.3, -.9, .3], [.5, -.85, .2], [.75, -.5, 0], [.85, .15, -.2],
      [.4, .85, -.2]]]),
  wide: D([[[.6, -.7, -.3], [.95, -.35, -.3], [1, -.15, -.25], [.9, -.3, -.3], [.6, -.6, -.4]], [[.8, -.4, 0], [.9, .4, .1], [.65, .8, .1], [.6, .85, 0],
    [.95, .4, -.1]],
    [[.8, -.5, .1], [1, 0, .1], [.95, .3, .1], [.9, .35, 0], [.95, -.2, -.1]], [[.3, -.9, .3], [.5, -.8, .3], [.6, -.8, .2], [.75, -.6, .1], [.95, -.1, 0]]]),
  limp: D([[[.35, -.9, -.3], [.12, -1, -.1], [.04, -1, 0], [0, -1, 0], [-.05, -1, .05]], [[.6, -.8, 0], [.25, -1, 0], [.05, -1, 0], [0, -1, 0], [-.05, -1, 0]],
    [[.5, -.85, .1], [.2, -1, .05], [.05, -1, 0], [0, -1, 0], [-.05, -1, 0]], [[.2, -.95, .2], [.1, -1, .1], [0, -1, 0], [0, -1, 0], [-.05, -1, 0]]]),
  gun: D([[[.7, -.6, -.3], [1, .1, -.15], [.85, .6, -.2], [.25, .2, -1], [0, 0, -1]], [[.8, -.5, .1], [.9, .2, .4], [.6, .7, .4], [.2, .9, .3], [-.2, .9, .1]],
    [[.7, -.7, .2], [.95, -.3, .3], [.95, .1, .3], [.6, .7, .2], [-.1, .95, 0]], [[.3, -.9, .3], [.5, -.85, .2], [.75, -.5, 0], [.85, .15, -.2],
      [.4, .85, -.2]]]),
  pods: D([[[.6, -.8, -.1], [.8, -.6, .1], [.9, -.35, .1], [.8, .3, 0], [.2, .9, -.2]], [[.85, -.25, 0], [.85, .6, .05], [.4, 1, 0], [.05, 1, -.35],
    [0, .15, -1]],
    [[.7, -.7, .2], [.95, -.35, .1], [.95, .1, 0], [.65, .75, 0], [-.1, .95, 0]], [[.3, -.9, .3], [.5, -.85, .2], [.75, -.5, 0], [.85, .15, -.2],
      [.4, .85, -.2]]]),
  coil: D([[[.85, -.45, -.3], [1, .5, -.1], [.5, 1, .1], [.12, 1, .1], [-.3, .45, -.85]], [[.8, -.5, .2], [.9, .1, .3], [.8, .5, .3], [.5, .8, .2], [0, .9, 0]],
    [[.7, -.7, .3], [.95, -.35, .3], [.95, 0, .2], [.7, .7, 0], [0, .95, -.2]], [[.3, -.9, .3], [.5, -.85, .2], [.75, -.5, 0], [.85, .15, -.2],
      [.4, .85, -.2]]]),
};
const ALL = [0, 1, 2, 3, 4, 5, 6, 7];
// The goals of the eight arms for one frame.
class Arms {
  constructor() {
    this.a = ALL.map(j => {
      const kind = KIND[j], s = j & 1 ? -1 : 1, r = rootOf(kind);
      return { j, kind, s, root: new V(r[0] * s, r[1], r[2]), keys: [...Array(5)].map(() => new V()), curl: 0, wave: 1, lag: 0, aim: new V(0, 0, -1),
        d: [...Array(JOINTS)].map((_, i) => ARMS.idle[kind][Math.min(4, Math.round(i / 2))].clone().multiply(new V(s, 1, 1))),
          w: [...Array(JOINTS)].map(() => new V()),
        P: [...Array(JOINTS + 1)].map(() => new V()), roll: [...Array(JOINTS)].map(() => new V()),
        // a positive curl rolls the tip up; the second axis is for the sideways wave
        axis: new V(kind ? .15 : .85, 0, (kind ? 1 : .5) * s).normalize(), side: new V(kind ? .1 : 0, kind ? .75 * s : 1, kind ? .6 : 0).normalize(),
        belly: new V(0, kind ? -.4 : -.75, kind ? -.9 : -.65).normalize() };
    });
  }
  reset() { for (const a of this.a) { a.curl = a.kind === 1 ? 0 : .15; a.wave = a.kind === 1 ? .8 : 1;
    a.keys.forEach((q, i) => { q.copy(ARMS.idle[a.kind][i]); q.x *= a.s; }); } }
  mix(name, w, list = ALL) { if (w > 0) for (const j of list) { const a = this.a[j];
    a.keys.forEach((q, i) => { const g = ARMS[name][a.kind][i]; q.lerp(_v.set(g.x * a.s, g.y, g.z), w); }); } }
  set(prop, v, list = ALL) { for (const j of list) this.a[j][prop] = v; }
  point(j, w) { const a = this.a[j]; a.keys[3].lerp(a.aim, w); a.keys[4].lerp(a.aim, w); }
}
const _v = new V(), FRONTS = [0, 1], UPPER = [2, 3], NOT_RIGHT = [1, 2, 3, 4, 5, 6, 7];

const shipPose = {
  guns(p, f, A, u) { A.mix('gun', u); A.point(0, u); A.point(1, u); A.set('wave', 1 - .8 * u, FRONTS); p.brow = lerp(p.brow, .9, u);
    p.lid = lerp(p.lid, .5, u); f.mood = 1; p.claw = lerp(p.claw, 1, u); },
  coil(p, f, A, u) {
    A.mix('coil', u, NOT_RIGHT); A.set('wave', 1 - .8 * u, [1]); A.set('curl', .15 - .1 * u, [1]); p.claw = lerp(p.claw, .75, u); p.yaw += .2 * u;
      p.roll += -.1 * u; p.brow = 1; p.lid = .45; f.fist = .6 + u * 1.2;
    f.fistFx = u * .8; f.mood = 1;
  },
  pods(p, f, A, u, t) {
    A.mix('pods', u); A.set('wave', 1 - .7 * u, UPPER); for (const j of UPPER) A.point(j, u * .7); p.doors = u; p.rockets = u; p.brow = .8; p.lid = .55;
      p.lookX = .25 * u;
    f.hatch = Math.sin(t * 20) > 0 ? 1.6 : .35; f.mood = .7; f.laugh = .5;
  },
  beam(p, f, A, u) { A.mix('wide', u); A.set('curl', .15 + .1 * u); p.petals = lerp(p.petals, 1, u); p.pitch = -.1 * u; p.brow = 1; p.lid = .42; f.mood = 1; },
};
const shipWarn = {
  fire(p, f, A, k) {
    shipPose.guns(p, f, A, step(k, 0, .3)); f.coil = seg(k, .1, .95); f.charge = seg(k, .2, 1); f.muzzle = .4 + f.charge * 1.4; f.fist = .5 + f.charge;
      f.shake = f.charge ** 2 * .16;
    p.z = .8 * step(k, 0, .3);
  },
  punch(p, f, A, k) { shipPose.coil(p, f, A, step(k, 0, .4) * .85); f.shake = k * .08; },
  laser(p, f, A, k) { shipPose.beam(p, f, A, step(k, 0, .45) * .55); f.core = .8 + k * .5; f.coreFx = .3 + k * .5; f.pulse = -1; },
  missiles(p, f, A, k, t) { shipPose.pods(p, f, A, step(k, 0, .35), t); p.doors = .14 * step(k, 0, .3) + Math.sin(t * 38) * .03; p.rockets = 0; f.hiss = k; },
};
const shipActs = {
  // Rises as a dark ball with rolled-up arms, lights wake, the arms burst open and everybody roars.
  intro(p, f, k, t, s, m, A) {
    const roll = 1 - step(k, .46, .62), wake = seg(k, .26, .5), roar = hump(k, .58, .68, .92, 1); p.y -= (1 - ease.outCubic(seg(k, 0, .45))) * 20;
      p.z = -2 * roar;
    A.mix('wide', roar); A.set('curl', lerp(.15 + .1 * roar, 2.1, roll)); A.set('wave', .3 + .7 * (1 - roll) + roar * .5); p.puff = roar * .06 - roll * .04;
      p.pitch = .2 * roll - .16 * roar;
    p.lid = lerp(k > .5 ? .95 : -1.1, 1.05, roar); p.brow = roar * .9; p.petals = Math.max(0, roar * (.8 + Math.sin(t * 22) * .2));
      p.spin = wake * .6 + roar * 2; p.doors = roar * .6;
    p.claw = lerp(.9, -.1, roar); p.roll += Math.sin(t * 17) * .02 * roar;
    f.eyes = wake < .75 ? 0 : wake < .9 ? (Math.sin(t * 60) > 0 ? 1 : .1) : .62 + roar * .3; f.core = wake * .8 + roar * .5; f.coreFx = wake * .3 + roar * .5;
      f.run = smooth(.3, .8, wake);
    f.cockpit = wake; f.cups = wake * .5 + roar; f.pulse = 1; f.thrust = .6 + .5 * wake; f.hiss = roar; f.laugh = roar; f.mood = .8; f.shake = roar * .35;
      f.muzzle = f.fist = wake * .5;
  },
  aim(p, f, k, t, s, m, A) { (shipWarn[s.next] ?? shipWarn.fire)(p, f, A, k, t); },
  fire(p, f, k, t, s, m, A) {
    const up = 1 - step(k, .96, 1), again = smooth(.12, .5, m.since); shipPose.guns(p, f, A, up); p.recoil = m.kick * 1.5; p.z = m.kick * 1.4;
      p.pitch = -.06 * m.kick; p.puff = .03 * m.kick;
    f.coil = Math.max(m.kick, again * .8) * up; f.charge = again * .55 * up; f.muzzle = .7 + 2 * m.kick; f.fist = .6 + m.kick; f.puffs = m.kick; f.laugh = .5;
      f.shake = m.kick > .9 ? .6 : 0;
  },
  missiles(p, f, k, t, s, m, A) {
    shipPose.pods(p, f, A, 1 - step(k, .97, 1), t); p.rockets -= m.kick * .8; p.z = .6 * m.kick; p.roll += (m.count & 1 ? 1 : -1) * .05 * m.kick;
    f.hiss = hump(k, .05, .12, .7, .9) * .7; f.shake = m.kick > .8 ? .25 : 0;
  },
  // Tentacle slam: coils up high (to .42), shoots out to where the target was at the start (there at .55), stays, pulls back (.68 to .92).
  punch(p, f, k, t, s, m, A) {
    const wind = hump(k, m.warned ? -.5 : 0, .26, .62, .95), out = seg(k, .42, .55), back = step(k, .68, .92), hit = hump(k, .42, .5, .7, .95);
      shipPose.coil(p, f, A, wind);
    f.fly = Math.pow(out, 1.7) * (1 - back); p.claw = lerp(p.claw, 1.15, Math.max(f.fly, step(k, .3, .42) * (1 - back))); p.yaw = lerp(p.yaw, -.22, hit);
      p.roll = lerp(p.roll, .12, hit); p.z = -2 * hit + .8 * wind;
    f.fist = .6 + wind * 1.4; f.fistFx = wind * .8 * (1 - f.fly * .5); f.laugh = back * .5; f.shake = k > .54 && k < .6 ? .9 : wind > .8 && k < .42 ? .12 : 0;
      p.petals = .5 * hit;
  },
  laser(p, f, k, t, s, m, A) {
    const on = hump(k, .33, .37, .93, .97), gather = seg(k, 0, .34); shipPose.beam(p, f, A, step(k, m.warned ? -.12 : 0, .18) * (1 - step(k, .95, 1)));
      p.z = on * 1.8; p.puff = .05 * gather - .06 * on;
    p.pitch = lerp(p.pitch, .02, on); p.roll += Math.sin(t * 21) * .012 * on; p.spin = 1 + gather * 3 + on * 2;
    f.core = .9 + gather * .9 + on * .6; f.coreFx = .4 + gather * 1.0 + on * .5 + Math.sin(t * 40) * .1 * on; f.pulse = -1; f.cups = .5 + gather;
      f.run = 1 + on * .6; f.laugh = on * .8; f.hiss = on * .5;
    f.shake = .1 * gather + .35 * on;
  },
  stagger(p, f, k, t, s, m, A) {
    const w = hump(k, 0, .1, .8, 1); A.mix('limp', w * .72); A.set('wave', 1 + w * .7); A.set('curl', .1); p.z = 3 * w; p.y -= 1.2 * w; p.pitch = .16 * w;
      p.roll = Math.sin(t * 2.1) * .2 * w;
    p.x += Math.cos(t * 2.1) * 1.2 * w; p.petals = 1.1 * w; p.dizzy = w; p.lid = .7; p.brow = lerp(.2, -1, w); p.spin = .1; p.claw = 0; p.doors = .5 * w;
    f.core = 1.1 + Math.sin(t * 9) * .4; f.coreFx = .6; f.eyes = Math.sin(t * 23) > -.5 ? .6 : .2; f.run = Math.sin(t * 31) > -.2 ? .8 : .2;
      f.thrust = .6 + .3 * Math.sin(t * 17); f.mood = -1;
    f.flail = w * .8; f.hiss = w * .7; f.shake = k < .15 ? .9 : 0;
  },
  // The arms go limp one by one, the king bails out at .5, the ship goes dark and sinks.
  defeat(p, f, k, t, s, m, A) {
    const fit = 1 - step(k, .4, .6), fall = step(k, .55, 1); for (const j of ALL) { const w = step(k, .06 + j * .06, .2 + j * .06);
      A.mix('limp', w * .95, [j]); A.a[j].wave = (1 - w) * 2 + .25; A.a[j].curl = .1 * (1 - w); }
    p.y = -k * 1.5 - fall * fall * 7; p.roll = Math.sin(t * 7) * .09 * fit + .26 * fall; p.pitch = Math.sin(t * 9) * .05 * fit + .2 * fall; p.petals = 1;
      p.dizzy = fit; p.lid = lerp(.9, -.45, step(k, .5, .75));
    p.brow = -1; p.spin = .4 * fit; p.claw = 0; p.doors = .4;
    f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.core = 1.4 * fit * (.6 + .4 * Math.sin(t * 30)) + .04; f.coreFx = fit * .7;
      f.eyes = fit * (Math.sin(t * 40) > 0 ? .7 : .15) + .02;
    f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1); f.cups = f.fist = f.muzzle = f.hatch = fit * .6; f.cockpit = .3 + fit * .5;
      f.thrust = fit * (.5 + .5 * Math.sin(t * 19)); f.mood = -1; f.flail = 1; f.hiss = 1;
    f.shake = .5 * fit;
  },
};

export function createMothership() {
  const kit = new Kit(37); buildHull(kit); for (let kind = 0; kind < 4; kind++) kit.both((S, s) => buildArm(kit, kind, s));
    parachute(kit, 'chute', '#ffcf5a', '#c0289a');
  const rig = new Rig(kit, { tex: 'panel', scale: .3, bump: 1.6 }), { group, root, b, rest } = rig,
    king = buildPilot({ skin: '#8fdc3c', suit: '#7a1fae', king: true });
  const escape = new Escape(rig, king, [0, -.32, 0], 1.78), S = new Springs(SHIP_SPRINGS), { g: p, v } = S, f = {}, m = new Beats(), A = new Arms(),
    last = JOINTS - 1;
  const vents = [0, 1, 2, 3].map(i => { const a = (i + .5) * PI / 2; return rig.emitter('hull', [Math.sin(a) * 5.6, -2.2, -Math.cos(a) * 5.6],
    [Math.sin(a), .8, -Math.cos(a)], 1.5, 5); });
  const smoke = { chest: ['hull', [0, -.7, -6.4], [0, .8, -1]], head: ['hull', [2.6, 3.6, -5.6], [.2, 1, -.3]], cannon: ['barrel', [0, -1.6, 0], [0, 1, 0]],
    fist: [`a1_${last}`, [0, -2, 0], [0, 1, 0]],
    missilesR: [`a2_${last}`, [0, -2.5, 0], [0, 1, 0]], missilesL: [`a3_${last}`, [0, -2.5, 0], [0, 1, 0]] };
  for (const n in smoke) smoke[n] = rig.emitter(...smoke[n], 2, 3, 1); const muzzle = rig.emitter('barrel', [0, -4, 0], [0, -1, 0], 1.6, 8); rig.finish();

  // Anchors and hit spots. Those on arms are given relative to the arm's last bone, which points down in the model.
  const tip = (bone, y) => { const o = new THREE.Object3D(); o.position.y = y; b[bone].add(o); return o; }, at = (x, y, z) => rig.anchor('hull', x, y, z),
    end = `_${last}`;
  const core = at(MOUTH[0], MOUTH[1], MOUTH[2] - .9), part = (name, object, radius, weak = false) => ({ name, object, radius, weak });
  const anchors = { mouth: core, chest: core, cannon: tip('barrel', -4.2), fist: tip('a1' + end, -LINK - 3.2), missilesR: tip('a2' + end, -LINK - 2.6),
    missilesL: tip('a3' + end, -LINK - 2.6), cockpit: at(...DOME) };
  const parts = [part('chest', at(MOUTH[0], MOUTH[1], MOUTH[2] - .3), 2.2, true), part('head', at(0, 3.2, -5.2), 3.4), part('cannon', tip('barrel', -2), 2.3),
    part('fist', tip('a1' + end, -LINK - 1.6), 2.4),
    part('missilesL', tip('a3' + end, -LINK - 1.4), 2.2), part('missilesR', tip('a2' + end, -LINK - 1.4), 2.2)];

  const aimAt = new V(0, 0, -60), tgt = new V(), lane = new V(), hit = new V(), idle = { action: 'idle', k: 0 }, inv = new THREE.Matrix4(),
    M = new THREE.Matrix4(), T = new V(), B = new V(), X = new V(),
    Y = new V(), Z = new V(), g = new V(), axis = new V(), q = new THREE.Quaternion(), H = [...Array(4)].map(() => new V()),
      bez = [...Array(25)].map(() => new V()), len = new Float32Array(25), Q = new V();
  let ring = 0, blink = 3, wink = 0;
  // From the space of s.target to the hull's own space
  const toHull = (p, out) => { rig.local(p, out); return out.applyMatrix4(inv); };

  // Slam: a smooth curve from the arm's root to the target; bones are spread evenly along it.
  function slam(a, e) {
    toHull(lane, hit); T.copy(hit).sub(a.root).normalize(); T.x -= .16 * a.s; T.y -= .45; T.normalize();      // comes down a little from above
    H[0].copy(a.root); H[1].copy(a.root).add(X.set(5 * a.s, 1.5, -5)); H[3].copy(hit).addScaledVector(T, -4.3); H[2].copy(H[3]).addScaledVector(T, -10);
      len[0] = 0;
    for (let i = 0; i < 25; i++) {
      const u = i / 24, w = 1 - u; bez[i].set(0, 0, 0).addScaledVector(H[0], w * w * w).addScaledVector(H[1], 3 * w * w * u).addScaledVector(H[2],
        3 * w * u * u).addScaledVector(H[3], u * u * u);
      if (i) len[i] = len[i - 1] + bez[i].distanceTo(bez[i - 1]);
    }
    let n = 0;
    for (let i = 1; i <= JOINTS; i++) {
      const d = i < JOINTS ? Math.max(1, len[24] - LINK * 1.35) * i / last : len[24]; while (n < 23 && len[n + 1] < d) n++;
        Q.lerpVectors(bez[n], bez[n + 1], (d - len[n]) / Math.max(1e-4, len[n + 1] - len[n])); a.P[i].lerp(Q, e);
    }
  }
  // Lay the bones of all arms along their curves.
  function solve(dt, t) {
    const n = Math.max(1, Math.ceil(dt * 90)), h = dt / n;
    for (const a of A.a) {
      const ph = a.j * 2.4, sp = 1.5 + (a.j % 3) * .17; a.P[0].copy(a.root);
      for (let i = 0; i < JOINTS; i++) {
        const u = (i + .5) / JOINTS, x = u * 4, c = Math.min(3, Math.floor(x)), w = a.d[i], s = a.w[i];
          g.lerpVectors(a.keys[c], a.keys[c + 1], x - c).normalize();
        const roll = a.wave * Math.sin(t * sp - u * 4.6 + ph) * (.08 + .42 * u) + a.curl * 3 * u ** 1.7,
          sway = a.wave * Math.sin(t * sp * .77 - u * 3.8 + ph * 1.7) * (.05 + .34 * u);
        g.applyQuaternion(q.setFromAxisAngle(a.axis, roll)).applyQuaternion(q.setFromAxisAngle(a.side, sway));
        // air drag from the ship's own movement, more at the tip
        g.addScaledVector(X.set(S.s.x, S.s.y, S.s.z), -.05 * u);
        const o = TAU * lerp(2.3, 1.15, u), z = 2 * lerp(.8, .52, u) * o;
        // a spring on a sphere: the direction swings around, it can never turn over in one frame
        g.normalize(); if (dt <= 0 || dt > .2) { w.copy(g); s.set(0, 0, 0); } else for (let r = 0; r < n; r++) {
          s.multiplyScalar(Math.max(0, 1 - z * h)).addScaledVector(X.copy(g).sub(w), o * o * h); s.addScaledVector(w, -s.dot(w));
            w.addScaledVector(s, h).normalize();
        }
        if (i) {                                                               // a joint bends 50 degrees at most
          const c = w.dot(a.d[i - 1]); if (c < BEND) { w.addScaledVector(a.d[i - 1],
            -c).normalize().multiplyScalar(Math.sqrt(1 - BEND * BEND)).addScaledVector(a.d[i - 1], BEND); }
        }
        a.P[i + 1].copy(a.P[i]).addScaledVector(w, LINK);
      }
      if (a.j === 1 && f.fly > .001) slam(a, f.fly);
      if (a.j < 2 && v.recoil > .01) for (let i = 1; i <= JOINTS; i++) a.P[i].addScaledVector(a.aim, -v.recoil * (i / JOINTS) ** 2);
      // The side with the suction cups is carried along the arm and leans to the players. Every joint remembers it, so an arm never flips over.
      B.copy(a.belly);
      for (let i = 0; i < JOINTS; i++) {
        T.copy(a.P[i + 1]).sub(a.P[Math.max(0, i - 1)]).normalize(); if (i === last) T.copy(a.P[i + 1]).sub(a.P[i]).normalize();
        B.addScaledVector(T, -B.dot(T)); X.copy(a.belly).addScaledVector(T, -a.belly.dot(T)); B.addScaledVector(X, .5).normalize();
          if (B.lengthSq() < .5) B.copy(a.belly);
        const old = a.roll[i]; old.addScaledVector(T, -old.dot(T)); if (old.lengthSq() > .01) { old.normalize();
          B.lerpVectors(old, B, 1 - Math.exp(-7 * dt)).addScaledVector(T, -B.dot(T)).normalize(); } old.copy(B);
        Y.copy(T).negate(); Z.copy(B).negate(); X.crossVectors(Y, Z).normalize(); const o = b[`a${a.j}_${i}`]; o.position.copy(a.P[i]);
          o.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
      }
      a.aim.copy(tgt).sub(a.P[JOINTS]).normalize();
    }
    const fat = 1 + f.fly * .35; for (let i = 0; i < JOINTS; i++) b['a1_' + i].scale.setScalar(lerp(1, fat, i / last));
  }
  function pose(dt, t) {
    root.position.set(v.x + m.jx, v.y + m.jy, v.z); b.hull.rotation.set(v.pitch + m.jy * .04, v.yaw, v.roll + m.jx * .04);
      b.hull.scale.set(1 - v.puff * .6, 1 + v.puff, 1 - v.puff * .6);
    ring = (ring + v.spin * dt) % TAU; b.ring.rotation.set(Math.sin(t * .8) * .02 + clamp(S.s.z * .01, -.05, .05), ring, Math.cos(t * .8) * .02);
    b.crown.rotation.set(v.crown, 0, clamp(S.s.x * -.02 + S.s.roll * -.1, -.15, .15)); b.core.rotation.z = t * (.5 + v.petals * 2);
      b.core.position.z = rest.core.z - v.petals * .35;
    blink -= dt; if (blink < 0) blink = 2.2 + 2 * Math.abs(Math.sin(t * 3.7)); wink = blink < .16 ? 1 : 0;
    for (const [n, e] of SIDES) {
      const spin = t * 6.5 * e, lid = lerp(v.lid, -1.15, f.eyes > .1 && f.mood > 0 && f.mood < .6 ? wink : 0), brow = b['brow' + n];
      b['pupil' + n].rotation.set(lerp(v.lookX, Math.sin(spin) * .42, v.dizzy), lerp(v.lookY + .1 * e, Math.cos(spin) * .42, v.dizzy), 0);
      b['eyelid' + n].rotation.set(lid, 0, e * Math.max(0, v.brow) * .3 - e * Math.max(0, -v.brow) * .25); brow.rotation.z = e * (.02 + v.brow * .34);
      brow.position.y = rest['brow' + n].y - Math.max(0, v.brow) * .5 + Math.max(0, -v.brow) * .35 + (v.lid - .8) * .4;
        brow.position.x = rest['brow' + n].x - e * Math.max(0, v.brow) * .22;
      b['rockets' + n].position.y = rest['rockets' + n].y - v.rockets * .5;
      for (let i = 0; i < 4; i++) { const o = b['door' + i + n], r = rest['door' + i + n]; o.quaternion.setFromAxisAngle(axis.set(-r.z, 0, r.x).normalize(),
        v.doors * 2); }
    }
    for (let i = 0; i < 4; i++) { const r = rest['claw' + i]; b['claw' + i].quaternion.setFromAxisAngle(axis.set(-r.z, 0, r.x).normalize(),
      .55 - v.claw * .85 + Math.sin(t * 1.7 + i) * .05 * (1 - clamp(v.claw))); }
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU; b['petal' + i].quaternion.setFromAxisAngle(axis.set(Math.cos(a), -Math.sin(a), 0),
        -v.petals * 1.75 - .06 * Math.sin(t * 2.6 + i * .8));
    }
    b.barrel.position.y = rest.barrel.y + v.recoil * .55;
  }
  function light(t, s, br) {
    const L = (n, x) => rig.setLamp(n, x), night = s.night ?? 0, on = f.run, bad = br.head ? (Math.sin(t * 23) + Math.sin(t * 7) > .4 ? .5 : .06) : 1;
    L('run', on * (.75 + night * .25)); L('windows', on * (.5 + night * .15)); L('eyesR', f.eyes); L('eyesL', f.eyes * bad);
      L('glint', Math.min(1, f.eyes * 1.6)); L('cockpit', f.cockpit); L('core', f.core); L('coreFx', f.coreFx);
    L('jewel', on * (.5 + .2 * Math.sin(t * 1.9))); L('thrust', f.thrust); L('flame', f.thrust * .5); L('hatch', f.hatch * on);
      L('fist', f.fist * (br.fist ? .1 : 1)); L('fistFx', f.fistFx * .5);
    L('muzzle', f.muzzle * (br.cannon ? .1 : 1)); L('charge', br.cannon ? 0 : f.charge);
      for (let i = 0; i < 3; i++) L('coil' + i, on * (.2 + clamp(f.coil * 3 - i) * 1.4));
    for (let i = 0; i < 4; i++) L('chase' + i, on * (.25 + 1.1 * Math.max(0, Math.sin(t * 5 - i * PI / 2)) ** 2));
    // rings of light run along the arms: outwards at rest, inwards while the core gathers energy
    for (let i = 0; i < JOINTS; i++) L('cup' + i, on * f.cups * (.55 + .75 * Math.max(0,
      Math.sin(t * (f.pulse ? 9 : 2.4) * (f.pulse < 0 ? -1 : 1) - i * .7)) ** 3));
    b.coreFx.scale.setScalar(.7 + f.coreFx * .45); b.charge.scale.setScalar(Math.max(1e-3, f.charge * (1.1 + Math.sin(t * 31) * .1)));
      b.fistFx.scale.setScalar(Math.max(1e-3, .5 + f.fistFx * .8 + Math.sin(t * 27) * .06));
    const flicker = Math.max(.01, f.thrust * (1 + Math.sin(t * 47) * .08 + Math.sin(t * 31) * .06) * (1 + S.s.y * .08)); b.fire.scale.set(1, flicker, 1);
      b.fireC.scale.set(1, flicker, 1);
  }
  function wear(dt, k, hp, br) {
    for (const n in smoke) {
      const on = br[n] ? 1 : 0, e = smoke[n], eye = n === 'head' || n === 'chest';
        rig.setBurn(n, damp(rig.getBurn(n), Math.max(on * (eye ? .5 : 1), f.dead ? step(k, .3, .8) * .45 : 0), 4, dt));
      e.power = damp(e.power, on || f.dead && eye && k > .2 ? .8 : 0, 2, dt); e.spark = on || f.dead && f.dead < .7 ? 1 : 0;
    }
    rig.setBurn('body', damp(rig.getBurn('body'), smooth(.55, 0, hp) * .3 + (f.dead ? step(k, .3, .8) * .45 : 0), 3, dt));
      for (const e of vents) e.power = damp(e.power, clamp(f.hiss) * .8, f.hiss > e.power ? 9 : 2, dt);
    muzzle.power = f.puffs > .02 ? clamp(f.puffs * 1.6) : damp(muzzle.power, 0, 4, dt);
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s);
      if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') rig.repair(); }
    root.updateMatrix(); b.hull.updateMatrix(); inv.multiplyMatrices(root.matrix, b.hull.matrix).invert(); toHull(s.target ?? ZERO, tgt);
      aimAt.lerp(tgt, 1 - Math.exp(-6 * dt));
    const lookY = clamp(Math.atan2(-aimAt.x, -aimAt.z), -.5, .5), lookX = clamp(Math.atan2(aimAt.y - 2, Math.hypot(aimAt.x, aimAt.z)), -.35, .35);
    // Hovering: a slow figure of eight, breathing, arms that wave.
    Object.assign(p, SHIP_REST); Object.assign(f, SHIP_LOOK); A.reset(); p.x = Math.sin(t * .4) * .7; p.y = Math.sin(t * .85) * .7;
      p.roll = Math.sin(t * .4 + 1) * .05; p.pitch = Math.sin(t * .85 + 1) * .035; p.yaw = lookY * .4;
    p.puff = Math.sin(t * 1.7) * .012; p.lookX = lookX; p.lookY = lookY * .8 + Math.sin(t * .5) * .05; f.core += .16 * Math.sin(t * 2.6);
      f.hiss = Math.max(0, Math.sin(t * .8) - .82) * 4; f.laugh = Math.max(0, Math.sin(t * .55) - .6) * 2;
    p.petals += .16 * Math.max(0, Math.sin(t * 9)) * f.laugh;
    shipActs[a]?.(p, f, k, t, s, m, A); if (hp < .35) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .15; f.hiss += .25; }
    // A shot-off tip makes its arm hang down.
    [['cannon', 0], ['fist', 1], ['missilesR', 2], ['missilesL', 3]].forEach(([n, j]) => { if (br[n] && !(j === 1 && f.fly > 0)) { A.mix('limp', .5, [j]);
      A.a[j].wave *= .6; } });
    p.crown = clamp(S.s.z * -.03 + S.s.pitch * -.12 + S.s.y * .015, -.2, .2); S.step(dt); m.shiver(dt, t, f.shake, s.hurt ?? 0); pose(dt, t);
    root.updateMatrix(); b.hull.updateMatrix(); inv.multiplyMatrices(root.matrix, b.hull.matrix).invert(); toHull(s.target ?? ZERO, tgt); solve(dt, t);
      light(t, s, br); wear(dt, k, hp, br);
    posePilot(king, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .4) + v.yaw, look: lookY * .5, flail: f.flail }); escape.update(dt, t, f.eject);
      rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + king.tris };
}
