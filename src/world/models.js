// Rocks, islands, crystals and buildings used as props. Everything is built once and drawn as instances.
import * as THREE from '../../vendor/three.js';
import { pbr, G } from '../lib/materials.js';
import { Sculpt } from '../lib/sculpt.js';
import { fbm, noise3, rng, smooth, lerp, clamp, TAU } from '../lib/util.js';
import { U, landRock, snowy } from './look.js';
const { vertexColor, vec4, float, mix, smoothstep, saturate, positionGeometry, positionWorld, dot, pow, normalView, positionViewDirection, sin } = THREE.TSL;

const BANDS = ['#8c3823', '#b4522d', '#c4632f', '#a5472a', '#cd7640', '#ba5830', '#dc9a5c', '#ab4a2a', '#c86c38', '#e6b27a', '#b5532d', '#c2602f'].map(c => new THREE.Color(c));
// Paint rock layers by height, dust on flat parts, and grass on top where asked.
const paintRock = (s, { period = 26, grass = 1e9, moss = -1e9 } = {}) => s.paint((p, n, c) => {
  const f = ((p.y + noise3(p.x * .05, p.y * .05, p.z * .05) * 3) / period % 1 + 1) % 1 * BANDS.length, k = Math.floor(f);
  c.copy(BANDS[k]).lerp(BANDS[(k + 1) % BANDS.length], smooth(.7, 1, f - k)).multiplyScalar(.86 + .3 * noise3(p.x * .2, p.y * .9, p.z * .2));
  if (n.y < 0) c.multiplyScalar(1 + n.y * .45); if (n.y > .5) c.lerp(new THREE.Color('#d8a870'), smooth(.5, .9, n.y) * .6);
  const g = smooth(.42, .72, n.y + noise3(p.x * .25, 3, p.z * .25) * .35) * smooth(grass - 3, grass, p.y);
  if (g > 0) c.lerp(new THREE.Color().setHSL(.235 + .03 * noise3(p.x * .1, 1, p.z * .1), .62, .27 + .06 * noise3(p.x * .4, 7, p.z * .4)), g);
  if (p.y < moss) c.lerp(new THREE.Color('#3a4a2a'), smooth(moss, moss - 5, p.y) * .7).multiplyScalar(lerp(1, .5, smooth(moss, moss - 5, p.y)));
});
const steps = (y, h, k) => { const u = y / h, f = u - Math.floor(u); return (Math.sin(f * Math.PI) ** .5 - .6) * k + noise3(0, Math.floor(u) * 3.7, 1) * k * 1.2; };
const rock = (res, fns, paint) => {
  const s = new Sculpt({ res, blend: res * 2 });
  s.bone('root', null);
  for (const [fn, c, r] of fns) s._add('root', fn, new THREE.Vector3(...c), r, {});
  paintRock(s, paint);
  return largestPiece(s.buildStatic(null).geometry);
};
// The noise can pinch off crumbs that would float in the air: keep only the biggest connected piece.
function largestPiece(g) {
  const I = g.index.array, up = Int32Array.from({ length: g.attributes.position.count }, (_, i) => i), size = new Map();
  const root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < I.length; i += 3) { up[root(I[i])] = root(I[i + 1]); up[root(I[i + 1])] = root(I[i + 2]); }
  for (const i of I) { const r = root(i); size.set(r, (size.get(r) ?? 0) + 1); }
  const best = [...size].sort((a, b) => b[1] - a[1])[0][0];
  g.setIndex([...I].filter((_, k) => root(I[k]) === best)); return g;
}

// A natural arch over the river: the opening is about 48 m wide and reaches 21 m above the path.
function arch(seed, d = 1) {
  const f = (x, y, z) => {
    const e = Math.hypot(x / 1.28, Math.max(0, y + 4) / 1.02 * 1.3), mid = 33 + 3 * fbm(x * .05, seed, 0, 2),
      thick = 8.5 + 4 * smooth(8, 40, Math.abs(x)) + steps(y, 5, .9), r = Math.abs(e - mid - 2) - thick * .72,
      w = Math.abs(z + 3 * noise3(y * .04, x * .03, seed)) - thick * .8 - smooth(0, 1, Math.abs(x) / 50) * 3;
    const q = Math.hypot(Math.max(r + 2, 0), Math.max(w + 2, 0)) + Math.min(Math.max(r, w) + 2, 0) - 2;
    return Math.max(q, -24 - y) + fbm(x * .13, y * .16, z * .13 + seed, 3) * 3.2;
  };
  return rock(1.9 * d, [[f, [0, 6, 0], 68]], { grass: 26, moss: -7 });
}
function pillar(seed, h, r0, d = 1) {
  const f = (x, y, z) => {
    const t = clamp(y / h),
      r = r0 * (1.25 - .55 * t + .28 * Math.sin(t * 5 + seed) * (1 - t * .5) + (t > .82 ? .22 : 0)) + steps(y, h / 9, r0 * .14),
      a = Math.hypot(x + noise3(y * .06, seed) * r0 * .6, z + noise3(seed, y * .06) * r0 * .6) - r;
    const b = Math.max(a, y - h, -4 - y);
    return b * .85 + fbm(x * .8 / r0, y * .1, z * .8 / r0 + seed, 3) * r0 * .5;
  };
  return rock(h / 27 * d, [[f, [0, h / 2, 0], h / 2 + r0 * 1.7]], { period: h * .7, grass: h - 3, moss: 7 });
}
function boulder(seed, d = 1) {
  const f = (x, y, z) => (Math.hypot(x / 1.2, y / .8, z) - 2.2) * .85 + fbm(x * .42 + seed, y * .42, z * .42, 3) * 1.7 + steps(y, 1, .12);
  return rock(.6 * d, [[f, [0, 0, 0], 3.6]], { period: 9, moss: -.6 });
}
// Floating island: grassy cap about 21 m across the radius, hanging root of layered rock.
function island(seed, wide = 1, lod = 1) {
  const R = 21, f = (x, y, z) => {
    const a = Math.atan2(z, x), edge = R * wide * (1 + .28 * noise3(Math.cos(a) * 1.3, Math.sin(a) * 1.3, seed)),
      d = Math.hypot(x, z), t = clamp(-y / 27), rr = edge * (1 - t) ** .62 * (1 - .18 * t) + steps(y, 3.4, 1),
      side = (d - rr) * .72, top = y - 1.4 * fbm(x * .08, z * .08, seed, 2) * 3 - 1.2 * smooth(edge, edge * .5, d);
    const k = 3, h = Math.max(k - Math.abs(side - top), 0) / k;
    return Math.max(side, top) + h * h * k * .25 + (y < -1 ? fbm(x * .13, y * .1, z * .13 + seed, 3) * 4.2 : 0);
  };
  return rock(1.6 * lod, [[f, [0, -11, 0], 33 * wide]], { period: 21, grass: -1.6 });
}

// Collects simple shapes with colours into one geometry.
class Kit {
  constructor() { this.g = []; }
  add(g, color, m) {
    const q = g.clone();
    if (m) q.applyMatrix4(m);
    const n = q.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(color);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    q.setAttribute('color', new THREE.BufferAttribute(a, 3));
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'color'].includes(k)) q.deleteAttribute(k);
    this.g.push(q.index ? q.toNonIndexed() : q);
    return this;
  }
  box(x, y, z, w, h, d, color, ry = 0) {
    return this.add(new THREE.RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * .1), color, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
  }
  rod(x, y, z, r0, r1, h, color, n = 14) { return this.add(new THREE.CylinderGeometry(r1, r0, h, n), color, new THREE.Matrix4().makeTranslation(x, y, z)); }
  ball(x, y, z, r, color, sy = 1) { return this.add(new THREE.SphereGeometry(r, 10, 7), color, new THREE.Matrix4().makeScale(1, sy, 1).setPosition(x, y, z)); }
  build() { return THREE.mergeVertices(THREE.mergeGeometries(this.g)); }
}
// A sweeping hipped roof: square rings that curve up at the corners.
function roof(half, eave, height, y, n = 8) {
  const P = [], I = [], S = 24;
  for (let r = 0; r <= n; r++) {
    const t = r / n, w = lerp(half + eave, half * .62, t), h = y + height * (t ** 1.65);
    for (let i = 0; i <= S; i++) {
      const a = i / S * 4, k = Math.floor(a) % 4, f = a - Math.floor(a), e = f * 2 - 1,
        lift = Math.abs(e) ** 3.2 * (1 - t) ** 1.5 * height * .42, [x, z] = [[e, 1], [1, -e], [-e, -1], [-1, e]][k],
        out = 1 + lift * .012;
      P.push(x * w * out, h + lift, z * w * out);
    }
  }
  for (let r = 0; r < n; r++) for (let i = 0; i < S; i++) { const a = r * (S + 1) + i, b = a + S + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
function castle() {
  const k = new Kit(), L = new Kit(), roofC = '#2b7f9e', gold = '#f2b93b', wall = '#f0e6da', red = '#b8322c', stone = '#8f8a94';
  const base = new THREE.CylinderGeometry(1, 1.32, 1, 4, 5).rotateY(Math.PI / 4);
  {
    const p = base.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) + .5, s = lerp(1.18, 1, t ** .5) / lerp(1.32, 1, t);
      p.setX(i, p.getX(i) * s);
      p.setZ(i, p.getZ(i) * s);
    }
    base.computeVertexNormals();
  }
  k.add(base, stone, new THREE.Matrix4().makeScale(15, 7, 15).setPosition(0, 2.5, 0)); k.box(0, 6.2, 0, 22.5, .7, 22.5, '#a8a2ac');
  let y = 6.5, w = 7.6; for (let t = 0; t < 5; t++) {
    const h = t ? 3.9 - t * .15 : 5;
    k.box(0, y + h / 2, 0, w * 2, h, w * 2, wall);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.rod(a * w, y + h / 2, b * w, .42, .42, h, red, 8);
    for (let s = 0; s < 4; s++) {
      const m = q => new THREE.Matrix4().makeRotationY(s * Math.PI / 2).multiply(q), T = (x, yy, z) => m(new THREE.Matrix4().makeTranslation(x, yy, z));
      k.add(new THREE.BoxGeometry(w * 2, .5, .3), red, T(0, y + h * .28, w));
      k.add(new THREE.BoxGeometry(w * 2, .5, .3), red, T(0, y + h - .6, w));
      const n = Math.max(2, Math.round(w / 1.7));
      for (let i = 0; i < n; i++) {
        const x = (i + .5) / n * w * 1.8 - w * .9;
        L.add(new THREE.BoxGeometry(1.05, h * .36, .24), '#ffc668', T(x, y + h * .53, w + .04));
        k.add(new THREE.BoxGeometry(.14, h * .4, .34), '#5a2a24', T(x, y + h * .53, w + .06));
      }
    }
    const e = 3.1 - t * .22, H = t === 4 ? 6.2 : 3.4 - t * .2, r = roof(w, e, H, y + h, 6);
    k.add(r, roofC);
    k.add(roof(w - .3, e - .25, .35, y + h - .25, 1), red);
    {
      const u = roof(w, e, H * .001, y + h - .02, 1);
      u.index.array.reverse();
      u.computeVertexNormals();
      k.add(u, '#7a2a26');
    }
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { k.ball(a * (w + e) * 1.01, y + h + H * .46, b * (w + e) * 1.01, .42, gold); }
    if (t < 4) k.box(0, y + h + H * .72, 0, w * 1.36, .5, w * 1.36, gold); y += h + H * .7; w *= .8;
  }
  k.rod(0, y + 3.2, 0, .5, .2, 6, gold);
  for (let i = 0; i < 5; i++) k.add(new THREE.TorusGeometry(1 - i * .14, .16, 8, 20).rotateX(Math.PI / 2), gold, new THREE.Matrix4().makeTranslation(0, y + 1.8 + i * .75, 0));
  k.ball(0, y + 6.5, 0, .6, gold);
  // Gate, stairs and two small side towers
  k.box(0, 1.2, 15.4, 5, 5.6, 1.2, red); k.add(roof(2.6, 1.2, 1.8, 4, 6), roofC, new THREE.Matrix4().makeTranslation(0, 0, 15.4)); L.box(0, .6, 16.1, 2.6, 3.4, .3, '#ffc668');
  for (const s of [-1, 1]) {
    k.box(s * 13, 4, 11, 4.4, 9, 4.4, wall);
    for (const y of [1.4, 4.6, 8]) k.box(s * 13, y, 11, 4.7, .45, 4.7, red);
    for (const side of [-1, 1]) L.box(s * 13 + side * 2.2, 6.3, 11, .2, 1.6, 1.2, '#ffc668');
    k.add(roof(2.3, 1.5, 3, 8.5, 6), roofC, new THREE.Matrix4().makeTranslation(s * 13, 0, 11));
    k.ball(s * 13, 12, 11, .45, gold);
    L.box(s * 13, 6.3, 13.25, 1.2, 1.6, .2, '#ffc668');
  }
  return [k.build(), L.build()];
}
// Giant red gate standing in the river. Opening 43 m wide, 27 m above the water.
function torii() {
  const k = new Kit(), L = new Kit(), red = '#c8301f', dark = '#241c22', gold = '#f0b638';
  for (const s of [-1, 1]) {
    const lean = new THREE.Matrix4().makeRotationZ(s * .035).setPosition(s * 23.4, 0, 0);
    k.add(new THREE.CylinderGeometry(1.35, 1.75, 40, 24), red, lean);
    k.rod(s * 24, -12.5, 0, 2.6, 2.3, 4, dark, 24);
    k.add(new THREE.CylinderGeometry(1.95, 1.95, 1.1, 24), gold, new THREE.Matrix4().makeTranslation(s * 22.75, 16.4, 0));
    for (const z of [-4.4, 4.4]) {
      k.rod(s * 24, -9, z, .75, .7, 16, red, 14);
      k.rod(s * 24, -.6, z, .95, .95, .9, dark, 14);
    }
    k.box(s * 24, -3, 0, .9, 1.1, 10.5, red);
    L.rod(s * 19.2, 8.6, 1.4, .95, .95, 2.6, '#ffb060', 12);
    k.rod(s * 19.2, 10.1, 1.4, .8, 1.05, .45, dark, 12);
    k.rod(s * 19.2, 7.1, 1.4, 1.05, .8, .45, dark, 12);
    k.rod(s * 19.2, 11.4, 1.4, .07, .07, 2.4, gold, 6);
  }
  k.box(0, 13.2, 0, 52, 1.9, 1.7, red); k.box(0, 16, 0, 2.6, 4, 1.4, dark); k.box(0, 16, .1, 2, 3.3, 1.5, gold);
  const beam = (w, h, d, y, up, c) => {
    const g = new THREE.BoxGeometry(w, h, d, 32, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + (Math.abs(p.getX(i)) / (w / 2)) ** 2.4 * up);
    g.computeVertexNormals();
    k.add(g, c, new THREE.Matrix4().makeTranslation(0, y, 0));
  };
  beam(59, 1.5, 2.6, 18.7, 2, red); beam(63, 1.3, 3.6, 20, 2.6, dark); beam(63.6, .35, 4, 20.8, 2.6, gold); return [k.build(), L.build()];
}
function crystal(seed, colors) {
  const k = new Kit(), r = rng(seed);
  for (let i = 0; i < 9; i++) {
    const h = i ? r.range(2, 5.4) : 7.8, w = i ? r.range(.45, .95) : 1.3, a = i * 2.4 + r(), t = i ? r.range(.25, .7) : .08,
      g = new THREE.CylinderGeometry(w, w * .72, h, 6, 1).toNonIndexed(),
      tip = new THREE.ConeGeometry(w, w * 2, 6, 1).toNonIndexed(),
      m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.sin(a) * t, a, -Math.cos(a) * t)),
      b = new THREE.Matrix4().makeTranslation(Math.cos(a) * (i ? .9 : 0), -.4, Math.sin(a) * (i ? .9 : 0)).multiply(m);
    g.computeVertexNormals();
    tip.computeVertexNormals();
    const c = colors[i % colors.length];
    k.add(g, c, b.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0)));
    k.add(tip, c, b.clone().multiply(new THREE.Matrix4().makeTranslation(0, h + w, 0)));
  }
  return k.build();
}
function mushrooms(seed) {
  const k = new Kit(), r = rng(seed);
  for (let i = 0; i < 4; i++) {
    const h = i ? r.range(1.2, 2.6) : 4.4, w = h * .52, a = i * 2.1 + r(), d = i ? r.range(1.6, 2.6) : 0,
      m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r.range(-.14, .14), a, r.range(-.14, .14))).setPosition(Math.cos(a) * d, 0, Math.sin(a) * d);
    const cap = new THREE.LatheGeometry([[0, .62], [.35, .56], [.68, .36], [.92, .08], [1, -.12], [.9, -.14], [.5, -.02], [.12, .02]].map(p => new THREE.Vector2(p[0], p[1])).reverse(), 12);
    k.add(new THREE.CylinderGeometry(.1 * h * .8, .16 * h * .8, h, 7, 1, true), '#c8e8e0', m.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2 - .4, 0)));
    k.add(cap, i % 2 ? '#30d8ff' : '#c060ff', m.clone().multiply(new THREE.Matrix4().makeScale(w, w, w).setPosition(0, h - .4, 0)));
  }
  return k.build();
}
// Alien relay tower: dark ribbed spire with rings and red lights, about 46 m.
function tower() {
  const k = new Kit(), L = new Kit(), body = '#5a5670', dark = '#2c2a3a', hot = '#ff2a2a',
    prof = [[9, -8], [7.5, -2], [4.6, 3], [3.2, 9], [2.6, 18], [3.4, 24], [5.4, 27], [5.6, 29], [3, 32], [1.4, 37], [.5, 46]];
  k.add(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 10), body);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU, m = new THREE.Matrix4().makeRotationY(a);
    k.add(new THREE.BoxGeometry(1.1, 34, 2.6), dark, m.clone().multiply(new THREE.Matrix4().makeRotationZ(.1).setPosition(4.4, 9, 0)));
    k.add(new THREE.ConeGeometry(.8, 7, 4), dark, m.clone().multiply(new THREE.Matrix4().makeRotationZ(-1).setPosition(7, 29.5, 0)));
    L.add(new THREE.SphereGeometry(.5, 10, 8), hot, m.clone().multiply(new THREE.Matrix4().makeTranslation(9.6, 31.2, 0)));
    L.add(new THREE.BoxGeometry(.3, 9, .5), hot, m.clone().multiply(new THREE.Matrix4().makeRotationY(.63).multiply(new THREE.Matrix4().makeTranslation(3, 14, 0))));
  }
  for (const [y, R] of [[21, 5.2], [35, 3.6]]) k.add(new THREE.TorusGeometry(R, .45, 8, 28).rotateX(Math.PI / 2), dark, new THREE.Matrix4().makeTranslation(0, y, 0));
  L.add(new THREE.TorusGeometry(5.7, .22, 8, 32).rotateX(Math.PI / 2), hot, new THREE.Matrix4().makeTranslation(0, 28, 0));
  L.ball(0, 46, 0, .9, hot);
  return [k.build(), L.build()];
}

export function createModels() {
  const vc = vertexColor().rgb, night = G.night, pulse = sin(G.time.mul(1.6).add(positionWorld.x.mul(.2))).mul(.2).add(.8),
    edge = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 2);
  const stone = landRock(vc).toVar(), rockM = pbr('rock', { colorNode: stone, world: true, rim: .06 }); rockM.emissiveNode = rockM.emissiveNode.add(stone.mul(U.bounce).mul(U.light.r.add(U.light.g).mul(.06)));
  const crystalM = pbr('crystal', { vertexColors: true, rim: .5, emissive: vc.mul(edge.mul(1.5).add(smoothstep(0, 9, positionGeometry.y).mul(.55)).add(.06)).mul(night.mul(2.8).add(.6)).mul(pulse) });
  const plantM = pbr('plastic', { vertexColors: true, rim: .3, emissive: vc.mul(vc).mul(edge.mul(.8).add(.6)).mul(night.mul(2.4).add(.12)).mul(pulse) });
  const paintM = pbr('paint', { colorNode: snowy(vc), rim: .12, scale: .3 }), alienM = pbr('panel', { vertexColors: true, rim: .3, scale: .4 });
  const lampM = new THREE.MeshBasicNodeMaterial(); lampM.colorNode = vec4(vc.mul(mix(float(1), float(4.6), night)).mul(pulse), 1);
  const alarmM = new THREE.MeshBasicNodeMaterial(); alarmM.colorNode = vec4(vc.mul(sin(G.time.mul(2.4).add(positionWorld.y.mul(.12))).mul(1.6).add(3.2)), 1);
  const [castleG, castleL] = castle(), [toriiG, toriiL] = torii(), [towerG, towerL] = tower(),
    P = (geometry, material, cast = true, far = null) => ({ geometry, material, cast, far }),
    R = fn => P(fn(1), rockM, true, fn(2));
  return {
    arch: [R(d => arch(1, d))], pillar: [R(d => pillar(1, 30, 5, d))], pillar2: [R(d => pillar(4, 34, 7, d))], stack: [R(d => pillar(7, 64, 17, d))], boulder: [R(d => boulder(1, d))], island: [R(d => island(1, 1, d))], island2: [R(d => island(5, .8, d))],
    castle: [P(castleG, paintM), P(castleL, lampM, false)], torii: [P(toriiG, paintM), P(toriiL, lampM, false)], tower: [P(towerG, alienM), P(towerL, alarmM, false)],
    crystal: [P(crystal(1, ['#18b8f0', '#3a62f0', '#5ce0ff']), crystalM)], crystal2: [P(crystal(2, ['#f03ab8', '#8a3cf0', '#ff7ae0']), crystalM)], mushroom: [P(mushrooms(3), plantM)],
  };
}
