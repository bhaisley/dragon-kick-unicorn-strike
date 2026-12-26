// Yuki, the karate princess, on her winged unicorn.
//
// Everything is modelled in place, facing -z, in metres. The unicorn's origin is the middle of its chest and
// barrel; Yuki's is her hips. Right is +x. Soft parts (mane, tail, hair, belt ends) hang on spring chains
// that react to real movement and wind; everything else is posed with bones.
import * as THREE from '../../vendor/three.js';
import { Sculpt } from '../lib/sculpt.js';
import { pbr, detailMap, G } from '../lib/materials.js';
import { TAU, clamp, lerp, smooth, damp, rng, noise3 } from '../lib/util.js';

const { uniform, float, vec2, vec3, uv, texture, positionGeometry, vertexColor, mix, smoothstep, length, fwidth, fract, sin, materialColor } = THREE.TSL;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = c => new THREE.Color(c);
const WHITE = '#d9d9e4', PINK = '#f27fb8', PLUM = '#6d2a86', BELT = '#1f56c8', BELT_EDGE = '#173f97', STRIPE = '#e4e4ec';
const RAINBOW = ['#ff4fa3', '#ff6a4a', '#ffb52e', '#ffe24a', '#58d86a', '#33cfe0', '#4a8bff', '#a35bff', '#e85fe0'];
const LEFT_RIGHT = [-1, 1], sideName = x => x > 0 ? 'R' : 'L';

// ---------------------------------------------------------------- modelling helpers

// Find points on a sculpted surface, so straps, eyes and trims fit exactly.
function surfaceOf(sculpt) {
  const f = p => sculpt._field(sculpt.prims, p.x, p.y, p.z), h = .004, q = V();
  const normal = p => { const n = V(); for (const a of ['x', 'y', 'z']) { q.copy(p); q[a] += h; n[a] = f(q); q[a] -= 2 * h; n[a] -= f(q); } return n.normalize(); };
  return {
    normal,
    snap(p, lift = 0) { p = p.clone(); for (let i = 0; i < 8; i++) p.addScaledVector(normal(p), -f(p) * .9); const n = normal(p); return { p: p.addScaledVector(n, lift), n }; },
    cast(from, dir, lift = 0) { const p = from.clone(), d = dir.clone().normalize(); for (let i = 0; i < 60; i++) { const s = f(p); if (s < .0006) break; p.addScaledVector(d, s * .8); } const n = normal(p); return { p: p.addScaledVector(n, lift), n }; },
  };
}

// Same shapes at two densities: fine inside a ball, coarse outside. Both lie on the same surface, so no seam shows.
function twoDensity(s, fineRes, centre, radius) {
  const clip = (g, keep) => {
    const p = g.attributes.position, old = g.index.array, idx = [], map = new Int32Array(p.count).fill(-1), used = [], c = V(), t = V();
    for (let i = 0; i < old.length; i += 3) { c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(t.fromBufferAttribute(p, old[i + k])); if (!keep(c.divideScalar(3).distanceTo(centre))) continue; for (let k = 0; k < 3; k++) { const v = old[i + k]; if (map[v] < 0) { map[v] = used.length; used.push(v); } idx.push(map[v]); } }
    const o = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(g.attributes)) { const n = a.itemSize, arr = new a.array.constructor(used.length * n); used.forEach((v, i) => { for (let k = 0; k < n; k++) arr[i * n + k] = a.array[v * n + k]; }); o.setAttribute(name, new THREE.BufferAttribute(arr, n)); }
    return o.setIndex(idx);
  };
  const coarse = s.geometry(), prims = s.prims, res = s.res;
  s.prims = prims.filter(p => p.c.distanceTo(centre) < radius + p.r + p.k + .05); s.res = fineRes; const fine = s.geometry(); s.prims = prims; s.res = res;
  return THREE.mergeGeometries([clip(coarse, d => d > radius - res * .7), clip(fine, d => d < radius)]);
}

// Push vertices along their normals by height(p) and tilt the normals to match: cloth folds, hair grooves.
function emboss(g, height) {
  const P = g.attributes.position, N = g.attributes.normal, p = V(), n = V(), d = V(), e = .005;
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); const h = height(p.x, p.y, p.z);
    d.set(height(p.x + e, p.y, p.z) - h, height(p.x, p.y + e, p.z) - h, height(p.x, p.y, p.z + e) - h).divideScalar(e); d.addScaledVector(n, -d.dot(n));
    p.addScaledVector(n, h); n.sub(d).normalize(); P.setXYZ(i, p.x, p.y, p.z); N.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

// Builds many swept shapes (hair locks, feathers, straps, piping) into one mesh, optionally skinned.
class Strips {
  P = []; K = []; T = []; SI = []; SW = []; I = []; bones = [];
  boneIndex(b) { let i = this.bones.indexOf(b); if (i < 0) i = this.bones.push(b) - 1; return i; }
  // path: [{ p, n }] centre line and outward normal. section(u, a) -> [across, out]. color(u, a) -> Color. skin(u, a) -> [[bone, weight], ...]
  // open: a sheet instead of a closed tube (a runs 0..PI from +across to -across). flip: mirrored models.
  sweep(path, { sides = 8, section, color, skin, open = false, loop = false, flip = false, uvScale = 1 }) {
    const n = path.length, base = this.P.length / 3, cols = open ? sides + 1 : sides, t = V(), b = V(), m = V(), prev = V(); let len = 0;
    for (let i = 0; i < n; i++) {
      const A = path[loop ? (i + n - 1) % n : Math.max(0, i - 1)].p, B = path[loop ? (i + 1) % n : Math.min(n - 1, i + 1)].p, u = i / (loop ? n : n - 1);
      t.subVectors(B, A).normalize(); b.crossVectors(t, path[i].n).normalize(); m.crossVectors(b, t); if (i) len += path[i].p.distanceTo(prev); prev.copy(path[i].p);
      for (let k = 0; k < cols; k++) {
        const a = open ? k / sides * Math.PI : k / sides * TAU, [x, y] = section(u, a), p = path[i].p, c = color(u, a);
        this.P.push(p.x + b.x * x + m.x * y, p.y + b.y * x + m.y * y, p.z + b.z * x + m.z * y); this.K.push(c.r, c.g, c.b);
        this.T.push(open ? k / sides : Math.cos(a) * .5 + .5, len * uvScale);
        const w = skin ? skin(u, a) : [[null, 1]]; for (let j = 0; j < 4; j++) { this.SI.push(w[j] ? this.boneIndex(w[j][0]) : 0); this.SW.push(w[j]?.[1] ?? 0); }
      }
    }
    for (let i = 0; i < (loop ? n : n - 1); i++) for (let k = 0; k < sides; k++) {
      const j = (i + 1) % n, k2 = open ? k + 1 : (k + 1) % sides, q = base + i * cols, r = base + j * cols; flip ? this.I.push(q + k, q + k2, r + k, q + k2, r + k2, r + k) : this.I.push(q + k, r + k, q + k2, q + k2, r + k, r + k2);
    }
    if (!open && !loop) for (const [ring, inward] of [[0, true], [n - 1, false]]) for (let k = 1; k < sides - 1; k++) { const q = base + ring * cols; inward !== flip ? this.I.push(q, q + k, q + k + 1) : this.I.push(q, q + k + 1, q + k); }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f('position', this.P, 3); f('color', this.K, 3); f('uv', this.T, 2); g.setIndex(this.I); g.computeVertexNormals(); return g;
  }
  mesh(material) { const m = new THREE.Mesh(this.geometry(), material); m.castShadow = m.receiveShadow = true; return m; }
  // Call while every bone is in its modelling pose.
  skinned(material) {
    const g = this.geometry(); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4));
    const m = new THREE.SkinnedMesh(g, material); m.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; return m;
  }
}
const curve = (pts, n) => new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(n);
const tubeSection = (r, flat = 1) => (u, a) => [Math.cos(a) * r, Math.sin(a) * r * flat];
// A strap: rectangle with soft corners.
const strapSection = (w, t) => (u, a) => { const c = Math.cos(a), s = Math.sin(a), k = 1 / Math.max(Math.abs(c), Math.abs(s), .75); return [c * k * w, s * k * t]; };

// ---------------------------------------------------------------- spring chains

// A row of bones that swings: it wants to keep its modelled shape, but wind, gravity and movement push it about.
class Chain {
  constructor(parent, parentAt, pts, o = {}) {
    this.parent = parent; this.pts = pts; this.n = pts.length - 1; this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    Object.assign(this, { stiff: 5, drag: 3, wind: 1, gravity: 1, sway: 1, phase: 0 }, o);
    this.bones = []; this.dir = []; this.len = []; this.pos = pts.map(p => p.clone()); this.prev = pts.map(p => p.clone()); this.live = false;
    let up = parent, at = parentAt;
    for (let i = 0; i < this.n; i++) { const b = new THREE.Bone(); b.position.subVectors(pts[i], at); up.add(b); this.bones.push(b); up = b; at = pts[i]; const d = V().subVectors(pts[i + 1], pts[i]); this.len.push(d.length()); this.dir.push(d.normalize()); }
  }
  // Skin weights at f = 0..n along the chain.
  weights(f) { const g = clamp(f - .5, 0, this.n - 1), i = Math.min(Math.floor(g), this.n - 1), k = smooth(0, 1, g - i); return i + 1 < this.n ? [[this.bones[i], 1 - k], [this.bones[i + 1], k]] : [[this.bones[i], 1]]; }
  step(dt, frameInv, wind, time, balls) {
    const { pos, prev, n, o } = this; _m.multiplyMatrices(frameInv, this.parent.matrixWorld); _m.decompose(_p, _q, _s);
    _a.copy(this.bones[0].position).applyMatrix4(_m);
    if (!this.live || _a.distanceToSquared(pos[0]) > 2.25) { this.live = true; pos[0].copy(_a); prev[0].copy(_a); for (let i = 1; i <= n; i++) { pos[i].copy(this.dir[i - 1]).applyQuaternion(_q).multiplyScalar(this.len[i - 1]).add(pos[i - 1]); prev[i].copy(pos[i]); } }
    pos[0].copy(_a); const keep = Math.exp(-this.drag * dt), hold = 1 - Math.exp(-this.stiff * dt), power = wind.length() * this.wind;
    for (let i = 1; i <= n; i++) {
      const p = pos[i], soft = i / n, ph = time * (4.2 + power * .12) + this.phase - i * 1.05;
      _b.copy(p); p.x += (p.x - prev[i].x) * keep; p.y += (p.y - prev[i].y) * keep; p.z += (p.z - prev[i].z) * keep; prev[i].copy(_b);
      const g = this.sway * (1.2 + power * .28) * (.35 + soft), dt2 = dt * dt;
      p.x += (wind.x * this.wind + Math.sin(ph) * g) * dt2; p.y += (wind.y * this.wind - 9.8 * this.gravity + Math.cos(ph * .83 + 1) * g * .8) * dt2; p.z += wind.z * this.wind * dt2;
      _c.copy(this.dir[i - 1]).applyQuaternion(_q).multiplyScalar(this.len[i - 1]).add(pos[i - 1]); p.lerp(_c, hold * (1.25 - soft * .6));
      if (balls) for (const b of balls) { _d.subVectors(p, b.p); const l = _d.length(); if (l < b.r) p.addScaledVector(_d, (b.r - l) / (l || 1)); }
      _d.subVectors(p, pos[i - 1]).normalize(); p.copy(pos[i - 1]).addScaledVector(_d, this.len[i - 1]);
      _r.copy(_q).invert(); _d.applyQuaternion(_r); const q = this.bones[i - 1].quaternion.setFromUnitVectors(this.dir[i - 1], _d); _q.multiply(q);
    }
  }
}
const _m = new THREE.Matrix4(), _p = V(), _s = V(), _a = V(), _b = V(), _c = V(), _d = V(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion();

// A sculpted lock of hair along a chain. `pre` are points on the parent before the chain starts.
function lock(S, chain, { pre = [], root = V(), tip = V(), from = 0, to = 1, w = .05, t = .5, out, color, tipColor, seg = 12, sides = 6, curl = 0 }) {
  const n = chain.n, pts = [...pre], c0 = C(color), c1 = C(tipColor ?? color), k = 6;
  for (let i = 0; i <= k; i++) { const u = i / k, f = lerp(from, to, u); pts.push(chain.curve.getPoint(f).add(root.clone().lerp(tip, u * u)).add(V(0, curl * u * u * u, 0))); }
  const line = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), share = pre.length / (pts.length - 1), dark = c0.clone().multiplyScalar(.62), tmp = C();
  const path = []; for (let i = 0; i <= seg; i++) { const p = line.getPoint(i / seg); path.push({ p, n: out(p, i / seg) }); }
  S.sweep(path, {
    sides, uvScale: 1.2,
    section: (u, a) => { const s = Math.pow(Math.max(0, 1 - Math.pow(u, 2.6)), .75) * (.55 + .45 * smooth(0, .22, u)) + .015, g = 1 + .1 * Math.cos(a * 3); return [Math.cos(a) * w * s * g, Math.sin(a) * w * t * s * g]; },
    color: (u, a) => tmp.copy(dark).lerp(c0, smooth(0, .25, u) * .8 + .2 * Math.abs(Math.sin(a))).lerp(c1, smooth(.45, 1, u)),
    skin: u => { const f = (u - share) / (1 - share); if (f <= 0) return [[chain.parent, 1]]; const g = lerp(from, to, f) * n, b = pre.length ? smooth(0, .22, f) : 1; return b >= 1 ? chain.weights(g) : [[chain.parent, 1 - b], ...chain.weights(g).map(([q, x]) => [q, x * b])]; },
  });
}

// ---------------------------------------------------------------- materials

function makeMaterials() {
  // Fine strands that follow each lock: streaks of colour and gloss along the uv direction.
  const strands = (across, along, depth) => m => {
    const t = texture(detailMap('hair'), uv().mul(vec2(across, along))).z.sub(.5).mul(2).clamp(-1, 1);
    m.roughnessNode = m.roughnessNode.add(t.mul(.12)); m.colorNode = vec3(materialColor).mul(float(1).sub(t.mul(depth))); return m;
  };
  const hornGlow = uniform(.4), tipGlow = uniform(.5);
  // Feather: a raised shaft with slanted barbs, and a soft magic glow at the coloured tips.
  const fx = uv().x.sub(.5).abs().mul(2), barb = sin(uv().y.mul(260).add(fx.mul(9))), fade = smoothstep(2.2, .6, fwidth(uv().y.mul(260)));
  const feather = pbr('feather', { vertexColors: true, color: WHITE, rim: .3, sheen: .4, bump: .3 });
  feather.colorNode = vec3(materialColor).mul(float(1).sub(barb.mul(.5).add(.5).mul(.1).mul(fade))).mul(mix(float(.86), float(1), smoothstep(0, .16, fx)));
  const tinted = vertexColor().r.sub(vertexColor().g), base = feather.emissiveNode;
  feather.emissiveNode = base.add(vec3(1, .36, .85).mul(smoothstep(.12, .5, tinted)).mul(tipGlow).mul(sin(G.time.mul(2.2).add(positionGeometry.x.mul(5))).mul(.25).add(.75)));
  const M = {
    hide: pbr('hide', { vertexColors: true, color: WHITE, rim: .3, bump: .55, roughness: .5 }),
    feather,
    mane: strands(.5, .5, .32)(pbr('hair', { vertexColors: true, rim: .2, roughness: .42, bump: .35, sheen: .2 })),
    gold: pbr('gold', { color: '#ffbf47', rim: .2 }),
    horn: pbr('gold', { color: '#ffc654', roughness: .24, emissive: vec3(1, .55, .16).mul(hornGlow).mul(smoothstep(-.1, .55, positionGeometry.y).mul(.9).add(.1)) }),
    gem: pbr('crystal', { vertexColors: true, roughness: .06, bump: .2, emissive: vec3(vertexColor()).mul(.55), rim: .5 }),
    leather: pbr('leather', { vertexColors: true, rim: .2, coat: .25 }),
    skin: pbr('skin', { vertexColors: true, color: '#f3b48f', rim: .22, sheenColor: '#ffb090', roughness: .48 }),
    gi: pbr('fabric', { vertexColors: true, color: WHITE, rim: .22, sheen: .3 }),
    trim: pbr('fabric', { vertexColors: true, rim: .22, sheen: .4 }),
    hair: strands(.5, .5, .4)(pbr('hair', { vertexColors: true, color: '#3d2318', rim: .12, roughness: .4, bump: .35, sheen: .15 })),
    gloss: pbr('plastic', { vertexColors: true, coat: .6 }),
  };
  M.hair.sheenColor.set('#b06a40').multiplyScalar(.4);
  return { M, hornGlow, tipGlow };
}

// Eyes are painted in the shader on a unit ball that looks along -z. `gaze` moves the iris.
function eyeMaterial(iris, irisLight, gaze) {
  const p = positionGeometry, q = p.xy.sub(gaze), r = length(q), soft = (a, b) => smoothstep(a + b, a - b, r);
  const white = vec3(.8, .8, .86).mul(smoothstep(.95, .2, p.y).mul(.45).add(.55));
  const ring = mix(vec3(...C(iris)), vec3(...C(irisLight)), smoothstep(.15, -.55, q.y).mul(smoothstep(.2, .5, r))).mul(fract(sin(q.y.atan(q.x).mul(31)).mul(3)).mul(.12).add(.92));
  let c = mix(white, ring, soft(.66, .025)); c = mix(c, vec3(.012, .008, .012), soft(.66, .025).mul(smoothstep(.54, .65, r))); c = mix(c, vec3(.008, .006, .008), soft(.36, .04));
  const spot = (x, y, s) => smoothstep(s, s * .75, length(q.sub(vec2(x, y)))), light = spot(-.2, .27, .19).add(spot(.24, -.22, .09).mul(.7));
  return pbr('plastic', { colorNode: c.mul(float(1).sub(light.min(1))), emissive: vec3(1.05).mul(light), roughness: .12, bump: .05, coat: 1, rim: .05, sheen: 0 });
}
const eyeBall = new THREE.SphereGeometry(1, 20, 14);
const lidShell = new THREE.SphereGeometry(1.07, 18, 7, 0, TAU, 0, Math.PI / 2);

// One eye with an upper lid and lashes. lid(0) open .. lid(1) closed.
function makeEye({ size, material, skin, gloss, lashColor, side, lashes, open }) {
  const eye = new THREE.Group(), ball = new THREE.Mesh(eyeBall, material), lid = new THREE.Group(), shell = new THREE.Mesh(lidShell, skin), S = new Strips(), dark = C(lashColor), tint = () => dark; eye.scale.set(...size);
  const rim = a => V(Math.sin(a) * 1.1, .0, -Math.cos(a) * 1.1), pts = []; for (let i = 0; i <= 16; i++) { const a = lerp(-1.35, 1.35, i / 16), p = rim(a); pts.push({ p, n: V(p.x, .55, p.z).normalize() }); }
  S.sweep(pts, { sides: 6, color: tint, section: (u, a) => { const outer = side > 0 ? u : 1 - u, r = (.035 + .075 * smooth(.1, .8, outer)) * Math.sin(Math.PI * clamp(.06 + u * .88)); return [Math.cos(a) * r * .8, Math.sin(a) * r]; } });
  for (let i = 0; i < lashes; i++) { const a = side * lerp(.55, 1.28, lashes > 1 ? i / (lashes - 1) : 0), p = rim(a), o = V(p.x, 0, p.z).normalize(), l = .3 + .1 * i; S.sweep(curve([p, p.clone().addScaledVector(o, l * .55).add(V(side * .05, .06, 0)), p.clone().addScaledVector(o, l * .8).add(V(side * .16, .3, 0))], 5).map(q => ({ p: q, n: V(0, 1, 0) })), { sides: 5, color: tint, section: (u, b) => { const r = .06 * (1 - u) + .006; return [Math.cos(b) * r, Math.sin(b) * r]; } }); }
  lid.add(shell, S.mesh(gloss)); eye.add(ball, lid); eye.traverse(o => { o.castShadow = false; o.receiveShadow = o.isMesh; });
  const set = k => { lid.rotation.x = lerp(open, -.95, k); }; set(0);
  return { eye, set };
}
const aim = (o, n) => o.quaternion.setFromUnitVectors(V(0, 0, -1), n);

// ---------------------------------------------------------------- the unicorn

function sculptUnicorn() {
  const s = new Sculpt({ res: .048, blend: .13, color: '#ffffff', softness: .1 });
  s.bone('body', null).bone('chest', 'body', 0, .02, -.3).bone('hip', 'body', 0, .06, .35).bone('neck1', 'chest', 0, .2, -.52).bone('neck2', 'neck1', 0, .62, -.76).bone('head', 'neck2', 0, 1.04, -.94);
  for (const x of LEFT_RIGHT) {
    const n = sideName(x);
    s.bone('ear' + n, 'head', .12 * x, 1.27, -.93);
    s.bone('front' + n, 'chest', .2 * x, -.08, -.46).bone('knee' + n, 'front' + n, .2 * x, -.52, -.48).bone('fetlock' + n, 'knee' + n, .2 * x, -.9, -.47);
    s.bone('hind' + n, 'hip', .19 * x, .02, .5).bone('gaskin' + n, 'hind' + n, .21 * x, -.36, .4).bone('hock' + n, 'gaskin' + n, .21 * x, -.64, .7).bone('pastern' + n, 'hock' + n, .21 * x, -.95, .66);
  }
  // Barrel: deep girth, tucked flank, round croup
  s.ball('chest', [0, -.04, -.36], [.33, .37, .34], { k: .2 }); s.ball('body', [0, .02, .02], [.32, .33, .42], { k: .2 }); s.ball('hip', [0, .07, .47], [.33, .32, .37], { k: .2 });
  s.ball('chest', [0, -.03, -.58], [.23, .26, .19], { k: .16 }); s.limb('body', [0, .28, -.3], [0, .3, .4], .1, .12, { k: .14 });
  // Neck with a crest and a throat
  s.limb('neck1', [0, .1, -.46], [0, .5, -.7], .29, .2, { k: .18 }); s.limb('neck2', [0, .5, -.7], [0, .92, -.86], .2, .155, { k: .14 }); s.limb('neck2', [0, .5, -.58], [0, 1.0, -.76], .1, .09, { k: .14 });
  // Head: round skull, big cheeks, slim bridge, soft muzzle
  const h = 'head';
  s.ball(h, [0, 1.13, -1.03], [.2, .195, .22], { k: .12 }); s.limb(h, [0, 1.09, -1.12], [0, .95, -1.42], .15, .098, { k: .1 });
  s.ball(h, [0, .905, -1.45], [.118, .1, .12], { k: .09, color: '#ffe3ea' }); s.ball(h, [0, .835, -1.4], [.075, .052, .08], { k: .06, color: '#ffe3ea' });
  s.mirror(x => {
    const n = sideName(x);
    s.ball(h, [.095 * x, .985, -1.08], [.095, .13, .135], { k: .09 }); s.ball(h, [.05 * x, .925, -1.52], [.05, .045, .05], { k: .05, color: '#ffd9e4' });
    s.ball(h, [.1 * x, 1.2, -1.15], [.06, .035, .06], { k: .08 });
    s.cut.ball(h, [.056 * x, .935, -1.575], [.017, .024, .03], { k: .03, rot: [0, 0, -.5 * x] });
    s.ball('ear' + n, [.125 * x, 1.35, -.94], [.058, .14, .042], { k: .045, rot: [0, 0, -.2 * x] }); s.cut.ball('ear' + n, [.128 * x, 1.36, -.99], [.036, .11, .034], { k: .03, rot: [0, 0, -.2 * x] });
    // Legs with real joints: elbow, knee, fetlock; stifle, hock, fetlock
    s.ball('chest', [.18 * x, -.02, -.44], [.16, .27, .19], { k: .14 });
    s.limb('front' + n, [.2 * x, -.12, -.46], [.2 * x, -.5, -.48], .145, .083, { k: .12 }); s.ball('knee' + n, [.2 * x, -.52, -.485], [.08, .09, .085], { k: .05 });
    s.limb('knee' + n, [.2 * x, -.54, -.48], [.2 * x, -.88, -.47], .072, .062, { k: .05 }); s.ball('fetlock' + n, [.2 * x, -.9, -.47], .074, { k: .04 });
    s.limb('fetlock' + n, [.2 * x, -.92, -.475], [.2 * x, -1.0, -.505], .068, .075, { k: .04 });
    s.ball('hip', [.17 * x, .04, .5], [.18, .3, .27], { k: .14 }); s.limb('hind' + n, [.19 * x, -.08, .5], [.21 * x, -.36, .4], .2, .125, { k: .13 });
    s.limb('gaskin' + n, [.21 * x, -.36, .41], [.21 * x, -.62, .69], .12, .072, { k: .09 }); s.limb('hock' + n, [.21 * x, -.6, .74], [.21 * x, -.68, .705], .06, .07, { k: .05 });
    s.limb('hock' + n, [.21 * x, -.66, .7], [.21 * x, -.93, .66], .072, .062, { k: .05 }); s.ball('pastern' + n, [.21 * x, -.95, .66], .074, { k: .04 });
    s.limb('pastern' + n, [.21 * x, -.97, .655], [.21 * x, -1.05, .625], .068, .075, { k: .04 });
  });
  const rose = C('#ff9fc0'), lav = C('#d9ccff'), blush = C('#ffa9c4'), inner = C('#ff9ab8');
  s.paint((p, n, c) => {
    const ax = Math.abs(p.x);
    if (p.y < -.55) c.lerp(lav, smooth(-.55, -1.05, p.y) * .35);
    if (p.y > .8) { c.lerp(blush, .75 * smooth(.09, .02, Math.hypot(ax - .16, p.y - 1.0, (p.z + 1.23) * .8))); c.lerp(rose, .4 * smooth(-1.42, -1.56, p.z)); if (p.y > 1.27 && ax > .06 && n.z < -.1) c.lerp(inner, smooth(.05, .02, Math.hypot(ax - .128 - (p.y - 1.36) * .2, (p.y - 1.36) * .33)) * .85); }
    if (Math.hypot(ax - .056, p.y - .935, p.z + 1.575) < .032) c.lerp(C('#a8607c'), .8);
  });
  return s;
}

function hoofGeometry() {   // rounded wall, flat sole with a frog
  const g = new THREE.LatheGeometry([[0, -.105], [.1, -.105], [.115, -.095], [.112, -.07], [.09, .005], [.078, .02], [0, .02]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i); P.setZ(i, P.getZ(i) * 1.08 - (.02 - y) * .32); } g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(P.count).fill(C('#d77fa8').toArray()).flat(), 3)); return g;
}
function hornGeometry(length, radius) {
  const g = new THREE.CylinderGeometry(1, 1, 1, 18, 40, true), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const t = P.getY(i) + .5, a = Math.atan2(P.getZ(i), P.getX(i)), turns = t * 5.2 * TAU, r = (radius * (1 - t) ** .92 + .003) * (.84 + .2 * Math.sqrt(Math.abs(Math.sin((a + turns) * .5)))); P.setXYZ(i, Math.cos(a) * r, t * length, Math.sin(a) * r); }
  g.computeVertexNormals(); return g;
}

// A wing in its spread pose: x outward along the arm, z back along the feathers, y up.
function buildWing(side, chest, chestAt) {
  const root = new THREE.Bone(), at = V(.24 * side, .22, -.34); root.position.subVectors(at, chestAt); chest.add(root);
  const J = [V(0, 0, 0), V(.46, 0, .1), V(.92, 0, -.06), V(1.2, 0, .02)], bones = [root], flex = [];
  for (let i = 1; i < 3; i++) { const b = new THREE.Bone(); b.position.subVectors(J[i], J[i - 1]); b.position.x *= side; bones[i - 1].add(b); bones.push(b); }
  const hinge = [V(.2, 0, .35), V(.62, 0, .4), V(1.3, 0, .4)]; hinge.forEach((h, i) => { const b = new THREE.Bone(); b.position.subVectors(h, J[i]); b.position.x *= side; bones[i].add(b); flex.push(b); });
  const S = new Strips(), arm = new THREE.CatmullRomCurve3([V(-.05, 0, .02), J[1].clone(), J[2].clone(), J[3].clone()], false, 'centripetal'), place = p => V(p.x * side + at.x, p.y + at.y, p.z + at.z);
  const boneMix = x => { const a = smooth(.3, .6, x), b = smooth(.76, 1.04, x); return [(1 - a), a * (1 - b), b]; };
  const white = C('#ffffff'), pale = C('#ffe6f2'), pink = C('#ff9fd0'), hot = C('#f56fc0'), tmp = C();
  const feather = (s, { from, len, ang, w, y, lift, sheet, tone, camber = .16 }) => {
    const r = arm.getPoint(s).add(V(0, y, from)), a = ang, dir = V(Math.cos(a), 0, Math.sin(a)), across = V(-Math.sin(a), 0, Math.cos(a)), mixW = boneMix(r.x), path = [], seg = sheet ? 4 : 7;
    for (let i = 0; i <= seg; i++) { const u = i / seg, p = r.clone().addScaledVector(dir, len * u).addScaledVector(across, -len * .1 * u * u).add(V(0, lift * u - camber * .35 * len * u * u, 0)); path.push({ p: place(p), n: V(across.x * side * .16, y < 0 ? -1 : 1, across.z * .16).normalize() }); }
    const skin = u => { const f = sheet ? 0 : smooth(.3, 1, u) * .85, o = []; mixW.forEach((m, i) => { if (m > .001) { if (f < 1) o.push([bones[i], m * (1 - f)]); if (f > 0) o.push([flex[i], m * f]); } }); return o.slice(0, 4); };
    const shape = u => w * Math.pow(Math.sin(Math.PI * clamp(.1 + .82 * Math.pow(u, .9))), .6) * (1 - .92 * smooth(.86, 1, u));
    S.sweep(path, { sides: sheet ? 4 : 6, open: sheet, flip: false, skin, uvScale: 1, color: (u, b) => tone(tmp, u), section: (u, b) => { const c = Math.cos(b), k = Math.sin(b), W = shape(u); return sheet ? [c * W, k * W * .26 - .004] : [c * W, (k * .1 - c * c * .12) * W + (Math.abs(k) > .9 ? k * .006 : 0)]; } });
  };
  const N = 20;
  for (let i = 0; i < N; i++) { const s = i / (N - 1), k = Math.max(0, (s - .45) / .55); feather(lerp(.03, 1, s ** .85), { from: 0, len: lerp(.52, .66, smooth(0, .5, s)) + .5 * smooth(.45, .92, s) - .06 * smooth(.92, 1, s), ang: lerp(1.75, 1.3, smooth(0, .55, s)) - 1.12 * k ** 1.25, w: lerp(.082, .07, s), y: (i % 2) * .003, lift: 0, tone: (c, u) => c.copy(white).lerp(pale, smooth(.1, .4, u)).lerp(pink, smooth(.35, .8, u)).lerp(hot, smooth(.75, 1.05, u) * .8) }); }
  const row = (count, len, w, from, y, lift, tone, a0 = 1.72) => { for (let i = 0; i < count; i++) { const s = (i + .5) / count, k = Math.max(0, (s - .5) / .5); feather(lerp(.02, .99, s), { from, len: len * (1 + .25 * k), ang: lerp(a0, 1.32, smooth(0, .6, s)) - .85 * k ** 1.3, w, y, lift, sheet: true, tone }); } };
  const t1 = (c, u) => c.copy(white).lerp(pink, smooth(.45, 1.05, u) * .55), t2 = (c, u) => c.copy(white).lerp(pale, u * .6);
  row(15, .4, .062, 0, .02, .01, t1); row(14, .27, .062, -.01, .04, .008, t2); row(12, .17, .06, -.03, .056, 0, t2);
  row(14, .38, .072, 0, -.02, -.01, t1); row(12, .22, .066, -.01, -.038, -.006, t2);
  S.sweep(arm.getPoints(22).map(p => ({ p: place(p), n: V(0, 1, 0) })), { sides: 10, color: () => white, skin: u => { const x = arm.getPoint(u).x; return boneMix(x).map((m, i) => [bones[i], m]).filter(m => m[1] > .001); }, section: (u, a) => { const r = lerp(.105, .032, smooth(0, .95, u)) * (1 - .8 * smooth(.94, 1, u)); return [Math.cos(a) * r, Math.sin(a) * r * .8]; } });
  root.updateWorldMatrix(true, true);
  return { bones, flex, strips: S, side };
}

function buildUnicorn(kit) {
  const { M } = kit, s = sculptUnicorn(), body = s.rig(new THREE.SkinnedMesh(twoDensity(s, .024, V(0, 1.2, -1.2), .44), M.hide)), on = surfaceOf(s), { bones, at } = body;
  const add = (bone, o) => s.attach(body, bone, o), gemColors = ['#ff3d9a', '#38c8ff', '#b26bff'].map(C);
  const gemGeo = new THREE.SphereGeometry(1, 10, 6), jewel = (p, n, r, color, stretch = 1) => {
    const g = new THREE.Group(), ge = gemGeo.clone(); ge.setAttribute('color', new THREE.Float32BufferAttribute(new Array(ge.attributes.position.count).fill(gemColors[color].toArray()).flat(), 3));
    const stone = new THREE.Mesh(ge, M.gem), rim = new THREE.Mesh(new THREE.TorusGeometry(r * 1.12, r * .24, 5, 16), M.gold); stone.scale.set(r, r * stretch, r * .55); rim.scale.y = stretch; g.add(stone, rim); g.position.copy(p); g.quaternion.setFromUnitVectors(V(0, 0, 1), n); return g;
  };
  // Horn, hooves and gold hoof rings
  const horn = new THREE.Mesh(hornGeometry(.56, .056), M.horn), hornAt = on.cast(V(0, 1.6, -1.45), V(0, -1.05, 1), -.02); horn.position.copy(hornAt.p); horn.quaternion.setFromUnitVectors(V(0, 1, 0), V(0, .82, -.57).normalize()); add('head', horn);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(.06, .013, 6, 18).rotateX(Math.PI / 2), M.gold); collar.position.y = .03; horn.add(collar);
  const hoof = hoofGeometry(), ring = new THREE.TorusGeometry(.082, .017, 6, 18).rotateX(Math.PI / 2);
  for (const x of LEFT_RIGHT) for (const [b, p] of [['fetlock', V(.2 * x, -1.0, -.505)], ['pastern', V(.21 * x, -1.05, .625)]]) {
    const n = b + sideName(x), hf = new THREE.Mesh(hoof, M.leather); hf.position.copy(p); add(n, hf); const r = new THREE.Mesh(ring, M.gold); r.position.copy(p).add(V(0, .03, 0)); add(n, r); 
    const cuff = new THREE.Mesh(ring, M.gold); cuff.scale.set(.93, 1, .93); cuff.position.set(p.x, p.y + .32, b === 'fetlock' ? -.473 : .68); add((b === 'fetlock' ? 'knee' : 'hock') + sideName(x), cuff);
    add(n, jewel(V(p.x, p.y + .03, p.z - .09), V(0, 0, -1), .022, 0));
  }
  // Eyes, brows of light, and a gentle smile
  const gaze = uniform(new THREE.Vector2(0, 0)), eyeMat = eyeMaterial('#3a1f6e', '#9a6bff', gaze), eyes = [];
  for (const x of LEFT_RIGHT) { const hit = on.cast(V(.75 * x, 1.12, -1.75), V(-.6 * x, 0, .62)), e = makeEye({ size: [.068, .084, .05], material: eyeMat, skin: M.hide, gloss: M.gloss, lashColor: '#1a1020', side: x, lashes: 4, open: .72 }); e.eye.position.copy(hit.p).addScaledVector(hit.n, -.016); aim(e.eye, V(hit.n.x * .6, hit.n.y * .3, hit.n.z).normalize()); add('head', e.eye); eyes.push(e); }
  const face = new Strips(), line = C('#8d4a66'); { const pts = []; for (let i = -8; i <= 8; i++) { const k = i / 8; pts.push(on.cast(V(k * .125, .872 + .036 * k * k, -1.9 + .16 * k * k), V(-k * .06, 0, 1), .0005)); } face.sweep(pts, { sides: 5, color: () => line, section: (u, a) => tubeSection(.0055 * Math.sin(Math.PI * clamp(.1 + .8 * u)))(u, a) }); } add('head', face.mesh(M.gloss));

  // Gold and pink harness, fitted to the body
  const straps = new Strips(), gold = new Strips(), one = C('#ffffff'), plum = C(PLUM), rose = C(PINK), strap = (S, pts, w, t, c, loop = false) => S.sweep(pts, { sides: 8, loop, section: strapSection(w, t), color: () => c });
  const around = (z, a, tilt = 0) => on.cast(V(Math.sin(a) * 1.1, Math.cos(a) * 1.1, z + tilt * Math.cos(a)), V(-Math.sin(a), -Math.cos(a), 0), .012);
  { const pts = []; for (let i = 0; i < 40; i++) pts.push(around(-.02, i / 40 * TAU)); strap(straps, pts, .034, .009, plum, true); }
  const breast = []; for (let i = 0; i <= 30; i++) { const k = i / 15 - 1, a = k * 1.75; breast.push(on.cast(V(Math.sin(a) * 1.2, .18 - .26 * Math.cos(a * .85), -.42 - Math.cos(a) * 1.2), V(-Math.sin(a), .02, Math.cos(a)), .012)); }
  const chestGear = new Strips(), chestGold = new Strips(); strap(chestGear, breast, .026, .009, rose); for (const o of [-.03, .03]) chestGold.sweep(breast.map(b => { const q = on.snap(b.p.clone().add(V(0, o, 0)), .012); return q; }), { sides: 6, section: tubeSection(.009), color: () => one });
  add('chest', chestGear.mesh(M.leather)); add('chest', chestGold.mesh(M.gold)); add('chest', jewel(breast[15].p.clone().addScaledVector(breast[15].n, .01), breast[15].n, .06, 0, 1.25)); for (const i of [7, 23]) add('chest', jewel(breast[i].p, breast[i].n, .032, 1));

  // Saddle blanket with a gold hem and jewels
  const Z0 = -.2, Z1 = .4, cover = (a, z) => around(z, a), hem = [], cols = 26, rows = 9, P = [], K = [], I = [], half = z => 1.62 - .3 * Math.abs((z - Z0) / (Z1 - Z0) * 2 - 1) ** 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const z = lerp(Z0, Z1, j / rows), { p, n } = cover((i / cols * 2 - 1) * half(z), z); p.addScaledVector(n, .012); P.push(p.x, p.y, p.z); K.push(plum.r, plum.g, plum.b); if (i < cols && j < rows) { const q = j * (cols + 1) + i; I.push(q, q + cols + 1, q + 1, q + 1, q + cols + 1, q + cols + 2); } }
  const cloth = new THREE.BufferGeometry(); cloth.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cloth.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); cloth.setIndex(I); cloth.computeVertexNormals(); const blanket = new THREE.Mesh(cloth, M.leather); add('body', blanket);
  const edge = (a, z) => { const h = cover(a, z); h.p.addScaledVector(h.n, .016); return h; };
  for (let i = 0; i <= 26; i++) hem.push(edge((i / 13 - 1) * half(Z1), Z1)); for (let j = 1; j < 9; j++) hem.push(edge(half(lerp(Z1, Z0, j / 9)), lerp(Z1, Z0, j / 9))); for (let i = 0; i <= 26; i++) hem.push(edge(-(i / 13 - 1) * half(Z0), Z0)); for (let j = 1; j < 9; j++) hem.push(edge(-half(lerp(Z0, Z1, j / 9)), lerp(Z0, Z1, j / 9)));
  gold.sweep(hem, { sides: 8, loop: true, section: strapSection(.026, .012), color: () => one });
  for (const [a, z, c, r] of [[0, .4, 1, .045], [.62, .4, 0, .036], [-.62, .4, 0, .036], [1.2, .39, 1, .036], [-1.2, .39, 1, .036], [1.62, .1, 0, .042], [-1.62, .1, 0, .042]]) { const e = edge(a, z); add('body', jewel(e.p, e.n, r, c, 1.2)); }

  // Saddle: padded seat, cantle, pommel with a golden handle
  const seat = new Sculpt({ res: .032, blend: .07, color: '#7c2f95' }); seat.bone('root', null);
  seat.ball('root', [0, .375, .06], [.19, .07, .27]); seat.mirror(x => { seat.ball('root', [.15 * x, .32, .02], [.09, .1, .2]); seat.limb('root', [0, .475, .3], [.15 * x, .4, .25], .045, .04); }); seat.limb('root', [-.07, .44, -.17], [.07, .44, -.17], .05);
  add('body', seat.buildStatic(M.leather)); const sOn = surfaceOf(seat), rim = []; for (let i = 0; i <= 20; i++) { const k = i / 10 - 1; rim.push(sOn.snap(V(k * .19, .55 - .12 * k * k, .33 - .06 * k * k), .004)); } gold.sweep(rim, { sides: 8, section: tubeSection(.014), color: () => one });
  gold.sweep(curve([V(-.075, .46, -.17), V(-.07, .54, -.2), V(0, .575, -.215), V(.07, .54, -.2), V(.075, .46, -.17)], 16).map(p => ({ p, n: V(0, 0, -1) })), { sides: 8, section: tubeSection(.016), color: () => one }); add('body', jewel(V(0, .47, -.225), V(0, .2, -1).normalize(), .034, 0));
  add('body', straps.mesh(M.leather)); add('body', gold.mesh(M.gold));

  // Slim gold bridle
  const bridle = new Strips(), noseband = [], brow = []; for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; noseband.push(on.cast(V(Math.sin(a) * .5, 1.03 + Math.cos(a) * .5, -1.3 + Math.cos(a) * -.22), V(-Math.sin(a), -Math.cos(a), Math.cos(a) * .42).normalize(), .004)); } bridle.sweep(noseband, { sides: 6, loop: true, section: strapSection(.013, .006), color: () => one });
  for (const x of LEFT_RIGHT) { const pts = [V(.13 * x, .96, -1.29), V(.17 * x, 1.0, -1.16), V(.2 * x, 1.06, -1.0), V(.17 * x, 1.2, -.93), V(.08 * x, 1.3, -.9)]; bridle.sweep(curve(pts, 16).map(p => on.snap(p, .004)), { sides: 6, section: strapSection(.012, .006), color: () => one }); const j = on.snap(V(.14 * x, .97, -1.29), .008); add('head', jewel(j.p, j.n, .024, 0)); }
  add('head', bridle.mesh(M.gold));

  // Mane and tail: chains first, then all locks in one skinned mesh
  const chains = [], hairs = new Strips(), R = rng(11), crest = new THREE.CatmullRomCurve3([V(0, 1.33, -.98), V(0, 1.2, -.79), V(0, .93, -.66), V(0, .66, -.52), V(0, .44, -.34)]);
  for (let i = 0; i < 7; i++) for (const x of [-1, 1]) {
    if (x > 0 && i % 2) continue; const t = i / 6.3, p = on.snap(crest.getPoint(t), .0).p, bone = t < .22 ? 'head' : t < .6 ? 'neck2' : 'neck1', L = lerp(.62, .38, t) * (x > 0 ? .85 : 1);
    const pts = [p.clone().add(V(0, -.02, 0)), p.clone().add(V(.1 * x, .06, .06)), p.clone().add(V(.19 * x, -.02 - L * .1, .15)), p.clone().add(V(.225 * x, -L * .45, .22)), p.clone().add(V(.235 * x, -L * .8, .33)), p.clone().add(V(.25 * x, -L, .5))];
    const ch = new Chain(bones[bone], at[bone], pts, { stiff: 9, drag: 4, wind: .8, gravity: .5, phase: i * 1.7 + x, sway: 1 }); chains.push(ch);
    for (let m = 0; m < 3; m++) { const hue = (i * 1.35 + m * .8 + (x > 0 ? 3 : 0)) % 9 | 0; lock(hairs, ch, { root: V(R.range(-.02, .02), 0, (m - 1) * .07), tip: V(R.range(-.05, .05), R.range(-.06, .06), (m - 1) * .13), to: R.range(.82, 1), w: .068, t: .55, color: RAINBOW[hue], tipColor: RAINBOW[(hue + 1) % 9], out: q => V(x, .55, 0).normalize(), seg: 11 }); }
  }
  for (const [x, hue, L] of [[-1, 7, .34], [1, 0, .28], [-.35, 5, .2]]) {   // forelock around the horn
    const p = V(.03 * x, 1.33, -1.0), ch = new Chain(bones.head, at.head, [p, p.clone().add(V(.07 * x, .03, -.12)), p.clone().add(V(.15 * x, -.06, -.2)), p.clone().add(V(.2 * x, -.06 - L * .5, -.17)), p.clone().add(V(.24 * x, -.06 - L, -.09))], { stiff: 14, drag: 5, wind: .5, gravity: .3, phase: x * 2, sway: .5 }); chains.push(ch);
    for (let m = 0; m < 2; m++) lock(hairs, ch, { root: V(0, 0, m * .05), tip: V(.03 * m, .02, m * .06), w: .056, t: .5, color: RAINBOW[(hue + m) % 9], tipColor: RAINBOW[(hue + m + 1) % 9], out: q => V(q.x * 2, 1, -.4).normalize(), seg: 10 });
  }
  const tailChains = []; for (const x of [-1, 0, 1]) {
    const w = .1 * x, pts = [V(w * .4, .27, .8), V(w * .8, .4, .98), V(w * 1.5, .36, 1.2), V(w * 2.3, .2, 1.4), V(w * 3, -.02, 1.56), V(w * 3.4, -.22, 1.76), V(w * 3.7, -.3, 2.0)];
    const ch = new Chain(bones.hip, at.hip, pts, { stiff: 6, drag: 3.2, wind: .75, gravity: .7, phase: x * .8, sway: 1.5 }); chains.push(ch); tailChains.push(ch);
    for (let m = 0; m < 6; m++) { const k = (m + .5) / 6 - .5, i = (x + 1) * 3 + m * .5, low = m % 2, hue = clamp(Math.round(i * 1.0), 0, 8); lock(hairs, ch, { root: V(k * .07, low ? -.035 : .015, 0), tip: V(k * .34 + R.range(-.05, .05), (low ? -.1 : .06) + R.range(-.05, .05), R.range(-.1, .06)), to: R.range(.8, 1), w: .078, t: .6, curl: R.range(-.06, .12), color: RAINBOW[hue], tipColor: RAINBOW[Math.min(8, hue + (m % 3 ? 0 : 1))], out: () => V(x * .35, 1, .25).normalize(), seg: 13 }); }
  }
  body.updateMatrixWorld(true); const wings = LEFT_RIGHT.map(x => buildWing(x, bones.chest, at.chest)); body.updateMatrixWorld(true);
  const flow = hairs.skinned(M.mane), wingMeshes = wings.map(w => w.strips.skinned(M.feather));

  const seatNode = new THREE.Object3D(); seatNode.position.set(0, .5, .05); bones.body.add(seatNode); const pup = new THREE.Object3D(); pup.position.set(0, .4, .56); bones.body.add(pup);
  const tip = new THREE.Object3D(); tip.position.y = .56; horn.add(tip); const tailTip = new THREE.Object3D(); tailChains[1].bones.at(-1).add(tailTip); tailTip.position.z = .2;
  return { body, bones, rest: body.rest, wings, meshes: [flow, ...wingMeshes], chains, eyes, gaze, horn, saddle: seatNode, pupSeat: pup, hornTip: tip, tailTip };
}

// ---------------------------------------------------------------- Yuki

const YUKI_BONES = s => {
  s.bone('hips', null).bone('spine', 'hips', 0, .09, 0).bone('chest', 'spine', 0, .22, 0).bone('neck', 'chest', 0, .37, .01).bone('head', 'neck', 0, .43, .01);
  for (const x of LEFT_RIGHT) { const n = sideName(x); s.bone('arm' + n, 'chest', .13 * x, .32, 0).bone('fore' + n, 'arm' + n, .245 * x, .225, 0).bone('hand' + n, 'fore' + n, .345 * x, .135, 0).bone('leg' + n, 'hips', .075 * x, -.03, 0).bone('shin' + n, 'leg' + n, .105 * x, -.25, 0).bone('foot' + n, 'shin' + n, .12 * x, -.43, 0); }
};
function sculptGi() {
  const s = new Sculpt({ res: .027, blend: .06, color: '#ffffff', softness: .05 }); YUKI_BONES(s);
  s.ball('hips', [0, -.01, .005], [.135, .105, .12]); s.ball('spine', [0, .11, 0], [.128, .13, .108]); s.ball('chest', [0, .235, .0], [.14, .125, .112]); s.ball('chest', [0, .3, .01], [.125, .07, .09]);
  s.mirror(x => {
    const n = sideName(x);
    s.ball('chest', [.105 * x, .315, 0], [.075, .065, .075]); s.ball('arm' + n, [.15 * x, .312, 0], [.07, .068, .072], { k: .05 });
    s.limb('arm' + n, [.145 * x, .305, 0], [.245 * x, .225, 0], .066, .06, { k: .04 }); s.limb('fore' + n, [.245 * x, .225, 0], [.325 * x, .152, 0], .06, .074, { k: .04 });
    s.cut.limb('fore' + n, [.325 * x, .152, 0], [.36 * x, .12, 0], .052, .06, { k: .02 });
    s.limb('leg' + n, [.07 * x, -.04, .005], [.105 * x, -.24, 0], .098, .084, { k: .05 }); s.limb('shin' + n, [.105 * x, -.25, 0], [.118 * x, -.37, .003], .084, .08, { k: .05 });
  });
  return s;
}

function sculptHead() {   // colours multiply the skin tone, so they stay right for any skin
  const s = new Sculpt({ res: .019, blend: .07, color: '#ffffff' }); YUKI_BONES(s); const h = 'head';
  s.limb('neck', [0, .33, .015], [0, .47, .02], .062, .064, { k: .05 }); s.ball(h, [0, .7, .025], [.23, .222, .23], { k: .1 }); s.ball(h, [0, .605, -.035], [.212, .165, .182], { k: .1 }); s.ball(h, [0, .49, -.095], [.08, .048, .065], { k: .07 });
  s.mirror(x => { s.ball(h, [.105 * x, .565, -.105], [.1, .085, .09], { k: .07 }); s.ball(h, [.232 * x, .605, .035], [.034, .062, .046], { k: .025, rot: [0, .35 * x, -.12 * x] }); s.cut.ball(h, [.262 * x, .608, .012], [.02, .042, .028], { k: .02 }); s.cut.ball(h, [.094 * x, .628, -.262], [.058, .066, .045], { k: .07 }); });
  s.ball(h, [0, .588, -.224], [.022, .018, .022], { k: .03 }); s.ball(h, [0, .515, -.2], [.055, .02, .02], { k: .05 });
  // Open smile: a bowl with a flat top edge
  const mouth = (x, y, z) => { const a = Math.hypot(x / .062, (y - .553) / .05, (z + .21) / .055); const e = (a - 1) * .05; return Math.max(e, y - (.549 + x * x * 3.2)); };
  s.cut._add(h, mouth, V(0, .53, -.21), .075, { k: .012 });
  const blush = C('#ff8f86'), lip = C('#d8707a'), dark = C('#5a1420'), ear = C('#ff9d90'), nose = C('#ffb3a0');
  s.paint((p, n, c) => {
    const ax = Math.abs(p.x); c.lerp(blush, .75 * smooth(.075, .01, Math.hypot(ax - .135, (p.y - .562) * 1.25, Math.max(0, p.z + .1)))); if (ax > .22) c.lerp(ear, smooth(.032, .008, Math.hypot(p.y - .608, p.z - .012) * .7) * .6);
    c.lerp(nose, .5 * smooth(.03, .008, Math.hypot(p.x, p.y - .59, p.z + .245)));
    if (p.z < -.1) { const d = mouth(p.x, p.y, p.z - .006); c.lerp(lip, .5 * smooth(.008, .002, d)); if (p.z > -.2 + ax * .6 - .004 || d < -.004) c.lerp(dark, smooth(.004, -.003, d)); }
  });
  return s;
}

function fist(x) {   // knuckles forward along the forearm, thumb across
  const s = new Sculpt({ res: .015, blend: .02 }); s.bone('root', null); s.ball('root', [0, 0, 0], [.036, .038, .042]);
  for (let i = 0; i < 4; i++) { const z = -.03 + i * .02; s.limb('root', [.018, .02 - i * .002, z], [.046, .012, z], .0125, .013, { k: .008 }); s.limb('root', [.046, .012, z], [.034, -.018, z], .013, .012, { k: .008 }); }
  s.limb('root', [.0, -.008, -.042], [.032, -.02, -.036], .0135, .012, { k: .012 }); const g = s.geometry(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); if (x < 0) mirrorGeometry(g); return g;
}
function palm(x) {   // open hand for waving and casting
  const s = new Sculpt({ res: .015, blend: .02 }); s.bone('root', null); s.ball('root', [.014, 0, 0], [.036, .019, .036]); for (let i = 0; i < 4; i++) { const z = -.027 + i * .018; s.limb('root', [.03, 0, z], [.078 - Math.abs(i - 1.4) * .007, .002, z * 1.45], .012, .0095, { k: .009 }); }
  s.limb('root', [.0, 0, -.026], [.036, -.004, -.06], .0135, .0105, { k: .014 }); const g = s.geometry(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); if (x < 0) mirrorGeometry(g); return g;
}
function mirrorGeometry(g) { const P = g.attributes.position, N = g.attributes.normal, I = g.index.array; for (let i = 0; i < P.count; i++) { P.setX(i, -P.getX(i)); N.setX(i, -N.getX(i)); } for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } }

function buildYuki(kit) {
  const { M } = kit, s = sculptGi(), folds = (x, y, z) => { const ax = Math.abs(x), leg = smooth(-.12, -.22, y) * smooth(-.4, -.3, y), arm = smooth(.17, .23, ax), waist = smooth(.16, .11, Math.abs(y - .1)); return (.0032 + .006 * Math.max(leg, arm * .8, waist * .6)) * noise3(x * 9 + y * 14, y * 26 - ax * 12, z * 11 + 4); };
  const gi = s.rig(new THREE.SkinnedMesh(emboss(s.geometry(), folds), M.gi)), { bones, at } = gi, on = surfaceOf(s), add = (b, o) => s.attach(gi, b, o);
  const trims = new Strips(), cloth = new Strips(), pink = C(PINK), hotPink = C('#ef5fa6'), belt = C(BELT), beltEdge = C(BELT_EDGE), stripe = C(STRIPE), one = C('#ffffff');

  // Head, neck and face
  const hs = sculptHead(), hg = hs.geometry(); hg.deleteAttribute('skinIndex'); hg.deleteAttribute('skinWeight'); const head = new THREE.Mesh(hg, M.skin); add('head', head); const face = surfaceOf(hs), front = (x, y, lift = 0) => face.cast(V(x, y, -.6), V(0, 0, 1), lift);
  const gaze = uniform(new THREE.Vector2(0, 0)), eyeMat = eyeMaterial('#3b1a0c', '#a5602a', gaze), eyes = [];
  for (const x of LEFT_RIGHT) { const hit = front(.093 * x, .632), e = makeEye({ size: [.054, .063, .036], material: eyeMat, skin: M.skin, gloss: M.gloss, lashColor: '#1c0f0c', side: x, lashes: 3, open: .7 }); e.eye.position.copy(hit.p).addScaledVector(hit.n, -.008); aim(e.eye, V(.3 * x, .02, -1).normalize()); add('head', e.eye); eyes.push(e); }
  const details = new Strips(), browColor = C('#2a1610'), brows = [];
  for (const x of LEFT_RIGHT) { const S = new Strips(), pts = []; for (let i = 0; i <= 10; i++) { const u = i / 10; pts.push(front(lerp(.045, .15, u) * x, .728 + .02 * Math.sin(Math.PI * (u * .75 + .12)), .002)); } S.sweep(pts, { sides: 6, color: () => browColor, section: (u, a) => { const r = .0125 * Math.sin(Math.PI * clamp(.16 + .8 * u)) ** .7; return [Math.cos(a) * r, Math.sin(a) * r * .45]; } }); const b = S.mesh(M.gloss); add('head', b); brows.push(b); b.userData.y = b.position.y; }
  const tooth = C('#f4f0ea'), tongue = C('#ff7f8c'); { const pts = []; for (let i = -6; i <= 6; i++) { const k = i / 6; pts.push({ p: V(k * .044, .5475 + k * k * .0055 - .004, -.206 + k * k * .012), n: V(0, 0, -1) }); } details.sweep(pts, { sides: 6, color: () => tooth, section: strapSection(.0085, .008) }); details.sweep([[-.032], [-.018], [0], [.018], [.032]].map(([q]) => ({ p: V(q, .515 + q * q * 4, -.185), n: V(0, .4, -1).normalize() })), { sides: 8, color: () => tongue, section: (u, a) => { const r = .016 * Math.sin(Math.PI * clamp(.15 + .7 * u)); return [Math.cos(a) * r, Math.sin(a) * r]; } }); } add('head', details.mesh(M.gloss));

  // Gi: crossed lapels, pink cuffs, skirt of the jacket, belt, boots, and a lotus on the back
  const skinOf = (list) => () => list, chestBone = [[bones.chest, 1]];
  const lapel = (x, lift) => { const pts = [V(0, .385, .085), V(.05 * x, .385, .06), V(.072 * x, .365, 0), V(.06 * x, .32, -.075), V(.02 * x, .25, -.12), V(-.035 * x, .17, -.12), V(-.06 * x, .1, -.11)]; cloth.sweep(curve(pts, 26).map(p => on.snap(p, lift)), { sides: 8, color: () => pink, section: strapSection(.019, .007), skin: u => { const k = smooth(.7, 1, u); return [[bones.chest, 1 - k], [bones.spine, k]]; } }); };
  lapel(-1, .004); lapel(1, .01);
  for (const x of LEFT_RIGHT) { const n = sideName(x), d = V(.08 * x, -.073, 0).normalize(), c = V(.325 * x, .152, 0), ringPts = (r, o) => { const e1 = V(0, 0, 1), e2 = V().crossVectors(d, e1).normalize(), a = []; for (let i = 0; i < 24; i++) { const t = i / 24 * TAU, q = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t)); a.push({ p: c.clone().addScaledVector(d, o).addScaledVector(q, r), n: q }); } return a; }; cloth.sweep(ringPts(.075, .012), { sides: 8, loop: true, color: () => pink, section: strapSection(.022, .008), skin: skinOf([[bones['fore' + n], 1]]) }); }
  const legMix = (a, u) => { const f = Math.max(0, Math.cos(a)) ** .6, r = smooth(-.5, .5, Math.sin(a)), k = clamp((.25 + .6 * f) * smooth(0, .4, u)); return [[bones.hips, 1 - k], [bones.legR, k * r], [bones.legL, k * (1 - r)]]; };
  const skirt = new Strips(), hemS = new Strips(); for (const [a0, a1, lift] of [[-1.35, .12, .0], [-.12, 1.35, .006], [1.62, 4.66, 0]]) {   // left front, right front, back (0 = front)
    const path = []; for (let i = 0; i <= 8; i++) path.push(i / 8); const K = 12, rowsP = path.map(u => { const y = lerp(.085, -.125, u), r = lerp(1, 1.34, u ** .8); return Array.from({ length: K + 1 }, (_, k) => { const a = lerp(a0, a1, k / K), w = 1 + .02 * Math.sin(a * 9) * u; return V(Math.sin(a) * .138 * r * w, y, -Math.cos(a) * .124 * r * w - (lift ? .006 : 0)); }); });
    const base = skirt.P.length / 3; rowsP.forEach((row, i) => row.forEach((p, k) => { const a = lerp(a0, a1, k / K), u = i / 8; skirt.P.push(p.x, p.y, p.z); skirt.K.push(1, 1, 1); skirt.T.push(k / K, u); const w = legMix(a, u); for (let j = 0; j < 4; j++) { skirt.SI.push(w[j] ? skirt.boneIndex(w[j][0]) : 0); skirt.SW.push(w[j]?.[1] ?? 0); } }));
    for (let i = 0; i < 8; i++) for (let k = 0; k < K; k++) { const q = base + i * (K + 1) + k; skirt.I.push(q, q + 1, q + K + 1, q + 1, q + K + 2, q + K + 1); }
    const border = [...rowsP.map(r => [r[0], a0]), ...rowsP[8].slice(1, -1).map((p, k) => [p, lerp(a0, a1, (k + 1) / K)]), ...rowsP.map(r => [r[K], a1]).reverse()]; cloth.sweep(border.map(([p, a]) => ({ p, n: V(Math.sin(a), .1, -Math.cos(a)).normalize() })), { sides: 6, color: () => pink, section: strapSection(.011, .006), skin: q => { const i = Math.round(q * (border.length - 1)), [p, a] = border[i]; return legMix(a, clamp((.085 - p.y) / .21)); } });
  }
  // Blue karate belt with a white stripe along its middle: waist loop, knot, and two flying ends further down
  const beltColor = (u, a) => Math.abs(Math.cos(a)) > .9 ? beltEdge : belt;
  { const pts = [], y = .095; for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, h = on.cast(V(Math.sin(a) * .2, y + .004 * Math.cos(a), -Math.cos(a) * .2), V(-Math.sin(a), 0, Math.cos(a)), .01); pts.push(h); } for (const [w, t, c] of [[.031, .009, beltColor], [.0085, .0125, () => stripe]]) cloth.sweep(pts, { sides: 8, loop: true, color: c, section: strapSection(w, t), skin: skinOf([[bones.spine, .6], [bones.hips, .4]]) }); }
  const knot = new Sculpt({ res: .012, blend: .02, color: BELT }); knot.bone('root', null); knot.box('root', [0, .093, -.138], [.034, .036, .022], .014, { rot: [0, 0, .5] });
  knot.paint((p, n, c) => { if (Math.abs((p.y - .093) * .88 - p.x * .48) < .0095) c.copy(stripe); }); add('spine', knot.buildStatic(M.trim));
  // Lotus: five petals pressed onto the back
  { const petals = [[-1.3, .062], [1.3, .062], [-.68, .078], [.68, .078], [0, .088]]; for (const [a, L] of petals) { const pts = []; for (let i = 0; i <= 7; i++) { const u = i / 7; pts.push(on.cast(V(Math.sin(a) * L * u, .165 + Math.cos(a) * L * u - Math.abs(a) * .006, .5), V(0, 0, -1), .005 - .002 * Math.abs(a))); } cloth.sweep(pts, { sides: 6, color: u => u < .5 ? hotPink : pink, section: (u, b) => { const w = .023 * Math.sin(Math.PI * clamp(.06 + u * .93)) ** .8; return [Math.cos(b) * w, Math.sin(b) * .003]; }, skin: skinOf(chestBone) }); } }
  const boot = x => { const b = new Sculpt({ res: .023, blend: .03, color: PINK }); b.bone('root', null); b.limb('root', [.118 * x, -.36, 0], [.12 * x, -.46, .004], .068, .064); b.ball('root', [.123 * x, -.475, -.045], [.06, .045, .088]); b.ball('root', [.121 * x, -.47, .025], [.056, .05, .056]); b.box('root', [.122 * x, -.515, -.025], [.066, .014, .112], .013, { color: '#fff0f6', k: .008 }); b.cut.box('root', [.12 * x, -.56, 0], [.2, .032, .3], .002, { k: .004 }); b.ring('root', [.118 * x, -.345, 0], [0, 1, 0], .07, .024, { color: '#ff9fcb', k: .012 }); return b.buildStatic(M.leather); };
  for (const x of LEFT_RIGHT) add('foot' + sideName(x), boot(x));

  // Hands: a fist and an open palm on each wrist, one shown at a time
  const hands = LEFT_RIGHT.map(x => { const n = sideName(x), g = new THREE.Group(), a = new THREE.Mesh(fist(x), M.skin), b = new THREE.Mesh(palm(x), M.skin); g.add(a, b); g.position.set(.367 * x, .115, 0); g.rotation.z = -.74 * x; g.scale.setScalar(1.12); b.visible = false; add('hand' + n, g); return { fist: a, palm: b }; });

  // Hair: a smooth cap, then long locks from the centre part, over the head and down the back
  const chains = [], cap = new Sculpt({ res: .03, blend: .05 }); cap.bone('root', null); cap.ball('root', [0, .712, .042], [.25, .236, .246]); cap.ball('root', [0, .57, .12], [.2, .16, .15]); cap.cut.ball('root', [0, .57, -.24], [.215, .24, .235], { k: .03 }); cap.cut.ball('root', [0, .75, -.27], [.13, .11, .12], { k: .06 }); cap.cut.box('root', [0, .33, 0], [.4, .1, .4], .02, { k: .05 });
  cap.cut.limb('root', [0, .97, -.25], [0, .97, .2], .028, .028, { k: .05 }); const capMesh = cap.buildStatic(M.hair); { const g = capMesh.geometry, P = g.attributes.position, t = []; for (let i = 0; i < P.count; i++) t.push(Math.atan2(P.getX(i), P.getZ(i) + .1) * 1.2, P.getY(i) * 2.2); g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); for (let i = 0; i < P.count; i++) g.attributes.color.setXYZ(i, .72, .72, .72); } add('head', capMesh);
  const Hc = V(0, .706, .034), Hr = V(.252, .24, .25), over = (sx, a, end, n = 7) => { const d0 = V(sx * .06, Math.cos(a), Math.sin(a)).normalize(), d1 = end.clone().sub(Hc).divide(Hr).normalize(), ang = d0.angleTo(d1), out = []; for (let i = 0; i < n; i++) { const t = i / n, d = d0.clone().multiplyScalar(Math.sin((1 - t) * ang)).addScaledVector(d1, Math.sin(t * ang)).normalize(); out.push(d.multiply(Hr).multiplyScalar(1.015 + .05 * Math.sin(Math.PI * t) - .02 * (1 - t)).add(Hc)); } return out; };
  const locks = new Strips(), R = rng(5), away = q => V(q.x * 1.1, Math.max(0, q.y - .62) * 1.6, q.z - .03).normalize(), tones = ['#ffffff', '#e6dcd4', '#fff2e2', '#d2c4bc'];
  for (const x of [-2, -1, 0, 1, 2]) {
    const r = V(x * .08, .57 + .012 * Math.abs(x), .235 - .024 * x * x), ch = new Chain(bones.head, at.head, [r, V(r.x * 1.08, .47, r.z + .035), V(r.x * 1.06, .37, r.z + .045), V(r.x * 1.02, .27, r.z + .06), V(r.x, .18, r.z + .09), V(r.x * 1.1, .11, r.z + .15)], { stiff: 4.5, drag: 3.2, wind: 1.05, gravity: .55, phase: x * .7, sway: 1.1 }); chains.push(ch);
    for (let m = 0; m < 4; m++) { const sx = x ? Math.sign(x) : m % 2 ? 1 : -1, k = (m + .5) / 4 - .5, root = V(k * .085, 0, (m % 2 ? .012 : -.01)); lock(locks, ch, { pre: over(sx, lerp(1.25, .15, Math.abs(x) / 2) + k * .5, r.clone().add(root)), root, tip: V(k * .16 + R.range(-.02, .02), R.range(-.03, .03), m % 2 ? .03 : -.02), to: R.range(.84, 1), w: .047, t: .55, color: R.pick(tones), out: away, seg: 15 }); }
  }
  for (const x of LEFT_RIGHT) {   // locks that frame the face, in front of the ears
    const r = V(.236 * x, .6, -.045), ch = new Chain(bones.head, at.head, [r, V(.245 * x, .5, -.05), V(.235 * x, .4, -.062), V(.215 * x, .3, -.085), V(.2 * x, .21, -.08)], { stiff: 9, drag: 4, wind: .4, gravity: .8, phase: x, sway: .6 }); chains.push(ch);
    for (const [a, w, dz] of [[-.72, .044, -.02], [-.5, .046, .015], [-.28, .046, .05]]) lock(locks, ch, { pre: over(x, a, r.clone().add(V(0, 0, dz))), root: V(0, 0, dz), tip: V(0, 0, dz * 1.6), to: dz > 0 ? 1 : .9, w, t: .5, color: R.pick(tones), out: away, seg: 13 });
  }

  // Tiara
  const crown = new Sculpt({ res: .0115, blend: .012 }); crown.bone('root', null); const arc = (a, y = 0) => { const d = V(Math.sin(a), 0, -Math.cos(a)); return V(d.x * .226, .865 + y - .03 * a * a * .6, .02 + d.z * .165 + a * a * .02); }, peaks = [[0, .088], [.42, .062], [-.42, .062], [.82, .042], [-.82, .042]];
  for (let i = -10; i < 10; i++) { const p = arc(i / 10 * 1.25), q = arc((i + 1) / 10 * 1.25); crown.limb('root', p.toArray(), q.toArray(), .0115, .0115); }
  for (const [a, h] of peaks) { const t = arc(a, h); for (const o of [-.17, .17]) crown.limb('root', arc(a + o, .004).toArray(), t.toArray(), .0095, .0065); crown.ball('root', t.toArray(), .0145, { k: .004 }); } add('head', crown.buildStatic(M.gold));
  { const g = new THREE.SphereGeometry(1, 16, 10), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); P.setY(i, y * .95 + Math.abs(x) * .55 * (y > -.2 ? 1 : .4) - .15); } g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(P.count).fill(C('#ff3d9a').toArray()).flat(), 3)); const heart = new THREE.Mesh(g, M.gem); heart.scale.set(.023, .023, .013); heart.position.copy(arc(0, .03)).add(V(0, 0, -.012)); add('head', heart); }

  // Belt ends: from the knot around her left side, then streaming back where the chase camera sees them
  const beltEnds = []; for (const x of LEFT_RIGHT) { const y = .016 * x, l = x > 0 ? 1 : .86, pts = [V(-.015, .085 + y, -.15), V(-.095, .07 + y, -.15), V(-.17, .05 + y * 1.5, -.085), V(-.215 * l, .02 + y * 2, .0), V(-.25 * l, -.02 + y * 2.5, .1 * l), V(-.29 * l, -.07 + y * 3, .21 * l), V(-.34 * l, -.11 + y * 3.5, .32 * l)], ch = new Chain(bones.spine, at.spine, pts, { stiff: 2.4, drag: 2.6, wind: .8, gravity: .65, phase: x * 1.1, sway: 2.4 }); beltEnds.push(ch);
    const line = ch.curve.getPoints(18).map(q => ({ p: q, n: V(-1, .25, -.6).normalize() })), skin = u => ch.weights(u * ch.n);
    cloth.sweep(line, { sides: 8, color: beltColor, section: (u, a) => strapSection(.024 + .01 * u, .005)(u, a), skin }); cloth.sweep(line, { sides: 8, color: () => stripe, section: (u, a) => strapSection(.0068 + .0026 * u, .0072)(u, a), skin }); }
  gi.updateMatrixWorld(true);
  const meshes = [locks.skinned(M.hair), cloth.skinned(M.trim), skirt.skinned(M.gi)]; M.gi.side = THREE.DoubleSide;
  const ball = (bone, p, r) => ({ bone, at: p.sub(at[bone]), r, p: V() }), balls = [ball('head', V(0, .68, .03), .235), ball('chest', V(0, .26, .0), .17), ball('spine', V(0, .1, 0), .155), ball('hips', V(0, -.04, 0), .16)].map(b => ({ ...b, node: bones[b.bone] }));
  return { gi, bones, meshes, chains, beltEnds, cap: capMesh, eyes, gaze, brows, hands, balls };
}

// ---------------------------------------------------------------- poses

// Joint angles in radians. Names ending in * are mirrored to both sides (right side values).
const POSES = {
  ride: { spine: [-.16, 0, 0], chest: [-.06, 0, 0], head: [.2, 0, 0], 'arm*': [.1, 1.05, .1], 'fore*': [.15, .75, .2], 'leg*': [.72, -.15, .95], 'shin*': [-.95, 0, -.35], 'foot*': [.25, 0, 0] },
  cast: { spine: [-.2, .12, 0], chest: [-.04, .16, 0], head: [.2, -.2, 0], armR: [0, 1.5, .72], foreR: [0, .1, .02], armL: [-.2, -.7, .3], foreL: [.3, -1.1, 0] },
  charge: { spine: [.1, 0, 0], chest: [.14, 0, 0], head: [.12, 0, 0], 'arm*': [.1, .25, 1.25], 'fore*': [0, .3, .35] },
  release: { spine: [-.34, 0, 0], chest: [-.18, 0, 0], head: [.5, 0, 0], 'arm*': [0, 1.42, .72], 'fore*': [0, .12, 0], 'leg*': [.6, -.15, .95] },
  boost: { spine: [-.42, 0, 0], chest: [-.2, 0, 0], head: [.58, 0, 0] },
  cheer: { spine: [.08, 0, 0], chest: [.1, 0, 0], head: [.12, 0, 0], 'arm*': [0, 0, 1.15], 'fore*': [0, .1, .28] },
  wave: { armL: [0, -.15, -1.0], foreL: [0, -.15, -.75], head: [.05, 0, -.12] },
  rest: { spine: [-.3, 0, 0], chest: [-.25, 0, 0], head: [-.12, .3, .12], 'arm*': [.1, 1.2, .2], 'fore*': [.1, .9, .1] },
  leap: { spine: [-.55, 0, 0], chest: [-.35, 0, 0], head: [-.35, 0, 0], 'arm*': [.1, 1.2, -.1], 'fore*': [.2, 1.15, 0], 'leg*': [1.75, 0, .22], 'shin*': [-2.15, 0, -.1], 'foot*': [-.4, 0, 0] },
  strike: { spine: [0, .1, .1], chest: [0, .2, .06], head: [.1, -1.15, -.1], armR: [0, .1, .55], foreR: [0, .4, .2], armL: [.1, -1.25, .15], foreL: [.2, -1.5, 0], legR: [.12, -.2, 1.42], shinR: [0, 0, 0], footR: [.35, 0, .1], legL: [1.25, 0, -.35], shinL: [-1.95, 0, 0], footL: [-.4, 0, 0] },
  back: { spine: [.3, 0, 0], chest: [.25, 0, 0], head: [.35, 0, 0], 'arm*': [.1, .25, 1.35], 'fore*': [0, .1, .1], 'leg*': [.95, 0, .16], 'shin*': [-1.2, 0, 0], 'foot*': [-.6, 0, 0] },
};
const JOINTS = ['spine', 'chest', 'neck', 'head', ...['arm', 'fore', 'hand', 'leg', 'shin', 'foot'].flatMap(n => [n + 'L', n + 'R'])];
for (const [name, p] of Object.entries(POSES)) { const f = new Float32Array(JOINTS.length * 3), set = new Uint8Array(JOINTS.length); for (const [j, [x, y, z]] of Object.entries(p)) for (const [q, m] of j.endsWith('*') ? [[j.slice(0, -1) + 'R', 1], [j.slice(0, -1) + 'L', -1]] : [[j, 1]]) { const i = JOINTS.indexOf(q); f.set([x, y * m, z * m], i * 3); set[i] = 1; } POSES[name] = { f, set }; }

// ---------------------------------------------------------------- put together

// Join the small rigid parts that hang on the same bone and share a material, to save draw calls.
function mergeRigid(root, keep) {
  const nodes = []; root.traverse(o => { if (o.isBone) nodes.push(o); });
  for (const bone of nodes) {
    const groups = new Map(), inv = new THREE.Matrix4(); bone.updateWorldMatrix(true, true); inv.copy(bone.matrixWorld).invert();
    const visit = o => { if (o.isBone || keep.has(o)) return; if (o.isMesh) { if (!groups.has(o.material)) groups.set(o.material, []); groups.get(o.material).push(o); } o.children.forEach(visit); }; bone.children.forEach(visit);
    for (const [material, list] of groups) {
      if (list.length < 2) continue;
      const geos = list.map(o => { const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)), n = g.attributes.position.count; g.deleteAttribute('uv'); if (!g.attributes.color) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3)); return g; });
      const m = new THREE.Mesh(THREE.mergeGeometries(geos), material); m.castShadow = m.receiveShadow = true; list.forEach(o => o.removeFromParent()); bone.add(m);
    }
  }
}

export function createYuki() {
  const kit = makeMaterials(), { M, hornGlow, tipGlow } = kit, uni = buildUnicorn(kit), yuki = buildYuki(kit);
  mergeRigid(uni.body, new Set([uni.horn, uni.saddle, uni.pupSeat, ...uni.eyes.map(e => e.eye)]));
  mergeRigid(yuki.gi, new Set([yuki.cap, ...yuki.eyes.map(e => e.eye), ...yuki.brows, ...yuki.hands.flatMap(h => [h.fist, h.palm])]));
  const group = new THREE.Group(), tilt = new THREE.Group(), rider = new THREE.Object3D(), pivot = new THREE.Object3D();
  group.name = 'yuki'; group.add(tilt); tilt.add(uni.body, ...uni.meshes); uni.saddle.add(rider); rider.add(pivot); pivot.add(yuki.gi, ...yuki.meshes);
  yuki.balls.push({ node: uni.saddle, at: V(0, -.5, -.08), r: .43, p: V() });   // belt ends slide over the saddle blanket
  const J = JOINTS.map(n => yuki.bones[n]), cur = new Float32Array(J.length * 3), tgt = new Float32Array(J.length * 3); cur.set(POSES.ride.f);
  const apply = (pose, k = 1) => { const { f, set } = POSES[pose]; for (let i = 0; i < J.length; i++) if (set[i]) for (let a = i * 3; a < i * 3 + 3; a++) tgt[a] += (f[a] - tgt[a]) * k; };
  const idx = Object.fromEntries(JOINTS.map((n, i) => [n, i * 3])), nudge = (n, x, y = 0, z = 0) => { const i = idx[n]; tgt[i] += x; tgt[i + 1] += y; tgt[i + 2] += z; };
  const S = { vx: 0, vy: 0, fire: 0, boost: 0, special: 0, release: 0, bubble: 0, cheer: 0, lobby: 0, hurt: 0, gait: 0, flap: 0, spin: 0, turn: 0, lean: 0, kick: 0, stage: '', stageTime: 0, shot: 0 };
  const frameInv = new THREE.Matrix4(), wind = V(), back = V(), B = uni.bones, RB = uni.rest, q0 = new THREE.Quaternion(), mats = Object.values(M);
  const hold = (k, to, rate, dt) => S[k] = damp(S[k], to, rate, dt);
  const showHands = (l, r) => { yuki.hands[0].fist.visible = !l; yuki.hands[0].palm.visible = !!l; yuki.hands[1].fist.visible = !r; yuki.hands[1].palm.visible = !!r; };

  function poseUnicorn(dt, s, t) {
    const air = 1 - S.lobby, calm = 1 - S.bubble * .8, go = air * calm; S.gait += dt * TAU * lerp(.35, 1.05 + S.boost * .5, go); S.flap += dt * TAU * (lerp(.55, 1.15, go) + S.boost * .5 + Math.max(0, S.vy) * .55 + S.special * .3);
    const g = S.gait, w = S.flap, beat = Math.sin(w), rear = S.special * (1 - S.release), thrust = S.release;
    tilt.position.y = -beat * .05 * calm + Math.sin(t * 1.7) * .03; tilt.rotation.set(S.vy * .34 + S.cheer * .35 + rear * .22 - thrust * .1 + Math.sin(g + .4) * .035 * go, -S.vx * .24 - S.lobby * .62, -S.vx * .62 + Math.sin(t * 1.3) * .02 + S.hurt * Math.sin(t * 40) * .06);
    // Canter in the air: reaching front legs, driving hind legs, tucked while resting
    for (const x of LEFT_RIGHT) {
      const n = sideName(x), a = g + (x > 0 ? 0 : .9), f = Math.sin(a), h = Math.sin(a + 2.5), stretch = S.boost;
      B['front' + n].rotation.set(lerp(lerp(.5 + f * .42 * go, .9 + .1 * f, stretch), 1.0, S.bubble) + S.cheer * .5 + rear * .5 + S.lobby * (.3 * (x > 0) - .15), 0, x * .05);
      B['knee' + n].rotation.x = -lerp(lerp(1.15 + .55 * Math.cos(a) * go, .7, stretch), 1.7, S.bubble) - rear * .5 + S.lobby * .35 * (x < 0); B['fetlock' + n].rotation.x = -.45 - .35 * Math.cos(a - .6) * go;
      B['hind' + n].rotation.set(lerp(lerp(-.28 + h * .38 * go, -.8 + .1 * h, stretch), .5, S.bubble) + S.lobby * .1 - S.cheer * .3, 0, x * .04); B['gaskin' + n].rotation.x = lerp(-.1 - .3 * Math.max(0, Math.cos(a + 2.5)) * go, -.7, S.bubble); B['hock' + n].rotation.x = lerp(.2 + .45 * Math.max(0, Math.cos(a + 2.5)) * go, .9, S.bubble) - stretch * .1; B['pastern' + n].rotation.x = -.5 - .3 * Math.cos(a + 2) * go;
    }
    B.chest.rotation.x = Math.sin(g + 1) * .03 * go; B.hip.rotation.x = -Math.sin(g + 1) * .05 * go; B.hip.rotation.y = -S.vx * .1; B.chest.rotation.y = S.vx * -.08;
    const nod = Math.sin(g + .9) * .05 * go, look = S.lobby * Math.sin(t * .5) * .35 * smooth(.2, .8, Math.sin(t * .23) * .5 + .5);
    B.neck1.rotation.set(-.18 + nod + rear * .3 - thrust * .34 - S.lobby * .16 - S.boost * .18 - S.bubble * .2, -S.vx * .12 + look * .3 + S.lobby * .4, -S.vx * .05); B.neck2.rotation.set(-.08 + nod + rear * .2 - thrust * .1 - S.lobby * .1 - S.bubble * .2, -S.vx * .14 + look * .3 + S.lobby * .32, 0); B.head.rotation.set(.12 - nod * 1.4 - S.vy * .1 + rear * .1 - thrust * .1 + S.lobby * .16 + S.fire * .06 * Math.sin(S.shot * 14), -S.vx * .16 + look * .5 - S.lobby * .4, S.lobby * .06);
    for (const x of LEFT_RIGHT) { const e = B['ear' + sideName(x)], tw = Math.max(0, Math.sin(t * 1.9 + x * 2)) ** 24; e.rotation.set(.18 * go + S.boost * .35 - thrust * -.3, x * tw * .5, -x * (.06 + tw * .2)); }
    // Wings: strong down beat, the hand and the feather tips follow late
    for (const wing of uni.wings) {
      const { bones: b, flex, side: x } = wing, amp = lerp(.26, .48, go) * (1 - S.boost * .35) + S.special * .1, glide = Math.max(0, -S.vy) * .3, up = (.42 + S.lobby * .28 + S.cheer * .3 - S.bubble * .3 - S.boost * .12 + glide * .2) + beat * amp * (1 - glide), late = Math.sin(w - .8), later = Math.sin(w - 1.5), sweep = S.boost * .5 + S.bubble * .5 + Math.max(0, Math.cos(w)) * .1;
      b[0].rotation.set(.62 + Math.cos(w) * .16 * go + S.lobby * .5 - S.boost * .25 + x * S.vx * .1, -x * (sweep * .6 - .05), x * up, 'YZX'); b[1].rotation.set(0, x * sweep * .2, x * (.16 + late * amp * .5 - S.bubble * .5)); b[2].rotation.set(0, -x * sweep * .7, x * (-.04 + later * amp * .55 - S.bubble * .4));
      flex.forEach((f, i) => { f.rotation.set((Math.cos(w - .5 - i * .25)) * .24 * go + .05, 0, x * later * -.04 * i); });
    }
  }

  function poseRider(dt, s, t) {
    const karate = s.karate >= 0, lift = Math.sin(S.gait + .9) * (1 - S.lobby); tgt.fill(0); apply('ride'); let rate = 11, lh = 0, rh = 0;
    if (karate) { tgt.fill(0); apply(s.karateStage === 'strike' ? 'strike' : s.karateStage === 'back' ? 'back' : 'leap'); rate = 22; lh = s.karateStage === 'back'; rh = lh; }
    else {
      apply('boost', S.boost); apply('rest', S.bubble);
      if (S.fire > .02) { apply('cast', S.fire); const k = Math.max(0, Math.sin(S.shot * 14)); nudge('armR', 0, 0, k * .14 * S.fire); nudge('foreR', 0, k * .35 * S.fire); rh = S.fire > .4; }
      if (S.special > .02) { apply('charge', S.special); apply('release', S.release); lh = rh = 1; const j = Math.sin(t * 38) * .025 * S.special; nudge('armL', j, 0, j); nudge('armR', -j, 0, j); }
      if (S.cheer > .02) { apply('cheer', S.cheer); const p = Math.sin(t * 9) * .22 * S.cheer; nudge('armR', 0, 0, p); nudge('armL', 0, 0, p); lh = rh = 0; }
      if (S.lobby > .5) { const k = smooth(.15, .4, Math.sin(t * .9)); if (k > 0) { apply('wave', k); nudge('foreL', 0, 0, Math.sin(t * 11) * .38 * k); lh = k > .3; } nudge('spine', .12, .15, -.06); nudge('chest', 0, .15); nudge('head', -.12, .3 + Math.sin(t * .7) * .2 * (1 - k), .06 + Math.sin(t * .5) * .05); }
      nudge('spine', lift * .04, -S.vx * .12, -S.vx * .2); nudge('chest', -lift * .03, -S.vx * .1, -S.vx * .1); nudge('head', S.vy * .18 - lift * .03, -S.vx * .24, S.vx * .16); nudge('legR', lift * .05); nudge('legL', lift * .05); nudge('shinR', -lift * .1); nudge('shinL', -lift * .1);
    }
    showHands(lh, rh); const k = 1 - Math.exp(-rate * dt); for (let i = 0; i < cur.length; i++) cur[i] += (tgt[i] - cur[i]) * k; for (let i = 0; i < J.length; i++) J[i].rotation.set(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2]);
    // Whole-body turns for the karate move: roll into a ball, unfold into a side kick, flip home
    const stage = karate ? s.karateStage : ''; if (stage !== S.stage) { S.stage = stage; S.stageTime = 0; if (stage === 'back') S.spin = 0; } S.stageTime += dt;
    if (stage === 'leap') S.spin -= dt * 15; else if (stage === 'back') S.spin = TAU * smooth(0, .5, S.stageTime); else { S.spin -= Math.round(S.spin / TAU) * TAU; S.spin = damp(S.spin, 0, 26, dt); }
    hold('turn', stage === 'strike' ? .9 : 0, 20, dt); hold('lean', stage === 'strike' ? .42 : 0, 18, dt); pivot.rotation.set(S.spin, S.turn, S.lean, 'YXZ'); pivot.position.y = karate ? 0 : lift * .018;
  }

  const live = { rider: true, mount: true };                   // false once a finished model has taken over: its hair, mane and cloth need no more work
  const muzzle = new THREE.Object3D(), mouth = new THREE.Object3D(); uni.hornTip.add(muzzle, mouth);
  const anchors = { muzzle, mouth, handL: new THREE.Object3D(), handR: new THREE.Object3D(), tail: uni.tailTip }; yuki.bones.handL.add(anchors.handL); yuki.bones.handR.add(anchors.handR); anchors.handL.position.set(-.04, -.035, 0); anchors.handR.position.set(.04, -.035, 0);

  function update(dt, s = {}) {
    const t = s.time ?? 0; dt = Math.min(dt, .05); const st = s.special >= 0;
    hold('vx', s.vx ?? 0, 7, dt); hold('vy', s.vy ?? 0, 7, dt); hold('fire', s.firing ? 1 : 0, 14, dt); hold('boost', +(s.boost || 0), 5, dt); hold('special', st ? 1 : 0, 9, dt); hold('release', st && s.specialStage === 'release' ? 1 : 0, 16, dt); hold('bubble', s.bubble ? 1 : 0, 4, dt); hold('cheer', s.cheer ? 1 : 0, 7, dt); hold('lobby', s.mode === 'lobby' ? 1 : 0, 5, dt); S.hurt = s.hurt ?? 0; if (s.firing) S.shot += dt;
    poseUnicorn(dt, s, t); poseRider(dt, s, t);
    const charge = st ? s.specialStage === 'release' ? 6 : 1 + 5 * clamp(s.special) : 0; hornGlow.value = damp(hornGlow.value, .35 + (s.night ?? 0) * .5 + S.fire * 1.6 + charge, 12, dt); tipGlow.value = .12 + (s.night ?? 0) * .35 + S.boost * .3 + S.special * .8;
    const blink = (o, at) => { const k = ((t + at) / 3.7) % 1; return Math.max(S.bubble, S.hurt * .8, k < .045 ? Math.sin(k / .045 * Math.PI) : 0); }; for (const e of uni.eyes) e.set(blink(e, 0)); for (const e of yuki.eyes) e.set(Math.max(blink(e, 1.4), S.cheer * .1)); const gx = clamp(S.vx * .14 + S.lobby * Math.sin(t * .6) * .1, -.2, .2); uni.gaze.value.set(-gx, S.vy * .1); yuki.gaze.value.set(-gx, S.vy * .1);
    for (const b of yuki.brows) b.position.y = b.userData.y + S.cheer * .012 - (S.fire + S.special + (s.karate >= 0 ? 1 : 0)) * .006; for (const m of mats) m.userData.flash.value = S.hurt * .16;
    // Springs work in the space the hero flies in, with wind from ahead
    if (dt < 1e-4) return; group.updateWorldMatrix(true, true); if (!isInside(rider, group)) rider.updateWorldMatrix(true, true); if (group.parent) frameInv.copy(group.parent.matrixWorld).invert(); else frameInv.identity();
    const speed = lerp(lerp(19, 1.6, S.lobby), 3, S.bubble) + S.boost * 14; back.set(0, 0, 1).applyQuaternion(group.quaternion); wind.copy(back).multiplyScalar(speed); wind.y += speed * .12;
    if (live.mount) for (const c of uni.chains) c.step(dt, frameInv, wind, t, null); if (live.rider) { for (const b of yuki.balls) b.p.copy(b.at).applyMatrix4(b.node.matrixWorld).applyMatrix4(frameInv); for (const c of yuki.chains) c.step(dt, frameInv, wind, t, yuki.balls); for (const c of yuki.beltEnds) c.step(dt, frameInv, wind, t, yuki.balls); }
  }
  const isInside = (o, root) => { while (o) { if (o === root) return true; o = o.parent; } return false; };

  function setLook({ skin, hair, outfit, mount } = {}) {
    if (skin) M.skin.color.set(skin); if (hair) M.hair.color.set(hair); if (outfit) M.gi.color.set(outfit); if (mount) { M.hide.color.set(mount); M.feather.color.set(mount); }
  }
  return { group, rider, saddle: uni.saddle, pupSeat: uni.pupSeat, anchors, radius: 1, setLook, update, mount: { tilt, parts: [uni.body, ...uni.meshes], live } };
}
