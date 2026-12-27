// Clouds in three forms, all baked from the same ray-marched volume so they look alike:
//   CloudPanorama  the far sky, marched into a panorama again whenever the sun has moved
//   puffs          soft billboards lit from any side, for cloud banks and spray
//   CloudSea       the rolling white floor of the open stretches
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, noise3 } from '../lib/util.js';
import { U, haze } from './look.js';
import { noiseTexture, volumeTexture } from './noise.js';
import { CHUNK } from './terrain.js';
import { Herd, Sheet } from './join.js';
const { attribute, uv, uniform, texture, texture3D, vec2, vec3, vec4, float, int, mix, smoothstep, saturate, dot, max, pow, exp, sin, cos, normalize,
  length, fract, step, Fn, Loop, If, Break, positionWorld, positionGeometry, normalWorldGeometry, cameraPosition, cameraViewMatrix,
  cameraProjectionMatrix, screenCoordinate, interleavedGradientNoise, atan, asin, varying } = THREE.TSL;

const LOW = -.05, HIGH = .95;                       // elevation range of the panorama, radians
const vol = p => texture3D(volumeTexture(), p, int(0));

export class CloudPanorama {
  constructor(renderer, size) {
    this.r = renderer; const make = () => new THREE.RenderTarget(size, size / 4, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, generateMipmaps: false });
    this.a = make();
    this.b = make();
    this.fade = uniform(1);
    this.place = uniform(new THREE.Vector2(.61, .57));
    this.sun = uniform(new THREE.Vector3(0, 1, 0));
    this.last = new THREE.Vector3();
    this.strip = -1;
    this.to = 1;
    this.H = size / 4;
    // Kilometres. Coverage decides where clouds stand, the volume gives the lumps, the fine channel eats the edges.
    const density = Fn(([p]) => {
      const cover = texture(noiseTexture(), p.xz.mul(.021).add(this.place), 0), h = p.y.sub(1).div(mix(float(1), float(4.6), smoothstep(.4, .66, cover.a))).toVar();
      const shape = smoothstep(0, .07, h).mul(smoothstep(1, .2, h)), base = vol(p.mul(vec3(.22, .26, .22))).r,
        d = base.mul(shape).add(smoothstep(.45, .74, cover.r).mul(.62)).sub(.86).toVar();
      d.subAssign(vol(p.mul(.71)).g.oneMinus().mul(.24).add(vol(p.mul(2.3)).g.oneMinus().mul(.12)).mul(smoothstep(.42, 0, d)));
      return saturate(d.mul(7)).mul(shape.min(.25).mul(4)).mul(smoothstep(6, 10, length(p.xz)));          // none overhead: they frame the horizon
    });
    const m = this.mat = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, depthTest: false, depthWrite: false, transparent: true, blending: THREE.NoBlending });
    m.colorNode = Fn(() => {
      const q = uv(), az = q.x.mul(6.28318), el = mix(float(LOW), float(HIGH), q.y), dir = vec3(sin(az).mul(cos(el)), sin(el), cos(az).mul(cos(el).negate())).toVar();
      const up = max(dir.y.add(.035), .004), near = max(float(1).div(up).min(28), float(6).div(length(dir.xz))).toVar(),
        far = float(4.8).div(up).min(38), N = 52, step = far.sub(near).div(N).toVar();
      const t = near.add(step.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar(), T = float(1).toVar(), lit = float(0).toVar(), amb = float(0).toVar(), dist = float(0).toVar();
      Loop({ start: int(0), end: int(N), type: 'int' }, () => {
        const p = dir.mul(t).toVar(); p.y.addAssign(t.mul(t).mul(.0012)); const d = density(p).toVar();
        If(d.greaterThan(.01), () => {
          const s = float(0).toVar(), l = p.toVar(), k = float(.1).toVar();
          Loop({ start: int(0), end: int(5), type: 'int' }, () => { l.addAssign(this.sun.mul(k)); s.addAssign(density(l).mul(k)); k.mulAssign(1.75); });
          const a = float(1).sub(exp(d.mul(step).mul(-7))), sunIn = exp(s.mul(-3.4)).mul(.75).add(exp(s.mul(-.7)).mul(.25)), sky = saturate(p.y.sub(1).mul(.42)).mul(.75).add(.25);
          lit.addAssign(T.mul(a).mul(sunIn)); amb.addAssign(T.mul(a).mul(sky)); dist.addAssign(T.mul(a).mul(t)); T.mulAssign(a.oneMinus());
        });
        t.addAssign(step); If(T.lessThan(.02), () => { Break(); });
      });
      const A = T.oneMinus(), inv = float(1).div(max(A, .001)); return vec4(lit.mul(inv), amb.mul(inv), dist.mul(inv).mul(.04), A);
    })();
    this.quad = new THREE.QuadMesh(m);
  }
  // Colour (rgb) and coverage (a) of the clouds in a direction, blended over by the caller.
  shade(dir, base) {
    const el = asin(dir.y.clamp(-1, 1)), v = el.sub(LOW).div(HIGH - LOW), u = atan(dir.x, dir.z.negate()).div(6.28318).add(1),
      wob = texture(noiseTexture(), dir.xz.div(dir.y.add(.35)).mul(1.3)).toVar(),
      q = vec2(u, v).add(wob.rb.sub(.5).mul(vec2(.004, .01))).toVar();
    const e = vec2(.6 / this.H / 4, .6 / this.H),
      look = t => texture(t, q.add(e).clamp(vec2(0), vec2(9, .998)), 0).add(texture(t, q.sub(e).clamp(vec2(0), vec2(9, .998)), 0)).mul(.5),
      c = mix(look(this.a.texture), look(this.b.texture), this.fade).toVar(), k = dot(dir, G.sunDir),
      phase = pow(saturate(k), 10).mul(1.3).add(.72);
    const col = U.light.mul(c.r.mul(c.r.mul(.35).add(.65)).mul(phase).mul(.25)).add(mix(U.zen.mul(.55).add(U.mid.mul(.4)), U.mid.mul(.4).add(U.hor.mul(.55)), c.g).mul(c.g.mul(.4).add(.48))).add(U.light.mul(pow(saturate(k), 40).mul(c.a.oneMinus()).mul(.5)));
    return vec4(mix(col, base, saturate(c.b.mul(c.b).mul(.75))), c.a.mul(smoothstep(-.03, .02, dir.y)).mul(smoothstep(.85, .45, v)));
  }
  // Marches a few rows per frame into the hidden picture, then cross-fades to it.
  update(sunDir, dt, now = false) {
    const goal = this.to, f = this.fade; f.value = goal ? Math.min(1, f.value + dt * .7) : Math.max(0, f.value - dt * .7);
    if (this.strip < 0) { if (!now && (f.value !== goal || this.last.distanceTo(sunDir) < .06)) return; this.last.copy(sunDir); this.sun.value.copy(sunDir); this.strip = 0; }
    const r = this.r, n = 32, rt = goal ? this.a : this.b, old = r.getRenderTarget(), auto = r.autoClear, h = this.H / n; r.autoClear = false; r.setRenderTarget(rt);
    rt.scissorTest = !now; rt.scissor.set(0, this.strip * h, rt.width, h); this.quad.render(r); this.strip += now ? n : 1;
    r.setRenderTarget(old); r.autoClear = auto;
    if (this.strip >= n) { this.strip = -1; this.to = 1 - goal; if (now) f.value = this.to; }
  }
}

// Four cloud puffs in one picture: R lit from the right, G lit from the left, B lit from above, A cover.
export function bakePuffs(renderer, size = 1024) {
  const rt = new THREE.RenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
    m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, depthTest: false, depthWrite: false, transparent: true, blending: THREE.NoBlending });
  m.colorNode = Fn(() => {
    const q = uv().mul(2).toVar(), id = q.floor().toVar(), c = fract(q).mul(2).sub(1).mul(1.12).toVar(), seed = id.x.mul(.37).add(id.y.mul(.59)).add(.11).toVar();
    const density = Fn(([p]) => {
      const o = p.mul(.21).add(vec3(seed, seed.mul(1.7), seed.mul(2.3))), wide = vec3(.92, mix(float(.95), float(.62), id.y), .9),
        r = length(p.div(wide)), low = smoothstep(-.62, -.3, p.y.div(wide.y));
      const lump = vol(o.mul(1.35)).r, fine = vol(o.mul(4.2)).g;
      return saturate(lump.mul(1.5).sub(.42).sub(r.mul(r).mul(.95)).sub(fine.oneMinus().mul(.34)).mul(4.2)).mul(low.mul(.6).add(.4));
    });
    const T = float(1).toVar(), L = vec3(0).toVar(), N = 36, step = 2 / N, z = float(1).sub(interleavedGradientNoise(screenCoordinate.xy).mul(step)).toVar();
    Loop({ start: int(0), end: int(N), type: 'int' }, () => {
      const p = vec3(c, z).toVar(), d = density(p).toVar();
      If(d.greaterThan(.01), () => {
        const s = vec3(0).toVar(), k = float(.06).toVar(), run = float(0).toVar();
        Loop({ start: int(0), end: int(5), type: 'int' }, () => {
          run.addAssign(k);
          s.addAssign(vec3(density(p.add(vec3(run, run.mul(.25), run.mul(.3)))), density(p.add(vec3(run.negate(), run.mul(.25), run.mul(.3)))), density(p.add(vec3(0, run, run.mul(.35))))).mul(k));
          k.mulAssign(1.5);
        });
        const a = float(1).sub(exp(d.mul(-step * 9))); L.addAssign(exp(s.mul(-3.2)).mul(.8).add(exp(s.mul(-.6)).mul(.2)).mul(T).mul(a)); T.mulAssign(a.oneMinus());
      });
      z.subAssign(step);
    });
    const A = T.oneMinus(); return vec4(L.div(max(A, .001)), smoothstep(.02, .95, A));
  })();
  const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); new THREE.QuadMesh(m).render(renderer); renderer.setRenderTarget(old); return rt.texture;
}

const QUAD = new THREE.PlaneGeometry(2, 2);
// A pool of soft billboards that always face whichever camera draws them. `spot`: xyz + size, `kind`: picture, turn, opacity, stretch.
const MOST = 320;
export class Puffs {
  // One mesh for all chunks, the farthest chunk first
  static herd(slots, material) {
    const g = new THREE.InstancedBufferGeometry(), at = k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(slots * MOST * 4), 4); g.setAttribute(k, a); return a; };
    g.index = QUAD.index; g.setAttribute('position', QUAD.attributes.position); g.setAttribute('uv', QUAD.attributes.uv);
    const h = new Herd(slots, [at('spot'), at('kind')], { back: true }), m = h.add(new THREE.Mesh(g, material), n => { g.instanceCount = n; }); m.renderOrder = -1000; return h;
  }
  constructor(herd, i) { this.herd = herd; this.i = i; this.list = []; [this.spot, this.kind] = herd.data[i] = [new Float32Array(MOST * 4), new Float32Array(MOST * 4)]; }
  clear() { this.list.length = 0; }
  // picture: 0 to 3, and the same plus 4 for spray that rises and fades
  add(x, y, z, size, picture = 0, turn = 0, opacity = 1, wide = 1) { if (this.list.length < MOST) this.list.push([x, y, z, size, picture, turn, opacity, wide]); }
  // Farthest first for a camera flying towards -z, so they blend in the right order without sorting per frame.
  commit() {
    this.list.sort((a, b) => a[2] - b[2]); const box = new THREE.Box3(), v = new THREE.Vector3(), p = this.herd.parts[this.i]; let big = 0;
    this.list.forEach((q, i) => { this.spot.set(q.slice(0, 4), i * 4); this.kind.set(q.slice(4), i * 4); box.expandByPoint(v.set(q[0], q[1], q[2])); big = Math.max(big, q[3] * q[7]); });
    p.n = this.list.length; if (p.n) { box.getBoundingSphere(p.ball); p.ball.radius += big * 1.5; } this.herd.changed();
  }
}
export function puffMaterial(map) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }), spot = attribute('spot', 'vec4'), kind = attribute('kind', 'vec4'), T = G.time;
  const spray = step(3.5, kind.x), drift = fract(T.mul(.16).add(kind.y.mul(3.7))),
    centre = spot.xyz.add(vec3(sin(T.mul(.13).add(kind.y.mul(9))).mul(spot.w.mul(.05)), mix(sin(T.mul(.21).add(kind.y.mul(5))).mul(.4), drift.mul(spot.w.mul(1.1)), spray), 0)),
    keep = step(fract(kind.y.mul(37.7)), U.puffs), size = spot.w.mul(mix(float(1), drift.mul(.7).add(.6), spray)).mul(keep);
  const c = cos(kind.y), s = sin(kind.y), p = positionGeometry.xy,
    corner = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).mul(vec2(kind.w, 1)).mul(size),
    view = cameraViewMatrix.mul(vec4(centre, 1)).xyz.add(vec3(corner, 0));
  m.vertexNode = cameraProjectionMatrix.mul(vec4(view, 1));
  const world = varying(centre), dist = varying(length(cameraPosition.sub(centre))),
    L = varying(cameraViewMatrix.mul(vec4(G.sunDir, 0)).xyz), air = varying(haze(centre)), pic = kind.x.sub(spray.mul(4)).add(.01), fresh = varying(vec2(spray, mix(float(1), drift.mul(drift.oneMinus()).mul(3.6), spray))),
    cell = vec2(fract(pic.mul(.5)).mul(2).floor(), pic.mul(.5).floor());
  const t = texture(map, varying(uv().add(cell).mul(.5))).toVar(), l = vec2(L.x.mul(c).add(L.y.mul(s)), L.y.mul(c).sub(L.x.mul(s))), w = vec3(l.x.mul(l.x), l.y.mul(l.y), L.z.mul(L.z));
  const from = mix(t.g, t.r, smoothstep(-.1, .1, l.x)).mul(w.x).add(mix(t.b.oneMinus().mul(.45), t.b, smoothstep(-.1, .1, l.y)).mul(w.y)).add(mix(t.a.oneMinus().mul(.3).add(t.b.mul(.35)).add(.2), t.r.add(t.g).mul(.5).add(.25), smoothstep(-.1, .1, L.z)).mul(w.z));
  const back = pow(saturate(L.z.negate()), 3).mul(t.a.oneMinus().mul(.28).add(.1)),
    col = U.light.mul(from.mul(from.mul(.12).add(.1)).add(back.mul(.6))).add(mix(U.zen.mul(.55).add(U.mid.mul(.3)), U.mid.mul(.4).add(U.hor.mul(.4)), t.b).mul(t.b.mul(.35).add(.55))).mul(fresh.x.mul(.05).add(1));
  m.colorNode = mix(col, air.rgb, air.a.mul(.9));
  m.opacityNode = t.a.mul(kind.z).mul(smoothstep(mix(float(4), float(3), fresh.x), mix(float(20), float(14), fresh.x), dist)).mul(fresh.y).mul(smoothstep(1100, 800, dist));
  return m;
}

// The sea of clouds: heaps of round domes, one chunk long.
export const SEA = -30;
const SR = 33, X = (() => {
  const a = [0];
  let d = 0;
  while (d < 620) {
    d += d < 110 ? 6 : 6 + (d - 110) * .13;
    a.push(d);
  }
  return [...a.slice(1).reverse().map(x => -x), ...a];
})();
const cell = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
const domes = (x, z, size, seed) => {
  x /= size;
  z /= size;
  const X = Math.floor(x), Z = Math.floor(z);
  let h = 0;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const a = X + i, b = Z + j, r = .62 + .42 * cell(a, b, seed), d = Math.hypot(a + cell(a, b, seed + 1) - x, b + cell(a, b, seed + 2) - z);
    if (d < r) h = Math.max(h, Math.sqrt(1 - (d / r) ** 2) * r);
  }
  return h;
};
let SEAI;
export class CloudSea {
  static sheet(slots, material) {
    if (!SEAI) {
      const I = [];
      for (let r = 0; r < SR - 1; r++) for (let j = 0; j < X.length - 1; j++) {
        const a = r * X.length + j, c = a + X.length;
        I.push(a, a + 1, c, a + 1, c + 1, c);
      }
      SEAI = new Uint16Array(I);
    }
    return new Sheet(slots, SR * X.length, { position: 3, normal: 3, puff: 1 }, material, { most: SEAI.length * slots });
  }
  constructor(sheet, i) { this.sheet = sheet; this.i = i; this.pos = sheet.array(i, 'position'); this.nor = sheet.array(i, 'normal'); this.puff = sheet.array(i, 'puff'); }
  static height(x, z) { const w = 7 * noise3(x * .02, z * .02, 3); return domes(x + w, z - w, 54, 1) * 17 + domes(x - w, z + w, 21, 5) * 7 + 3 * noise3(x * .009, z * .009, 8); }
  *build(path, zones, z0) {
    const o = {}, box = new THREE.Box3(), v = new THREE.Vector3(), step = CHUNK / (SR - 1), rows = []; let show = false;
    for (let r = 0; r < SR; r++) {
      path.at(z0 - r * step, o);
      if (zones.at(o.s).cloud > .02) show = true;
      rows.push({ x: o.x, y: o.y, c: o.c, z: z0 - r * step });
    }
    if (!show) return;
    for (let r = 0, i = 0; r < SR; r++) {
      const q = rows[r];
      for (const d of X) {
        const e = Math.max(3, Math.abs(d) * .06), x = q.x + d / q.c, z = q.z, H = CloudSea.height, h = H(x, z);
        this.pos[i * 3] = x;
        this.pos[i * 3 + 1] = q.y + SEA - 5 + h * Math.min(1, .45 + Math.abs(d) * .008);
        this.pos[i * 3 + 2] = z;
        v.set(h - H(x + e, z), e, h - H(x, z + e)).normalize();
        this.nor.set([v.x, v.y, v.z], i * 3);
        this.puff[i++] = clamp(h / 19);
      }
      if (r % 3 === 0) yield;
    }
    for (const q of [rows[0], rows[SR - 1]]) {
      box.expandByPoint(v.set(q.x - 640, q.y, q.z));
      box.expandByPoint(v.set(q.x + 640, q.y, q.z));
    }
    box.getBoundingSphere(this.sheet.parts[this.i].ball); this.sheet.filled(this.i, SEAI);
  }
}
export function cloudSeaMaterial() {
  const m = new THREE.MeshBasicNodeMaterial(), puff = attribute('puff', 'float'),
    n = texture(noiseTexture(), positionWorld.xz.mul(.011).add(vec2(G.time.mul(.0012), 0))).g, N = normalize(normalWorldGeometry),
    V = normalize(positionWorld.sub(cameraPosition));
  const high = saturate(puff.mul(.85).add(n.sub(.5).mul(.5))).toVar(), wrap = saturate(dot(N, G.sunDir).mul(.7).add(.3)),
    through = pow(saturate(dot(V, G.sunDir)), 6).mul(high.oneMinus().mul(.5).add(.2));
  const deep = U.zen.mul(.25).add(U.mid.mul(.45)), soft = U.mid.mul(.45).add(U.hor.mul(.25));
  m.colorNode = mix(deep, soft, smoothstep(.05, .85, high)).add(U.light.mul(wrap.mul(smoothstep(.1, .9, high)).mul(.13).add(through.mul(.3))));
  return m;
}
