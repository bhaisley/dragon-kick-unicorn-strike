// Preston, the karate tech hero, and his fire dragon.
//
//   const p = createPreston();  scene.add(p.group);  p.update(dt, state);
//
// Layout of this file: modelling kit, materials, dragon, rider, poses, createPreston.
// Both characters are built the same way: a list of bones, then many small pieces of geometry
// that are merged into one skinned mesh per material, so the whole hero is about 20 draw calls.
import * as THREE from '../../vendor/three.js';
import { Sculpt } from '../lib/sculpt.js';
import { pbr, glow, G } from '../lib/materials.js';
import { TAU, rng, clamp, lerp, damp, smooth, ease, canvasTexture } from '../lib/util.js';
const { Fn, uniform, attribute, float, vec2, vec3, vec4, mix, smoothstep, step, abs, sign, sin, dot, cross, length, floor, fract, normalize, max, min, pow, saturate, select, dFdx, dFdy, positionLocal, normalLocal, positionView, positionGeometry, normalWorld, normalView, positionViewDirection, faceDirection, mx_noise_float, texture, uv } = THREE.TSL;

const V = THREE.Vector3, PI = Math.PI;
const SIDES = [1, -1];                       // +1 is his right (+x), -1 his left
const side = x => x > 0 ? 'R' : 'L';

// ---------------------------------------------------------------- modelling kit

class Kit {
  constructor(defs) {
    this.defs = defs; this.index = {}; this.at = {}; this.parts = new Map();
    defs.forEach(([name, , x, y, z], i) => { this.index[name] = i; this.at[name] = new V(x, y, z); });
  }
  sculpt(opts) { const s = new Sculpt(opts); for (const [n, p, x, y, z] of this.defs) s.bone(n, p, x, y, z); return s; }
  add(material, ...geos) { if (!this.parts.has(material)) this.parts.set(material, []); this.parts.get(material).push(...geos.flat()); return geos[0]; }
  weigh(geo, fn) {                           // fn(vertexIndex) -> [[bone, weight], ...]
    const n = geo.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const w = fn(i); let t = 0; for (const e of w) t += e[1]; w.slice(0, 4).forEach((e, j) => { si[i * 4 + j] = this.index[e[0]]; sw[i * 4 + j] = e[1] / t; }); }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); return geo;
  }

  // Sweep a round or flattened section along a smooth curve. pts: [[x, y, z, radius], ...]
  tube(pts, { bone, seg = 12, sides = 8, flat = 1, up = [0, 1, 0], color = '#fff', shape = null, aux = null } = {}) {
    const P = [], C = [], A = [], W = [], I = [], c = new THREE.Color(), T = new V(), N = new V(...up), B = new V(), a = [], b = [], q = new V(), last = pts.length - 1;
    const at = (t, o) => { const f = Math.min(t * last, last - 1e-6), i = Math.floor(f), u = f - i, g = j => pts[clamp(j, 0, last)], p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2); for (let k = 0; k < 4; k++) o[k] = .5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u); return o; };
    const put = (x, y, z, t, ang) => { P.push(x, y, z); if (typeof color === 'function') color(t, ang, c); else c.set(color); C.push(c.r, c.g, c.b); W.push(typeof bone === 'function' ? bone(t) : [[bone, 1]]); if (aux) A.push(...aux(t, ang)); };
    for (let i = 0; i <= seg; i++) {
      const t = i / seg; at(Math.max(0, t - .01), a); at(Math.min(1, t + .01), b); T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      N.addScaledVector(T, -T.dot(N)).normalize(); B.crossVectors(T, N); at(t, a); const r = Math.max(a[3], .0008), fl = typeof flat === 'function' ? flat(t) : flat;
      for (let j = 0; j < sides; j++) { const ang = j / sides * TAU, k = r * (shape ? shape(t, ang) : 1); q.set(a[0], a[1], a[2]).addScaledVector(B, Math.cos(ang) * k).addScaledVector(N, Math.sin(ang) * k * fl); put(q.x, q.y, q.z, t, ang); }
      if (i) for (let j = 0; j < sides; j++) { const e = (i - 1) * sides, f = i * sides, j1 = (j + 1) % sides; I.push(e + j, e + j1, f + j, f + j, e + j1, f + j1); }
    }
    const n = P.length / 3; at(0, a); put(a[0], a[1], a[2], 0, 0); at(1, a); put(a[0], a[1], a[2], 1, 0);
    for (let j = 0; j < sides; j++) { const j1 = (j + 1) % sides, e = seg * sides; I.push(n, j1, j, n + 1, e + j, e + j1); }
    return this._finish(P, C, A, I, i => W[i]);
  }

  // A thin sheet with real thickness. at(u, v, out) gives the middle surface, u and v in 0..1.
  sheet(at, nu, nv, { thick = .012, bone, color = '#fff', aux = null } = {}) {
    const G2 = [], P = [], C = [], A = [], W = [], I = [], c = new THREE.Color(), id = (i, j) => i * (nv + 1) + j, n = (nu + 1) * (nv + 1), d1 = new V(), d2 = new V();
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) G2.push(at(i / nu, j / nv, new V()));
    for (const s of [.5, -.5]) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      d1.subVectors(G2[id(Math.min(nu, i + 1), j)], G2[id(Math.max(0, i - 1), j)]); d2.subVectors(G2[id(i, Math.min(nv, j + 1))], G2[id(i, Math.max(0, j - 1))]); d1.cross(d2).normalize();
      const p = G2[id(i, j)], e = Math.min(i, nu - i, j, nv - j) === 0 ? .55 : 1; P.push(p.x + d1.x * s * thick * e, p.y + d1.y * s * thick * e, p.z + d1.z * s * thick * e);
      if (typeof color === 'function') color(i / nu, j / nv, c, s); else c.set(color); C.push(c.r, c.g, c.b); W.push(typeof bone === 'function' ? bone(i / nu, j / nv) : [[bone, 1]]); if (aux) A.push(...aux(i / nu, j / nv));
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = id(i, j), b = id(i + 1, j), e = id(i + 1, j + 1), f = id(i, j + 1); I.push(a, b, e, a, e, f, a + n, e + n, b + n, a + n, f + n, e + n); }
    const rim = (a, b) => I.push(a, a + n, b, b, a + n, b + n);
    for (let i = 0; i < nu; i++) { rim(id(i, 0), id(i + 1, 0)); rim(id(i + 1, nv), id(i, nv)); } for (let j = 0; j < nv; j++) { rim(id(0, j + 1), id(0, j)); rim(id(nu, j), id(nu, j + 1)); }
    return this._finish(P, C, A, I, i => W[i]);
  }

  // A band that is pressed onto a sculpted surface: straps, belts, lapels, belly plates.
  // path: rough centre line. profile: [[across -.5...5, height 0..1], ...]
  band(skin, path, { width = .05, thick = .012, seg = 24, closed = false, profile = STRAP, color = '#fff', round = 0 } = {}) {
    const curve = new THREE.CatmullRomCurve3(path.map(p => new V(...p)), closed), P = [], C = [], I = [], c = new THREE.Color(), pts = [], nor = [], q = new V(), n = new V(), T = new V(), S = new V(), m = profile.length;
    for (let i = 0; i <= seg; i++) { const p = curve.getPoint(i / seg), k = new V(); skin.snap(p, k); pts.push(p); nor.push(k); }
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, a = closed ? (i - 1 + seg) % seg : Math.max(0, i - 1), b = closed ? (i + 1) % seg : Math.min(seg, i + 1); T.subVectors(pts[b], pts[a]).normalize(); S.crossVectors(T, nor[i]).normalize();
      const w = (typeof width === 'function' ? width(t) : width) * (round ? Math.sqrt(Math.max(.02, 1 - Math.max(0, Math.abs(t * 2 - 1) - (1 - round)) ** 2 / round ** 2)) : 1);
      for (const [o, h] of profile) { q.copy(pts[i]).addScaledVector(S, o * w); skin.snap(q, n); q.addScaledVector(n, h * thick); P.push(q.x, q.y, q.z); if (typeof color === 'function') color(t, o, c); else c.set(color); C.push(c.r, c.g, c.b); }
      if (i) for (let j = 0; j < m - 1; j++) { const e = (i - 1) * m + j, f = i * m + j; I.push(e, e + 1, f, f, e + 1, f + 1); }
    }
    return skin.follow(this._finish(P, C, null, I));
  }

  // Any three.js geometry, placed on a bone.
  prim(geo, { bone, pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, color = '#fff' }) {
    const s = typeof scale === 'number' ? [scale, scale, scale] : scale, g = geo.index ? geo : THREE.mergeVertices(geo); g.applyMatrix4(new THREE.Matrix4().compose(new V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new V(...s)));
    const n = g.attributes.position.count, c = new THREE.Color(color), C = new Float32Array(n * 3); for (let i = 0; i < n; i++) C.set([c.r, c.g, c.b], i * 3);
    g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); return this.weigh(g, () => [[bone, 1]]);
  }

  _finish(P, C, A, I, weights) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    if (A?.length) g.setAttribute('aux', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I); g.computeVertexNormals(); return weights ? this.weigh(g, weights) : g;
  }

  // Wrap a sculpt so that other pieces can be pressed onto it and can borrow its skin weights.
  skin(sculpt, geo) {
    const n = new V(), all = sculpt.prims, h = .004;
    let list = all; const mid = new V(1e9);
    const snap = (p, out = n) => {
      if (mid.distanceToSquared(p) > .0036) { mid.copy(p); list = all.filter(e => e.c.distanceTo(p) < e.r + e.k + .2); if (!list.length) list = all; }   // only the shapes close by matter
      const f = (x, y, z) => sculpt._field(list, x, y, z);
      for (let i = 0; i < 7; i++) { const d = f(p.x, p.y, p.z); out.set(f(p.x + h, p.y, p.z) - f(p.x - h, p.y, p.z), f(p.x, p.y + h, p.z) - f(p.x, p.y - h, p.z), f(p.x, p.y, p.z + h) - f(p.x, p.y, p.z - h)).normalize(); if (Math.abs(d) < 3e-4) break; p.addScaledVector(out, -clamp(d, -.12, .12)); }
      return p;
    };
    // Copy the weights of the nearest vertex, found through a coarse grid
    const src = geo.attributes.position.array, si = geo.attributes.skinIndex.array, sw = geo.attributes.skinWeight.array, S = .07, grid = new Map(), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512;
    for (let j = 0; j < src.length; j += 3) { const k = key(Math.floor(src[j] / S), Math.floor(src[j + 1] / S), Math.floor(src[j + 2] / S)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(j); }
    const follow = g => {
      const p = g.attributes.position.array, c = p.length / 3, i4 = new Uint16Array(c * 4), w4 = new Float32Array(c * 4);
      for (let i = 0; i < c; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], X = Math.floor(x / S), Y = Math.floor(y / S), Z = Math.floor(z / S); let best = 1e9, at = 0;
        for (let q = 1; q < 6 && best > 1e8; q++) for (let a = -q; a <= q; a++) for (let b = -q; b <= q; b++) for (let e = -q; e <= q; e++) for (const j of grid.get(key(X + a, Y + b, Z + e)) ?? []) { const d = (src[j] - x) ** 2 + (src[j + 1] - y) ** 2 + (src[j + 2] - z) ** 2; if (d < best) { best = d; at = j / 3; } }
        for (let k = 0; k < 4; k++) { i4[i * 4 + k] = si[at * 4 + k]; w4[i * 4 + k] = sw[at * 4 + k]; }
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(i4, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w4, 4)); return g;
    };
    return { snap, follow };
  }

  // Create the skeleton and one skinned mesh per material under `parent`.
  build(parent) {
    const root = new THREE.Group(), bones = this.defs.map(([name]) => { const b = new THREE.Bone(); b.name = name; return b; }); this.bones = {}; this.rest = {};
    this.defs.forEach(([name, up], i) => { bones[i].position.copy(this.at[name]); if (up) { bones[i].position.sub(this.at[up]); bones[this.index[up]].add(bones[i]); } else root.add(bones[i]); this.bones[name] = bones[i]; this.rest[name] = bones[i].position.clone(); });
    root.updateMatrixWorld(true); const skeleton = new THREE.Skeleton(bones); this.triangles = 0;
    for (const [material, geos] of this.parts) {
      if (geos.some(g => g.attributes.aux)) for (const g of geos) if (!g.attributes.aux) g.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
      const g = THREE.mergeGeometries(geos), m = new THREE.SkinnedMesh(g, material); this.triangles += g.index.count / 3;
      m.castShadow = !material.userData.noShadow; m.receiveShadow = true; m.frustumCulled = false; root.add(m); m.bind(skeleton, new THREE.Matrix4());
    }
    parent.add(root); return root;
  }
  // An empty object fixed to a bone at a model-space position.
  mark(bone, x, y, z) { const o = new THREE.Object3D(); o.position.set(x, y, z).sub(this.at[bone]); this.bones[bone].add(o); return o; }
}
const STRAP = [[-.5, -.6], [-.5, .5], [-.42, .95], [-.2, 1], [.2, 1], [.42, .95], [.5, .5], [.5, -.6]];
const CORD = [[-.5, -.4], [-.45, .45], [-.25, .88], [0, 1], [.25, .88], [.45, .45], [.5, -.4]];

// Remove vertices where the surface is nearly flat. Each pass collapses edges whose end stays within `tol` metres of the
// surface; colours, weights and exact normals of the kept vertices are untouched, so shading stays smooth.
function thin(g, tol, { passes = 6, bend = .93 } = {}) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array, T = g.index.array, n = P.length / 3, around = Array.from({ length: n }, () => []), dead = new Uint8Array(T.length / 3), gone = new Uint8Array(n);
  for (let t = 0; t < T.length; t++) around[T[t]].push(t / 3 | 0);
  const face = (a, b, c, o) => { const ax = P[b * 3] - P[a * 3], ay = P[b * 3 + 1] - P[a * 3 + 1], az = P[b * 3 + 2] - P[a * 3 + 2], bx = P[c * 3] - P[a * 3], by = P[c * 3 + 1] - P[a * 3 + 1], bz = P[c * 3 + 2] - P[a * 3 + 2]; let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const l = Math.hypot(x, y, z) || 1e-12; o[0] = x / l; o[1] = y / l; o[2] = z / l; o[3] = l; return o; };
  const f = [0, 0, 0, 0], e = [0, 0, 0, 0], ring = new Set(), other = new Set();
  const alike = (u, v) => { let d = Math.abs(C[u * 3] - C[v * 3]) + Math.abs(C[u * 3 + 1] - C[v * 3 + 1]) + Math.abs(C[u * 3 + 2] - C[v * 3 + 2]); if (d > .12) return false; let w = 0; for (let i = 0; i < 4; i++) { let m = 0; for (let j = 0; j < 4; j++) if (si[v * 4 + j] === si[u * 4 + i]) m = sw[v * 4 + j]; w += Math.abs(sw[u * 4 + i] - m); } return w < .22; };
  for (let pass = 0; pass < passes; pass++) {
    const lock = new Uint8Array(n);
    for (let u = 0; u < n; u++) {
      if (gone[u] || lock[u]) continue; const tris = around[u]; ring.clear(); for (const t of tris) for (let k = 0; k < 3; k++) if (T[t * 3 + k] !== u) ring.add(T[t * 3 + k]);
      let best = tol, to = -1;
      for (const v of ring) {
        if (lock[v] || N[u * 3] * N[v * 3] + N[u * 3 + 1] * N[v * 3 + 1] + N[u * 3 + 2] * N[v * 3 + 2] < bend || !alike(u, v)) continue; const x = P[v * 3] - P[u * 3], y = P[v * 3 + 1] - P[u * 3 + 1], z = P[v * 3 + 2] - P[u * 3 + 2]; let cost = Math.hypot(x, y, z) * tol * .5;
        for (const t of tris) { face(T[t * 3], T[t * 3 + 1], T[t * 3 + 2], f); cost = Math.max(cost, Math.abs(x * f[0] + y * f[1] + z * f[2])); if (cost >= best) break; }
        if (cost < best) { best = cost; to = v; }
      }
      if (to < 0) continue; other.clear(); for (const t of around[to]) for (let k = 0; k < 3; k++) other.add(T[t * 3 + k]); let shared = 0; for (const v of ring) if (other.has(v) && v !== to) shared++; if (shared !== 2) continue;
      let ok = true; for (const t of tris) { const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; if (a === to || b === to || c === to) continue; face(a, b, c, f); face(a === u ? to : a, b === u ? to : b, c === u ? to : c, e); if (e[3] < 1e-9 || f[0] * e[0] + f[1] * e[1] + f[2] * e[2] < .8) { ok = false; break; } }
      if (!ok) continue; gone[u] = 1; for (const v of ring) lock[v] = 1;
      for (const t of tris) { const i = t * 3; if (T[i] === to || T[i + 1] === to || T[i + 2] === to) { dead[t] = 1; for (let k = 0; k < 3; k++) if (T[i + k] !== u) around[T[i + k]] = around[T[i + k]].filter(q => q !== t); } else { for (let k = 0; k < 3; k++) if (T[i + k] === u) T[i + k] = to; around[to].push(t); } }
    }
  }
  const id = new Int32Array(n).fill(-1), from = [], I = []; for (let t = 0; t < dead.length; t++) if (!dead[t]) for (let k = 0; k < 3; k++) { const v = T[t * 3 + k]; if (id[v] < 0) { id[v] = from.length; from.push(v); } I.push(id[v]); }
  return pick(g, from, I);
}
// A new geometry from chosen vertices of another one.
function pick(g, from, index) {
  const o = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'color', 'skinIndex', 'skinWeight']) { const a = g.attributes[n], s = a.itemSize, arr = new a.array.constructor(from.length * s); from.forEach((f, i) => { for (let k = 0; k < s; k++) arr[i * s + k] = a.array[f * s + k]; }); o.setAttribute(n, new THREE.BufferAttribute(arr, s)); }
  o.setIndex(index); return o;
}

// Two-bone limb: put the end at a point, bend towards `pole`. Everything is in the parent bone's space.
class Limb {
  constructor(kit, a, b, c, pole) {
    this.upper = kit.bones[a]; this.lower = kit.bones[b]; const A = kit.at[a], B = kit.at[b], C = kit.at[c]; this.la = A.distanceTo(B); this.lb = B.distanceTo(C);
    const d = B.clone().sub(A).normalize(), e = C.clone().sub(B).normalize(), n = d.clone().cross(new V(...pole)).normalize();
    this.r0 = frame(d, n, new THREE.Quaternion()).invert(); this.r1 = frame(e, n, new THREE.Quaternion()).invert();
  }
  solve(target, pole) {
    const { la, lb } = this; _d.subVectors(target, this.upper.position); const L = clamp(_d.length(), Math.abs(la - lb) + .01, la + lb - .001); _d.normalize();
    _p.copy(pole).addScaledVector(_d, -_d.dot(pole)).normalize(); const c = clamp((la * la + L * L - lb * lb) / (2 * la * L), -1, 1);
    _e.copy(_d).multiplyScalar(c).addScaledVector(_p, Math.sqrt(1 - c * c)); _f.copy(_d).multiplyScalar(L).addScaledVector(_e, -la).normalize(); _n.crossVectors(_d, _p);
    frame(_e, _n, this.upper.quaternion).multiply(this.r0); frame(_f, _n, _q).multiply(this.r1); this.lower.quaternion.copy(this.upper.quaternion).invert().multiply(_q);
  }
}
const _d = new V(), _p = new V(), _e = new V(), _f = new V(), _n = new V(), _y = new V(), _z = new V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const frame = (d, n, q) => { _z.copy(n).addScaledVector(d, -d.dot(n)).normalize(); _y.crossVectors(_z, d); return q.setFromRotationMatrix(_m.makeBasis(d, _y, _z)); };

// ---------------------------------------------------------------- materials

const aux = attribute('aux', 'vec4');

// Rows of big overlapping scales, laid out along the body. aux = (rows along, columns around, amount, mouth lining).
function scaleMaterial(heat) {
  const m = pbr('scales', { vertexColors: true, tex: 'leather', scale: 2.8, bump: .3, roughness: .46, coat: .18, rim: .1, color: '#b8130d' });
  m.specularIntensity = .7;
  const info = Fn(() => {                                    // returns: slope along, slope across, shade, random
    const row = floor(aux.x).toVar(), res = vec4(0).toVar(), found = float(0).toVar(), over = float(0).toVar();
    for (const k of [-1, 0, 1]) {
      const r = row.add(k), y = aux.x.sub(r), cx = aux.y.add(fract(r.mul(.5))), id = floor(cx), x = fract(cx).sub(.5).toVar();
      const edge = float(1.52).sub(pow(abs(x.mul(2)), 1.7).mul(1.02)).toVar(), hit = step(y, edge).mul(found.oneMinus()).toVar();
      const rnd = fract(sin(dot(vec2(id, r), vec2(12.99, 78.23))).mul(43758.5));
      const lip = smoothstep(.0, .2, edge.sub(y)), base = smoothstep(-.02, .42, over);
      res.addAssign(vec4(float(.5).sub(lip.oneMinus().mul(.9)), x.mul(-1.7).sub(sign(x).mul(smoothstep(.12, 0, abs(x))).mul(.5)), mix(float(.34), 1, base).mul(mix(1.25, 1, lip)), rnd).mul(hit));
      over.assign(mix(max(over, 0).add(y.sub(edge)), over, found)); found.assign(max(found, hit));
    }
    return res;
  })().toVar();
  // Fade the pattern out before it becomes smaller than a pixel.
  const w = max(length(dFdx(aux.xy)), length(dFdy(aux.xy))), amount = aux.z.mul(saturate(float(1.35).sub(w.mul(1.5)))).toVar(), base = m.normalNode;
  m.normalNode = Fn(() => {
    const N = base.toVar(), sx = dFdx(positionView), sy = dFdy(positionView), h = info.xy.mul(amount).mul(.05), R1 = cross(sy, N), R2 = cross(N, sx), det = dot(sx, R1).mul(faceDirection);
    return normalize(abs(det).mul(N).sub(sign(det).mul(R1.mul(dot(h, dFdx(aux.xy))).add(R2.mul(dot(h, dFdy(aux.xy)))))));
  })();
  m.colorNode = m.colorNode.mul(vec4(vec3(mix(1, info.z.mul(info.w.mul(.36).add(.82)), amount)), 1));
  m.roughnessNode = m.roughnessNode.add(info.w.sub(.5).mul(.16).mul(amount));
  m.emissiveNode = m.emissiveNode.add(vec3(3.2, .75, .08).mul(aux.w).mul(heat));
  return m;
}

// Wing skin: thin, back-lit, with veins and drifting embers. aux = (heat, billow, along, across).
function membraneMaterial(look, billow) {
  const n1 = mx_noise_float(positionGeometry.mul(vec3(7, 7, 7))), n2 = mx_noise_float(positionGeometry.mul(24)), ember = smoothstep(.5, .8, mx_noise_float(positionGeometry.mul(vec3(17, 17, 17)).add(vec3(0, G.time.mul(.12), 0))));
  const vein = smoothstep(.1, 0, abs(mx_noise_float(vec3(aux.w.mul(5).add(n1.mul(.5)), aux.z.mul(1.6), 3.1)))).mul(.24).mul(smoothstep(0, .2, aux.x));
  const heat = saturate(aux.x.add(n1.mul(.2)).sub(vein)).toVar(), tint = mix(vec3(look.dark), vec3(look.hot), heat).toVar();
  const m = pbr('membrane', { side: THREE.DoubleSide, colorNode: tint.mul(n2.mul(.12).add(1)), roughness: .62, rim: .06, bump: .8, envMapIntensity: .6 });
  const through = saturate(dot(normalWorld, G.sunDir).negate()), glowing = float(.2).add(through.mul(.85)).mul(G.night.mul(.45).oneMinus());
  m.emissiveNode = m.emissiveNode.add(tint.mul(glowing).mul(heat.mul(.8).add(.2))).add(vec3(look.hot).mul(ember.mul(heat).mul(1.5))).add(vec3(look.hot).mul(heat.mul(G.night).mul(.28)));
  m.positionNode = positionLocal.add(normalLocal.mul(aux.y.mul(billow.add(sin(G.time.mul(9).add(aux.z.mul(5)).add(aux.w.mul(7))).mul(.018)))));
  return m;
}

// Eyes are painted in the shader on a smooth ball. aux = (x, y on the ball, side, -). Lids close with `blink`.
function eyeMaterial({ iris, dark, white = '#e2e4ea', lid, line = '#140c0a', slit = 1, size = .62, glowAmount = 0, tilt = .2, open = .78 }) {
  const u = { gaze: uniform(new THREE.Vector2()), blink: uniform(0), happy: uniform(0), lid: uniform(new THREE.Color(lid)), glow: uniform(glowAmount) };
  const paint = Fn(() => {
    const p = aux.xy, s = aux.z, d = p.sub(u.gaze).sub(vec2(s.mul(-.06), 0)).toVar(), r = length(d.mul(vec2(slit > 1 ? 1 : 1.04, 1))).div(size).toVar();
    const c = mix(vec3(tcol(white)), vec3(tcol(white)).mul(.62), smoothstep(.45, 1, p.y)).toVar(), a = d.x.div(length(d).add(.001));
    const ring = mix(vec3(tcol(iris)).mul(mix(1.5, .55, smoothstep(-.6, .6, d.y.div(size)))), vec3(tcol(dark)), smoothstep(.72, 1, r)), fibre = sin(a.mul(31)).mul(.07).add(1);
    c.assign(mix(c, ring.mul(fibre), smoothstep(1.04, .96, r)));
    const pupil = length(d.mul(vec2(slit, 1)).div(size * (slit > 1 ? .8 : .5))); c.assign(mix(c, vec3(.004), smoothstep(1.08, .94, pupil)));
    const h1 = smoothstep(.17, .12, length(d.sub(vec2(-.2, .25)))), h2 = smoothstep(.09, .05, length(d.sub(vec2(.2, -.2)))), shine = max(h1, h2.mul(.7)).toVar();
    const top = mix(float(open).sub(p.x.mul(s).negate().mul(tilt)), float(-.5).add(p.x.mul(p.x).mul(.25)), u.blink), low = mix(float(-.93), float(-.62).add(p.x.mul(p.x).mul(-.5)), u.blink.max(u.happy));
    const lash = smoothstep(top.sub(.17), top.sub(.13), p.y).max(smoothstep(low.add(.05), low.add(.02), p.y).mul(.75)), skin = smoothstep(top.sub(.02), top.add(.02), p.y).max(smoothstep(low.add(.01), low.sub(.03), p.y));
    shine.mulAssign(lash.oneMinus()); const live = smoothstep(1, .9, r).mul(lash.oneMinus()).mul(skin.oneMinus());
    c.assign(mix(c, vec3(tcol(line)), lash)); c.assign(mix(c, vec3(u.lid), skin));
    return vec4(c.add(shine.mul(.9)), live.mul(smoothstep(.94, 1.2, pupil)).add(shine.mul(3)));
  })().toVar();
  const m = pbr('plastic', { colorNode: paint.rgb, roughness: .16, coat: .8, bump: 0, vary: 0, cavity: 0, rim: .05 });
  m.emissiveNode = m.emissiveNode.add(vec3(tcol(iris)).mul(paint.w).mul(u.glow)).add(paint.rgb.mul(paint.w.mul(.12))); m.userData.eye = u; m.userData.noShadow = true; return m;
}
const tcol = c => { const k = new THREE.Color(c); return vec3(k.r, k.g, k.b); };

// The mouth is a patch that hugs the face; its shape (smirk, grin, shout) is drawn in the shader. aux = (x, y, -, -) in -1..1.
function mouthMaterial() {
  const u = { open: uniform(.35), smile: uniform(1), smirk: uniform(.16), wide: uniform(.8) };
  const x = aux.x.div(u.wide).toVar(), y = aux.y, mid = x.mul(x).mul(.34).mul(u.smile).add(x.mul(u.smirk)).sub(.12), round = pow(saturate(float(1).sub(x.mul(x))), .55);
  const top = mid.add(round.mul(u.open.mul(.12))), low = mid.sub(round.mul(u.open.mul(1.05))), inside = min(top.sub(y), y.sub(low)).toVar();
  const ends = smoothstep(1.07, .98, abs(x)), line = smoothstep(-.075, -.045, inside).mul(ends), teeth = smoothstep(low.max(top.sub(float(.12).add(u.open.mul(.3)))), low.max(top.sub(float(.09).add(u.open.mul(.3)))), y);
  const gum = mix(vec3(.10, .008, .01), vec3(.55, .09, .09), smoothstep(low.add(.42), low.add(.1), y.add(x.mul(x).mul(.3))));
  const seen = smoothstep(.035, .065, inside), c = mix(vec3(.13, .035, .025), mix(gum, vec3(.82, .82, .8), teeth), seen);
  const m = pbr('plastic', { colorNode: c, roughness: .4, coat: .2, bump: 0, rim: 0, cavity: 0 }); m.opacityNode = line; m.alphaTest = .5; m.userData.mouth = u; m.userData.noShadow = true;
  m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2; return m;
}

// ---------------------------------------------------------------- dragon

const NECK = [[0, .14, -.56, .35], [0, .36, -.84, .265], [0, .6, -1.04, .212], [0, .78, -1.15, .19]];
const TAIL = [[0, 0, .72, .27], [0, -.03, .98, .205], [0, -.03, 1.22, .155], [0, .01, 1.44, .112], [0, .07, 1.63, .078], [0, .14, 1.8, .048]];
const SADDLE = [0, .7, -.34], GRIP = [.43, .7, -.55], WING = [.24, .33, .06];
// The head is modelled at its own scale around the skull base, then enlarged and moved onto the neck.
const HEAD_AT = new V(0, .8, -1.15), HEAD_FROM = new V(0, .95, -1.15), HEAD_SCALE = 1.27;
const headPoint = (x, y, z) => new V(x, y, z).sub(HEAD_FROM).multiplyScalar(HEAD_SCALE).add(HEAD_AT).toArray();
const headMatrix = new THREE.Matrix4().makeTranslation(HEAD_AT).scale(new V().setScalar(HEAD_SCALE)).multiply(new THREE.Matrix4().makeTranslation(HEAD_FROM.clone().negate()));
// Wing plan, in metres from the wing root: x outwards, z backwards.
const ELBOW = [.42, .1], WRIST = [.86, -.2], TIPS = [[2.16, -.08], [2.04, .56], [1.6, 1.0], [.98, 1.16]], BOWS = [-.1, -.05, .02, .07];

function dragonBones() {
  const b = [['root', null, 0, 0, 0], ['chest', 'root', 0, .05, -.15], ['hips', 'root', 0, 0, .4], ['neck1', 'chest', 0, .2, -.64], ['neck2', 'neck1', 0, .46, -.93], ['neck3', 'neck2', 0, .66, -1.08], ['head', 'neck3', ...HEAD_AT.toArray()], ['jaw', 'head', ...headPoint(0, .895, -1.2)]];
  TAIL.slice(0, 6).forEach((p, i) => b.push(['tail' + i, i ? 'tail' + (i - 1) : 'hips', p[0], p[1], p[2]]));
  for (const x of SIDES) {
    const s = side(x); b.push(['arm' + s, 'chest', .3 * x, -.02, -.42], ['fore' + s, 'arm' + s, .43 * x, -.31, -.24], ['paw' + s, 'fore' + s, .4 * x, -.4, -.52]);
    b.push(['leg' + s, 'hips', .24 * x, -.04, .52], ['shin' + s, 'leg' + s, .41 * x, -.3, .36], ['foot' + s, 'shin' + s, .4 * x, -.38, .74]);
    const w = (n, p, X, Z) => b.push([n + s, p, (WING[0] + X) * x, WING[1], WING[2] + Z]); w('wing', 'chest', 0, 0); w('elbow', 'wing' + s, ...ELBOW); w('wrist', 'elbow' + s, ...WRIST);
    TIPS.forEach((t, k) => { const m = finger(k, .45); w('fa' + k, 'wrist' + s, ...WRIST); w('fb' + k, 'fa' + k + s, ...m); });
  }
  return b;
}
// A point on finger k, s = 0 at the wrist .. 1 at the tip. Fingers are slightly bowed.
function finger(k, s) { const [x, z] = TIPS[k], dx = x - WRIST[0], dz = z - WRIST[1], l = Math.hypot(dx, dz), b = BOWS[k] * Math.sin(PI * s); return [WRIST[0] + dx * s - dz / l * b, WRIST[1] + dz * s + dx / l * b]; }

function buildDragon(mat) {
  const kit = new Kit(dragonBones()), red = '#ffffff', onHead = (material, ...geos) => kit.add(material, ...geos.flat().map(g => g.applyMatrix4(headMatrix)));
  // Body
  const s = kit.sculpt({ res: .031, blend: .13, softness: .11, color: red });
  s.ball('chest', [0, .02, -.32], [.385, .45, .45], { k: .2 }); s.ball('root', [0, -.02, .1], [.33, .36, .48], { k: .2 }); s.ball('hips', [0, 0, .5], [.29, .315, .38], { k: .2 }); s.ball('chest', [0, .32, -.25], [.2, .17, .36], { k: .15 });
  s.tube(['neck1', 'neck2', 'neck3'], NECK, { k: .1 }); s.tube(['tail0', 'tail1', 'tail2', 'tail3', 'tail4'], TAIL, { k: .08 });
  s.mirror(x => {
    const n = side(x), arm = 'arm' + n, fore = 'fore' + n, paw = 'paw' + n, leg = 'leg' + n, shin = 'shin' + n, foot = 'foot' + n;
    s.ball('chest', [.27 * x, .1, -.38], [.17, .27, .26], { k: .1 }); s.ball('chest', [.15 * x, -.2, -.5], [.2, .17, .2], { k: .12 }); s.ball('chest', [.21 * x, .3, .04], [.14, .13, .22], { k: .12 });
    s.limb(arm, [.32 * x, -.02, -.42], [.45 * x, -.31, -.24], .155, .1, { k: .08 }); s.ball(arm, [.41 * x, -.11, -.37], [.125, .17, .14], { k: .06 }); s.limb(fore, [.45 * x, -.31, -.24], [.42 * x, -.41, -.52], .1, .066, { k: .05 }); s.ball(fore, [.46 * x, -.33, -.31], [.09, .095, .11], { k: .04 }); s.ball(paw, [.42 * x, -.43, -.57], [.088, .06, .085], { k: .04 });
    s.ball('hips', [.21 * x, -.02, .52], [.18, .26, .3], { k: .1 }); s.limb(leg, [.25 * x, -.04, .52], [.43 * x, -.3, .36], .21, .125, { k: .09 }); s.limb(shin, [.43 * x, -.3, .36], [.42 * x, -.38, .74], .12, .066, { k: .05 }); s.ball(shin, [.43 * x, -.33, .48], [.095, .105, .14], { k: .05 }); s.limb(foot, [.42 * x, -.38, .74], [.42 * x, -.45, .92], .07, .076, { k: .05 });
    for (const a of [-1, 0, 1]) { s.limb(paw, [(.42 + a * .038) * x, -.43, -.6], [(.42 + a * .066) * x, -.465, -.7 + Math.abs(a) * .02], .04, .031, { k: .025 }); s.limb(foot, [(.42 + a * .038) * x, -.45, .92], [(.42 + a * .068) * x, -.5, 1.04 - Math.abs(a) * .02], .045, .034, { k: .025 }); }
  });
  s.paint((p, n, c) => { c.multiplyScalar(1.08 - smooth(.2, .95, n.y) * .26 - smooth(-.2, .5, p.z) * .06); });
  const raw = thin(s.geometry(), .006, { bend: .93 }), skin = kit.skin(s, raw);

  // Head and lower jaw are separate shapes, so the mouth opens cleanly.
  const h = kit.sculpt({ res: .0155, blend: .05, softness: .05, color: red }), J = 'jaw', H = 'head';
  h.ball(H, [0, .995, -1.2], [.165, .14, .18]); h.box(H, [0, .972, -1.46], [.082, .06, .17], .045, { k: .08, rot: [-.05, 0, 0] }); h.box(H, [0, .952, -1.635], [.1, .056, .07], .045, { k: .05 }); h.limb(H, [0, 1.075, -1.28], [0, 1.035, -1.56], .05, .03, { k: .04 }); h.ball('neck3', [0, .93, -1.1], [.16, .16, .14], { k: .08 });
  h.mirror(x => {
    h.ball(H, [.06 * x, 1.012, -1.655], [.04, .034, .045], { k: .022 }); h.cut.ball(H, [.074 * x, 1.022, -1.7], [.021, .016, .03]);                                  // nostrils
    h.limb(H, [.03 * x, 1.05, -1.47], [.1 * x, 1.095, -1.38], .026, .042, { k: .02 }); h.limb(H, [.1 * x, 1.095, -1.38], [.195 * x, 1.135, -1.2], .042, .026, { k: .02 });   // brows
    h.limb(H, [.075 * x, .992, -1.43], [.165 * x, 1.0, -1.28], .02, .024, { k: .02 }); h.ball(H, [.135 * x, .95, -1.22], [.07, .075, .12], { k: .05 });                    // lower lids, cheeks
    h.limb(H, [.075 * x, .905, -1.68], [.105 * x, .908, -1.5], .024, .027, { k: .02 }); h.limb(H, [.105 * x, .908, -1.5], [.155 * x, .945, -1.25], .027, .034, { k: .02 });   // lips
    h.cut.ball(H, [.155 * x, 1.045, -1.36], [.05, .046, .068]);
    for (let i = 0; i < 4; i++) h.ball(H, [(.052 + i * .003) * x, 1.044 - i * .008, -1.44 - i * .045], [.017, .014, .02], { k: .012 });                                     // bumps along the snout
  });
  h.cut.box(H, [0, .865, -1.48], [.078, .05, .19], .03);
  const j = kit.sculpt({ res: .0155, blend: .05, softness: .04, color: red });
  j.box(J, [0, .852, -1.42], [.088, .034, .2], .03, { k: .05 }); j.ball(J, [0, .845, -1.6], [.084, .048, .062], { k: .05 }); j.limb(J, [0, .825, -1.25], [0, .815, -1.58], .058, .035, { k: .06 });
  j.mirror(x => { j.limb(J, [.137 * x, .885, -1.2], [.102 * x, .868, -1.45], .046, .031, { k: .04 }); j.limb(J, [.102 * x, .868, -1.45], [.056 * x, .866, -1.625], .029, .026, { k: .03 }); j.ball(J, [.14 * x, .895, -1.19], [.05, .062, .065], { k: .04 }); });
  j.cut.box(J, [0, .905, -1.44], [.073, .034, .19], .025);
  const lining = (p, n, c, low) => { if (Math.abs(p.x) < .088 && p.z < -1.27 && p.z > -1.67 && (low ? n.y > .1 && p.y > .85 && p.y < .893 && Math.abs(p.x) < .072 : n.y < -.1 && p.y < .93 && Math.abs(p.x) < .08)) c.setRGB(.42, .1, .16); };
  h.paint((p, n, c) => { c.multiplyScalar(1.08 - smooth(.3, 1, n.y) * .2); lining(p, n, c, false); }); j.paint((p, n, c) => { lining(p, n, c, true); });

  // Lay the scale rows out along the spine, the legs and the head.
  const spine = [...NECK].reverse().concat([[0, .06, -.3, .42], [0, 0, .1, .37], [0, 0, .5, .32]], TAIL), charts = { spine: chart(spine, 18, [0, 1, 0]), head: chart([[0, .93, -1.78, .1], [0, .94, -1.5, .12], [0, .96, -1.2, .17], [0, .94, -1.0, .17]], 24, [0, 1, 0]) };
  for (const x of SIDES) { const n = side(x); charts['arm' + n] = chart([[.32 * x, .1, -.42, .13], [.45 * x, -.31, -.24, .1], [.42 * x, -.41, -.52, .07], [.42 * x, -.47, -.7, .06]], 12, [x, .3, 0]); charts['leg' + n] = chart([[.2 * x, .12, .55, .2], [.43 * x, -.3, .36, .13], [.42 * x, -.38, .74, .08], [.42 * x, -.5, 1.04, .07]], 14, [x, .3, 0]); }
  const names = kit.defs.map(d => d[0]), group = b => { const n = names[b], e = n.slice(-1); return /^(arm|fore|paw)/.test(n) ? 'arm' + e : /^(leg|shin|foot)/.test(n) ? 'leg' + e : 'spine'; };
  kit.add(mat.scales, layScales(raw, charts, group)); onHead(mat.scales, layScales(thin(h.geometry(), .0028), charts, () => 'head', true), layScales(thin(j.geometry(), .0028), charts, () => 'head', true));

  // Overlapping belly plates from the throat to the tail
  const tan = new THREE.Color('#e0a45c'), dusk = new THREE.Color('#b06a34'), plates = chart(spine, 24, [0, 1, 0]).axis, total = plates.length - 1;
  for (let i = 3; i < 34; i++) {
    const f = i / 35, a = plates[Math.round(f * total)], k = a.r, reach = 1.12 - smooth(.55, 1, f) * .1, path = [];
    for (let q = -4; q <= 4; q++) { const th = q / 4 * reach; path.push([Math.sin(th) * (k + .05), a.y - (a.u.y * Math.cos(th)) * (k + .05), a.z - a.u.z * Math.cos(th) * (k + .05)]); }
    kit.add(mat.belly, kit.band(skin, path, { width: .17 * lerp(1, .62, smooth(.55, 1, f)) * lerp(.8, 1, smooth(0, .3, f)), thick: .026, seg: 12, round: .3, profile: [[-.5, -.4], [-.2, .35], [.34, .95], [.48, .75], [.5, -.3]], color: (t, o, c) => c.copy(tan).lerp(dusk, Math.abs(t * 2 - 1) ** 3 * .6 + (o < -.1 ? .5 : 0)) }));
  }

  // Horns, spikes, claws: ringed gold
  const goldTone = (t, a, c) => c.set('#8a5418').lerp(new THREE.Color('#ffc860'), smooth(0, .45, t) * .9 + .1), rings = n => (t, a) => 1 + .09 * Math.max(0, Math.sin(t * n * TAU)) * (1 - t);
  const horn = (pts, bone, o = {}) => onHead(mat.gold, kit.tube(pts, { bone, seg: 14, sides: 8, color: goldTone, shape: rings(o.rings ?? 6), ...o }));
  const claw = (bone, p, d, l, w = .026) => { const e = new V(...d).normalize(), q = new V(...p); kit.add(mat.gold, kit.tube([[q.x - e.x * .015, q.y - e.y * .015, q.z - e.z * .015, w], [q.x + e.x * l * .5, q.y + e.y * l * .5 + l * .12, q.z + e.z * l * .5, w * .72], [q.x + e.x * l, q.y + e.y * l - l * .1, q.z + e.z * l, .001]], { bone, seg: 5, sides: 6, color: goldTone })); };
  // Flat pointed plates: the frill, the brows and the chin
  const thorn = (bone, p, d, l, w, o = {}) => onHead(mat.scales, kit.tube([[p[0], p[1], p[2], w], [p[0] + d[0] * l * .5, p[1] + d[1] * l * .45, p[2] + d[2] * l * .5, w * .95], [p[0] + d[0] * l, p[1] + d[1] * l * 1.08, p[2] + d[2] * l, .001]], { bone, seg: 4, sides: 5, flat: .4, color: (t, q, c) => c.setRGB(lerp(.55, 1.2, t), lerp(.5, 4.5, t * t), lerp(.5, 1.6, t * t)), ...o }));
  for (const x of SIDES) {
    const n = side(x);
    horn([[.085 * x, 1.09, -1.17, .06], [.15 * x, 1.22, -1.1, .052], [.225 * x, 1.33, -.98, .038], [.29 * x, 1.4, -.83, .02], [.31 * x, 1.49, -.72, .001]], H, { rings: 8, seg: 28, sides: 10 });
    horn([[.15 * x, 1.05, -1.12, .042], [.24 * x, 1.08, -1.02, .033], [.32 * x, 1.09, -.9, .017], [.36 * x, 1.13, -.82, .001]], H, { rings: 6 });
    horn([[.16 * x, .95, -1.16, .036], [.25 * x, .93, -1.08, .028], [.33 * x, .9, -.98, .014], [.37 * x, .91, -.91, .001]], H, { rings: 5 });
    horn([[.12 * x, .86, -1.2, .025], [.17 * x, .81, -1.12, .017], [.21 * x, .78, -1.03, .001]], J, { rings: 3, seg: 7, sides: 6 });
    for (const a of [-1, 0, 1]) { claw('paw' + n, [(.42 + a * .07) * x, -.475, -.725 + Math.abs(a) * .02], [a * .12 * x, -.45, -1], .1); claw('foot' + n, [(.42 + a * .072) * x, -.512, 1.06 - Math.abs(a) * .02], [a * .12 * x, -.6, .9], .115, .029); }
    for (const [a, l, w] of [[1.25, .17, .036], [.86, .21, .04], [.5, .2, .038], [.12, .2, .038], [-.22, .19, .036], [-.55, .16, .032], [-.9, .13, .028]]) { const c = Math.cos(a), e = Math.sin(a); thorn(H, [(.02 + .14 * c) * x, .965 + .125 * e, -1.14], [c * .62 * x, e * .55, .72], l, w); if (a > -.3) thorn(H, [(.02 + .125 * c) * x, .965 + .12 * e, -1.08], [c * .42 * x, e * .42, .85], l * 1.15, w * 1.1); }
    for (let i = 0; i < 5; i++) { const f = i / 4; thorn(H, [lerp(.075, .19, f) * x, lerp(1.1, 1.15, f), lerp(-1.42, -1.2, f)], [.35 * x, .75, .62], lerp(.05, .09, f), .02); }
    for (let i = 0; i < 4; i++) thorn(J, [lerp(.05, .12, i / 3) * x, lerp(.815, .845, i / 3), lerp(-1.58, -1.26, i / 3)], [.25 * x, -.6, .65], .07 + i * .012, .019);
  }
  // Spikes along the neck, back and tail
  const spike = (p, u, back, l, w, bone, add = kit.add.bind(kit)) => add(mat.gold, kit.tube([[p.x - u.x * .03, p.y - u.y * .03, p.z - u.z * .03, w], [p.x + u.x * l * .45 + back.x * l * .2, p.y + u.y * l * .45 + back.y * l * .2, p.z + u.z * l * .45 + back.z * l * .2, w * .78], [p.x + u.x * l * .8 + back.x * l * .95, p.y + u.y * l * .8 + back.y * l * .95, p.z + u.z * l * .8 + back.z * l * .95, .002]], { bone, seg: 6, sides: 8, flat: 2.7, up: [u.x, u.y, u.z], color: goldTone, shape: (t, a) => 1 + .1 * Math.cos(a * 4) }));
  const boneAt = z => { let best = 'hips', d = 9; for (const n of ['neck1', 'neck2', 'neck3', 'chest', 'root', 'hips', 'tail0', 'tail1', 'tail2', 'tail3', 'tail4']) { const e = Math.abs(kit.at[n].z + .05 - z); if (e < d) { d = e; best = n; } } return best; };
  for (let i = 1; i < 22; i++) {
    const a = plates[Math.round((i + .6) / 22.4 * total)], z = a.z; if (z > -.74 && z < .14 || z > .3 && z < .84 || z > 1.76) continue; const p = new V(0, a.y + a.u.y * a.r, a.z + a.u.z * a.r); skin.snap(p);
    const l = z < 0 ? .19 : lerp(.24, .1, smooth(.8, 1.7, z)); spike(p, a.u, a.t, l, l * .22, z < -1.0 ? 'neck3' : z < -.85 ? 'neck2' : boneAt(z));
  }
  for (const [z, y, l] of [[-1.34, 1.115, .1], [-1.24, 1.125, .15], [-1.12, 1.1, .18]]) spike(new V(0, y, z), new V(0, .9, .3).normalize(), new V(0, .1, 1), l, l * .2, H, onHead);
  // Spade at the end of the tail
  const end = TAIL[5];
  for (const x of SIDES) kit.add(mat.membrane, kit.tube([[0, end[1] - .01, end[2] - .02, .03], [.1 * x, end[1] + .03, end[2] + .03, .062], [.12 * x, end[1] + .06, end[2] + .16, .05], [.02 * x, end[1] + .1, end[2] + .34, .002]], { bone: 'tail5', seg: 10, sides: 8, flat: .28, up: [0, 1, .2], aux: t => [lerp(.25, .85, t), 0, t, .5] }));
  kit.add(mat.membrane, kit.tube([[0, end[1], end[2] - .02, .035], [0, end[1] + .04, end[2] + .1, .06], [0, end[1] + .12, end[2] + .4, .002]], { bone: 'tail5', seg: 8, sides: 8, flat: .4, up: [0, 1, .2], aux: t => [lerp(.2, .7, t), 0, t, .5] }));

  // Teeth, tongue and eyes
  const tooth = (x, y, z, l, up, bone) => onHead(mat.teeth, kit.tube([[x, y, z, l * .32], [x * 1.01, y + up * l * .5, z - .004, l * .24], [x * .99, y + up * l, z + .006, .001]], { bone, seg: 3, sides: 6, up: [0, 0, 1], color: '#eee3ca' }));
  for (const x of SIDES) {
    for (const [X, y, z, l] of [[.034, .9, -1.695, .03], [.068, .898, -1.685, .058], [.09, .898, -1.64, .036], [.097, .898, -1.585, .038], [.101, .898, -1.53, .05], [.108, .9, -1.47, .036], [.117, .908, -1.41, .034], [.128, .918, -1.35, .028]]) tooth(X * x, y, z, l, -1, H);
    for (const [X, z, l] of [[.03, -1.655, .032], [.062, -1.635, .052], [.083, -1.57, .032], [.092, -1.5, .038], [.098, -1.44, .03], [.106, -1.38, .026]]) tooth(X * x, .87, z, l, 1, J);
    onHead(mat.dragonEye, eyeBall(kit, H, [.107 * x, 1.043, -1.348], [.056, .054, .062], [0, -.98 * x, -.1 * x], x));
  }
  onHead(mat.teeth, kit.tube([[0, .866, -1.26, .05], [0, .883, -1.4, .052], [0, .873, -1.53, .042], [0, .885, -1.6, .012]], { bone: J, seg: 8, sides: 8, flat: .32, up: [0, 1, 0], color: '#c43a4a' }));

  for (const x of SIDES) buildWing(kit, mat, x);
  buildHarness(kit, mat, skin);
  return kit;
}

// Map a polyline to (rows along, columns around), so that scales follow the body and shrink with its thickness.
function chart(pts, columns, ref) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new V(p[0], p[1], p[2])), false, 'centripetal'), n = 140, axis = []; let rows = 0, prev = null; const R = new V(...ref);
  for (let i = 0; i <= n; i++) {
    const f = i / n, p = curve.getPoint(f), t = curve.getTangent(f), k = Math.min(f * (pts.length - 1), pts.length - 1.001), a = Math.floor(k), r = lerp(pts[a][3], pts[a + 1][3], k - a);
    p.r = r; p.t = t; p.u = R.clone().addScaledVector(t, -t.dot(R)).normalize(); p.s = t.clone().cross(p.u); if (prev) rows += p.distanceTo(prev) / ((r + prev.r) / 2) * columns / TAU / .72; p.rows = rows; axis.push(p); prev = p;
  }
  const at = p => { let best = 1e9, k = 0; for (let i = 0; i <= n; i++) { const d = axis[i].distanceToSquared(p); if (d < best) { best = d; k = i; } } const a = axis[k], d = p.clone().sub(a), along = d.dot(a.t), a2 = axis[clamp(k + (along > 0 ? 1 : -1), 0, n)], l = a2 === a ? 0 : Math.min(1, Math.abs(along) / a2.distanceTo(a)); return [lerp(a.rows, a2.rows, l), Math.atan2(d.dot(a.s), d.dot(a.u)) / TAU * columns]; };
  return { at, axis, columns };
}
// Give a sculpted geometry its scale coordinates. Vertices are split where two charts meet.
function layScales(g, charts, group, isHead) {
  const p = g.attributes.position, sw = g.attributes.skinWeight, si = g.attributes.skinIndex, cl = g.attributes.color, I = g.index.array, seen = new Map(), from = [], A = [], out = [], q = new V(), top = i => { let b = 0; for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, b)) b = k; return group(si.getComponent(i, b)); };
  const cache = new Map(), lay = (i, c) => { const k = i + c; if (!cache.has(k)) cache.set(k, charts[c].at(q.fromBufferAttribute(p, i))); return cache.get(k); };
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]], cs = v.map(top), c = cs[1] === cs[2] ? cs[1] : cs[0], N = charts[c].columns, w = v.map(i => lay(i, c)), hi = Math.max(w[0][1], w[1][1], w[2][1]);
    v.forEach((i, k) => {
      const wrap = hi - w[k][1] > N / 2 ? N : 0, key = i + c + wrap; let id = seen.get(key);
      if (id == null) { seen.set(key, id = from.length); from.push(i); q.fromBufferAttribute(p, i); const mouth = cl.getY(i) < .2 && isHead ? 1 : 0; A.push(w[k][0], w[k][1] + wrap, mouth ? 0 : isHead ? .55 * smooth(-1.62, -1.3, q.z) : 1, mouth); } out.push(id);
    });
  }
  const o = pick(g, from, out); o.setAttribute('aux', new THREE.Float32BufferAttribute(A, 4)); return o;
}
function eyeBall(kit, bone, pos, r, rot, x) {
  const g = new THREE.SphereGeometry(1, 16, 12), p = g.attributes.position, A = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) A.set([p.getZ(i) < 0 ? -p.getX(i) * -1 : Math.sign(p.getX(i)) * 1.2, p.getY(i), x, 0], i * 4);
  g.setAttribute('aux', new THREE.BufferAttribute(A, 4)); return kit.prim(g, { bone, pos, rot, scale: r });
}

function buildWing(kit, mat, x) {
  const n = side(x), pt = ([X, Z], y = 0) => [(WING[0] + X) * x, WING[1] + y, WING[2] + Z], dark = (t, a, c) => c.setRGB(.8, .7, .72);
  const rows = (k, c) => (t, a) => [t * k, a / TAU * c, .8, 0], bone = kit.tube.bind(kit);
  // Arm: one muscle from the shoulder over the elbow to the wrist
  const arm = [[...pt([-.14, .0], -.06), .15], [...pt([.03, .02]), .14], [...pt([.2, .07]), .105], [...pt(ELBOW), .088], [...pt([.6, .01]), .078], [...pt([.75, -.1]), .054], [...pt(WRIST), .066], [...pt([WRIST[0] + .03, WRIST[1] - .03]), .03]];
  kit.add(mat.scales, bone(arm, { bone: t => { const e = smooth(.34, .5, t), c = 1 - smooth(.02, .16, t), f = smooth(.82, .9, t); return [['chest', c], ['wing' + n, (1 - c) * (1 - e)], ['elbow' + n, e * (1 - f)], ['wrist' + n, f]].filter(q => q[1] > .001); }, seg: 24, sides: 12, color: dark, aux: rows(19, 14) }));
  // Gold claws on the wrist
  const gold = (t, a, c) => c.set('#8a5418').lerp(new THREE.Color('#ffc860'), smooth(0, .45, t)), w = pt(WRIST), out = .03 * x;
  kit.add(mat.gold, kit.tube([[w[0], w[1], w[2] + .02, .045], [w[0] + out, w[1] + .07, w[2] - .09, .036], [w[0] + out * 2.2, w[1] + .1, w[2] - .2, .02], [w[0] + out * 2.6, w[1] + .06, w[2] - .29, .001]], { bone: 'wrist' + n, seg: 12, sides: 8, color: gold, shape: t => 1 + .08 * Math.max(0, Math.sin(t * 5 * TAU)) }));
  kit.add(mat.gold, kit.tube([[w[0] - .04 * x, w[1] + .02, w[2] + .03, .032], [w[0] - .06 * x, w[1] + .11, w[2] - .02, .024], [w[0] - .05 * x, w[1] + .17, w[2] - .1, .001]], { bone: 'wrist' + n, seg: 6, sides: 7, color: gold }));
  // Fingers
  const joint = (k, s) => { const b = smooth(.3, .6, s); return [['fa' + k + n, 1 - b], ['fb' + k + n, b]]; };
  TIPS.forEach((_, k) => {
    const p = []; for (let i = 0; i <= 8; i++) { const s = i / 8 * .97; p.push([...pt(finger(k, s)), lerp(.05, .015, s) * (k ? .9 : 1.12) * (i === 4 ? 1.3 : 1)]); }
    kit.add(mat.scales, bone(p, { bone: t => joint(k, t), seg: 16, sides: 7, color: dark, aux: rows(26, 7) }));
    const a = pt(finger(k, .95)), b = pt(finger(k, 1.0)), d = [b[0] - a[0], 0, b[2] - a[2]], l = Math.hypot(d[0], d[2]) || 1, q = f => [a[0] + d[0] / l * f, a[1], a[2] + d[2] / l * f];
    kit.add(mat.gold, kit.tube([[...q(-.02), .019], [...q(.02), .025], [...q(.09), .017], [q(.18)[0], q(.18)[1] - .02, q(.18)[2] + .02, .001]], { bone: 'fb' + k + n, seg: 6, sides: 7, color: gold }));
  });
  // Skin between the fingers, and from the last finger to the body
  const bell = t => Math.sin(PI * t), panel = (at, bones, NS, NT, deep) => {
    const P = [], C = [], A = [], I = [], W = []; for (let i = 0; i <= NS; i++) for (let j = 0; j <= NT; j++) { const s = i / NS, t = j / NT, p = at(s, t), e = bell(t) ** .6, rim = smooth(1, .9, s); P.push(...pt(p, -.012 + e * smooth(0, .3, s) * (.07 * deep))); C.push(1, 1, 1); A.push((.12 + .8 * e * smooth(.02, .4, s)) * lerp(.35, 1, rim), e * smooth(0, .35, s) * deep, s, t); W.push(bones(s, t)); }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NT; j++) { const a = i * (NT + 1) + j, b = a + NT + 1; x > 0 ? I.push(a, a + 1, b, b, a + 1, b + 1) : I.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = kit._finish(P, C, A, I, i => W[i]), N = g.attributes.normal; if (N.getY(Math.floor(N.count / 2)) < 0) { for (let i = 0; i < N.array.length; i++) N.array[i] *= -1; const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; } kit.add(mat.membrane, g);
  };
  for (let k = 0; k < 3; k++) panel((s, t) => { const a = finger(k, s), b = finger(k + 1, s), f = 1 - .17 * bell(t) * s * s; return [WRIST[0] + (lerp(a[0], b[0], t) - WRIST[0]) * f, WRIST[1] + (lerp(a[1], b[1], t) - WRIST[1]) * f]; }, (s, t) => { const a = joint(k, s), b = joint(k + 1, s); return [[a[0][0], a[0][1] * (1 - t)], [a[1][0], a[1][1] * (1 - t)], [b[0][0], b[0][1] * t], [b[1][0], b[1][1] * t]]; }, 12, 10, 1);
  const lead = t => t < .5 ? [lerp(WRIST[0], ELBOW[0], t * 2), lerp(WRIST[1], ELBOW[1], t * 2)] : [lerp(ELBOW[0], -.04, t * 2 - 1), lerp(ELBOW[1], .02, t * 2 - 1)];
  panel((s, t) => { const a = lead(t), f = finger(3, s), b = [lerp(TIPS[3][0], -.03, t), lerp(TIPS[3][1], .66, t) - .24 * bell(t)], m = [lerp(a[0], b[0], s), lerp(a[1], b[1], s)], e = (1 - t) ** 3; return [lerp(m[0], f[0], e), lerp(m[1], f[1], e)]; },
    (s, t) => { const a = joint(3, s), f = (1 - t) * smooth(0, .25, s) + (t < .02 ? 1 : 0), arm = (1 - smooth(0, .6, s)) * (1 - f), up = smooth(.35, .65, t); return [[a[0][1] > .5 ? a[0][0] : a[1][0], f + 1e-4], ['elbow' + n, arm * (1 - up)], ['wing' + n, arm * up + (1 - f) * (1 - t) * .4], ['chest', (1 - f) * smooth(0, .6, s) * t]]; }, 14, 14, 1.3);
}

function buildHarness(kit, mat, skin) {
  const B = 'chest', leather = '#46302a', silver = '#b4bcc9', dark = '#343b4a', gold = '#d79a3c', strap = (t, o, c) => c.set(Math.abs(o) > .36 ? '#8e98a8' : '#4c5260');
  const loop = (z, y0, tilt = 0, f = 1) => { const p = []; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, c = Math.cos(a), k = Math.sin(a); p.push([k * .45 * f, y0 + c * .48 * f, z + tilt * c]); } return p; };
  // Armoured straps: two girths, and a yoke that meets at the chest gem
  kit.add(mat.metal, kit.band(skin, loop(-.06, 0, -.04), { width: .075, thick: .024, seg: 28, closed: true, color: strap }), kit.band(skin, loop(.68, -.02, .0, .72), { width: .055, thick: .02, seg: 22, closed: true, color: strap }));
  for (const x of SIDES) {
    kit.add(mat.metal, kit.band(skin, [[.2 * x, .5, -.62], [.34 * x, .28, -.68], [.29 * x, .05, -.78], [.13 * x, -.1, -.84], [0, -.13, -.84]], { width: .075, thick: .036, seg: 18, color: strap }), kit.band(skin, [[0, -.15, -.84], [.14 * x, -.28, -.7], [.27 * x, -.38, -.4], [.2 * x, -.45, -.1]], { width: .062, thick: .042, seg: 16, color: strap }));
    gem(kit, mat, skin, [.35 * x, .2, -.72], .05, B); gem(kit, mat, skin, [.3 * x, .2, .68], .034, 'hips');
  }
  gem(kit, mat, skin, [0, -.13, -.92], .085, B);

  // Saddle: a leather pad between two silver arches with gold edges, flank plates, seat, back rest and handlebars
  const pad = (z0, z1, reach, lift) => (u, v, o) => { const a = lerp(-reach, reach, v), z = lerp(z0, z1, u); o.set(Math.sin(a) * .36, .12 + Math.cos(a) * .42, z); skin.snap(o, _n); return o.addScaledVector(_n, lift); };
  kit.add(mat.leather, skin.follow(kit.sheet(pad(-.66, .02, 1.05, .022), 8, 14, { thick: .035, bone: B, color: (u, v, c) => c.set(v < .06 || v > .94 ? '#8a6a4a' : leather) })));
  const plate = [[-.5, -.5], [-.5, .75], [-.4, 1.1], [-.33, 1.0], [-.31, .62], [0, .74], [.31, .62], [.33, 1.0], [.4, 1.1], [.5, .75], [.5, -.5]], trim = (t, o, c) => c.set(Math.abs(o) > .315 ? gold : Math.abs((t * 9) % 1 - .5) > .46 ? dark : silver);
  const arch = (z, lean, reach) => { const p = []; for (let i = -5; i <= 5; i++) { const a = i / 5 * reach; p.push([Math.sin(a) * .46, .1 + Math.cos(a) * .46, z + lean * (1 - Math.cos(a))]); } return p; };
  kit.add(mat.metal, kit.band(skin, arch(.0, -.14, 1.5), { width: t => .13 + .05 * Math.sin(t * PI), thick: .055, seg: 28, round: .12, profile: plate, color: trim }), kit.band(skin, arch(-.66, .1, 1.1), { width: .09, thick: .05, seg: 20, round: .12, profile: plate, color: trim }));
  for (const x of SIDES) { kit.add(mat.metal, kit.band(skin, [[.3 * x, .4, -.34], [.4 * x, .26, -.34], [.45 * x, .08, -.34], [.45 * x, -.03, -.34]], { width: t => .2 - .05 * t, thick: .05, seg: 14, round: .5, profile: plate, color: (t, o, c) => c.set(Math.abs(o) > .315 ? gold : silver) })); gem(kit, mat, skin, [.45 * x, .16, -.34], .04, B, .03); }
  gem(kit, mat, skin, [0, .52, .0], .042, B, .028);
  const s = kit.sculpt({ res: .017, blend: .03, color: silver });
  s.ball(B, [0, .575, -.36], [.16, .06, .23], { color: leather }); s.cut.box(B, [0, .33, -.1], [.4, .12, .3]);
  s.box(B, [0, .61, -.66], [.085, .06, .05], .03, { rot: [-.5, 0, 0] }); s.box(B, [0, .65, -.67], [.04, .04, .055], .02, { rot: [-.5, 0, 0], color: dark }); s.mirror(x => { s.limb(B, [.05 * x, .63, -.68], [.18 * x, .7, -.7], .03, .024, { color: dark }); s.limb(B, [.18 * x, .7, -.7], [.38 * x, .695, -.62], .024, .018, { color: dark }); });
  kit.add(mat.metal, thin(s.geometry(), .002));
  for (const x of SIDES) { const [X, Y, Z] = GRIP; kit.add(mat.rubber, kit.tube([[(X - .055) * x, Y - .008, Z - .07, .021], [X * x, Y, Z, .024], [(X + .04) * x, Y + .004, Z + .07, .021]], { bone: B, seg: 8, sides: 8, up: [0, 0, 1], color: '#181a20' })); kit.add(mat.cyan, kit.tube([[(X + .041) * x, Y + .004, Z + .072, .023], [(X + .048) * x, Y + .005, Z + .086, .018]], { bone: B, seg: 1, sides: 8, up: [0, 0, 1] })); }
  // Curved back rest with a light strip that reads well from behind
  const wall = (a, v, o, d = 0) => { const h = .2 * Math.cos(a * .95) ** .7, R = .2 + d + v * .035; return o.set(Math.sin(a) * R, .52 + h * v, -.28 + Math.cos(a) * R); }, bar = []; for (let i = -4; i <= 4; i++) bar.push([...wall(i / 4 * .8, .55, new V(), .018).toArray(), .012]);
  kit.add(mat.metal, kit.sheet((u, v, o) => wall(lerp(-1.4, 1.4, u), v, o), 18, 7, { thick: .032, bone: B, color: (u, v, c) => c.set(v > .8 ? gold : Math.abs(u - .5) > .36 || v < .3 ? dark : silver) })); kit.add(mat.cyan, kit.tube(bar, { bone: B, seg: 12, sides: 6 }));

  // Corgi seat on the hips: a cushion in a silver and gold rim
  const oval = []; for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; oval.push([Math.sin(a) * .2, .35, .57 - Math.cos(a) * .25]); }
  kit.add(mat.metal, kit.band(skin, oval, { width: .075, thick: .06, seg: 34, closed: true, profile: [[-.5, -.5], [-.46, .5], [-.3, 1], [-.05, 1.1], [0, .8], [.35, .6], [.5, -.5]], color: (t, o, c) => c.set(o < -.02 ? silver : gold) }));
  const q = kit.sculpt({ res: .024, color: leather }); q.ball('hips', [0, .325, .57], [.17, .065, .22]); q.cut.ball('hips', [0, .56, .57], [.2, .19, .24]); kit.add(mat.leather, thin(q.geometry(), .002));
  gem(kit, mat, skin, [0, .33, .84], .032, 'hips', .03); for (const x of SIDES) gem(kit, mat, skin, [.2 * x, .3, .6], .022, 'hips', .045);
}
// A round cyan gem in a silver setting, pressed onto the surface.
function gem(kit, mat, skin, p, r, bone, lift = 0) {
  const o = new V(...p), n = new V(); skin.snap(o, n); const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), n)), rot = [e.x, e.y, e.z], up = d => [o.x + n.x * (d + lift), o.y + n.y * (d + lift), o.z + n.z * (d + lift)];
  kit.add(mat.metal, [kit.prim(new THREE.CylinderGeometry(r * 1.25, r * 1.5, .03, 18).rotateX(PI / 2), { bone, pos: up(.03), rot, color: '#5c6474' }), kit.prim(new THREE.TorusGeometry(r * 1.02, r * .22, 6, 16), { bone, pos: up(.047), rot, color: '#d4d8e0' })].map(skin.follow));
  kit.add(mat.gem, skin.follow(kit.prim(new THREE.SphereGeometry(r * .86, 14, 8), { bone, pos: up(.045), rot, scale: [1, 1, .55] })));
}

// ---------------------------------------------------------------- rider

const BELT = [[.02, .055, -.15], [.15, .045, -.09], [.2, .035, .05], [.27, .06, .18], [.37, .12, .29], [.5, .13, .4], [.62, .06, .55]];
function riderBones() {
  const b = [['hips', null, 0, 0, 0], ['spine', 'hips', 0, .1, 0], ['chest', 'spine', 0, .21, 0], ['neck', 'chest', 0, .35, .005], ['head', 'neck', 0, .41, .005], ['skirtB', 'hips', 0, .03, .1]];
  for (const x of SIDES) {
    const s = side(x); b.push(['arm' + s, 'chest', .16 * x, .295, 0], ['fore' + s, 'arm' + s, .285 * x, .18, 0], ['hand' + s, 'fore' + s, .405 * x, .07, 0], ['pad' + s, 'chest', .16 * x, .3, 0], ['thigh' + s, 'hips', .085 * x, -.03, 0], ['shin' + s, 'thigh' + s, .115 * x, -.27, -.005], ['foot' + s, 'shin' + s, .12 * x, -.47, 0], ['skirtF' + s, 'hips', .07 * x, .03, -.1], ['brow' + s, 'head', .08 * x, .69, -.19]);
    for (let i = 0; i < 6; i++) b.push(['belt' + i + s, i ? 'belt' + (i - 1) + s : 'hips', BELT[i][0] * x, BELT[i][1], BELT[i][2]]);
  }
  return b;
}

function buildRider(mat) {
  const kit = new Kit(riderBones()), H = 'head', r = rng(11);
  // Gi: jacket, sleeves and trousers in one soft piece of cloth, with folds
  const g = kit.sculpt({ res: .0165, blend: .05, softness: .035, color: '#ffffff' });
  g.ball('chest', [0, .245, .002], [.15, .115, .112]); g.ball('spine', [0, .12, 0], [.138, .13, .114], { k: .08 }); g.ball('hips', [0, -.01, .005], [.148, .1, .125], { k: .07 }); g.limb('chest', [-.11, .3, 0], [.11, .3, 0], .066, .066, { k: .05 });
  g.mirror(x => {
    const s = side(x), A = [.15 * x, .295, 0], E = [.285 * x, .18, 0]; g.limb('arm' + s, A, E, .07, .07, { k: .045 }); g.limb('fore' + s, E, [.326 * x, .142, 0], .072, .088, { k: .03 });
    g.limb('thigh' + s, [.085 * x, -.04, 0], [.115 * x, -.27, -.005], .098, .082, { k: .05 }); g.limb('shin' + s, [.115 * x, -.27, -.005], [.12 * x, -.37, 0], .086, .076, { k: .04 });
    // Folds
    for (const [b, p, q, w] of [['arm' + s, [.2 * x, .3, -.045], [.24 * x, .19, -.06], .013], ['arm' + s, [.23 * x, .285, -.02], [.28 * x, .2, -.065], .012], ['arm' + s, [.2 * x, .3, .045], [.25 * x, .18, .058], .013], ['arm' + s, [.24 * x, .27, .03], [.3 * x, .19, .06], .011], ['thigh' + s, [.04 * x, -.07, -.09], [.15 * x, -.15, -.085], .014], ['thigh' + s, [.05 * x, -.2, -.085], [.17 * x, -.235, -.06], .013], ['thigh' + s, [.05 * x, -.25, .07], [.17 * x, -.22, .055], .013], ['shin' + s, [.06 * x, -.3, .075], [.17 * x, -.33, .06], .012], ['shin' + s, [.06 * x, -.34, -.08], [.18 * x, -.31, -.055], .012], ['spine', [.13 * x, .2, .045], [.05 * x, .105, .1], .013], ['spine', [.14 * x, .15, .02], [.085 * x, .09, .09], .012], ['chest', [.11 * x, .3, .08], [.09 * x, .19, .1], .011], ['spine', [.13 * x, .19, -.04], [.08 * x, .1, -.1], .012]]) g.limb(b, p, q, w, w * .5, { k: .022 });
  });
  const cloth = thin(g.geometry(), .0024), body = kit.skin(g, cloth); kit.add(mat.gi, cloth);
  // Crossed collar
  const white = '#f4f4fb', collar = (x, h) => kit.add(mat.gi, kit.band(body, [[0, .355, .09], [.07 * x, .358, .055], [.085 * x, .335, -.02], [.05 * x, .27, -.11], [-.02 * x, .18, -.13], [-.07 * x, .09, -.12]], { width: .042, thick: h, seg: 30, color: white })); collar(-1, .013); collar(1, .02);
  // Jacket tails, split at the sides
  const flap = (a0, a1, bone, len, flare) => kit.add(mat.gi, kit.sheet((u, v, o) => { const a = lerp(a0, a1, u), k = 1 + flare * v; return o.set(Math.sin(a) * .158 * k, .055 - len * v, Math.cos(a) * .138 * k + .003); }, 14, 8, { thick: .014, color: (u, v, c) => c.set(v > .86 ? '#e4e4f0' : '#ffffff'), bone: (u, v) => [['hips', 1 - smooth(0, .35, v)], [bone, smooth(0, .35, v) + 1e-3]] }));
  flap(-1.25, 1.25, 'skirtB', .2, .34); flap(1.75, 3.1, 'skirtFR', .17, .2); flap(-3.35, -1.75, 'skirtFL', .17, .22);
  // Belt: purple with a white stripe, a knot, and two long flying ends
  const purple = '#5a1fc0', stripe = [[-.5, -.5], [-.5, .6], [-.42, 1], [-.13, 1], [-.11, 1.05], [0, 1.1], [.11, 1.05], [.13, 1], [.42, 1], [.5, .6], [.5, -.5]], band = (t, o, c) => c.set(Math.abs(o) < .12 ? '#ececf4' : purple), ring = []; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; ring.push([Math.sin(a) * .16, .055 + Math.cos(a) * .006, Math.cos(a) * .14]); }
  kit.add(mat.belt, kit.band(body, ring, { width: .072, thick: .03, seg: 30, closed: true, profile: stripe, color: band }));
  const knot = kit.sculpt({ res: .012, blend: .02, color: purple }); knot.box('hips', [0, .055, -.155], [.036, .032, .026], .018); knot.limb('hips', [-.045, .04, -.15], [.045, .07, -.15], .024, .024, { k: .012 }); kit.add(mat.belt, thin(knot.geometry(), .0015));
  for (const x of SIDES) {
    const path = new THREE.CatmullRomCurve3(BELT.map(p => new V(p[0] * x, p[1] + (x < 0 ? .0 : .012), p[2]))), n = 6, len = x > 0 ? 1 : .9;
    kit.add(mat.belt, kit.sheet((u, v, o) => { path.getPoint(u * len, o); const w = lerp(.05, .1, smooth(0, .55, u)); o.y += (v - .5) * w; o.x += (v - .5) * .02 * x; if (u > .999) o.z += (v - .5) * .03; return o; }, 24, 9, { thick: .011, color: (u, v, c) => c.set(Math.abs(v - .5) < .12 ? '#ececf4' : purple), bone: u => { const f = u * len * 6, i = Math.min(5, Math.floor(f)), k = smooth(0, 1, f - i); return i < 5 ? [['belt' + i + side(x), 1 - k], ['belt' + (i + 1) + side(x), k]] : [['belt5' + side(x), 1]]; } }));
  }

  // Head
  const h = kit.sculpt({ res: .0135, blend: .06, softness: .03, color: '#ffffff' });
  h.ball(H, [0, .665, .012], [.198, .19, .195]); h.ball(H, [0, .565, -.028], [.178, .13, .165], { k: .09 }); h.ball(H, [0, .47, -.1], [.062, .042, .055], { k: .08 }); h.limb('neck', [0, .3, .012], [0, .45, .012], .066, .066, { k: .04 }); h.ball('chest', [0, .322, -.052], [.052, .05, .058], { k: .03 }); h.ball(H, [0, .572, -.198], [.024, .02, .026], { k: .03 });
  h.mirror(x => { h.ball(H, [.095 * x, .54, -.1], [.085, .075, .085], { k: .06 }); h.ball(H, [.212 * x, .585, .03], [.032, .066, .05], { k: .02, rot: [0, .45 * x, -.16 * x] }); h.cut.ball(H, [.24 * x, .588, .012], [.016, .042, .03], { rot: [0, .45 * x, -.16 * x] }); h.cut.ball(H, [.08 * x, .612, -.215], [.055, .05, .03]); });
  h.paint((p, n, c) => { const k = Math.exp(-((Math.abs(p.x) - .115) ** 2 + (p.y - .53) ** 2) / .0016) * smooth(.05, -.1, p.z); c.lerp(new THREE.Color(1.05, .6, .52), k * .55); if (Math.abs(p.x) > .205) c.lerp(new THREE.Color(1.05, .72, .64), .4); const nose = Math.exp(-(p.x ** 2 + (p.y - .57) ** 2) / .0006) * smooth(-.19, -.21, p.z); c.lerp(new THREE.Color(1.05, .76, .68), nose * .5); });
  // Fists: bare fingers in dark gloves
  h.mirror(x => { const s = 'hand' + side(x), at = (a, b, z) => [(.405 + .735 * a - .678 * b) * x, .07 - .678 * a - .735 * b, z]; for (let i = 0; i < 4; i++) { const z = -.04 + i * .027; h.limb(s, at(.092, -.012, z), at(.104, .03, z), .017, .0165, { k: .008 }); h.limb(s, at(.104, .03, z), at(.066, .046, z), .0165, .015, { k: .008 }); } h.limb(s, at(.045, .01, -.058), at(.088, .036, -.055), .02, .017, { k: .012 }); });
  const face = thin(h.geometry(), .0012), faceSkin = kit.skin(h, face); kit.add(mat.skin, face);
  for (const x of SIDES) {
    kit.add(mat.eye, eyeBall(kit, H, [.08 * x, .612, -.144], [.055, .058, .048], [.06, -.24 * x, 0], x));
    kit.add(mat.hair, skinTo(kit.band(faceSkin, [[.026 * x, .677, -.2], [.06 * x, .696, -.2], [.1 * x, .706, -.18], [.145 * x, .688, -.15]], { width: t => lerp(.036, .01, smooth(.45, 1, t)), thick: .013, seg: 16, profile: CORD, round: .3, color: '#7d6a62' }), kit, 'brow' + side(x)));
  }
  const patch = [], pc = [], pa = [], pi = [], q = new V(), NX = 16, NY = 10; for (let i = 0; i <= NX; i++) for (let k = 0; k <= NY; k++) { const X = i / NX * 2 - 1, Y = k / NY * 2 - 1; q.set(X * .075, .507 + Y * .036, -.22); for (let e = 0; e < 40; e++) { const d = h._field(h.prims, q.x, q.y, q.z); if (d < 4e-4) break; q.z += d * .8; } patch.push(q.x, q.y, q.z - .0022); pc.push(1, 1, 1); pa.push(X, Y, 0, 0); if (i && k) { const a = (i - 1) * (NY + 1) + k - 1, b = a + NY + 1; pi.push(a, a + 1, b, b, a + 1, b + 1); } }
  kit.add(mat.mouth, kit._finish(patch, pc, pa, pi, () => [[H, 1]]));
  buildHair(kit, mat, r); buildArmour(kit, mat, body);

  // Glowing emblem on his back
  const ep = [], eu = [], ei = [], E = 14; for (let i = 0; i <= E; i++) for (let k = 0; k <= E; k++) { const u = i / E, v = k / E; q.set((u - .5) * .235, .222 + (v - .5) * .235, .2); for (let e = 0; e < 40; e++) { const d = g._field(g.prims, q.x, q.y, q.z); if (d < 4e-4) break; q.z -= d * .8; } ep.push(q.x, q.y, q.z + .003); eu.push(u, v); if (i && k) { const a = (i - 1) * (E + 1) + k - 1, b = a + E + 1; ei.push(a, b, a + 1, b, b + 1, a + 1); } }
  const eg = kit._finish(ep, ep.map(() => 1), null, ei); eg.setAttribute('uv', new THREE.Float32BufferAttribute(eu, 2)); kit.add(mat.emblem, body.follow(eg));
  return kit;
}
const skinTo = (g, kit, bone) => kit.weigh(g, () => [[bone, 1]]);

function buildHair(kit, mat, r) {
  const H = 'head', C = new V(0, .672, .02), cap = kit.sculpt({ res: .02, blend: .05, color: '#77696a' });
  cap.ball(H, [0, .69, .028], [.212, .2, .205]); cap.ball(H, [0, .6, .09], [.17, .13, .13], { k: .06 }); cap.cut.box(H, [0, .56, -.16], [.3, .17, .2], .05); cap.cut.box(H, [0, .5, 0], [.3, .06, .3], .03);
  kit.add(mat.hair, thin(cap.geometry(), .004));
  // A point over the scalp. around: 0 = front, PI = back; up: 0 = ears, PI/2 = top; o = distance from the skin.
  const on = (a, u, o) => new V(C.x + Math.sin(a) * Math.cos(u) * (.2 + o), C.y + Math.sin(u) * (.195 + o), C.z - Math.cos(a) * Math.cos(u) * (.195 + o));
  const lock = (pts, w, flat = .5) => { const tone = r.range(.82, 1.15), id = r(); kit.add(mat.hair, kit.tube(pts.map((p, i) => [p.x, p.y, p.z, w[i]]), { bone: H, seg: 6, sides: 7, flat, up: [pts[0].x - C.x, pts[0].y - C.y, pts[0].z - C.z], shape: (t, a) => 1 + .07 * Math.cos(a * 4), color: (t, a, c) => c.setScalar(tone * lerp(.72, 1.22, smooth(.1, .9, t))), aux: t => [t * t, id, 0, 0] })); };
  // Back and sides in four rows, the upper ones lying over the lower ones. No two locks are alike.
  for (const [n, u0, u1, a0, a1, lift] of [[8, .1, -.66, 1.75, 4.53, .03], [9, .5, -.34, 1.5, 4.78, .05], [9, .9, .02, 1.25, 5.03, .065], [7, 1.2, .4, 1.0, 5.28, .085]]) for (let i = 0; i < n; i++) {
    const a = lerp(a0, a1, (i + .5) / n) + r.range(-.12, .12), k = r.range(-.22, .22), e = r.range(.7, 1.3), w = r.range(.85, 1.25), end = u1 + r.range(-.12, .14);
    lock([on(a, u0, -.005), on(a + k * .3, lerp(u0, end, .4), .022), on(a + k, lerp(u0, end, .75), .03 + lift * .3), on(a + k * 2.2, end - .05, lift * e + .015)], [.036 * w, .06 * w, .044 * w, .002]);
  }
  // Tousled top: thick tufts fan out from the crown, swept to one side, with tips that kick up
  const crown = new V(.02, .97, .24).normalize(), e1 = new V(1, 0, 0).addScaledVector(crown, -crown.x).normalize(), e2 = crown.clone().cross(e1);
  for (let i = 0; i < 12; i++) {
    const l = r.range(.85, 1.2), turn = i / 12 * TAU + r.range(-.2, .2), q = (d, o) => { const a = turn + d * .5, p = crown.clone().multiplyScalar(Math.cos(d)).addScaledVector(e1, Math.cos(a) * Math.sin(d)).addScaledVector(e2, Math.sin(a) * Math.sin(d)); return new V(p.x * (.205 + o), p.y * (.2 + o), p.z * (.2 + o)).add(C); };
    lock([q(.06, .0), q(.36 * l, .045), q(.7 * l, .06), q(1.05 * l, .085 + r.range(0, .055))], [.036, .066, .054, .002], .55);
  }
  for (let i = 0; i < 9; i++) { const x = (i % 3 - 1) * .075 + r.range(-.02, .02), z = (Math.floor(i / 3) - 1) * .075 + .01, b = new V(x, .872 - x * x * 1.6 - z * z, z), l = r.range(.85, 1.3), out = x * .5 + .03; lock([b, b.clone().add(new V(out * .3, .045 * l, .006)), b.clone().add(new V(out * .8, .085 * l, .03 * l)), b.clone().add(new V(out * 1.5, .105 * l, .078 * l))], [.04, .054, .038, .002], .6); }
  // Straight fringe across the forehead
  for (let i = 0; i < 9; i++) { const f = (i + .5) / 9 * 2 - 1, a = f * .86, d = r.range(-.012, .012); lock([on(a * .7, 1.2, .015), on(a * .9, .72, .046), on(a, .37, .031), on(a * 1.02, .19 + d - Math.abs(f) * .06, .018)], [.032, .042, .038, .019], .42); }
  for (const x of SIDES) lock([on(1.02 * x, .7, .012), on(1.16 * x, .3, .022), on(1.22 * x, -.08, .016), on(1.24 * x, -.36, .008)], [.03, .042, .032, .004]);
}

function buildArmour(kit, mat, body) {
  const steel = '#aeb6c4', bright = '#d3d9e2', dark = '#323a4a', s = kit.sculpt({ res: .0135, blend: .014, softness: .02, color: steel }), k = kit.sculpt({ res: .015, blend: .02, softness: .02, color: '#1d2028' });
  const cell = (w, h, d, bone, pos, rot = [0, 0, 0]) => kit.add(mat.cyan, kit.prim(new THREE.RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * .4), { bone, pos, rot }));
  for (const x of SIDES) {
    const n = side(x), D = [.735 * x, -.678, 0], U = [.678 * x, .735, 0], A = [.285 * x, .18], at = (a, u, z) => [A[0] + D[0] * a + U[0] * u, A[1] + D[1] * a + U[1] * u, z], rot = [0, 0, -.7454 * x];
    // Gauntlet: dark sleeve under a silver shell, with big energy cells on the outside
    const F = 'fore' + n, K = 'hand' + n; k.limb(F, at(.05, 0, 0), at(.175, 0, 0), .06, .052, { k: .01 }); s.limb(F, at(.084, 0, 0), at(.148, 0, 0), .079, .069, { k: .01 });
    s.ring(F, at(.083, 0, 0), D, .073, .015, { k: .006, color: bright }); s.ring(F, at(.166, 0, 0), D, .062, .013, { k: .006, color: bright }); s.box(F, at(.112, .072, 0), [.056, .018, .046], .012, { rot, color: dark, k: .006 }); for (const z of [-1, 1]) s.box(F, at(.115, .022, .064 * z), [.046, .032, .016], .01, { rot, color: dark, k: .006 });
    cell(.042, .02, .066, F, at(.088, .087, 0), rot); cell(.042, .02, .06, F, at(.137, .087, 0), rot); for (const z of [-1, 1]) cell(.076, .038, .016, F, at(.115, .024, .076 * z), rot);
    // Glove with a knuckle plate
    k.ball(K, at(.213, .0, 0), [.05, .05, .056], { k: .02 }); s.box(K, at(.225, .046, 0), [.032, .012, .042], .01, { rot, color: bright });
    // Shoulder pad: a silver plate over two darker ones, with a raised collar edge and a lens
    const P = 'pad' + n, tilt = [0, 0, -.42 * x]; s.box(P, [.205 * x, .34, 0], [.078, .04, .092], .034, { k: .006, rot: tilt }); s.box(P, [.262 * x, .294, 0], [.026, .05, .084], .022, { k: .004, color: dark, rot: [0, 0, -.12 * x] }); s.box(P, [.272 * x, .248, 0], [.02, .036, .072], .018, { k: .004, rot: [0, 0, .1 * x] });
    s.cut.ball(P, [.17 * x, .27, 0], [.088, .078, .082]); s.limb(P, [.142 * x, .388, -.066], [.142 * x, .388, .066], .013, .013, { k: .008, color: bright }); for (const z of [-1, 1]) s.limb(P, [.142 * x, .388, .066 * z], [.262 * x, .335, .084 * z], .013, .011, { k: .008, color: bright });
    kit.add(mat.metal, kit.prim(new THREE.TorusGeometry(.031, .008, 6, 18), { bone: P, pos: [.222 * x, .375, 0], rot: [-PI / 2, .42 * x, 0], color: dark })); kit.add(mat.cyan, kit.prim(new THREE.SphereGeometry(.029, 12, 8), { bone: P, pos: [.22 * x, .371, 0], rot: tilt, scale: [1, .5, 1] }));
    // Boot: flared shin guard, ankle, toe cap, rounded sole
    const T = 'shin' + n, B = 'foot' + n, X = .12 * x; k.limb(T, [X, -.38, 0], [X, -.48, .0], .066, .06, { k: .02 }); s.limb(T, [X, -.37, -.006], [X, -.455, -.004], .096, .076, { k: .008 }); s.cut.ball(T, [X, -.3, 0], [.088, .07, .088], { k: .006 }); s.ring(T, [X, -.342, -.006], [0, 1, -.12], .096, .012, { k: .006, color: bright }); s.box(T, [X, -.41, -.09], [.03, .048, .014], .01, { color: dark, k: .006 });
    k.ball(B, [X, -.5, -.02], [.064, .05, .088], { k: .03 }); s.ball(B, [X, -.503, -.08], [.068, .047, .068], { k: .01 }); s.ball(B, [X, -.495, .042], [.06, .044, .045], { k: .01, color: dark }); k.ball(B, [X, -.546, -.082], [.069, .022, .075], { k: .02 }); k.ball(B, [X, -.546, .03], [.058, .022, .062], { k: .03 }); s.ball(B, [X + .064 * x, -.465, 0], [.012, .026, .026], { k: .004, color: bright });
    cell(.016, .066, .012, T, [X, -.41, -.106]); cell(.056, .02, .014, B, [X, -.495, .087]); cell(.05, .018, .012, T, [X, -.41, .073]);
  }
  // Small chest piece with the glowing core, held by two thin straps
  s.ball('chest', [0, .225, -.118], [.062, .056, .026], { k: .01 }); s.box('chest', [0, .175, -.118], [.03, .02, .016], .01, { color: dark }); s.mirror(x => { s.box('chest', [.062 * x, .238, -.107], [.026, .02, .014], .01, { color: dark, rot: [0, -.35 * x, .3 * x] }); });
  for (const x of SIDES) kit.add(mat.rubber, kit.band(body, [[.07 * x, .24, -.12], [.11 * x, .3, -.085], [.115 * x, .36, 0], [.1 * x, .345, .075]], { width: .026, thick: .012, seg: 10, color: '#2c313c' }));
  kit.add(mat.metal, kit.prim(new THREE.TorusGeometry(.034, .008, 6, 20), { bone: 'chest', pos: [0, .228, -.143], color: bright })); kit.add(mat.cyan, kit.prim(new THREE.SphereGeometry(.03, 14, 8), { bone: 'chest', pos: [0, .228, -.14], scale: [1, 1, .5] }));
  kit.add(mat.metal, thin(s.geometry(), .0018)); kit.add(mat.rubber, thin(k.geometry(), .002));
}

// A coiled dragon, drawn once: a tapering body with fins, a horned head and a flame tail.
function emblemTexture() {
  return canvasTexture(256, (c, n) => {
    c.clearRect(0, 0, n, n); c.scale(n * .92, n * .92); c.translate(.045, .045); c.lineJoin = 'round';
    for (const [ink, edge] of [['#000', .05], ['#f00', 0]]) { c.fillStyle = c.strokeStyle = ink; c.lineWidth = edge; drawEmblem(c, edge); }
  });
}
function drawEmblem(c, edge) {
  const path = new THREE.CatmullRomCurve3([[.36, .27], [.52, .2], [.7, .25], [.76, .4], [.62, .5], [.42, .52], [.3, .62], [.36, .77], [.54, .82], [.7, .76], [.8, .82], [.9, .74]].map(p => new V(...p, 0))), P = [], N = 120, poly = p => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); if (edge) c.stroke(); };
  const width = t => lerp(.05, .074, Math.sin(PI * clamp(t * 1.5))) * (1 - smooth(.5, 1, t) * .86);
  for (let i = 0; i <= N; i++) { const t = i / N, p = path.getPoint(t), d = path.getTangent(t); P.push([p.x, p.y, d.x, d.y, width(t)]); c.beginPath(); c.arc(p.x, p.y, width(t) + edge / 2, 0, TAU); c.fill(); }
  for (let i = 8; i < N - 4; i += 7) { const [x, y, dx, dy, w] = P[i], s = i < 60 ? 1 : -1, nx = dy * s, ny = -dx * s, l = w + .055; poly([[x + nx * w * .8 - dx * .025, y + ny * w * .8 - dy * .025], [x + nx * l + dx * .035, y + ny * l + dy * .035], [x + nx * w * .8 + dx * .03, y + ny * w * .8 + dy * .03]]); }
  // Head: jaws, horns, beard
  poly([[.42, .19], [.3, .15], [.2, .2], [.07, .23], [.06, .28], [.2, .29], [.1, .35], [.14, .39], [.26, .37], [.36, .35], [.44, .3]]); poly([[.28, .17], [.24, .06], [.12, .01], [.19, .09], [.21, .19]]); poly([[.38, .18], [.38, .06], [.28, .0], [.32, .08], [.3, .17]]); poly([[.3, .34], [.26, .45], [.36, .42], [.4, .33]]);
  // Legs with claws, tail flame
  for (const [x, y, a] of [[.72, .36, -.1], [.32, .58, 3.0], [.52, .84, 1.5]]) { const q = (r, b) => [x + Math.cos(a + b) * r, y + Math.sin(a + b) * r]; poly([q(.03, -1.6), q(.13, -.25), q(.2, -.42), q(.16, -.1), q(.21, .02), q(.15, .15), q(.18, .42), q(.11, .3), q(.03, 1.6)]); }
  poly([[.86, .76], [.99, .66], [.93, .76], [.99, .82], [.88, .8]]);
  c.fillStyle = '#000'; c.beginPath(); c.ellipse(.235, .235, .022, .013, -.3, 0, TAU); c.fill();
}

// ---------------------------------------------------------------- poses

// Hand and foot targets are in the rider's own space (metres, hips at 0). Rotations in radians; -x leans forward.
const grip = [GRIP[0] - SADDLE[0], GRIP[1] - SADDLE[1] + .035, GRIP[2] - SADDLE[2] + .03];
const POSE = {
  ride:    { hips: [-.2, 0, 0], spine: [-.3, 0, 0], chest: [-.24, 0, 0], head: [.56, 0, 0], handR: grip, handL: [-grip[0], grip[1], grip[2]], footR: [.31, -.29, .06], footL: [-.31, -.29, .06], elbow: [.6, .6, .8], knee: [.7, .25, -.7] },
  fire:    { hips: [-.05, 0, 0], spine: [-.1, 0, 0], chest: [-.08, 0, 0], head: [.12, 0, 0], handR: [.15, .33, -.4], handL: [-.15, .33, -.4], footR: [.31, -.29, .06], footL: [-.31, -.29, .06], elbow: [1, .15, .3], knee: [.7, .25, -.7] },
  charge:  { hips: [.02, -.35, 0], spine: [-.1, -.45, 0], chest: [-.04, -.45, 0], head: [-.02, .95, 0], handR: [.27, .16, -.08], handL: [.25, .16, -.12], footR: [.31, -.29, .06], footL: [-.31, -.29, .06], elbow: [1, .25, .5], knee: [.7, .25, -.7] },
  release: { hips: [-.2, 0, 0], spine: [-.22, 0, 0], chest: [-.2, 0, 0], head: [.42, 0, 0], handR: [.06, .3, -.52], handL: [-.06, .3, -.52], footR: [.32, -.27, .1], footL: [-.32, -.27, .1], elbow: [.8, -.5, .3], knee: [.7, .25, -.7] },
  cheer:   { hips: [.06, 0, 0], spine: [.05, 0, 0], chest: [.12, 0, 0], head: [.2, 0, 0], handR: [.3, .6, -.03], handL: [-.3, .6, -.03], footR: [.31, -.29, .02], footL: [-.31, -.29, .02], elbow: [1, 0, -.1], knee: [.7, .25, -.7] },
  proud:   { hips: [0, 0, 0], spine: [0, 0, 0], chest: [.05, 0, 0], head: [0, 0, 0], handR: [.2, .05, -.06], handL: [-.2, .05, -.06], footR: [.31, -.29, 0], footL: [-.31, -.29, 0], elbow: [1, .1, .35], knee: [.7, .25, -.7] },
  wave:    { hips: [0, 0, 0], spine: [0, 0, .04], chest: [.05, 0, .06], head: [.03, 0, .1], handR: [.38, .52, -.08], handL: [-.2, .05, -.06], footR: [.31, -.29, 0], footL: [-.31, -.29, 0], elbow: [1, -.4, .1], knee: [.7, .25, -.7] },
  rest:    { hips: [-.2, 0, 0], spine: [-.3, 0, 0], chest: [-.25, 0, 0], head: [.1, 0, .12], handR: grip, handL: [-grip[0], grip[1], grip[2]], footR: [.3, -.29, .02], footL: [-.3, -.29, .02], elbow: [.7, -.6, .2], knee: [.7, .25, -.7] },
  leap:    { hips: [-.2, 0, 0], spine: [-.45, 0, 0], chest: [-.35, 0, 0], head: [-.25, 0, 0], handR: [.15, .02, -.26], handL: [-.15, .02, -.26], footR: [.09, -.17, -.17], footL: [-.09, -.17, -.17], elbow: [1, 0, .2], knee: [.15, .8, -.6] },
  strike:  { hips: [.35, .75, .12], spine: [.05, .25, 0], chest: [.05, .3, 0], head: [-.2, -1.1, -.1], handR: [.3, .14, .12], handL: [-.02, .27, -.24], footR: [.33, .03, -.31], footL: [-.02, -.17, -.05], elbow: [.6, -.7, .4], knee: [.1, .6, -.8] },
  back:    { hips: [.15, 0, 0], spine: [.22, 0, 0], chest: [.25, 0, 0], head: [.3, 0, 0], handR: [.3, .48, .05], handL: [-.3, .48, .05], footR: [.12, -.38, .16], footL: [-.12, -.38, .16], elbow: [1, .1, .1], knee: [.2, .1, -1] },
};
const KEYS = Object.keys(POSE.ride), packed = {}; let SIZE = 0; const SLOT = {};
for (const k of KEYS) { SLOT[k] = SIZE; SIZE += 3; }
for (const n in POSE) packed[n] = Float32Array.from(KEYS.flatMap(k => POSE[n][k]));

// ---------------------------------------------------------------- the hero

export function createPreston() {
  const heat = uniform(0), billow = uniform(.05), wingLook = { dark: uniform(new THREE.Color('#7a0c08')), hot: uniform(new THREE.Color('#ff6a14')) };
  const mat = {
    scales: scaleMaterial(heat), membrane: membraneMaterial(wingLook, billow),
    belly: pbr('membrane', { vertexColors: true, roughness: .5, rim: .2 }), gold: pbr('gold', { vertexColors: true, roughness: .3, color: '#f0b45a' }), leather: pbr('leather', { vertexColors: true, rim: .15 }),
    metal: pbr('metal', { vertexColors: true, roughness: .26, rim: .25 }), rubber: pbr('rubber', { vertexColors: true, roughness: .6 }), cyan: glow('#12b4ff', 2.6), gem: pbr('plastic', { color: '#0a9fd0', emissive: '#0cc4ff', emissiveIntensity: .9, roughness: .12, coat: 1 }), teeth: pbr('plastic', { vertexColors: true, roughness: .3 }),
    dragonEye: eyeMaterial({ iris: '#ffa414', dark: '#b03c00', white: '#ffd27a', lid: '#7c0d0a', line: '#1c0504', slit: 3.4, size: .78, glowAmount: 1.1, tilt: .34, open: .62 }),
    skin: pbr('skin', { vertexColors: true, color: '#edb08c', rim: .12, vary: .05, cavity: 0, bump: .5 }), gi: pbr('fabric', { vertexColors: true, color: '#d9d9e0', rim: .12 }), belt: pbr('fabric', { vertexColors: true, rim: .15, roughness: .7 }), hair: pbr('hair', { vertexColors: true, color: '#3a261d', rim: .06, sheen: 0, coat: .15, roughness: .48 }),
    eye: eyeMaterial({ iris: '#7a3f16', dark: '#1e0b04', lid: '#d99c78', tilt: .16, open: .8 }), mouth: mouthMaterial(),
  };
  { const p = mat.cyan.userData.power, face = pow(saturate(dot(normalView, positionViewDirection)), 1.6); mat.cyan.colorNode = vec4(mix(vec3(0, .1, .75), vec3(.02, .62, 1).mul(p), face), 1); }
  const sway = uniform(0); mat.hair.positionNode = positionLocal.add(vec3(sin(G.time.mul(8).add(aux.y.mul(17))).mul(.006), sin(G.time.mul(11).add(aux.y.mul(29))).mul(.009), sway.mul(.03)).mul(aux.x));
  const art = emblemTexture(), emblemGlow = uniform(1.6); mat.emblem = pbr('fabric', { colorNode: mix(vec3(.004, .015, .08), vec3(0, .12, .5), texture(art, uv()).r), rim: 0, emissive: vec3(0, .42, 1).mul(texture(art, uv()).r).mul(emblemGlow) });
  mat.emblem.opacityNode = texture(art, uv()).a; mat.emblem.alphaTest = .5; mat.emblem.userData.noShadow = true;

  const group = new THREE.Group(), mount = new THREE.Group(); group.add(mount); group.name = 'preston';
  const dragon = buildDragon(mat); dragon.build(mount); const D = dragon.bones;
  const saddle = dragon.mark('chest', ...SADDLE), pupSeat = dragon.mark('hips', 0, .37, .6);
  const rider = new THREE.Group(), body = new THREE.Group(); rider.add(body); saddle.add(rider);
  const boy = buildRider(mat); boy.build(body); const R = boy.bones;
  const anchors = { muzzle: new THREE.Object3D(), mouth: dragon.mark('head', ...headPoint(0, .88, -1.74)), handR: boy.mark('handR', .47, .01, 0), handL: boy.mark('handL', -.47, .01, 0), tail: dragon.mark('tail5', 0, TAIL[5][1] + .1, TAIL[5][2] + .3) }; body.add(anchors.muzzle);
  const throat = new THREE.Mesh(new THREE.SphereGeometry(.085, 16, 12), glow('#ff7a18', 7)); throat.position.set(...headPoint(0, .895, -1.33)).sub(dragon.at.head); throat.scale.setScalar(.001); throat.visible = false; D.head.add(throat);
  const limbs = { armR: new Limb(boy, 'armR', 'foreR', 'handR', [0, 0, 1]), armL: new Limb(boy, 'armL', 'foreL', 'handL', [0, 0, 1]), legR: new Limb(boy, 'thighR', 'shinR', 'footR', [0, 0, -1]), legL: new Limb(boy, 'thighL', 'shinL', 'footL', [0, 0, -1]) };
  const flashes = Object.values(mat).map(m => m.userData.flash).filter(Boolean), eyes = [mat.eye.userData.eye, mat.dragonEye.userData.eye], mouth = mat.mouth.userData.mouth;

  // Smoothed state
  const w = { vx: 0, vy: 0, boost: 0, fire: 0, charge: 0, release: 0, bubble: 0, cheer: 0, lobby: 0, hurt: 0, kick: 0, wave: 0, jaw: 0, heat: 0 }, lag = new Float32Array(8), lagY = new Float32Array(8), cur = Float32Array.from(packed.ride);
  let phase = 0, roll = 0, stage = '', stageTime = 0, blinkAt = 2, blink = 0, lookX = 0, lookY = 0, lookAt = 1, flap = 0; const rnd = rng(77), t1 = new V(), t2 = new V(), inv = new THREE.Quaternion(), qc = new THREE.Quaternion(), pc = new V();
  const near = (k, to, rate, dt) => w[k] = damp(w[k], to, rate, dt), slot = (k, o) => o.set(cur[SLOT[k]], cur[SLOT[k] + 1], cur[SLOT[k] + 2]), turn = (b, k) => b.rotation.set(cur[SLOT[k]], cur[SLOT[k] + 1], cur[SLOT[k] + 2]);

  function setLook({ skin, hair, outfit, mount: scales } = {}) {
    if (skin) { mat.skin.color.set(skin); eyes[0].lid.value.set(skin).multiplyScalar(.88); }
    if (hair) mat.hair.color.set(hair);
    if (outfit) mat.gi.color.set(outfit);
    if (scales) { mat.scales.color.set(scales); const h = {}; mat.scales.color.getHSL(h); wingLook.dark.value.setHSL(h.h, h.s, h.l * .55); wingLook.hot.value.setHSL((h.h + .05) % 1, Math.min(1, h.s * 1.1), clamp(h.l * 1.35 + .12, .2, .6)); eyes[1].lid.value.set(scales).multiplyScalar(.6); }
  }

  function update(dt, s) {
    dt = Math.min(dt, .1); const t = s.time ?? 0, lobby = s.mode === 'lobby', kicking = (s.karate ?? -1) >= 0, special = (s.special ?? -1) >= 0, charge = special && s.specialStage !== 'release', release = special && !charge;
    near('vx', s.vx ?? 0, 7, dt); near('vy', s.vy ?? 0, 7, dt); near('boost', s.boost ? 1 : 0, 5, dt); near('fire', s.firing && !special ? 1 : 0, s.firing ? 16 : 5, dt); near('charge', charge ? 1 : 0, 8, dt); near('release', release ? 1 : 0, release ? 22 : 6, dt);
    near('bubble', s.bubble ? 1 : 0, 4, dt); near('cheer', s.cheer ? 1 : 0, 6, dt); near('lobby', lobby ? 1 : 0, 4, dt); near('hurt', s.hurt ?? 0, 20, dt); near('kick', kicking ? 1 : 0, 12, dt);
    lag[0] = w.vx; lagY[0] = w.vy; for (let i = 1; i < 8; i++) { lag[i] = damp(lag[i], lag[i - 1], 9, dt); lagY[i] = damp(lagY[i], lagY[i - 1], 9, dt); }
    for (const f of flashes) f.value = s.hurt ?? 0;
    mat.cyan.userData.power.value = 2.4 + (s.night ?? 0) * .8 + w.fire * 2 * (.5 + .5 * Math.sin(t * 40)) + w.charge * 3; emblemGlow.value = 1.5 + (s.night ?? 0) + w.charge * 2;
    animateDragon(dt, t, s, charge ? s.special : 0); animateRider(dt, t, s, kicking);
  }

  function animateDragon(dt, t, s, k) {
    const calm = 1 - w.bubble * .75, rate = lerp(lerp(1.02, 1.5, w.boost) + Math.max(0, w.vy) * .35, .72, w.lobby) * lerp(1, .5, w.bubble); phase += dt * rate * TAU; flap = Math.cos(phase + .4 * Math.sin(phase)); const push = -Math.sin(phase);    // push > 0 on the way down
    // Whole body: bank, climb, and bob against the wing beat
    mount.rotation.set(.17 + w.vy * .3 - w.boost * .12 + w.lobby * .12 - w.charge * .0 + w.release * -.1 + Math.sin(phase + 1.2) * .025 * calm + Math.sin(t * 40) * w.hurt * .06, -w.vx * .3 + Math.sin(t * .6) * .03 * w.lobby, -w.vx * .62 + Math.sin(t * .9) * .03 + Math.sin(t * 33) * w.hurt * .12);
    mount.position.set(0, -flap * .075 * calm * lerp(1, .5, w.boost) + Math.sin(t * 1.3) * .03 + w.charge * .04, w.release * -.18 + w.charge * .12);
    D.chest.rotation.set(Math.sin(phase + .5) * .03 + w.charge * .1, -lag[1] * .06, 0); D.hips.rotation.set(-Math.sin(phase + .2) * .04 - w.lobby * .18, lag[3] * .16, 0);
    // Neck and head: steer first, rear up on charge, thrust on release
    const nod = Math.sin(phase + .3) * .035, look = w.lobby * (lookX * .5 + .1), aside = lerp(1 - .35 * Math.abs(w.vx), 1.75, w.lobby) * (1 - .7 * Math.max(w.charge, w.release)) * (1 - w.bubble), turnX = -w.vx * .24 - look * .3; const up = w.charge * .3 - w.release * .34 - w.bubble * .25 + w.cheer * .16 + w.lobby * .03;
    D.neck1.rotation.set(nod - .12 + up * .8 + w.vy * .05 - w.boost * .12 - w.lobby * .46, turnX + aside * .5, Math.sin(t * .8) * .03); D.neck2.rotation.set(nod * .6 + up * .55 + w.vy * .06 - w.boost * .1 - w.lobby * .28, turnX + aside * .28, 0); D.neck3.rotation.set(-nod * .8 + up * .2 + w.vy * .06 + w.lobby * .16, turnX * .9 - aside * .28, 0);
    const shake = w.charge * clamp(k) * Math.sin(t * 43) * .03; D.head.rotation.set(-nod * 1.4 - .1 + .02 + w.boost * .22 - w.charge * .32 + w.release * .5 - w.bubble * .3 + w.cheer * .2 + w.lobby * .3 + lookY * .1 * w.lobby + w.jaw * .16, turnX * .9 + shake - aside * .5, look * .15 + w.vx * .1);
    const chew = Math.max(0, Math.sin(t * 1.1)) ** 8 * .12; near('jaw', w.charge * (.45 + .3 * clamp(k)) + w.release * 1 + w.cheer * (.5 + .12 * Math.sin(t * 13)) + w.kick * .35 + (s.hurt > .3 ? .4 : 0), 14, dt); D.jaw.rotation.x = -.07 - chew - w.jaw * .62;
    near('heat', charge01(s, k), 10, dt); heat.value = w.heat * (1 + .18 * Math.sin(t * 31)); throat.visible = w.heat > .02; throat.scale.setScalar(Math.max(.001, w.heat * (.62 + .1 * Math.sin(t * 37)))); throat.material.userData.power.value = 7 + 4 * w.heat;
    // Tail: a travelling wave that follows the steering late
    for (let i = 0; i < 6; i++) { const b = D['tail' + i], f = i / 5; b.rotation.set(Math.sin(phase * .5 - i * .75 + 1) * .05 * (1 + f) + .05 + (i > 2 ? .06 : 0) + lagY[i + 1] * .07 - w.bubble * .2 + w.lobby * .02, Math.sin(t * 1.7 - i * .7) * (.07 + .07 * f) + lag[i + 1] * .16 + w.bubble * .42 + (1 - w.bubble) * (.16 - .05 * i * f), 0); }
    // Wings
    const open = 1 - w.bubble, sweep = w.boost * .55 + w.bubble * .9 + w.charge * -.1 + w.release * .3, amp = lerp(lerp(.5, .2, w.boost), .3, w.lobby) * lerp(1, .15, w.bubble), base = .4 + w.lobby * .16 - w.boost * .08 + w.charge * .28 - w.release * .25 + w.cheer * .2 - w.bubble * .75;
    billow.value = lerp(.05 + .075 * push, .02, w.bubble) * lerp(1, .5, w.boost) + .015;
    for (const x of SIDES) {
      const n = side(x), bank = w.vx * x * .16, mid = Math.cos(phase - .55 + .4 * Math.sin(phase - .55)), late = Math.cos(phase - 1.15), rise = Math.max(0, -push) * open;
      D['wing' + n].rotation.set(.34 + push * .13 - w.boost * .12 + w.lobby * .25, (-sweep * .6 - rise * .1) * x, (base + amp * flap - bank) * x); D['elbow' + n].rotation.set(0, (sweep * .35 + rise * .18 + .04) * x, (.1 + .26 * mid * amp * 2 - rise * .08) * x); D['wrist' + n].rotation.set(0, (-sweep * .75 - rise * .22) * x, (-.14 + .3 * late * amp * 2 - w.bubble * .5) * x);
      for (let q = 0; q < 4; q++) { const fold = (sweep * .22 + rise * .06) * (3 - q) * .55; D['fa' + q + n].rotation.set(0, -fold * x, (-.02 * q) * x); D['fb' + q + n].rotation.set(0, -fold * .3 * x, (-.1 + .26 * Math.cos(phase - 1.75 - q * .1) * amp * 2) * x); }
      // Legs: tucked, trailing a little when turning; they reach forward on release
      const kick = Math.sin(phase + x * .4) * .04; D['arm' + n].rotation.set(kick + w.release * .5 + w.cheer * .5 * (1 + .4 * Math.sin(t * 9 + x)) + w.lobby * .25, 0, x * (w.cheer * .3 + w.lobby * .1)); D['fore' + n].rotation.set(kick + w.lobby * -.1 - w.bubble * .2 + w.release * .3, 0, 0); D['paw' + n].rotation.x = -kick * 2 + w.fire * .1 - w.lobby * .3;
      D['leg' + n].rotation.set(-kick * 1.5 + lagY[3] * .15 + w.lobby * .35, 0, lag[4] * .1); D['shin' + n].rotation.x = kick + w.lobby * -.3 - w.boost * .1; D['foot' + n].rotation.x = kick * 2 + w.lobby * -.45 + w.bubble * -.3;
    }
  }
  const charge01 = (s, k) => (s.special ?? -1) < 0 ? 0 : s.specialStage === 'release' ? .8 * (1 - clamp(s.special)) + .1 : clamp(k) ** .7;

  function animateRider(dt, t, s, kicking) {
    if (kicking && s.karateStage !== stage) { stage = s.karateStage; stageTime = 0; } if (!kicking) { stage = ''; stageTime = 0; } stageTime += dt;
    // Pick the pose
    const waving = s.mode === 'lobby' && !s.cheer && Math.sin(t * .8 + 1.2) > .35; near('wave', waving ? 1 : 0, 8, dt);
    const pose = kicking ? stage === 'back' ? stageTime < .12 ? 'back' : 'leap' : stage === 'strike' ? 'strike' : 'leap' : s.bubble ? 'rest' : charge_(s) ? 'charge' : (s.special ?? -1) >= 0 ? 'release' : s.cheer ? 'cheer' : s.firing ? 'fire' : s.mode === 'lobby' ? waving ? 'wave' : 'proud' : 'ride';
    const P = packed[pose], rate = 1 - Math.exp(-(kicking ? stage === 'strike' ? 30 : 20 : pose === 'fire' || pose === 'release' ? 22 : 9) * dt); for (let i = 0; i < SIZE; i++) cur[i] += (P[i] - cur[i]) * rate;
    // The game itself turns the rider through the somersault and the backflip; here he only shivers on impact
    body.rotation.x = kicking && stage === 'strike' ? Math.sin(stageTime * 60) * .02 * Math.exp(-stageTime * 6) : 0;
    // Body, with sway from the wing beat and lean into turns
    const seat = kicking ? 0 : 1, bob = Math.sin(phase + 2) * seat; turn(R.hips, 'hips'); turn(R.spine, 'spine'); turn(R.chest, 'chest'); turn(R.head, 'head');
    R.hips.position.y = bob * .012 + w.cheer * Math.abs(Math.sin(t * 6)) * .05 * seat; R.spine.rotation.x += bob * .025 - w.boost * .16 * seat; R.spine.rotation.z += -w.vx * .16 * seat; R.chest.rotation.z += -w.vx * .14 * seat; R.chest.rotation.y += -w.vx * .16 * seat; R.head.rotation.z += w.vx * .22 * seat; R.head.rotation.y += (-w.vx * .25 + w.lobby * lookX * .55) * seat; R.head.rotation.x += (w.boost * .2 + w.vy * .12 - bob * .02 + w.lobby * lookY * .15) * seat; R.neck.rotation.x = 0;
    // Recoil and hand rolling go on top of the smoothed pose
    slot('handR', t1); slot('handL', t2); const shot = Math.sin(t * 26); t1.z += w.fire * Math.max(0, shot) * .07; t2.z += w.fire * Math.max(0, -shot) * .07; roll += dt * (9 + 9 * w.charge * clamp(s.special ?? 0)); if (w.charge > .01) { const q = w.charge * .082; t1.y += Math.sin(roll) * q; t1.z += Math.cos(roll) * q; t2.y -= Math.sin(roll) * q; t2.z -= Math.cos(roll) * q; }
    if (w.wave > .01) t1.x += Math.sin(t * 9) * .07 * w.wave; if (w.cheer > .01) { t1.y += Math.sin(t * 12) * .05 * w.cheer; t2.y += Math.sin(t * 12 + .6) * .05 * w.cheer; }
    anchors.muzzle.position.copy(t1).add(t2).multiplyScalar(.5).add(_d.set(0, .02, -.14));
    // Hands: from rider space into chest space, then bend the arms
    qc.copy(R.hips.quaternion).multiply(R.spine.quaternion); pc.copy(boy.rest.chest).applyQuaternion(qc); _d.copy(boy.rest.spine).applyQuaternion(R.hips.quaternion); pc.add(_d).add(R.hips.position); qc.multiply(R.chest.quaternion); inv.copy(qc).invert();
    slot('elbow', _pole); limbs.armR.solve(t1.sub(pc).applyQuaternion(inv), _pole2.copy(_pole).applyQuaternion(inv)); _pole.x *= -1; limbs.armL.solve(t2.sub(pc).applyQuaternion(inv), _pole2.copy(_pole).applyQuaternion(inv));
    inv.copy(R.hips.quaternion).invert(); slot('knee', _pole); slot('footR', t1); limbs.legR.solve(t1.sub(R.hips.position).applyQuaternion(inv), _pole2.copy(_pole).applyQuaternion(inv)); _pole.x *= -1; slot('footL', t2); limbs.legL.solve(t2.sub(R.hips.position).applyQuaternion(inv), _pole2.copy(_pole).applyQuaternion(inv));
    R.padR.quaternion.identity().slerp(R.armR.quaternion, .55); R.padL.quaternion.identity().slerp(R.armL.quaternion, .55); R.handR.rotation.set(0, 0, w.charge * .2); R.handL.rotation.set(0, 0, -w.charge * .2); R.footR.rotation.x = R.footL.rotation.x = kicking ? -.3 : .15; if (stage === 'strike') R.footR.rotation.x = .9;
    // Cloth
    const wind = 1 + w.boost * .8 - w.bubble * .7 - w.lobby * .45; R.skirtB.rotation.x = .75 * seat + .25 + Math.sin(t * 11) * .07 * wind; R.skirtFR.rotation.set(-.95 * seat - .3 + Math.sin(t * 9) * .04, 0, .1 * seat); R.skirtFL.rotation.set(-.95 * seat - .3 + Math.sin(t * 9 + 1) * .04, 0, -.1 * seat);
    for (const x of SIDES) for (let i = 0; i < 6; i++) { const b = R['belt' + i + side(x)], f = i / 5, p = t * 7.5 - i * .95 + (x > 0 ? 0 : 1.7); b.rotation.set(Math.sin(p) * (.06 + .3 * f) * wind + w.bubble * .22 - lagY[i + 1] * .09, Math.sin(p * .83 + 1) * (.04 + .16 * f) * wind + lag[i + 1] * .13, Math.sin(p * .9 + .6) * .3 * f * wind); }
    sway.value = w.boost + .3;
    animateFace(dt, t, s, kicking);
  }
  const charge_ = s => (s.special ?? -1) >= 0 && s.specialStage !== 'release', _pole = new V(), _pole2 = new V();

  function animateFace(dt, t, s, kicking) {
    blinkAt -= dt; if (blinkAt < 0) { blink = 1; blinkAt = rnd.range(1.6, 4.5); } blink = Math.max(0, blink - dt * 7); const shut = Math.max(Math.sin(blink * PI), w.bubble * .96, w.hurt * .8);
    lookAt -= dt; if (lookAt < 0) { lookAt = rnd.range(1.2, 3); lookY = rnd.range(-.6, .8); lookX = rnd.range(-1, 1) * (rnd() < .4 ? .2 : 1); }
    eyes[0].blink.value = shut; eyes[0].happy.value = w.cheer * .75; eyes[1].blink.value = Math.max(Math.sin(clamp(blink * 1.3 - .3) * PI), w.bubble * .9); for (const e of eyes) e.gaze.value.set(damp(e.gaze.value.x, (w.lobby * lookX * .16) - w.vx * -.1, 12, dt), damp(e.gaze.value.y, w.vy * .1 + w.lobby * lookY * .06, 12, dt));
    const effort = Math.max(w.charge, w.release, w.kick, w.fire * .6); for (const x of SIDES) { const b = R['brow' + side(x)]; b.position.y = boy.rest['brow' + side(x)].y + w.cheer * .012 - effort * .005 + w.wave * .006; b.rotation.z = x * (effort * .16 - w.cheer * .16); }
    mouth.open.value = damp(mouth.open.value, kicking || w.release > .5 ? 1 : s.cheer ? .95 : w.charge > .3 ? .5 : s.bubble ? .06 : w.wave > .5 ? .72 : .42, 14, dt); mouth.smirk.value = damp(mouth.smirk.value, effort > .5 || s.cheer ? 0 : .14, 8, dt); mouth.smile.value = damp(mouth.smile.value, kicking || w.release > .5 ? .5 : 1.1, 8, dt); mouth.wide.value = damp(mouth.wide.value, kicking || w.release > .5 ? .62 : .8, 10, dt);
  }

  const stats = { triangles: dragon.triangles + boy.triangles, meshes: dragon.parts.size + boy.parts.size };
  return { group, rider, saddle, pupSeat, anchors, radius: 1, setLook, update, stats, mount: { tilt: mount, parts: [...mount.children], live: {} } };
}
