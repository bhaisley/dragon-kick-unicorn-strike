// Small enemies: drone, spinner, jelly, bird, crab, mech, and the little alien who ejects.
//
//   const e = createEnemy('drone');  scene.add(e.group);  e.update(dt, { time, charge, hurt, hp, tumble, vx, vy, night });
//
// Each type is modelled once from bevelled plates, shells and lathes, then merged into one skinned hull plus one
// see-through layer (flames and glass). Copies share geometry and materials, so another copy costs a few bones and
// two draw calls. Hit flash, charge glow and damage are per copy: they travel in `userData.fx` (see `perObject`).
import * as THREE from '../../vendor/three.js';
import { pbr, detailMap, G } from '../lib/materials.js';
import { Sculpt } from '../lib/sculpt.js';
import { TAU, clamp, lerp, damp, smooth, ease, rng, noise3 } from '../lib/util.js';
const { Fn, uniform, attribute, float, vec3, vec4, mix, pow, abs, dot, length, max, fwidth, smoothstep, saturate, reflect, texture, fract, sin, floor, step, positionGeometry,
  normalGeometry, normalize, positionView, normalView, normalViewGeometry, positionViewDirection, cameraProjectionMatrix, cameraViewMatrix, modelViewMatrix, varying } = THREE.TSL;

// ---------- small vector maths on plain arrays ----------
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const HALF = Math.PI / 2, D = Math.PI / 180, FRONT = [-HALF, 0, 0], BACK = [HALF, 0, 0], DOWN = [Math.PI, 0, 0];     // turn a y-axis shape to face -z, +z or down
const rad = p => p.map(x => x * D), around = (n, fn, shift = 0) => Array.from({ length: n }, (_, i) => fn(Math.cos((i + shift) / n * TAU), Math.sin((i + shift) / n * TAU)));
const aim = d => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d).normalize());

// ---------- shapes. Triangle order does not matter here: Kit.add turns every face towards its normals ----------
class Geo {
  p = []; n = []; i = []; c = null;
  v(p, n) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
}

// Chamfered box. Faces keep flat normals and the bevels blend between them, like weighted normals in a DCC tool.
// b = 0 gives a plain 12-triangle slab. top: [x, z] scale of the top face, lean: [x, z] shift of the top face, front: [x, y] scale of the -z face.
function box(w, h, d, b = .03, { top = [1, 1], lean = [0, 0], front = [1, 1] } = {}) {
  const g = new Geo(), H = [w / 2, h / 2, d / 2], id = {}, S = [-1, 1], sharp = b === 0; b = Math.min(b, H[0] * .8, H[1] * .8, H[2] * .8);
  const P = {}, key = (x, y, z, a) => `${x},${y},${z},${a}`;
  for (const x of S) for (const y of S) for (const z of S) for (let a = 0; a < 3; a++) {
    const q = [x, y, z].map((s, j) => s * (H[j] - (j === a ? 0 : b))), t = q[1] / h + .5, f = .5 - q[2] / d;
    q[0] *= lerp(1, top[0], t) * lerp(1, front[0], f); q[2] = q[2] * lerp(1, top[1], t) + lean[1] * t; q[1] = q[1] * lerp(1, front[1], f); q[0] += lean[0] * t;
    P[key(x, y, z, a)] = q;
  }
  for (let a = 0; a < 3; a++) for (const s of S) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const k = [0, 0, 0]; k[a] = s; k[(a + 1) % 3] = u; k[(a + 2) % 3] = v; return key(...k, a); });
    let n = unit(cross3(sub(P[c[2]], P[c[0]]), sub(P[c[3]], P[c[1]]))); if (n[a] * s < 0) n = mul(n, -1);
    c.forEach(k => { id[k] = g.v(P[k], n); }); g.quad(...c.map(k => id[k]));
  }
  if (sharp) return g;
  for (let a = 0; a < 3; a++) for (const u of S) for (const v of S) {
    const b1 = (a + 1) % 3, c1 = (a + 2) % 3, k = s => { const q = [0, 0, 0]; q[a] = s; q[b1] = u; q[c1] = v; return q; };
    g.quad(id[key(...k(-1), b1)], id[key(...k(1), b1)], id[key(...k(1), c1)], id[key(...k(-1), c1)]);
  }
  for (const x of S) for (const y of S) for (const z of S) g.tri(id[key(x, y, z, 0)], id[key(x, y, z, 1)], id[key(x, y, z, 2)]);
  return g;
}

const area = pts => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
// Mirror a half outline (x >= 0, listed top to bottom) into a full closed one.
const sym = pts => [...pts, ...[...pts].reverse().filter(p => Math.abs(p[0]) > 1e-5).map(p => [-p[0], p[1]])];
// Extruded outline in the xy plane with bevelled faces. back = false leaves out the +z face when nobody can see it.
function plate(pts, th = .06, b = .02, { crease = 42, back = true } = {}) {
  const g = new Geo(); if (area(pts) < 0) pts = [...pts].reverse();
  const n = pts.length, cc = Math.cos(crease * Math.PI / 180), E = pts.map((p, i) => {
    const q = pts[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
  });
  const J = pts.map((p, i) => {
    const a = E[(i + n - 1) % n], c = E[i], m = unit([a[0] + c[0], a[1] + c[1], 0]), k = Math.min(2, 1 / Math.max(.2, m[0] * c[0] + m[1] * c[1]));
    return { soft: a[0] * c[0] + a[1] * c[1] > cc, m, in: [p[0] - m[0] * b * k, p[1] - m[1] * b * k] };
  });
  const h = th / 2, tris = THREE.ShapeUtils.triangulateShape(J.map(j => new THREE.Vector2(...j.in)), []);
  for (const s of back ? [1, -1] : [-1]) {
    const cap = J.map(j => g.v([...j.in, s * h], [0, 0, s])); tris.forEach(t => g.tri(cap[t[0]], cap[t[1]], cap[t[2]]));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, e = [...E[i], 0], na = J[i].soft ? J[i].m : e, nb = J[j].soft ? J[j].m : e, zz = s * (h - b);
      const a = g.v([...pts[i], zz], na), c = g.v([...pts[j], zz], nb); g.quad(a, c, cap[j], cap[i]);
      if (s === -1) { const a2 = g.v([...pts[i], back ? h - b : h], na), c2 = g.v([...pts[j], back ? h - b : h], nb); g.quad(a, c, c2, a2); }
    }
  }
  return g;
}

// Turned part around y. Profile points are [radius, y]; corners sharper than `crease` stay hard, long faces win over bevels.
function lathe(pts, seg = 20, { from = 0, to = TAU, crease = 50, flat = false } = {}) {
  const g = new Geo(), loop = Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1e-6, full = to - from > TAU - 1e-3; if (area(pts) < 0) pts = [...pts].reverse();
  const s = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 1e-6) s.push({ a, b, l, n: [(b[1] - a[1]) / l, (a[0] - b[0]) / l] });
  }
  const cc = Math.cos(crease * Math.PI / 180), blend = (p, q, own) => {
    if (!p || !q || p.n[0] * q.n[0] + p.n[1] * q.n[1] < cc) return own.n; const x = p.n[0] * p.l ** 2 + q.n[0] * q.l ** 2, y = p.n[1] * p.l ** 2 + q.n[1] * q.l ** 2, l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  const ring = (p, n) => {
    const o = [];
    for (let k = 0; k <= seg; k++) {
      if (full && k === seg && !flat) { o.push(o[0]); break; } const t = from + (to - from) * k / seg, c = Math.cos(t), z = Math.sin(t);
      o.push(g.v([p[0] * c, p[1], p[0] * z], [n[0] * c, n[1], n[0] * z]));
    } return o;
  };
  s.forEach((e, i) => {
    const na = blend(s[i - 1] ?? (loop ? s.at(-1) : null), e, e), nb = blend(e, s[i + 1] ?? (loop ? s[0] : null), e);
    if (flat) {
      for (let k = 0; k < seg; k++) {
        const t0 = from + (to - from) * k / seg, t1 = from + (to - from) * (k + 1) / seg, m = (t0 + t1) / 2, n = [e.n[0] * Math.cos(m), e.n[1], e.n[0] * Math.sin(m)],
          q = (p, t) => g.v([p[0] * Math.cos(t), p[1], p[0] * Math.sin(t)], n);
        g.quad(q(e.a, t0), q(e.a, t1), q(e.b, t1), q(e.b, t0));
      } return;
    }
    const A = ring(e.a, na), B = ring(e.b, nb); for (let k = 0; k < seg; k++) g.quad(A[k], A[k + 1], B[k + 1], B[k]);
  });
  return g;
}
const cyl = (r1, r2, h, seg = 14, b = .02, o) => lathe([[0, -h / 2], [r1 - b, -h / 2], [r1, -h / 2 + b], [r2, h / 2 - b], [r2 - b, h / 2], [0, h / 2]], seg, o);
const ball = (r, seg = 16, rows = 9, a = 0, b = Math.PI) => lathe(Array.from({ length: rows + 1 }, (_, i) => {
  const t = lerp(b, a, i / rows); return [Math.max(0, r * Math.sin(t)), r * Math.cos(t)];
}), seg);
const ringOf = (R, r, seg = 24, sides = 7, o) => lathe(Array.from({ length: sides + 1 }, (_, i) => {
  const t = i / sides * TAU + .4; return [R + r * Math.cos(t), r * Math.sin(t)];
}), seg, { crease: 80, ...o });
// Pipe-shaped duct: inner radius, outer radius, height, bevel
const duct = (ri, ro, h, b, seg = 22) => lathe([[ri, -h / 2 + b], [ri + b, -h / 2], [ro - b, -h / 2], [ro, -h / 2 + b], [ro, h / 2 - b], [ro - b, h / 2], [ri + b, h / 2], [ri, h / 2 - b],
  [ri, -h / 2 + b]], seg);

// The same without its hidden back (-y) and with less inside: for rings that sit on something.
const cuff = (ri, ro, h, b, seg = 18) => lathe([[ro, -h / 2], [ro, h / 2 - b], [ro - b, h / 2], [ri + b, h / 2], [ri, h / 2 - b], [ri, -h / 2]], seg);
const strip = (r, y0, y1, seg = 24) => lathe([[r, y0], [r, y1]], seg), disc = (r, seg = 12) => lathe([[r, 0], [0, 0]], seg);
const flat = pts => {
  const g = new Geo(), v = pts.map(p => g.v([...p, 0], [0, 0, 1])); THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(...p)), []).forEach(t => g.tri(...t.map(i => v[i])));
  return g;
};
const squash = (g, x, y, z) => {
  for (let i = 0; i < g.p.length; i += 3) {
    g.p[i] *= x; g.p[i + 1] *= y; g.p[i + 2] *= z; const n = unit([g.n[i] / x, g.n[i + 1] / y, g.n[i + 2] / z]); g.n[i] = n[0]; g.n[i + 1] = n[1]; g.n[i + 2] = n[2];
  } return g;
};

// Surfaces are functions (u, v) -> point. Shells and decals follow them.
const surfN = (f, u, v, c) => {
  const e = 1e-3, p = f(u, v); let n = cross3(sub(f(u + e, v), f(u - e, v)), sub(f(u, v + e), f(u, v - e))); if (Math.hypot(...n) < 1e-9) n = sub(p, c); n = unit(n);
  return dot3(n, sub(p, c)) < 0 ? mul(n, -1) : n;
};
// Sphere or ellipsoid with its pole at -z: u = angle from the front, v = angle around (0 = right, pi/2 = up)
const polar = (rx, ry = rx, rz = rx, c = [0, 0, 0]) => (u, v) => [c[0] + rx * Math.sin(u) * Math.cos(v), c[1] + ry * Math.sin(u) * Math.sin(v), c[2] - rz * Math.cos(u)];
// Pole at +y: u = angle from the top, v = angle around (0 = front, + = right)
const dome = (rx, ry = rx, rz = rx, c = [0, 0, 0]) => (u, v) => [c[0] + rx * Math.sin(u) * Math.sin(v), c[1] + ry * Math.cos(u), c[2] - rz * Math.sin(u) * Math.cos(v)];
// Curved armour panel: the patch u0..u1, v0..v1 of a surface, with thickness, bevelled rim and clipped corners.
function shell(f, [u0, u1], [v0, v1], { nu = 4, nv = 4, th = .06, b = .015, cut = .18, c = [0, 0, 0], inside = false } = {}) {
  const g = new Geo(), L = (a, bb) => Math.hypot(...sub(a, bb)), um = (u0 + u1) / 2, vm = (v0 + v1) / 2, du = b / Math.max(1e-4, L(f(um + .01, vm), f(um - .01, vm)) / .02);
  const line = (n, k) => { const o = [0]; for (let i = 0; i <= n - 2; i++) o.push(lerp(k, 1 - k, n > 2 ? i / (n - 2) : .5)); o.push(1); return o; };
  const U = cut ? line(nu, cut * .5) : Array.from({ length: nu + 1 }, (_, i) => i / nu), V = cut ? line(nv, cut * .5) : Array.from({ length: nv + 1 }, (_, i) => i / nv), w = nv + 1,
    grid = [], par = [];
  const at = (i, j, k) => {
    let a = U[i], q = V[j];
    if (cut && (i === 0 || i === nu) && (j === 0 || j === nv)) {
      a = i ? 1 - U[1] / 2 : U[1] / 2; q = j ? 1 - V[1] / 2 : V[1] / 2;
    } const u = lerp(u0 + du * k, u1 - du * k, a), dv = b / Math.max(1e-4, L(f(u, vm + .01), f(u, vm - .01)) / .02) * k;
    return [u, lerp(v0 + dv, v1 - dv, q)];
  };
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const [u, v] = at(i, j, 1); const n = surfN(f, u, v, c); grid.push(g.v(f(u, v), n)); par.push([i, j]); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) g.quad(grid[i * w + j], grid[(i + 1) * w + j], grid[(i + 1) * w + j + 1], grid[i * w + j + 1]);
  const rim = []; for (let j = 0; j < nv; j++) rim.push([0, j]); for (let i = 0; i < nu; i++) rim.push([i, nv]); for (let j = nv; j > 0; j--) rim.push([nu, j]);
  for (let i = nu; i > 0; i--) rim.push([i, 0]);
  const R = rim.map(([i, j]) => {
    const [u, v] = at(i, j, 0), [a, q] = at(i, j, 1), p = f(u, v), n = surfN(f, u, v, c), d = sub(p, f(a, q)), o = unit(add(d, n, -dot3(d, n)));
    return [grid[i * w + j], g.v(add(p, n, -b), o), g.v(add(p, n, -th), o)];
  });
  R.forEach((r, k) => { const q = R[(k + 1) % R.length]; g.quad(r[0], q[0], q[1], r[1]); g.quad(r[1], q[1], q[2], r[2]); });
  if (inside) {
    const back = grid.map((_, k) => { const [i, j] = par[k], [u, v] = at(i, j, 0), n = surfN(f, u, v, c); return g.v(add(f(u, v), n, -th), mul(n, -1)); });
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) g.quad(back[i * w + j], back[(i + 1) * w + j], back[(i + 1) * w + j + 1], back[i * w + j + 1]);
  }
  return g;
}
// Thin raised shape on a surface: outline in (u, v). For eyes, stripes, badges and light strips.
function decal(f, pts, { lift = .012, th = .03, c = [0, 0, 0], sub: parts = 1 } = {}) {
  const g = new Geo();
  if (parts > 1) pts = pts.flatMap((p, i) => {
    const q = pts[(i + 1) % pts.length]; return Array.from({ length: parts }, (_, k) => [lerp(p[0], q[0], k / parts), lerp(p[1], q[1], k / parts)]);
  });
  const m = [0, 1].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length), top = (u, v, o = lift) => { const n = surfN(f, u, v, c); return [add(f(u, v), n, o), n]; };
  const M = g.v(...top(...m)), T = pts.map(p => g.v(...top(...p)));
  pts.forEach((p, i) => {
    const j = (i + 1) % pts.length, q = pts[j], a = top(...p), b = top(...q), n = unit(cross3(sub(b[0], a[0]), a[1])), o = dot3(n, sub(a[0], top(...m)[0])) < 0 ? mul(n, -1) : n;
    g.tri(M, T[i], T[j]); g.quad(g.v(a[0], o), g.v(b[0], o), g.v(top(...q, lift - th)[0], o), g.v(top(...p, lift - th)[0], o));
  });
  return g;
}
// Hull from cross-sections along z (axis 'z', listed front to back) or y (axis 'y', listed bottom to top).
// Each section: { t, x, y | z, w, a, b, e } = position, centre, half width, extent up/front, extent down/back, squareness.
function hull(secs, axis = 'z') {
  const N = secs.length - 1, get = (k, t) => {
    const i = clamp(Math.floor(t), 0, N - 1), f = t - i, v = j => secs[clamp(j, 0, N)][k] ?? 0, p0 = v(i - 1), p1 = v(i), p2 = v(i + 1), p3 = v(i + 2), m1 = (p2 - p0) / 2,
      m2 = (p3 - p1) / 2, f2 = f * f, f3 = f2 * f;
    return (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * p2 + (f3 - f2) * m2;
  };
  // u: 0..1 along the hull. v: angle, 0 = top (or front), growing to the right
  const f = (u, v) => {
    const t = clamp(u) * N, s = Math.sin(v), c = Math.cos(v), e = 2 / Math.max(1, get('e', t) || 2), X = Math.max(0, get('w', t)) * Math.sign(s) * Math.abs(s) ** e,
      H = Math.max(0, get(c > 0 ? 'a' : 'b', t)) * Math.sign(c) * Math.abs(c) ** e;
    return axis === 'z' ? [get('x', t) + X, get('y', t) + H, get('t', t)] : [get('x', t) + X, get('t', t), get('z', t) - H];
  };
  f.center = u => { const t = clamp(u) * N; return axis === 'z' ? [get('x', t), get('y', t), get('t', t)] : [get('x', t), get('t', t), get('z', t)]; };
  return f;
}
// Skin a surface function: rows along u, columns around v.
function skin(f, rows = 10, seg = 18, { from = 0, to = 1, cap = true } = {}) {
  const g = new Geo(), ids = [];
  for (let i = 0; i <= rows; i++) {
    const u = lerp(from, to, i / rows), c = f.center(u);
    ids.push(Array.from({ length: seg }, (_, k) => {
      const v = (k + .5) / seg * TAU, e = .004, p = f(u, v); let n = cross3(sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v)), sub(f(u, v + e), f(u, v - e)));
      if (Math.hypot(...n) < 1e-9) n = sub(p, c); n = unit(n); return g.v(p, dot3(n, sub(p, c)) < 0 ? mul(n, -1) : n);
    }));
  }
  for (let i = 0; i < rows; i++) for (let k = 0; k < seg; k++) { const j = (k + 1) % seg; g.quad(ids[i][k], ids[i + 1][k], ids[i + 1][j], ids[i][j]); }
  if (cap) for (const [i, u, w] of [[0, from, 1], [rows, to, -1]]) {
    const c = f.center(u), n = unit(sub(c, f.center(u + w * .02))), q = ids[i].map(k => g.v(g.p.slice(k * 3, k * 3 + 3), n)), m = g.v(c, n);
    q.forEach((a, k) => g.tri(m, a, q[(k + 1) % seg]));
  }
  return g;
}
// Pipe or hose through points. r may be a number or a function of 0..1. ribs: number of rings along a flexible hose.
function tube(pts, r, { seg = 7, n = pts.length * 3, ribs = 0 } = {}) {
  const g = new Geo(), curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), rad = typeof r === 'function' ? r : () => r; if (ribs) n = ribs * 2;
  const F = curve.computeFrenetFrames(n, false), len = curve.getLength(), rows = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = curve.getPointAt(t).toArray(), k = rad(t) * (ribs ? i % 2 ? 1.12 : .84 : 1),
      slope = ribs ? 0 : (rad(Math.min(1, t + .02)) - rad(Math.max(0, t - .02))) / (.04 * len);
    rows.push(Array.from({ length: seg }, (_, j) => {
      const a = j / seg * TAU, d = add(mul(F.normals[i].toArray(), Math.cos(a)), F.binormals[i].toArray(), Math.sin(a));
      return g.v(add(p, d, k), unit(add(d, F.tangents[i].toArray(), -slope)));
    }));
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; g.quad(rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]); }
  return g;
}
function fromSculpt(s) {
  if (!s.bones.length) s.bone('root', null); const q = s.geometry(), g = new Geo(); g.p = [...q.attributes.position.array]; g.n = [...q.attributes.normal.array];
  g.c = [...q.attributes.color.array]; g.i = [...q.index.array]; return g;
}
const BOLT = lathe([[1, -.2], [.8, .5], [0, .5]], 6, { flat: true });

// ---------- surface finishes: metalness, roughness, clear coat ----------
const FINISH = { paint: [.12, .36, 1], smooth: [.04, .34, 1], satin: [.25, .5, .25], steel: [1, .28, 0], gun: [.85, .44, 0], gold: [1, .24, 0], rubber: [0, .78, 0], lens: [0, .07, 1],
  pupil: [0, .3, .35], flesh: [0, .42, .45], cloth: [0, .85, 0] };

// ---------- model kit: puts shapes on bones and merges everything ----------
class Kit {
  constructor(seed = 1) {
    this.bones = []; this.index = {}; this.stack = [new THREE.Matrix4()]; this.side = 0; this.r = rng(seed); this.cur = 'root'; this.body = this.buffer(); this.air = this.buffer();
    this.bone('root', null);
  }
  buffer() { return { p: [], n: [], i: [], tint: [], mat: [], bone: [] }; }
  // Inside sides(), names get an R or L suffix, and everything built for the right (+x) side is mirrored for the left.
  find(n) { const s = this.side ? n + (this.side > 0 ? 'R' : 'L') : n; if (s in this.index) return s; if (n in this.index) return n; throw new Error('kit: unknown bone ' + n); }
  bone(name, parent = 'root', at = [0, 0, 0], rot = [0, 0, 0]) {
    const s = this.side < 0 ? -1 : 1, par = parent && this.find(parent), local = new THREE.Matrix4().compose(new THREE.Vector3(at[0] * s, at[1], at[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1] * s, rot[2] * s)), new THREE.Vector3(1, 1, 1));
    const n = this.side ? name + (s > 0 ? 'R' : 'L') : name; this.index[n] = this.bones.length;
    this.bones.push({ name: n, parent: par ? this.index[par] : -1, at: [at[0] * s, at[1], at[2]], rot: [rot[0], rot[1] * s, rot[2] * s],
      world: par ? this.bones[this.index[par]].world.clone().multiply(local) : local });
    this.cur = n; return this;
  }
  on(name) { this.cur = this.find(name); return this; }
  sides(fn) { for (const s of [1, -1]) { this.side = s; fn(s); } this.side = 0; return this; }
  group(at, rot, fn) { this.stack.push(this.stack.at(-1).clone().multiply(this.matrix(at, rot, 1))); fn(this); this.stack.pop(); return this; }
  matrix(at = [0, 0, 0], rot, s = 1) {
    const q = rot?.isQuaternion ? rot : new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0])));
    return new THREE.Matrix4().compose(new THREE.Vector3(...at), q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
  }
  put(out, g, rgba, mat, at, rot, s) {
    const m = this.bones[this.index[this.cur]].world.clone(); if (this.side < 0) m.multiply(new THREE.Matrix4().makeScale(-1, 1, 1));
    m.multiply(this.stack.at(-1)).multiply(this.matrix(at, rot, s));
    const nm = new THREE.Matrix3().getNormalMatrix(m), base = out.p.length / 3, v = new THREE.Vector3(), b = this.index[this.cur], N = g.p.length / 3, flame = typeof mat === 'function';
    for (let k = 0; k < N; k++) {
      v.fromArray(g.p, k * 3).applyMatrix4(m); out.p.push(v.x, v.y, v.z); v.fromArray(g.n, k * 3).applyMatrix3(nm).normalize(); out.n.push(v.x, v.y, v.z);
      const c = g.c; out.tint.push(rgba[0] * (c ? c[k * 3] : 1), rgba[1] * (c ? c[k * 3 + 1] : 1), rgba[2] * (c ? c[k * 3 + 2] : 1), rgba[3]);
      out.mat.push(...(flame ? mat(g.p[k * 3], g.p[k * 3 + 1], g.p[k * 3 + 2]) : mat)); out.bone.push(b);
    }
    const P = out.p, Q = out.n, pt = (A, k) => [A[k * 3], A[k * 3 + 1], A[k * 3 + 2]];
    for (let k = 0; k < g.i.length; k += 3) {
      const a = g.i[k] + base, b2 = g.i[k + 1] + base, c = g.i[k + 2] + base, A = pt(P, a), f = cross3(sub(pt(P, b2), A), sub(pt(P, c), A)); if (Math.hypot(...f) < 1e-10) continue;
      dot3(f, add(add(pt(Q, a), pt(Q, b2)), pt(Q, c))) < 0 ? out.i.push(a, c, b2) : out.i.push(a, b2, c);
    }
    return this;
  }
  // Solid part in a finish; `seed` in the tint alpha decides how early this part is scorched when hp drops.
  add(finish, g, color, at, rot, s) { const c = new THREE.Color(color); return this.put(this.body, g, [c.r, c.g, c.b, this.r.range(.15, 1)], [...FINISH[finish], 0], at, rot, s); }
  // Light. power < 0: this light reacts to the charge by turning hot red-orange.
  glow(g, color, power, at, rot, s) { const c = new THREE.Color(color); return this.put(this.body, g, [c.r, c.g, c.b, 1], [0, .4, .3, power], at, rot, s); }
  bolts(list, r = .035, color = '#c9ced8', finish = 'steel') { for (const [p, d] of list) this.add(finish, BOLT, color, p, aim(d ?? [0, 1, 0]), r); return this; }
  // Thruster flame along local +y of `rot`; big ones get a white-hot core
  flame(at, rot, r, len, color, power = 3, small = false) {
    const c = new THREE.Color(color), seed = this.r() * 9;
    const layer = (R, L, k, w) => this.put(this.air, lathe([[R * .55, 0], [R, L * .1], [R * .82, L * .35], [R * .42, L * .7], [.004, L]], small ? 6 : 9, { crease: 90 }),
      [lerp(c.r, 1, w), lerp(c.g, 1, w), lerp(c.b, 1, w), 0], (x, y) => [0, y / L, seed, k], at, rot, 1);
    layer(r, len, power, small ? .25 : 0); return small ? this : layer(r * .55, len * .6, power * 1.6, .65);
  }
  // Curtain of light that fades with t(y) = 0..1
  aura(g, color, power, t) { const c = new THREE.Color(color); return this.put(this.air, g, [c.r, c.g, c.b, 0], (x, y) => [0, clamp(t(y)), 3, power]); }
  glass(g, color, at, rot, s) { const c = new THREE.Color(color); return this.put(this.air, g, [c.r, c.g, c.b, 1], [1, 0, 0, 0], at, rot, s); }

  // Bake soft ambient occlusion into the tint: mark the filled cells of a coarse grid, then feel around from each vertex.
  occlusion(o, cells = 46, strength = .75) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < o.p.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], o.p[i]); hi[k] = Math.max(hi[k], o.p[i]); }
    const c = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / cells, pad = 2, D = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / c) + pad * 2 + 1),
      full = new Uint8Array(D[0] * D[1] * D[2]);
    const id = (x, y, z) => {
      const i = Math.floor((x - lo[0]) / c) + pad, j = Math.floor((y - lo[1]) / c) + pad, k = Math.floor((z - lo[2]) / c) + pad;
      return i < 0 || j < 0 || k < 0 || i >= D[0] || j >= D[1] || k >= D[2] ? -1 : i + D[0] * (j + D[1] * k);
    };
    const P = k => [o.p[k * 3], o.p[k * 3 + 1], o.p[k * 3 + 2]];
    for (let t = 0; t < o.i.length; t += 3) {
      const a = P(o.i[t]), e = sub(P(o.i[t + 1]), a), f = sub(P(o.i[t + 2]), a), n = Math.ceil(Math.max(Math.hypot(...e), Math.hypot(...f), Math.hypot(...sub(e, f))) / c * 1.4) + 1;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const q = add(add(a, e, i / n), f, j / n), w = id(...q); if (w >= 0) full[w] = 1; }
    }
    const dirs = Array.from({ length: 22 }, (_, i) => {
      const y = 1 - (i + .5) / 11, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)];
    }), steps = [0, 1, 2.1, 3.4, 5, 7];
    for (let k = 0; k < o.p.length / 3; k++) {
      if (o.mat[k * 4 + 3]) continue; const n = [o.n[k * 3], o.n[k * 3 + 1], o.n[k * 3 + 2]], p = add(P(k), n, c * 1.9); let hit = 0, tot = 0;
      for (const d of dirs) {
        const w = dot3(d, n); if (w < .1) continue; tot += w;
        for (const s of steps) { const q = id(p[0] + d[0] * c * s, p[1] + d[1] * c * s, p[2] + d[2] * c * s); if (q < 0) break; if (full[q]) { hit += w * (1 - s / 9); break; } }
      }
      const ao = 1 - strength * hit / tot; for (let j = 0; j < 3; j++) o.tint[k * 4 + j] *= ao;
    }
  }
  geometry(o) {
    const g = new THREE.BufferGeometry(), N = o.p.length / 3, si = new Uint8Array(N * 4), sw = new Uint8Array(N * 4); o.bone.forEach((b, k) => { si[k * 4] = b; sw[k * 4] = 255; });
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(o.tint, 4)); g.setAttribute('mat', new THREE.Float32BufferAttribute(o.mat, 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(o.i); g.computeBoundingSphere(); return g;
  }
  build() {
    this.occlusion(this.body);
    return { bones: this.bones, inverses: this.bones.map(b => b.world.clone().invert()), hull: this.geometry(this.body), air: this.air.i.length ? this.geometry(this.air) : null };
  }
}

// ---------- shared materials ----------
// x: hit flash, y: charge, z: damage 0..1, w: thrust
const perObject = () => uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => object.userData.fx);
let MATS;
function materials() {
  if (MATS) return MATS;
  const fx = perObject(), tint = attribute('tint', 'vec4'), mat = attribute('mat', 'vec4'), HOT = vec3(1, .13, .02);
  // Worn edges: strong curvature per metre means a bevel, where paint has rubbed off. Fades out before it can shimmer.
  const metre = length(fwidth(positionView)), curve = length(fwidth(normalViewGeometry)).div(max(metre, 1e-5)),
    worn = smoothstep(14, 45, curve).mul(smoothstep(.012, .004, metre)).mul(mat.z).mul(.4);
  // Panel seams, rivets and vents come from the shared plating map: strong on paint, faint on bare steel, none on glass and skin.
  const plated = step(.05, mat.x).mul(mix(1, .3, step(.95, mat.x))), PANEL = .62, map = detailMap('panel'), w3 = pow(abs(normalGeometry), vec3(4)).toVar(), q3 = positionGeometry.mul(PANEL),
    dirt = texture(map, q3.zy).b.mul(w3.x).add(texture(map, q3.xz.add(.37)).b.mul(w3.y)).add(texture(map, q3.xy.add(.71)).b.mul(w3.z)).div(w3.x.add(w3.y).add(w3.z)).toVar();
  const seams = mix(1, saturate(dirt.oneMinus().mul(1.7).add(.12)), plated.mul(.5)), smudge = texture(noiseMap(), positionGeometry.xy.mul(.45).add(positionGeometry.z.mul(.31))).r;
  const soot = smoothstep(0, .3, fx.z.mul(1.25).sub(tint.a.mul(.75)).sub(smudge.mul(.5))).mul(smoothstep(.02, .2, fx.z)).mul(.85);
  const lit = mat.w.abs(), base = mix(mix(tint.rgb.mul(seams), vec3(.62, .64, .68), worn), vec3(.022, .02, .02), soot).mul(saturate(lit).oneMinus());
  const hot = mat.w.lessThan(0).select(smoothstep(0, .4, fx.y), 0), flicker = mix(float(1), step(.35, fract(sin(floor(G.time.mul(19)).add(fx.w.mul(3))).mul(43758.5))),
    smoothstep(.6, .75, fx.z).mul(.8));
  const light = mix(pow(tint.rgb, vec3(1.3)), HOT, hot).mul(lit).mul(fx.y.mul(hot).mul(1.6).add(1)).mul(flicker).add(vec3(1, .2,
    .02).mul(pow(soot.mul(float(.85).sub(soot)).mul(5.5), 4)).mul(smudge.mul(.9)));  // scorched edges still smoulder
  const hull = pbr('paint', { colorNode: base, tex: 'panel', scale: PANEL / .8, bump: 2, cavity: 0, roughness: mat.y.add(soot.mul(.4)), vary: .22, emissive: light, rim: .28 });
  hull.normalNode = normalize(mix(normalViewGeometry, hull.normalNode, plated)); hull.roughnessNode = mix(mat.y, hull.roughnessNode, plated);
  hull.metalnessNode = mix(mat.x, .1, soot); hull.clearcoatNode = mat.z.mul(soot.oneMinus()); hull.userData.flash.onObjectUpdate(({ object }) => object.userData.fx.x * .45);

  // Flames, glass and the warning glow add light but also cover part of what is behind them, so they keep their colour against a bright sky.
  const GLOWING = { transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
  const air = new THREE.MeshBasicNodeMaterial(GLOWING);
  air.outputNode = Fn(() => {
    const face = saturate(abs(dot(normalView, positionViewDirection))).toVar(), k = mat.y, t = G.time.mul(9).add(mat.z);
    const roar = sin(k.mul(14).sub(t.mul(4))).mul(.22).add(sin(k.mul(31).sub(t.mul(7))).mul(.14)).add(.8), body = pow(k.oneMinus(), 1.4).mul(face.mul(face)).mul(roar).mul(fx.w).toVar(),
      flame = tint.rgb.mul(mat.w).mul(body);
    const r = reflect(positionViewDirection.negate(), normalView).toVar(), up = dot(r, cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz),
      sun = max(dot(r, cameraViewMatrix.mul(vec4(G.sunDir, 0)).xyz), 0), edge = pow(face.oneMinus(), 2.5).toVar();
    const shine = tint.rgb.mul(edge.mul(1.1).add(.035)).add(G.rimColor.mul(smoothstep(.35, .5, up).mul(smoothstep(.95, .75, up)).mul(.16))).add(G.sunColor.mul(pow(sun, 160).mul(6)));
    return mix(vec4(flame, saturate(body.mul(.75))), vec4(shine, edge.mul(.45).add(.05)), mat.x);
  })();

  // Warning glow in front of the weapon: a soft ball that swells and a ring that closes in as the shot gets near.
  const halo = new THREE.MeshBasicNodeMaterial(GLOWING), hfx = perObject(), size = uniform(1).onObjectUpdate(({ object }) => object.userData.size), q = positionGeometry.xy,
    big = size.mul(hfx.y.mul(.65).add(.5));
  halo.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(0, 0, 0, 1)).add(vec4(q.mul(big), .35, 0)));
  halo.outputNode = Fn(() => {
    const d = varying(q).length().mul(2).toVar(), on = smoothstep(0, .25, hfx.y), beat = sin(G.time.mul(38)).mul(.12).add(.95);
    const soft = pow(saturate(d.oneMinus()), 2.4).toVar(), core = smoothstep(.3, .1, d), ring = smoothstep(.07, 0, abs(d.sub(mix(float(.92), .3, hfx.y)))).mul(hfx.y);
    const c = vec3(1, .1, .015).mul(soft.mul(3.2)).add(vec3(1, .3, .04).mul(ring.mul(1.8))).add(vec3(1, .62, .22).mul(core.mul(3.4)));
    return vec4(c.mul(hfx.y.mul(.7).add(.5)).mul(beat), saturate(soft.mul(1.1).add(ring.mul(.6)).add(core))).mul(on);
  })();
  return MATS = { hull, air, halo };
}
let _noise; function noiseMap() {
  if (_noise) return _noise;
  const n = 64, a = new Uint8Array(n * n * 4), f = (x, y, s) => {
    const t = x / n * TAU, w = y / n * TAU, r = s / TAU; return noise3(Math.cos(t) * r + 9, Math.sin(t) * r + Math.cos(w) * r, Math.sin(w) * r);
  };
  for (let i = 0; i < n * n; i++) { const x = i % n, y = i / n | 0; a[i * 4] = clamp(.5 + f(x, y, 6) * .6 + f(x, y, 14) * .35) * 255; a[i * 4 + 3] = 255; }
  _noise = new THREE.DataTexture(a, n, n); _noise.wrapS = _noise.wrapT = THREE.RepeatWrapping; _noise.magFilter = _noise.minFilter = THREE.LinearFilter; _noise.needsUpdate = true;
  return _noise;
}
const IDENTITY = new THREE.Matrix4(), QUAD = new THREE.PlaneGeometry(1, 1);

// One copy: fresh bones, shared everything else.
function instance(proto, muzzle, haloSize, size = 1) {
  const M = materials(), group = new THREE.Group(), model = new THREE.Group(), fx = new THREE.Vector4(0, 0, 0, 1), b = {};
  const bones = proto.bones.map(d => {
    const o = new THREE.Bone(); o.name = d.name; o.position.set(...d.at); o.rotation.set(...d.rot); b[d.name] = o; o.userData.at = d.at; o.userData.rot = d.rot; return o;
  });
  proto.bones.forEach((d, i) => (d.parent < 0 ? model : bones[d.parent]).add(bones[i]));
  const skeleton = new THREE.Skeleton(bones, proto.inverses);
  const mesh = (g, m) => { const o = new THREE.SkinnedMesh(g, m); o.bind(skeleton, IDENTITY); o.frustumCulled = false; o.userData.fx = fx; model.add(o); return o; };
  const hull = mesh(proto.hull, M.hull); hull.castShadow = hull.receiveShadow = true; if (proto.air) mesh(proto.air, M.air).renderOrder = 2;
  let halo = null;
  if (muzzle) {
    halo = warning(fx, haloSize); muzzle(b).add(halo);
  }
  model.scale.setScalar(size); group.add(model); return { group, fx, b, halo };
}
// Set a bone to its rest angle plus an offset; `both` mirrors the offset for the left side.
const turn = (o, x, y = 0, z = 0) => { const r = o.userData.rot; o.rotation.set(r[0] + x, r[1] + y, r[2] + z); };
const both = (b, name, x, y = 0, z = 0) => { turn(b[name + 'R'], x, y, z); turn(b[name + 'L'], x, -y, -z); };

const INK = '#1c2029', GUN = '#3b4250', STEEL = '#b4bcca', WHITE = '#d9d9e4', CYAN = '#0fb4ff', AMBER = '#ffb226';
const TYPES = {};

// ---------- drone: a hover ball with one big eye, two ducted fans, hazard-yellow armour ----------
TYPES.drone = {
  size: 1.35, radius: 1.75, halo: 2.7, muzzle: ['eye', [0, 0, -.62]], feet: ['body', [0, -.9, .1]],
  build() {
    const k = new Kit(11), Y = '#ffab05', O = '#ff6a0c', f = polar(.86), e = polar(.47);
    k.bone('body').bone('eye', 'body', [0, 0, -.42]).bone('lidT', 'body', [0, 0, -.42]).bone('lidB', 'body', [0, 0, -.42]);
    k.on('body').add('gun', ball(.76, 12, 7), INK);
    // armour: a front ring of panels around the eye, then a rear ring, with even gaps and a light band between them
    for (const [a, c, rear] of [[90, Y, INK], [30, Y, Y], [150, Y, Y], [-30, WHITE, WHITE], [210, WHITE, WHITE], [-90, WHITE, GUN]]) {
      k.add('paint', shell(f, [47 * D, 94 * D], [(a - 26.5) * D, (a + 26.5) * D], { nu: 4, nv: 5, th: .11, b: .024 }), c);
      k.add('paint', shell(f, [100 * D, 146 * D], [(a - 26) * D, (a + 26) * D], { nu: 2, nv: 4, th: .11, b: .024 }), rear);
      k.bolts([-21, 21].map(o => f(88 * D, (a + o) * D)).map(p => [mul(p, .995), p]), .034, INK, 'gun');
    }
    for (const s of [-1, 1]) k.add('paint', decal(f, [[58, 90 + 5 * s], [72, 90 + 12 * s], [92, 90 + 12 * s], [78, 90 + 5 * s]].map(rad), { lift: .02 }), INK);
    k.glow(strip(.79, -.04, .04, 26), CYAN, 1.8, [0, 0, .1], FRONT);
    // eye socket
    k.add('steel', lathe([[.5, 0], [.5, .13], [.53, .17], [.6, .17], [.66, .1], [.68, -.04]], 26), STEEL, [0, 0, -.5], FRONT);
    k.add('rubber', lathe([[.5, .1], [.4, .02]], 26), INK, [0, 0, -.5], FRONT);
    k.bolts(around(8, (c, s) => [[c * .565, s * .565, -.668], [0, 0, -1]], .5), .034, INK, 'gun');
    // lens: dark glass with light rings that heat up before a shot
    k.on('eye').add('lens', ball(.47, 20, 6, 0, 1.75), '#0b0d16', [0, 0, 0], FRONT);
    k.glow(lathe([[.19, .434], [.19, .442], [.27, .397], [.27, .385]], 22), '#22c8ff', -2.4, [0, 0, 0], FRONT);
    k.glow(lathe([[.29, .37], [.29, .382], [.33, .35], [.33, .335]], 22), '#0a50ff', -2.2, [0, 0, 0], FRONT);
    k.glow(ball(.12, 12, 3, 0, HALF), '#a8ecff', -3.4, [0, 0, -.44], FRONT, [1, .6, 1]);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; k.glow(decal(e, [[.76, a - .06], [.76, a + .06], [.88, a + .06], [.88, a - .06]], { lift: .006 }), CYAN, i % 3 ? -.8 : -2.4); }
    k.glow(decal(e, [[.45, 1.9], [.64, 2.0], [.68, 2.45], [.48, 2.5]], { lift: .012 }), '#ffffff', 1.1);
    // eyelids give it a mood
    const lid = (u, el) => [.52 * Math.sin(u), .52 * Math.cos(u) * Math.sin(el), -.52 * Math.cos(u) * Math.cos(el)];
    k.on('lidT').add('paint', shell(lid, [-1.32, 1.32], [.62, 1.9], { nu: 8, nv: 4, th: .05, b: .016, cut: 0 }), O);
    k.on('lidB').add('paint', shell(lid, [-1.3, 1.3], [-1.9, -.75], { nu: 8, nv: 3, th: .05, b: .016, cut: 0 }), GUN);
    k.sides(() => {
      // fan pods on strong arms
      k.on('body').add('gun', box(.5, .2, .3, .05, { top: [1, .7] }), GUN, [.98, .08, .06], [0, 0, .12]); k.add('paint', box(.24, .12, .36, .035), O, [.93, .15, .06], [0, 0, .12]);
      k.add('steel', tube([[.74, -.2, .1], [1.02, -.24, .1], [1.24, -.06, .1]], .038, { seg: 6, n: 6 }), STEEL);
      k.add('rubber', tube([[.72, .3, .24], [.98, .38, .28], [1.22, .22, .22]], .05, { ribs: 5, seg: 5 }), INK);
      k.bone('pod', 'body', [1.52, .14, .05], [-.22, 0, -.16]);
      k.add('paint', lathe([[.47, -.17], [.535, -.17], [.57, -.135], [.57, .135], [.535, .17], [.47, .17]], 20), Y);
      k.add('satin', lathe([[.47, -.17], [.44, -.12], [.44, .13], [.47, .17]], 20), INK);
      for (const [a, c, fin] of [[-.05, O, 'paint'], [1.57, INK, 'gun'], [-1.57, INK, 'gun']]) k.add(fin,
        shell((u, v) => [.61 * Math.cos(v), u, .61 * Math.sin(v)], [-.13, .13], [a - .36, a + .36], { nu: 2, nv: 4, th: .07, b: .018 }), c);
      k.glow(ringOf(.43, .024, 18, 4), CYAN, 2.6, [0, -.17, 0]);
      for (let i = 0; i < 3; i++) k.add('steel', box(.44, .05, .06, 0), STEEL, [Math.cos(i * TAU / 3) * .23, -.13, -Math.sin(i * TAU / 3) * .23], [0, i * TAU / 3, 0]);
      k.add('gun', lathe([[0, -.24], [.12, -.06], [.12, .02]], 10), GUN);
      k.bone('rotor', 'pod', [0, .06, 0]).add('paint', lathe([[.13, -.03], [.13, .03], [.08, .12], [0, .15]], 12), O);
      for (let i = 0; i < 5; i++) k.group([0, 0, 0], [0, i * TAU / 5, 0], () => k.add('satin', box(.32, .02, .15, 0, { front: [.8, 1] }), WHITE, [.27, 0, 0], [.42, 0, 0]));
      k.on('pod').flame([0, -.2, 0], DOWN, .34, .5, '#3aa8ff', 1.2, true);
      // swept ear fins with beacon tips
      k.on('body').add('paint', plate([[0, 0], [.2, .02], [.34, .5], [.27, .54], [.12, .3]], .07, .02), Y, [.32, .72, .2], [-.35, -.35, -.35]);
      k.glow(ball(.05, 7, 4), '#ff3020', 4, [.71, 1.12, .43]);
    });
    // chin sensors, belly vents and the tail thruster
    k.on('body').add('gun', box(.36, .18, .28, .03, { front: [.8, .8] }), GUN, [0, -.74, -.5], [.5, 0, 0]);
    k.sides(() => k.on('body').add('steel', lathe([[.055, 0], [.055, .2], [.035, .22], [.03, .1]], 10), STEEL, [.09, -.76, -.56], FRONT));
    k.glow(box(.05, .05, .03, 0), '#ff4028', 4, [0, -.68, -.66]);
    for (let i = 0; i < 4; i++) k.add('rubber', box(.3, .03, .09, 0), INK, [0, -.8 + i * .02, .1 + i * .11], [-.5 + i * -.12, 0, 0]);
    k.add('steel', lathe([[.3, 0], [.36, .05], [.3, .26], [.24, .3], [.2, .26], [.2, .05]], 16), GUN, [0, 0, .7], BACK); k.glow(disc(.2, 12), '#ff8a1a', 3, [0, 0, .82], BACK);
    k.flame([0, 0, .92], BACK, .2, .7, '#ff8a1e', 2);
    return k;
  },
  animate(b, s) {
    const t = s.t, look = 1 - s.charge; b.rotorR.rotation.y += s.dt * 31; b.rotorL.rotation.y -= s.dt * 31;
    const blink = Math.max(0, 1 - Math.abs((t * .37 % 1) - .5) * 40), mad = lerp(.12, .5, s.charge);
    turn(b.eye, Math.sin(t * .9) * .16 * look, Math.sin(t * .63) * .34 * look, s.tumble * t * 8); turn(b.lidT, -Math.max(mad, blink * .75) + s.tumble * .4);
    turn(b.lidB, Math.max(s.charge * .35, blink * .45));
    both(b, 'pod', -s.vy * .15 + Math.sin(t * 2.2) * .03 + s.tumble * Math.sin(t * 13) * .5, 0, -.05 + Math.sin(t * 2.2 + 1) * .04 + s.tumble * Math.cos(t * 11) * .5);
    b.podR.rotation.z -= s.vx * .25; b.podL.rotation.z -= s.vx * .25;
  },
};

// ---------- spinner: an angry face in the middle of two counter-rotating saw rings, toxic green ----------
TYPES.spinner = {
  size: 1.3, radius: 1.8, halo: 2.7, muzzle: ['jaw', [0, -.02, -.62]], feet: ['body', [0, -.7, .4]],
  build() {
    const k = new Kit(12), L = '#7be60f', DG = '#2c8a16', f = polar(.86, .86, .55);
    k.bone('body').bone('sawA', 'body', [0, 0, .02]).bone('sawB', 'body', [0, 0, .26]).bone('jaw', 'body', [0, -.16, -.12]).bone('brow', 'body', [0, .2, -.5]);
    // saw rings: separate hooked blades bolted to a carrier
    const arc = (r, a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = lerp(a, b, i / n); return [r * Math.cos(t), r * Math.sin(t)]; });
    const blades = (bone, n, r0, r1, tip, th, dir, c1, c2) => { k.on(bone); for (let i = 0; i < n; i++) k.group([0, 0, 0], [0, 0, i / n * TAU], () => {
      const w = TAU / n, m = p => [p[0], p[1] * dir];
      k.add('steel', plate([...arc(r0, w * .04, w * .92, 1), ...arc(r1, w * .92, w * .62, 1), [tip * Math.cos(w * .5), tip * Math.sin(w * .5)],
        [r1 * 1.04 * Math.cos(w * .16), r1 * 1.04 * Math.sin(w * .16)]].map(m), th, .035, { back: dir > 0 }), i % 2 ? STEEL : c1);
      if (!c2) return; const a = w * .48 * dir, r = (r0 + r1) / 2;
      k.add('paint', plate([...arc(r0 + .05, w * .2, w * .78, 1), ...arc(r1 - .06, w * .7, w * .24, 1)].map(m), th + .05, .018), c2);
      k.bolts([[[r * Math.cos(a), r * Math.sin(a), -th / 2 - .02], [0, 0, -1]]], .045, INK, 'gun');
    }); };
    blades('sawA', 12, .98, 1.22, 1.54, .09, 1, '#dfe5ee', L); k.add('gun', cuff(.86, 1.02, .2, .03, 28), INK, [0, 0, 0], FRONT);
    k.add('gun', cuff(.6, 1.0, .06, .02, 20), GUN, [0, 0, .1], BACK); k.glow(ringOf(.955, .024, 28, 4), '#b8ff1e', 2.4, [0, 0, -.105], FRONT);
    blades('sawB', 16, .86, 1.12, 1.36, .07, -1, '#6f7889'); k.add('gun', cuff(.6, .9, .14, .03, 20), GUN, [0, 0, .04], BACK);
    // face plates on a dark hub
    k.on('body').add('gun', squash(ball(1, 22, 7, 0, HALF), .8, .5, .8), INK, [0, 0, 0], FRONT);
    k.add('steel', lathe([[.8, -.1], [.87, -.1], [.87, .13], [.84, .16], [.78, .16]], 28), GUN, [0, 0, .04], FRONT);
    k.add('paint', shell(f, [16 * D, 74 * D], [63 * D, 117 * D], { nu: 5, nv: 5, th: .1, b: .025 }), L);
    k.glow(decal(f, [[.3, 1.36], [.95, 1.5], [.95, 1.64], [.3, 1.78]], { lift: .02 }), '#dcff4a', 1.5);
    k.sides(() => {
      k.on('body').add('paint', shell(f, [44 * D, 78 * D], [22 * D, 57 * D], { nu: 4, nv: 4, th: .1, b: .022 }), DG);
      k.add('paint', shell(f, [40 * D, 78 * D], [-27 * D, 16 * D], { nu: 4, nv: 4, th: .1, b: .022 }), L);
      // slanted glowing eyes under heavy brows
      k.glow(decal(f, [[.2, .5], [.62, .72], [.7, .5], [.66, .22], [.42, .02], [.2, .06]], { lift: 0, th: .06, sub: 2 }), '#ffc400', -3.4);
      k.glow(decal(f, around(9, (c, s) => [.47 + .075 * c, .3 + .16 * s]), { lift: .02 }), '#fff6c8', -5);
      k.on('brow').add('paint', box(.54, .16, .2, .035, { front: [.92, .7] }), INK, [.27, .15, 0], [0, -.38, .5]);
      k.add('steel', box(.32, .045, .06, 0), STEEL, [.29, .17, -.1], [0, -.38, .5]);
      k.on('body').bolts([[[.6, -.17, -.44], [.6, -.1, -.8]], [[.54, .49, -.37], [.5, .5, -.8]]], .05, INK, 'gun');
      k.add('gun', cyl(.1, .13, .3, 10, .02), GUN, [.44, .5, .5], [1.2, 0, -.5]); k.add('rubber', tube([[.3, .4, .4], [.5, .6, .62], [.3, .3, .75]], .045, { ribs: 5, seg: 6 }), INK);
    });
    // furnace mouth: hot in the middle, cooler at the rim, with cog teeth above and below
    const M = [[.34, -2.5], [.62, -2.75], [.8, -2.3], [.84, -1.57], [.8, -.84], [.62, -.39], [.34, -.64]];
    k.glow(decal(f, M, { lift: -.02, sub: 2 }), '#c82a04', -1.3); k.glow(decal(f, M.map(([u, v]) => [lerp(.58, u, .62), lerp(-1.57, v, .74)]), { lift: 0, sub: 2 }), '#ff6a08', -2);
    k.glow(decal(f, M.map(([u, v]) => [lerp(.6, u, .3), lerp(-1.57, v, .46)]), { lift: .015, sub: 2 }), '#ffc23a', -2.6);
    for (let i = -2; i <= 2; i++) k.add('smooth', plate([[-.078, .06], [.078, .06], [.06, -.04], [0, -.13], [-.06, -.04]], .07, .02, { back: false }), WHITE,
      [i * .155, -.2 + Math.abs(i) * .045, -.52 + Math.abs(i) * .025], [.1, i * -.2, i * .1]);
    k.on('jaw').add('paint', shell(polar(.9, .9, .6, [0, .16, .12]), [54 * D, 84 * D], [-152 * D, -28 * D], { nu: 4, nv: 9, th: .13, b: .028 }), L);
    k.sides(() => k.on('jaw').bolts([[[.52, -.35, -.27], [.5, -.5, -.6]]], .05, INK, 'gun'));
    for (let i = -2; i <= 2; i++) k.add('smooth', plate([[-.072, -.06], [.072, -.06], [.05, .04], [0, .13], [-.05, .04]], .07, .02, { back: false }), WHITE,
      [i * .16, -.32 + Math.abs(i) * .05, -.34 + Math.abs(i) * .03], [-.15, i * -.2, i * .12]);
    // engine
    k.on('body').add('gun', lathe([[.56, .1], [.52, .4], [.34, .62], [.3, .8], [.24, .8], [.2, .6]], 18), GUN, [0, 0, .1], BACK); k.glow(disc(.25, 14), '#8dff2a', 3, [0, 0, .78], BACK);
    k.flame([0, 0, .88], BACK, .24, .9, '#8dff2a', 2);
    return k;
  },
  animate(b, s) {
    const t = s.t, v = 5 + s.charge * 16; b.sawA.rotation.z -= s.dt * v * (1 - s.tumble * .8); b.sawB.rotation.z += s.dt * v * .8 * (1 - s.tumble * .8);
    turn(b.jaw, -.06 - Math.max(0, Math.sin(t * 7)) * .07 - s.charge * .3 - s.tumble * .3); b.brow.position.y = .2 - s.charge * .05 + s.tumble * .14 + Math.sin(t * 2.3) * .01;
    turn(b.brow, 0, 0, s.tumble * Math.sin(t * 9) * .2);
  },
};

// ---------- jelly: armoured violet bell, visor face, chains of glowing vertebrae ----------
const ARMS = 6, LINKS = 4;
TYPES.jelly = {
  size: 1.25, radius: 1.7, halo: 2.6, muzzle: ['core', [0, -.2, -1.5]], feet: ['core', [0, -.6, 0]],
  build() {
    const k = new Kit(13), V = '#8a24ff', P = '#ff1f8e', T = '#00c4ae', R = [1.18, 1.04, 1.18], f = dome(...R), grow = x => dome(...R.map(r => r * x));
    k.bone('bell').bone('core', 'root', [0, -.1, 0]);
    k.on('bell').add('satin', squash(ball(1, 14, 6, 0, 1.75), R[0] * .92, R[1] * .92, R[2] * .92), '#1d0c3a');
    for (let i = 0; i < 8; i++) {
      const a = i * 45, front = i === 0;
      k.add('paint', shell(f, [24 * D, (front ? 50 : 90) * D], [(a - 19.5) * D, (a + 19.5) * D], { nu: front ? 3 : 4, nv: front ? 3 : 4, th: .1, b: .026 }), i % 2 ? '#5a17c4' : V);
      k.glow(shell(grow(.935), [26 * D, 92 * D], [(a + 21) * D, (a + 24) * D], { nu: 3, nv: 1, th: .01, b: .002, cut: 0 }), P, 2.4);
      if (!front) for (const [u, r] of [[44, .1], [70, .13]]) k.glow(decal(f, around(8, (c, s) => [u * D + r * c, a * D + r * s / Math.sin(u * D)]), { lift: .014 }), T, 2.4);
    }
    // visor with two bright eyes, narrowed towards the middle
    k.add('lens', shell(grow(1.03), [51 * D, 87 * D], [-46 * D, 46 * D], { nu: 5, nv: 9, th: .13, b: .032, cut: .35 }), '#0d0a1c');
    k.add('gold', shell(grow(1.07), [46 * D, 52 * D], [-50 * D, 50 * D], { nu: 2, nv: 9, th: .14, b: .022 }), AMBER);
    k.sides(() => {
      const eye = [[57, 27], [60.5, 16], [65, 7.5], [71, 6], [77, 9.5], [80.5, 17], [80, 25], [75.5, 31.5], [68, 34.5], [61, 33]], g = grow(1.035);
      k.on('bell').glow(decal(g, eye.map(([u, v]) => [lerp(69, u, 1.13), lerp(20, v, 1.13)]).map(rad), { lift: .008, sub: 2 }), '#0b8f9a', -.8);
      k.glow(decal(g, eye.map(rad), { lift: .014, sub: 2 }), '#00d0c0', -4.4);
      k.add('pupil', decal(g, around(10, (c, s) => [69.5 + 5.6 * s, 16.5 + 4 * c]).map(rad), { lift: .024 }), '#06131c');
      k.glow(decal(g, around(8, (c, s) => [66.2 + 2.4 * s, 19 + 2.1 * c]).map(rad), { lift: .034 }), '#ffffff', 2.4);
    });
    // crown: beacon in a gold cage
    k.group([0, .12, 0], [0, 0, 0], () => {
      k.add('gold', lathe([[.42, .78], [.44, .86], [.34, .95], [.24, .98], [.2, 1.06], [.12, 1.08]], 12), AMBER); k.glow(ball(.14, 10, 6), P, 3.4, [0, 1.18, 0]);
      k.add('gold', lathe([[.05, 0], [.035, .06], [0, .26]], 7), AMBER, [0, 1.36, 0]);
      for (let i = 0; i < 4; i++) k.add('gold', tube([[.2, 1, 0], [.25, 1.16, 0], [.12, 1.34, 0], [0, 1.38, 0]], .03, { seg: 4, n: 4 }), AMBER, [0, 0, 0], [0, i * HALF + .78, 0]);
    });
    // skirt: hinged petals around the rim
    for (let i = 0; i < 8; i++) {
      const a = i * 45 * D, s = (u, v) => [v, -u * .64, -.16 * Math.sin(u * 2.4) - .02 + v * v * .42];
      k.bone('petal' + i, 'bell', [Math.sin(a) * 1.12, -.02, -Math.cos(a) * 1.12], [0, -a, 0]);
      k.add('smooth', petalShell(s), i % 2 ? '#a81bb8' : P); k.glow(decal(s, [[.62, -.2], [.72, 0], [.62, .2], [.74, .17], [.86, 0], [.74, -.17]], { lift: .012, c: [0, 0, 1] }), T, 2.2);
      k.bolts([-.24, .24].map(v => [s(.16, v), [0, .1, -1]]), .04, AMBER, 'gold');
    }
    // a veil of light hanging inside the skirt
    k.on('bell').aura(lathe([[.62, -1.15], [.86, -.85], [.98, -.45], [.92, -.1]], 16, { crease: 90 }), '#ff3fb0', 1.1, y => (-.1 - y) / 1.05);
    // under the bell: turbine core
    k.on('core').add('gun', lathe([[.95, .02], [.8, -.1], [.5, -.16], [.42, -.3]], 14), INK); k.glow(ringOf(.68, .045, 16, 3), P, 2.4, [0, -.14, 0]);
    k.add('steel', cuff(.3, .42, .2, .03, 12), GUN, [0, -.36, 0], DOWN); k.glow(ball(.28, 12, 4, 0, HALF), T, -2.2, [0, -.38, 0], DOWN);
    for (let i = 0; i < ARMS; i++) {
      const a = (i + .5) / ARMS * TAU, L = .44; k.on('core').add('gun', lathe([[.14, .06], [.14, -.03], [.1, -.08]], 7), GUN, [Math.sin(a) * .64, -.2, -Math.cos(a) * .64]);
      for (let j = 0; j < LINKS; j++) {
        k.bone(`t${i}_${j}`, j ? `t${i}_${j - 1}` : 'core', j ? [0, -L, 0] : [Math.sin(a) * .64, -.26, -Math.cos(a) * .64], j ? [0, 0, 0] : [0, -a, 0]);
        const r = lerp(.13, .066, j / (LINKS - 1)), end = j === LINKS - 1; k.glow(lathe([[r * .62, -L], [r * .7, 0]], 6), end ? P : T, 3);
        for (let q = 0; q < 2; q++) k.add('paint', lathe(q ? [[r * .7, -.08], [r * 1.15, .03], [r * .7, .08]] : [[r * .7, -.085], [r * 1.05, -.07], [r * 1.25, .045], [r * .7, .08]], 6), q ? '#2a1260' : V, [0, -L * (q + .5) / 2, 0]);
        if (end) {
          k.add('steel', plate([[0, .06], [.08, -.03], [.05, -.14], [0, -.36], [-.05, -.14], [-.08, -.03]], .06, .02), STEEL, [0, -L, 0]); k.glow(ball(.06, 6, 3), P, 3, [0, -L - .03, -.02]);
        }
      }
    }
    return k;
  },
  animate(b, s) {
    const t = s.t * 2.3, puls = Math.sin(t), q = 1 + puls * .045 + s.charge * .05; b.bell.scale.set(q, 1.02 - puls * .05, q); b.bell.position.y = puls * .05;
    for (let i = 0; i < 8; i++) turn(b['petal' + i], -.12 - Math.sin(t - .8) * .22 - s.charge * .35 + s.tumble * Math.sin(s.t * 12 + i) * .5);
    for (let i = 0; i < ARMS; i++) for (let j = 0; j < LINKS; j++) {
      const w = t - j * .85 + i * .9, k = .1 + j * .07;
      turn(b[`t${i}_${j}`], (j ? .04 : .16) + Math.sin(w) * k + s.charge * (j ? -.18 : .5) + s.tumble * Math.sin(s.t * 11 + i * 2 + j) * .5 - s.vy * .12, 0,
        Math.cos(w * .8 + i) * k * .7 + s.tumble * Math.cos(s.t * 9 + i + j) * .4 + s.vx * .14);
    }
  },
};
// A scalloped petal: a shell whose sides close in towards the tip.
const petalShell = s => shell((u, v) => s(u, v * Math.sqrt(Math.max(.05, 1 - (u / 1.04) ** 3))), [0, .98], [-.42, .42],
  { nu: 4, nv: 3, th: .06, b: .024, c: [0, 0, 1], cut: .1, inside: true });

// ---------- bird: robot hawk rearing up to attack, blue and white armour, jet wings, gold beak and talons ----------
const scaleOut = (h, k) => (u, v) => { const c = h.center(u); return add(c, sub(h(u, v), c), k); };
const talon = hull([{ t: -.36, y: -.2, w: .006, a: .006, b: .006 }, { t: -.28, y: -.04, w: .03, a: .035, b: .035 }, { t: -.14, y: .03, w: .045, a: .05, b: .045 },
  { t: 0, y: 0, w: .055, a: .055, b: .055 }]);
TYPES.bird = {
  size: 1.15, radius: 1.75, halo: 2.5, muzzle: ['head', [0, -.1, -.95]], feet: ['body', [0, -.9, .1]],
  build() {
    const k = new Kit(14), B = '#0f55ff', N = '#14307c', O = '#ff5a0a', PALE = '#aeb9d6';
    k.bone('body').bone('head', 'body', [0, .66, -.12]).bone('jaw', 'head', [0, -.04, -.34]).bone('tail', 'body', [0, -.72, .2], [.45, 0, 0]);
    const torso = hull([{ t: -.85, z: .24, w: .1, a: .1, b: .1, e: 2 }, { t: -.55, z: .12, w: .27, a: .24, b: .2, e: 2.4 }, { t: -.1, z: 0, w: .44, a: .4, b: .3, e: 2.6 },
      { t: .3, z: 0, w: .5, a: .44, b: .34, e: 2.6 }, { t: .62, z: -.02, w: .3, a: .3, b: .28, e: 2.2 }, { t: .8, z: -.08, w: .2, a: .2, b: .2, e: 2 }], 'y');
    k.on('body').add('gun', skin(torso, 6, 10), INK);
    // breastplate: rows of big scales that flare out over the row below, with a glowing keel and a reactor
    k.sides(() => [[.12, .36, 44, N], [.3, .54, 54, B], [.48, .7, 58, PALE], [.64, .86, 54, WHITE]].forEach(([u0, u1, a, c]) => {
      for (const [v0, v1] of [[4, a / 2 + 1], [a / 2 + 4, a + 4]]) k.on('body').add('paint',
        shell((u, v) => scaleOut(torso, 1.13 + .08 * (u1 - u) / (u1 - u0))(u + Math.abs(v) * .06 - .02, v), [u0, u1], [v0 * D, v1 * D], { nu: 2, nv: 3, th: .1, b: .022, cut: .5 }), c);
    }));
    k.glow(shell(scaleOut(torso, 1.04), [.2, .8], [-3.4 * D, 3.4 * D], { nu: 4, nv: 1, th: .01, b: .002, cut: 0 }), O, 2.2);
    for (let i = 0; i < 4; i++) k.glow(box(.09, .05, .04, 0), O, 2, torso(.34 + i * .12, Math.PI)); k.add('steel', cuff(.12, .2, .14, .03, 14), STEEL, [0, .2, -.53], FRONT);
    k.glow(ball(.12, 12, 4, 0, HALF), '#ff7a14', -3.2, [0, .2, -.53], FRONT);
    k.sides(() => {
      k.on('body').add('paint', shell(scaleOut(torso, 1.12), [.26, .8], [62 * D, 106 * D], { nu: 4, nv: 3, th: .08, b: .024 }), B);
      k.add('paint', shell(scaleOut(torso, 1.12), [.2, .82], [111 * D, 173 * D], { nu: 4, nv: 3, th: .08, b: .024 }), N);
    });
    // head: white skull, blue crest, dark eye mask with burning eyes under orange brows
    const skull = hull([{ t: -.42, y: 0, w: .12, a: .12, b: .1, e: 2.4 }, { t: -.24, y: .05, w: .24, a: .2, b: .16, e: 2.6 }, { t: .04, y: .1, w: .31, a: .27, b: .22, e: 2.6 },
      { t: .3, y: .1, w: .24, a: .22, b: .24, e: 2.2 }, { t: .46, y: .06, w: .08, a: .08, b: .1, e: 2 }]);
    k.on('head').add('paint', skin(skull, 7, 12), WHITE); k.add('gun', tube([[0, -.24, .1], [0, .0, .08]], .22, { ribs: 3, seg: 8 }), INK);
    k.add('paint', shell(scaleOut(skull, 1.1), [.14, .9], [-30 * D, 30 * D], { nu: 5, nv: 3, th: .07, b: .022 }), B);
    k.sides(() => {
      k.on('head').add('rubber', decal(skull, [[.1, .7], [.42, .74], [.62, 1.1], [.62, 1.6], [.4, 1.85], [.1, 1.7]], { lift: .012, sub: 2 }), INK);
      k.group([.185, .1, -.31], [0, -.62, 0], () => {
        k.add('gun', plate([[-.13, -.03], [-.06, .1], [.2, .14], [.24, .0], [.12, -.12], [-.06, -.12]], .12, .03), INK);
        k.glow(plate([[-.09, -.03], [-.02, .05], [.17, .09], [.17, .0], [.08, -.075], [-.04, -.075]], .06, .015, { back: false }), '#ff8a00', -2.8, [0, 0, -.05]);
        k.glow(plate(around(7, (c, s) => [.05 + .034 * c, .005 + .042 * s]), .02, .004, { back: false }), '#fff0b0', -5, [0, 0, -.085]);
      });
      k.add('paint', box(.36, .07, .22, .025, { top: [.9, .7], front: [.8, .8] }), O, [.215, .245, -.36], [.1, -.62, .3]);
      for (let i = 0; i < 3; i++) k.add('paint', plate([[0, 0], [.12, .03], [.46 - i * .05, .3 - i * .09], [.38 - i * .05, .32 - i * .08], [.02, .12]], .05, .016), i === 1 ? WHITE : B,
        [.16, .26 - i * .1, .2], [0, -1, .15 - i * .18]);
    });
    k.add('gold', skin(hull([{ t: -.62, y: -.24, w: .012, a: .02, b: .03, e: 2 }, { t: -.65, y: -.1, w: .06, a: .08, b: .06, e: 2 }, { t: -.54, y: 0, w: .11, a: .12, b: .07, e: 2.2 },
      { t: -.3, y: .03, w: .17, a: .15, b: .09, e: 2.4 }]), 7, 10), AMBER, [0, 0, -.06]);
    k.on('jaw').add('gold', skin(hull([{ t: -.22, y: -.05, w: .03, a: .02, b: .03, e: 2 }, { t: -.1, y: -.05, w: .09, a: .03, b: .06, e: 2.2 },
      { t: .1, y: -.05, w: .14, a: .04, b: .08, e: 2.4 }]), 3, 8), '#dc8a10');
    // wings: arm, leading-edge armour, jet nacelle, and two layers of blade feathers
    const quillShape = (len, w) => [[-w * .4, 0], [w * .4, 0], [w * .5, -len * .55], [w * .3, -len * .88], [-w * .12, -len], [-w * .5, -len * .8]],
      quill = (len, w) => plate(quillShape(len, w), .035, .014, { back: false });
    k.sides(() => {
      const feather = (len, w, c, at, rot) => k.add('smooth', quill(len, w), c, at, rot).add('satin', flat(quillShape(len, w)), N, add(at, [0, 0, .0176]), rot);
      k.bone('wing', 'body', [.42, .42, .1], [0, -.12, .32]).add('steel', ball(.17, 8, 5), STEEL); k.add('gun', tube([[0, 0, 0], [.4, .05, 0], [.8, .08, 0]], .09, { seg: 7, n: 3 }), GUN);
      k.add('steel', tube([[.05, -.12, .1], [.4, -.09, .12], [.74, -.03, .1]], .035, { seg: 5, n: 3 }), STEEL);
      k.add('paint', plate([[-.06, .1], [.08, .26], [.78, .27], [.88, .1], [.74, -.04], [.1, -.08]], .16, .04), B, [0, 0, -.06]);
      k.add('paint', plate([[.12, .2], [.62, .2], [.56, .06], [.2, .06]], .06, .02, { back: false }), WHITE, [0, 0, -.15]);
      k.bolts([[[.18, .13, -.18], [0, 0, -1]], [[.55, .13, -.18], [0, 0, -1]]], .034, INK, 'gun');
      for (let i = 0; i < 5; i++) {
        feather(.64 + i * .06, .23, i % 2 ? PALE : WHITE, [.06 + i * .17, 0, .06 + (i % 2) * .035], [0, 0, .1 + i * .02]);
        k.add('smooth', quill(.36, .18), N, [.1 + i * .16, 0, (i % 2) * .02], [0, 0, .12 + i * .02]);
      }
      k.bone('wrist', 'wing', [.84, .1, 0], [0, 0, -.1]).add('steel', ball(.13, 7, 4), STEEL);
      k.group([.1, -.02, .04], [HALF + .25, 0, 0], () => {
        k.add('paint', lathe([[.1, .34], [.12, .42], [.16, .42], [.23, .2], [.26, -.1], [.23, -.36], [.18, -.4]], 12), O); k.add('gun', lathe([[.03, -.3], [.14, -.37]], 10), INK);
        k.add('steel', lathe([[0, -.44], [.06, -.36], [.07, -.3]], 8), STEEL);
        for (let i = 0; i < 6; i++) k.add('steel', box(.1, .012, .06, 0), STEEL, [Math.cos(i / 6 * TAU) * .1, -.33, Math.sin(i / 6 * TAU) * .1], [.5, -i / 6 * TAU, 0]);
        k.glow(disc(.11, 9), '#ff8a1a', 3.2, [0, .4, 0]); k.flame([0, .44, 0], [0, 0, 0], .12, .9, '#ff7a1e', 3, true);
      });
      k.add('paint', plate([[-.02, .14], [.1, .24], [.62, .2], [.98, .02], [.7, -.02], [.1, -.06]], .12, .035), B, [0, 0, -.02]);
      k.add('paint', plate([[.3, .15], [.6, .14], [.8, .04], [.4, .04]], .05, .016, { back: false }), WHITE, [0, 0, -.09]);
      for (let i = 0; i < 7; i++) {
        const z = .06 + (i % 2) * .035, a = lerp(.12, 1.35, i / 6), x = lerp(.06, .78, i / 6);
        feather(lerp(.8, 1.16, Math.sin(i / 6 * 2.2)), .25, i % 2 ? PALE : WHITE, [x, .02, z], [0, 0, a]);
        k.group([x, .02, z], [0, 0, a], () => k.glow(box(.045, .56, .055, 0), O, i % 2 ? 1.4 : 2.2, [0, -.5, 0]));
        k.add('smooth', quill(.42, .19), N, [x * .9 + .04, .02, (i % 2) * .02], [0, 0, a]);
      }
      // legs with gold talons, reaching forward
      k.bone('leg', 'body', [.24, -.42, -.12], [.5, 0, 0]).add('paint', skin(hull([{ t: -.36, w: .08, a: .09, b: .08 }, { t: -.12, w: .16, a: .18, b: .16, e: 2.6 },
        { t: .1, w: .14, a: .15, b: .13 }], 'y'), 4, 8), WHITE);
      k.add('gun', tube([[0, -.3, 0], [0, -.42, .02], [0, -.52, 0]], .06, { seg: 6, n: 2 }), GUN);
      for (const a of [-.55, 0, .55, Math.PI]) k.add('gold', skin(talon, 3, 5, { cap: false }), AMBER, [0, -.52, 0], [0, a, 0]); k.add('gun', ball(.095, 8, 5), GUN, [0, -.52, 0]);
      k.on('tail'); for (const i of [1, 2]) feather(.95 - i * .06, .29, i === 1 ? B : WHITE, [i * .09, .02, i * .035], [0, 0, i * .27]);
    });
    k.on('tail').add('smooth', plate([[-.12, 0], [.12, 0], [.15, -.55], [0, -1], [-.15, -.55]], .04, .014), WHITE, [0, .02, 0]); k.add('gun', box(.36, .2, .2, .05), GUN);
    k.glow(box(.22, .035, .03, 0), O, 2.6, [0, -.02, -.1]);
    return k;
  },
  animate(b, s) {
    const f = s.t * 3.1, up = Math.sin(f), q = s.charge * .35 + .05, fl = s.tumble;
    both(b, 'wing', 0, -.1 - Math.cos(f) * .22 + q * .5, up * .3 + q * .5 + fl * Math.sin(s.t * 14) * .7);
    both(b, 'wrist', 0, -Math.cos(f - .6) * .16, Math.sin(f - .9) * .26 + q * .3 + fl * Math.sin(s.t * 12 + 1) * .5);
    b.body.position.y = -up * .1; turn(b.head, .06 + up * .05 - s.charge * .12, Math.sin(s.t * .8) * .2 * (1 - s.charge), Math.sin(s.t * .6) * .08 + fl * Math.sin(s.t * 9) * .4);
    turn(b.jaw, -.06 - s.charge * .5 - fl * .5);
    both(b, 'leg', .1 + up * .1 + s.charge * .45 + fl * Math.sin(s.t * 13) * .6); turn(b.tail, up * .12 - s.vy * .2 + fl * .4, 0, -s.vx * .25);
  },
};

// ---------- crab: flying crab-bot, red-orange shell, eyes on stalks, big snapping claws, thruster legs ----------
const CLAW_LOW = [[-.02, .12], [.26, .06], [.5, -.02], [.86, -.03], [1.04, .12], [1.02, -.08], [.8, -.28], [.42, -.33], [.08, -.2]],
  CLAW_TOP = [[-.12, 0], [.1, 0], [.44, .03], [.7, 0], [.84, -.13], [.88, .08], [.66, .3], [.26, .36], [-.04, .22]];
const clawHull = hull([{ t: .06, w: .1, a: .1, b: .1 }, { t: -.06, w: .19, a: .17, b: .17, e: 2.6 }, { t: -.22, w: .19, a: .19, b: .22, e: 2.6 }, { t: -.5, w: .11, a: .1, b: .2 },
  { t: -.7, w: .06, a: .06, b: .1 }]);
TYPES.crab = {
  size: 1.15, radius: 1.75, halo: 2.7, muzzle: ['body', [0, -.12, -1.0]], feet: ['body', [0, -.75, 0]],
  build() {
    const k = new Kit(15), R = '#f22a10', O = '#ff8412', C = '#e6d3a6', top = dome(1.12, .64, .82), low = dome(1.06, .54, .78, [0, .02, 0]);
    k.bone('body').add('gun', squash(ball(1, 12, 6), 1.0, .5, .73), INK, [0, .02, 0]);
    // carapace: a spine plate, then ribs of overlapping side plates with horns between them
    for (const a of [0, 180]) k.add('paint', shell(top, [6 * D, 85 * D], [(a - 23.5) * D, (a + 23.5) * D], { nu: 5, nv: 3, th: .12, b: .03 }), R);
    for (const [u, r] of [[30, .06], [46, .075], [62, .06]]) k.add('paint', decal(top, around(8, (c, s) => [u * D + r * c, r * s / Math.sin(u * D) * 1.5]), { lift: .014 }), O);
    k.sides(() => {
      for (const [a, b, c] of [[28, 58, O], [62.5, 92, R], [96.5, 124, O], [128.5, 152, R]]) k.on('body').add('paint',
        shell(top, [14 * D, 88 * D], [a * D, b * D], { nu: 4, nv: 3, th: .12, b: .03, cut: .24 }), c);
      for (const [a, h] of [[43, .2], [77, .28], [110, .22]]) {
        const p = top(76 * D, a * D); k.add('gold', lathe([[.11, -.04], [.09, .05], [0, h + .1]], 7), C, p, aim([p[0], .3, p[2] * 1.4]));
      }
      k.bolts([22, 40, 58].map(u => { const p = top(u * D, 77 * D); return [mul(p, .985), p]; }), .038, INK, 'gun');
      k.glow(shell(dome(1.05, .57, .77), [30 * D, 86 * D], [58.6 * D, 61.8 * D], { nu: 4, nv: 1, th: .01, b: .002, cut: 0 }), '#ffc21a', 2);
    });
    // belly plates, hover ring
    for (let i = 0; i < 6; i++) k.add('paint', shell(low, [93 * D, 136 * D], [(i * 60 - 27) * D, (i * 60 + 27) * D], { nu: 2, nv: 3, th: .1, b: .024 }), i % 2 ? '#c9b283' : C);
    k.add('steel', cuff(.34, .5, .16, .03, 14), GUN, [0, -.46, 0], DOWN); k.glow(disc(.34, 14), '#12b8ff', 2, [0, -.5, 0], DOWN); k.flame([0, -.52, 0], DOWN, .34, .7, '#37c8ff', 1.8, true);
    // face: cannon mouth between two mandibles
    k.add('steel', cuff(.13, .22, .24, .035, 14), STEEL, [0, -.12, -.84], FRONT); k.add('paint', lathe([[.25, -.05], [.25, .03], [.2, .05]], 14), O, [0, -.12, -.82], FRONT);
    k.glow(ball(.135, 12, 4, 0, HALF), '#ff6a0a', -2.4, [0, -.12, -.88], FRONT);
    k.sides(() => {
      for (let i = 0; i < 3; i++) k.on('body').add('rubber', box(.045, .16 - i * .02, .04, 0), INK, [.34 + i * .085, -.12, -.75 + i * .035], [0, -.35, 0]);
      k.bone('mandible', 'body', [.27, -.24, -.74]).add('paint', plate([[-.05, .05], [.09, .05], [.12, -.1], [.02, -.28], [-.12, -.34], [-.03, -.16]], .09, .025), R, [0, 0, 0],
        [.25, -.15, 0]);
      // stalk eyes with heavy lids
      const e = polar(.225, .225, .225, [0, .46, 0]);
      k.bone('eye', 'body', [.32, .42, -.48], [.16, 0, -.24]).add('gun', tube([[0, -.1, 0], [0, .12, 0], [0, .3, 0]], .07, { ribs: 4, seg: 6 }), GUN);
      k.add('paint', lathe([[.09, .22], [.18, .27], [.2, .36]], 10), O);
      k.add('pupil', ball(.225, 12, 7), '#e8e4d4', [0, .46, 0]); k.glow(decal(e, around(14, (c, s) => [.6, Math.atan2(s, c)]), { lift: .008 }), '#12c84a', -1.4);
      k.add('pupil', decal(e, around(10, (c, s) => [.33, Math.atan2(s, c)]), { lift: .02 }), '#08080c');
      k.glow(decal(e, around(7, (c, s) => [.36 + .1 * c, 2.2 + .3 * s]), { lift: .028 }), '#ffffff', 1.4);
      k.bone('lid', 'eye', [0, .46, 0], [0, 0, .3]).add('paint', shell((u, el) => [.262 * Math.sin(u), .262 * Math.cos(u) * Math.sin(el), -.262 * Math.cos(u) * Math.cos(el)], [-1.4, 1.4],
        [.35, 2.3], { nu: 6, nv: 3, th: .04, b: .015, cut: 0 }), R);
    });
    // arms held high, claws open towards the player
    k.sides(side => {
      const big = side > 0 ? 1.16 : 1; k.bone('arm', 'body', [.95, -.02, -.26], [0, .4, .05]).add('steel', ball(.17, 8, 5), STEEL); k.add('gun', box(.5, .17, .17, 0), GUN, [.3, 0, 0]);
      k.add('paint', box(.38, .26, .28, .05, { top: [.85, .8] }), R, [.3, .05, 0]); k.add('paint', box(.2, .06, .3, 0), O, [.3, .19, 0]);
      k.add('steel', tube([[.05, -.14, .06], [.3, -.18, .06], [.55, -.08, .06]], .04, { seg: 4, n: 3 }), STEEL);
      k.bone('elbow', 'arm', [.62, 0, 0], [0, .1, .95]).add('steel', cyl(.16, .16, .3, 10, .03), GUN, [0, 0, 0], FRONT); k.add('gun', box(.34, .15, .16, 0), GUN, [.22, 0, 0]);
      k.add('paint', box(.22, .2, .24, .04), O, [.2, 0, 0]); k.add('rubber', tube([[-.02, .1, .12], [.2, .2, .14], [.42, .1, .1]], .04, { ribs: 4, seg: 5 }), INK);
      const both2 = pts => pts.map(p => [p[0] * big, p[1] * big]), inner = (pts, x, y, a, b) => pts.map(p => [p[0] * big * a + x, p[1] * big * b + y]),
        tooth = lathe([[.05, 0], [0, .1]], 5, { flat: true });
      k.bone('claw', 'elbow', [.44, 0, 0]).add('paint', skin(clawHull, 4, 10, { to: .52 }), R, [0, 0, 0], [0, -HALF, 0], big); k.add('paint', plate(both2(CLAW_LOW), .22, .055), R);
      k.add('paint', plate(inner(CLAW_LOW, .16, -.02, .7, .6), .28, .03), O); for (let i = 0; i < 4; i++) k.add('smooth', tooth, WHITE, [(.42 + i * .13) * big, (-.03 - i * .012) * big, 0]);
      k.glow(box(.3 * big, .035, .24, 0), '#ffa81a', -2.4, [.3 * big, -.005, 0]);
      k.bone('pinch', 'claw', [.2, .1, 0]).add('steel', cyl(.13, .13, .34, 10, .03), GUN, [0, 0, 0], FRONT); k.bolts([[[0, 0, -.17], [0, 0, -1]], [[0, 0, .17], [0, 0, 1]]], .075, STEEL);
      k.add('paint', plate(both2(CLAW_TOP), .2, .055), R); k.add('paint', plate(inner(CLAW_TOP, .1, .06, .68, .56), .26, .03), O);
      for (let i = 0; i < 4; i++) k.add('smooth', tooth, WHITE, [(.2 + i * .13) * big, (.02 + i * .004) * big, 0], DOWN);
      // thruster legs
      for (let i = 0; i < 3; i++) {
        k.bone('leg' + i, 'body', [.72 - i * .06, -.2, .02 + i * .3], [0, .15 - i * .55, 0]).add('gun', tube([[0, 0, 0], [.34, .16, 0], [.54, .1, 0]], .07, { seg: 5, n: 3 }), GUN);
        k.add('paint', box(.36, .16, .2, .04, { top: [.8, .7] }), i % 2 ? R : O, [.3, .2, 0], [0, 0, .28]);
        k.bone('shin' + i, 'leg' + i, [.54, .1, 0]).add('paint', lathe([[.05, .02], [.11, -.06], [.13, -.24], [.075, -.42]], 7), i % 2 ? O : R, [.05, 0, 0], [0, 0, .2]);
        k.add('gun', lathe([[.06, -.4], [.09, -.5], [0, -.49]], 7), GUN, [.05, 0, 0], [0, 0, .2]); k.flame([.15, -.49, 0], [0, 0, Math.PI + .2], .07, .36, '#37c8ff', 3.4, true);
      }
      k.on('body').add('steel', lathe([[.07, 0], [.07, .3], [.1, .33], [.1, .4], [.06, .4]], 9), GUN, [.3, .42, .52], [.7, 0, -.2]);
      k.glow(disc(.07, 8), '#ff7a1a', 2.6, [.36, .69, .75], [.7, 0, -.2]);
    });
    return k;
  },
  animate(b, s) {
    const t = s.t, q = s.charge, f = s.tumble, snap = o => .16 + Math.max(0, Math.sin(t * 2.6 + o)) ** 4 * .5 + q * .5 + f * Math.abs(Math.sin(t * 10 + o)) * .6;
    turn(b.pinchR, 0, 0, snap(0)); turn(b.pinchL, 0, 0, -snap(2)); both(b, 'mandible', 0, 0, Math.sin(t * 5) * .08 + q * .3);
    both(b, 'arm', 0, Math.sin(t * 1.3) * .06 + q * .45, Math.sin(t * 1.7) * .08 + q * .1 + f * Math.sin(t * 12) * .7);
    both(b, 'elbow', 0, Math.sin(t * 1.3 + 1) * .08 + q * .3, Math.sin(t * 1.7 + 1) * .1 - q * .35 + f * Math.sin(t * 11) * .5);
    for (let i = 0; i < 3; i++) {
      both(b, 'leg' + i, f * Math.sin(t * 13 + i) * .4, 0, Math.sin(t * 3 + i * 1.7) * .09 + f * Math.sin(t * 14 + i * 2) * .5);
      both(b, 'shin' + i, 0, 0, Math.sin(t * 3 + i * 1.7 + 1) * .1);
    }
    turn(b.eyeR, Math.sin(t * 1.1) * .1, Math.sin(t * .7) * .25, Math.sin(t * 1.9) * .06 + f * Math.sin(t * 9) * .5);
    turn(b.eyeL, Math.sin(t * 1.2 + 1) * .1, Math.sin(t * .7) * .25, Math.sin(t * 1.7 + 2) * .06 + f * Math.sin(t * 8) * .5);
    both(b, 'lid', -.12 - q * .3 + f * .5 - Math.max(0, 1 - Math.abs((t * .31 % 1) - .5) * 40) * .9);
  },
};

// ---------- a small alien: big head, glossy eyes, tiny suit. Used as the mech pilot and for ejections ----------
const heads = {};
function alienHead(skinColor, dark) {
  if (heads[skinColor]) return heads[skinColor];
  const s = new Sculpt({ res: .062, blend: .1, color: skinColor }), dk = new THREE.Color(dark), blush = new THREE.Color('#ff8fb0'); s.bone('head', null);
  s.ball('head', [0, .06, 0], [.4, .33, .34]); s.ball('head', [0, -.12, -.05], [.26, .18, .24]); s.ball('head', [0, -.115, -.275], [.055, .035, .05], { k: .05 });
  s.mirror(x => {
    s.ball('head', [.24 * x, -.09, -.18], [.1, .09, .1]); s.limb('head', [.33 * x, .04, .02], [.54 * x, .15, .06], .08, .035); s.ball('head', [.17 * x, .3, .02], [.1, .06, .1]);
  });
  s.paint((p, n, c) => {
    c.lerp(dk, .6 * smooth(.2, .36, p.y) * (.6 + .4 * Math.sin(p.x * 22) * Math.sin(p.z * 22))); c.lerp(blush, .55 * smooth(.09, .03, Math.hypot(Math.abs(p.x) - .27, p.y + .1)) * (p.z < 0));
  });
  return heads[skinColor] = fromSculpt(s);
}
// Adds head, arms and body to a kit. Bones: aBody, aHead, aTipR/L, aArmR/L, aHandR/L and, with legs, aLegR/L.
function buildAlien(k, parent, at, S, skinColor, dark, suit, trim, legs) {
  const q = v => mul(v, S), O3 = [0, 0, 0], e = polar(.145, .175, .075), eye = squash(ball(1, 14, 5, 0, HALF), .145, .075, .175);
  k.bone('aBody', parent, at).add('cloth', skin(hull([{ t: -.34, w: .13, a: .12, b: .12 }, { t: -.2, w: .2, a: .18, b: .17, e: 2.3 }, { t: -.02, w: .17, a: .15, b: .15, e: 2.2 },
    { t: .08, w: .1, a: .1, b: .1 }], 'y'), 6, 12), suit, O3, null, S);
  k.add('paint', ringOf(.13, .04, 14, 5), trim, q([0, .06, 0]), null, S); k.add('rubber', lathe([[.215, -.035], [.228, 0], [.21, .035]], 14), INK, q([0, -.2, 0]), null, [S, S, S * .9]);
  k.glow(cyl(.055, .055, .03, 8, .008), CYAN, 2.4, q([0, -.05, -.155]), FRONT, S);
  k.bone('aHead', 'aBody', q([0, .34, 0])).add('flesh', alienHead(skinColor, dark), '#ffffff', O3, null, S);
  k.add('rubber', tube([[-.1, -.135, -.285], [0, -.185, -.3], [.1, -.135, -.285]], .014, { seg: 4, n: 6 }), '#3a1230', O3, null, S);
  k.sides(() => {
    k.on('aHead').group(q([.165, .04, -.285]), [.05, -.42, -.22], () => {
      k.add('pupil', eye, '#08080f', O3, FRONT, S); k.glow(decal(e, around(8, (c, s) => [.62 + .24 * c, 2.1 + .44 * s]), { lift: .008 }), '#ffffff', 1.5, O3, null, S);
      k.glow(decal(e, around(6, (c, s) => [.7 + .11 * c, -.9 + .22 * s]), { lift: .008 }), '#6fc4ff', 1, O3, null, S);
    });
    k.bone('aTip', 'aHead', q([.14, .33, 0]), [.1, 0, -.35]).add('flesh', tube([[0, 0, 0], [0, .12, .01], [.03, .24, 0]], .024, { seg: 5, n: 4 }), skinColor, O3, null, S);
    k.glow(ball(.06, 8, 5), AMBER, 3, q([.035, .28, 0]), null, S);
    k.bone('aArm', 'aBody', q([.17, -.02, 0]), [0, 0, -.5]).add('cloth', tube([[-.02, 0, 0], [.12, -.02, 0], [.22, -.01, 0]], .06, { seg: 7, n: 3 }), suit, O3, null, S);
    k.bone('aHand', 'aArm', q([.22, -.01, 0])).add('cloth', tube([[-.02, 0, 0], [.1, 0, 0], [.17, 0, 0]], .054, { seg: 7, n: 2 }), suit, O3, null, S);
    k.add('paint', ringOf(.05, .024, 9, 4), trim, q([.16, 0, 0]), [0, 0, HALF], S); k.add('flesh', ball(.066, 8, 5), skinColor, q([.225, 0, 0]), null, S);
    for (const a of [-.6, 0, .6]) k.add('flesh', ball(.032, 5, 4), skinColor, q([.225 + .065 * Math.cos(a), .065 * Math.sin(a), 0]), null, S);
    if (legs) {
      k.bone('aLeg', 'aBody', q([.09, -.3, 0])).add('cloth', tube([[0, .04, 0], [.01, -.1, 0], [.01, -.2, 0]], .07, { seg: 7, n: 2 }), suit, O3, null, S);
      k.add('paint', box(.16, .11, .26, .035, { top: [.8, .8] }), trim, q([.01, -.24, -.03]), null, S);
    }
  });
}

// ---------- mech: 4.5 m walker with rocket boots, arm cannons, missile shoulders and a pilot under glass ----------
TYPES.mech = {
  size: 1, radius: 2.1, halo: 3.4, muzzle: ['foreR', [0, -.06, -1.95]], feet: ['root', [0, -2.25, .1]],
  build() {
    const k = new Kit(16), T = '#0aa7a4', TD = '#076a78', O = '#ff6d0a', W = '#d9d4c2';
    k.bone('hips', 'root', [0, -.35, .05]).bone('torso', 'hips', [0, .3, 0]);
    // pelvis
    k.on('hips').add('gun', box(.86, .42, .66, .08, { top: [1.1, 1] }), GUN); k.add('paint', box(.5, .5, .22, .05, { top: [1.2, 1], front: [.84, .84] }), W, [0, -.05, -.38]);
    k.add('paint', plate(sym([[.13, .13], [.18, .02], [0, -.22]]), .07, .022), O, [0, -.03, -.51]); k.add('steel', lathe([[.42, .15], [.5, .2], [.5, .3], [.42, .34]], 20), STEEL);
    k.sides(() => {
      k.on('hips').add('paint', box(.14, .5, .6, .045, { top: [1, .8] }), T, [.7, -.02, 0], [0, 0, .26]); k.add('steel', cyl(.2, .2, .34, 14, .03), GUN, [.5, -.12, 0], [0, 0, HALF]);
      k.add('paint', box(.36, .4, .12, .035, { front: [.9, .9] }), T, [.35, -.06, -.42], [.14, -.32, .12]);
    });
    // torso: dark core, chest armour, reactor, vents
    k.on('torso').add('gun', box(1.5, 1.05, 1.0, .14, { top: [1.12, 1.05] }), INK, [0, .66, .06]);
    k.add('gun', lathe([[.4, -.05], [.45, 0], [.4, .05], [.45, .1], [.4, .15], [.45, .2]], 16), GUN);
    k.add('paint', box(.66, .4, .28, .06, { top: [1.3, 1.1], front: [.86, .84] }), W, [0, .3, -.52], [.16, 0, 0]);
    for (let i = 0; i < 3; i++) k.add('rubber', box(.36, .03, .05, 0), INK, [0, .24 + i * .065, -.675 - i * .01], [.16, 0, 0]);
    k.add('paint', plate(sym([[.2, .34], [.3, .1], [.2, -.2], [.1, -.26]]), .24, .05), TD, [0, .8, -.62]); k.add('steel', cuff(.14, .22, .14, .03, 18), STEEL, [0, .8, -.75], FRONT);
    k.glow(ball(.145, 14, 4, 0, HALF), '#18d4ff', -2.8, [0, .8, -.74], FRONT, [1, .6, 1]);
    k.sides(() => {
      k.on('torso').add('paint', plate([[.06, .32], [.6, .36], [.78, .1], [.66, -.32], [.26, -.36], [.12, -.1]], .26, .06), T, [.2, .76, -.62], [.1, -.3, 0]);
      k.add('paint', plate([[.2, .22], [.54, .24], [.62, .1], [.24, .06]], .12, .025, { back: false }), O, [.2, .76, -.74], [.1, -.3, 0]);
      k.add('gun', box(.36, .22, .1, .03), INK, [.57, .52, -.71], [.1, -.3, 0]);
      for (let i = 0; i < 4; i++) k.glow(box(.28, .024, .04, 0), '#ff7a10', 1.8, [.57, .45 + i * .046, -.76], [.1, -.3, 0]);
      k.add('paint', box(.2, .84, .76, .06, { top: [1, .85] }), TD, [.88, .64, .1], [0, 0, -.06]); k.add('paint', box(.1, .46, .5, .03), T, [.99, .66, .08], [0, 0, -.06]);
      k.bolts([[.82, -.1], [.82, .26], [.48, -.1], [.48, .26]].map(([y, z]) => [[1.035 + (y - .66) * .06, y, z], [1, .06, 0]]), .04);
      k.add('rubber', tube([[.3, .05, -.3], [.48, .12, -.52], [.44, .34, -.58]], .06, { ribs: 7, seg: 7 }), INK);
      k.add('steel', tube([[.62, .14, .2], [.7, -.02, .2], [.5, -.12, .18]], .05, { seg: 6, n: 5 }), STEEL);
      k.add('paint', box(.54, .2, .8, .06, { top: [.85, .85] }), T, [.66, 1.25, .1], [0, 0, -.12]); k.add('paint', box(.2, .06, .5, .02), W, [.66, 1.37, .1], [0, 0, -.12]);
    });
    // cockpit: seat, dashboard, pilot, ring and dome
    k.on('torso').add('gun', lathe([[.6, -.08], [.66, .04], [.6, .06], [.52, -.02], [0, -.02]], 24), INK, [0, 1.2, -.16]); k.add('paint', cuff(.6, .76, .2, .04, 28), W, [0, 1.24, -.16]);
    k.add('steel', cuff(.56, .64, .1, .02, 28), GUN, [0, 1.33, -.16]); k.bolts(around(10, (c, s) => [[c * .69, 1.34, -.16 + s * .69]], .5), .036, INK, 'gun');
    k.add('rubber', box(.46, .56, .14, .06, { top: [.8, 1] }), '#8a1f2a', [0, 1.46, .24], [-.16, 0, 0]); k.add('gun', box(.7, .16, .2, .04), GUN, [0, 1.24, -.56], [.5, 0, 0]);
    for (let i = -2; i <= 2; i++) k.glow(box(.08, .03, .05, 0), i % 2 ? AMBER : CYAN, 1.6, [i * .12, 1.33, -.58], [.5, 0, 0]);
    buildAlien(k, 'torso', [0, 1.3, -.1], .9, '#6fe22a', '#1f8f35', '#d9d4e4', O, false);
    k.on('torso').glass(ball(.63, 26, 9, 0, HALF * 1.02), '#8fe4ff', [0, 1.33, -.16], null, [1, 1.3, 1]);
    for (const a of [-.72, .72, 2.3, -2.3]) k.add('steel', tube(Array.from({ length: 5 }, (_, i) => {
      const e = i / 4 * 1.38 + .02; return [Math.sin(a) * .645 * Math.cos(e), Math.sin(e) * .835, -Math.cos(a) * .645 * Math.cos(e)];
    }), .026, { seg: 5, n: 7 }), W, [0, 1.33, -.16]);
    k.add('paint', lathe([[.18, 0], [.15, .05], [.05, .08], [0, .08]], 14), O, [0, 2.13, -.16]);
    // backpack: spine, twin thrusters, fuel tanks, whip aerial
    k.add('paint', box(1.04, .9, .42, .08, { top: [.9, 1] }), TD, [0, .76, .78]); k.add('paint', box(.4, .74, .14, .04), W, [0, .8, 1.0]);
    k.add('gun', box(.26, .44, .08, .02), INK, [0, .8, 1.06]); for (let i = 0; i < 5; i++) k.add('steel', box(.22, .025, .05, 0), STEEL, [0, .64 + i * .08, 1.1], [.5, 0, 0]);
    k.sides(side => {
      k.on('torso').group([.37, .5, .98], [Math.PI - .5, 0, 0], () => {
        k.add('steel', lathe([[.16, -.2], [.2, -.1], [.18, .06], [.27, .32], [.23, .33], [.14, .1]], 16), GUN); k.add('paint', lathe([[.21, -.16], [.25, -.12], [.24, 0], [.2, .03]], 16), O);
        k.glow(disc(.16, 12), '#ff8a1a', 3, [0, .12, 0]); k.flame([0, .3, 0], [0, 0, 0], .2, 1.0, '#ff8a2a', 2.2);
      });
      k.add('paint', lathe([[0, -.02], [.13, .02], [.14, .5], [.1, .6], [0, .64]], 12), O, [.37, .75, 1.02]);
      k.add('steel', lathe([[.14, .18], [.16, .2], [.16, .28], [.14, .3]], 12), STEEL, [.37, .75, 1.02]);
      if (side > 0) {
        k.add('steel', tube([[.62, 1.2, .8], [.68, 1.8, .9], [.8, 2.3, 1.05]], u => .024 - u * .014, { seg: 5, n: 4 }), STEEL); k.glow(ball(.045, 7, 4), '#ff3020', 5, [.8, 2.32, 1.05]);
      }
    });
    // arms
    k.sides(side => {
      k.bone('shoulder', 'torso', [1.24, .92, 0]).add('steel', ball(.27, 14, 8), GUN); k.add('steel', cyl(.18, .18, .4, 12, .03), STEEL, [-.2, 0, 0], [0, 0, HALF]);
      // layered pauldron with a missile rack
      k.group([.22, .02, 0], [0, 0, -.12], () => {
        k.add('paint', box(.78, .5, .9, .11, { top: [.78, .8], lean: [-.03, 0] }), T, [0, .24, 0]); k.add('paint', box(.86, .18, 1.0, .055), W);
        k.add('paint', box(.3, .1, .8, .03), O, [-.03, .5, 0]); k.add('gun', box(.58, .34, .14, .035), INK, [0, .26, -.4]);
        for (let i = 0; i < 6; i++) k.add('paint', lathe([[.062, -.02], [.064, .02], [.04, .085], [0, .115]], 9), O, [(i % 3 - 1) * .17, .19 + (i / 3 | 0) * .15, -.46], FRONT);
        for (let i = 0; i < 5; i++) k.add('smooth', box(.055, .13, .02, 0, { lean: [.06, 0] }), INK, [-.3 + i * .14, 0, -.5]);
        k.bolts([-.3, .3].map(z => [[.325, .28, z], [1, .25, 0]]), .05); k.glow(box(.03, .05, .6, 0), CYAN, 1.8, [.43, .0, 0]);
        k.add('gun', box(.05, .2, .34, .02), INK, [.385, .24, 0], [0, 0, .17]);
      });
      k.bone('upper', 'shoulder', [.2, -.12, 0], [.18, 0, 0]).add('gun', cyl(.18, .16, .56, 12, .03), GUN, [0, -.28, 0]);
      k.add('paint', box(.4, .38, .46, .06, { top: [1, 1.1] }), TD, [.03, -.26, 0]);
      k.add('steel', tube([[-.12, -.05, .24], [-.12, -.3, .3], [-.12, -.55, .24]], .04, { seg: 5, n: 4 }), STEEL);
      k.bone('fore', 'upper', [0, -.6, 0], [-.18, 0, 0]).add('steel', cyl(.24, .24, .46, 16, .04), GUN, [0, 0, 0], [0, 0, HALF]); k.bolts([[[.23, 0, 0], [1, 0, 0]]], .11, O, 'paint');
      k.add('gun', box(.44, .44, 1.0, .08), INK, [0, -.04, -.44]); k.add('paint', box(.6, .36, .94, .085, { top: [.8, .92], front: [.9, .9] }), T, [0, .12, -.42]);
      k.add('paint', box(.62, .16, .72, .045), W, [0, -.18, -.46]); k.add('paint', box(.22, .08, .72, .025), O, [0, .31, -.44]);
      k.add('rubber', tube([[.26, -.1, .16], [.38, -.2, -.1], [.29, -.16, -.4]], .05, { ribs: 6, seg: 6 }), INK);
      for (let i = 0; i < 3; i++) k.add('rubber', box(.03, .14, .05, 0), INK, [.268 - i * .003, .12, -.25 - i * .09], [0, 0, .12]);
      if (side > 0) { // heavy plasma cannon
        k.add('steel', lathe([[.2, 0], [.28, .06], [.28, .2], [.22, .26], [.22, .5], [.29, .56], [.29, .74], [.24, .8], [.16, .8], [.14, .6]], 20), STEEL, [0, -.06, -.9], FRONT);
        k.add('paint', lathe([[.22, -.08], [.31, -.06], [.31, .06], [.22, .08]], 20), O, [0, -.06, -1.3], FRONT);
        for (const z of [-1.19, -1.41]) k.glow(ringOf(.235, .026, 18, 4), '#ff7a10', -2.2, [0, -.06, z], FRONT); k.glow(ball(.15, 12, 4, 0, HALF), '#ff6a0a', -2.8, [0, -.06, -1.52], FRONT);
        for (let i = 0; i < 4; i++) k.group([0, -.06, -1.55], [0, 0, (i + .5) * HALF], () => k.add('gun', box(.11, .06, .36, .015, { front: [.6, 1] }), GUN, [0, .295, 0]));
      } else { // gatling
        k.add('steel', cuff(.12, .28, .22, .04, 18), GUN, [0, -.06, -.98], FRONT); k.bone('gat', 'fore', [0, -.06, -1.0]).add('gun', cyl(.07, .07, .9, 8, .01), INK, [0, 0, -.4], FRONT);
        for (const [c, s] of around(6, (c, s) => [c * .145, s * .145])) {
          k.add('steel', lathe([[.034, .1], [.034, .62], [.052, .66], [.052, .8], [.03, .8]], 7), STEEL, [c, s, -.06], FRONT); k.glow(disc(.032, 6), '#ff7a10', -2.4, [c, s, -.855], FRONT);
        } for (const z of [-.3, -.62]) k.add('paint', cyl(.215, .215, .08, 14, .02), z < -.5 ? O : GUN, [0, 0, z], FRONT);
      }
    });
    // legs: thigh forward, shin back, big rocket boots
    k.sides(() => {
      k.bone('thigh', 'hips', [.54, -.14, 0], [.42, 0, .07]).add('gun', box(.3, .7, .34, .06), INK, [0, -.32, 0]);
      k.add('paint', box(.52, .58, .56, .09, { top: [.86, 1.05] }), T, [.02, -.3, -.02]); k.add('paint', box(.36, .32, .1, .03), W, [.02, -.28, -.31]);
      k.add('steel', tube([[-.16, -.05, .3], [-.16, -.35, .36], [-.16, -.62, .24]], .05, { seg: 5, n: 4 }), STEEL);
      k.bone('shin', 'thigh', [0, -.68, 0], [-.85, 0, 0]).add('steel', cyl(.22, .22, .5, 14, .035), GUN, [0, 0, 0], [0, 0, HALF]);
      k.add('paint', plate(sym([[.15, .24], [.24, .06], [.2, -.18], [.1, -.28]]), .18, .05), O, [0, .02, -.26], [-.2, 0, 0]); k.add('gun', box(.28, .7, .3, .05), INK, [0, -.36, .02]);
      k.add('paint', box(.4, .36, .36, .06), TD, [0, -.36, .0]); k.add('steel', tube([[0, -.06, .26], [0, -.4, .32], [0, -.66, .2]], .06, { seg: 6, n: 4 }), STEEL);
      k.bone('boot', 'shin', [0, -.68, 0], [.43, 0, -.07]).add('steel', cyl(.18, .18, .46, 12, .03), GUN, [0, .02, 0], [0, 0, HALF]);
      k.add('paint', box(.7, .66, .72, .11, { top: [.76, .78], lean: [0, .04] }), T, [0, .02, .02]);
      k.add('paint', box(.44, .52, .12, .035, { top: [.8, 1] }), W, [0, .06, -.36], [-.13, 0, 0]);
      k.add('paint', box(.78, .24, 1.14, .08, { top: [.86, .84], front: [.86, .8] }), TD, [0, -.3, -.12]);
      k.add('paint', box(.64, .19, .36, .055, { top: [.9, .8], front: [.85, .7] }), O, [0, -.25, -.64]);
      k.add('gun', box(.66, .08, .96, .03), INK, [0, -.44, -.1]); k.add('steel', lathe([[.14, .06], [.27, -.1], [.23, -.11], [.12, 0]], 14), GUN, [0, -.47, .06]);
      k.glow(disc(.19, 12), '#38c8ff', 3, [0, -.52, .06], DOWN); k.flame([0, -.55, .06], DOWN, .23, 1.0, '#3ab8ff', 2.4);
      k.glow(box(.03, .32, .07, 0), CYAN, 1.8, [.312, .04, -.14], [0, 0, .127]);
      for (let i = 0; i < 4; i++) k.add('rubber', box(.03, .035, .28, 0), INK, [.324 - i * .009, -.08 + i * .07, .16], [0, 0, .127]); k.add('gun', box(.24, .34, .18, .04), GUN, [0, .06, .43]);
      k.bolts([-.4, .1].map(z => [[.366, -.3, z], [1, .12, 0]]), .045);
    });
    return k;
  },
  animate(b, s) {
    const t = s.t, h = Math.sin(t * 1.5), q = s.charge, f = s.tumble; b.gatL.rotation.z += s.dt * (2 + q * 26);
    turn(b.hips, -s.vy * .06, 0, h * .02); turn(b.torso, h * .02 - q * .06 + f * Math.sin(t * 8) * .12, Math.sin(t * .7) * .09 * (1 - q), Math.sin(t * .9) * .025);
    b.torso.position.y = .3 + Math.sin(t * 1.5 + .6) * .02;
    both(b, 'shoulder', h * .04 + q * .12, 0, .05 + h * .03 + f * .4); turn(b.upperR, -.1 + q * .3 + f * Math.sin(t * 11) * .9, 0, .06 + f * .5);
    turn(b.upperL, -.1 + q * .16 + f * Math.cos(t * 10) * .9, 0, -.06 - f * .5); turn(b.foreR, Math.sin(t * 1.5 + 1) * .05 - q * .1 + f * Math.sin(t * 12) * .5, .08 + q * .06);
    turn(b.foreL, Math.sin(t * 1.5 + 2) * .05 + f * Math.cos(t * 13) * .5, -.08);
    b.foreR.position.z = Math.max(0, q - .8) * .5;
    turn(b.thighR, h * .06 - s.vy * .12 + f * Math.sin(t * 9) * .7, 0, -s.vx * .1); turn(b.thighL, -h * .05 + .1 - s.vy * .12 - f * Math.sin(t * 9) * .7, 0, -s.vx * .1);
    turn(b.shinR, -h * .07 - f * .3); turn(b.shinL, h * .06 - .14 - f * .3); turn(b.bootR, h * .05); turn(b.bootL, -h * .05 + .06);
    // the pilot leans in to aim and panics when the mech trips
    turn(b.aHead, -.06 + Math.sin(t * 2.1) * .04 - q * .12, Math.sin(t * .8) * .35 * (1 - q) + f * Math.sin(t * 16) * .5, Math.sin(t * 1.3) * .1);
    turn(b.aBody, -q * .15, 0, Math.sin(t * 1.3) * .05);
    both(b, 'aTip', Math.sin(t * 5) * .1, 0, Math.sin(t * 4 + 1) * .12); both(b, 'aArm', 0, .7 - f * .6, .1 + Math.sin(t * 3) * .06 + f * (1.3 + Math.sin(t * 18) * .4));
    both(b, 'aHand', 0, .7 - f * .5, .1 + f * .3);
  },
};

// ---------- ejected alien under a parachute ----------
const CHUTES = [{ skin: '#6fe22a', dark: '#1f8f35', suit: '#d9d4e4', trim: '#ff6d0a', a: '#ff4a1a', b: '#f0dcb4' },
  { skin: '#a95aff', dark: '#5420c0', suit: '#cfd8ea', trim: '#0fc4b2', a: '#0fb2c8', b: '#efe2c2' }];
function buildChute(c) {
  const k = new Kit(17), f = dome(1.25, .8, 1.25, [0, 1.55, 0]), N = 10, h = TAU / N / 2; k.bone('man'); buildAlien(k, 'man', [0, 0, 0], 1, c.skin, c.dark, c.suit, c.trim, true);
  k.on('aBody').add('satin', box(.32, .32, .16, .04), c.trim, [0, -.08, .2]);
  k.bone('chute', 'root', [0, .15, .05]);
  for (let i = 0; i < N; i++) {
    const a = i / N * TAU, p = f(84 * D, a + h); // each gore bulges between its seams
    k.add('cloth', shell((u, v) => {
      const q = f(u, v), e = Math.cos((v - a) / h * HALF); return [q[0] * (1 + e * .05 * u), q[1] + e * .07 * smooth(.2, 1.5, u) - (1 - e) * .03, q[2] * (1 + e * .05 * u)];
    }, [2 * D, 84 * D], [a - h, a + h], { nu: 5, nv: 4, th: .02, b: .003, cut: 0, c: [0, 1.55, 0], inside: true }), i % 2 ? c.a : c.b);
    k.add('cloth', tube([p, [Math.sign(p[0] || 1) * .47, .2, -.04]], .01, { seg: 3, n: 1 }), '#d8d4c8');
  }
  k.add('paint', ball(.09, 10, 5), c.a, [0, 2.36, 0]); return k;
}

// ---------- public ----------
// The glow in front of a weapon that is about to fire. fx.y is how close the shot is, 0..1.
export function warning(fx, size) { const o = new THREE.Mesh(QUAD, materials().halo); o.userData.fx = fx; o.userData.size = size; o.frustumCulled = false; o.visible = false; o.renderOrder = 3; return o; }
// Parts for robots that come as files (models.js), drawn with what is here already: glass over a pilot, and the flame of a thruster, which burns along -Z of its group.
export function glass(mesh, fx, color) {
  const g = mesh.geometry, n = g.attributes.position.count, c = new THREE.Color(color); if (!g.attributes.tint) { g.setAttribute('tint', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => [c.r, c.g, c.b, 1][i & 3]), 4)); g.setAttribute('mat', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => i & 3 ? 0 : 1), 4)); }
  mesh.material = materials().air; mesh.userData.fx = fx; mesh.renderOrder = 2; mesh.castShadow = mesh.receiveShadow = false;
}
const flames = {};
export function thruster(fx, r, length, color) {
  const k = new Kit(), g = flames[[r, length, color]] ??= k.flame([0, 0, 0], FRONT, r, length, color, 3).geometry(k.air), group = new THREE.Group(), bone = new THREE.Bone(), o = new THREE.SkinnedMesh(g, materials().air);
  o.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]), IDENTITY); o.frustumCulled = false; o.userData.fx = fx; o.renderOrder = 2; group.add(bone, o); return group;
}
export const noise = () => noiseMap();
const protos = {};
export const ENEMY_TYPES = Object.keys(TYPES);

export function createEnemy(type) {
  const T = TYPES[type]; if (!T) throw new Error('unknown enemy ' + type);
  const proto = protos[type] ??= T.build().build(), anchor = ([bone, at], b) => { const o = new THREE.Object3D(); o.position.set(...at); b[bone].add(o); return o; };
  let muzzle; const e = instance(proto, b => muzzle = anchor(T.muzzle, b), T.halo, T.size), { b, fx, halo } = e, feet = anchor(T.feet, b), phase = Math.random() * 20;
  const s = { t: phase, dt: 0, charge: 0, tumble: 0, vx: 0, vy: 0 }; let jolt = 0, was = 0;
  function update(dt, q = {}) {
    s.t = (q.time ?? 0) + phase; s.dt = dt; s.charge = clamp(q.charge ?? 0); s.vx = damp(s.vx, clamp(q.vx ?? 0, -1, 1), 6, dt); s.vy = damp(s.vy, clamp(q.vy ?? 0, -1, 1), 6, dt);
    s.tumble = damp(s.tumble, q.tumble ? 1 : 0, 8, dt);
    const hurt = clamp(q.hurt ?? 0), hp = clamp(q.hp ?? 1); if (hurt > was + .3) jolt = 1; was = hurt; jolt = damp(jolt, 0, 7, dt);
    // hover, bank into turns, shiver while charging, rock when hit, reel and flail when tripped (the game drops and rolls the group itself)
    const r = b.root, t = s.t, shiver = s.charge ** 2 * .02, f = s.tumble;
    r.position.set(Math.sin(t * 71) * shiver, Math.sin(t * 1.9) * .06 + Math.sin(t * 83) * shiver, jolt * .3);
    r.rotation.set(s.vy * .18 + jolt * Math.sin(t * 31) * .22 + f * Math.sin(t * 6.1) * .45, f * Math.sin(t * 4.7) * .5,
      -s.vx * .32 + Math.sin(t * 1.3) * .03 + jolt * Math.sin(t * 27) * .16 + f * Math.sin(t * 7.3) * .55);
    T.animate(b, s); fx.set(hurt, s.charge, 1 - hp, (.85 + Math.min(1, Math.hypot(s.vx, s.vy)) * .35) * (1 - s.tumble * .7)); halo.visible = s.charge > .01;
  }
  update(0); return { group: e.group, type, radius: T.radius, anchors: { muzzle, feet }, update };
}

let nextAlien = 0;
// The parachute pops open at the first update, after reset(), and when `time` starts again from 0. s: { time, vx }
export function createAlien(color) {
  const i = color === 'green' ? 0 : color === 'purple' ? 1 : nextAlien++ % 2, proto = protos['alien' + i] ??= buildChute(CHUTES[i]).build(), { group, b } = instance(proto),
    phase = Math.random() * 9;
  let age = 0, last = 0;
  function update(dt, q = {}) {
    const now = q.time ?? 0; if (now < last - .5) age = 0; last = now; age += dt;   // a clock that starts over means a new ejection
    const t = now + phase, o = ease.outElastic(clamp(age / .9)), sway = Math.sin(t * 1.7) * .2 - clamp(q.vx ?? 0, -1, 1) * .2, kick = 1 - smooth(.4, 1.6, age);
    b.chute.scale.set(lerp(.12, 1, o), lerp(.5, 1, o), lerp(.12, 1, o)); b.root.rotation.set(Math.sin(t * 1.3) * .08, Math.sin(t * .4) * .3, sway);
    turn(b.man, Math.sin(t * 1.3 + .5) * .1, 0, -sway * .4);
    turn(b.aHead, .05, Math.sin(t * .9) * .35, Math.sin(t * 1.6) * .12); both(b, 'aTip', Math.sin(t * 6) * .12, 0, Math.sin(t * 5) * .16);
    both(b, 'aArm', 0, 0, 1.3 + kick * Math.sin(t * 22) * .4); both(b, 'aHand', 0, 0, .15);
    if (age > 1.6) { const w = smooth(1.6, 2.1, age); b.aHandR.rotation.z += Math.sin(t * 9) * .5 * w; b.aArmR.rotation.z -= .35 * w; }
    turn(b.aLegR, Math.sin(t * 4.4) * .5 + kick * Math.sin(t * 20) * .5); turn(b.aLegL, -Math.sin(t * 4.4) * .5 - kick * Math.sin(t * 20) * .5);
  }
  update(0); return { group, radius: .8, anchors: {}, update, reset() { age = 0; } };
}
