// The two battle corgis. Shuki: blue collar, silver armour, wide white stripe. Taco: red collar, gold armour,
// thin white stripe, short red cape.
//
//   const pup = createCorgi({ collar: '#1f6bff', blaze: 'wide' });
//   pup.update(dt, { time, mode: 'ride' | 'fly' | 'attack' | 'happy', thrust, night });
//
// Everything soft (fur, ears, paws, nose, tongue) is one skinned mesh and everything hard (armour, collar, tag,
// jetpack) is another on the same skeleton. Both corgis share all geometry; only material uniforms differ.
import * as THREE from '../../vendor/three.js';
import { Sculpt } from '../lib/sculpt.js';
import { pbr, G } from '../lib/materials.js';
import { clamp, lerp, smooth, damp, rng, v3, col, TAU } from '../lib/util.js';
const { attribute, uniform, float, vec2, vec3, vec4, uv, mix, smoothstep, saturate, max, min, abs, length, dot, pow, step, sin, cos, fract, positionGeometry, positionLocal, normalView, positionViewDirection, mx_noise_float, color } = THREE.TSL;
const rgb = hex => vec3(color(hex));

const TAN = '#cf8a3f', SIDES = [1, -1], side = x => x > 0 ? 'R' : 'L';

// ---------------------------------------------------------------- body plan (model space, nose towards -z)
const NECK = { c: v3(0, .062, -.196), axis: v3(0, .8, -.6).normalize() };
const EYE = { r: .035, x: .069, y: .206 };
const EAR = { base: [.08, .262, -.2], tip: [.178, .5, -.185], width: .063 };

function sculptBody() {
  const s = new Sculpt({ res: .0115, blend: .05, softness: .035 });
  s.bone('body', null).bone('hips', 'body', 0, 0, .1).bone('chest', 'body', 0, 0, -.05)
    .bone('neck', 'chest', 0, .05, -.17).bone('head', 'neck', 0, .12, -.21).bone('jaw', 'head', 0, .118, -.28).bone('tongue', 'jaw', 0, .092, -.36)
    .bone('tag', 'neck', 0, .014, -.302).bone('tail1', 'hips', 0, .085, .2).bone('tail2', 'tail1', 0, .15, .25);
  s.mirror(x => {
    const n = side(x), [bx, by, bz] = EAR.base, [tx, ty, tz] = EAR.tip;
    s.bone('ear' + n, 'head', bx * x, by, bz).bone('tip' + n, 'ear' + n, lerp(bx, tx, .45) * x, lerp(by, ty, .45), lerp(bz, tz, .45));
    s.bone('arm' + n, 'chest', .085 * x, -.045, -.14).bone('paw' + n, 'arm' + n, .092 * x, -.14, -.15);
    s.bone('leg' + n, 'hips', .08 * x, -.04, .14).bone('foot' + n, 'leg' + n, .085 * x, -.14, .165);
  });
  // Torso
  s.ball('chest', [0, .002, -.1], [.132, .13, .14]);
  s.limb('body', [0, 0, -.06], [0, -.003, .1], .126, .128);
  s.ball('hips', [0, .002, .11], [.135, .128, .13]);
  s.torso = s.prims.slice();
  s.mirror(x => s.ball('hips', [.06 * x, -.022, .18], [.085, .1, .09], { k: .025 }));   // the famous corgi bottom
  s.limb('neck', [0, .02, -.15], [0, .12, -.23], .112, .1);
  // Legs with toes
  s.mirror(x => {
    const n = side(x);
    s.limb('arm' + n, [.085 * x, -.04, -.14], [.092 * x, -.15, -.15], .056, .041);
    s.limb('leg' + n, [.082 * x, -.05, .14], [.087 * x, -.15, .165], .062, .038);
    for (const [bone, px, pz] of [['paw' + n, .092, -.163], ['foot' + n, .087, .15]]) {
      s.ball(bone, [px * x, -.185, pz], [.042, .033, .047], { k: .03 });
      for (const [dx, dz] of [[-.028, -.028], [-.0095, -.04], [.0095, -.04], [.028, -.028]]) s.ball(bone, [px * x + dx, -.192, pz + dz], [.0125, .02, .019], { k: .008 });
    }
  });
  // Tail
  s.tube(['tail1', 'tail2'], [[0, .075, .19, .034], [0, .15, .25, .043], [0, .215, .262, .03]], { k: .03 });
  // Head
  s.ball('head', [0, .192, -.228], [.142, .126, .13]);
  s.mirror(x => {
    s.ball('head', [.078 * x, .142, -.24], [.074, .07, .08]);
    s.ball('head', [.026 * x, .143, -.368], [.036, .031, .036], { k: .025 });
    s.ball('head', [.052 * x, .235, -.305], [.04, .025, .03], { k: .04 });                  // brow
  });
  s.ball('head', [0, .152, -.338], [.06, .05, .062]);
  s.limb('head', [0, .205, -.325], [0, .172, -.385], .032, .024);
  s.ball('jaw', [0, .079, -.322], [.057, .032, .066], { k: .03 });
  s.mouth = [
    s.cut.ball('head', [0, .1, -.376], [.049, .034, .068], { k: .012 }),
    ...SIDES.map(x => s.cut.ball('head', [.045 * x, .121, -.352], [.021, .014, .036], { k: .012 })),
  ];
  return s;
}

// ---------------------------------------------------------------- mesh helpers
// Collapse short, flat edges until about `target` triangles are left. Vertices only disappear, they never move,
// so the smooth normals from the sculpt stay exact. weight(x,y,z) > 1 keeps more detail there.
function simplify(geo, target, weight) {
  const P = geo.attributes.position.array, I = Uint32Array.from(geo.index.array), n = P.length / 3, nt = I.length / 3;
  const Q = new Float64Array(n * 10), faces = Array.from({ length: n }, () => []), dead = new Uint8Array(nt), gone = new Uint8Array(n), W = new Float32Array(n);
  const normal = (a, b, c, o) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; o[0] = uy * vz - uz * vy; o[1] = uz * vx - ux * vz; o[2] = ux * vy - uy * vx; const l = Math.hypot(o[0], o[1], o[2]) || 1e-12; o[0] /= l; o[1] /= l; o[2] /= l; return l; };
  const N = [0, 0, 0], M = [0, 0, 0];
  for (let v = 0; v < n; v++) W[v] = weight(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3], area = normal(a, I[t * 3 + 1], I[t * 3 + 2], N), d = -(N[0] * P[a * 3] + N[1] * P[a * 3 + 1] + N[2] * P[a * 3 + 2]), e = [N[0], N[1], N[2], d];
    for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; faces[v].push(t); let q = v * 10; for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) Q[q++] += e[i] * e[j] * area; }
  }
  const cost = (u, v) => {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], q = i => Q[u * 10 + i] + Q[v * 10 + i], dx = P[u * 3] - x, dy = P[u * 3 + 1] - y, dz = P[u * 3 + 2] - z, l2 = dx * dx + dy * dy + dz * dz;
    const e = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9);
    return (Math.abs(e) + l2 * l2 * .004) * Math.max(W[u], W[v]);
  };
  const flips = (u, v) => { for (const t of faces[u]) { if (dead[t]) continue; const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2]; if (a === v || b === v || c === v) continue; normal(a, b, c, N); normal(a === u ? v : a, b === u ? v : b, c === u ? v : c, M); if (N[0] * M[0] + N[1] * M[1] + N[2] * M[2] < .5) return true; } return false; };
  const ring = v => { const s = new Set(); for (const t of faces[v]) if (!dead[t]) for (let k = 0; k < 3; k++) if (I[t * 3 + k] !== v) s.add(I[t * 3 + k]); return s; };
  let live = nt; const locked = new Uint32Array(n);
  for (let pass = 1, limit = 1e-13; live > target && pass < 80; pass++, limit *= 1.55) for (let t = 0; t < nt && live > target; t++) {
    if (dead[t]) continue;
    for (let k = 0; k < 3; k++) {
      let u = I[t * 3 + k], v = I[t * 3 + (k + 1) % 3]; if (locked[u] === pass || locked[v] === pass) continue;
      const c1 = cost(u, v), c2 = cost(v, u); if (Math.min(c1, c2) > limit) continue; if (c2 < c1) [u, v] = [v, u];
      const A = ring(u), B = ring(v); let shared = 0; for (const x of A) if (B.has(x)) shared++; if (shared !== 2 || flips(u, v)) continue;
      for (const f of faces[u]) { if (dead[f]) continue; const q = f * 3; if (I[q] === v || I[q + 1] === v || I[q + 2] === v) { dead[f] = 1; live--; } else { for (let j = 0; j < 3; j++) if (I[q + j] === u) I[q + j] = v; faces[v].push(f); } }
      for (let i = 0; i < 10; i++) Q[v * 10 + i] += Q[u * 10 + i]; gone[u] = 1; locked[v] = pass; for (const x of A) locked[x] = pass; break;
    }
  }
  const map = new Int32Array(n).fill(-1), keep = []; for (let v = 0; v < n; v++) if (!gone[v]) { map[v] = keep.length; keep.push(v); }
  const out = new THREE.BufferGeometry(), idx = [];
  for (const [name, a] of Object.entries(geo.attributes)) { const k = a.itemSize, b = new a.array.constructor(keep.length * k); keep.forEach((v, i) => { for (let j = 0; j < k; j++) b[i * k + j] = a.array[v * k + j]; }); out.setAttribute(name, new THREE.BufferAttribute(b, k)); }
  for (let t = 0; t < nt; t++) if (!dead[t]) idx.push(map[I[t * 3]], map[I[t * 3 + 1]], map[I[t * 3 + 2]]); out.setIndex(idx); return out;
}

// Collects vertices with any attributes into one indexed geometry.
class Collector {
  constructor(layout) { this.layout = layout; this.data = {}; for (const k in layout) this.data[k] = []; this.index = []; this.count = 0; }
  vertex(v) { for (const k in this.layout) { const a = v[k]; for (let i = 0; i < this.layout[k]; i++) this.data[k].push(a[i]); } return this.count++; }
  tri(a, b, c) { this.index.push(a, b, c); }
  // Quads over a grid of vertex ids [row][column]
  grid(ids, flip) { for (let j = 0; j < ids.length - 1; j++) for (let i = 0; i < ids[j].length - 1; i++) { const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i + 1], d = ids[j + 1][i]; flip ? (this.tri(a, c, b), this.tri(a, d, c)) : (this.tri(a, b, c), this.tri(a, c, d)); } }
  build() { const g = new THREE.BufferGeometry(); for (const k in this.layout) g.setAttribute(k, new THREE.BufferAttribute(new (k === 'skinIndex' ? Uint16Array : Float32Array)(this.data[k]), this.layout[k])); g.setIndex(this.index); return g; }
}

// ---------------------------------------------------------------- fur
// Coat pattern as signed distances in metres (positive = inside), so edges stay crisp at any mesh density.
// Returns [white, wide stripe, thin stripe, dark skin].
function coat(s, p, n, bone) {
  const ax = Math.abs(p.x), { x, y, z } = p; let white = -1, wide = -1, thin = -1, dark = -1;
  if (/head|jaw|ear|tip/.test(bone)) {
    white = Math.max(.128 - (z + .33) * .33 - y - ax * .1, .062 - Math.hypot(ax * .95, y - .142, (z + .372) * .75));
    const top = -.115 - z, h = lerp(.017, .036, smooth(.2, .3, y)) - .02 * smooth(-.22, -.1, z), down = smooth(.215, .175, y);
    wide = Math.min(h + down * .02 - ax, top); thin = Math.min(.0078 + down * .02 - ax, -.215 - z);
  } else if (/tail/.test(bone)) white = y - .185;
  else {
    white = Math.max(-.062 - y - .02 * smooth(-.05, .1, z), -.2 - z, Math.min(.078 - Math.hypot(ax - .066, (y + .022) * .92), z - .15));
    if (/arm|paw|leg|foot/.test(bone)) white = Math.max(white, -.105 - y);
  }
  if (z < -.27) for (const m of s.mouth) { const inward = n.x * (m.c.x - x) + n.y * (m.c.y - y) + n.z * (m.c.z - z) > 0; dark = Math.max(dark, (inward ? .007 : .003) - m.fn(x, y, z)); }
  return [white, wide, thin, dark];
}

const FUR = { position: 3, normal: 3, mark: 4, bare: 4, ao: 1, skinIndex: 4, skinWeight: 4 };

function furGeometry(s) {
  const out = new Collector(FUR), full = s.geometry(), none = [0, 0, 0, 0], names = s.bones.map(b => b.name);
  const importance = (x, y, z) => z < -.3 && y > .05 ? (Math.abs(Math.min(...s.mouth.map(m => m.fn(x, y, z)))) < .012 ? 14 : 4) : y < -.15 ? 2.2 : z < -.12 && y > .1 ? 1.4 : 1;
  const body = simplify(full, 3940, importance), p = v3(), n = v3();
  const read = (g, i) => {
    const a = g.attributes, si = Array.from(a.skinIndex.array.subarray(i * 4, i * 4 + 4)), sw = Array.from(a.skinWeight.array.subarray(i * 4, i * 4 + 4));
    p.fromBufferAttribute(a.position, i); n.fromBufferAttribute(a.normal, i);
    return { position: p.toArray(), normal: n.toArray(), skinIndex: si, skinWeight: sw, bone: names[si[0]] };
  };
  const occlusion = (p, n) => { let o = 0; for (const d of [.02, .05]) o += clamp(s._field(s.prims, p.x + n.x * d, p.y + n.y * d, p.z + n.z * d) / d); const cleft = p.z > .16 && p.y < .06 ? .5 * Math.exp(-((p.x / .013) ** 2)) : 0; return [lerp(.45, 1, o / 2) * (1 - cleft)]; };
  for (let i = 0; i < body.attributes.position.count; i++) { const v = read(body, i); out.vertex({ ...v, mark: coat(s, p, n, v.bone), bare: none, ao: occlusion(p, n) }); }
  for (const i of body.index.array) out.index.push(i);

  tufts(s, out, full, read, occlusion);
  for (const x of SIDES) ear(s, out, x);
  nose(s, out); tongue(s, out); pads(s, out);
  return out.build();
}

// Pointed locks of fur lying on the skin, combed along `comb`. They give the soft, uneven outline.
function tufts(s, out, full, read, occlusion) {
  const r = rng(11), count = full.attributes.position.count, order = [...Array(count).keys()], taken = [], p = v3(), n = v3(), c = v3(), t = v3(), q = v3(), m = v3();
  for (let i = count - 1; i > 0; i--) { const j = r.int(i + 1);[order[i], order[j]] = [order[j], order[i]]; }
  // Where locks grow: [length, width, spacing, lift, comb direction] or null
  const style = b => {
    const ax = Math.abs(p.x);
    if (b === 'head') {
      if (ax > .085 && p.y < .2 && p.y > .06 && p.z > -.31) return [.05, .02, .02, .35, c.set(Math.sign(p.x) * .7, -.75, .65)];
      if (p.z > -.17 && p.y < .24) return [.035, .02, .036, .25, c.set(p.x * 2, -1, .4)];
      if (p.y > .3 && ax < .05) return [.026, .014, .022, .4, c.set(p.x * 3, .3, .9)];
      return null;
    }
    if (b === 'tail2') return [.055, .024, .021, .4, c.set(p.x * 6, 1, (p.z - .255) * 6 + .2)];
    if (b === 'tail1') return [.045, .022, .026, .35, c.set(p.x * 6, 1, .6)];
    if (b === 'neck' || b === 'chest') return p.z < -.19 && p.y < .07 && p.y > .012 ? [.046, .02, .019, .35, c.set(p.x * 3, -1, -.1)] : null;
    if (b === 'hips' && p.z > .15) return p.y < .05 ? [.045, .021, .026, .3, c.set(p.x * 2, -.75, .7)] : [.04, .02, .042, .2, c.set(p.x, -.35, 1)];
    if (/^leg/.test(b) && p.y > -.12) return [.036, .019, .028, .3, c.set(0, -.8, .8)];
    if (/^arm/.test(b) && p.z > -.15 && p.y < -.07 && p.y > -.14) return [.03, .016, .022, .3, c.set(0, -.7, .8)];
    return null;
  };
  for (const i of order) {
    const v = read(full, i); p.fromArray(v.position); n.fromArray(v.normal); const st = style(v.bone); if (!st) continue;
    const [len, wid, gap, lift, dir] = st; if (taken.some(o => o.distanceToSquared(p) < gap * gap)) continue; taken.push(p.clone());
    dir.x += r.range(-.25, .25); dir.y += r.range(-.2, .2); dir.addScaledVector(n, -dir.dot(n)).normalize(); t.crossVectors(dir, n);
    const L = len * r.range(.75, 1.2), mark = coat(s, p, n, v.bone), ao = occlusion(p, n), ids = [];
    const point = (u, w, h, tilt) => { q.copy(p).addScaledVector(dir, L * u).addScaledVector(n, h).addScaledVector(t, w); m.copy(n).addScaledVector(t, tilt).addScaledVector(dir, u * .3).normalize(); return out.vertex({ ...v, position: q.toArray(), normal: m.toArray(), mark, bare: [0, 0, 0, 0], ao }); };
    ids.push([point(-.1, -wid * .4, -.004, -.4), point(-.1, 0, .003, 0), point(-.1, wid * .4, -.004, .4)]);
    ids.push([point(.45, -wid * .42, L * lift * .22 - .003, -.4), point(.45, 0, L * lift * .22 + .005, 0), point(.45, wid * .42, L * lift * .22 - .003, .4)]);
    out.grid(ids, false); const tip = point(1, 0, L * lift * .75, 0); out.tri(ids[1][0], ids[1][1], tip); out.tri(ids[1][1], ids[1][2], tip);
  }
}

const mixHex = (a, b, t) => col(a).lerp(col(b), t);
const bareOf = (c, amount) => [c.r, c.g, c.b, amount];

// A big cupped ear: a closed loop of points swept from base to tip, pink on the inside of the cup.
function ear(s, out, x) {
  const base = v3(...EAR.base), tip = v3(...EAR.tip); base.x *= x; tip.x *= x;
  const up = tip.clone().sub(base), len = up.length(); up.normalize(); const f = v3(.42 * x, .1, -1); f.addScaledVector(up, -f.dot(up)).normalize(); const r = v3().crossVectors(up, f);
  const rows = 11, cols = 16, ids = [], pos = [], e = s.boneIndex['ear' + side(x)], t2 = s.boneIndex['tip' + side(x)], head = s.boneIndex.head;
  for (let j = 0; j <= rows; j++) {
    const t = 1 - (1 - j / rows) ** 1.45, h = EAR.width * (t < .36 ? .74 + .26 * Math.sin(t / .36 * Math.PI / 2) : Math.max(.02, 1 - ((t - .36) / .64) ** 2.3) ** .62), row = [];
    for (let i = 0; i < cols; i++) {
      const a = i / cols * TAU, xn = Math.cos(a), sn = Math.sin(a), cup = .034 * (1 - t * .5), d = cup * xn * xn * (h / EAR.width) + (sn > 0 ? 0 : .015 * sn);
      const p = base.clone().addScaledVector(up, len * t - .03 * (1 - t)).addScaledVector(r, -xn * h).addScaledVector(f, d - .02 * t * t);
      row.push(p);
    }
    pos.push(row);
  }
  for (let j = 0; j <= rows; j++) {
    const t = 1 - (1 - j / rows) ** 1.45, row = [];
    for (let i = 0; i < cols; i++) {
      const a = i / cols * TAU, xn = Math.abs(Math.cos(a)), inner = Math.sin(a) > .01, p = pos[j][i];
      const du = pos[j][(i + 1) % cols].clone().sub(pos[j][(i + cols - 1) % cols]), dv = pos[Math.min(j + 1, rows)][i].clone().sub(pos[Math.max(j - 1, 0)][i]), nn = v3().crossVectors(du, dv).normalize();
      const amount = inner ? clamp(.5 + Math.min((.8 - xn) * 2.2, (.93 - t) * 4), 0, 1) : 0, c = mixHex('#e2b3a2', '#c9706b', smooth(.75, .1, xn) * smooth(.95, .25, t));
      const w = smooth(.2, .7, t), root = smooth(.12, 0, t) * .6;
      row.push(out.vertex({ position: p.toArray(), normal: nn.toArray(), mark: [-1, -1, -1, -1], bare: bareOf(c, amount), ao: [inner ? lerp(.62, 1, clamp(t * 1.5)) : lerp(.7, 1, clamp(t * 4))], skinIndex: [e, t2, head, 0], skinWeight: [(1 - w) * (1 - root), w * (1 - root), root, 0] }));
    }
    row.push(row[0]); ids.push(row);
  }
  out.grid(ids, false);
}

// Rigid little shapes made of `bare` skin: nose, tongue, paw pads.
function blob(s, out, bone, { c, r, color, gloss = 1, seg = 10, rings = 6, warp, basis }) {
  const g = new THREE.SphereGeometry(1, seg, rings), a = g.attributes.position, p = v3(), n = v3(), b = s.boneIndex[bone], base = out.count, k = col(color);
  for (let i = 0; i < a.count; i++) {
    p.fromBufferAttribute(a, i); n.set(p.x / r[0], p.y / r[1], p.z / r[2]).normalize(); p.set(p.x * r[0], p.y * r[1], p.z * r[2]); let shade = 1;
    if (warp) shade = warp(p, n) ?? 1; if (basis) { p.applyMatrix4(basis); n.transformDirection(basis); }
    out.vertex({ position: [p.x + c[0], p.y + c[1], p.z + c[2]], normal: n.toArray(), mark: [-1, -1, -1, -1], bare: [k.r * shade, k.g * shade, k.b * shade, gloss], ao: [1], skinIndex: [b, 0, 0, 0], skinWeight: [1, 0, 0, 0] });
  }
  for (const i of g.index.array) out.index.push(base + i);
}
function nose(s, out) {
  blob(s, out, 'head', {
    c: cast(s, s.prims, v3(0, .172, -.3), v3(0, 0, -1), .25).add(v3(0, .002, .003)).toArray(), r: [.031, .022, .02], color: '#120e10', gloss: 2, seg: 18, rings: 11, warp: p => {
      p.x *= 1 + p.y * 9;                                                                       // wider at the top
      const d = Math.hypot(Math.abs(p.x) - .0125, p.y + .003) / .007; if (p.z < 0 && d < 1) { p.z += .009 * (1 - d * d); return .3; }
    },
  });
}
function tongue(s, out) {
  const path = [[.098, -.315, .02], [.0985, -.345, .024], [.0965, -.375, .026], [.088, -.398, .0265], [.072, -.411, .024], [.057, -.413, .018], [.049, -.411, .009]], b = s.boneIndex.tongue, j0 = s.boneIndex.jaw, ids = [], cols = 6;
  path.forEach(([y, z, w], j) => {
    const a = path[Math.max(j - 1, 0)], c = path[Math.min(j + 1, path.length - 1)], ty = c[0] - a[0], tz = c[1] - a[1], l = Math.hypot(ty, tz), ny = -tz / l, nz = ty / l, row = [];
    for (const s2 of [1, -1]) for (let i = s2 > 0 ? 0 : cols - 1; s2 > 0 ? i <= cols : i > 0; s2 > 0 ? i++ : i--) {
      const u = i / cols * 2 - 1, th = .0055 * Math.sqrt(Math.max(0, 1 - u * u)) * s2 - (s2 > 0 ? .0025 * Math.exp(-u * u * 22) : 0), k = mixHex('#d9606c', '#a83c4c', Math.exp(-u * u * 18) * .8);
      row.push(out.vertex({ position: [u * w, y + ny * th, z + nz * th], normal: v3(u * .9, ny * s2, nz * s2).normalize().toArray(), mark: [-1, -1, -1, -1], bare: bareOf(k, 1.6), ao: [j < 2 ? .5 : 1], skinIndex: [b, j0, 0, 0], skinWeight: [clamp(j / 3), 1 - clamp(j / 3), 0, 0] }));
    }
    row.push(row[0]); ids.push(row);
  });
  out.grid(ids, false);
}
function pads(s, out) {
  for (const x of SIDES) for (const [bone, px, pz] of [['paw', .092, -.163], ['foot', .087, .15]]) {
    const pad = (dx, dz, a, b) => blob(s, out, bone + side(x), { c: [px * x + dx, -.2145, pz + dz], r: [a, .007, b], color: '#cf7d7c', gloss: .85, seg: 7, rings: 3 });
    pad(0, .008, .021, .016); for (const [dx, dz] of [[-.027, -.026], [-.0095, -.039], [.0095, -.039], [.027, -.026]]) pad(dx, dz, .0085, .0115);
  }
}

// ---------------------------------------------------------------- eyes
function eyeGeometry(s) {
  const out = new Collector({ position: 3, normal: 3, uv: 2 }), rings = 6, segs = 18;
  for (const x of SIDES) {
    const f = v3(.36 * x, .05, -1).normalize(), r = v3().crossVectors(f, v3(0, 1, 0)).normalize(), u = v3().crossVectors(r, f), hit = cast(s, s.prims, v3(EYE.x * x, EYE.y, -.2), v3(0, 0, -1), .25), c = hit.addScaledVector(f, -EYE.r * .62), ids = [];
    for (let j = 0; j <= rings; j++) {
      const a = j / rings * Math.PI * .52, row = [];
      for (let i = 0; i <= segs; i++) { const b = i / segs * TAU, n = v3().addScaledVector(r, Math.cos(b) * Math.sin(a)).addScaledVector(u, Math.sin(b) * Math.sin(a) * 1.08).addScaledVector(f, Math.cos(a) * .85); row.push(out.vertex({ position: c.clone().addScaledVector(n, EYE.r).toArray(), normal: n.clone().normalize().toArray(), uv: [Math.cos(b) * Math.sin(a), Math.sin(b) * Math.sin(a)] })); }
      ids.push(row);
    }
    out.grid(ids, false);
  }
  return out.build();
}
// First surface point when looking from outside along -dir towards `from`.
function cast(s, prims, from, dir, far = .4) {
  let t = far; for (let i = 0; i < 48; i++) { const d = s._field(prims, from.x + dir.x * t, from.y + dir.y * t, from.z + dir.z * t); if (d < 3e-4) break; t -= d * .8; if (t <= 0) return from.clone(); }
  return from.clone().addScaledVector(dir, t);
}

// ---------------------------------------------------------------- armour
// surf = (metalness, roughness, colour slot: 0 own colour, 1 collar colour, 2 armour colour, glow)
const HARD = { position: 3, normal: 3, color: 3, surf: 4, skinIndex: 4, skinWeight: 4 };
const LOOK = {
  plate: { color: '#ffffff', surf: [.95, .3, 2, 0] },
  steel: { color: '#6d7585', surf: [.85, .36, 0, 0] },
  edge: { color: '#2b303b', surf: [.7, .4, 0, 0] },
  dark: { color: '#262a33', surf: [.6, .5, 0, 0] },
  tint: { color: '#ffffff', surf: [.35, .3, 1, 0] },
  cloth: { color: '#ffffff', surf: [0, .75, 1, 0] },
  light: { color: '#ffffff', surf: [0, .3, 1, 1] },
  fire: { color: '#ffffff', surf: [0, .3, 1, 1.8] },
  gem: { color: '#ffffff', surf: [0, .06, 1, .45] },
};
const vec = p => p.isVector3 ? p : v3(...p);

function armourGeometry(s) {
  const out = new Collector(HARD);
  const paint = (look, bone) => { const c = col(look.color), b = s.boneIndex[bone]; return { color: [c.r, c.g, c.b], surf: look.surf, skinIndex: [b, 0, 0, 0], skinWeight: [1, 0, 0, 0] }; };
  // Any three.js geometry
  const add = (g, bone, look, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) => {
    const M = new THREE.Matrix4().compose(vec(at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), Array.isArray(scale) ? v3(...scale) : v3(scale, scale, scale)); g = g.clone().applyMatrix4(M);
    const v = paint(look, bone), base = out.count, P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) out.vertex({ ...v, position: [P.getX(i), P.getY(i), P.getZ(i)], normal: [N.getX(i), N.getY(i), N.getZ(i)] });
    for (const i of g.index?.array ?? [...Array(P.count).keys()]) out.index.push(base + i);
  };
  // A bevelled armour plate that follows the body. at(u, v) gives [point, outward direction] on the skin for u, v in -1..1.
  const plate = (bone, look, at, { nu = 10, nv = 6, lift = .004, thick = .012, round = .3, flip = false } = {}) => {
    const steps = n => { const a = [[-1, 0], [-1, .7], [-.93, 1]]; for (let i = 1; i < n; i++) a.push([-1 + 2 * i / n, 1]); return a.concat([[.93, 1], [1, .7], [1, 0]]); };
    const U = steps(nu), V = steps(nv), v = paint(look, bone), rim = paint(LOOK.edge, bone), P = V.map(([b, hb]) => U.map(([a, ha]) => { const [p, d] = at(a * Math.sqrt(1 - round * b * b / 2), b * Math.sqrt(1 - round * a * a / 2)); return p.clone().addScaledVector(d, lift + thick * Math.min(ha, hb)); }));
    const ids = P.map((row, j) => row.map((p, i) => { const n = v3().crossVectors(row[Math.min(i + 1, row.length - 1)].clone().sub(row[Math.max(i - 1, 0)]), P[Math.min(j + 1, P.length - 1)][i].clone().sub(P[Math.max(j - 1, 0)][i])).normalize(); if (flip) n.negate(); return out.vertex({ ...(Math.min(U[i][1], V[j][1]) < 1 ? rim : v), position: p.toArray(), normal: n.toArray() }); }));
    out.grid(ids, flip);
  };
  // A half-round strip along points on the surface: pts = [[point, outward], ...]
  const strip = (bone, look, pts, w, closed = false) => {
    const v = paint(look, bone), m = pts.length, prof = [[-1, -.2], [-.6, .75], [.6, .75], [1, -.2]];
    const ids = pts.map(([p, d], i) => { const a = pts[closed ? (i + m - 1) % m : Math.max(i - 1, 0)][0], b = pts[closed ? (i + 1) % m : Math.min(i + 1, m - 1)][0], x = v3().crossVectors(b.clone().sub(a).normalize(), d).normalize(); return prof.map(([sx, h]) => out.vertex({ ...v, position: p.clone().addScaledVector(x, sx * w).addScaledVector(d, h * w).toArray(), normal: x.clone().multiplyScalar(sx * .8).addScaledVector(d, .6 + h * .4).normalize().toArray() })); });
    if (closed) ids.push(ids[0]); out.grid(ids, true);
  };
  // The outline of a plate, as strip points
  const outline = (at, { round = .3, raise = .016, inset = .97, n = 9, from = 0, to = 4 } = {}) => { const pts = []; for (let e = from; e < to; e++) for (let i = 0; i < n; i++) { const k = -1 + 2 * i / n, [a, b] = [[k, -1], [1, k], [-k, 1], [-1, -k]][e % 4].map(q => q * inset), [p, d] = at(a * Math.sqrt(1 - round * b * b / 2), b * Math.sqrt(1 - round * a * a / 2)); pts.push([p.clone().addScaledVector(d, raise), d]); } return pts; };

  // Surface maps: around the barrel of the body, and over the front of the chest.
  const torso = s.torso, barrel = (angle, z) => { const d = v3(Math.sin(angle), Math.cos(angle), 0); return [cast(s, torso, v3(0, 0, z), d, .3), d]; };
  const front = (yaw, pitch) => { const d = v3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); return [cast(s, torso, v3(0, -.005, -.09), d, .35), d]; };

  // Under-suit band all the way round
  { const at = (u, v) => barrel(u * Math.PI, lerp(-.165, .055, (v + 1) / 2)); const v = paint(LOOK.steel, 'chest'), ids = []; for (let j = 0; j <= 5; j++) { const row = []; for (let i = 0; i < 26; i++) { const [p, d] = at(i / 13 - 1, -1 + j * .4); row.push(out.vertex({ ...v, position: p.addScaledVector(d, j === 5 || j === 0 ? -.002 : .006).toArray(), normal: d.toArray() })); } row.push(row[0]); ids.push(row); } out.grid(ids, true); }
  // Back: two overlapping plates with scalloped rear edges
  const back1 = (u, v) => barrel(u * 1.42, lerp(-.02, .062 + .014 * Math.cos(u * 5.2), (v + 1) / 2));
  const back2 = (u, v) => barrel(u * 1.3, lerp(-.155, -.012 + .012 * Math.cos(u * 4.6), (v + 1) / 2));
  plate('chest', LOOK.plate, back1, { nu: 12, nv: 2, lift: .005, thick: .009, flip: true });
  plate('chest', LOOK.plate, back2, { nu: 10, nv: 2, lift: .012, thick: .011, flip: true });
  for (const x of SIDES) { const flank = (u, v) => barrel(x * (1.95 + u * .44), lerp(-.095 + .02 * u, .045, (v + 1) / 2)); plate('chest', LOOK.plate, flank, { nu: 5, nv: 3, lift: .004, thick: .008, round: .45, flip: x > 0 }); strip('chest', LOOK.light, outline(flank, { raise: .0125, from: 1, to: 2, inset: .86, n: 7 }), .0026); }
  strip('chest', LOOK.light, outline(back1, { raise: .0145, from: 2, to: 3, inset: .93, n: 18 }), .0032);
  strip('chest', LOOK.light, outline(back2, { raise: .0235, from: 2, to: 3, inset: .93, n: 16 }), .0032);
  // Breastplate with its gem
  const breast = (u, v) => front(u * (.98 - .22 * (1 - v) / 2), lerp(-1.15, -.08, (v + 1) / 2) + .12 * u * u);
  plate('chest', LOOK.plate, breast, { nu: 10, nv: 6, lift: .006, thick: .011, round: .5, flip: true });
  strip('chest', LOOK.light, outline(breast, { raise: .0175, inset: .9, round: .5, n: 9 }), .0026, true);
  { const [p, d] = front(0, -.52), q = p.addScaledVector(d, .014), rot = [-Math.PI / 2 - .52, 0, 0]; add(new THREE.LatheGeometry([[.019, -.004], [.034, -.004], [.034, .006], [.03, .011], [.024, .011], [.021, .006]].map(a => new THREE.Vector2(...a)).reverse(), 16), 'chest', LOOK.plate, { at: q, rot }); add(new THREE.SphereGeometry(.0225, 14, 4, 0, TAU, 0, Math.PI / 2), 'chest', LOOK.gem, { at: q, rot, scale: [1, .55, 1] }); }
  // Shoulder guards ride on the arms
  for (const x of SIDES) {
    const n = side(x), c = v3(.105 * x, -.018, -.137), dome = (u, v) => { const a = u * .98, b = v * .95 + .12, d = v3(Math.cos(a) * Math.cos(b) * x, Math.sin(b), Math.sin(a) * Math.cos(b)); return [c.clone().add(v3(d.x * .05, d.y * .06, d.z * .062)), d]; };
    plate('arm' + n, LOOK.plate, dome, { nu: 6, nv: 5, lift: .004, thick: .009, round: .55, flip: x > 0 });
    strip('arm' + n, LOOK.light, outline(dome, { raise: .0125, inset: .86, round: .55, n: 6 }), .0026, true);
    for (const [u, v] of [[-.55, -.5], [.55, -.5], [0, .62]]) { const [p, d] = dome(u, v); add(new THREE.SphereGeometry(.0058, 6, 2, 0, TAU, 0, Math.PI / 2), 'arm' + n, LOOK.steel, { at: p.addScaledVector(d, .012), rot: quatEuler(v3(0, 1, 0), d) }); }
    // Leg guards: a cuff above each paw
    for (const [bone, a, b, r1, r2] of [['paw' + n, v3(.0885 * x, -.105, -.146), v3(.0925 * x, -.158, -.151), .05, .0455], ['foot' + n, v3(.0845 * x, -.118, .157), v3(.0868 * x, -.156, .165), .051, .044]]) {
      const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), a.clone().sub(b).normalize()), e = new THREE.Euler().setFromQuaternion(q), rot = [e.x, e.y, e.z], h = a.distanceTo(b), at = a.clone().lerp(b, .5);
      const cuff = [[r2 - .008, -h / 2], [r2 + .002, -h / 2 - .001], [r2 + .003, -h / 2 + .006], [r1, h / 2 - .006], [r1 + .003, h / 2], [r1 - .008, h / 2 + .001]].map(a => new THREE.Vector2(...a));
      add(new THREE.LatheGeometry(cuff, 13), bone, LOOK.plate, { at, rot }); const m = (r1 + r2) / 2 + .001; add(new THREE.LatheGeometry([[m, -.004], [m + .0045, -.002], [m + .0045, .002], [m, .004]].map(a => new THREE.Vector2(...a)), 13), bone, LOOK.light, { at, rot });
    }
  }
  collarAndTag(s, add); jetpack(add);
  return out.build();
}

const quatEuler = (from, to) => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(from, to)); return [e.x, e.y, e.z]; };

function collarAndTag(s, add) {
  const rot = quatEuler(v3(0, 1, 0), NECK.axis), R = .1185, band = [[-.004, -.017], [.004, -.018], [.0085, -.012], [.0095, 0], [.0085, .012], [.004, .018], [-.004, .017]].map(([x, y]) => new THREE.Vector2(R + x, y));
  add(new THREE.LatheGeometry(band, 24), 'neck', LOOK.cloth, { at: NECK.c, rot });
  // Tag: a round medal on a ring, hanging from the front of the collar
  const [tx, ty, tz] = [s.bones[s.boneIndex.tag].p.x, s.bones[s.boneIndex.tag].p.y, s.bones[s.boneIndex.tag].p.z], medal = { color: '#d9dbe2', surf: [1, .16, 0, 0] };
  add(new THREE.TorusGeometry(.0085, .002, 5, 10), 'tag', medal, { at: [tx, ty - .006, tz], rot: [0, .5, 0] });
  add(new THREE.LatheGeometry([[0, .0015], [.015, .0015], [.0165, .003], [.0195, .003], [.021, .0012], [.021, -.0012], [.0195, -.003], [0, -.003]].map(a => new THREE.Vector2(...a)).reverse(), 15).rotateX(-Math.PI / 2), 'tag', medal, { at: [tx, ty - .034, tz], rot: [.1, 0, 0] });
}

const JET = { x: .056, y: .182, z: .015, tilt: .1, end: .118 };
function jetpack(add) {
  add(new THREE.CapsuleGeometry(.03, .07, 2, 8).rotateX(Math.PI / 2), 'chest', LOOK.dark, { at: [0, .16, 0], scale: [1.4, .9, 1] });
  add(new THREE.SphereGeometry(.017, 10, 3, 0, TAU, 0, Math.PI / 2), 'chest', LOOK.light, { at: [0, .184, .005], scale: [1, .5, 1] });
  for (const x of SIDES) {
    const place = { at: [JET.x * x, JET.y, JET.z], rot: [JET.tilt, 0, 0] }, tube = (pts, look) => add(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 12).rotateX(Math.PI / 2), 'chest', look, place);
    tube([[0, -.088], [.016, -.085], [.029, -.073], [.036, -.054], [.038, -.045]], LOOK.tint);
    tube([[.0415, -.044], [.0415, -.035], [.038, -.033], [.038, .03], [.0415, .032], [.0415, .042], [.034, .046]], LOOK.plate);
    tube([[.03, .044], [.031, .05], [.031, .072], [.029, .074]], LOOK.dark);
    tube([[.0315, .058], [.0335, .061], [.0315, .064]], LOOK.light);
    tube([[.028, .072], [.035, .075], [.0415, .114], [.039, .119], [.036, .117]], LOOK.plate);
    tube([[.036, .117], [.03, .098], [.026, .084]], LOOK.dark); tube([[.03, .09], [0, .086]], LOOK.fire);
    const fin = new THREE.Shape(); fin.moveTo(0, -.03); fin.lineTo(.036, .022); fin.lineTo(.036, .04); fin.lineTo(0, .03);
    add(new THREE.ExtrudeGeometry(fin, { depth: .005, bevelEnabled: false }).translate(0, 0, -.0025).rotateX(Math.PI / 2), 'chest', LOOK.tint, { at: [(JET.x + .034) * x, JET.y + .004, JET.z], rot: [JET.tilt, 0, x > 0 ? .35 : Math.PI - .35] });
  }
}

// Short cape. v runs from the collar (0) to the hem (1); the shader makes it ripple.
function capeGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 8, 10), p = g.attributes.position, t = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const u = t.getX(i) * 2 - 1, v = 1 - t.getY(i); t.setXY(i, u, v); const w = lerp(.075, .16, v ** .8), fold = Math.cos(u * 9.5) * .011 * Math.min(1, v * 2); p.setXYZ(i, u * w, .15 - u * u * lerp(.05, .015, v) + .1 * Math.sin(Math.min(v * 3, 1.57)) - .03 * v * v + fold, -.115 + v * .34); }
  g.computeVertexNormals(); return g;
}
function flameGeometry() { return new THREE.LatheGeometry([[.026, 0], [.031, .1], [.03, .25], [.023, .5], [.012, .78], [.001, 1]].map(a => new THREE.Vector2(...a)), 10).rotateX(Math.PI / 2); }

// ---------------------------------------------------------------- materials
function furMaterial(blaze) {
  const mark = attribute('mark', 'vec4'), bare = attribute('bare', 'vec4'), ao = attribute('ao', 'float'), p = positionGeometry;
  // Strand direction: outwards from the nose on the head, up the ears, backwards along the body.
  const fromNose = p.sub(vec3(0, .17, -.36)), far = length(fromNose), head = step(0, dot(p.sub(vec3(...NECK.c)), vec3(...NECK.axis))), earArea = step(.3, p.y);
  const strands = mix(mix(p.mul(vec3(240, 240, 45)), fromNose.div(far).mul(34).add(far.mul(14)), head), p.mul(vec3(420, 70, 420)), earArea);
  const fine = mx_noise_float(strands), broad = mx_noise_float(p.mul(22)), edge = fine.mul(.009).add(broad.mul(.004));
  const stripe = blaze === 'wide' ? mark.y : mark.z, white = smoothstep(-.0022, .0022, max(mark.x, stripe).add(edge.mul(blaze === 'wide' ? 1 : .45)));
  const tan = mix(rgb('#bd742c'), rgb('#dd9f55'), saturate(broad.mul(.2).add(fine.mul(.3)).add(.6)));
  const cream = mix(rgb('#c9c0b6'), rgb('#dedad4'), saturate(fine.mul(.4).add(.7)));
  const mouth = smoothstep(-.0012, .0012, mark.w); let c = mix(mix(tan, cream, white), rgb('#33090d'), mouth);
  const skin = smoothstep(.36, .64, bare.w.add(fine.mul(.14).mul(step(bare.w, .98)))); c = mix(c, bare.xyz, skin).mul(mix(vec3(.5, .34, .3), vec3(1), ao));
  // Light scattered through the tips of the fur softens the outline.
  const fuzz = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 2.2).mul(skin.oneMinus()).mul(mouth.oneMinus()).mul(ao), soft = c.mul(fuzz).mul(mix(float(.55), float(.12), G.night));
  const rough = mix(float(.72), mix(float(.46), float(.16), saturate(bare.w.sub(1))), skin);
  return pbr('hide', { colorNode: c, roughness: rough, scale: 2.6, bump: .7, cavity: .12, rim: mouth.oneMinus().mul(.22), emissiveMask: soft, sheenColor: '#ffe9d0' });
}

function eyeMaterial() {
  const gaze = uniform(new THREE.Vector2()), open = uniform(1), fierce = uniform(0), smile = uniform(0), q = uv(), r = length(q), iq = q.sub(gaze), ir = length(iq), outer = q.x.mul(positionGeometry.x.sign()),
    lid = open.mul(1.9).sub(1.02).sub(q.x.mul(q.x).mul(.28)).add(outer.mul(fierce).mul(.55)), cheek = smile.mul(1.15).sub(1.2).sub(q.x.mul(q.x).mul(.35)),
    shut = max(smoothstep(-.02, .02, q.y.sub(lid)), smoothstep(.02, -.02, q.y.sub(cheek)));
  const brown = mix(rgb('#1a0a05'), rgb('#8c4a1d'), smoothstep(.4, -.7, iq.y)), iris = mix(rgb('#060404'), brown, smoothstep(.4, .5, ir));
  let c = mix(iris, rgb('#0b0605'), smoothstep(.64, .74, ir)); c = mix(c, rgb('#cfc9c2'), smoothstep(.76, .81, ir)); c = mix(c, rgb('#140b09'), smoothstep(.93, .98, r)); 
  const lash = max(smoothstep(.13, .07, abs(q.y.sub(lid))), smoothstep(.11, .06, abs(q.y.sub(cheek)))); c = mix(c, rgb(TAN), shut); c = mix(c, rgb('#140b09'), lash);
  const spot = (x, y, s) => smoothstep(s, s * .72, length(q.sub(vec2(x, y)))), shine = spot(-.26, .34, .23).add(spot(.27, -.26, .1).mul(.7)).mul(shut.oneMinus()).mul(lash.oneMinus());
  const m = pbr('plastic', { colorNode: c, roughness: mix(float(.12), float(.7), shut), vary: 0, coat: 1, coatRoughness: .04, rim: .05, emissiveMask: vec3(shine.mul(1.25)) });
  Object.assign(m.userData, { gaze, open, fierce, smile }); return m;
}

function hardMaterial(collar, plate) {
  const surf = attribute('surf', 'vec4'), slot = surf.z, own = attribute('color', 'vec3'), tint = uniform(col(collar)), power = uniform(1);
  const weave = sin(positionGeometry.x.mul(900)).mul(sin(positionGeometry.y.mul(900))).mul(.12).add(.94), cloth = step(surf.x, .01).mul(surf.w.oneMinus());
  let c = mix(own, tint, saturate(float(1).sub(abs(slot.sub(1))))); c = mix(c, rgb(plate), saturate(slot.sub(1))).mul(mix(float(1), weave, cloth));
  const ax = abs(positionGeometry.x), seam = min(ax, abs(ax.sub(positionGeometry.y.mul(.35).add(.066)))), cut = smoothstep(.0021, .0009, seam).mul(saturate(slot.sub(1))).mul(.75);
  const m = pbr('metal', { colorNode: c.mul(cut.oneMinus()).mul(surf.w.mul(-.7).add(1)), roughness: surf.y, scale: 4, rim: .05, emissiveMask: tint.add(.06).mul(surf.w).mul(power) });
  m.metalnessNode = surf.x; m.userData.power = power; return m;
}

function capeMaterial(collar) {
  const u = uv(), t = G.time.mul(9), v = u.y, w = v.mul(v).mul(.6).add(v.mul(.4)), wave = t.sub(v.mul(6.5)).add(u.x.mul(1.4));
  // The ripple is too fast to relight properly, so its slopes are shaded into the colour.
  const shade = sin(wave.add(1.2)).mul(.3).mul(w).add(cos(u.x.mul(9.5)).mul(.22).mul(saturate(v.mul(2)))).add(.72), m = pbr('fabric', { colorNode: rgb(collar).mul(shade), side: THREE.DoubleSide, rim: .06, bump: .25, sheen: .3, sheenColor: '#ff4030' });
  const lift = uniform(1); m.userData.lift = lift;
  m.positionNode = positionLocal.add(vec3(sin(t.mul(.7).sub(v.mul(4))).mul(.022), sin(wave).mul(.03).add(v.mul(.02)), 0).mul(w).mul(lift)); return m;
}

function flameMaterial(hot, cool) {
  const power = uniform(0), v = positionGeometry.z, m = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const face = pow(saturate(abs(dot(normalView, positionViewDirection))), 1.4), lick = mx_noise_float(vec3(positionGeometry.xy.mul(50), v.mul(4).sub(G.time.mul(11)))).mul(.6).add(.7), body = saturate(v.oneMinus()).mul(lick).mul(face);
  m.colorNode = mix(rgb(cool).mul(1.5), rgb(hot).mul(1.8), smoothstep(.34, .0, v).mul(face)).mul(body).mul(power).mul(1.5); m.userData.power = power; return m;
}
// A cone of spiralling energy in front of the nose while drilling through robots.
function drillMaterial(collar) {
  const power = uniform(0), m = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }), v = uv().y, a = uv().x;
  const band = fract(a.mul(3).add(v.mul(2.2)).sub(G.time.mul(4))), line = smoothstep(.35, .95, band).mul(smoothstep(1, .96, band)), fade = smoothstep(0, .45, v).mul(smoothstep(1, .9, v)), edge = float(1).sub(abs(dot(normalView, positionViewDirection)));
  m.colorNode = mix(rgb(collar), vec3(1, .95, .85), pow(line, 4).mul(.45)).mul(line.mul(1.5).add(edge.mul(.35))).mul(fade).mul(power); m.userData.power = power; return m;
}

// ---------------------------------------------------------------- poses: joint -> [x, y, z] rotation. +x tips the nose up and swings legs forward.
const POSES = {
  ride: { body: [.5, 0, 0], chest: [.14, 0, 0], neck: [-.2, 0, 0], head: [-.38, 0, 0], arm: [-.5, 0, .1], paw: [0, 0, 0], leg: [.95, 0, .28], foot: [-.1, 0, 0], tail1: [-.1, 0, 0], tail2: [.2, 0, 0], ear: [.1, 0, .02], tip: [.05, 0, 0], jaw: [0, 0, 0] },
  fly: { body: [.06, 0, 0], chest: [.04, 0, 0], neck: [.05, 0, 0], head: [.02, 0, 0], arm: [1.32, 0, .2], paw: [.3, 0, 0], leg: [-1.15, 0, .16], foot: [-.45, 0, 0], tail1: [.35, 0, 0], tail2: [.15, 0, 0], ear: [.08, 0, .0], tip: [.06, 0, 0], jaw: [.05, 0, 0] },
  attack: { body: [0, 0, 0], chest: [0, 0, 0], neck: [-.3, 0, 0], head: [.3, 0, 0], arm: [1.65, 0, -.1], paw: [.25, 0, 0], leg: [-1.5, 0, -.06], foot: [-.3, 0, 0], tail1: [.9, 0, 0], tail2: [.4, 0, 0], ear: [.75, 0, -.02], tip: [.3, 0, 0], jaw: [-.12, 0, 0] },
  happy: { body: [.45, 0, 0], chest: [.12, 0, 0], neck: [-.12, 0, 0], head: [-.2, 0, 0], arm: [1.25, 0, .55], paw: [.3, 0, 0], leg: [-.25, 0, .3], foot: [.15, 0, 0], tail1: [-.1, 0, 0], tail2: [.1, 0, 0], ear: [0, 0, .06], tip: [0, 0, 0], jaw: [-.08, 0, 0] },
};
const JOINTS = Object.keys(POSES.ride), PAIRED = new Set(['arm', 'paw', 'leg', 'foot', 'ear', 'tip']);
const SEAT = .152;                                                                           // body height above the seat when sitting

let shared = null;
function kit() {
  if (shared) return shared; const s = sculptBody();
  return shared = { s, fur: furGeometry(s), hard: armourGeometry(s), eyes: eyeGeometry(s), cape: capeGeometry(), flame: flameGeometry(), drill: new THREE.LatheGeometry([[.3, 0], [.27, .16], [.2, .34], [.1, .5], [.012, .6]].map(a => new THREE.Vector2(...a)), 24).rotateX(-Math.PI / 2) };
}

export function createCorgi({ collar = '#1f6bff', blaze = 'wide' } = {}) {
  const k = kit(), s = k.s, group = new THREE.Group(), pivot = new THREE.Group(); group.name = 'corgi'; group.add(pivot);
  const isRed = (h => h < .12 || h > .88)(col(collar).getHSL({}).h), collarColor = isRed ? '#bd1016' : collar;
  const hardMat = hardMaterial(collarColor, isRed ? '#e09c30' : '#98a2b3'), eyeMat = eyeMaterial(), flameMat = flameMaterial(isRed ? '#fff0c0' : '#d8f4ff', isRed ? '#ff6a18' : '#1f7dff'), drillMat = drillMaterial(isRed ? '#ff5a20' : '#2f8dff');
  const fur = s.rig(new THREE.SkinnedMesh(k.fur, furMaterial(blaze))), bones = fur.bones; pivot.add(fur);
  const hard = new THREE.SkinnedMesh(k.hard, hardMat); hard.frustumCulled = false; hard.castShadow = hard.receiveShadow = true; pivot.add(hard); hard.bind(fur.skeleton, fur.bindMatrix);
  const eyes = new THREE.Mesh(k.eyes, eyeMat); s.attach(fur, 'head', eyes); eyes.castShadow = false;
  let capeMat = null; if (isRed) { capeMat = capeMaterial(collarColor); s.attach(fur, 'chest', new THREE.Mesh(k.cape, capeMat)); }

  const anchor = (bone, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); return s.attach(fur, bone, o); };
  const nozzle = x => { const o = anchor('chest', JET.x * x, JET.y - Math.sin(JET.tilt) * JET.end, JET.z + Math.cos(JET.tilt) * JET.end); o.rotation.x = JET.tilt; return o; };
  const anchors = { jetL: nozzle(-1), jetR: nozzle(1), mouth: anchor('head', 0, .11, -.41) };
  const flames = [anchors.jetL, anchors.jetR].map(a => { const m = new THREE.Mesh(k.flame, flameMat); m.position.z = -.015; m.visible = false; a.add(m); return m; });
  const drill = new THREE.Mesh(k.drill, drillMat); drill.position.z = -.02; drill.visible = false; pivot.add(drill);

  // Current joint angles, eased towards the pose of the current mode
  const pose = {}, seatedHappy = { ...POSES.happy, leg: POSES.ride.leg, foot: POSES.ride.foot }; for (const j of JOINTS) pose[j] = POSES.ride[j].slice();
  const seed = blaze === 'wide' ? 0 : 3.7, look = { yaw: 0, pitch: 0, wait: 0, nowYaw: 0, nowPitch: 0 }, r = rng(blaze === 'wide' ? 5 : 9), rest = fur.rest; let seated = true, height = SEAT, attack = 0, happy = 0, ride = 1, spin = 0, blink = 2, clock = 0, first = true;
  const set = (name, x, y, z) => bones[name].rotation.set(x, y, z);

  function update(dt, { time = clock, mode = 'ride', thrust = 0, night = 0 } = {}) {
    clock = time + dt; if (mode !== 'happy') seated = mode === 'ride';                          // joy happens wherever the pup is: on the seat or in the air
    const t = time + seed, goal = mode === 'happy' && seated ? seatedHappy : POSES[mode] ?? POSES.fly, rate = first ? 1e3 : mode === 'attack' ? 12 : 7; first = false;
    for (const j of JOINTS) { const a = pose[j], b = goal[j]; for (let i = 0; i < 3; i++) a[i] = damp(a[i], b[i], rate, dt); }
    attack = damp(attack, mode === 'attack' ? 1 : 0, 9, dt); happy = damp(happy, mode === 'happy' ? 1 : 0, 7, dt); ride = damp(ride, seated ? 1 : 0, 7, dt); height = damp(height, seated ? SEAT : mode === 'attack' ? -.075 : 0, 7, dt);
    const air = 1 - ride, wind = clamp(.35 + air * .4 + thrust * .4 - happy * .5), breath = Math.sin(t * 5.2), sway = Math.sin(t * 1.7);

    // Look around: pick a new point of interest now and then
    look.wait -= dt; if (look.wait <= 0) { look.wait = r.range(.9, 2.6); look.yaw = r.range(-.75, .75) * (mode === 'ride' ? 1 : .35); look.pitch = r.range(-.18, .22); }
    const yaw = look.nowYaw = damp(look.nowYaw, look.yaw * (1 - attack), 5, dt), pitch = look.nowPitch = damp(look.nowPitch, look.pitch * (1 - attack), 5, dt);

    // Drill spin; it unwinds to a full turn when the attack ends
    if (mode === 'attack') spin += dt * TAU * 2.6; else spin = damp(spin, Math.ceil(spin / TAU - .02) * TAU, 6, dt); if (mode !== 'attack' && Math.abs(spin - Math.round(spin / TAU) * TAU) < .01) spin = 0;
    pivot.rotation.z = spin + Math.sin(t * 2.1) * .06 * air * (1 - attack); pivot.position.y = Math.sin(t * 2.6) * .018 * air * (1 - attack) + happy * Math.abs(Math.sin(t * 7)) * lerp(.06, .035, ride);

    const P = pose, wiggle = happy * Math.sin(t * 14), kick = air * (1 - attack);
    bones.body.position.y = rest.body.y + height + breath * .0015;
    set('body', P.body[0] + breath * .01, happy * Math.sin(t * 7) * .16, wiggle * .05);
    set('chest', P.chest[0] - breath * .012, -wiggle * .1, 0); set('hips', 0, wiggle * .24, ride * sway * .02);
    set('neck', P.neck[0] + pitch * .3, yaw * .35, 0); set('head', P.head[0] + pitch * .7 + breath * .012, yaw * .65, -yaw * .16 + happy * Math.sin(t * 7) * .22 + ride * sway * .04);
    for (const x of SIDES) {
      const n = side(x), ph = x * .6, flap = Math.sin(t * 11 + ph) * .6 + Math.sin(t * 17.3 + ph * 2) * .4, paddle = Math.sin(t * 6 + x * 1.57) * kick;
      set('ear' + n, P.ear[0] + wind * (.1 + flap * .07) - pitch * .3, 0, -x * (P.ear[2] + flap * .035 * wind)); set('tip' + n, P.tip[0] + wind * (.12 + Math.sin(t * 13 + ph) * .13) + happy * Math.sin(t * 14 + ph) * .12, 0, -x * (P.tip[2] + flap * .05 * wind));
      set('arm' + n, P.arm[0] + paddle * .1 + happy * Math.sin(t * 12 + x) * .3, 0, x * P.arm[2]); set('paw' + n, P.paw[0] + paddle * .12, 0, x * P.paw[2]);
      set('leg' + n, P.leg[0] - paddle * .12, x * ride * -.35, x * P.leg[2]); set('foot' + n, P.foot[0] - paddle * .14, 0, x * P.foot[2]);
    }
    const wag = Math.sin(t * lerp(9, 17, happy)) * lerp(.35, .85, happy) * (1 - attack * .7); set('tail1', P.tail1[0], wag * .5, -wag * .6); set('tail2', P.tail2[0] + Math.sin(t * 8) * .06, wag * .3, -wag * .5);
    const bite = attack * Math.max(0, Math.sin(t * 22)) * .3; set('jaw', P.jaw[0] + breath * .035 + bite, 0, 0); set('tongue', breath * .07 - .02, 0, Math.sin(t * 5.2 + 1) * .05); set('tag', Math.sin(t * 6.1) * .1 * (1 + air) + air * .15, 0, Math.sin(t * 7.3) * .14);

    // Eyes: glance ahead of the head, blink, and squeeze shut with joy
    blink -= dt; if (blink < -.16) blink = r.range(1.6, 4.5); const closed = blink < 0 ? Math.sin(clamp(-blink / .16) * Math.PI) : 0;
    const E = eyeMat.userData; E.open.value = lerp(.98, .72, attack) * (1 - closed); E.fierce.value = attack; E.smile.value = happy * (.72 + .33 * smooth(.2, .8, Math.sin(t * 1.9))); eyeMat.userData.gaze.value.set(clamp((look.yaw * (1 - attack) - yaw) * -.3 - yaw * .06, -.14, .14), clamp((look.pitch - pitch) * .3, -.1, .1));

    const power = clamp(thrust) * (.92 + .08 * Math.sin(t * 40)); hardMat.userData.power.value = lerp(.8, 1.3, night) * (.88 + .12 * Math.sin(t * 3)) + power * .3;
    flameMat.userData.power.value = power; for (const f of flames) { f.visible = power > .02; f.scale.set(lerp(.8, 1.05, power), lerp(.8, 1.05, power), lerp(.05, .42, power) * (1 + .08 * Math.sin(t * 57))); }
    drill.visible = attack > .03; drill.scale.setScalar(lerp(.6, 1, attack)); drillMat.userData.power.value = attack; if (capeMat) capeMat.userData.lift.value = lerp(.55, 1.15, air);
  }
  update(0, {});
  return { group, anchors, update, seatHeight: SEAT };
}
