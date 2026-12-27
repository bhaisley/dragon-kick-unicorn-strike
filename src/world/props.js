// Decides what stands where in each chunk, and draws it with instancing.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { lerp, rng, TAU } from '../lib/util.js';
import { U, W, land } from './look.js';
import { createModels } from './models.js';
import { plantGeometries, plantMaterial } from './plants.js';
import { waveTexture } from './noise.js';
import { Herd } from './join.js';
import { ROWS, WATER, floorY, topY } from './terrain.js';
const { attribute, uv, texture, vec2, vec3, vec4, float, mix, smoothstep, saturate, sin, cos, fract, floor, positionGeometry, positionWorld,
  cameraViewMatrix, cameraProjectionMatrix, cameraPosition, varying, length, pow, max, abs, positionPrevious, positionLocal, Fn } = THREE.TSL;

const LIMITS = { tree: 60, tree2: 50, sakura: 40, pine: 50, cypress: 50, bush: 110, grass: 420, flowers: 120, vine: 60, arch: 2, pillar: 14, pillar2: 10, stack: 12, boulder: 46, island: 9, island2: 9, castle: 2, torii: 2, tower: 5, crystal: 40, crystal2: 40, mushroom: 30, foam: 70 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _ball = new THREE.Sphere();

let KINDS;
export function propKinds() {
  if (KINDS) return KINDS;
  KINDS = createModels();
  const m = plantMaterial(), g = plantGeometries();
  KINDS.foam = [{ geometry: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), far: 'none', material: foamMaterial(), cast: false }];
  for (const k in g) KINDS[k] = [{ geometry: g[k][0], far: g[k][1], material: m, cast: !['grass', 'flowers', 'vine'].includes(k) }];
  return KINDS;
}
// A lace of foam lying on the water around anything that stands in it.
function foamMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), T = G.time, p = positionWorld.xz,
    d = uv().sub(.5).length().mul(2), w = waveTexture(), a = texture(w, p.mul(.06).add(vec2(T.mul(.01), T.mul(.03)))),
    n = a.z.sub(.45).mul(.5), ring = smoothstep(1, .72, d.add(n)).mul(smoothstep(.3, .6, d));
  m.colorNode = U.light.mul(.17).add(U.mid.mul(.42)).add(U.hor.mul(.1));
  m.opacityNode = ring.mul(smoothstep(.25, .8, a.w.mul(.7).add(ring.mul(.55)).add(sin(T.mul(1.3).add(d.mul(-9))).mul(.12)))).mul(.85);
  return m;
}
// The copies stand still, and their place in the list can change from one picture to the next: the motion vectors must not see that as a jump
const steady = Fn(() => { positionPrevious.assign(positionLocal); return positionLocal; })();
const NEAR = 4, FAR = 5;                                        // the most chunks that are drawn in the fine and in the coarse way
export class PropField {
  constructor(slots) {
    this.group = new THREE.Group(); this.near = {}; this.far = {}; this.balls = {}; const kinds = propKinds();
    for (const k in LIMITS) {
      const P = kinds[k], how = P[0].far, casts = P.some(p => p.cast), herd = (n, cast) => new Herd(slots, [new THREE.InstancedBufferAttribute(new Float32Array(n * LIMITS[k] * 16), 16)], { casts: cast });
      const near = this.near[k] = herd(how ? NEAR : slots, casts), far = how?.isBufferGeometry ? this.far[k] = herd(FAR, false) : null; near.always = !how;
      if (far) { far.parts = near.parts; far.data = near.data; } for (let i = 0; i < slots; i++) near.data[i] = [new Float32Array(LIMITS[k] * 16)];
      const mesh = (h, g, p, cast) => { const m = new THREE.InstancedMesh(g, p.material, 1); m.instanceMatrix = h.targets[0]; m.castShadow = cast; m.receiveShadow = true; this.group.add(h.add(m, n => { m.count = n; })); };
      for (const p of P) { p.material.positionNode ??= steady; mesh(near, p.geometry, p, p.cast); if (far) mesh(far, p.far, p, false); }
      this.balls[k] = new THREE.Sphere(); for (const p of P) { p.geometry.computeBoundingSphere(); this.balls[k].union(p.geometry.boundingSphere); }
    }
  }
  // fine, coarse, all: the numbers of the chunks, nearest first
  update(fine, coarse, all, stamp, sight) { for (const k in this.near) { const n = this.near[k]; n.update(n.always ? all : fine, stamp, sight); this.far[k]?.update(coarse, stamp, sight); } }
}
export class PropChunk {
  constructor(field, i) { this.field = field; this.i = i; this.count = {}; }
  put(kind, x, y, z, { yaw = 0, size = 1, tall = 1, tilt = 0 } = {}) {
    if (kind in this.swap) kind = this.swap[kind];
    if (!kind) return; const n = this.count[kind] ?? 0; if (n >= LIMITS[kind]) return;
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(tilt, yaw, tilt * .6, 'YXZ')), _s.set(size, size * tall, size));
    _m.toArray(this.field.near[kind].data[this.i][0], n * 16); this.count[kind] = n + 1;
  }
  foam(o, x, z, size) { this.put('foam', x, o.y + WATER + .12, z, { size }); }
  *build(k, terrain, zones) {
    this.swap = zones.swap;
    this.count = {};
    const r = rng(k * 131 + zones.seed * 7 + 3), rows = terrain.rows, any = () => rows[1 + r.int(ROWS)], yaw = () => r() * TAU, green = ['tree', 'tree2', 'pine', 'cypress'];
    // On the open ground beside the river
    const bank = (o, S, d) => ({ x: o.x + S.sg * d / o.c, y: o.y + floorY(o, S, d), z: o.z });
    for (let i = 0; i < 190; i++) {
      const o = any(), S = o.side[r.int(2)], from = Math.max(S.river + 5, 25), room = S.w - 5 - from;
      if (room < 6 || o.p.cloud > .1) continue;
      const d = from + room * r() ** 1.3, p = bank(o, S, d), grove = Math.sin(o.z * .031 + S.sg) + Math.sin(p.x * .05);
      if (i < 42) {
        if (grove > -.2 && d > 31) this.put(r() < o.p.sakura * .75 ? 'sakura' : r.pick(green), p.x, p.y - .2, p.z, { yaw: yaw(), size: r.range(.8, 1.35) * (d > 60 ? 1.25 : 1), tall: r.range(.92, 1.12) });
      }
      else if (i < 80) this.put('bush', p.x, p.y - .2, p.z, { yaw: yaw(), size: r.range(.7, 1.5) });
      else if (i < 100) this.put('boulder', p.x, p.y, p.z, { yaw: yaw(), size: r.range(.25, .8), tall: r.range(.7, 1.1) });
      else if (i < 110 && r() < o.p.crystal + .08) this.put(r() < .5 ? 'crystal' : 'crystal2', p.x, p.y, p.z, { yaw: yaw(), size: r.range(.35, .8) });
      else if (i < 125 && r() < .3 + o.p.crystal * .5) this.put('mushroom', p.x, p.y - .1, p.z, { yaw: yaw(), size: r.range(.4, .9) });
    }
    yield;
    for (let i = 0; i < 640; i++) {
      const o = any(), S = o.side[r.int(2)], from = Math.max(S.river + 2.5, 20), room = Math.min(S.w - 3, 75) - from;
      if (room < 3 || o.p.cloud > .1) continue;
      const p = bank(o, S, from + room * r() ** 1.5);
      this.put(r() < .22 ? 'flowers' : 'grass', p.x, p.y - .15, p.z, { yaw: yaw(), size: r.range(.7, 1.3) });
    }
    // On the rims, the ledges and the foot of the cliffs
    for (let i = 0; i < 90; i++) {
      const o = any(), S = o.side[r.int(2)], out = 1.5 + 46 * r() ** 2, d = S.rim + out, x = o.x + S.sg * d / o.c, y = o.y + topY(o, S, out);
      if (r() > o.p.lush + .1) continue;
      this.put(i < 60 ? (r() < o.p.sakura * .4 ? 'sakura' : r.pick(green)) : 'bush', x, y - .3, o.z, { yaw: yaw(), size: r.range(.8, 1.5) });
    }
    yield;
    for (let i = 0; i < 150; i++) {
      const a = 1 + r.int(ROWS - 2), side = r.int(2), l = 1 + r.int(7), b = terrain.ledge(a, side, l), S = rows[a + 1].side[side], p = rows[a + 1].p;
      if (b.width < 1.4 || r() > p.lush + .3) continue;
      const t = r.range(.35, .8), x = lerp(b.x0, b.x1, t), y = b.y - .15, z = rows[a + 1].z, face = Math.PI / 2 * -S.sg + rows[a + 1].h;
      const q = r();
      if (q < .4) this.put('bush', x, y, z, { yaw: yaw(), size: Math.min(1.2, b.width * .35) * r.range(.7, 1.2) });
      else if (q < .52 && b.width > 2.6) this.put(r.pick(['pine', 'cypress', p.sakura > .3 ? 'sakura' : 'pine']), x, y, z, { yaw: yaw(), size: r.range(.45, .8) });
      else if (q < .8) this.put('vine', b.x0 - S.sg * .5, b.y + .2, z, { yaw: face, size: r.range(.7, 1.3) });
      else if (p.crystal > .2 && b.width > 2 && r() < .5) {
        const size = r.range(.6, 1.5) * (.6 + p.crystal * .5);
        this.put(r() < .6 ? 'crystal2' : 'crystal', lerp(b.x0, b.x1, .4), y - size, z, { yaw: face, size, tilt: r.range(.3, .7) });
      }
    }
    for (let i = 0; i < 26; i++) {
      const o = any(), S = o.side[r.int(2)];
      if (o.p.cloud > .1) continue;
      const wet = S.river > S.w - 4, d = wet ? S.w - r.range(-1, 4) : S.river + r.range(-4, 3);
      if (d < 22) continue;
      const size = r.range(.5, 1.5), x = o.x + S.sg * d / o.c;
      this.put('boulder', x, o.y + WATER + r.range(-.8, .5), o.z, { yaw: yaw(), size, tall: r.range(.7, 1.3) });
      this.foam(o, x, o.z, size * 4.6);
    }
    // Giant crystals growing from the water's edge and the foot of the walls
    for (let i = 0; i < 26; i++) {
      const o = any(), S = o.side[r.int(2)];
      if (r() > o.p.crystal || o.p.cloud > .1) continue;
      const d = S.river > S.w - 4 ? S.w - r.range(-1, 3) : r.range(Math.max(30, S.river), S.w);
      if (d < 23) continue;
      this.put(r() < .5 ? 'crystal' : 'crystal2', o.x + S.sg * d / o.c, o.y + WATER - 1, o.z, { yaw: Math.PI / 2 * -S.sg + o.h + r.range(-.5, .5), size: r.range(.8, 1.9), tilt: r.range(.1, .45) });
    }
    yield;
    // Big landmarks
    const mid = rows[Math.round(ROWS * .5)], spot = (row, d) => ({ x: row.x + d / row.c, y: row.y, z: row.z });
    for (let i = 0; i < 12; i++) {
      const o = any(), S = o.side[r.int(2)];
      if (r() > o.p.stacks || o.p.cloud > .1) continue;
      const d = r.range(48, Math.max(60, S.w - 25)), p = spot(o, S.sg * d);
      if (d > S.w - 14) continue;
      const n = r(), kind = d > 80 && n < .6 ? 'stack' : n < .8 ? 'pillar2' : 'pillar', size = r.range(.7, 1.25);
      this.put(kind, p.x, p.y + WATER - 4, p.z, { yaw: yaw(), size, tall: r.range(.75, 1.15) });
      if (d < S.river) this.foam(o, p.x, p.z, size * ({ stack: 34, pillar2: 14.5, pillar: 10.5 })[kind]);
    }
    if (mid.p.arch > .45 && (k * 7 + zones.seed) % 3 !== 0) this.put('arch', mid.x, mid.y, mid.z, { yaw: mid.h, size: 1.1 }), [-1, 1].forEach(q => {
      const p = spot(mid, q * 49);
      this.foam(mid, p.x, p.z - q * 49 * Math.tan(mid.h) * mid.c * mid.c, 21);
    });
    else if (mid.p.torii > .5 && mid.p.cloud < .1 && k % 2 === 0) {
      this.put('torii', mid.x, mid.y, mid.z, { yaw: mid.h, size: 1.05 });
      for (const q of [-1, 1]) for (const f of [-4.6, 0, 4.6]) this.foam(mid, mid.x + Math.cos(mid.h) * 25.2 * q + Math.sin(mid.h) * f, mid.z - Math.sin(mid.h) * 25.2 * q + Math.cos(mid.h) * f, f ? 2.6 : 5);
    }
    for (let i = 0; i < 5; i++) {
      const o = any();
      if (r() > o.p.alien) continue;
      const S = o.side[r.int(2)], d = Math.max(S.river + 14, 40) + r() * Math.max(0, S.w - 60), p = bank(o, S, Math.min(d, S.w - 9));
      if (d < S.w) this.put('tower', p.x, p.y, p.z, { yaw: yaw(), size: r.range(.8, 1.3) });
    }
    for (let i = 0; i < 7; i++) {
      const o = any();
      if (o.p.islands < .75) continue;
      const s = r.sign(), far = i / 6, d = lerp(52, 250, far * far) + r() * 26, size = lerp(.55, 1.9, far) * r.range(.8, 1.2), p = spot(o, s * (d + size * 14));
      this.isle(p.x, p.y + r.range(-15, 26 + far * 26), p.z, size, r, o.p.sakura);
    }
    if (mid.p.castle > .8 && mid.p.cloud > .9 && zones.kind(mid.s) === 'clouds') { const s = k % 2 ? 1 : -1, p = spot(mid, s * 118); this.isle(p.x, p.y - 4, p.z, 1.9, r, 1, true); }
    if (k === 2 && land !== 'space') { const o = rows[ROWS >> 1], p = spot(o, 34); this.isle(p.x, p.y + 88, p.z, 1.5, r, 1, true); }
    for (const kind in this.count) {
      const { near, far, balls } = this.field, p = near[kind].parts[this.i], a = near[kind].data[this.i][0]; p.n = this.count[kind]; p.ball.makeEmpty();
      for (let j = 0; j < p.n; j++) p.ball.union(_ball.copy(balls[kind]).applyMatrix4(_m.fromArray(a, j * 16))); near[kind].changed(); far[kind]?.changed();
    }
  }
  // A floating island dressed with trees, crystals and perhaps the castle.
  isle(x, y, z, size, r, sakura = 0, castle = false) {
    const kind = castle || r() < .6 ? 'island' : 'island2', turn = r() * TAU, R = (kind === 'island' ? 21 : 17) * size;
    this.put(kind, x, y, z, { yaw: turn, size, tall: r.range(.85, 1.25) });
    if (castle) this.put('castle', x, y + 2.2 * size, z, { yaw: Math.atan2(-Math.sign(x), 1) * .4, size: .78 * size });
    const n = Math.round((castle ? 14 : 8) + size * 4);
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = R * (castle ? r.range(.66, .8) : Math.sqrt(r()) * .72);
      this.put(r() < sakura ? 'sakura' : r.pick(['tree', 'tree2', 'pine', 'cypress']), x + Math.cos(a) * d, y + (1 - d / R) * 1.4 * size, z + Math.sin(a) * d, { yaw: r() * TAU, size: r.range(.6, 1.05) * Math.sqrt(size) });
    }
    for (let i = 0; i < 6; i++) {
      const a = r() * TAU, d = R * r.range(.3, .85);
      this.put('bush', x + Math.cos(a) * d, y + (1 - d / R) * 1.4 * size, z + Math.sin(a) * d, { yaw: a, size: r.range(.7, 1.4) });
    }
    if (r() < .6) for (let i = 0; i < 4; i++) {
      const a = r() * TAU, low = r.range(.25, .6), d = R * (1 - low * .78) ** .62 * .72;          // out of the rocky underside, pointing away from it
      this.put(r() < .5 ? 'crystal' : 'crystal2', x + Math.cos(a) * d, y - R * low, z + Math.sin(a) * d, { yaw: Math.PI / 2 - a, size: r.range(.6, 1.1) * size, tilt: r.range(1.7, 2.2) });
    }
  }
}

// Small moving life, animated in the shader: birds by day, paper lanterns and fireflies by night.
// Tells the motion vectors that these hardly move, or they would smear.
const still = p => Fn(() => { const q = p.toVar(); positionPrevious.assign(q); return q; })();
const LANTERNS = 34, FLIES = 90, BIRDS = 9; let LIGHTS;
function lights() {
  if (LIGHTS) return LIGHTS; const T = G.time, spot = attribute('spot', 'vec4'), on = smoothstep(.35, .8, G.night);
  const body = new THREE.LatheGeometry([[.62, -1], [.8, -.55], [.98, .1], [.95, .62], [.7, .95], [.02, 1.08]].map(p => new THREE.Vector2(...p)), 12),
    quad = new THREE.PlaneGeometry(2, 2), L = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }),
    F = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  const sway = vec3(sin(T.mul(.31).add(spot.w.mul(40))).mul(1.6), sin(T.mul(.23).add(spot.w.mul(90))).mul(2.6), cos(T.mul(.27).add(spot.w.mul(60))).mul(1.6));
  L.positionNode = still(positionGeometry.mul(vec3(.85, 1.15, .85)).mul(spot.w.mul(.5).add(.75)).mul(on).add(spot.xyz).add(sway));
  const h = varying(positionGeometry.y), warm = mix(vec3(1, .3, .06), vec3(1, .72, .3), smoothstep(.9, -.9, h));
  L.colorNode = vec4(warm.mul(mix(float(1.1), float(5.5), smoothstep(1, -1.1, h).pow(1.5))).mul(sin(T.mul(5).add(spot.w.mul(300))).mul(.08).add(.95)), 1);
  const at = spot.xyz.add(vec3(sin(T.mul(.7).add(spot.w.mul(70))).mul(2), sin(T.mul(.9).add(spot.w.mul(130))).mul(1.1), cos(T.mul(.6).add(spot.w.mul(110))).mul(2))),
    view = cameraViewMatrix.mul(vec4(at, 1)).xyz,
    blink = varying(pow(sin(T.mul(1.7).add(spot.w.mul(200))).mul(.5).add(.5), 2).mul(on));
  F.vertexNode = cameraProjectionMatrix.mul(vec4(view.add(vec3(positionGeometry.xy.mul(max(float(.34), view.z.negate().mul(.0052))), 0)), 1));
  const d = uv().sub(.5).length().mul(2);
  F.colorNode = vec4(vec3(.75, 1, .3).mul(pow(saturate(float(1).sub(d)), 2.4)).mul(blink).mul(5), 1);
  // A gliding, flapping bird: two bent wings and a small body
  const wing = new THREE.BufferGeometry();
  {
    const P = [];
    for (const x of [-1, 1]) P.push(0, 0, -.35, 0, 0, .3, x * .8, .0, .05, 0, 0, -.35, x * .8, 0, .05, x * .75, 0, -.3, x * .75, 0, -.3, x * .8, 0, .05, x * 1.9, 0, .25);
    P.push(-.12, 0, .3, .12, 0, .3, 0, 0, -.75, -.1, 0, .25, .1, 0, .25, 0, .02, .75);
    wing.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  }
  const B = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), out = abs(positionGeometry.x),
    beat = sin(T.mul(7).add(spot.w.mul(50))).mul(sin(T.mul(.6).add(spot.w.mul(20))).mul(.5).add(.5)),
    ring = T.mul(.12).add(floor(spot.w.mul(4)).mul(1.7)), c = cos(ring), s2 = sin(ring),
    flap = vec3(positionGeometry.x, out.mul(.25).add(beat.mul(out.mul(out)).mul(.32)), positionGeometry.z);
  B.positionNode = still(vec3(flap.x.mul(c).add(flap.z.mul(s2)), flap.y, flap.z.mul(c).sub(flap.x.mul(s2))).mul(1.15).add(spot.xyz).add(vec3(c.mul(-26), sin(ring.mul(1.7)).mul(3), s2.mul(26))));
  B.colorNode = vec4(mix(U.light.mul(.2).add(U.mid.mul(.4)), U.zen.mul(.25), smoothstep(.9, 1.7, out)), 1);
  return LIGHTS = { body, quad, wing, L, F, B };
}
export class Life {
  static herds(slots) {
    const { body, quad, wing, L, F, B } = lights(), group = new THREE.Group(), make = (g, m, n) => {
      const q = new THREE.InstancedBufferGeometry(), s = new THREE.InstancedBufferAttribute(new Float32Array(slots * n * 4), 4);
      q.index = g.index; q.setAttribute('position', g.attributes.position); if (g.attributes.uv) q.setAttribute('uv', g.attributes.uv); q.setAttribute('spot', s);
      const h = new Herd(slots, [s]); for (let i = 0; i < slots; i++) h.data[i] = [new Float32Array(n * 4)];
      group.add(h.add(new THREE.Mesh(q, m), c => { q.instanceCount = c; })); return h;
    };
    return { group, lanterns: make(body, L, LANTERNS), flies: make(quad, F, FLIES), birds: make(wing, B, BIRDS) };
  }
  constructor(herds, i) { this.herds = herds; this.i = i; }
  build(k, rows, zones) {
    const r = rng(k * 17 + zones.seed + 2), box = new THREE.Box3(), v = new THREE.Vector3(), { lanterns, flies, birds } = this.herds, fill = (herd, n, fn) => {
      const s = herd.data[this.i][0];
      let c = 0;
      for (let i = 0; i < n; i++) {
        const p = fn(rows[1 + r.int(ROWS)]);
        if (p) {
          s.set(p, c * 4);
          c++;
        }
      }
      herd.parts[this.i].n = c; herd.changed();
    };
    fill(lanterns, LANTERNS, o => {
      const S = o.side[r.int(2)], d = 23 + (Math.min(S.w - 8, 95) - 23) * r() ** 1.2;
      return d < 21 || r() > .35 + o.p.lantern ? null : [o.x + S.sg * d / o.c, o.y + r.range(-6, 34), o.z, r()];
    });
    fill(flies, FLIES, o => {
      const S = o.side[r.int(2)], d = Math.max(20, S.river - 2) + r() * 26;
      return d > S.w || o.p.cloud > .1 ? null : [o.x + S.sg * d / o.c, o.y + floorY(o, S, d) + r.range(1, 5), o.z, r()];
    });
    let at = null;
    const side = r.sign(), n = r() < .6 ? BIRDS : 0;
    fill(birds, n, o => {
      at ??= [o.x + side * r.range(40, 90) / o.c, o.y + r.range(16, 42), o.z];
      return [at[0] + r.range(-9, 9), at[1] + r.range(-4, 4), at[2] + r.range(-9, 9), r() * .24 + (k % 4) * .25];
    });
    for (const q of [rows[1], rows[ROWS]]) {
      box.expandByPoint(v.set(q.x - 110, q.y - 14, q.z));
      box.expandByPoint(v.set(q.x + 110, q.y + 40, q.z));
    }
    for (const h of [lanterns, flies, birds]) box.getBoundingSphere(h.parts[this.i].ball);
  }

}

// Petals (day) and glowing motes (night) in the air around the players. They stand still in the world and wrap around the view.
export function createAir() {
  const N = 420, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2), r = rng(5),
    s = new Float32Array(N * 4).map(() => r()), T = G.time, S = vec3(76, 36, 110), rig = THREE.TSL.uniform(new THREE.Vector3()),
    amount = THREE.TSL.uniform(0);
  g.index = q.index;
  g.setAttribute('position', q.attributes.position);
  g.setAttribute('uv', q.attributes.uv);
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = 170;
  const spot = attribute('spot', 'vec4'),
    wind = vec3(sin(T.mul(.5).add(spot.w.mul(60))).mul(1.4).add(T.mul(1.1)), T.mul(mix(float(-.7), float(-2.6), W.air)).add(sin(T.mul(.9).add(spot.w.mul(90))).mul(.6)), cos(T.mul(.4).add(spot.w.mul(70)))),
    base = rig.sub(vec3(0, 0, 38)), at = fract(spot.xyz.add(wind.sub(base).div(S))).sub(.5).mul(S).add(base);
  const a = T.mul(spot.w.mul(2).add(1.5)).add(spot.w.mul(80)), b = T.mul(spot.x.mul(1.6).add(1)), p = positionGeometry,
    turn = vec3(p.x.mul(cos(a)), p.y.mul(cos(b)).add(p.x.mul(sin(a)).mul(.4)), p.y.mul(sin(b)).add(p.x.mul(sin(a)))),
    view = cameraViewMatrix.mul(vec4(at, 1)).xyz, round = max(G.night, W.air), size = mix(mix(vec3(.17, .12, .15), vec3(.09), G.night), vec3(.085), W.air).mul(spot.w.mul(.7).add(.7));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }),
    away = varying(length(at.sub(cameraPosition))), shape = uv().sub(.5).length().mul(2),
    glow = varying(sin(T.mul(2).add(spot.w.mul(200))).mul(.5).add(.5));
  m.vertexNode = cameraProjectionMatrix.mul(mix(cameraViewMatrix.mul(vec4(at.add(turn.mul(size)), 1)), vec4(view.add(p.mul(size)), 1), round));
  m.colorNode = mix(mix(vec3(1, .5, .7), vec3(1, .78, .86), uv().y).mul(U.light.mul(.17).add(U.mid.mul(.4))), vec3(.5, .95, 1).mul(2.6), G.night);
  m.colorNode = mix(m.colorNode, U.light.mul(.2).add(U.mid.mul(.75)).add(.12), W.air);      // snowflakes
  m.opacityNode = mix(mix(smoothstep(1, .86, shape), pow(saturate(float(1).sub(shape)), 2).mul(glow), G.night), smoothstep(1, .35, shape).mul(.9), W.air).mul(smoothstep(4, 11, away)).mul(smoothstep(80, 55, away)).mul(amount);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -500; mesh.name = 'air'; return { mesh, rig: rig.value, amount, many(on) { g.instanceCount = on ? N : 170; } };
}
