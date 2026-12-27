// The construction kit for giant bosses: small bevelled parts glued to bones, merged per material.
//
// A boss is about ten draw calls. Two small uniform tables change the look while playing: `lamp` (brightness of each
// group of lights) and `burn` (0 clean .. 1 charred, per hit part).
//
//   section 1  shapes: box, plate, lathe, pipe ...
//   section 2  Kit: places shapes on bones and merges them
//   section 3  materials and in-shader effects (flames, steam, sparks)
//   section 4  Rig: springs, damage, emitters
//   section 5  aliens in the cockpits
import * as THREE from '../../vendor/three.js';
import { Sculpt } from '../lib/sculpt.js';
import { pbr, detailMap, G } from '../lib/materials.js';
import { TAU, clamp, lerp, smooth, damp, rng, ease } from '../lib/util.js';
const { attribute, uniform, uniformArray, varying, float, int, vec2, vec3, vec4, mix, pow, abs, dot, saturate, smoothstep, fract, floor, texture, sin, cos, exp,
  max, normalize, length, normalView, positionGeometry, positionViewDirection, cameraProjectionMatrix, modelViewMatrix, mx_noise_float, hash } = THREE.TSL;

const V = THREE.Vector3, PI = Math.PI;
const seg = (k, a, b) => clamp((k - a) / (b - a));
const step = (k, a, b) => { const t = seg(k, a, b); return t * t * (3 - 2 * t); };
const hump = (k, a, b, c, d) => step(k, a, b) * (1 - step(k, c, d));      // up between a and b, down between c and d

// ───────────────────────────── 1. shapes ─────────────────────────────
// A shape is { p: positions, n: normals, i: indices, e: 1 on bevelled edges (they may get their own colour) }.
class Shape {
  constructor() { this.p = []; this.n = []; this.i = []; this.e = []; this.fx = null; }
  v(x, y, z, a, b, c, e = 0) { this.p.push(x, y, z); this.n.push(a, b, c); this.e.push(e); return this.e.length - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // Bend, taper or bulge: fn(x, y, z) returns the new point. Normals follow.
  deform(fn) {
    const { p, n } = this, h = 1e-3, t = new V(), u = new V(), w = new V();
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2], q = fn(x, y, z);
      w.set(n[i], n[i + 1], n[i + 2]); t.set(Math.abs(w.x) < .8 ? 1 : 0, Math.abs(w.x) < .8 ? 0 : 1, 0).cross(w).normalize(); u.crossVectors(w, t);
      const a = fn(x + t.x * h, y + t.y * h, z + t.z * h), b = fn(x + u.x * h, y + u.y * h, z + u.z * h);
      t.set(a[0] - q[0], a[1] - q[1], a[2] - q[2]); u.set(b[0] - q[0], b[1] - q[1], b[2] - q[2]); w.crossVectors(t, u).normalize();
      p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2]; n[i] = w.x; n[i + 1] = w.y; n[i + 2] = w.z;
    }
    return this;
  }
}

// Box with bevelled edges. seg: subdivisions per axis (for bending). edge: keep separate vertices on the bevels.
function box(w, h, d, c = .05, { seg: S = [1, 1, 1], edge = false } = {}) {
  const g = new Shape(), H = [w / 2, h / 2, d / 2]; c = Math.min(c, Math.min(...H) * .95);
  const seen = new Map();
  const at = (ax, s, ix, e) => {
    const key = ax + (s > 0 ? 3 : 0) + 6 * ((ax === 0 ? 0 : ix[0]) + 40 * ((ax === 1 ? 0 : ix[1]) + 40 * (ax === 2 ? 0 : ix[2]))) + (e ? 1e6 : 0);
    if (seen.has(key)) return seen.get(key);
    const q = [0, 1, 2].map(a => a === ax ? s * H[a] : lerp(-H[a] + c, H[a] - c, ix[a] / S[a])), n = [0, 0, 0]; n[ax] = s;
    const id = g.v(...q, ...n, e ? 1 : 0); seen.set(key, id); return id;
  };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const U = (ax + 1) % 3, W = (ax + 2) % 3;
    for (let i = 0; i < S[U]; i++) for (let j = 0; j < S[W]; j++) {
      const q = (a, b) => { const x = [0, 0, 0]; x[U] = a; x[W] = b; return at(ax, s, x); }; g.quad(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1));
    }
  }
  if (c <= 0) return g;
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const a = (k + 1) % 3, b = (k + 2) % 3;
    for (let i = 0; i < S[k]; i++) {
      const q = (ax, sg, o) => { const x = [0, 0, 0]; x[a] = s > 0 ? S[a] : 0; x[b] = t > 0 ? S[b] : 0; x[k] = i + o; return at(ax, sg, x, edge); };
      g.quad(q(a, s, 0), q(a, s, 1), q(b, t, 1), q(b, t, 0));
    }
  }
  for (const s of [-1, 1]) for (const t of [-1, 1]) for (const u of [-1, 1]) {
    const x = [s > 0 ? S[0] : 0, t > 0 ? S[1] : 0, u > 0 ? S[2] : 0]; g.i.push(at(0, s, x, edge), at(1, t, x, edge), at(2, u, x, edge));
  }
  return g;
}

// Flat polygon (x, y points) with thickness d along z and bevelled rims. The front faces -z.
function plate(pts, d, c = .05, { edge = false, back = true } = {}) {
  const g = new Shape(), N = pts.length, h = d / 2; let area = 0;
  for (let i = 0; i < N; i++) { const [x, y] = pts[i], [X, Y] = pts[(i + 1) % N]; area += x * Y - X * y; }
  const P = area > 0 ? pts : [...pts].reverse(), en = P.map(([x, y], i) => {
    const [X, Y] = P[(i + 1) % N], l = Math.hypot(X - x, Y - y) || 1; return [(Y - y) / l, -(X - x) / l];
  });
  const inset = P.map(([x, y], i) => {
    const a = en[(i + N - 1) % N], b = en[i], k = c / Math.max(.35, 1 + a[0] * b[0] + a[1] * b[1]); return [x - (a[0] + b[0]) * k, y - (a[1] + b[1]) * k];
  });
  const tris = THREE.ShapeUtils.triangulateShape(inset.map(q => new THREE.Vector2(...q)), []), e = edge ? 1 : 0;
  for (const s of back ? [-1, 1] : [-1]) {
    const cap = inset.map(q => g.v(q[0], q[1], s * h, 0, 0, s)); for (const t of tris) g.i.push(cap[t[0]], cap[t[1]], cap[t[2]]);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, n = en[i];
      g.quad(g.v(...inset[i], s * h, 0, 0, s, e), g.v(...inset[j], s * h, 0, 0, s, e), g.v(...P[j], s * (h - c), ...n, 0, e),
        g.v(...P[i], s * (h - c), ...n, 0, e));
    }
  }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, n = en[i], z = back ? h - c : h;
    g.quad(g.v(...P[i], -h + c, ...n, 0), g.v(...P[j], -h + c, ...n, 0), g.v(...P[j], z, ...n, 0), g.v(...P[i], z, ...n, 0));
  }
  return g;
}

// Turned part around the y axis. profile: [[radius, y], ...]. Corners sharper than about 35 degrees stay crisp.
// The surface faces away from the axis whichever way the profile is written; flip turns it inside out (bowls).
function lathe(profile, sides = 16, { arc = TAU, start = 0, flip = false } = {}) {
  let area = 0; for (let i = 1; i < profile.length; i++) area += (profile[i][0] + profile[i - 1][0]) ** 2 * (profile[i][1] - profile[i - 1][1]);
  if (area < 0 !== flip) profile = [...profile].reverse();
  const g = new Shape(), n = profile.length - 1, dir = [];
  for (let i = 0; i < n; i++) {
    const dx = profile[i + 1][0] - profile[i][0], dy = profile[i + 1][1] - profile[i][1], l = Math.hypot(dx, dy) || 1; dir.push([dy / l, -dx / l]);
  }
  const soft = (a, b) => a && b && a[0] * b[0] + a[1] * b[1] > .8;
  for (let i = 0; i < n; i++) {
    const nA = soft(dir[i - 1], dir[i]) ? [dir[i - 1][0] + dir[i][0], dir[i - 1][1] + dir[i][1]] : dir[i],
      nB = soft(dir[i], dir[i + 1]) ? [dir[i + 1][0] + dir[i][0], dir[i + 1][1] + dir[i][1]] : dir[i];
    let pa, pb;
    for (let j = 0; j <= sides; j++) {
      const t = start + arc * j / sides, s = Math.sin(t), c = Math.cos(t), ring = (q, m) => {
        const l = Math.hypot(...m) || 1; return g.v(q[0] * s, q[1], q[0] * c, m[0] / l * s, m[1] / l, m[0] / l * c);
      };
      const a = ring(profile[i], nA), b = ring(profile[i + 1], nB); if (j) g.quad(pa, a, b, pb); pa = a; pb = b;
    }
  }
  return g;
}
const ball = (r, sides = 12, rings = 8, from = 0, to = 1) => lathe([...Array(rings + 1)].map((_, i) => {
  const a = PI * lerp(from, to, i / rings); return [Math.sin(a) * r, -Math.cos(a) * r];
}), sides);
const torus = (R, r, sides = 20, tube = 5) => lathe([...Array(tube + 1)].map((_, i) => {
  const a = -i / tube * TAU; return [R + Math.cos(a) * r, Math.sin(a) * r];
}), sides);

// Round pipe through points. ribs: how many corrugations.
function pipe(pts, r, { sides, n = 12, ribs = 0 } = {}) {
  sides ??= ribs ? 5 : 6;
  const g = new Shape(), curve = new THREE.CatmullRomCurve3(pts.map(p => new V(...p))), steps = ribs ? ribs * 2 : n,
    f = curve.computeFrenetFrames(steps, false), q = new V();
  let prev;
  for (let i = 0; i <= steps; i++) {
    curve.getPointAt(i / steps, q); const R = typeof r === 'function' ? r(i / steps) : r * (ribs && i & 1 ? .74 : 1), row = [];
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * TAU, nx = f.normals[i].x * Math.cos(a) + f.binormals[i].x * Math.sin(a),
        ny = f.normals[i].y * Math.cos(a) + f.binormals[i].y * Math.sin(a), nz = f.normals[i].z * Math.cos(a) + f.binormals[i].z * Math.sin(a);
      row.push(g.v(q.x + nx * R, q.y + ny * R, q.z + nz * R, nx, ny, nz));
    }
    if (prev) for (let j = 0; j < sides; j++) g.quad(prev[j], prev[j + 1], row[j + 1], row[j]); prev = row;
  }
  return g;
}
// Polygon that follows a curve: [[x, y, halfWidth], ...]. For horns, fins, brows and moustaches.
function blade(path, detail = 4) {
  const c = new THREE.CatmullRomCurve3(path.map(p => new V(p[0], p[1], p[2]))), n = (path.length - 1) * detail, L = [], R = [], p = new V(), t = new V();
  for (let i = 0; i <= n; i++) {
    c.getPoint(i / n, p); c.getTangent(i / n, t); const l = Math.hypot(t.x, t.y) || 1, w = Math.max(p.z, .012); L.push([p.x - t.y / l * w, p.y + t.x / l * w]);
    R.push([p.x + t.y / l * w, p.y - t.x / l * w]);
  }
  return [...L, ...R.reverse()];
}
// Wrap a flat part around a vertical cylinder of radius R whose axis lies behind it (+z).
const wrap = R => (x, y, z) => { const a = x / R; return [Math.sin(a) * (R - z), y, R - Math.cos(a) * (R - z)]; };

// ───────────────────────────── 2. kit ─────────────────────────────
class Kit {
  constructor(seed) {
    this.r = rng(seed); this.bones = []; this.ix = {}; this.out = {}; this.lamps = {}; this.parts = { body: 0 }; this.part = 0; this.cur = 0; this.side = 1;
    this.stack = [new THREE.Matrix4()]; this.loose = []; this.off = [0, 0, 0];
  }
  // Bones are placed in model space. order: rotation order.
  bone(name, parent, x = 0, y = 0, z = 0, order = 'XYZ') {
    const [a, b, c] = this.off; this.ix[name] = this.bones.length; this.bones.push({ name, parent, p: new V(x + a * this.side, y + b, z + c), order });
    return this;
  }
  on(bone, part) {
    if (!(bone in this.ix)) throw new Error('kit: no bone ' + bone); this.cur = this.ix[bone];
    if (part) this.part = this.parts[part] ??= Object.keys(this.parts).length; return this;
  }
  // Run fn for the right (+x) and the left side. Shapes are mirrored; bone positions use s.
  both(fn) { for (const s of [1, -1]) { this.side = s; fn(s > 0 ? 'R' : 'L', s); } this.side = 1; }
  within(pos, rot, fn, s = 1) { const m = mat4(pos, rot, s); this.stack.push(m.premultiply(this.stack.at(-1))); fn(); this.stack.pop(); }
  // Move everything made inside fn, bones included.
  shift(d, fn) { const old = this.off; this.off = d; this.within(d, null, fn); this.off = old; }
  // An armour piece that breaks off when hp drops below `hp`, or when its hit part is destroyed.
  armour(name, parent, x, y, z, hp, part = null) { this.bone(name, parent, x, y, z); this.loose.push({ name, hp, part }); return this.on(name); }

  add(mat, color, g, pos = [0, 0, 0], { rot, s, edge, fn, lamp, blink, power = 1, tone = .12, skin } = {}) {
    if (fn) g.deform(fn);
    const o = this.out[mat] ??= { p: [], n: [], c: [], b: [], w: [], ch: [], fx: [], i: [], count: 0 };
    const M = mat4(pos, rot, s).premultiply(this.stack.at(-1)); if (this.side < 0) M.premultiply(FLIP);
    const N = new THREE.Matrix3().getNormalMatrix(M), k = 1 + (this.r() - .5) * tone, base = _c.set(color).multiplyScalar(k * power).toArray(),
      rim = edge ? _c.set(edge).toArray() : base;
    const ch = lamp ? (this.lamps[lamp] ??= Object.keys(this.lamps).length) + (blink ? .1 + this.r() * .85 : 0) : this.part, o0 = o.count, n = g.e.length,
      p = new V(), q = new V();
    for (let i = 0; i < n; i++) {
      p.fromArray(g.p, i * 3).applyMatrix4(M); q.fromArray(g.n, i * 3).applyMatrix3(N).normalize(); o.p.push(p.x, p.y, p.z); o.n.push(q.x, q.y, q.z);
      if (g.c) o.c.push(g.c[i * 3], g.c[i * 3 + 1], g.c[i * 3 + 2]); else o.c.push(...(g.e[i] ? rim : base)); o.ch.push(ch);
      if (skin) {
        const [a, b, t] = skin(p.x, p.y, p.z); o.b.push(this.ix[a], this.ix[b], 0, 0); o.w.push(1 - t, t, 0, 0);
      } else { o.b.push(this.cur, 0, 0, 0); o.w.push(1, 0, 0, 0); }
      if (g.fx) o.fx.push(g.fx[i * 3], g.fx[i * 3 + 1], g.fx[i * 3 + 2]); else o.fx.push(0, 0, 0);
    }
    // Wind every triangle to agree with its normals, whatever mirroring or bending happened.
    for (let t = 0; t < g.i.length; t += 3) {
      const a = o0 + g.i[t], b = o0 + g.i[t + 1], c = o0 + g.i[t + 2], P = o.p, Q = o.n;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3],
        vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const sum = j => Q[a * 3 + j] + Q[b * 3 + j] + Q[c * 3 + j],
        d = (uy * vz - uz * vy) * sum(0) + (uz * vx - ux * vz) * sum(1) + (ux * vy - uy * vx) * sum(2);
      d >= 0 ? o.i.push(a, b, c) : o.i.push(a, c, b);
    }
    o.count += n; return this;
  }
  // Short forms for the commonest shapes.
  box(mat, color, pos, [w, h, d], o = {}) {
    return this.add(mat, color, box(w, h, d, bevel(o, Math.min(w, h, d) * .18), { seg: o.seg, edge: !!o.edge }), pos, o);
  }
  bar(mat, color, pos, [w, h, d], o) { return this.add(mat, color, box(w, h, d, 0), pos, o); }
  plate(mat, color, pts, d, pos, o = {}) { return this.add(mat, color, plate(pts, d, bevel(o, .05), { edge: !!o.edge, back: o.back }), pos, o); }
  lathe(mat, color, prof, pos, o = {}) { return this.add(mat, color, lathe(prof, o.sides ?? 16, o), pos, o); }
  ball(mat, color, pos, r, o = {}) { return this.add(mat, color, ball(r, o.sides ?? 12, o.rings ?? 8, o.from, o.to), pos, o); }
  torus(mat, color, pos, R, r, o = {}) { return this.add(mat, color, torus(R, r, Math.min(22, o.sides ?? 20), o.tube ?? 5), pos, o); }
  pipe(mat, color, pts, r, o = {}) { return this.add(mat, color, pipe(pts, r, o), [0, 0, 0], o); }

  geometry(name) {
    const o = this.out[name], g = new THREE.BufferGeometry(), f = (k, a, n, T = Float32Array) => g.setAttribute(k, new THREE.BufferAttribute(new T(a), n));
    f('position', o.p, 3); f('normal', o.n, 3); f('color', o.c, 3); f('chan', o.ch, 1); f('skinIndex', o.b, 4, Uint16Array); f('skinWeight', o.w, 4);
    if (name === 'energy') f('fx', o.fx, 3);
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(o.i), 1)); return g;
  }
}
const bevel = (o, d) => o.edge ? Math.min(o.c ?? d, o.rim ?? .06) : o.c ?? d;       // coloured edges stay thin, like real trim
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1), _c = new THREE.Color(), _e = new THREE.Euler(), _q = new THREE.Quaternion();
const mat4 = (pos, rot, s = 1) => new THREE.Matrix4().compose(new V(...pos), rot ? _q.setFromEuler(_e.set(...rot)) : _q.identity(),
  typeof s === 'number' ? new V(s, s, s) : new V(...s));

// ── details used all over both bosses ──
const FRONT = [PI / 2, 0, 0];        // turns a lathe's +y axis to face backwards (+z), so its low end faces the front
// Row of tiny lights, or tiny windows (they make the machine look enormous).
function lights(k, pos, step, n, size, color, lamp = 'run', o = {}) {
  for (let i = 0; i < n; i++) k.bar('glow', color, [pos[0] + step[0] * i, pos[1] + step[1] * i, pos[2] + step[2] * i], size, { lamp, blink: true, ...o });
}
function bolts(k, color, pts, r = .07, rot = [-PI / 2, 0, 0]) {
  for (const p of pts) k.lathe('metal', color, [[r, 0], [r * .85, r * .8], [0, r]], p, { sides: 5, rot });
}
function vent(k, pos, w, h, n, o = {}) {
  k.within(pos, o.rot, () => {
    k.box('metal', o.frame ?? STEEL, [0, 0, .02], [w + .16, h + .16, .14], { c: .05 });
    k.bar('glow', o.glow ?? '#ff7a2a', [0, 0, -.058], [w, h, .02], { lamp: o.lamp ?? 'vents', power: .8 });
    for (let i = 0; i < n; i++) k.bar('metal', GUN, [0, (i + .5) / n * h - h / 2, -.09], [w, h / n * .62, .1], { rot: [.6, 0, 0] });
  });
}
function piston(k, a, b, r, o = {}) {
  const A = new V(...a), d = new V(...b).sub(A), l = d.length(); _q.setFromUnitVectors(_y, d.normalize()); _e.setFromQuaternion(_q);
  const rot = [_e.x, _e.y, _e.z];
  k.lathe('metal', o.color ?? GUN, [[0, 0], [r, 0], [r * 1.15, .05], [r * 1.15, l * .12], [r, l * .14], [r, l * .56], [r * 1.12, l * .57], [r * 1.12, l * .62],
    [r * .6, l * .63]], a, { rot, sides: 10 });
  k.lathe('metal', '#c9d2de', [[r * .55, l * .6], [r * .55, l], [0, l]], a, { rot, sides: 8 }); k.ball('metal', GUN, b, r * .95, { sides: 8, rings: 5 });
}
const _y = new V(0, 1, 0);
// Patch of random small machinery on a w x h rectangle facing -z.
function greebles(k, pos, w, h, n, o = {}) {
  k.within(pos, o.rot, () => { for (let i = 0; i < n; i++) {
    const a = k.r.range(.12, .42) * (o.size ?? 1), b = k.r.range(.08, .3) * (o.size ?? 1), d = k.r.range(.06, .2) * (o.size ?? 1),
      x = k.r.range(-w / 2 + a / 2, w / 2 - a / 2), y = k.r.range(-h / 2 + b / 2, h / 2 - b / 2), t = k.r();
    if (t < .62) k.box(t < .3 ? 'panel' : 'metal', k.r.pick(o.colors ?? [GUN, STEEL, DARK]), [x, y, -d / 2], [a, b, d], { c: a > .3 ? .025 : 0 });
    else if (t < .82) k.lathe('metal', k.r.pick([GUN, STEEL]), [[b * .5, 0], [b * .5, d], [b * .35, d + .03], [0, d + .03]], [x, y, 0],
      { rot: [-PI / 2, 0, 0], sides: 8 });
    else k.bar('glow', k.r.pick(o.lights ?? ['#38e4ff', '#ffb03a']), [x, y, -.05], [.1, .05, .1], { lamp: 'run', blink: true });
  } });
}
// Skins: at(u, v, h) maps u, v in 0..1 and a height h to a point on a curved surface.
const tubeSkin = (x, z, y0, y1, r0, r1, a0, a1, bulge = 0) => (u, v, h) => {
  const a = lerp(a0, a1, u), r = lerp(r0, r1, v) + Math.sin(v * PI) * bulge + h; return [x + Math.sin(a) * r, lerp(y0, y1, v), z - Math.cos(a) * r];
};
// Work in a flat frame standing on a skin: x along u, y along v, -z outwards.
function onSkin(k, at, u, v, h, fn) {
  const p = new V(...at(u, v, h)), x = new V(...at(u + .01, v, h)).sub(p).normalize(), y = new V(...at(u, v + .01, h)).sub(p),
    z = new V(...at(u, v, h + .01)).sub(p).negate();
  z.addScaledVector(x, -z.dot(x)).normalize(); y.crossVectors(z, x);
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p); k.stack.push(m.premultiply(k.stack.at(-1))); fn(); k.stack.pop();
}
// Cover a skin with separate bevelled panels of different sizes, with bolts, slots, ports and lights on them.
// w, h: size in metres; max: largest panel side; colors: picked per panel; accent: [colour, chance].
function panels(k, at, { w, h, max = 1.3, colors, accent, d = .16, gap = .05, detail = .6, grid = .9, mat = 'paint' }) {
  const r = k.r, emit = (a, b, c, e) => {
    const W = (c - a) * w - gap, H = (e - b) * h - gap, cu = (a + c) / 2, cv = (b + e) / 2, D = d + r() * .07, big = Math.min(W, H) > .5;
    if (W < .06 || H < .06) return;
    const color = accent && r() < accent[1] ? accent[0] : r.pick(colors);
    k.add(mat, color, box(W, H, D, .035, { seg: [Math.max(1, Math.round(W / grid)), Math.max(1, Math.round(H / grid)),
      1] }).deform((x, y, z) => at(cu + x / w, cv + y / h, D / 2 - z)), [0, 0, 0], { tone: .3 });
    if (r() > detail) return; const kind = r();
    onSkin(k, at, cu, cv, D, () => {
      const X = W / 2 - .13, Y = H / 2 - .13;
      if (kind < .34 && big) bolts(k, STEEL, [[-X, -Y, 0], [X, -Y, 0], [-X, Y, 0], [X, Y, 0]], .055);
      else if (kind < .52) {
        const n = Math.min(4, Math.floor(H / .2));
        for (let i = 0; i < n; i++) k.bar('metal', DARK, [0, (i - (n - 1) / 2) * .15, -.005], [Math.min(.8, W * .6), .07, .05], { rot: [.5, 0, 0] });
      }
      else if (kind < .66 && big) {
        k.lathe('metal', STEEL, [[.2, .04], [.2, -.05], [.15, -.05], [.14, 0], [0, 0]], [X * .4, Y * .3, 0], { rot: FRONT, sides: 12 });
        k.bar('metal', DARK, [X * .4, Y * .3, -.02], [.2, .05, .06]);
      }
      else if (kind < .8) lights(k, [-Math.min(.3, X), Y * .6, 0], [.16, 0, 0], Math.min(4, Math.floor(W / .2)), [.09, .06, .05], r() < .6 ? CYAN : '#ffd98a');
      else if (big) {
        k.box(mat, r.pick(colors), [0, 0, -.03], [W * .62, H * .55, .1], { c: .03, tone: .3 }); k.bar('metal', GOLD, [0, -H * .3, -.02], [W * .6, .04, .05]);
      }
    });
  };
  const split = (a, b, c, e, n) => {
    const W = (c - a) * w, H = (e - b) * h; if (Math.max(W, H) < max || n > 7) return emit(a, b, c, e); const t = r.pick([.36, .5, .5, .64]);
    if (W * r.range(.85, 1.2) > H) {
      const m = lerp(a, c, t); split(a, b, m, e, n + 1); split(m, b, c, e, n + 1);
    } else { const m = lerp(b, e, t); split(a, b, c, m, n + 1); split(a, m, c, e, n + 1); }
  };
  split(0, 0, 1, 1, 0);
}
// Gold tube around the border of a skin.
function rim(k, at, r = .075, h = .12, n = 8, color = GOLD, sides = [1, 1, 1, 1]) {
  const run = f => k.pipe('metal', color, [...Array(n + 1)].map((_, i) => f(i / n)), r, { sides: 5, n }); if (sides[0]) run(t => at(t, 0, h));
  if (sides[1]) run(t => at(1, t, h)); if (sides[2]) run(t => at(t, 1, h)); if (sides[3]) run(t => at(0, t, h));
}
// Thruster bell pointing down -y. Its flame is a separate `energy` cone on a bone that stretches it.
function thruster(k, pos, r, o = {}) {
  k.within(pos, o.rot, () => {
    k.lathe('metal', GUN, [[r * .5, r * .9], [r * .62, r * .5], [r * .6, r * .3], [r * .8, -r * .1], [r, -r * .75], [r * 1.02, -r * .95], [r * .93, -r * .95],
      [r * .7, -r * .1], [0, 0]], [0, 0, 0], { sides: 18 });
    k.torus('metal', o.trim ?? GOLD, [0, -r * .9, 0], r * 1.0, r * .07, { sides: 18, tube: 5 });
    k.torus('metal', STEEL, [0, r * .3, 0], r * .72, r * .09, { sides: 16, tube: 5 });
    k.lathe('glow', o.glow ?? '#46c8ff', [[r * .66, -r * .12], [0, -r * .02]], [0, -.02, 0], { lamp: 'thrust', sides: 14, flip: true });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU; k.bar('metal', STEEL, [Math.sin(a) * r * .86, -r * .3, Math.cos(a) * r * .86], [r * .1, r * .85, r * .16], { rot: [0, a, 0] });
    }
  });
}

// ───────────────────────────── 3. materials and shader effects ─────────────────────────────
const GOLD = '#efb655', STEEL = '#98a1b2', GUN = '#474d5f', DARK = '#1f222c', AMBER = '#ff8a14', CYAN = '#38e4ff';

// Flame cone along -y (or a soft orb): fx = (kind, along 0..1, random)
const energyShape = (g, kind, along) => {
  const r = Math.random; g.fx = []; for (let i = 0; i < g.e.length; i++) g.fx.push(kind, along(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]), 0); return g;
};
const flameShape = (r, l) => energyShape(lathe([...Array(9)].map((_, i) => {
  const t = i / 8; return [r * Math.max(.02, (1 - t) ** .7 * (1 + .5 * Math.sin(t * PI))), -t * l];
}), 9), 0, (x, y) => -y / l);
const orbShape = r => energyShape(ball(r, 16, 10), 1, (x, y) => y / r * .5 + .5);

function bossMaterials(lamps, parts, skin) {
  const time = uniform(0), lamp = uniformArray(new Array(Math.max(1, lamps)).fill(0), 'float'),
    burn = uniformArray(new Array(Math.max(1, parts)).fill(0), 'float');
  const chan = attribute('chan', 'float'), burnt = varying(burn.element(int(chan.add(.001)))), level = varying(lamp.element(int(chan.add(.001)))),
    phase = varying(fract(chan.add(.001)));
  // Bosses always face the players, so their fronts are often in shade. A soft fill from the upper left of the screen keeps
  // their colours rich and their forms round, also when the sun is gone. `hit` makes the paint light up in its own colour.
  const hit = uniform(0), above = pow(dot(normalView, vec3(-.42, .72, .55)).mul(.5).add(.5), 2.2),
    fill = above.mul(mix(float(.26), float(.3), G.night)).add(hit.mul(saturate(dot(normalView, positionViewDirection)))).mul(burnt.oneMinus());
  // Soot, dead reflections and glowing embers on destroyed parts.
  const char = m => {
    m.emissiveNode = m.emissiveNode.add(m.colorNode.xyz.mul(attribute('color', 'vec3')).mul(fill));
    const soot = saturate(burnt.mul(1.35).sub(mx_noise_float(positionGeometry.mul(1.3)).mul(.5).add(.25).mul(burnt.oneMinus()))).toVar();
    const ember = smoothstep(.38, .66, mx_noise_float(positionGeometry.mul(2.6).add(vec3(0, time.mul(-.25),
      0)))).mul(soot).mul(sin(time.mul(3).add(positionGeometry.y)).mul(.25).add(.75));
    m.colorNode = vec4(m.colorNode.xyz.mul(mix(float(1), float(.15), soot)), 1); m.roughnessNode = mix(m.roughnessNode, float(.92), soot);
    m.emissiveNode = m.emissiveNode.add(vec3(2.6, .55, .08).mul(ember).mul(.38)); return m;
  };
  // Rain streaks and patchy dust: large-scale wear is what makes a machine look huge.
  const worn = m => {
    const q = positionGeometry, dust = texture(detailMap('rock'), q.xy.mul(.09).add(q.z.mul(.05))).z,
      streak = texture(detailMap('hair'), vec2(q.x.add(q.z).mul(.16), q.y.mul(.045))).z,
      w = saturate(dust.sub(.42).mul(1.6)).mul(.5).add(saturate(streak.sub(.45).mul(2)).mul(.35));
    m.colorNode = vec4(m.colorNode.xyz.mul(w.mul(-.55).add(1.06)), 1); m.roughnessNode = saturate(m.roughnessNode.add(w.mul(.35))); return m;
  };
  const vc = { vertexColors: true }, mats = {
    paint: char(worn(pbr('paint', { ...vc, rim: .3, metalness: .4, roughness: .33, ...skin }))),
    smooth: char(pbr('plastic', { ...vc, rim: .3, coat: .8 })),
    metal: char(pbr('metal', { ...vc, scale: .5, rim: .22, roughness: .3 })),
    panel: char(pbr('panel', { ...vc, scale: .8, rim: .2 })),
    cloth: char(pbr('fabric', { ...vc, scale: .3, side: THREE.DoubleSide, rim: .04, sheen: .2 })),
  };
  // Lamps: hot in the middle, darker glass at grazing angles; some blink on their own beat.
  const g = mats.glow = new THREE.MeshBasicNodeMaterial(), face = saturate(dot(normalView, positionViewDirection)),
    beat = mix(float(1), smoothstep(-.2, .35, sin(time.mul(phase.mul(2.2).add(.7)).add(phase.mul(40)))).mul(.85).add(.15), smoothstep(.02, .05, phase));
  g.colorNode = vec4(attribute('color', 'vec3').mul(level.mul(beat).mul(face.mul(.8).add(.35)).mul(2.6).add(.05)), 1);
  // Flames (kind 0) and energy orbs (kind 1).
  const e = mats.energy = new THREE.MeshBasicNodeMaterial(), fx = attribute('fx', 'vec3'), nv = abs(dot(normalView, positionViewDirection)),
    n = mx_noise_float(positionGeometry.mul(vec3(1.6, .8, 1.6)).add(vec3(0, time.mul(9), 0))).mul(.5).add(.5);
  // r2: squared distance from the orb's middle as seen
  const flame = pow(fx.y.oneMinus(), 1.3).mul(pow(nv, 1.4)).mul(n.mul(1.1).add(.35)), r2 = nv.mul(nv).oneMinus();
  const q = positionGeometry.mul(1.5), web = float(1).sub(abs(mx_noise_float(q.add(vec3(time.mul(1.3), time.mul(-.9), time.mul(.7)))))),
    arcs = pow(web, 9).mul(smoothstep(0, .5, nv)), orb = exp(r2.mul(-5)).mul(.8).add(arcs.mul(1.1)).add(nv.mul(.22));
  const body = mix(flame, orb, fx.x), white = mix(pow(saturate(flame), 3).mul(.7), exp(r2.mul(-13)).mul(.75), fx.x);
  e.colorNode = vec4(mix(attribute('color', 'vec3'), vec3(1, .95, .85), white).mul(body).mul(level).mul(2.6), 1);
  Object.assign(e, { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  // Cockpit glass: clear when you look straight in, mirror-like at the edges.
  const glass = mats.glass = pbr('plastic', { color: '#0c1a20', transparent: true, roughness: .04, vary: 0, bump: 0, coat: 1, rim: .5 }),
    edge = pow(float(1).sub(face), 2.5);
  glass.opacityNode = edge.mul(.75).add(.1); glass.depthWrite = false;
  return { mats, time, lamp, burn, hit };
}

// Steam (kind 0) and smoke (kind 1) puffs, plus sparks. Position is computed in the shader from the emitter
// tables, so there is no per-particle work on the CPU and both split-screen cameras see correct billboards.
function particles(count, time, perPuff = 12, perSpark = 14) {
  const pos = uniformArray(Array.from({ length: count }, () => new THREE.Vector4()), 'vec4'),
    dir = uniformArray(Array.from({ length: count }, () => new THREE.Vector4()), 'vec4'),
    look = uniformArray(Array.from({ length: count }, () => new THREE.Vector4(0, 1, 0, 0)), 'vec4'), wind = uniform(new V(0, 0, 1)), unit = uniform(1);
  const quads = per => {
    const n = count * per, g = new THREE.BufferGeometry(), p = new Float32Array(n * 12), s = new Float32Array(n * 16), ix = [], r = rng(77);
    for (let q = 0; q < n; q++) {
      const S = [q % count, r(), r(), r()];
      for (let c = 0; c < 4; c++) { p.set([c & 1 ? 1 : -1, c & 2 ? 1 : -1, 0], q * 12 + c * 3); s.set(S, q * 16 + c * 4); }
      ix.push(q * 4, q * 4 + 1, q * 4 + 3, q * 4, q * 4 + 3, q * 4 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(s, 4)); g.setIndex(ix); return g;
  };
  // look: kind, size, spark power, speed
  const sd = attribute('seed', 'vec4'), id = int(sd.x.add(.5)), E = pos.element(id), D = dir.element(id), K = look.element(id), corner = positionGeometry.xy;
  const make = () => Object.assign(new THREE.MeshBasicNodeMaterial(), { transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const puff = make(); {
    const t = fract(time.mul(mix(float(.75), float(.42), K.x)).add(sd.y)), out = float(1).sub(exp(t.mul(-2.6))),
      spread = vec3(sd.z.sub(.5), sd.w.sub(.5), fract(sd.z.mul(7.3)).sub(.5));
    const at = E.xyz.add(D.xyz.mul(out).mul(K.w)).add(spread.mul(out).mul(K.y).mul(1.6)).add(vec3(0, 1,
      0).mul(t.mul(t).mul(K.y).mul(1.7))).add(wind.mul(t.mul(t).mul(K.y).mul(.7)));
    const size = K.y.mul(t.mul(1.35).add(.22)), spin = sd.z.mul(20).add(t.mul(sd.w.sub(.5)).mul(3)), c = cos(spin), s = sin(spin),
      q = vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c)));
    puff.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(at, 1)).add(vec4(q.mul(size).mul(unit), 0, 0)));
    const life = varying(t), p = varying(corner), kind = varying(K.x), power = varying(E.w), rot = varying(q), rnd = varying(sd.w), d = length(p),
      cloud = mx_noise_float(vec3(p.mul(1.7), rnd.mul(30).add(life))).mul(.6).add(mx_noise_float(vec3(p.mul(4), rnd.mul(50))).mul(.25));
    const a = smoothstep(1, .25, d.add(cloud.mul(.55))).mul(smoothstep(0, .08, life)).mul(pow(life.oneMinus(), 1.4)).mul(power),
      sunny = rot.y.mul(.35).add(.72).add(cloud.mul(.35));
    puff.colorNode = vec4(mix(mix(vec3(.82, .88, 1), vec3(.3, .36, .6), G.night), mix(vec3(.05, .045, .05), vec3(.9, .28, .06), smoothstep(.3, 0, life)),
      kind).mul(sunny), saturate(a.mul(mix(float(.3), float(.75), kind))));
  }
  const spark = make(); {
    const beat = time.mul(sd.y.mul(.8).add(1.1)).add(sd.z), t = fract(beat), n = floor(beat).add(sd.w.mul(91)),
      h = a => hash(n.mul(3.17).add(a).add(sd.x.mul(13))).sub(.5), vel = vec3(h(1), h(2).add(.25), h(3)).mul(2).add(D.xyz.mul(.7)).mul(5.5);
    const fly = a => E.xyz.add(vel.mul(a)).add(vec3(0, -9, 0).mul(a.mul(a))).add(wind.mul(a.mul(a).mul(6))), u = t.mul(.8),
      A = modelViewMatrix.mul(vec4(fly(u), 1)), B = modelViewMatrix.mul(vec4(fly(max(u.sub(.045), 0)), 1)), along = A.xy.sub(B.xy),
      side = normalize(vec2(along.y.negate(), along.x).add(1e-4));
    spark.vertexNode = cameraProjectionMatrix.mul(vec4(mix(B.xy, A.xy,
      corner.x.mul(.5).add(.5)).add(side.mul(corner.y).mul(t.oneMinus().mul(.07).mul(unit).mul(K.z.min(1)))), A.z, 1));
    spark.colorNode = vec4(mix(vec3(1, .9, .6), vec3(1, .35, .05), varying(t)).mul(varying(t.oneMinus())).mul(varying(K.z)).mul(7), 1);
    spark.blending = THREE.AdditiveBlending;
  }
  const mesh = (g, m, o) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = o; return x; };
  return { pos: pos.array, dir: dir.array, look: look.array, wind: wind.value, unit, puffs: mesh(quads(perPuff), puff, 5),
    sparks: mesh(quads(perSpark), spark, 6) };
}

// ───────────────────────────── 4. rig ─────────────────────────────
// Named springs. Set goals in `g` every frame, read smoothed values from `v`. Low damping gives follow-through.
class Springs {
  constructor(def) {
    this.keys = Object.keys(def); this.g = {}; this.v = {}; this.s = {}; this.w = {}; this.z = {};
    for (const k of this.keys) { this.g[k] = this.v[k] = def[k][2] ?? 0; this.s[k] = 0; this.w[k] = def[k][0] * TAU; this.z[k] = def[k][1]; }
  }
  step(dt) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (const k of this.keys) {
      const w = this.w[k], z = 2 * this.z[k] * w, g = this.g[k]; let v = this.v[k], s = this.s[k];
      for (let i = 0; i < n; i++) { s += (w * w * (g - v) - z * s) * h; v += s * h; } this.v[k] = v; this.s[k] = s;
    }
  }
}

// Every boss gets tables of the same length. Then their shaders are identical, and the graphics card builds them only once.
const TABLE = { lamps: 40, parts: 10, bones: 128, emitters: 16 };
const _a = new V(), _m = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), DOWN = new V(0, -1, 0);
class Rig {
  constructor(kit, skin) {
    this.kit = kit; this.group = new THREE.Group(); this.root = new THREE.Group(); this.group.add(this.root);
    const need = (n, max, what) => { if (n > max) throw new Error(`bosskit: ${n} ${what}, the limit is ${max}`); return max; };
    Object.assign(this, bossMaterials(need(Object.keys(kit.lamps).length, TABLE.lamps, 'lamps'), need(Object.keys(kit.parts).length, TABLE.parts, 'parts'), skin));
    const bones = kit.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; o.rotation.order = b.order; return o; }); this.b = {}; this.rest = {};
    kit.bones.forEach((b, i) => {
      const P = b.parent == null ? null : kit.bones[kit.ix[b.parent]]; if (b.parent != null && !P) throw new Error('kit: no parent ' + b.parent);
      bones[i].position.copy(b.p); if (P) bones[i].position.sub(P.p); (P ? bones[kit.ix[b.parent]] : this.root).add(bones[i]); this.b[b.name] = bones[i];
      this.rest[b.name] = bones[i].position.clone();
    });
    for (let i = need(bones.length, TABLE.bones, 'bones') - bones.length; i > 0; i--) bones.push(new THREE.Bone());
    this.group.updateMatrixWorld(true); this.skeleton = new THREE.Skeleton(bones); this.tris = 0;
    for (const name in kit.out) {
      const m = new THREE.SkinnedMesh(kit.geometry(name), this.mats[name]); m.bind(this.skeleton, new THREE.Matrix4()); m.frustumCulled = false;
      m.castShadow = m.receiveShadow = !['glow', 'energy', 'glass'].includes(name); m.renderOrder = { glass: 3, energy: 4 }[name] ?? 0; this.root.add(m);
      this.tris += m.geometry.index.count / 3;
    }
    this.flashes = Object.values(this.mats).map(m => m.userData.flash).filter(Boolean);
    this.emitters = []; this.loose = kit.loose.map((l, i) => ({ ...l, bone: this.b[l.name], rest: this.rest[l.name], t: -1, seed: i * 1.7, out: new V() }));
    this.t = 0;
    for (const l of this.loose) { const p = kit.bones[kit.ix[l.name]].p; l.out.set(p.x || .3, 1.5, p.z).normalize(); }
  }
  // kind: 0 steam, 1 smoke. Returns the emitter; set .power and .spark each frame.
  emitter(bone, off, dir, size = 1, speed = 3, kind = 0) {
    const e = { bone: this.b[bone], off: new V(...off), dir: new V(...dir).normalize(), size, speed, kind, power: 0, spark: 0 }; this.emitters.push(e);
    return e;
  }
  finish() {
    if (this.emitters.length > TABLE.emitters) throw new Error('bosskit: too many emitters');
    this.fx = particles(TABLE.emitters, this.time); this.group.add(this.fx.puffs, this.fx.sparks); return this;
  }
  setLamp(name, v) { const i = this.kit.lamps[name]; if (i != null) this.lamp.array[i] = v; }
  setBurn(name, v) { const i = this.kit.parts[name]; if (i != null) this.burn.array[i] = v; }
  // A new fight starts with a clean machine.
  repair() { this.burn.array.fill(0); for (const e of this.emitters) e.power = e.spark = 0; }
  getBurn(name) { return this.burn.array[this.kit.parts[name]] ?? 0; }
  anchor(bone, x, y, z) { const o = new THREE.Object3D(); o.position.set(x, y, z).sub(this.kit.bones[this.kit.ix[bone]].p); this.b[bone].add(o); return o; }
  // Turn a bone so that its -y axis points at a rig-space point; w blends with the pose it already has.
  aim(bone, target, w) {
    if (w < .001) return; const P = bone.parent; P.updateWorldMatrix(true, false); this.world(target, _a); P.worldToLocal(_a).sub(bone.position).normalize();
    bone.quaternion.slerp(_q2.setFromUnitVectors(DOWN, _a), Math.min(1, w));
  }
  world(p, out) { out.copy(p); return this.group.parent ? this.group.parent.localToWorld(out) : out; }
  local(p, out) { this.group.updateMatrix(); return out.copy(p).applyMatrix4(_m.copy(this.group.matrix).invert()); }

  // Shared end of every update: damage, falling armour, flash, emitters.
  settle(dt, s, dead = 0) {
    this.t += dt; this.time.value = this.t; const hurt = s.hurt ?? 0, hp = s.hp ?? 1;
    for (const f of this.flashes) f.value = hurt * hurt * .02;                  // gentle: a boss is hit many times a second
    this.hit.value = hurt * hurt * .35;
    for (const l of this.loose) {
      const off = hp <= l.hp || dead > 0 && hp <= 0 && dead > .1 + (l.seed * .37 % .5) || l.part && s.broken?.[l.part];
      if (!off) { if (l.t >= 0) { l.t = -1; l.bone.position.copy(l.rest); l.bone.rotation.set(0, 0, 0); } l.bone.scale.setScalar(1); continue; }
      l.t = l.t < 0 ? 0 : l.t + dt; const t = l.t;
      l.bone.position.copy(l.rest).addScaledVector(l.out, t * 5.5); l.bone.position.y -= t * t * 5.5;
      l.bone.rotation.set(t * (2 + Math.sin(l.seed)), t * 1.4, t * (1.5 + Math.cos(l.seed * 3))); l.bone.scale.setScalar(t > 2.6 ? 1e-4 : 1);
    }
    this.group.updateMatrixWorld(true); _m.copy(this.group.matrixWorld).invert(); const F = this.fx;
    this.emitters.forEach((e, i) => {
      _a.copy(e.off).applyMatrix4(e.bone.matrixWorld).applyMatrix4(_m); F.pos[i].set(_a.x, _a.y, _a.z, e.power);
      _a.copy(e.dir).transformDirection(e.bone.matrixWorld).transformDirection(_m); F.dir[i].set(_a.x, _a.y, _a.z, 0);
      F.look[i].set(e.kind, e.size, e.spark, e.speed);
    });
    F.unit.value = this.group.scale.x; F.wind.set(0, 0, 1).applyQuaternion(_q2.copy(this.group.quaternion).invert());
  }
}

// Keeps time between frames: when an action starts, when shots leave, and how hard the body trembles.
// The game may pass s.shots (shots fired so far in this action); otherwise a regular rhythm is assumed.
class Beats {
  constructor() {
    this.last = ''; this.next = null; this.fresh = this.warned = false; this.count = 0; this.kick = 0; this.since = 9; this.shake = this.jx = this.jy = 0;
  }
  tick(dt, a, k, s) {
    this.fresh = a !== this.last; if (this.fresh) { this.warned = this.last === 'aim' && (this.next ?? 'fire') === a; this.last = a; this.count = 0; }
    if (a === 'aim') this.next = s.next;
    this.kick *= Math.exp(-4.5 * dt); this.since += dt;
    const n = a === 'fire' ? s.shots ?? Math.floor(k * 4) + 1 : a === 'missiles' ? s.shots ?? Math.floor(seg(k, .2, .9) * 18) : 0;
    if (n > this.count) { this.kick = 1; this.since = 0; } this.count = n;
  }
  shiver(dt, t, want, hurt) {
    this.shake = Math.max(damp(this.shake, 0, 3.5, dt), want) + hurt * dt * 1.5; this.jx = Math.sin(t * 71) * this.shake * .3;
    this.jy = Math.sin(t * 83 + 1) * this.shake * .3;
  }
}
// The pilot pops out of the cockpit and floats down under a parachute. e: 0 in his seat .. 1 end of the flight.
// He moves in rig space, so he stays in view while the boss sinks away below him.
class Escape {
  constructor(rig, pilot, home, scale) { this.rig = rig; this.pilot = pilot; this.home = home; this.scale = scale; this.from = new V(); this.sit(); }
  sit() {
    const g = this.pilot.group; this.out = false; this.rig.b.seat.add(g); g.position.set(...this.home); g.quaternion.identity(); g.scale.setScalar(this.scale);
    this.rig.b.chute.scale.setScalar(1e-4);
  }
  update(dt, t, e) {
    const { rig, scale } = this, { group, root, b } = rig, g = this.pilot.group, chute = b.chute;
    b.lid.rotation.x = damp(b.lid.rotation.x, e > 0 ? 2.2 : 0, 8, dt);
    if (e <= 0) { if (this.out) this.sit(); return; }
    if (!this.out) { this.out = true; g.getWorldPosition(this.from); group.parent?.worldToLocal(this.from); root.add(g); }
    const open = step(e, .2, .34); _a.copy(this.from); _a.x += Math.sin(e * 5) * 2.5 * open; _a.y += 12 * ease.outCubic(seg(e, 0, .3)) - 5 * seg(e, .3, 1);
    group.updateMatrix(); root.updateMatrix(); g.position.copy(_a.applyMatrix4(_m.copy(group.matrix).multiply(root.matrix).invert()));
    _q2.copy(group.quaternion).multiply(root.quaternion).invert();
    g.quaternion.copy(_q2).multiply(_q.setFromEuler(_e.set(0, PI + (1 - open) * e * 24, Math.sin(e * 14) * .22 * open)));
    chute.position.copy(g.position); chute.quaternion.copy(_q2).multiply(_q.setFromEuler(_e.set(0, PI, Math.sin(e * 14 - .5) * .15)));
    chute.scale.set(open, .4 + .6 * open, open).multiplyScalar(open > .01 ? scale : 1e-4);
  }
}
const ZERO = new V(), NONE = {}, SIDES = [['R', 1], ['L', -1]];

// ───────────────────────────── 5. aliens ─────────────────────────────
// Big-headed little pilot, about 1.9 m tall sitting. Bones: body, head, jaw, armL, armR, antL, antR.
function buildPilot({ skin = '#7bdc3a', belly = '#c9f58c', suit = '#6a2bb8', king = false } = {}) {
  const s = new Sculpt({ res: .07, blend: .12, color: skin }); s.bone('body', null); s.bone('head', 'body', 0, .62, 0); s.bone('armL', 'body', -.34, .42, 0);
  s.bone('armR', 'body', .34, .42, 0); s.bone('antL', 'head', -.22, 1.62, 0); s.bone('antR', 'head', .22, 1.62, 0);
  s.ball('body', [0, .1, .02], [.42, .5, .36], { color: suit }); s.ball('body', [0, .12, -.16], [.28, .34, .24], { color: king ? '#d8d2c4' : belly });
  if (king) for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU; s.ball('body', [Math.sin(a) * .38, .5, Math.cos(a) * .32], .15, { color: '#d9d4c6', k: .05 });
  }
  s.ball('head', [0, 1.12, 0], [.62, .5, .52]); s.ball('head', [0, .88, -.1], [.46, .3, .42]); s.limb('head', [0, .6, 0], [0, .9, 0], .16, .2);
  s.cut.ball('head', [0, .84, -.52], [.24, .11, .16], { color: '#5a1430', k: .05 });
  s.mirror(x => {
    s.limb(x > 0 ? 'armR' : 'armL', [.36 * x, .42, 0], [.56 * x, .12, -.2], .12, .09, { color: suit });
    s.limb(x > 0 ? 'armR' : 'armL', [.56 * x, .12, -.2], [.4 * x, .12, -.56], .09, .1, { color: skin });
    s.limb(x > 0 ? 'antR' : 'antL', [.22 * x, 1.5, 0], [.4 * x, 1.95, .04], .05, .035, { k: .06 });
    s.ball(x > 0 ? 'antR' : 'antL', [.42 * x, 2, .04], .1, { color: '#ffd23a', k: .03 }); s.ball('head', [.6 * x, 1.08, .06], [.14, .2, .08], { k: .08 });
  });
  s.paint((p, n, c) => { if (p.y > 1.2 && n.y > .2) c.multiplyScalar(.86); });
  const mesh = s.build(pbr('skin', { vertexColors: true, coat: .5, coatRoughness: .25, rim: .5 })), g = new THREE.Group(); g.add(mesh);
  // Face and crown are small rigid parts on the head bone.
  const face = new Kit(5); face.bone('head', null);
  const plastic = pbr('plastic', { vertexColors: true, coat: 1, roughness: .12 }), gold = pbr('gold', { vertexColors: true, roughness: .22 });
  const eyes = new THREE.Group(), brows = [];
  const solid = (kit, name, mat) => { const x = new THREE.Mesh(kit.geometry(name), mat); x.castShadow = true; return x; };
  face.both(() => {
    face.ball('eye', '#17121f', [.25, 1.14, -.4], .2, { s: [1, 1.15, .7], sides: 16, rings: 10, tone: 0 });
    face.ball('eye', '#f4f4ff', [.2, 1.22, -.535], .055, { tone: 0 }); face.ball('eye', '#b8b8d0', [.3, 1.05, -.525], .028, { tone: 0 });
  });
  for (const x of [-.13, .02, .14]) face.box('eye', '#e8e2cf', [x, .91, -.5], [.1, .09, .06], { c: .02 });
  eyes.add(solid(face, 'eye', plastic)); mesh.bones.head.add(eyes); eyes.position.y = -.62;
  for (const x of [1, -1]) {
    const b = new Kit(6); b.bone('b', null);
    b.plate('m', king ? '#3a1c6e' : '#2f6e1c', blade([[-.2, -.03, .02], [0, .03, .06], [.22, .1, .015]]), .1, [0, 0, 0], { c: .02 });
    const m = solid(b, 'm', plastic); m.scale.x = x; m.position.set(.25 * x, 1.4 - .62, -.44); mesh.bones.head.add(m); brows.push(m);
  }
  if (king) {
    const c = new Kit(7); c.bone('c', null); c.lathe('g', GOLD, [[.38, 0], [.42, .02], [.42, .12], [.4, .14], [.36, .12], [.36, 0]], [0, 0, 0], { sides: 20 });
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * TAU;
      c.within([0, 0, 0], [0, a, 0], () => {
        c.plate('g', GOLD, [[-.17, .1], [.17, .1], [0, .46]], .05, [0, 0, -.395], { c: .015 });
        c.ball('g', '#ffd98a', [0, .48, -.395], .055, { sides: 8, rings: 6 });
      });
    }
    const crown = solid(c, 'g', gold); crown.position.set(0, 1.5 - .62, .02); crown.rotation.set(-.1, 0, .1); mesh.bones.head.add(crown);
    const j = new Kit(8); j.bone('c', null);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * TAU; j.ball('g', i & 1 ? '#e01c4a' : '#2a7bff', [-Math.sin(a) * .42, .08, -Math.cos(a) * .42], .05, { sides: 8, rings: 6 });
    }
    crown.add(solid(j, 'g', plastic));
  }
  return { group: g, bones: mesh.bones, brows, rest: mesh.rest, tris: mesh.geometry.index.count / 3 };
}
// mood: -1 scared .. 0 calm .. 1 furious; laugh 0..1; steer -1..1
function posePilot(p, t, { mood = 0, laugh = 0, steer = 0, look = 0, flail = 0 }) {
  const b = p.bones, chuckle = Math.sin(t * 17) * laugh; b.body.rotation.set(-.08 * laugh + .05 * mood, 0, steer * -.2);
  b.body.position.y = chuckle * .05 + Math.abs(Math.sin(t * 13)) * .12 * flail;
  b.head.rotation.set(-.28 * laugh + .1 * mood + chuckle * .06, look * .7, steer * .16 + Math.sin(t * 1.3) * .05 + Math.sin(t * 15) * .2 * flail);
  b.armL.rotation.set(-1.6 * laugh * .5 - 2.4 * flail + Math.sin(t * 19) * .5 * flail + Math.sin(t * 2.1) * .1, 0, steer * .4 - .3 * flail);
  b.armR.rotation.set(-1.6 * laugh * .5 - 2.4 * flail + Math.cos(t * 17) * .5 * flail + Math.cos(t * 1.7) * .1, 0, steer * .4 + .3 * flail);
  b.antL.rotation.z = .1 + Math.sin(t * 5.2) * (.08 + .2 * (laugh + flail)); b.antR.rotation.z = -.1 + Math.sin(t * 4.7 + 1) * (.08 + .2 * (laugh + flail));
  p.brows.forEach((m, i) => { m.rotation.z = (i ? -1 : 1) * (.1 + mood * .4); m.position.y = .78 - mood * .05 + laugh * .04; });
}
// Striped parachute on bone `chute`, whose origin is where the pilot hangs.
function parachute(k, bone, a, b) {
  k.on(bone);
  for (let i = 0; i < 12; i++) k.add('cloth', i & 1 ? a : b, lathe([...Array(7)].map((_, j) => {
    const t = j / 6; return [2.6 * Math.sin(t * 1.5) + .02, 5.6 + 1.5 * Math.cos(t * 1.5)];
  }), 2, { start: i / 12 * TAU, arc: TAU / 12 }), kpos(k, bone), { tone: 0 });
  for (let i = 0; i < 12; i++) {
    const t = i / 12 * TAU, o = kpos(k, bone);
    k.pipe('metal', '#c8c8c8', [[o[0], o[1] + 1.2, o[2]], [o[0] + Math.sin(t) * 2.6, o[1] + 5.7, o[2] + Math.cos(t) * 2.6]], .025, { sides: 3, n: 1 });
  }
}
const kpos = (k, bone) => k.bones[k.ix[bone]].p.toArray();

export { AMBER, Beats, CYAN, DARK, DOWN, Escape, FLIP, FRONT, GOLD, GUN, Kit, NONE, PI, Rig, SIDES, STEEL, Shape, Springs, V, ZERO, _a, _c, _e, _m, _q, _q2, _y, ball, bevel, blade, bolts, bossMaterials, box, buildPilot, energyShape, flameShape, greebles, hump, kpos, lathe, lights, mat4, onSkin, orbShape, panels, parachute, particles, pipe, piston, plate, posePilot, rim, seg, step, thruster, torus, tubeSkin, vent, wrap };
