// Organic modelling: blend simple shapes into one smooth, seamless, skinned mesh.
//
//   const s = new Sculpt({ res: .05, blend: .12 });
//   s.bone('body', null, 0, 0, 0);  s.bone('head', 'body', 0, .6, -.8);        // positions are model space
//   s.ball('body', [0,0,0], [.4,.35,.7], { color: '#fff' });
//   s.limb('head', [0,.2,-.4], [0,.6,-.8], .2, .14, { color: '#fff', k: .1 });  // tapered capsule
//   s.box('body', [0,.3,0], [.2,.05,.2], .03, { rot: [0,.4,0] });
//   s.ring('head', [0,.7,-.8], [0,1,0], .2, .03);                               // torus
//   s.cut.ball('head', ...)                                                     // same shapes, carved away
//   s.mirror(x => { s.limb('leg'+(x>0?'R':'L'), [.2*x,..], ...) });
//   s.paint((p, n, c, rnd) => { if (p.y > .3) c.set('#f0f'); });                // recolour vertices
//   const mesh = s.build(material);   // SkinnedMesh; mesh.bones.head.rotation.x = .2; mesh.rest.head (rest position)
//
// Attach hard-surface parts with mesh.bones.head.add(part); a part at model position P goes to P - mesh.at.head.
import * as THREE from '../../vendor/three.js';

const V = THREE.Vector3;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };

class Shapes {
  constructor(s, cut) { this.s = s; this.isCut = cut; }
  _add(bone, fn, c, r, o = {}) {
    const s = this.s; if (!(bone in s.boneIndex)) throw new Error('sculpt: unknown bone ' + bone);
    const p = { bone: s.boneIndex[bone], fn, c, r, k: o.k ?? s.blend, color: new THREE.Color(o.color ?? s.color), cut: this.isCut, soft: o.soft ?? 1 };
    s.prims.push(p); return p;
  }
  ball(bone, c, r, o = {}) {
    const [x, y, z] = c, R = typeof r === 'number' ? [r, r, r] : r, [a, b, d] = R, q = inv(o.rot);
    const f = (px, py, pz) => { px -= x; py -= y; pz -= z; if (q) [px, py, pz] = q(px, py, pz); const k0 = Math.hypot(px / a, py / b, pz / d), k1 = Math.hypot(px / (a * a), py / (b * b), pz / (d * d)); return k1 < 1e-6 ? -Math.min(a, b, d) : k0 * (k0 - 1) / k1; };
    return this._add(bone, f, new V(x, y, z), Math.max(a, b, d), o);
  }
  limb(bone, A, B, r1, r2 = r1, o = {}) {
    const a = new V(...A), ba = new V(...B).sub(a), l2 = ba.lengthSq() || 1e-6, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
    const f = (px, py, pz) => {
      px -= a.x; py -= a.y; pz -= a.z; const y = px * ba.x + py * ba.y + pz * ba.z, z = y - l2;
      const qx = px * l2 - ba.x * y, qy = py * l2 - ba.y * y, qz = pz * l2 - ba.z * y, x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * l2, z2 = z * z * l2, k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
    };
    return this._add(bone, f, a.clone().addScaledVector(ba, .5), Math.sqrt(l2) / 2 + Math.max(r1, r2), o);
  }
  // A smooth tube through points: [[x,y,z,r],...]. Each span may use its own bone (array) or one bone for all.
  tube(bone, pts, o = {}) { for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; this.limb(Array.isArray(bone) ? bone[Math.min(i, bone.length - 1)] : bone, p.slice(0, 3), q.slice(0, 3), p[3], q[3], o); } }
  box(bone, c, h, round = .02, o = {}) {
    const [x, y, z] = c, [a, b, d] = h, q = inv(o.rot);
    const f = (px, py, pz) => { px -= x; py -= y; pz -= z; if (q) [px, py, pz] = q(px, py, pz); const X = Math.abs(px) - a + round, Y = Math.abs(py) - b + round, Z = Math.abs(pz) - d + round; return Math.hypot(Math.max(X, 0), Math.max(Y, 0), Math.max(Z, 0)) + Math.min(Math.max(X, Y, Z), 0) - round; };
    return this._add(bone, f, new V(x, y, z), Math.hypot(a, b, d), o);
  }
  ring(bone, c, axis, R, r, o = {}) {
    const C = new V(...c), n = new V(...axis).normalize();
    const f = (px, py, pz) => { px -= C.x; py -= C.y; pz -= C.z; const h = px * n.x + py * n.y + pz * n.z, q = Math.sqrt(Math.max(0, px * px + py * py + pz * pz - h * h)) - R; return Math.hypot(q, h) - r; };
    return this._add(bone, f, C, R + r, o);
  }
}
function inv(rot) { if (!rot) return null; const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).invert().elements; return (x, y, z) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]; }

export class Sculpt extends Shapes {
  constructor({ res = .06, blend = .1, color = '#ffffff', softness = .12 } = {}) {
    super(null, false); this.s = this; this.res = res; this.blend = blend; this.color = color; this.softness = softness;
    this.prims = []; this.bones = []; this.boneIndex = {}; this.cut = new Shapes(this, true); this.painters = [];
  }
  bone(name, parent, x = 0, y = 0, z = 0) { this.boneIndex[name] = this.bones.length; this.bones.push({ name, parent, p: new V(x, y, z) }); return this; }
  mirror(fn) { fn(1); fn(-1); return this; }
  paint(fn) { this.painters.push(fn); return this; }

  _field(list, x, y, z) {
    let d = 1e9; for (const p of list) if (!p.cut) { const e = p.fn(x, y, z); d = d > 1e8 ? e : smin(d, e, p.k); }
    for (const p of list) if (p.cut) d = -smin(-d, p.fn(x, y, z), p.k * .5);
    return d;
  }
  geometry() {
    const { prims, res } = this, box = new THREE.Box3();
    for (const p of prims) if (!p.cut) { box.expandByPoint(p.c.clone().addScalar(p.r + p.k)); box.expandByPoint(p.c.clone().addScalar(-p.r - p.k)); }
    box.expandByScalar(res * 2);
    const N = box.getSize(new V()).divideScalar(res).ceil(), B = 8, nx = Math.ceil(N.x / B) * B, ny = Math.ceil(N.y / B) * B, nz = Math.ceil(N.z / B) * B, o = box.min;
    const sx = nx + 1, sy = ny + 1, W = new Float32Array(sx * sy * (nz + 1)).fill(1e3), id = (i, j, k) => i + sx * (j + sy * k), half = B * res * .5 * 1.7321;
    const blocks = [];
    for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
      const cx = o.x + (i + B / 2) * res, cy = o.y + (j + B / 2) * res, cz = o.z + (k + B / 2) * res;
      const near = prims.filter(p => Math.hypot(p.c.x - cx, p.c.y - cy, p.c.z - cz) < p.r + p.k + half + res); if (!near.some(p => !p.cut)) continue;
      const d = this._field(near, cx, cy, cz); if (Math.abs(d) > half * 1.35 + .08) { if (d < 0) for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) W[id(i + a, j + b, k + c)] = -1; continue; }
      blocks.push([i, j, k, near]);
    }
    for (const [i, j, k, near] of blocks) for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) { const q = id(i + a, j + b, k + c); W[q] = this._field(near, o.x + (i + a) * res, o.y + (j + b) * res, o.z + (k + c) * res); }
    // Surface nets
    const vert = new Int32Array(sx * sy * (nz + 1)).fill(-1), P = [], near = []; const g = new Float32Array(8);
    for (const [bi, bj, bk, ps] of blocks) for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) {
      let m = 0; for (let c = 0, n = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++, n++) { g[n] = W[id(i + a, j + b, k + c)]; if (g[n] < 0) m |= 1 << n; }
      if (m === 0 || m === 255) continue; let x = 0, y = 0, z = 0, e = 0;
      for (const [a, b] of EDGES) { const da = g[a], db = g[b]; if ((da < 0) === (db < 0)) continue; const t = da / (da - db); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2 & 1) + ((b >> 2 & 1) - (a >> 2 & 1)) * t; e++; }
      vert[id(i, j, k)] = P.length / 3; P.push(o.x + (i + x / e) * res, o.y + (j + y / e) * res, o.z + (k + z / e) * res); near.push(ps);
    }
    const I = []; const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
    for (const [bi, bj, bk] of blocks) for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) {
      const w = W[id(i, j, k)] < 0;
      if (j && k && (W[id(i + 1, j, k)] < 0) !== w) quad(vert[id(i, j - 1, k - 1)], vert[id(i, j, k - 1)], vert[id(i, j, k)], vert[id(i, j - 1, k)], w);
      if (i && k && (W[id(i, j + 1, k)] < 0) !== w) quad(vert[id(i - 1, j, k - 1)], vert[id(i - 1, j, k)], vert[id(i, j, k)], vert[id(i, j, k - 1)], w);
      if (i && j && (W[id(i, j, k + 1)] < 0) !== w) quad(vert[id(i - 1, j - 1, k)], vert[id(i, j - 1, k)], vert[id(i, j, k)], vert[id(i - 1, j, k)], w);
    }
    // Project onto the true surface, then normals, colours and skin weights from the field
    const n = P.length / 3, pos = new Float32Array(P), nor = new Float32Array(n * 3), clr = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), h = res * .35, nv = new V(), pv = new V(), c = new THREE.Color();
    for (let v = 0; v < n; v++) {
      const ps = near[v]; let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const gr = () => { nv.set(this._field(ps, x + h, y, z) - this._field(ps, x - h, y, z), this._field(ps, x, y + h, z) - this._field(ps, x, y - h, z), this._field(ps, x, y, z + h) - this._field(ps, x, y, z - h)); return nv.lengthSq() > 1e-14 ? nv.normalize() : nv.set(0, 1, 0); };
      gr(); const d = this._field(ps, x, y, z), q = Math.max(-res * .6, Math.min(res * .6, d)); x -= nv.x * q; y -= nv.y * q; z -= nv.z * q; gr();
      pos.set([x, y, z], v * 3); nor.set([nv.x, nv.y, nv.z], v * 3);
      let wsum = 0, r = 0, gg = 0, b = 0; const bw = {};
      for (const p of ps) if (!p.cut) { const e = Math.max(0, p.fn(x, y, z)), wc = Math.exp(-e / (.18 * p.k + .004)), wb = Math.exp(-e / (this.softness * p.soft)); r += p.color.r * wc; gg += p.color.g * wc; b += p.color.b * wc; wsum += wc; bw[p.bone] = Math.max(bw[p.bone] || 0, wb); }
      c.setRGB(r / wsum, gg / wsum, b / wsum); pv.set(x, y, z); for (const f of this.painters) f(pv, nv, c); clr.set([c.r, c.g, c.b], v * 3);
      const top = Object.entries(bw).sort((a, b) => b[1] - a[1]).slice(0, 4), t = top.reduce((a, e) => a + e[1] ** 2, 0) || 1; top.forEach((e, i) => { si[v * 4 + i] = +e[0]; sw[v * 4 + i] = e[1] ** 2 / t; });
    }
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setAttribute('color', new THREE.BufferAttribute(clr, 3));
    G.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); G.setIndex(I); return G;
  }
  // Static version without a skeleton (for props and rigid parts).
  buildStatic(material) { if (!this.bones.length) this.bone('root', null); const g = this.geometry(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; return m; }
  build(material) { return this.rig(new THREE.SkinnedMesh(this.geometry(), material)); }
  // Make a fresh skeleton for an existing SkinnedMesh, so many copies can share one geometry.
  rig(mesh) {
    const bones = this.bones.map(b => { const n = new THREE.Bone(); n.name = b.name; return n; }), roots = [];
    this.bones.forEach((b, i) => { const p = b.parent == null ? null : this.bones[this.boneIndex[b.parent]]; bones[i].position.copy(p ? b.p.clone().sub(p.p) : b.p); p ? bones[this.boneIndex[b.parent]].add(bones[i]) : roots.push(bones[i]); });
    roots.forEach(r => mesh.add(r)); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.bones = {}; mesh.at = {}; mesh.rest = {}; this.bones.forEach((b, i) => { mesh.bones[b.name] = bones[i]; mesh.at[b.name] = b.p; mesh.rest[b.name] = bones[i].position.clone(); });
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; return mesh;
  }
  // Parent a rigid part to a bone, keeping its model-space placement.
  attach(mesh, bone, obj) { obj.position.sub(mesh.at[bone]); mesh.bones[bone].add(obj); obj.traverse?.(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); return obj; }
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
