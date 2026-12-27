// The two giant bosses: Mega Mech (a floating samurai robot flown by the alien king) and Robo Serpent.
//
// Both are kit-bashed from small bevelled parts. Every part is glued to one bone, then all parts that share
// a material are merged, so a whole boss is about ten draw calls. Two small uniform tables change the look
// while playing: `lamp` (brightness of each group of lights) and `burn` (0 clean .. 1 charred, per hit part).
//
// update(dt, s) plays s.action from s.k = 0 to 1. The moments that matter (k):
//   intro    rises to .45, lights wake .28-.5, roar .6-.92      aim     warning for the attack named in s.next ('fire' if missing)
//   fire     every shot kicks: pass s.shots, the number fired   missiles  hatches open by .1, rockets leave as s.shots counts up
//   punch    cocked to .42, hits the spot where s.target was at the start at .55, back by .92
//   laser    gathers to .34, beam .34-.95                       stagger   weak and dizzy .1-.8
//   defeat   shakes to .5, then the pilot bails out by parachute and the machine goes dark
// s.next and s.shots are optional.
//
// The shapes, materials and springs come from bosskit.js.
import * as THREE from '../../vendor/three.js';
import { Sculpt } from '../lib/sculpt.js';
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import {
  AMBER, Beats, CYAN, DARK, DOWN, Escape, FRONT, GOLD, GUN, Kit, NONE, PI, Rig, SIDES, STEEL, Shape, Springs, V, ZERO, _e, _q2, _y, ball, blade,
  bolts, box, buildPilot, flameShape, greebles, hump, lathe, lights, onSkin, orbShape, panels, parachute, pipe, piston, plate, posePilot, rim, seg,
  step, thruster, tubeSkin, vent, wrap,
} from './bosskit.js';

// ───────────────────────────── 6. Mega Mech ─────────────────────────────
const INDIGO = '#262a7c', NIGHT = '#191a46', CRIMSON = '#ad1730', IVORY = '#cfc8b8', BRONZE = '#8d6b41', CORD = '#8c1a2e';

// Samurai lamellar armour: rows of curved plates with gold rims, tied together with crimson cords. Faces -z.
function lames(k, w, h, n, R, o = {}) {
  const bend = o.seg ?? 6;
  for (let i = 0; i < n; i++) {
    const y = -i * h, W = w * (1 + i * (o.flare ?? .04)), z = -i * (o.slope ?? .07);
    k.box('paint', o.color ?? (i % 2 ? NIGHT : INDIGO), [0, y - h * .42, z], [W, h * .98, o.thick ?? .16],
      { c: .05, seg: [bend, 1, 1], fn: wrap(R), tone: .2 });
    k.box('metal', i === n - 1 ? GOLD : BRONZE, [0, y - h * .9, z - .04], [W * 1.01, h * .11, (o.thick ?? .16) + .08],
      { c: 0, seg: [bend, 1, 1], fn: wrap(R) });
    const m = Math.round(W / .36);
    for (let j = 0; j < m; j++) {
      const x = (j + .5) / m * W * .92 - W * .46, a = x / R, r = R + (o.thick ?? .16) / 2 + .03;
      k.bar('cloth', CORD, [Math.sin(a) * r, y - h * .34, R - Math.cos(a) * r + z], [.1, h * .5, .07], { rot: [0, -a, 0] });
    }
  }
}

function buildMech() {
  const k = new Kit(11);
  k.bone('hips', null, 0, -1.4, 0); k.bone('waist', 'hips', 0, -.2, 0); k.bone('chest', 'waist', 0, 1.3, 0); k.bone('seat', 'chest', 0, 5.3, -2.15);
  k.bone('lid', 'chest', 0, 6.7, -1.0); k.bone('chute', null, 0, 0, 0); k.bone('core', 'chest', 0, 2.75, -2.6); k.bone('coreFx', 'core', 0, 2.75, -2.9);

  // ── hips and waist ──
  k.on('hips', 'body'); k.box('panel', GUN, [0, -1.5, 0], [4.2, 1.5, 3.0], { c: .3 });
  k.box('paint', INDIGO, [0, -1.15, -1.45], [2.6, 1.3, .5], { c: .16, edge: GOLD, rot: [.12, 0, 0] });
  k.lathe('metal', GOLD, [[0, -.12], [.42, -.12], [.5, 0], [.5, .1], [0, .1]], [0, -1.1, -1.76], { rot: FRONT, sides: 20 });
  k.ball('glow', AMBER, [0, -1.1, -1.86], .22, { lamp: 'run' });
  k.on('waist');
  for (let i = 0; i < 4; i++) k.lathe('metal', i & 1 ? DARK : GUN, [[1.35, 0], [1.6 + i * .06, .08], [1.62 + i * .06, .34], [1.4, .42]], [0, -.35 + i * .44, 0],
    { sides: 20, s: [1.42, 1, 1.1] });
  k.both(() => {
    piston(k, [1.9, -.6, -1.15], [2.4, 1.6, -1.3], .2); piston(k, [.95, -.7, -1.65], [1.2, 1.7, -1.75], .15);
    k.box('paint', CRIMSON, [0, .45, -1.75], [.95, 1.5, .35], { c: .1, edge: GOLD, rot: [.05, 0, 0] });
    k.pipe('metal', CRIMSON, [[2.3, -.5, .6], [2.9, .5, .9], [2.7, 1.8, .7]], .17, { ribs: 12 });
    k.pipe('metal', DARK, [[2.1, -.6, -.5], [2.7, .4, -.8], [2.8, 1.7, -.6]], .13, { ribs: 14 });
  });

  // ── skirt armour (kusazuri): seven hanging panels ──
  const skirts = [[0, -2.3, 0], [2.05, -2.05, .5], [3.0, -.55, 1.25], [2.6, 1.5, 2.15]];
  const skirt = (name, x, z, yaw, w) => {
    k.bone(name, 'hips', x * k.side, -1.75, z); k.on(name);
    k.within([x, -1.7, z], [0, -yaw, 0], () => { k.box('metal', GOLD, [0, .02, 0], [w * .95, .22, .3], { c: .06 }); lames(k, w, .74, 4, 2.2, { seg: 3 }); });
  };
  skirt('skirt0', 0, -2.05, 0, 1.95); k.both(S => skirts.slice(1).forEach(([x, z, yaw], i) => skirt('skirt' + (i + 1) + S, x, z, yaw, 2.05)));

  // ── legs ──
  k.shift([.4, 0, 0], () => k.both((S, s) => {
    k.bone('leg' + S, 'hips', 1.35 * s, -2.1, 0); k.bone('shin' + S, 'leg' + S, 1.45 * s, -5.1, -.1); k.bone('foot' + S, 'shin' + S, 1.5 * s, -8.8, .1);
    k.bone('fireF' + S, 'foot' + S, 1.5 * s, -10.1, .2);
    k.on('leg' + S); k.lathe('panel', GUN, [[.9, 0], [1.2, -.4], [1.15, -1.6], [.8, -2.9]], [1.35, -2.1, 0], { sides: 14 });
    const thigh = tubeSkin(1.38, 0, -4.7, -2.6, 1.22, 1.35, -1.9, 1.9);
    panels(k, thigh, { w: 4.6, h: 2.1, max: 1.3, colors: [INDIGO, NIGHT], accent: [CRIMSON, .15] });
    k.on('shin' + S); k.ball('metal', GUN, [1.45, -5.1, 0], 1.05);
    k.plate('metal', GOLD, [[-.95, .85], [.95, .85], [1.2, 0], [0, -1.25], [-1.2, 0]], .4, [1.45, -5.0, -1.02], { c: .12 });
    k.plate('paint', CRIMSON, [[-.8, .7], [.8, .7], [1.02, 0], [0, -1.02], [-1.02, 0]], .5, [1.45, -5.0, -1.12], { c: .16 });
    k.lathe('metal', GOLD, [[0, -.14], [.28, -.14], [.36, 0], [.36, .1]], [1.45, -4.95, -1.42], { rot: FRONT, sides: 14 });
    const shin = tubeSkin(1.5, .15, -8.75, -5.5, 1.85, 1.15, 0, TAU, .14);
    k.lathe('panel', GUN, [[1.15, -5.4], [1.8, -8.6], [1.1, -8.8]], [1.5, 0, .15], { sides: 16 });
    panels(k, shin, { w: 9.5, h: 3.4, max: 1.7, grid: 1.2, detail: .45, colors: [INDIGO, INDIGO, NIGHT], accent: [CRIMSON, .15] });
    k.torus('metal', GOLD, [1.5, -8.65, .15], 1.93, .12, { sides: 26 });
    k.plate('paint', IVORY, [[-.36, 1.05], [.36, 1.05], [.62, -1.0], [0, -1.35], [-.62, -1.0]], .3, [1.5, -7.2, -1.62],
      { c: .08, edge: GOLD, rot: [-.2, 0, 0] });
    for (let i = 0; i < 3; i++) k.bar('glow', CYAN, [1.5, -6.7 - i * .4, -1.7 - i * .085], [.34 + i * .1, .09, .06], { lamp: 'run' });
    vent(k, [3.25, -7.4, .1], .9, 1.2, 5, { rot: [0, -PI / 2, .2] });
    // armoured boot over a thruster
    k.on('foot' + S); const boot = (x, y, z) => { const toe = clamp(-z / 1.8); return [x * (1 - toe * .25), y * (1 - toe * .45) - toe * .12, z]; };
    k.box('metal', GUN, [1.5, -9.62, -.4], [2.3, .3, 3.5], { c: .08, seg: [1, 1, 3], fn: boot });
    k.box('paint', INDIGO, [1.5, -9.15, -.35], [2.2, .85, 3.3], { c: .22, seg: [1, 1, 4], fn: boot });
    for (let i = 0; i < 3; i++) k.box('paint', i & 1 ? CRIMSON : IVORY, [1.5, -8.88 - i * .12, -.75 - i * .5], [2.0 - i * .16, .3, .62],
      { c: .08, edge: GOLD, rot: [.24, 0, 0] });
    thruster(k, [1.5, -9.75, .55], .85);
    k.on('fireF' + S); k.add('energy', '#3aa8ff', flameShape(.7, 4.8), [1.5, -10.15, .55], { lamp: 'flame' });
    k.add('energy', '#c8f0ff', flameShape(.38, 2.7), [1.5, -10.15, .55], { lamp: 'flame' });
  }));

  // ── torso ──
  k.on('chest'); const taper = (x, y, z) => [x * (1 + y * .11), y, z * (1 + y * .04)];
  k.box('panel', GUN, [0, 4.0, .1], [6.6, 4.4, 3.9], { c: .5, fn: taper, seg: [3, 3, 3] });
  const lerpList = (list, v) => {
    let i = 0; while (i < list.length - 2 && list[i + 1][0] < v) i++; const [a, x] = list[i], [b, y] = list[i + 1]; return lerp(x, y, clamp((v - a) / (b - a)));
  };
  const breast = (u, v, h) => {
    const x = lerp(lerpList([[0, 1.95], [.5, 2.0], [.68, 1.95], [1, 1.7]], v), lerpList([[0, 3.0], [.55, 4.75], [1, 4.55]], v), u),
      swell = Math.exp(-(((v - .62) * 2.4) ** 2));
    return [x + h * u * .5, lerp(1.95, 6.35, v), -1.75 - swell * 1.15 * (1 - .45 * u * u) - h];
  };
  k.both((S, s) => {
    // breastplate: panels over a backing plate, gold piping around the rim; the whole thing can be shot off
    k.armour('breast' + S, 'chest', 2.6 * s, 4.4, -2.3, s > 0 ? .55 : .35);
    k.add('metal', DARK, box(1, 1, .1, 0, { seg: [4, 6, 1] }).deform((x, y, z) => breast(x + .5, y + .5, -z)), [0, 0, 0]);
    panels(k, breast, { w: 2.7, h: 4.4, max: 1.35, colors: [INDIGO, INDIGO, NIGHT], accent: [IVORY, .16] }); rim(k, breast, .09, .16);
    onSkin(k, breast, .6, .8, .24, () => {
      k.box('paint', CRIMSON, [0, 0, 0], [1.5, .8, .14], { c: .05, edge: GOLD });
      for (let j = 0; j < 2; j++) lights(k, [-.55, -.16 + j * .28, -.08], [.22, 0, 0], 6, [.13, .15, .04], '#ffdc9a', 'windows');
    });
    onSkin(k, breast, .5, .42, .26, () => {
      k.plate('metal', GOLD, blade([[-.75, -.5, .05], [-.2, .05, .16], [.7, .35, .03]]), .1, [0, 0, 0], { c: .03 });
      k.plate('metal', GOLD, blade([[-.75, -.85, .04], [-.15, -.35, .12], [.6, -.1, .03]]), .1, [0, 0, 0], { c: .03 });
    });
    k.on('chest'); greebles(k, [3.0, 4.9, -1.98], 2.4, 2.4, 14); greebles(k, [2.6, 3.0, -1.9], 1.2, 1.3, 6);
    k.pipe('metal', CRIMSON, [[1.6, 5.9, -2.0], [2.3, 4.9, -2.35], [3.7, 4.5, -2.2], [3.3, 3.2, -2.05]], .13, { ribs: 12 });
    vent(k, [4.0, 3.1, -1.05], 1.5, 1.6, 7, { rot: [0, -1.25, -.2] }); greebles(k, [4.25, 4.7, .7], 2.4, 2.2, 18, { rot: [0, -PI / 2, 0] });
    k.box('paint', CRIMSON, [2.75, 1.7, -1.3], [1.7, .8, 1.5], { c: .16, edge: GOLD, rot: [.1, .2, .3] });
    k.within([2.9, 1.65, -2.1], [.1, .2, .3], () => lights(k, [-.5, 0, -.02], [.25, 0, 0], 5, [.12, .1, .06], CYAN));
    // collar and neck hydraulics
    k.plate('paint', CRIMSON, [[1.35, 0], [3.9, .1], [4.4, .9], [2.9, 1.5], [1.75, 1.15]], .4, [0, 6.2, -.95], { c: .12, edge: GOLD, rot: [-.45, -.25, 0] });
    k.plate('metal', GOLD, [[2.0, .32], [3.5, .36], [3.7, .74], [2.75, 1.1], [2.1, .86]], .12, [0, 6.24, -1.2], { c: .03, rot: [-.45, -.25, 0] });
    k.plate('paint', NIGHT, [[2.12, .42], [3.42, .46], [3.55, .72], [2.72, 1.0], [2.2, .8]], .12, [0, 6.25, -1.26], { c: .03, rot: [-.45, -.25, 0] });
    k.pipe('metal', DARK, [[1.2, 6.2, .2], [1.6, 7.2, .5], [.9, 7.9, .5]], .2, { ribs: 12 }); piston(k, [.7, 6.0, .6], [.6, 7.9, .4], .14);
    k.box('panel', GUN, [2.9, 6.55, .6], [2.6, .5, 2.2], { c: .15 }); greebles(k, [2.7, 6.8, .5], 2, 1.5, 9, { rot: [PI / 2, 0, 0] });
  });
  // spine column between the breastplates, with cockpit collar and reactor housing
  k.box('metal', DARK, [0, 4.2, -2.1], [2.6, 3.6, .8], { c: .15 });
  k.on('chest', 'chest');
  k.lathe('metal', GUN, [[1.0, .5], [1.9, .5], [1.95, .3], [1.8, -.1], [1.5, -.3], [1.25, -.28], [1.05, .1]], [0, 2.75, -2.5], { rot: FRONT, sides: 32 });
  k.torus('metal', GOLD, [0, 2.75, -2.72], 1.62, .13, { rot: FRONT, sides: 36 });
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU; k.box('metal', STEEL, [Math.sin(a) * 1.4, 2.75 + Math.cos(a) * 1.4, -2.78], [.16, .3, .22], { rot: [0, 0, -a], c: .03 });
    if (i % 2) k.bar('glow', '#ff5a1e', [Math.sin(a) * 1.78, 2.75 + Math.cos(a) * 1.78, -2.62], [.12, .12, .12], { lamp: 'run', blink: true });
  }
  k.on('core'); k.lathe('glow', AMBER, [[.95, .15], [.8, -.12], [.5, -.28], [0, -.34]], [0, 2.75, -2.55], { rot: FRONT, sides: 24, lamp: 'reactor' });
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU; k.box('metal', GUN, [Math.sin(a) * .68, 2.75 + Math.cos(a) * .68, -2.78], [.09, .66, .12], { rot: [0, 0, -a], c: .02 });
  }
  k.torus('metal', GOLD, [0, 2.75, -2.86], .4, .07, { rot: FRONT, sides: 18 });
  k.on('coreFx'); k.add('energy', AMBER, orbShape(1.5), [0, 2.75, -2.9], { lamp: 'reactorFx' });
  for (let i = 0; i < 6; i++) {
    const a = (i + .5) / 6 * TAU, n = 'petal' + i; k.bone(n, 'chest', Math.sin(a) * 1.5, 2.75 + Math.cos(a) * 1.5, -2.85); k.on(n);
    k.within([Math.sin(a) * 1.5, 2.75 + Math.cos(a) * 1.5, -2.85], [0, 0, -a], () => {
      k.plate('paint', IVORY, [[-.7, .12], [.7, .12], [.28, -.82], [-.28, -.82]], .16, [0, 0, -.06], { c: .05, edge: GOLD });
      k.bar('glow', '#ff5a1e', [0, -.32, -.16], [.4, .07, .04], { lamp: 'run' });
    });
  }
  // cockpit tub, ring and glass
  k.shift([0, 5.35, -2.25], () => k.within([0, 0, 0], null, () => k.within([0, -5.3, 1.75], null, () => {
  k.on('chest', 'body'); k.lathe('metal', DARK, [[1.3, .1], [1.2, -.6], [0, -.8]], [0, 5.3, -1.75], { sides: 20, flip: true });
  k.lathe('metal', GOLD, [[1.3, -.12], [1.62, -.1], [1.66, .06], [1.5, .2], [1.32, .16]], [0, 5.25, -1.75], { sides: 32 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - .5) * 2.6; k.box('metal', STEEL, [Math.sin(a) * 1.6, 5.2, -1.75 - Math.cos(a) * 1.6], [.2, .3, .16], { rot: [0, -a, 0], c: .03 });
  }
  k.box('paint', CRIMSON, [0, 5.75, -.72], [1.7, 1.7, .3], { c: .14, edge: GOLD });
  k.plate('glow', '#8a5cff', [[-.62, -.6], [.62, -.6], [.5, .62], [-.5, .62]], .06, [0, 5.85, -.9], { lamp: 'cockpit', c: .02 });
  k.box('glow', CYAN, [0, 5.18, -2.75], [1.1, .3, .08], { lamp: 'cockpit', rot: [-.5, 0, 0], power: .5 });
  k.on('lid'); k.add('glass', '#ffffff', ball(1.46, 28, 12, .5, 1), [0, 5.32, -1.75]);
  for (const a of [-.75, .75]) k.add('metal', GOLD, lathe([...Array(9)].map((_, i) => {
    const t = i / 8 * PI / 2; return [Math.cos(t) * 1.49, Math.sin(t) * 1.49];
  }), 1, { start: PI + a - .03, arc: .06 }), [0, 5.32, -1.75]);
  }), 1.24));

  // ── backpack: thrusters, stacks, war banners ──
  k.on('chest', 'body');
  k.box('panel', GUN, [0, 4.6, 2.7], [4.6, 3.8, 1.8], { c: .35 });
  panels(k, (u, v, h) => [lerp(2.1, -2.1, u), lerp(3.5, 6.4, v), 3.6 + h + Math.sin(u * PI) * .3],
    { w: 4.2, h: 2.9, max: 1.3, colors: [INDIGO, NIGHT], accent: [CRIMSON, .2], detail: .8 });
  greebles(k, [0, 2.95, 3.62], 3.6, .8, 9, { rot: [0, PI, 0] });
  k.both((S, s) => {
    k.bone('fireB' + S, 'chest', 1.7 * s, 1.6, 3.9); thruster(k, [1.7, 2.6, 3.4], 1.0, { rot: [-.45, 0, 0] }); k.on('fireB' + S);
    k.within([1.7, 1.75, 3.8], [-.45, 0, 0], () => {
      k.add('energy', '#3aa8ff', flameShape(.85, 6), [0, 0, 0], { lamp: 'flame' });
      k.add('energy', '#c8f0ff', flameShape(.45, 3.4), [0, 0, 0], { lamp: 'flame' });
    });
    k.on('chest');
    for (let i = 0; i < 3; i++) k.lathe('metal', i & 1 ? STEEL : GUN,
      [[.2, 0], [.2, 1.6 - i * .3], [.25, 1.62 - i * .3], [.25, 1.8 - i * .3], [.17, 1.8 - i * .3], [.15, 1.4]], [.45 + i * .5, 6.2, 3.1],
      { sides: 10, rot: [.25, 0, 0] });
    // banner: pole, crossbar, cloth on a chain of five bones
    k.lathe('metal', GOLD, [[.11, 0], [.09, 8.6], [.2, 8.7], [.24, 8.9], [0, 9.4]], [2.55, 5.4, 3.1], { sides: 8, rot: [.1, 0, -.12] });
    const bx = 3.5, by = 13.6; for (let i = 0; i < 6; i++) k.bone('flag' + i + S, i ? 'flag' + (i - 1) + S : 'chest', (bx + .2) * s, by - i * 1.1, 3.95);
    k.on('flag0' + S); k.box('metal', GOLD, [bx + .95, by + .06, 3.95], [2.2, .13, .13], { c: .03 });
    const cloth = new Shape();
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 4; j++) cloth.v(j / 4 * 1.9, -i / 20 * 5.5 - (i === 20 ? Math.abs(j / 4 - .5) * -1.2 + .6 : 0), 0, 0, 0,
      -1);
    for (let i = 0; i < 20; i++) for (let j = 0; j < 4; j++) cloth.quad(i * 5 + j, i * 5 + j + 1, i * 5 + j + 6, i * 5 + j + 5);
    const skin = (x, y) => { const t = clamp((by - y) / 1.1, 0, 4.999), i = Math.floor(t); return ['flag' + i + S, 'flag' + (i + 1) + S, t - i]; };
    k.add('cloth', CRIMSON, cloth, [bx + .05, by, 3.95], { skin, tone: 0 });
    // the alien king's crest: a crowned antennae face
    const mark = (pts, y) => k.add('cloth', '#ffcf5a', flat(pts), [bx + 1.0, y, 3.9], { skin, tone: 0 }),
      disc = (r, sx = 1, sy = 1) => [...Array(18)].map((_, i) => [Math.sin(i / 18 * TAU) * r * sx, Math.cos(i / 18 * TAU) * r * sy]);
    mark(disc(.62, 1, .8), by - 2.2); mark([[-.6, 0], [.6, 0], [.72, .75], [.34, .36], [0, .85], [-.34, .36], [-.72, .75]], by - 1.6);
    for (let i = 0; i < 3; i++) mark([[-.7 + i * .12, .1], [.7 - i * .12, .1], [.7 - i * .12, -.1], [-.7 + i * .12, -.1]], by - 3.3 - i * .38);
    k.on('chest');
  });

  // ── head: war mask and horned helmet ──
  k.shift([0, .55, .25], () => {
  k.bone('head', 'chest', 0, 7.1, -.3, 'YXZ'); k.bone('jaw', 'head', 0, 6.75, -1.1);
  k.on('head', 'head'); k.lathe('metal', GUN, [[.8, -.5], [.9, .3], [.75, .8]], [0, 6.6, -.2], { sides: 14 });
  k.box('metal', DARK, [0, 7.75, -.5], [2.3, 2.2, 2.1], { c: .3, fn: (x, y, z) => [x * (1 + y * .1), y, z] });
  // nose
  k.plate('paint', IVORY, [[-.34, .35], [.34, .35], [.3, -.35], [.46, -.62], [0, -.78], [-.46, -.62], [-.3, -.35]], .5, [0, 7.75, -1.62],
    { c: .1, edge: GOLD });
  k.both(S => {
    // cheek
    k.plate('paint', IVORY, [[.42, 7.45], [1.3, 7.62], [1.36, 6.85], [.95, 6.4], [.5, 6.75]], .4, [0, 0, -1.55], { c: .09, edge: GOLD });
    k.plate('glow', '#ffe05a', [[.3, 7.8], [1.22, 8.2], [1.26, 7.92], [.95, 7.66], [.42, 7.62]], .12, [0, 0, -1.62], { lamp: 'eyes' + S, c: .03, tone: 0 });
    // grand moustache
    k.plate('metal', GOLD, blade([[.28, 0, .16], [.95, .02, .19], [1.55, .38, .13], [1.95, .3, .1], [2.1, -.02, .07], [1.9, -.2, .02]]), .2, [0, 7.0, -1.9],
      { c: .06 });
    bolts(k, STEEL, [[1.15, 7.35, -1.76], [1.1, 6.85, -1.76]], .07);
  });
  k.on('jaw'); k.box('paint', IVORY, [0, 6.45, -1.45], [1.35, .55, .75], { c: .14, edge: GOLD });
  k.bar('glow', '#ff5a1e', [0, 6.86, -1.52], [.8, .3, .1], { lamp: 'mouth' });
  for (let i = 0; i < 5; i++) k.box('metal', STEEL, [(i - 2) * .18, 6.84, -1.6], [.08, .36, .1], { c: .02 });
  for (let i = 0; i < 5; i++) k.pipe('cloth', CRIMSON, [[(i - 2) * .12, 6.2, -1.6], [(i - 2) * .16, 5.95, -1.7], [(i - 2) * .1, 5.65, -1.62]], .07,
    { n: 3, sides: 5 });
  k.both((S, s) => {
    k.bone('brow' + S, 'head', .75 * s, 8.25, -1.7); k.on('brow' + S);
    k.plate('metal', GOLD, blade([[-.52, -.22, .07], [-.1, .02, .17], [.4, .2, .14], [.75, .34, .03]]), .3, [.75, 8.22, -1.72], { c: .07 });
  });
  k.on('head'); const bowl = [[1.72, 0], [1.76, .3], [1.62, .85], [1.25, 1.35], [.7, 1.68], [.22, 1.78]];
  k.lathe('paint', INDIGO, bowl, [0, 8.4, 0], { sides: 32, s: [1, 1, 1.08] });
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU;
    k.pipe('metal', GOLD, bowl.map(([r, y]) => [Math.sin(a) * (r + .02), 8.4 + y, Math.cos(a) * (r + .02) * 1.08]), .055, { sides: 5, n: 7 });
  }
  k.lathe('metal', GOLD, [[.42, 0], [.36, .12], [.18, .16], [.22, .3], [.1, .42], [0, .44]], [0, 10.14, 0], { sides: 14 });
  k.lathe('metal', GOLD, [[1.78, -.08], [1.88, 0], [1.88, .14], [1.76, .2]], [0, 8.36, 0], { sides: 32, s: [1, 1, 1.08] });
  // brim
  k.box('paint', CRIMSON, [0, 8.85, -1.9], [3.0, .14, .9], { c: .05, seg: [8, 1, 1], edge: GOLD, rot: [.35, 0, 0],
    fn: (x, y, z) => [x, y - x * x * .1, z + x * x * .17] });
  for (let i = 0; i < 4; i++) {
    const r = 1.95 + i * .42, y = 8.25 - i * .5;
    k.lathe(i & 1 ? 'paint' : 'paint', i & 1 ? NIGHT : INDIGO, [[r - .12, .06], [r, .1], [r + .42, -.42], [r + .34, -.5]], [0, y, 0],
      { sides: 26, start: -2.15, arc: 4.3 });
    k.lathe('metal', GOLD, [[r + .3, -.36], [r + .5, -.42], [r + .5, -.54], [r + .3, -.52]], [0, y, 0], { sides: 26, start: -2.15, arc: 4.3 });
    for (let j = 0; j < 17; j++) {
      const a = -2.05 + j / 16 * 4.1; k.bar('cloth', CORD, [Math.sin(a) * (r + .26), y - .16, Math.cos(a) * (r + .26)], [.12, .34, .1], { rot: [-.75, a, 0] });
    }
  }
  k.both(() => {
    k.within([2.15, 7.9, -1.35], [0, -.55, -.12], () => {
      k.plate('paint', CRIMSON, [[-.35, -.75], [.5, -.6], [.75, .6], [.3, .95], [-.35, .7]], .22, [0, 0, 0], { c: .07, edge: GOLD });
      k.lathe('metal', GOLD, [[0, -.1], [.24, -.1], [.3, 0], [.3, .08]], [.12, .08, -.13], { rot: FRONT, sides: 14 });
    });
  });
  k.armour('hornL', 'head', -1.4, 9.4, -1.5, .7); k.armour('hornR', 'head', 1.4, 9.4, -1.5, -1);
  k.both(S => {
    k.on('horn' + S);
    k.plate('metal', GOLD, blade([[.25, 9.0, .3], [1.2, 9.5, .42], [2.35, 10.6, .42], [2.75, 12.1, .26], [2.35, 13.3, .03]], 5), .22, [0, 0, -1.75],
      { c: .08, rot: [0, 0, 0] });
    k.plate('glow', '#ffe05a', blade([[.7, 9.25, .05], [1.35, 9.62, .07], [2.32, 10.7, .07], [2.62, 12, .03]], 4), .06, [0, 0, -1.88],
      { lamp: 'crest', c: .01 });
  });
  k.on('head'); k.lathe('metal', GOLD, [[0, -.3], [.35, -.3], [.62, -.12], [.7, .1], [.5, .2]], [0, 9.25, -1.85], { rot: FRONT, sides: 20 });
  k.ball('glow', '#ff3a4a', [0, 9.25, -2.05], .3, { lamp: 'crest', s: [1, 1, .6] });
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU; k.plate('metal', GOLD, [[-.1, .6], [.1, .6], [0, 1.05]], .1, [0, 9.25, -1.82], { rot: [0, 0, a], c: .02 });
  }
  });

  // ── shoulders: missile racks and big layered pads ──
  k.shift([.35, .25, .1], () => k.both((S, s) => {
    const part = 'missiles' + S; k.bone('rack' + S, 'chest', 4.6 * s, 6.6, .6); k.bone('hatch' + S, 'rack' + S, 4.6 * s, 8.75, -1.15); k.on('rack' + S, part);
    k.box('panel', GUN, [4.6, 7.7, .6], [2.9, 2.1, 3.3], { c: .2 }); k.box('paint', INDIGO, [4.6, 8.75, .7], [3.0, .3, 3.0], { c: .1, edge: GOLD });
    for (const [x, e] of [[6.08, 1], [3.12, -1]]) {
      const side = (u, v, h) => [x + e * h, 6.75 + v * 1.9, lerp(-.9, 2.2, u)];
      panels(k, side, { w: 3.1, h: 1.9, max: 1.2, colors: [INDIGO, NIGHT], accent: [CRIMSON, .2], detail: .8 });
    }
    k.box('metal', GUN, [4.6, 6.5, .5], [1.4, .7, 1.6], { c: .12 }); lights(k, [6.22, 8.1, -.2], [0, 0, .4], 5, [.04, .18, .2], '#ffe2a0', 'windows');
    for (let i = 0; i < 9; i++) {
      const x = 4.6 + (i % 3 - 1) * .84, y = 7.7 + (Math.floor(i / 3) - 1) * .6;
      k.lathe('metal', STEEL, [[.27, .4], [.3, -.1], [.25, -.12], [.22, .4]], [x, y, -1.0], { rot: FRONT, sides: 12 });
      k.bone('mis' + i + S, 'rack' + S, x * s, y, -.7); k.on('mis' + i + S);
      k.lathe('paint', CRIMSON, [[.2, .8], [.2, 0], [.13, -.26], [0, -.4]], [x, y, -.85], { rot: FRONT, sides: 10 }); k.on('rack' + S);
    }
    // railing and antenna on the roof: tiny things that show the scale
    for (let i = 0; i < 7; i++) k.bar('metal', STEEL, [3.3, 9.1, -.6 + i * .42], [.03, .45, .03]); k.bar('metal', STEEL, [3.3, 9.33, .66], [.035, .035, 2.6]);
    k.bar('metal', STEEL, [3.3, 9.12, .66], [.03, .03, 2.6]); k.lathe('metal', STEEL, [[.05, 0], [.02, 1.9], [0, 1.9]], [5.7, 8.9, 1.6], { sides: 5 });
    k.ball('glow', '#ff3a4a', [5.7, 10.85, 1.6], .09, { lamp: 'run', blink: true, sides: 6, rings: 4 });
    k.on('hatch' + S); k.box('paint', CRIMSON, [4.6, 7.7, -1.24], [2.8, 2.0, .24], { c: .08, edge: GOLD });
    k.plate('metal', GOLD, [[-.75, -.45], [.75, -.45], [0, .62]], .1, [4.6, 7.65, -1.4], { c: .03 });
    k.plate('paint', DARK, [[-.5, -.34], [.5, -.34], [0, .38]], .1, [4.6, 7.65, -1.45], { c: .03 });
    k.bar('glow', '#ff5a1e', [4.6, 7.62, -1.52], [.12, .36, .04], { lamp: 'hatch' });
    k.bar('glow', '#ff5a1e', [4.6, 7.38, -1.52], [.12, .08, .04], { lamp: 'hatch' });
    lights(k, [3.5, 8.5, -1.38], [.44, 0, 0], 6, [.22, .07, .05], '#ff5a1e', 'hatch');
    // pad: three flexing groups of big curved plates
    k.bone('pad' + S, 'chest', 5.3 * s, 6.3, 0); k.bone('pad2' + S, 'pad' + S, 7.2 * s, 5.0, -.4); k.bone('pad3' + S, 'pad2' + S, 7.5 * s, 3.4, -.5);
    const hang = (y, z, fn) => k.within([6.7, 6.15, -.9], [0, -.68, 0], () => k.within([0, 0, 0], [.24, 0, 0], () => k.within([0, y, z], null, fn))), W = 4.7;
    k.on('pad' + S, 'body'); k.ball('paint', CRIMSON, [5.5, 5.5, .1], 1.75, { from: .45, to: 1, sides: 20, rings: 6, s: [1, .75, 1] });
    k.torus('metal', GOLD, [5.5, 5.4, .1], 1.76, .09, { sides: 26 }); bolts(k, GOLD, [[5.5, 6.72, -.6], [5.5, 6.72, .8]], .14, [0, 0, 0]);
    hang(0, 0, () => {
      k.box('paint', CRIMSON, [0, .2, .06], [W + .2, .7, .42], { c: .14, seg: [6, 1, 1], fn: wrap(3.0), edge: GOLD });
      for (const x of [-1.3, 0, 1.3]) k.within([Math.sin(x / 3) * 3.2, .2, 3 - Math.cos(x / 3) * 3.2], [0, -x / 3, 0],
        () => k.lathe('metal', GOLD, [[0, -.12], [.2, -.12], [.26, 0], [.26, .1]], [0, 0, 0], { rot: FRONT, sides: 14 }));
      lames(k, W, .82, 2, 3.0, { slope: .16, thick: .26 });
    });
    k.on('pad2' + S); hang(-1.64, -.32, () => lames(k, W + .3, .82, 2, 3.1, { slope: .16, thick: .26 }));
    k.armour('padEnd' + S, 'pad3' + S, 7.5 * s, 3.4, -.5, s > 0 ? .8 : .45);
    hang(-3.28, -.64, () => lames(k, W + .6, .82, 2, 3.2, { slope: .16, thick: .26, color: CRIMSON }));
  }));

  // ── arms ──
  k.both((S, s) => {
    k.bone('arm' + S, 'chest', 5.0 * s, 5.1, .1); k.bone('el' + S, 'arm' + S, 5.3 * s, 1.6, .1); k.on('arm' + S, S === 'R' ? 'cannon' : 'fist');
    k.ball('metal', GUN, [4.9, 5.1, .1], 1.25, { sides: 16, rings: 10 });
    k.lathe('panel', GUN, [[.85, 0], [.95, -.6], [.8, -2.6], [.7, -3.2]], [5.15, 4.7, .1], { sides: 14 });
    k.box('paint', INDIGO, [5.3, 3.2, -.55], [1.6, 1.9, .7], { c: .18, edge: GOLD }); piston(k, [5.9, 4.4, .8], [6.0, 1.9, .7], .15);
    piston(k, [4.6, 4.4, .8], [4.7, 1.9, .7], .15); k.pipe('metal', CRIMSON, [[4.5, 4.6, -.7], [4.1, 3.1, -.9], [4.6, 1.8, -.6]], .14, { ribs: 14 });
    k.on('el' + S);
    k.lathe('metal', GUN, [[0, -1.15], [.75, -1.15], [.95, -.95], [.95, .95], [.75, 1.15], [0, 1.15]], [5.3, 1.6, .1], { rot: [0, 0, PI / 2], sides: 18 });
    for (const x of [4.1, 6.5]) k.torus('metal', GOLD, [x, 1.6, .1], .55, .1, { rot: [0, 0, PI / 2], sides: 18 });
  });
  buildCannon(k); buildGauntlet(k);
  parachute(k, 'chute', '#d9d4c6', '#8a35d8');
  return k;
}
// One-sided polygon in the xy plane, for emblems.
const flat = pts => {
  const g = new Shape(); pts.forEach(p => g.v(p[0], p[1], 0, 0, 0, -1));
  for (const t of THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(...p)), [])) g.i.push(...t); return g;
};

// Right arm: coil cannon, modelled hanging down from the elbow at (5.3, 1.6, .1)
function buildCannon(k) {
  const X = 5.3, Z = .1; k.bone('gun', 'elR', X, .9, Z); k.bone('barrel', 'gun', X, -1.2, Z); k.bone('rotor', 'barrel', X, -4.6, Z);
  k.bone('charge', 'barrel', X, -6.1, Z); k.on('gun', 'cannon');
  k.lathe('panel', GUN, [[.7, .9], [1.25, .5], [1.4, .1], [1.4, -1.6], [1.2, -1.9], [.8, -1.95]], [X, .6, Z], { sides: 20 });
  k.torus('metal', GOLD, [X, -.95, Z], 1.42, .12, { sides: 24 }); k.torus('metal', GOLD, [X, .55, Z], 1.42, .1, { sides: 24 });
  for (let i = 0; i < 4; i++) k.within([X, -.2, Z], [0, i * PI / 2 + PI / 4, 0], () => {
    const shroud = (u, v, h) => [lerp(-.75, .75, u), lerp(-1.0, 1.0, v), -1.35 - h - (1 - (u * 2 - 1) ** 2) * .16];
    panels(k, shroud, { w: 1.5, h: 2, max: 1.1, colors: i & 1 ? [CRIMSON] : [INDIGO, NIGHT], d: .24 }); rim(k, shroud, .06, .14, 3);
  });
  k.pipe('metal', CRIMSON, [[X - 1.1, 1.3, Z + .8], [X - 1.7, -.2, Z + 1.0], [X - 1.0, -1.7, Z + .7]], .16, { ribs: 16 });
  k.pipe('metal', DARK, [[X + 1.1, 1.3, Z + .8], [X + 1.7, -.2, Z + 1.0], [X + 1.0, -1.7, Z + .7]], .16, { ribs: 16 });
  k.on('barrel'); k.lathe('metal', DARK, [[.55, 0], [.55, -3.6], [.6, -3.6]], [X, -1.2, Z], { sides: 16 });
  for (let i = 0; i < 6; i++) {
    const y = -1.6 - i * .5;
    k.lathe('metal', i & 1 ? GUN : STEEL, [[.6, .14], [.95 - i * .02, .1], [.98 - i * .02, 0], [.95 - i * .02, -.1], [.6, -.14]], [X, y, Z], { sides: 20 });
    k.torus('glow', '#ff5a1e', [X, y - .25, Z], .66, .13, { lamp: 'coil' + i, sides: 20 });
  }
  for (let i = 0; i < 4; i++) k.within([X, -3.0, Z], [0, i * PI / 2, 0], () => {
    k.box('paint', IVORY, [0, 0, -1.08], [.42, 3.6, .3], { c: .08, edge: GOLD }); lights(k, [0, -1.4, -1.24], [0, .35, 0], 8, [.1, .12, .03], '#ff9a3a', 'run');
  });
  k.lathe('metal', GUN, [[.7, .5], [1.05, .3], [1.2, -.2], [1.22, -.9], [1.12, -1.05], [.86, -1.05], [.74, -.7], [.7, 0]], [X, -4.75, Z], { sides: 24 });
  k.torus('metal', GOLD, [X, -5.72, Z], 1.05, .1, { sides: 24 });
  k.lathe('glow', '#ff5a1e', [[.74, 0], [0, .1]], [X, -5.0, Z], { lamp: 'muzzle', sides: 16, flip: true });
  for (let i = 0; i < 3; i++) k.torus('metal', i & 1 ? GOLD : STEEL, [X, -5.1 - i * .2, Z], .62 + i * .07, .06, { sides: 18, tube: 4 });
  k.ball('metal', DARK, [X, -5.0, Z], .3, { sides: 12, rings: 6 });
  for (let i = 0; i < 3; i++) k.box('metal', DARK, [X, -5.05, Z], [1.4, .12, .12], { rot: [0, i * PI / 3, 0], c: .02 });
  k.on('rotor');
  for (let i = 0; i < 6; i++) k.within([X, -5.0, Z], [0, i / 6 * TAU, 0], () => {
    k.box('paint', CRIMSON, [0, 0, -1.34], [.42, .95, .34], { c: .09, edge: GOLD });
    k.bar('glow', '#ff9a3a', [0, -.1, -1.53], [.12, .5, .03], { lamp: 'muzzle' });
  });
  k.on('charge'); k.add('energy', '#ff4a1e', orbShape(1.0), [X, -6.1, Z], { lamp: 'charge' });
  k.add('energy', '#ffc060', orbShape(.55), [X, -6.1, Z], { lamp: 'charge' });
}

// Left arm: rocket-punch gauntlet. Everything under `glove` flies off the elbow; a chain of links trails behind it.
function buildGauntlet(k) {
  const X = 5.3, Z = .1; k.side = -1; k.on('elL', 'fist'); k.lathe('metal', DARK, [[.6, 0], [.7, -.5], [.55, -.7], [0, -.7]], [X, .8, Z], { sides: 14 });
  for (let i = 0; i < 16; i++) {
    k.bone('link' + i, 'elL', -X, .6, Z); k.on('link' + i);
    k.lathe('metal', i & 1 ? GOLD : GUN, [[.2, .3], [.46, .2], [.46, -.2], [.2, -.3]], [X, .6, Z], { sides: 10 });
    k.torus('glow', CYAN, [X, .6, Z], .47, .05, { lamp: 'chain', sides: 10, tube: 4 });
  }
  k.bone('glove', 'elL', -X, .8, Z); k.bone('hand', 'glove', -X, -2.9, Z); k.bone('fireG', 'glove', -X, .7, Z); k.on('glove');
  k.lathe('panel', GUN, [[.75, .5], [1.2, .2], [1.35, -.4], [1.55, -2.6], [1.3, -3.0], [.9, -3.05]], [X, .5, Z], { sides: 20 });
  const cuff = tubeSkin(X, Z, -2.45, .55, 1.78, 1.42, 0, TAU, .12);
  panels(k, cuff, { w: 9.5, h: 3, max: 1.5, grid: 1.2, colors: [INDIGO, INDIGO, NIGHT], accent: [CRIMSON, .22], d: .2 });
  k.torus('metal', GOLD, [X, .52, Z], 1.55, .11, { sides: 26 }); k.torus('metal', GOLD, [X, -1.0, Z], 1.86, .08, { sides: 28 });
  k.torus('metal', GOLD, [X, -2.55, Z], 1.85, .14, { sides: 28 });
  k.lathe('metal', DARK, [[.7, -2.3], [.7, -2.62], [1.2, -2.5], [1.82, -2.56], [1.82, -2.3]], [X, 0, Z], { sides: 20 });
  for (let i = 0; i < 10; i++) k.within([X, -2.6, Z], [0, i / 10 * TAU, 0], () => k.bar('metal', STEEL, [0, 0, -1.45], [.14, .12, .5]));
  vent(k, [X, -.3, Z - 1.86], .9, .7, 4);
  for (let i = 0; i < 4; i++) k.within([X, .5, Z], [0, i * PI / 2 + PI / 4, 0],
    () => k.within([0, 0, -1.15], [PI, 0, 0], () => k.lathe('metal', STEEL, [[.2, .4], [.24, 0], [.36, -.5], [.3, -.5], [0, -.2]], [0, 0, 0], { sides: 10 })));
  k.on('fireG');
  for (let i = 0; i < 4; i++) k.within([X, .5, Z], [0, i * PI / 2 + PI / 4, 0],
    () => k.within([0, .5, -1.15], [PI, 0, 0], () => k.add('energy', '#3aa8ff', flameShape(.32, 3), [0, 0, 0], { lamp: 'gloveFire' })));
  k.on('hand'); k.add('energy', '#ff4a1e', orbShape(2.3), [X, -4.6, Z], { lamp: 'fistFx' });      // the fist burns while it is cocked
  k.lathe('metal', DARK, [[.7, .3], [.85, 0], [.7, -.4]], [X, -2.8, Z], { sides: 14 }); k.box('panel', GUN, [X, -3.9, Z], [2.7, 1.8, 1.5], { c: .25 });
  const back = (u, v, h) => [X + lerp(-1.35, 1.35, u), lerp(-4.55, -3.0, v), Z - .9 - h - Math.sin(u * PI) * .16];
  panels(k, back, { w: 2.7, h: 1.55, max: 1, colors: [INDIGO, NIGHT], d: .2 }); rim(k, back, .07, .14, 4);
  k.lathe('metal', GOLD, [[0, -.16], [.45, -.16], [.55, 0], [.55, .1]], [X, -3.8, Z - 1.3], { rot: FRONT, sides: 18 });
  k.ball('glow', '#ff5a1e', [X, -3.8, Z - 1.42], .3, { lamp: 'knuckle' });
  for (let f = 0; f < 4; f++) {
    const x = X - 1.02 + f * .68; k.bone('fA' + f, 'hand', -x, -4.8, Z - .35); k.bone('fB' + f, 'fA' + f, -x, -5.75, Z - .35); k.on('fA' + f);
    k.ball('metal', STEEL, [x, -4.8, Z - .35], .36, { sides: 10, rings: 6 }); k.box('panel', GUN, [x, -5.3, Z - .35], [.56, .95, .6], { c: .12 });
    k.box('metal', GUN, [x, -5.25, Z - .66], [.64, .9, .24], { c: .05 }); k.box('paint', CRIMSON, [x, -5.36, Z - .8], [.58, .56, .2], { c: .07, edge: GOLD });
    k.bar('glow', '#ff5a1e', [x, -5.36, Z - .91], [.07, .34, .03], { lamp: 'knuckle' });
    k.bar('glow', '#ff5a1e', [x, -4.98, Z - .79], [.4, .05, .04], { lamp: 'knuckle' });
    k.lathe('metal', GOLD, [[.24, 0], [.2, .2], [0, .34]], [x, -4.75, Z - .72], { rot: [-PI / 2, 0, 0], sides: 8 });
    k.on('fB' + f); k.ball('metal', STEEL, [x, -5.75, Z - .35], .32, { sides: 10, rings: 6 });
    k.box('paint', INDIGO, [x, -6.25, Z - .37], [.56, .95, .62], { c: .16, edge: GOLD });
    k.bar('glow', '#ff5a1e', [x, -6.1, Z - .69], [.26, .08, .04], { lamp: 'knuckle' });
  }
  k.bone('thumb', 'hand', -(X - 1.3), -3.7, Z + .2); k.bone('thumb2', 'thumb', -(X - 1.75), -4.6, Z + .2); k.on('thumb');
  k.ball('metal', STEEL, [X - 1.3, -3.7, Z + .2], .42, { sides: 10, rings: 6 });
  k.box('panel', GUN, [X - 1.55, -4.15, Z + .2], [.6, 1.0, .66], { c: .12, rot: [0, 0, -.4] }); k.on('thumb2');
  k.ball('metal', STEEL, [X - 1.75, -4.6, Z + .2], .34, { sides: 10, rings: 6 });
  k.box('paint', CRIMSON, [X - 1.8, -5.1, Z + .2], [.6, .95, .68], { c: .16, edge: GOLD });
  k.side = 1;
}

// Springs for the pose: [frequency in Hz, damping (low = more swing), start value]
const MECH_SPRINGS = {
  x: [.5, .8], y: [.5, .7], z: [.7, .7], pitch: [.6, .55], yaw: [.6, .7], roll: [.6, .55], waist: [.9, .5], bend: [.95, .5], lean: [.8, .5],
  headY: [1.2, .6], headX: [1.4, .5], headZ: [1, .4], jaw: [4, .4], brow: [3, .5],
  aRx: [1.15, .55, .3], aRz: [1.15, .55, .3], eR: [1.4, .55, .8], aim: [1.8, .9], recoil: [4, .5], aLx: [1.15, .5, .3], aLz: [1.15, .5, .3], eL: [1.5, .5, .9],
  grip: [3, .6, .5],
  petals: [1.8, .45], hatch: [1.8, .45], legs: [.6, .4], knees: [.7, .45], skirt: [1.1, .22], pad: [1.3, .25],
};
const MECH_REST = {
  x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, waist: 0, bend: 0, lean: 0, headY: 0, headX: 0, headZ: 0, jaw: 0, brow: .1,
  aRx: .3, aRz: .52, eR: .95, aim: 0, recoil: 0, aLx: .34, aLz: .55, eL: 1.2, grip: .55, petals: 0, hatch: 0, legs: .12, knees: -.25, skirt: 0, pad: 0,
};
// Lights, faces and effects of one frame; every action starts from these values.
const MECH_LOOK = {
  run: 1, eyes: 1.1, mouth: .4, reactor: .62, core: .22, coil: 0, charge: 0, muzzle: .25, spin: 0, hatch: .5, knuckle: .5, thrust: 1, hiss: 0, puff: 0,
  fly: 0, burn: 0, gone: 0, dead: 0, eject: 0, shake: 0, mood: .3, laugh: 0, flail: 0,
};

// Poses shared by a warning and the attack that follows it. u: 0..1 how far into the pose.
const mechPose = {
  cannon(p, f, u) {
    p.aRx = lerp(p.aRx, 1.2, u); p.aRz = lerp(p.aRz, .35, u); p.eR = lerp(p.eR, .3, u); p.aLx = lerp(p.aLx, .55, u); p.aim = u; p.waist = -.22 * u;
    p.lean = .06 * u; p.brow = 1; f.mood = 1;
  },
  fist(p, f, u) {
    p.aLx = lerp(p.aLx, -.05, u); p.aLz = lerp(p.aLz, 1.3, u); p.eL = lerp(p.eL, 1.9, u); p.aRx = lerp(p.aRx, .1, u); p.aRz = lerp(p.aRz, .7, u);
    p.waist = -.38 * u; p.bend = -.12 * u; p.grip = 1; p.brow = 1; f.knuckle = .6 + u * 3; f.mood = 1;
  },
  chest(p, f, u) {
    p.petals = u; p.aRz = lerp(p.aRz, 1.15, u); p.aLz = lerp(p.aLz, 1.15, u); p.aRx = lerp(p.aRx, -.25, u); p.aLx = lerp(p.aLx, -.25, u);
    p.eR = lerp(p.eR, .7, u); p.grip = .1; p.bend = -.22 * u; p.headX = -.2 * u; p.brow = 1; f.mood = 1;
  },
  racks(p, f, u, t) {
    p.hatch = u; p.bend = .2 * Math.min(1, u * 1.5); p.headX += .12; p.aRx = p.aLx = lerp(.3, -.1, u); p.aRz = p.aLz = .5; p.brow = .8;
    f.hatch = Math.sin(t * 20) > 0 ? 1.8 : .3; f.mood = .7; f.laugh = .4;
  },
};
// Warnings by attack: what the mech does while action is 'aim'. s.next names the attack; the cannon is the default.
const mechWarn = {
  fire(p, f, k) {
    mechPose.cannon(p, f, step(k, 0, .25)); f.coil = seg(k, .1, .95); f.charge = seg(k, .2, 1); f.muzzle = .3 + f.charge * 1.2; f.spin = lerp(2, 16, f.charge);
    f.eyes = 1.3 + f.charge * .5; f.shake = f.charge ** 2 * .16; p.z = .6 * step(k, 0, .3);
  },
  punch(p, f, k) { mechPose.fist(p, f, step(k, 0, .4) * .8); f.knuckle = .6 + k * 2.4; f.shake = k * .08; },
  laser(p, f, k) { mechPose.chest(p, f, step(k, 0, .4) * .4); f.reactor = .7 + k * .4; f.core = .25 + k * .3; },
  missiles(p, f, k, t) { mechPose.racks(p, f, .16 * step(k, 0, .3) + Math.sin(t * 38) * .035, t); f.hiss = k; },
};
const mechActs = {
  // Rises curled up and dark, lights wake from the core outwards, then a big flex and a laugh.
  intro(p, f, k, t) {
    const curl = 1 - step(k, .48, .62), wake = seg(k, .28, .5), roar = hump(k, .6, .7, .92, 1),
      flex = (rest, up, tight) => lerp(lerp(rest, up, roar), tight, curl);
    p.y -= (1 - ease.outCubic(seg(k, 0, .45))) * 15; p.z = -roar * 1.5; p.bend = .5 * curl - .3 * roar;
    p.headX = lerp(.55 * curl - .4 * roar, p.headX, step(k, .93, 1)); p.jaw = roar; p.petals = roar * .5; p.legs = .5 * curl; p.knees = -.9 * curl - .2;
    p.grip = roar > .1 ? 1 : .6;
    p.aRx = flex(p.aRx, 1.75, 1.15); p.aLx = flex(p.aLx, 1.75, 1.25); p.aRz = flex(p.aRz, 1.3, -.45); p.aLz = flex(p.aLz, 1.3, -.5);
    p.eR = flex(p.eR, 1.25, 1.7); p.eL = flex(p.eL, 1.45, 1.6);
    f.eyes = wake < .75 ? 0 : wake < .9 ? (Math.sin(t * 60) > 0 ? 2 : .2) : 1.2 + roar * 1.6; f.reactor = wake * .7 + roar * .6;
    f.core = wake * .25 + roar * .5; f.run = smooth(.3, .8, wake); f.thrust = .6 + .5 * wake;
    f.hiss = hump(k, .5, .56, .8, .95) * 1.3; f.laugh = roar; f.mouth = roar * (1 + Math.sin(t * 22) * .5); f.mood = .8; f.shake = roar * .35;
  },
  aim(p, f, k, t, s) { (mechWarn[s.next] ?? mechWarn.fire)(p, f, k, t); },
  // The arm stays up; every shot kicks it back (f.kick runs from 1 to 0 after each one).
  fire(p, f, k, t, s, m) {
    const up = 1 - step(k, .96, 1), again = smooth(.12, .5, m.since); mechPose.cannon(p, f, up); p.recoil = m.kick * 1.7; p.waist += .26 * m.kick;
    p.z = m.kick * 1.5; p.bend = -.14 * m.kick;
    f.coil = Math.max(m.kick, again * .8) * up; f.charge = again * .6 * up; f.muzzle = .6 + 2 * m.kick; f.puff = m.kick; f.spin = 14; f.laugh = .5;
    f.shake = m.kick > .9 ? .7 : 0;
  },
  // Hatches flip up, lamps blink, the rockets leave one by one, left and right in turn.
  missiles(p, f, k, t, s, m) {
    mechPose.racks(p, f, 1 - step(k, .97, 1), t); f.gone = s.shots ?? Math.floor(seg(k, .2, .9) * 18); p.z = .5 * m.kick; p.pitch -= .03 * m.kick;
    f.hiss = hump(k, .05, .12, .7, .9) * .7; f.shake = m.kick > .8 ? .3 : 0;
  },
  // Wind-up (to .42), the fist flies to where the target was at the start (there at .55), waits, and is reeled in.
  punch(p, f, k, t, s, m) {
    const wind = hump(k, m.warned ? -.5 : 0, .28, .4, .46), jab = hump(k, .41, .47, .88, 1), out = seg(k, .42, .55), back = step(k, .68, .92);
    mechPose.fist(p, f, wind); p.aLx = lerp(p.aLx, 1.4, jab); p.aLz = lerp(p.aLz, .5, jab); p.eL = lerp(p.eL, .15, jab); p.grip = 1;
    p.waist = lerp(p.waist, .5, hump(k, .4, .48, .85, 1)); p.bend += .22 * hump(k, .4, .47, .75, .95);
    f.fly = Math.pow(out, 1.6) * (1 - back); f.knuckle += f.fly; f.laugh = back * .5; f.shake = out > 0 && out < .25 ? .7 : wind > .5 ? .12 : 0;
    f.burn = step(k, m.warned ? 0 : .1, .35) * (1 - back);
  },
  // Chest petals open and energy gathers (to .34), beam (.34 to .95), petals close again.
  laser(p, f, k, t, s, m) {
    const on = hump(k, .33, .37, .93, .97), gather = seg(k, 0, .34); mechPose.chest(p, f, step(k, m.warned ? -.12 : 0, .16)); p.bend = lerp(p.bend, .1, on);
    p.z = on * 1.4;
    f.reactor = .8 + gather * .8 + on * .8; f.core = .3 + gather * .7 + on * .7 + Math.sin(t * 40) * .1 * on; f.run = 1 + on; f.laugh = on * .8;
    f.hiss = on * .5; f.shake = .1 * gather + .4 * on;
  },
  // Knocked back and dizzy: arms dangle, the head rolls, the core is wide open.
  stagger(p, f, k, t) {
    const w = hump(k, 0, .1, .8, 1); p.z = 3.2 * w; p.pitch = .2 * w; p.roll = Math.sin(t * 1.9) * .13 * w; p.bend = lerp(-.35, .4, step(k, .08, .3)) * w;
    p.headX = .35 * w; p.headY = Math.cos(t * 3.4) * .45 * w; p.headZ = Math.sin(t * 3.4) * .35 * w; p.jaw = .9 * w; p.brow = -1.2; p.petals = w; p.legs = .3;
    p.knees = -.5;
    p.aRx = .25 + Math.sin(t * 2.6) * .15; p.aLx = .25 + Math.cos(t * 2.3) * .15; p.aRz = p.aLz = .15; p.eR = p.eL = .25; p.grip = .1;
    f.reactor = 1.1 + Math.sin(t * 9) * .4; f.core = .5; f.eyes = Math.sin(t * 23) > -.3 ? .9 : .15; f.run = Math.sin(t * 31) > -.2 ? .8 : .2;
    f.thrust = .6 + .3 * Math.sin(t * 17); f.mood = -1; f.flail = w * .8; f.hiss = w * .7; f.shake = k < .15 ? .9 : 0;
  },
  // Convulsions, armour falls, the king bails out at .5, the giant goes dark and slumps.
  defeat(p, f, k, t) {
    const fit = 1 - step(k, .4, .6), fall = step(k, .55, 1); p.y = -k * 1.5 - fall * fall * 6; p.pitch = .25 * fall;
    p.roll = Math.sin(t * 7) * .08 * fit + .28 * fall; p.bend = -.3 * fit * (.6 + .4 * Math.sin(t * 9)) + .55 * fall; p.headX = -.4 * fit + .7 * fall;
    p.headZ = Math.sin(t * 11) * .25 * fit + .35 * fall; p.jaw = 1; p.brow = -1; p.petals = 1; p.hatch = k > .3 ? .7 : 0; p.legs = .3 + fall * .3;
    p.knees = -.6; p.grip = .05;
    p.aRx = lerp(.2 + Math.sin(t * 8) * .4 * fit, .1, fall); p.aLx = lerp(.2 + Math.cos(t * 9) * .4 * fit, .1, fall); p.aRz = p.aLz = lerp(.9 * fit, .15, fall);
    p.eR = .2; p.eL = .3;
    f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.reactor = 1.5 * fit * (.6 + .4 * Math.sin(t * 30)) + .05; f.core = fit * .9;
    f.eyes = fit * (Math.sin(t * 40) > 0 ? 1.4 : .1); f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1); f.thrust = fit * (.5 + .5 * Math.sin(t * 19)); f.mood = -1;
    f.flail = 1; f.hiss = 1; f.mouth = fit; f.shake = .5 * fit;
  },
};

export function createMegaMech() {
  const kit = buildMech(), rig = new Rig(kit, { tex: 'panel', scale: .3, bump: 1.6 }), { group, root, b, rest } = rig,
    king = buildPilot({ skin: '#8fdc3c', suit: '#7a1fae', king: true });
  const escape = new Escape(rig, king, [0, -.5, 0], 1.25), S = new Springs(MECH_SPRINGS), { g: p, v } = S, f = {}, m = new Beats();
  const vents = [['chest', [2.7, 2.4, -1.4], [1, -.2, -.6], 1.3], ['chest', [-2.7, 2.4, -1.4], [-1, -.2, -.6], 1.3],
    ['chest', [1.2, 6.4, 3.3], [.2, 1, .3], 1.5], ['chest', [-1.2, 6.4, 3.3], [-.2, 1, .3], 1.5], ['elR', [0, -1.6, -1], [.6, .2, -1], 1.1],
    ['elL', [0, -1.6, -1], [-.6, .2, -1], 1.1]].map(a => rig.emitter(...a, 5));
  const smoke = { chest: ['chest', [.4, 1.6, -2.8], [0, .6, -1]], head: ['head', [.4, 1.6, -1], [.2, 1, 0]], cannon: ['barrel', [0, -1.5, 0], [.3, 1, 0]],
    fist: ['hand', [0, -.6, 0], [-.3, 1, 0]], missilesL: ['rackL', [0, 1.6, 0], [0, 1, 0]], missilesR: ['rackR', [0, 1.6, 0], [0, 1, 0]] };
  for (const n in smoke) smoke[n] = rig.emitter(...smoke[n], 1.7, 3, 1); const muzzle = rig.emitter('barrel', [0, -4.8, 0], [0, -1, 0], 1.3, 7); rig.finish();

  const at = (bone, x, y, z) => rig.anchor(bone, x, y, z), part = (name, object, radius, weak = false) => ({ name, object, radius, weak });
  const anchors = { cannon: at('barrel', 5.3, -6.1, .1), fist: at('hand', -5.3, -5, .1), chest: at('core', 0, 2.75, -3.2),
    missilesL: at('rackL', -4.95, 7.95, -1.7), missilesR: at('rackR', 4.95, 7.95, -1.7), mouth: at('jaw', 0, 7.25, -1.8), cockpit: at('chest', 0, 6.6, -2.2) };
  const parts = [part('chest', at('core', 0, 2.75, -2.6), 2, true), part('head', at('head', 0, 8.7, -.3), 2.4),
    part('cannon', at('barrel', 5.3, -2.6, .1), 2.2), part('fist', at('hand', -5.3, -4.2, .1), 2.4), part('missilesL', at('rackL', -4.95, 7.95, .3), 2),
    part('missilesR', at('rackR', 4.95, 7.95, .3), 2)];
  const aimAt = new V(0, 0, -60), lane = new V(), tgt = new V(), axis = new V(), idle = { action: 'idle', k: 0 }, home = new V(); let rotor = 0, spin = 0;

  function pose(t) {
    root.position.set(v.x + m.jx, v.y + m.jy, v.z);
    b.hips.rotation.set(v.pitch - v.bend * .15, v.yaw - v.waist * .4, v.roll); b.waist.rotation.set(-v.bend * .4, v.waist * .5, v.lean);
    b.chest.rotation.set(-v.bend * .6 + m.jy * .05, v.waist * .9, v.lean + m.jx * .05); b.head.rotation.set(v.headX + v.bend * .4, v.headY, v.headZ);
    b.jaw.position.y = rest.jaw.y - Math.max(0, v.jaw * .32) - Math.max(0, f.mouth - .5) * .12;
    for (const [S1, e] of SIDES) {
      const right = e > 0, rx = right ? v.aRx : v.aLx, rz = right ? v.aRz : v.aLz, swing = (right ? S.s.aRz : S.s.aLz) * .05, brow = b['brow' + S1];
      brow.rotation.z = e * v.brow * -.22; brow.position.y = rest.browL.y - v.brow * .09;
      b['arm' + S1].rotation.set(rx, 0, e * rz); b['el' + S1].rotation.set(right ? v.eR : v.eL, 0, 0);
      // The shoulder plates follow the arm late and flap a little.
      b['pad' + S1].rotation.set(rx * .3, 0, e * (rz * .45 - .1 + v.pad)); b['pad2' + S1].rotation.set(rx * .1, 0, e * (rz * .25 - .05 + v.pad * 1.3 - swing));
      b['pad3' + S1].rotation.set(0, 0, e * (rz * .2 + v.pad * 1.6 - swing * 1.6));
      b['rack' + S1].rotation.x = -v.bend * .25; b['hatch' + S1].rotation.x = -v.hatch * 2;
      b['leg' + S1].rotation.set(v.legs + (right ? -.1 : .08), 0, e * .1 - v.roll * .4); b['shin' + S1].rotation.x = v.knees - (right ? .15 : .3);
      b['foot' + S1].rotation.x = -.35;
      for (let i = 1; i < 4; i++) {
        const w = .16 + Math.abs(v.skirt) * .3 + Math.sin(t * 1.5 + i + e) * .035;
        b['skirt' + i + S1].rotation.set(i === 1 ? w + v.skirt * .7 : i === 3 ? -w : 0, 0, i === 1 ? e * .1 : e * w);
      }
      for (let i = 0; i < 6; i++) {
        const flap = Math.sin(t * 4.2 - i * .9 + (right ? 0 : .8)) * (.07 + i * .035), drag = clamp(S.s.z * .03, -.2, .2);
        b['flag' + i + S1].rotation.set((i ? .1 : .2) + flap - drag, Math.sin(t * 3.1 - i * .7) * .08, Math.sin(t * 2.2 - i * .5) * .03);
      }
      for (let i = 0; i < 9; i++) { const away = i < (f.gone + (right ? 1 : 0)) >> 1; b['mis' + i + S1].scale.setScalar(away || f.dead ? 1e-4 : 1); }
    }
    b.skirt0.rotation.x = .12 + v.skirt + Math.sin(t * 1.7) * .03;
    for (let i = 0; i < 4; i++) {
      b['fA' + i].rotation.x = -.15 - v.grip * 1.45 - Math.sin(t * 1.3 + i * .6) * .06 * (1 - v.grip); b['fB' + i].rotation.x = -.2 - v.grip * 1.6;
    }
    b.thumb.rotation.set(-.3 - v.grip * .5, 0, .5 - v.grip * .9); b.thumb2.rotation.set(-v.grip * .4, 0, -v.grip * .9);
    for (let i = 0; i < 6; i++) {
      const a = (i + .5) / 6 * TAU; b['petal' + i].quaternion.setFromAxisAngle(axis.set(Math.cos(a), -Math.sin(a), 0), -v.petals * 2.1);
    }
  }
  // Rocket punch: the glove leaves the elbow for a point in rig space, with a telescopic chain behind it.
  function launch(t, fly) {
    const glove = b.glove; glove.position.copy(rest.glove); glove.quaternion.identity();
    if (fly > .001) {
      // knuckles are 6 m ahead of the glove's origin
      b.elL.updateWorldMatrix(true, false); b.elL.worldToLocal(rig.world(lane, home)); axis.copy(home).sub(rest.glove).normalize();
      home.addScaledVector(axis, -6);
      glove.position.lerp(home, fly); glove.quaternion.setFromUnitVectors(DOWN, axis).slerp(_q2.identity(), 1 - Math.min(1, fly * 6));
    }
    const span = glove.position.distanceTo(rest.glove) / 16;
    for (let i = 0; i < 16; i++) {
      const l = b['link' + i]; if (span < .02) { l.scale.setScalar(1e-4); continue; } l.scale.set(1, Math.max(1, span / .56), 1);
      l.position.copy(rest.glove).lerp(glove.position, i / 16); l.quaternion.setFromUnitVectors(DOWN, axis);
    }
    b.fireG.scale.set(1, .3 + fly * 1.2 + v.eL * .1, 1);
  }
  function light(t, s, br) {
    const L = (n, x) => rig.setLamp(n, x), night = s.night ?? 0, on = f.run, eye = br.head ? (Math.sin(t * 23) + Math.sin(t * 7) > .4 ? .5 : .04) : 1;
    L('run', on * (.8 + night * .3)); L('windows', on * .55); L('eyesR', f.eyes); L('eyesL', f.eyes * eye); L('mouth', f.mouth);
    L('crest', on * (.5 + .2 * Math.sin(t * 1.9))); L('cockpit', on * .7); L('vents', .35 + f.hiss * .8);
    L('reactor', f.reactor); L('reactorFx', f.core); L('thrust', f.thrust); L('flame', f.thrust * .55); L('hatch', f.hatch * on); L('knuckle', f.knuckle * on);
    L('gloveFire', f.burn * .8); L('fistFx', Math.max(0, f.knuckle - .6) * .15 * (1 - f.fly) + (f.burn > 0 ? .15 : 0)); L('chain', .9);
    L('muzzle', f.muzzle * on); L('charge', f.charge * 1.1); for (let i = 0; i < 6; i++) L('coil' + i, on * (.12 + clamp(f.coil * 6 - i) * 1.5));
    b.coreFx.scale.setScalar(.75 + f.core * .75); b.charge.scale.setScalar(Math.max(1e-3, f.charge * (1.5 + Math.sin(t * 31) * .12)));
    b.core.rotation.z = t * (.6 + v.petals * 2.5);
    const flicker = f.thrust * (1 + Math.sin(t * 47) * .08 + Math.sin(t * 31) * .06) * (1 + S.s.y * .12);
    for (const n of ['fireFL', 'fireFR', 'fireBL', 'fireBR']) b[n].scale.set(1, Math.max(.01, flicker), 1);
  }
  function wear(dt, k, hp, br) {
    for (const n in smoke) {
      const on = br[n] ? 1 : 0, e = smoke[n]; rig.setBurn(n, damp(rig.getBurn(n), on * (n === 'head' ? .6 : 1), 4, dt));
      e.power = damp(e.power, on || f.dead && (n === 'chest' || n === 'head') && k > .2 ? .8 : 0, 2, dt); e.spark = on || f.dead && f.dead < .7 ? 1 : 0;
    }
    rig.setBurn('body', damp(rig.getBurn('body'), smooth(.55, 0, hp) * .35 + (f.dead ? step(k, .3, .8) * .45 : 0), 3, dt));
    for (const e of vents) e.power = damp(e.power, clamp(f.hiss) * .8, f.hiss > e.power ? 9 : 2, dt);
    muzzle.power = f.puff > .02 ? clamp(f.puff * 1.6) : damp(muzzle.power, 0, 4, dt);
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s);
    if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') rig.repair(); }
    rig.local(s.target ?? ZERO, tgt); aimAt.lerp(tgt, 1 - Math.exp(-6 * dt));
    const lookY = clamp(Math.atan2(-aimAt.x, -aimAt.z), -.6, .6), lookX = clamp(Math.atan2(aimAt.y - 8, Math.hypot(aimAt.x, aimAt.z)), -.4, .4);
    // Breathing hover, shared by every action.
    Object.assign(p, MECH_REST); Object.assign(f, MECH_LOOK); p.x = Math.sin(t * .37) * .6; p.y = Math.sin(t * .9) * .5; p.roll = Math.sin(t * .37 + 1) * .035;
    p.pitch = -.05 + Math.sin(t * .9 + 1) * .02; p.yaw = lookY * .35; p.headY = lookY * .7; p.headX = lookX; p.waist = Math.sin(t * .45) * .05;
    p.aRx += Math.sin(t * .9 + .6) * .05; p.aLx += Math.sin(t * .9 + .2) * .06; p.legs += Math.sin(t * .9 - .7) * .06;
    f.reactor += .14 * Math.sin(t * 2.6); f.hiss = Math.max(0, Math.sin(t * .8) - .82) * 4; f.mouth = .5 + .3 * Math.sin(t * 9) * Math.max(0, Math.sin(t * .6));
    mechActs[a]?.(p, f, k, t, s, m); if (hp < .35) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .15; f.hiss += .25; }
    p.pad = clamp(-S.s.y * .05 + S.s.roll * .1, -.3, .3); p.skirt = clamp(S.s.z * -.07 - S.s.y * .04, -.5, .5); S.step(dt);
    m.shiver(dt, t, f.shake, s.hurt ?? 0);
    pose(t); rig.aim(b.elR, s.target ?? ZERO, v.aim); spin = damp(spin, Math.max(.6, f.spin), 2.5, dt); rotor += spin * dt; b.rotor.rotation.y = rotor;
    b.barrel.position.y = rest.barrel.y + v.recoil; launch(t, f.fly); light(t, s, br); wear(dt, k, hp, br);
    posePilot(king, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .37) + v.waist, look: lookY * .5, flail: f.flail }); escape.update(dt, t, f.eject);
    rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + king.tris };
}

// ───────────────────────────── 7. Robo Serpent ─────────────────────────────
const JADE = '#0e9a80', DEEP = '#0a4650', CREAM = '#d8c79a', FLAME = '#e2451f', SEGS = 18, GAP = 3.05, NECK = 2.0, CORES = [1, 4, 7, 10, 13, 16],
  WINGS = [2, 9];
const girth = i => i < 5 ? lerp(.82, 1.04, i / 5) : lerp(1.04, .42, ((i - 5) / (SEGS - 6)) ** 1.25);
const arcShell = (prof, arc, mid = PI, sides = 12) => lathe(prof, sides, { arc, start: mid - arc / 2 });

function buildSerpent() {
  const k = new Kit(23); k.bone('head', null, 0, 0, 0); k.bone('jaw', 'head', 0, -.35, -.9); k.bone('throat', 'head', 0, -.1, -2.2);
  k.bone('seat', 'head', 0, 2.35, -.35); k.bone('lid', 'head', 0, 3.4, .6); k.bone('chute', null, 0, 0, 0);
  buildSerpentHead(k); for (let i = 0; i < SEGS; i++) buildSegment(k, i);
  // tail: fan of blades and a thruster cluster
  const z = NECK + (SEGS - .5) * GAP; k.bone('tail', 'seg' + (SEGS - 1), 0, 0, z); k.on('tail', 'body');
  k.lathe('panel', GUN, [[.72, -.6], [.8, 0], [.5, 1.6], [.3, 2.0], [0, 2.0]], [0, 0, z], { rot: FRONT, sides: 14 });
  k.torus('metal', GOLD, [0, 0, z], .82, .09, { rot: FRONT, sides: 18, tube: 4 });
  k.torus('metal', GOLD, [0, 0, z + 1.1], .66, .07, { rot: FRONT, sides: 16, tube: 4 });
  k.torus('glow', '#3affc0', [0, 0, z + .55], .74, .06, { rot: FRONT, sides: 16, tube: 4, lamp: 'run' });
  k.within([0, 0, z + 2.1], [-PI / 2, 0, 0], () => {
    thruster(k, [0, 0, 0], .36); k.add('energy', '#3ad8ff', flameShape(.3, 2.6), [0, -.3, 0], { lamp: 'flame' });
  });
  for (const [a, l] of [[0, 1.25], [.6, 1], [-.6, 1], [PI, .8]]) k.within([0, 0, z], [0, 0, a], () => {
    k.plate('paint', FLAME, blade([[.2, 0, .5], [1.6, .9, .75], [3.4, 2.0 * l, .5], [5.2 * l, 2.4 * l, .04]], 4).map(([x, y]) => [x, y + .3]), .16, [0, 0, 0],
      { rot: [0, -PI / 2, 0], c: .06, edge: GOLD });
    k.plate('glow', AMBER, blade([[.9, .6, .05], [2.4, 1.5, .08], [4.2 * l, 2.3 * l, .02]], 4).map(([x, y]) => [x, y + .3]), .22, [0, 0, 0],
      { rot: [0, -PI / 2, 0], c: .02, lamp: 'frill' });
  });
  parachute(k, 'chute', '#ffcf5a', '#2aa84a'); return k;
}

function buildSerpentHead(k) {
  k.on('head', 'head');
  // Soft armour shells come from the sculpting tool; hard details are bolted on.
  const s = new Sculpt({ res: .22, blend: .35, color: JADE }); s.bone('r', null);
  s.ball('r', [0, .95, -.9], [2.05, 1.6, 2.2]); s.box('r', [0, .75, -4.3], [1.35, .62, 2.3], .5, { k: .6 });
  s.ball('r', [0, 1.15, -6.2], [1.3, .72, .85], { k: .4 });
  s.mirror(x => {
    s.ball('r', [1.75 * x, .15, -1.4], [.7, 1.0, 1.3]); s.ball('r', [1.2 * x, 1.75, -2.7], [.95, .8, 1.0], { k: .3 });
    s.ball('r', [.68 * x, 1.6, -6.45], [.42, .34, .42], { k: .2 });
    s.limb('r', [1.3 * x, .55, -2.6], [1.2 * x, .5, -6.2], .28, .24, { color: '#0b6f66', k: .15 });
  });
  s.cut.box('r', [0, -.35, -4.6], [1.02, .55, 2.6], .2, { k: .1 });
  s.mirror(x => { s.cut.ball('r', [1.28 * x, 1.95, -3.35], .84, { k: .12 }); s.cut.ball('r', [.72 * x, 1.68, -6.95], [.2, .17, .3], { k: .08 }); });
  k.add('paint', '#ffffff', sculpted(s, (p, n, c) => { if (p.y > 1.2 && Math.abs(p.x) < .42 && p.z > -6) c.set(DEEP); }), [0, 0, 0], { tone: 0 });
  // mouth: dark roof, throat furnace
  k.box('metal', DARK, [0, .1, -4.2], [2.0, .2, 4.4], { c: .08 });
  k.lathe('metal', GUN, [[1.0, 0], [1.0, -.5], [.75, -.6], [.7, 0]], [0, -.1, -1.9], { rot: FRONT, sides: 18 });
  k.lathe('glow', '#ff5a1e', [[.72, 0], [0, .1]], [0, -.1, -2.05], { rot: FRONT, sides: 18, lamp: 'throat', flip: true });
  k.on('throat'); k.add('energy', '#ff4a1e', orbShape(1), [0, -.1, -2.2], { lamp: 'throatFx' });
  k.add('energy', '#ffc060', orbShape(.55), [0, -.1, -2.2], { lamp: 'throatFx' });
  k.on('head');
  // snout bands
  for (let i = 0; i < 5; i++) k.box('metal', GOLD, [0, 1.42 - i * .015, -3.5 - i * .55], [1.7 - i * .1, .13, .2], { c: .05 });
  k.plate('metal', GOLD, [[-.5, 0], [.5, 0], [.34, .7], [0, 1.5], [-.34, .7]], .3, [0, 1.75, -2.6], { rot: [-.9, 0, 0], c: .08 });
  k.ball('glow', '#5affc8', [0, 2.2, -2.6], .2, { lamp: 'run' });
  k.both((S, x) => {
    // teeth: big, blunt and slightly uneven, one of them gold
    for (let i = 0; i < 6; i++) {
      const h = .5 + (i * 37 % 5) * .07, w = .17 + (i % 3) * .02;
      k.lathe(S === 'L' && i === 1 ? 'metal' : 'smooth', S === 'L' && i === 1 ? GOLD : IVORY, [[w, .1], [w * 1.05, -h * .4], [w * .55, -h * .9], [0, -h]],
        [1.16 - i * .02, .15, -6.35 + i * .6], { sides: 8, rot: [.05 * (i % 3), 0, .1] });
    }
    k.lathe('smooth', IVORY, [[.2, .1], [.2, -.3], [.1, -.55], [0, -.6]], [.42, .2, -6.75], { sides: 8, rot: [-.1, 0, 0] });
    // eyes
    k.bone('eye' + S, 'head', 1.28 * x, 1.95, -3.05); k.on('eye' + S); k.ball('smooth', '#d9d6c8', [1.28, 1.95, -3.05], .8, { sides: 20, rings: 14, tone: 0 });
    k.lathe('glow', '#ffb21e', [[.5, .02], [.44, -.1], [0, -.18]], [1.28, 1.95, -3.7], { rot: FRONT, sides: 20, lamp: 'eyes' + S, tone: 0 });
    k.torus('metal', DARK, [1.28, 1.95, -3.71], .5, .07, { rot: FRONT, sides: 20 });
    k.ball('metal', '#101014', [1.28, 1.95, -3.86], .21, { s: [.75, 1.25, .4] });
    k.ball('glow', '#ffffff', [1.12, 2.12, -3.9], .09, { lamp: 'run', s: [1, 1, .5] });
    k.on('head'); k.torus('metal', GOLD, [1.28, 1.95, -3.2], .86, .09, { rot: [PI / 2 + .12, 0, -.12], sides: 24 });
    k.bone('eyelid' + S, 'head', 1.28 * x, 1.95, -3.05); k.on('eyelid' + S);
    k.add('paint', '#0c7d6c', lathe([...Array(7)].map((_, i) => {
      const a = i / 6 * PI / 2; return [Math.cos(a) * .9, Math.sin(a) * .9];
    }), 18, { start: PI * .5, arc: PI }), [1.28, 1.95, -3.05]);
    k.add('metal', GOLD, lathe([[.86, -.05], [.95, -.05], [.95, .06], [.86, .06]], 18, { start: PI * .5, arc: PI }), [1.28, 1.95, -3.05]);
    k.bone('brow' + S, 'head', 1.3 * x, 2.95, -3.2); k.on('brow' + S);
    k.plate('metal', GOLD, blade([[-.95, -.2, .12], [-.2, .05, .27], [.6, .3, .24], [1.3, .85, .03]]), .36, [1.3, 2.95, -3.35], { c: .1 });
    k.plate('paint', FLAME, blade([[-.5, -.02, .05], [.1, .16, .11], [.8, .46, .03]]), .4, [1.3, 2.95, -3.36], { c: .06 });
    k.on('head');
    // cheek machinery
    k.lathe('metal', GUN, [[.95, .1], [.95, -.12], [.7, -.22], [0, -.22]], [2.2, -.05, -1.0], { rot: [0, 0, PI / 2], sides: 20 });
    k.torus('metal', GOLD, [2.4, -.05, -1.0], .82, .09, { rot: [0, 0, PI / 2], sides: 22 });
    k.lathe('metal', STEEL, [[.45, 0], [.45, -.12], [.3, -.18], [0, -.18]], [2.42, -.05, -1.0], { rot: [0, 0, PI / 2], sides: 6 });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU; k.bar('glow', AMBER, [2.44, -.05 + Math.cos(a) * .6, -1.0 + Math.sin(a) * .6], [.05, .1, .1], { lamp: 'run', blink: true });
    }
    vent(k, [1.95, .95, -4.4 + 2.6], .8, .5, 4, { rot: [0, -PI / 2, -.2] }); lights(k, [1.42, .82, -3.6], [0, 0, -.42], 6, [.06, .09, .22], '#5affc8');
    k.pipe('metal', DARK, [[1.9, -.6, .4], [2.2, -.3, -.2], [2.1, .5, .3], [1.6, 1.1, .9]], .16, { ribs: 12 });
    greebles(k, [2.02, .55, .1], 1.2, .8, 8, { rot: [0, -PI / 2, 0] });
    // horns: ridged, sweeping back
    const horn = pipe([[1.15, 2.2, -.7], [1.9, 3.3, .2], [2.5, 4.4, 1.8], [2.4, 5.6, 3.4], [2.9, 6.8, 4.2]],
      t => .52 * (1 - t) ** .8 * (1 + .1 * (Math.round(t * 28) & 1)) + .02, { sides: 10, n: 28 });
    k.add('metal', GOLD, horn, [0, 0, 0]);
    k.add('metal', GOLD, pipe([[2.2, 3.9, 1.0], [3.0, 4.3, 1.0], [3.5, 5.1, 1.5]], t => .24 * (1 - t) + .02, { sides: 8, n: 8 }));
    k.torus('metal', GUN, [1.2, 2.3, -.6], .58, .13, { rot: [.7, 0, -.5], sides: 16 });
    // frill of fins behind the cheeks
    for (let i = 0; i < 5; i++) {
      const a = .35 + i * .52, n = 'frill' + i + S, px = Math.sin(a) * 1.75, py = Math.cos(a) * 1.75 + .4; k.bone(n, 'head', px * x, py, .7); k.on(n);
      k.within([px, py, .7], [0, 0, -a], () => {
        const l = [1.15, 1.3, 1.25, 1.05, .8][i];
        k.plate('paint', FLAME, blade([[0, 0, .3], [.05, 1.5 * l, .62], [-.05, 2.8 * l, .4], [-.25, 3.9 * l, .03]], 3), .12, [0, 0, .1],
          { c: .05, edge: GOLD });
        k.plate('metal', GOLD, blade([[0, -.1, .16], [.03, 1.4 * l, .1], [-.05, 2.9 * l, .04]], 3), .24, [0, 0, .08], { c: .04 });
        for (const u of [-.26, .3]) k.plate('glow', AMBER, blade([[u * .7, .5 * l, .03], [u, 1.5 * l, .05], [u * .5, 2.7 * l, .02]], 2), .16, [0, 0, .1],
          { c: .01, lamp: 'frill' });
        k.ball('metal', STEEL, [0, 0, .05], .24, { sides: 10, rings: 6 });
      });
    }
    // whiskers
    for (let i = 0; i < 8; i++) k.bone('wh' + i + S, i ? 'wh' + (i - 1) + S : 'head', (1.25 + i * .72) * x, 1.05 + Math.sin(i * .55) * .5, -6.5 + i * .12);
    const pts = [...Array(8)].map((_, i) => [1.25 + i * .72, 1.05 + Math.sin(i * .55) * .5, -6.5 + i * .12]), skin = px => {
      const t = clamp((Math.abs(px) - 1.25) / .72, 0, 6.999), i = Math.floor(t); return ['wh' + i + S, 'wh' + (i + 1) + S, t - i];
    };
    k.add('metal', GOLD, pipe(pts, t => .15 * (1 - t * .75), { sides: 7, n: 26 }), [0, 0, 0], { skin }); k.on('wh7' + S);
    k.ball('glow', AMBER, pts[7], .22, { lamp: 'run' }); k.on('head'); k.torus('metal', GOLD, [1.22, 1.05, -6.5], .22, .08, { rot: [0, 0, PI / 2], sides: 12 });
  });
  // cockpit on the forehead
  k.lathe('metal', DARK, [[1.05, .1], [1.0, -.5], [0, -.6]], [0, 2.65, -.55], { sides: 20, flip: true });
  k.lathe('metal', GOLD, [[1.05, -.3], [1.3, -.25], [1.32, 0], [1.2, .12], [1.06, .1]], [0, 2.65, -.55], { sides: 28 });
  k.box('glow', CYAN, [0, 2.6, -1.3], [.8, .2, .08], { lamp: 'cockpit', rot: [-.5, 0, 0], power: .5 });
  k.on('lid'); k.add('glass', '#ffffff', ball(1.18, 24, 10, .5, 1), [0, 2.72, -.55]);
  for (const a of [-.8, .8]) k.add('metal', GOLD, lathe([...Array(9)].map((_, i) => {
    const t = i / 8 * PI / 2; return [Math.cos(t) * 1.2, Math.sin(t) * 1.2];
  }), 1, { start: PI + a - .03, arc: .06 }), [0, 2.72, -.55]);
  // lower jaw with a grand underbite and a tongue
  k.on('jaw'); const j = new Sculpt({ res: .24, blend: .3, color: '#0b7e70' }); j.bone('r', null); j.box('r', [0, -1.0, -4.0], [1.3, .38, 2.7], .3);
  j.ball('r', [0, -.95, -6.7], [1.25, .55, .75], { k: .4 });
  j.mirror(x => {
    j.limb('r', [1.25 * x, -.75, -1.4], [1.35 * x, -.7, -6.2], .32, .28, { k: .15, color: JADE }); j.ball('r', [1.5 * x, -.5, -1.4], [.45, .7, .7]);
  });
  j.cut.box('r', [0, -.55, -4.2], [.95, .35, 2.6], .15, { k: .1 });
  k.add('paint', '#ffffff', sculpted(j, (p, n, c) => { if (p.y < -1.2) c.set(CREAM); }), [0, 0, 0], { tone: 0 });
  k.both((S, x) => {
    k.lathe('metal', GOLD, [[.36, -.1], [.36, .15], [.3, .3], [.3, .1]], [.9, -.55, -7.0], { sides: 12 });
    k.lathe('smooth', IVORY, [[.3, 0], [.3, .5], [.2, 1.05], [.07, 1.45], [0, 1.5]], [.9, -.45, -7.0], { sides: 12, rot: [-.08, 0, -.12] });
    for (let i = 0; i < 5; i++) k.lathe('smooth', IVORY, [[.15, 0], [.15, .2], [.07, .42], [0, .46]], [1.2, -.55, -6.0 + i * .75], { sides: 8 });
    piston(k, [1.62, -.3, -.6], [1.45, -.85, -2.4], .14); bolts(k, GOLD, [[1.66, -.7, -3.2], [1.66, -.7, -4.0], [1.66, -.7, -4.8]], .1, [0, 0, -PI / 2]);
  });
  for (const [x, l] of [[0, 1.9], [-.5, 1.4], [.5, 1.4]]) k.plate('paint', FLAME, blade([[0, 0, .26], [.05, -.7 * l, .3], [-.15, -1.5 * l, .03]], 4), .16,
    [x, -1.3, -6.4], { rot: [.25, 0, x * .4], c: .05, edge: GOLD });
  for (let i = 0; i < 4; i++) k.bone('tong' + i, i ? 'tong' + (i - 1) : 'jaw', 0, -.62, -2.6 - i * 1.1);
  // round tip, a groove down the middle, gently arched
  const tongue = box(1.2, .26, 4.4, .12, { seg: [4, 1, 12] }).deform((x, y, z) => {
    const t = (2.2 - z) / 4.4, w = Math.sqrt(1 - Math.max(0, t) ** 5 * .9);
    return [x * w, y + Math.sin(t * PI) * .18 - (1 - Math.min(1, Math.abs(x) * 2.4)) * .09, z];
  });
  k.add('smooth', '#d8406a', tongue, [0, -.62, -4.6], { tone: 0, skin: (x, y, z) => {
    const t = clamp((-2.6 - z) / 1.1, 0, 2.999), i = Math.floor(t); return ['tong' + i, 'tong' + (i + 1), t - i];
  } });
}
// Turn a sculpted mesh into a Shape that keeps its painted colours.
function sculpted(s, paint) {
  if (paint) s.paint(paint); const G = s.buildStatic(null).geometry, g = new Shape(); g.p = [...G.attributes.position.array];
  g.n = [...G.attributes.normal.array]; g.c = G.attributes.color.array; g.i = [...G.index.array]; g.e = new Array(g.p.length / 3).fill(0); return g;
}

function buildSegment(k, i) {
  const z = NECK + i * GAP, core = CORES.indexOf(i), name = 'seg' + i, r = girth(i), at = [0, 0, z]; k.bone(name, null, 0, 0, z);
  k.on(name, core >= 0 ? 'core' + (core + 1) : 'body');
  k.within(at, null, () => {
    // spine tube, joint bellows and the ring of light between segments
    k.lathe('panel', GUN, [[1.5, -1.3], [1.62, -1.1], [1.62, 1.1], [1.5, 1.3]], [0, 0, 0], { rot: FRONT, sides: 18 });
    k.lathe('metal', DARK, [[1.3, 1.2], [1.45, 1.36], [1.22, 1.52], [1.4, 1.7], [1.25, 1.85]], [0, 0, 0], { rot: FRONT, sides: 12 });
    k.torus('glow', core >= 0 ? AMBER : '#3affc0', [0, 0, -1.36], 1.55, .1, { rot: FRONT, sides: 18, tube: 4, lamp: 'ring' + i });
    // overlapping back shells with gold trailing rims
    for (let j = 0; j < 2; j++) {
      const o = -1.2 + j * 1.2, a = 3.7 - j * .1, R = 1.95 + j * .06;
      k.add('paint', j ? JADE : '#0c7d70', arcShell([[R - .12, o - .1], [R + .08, o], [R + .3, o + 1.05], [R + .28, o + 1.32], [R + .12, o + 1.36]], a),
        [0, 0, 0], { rot: FRONT, tone: .25 });
      k.add('metal', GOLD, arcShell([[R + .22, o + 1.16], [R + .38, o + 1.18], [R + .38, o + 1.36], [R + .2, o + 1.4]], a + .03), [0, 0, 0], { rot: FRONT });
    }
    // belly plates
    for (let j = 0; j < 3; j++) {
      const o = -1.3 + j * .88;
      k.add('paint', CREAM, arcShell([[1.72, o], [1.9, o + .06], [1.95, o + .7], [1.84, o + .88]], 1.75, 0, 8), [0, 0, 0], { rot: FRONT, tone: .2 });
    }
    k.both(() => {
      // machinery seam along each flank
      k.within([1.72, -.92, 0], [0, -PI / 2, 0], () => {
        k.box('metal', GUN, [0, 0, 0], [2.3, .5, .3], { c: .08 }); greebles(k, [-.55, 0, -.14], 1.2, .4, 5);
        lights(k, [.2, .06, -.17], [.2, 0, 0], 5, [.12, .16, .05], '#ffe2a0', 'windows');
      });
      k.pipe('metal', FLAME, [[1.7, -1.35, -1.3], [1.85, -1.3, 0], [1.7, -1.35, 1.4]], .1, { ribs: 5, sides: 4 });
      k.plate('metal', GOLD, [[-.3, 0], [.5, 0], [.75, .75], [.1, .5]], .16, [1.15, 2.02, .1], { rot: [0, -PI / 2, -.55], c: .05 });
      bolts(k, GOLD, [[1.72, 1.3, -.5], [1.72, 1.3, .4]], .1, [0, 0, -.9]);
    });
    if (core < 0) k.both(() => vent(k, [2.28, .1, .15], 1.0, .55, 4, { rot: [0, -PI / 2, 0], glow: '#3affc0' }));
  }, [r, r, 1]);
  // dorsal fin sways on its own bone
  const fh = (i < 12 ? 1.9 - i * .05 : 1.3) * r; k.bone('fin' + i, name, 0, 2.05 * r, z); k.on('fin' + i);
  k.within([0, 2.0 * r, z], [0, -PI / 2, 0], () => {
    k.plate('paint', FLAME, blade([[-.9, 0, .3], [-.35, .75 * fh / 1.7, .55], [.55, 1.45 * fh / 1.7, .42], [1.6, 1.9 * fh / 1.7, .03]],
      4).map(([x, y]) => [x, Math.max(-.1, y)]), .16, [0, 0, 0], { c: .06, edge: GOLD });
    k.plate('glow', AMBER, blade([[-.5, .3, .04], [.2, 1.0 * fh / 1.7, .07], [1.0, 1.5 * fh / 1.7, .02]], 3), .22, [0, 0, 0], { c: .02, lamp: 'frill' });
  });
  if (core >= 0) {                    // weak spot: a big lamp on both flanks under a shutter ring
    k.on(name, 'core' + (core + 1));
    k.both(() => k.within([2.3 * r, .15 * r, z], [0, -PI / 2, 0], () => {
      k.lathe('metal', GUN, [[.7, .3], [1.18, .25], [1.22, .05], [1.05, -.2], [.86, -.22], [.8, .1]], [0, 0, 0], { rot: FRONT, sides: 20 });
      k.torus('metal', GOLD, [0, 0, -.2], .98, .08, { rot: FRONT, sides: 20, tube: 4 });
      k.lathe('glow', AMBER, [[.8, .1], [.66, -.2], [.4, -.36], [0, -.42]], [0, 0, 0], { rot: FRONT, sides: 20, lamp: 'core' + core });
      for (let j = 0; j < 4; j++) k.within([0, 0, 0], [0, 0, j * PI / 2 + PI / 4], () => k.bar('metal', STEEL, [0, .62, -.3], [.12, .5, .16]));
    }, r));
    k.armour('guard' + core, name, 0, 1.6 * r, z, .16 + core * .15, 'core' + (core + 1));
    k.both(() => k.within([2.3 * r, .15 * r, z], [0, -PI / 2, 0], () => {
      for (let j = 0; j < 3; j++) k.within([0, 0, 0], [0, 0, (j - 1) * .8],
        () => k.plate('paint', CREAM, [[-.42, 1.02], [.42, 1.02], [.55, 1.7], [0, 1.95], [-.55, 1.7]], .2, [0, 0, -.12], { c: .07, edge: GOLD }));
    }, r));
  }
  if (WINGS.includes(i)) k.both((S, x) => {        // side fins with jets
    const n = 'wing' + i + S; k.bone(n, name, 1.9 * r * x, -.5 * r, z); k.on(n, 'body'); k.within([1.9 * r, -.5 * r, z], [PI / 2 - .15, 0, -.1], () => {
      k.ball('metal', STEEL, [0, 0, 0], .5);
      k.plate('paint', JADE, [[0, -.8], [2.2, -.35], [4.6, 1.6], [3.3, 1.35], [3.4, 2.1], [2.0, 1.5], [1.7, 2.2], [.2, 1.1]], .24, [0, 0, 0],
        { c: .08, edge: GOLD });
      k.plate('paint', FLAME, [[.7, -.2], [2.0, .05], [3.2, 1.1], [2.0, .9], [.8, .7]], .32, [0, 0, 0], { c: .06, edge: GOLD });
      k.bar('glow', '#3affc0', [1.3, .25, 0], [1.2, .08, .4], { lamp: 'run', rot: [0, 0, .3] });
      k.within([1.2, 1.3, .1], [0, 0, PI], () => {
        thruster(k, [0, 0, 0], .42); k.add('energy', '#3ad8ff', flameShape(.36, 3), [0, -.4, 0], { lamp: 'flame' });
      }); });
  });
  if (i % 3 === 0) k.both((S, x) => {               // missile hatches
    const n = 'pod' + i + S; k.on(name, 'body');
    k.within([1.45 * r, 1.42 * r, z - .1], [0, 0, -.8], () => {
      k.box('metal', DARK, [0, 0, 0], [.9, .3, 1.5], { c: .06 });
      for (let j = 0; j < 3; j++) k.lathe('paint', FLAME, [[.15, 0], [.13, .2], [0, .4]], [0, .1, (j - 1) * .45], { sides: 8 });
    });
    k.bone(n, name, 1.1 * r * x, 1.8 * r, z - .1); k.on(n);
    k.within([1.45 * r, 1.42 * r, z - .1], [0, 0, -.8], () => {
      k.box('paint', '#0c7d70', [0, .3, 0], [1.05, .2, 1.65], { c: .06, edge: GOLD }); k.bar('glow', '#ff5a1e', [0, .42, 0], [.5, .04, .1], { lamp: 'hatch' });
    });
  });
}

const SERPENT_SPRINGS = { ox: [1, .6], oy: [1, .6], oz: [1, .6], jaw: [2.8, .5], look: [.9, .9], nod: [1.4, .5], tilt: [1.1, .45], frill: [1.8, .35],
  lid: [3.5, .7], brow: [3, .5], tongue: [1.2, .3], hatch: [1.8, .45], sway: [1, 1], lunge: [3.4, .8], spread: [1, 1], dizzy: [2, .8] };
// ox, oy, oz: head offset (oz towards the target, so that the face comes out in front of the body's coils).
// look: how much the head turns to the target instead of along the path.
const SERPENT_REST = { ox: 0, oy: 0, oz: 2.5, jaw: .06, look: .55, nod: .16, tilt: 0, frill: .3, lid: .25, brow: .15, tongue: 0, hatch: 0, sway: 1, lunge: 0,
  spread: 0, dizzy: 0 };
// wave: a pulse of light at this body position (0 head .. 1 tail), wake: how much of the body has power
const SERPENT_LOOK = { run: 1, wake: 9, eyes: .5, throat: .25, ball: 0, thrust: .8, snort: 0, fins: .7, wave: -1, waveGain: 0, dead: 0, eject: 0, shake: 0,
  mood: .3, laugh: 0, flail: 0 };

const serpentPose = {
  // Head back, jaw open, fire swelling in the throat. o: 0..1
  spit(p, f, o, k) {
    p.jaw = .12 + .62 * step(o, 0, .8); p.look = 1; p.nod = .2 + .06 * o; p.oz = 7 - 2.2 * o; p.oy += 1 + 1.2 * step(o, 0, .6); p.frill = .4 + .7 * o;
    p.lid = .5; p.brow = 1; f.throat = .4 + o * 2.4; f.ball = o; f.eyes = .55 + o * .3; f.wave = 1 - k; f.waveGain = 1.2; f.snort = .5 * o; f.fins = 1 + o;
    f.mood = 1; f.shake = o * o * .14;
  },
  // Neck coiled back, jaws wide, ready to snap.
  coil(p, f, w) {
    p.oz = 6 - 5 * w; p.oy += 2.5 * w; p.nod = .16 + .08 * w; p.jaw = lerp(.15, .95, w); p.look = 1; p.frill = .3 + w; p.brow = 1; p.lid = .15;
    f.throat = .4 + w * .5; f.eyes = .5 + w * .5; f.snort = w; f.fins = 1 + w; f.mood = 1;
  },
};
const serpentWarn = {
  fire(p, f, k) { serpentPose.spit(p, f, seg(k, .05, .9), k); },
  laser(p, f, k) { serpentPose.spit(p, f, seg(k, .05, .9) * .5, k); f.waveGain = 2; },
  punch(p, f, k) { serpentPose.coil(p, f, step(k, 0, .5) * .8); f.shake = k * .08; },
  missiles(p, f, k, t) {
    p.hatch = .14 * step(k, 0, .3) + Math.sin(t * 38) * .04; p.brow = .7; p.frill = .9; f.wave = (k * 2) % 1; f.waveGain = 1; f.laugh = .5;
  },
};
const serpentActs = {
  // Lights race from the tail to the head, the eyes snap on, then a huge roar.
  intro(p, f, k, t) {
    const roar = hump(k, .56, .64, .9, 1); f.wake = f.run = seg(k, .05, .5) * 1.1; f.fins = f.wake + roar;
    f.eyes = k < .5 ? 0 : k < .56 ? (Math.sin(t * 60) > 0 ? 1 : .1) : .5 + roar * .4; f.throat = .2 + roar * 2; f.ball = roar * .5; f.snort = f.laugh = roar;
    f.mood = .8; f.shake = roar * .4;
    p.lid = k < .5 ? 1 : .05; p.jaw = roar * .85; p.frill = .1 + roar * 1.25; p.nod = lerp(.2 + .4 * (1 - step(k, .48, .58)), .12, roar);
    p.tilt = Math.sin(t * 16) * .06 * roar; p.look = step(k, .4, .6) * .95; p.tongue = roar * .5; p.oz = 6 - 1.5 * roar;
  },
  aim(p, f, k, t, s) { (serpentWarn[s.next] ?? serpentWarn.fire)(p, f, k, t); },
  // Every shot snaps the head forward and claps the jaw.
  fire(p, f, k, t, s, m) {
    const x = m.kick; serpentPose.spit(p, f, smooth(.12, .5, m.since) * .7, k); p.jaw = Math.max(p.jaw, x > .4 ? .85 : 0); p.oz = lerp(p.oz, 10, x);
    p.nod += .1 * x; p.frill += .7 * x; p.lid = .3; f.throat = Math.max(f.throat * .8, 2.6 * x); f.laugh = .4; f.shake = x > .9 ? .6 : 0;
  },
  // Hatches ripple open along the back, rockets leave in a wave.
  missiles(p, f, k, t, s, m) {
    p.hatch = 1 - step(k, .97, 1); p.sway = 1.6; p.nod = .3; p.brow = .7; p.frill = .9; p.jaw = .15 + .06 * Math.sin(t * 18); f.wave = (k * 3) % 1;
    f.waveGain = 1; f.mood = .7; f.laugh = .5; f.shake = m.kick > .8 ? .2 : 0;
  },
  // Coil (to .4), snap at where the target was at the start (there at .55), swing home.
  punch(p, f, k, t, s, m) {
    const w = hump(k, m.warned ? -.5 : 0, .28, .38, .46), hit = hump(k, .42, .54, .64, .95); serpentPose.coil(p, f, w); p.lunge = hit; p.frill += hit * .3;
    p.jaw = lerp(.15, .95, Math.max(w, hump(k, .3, .42, .53, .57))); f.shake = k > .54 && k < .6 ? .9 : 0;
  },
  // A charge wave runs from the tail into the jaws (to .34), beam (.34 to .95).
  laser(p, f, k, t) {
    const gather = seg(k, .02, .34), on = hump(k, .33, .37, .93, .97); p.jaw = .2 + .75 * step(k, 0, .3); p.look = 1; p.oz = 7 - 1.5 * gather + 2 * on;
    p.oy += 1.5; p.nod = .22; p.tilt = Math.sin(t * 23) * .03 * on; p.frill = .4 + gather * .9; p.brow = 1; p.lid = .5;
    f.throat = .3 + gather * 1.6 + on * 2; f.ball = gather * (1 - on * .2) + on * .4; f.wave = on > .5 ? (t * 2.5) % 1 : 1 - gather; f.waveGain = 2;
    f.eyes = .6 + on * .4; f.fins = 1 + gather + on; f.snort = on; f.mood = 1; f.laugh = on * .6; f.shake = .1 * gather + .35 * on;
  },
  // Seeing stars: eyes roll, tongue out, the head weaves.
  stagger(p, f, k, t) {
    const w = hump(k, 0, .08, .82, 1); p.ox = Math.sin(t * 2.4) * 1.8 * w; p.oy += Math.sin(t * 4.8) * .8 * w; p.oz = 5 - 3.5 * w;
    p.tilt = Math.sin(t * 2.4 + .6) * .45 * w; p.nod = .2 + Math.cos(t * 2.4) * .2; p.look = .75; p.jaw = .5 * w; p.tongue = p.dizzy = w; p.lid = .45;
    p.brow = -1; p.frill = -.1;
    f.run = Math.sin(t * 31) > -.3 ? .9 : .25; f.eyes = .45; f.throat = .15; f.thrust = .5 + .4 * Math.sin(t * 15); f.fins = .3; f.snort = w * .6; f.mood = -1;
    f.flail = w * .8; f.shake = k < .12 ? .9 : 0;
  },
  // Cores burst from the tail forward, the pilot bails out at .5, the body comes apart and falls.
  defeat(p, f, k, t) {
    const fit = 1 - step(k, .4, .6), fall = step(k, .5, 1); p.ox = Math.sin(t * 7) * 1.6 * fit; p.oy += Math.sin(t * 9) * fit - fall * fall * 6;
    p.oz = -2 - 4 * k; p.tilt = Math.sin(t * 9) * .3 * fit + .5 * fall; p.nod = -.2 * fit + .8 * fall; p.look = .6 * fit; p.jaw = .7 * fit + .35; p.tongue = 1;
    p.dizzy = fit; p.lid = .3 + .5 * fall; p.brow = -1; p.frill = fit * (.7 + .5 * Math.sin(t * 11)) - .3 * fall; p.spread = fall; p.hatch = .6;
    f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.eyes = fit * (Math.sin(t * 40) > 0 ? .8 : .1); f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1);
    f.throat = f.thrust = f.fins = f.snort = fit; f.mood = -1; f.flail = 1; f.shake = .4 * fit;
  },
};

export function createSerpent() {
  const kit = buildSerpent(), rig = new Rig(kit, { tex: 'scales', scale: .55, bump: 7 }), { group, root, b, rest } = rig,
    pilot = buildPilot({ skin: '#b06cf0', belly: '#e3c4ff', suit: '#d8a01e' });
  const escape = new Escape(rig, pilot, [0, -.05, -.2], .74), S = new Springs(SERPENT_SPRINGS), { g: p, v } = S, f = {}, m = new Beats();
  const nose = [1, -1].map(x => rig.emitter('head', [.72 * x, 1.7, -7], [.35 * x, .2, -1], .9, 5)),
    flank = [3, 9].flatMap(i => [1, -1].map(x => rig.emitter('seg' + i, [x * 1.8, 1, .5], [x, .5, .2], 1.4, 4)));
  const smoke = CORES.map(i => rig.emitter('seg' + i, [0, 1.6 * girth(i), 0], [0, 1, .2], 2, 2.5, 1)),
    headSmoke = rig.emitter('head', [0, 2, -1], [0, 1, .2], 2, 3, 1);
  rig.finish();
  const at = (bone, x, y, z) => rig.anchor(bone, x, y, z), seg3 = NECK + 3 * GAP, mouth = at('head', 0, -.3, -7.4);
  const anchors = { mouth, cannon: mouth, fist: at('head', 0, .4, -7), chest: at('seg1', 0, 0, NECK + GAP), missilesL: at('seg3', -2.2, 2, seg3),
    missilesR: at('seg3', 2.2, 2, seg3), cockpit: at('head', 0, 3.4, -.55) };
  const parts = [{ name: 'head', object: at('head', 0, .9, -3), radius: 3.4, weak: false },
    ...CORES.map((i, c) => ({ name: 'core' + (c + 1), object: at('seg' + i, 0, .1, NECK + i * GAP), radius: 2.6 * girth(i) + .3, weak: true }))];

  // The path is sampled once per frame and measured in metres, so segments never bunch up or drift apart.
  // P[0] head, P[i + 1] segment i
  const N = 72, pts = Array.from({ length: N + 1 }, () => new V()), len = new Float32Array(N + 1), P = Array.from({ length: SEGS + 2 }, () => new V());
  const inv = new THREE.Matrix4(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), X = new V(), Y = new V(), Z = new V(), up = new V(0, 1, 0),
    tgt = new V(), lane = new V(), pull = new V(), hold = new V(), idle = { action: 'idle', k: 0 };
  // used when the game gives no path
  const spare = (u, t, out) => out.set(Math.sin(u * 7 - t * .8) * 6 * Math.min(1, u * 3), Math.sin(u * 5 + 1 - t * .6) * 3 * Math.min(1, u * 3), u * 56);
  const along = (d, out) => {
    let i = 0; while (i < N - 1 && len[i + 1] < d) i++; return out.lerpVectors(pts[i], pts[i + 1], (d - len[i]) / Math.max(1e-4, len[i + 1] - len[i]));
  };

  function follow(t, s) {
    group.updateMatrix(); inv.copy(group.matrix).invert(); let L = 0;
    for (let i = 0; i <= N; i++) {
      if (s.path) { s.path(i / N, pts[i]); pts[i].applyMatrix4(inv); } else spare(i / N, t, pts[i]); if (i) L += pts[i].distanceTo(pts[i - 1]); len[i] = L;
    }
    along(0, P[0]); for (let i = 0; i <= SEGS; i++) along(NECK + i * GAP, P[i + 1]);
    // Head offsets (rearing, lunging, trembling) fade out along the neck.
    tgt.copy(s.target ?? ZERO).applyMatrix4(inv); X.copy(tgt).sub(P[0]).normalize(); Y.crossVectors(X, _y).normalize();
    pull.set(m.jx * 1.3, v.oy + m.jy * 1.3, 0).addScaledVector(X, v.oz).addScaledVector(Y, v.ox);
    if (v.lunge > .001) {
      hold.copy(lane).applyMatrix4(inv).sub(P[0]); const l = hold.length(); pull.addScaledVector(hold, v.lunge * Math.max(0, l - 7.5) / Math.max(1, l));
    }
    for (let i = 0; i <= 8; i++) P[i].addScaledVector(pull, (1 - i / 9) ** 1.6);
    for (let i = 1; i < P.length; i++) P[i].y += Math.sin(t * 2.2 - i * .55) * .25 * v.sway;
    const e = v.spread;
    if (e > .001) for (let i = 0; i < P.length; i++) {
      P[i].x += Math.sin(i * 12.9) * 7 * e; P[i].y += Math.cos(i * 7.7) * 4 * e - e * e * (i ? 14 : 0); P[i].z += Math.sin(i * 4.1) * 5 * e;
    }
  }
  // Point every piece along the body (+z runs to the tail); the up direction is carried along, so it never flips.
  function orient() {
    up.lerp(_y, .15).normalize(); Y.copy(up);
    for (let i = 0; i <= SEGS; i++) {
      const o = i ? b['seg' + (i - 1)] : b.head; Z.copy(P[i + 1 < P.length ? i + 1 : i]).sub(P[Math.max(0, i - 1)]).normalize();
      if (!i) { X.copy(P[0]).sub(tgt).normalize(); Z.lerp(X, v.look).normalize(); }
      Y.addScaledVector(Z, -Y.dot(Z)); X.copy(_y).addScaledVector(Z, -Z.y); Y.addScaledVector(X, .35).normalize(); if (!i) up.copy(Y);
      X.crossVectors(Y, Z).normalize(); o.position.copy(P[i]); o.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
      if (i && v.spread > .001) o.quaternion.multiply(q.setFromAxisAngle(X.set(Math.sin(i * 3), Math.cos(i * 5), Math.sin(i * 7)).normalize(),
        v.spread * (2 + i % 3)));
    }
    b.head.quaternion.multiply(q.setFromEuler(_e.set(-v.nod, 0, v.tilt)));
  }
  function face(t) {
    const blink = Math.sin(t * .83) > .985 ? 1 : 0; b.jaw.rotation.x = -v.jaw * .75;
    for (const [n, x] of SIDES) {
      const spin = t * 7 * x, brow = b['brow' + n];
      b['eye' + n].rotation.set(Math.sin(spin) * .5 * v.dizzy + .05, Math.cos(spin) * .5 * v.dizzy + x * .12 * (1 - v.dizzy), 0);
      b['eyelid' + n].rotation.x = lerp(.75, -.5, clamp(Math.max(v.lid, blink)));
      brow.rotation.z = x * (.02 + v.brow * .12); brow.position.y = rest['brow' + n].y - v.brow * .16 + (v.brow < 0 ? .3 : 0);
      for (let i = 0; i < 5; i++) {
        const a = .35 + i * .52;
        b['frill' + i + n].quaternion.setFromAxisAngle(X.set(Math.cos(a), -Math.sin(a) * x, 0), .95 - v.frill * .8 + Math.sin(t * 3 - i * .6) * .05);
      }
      for (let i = 0; i < 8; i++) b['wh' + i + n].rotation.set(Math.sin(t * 2.3 - i * .6) * .1 - .02,
        x * (-.16 + Math.sin(t * 1.9 - i * .55 + x) * .12 - clamp(S.s.oz * .01, -.2, .2)),
        x * (Math.sin(t * 2.7 - i * .7) * .12 + (i > 3 ? .12 : -.06)) + clamp(S.s.oy * .02, -.15, .15));
    }
    for (let i = 0; i < 4; i++) b['tong' + i].rotation.set(v.tongue * (i ? -.42 : -.05) + Math.sin(t * 5 - i) * .08 * (v.tongue + .2),
      Math.sin(t * 3 - i * .8) * .15 * v.tongue, 0);
    b.tong0.scale.set(1, 1, .72 + v.tongue * .5);
    b.throat.position.z = rest.throat.z - f.ball * 3.2; b.throat.scale.setScalar(Math.max(1e-3, f.ball * (1.25 + Math.sin(t * 33) * .1)));
  }
  function fins(t) {
    for (let i = 0; i < SEGS; i++) {
      b['fin' + i].rotation.z = Math.sin(t * 2.6 - i * .6) * .16;
      if (i % 3 === 0) for (const [n, x] of SIDES) b['pod' + i + n].rotation.z = x * 1.6 * clamp(v.hatch * 2 - i * .05, 0, 1.2);
    }
    for (const i of WINGS) for (const [n, x] of SIDES) b['wing' + i + n].rotation.z = x * (Math.sin(t * 2.4 - i * .3) * .2 + .1);
    b.tail.rotation.set(Math.sin(t * 2.2 - 10) * .15, Math.sin(t * 1.8 - 9) * .25, 0);
  }
  // Core c has burst: shot off by the game, lost for good as health drops (tail first), or in the final chain.
  const cracked = (c, hp, br) => br['core' + (c + 1)] ? 1 : f.dead && f.dead > .08 + (1 - CORES[c] / (SEGS - 1)) * .4 ? 1 : c && hp < c * .15 + .1 ? .6 : 0;
  function light(t, s, hp, br) {
    const L = (n, x) => rig.setLamp(n, x), on = f.run; L('run', on * (.8 + (s.night ?? 0) * .3)); L('windows', on * .6); L('cockpit', on * .7);
    L('vents', on * .5); L('frill', f.fins * .45 * on); L('throat', f.throat); L('throatFx', f.ball); L('thrust', f.thrust); L('flame', f.thrust * .5);
    L('hatch', Math.sin(t * 18) > 0 ? .4 + v.hatch * 1.4 : .4);
    L('eyesR', f.eyes); L('eyesL', br.head && Math.sin(t * 23) + Math.sin(t * 7) < .4 ? .03 : f.eyes);
    for (let i = 0; i < SEGS; i++) {
      const u = i / (SEGS - 1), lit = clamp((f.wake - (1 - u)) * 6) * Math.min(1, on),
        pulse = f.wave < 0 ? 0 : Math.exp(-(((u - f.wave) * 9) ** 2)) * f.waveGain, c = CORES.indexOf(i);
      L('ring' + i, lit * (.6 + .3 * Math.sin(t * 3 - i * .5)) + pulse * 1.5); if (c < 0) continue;
      const bad = cracked(c, hp, br);
      if (bad === 1) L('core' + c, Math.sin(t * 37 + i) > .8 ? .5 : .04); else L('core' + c,
        (lit * (1.1 + .4 * Math.sin(t * 4 - i)) + pulse * 1.4) * (bad && Math.sin(t * 19 + i * 2) > .2 ? .35 : 1));
    }
  }
  function wear(dt, k, hp, br) {
    CORES.forEach((i, c) => {
      const n = 'core' + (c + 1), bad = cracked(c, hp, br); rig.setBurn(n, damp(rig.getBurn(n), bad, 4, dt));
      smoke[c].power = damp(smoke[c].power, bad * .8, 2, dt); smoke[c].spark = bad ? 1 : 0;
    });
    rig.setBurn('head', damp(rig.getBurn('head'), f.dead ? step(k, .35, .7) * .7 : br.head ? .5 : smooth(.4, 0, hp) * .3, 3, dt));
    rig.setBurn('body', damp(rig.getBurn('body'), f.dead ? step(k, .2, .7) * .8 : smooth(.55, 0, hp) * .35, 3, dt));
    headSmoke.power = damp(headSmoke.power, br.head || f.dead ? .7 : 0, 2, dt); headSmoke.spark = br.head || f.dead && f.dead < .7 ? 1 : 0;
    for (const e of nose) e.power = damp(e.power, clamp(f.snort) * .75, f.snort > e.power ? 9 : 2, dt);
    for (const e of flank) e.power = damp(e.power, clamp(f.snort * .7), 3, dt);
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s);
    if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') rig.repair(); }
    Object.assign(p, SERPENT_REST); Object.assign(f, SERPENT_LOOK); p.oy = Math.sin(t * 1.1) * .4; p.nod += Math.sin(t * 1.1 + .8) * .08;
    p.tilt = Math.sin(t * .7) * .1; p.jaw += Math.max(0, Math.sin(t * .9)) * .06; p.frill += Math.sin(t * 1.4) * .08;
    f.snort = Math.max(0, Math.sin(t * .9 + 2) - .8) * 5;
    serpentActs[a]?.(p, f, k, t, s, m); if (hp < .35) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .2; f.snort += .3; }
    S.step(dt); m.shiver(dt, t, f.shake, s.hurt ?? 0); follow(t, s); orient(); face(t); fins(t); light(t, s, hp, br); wear(dt, k, hp, br);
    posePilot(pilot, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .7), flail: f.flail }); escape.update(dt, t, f.eject); rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + pilot.tris };
}
