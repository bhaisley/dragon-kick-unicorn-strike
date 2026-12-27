// Rocket Shark, first boss of the Space Adventure: a great white shark built like a toy rocket.
//
// One smooth hull is bent over ten bones that follow s.path (see follow and orient). Head, fins, boosters, energy ports and
// torpedo racks are glued to these bones. The actions and their moments are the same as in bosses.js.
// Model space: nose at z = -9.3, tail tip at z = 27, up is +y.
import * as THREE from '../../vendor/three.js';
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import {
  AMBER, Beats, CYAN, DARK, Escape, FRONT, GUN, Kit, NONE, PI, Rig, SIDES, STEEL, Shape, Springs, V, ZERO, _e, _y, ball, blade, bolts, box, buildPilot,
  flameShape, hump, lathe, lights, onSkin, orbShape, parachute, pipe, plate, posePilot, seg, step, thruster,
} from './bosskit.js';

const VIOLET = '#2411b4', INK = '#170d68', LILAC = '#b79bf0', PEARL = '#cdb9f6', MAGENTA = '#ff1f86', YELLOW = '#ffc21a', CHROME = '#d3deec', PINK = '#ff5f9e',
  SEGS = 8, NECK = 2.2, GAP = 2.7, Z = i => NECK + i * GAP, TAIL = 22.4, CORES = [2, 4, 6];

// ───────────────────────────── surfaces ─────────────────────────────
// Smooth curve through [[x, y], ...]
const track = pts => {
  const n = pts.length, m = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return x => {
    let i = 0; while (i < n - 2 && pts[i + 1][0] < x) i++; const [a, A] = pts[i], [b, B] = pts[i + 1], h = b - a, t = clamp((x - a) / h), u = t * t, w = u * t;
    return (2 * w - 3 * u + 1) * A + (w - 2 * u + t) * h * m[i] + (3 * u - 2 * w) * B + (w - u) * h * m[i + 1];
  };
};
// A surface is at(u, v, h): h lifts the point outwards. A patch is a piece of it with one crisp colour. u0 and u1 may depend on v.
function patch(at, [u0, u1, nu], vs, h = 0) {
  const g = new Shape(), e = 2e-3, f = x => typeof x === 'function' ? x : () => x, A = f(u0), B = f(u1), n = new V(), a = new V(), b = new V(), o = new V();
  const set = (w, p, q) => w.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  vs.forEach((v, j) => { for (let i = 0; i <= nu; i++) {
    const u = lerp(A(v), B(v), i / nu), p = at(u, v, h); set(a, at(u + e, v, h), at(u - e, v, h)); set(b, at(u, v + e, h), at(u, v - e, h));
    n.crossVectors(a, b).normalize();
    if (n.dot(set(o, at(u, v, h + .05), p)) < 0) n.negate(); g.v(...p, n.x, n.y, n.z);
    if (i && j) { const q = j * (nu + 1) + i; g.quad(q - nu - 2, q - nu - 1, q, q - 1); }
  } });
  return g;
}
const steps = (a, b, n, pow = 1) => [...Array(n + 1)].map((_, i) => lerp(a, b, (i / n) ** pow));
// Bevelled armour plate lying on a surface; lift (0..1 along v) raises its far end so that plates overlap like tiles.
function slab(k, mat, color, at, [u0, u1, nu], [v0, v1, nv], d, o = {}) {
  const w = (u1 - u0) * (o.r ?? 3), h = v1 - v0, lift = o.lift ?? (() => 0);
  return k.add(mat, color, box(w, h, d, o.c ?? .05, { seg: [nu, nv, 1], edge: !!o.edge }).deform((x, y, z) =>
    at(lerp(u0, u1, x / w + .5), lerp(v0, v1, y / h + .5), d / 2 - z + lift(y / h + .5))), [0, 0, 0], o);
}

// The hull: u = angle around the body (0 back, PI belly), v = z
const girth = track([[-1, 3.2], [0, 3.28], [2, 3.4], [5, 3.42], [8, 3.25], [11, 2.82], [14, 2.27], [17, 1.72], [20, 1.22], [22, .98], [23.6, .92]]);
const hull = (a, z, h) => { const r = girth(z); return [Math.sin(a) * (r + h), Math.cos(a) * (r * 1.04 + h), z]; };
const NODES = [['head', 0], ...[...Array(SEGS)].map((_, i) => ['seg' + i, Z(i)]), ['tail', TAIL]];
const bend = (x, y, z) => {
  let i = 0; while (i < NODES.length - 2 && NODES[i + 1][1] < z) i++; const [a, p] = NODES[i], [b, q] = NODES[i + 1]; return [a, b, clamp((z - p) / (q - p))];
};
// Upper head: a long soft cone with a flat underside; the lower jaw is a bowl under it.
const HX = track([[-9.3, .06], [-9.2, .22], [-8.9, .4], [-8.3, .66], [-7.4, .98], [-6.2, 1.36], [-5, 1.8], [-4, 2.25], [-3, 2.62], [-1.5, 3.02], [0, 3.22],
  [1.2, 3.3]]),
  HT = track([[-9.3, .06], [-9.2, .2], [-8.9, .36], [-8.3, .58], [-7.4, .84], [-6.2, 1.12], [-5, 1.42], [-4, 1.85], [-3, 2.3], [-1.5, 2.88], [0, 3.22], [1.2,
    3.4]]),
  HB = track([[-9.3, .06], [-9.2, .18], [-8.9, .3], [-8.3, .44], [-7.4, .56], [-6.2, .68], [-5, .75], [-4, .8], [-3, .85], [-1.7, 1], [-1, 2], [-.5, 2.85],
    [.2, 3.12], [1.2, 3.2]]),
  HY = track([[-9.3, .82], [-7, .76], [-5, .58], [-3, .36], [-1.5, .15], [0, 0], [1.2, 0]]);
const skull = (a, z, h) => { const c = Math.cos(a); return [Math.sin(a) * (HX(z) + h), HY(z) + c * ((c > 0 ? HT(z) : HB(z)) + h), z]; };
// u: -PI/2 .. PI/2 from lip to lip under the chin, v: 0 at the cheeks .. PI/2 at the chin's front
const sine = f => Math.max(0, Math.sin(f)), jawEnd = f => -.2 - 6.7 * sine(f) ** .9, jawRim = f => .55 - 1.45 * sine(f) ** .7;
const bowl = (a, f, h) => {
  const c = Math.max(1e-4, Math.cos(f)) ** .62, w = 3.12 * c + h, d = lerp(3.65, 1.75, sine(f)) * c + h;
  return [Math.sin(a) * w, jawRim(f) - Math.cos(a) * d, jawEnd(f) - h * sine(f)];
};
// Fin: u = 0 leading .. 1 trailing edge, v = 0 root .. 1 tip. Lies in the plane x = 0, z backwards, y up.
const finSide = (lead, trail, thick, s) => (u, v, h) => {
  const a = lead(v), b = trail(v), w = clamp(u), t = thick * (1 - .6 * v) * Math.sqrt(Math.max(0, 1 - v ** 6)) * Math.sin(PI * w ** .62) ** .75;
  return [s * (t + h), lerp(a[1], b[1], u), lerp(a[0], b[0], u)];
};
function fin(k, lead, trail, thick, bands, o = {}) {
  const us = 9, P = v => [0, lead(v)[1], lead(v)[0]];
  for (const [v0, v1, color, mat = 'paint'] of bands) for (const s of [1, -1]) {
    const at = finSide(lead, trail, thick, s), g = patch((i, v, h) => at((1 - Math.cos(clamp(i) * PI)) / 2, v, h), [.002, .998, us],
      steps(v0, v1, Math.max(2, Math.round((v1 - v0) * 12))));
    k.add(mat, color, g, [0, 0, 0], { tone: 0 });
  }
  if (o.edge !== null) k.pipe('metal', o.edge ?? CHROME, steps(.02, .97, 8).map(P), t => (o.r ?? .17) * (1 - .45 * t), { sides: 7, n: 14 });
  if (o.glow) for (const s of [1, -1]) k.add('glow', o.glow, patch(finSide(lead, trail, thick, s), [.5, v => .5 + .13 * (1 - v), 1], steps(.1, .66, 6), .035),
    [0, 0, 0], { lamp: 'fins' });
}
const curve2 = pts => { const x = track(pts.map(p => [p[0], p[1]])), y = track(pts.map(p => [p[0], p[2]])); return v => [x(v), y(v)]; };

// Chunky blunt tooth that hangs down from its root.
const tooth = (w, h) => lathe([[w * .9, .14], [w * 1.08, -h * .08], [w * .88, -h * .4], [w * .54, -h * .78], [w * .32, -h * .96], [w * .12, -h * 1.03], [0,
  -h * 1.04]], 8);

// ───────────────────────────── head ─────────────────────────────
const EYE = [1.98, 2.02, -3.05], EYE_R = 1.22;
function buildHead(k) {
  k.on('head', 'head'); const zs = steps(-9.29, 1.2, 26, 1.35), front = zs.filter(z => z < -8.5), rest = [-8.3, ...zs.filter(z => z > -8.25)],
    none = { tone: 0 };
  k.both(() => {
    // nose cap, racing stripe over the snout, blue back, pale underside
    k.add('metal', CHROME, patch(skull, [0, PI, 12], [...front, -8.5]), [0, 0, 0], none);
    k.add('paint', YELLOW, patch(skull, [0, PI, 12], [-8.5, -8.3]), [0, 0, 0], none);
    const w = z => .26 + .09 * Math.max(0, -5 - z), e = z => 1.72 - .1 * smooth(-4, 0, z);
    for (const [a, b, c, n] of [[0, w, MAGENTA, 2], [w, z => w(z) + .1, YELLOW, 1], [z => w(z) + .1, e, VIOLET, 10], [e, PI, LILAC, 9]]) {
      k.add('paint', c, patch(skull, [a, b, n], rest), [0, 0, 0], none);
    }
  });
  // mouth: dark roof inside the row of teeth, glowing throat
  const reach = z => 2.62 * Math.sqrt(1 - clamp((-.75 - z) / 6) ** 2.2) ** .62, inner = z => PI - Math.asin(clamp(reach(z) / HX(z), 0, .995));
  k.both(() => k.add('smooth', '#5c0f3e', patch(skull, [inner, PI, 6], [...steps(-6.74, -6, 5), ...steps(-5.5, -.75, 9)], .05), [0, 0, 0], none));
  k.lathe('glow', '#ff3a2a', [[2.35, 0], [1.3, .25], [0, .4]], [0, -1.1, -1.35], { rot: FRONT, sides: 22, lamp: 'throat', flip: true, s: [1, 1, .85] });
  k.lathe('glow', '#ffb03a', [[1.1, 0], [0, .1]], [0, -1.1, -1.42], { rot: FRONT, sides: 18, lamp: 'throat', flip: true });
  k.torus('smooth', PINK, [0, -1.1, -1.4], 2.3, .3, { rot: FRONT, sides: 22, tube: 8, s: [1, 1, .85] });
  k.on('throat'); k.add('energy', '#ff3a6a', orbShape(1.15), [0, -1.1, -3], { lamp: 'throatFx' });
  k.add('energy', '#ffc060', orbShape(.65), [0, -1.1, -3], { lamp: 'throatFx' });
  k.on('head');
  // upper gum and two rows of teeth on a wide U
  const lip = (f, w = 2.62) => { const c = Math.max(0, Math.cos(f)) ** .62, x = w * c, z = -.75 - 6 * Math.sin(f) ** .9;
    return [x, HY(z) - HB(z) * Math.sqrt(Math.max(.05, 1 - (x / HX(z)) ** 2)), z]; };
  const U = (fn, n = 9) => [...steps(.05, PI / 2, n, .8).map(f => fn(f)), ...steps(PI / 2, .05, n,
    1.25).slice(1).map(f => { const p = fn(f); return [-p[0], p[1], p[2]]; })];
  k.pipe('smooth', PINK, U(lip), .27, { sides: 7, n: 30 });
  const curve = new THREE.CatmullRomCurve3(U(lip).map(p => new V(...p))), p = new V(), t = new V(), row = (c, n, w, h, up, inset, mat, trim = 0) => {
    for (let i = 0; i < n; i++) {
      const u = lerp(.035, .965, (i + .5) / n), m = Math.abs(u - .5) * 2, big = 1 - .28 * m + (i * 37 % 5) * .03; c.getPointAt(u, p); c.getTangentAt(u, t);
      const nx = t.z, nz = -t.x, l = Math.hypot(nx, nz) || 1;
      k.within([p.x + nx / l * inset, p.y + trim, p.z + nz / l * inset], [up ? PI : 0, Math.atan2(-t.z, t.x) * (up ? -1 : 1), 0], () => k.add(mat, CHROME,
        tooth(w * big, h * big), [0, 0, 0],
        { s: [1.1, 1, .72], tone: .1 }));
    }
  };
  row(curve, 13, .5, 1.2, false, 0, 'metal', -.08); row(curve, 12, .3, .62, false, .62, 'metal', -.05);
  k.both((S, x) => {
    // jaw hinge: big chrome wheel on the cheek
    k.within([3.02, .1, -.55], [0, -PI / 2 + .1, .1], () => {
      k.lathe('metal', GUN, [[1.02, .5], [1.05, -.1], [.8, -.22], [0, -.22]], [0, 0, 0], { rot: FRONT, sides: 22 });
      k.torus('metal', CHROME, [0, 0, -.14], .92, .13, { rot: FRONT, sides: 22, tube: 7 });
      k.lathe('paint', YELLOW, [[.62, 0], [.62, -.3], [.5, -.4], [0, -.42]], [0, 0, 0], { rot: FRONT, sides: 20 });
      k.lathe('metal', CHROME, [[.3, 0], [.3, -.52], [.2, -.58], [0, -.58]], [0, 0, 0], { rot: FRONT, sides: 6 });
      for (let i = 0; i < 8; i++) k.within([0, 0, 0], [0, 0, i / 8 * TAU], () => k.bar('glow', CYAN, [0, .77, -.24], [.16, .09, .05],
        { lamp: 'run', blink: true }));
    });
    // nostril and freckle bolts on the snout
    k.within([.6, 1.32, -7.45], [-.5, -.5, .5], () => { k.ball('metal', '#160f44', [0, 0, 0], .2, { s: [1.5, .8, 1] });
      k.torus('metal', CHROME, [0, 0, -.03], .24, .05, { rot: FRONT, s: [1.45, 1, .85], sides: 14 }); });
    for (const [a, z] of [[1.15, -6.3], [1.32, -5.6], [1.05, -5.4]]) onSkin(k, skull, a, z, .02, () => k.ball('metal', CHROME, [0, 0, 0], .12,
      { sides: 8, rings: 5 }));
    // eyes: socket, glowing ball, pupil, spiral for dizzy moments, lid and brow
    k.within(EYE, [.08, -.24, 0], () => {
      k.lathe('metal', INK, [[EYE_R + .3, .9], [EYE_R + .34, -.1], [EYE_R + .16, -.36], [EYE_R - .1, -.2]], [0, 0, 0], { rot: FRONT, sides: 26 });
      k.torus('metal', CHROME, [0, 0, -.3], EYE_R + .1, .13, { rot: FRONT, sides: 22, tube: 7 });
    });
    k.bone('eye' + S, 'head', EYE[0] * x, EYE[1], EYE[2]); k.bone('pupil' + S, 'eye' + S, EYE[0] * x, EYE[1], EYE[2]);
    k.bone('swirl' + S, 'eye' + S, EYE[0] * x, EYE[1], EYE[2]);
    k.within(EYE, [.08, -.14, 0], () => {
      k.on('eye' + S); k.ball('glow', '#ffd000', [0, 0, 0], EYE_R, { sides: 22, rings: 14, lamp: 'eyes' + S, tone: 0 });
      k.on('pupil' + S); k.lathe('glow', '#ff7a00', [[.74, .1], [.7, -.03], [0, -.12]], [0, 0, -EYE_R * .86], { rot: FRONT, sides: 24, lamp: 'eyes' + S,
        tone: 0 });
      k.ball('smooth', '#120b2c', [0, 0, -EYE_R * .92], .52, { s: [.88, 1.12, .5], sides: 18, tone: 0 });
      k.ball('glow', '#ffffff', [-.2, .28, -EYE_R - .1], .17, { lamp: 'glint', s: [1, 1, .5] });
      k.ball('glow', '#ffffff', [.2, -.22, -EYE_R - .1], .08, { lamp: 'glint', s: [1, 1, .5] });
      k.on('swirl' + S); k.pipe('smooth', '#120b2c', [...Array(26)].map((_, i) => {
        const r = .06 + i / 25 * .95, a = i / 25 * TAU * 2.4; return [Math.sin(a) * r, Math.cos(a) * r, -Math.sqrt(EYE_R * EYE_R - r * r) - .03];
      }), .1, { sides: 5, n: 40 });
    });
    k.bone('eyelid' + S, 'head', EYE[0] * x, EYE[1], EYE[2]); k.on('eyelid' + S);
    k.within(EYE, [0, -.2, 0], () => {
      k.add('paint', VIOLET, lathe([...Array(8)].map((_, i) => { const a = i / 7 * PI / 2; return [Math.cos(a) * (EYE_R + .09), Math.sin(a) * (EYE_R + .09)];
        }), 20, { start: PI * .5, arc: PI }), [0, 0, 0], none);
      k.add('metal', CHROME, lathe([[EYE_R + .02, -.06], [EYE_R + .16, -.06], [EYE_R + .16, .1], [EYE_R + .02, .1]], 20, { start: PI * .5, arc: PI }), [0, 0,
        0]);
    });
    k.bone('brow' + S, 'head', 1.9 * x, 3.32, -3.95); k.on('brow' + S);
    k.within([1.9, 3.32, -3.95], [0, -.2, 0], () => {
      k.plate('paint', MAGENTA, blade([[-1.15, -.3, .2], [-.4, -.02, .36], [.5, .14, .33], [1.45, .1, .06]]), .7, [0, 0, 0], { c: .16, tone: 0 });
      k.plate('paint', YELLOW, blade([[-.7, -.14, .05], [.1, .1, .11], [1, .14, .03]]), .78, [0, 0, 0], { c: .05, tone: 0 });
    });
    k.on('head');
  });
  // glass canopy with its chrome rim and a small dashboard
  const C = [0, 3.0, -.75];
  k.lathe('metal', DARK, [[1.3, .1], [1.25, -.6], [0, -.8]], C, { sides: 22, flip: true, s: [1, 1, 1.22] });
  k.lathe('metal', CHROME, [[1.3, -.6], [1.62, -.5], [1.62, .06], [1.5, .18], [1.34, .14]], C, { sides: 30, s: [1, 1, 1.22] });
  k.lathe('paint', YELLOW, [[1.6, -.7], [1.86, -.6], [1.84, -.22], [1.6, -.16]], C, { sides: 30, s: [1, 1, 1.22], tone: 0 });
  k.box('glow', CYAN, [0, 3.02, -1.95], [.9, .24, .1], { lamp: 'cockpit', rot: [-.5, 0, 0], power: .5 });
  k.on('lid'); k.add('glass', '#ffffff', ball(1.45, 26, 11, .5, 1), C, { s: [1, 1.05, 1.22] });
  for (const a of [-.95, .95, PI]) k.add('metal', CHROME, lathe([...Array(10)].map((_, i) => { const q = i / 9 * PI / 2; return [Math.cos(q) * 1.47,
    Math.sin(q) * 1.55]; }), 1, { start: PI + a - .035, arc: .07 }), C, { s: [1, 1, 1.22] });
  buildJaw(k, U, row);
}

function buildJaw(k, U, row) {
  k.on('jaw', 'head'); const fs = steps(0, PI / 2 - .004, 16, .75);
  k.both(() => {
    k.add('paint', LILAC, patch(bowl, [0, PI / 2 - .34, 9], fs), [0, 0, 0], { tone: 0 });
    k.add('paint', MAGENTA, patch(bowl, [PI / 2 - .34, PI / 2 - .2, 1], fs), [0, 0, 0], { tone: 0 });
    k.add('paint', INK, patch(bowl, [PI / 2 - .2, PI / 2, 1], fs), [0, 0, 0], { tone: 0 });
    for (const [a, f] of [[.9, .5], [.9, .72], [.9, .94]]) onSkin(k, bowl, a, f, .02, () => k.ball('metal', CHROME, [0, 0, 0], .15, { sides: 8, rings: 5 }));
  });
  k.add('smooth', '#5c0f3e', patch((a, f, h) => bowl(a, f, -.3 - h), [-PI / 2, PI / 2, 12], fs), [0, 0, 0], { tone: 0 });
  // three chin plates
  for (const [a, b] of [[.12, .36], [.42, .66], [.72, .96]]) slab(k, 'paint', PEARL, bowl, [-.5, .5, 6], [a, b, 2], .14, { r: 2.6, c: .04 });
  const rim = f => bowl(PI / 2, Math.min(f, PI / 2 - .002), -.08); k.pipe('smooth', INK, U(rim, 10), .27, { sides: 7, n: 34 });
  row(new THREE.CatmullRomCurve3(U(f => bowl(PI / 2, Math.min(f, PI / 2 - .002), -.34), 10).map(p => new V(...p))), 14, .46, 1, true, 0, 'metal', .05);
  // tongue: round tip, a groove down the middle
  for (let i = 0; i < 3; i++) k.bone('tong' + i, i ? 'tong' + (i - 1) : 'jaw', 0, -1.7, -1.8 - i * 1.3);
  k.add('smooth', PINK, box(2.3, .5, 4.3, .2, { seg: [6, 1, 12] }).deform((x, y, z) => {
    const q = (2.15 - z) / 4.3, w = Math.sqrt(1 - Math.max(0, q) ** 4 * .9); return [x * w,
      y + Math.sin(q * PI) * .3 - (1 - Math.min(1, Math.abs(x) * 1.6)) * .16, z];
  }), [0, -1.75, -3.7], { tone: 0, skin: (x, y, z) => { const q = clamp((-1.8 - z) / 1.3, 0, 1.999), i = Math.floor(q);
    return ['tong' + i, 'tong' + (i + 1), q - i]; } });
}

// ───────────────────────────── body ─────────────────────────────
function buildHull(k) {
  k.on('seg0', 'body'); const zs = steps(.3, TAIL + .5, 30), o = { skin: bend, tone: 0 }, e = z => 1.62 + .13 * Math.sin(z * .42 + .6), w = z => lerp(.36, .5,
    clamp(z / 20));
  k.both(() => {
    for (const [a, b, c, n] of [[0, z => e(z) - w(z), VIOLET, 7], [z => e(z) - w(z), z => e(z) - .13, MAGENTA, 2], [z => e(z) - .13, e, YELLOW, 1], [e, PI,
      LILAC, 9]]) k.add('paint', c, patch(hull, [a, b, n], zs), [0, 0, 0], o);
    // gill slits: glowing bows between chrome lips
    for (let i = 0; i < 4; i++) {
      const z = 1.35 + i * .72, l = 1 - i * .07, bow = (u, v, h) => hull(v, z + u - Math.sin((v - 1.35 + .55 * l) / (1.1 * l) * PI) * .28 + .28, h),
        vs = steps(1.35 - .55 * l, 1.35 + .55 * l, 9), q = { skin: bend };
      k.add('metal', '#150e46', patch(bow, [-.17, .17, 1], vs, .03), [0, 0, 0], q);
      k.add('glow', CYAN, patch(bow, [-.11, .13, 1], vs, .06), [0, 0, 0], { ...q, lamp: 'gill' + i });
      k.add('metal', CHROME, pipe(vs.map(v => bow(-.17, v, .06)), .1, { sides: 6, n: 10 }), [0, 0, 0], q);
    }
  });
  // chrome neck ring
  k.on('head'); k.lathe('metal', CHROME, [[3.2, -.3], [3.46, -.22], [3.52, .05], [3.46, .3], [3.25, .36]], [0, 0, .42], { rot: FRONT, sides: 40,
    s: [1, 1, 1.03] });
  // back plates overlap like tiles, belly ribs underneath
  for (let i = 0; i < SEGS; i++) {
    const z = Z(i), r = girth(z), s = { skin: bend, r, lift: v => .02 + v * .16, tone: .16 };
    if (i !== 1) slab(k, 'paint', i & 1 ? '#301cd0' : INK, hull, [-.72, .72, 10], [z - 1.25, z + 1.3, 3], .16, s);
    if (i !== 1) slab(k, 'metal', CHROME, hull, [-.73, .73, 10], [z + 1.16, z + 1.36, 1], .16, { ...s, lift: () => .13, c: .04 });
    for (let j = 0; j < 2; j++) slab(k, 'paint', PEARL, hull, [PI - .95, PI + .95, 10], [z - 1.25 + j * 1.35, z - .1 + j * 1.35, 1], .14, { ...s,
      lift: () => .01, tone: .08 });
    k.on('seg' + i);
    if (i !== 1 && i !== 2) k.both(() => { for (const v of [-.8, .75]) onSkin(k, hull, .6, z + v, .2 + v * .06, () => bolts(k, CHROME, [[0, 0, 0]], .13)); });
    // rows of tiny windows make him enormous
    if (i > 0) k.both(() => { for (let j = 0; j < 4; j++) onSkin(k, hull, 1.86, z - .85 + j * .42, .03, () => {
      k.box('metal', INK, [0, 0, 0], [.34, .24, .08], { c: .03 }); k.bar('glow', '#ffe08a', [0, 0, -.04], [.24, .15, .03],
        { lamp: 'windows', blink: j === i % 4 });
    }); });
  }
}

function buildCores(k) {
  CORES.forEach((i, c) => {
    const z = Z(i), r = girth(z), q = [1.18, 1.12, .92][c], name = 'core' + (c + 1); k.on('seg' + i, name);
    // glowing belt around the body
    k.lathe('metal', CHROME, [[r - .1, -.62], [r + .24, -.5], [r + .3, -.24], [r + .1, -.2]], [0, 0, z], { rot: FRONT, sides: 28, s: [1, 1, 1.04] });
    k.lathe('metal', CHROME, [[r + .1, .2], [r + .3, .24], [r + .24, .5], [r - .1, .62]], [0, 0, z], { rot: FRONT, sides: 28, s: [1, 1, 1.04] });
    k.lathe('glow', AMBER, [[r + .15, -.24], [r + .19, 0], [r + .15, .24]], [0, 0, z], { rot: FRONT, sides: 28, s: [1, 1, 1.04], lamp: name });
    const port = (R, orb) => {
      k.lathe('metal', GUN, [[R * .8, .5], [R * 1.32, .45], [R * 1.36, .05], [R * 1.18, -.24], [R * .98, -.26], [R * .9, .1]], [0, 0, 0], { rot: FRONT,
        sides: 24 });
      k.torus('metal', CHROME, [0, 0, -.24], R * 1.1, R * .11, { rot: FRONT, sides: 22, tube: 7 });
      k.torus('paint', YELLOW, [0, 0, .02], R * 1.38, R * .1, { rot: FRONT, sides: 22, tube: 6, tone: 0 });
      k.lathe('glow', AMBER, [[R * .94, .05], [R * .84, -.24], [R * .55, -.46], [0, -.56]], [0, 0, 0], { rot: FRONT, sides: 24, lamp: name, tone: 0 });
      k.lathe('glow', '#ffe27a', [[R * .4, -.5], [R * .3, -.58], [0, -.62]], [0, 0, 0], { rot: FRONT, sides: 18, lamp: name, tone: 0 });
      if (orb) k.add('energy', '#ff8a2a', orbShape(R * 1.3), [0, 0, -.35], { lamp: 'fx' + (c + 1) });
    };
    k.both(() => onSkin(k, hull, 1.02, z, .22, () => port(q, true))); onSkin(k, hull, PI, z, .16, () => port(q * .72, true));
    // three claws hold each port; they break off as his health sinks
    k.armour('guard' + c, 'seg' + i, 0, r, z, [.62, .42, .22][c], name);
    k.both(() => onSkin(k, hull, 1.02, z, .22, () => { for (let j = 0; j < 3; j++) k.within([0, 0, 0], [0, 0, j / 3 * TAU + .5], () =>
      k.plate('paint', MAGENTA, [[-.3, .62], [.3, .62], [.46, 1.28], [.3, 1.62], [-.3, 1.62], [-.46, 1.28]].map(p => [p[0] * q, p[1] * q]), .26, [0, 0, -.3],
        { c: .09, edge: CHROME, rim: .06, tone: 0 })); }));
  });
}

function buildFins(k) {
  // the big fin on the back
  const top = curve2([[0, -3.1, -.5], [.3, -1.55, 1.3], [.65, .55, 3.35], [.88, 2.1, 4.5], [1, 3.05, 4.95]]),
    end = curve2([[0, 2.7, -.5], [.3, 1.75, 1.15], [.65, 1.95, 2.9], [.88, 2.75, 4.2], [1, 3.35, 4.8]]);
  k.bone('dorsal', 'seg2', 0, 3.2, 8.4); k.on('dorsal', 'body');
  k.within([0, 3.35, 8.4], null, () => fin(k, top, end, .62, [[0, .52, VIOLET], [.52, .6, YELLOW], [.6, .74, MAGENTA], [.74, .995, VIOLET]], { glow: CYAN,
    r: .2 }));
  k.bone('dorsal2', 'seg6', 0, 1.6, 18.2); k.on('dorsal2');
  k.within([0, 1.45, 19.7], null, () => fin(k, v => [lerp(-.9, .9, v), v * 1.3 - .1], v => [lerp(.6, 1.15, v) - Math.sin(v * PI) * .15, v * 1.25 - .1], .22,
    [[0, .6, VIOLET], [.6, .995, MAGENTA]], { r: .08 }));
  // side fins: long, swept back, they bank like wings
  const a = curve2([[0, -1.7, 0], [.3, -1.25, 2.2], [.65, .5, 4.9], [.9, 2.4, 6.6], [1, 3.4, 7.1]]),
    b = curve2([[0, 1.7, 0], [.3, 1.55, 2], [.65, 2.35, 4.4], [.9, 3.3, 6.2], [1, 3.7, 6.9]]);
  k.both((S, x) => {
    const n = 'pec' + S; k.bone(n, 'seg0', 2.7 * x, -1.5, 3.7); k.on(n); k.within([2.7, -1.5, 3.7], [0, 0, -PI / 2 - .32], () => {
      fin(k, a, b, .5, [[0, .5, VIOLET], [.5, .58, YELLOW], [.58, .74, MAGENTA], [.74, .995, VIOLET]], { glow: CYAN, r: .2 });
      k.ball('metal', CHROME, [0, .3, 0], .85, { s: [.85, .8, 1.9], sides: 16 });
      k.ball('glow', '#ff3a4a', [0, 6.95, 3.4], .2, { lamp: 'run' });
    });
    k.bone('pelvic' + S, 'seg5', 1.1 * x, -1.5, 15.6); k.on('pelvic' + S);
    k.within([1.1, -1.5, 15.6], [0, 0, -PI + .7], () => fin(k, v => [lerp(-.8, 1.1, v), v * 1.9], v => [lerp(.8, 1.5, v) - Math.sin(v * PI) * .15, v * 1.8],
      .22, [[0, .6, VIOLET], [.6, .995, MAGENTA]], { r: .09 }));
  });
  // tail fluke around the main engine
  k.bone('fluke', 'tail', 0, 0, TAIL); k.on('fluke');
  const up = curve2([[0, -1.6, .2], [.35, .5, 2.4], [.7, 2.8, 4.9], [1, 4.9, 6.9]]),
    upB = curve2([[0, 1.5, .2], [.35, 1.7, 1.8], [.7, 3.5, 4.4], [1, 5.3, 6.7]]);
  const lo = curve2([[0, -1.4, .2], [.35, .4, 1.8], [.7, 2.1, 3.6], [1, 3.6, 4.9]]),
    loB = curve2([[0, 1.4, .2], [.35, 1.6, 1.4], [.7, 2.8, 3.2], [1, 3.95, 4.7]]), dip = f => v => { const p = f(v); return [p[0], -p[1]]; };
  const bands = [[0, .5, VIOLET], [.5, .58, YELLOW], [.58, .76, MAGENTA], [.76, .995, VIOLET]];
  k.within([0, .3, TAIL - .2], null, () => fin(k, up, upB, .46, bands, { glow: CYAN, r: .19 }));
  k.within([0, -.3, TAIL - .2], null, () => fin(k, dip(lo), dip(loB), .42, bands, { glow: CYAN, r: .17 }));
  k.lathe('metal', CHROME, [[.86, -.9], [1.16, -.75], [1.18, -.3], [1, -.16]], [0, 0, TAIL + .5], { rot: FRONT, sides: 24 });
  k.lathe('paint', YELLOW, [[.98, -.4], [1.1, -.3], [1.02, .5], [.8, .8]], [0, 0, TAIL + .7], { rot: FRONT, sides: 24, tone: 0 });
  k.within([0, 0, TAIL + 1.9], [-PI / 2, 0, 0], () => thruster(k, [0, 0, 0], .98, { trim: YELLOW })); k.bone('fireT', 'fluke', 0, 0, TAIL + 2.4); k.on('fireT');
  k.within([0, 0, TAIL + 2.4], [-PI / 2, 0, 0], () => { k.add('energy', '#ff7a2a', flameShape(.95, 5.4), [0, 0, 0], { lamp: 'flame' });
    k.add('energy', '#46c8ff', flameShape(.55, 2.9), [0, 0, 0], { lamp: 'flame' }); });
}

// Two strapped-on rockets behind the side fins
function buildBoosters(k) {
  k.both((S, x) => {
    const n = 'boost' + S, P = [3.95, -1.35, 10.6], L = (m, c, prof, o) => k.lathe(m, c, prof, P, { rot: FRONT, sides: 24, tone: 0, ...o });
    k.bone(n, 'seg3', P[0] * x, P[1], P[2]); k.on(n, 'boost');
    L('paint', YELLOW, [[0, -4.5], [.24, -4.44], [.5, -4.2], [.86, -3.5], [1.1, -2.7], [1.18, -2.2]]);
    L('metal', CHROME, [[1.18, -2.24], [1.31, -2.16], [1.31, -1.9], [1.2, -1.82]]);
    L('paint', MAGENTA, [[1.2, -1.84], [1.22, -.2], [1.22, 1.2]]); L('paint', PEARL, [[1.215, -1.1], [1.25, -1.06], [1.25, -.62], [1.215, -.58]]);
    L('paint', PEARL, [[1.215, -.35], [1.25, -.31], [1.25, -.12], [1.215, -.08]]);
    L('metal', CHROME, [[1.2, .9], [1.33, .98], [1.33, 1.34], [1.2, 1.42]]); L('paint', VIOLET, [[1.2, 1.4], [1.16, 2.2], [.92, 2.9]]);
    // star badge, fins of its own, pylon and straps
    k.within([P[0] + 1.2, P[1] + .1, P[2] + .25], [0, -PI / 2, 0], () => k.plate('paint', YELLOW, star(.62, .29), .14, [0, 0, 0], { c: .05, tone: 0 }));
    for (const a of [.5, 1.9, 3.3]) k.within([...P], [0, 0, -a], () => fin(k, v => [lerp(1.1, 2.7, v), 1.1 + v * 1.05],
      v => [lerp(2.7, 3.3, v), .95 + v * 1.1], .13, [[0, .995, VIOLET]], { r: .08 }));
    k.box('metal', STEEL, [P[0] - 1.2, P[1] + .5, P[2] - 1.4], [1.1, .7, .8], { rot: [0, 0, .5] });
    k.box('metal', STEEL, [P[0] - 1.3, P[1] + .5, P[2] + 1.1], [1.2, .7, .8], { rot: [0, 0, .5] });
    lights(k, [P[0] + .35, P[1] + 1.2, P[2] - 1.5], [0, 0, .34], 7, [.12, .08, .18], CYAN);
    k.within([P[0], P[1], P[2] + 3.6], [-PI / 2, 0, 0], () => thruster(k, [0, 0, 0], 1.05, { trim: YELLOW }));
    k.bone('fire' + S, n, P[0] * x, P[1], P[2] + 4.1); k.on('fire' + S);
    k.within([P[0], P[1], P[2] + 4.1], [-PI / 2, 0, 0], () => { k.add('energy', '#ff7a2a', flameShape(1, 5), [0, 0, 0], { lamp: 'flame' });
      k.add('energy', '#46c8ff', flameShape(.6, 2.7), [0, 0, 0], { lamp: 'flame' }); });
  });
}
const star = (R, r, n = 5) => [...Array(n * 2)].map((_, i) => { const a = i / n * PI, q = i & 1 ? r : R; return [Math.sin(a) * q, Math.cos(a) * q]; });

// Torpedo racks rise out of the back. Every torpedo is a baby shark.
const RACK = [2.75, 5.0, 4.7], LIFT = [2, 3.9];
function babyShark(k, color) {
  k.lathe('smooth', color, [[0, -.95], [.13, -.9], [.3, -.62], [.43, -.2], [.45, .25], [.34, .8], [.2, 1.1]], [0, 0, 0], { rot: FRONT, sides: 11, tone: 0 });
  k.lathe('smooth', PEARL, [[.05, -.93], [.31, -.62], [.445, -.2], [.465, .25], [.35, .8]], [0, -.012, 0], { rot: FRONT, sides: 8, start: -.95, arc: 1.9,
    tone: 0 });
  k.plate('smooth', color, blade([[-.25, .3, .2], [.05, .62, .15], [.3, .85, .02]], 3), .13, [0, 0, .1], { rot: [0, -PI / 2, 0], c: .04, tone: 0 });
  for (const x of [-1, 1]) {
    k.ball('smooth', '#ffe9a0', [.24 * x, .2, -.5], .17, { sides: 8, rings: 5, tone: 0 });
    k.ball('smooth', '#120b2c', [.25 * x, .21, -.62], .09, { sides: 6, rings: 4, tone: 0 });
    k.plate('smooth', color, blade([[0, 0, .16], [.35 * x, -.08, .1], [.62 * x, -.25, .02]], 2), .1, [.36 * x, -.1, 0], { rot: [1.2, 0, 0], c: .03, tone: 0 });
  }
  k.box('smooth', '#5c0f3e', [0, -.17, -.72], [.3, .06, .12], { c: .02, tone: 0 });
  k.lathe('metal', CHROME, [[.22, 0], [.27, .1], [.24, .26], [0, .2]], [0, 0, 1.05], { rot: FRONT, sides: 10 });
}
function buildRacks(k) {
  k.both((S, x) => {
    const n = 'rack' + S; k.bone(n, 'seg1', RACK[0] * x, RACK[1], RACK[2]); k.on(n, 'missiles' + S); let i = 0;
    k.within(RACK, [.3, -.16, -.26], () => {
      k.box('metal', GUN, [0, 0, .85], [2.3, 2.3, 1.1], { c: .16 }); k.box('paint', MAGENTA, [0, 0, .35], [2.5, .3, 1.5], { c: .1, tone: 0 });
      for (const y of [1.15, -1.15]) k.box('paint', YELLOW, [0, y, .4], [2.55, .26, 1.7], { c: .1, tone: 0 });
      for (const u of [-1.18, 1.18]) k.box('paint', YELLOW, [u, 0, .4], [.26, 2.4, 1.7], { c: .1, tone: 0 });
      k.bar('metal', DARK, [0, 0, .2], [2.2, 2.2, .3]); k.box('paint', MAGENTA, [0, 0, .4], [.2, 2.2, 1.5], { c: .08, tone: 0 });
      k.box('metal', STEEL, [-.1, -2.3, 1], [1.2, 2.8, .7], { c: .1 });
      for (const y of [.58, -.58]) for (const u of [-.58, .58]) {
        const m = 'mis' + i + S; k.on(n); k.torus('glow', '#ff4a3a', [u, y, .04], .46, .06, { rot: FRONT, sides: 12, tube: 3, lamp: 'hatch' });
        k.bone(m, n, RACK[0] * x, RACK[1], RACK[2]); k.on(m); k.within([u, y, -.05], null, () => babyShark(k, i++ & 1 ? '#27b4f0' : '#ff8a1e'), 1.02);
      }
    }, 1.18);
    // frame in the hull and the lid over it
    k.on('seg1', 'body'); const z = Z(1);
    slab(k, 'metal', DARK, hull, [.1, .86, 5], [z - 1.3, z + 1.2, 2], .1, { r: 3.4 });
    for (const a of [.05, .91]) slab(k, 'metal', CHROME, hull, [a - .05, a + .05, 1], [z - 1.4, z + 1.3, 3], .28, { r: 3.4 });
    for (const v of [-1.38, 1.28]) slab(k, 'metal', CHROME, hull, [.05, .91, 5], [z + v - .1, z + v + .1, 1], .28, { r: 3.4 });
    const H = [Math.sin(.9) * 3.5, Math.cos(.9) * 3.6, z]; k.bone('hatch' + S, 'seg1', H[0] * x, H[1], H[2]); k.on('hatch' + S);
    slab(k, 'paint', '#301cd0', hull, [.1, .86, 6], [z - 1.25, z + 1.15, 3], .2, { r: 3.4, c: .07, lift: () => .14, edge: YELLOW });
    onSkin(k, hull, .48, z - .05, .36, () => { k.plate('paint', MAGENTA, star(.62, .28), .1, [0, 0, 0], { c: .04, tone: 0, rot: [0, 0, PI] }); });
    lights(k, [.62, 3.72, z - 1], [.0, 0, .4], 5, [.14, .08, .14], '#ff4a3a', 'hatch');
  });
}

function buildShark() {
  const k = new Kit(41); k.bone('head', null); k.bone('jaw', 'head', 0, -.1, -.7); k.bone('throat', 'head', 0, -1.1, -3);
  k.bone('seat', 'head', 0, 2.62, -.6); k.bone('lid', 'head', 0, 3.1, .95);
  k.bone('chute', null); k.bone('stars', null); for (let i = 0; i < SEGS; i++) k.bone('seg' + i, null, 0, 0, Z(i)); k.bone('tail', null, 0, 0, TAIL);
  buildHead(k); buildHull(k); buildCores(k); buildFins(k); buildBoosters(k); buildRacks(k);
  // stars that circle over a dizzy head
  k.on('stars'); for (let i = 0; i < 6; i++) k.within([0, 0, 0], [0, i / 6 * TAU, 0], () => k.plate('glow', i & 1 ? '#ffd000' : '#ff5fb0', star(.82, .38), .3,
    [0, 0, -4.3], { c: .1, lamp: 'stars', tone: 0 }));
  parachute(k, 'chute', '#ffc21a', '#ff1f86'); return k;
}

// ───────────────────────────── acting ─────────────────────────────
const SPRINGS = { ox: [1, .6], oy: [1, .6], oz: [1.2, .6], jaw: [3, .45], look: [.9, .9], nod: [1.4, .5], tilt: [1.1, .45], roll: [.75, .5], rollT: [.55, .5],
  lid: [3.5, .7], brow: [3, .5], tongue: [1.3, .3],
  hatch: [1.9, .45], swim: [1, 1], dizzy: [2, .8], pec: [1.3, .35], bank: [.9, .5], fin: [1.6, .3], droop: [.8, .7] };
// oz: towards the target. look: how much head and shoulders turn to the target instead of along the path. nod: nose down. pec: side fins up.
const REST = { ox: 0, oy: 0, oz: 2, jaw: .1, look: .85, nod: -.06, tilt: 0, roll: 0, rollT: 0, lid: .1, brow: .22, tongue: 0, hatch: 0, swim: 1, dizzy: 0,
  pec: 0, bank: 0, fin: 0, droop: 0 };
// lunge: 0 at home .. 1 at the spot he bites, lock: eyes stay on that spot instead of the moving target
// wave: a pulse of light at this body position (0 head .. 1 tail); wake: how much of the body has power
const LOOK = { run: 1, wake: 9, eyes: .5, throat: .3, ball: 0, thrust: .8, snort: 0, wave: -1, waveGain: 0, dead: 0, eject: 0, shake: 0, mood: .3, laugh: 0,
  flail: 0, lunge: 0, lock: 0, gone: 0, open: 0 };

const poses = {
  // Head reared, jaw half open, fire swelling between the teeth. o: 0..1
  spit(p, f, o, k) {
    p.jaw = .22 + .36 * step(o, 0, .8); p.look = 1; p.nod = -.1 - .1 * o; p.oz = 5 - 2.5 * o; p.oy += 1.6 * step(o, 0, .6); p.pec = .3 * o; p.brow = 1;
    p.lid = .3;
    f.throat = .5 + o * 1.2; f.ball = o * .9; f.eyes = .55 + o * .2; f.wave = 1 - k; f.waveGain = 1; f.snort = .4 * o; f.mood = 1; f.shake = o * o * .12;
  },
  // Pulled back like a spring, jaws wide open, all rockets revving.
  coil(p, f, w) {
    p.oz = 4 - 9 * w; p.oy += 1.2 * w; p.nod = -.16 * w; p.jaw = lerp(.12, 1, w); p.look = 1; p.pec = -.55 * w; p.brow = 1.2; p.lid = .02;
    p.swim = 1 + 1.6 * w; p.fin = .2 * w;
    f.throat = .5 + w * .7; f.eyes = .55 + w * .3; f.snort = w; f.thrust = .8 + w * 1; f.mood = 1;
  },
};
const warn = {
  fire(p, f, k) { poses.spit(p, f, seg(k, .05, .9), k); },
  // The laser fills his whole body: light runs forward through the gills and he breathes in with his nose up.
  laser(p, f, k) { poses.spit(p, f, seg(k, .05, .9) * .6, k); p.nod = -.34 * step(k, 0, .4); p.pec = .8 * step(k, 0, .4); f.wave = 1 - (k * 2) % 1;
    f.waveGain = 2.4; f.ball = .3 * k; },
  punch(p, f, k) { poses.coil(p, f, step(k, 0, .5) * .85); f.shake = k * .1; },
  missiles(p, f, k, t) { p.hatch = .42 * step(k, 0, .3) + Math.sin(t * 38) * .03; p.nod = .24; p.brow = .8; p.look = 1; p.jaw = .16; p.pec = .4;
    f.wave = (k * 2) % 1; f.waveGain = 1; f.laugh = .5; f.mood = .7; },
};
const acts = {
  // Dives up out of the dark, lights race from the tail to the head, the eyes snap on, a huge roar.
  intro(p, f, k, t) {
    const roar = hump(k, .56, .64, .9, 1), wake = seg(k, .05, .5); p.oy -= (1 - ease.outCubic(seg(k, 0, .5))) * 13; f.wake = f.run = wake * 1.1;
    f.eyes = k < .5 ? 0 : k < .56 ? (Math.sin(t * 60) > 0 ? 1 : .1) : .5 + roar * .3;
    f.throat = wake * .2 + roar * 1.3; f.ball = 0; f.snort = f.laugh = roar; f.thrust = wake * .8 + roar * .8; f.mood = .8; f.shake = roar * .4;
    p.lid = k < .5 ? 1 : .02; p.jaw = roar; p.nod = lerp(.3 * (1 - step(k, .48, .58)), -.22, roar); p.tilt = Math.sin(t * 16) * .05 * roar;
    p.look = lerp(.6, 1, step(k, .3, .55)); p.tongue = roar * .35;
    p.oz = 5 + 1.5 * roar; p.pec = roar * .9; p.hatch = roar * .5; p.fin = Math.sin(t * 18) * .12 * roar; p.swim = 1 + roar;
  },
  aim(p, f, k, t, s) { (warn[s.next] ?? warn.fire)(p, f, k, t); },
  // Every shot throws the head back and claps the jaw.
  fire(p, f, k, t, s, m) {
    const x = m.kick; poses.spit(p, f, smooth(.12, .5, m.since) * .7, k); p.jaw = Math.max(p.jaw, x > .35 ? .85 : 0); p.oz = lerp(p.oz, 0, x);
    p.nod -= .22 * x; p.pec += .5 * x; p.fin = .25 * x;
    f.throat = Math.max(f.throat * .8, 1.7 * x); f.laugh = .4; f.shake = x > .9 ? .6 : 0;
  },
  // Lids flip, the racks rise with eight baby sharks, they leave left and right in turn.
  missiles(p, f, k, t, s, m) {
    p.hatch = 1 - step(k, .95, 1); p.swim = 1.3; p.nod = .24 + .06 * m.kick; p.brow = .8; p.look = 1; p.jaw = .22 + .07 * Math.sin(t * 18); p.pec = .55;
    p.oy += .5; p.oz = 4 - 1 * m.kick; f.wave = (k * 3) % 1; f.waveGain = 1;
    f.gone = s.shots ?? Math.floor(seg(k, .2, .9) * 8); f.mood = .7; f.laugh = .6; f.shake = m.kick > .8 ? .25 : 0;
  },
  // Bite rush: coil (to .42), snap at where the target was at the start (there at .55), swing home (.92).
  punch(p, f, k, t, s, m) {
    const w = hump(k, m.warned ? -.5 : 0, .28, .4, .47); poses.coil(p, f, w); f.lunge = seg(k, .42, .55) ** 1.7 * (1 - step(k, .66, .92));
    f.lock = hump(k, .15, .4, .7, .95); const go = hump(k, .42, .47, .62, .8);
    p.jaw = lerp(.15, 1, Math.max(w, hump(k, .3, .42, .55, .575))); p.nod = -.16 * w - .05 * go; p.pec = lerp(p.pec, -1.1, go); p.look = 1;
    p.swim = lerp(p.swim, .3, go); p.brow = 1.2; f.thrust = Math.max(f.thrust, .8 + go * 1.6);
    f.eyes = .55 + .3 * Math.max(w, go); f.shake = k > .54 && k < .6 ? 1 : w > .5 ? .12 : 0; f.laugh = step(k, .7, .8);
  },
  // Light runs from the tail into the jaws (to .34), beam (.34 to .95).
  laser(p, f, k, t) {
    const gather = seg(k, .02, .34), on = hump(k, .33, .37, .93, .97); p.jaw = .3 + .7 * step(k, 0, .3); p.look = 1; p.oz = 5 - 3 * gather + 2.5 * on;
    p.oy += 1.2; p.nod = -.3 * step(k, 0, .2) + .1 * on; p.pec = .9 * gather;
    p.tilt = Math.sin(t * 23) * .025 * on; p.brow = 1; p.lid = .32; p.fin = Math.sin(t * 27) * .06 * on;
    f.throat = .4 + gather * 1 + on * .7; f.ball = gather * 1.25 * (1 - on * .3); f.wave = on > .5 ? 1 - (t * 2.5) % 1 : 1 - gather; f.waveGain = 2.4;
    f.eyes = .6 + on * .3; f.snort = on; f.mood = 1; f.laugh = on * .6;
    f.thrust = .8 + on * .8; f.shake = .1 * gather + .32 * on; f.open = on * .5;
  },
  // Belly up, eyes turning in spirals, tongue out, stars around his head; all ports are wide open.
  stagger(p, f, k, t) {
    const w = hump(k, 0, .1, .82, 1); p.roll = w * (PI * .94 + Math.sin(t * 2.1) * .16); p.rollT = w * (PI * .9 + Math.sin(t * 2.1 - 1) * .3);
    p.ox = Math.sin(t * 1.7) * 1.4 * w; p.oy += Math.sin(t * 2.9) * .6 * w; p.oz = 2 + 2 * w;
    p.nod = -.12 * w; p.look = .95; p.jaw = .42 * w; p.tongue = p.dizzy = w; p.lid = .05; p.brow = -1; p.pec = -.35 * w + Math.sin(t * 5) * .15 * w;
    p.swim = .5; p.hatch = .15 * w; p.fin = Math.sin(t * 3) * .2;
    f.run = Math.sin(t * 31) > -.3 ? .9 : .3; f.eyes = .5; f.throat = .25; f.thrust = .35 + .3 * Math.sin(t * 15); f.snort = w * .5; f.mood = -1;
    f.flail = w * .8; f.shake = k < .12 ? .9 : 0; f.open = w;
  },
  // Convulsions, the engines cough, the pilot bails out at .5, the shark goes dark and drifts away belly up.
  defeat(p, f, k, t) {
    const fit = 1 - step(k, .4, .58), fall = step(k, .5, 1); p.ox = Math.sin(t * 7) * 1.4 * fit; p.oy += Math.sin(t * 9) * fit - fall * fall * 5;
    p.oz = 2 - 4 * k; p.tilt = Math.sin(t * 9) * .22 * fit; p.nod = -.2 * fit + .35 * fall; p.look = 1 - .3 * fall;
    p.roll = Math.sin(t * 6) * .35 * fit + fall * 2.2; p.rollT = Math.sin(t * 6 - 1) * .5 * fit + fall * 2.6; p.jaw = .75 * fit + .3; p.tongue = 1;
    p.dizzy = fit > .02 ? 1 : 0; p.lid = lerp(.05, .8, fall); p.brow = -1; p.hatch = .5 * fit + .2; p.pec = Math.sin(t * 13) * .5 * fit - .7 * fall;
    p.swim = 1.8 * fit; p.droop = fall; p.fin = Math.sin(t * 17) * .2 * fit;
    f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.eyes = fit * (Math.sin(t * 40) > 0 ? .6 : .1); f.run = fit * (Math.sin(t * 27) > 0 ? 1 : .1);
    f.throat = .8 * fit; f.thrust = fit * (.5 + .5 * Math.sin(t * 19)); f.snort = fit; f.open = fit;
    f.mood = -1; f.flail = 1; f.shake = .4 * fit;
  },
};

export function createShark() {
  const kit = buildShark(), rig = new Rig(kit, { tex: 'panel', scale: .3, bump: 1.6 }), { group, b, rest } = rig,
    pilot = buildPilot({ skin: '#5fe08a', belly: '#d2ffc9', suit: '#ff8a1e' });
  const escape = new Escape(rig, pilot, [0, -.12, 0], .92), S = new Springs(SPRINGS), { g: p, v } = S, f = {}, m = new Beats();
  const steam = [1, -1].flatMap(x => [rig.emitter('head', [.6 * x, 1.5, -7.6], [.4 * x, .5, -1], .8, 4), rig.emitter('seg0', [3.3 * x, .8, 1], [x, .3, .5],
    1.3, 4), rig.emitter('rack' + (x > 0 ? 'R' : 'L'), [0, .6, .6], [0, 1, .4], 1.2, 4)]);
  const smoke = CORES.map(i => rig.emitter('seg' + i, [0, girth(Z(i)), 0], [0, 1, .2], 2, 2.5, 1)), headSmoke = rig.emitter('head', [0, 2.6, -2], [0, 1, .2],
    2, 3, 1),
    boostSmoke = [rig.emitter('boostR', [0, .8, 0], [.4, 1, .4], 1.8, 3, 1), rig.emitter('boostL', [0, .8, 0], [-.4, 1, .4], 1.8, 3, 1)];
  rig.finish();
  const at = (bone, x, y, z) => rig.anchor(bone, x, y, z), mouth = at('head', 0, -1.5, -5.6);
  const anchors = { mouth, cannon: mouth, fist: at('head', 0, -.9, -6.4), chest: at('seg2', 0, 0, Z(2)), missilesL: at('rackL', -RACK[0], RACK[1] + .5,
    RACK[2] - 1.6), missilesR: at('rackR', RACK[0], RACK[1] + .5, RACK[2] - 1.6), cockpit: at('head', 0, 3.9, -.75) };
  const parts = [{ name: 'head', object: at('head', 0, .4, -3.2), radius: 4, weak: false },
    ...CORES.map((i, c) => ({ name: 'core' + (c + 1), object: at('seg' + i, 0, .2, Z(i)), radius: girth(Z(i)) + .75, weak: true }))];

  // The path is sampled once per frame and measured. Behind the head the body first runs straight back from the target, then swings into the path.
  const N = 56, pts = Array.from({ length: N + 1 }, () => new V()), len = new Float32Array(N + 1), D = [0, ...[...Array(SEGS)].map((_, i) => Z(i)), TAIL,
    TAIL + 3], P = D.map(() => new V());
  const inv = new THREE.Matrix4(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), X = new V(), Y = new V(), W = new V(), A = new V(), up = new V(0, 1,
    0), tgt = new V(0, 0, -40), dir = new V(0, 0, -1), side = new V(1, 0, 0), lane = new V(),
    pull = new V(), hold = new V(), idle = { action: 'idle', k: 0 }, bones = D.slice(0, -1).map((_, i) => b[NODES[i][0]]);
  const spare = (u, t, out) => out.set(Math.sin(u * 7 - t * .8) * 7 * Math.min(1, u * 3), Math.sin(u * 5 + 1 - t * .6) * 3 * Math.min(1, u * 3), u * 50);
  // used when the game gives no path
  const along = (d, out) => { let i = 0; while (i < N - 1 && len[i + 1] < d) i++;
    return out.lerpVectors(pts[i], pts[i + 1], (d - len[i]) / Math.max(1e-4, len[i + 1] - len[i])); };

  function follow(t, s) {
    group.updateMatrix(); inv.copy(group.matrix).invert(); let L = 0;
    for (let i = 0; i <= N; i++) { if (s.path) { s.path(i / N, pts[i]); pts[i].applyMatrix4(inv); } else spare(i / N, t, pts[i]);
      if (i) L += pts[i].distanceTo(pts[i - 1]); len[i] = L; }
    P[0].copy(pts[0]); if (s.target) tgt.copy(s.target).applyMatrix4(inv); else tgt.set(P[0].x, P[0].y, P[0].z - 40);
    if (f.lock > .001) tgt.lerp(hold.copy(lane).applyMatrix4(inv), f.lock); dir.copy(tgt).sub(P[0]).normalize(); side.crossVectors(dir, _y).normalize();
    pull.set(m.jx * 1.2, v.oy + m.jy * 1.2, 0).addScaledVector(dir, v.oz).addScaledVector(side, v.ox);
    if (f.lunge > .001) { hold.copy(lane).applyMatrix4(inv).sub(P[0]); const l = hold.length(); hold.multiplyScalar(Math.max(0, l - 5.5) / Math.max(1, l));
      hold.y += .5; pull.lerp(hold, f.lunge); }
    P[0].add(pull); const stretch = 1 + f.lunge * .3;
    for (let i = 1; i < P.length; i++) {
      const u = D[i] / D[P.length - 1], w = v.look * (1 - smooth(.05, .72, u)); along(D[i], A).addScaledVector(pull, (1 - u) ** 1.4);
      A.y -= v.droop * u * u * 9;
      W.copy(P[0]).addScaledVector(dir, -D[i] * stretch); A.lerp(W, w).addScaledVector(side, Math.sin(t * 3.4 - u * 5) * 1.5 * u ** 1.3 * v.swim);
      A.sub(P[i - 1]); P[i].copy(P[i - 1]).addScaledVector(A.normalize(), (D[i] - D[i - 1]) * stretch);
    }
  }
  // Point every piece along the body (+z runs to the tail); the up direction is carried along, so it never flips. The roll runs down the body.
  function orient(t) {
    up.lerp(_y, .15).normalize(); Y.copy(up);
    for (let i = 0; i < bones.length; i++) {
      W.copy(P[i + 1]).sub(P[Math.max(0, i - 1)]).normalize(); if (!i) { A.copy(P[0]).sub(tgt).normalize(); A.lerp(X.copy(dir).negate(), f.lunge).normalize();
        W.lerp(A, v.look).normalize(); }
      Y.addScaledVector(W, -Y.dot(W)); X.copy(_y).addScaledVector(W, -W.y); Y.addScaledVector(X, .35).normalize(); if (!i) up.copy(Y);
      X.crossVectors(Y, W).normalize(); const o = bones[i], u = i / (bones.length - 1);
      o.position.copy(P[i]); o.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, W)).multiply(q.setFromAxisAngle(A.set(0, 0, 1), lerp(v.roll, v.rollT,
        u) + v.bank * (1 - Math.abs(u - .3)) + Math.sin(t * 3.4 - u * 5) * .06));
    }
    b.head.quaternion.multiply(q.setFromEuler(_e.set(-v.nod + v.jaw * .16, Math.sin(t * 3.4 + .6) * .035 * v.swim, v.tilt)));
  }
  function face(t) {
    const blink = v.brow > .6 ? 0 : Math.sin(t * .83) > .985 || Math.sin(t * .83 + .25) > .992 ? 1 : 0, dizzy = clamp(v.dizzy); b.jaw.rotation.x = -v.jaw * .92;
    for (const [n, x] of SIDES) {
      const brow = b['brow' + n], spin = b['swirl' + n]; b['eye' + n].rotation.set(clamp(v.nod * .8, -.25, .25) * (1 - dizzy) + Math.sin(t * .9) * .04,
        x * .1 * (1 - dizzy) - .06 * Math.sin(t * .6), 0);
      spin.rotation.z = -t * 6 * x; spin.scale.setScalar(Math.max(1e-4, dizzy)); b['pupil' + n].scale.setScalar(Math.max(1e-4, 1 - dizzy));
      b['eyelid' + n].rotation.x = lerp(1.05, -.55, clamp(Math.max(v.lid, blink)));
      brow.rotation.z = x * (-.02 + v.brow * .3); brow.position.y = rest['brow' + n].y - v.brow * .3 + (v.brow < 0 ? -.05 : .05);
    }
    for (let i = 0; i < 3; i++) b['tong' + i].rotation.set(v.tongue * (i ? -.52 : .16 + .6 * v.jaw) + Math.sin(t * 5 - i) * .06,
      Math.sin(t * 3 - i * .8) * .16 * v.tongue, 0); b.tong0.scale.set(1, 1, 1 + v.tongue * .75);
    b.throat.position.z = rest.throat.z - f.ball * 2.6; b.throat.position.y = rest.throat.y - v.jaw * .7;
    b.throat.scale.setScalar(Math.max(1e-3, f.ball * (1.25 + Math.sin(t * 33) * .1)));
    b.stars.position.copy(b.head.position); b.stars.position.y += 3.6 + Math.sin(t * 3) * .3; b.stars.position.addScaledVector(dir, 3);
    b.stars.rotation.set(.28 + Math.sin(t * 1.7) * .1, t * 2.4, 0); b.stars.scale.setScalar(Math.max(1e-4, dizzy * (f.dead ? 0 : 1)));
  }
  function move(t) {
    const wag = Math.sin(t * 3.4 - 5.6); b.fluke.rotation.set(0, wag * .42 * Math.max(.25, v.swim * .8 + .2), 0);
    b.dorsal.rotation.z = v.fin + Math.sin(t * 2.1) * .04 - v.bank * .2; b.dorsal2.rotation.z = v.fin * 1.4 + Math.sin(t * 2.1 - 1) * .08;
    for (const [n, x] of SIDES) {
      const right = x > 0, e = clamp(v.hatch * 1.15 - .15), lift = clamp(v.hatch, 0, 1.15);
      b['pec' + n].rotation.set(v.pec * .12, x * v.pec * -.18, x * (v.pec * .55 + Math.sin(t * 1.7 + (right ? 0 : .5)) * .1 + S.s.oy * .02) + v.bank * .5);
      b['pelvic' + n].rotation.z = x * Math.sin(t * 2.3 - 2) * .15; b['boost' + n].rotation.set(Math.sin(t * 2.7 + x) * .02, 0,
        x * (.03 * Math.sin(t * 3.1) + S.s.oy * .008));
      b['hatch' + n].rotation.z = -x * 2.15 * Math.min(1, v.hatch * 2.2); const r = b['rack' + n]; r.position.copy(rest['rack' + n]);
      r.position.x -= x * LIFT[0] * (1 - lift); r.position.y -= LIFT[1] * (1 - lift); r.scale.setScalar(Math.min(1, .72 + .4 * lift));
      for (let i = 0; i < 4; i++) {
        const c = b['mis' + i + n], away = i < (f.gone + (right ? 1 : 0)) >> 1; c.scale.setScalar(away || f.dead > .5 ? 1e-4 : 1);
        c.position.z = rest['mis' + i + n].z - (Math.max(0, Math.sin(t * 7 + i * 1.9 + x)) * .3 - .05) * e; c.rotation.z = Math.sin(t * 9 + i * 2) * .04 * e;
      }
      b['fire' + n].scale.set(1, 1, Math.max(.01, f.thrust * (1 + Math.sin(t * 47 + x) * .08 + Math.sin(t * 31) * .06)));
    }
    b.fireT.scale.set(1, 1, Math.max(.01, f.thrust * (1 + Math.sin(t * 43) * .08 + Math.sin(t * 29) * .06)));
  }
  // Core c has burst: shot off by the game, lost for good as health drops (tail first), or in the final chain.
  const cracked = (c, hp, br) => br['core' + (c + 1)] ? 1 : f.dead && f.dead > .1 + (2 - c) * .13 ? 1 : c && hp < c * .15 + .05 ? .55 : 0;
  function light(t, s, hp, br) {
    const L = (n, x) => rig.setLamp(n, x), on = f.run, night = s.night ?? 0; L('run', on * (.8 + night * .3)); L('windows', on * (.5 + night * .25));
    L('cockpit', on * .7); L('fins', on * (.42 + .16 * Math.sin(t * 2.2) + f.open * .3)); L('throat', f.throat); L('throatFx', f.ball * .9);
    L('thrust', f.thrust); L('flame', f.thrust * .5); L('hatch', v.hatch > .2 && Math.sin(t * 18) < 0 ? .3 : .6 + v.hatch * .8); L('eyesR', f.eyes * 1.2);
    L('eyesL', br.head && Math.sin(t * 23) + Math.sin(t * 7) < .4 ? .05 : f.eyes * 1.2); L('glint', Math.min(1, f.eyes * 2)); L('stars', .55);
    const lit = u => clamp((f.wake - (1 - u)) * 6) * Math.min(1, on), pulse = u => f.wave < 0 ? 0 : Math.exp(-(((u - f.wave) * 8) ** 2)) * f.waveGain;
    for (let i = 0; i < 4; i++) L('gill' + i, lit(.12) * (.5 + .22 * Math.sin(t * 3.2 - i * .7)) + pulse(.02 + i * .05) * .9);
    CORES.forEach((i, c) => {
      const u = (i + 1) / SEGS, bad = cracked(c, hp, br), n = 'core' + (c + 1),
        x = bad === 1 ? (Math.sin(t * 37 + i) > .8 ? .5 : .05) : (lit(u) * (.46 + .13 * Math.sin(t * 4 - i)) + pulse(u) * .6 + f.open * .3) * (bad && Math.sin(t * 19 + i * 2) > .2 ? .35 : 1);
      L(n, x); L('fx' + (c + 1), bad === 1 ? 0 : pulse(u) * .15 + f.open * .75);
    });
  }
  function wear(dt, k, hp, br) {
    CORES.forEach((_, c) => { const n = 'core' + (c + 1), bad = cracked(c, hp, br); rig.setBurn(n, damp(rig.getBurn(n), bad * .8, 4, dt));
      smoke[c].power = damp(smoke[c].power, bad * .8, 2, dt); smoke[c].spark = bad ? 1 : 0; });
    rig.setBurn('head', damp(rig.getBurn('head'), f.dead ? step(k, .35, .7) * .6 : br.head ? .45 : smooth(.4, 0, hp) * .25, 3, dt));
    const body = f.dead ? step(k, .2, .7) * .7 : smooth(.55, 0, hp) * .3;
    for (const n of ['body', 'missilesL', 'missilesR']) rig.setBurn(n, damp(rig.getBurn(n), body, 3, dt)); const sick = f.dead ? 1 : hp < .3 ? .7 : 0;
    rig.setBurn('boost', damp(rig.getBurn('boost'), sick * .8, 3, dt));
    for (const e of boostSmoke) { e.power = damp(e.power, sick * .7, 2, dt); e.spark = sick && f.dead < .7 ? 1 : 0;
      } headSmoke.power = damp(headSmoke.power, br.head || f.dead ? .7 : 0, 2, dt); headSmoke.spark = br.head || f.dead && f.dead < .7 ? 1 : 0;
    steam.forEach((e, i) => { const want = clamp(i % 3 === 2 ? v.hatch * m.kick : f.snort) * .6; e.power = damp(e.power, want, want > e.power ? 9 : 2, dt); });
  }

  function update(dt, s = idle) {
    const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE; m.tick(dt, a, k, s);
    if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') rig.repair(); }
    Object.assign(p, REST); Object.assign(f, LOOK); p.oy = Math.sin(t * 1.1) * .5; p.nod += Math.sin(t * 1.1 + .8) * .05; p.tilt = Math.sin(t * .7) * .08;
    p.jaw += Math.max(0, Math.sin(t * .9)) * .08; p.pec = Math.sin(t * 1.1 - .6) * .15; p.hatch = Math.max(0, Math.sin(t * .47) - .8) * 1.7;
    f.snort = Math.max(0, Math.sin(t * .9 + 2) - .85) * 5; f.throat += .08 * Math.sin(t * 5); p.bank = clamp((P[3].x - P[0].x) * .05, -.4, .4);
    acts[a]?.(p, f, k, t, s, m); if (hp < .35 && a !== 'defeat') { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .25; f.snort += .3; }
    S.step(dt); m.shiver(dt, t, f.shake, s.hurt ?? 0); follow(t, s); orient(t); face(t); move(t); light(t, s, hp, br); wear(dt, k, hp, br);
    posePilot(pilot, t, { mood: f.mood, laugh: f.laugh, steer: Math.sin(t * .7) + v.bank, flail: f.flail }); escape.update(dt, t, f.eject);
    rig.settle(dt, s, f.dead);
  }
  update(0, idle); return { group, parts, anchors, update, tris: rig.tris + pilot.tris };
}
