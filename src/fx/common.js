// Building blocks shared by all effects: blending, billboards that work from any camera, colour ramps
// and the birth-data pool that lets the graphics card animate thousands of particles by itself.
import * as THREE from '../../vendor/three.js';
import { rng } from '../lib/util.js';
const { float, vec2, vec3, vec4, attribute, uniform, positionGeometry, varyingProperty, modelViewMatrix, modelWorldMatrixInverse, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraWorldMatrix, cameraPosition, dot, screenCoordinate, interleavedGradientNoise, mix, smoothstep, saturate, clamp, fract, abs, sin, cos, exp, max, min, sqrt, length, normalize, select } = THREE.TSL;

export const RAINBOW = ['#ff2547', '#ff7a12', '#ffd21a', '#2fdc4a', '#12b8ff', '#4157ff', '#c23cff'];
export const rand = rng(77);                       // effects only; never used for gameplay
export const STREAM = 26;                          // m/s at which the world rushes past the rig
export const UP = new THREE.Vector3(0, 1, 0), BACK = new THREE.Vector3(0, 0, 1);

// The film tone curve of the engine turns strong colours pale. These two undo it, so a pink that is picked here is the
// pink on the screen; brightness factors above 1 can then still push it towards white and into the bloom.
const A = [.59719, .35458, .04823, .076, .90834, .01566, .0284, .13383, .83777],
  B = [1.60475, -.53108, -.07367, -.10208, 1.10813, -.00605, -.00327, -.07276, 1.07602];
const mat3 = m => new THREE.Matrix3().set(...m), iA = mat3(A).invert(), iB = mat3(B).invert(), _v = new THREE.Vector3();
const uncurve = y => {
  const a = 1 - .983729 * y, b = .0245786 - .432951 * y, c = -.000090537 - .238081 * y; return (-b + Math.sqrt(Math.max(b * b - 4 * a * c, 0))) / (2 * a);
};
export function sceneColor(css, out = new THREE.Color()) {
  out.set(css); _v.set(Math.min(out.r, .85), Math.min(out.g, .85), Math.min(out.b, .85)).applyMatrix3(iB);
  _v.set(uncurve(_v.x), uncurve(_v.y), uncurve(_v.z)).applyMatrix3(iA).multiplyScalar(.6);
  return out.setRGB(Math.max(_v.x, 0), Math.max(_v.y, 0), Math.max(_v.z, 0), THREE.LinearSRGBColorSpace);
}
export const sceneColorNode = c => {
  const y = uniform(iB).mul(min(c, .8)).toVar(), a = float(1).sub(y.mul(.983729)), b = float(.0245786).sub(y.mul(.432951)), k = y.mul(.238081).add(.000090537);
  return max(uniform(iA).mul(b.negate().add(sqrt(max(b.mul(b).add(a.mul(k).mul(4)), 0))).div(a.mul(2))).mul(.6), 0);
};
// CSS string, number or Color -> Color, cached so spawning never allocates. toColor is for things that glow on
// screen, plainColor for lights and for surfaces that are lit.
const colors = new Map(), plain = new Map();
export function toColor(c) { let v = colors.get(c); if (c?.isColor) return c; if (!v) colors.set(c, v = sceneColor(c)); return v; }
export function plainColor(c) { let v = plain.get(c); if (c?.isColor) return c; if (!v) plain.set(c, v = new THREE.Color(c)); return v; }

// Every effect writes premultiplied colour: rgb is added, alpha says how much of the background it hides.
// One material can so mix solid shapes, smoke and pure light, and light stays readable over a bright sky.
export function fxMaterial({ vertex, fragment, side = THREE.DoubleSide, depthTest = true, depthWrite = false }) {
  const m = new THREE.NodeMaterial();
  Object.assign(m, { transparent: true, depthWrite, depthTest, side, forceSinglePass: true, fog: false, lights: false, toneMapped: false });
  Object.assign(m, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  m.vertexNode = vertex; m.fragmentNode = fragment; return m;
}
export const HIDDEN = vec4(2, 2, 2, 1);            // outside the clip volume: the quad vanishes

// ---- shader helpers -------------------------------------------------------------------------------------------
export const vary = (type, name) => varyingProperty(type, 'fx_' + name);
export const rot2 = (p, a) => { const c = cos(a), s = sin(a); return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))); };
export const toView = p => modelViewMatrix.mul(vec4(p, 1)).xyz;
export const toViewDir = d => modelViewMatrix.mul(vec4(d, 0)).xyz;
export const project = v => cameraProjectionMatrix.mul(vec4(v, 1));
export const cameraLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
// Camera-facing sprite. corner in -1..1, size = half width in metres.
export const sprite = (center, corner, size) => { const v = toView(center).toVar(); v.xy.addAssign(corner.mul(size)); return project(v); };
// Camera-facing strip from A (corner.y = -1) to B (corner.y = 1), with round room for a cap at both ends.
// When the strip points straight at the camera it turns into a plain round sprite.
export const strip = (A, B, corner, wa, wb = wa) => {
  const a = toView(A).toVar(), b = toView(B).toVar(), end = corner.y.greaterThan(0), za = max(a.z.negate(), .1), zb = max(b.z.negate(), .1),
    ra = float(wa).div(za).toVar(), rb = float(wb).div(zb).toVar();
  const pa = a.xy.div(za).toVar(), d = b.xy.div(zb).sub(pa).add(vec2(0, 1e-5)).toVar(), L = length(d).toVar(), dir = d.div(L).toVar(), big = max(ra, rb).toVar();
  // Seen almost end-on, the disc of the near end can cover the far end: then the quad must hold the whole disc.
  const along = select(end, max(L.add(rb), ra), min(ra.negate(), L.sub(rb))), across = max(select(end, rb, ra), big.mul(smoothstep(1.5, 4, L.div(big)).oneMinus()));
  const p = pa.add(dir.mul(along)).add(vec2(dir.y.negate(), dir.x).mul(corner.x).mul(across)), z = select(end, zb, za); return project(vec3(p.mul(z), z.negate()));
};
// Direction (local space) of the view ray through a pixel, from the clip position (.xyw) handed over by the vertex shader.
export const pixelRay = clip => {
  const far = cameraProjectionMatrixInverse.mul(vec4(clip.xy.div(clip.z), .9, 1));
  return normalize(modelWorldMatrixInverse.mul(vec4(cameraWorldMatrix.mul(vec4(far.xyz.div(far.w), 0)).xyz, 0)).xyz);
};
// Closest distance between a view ray (ro, rd) and the segment A-B: x = metres apart, y = position along the segment 0..1.
// Gives thick lines with round ends that look right from every angle.
export const rayToSegment = (ro, rd, A, B) => {
  const u = B.sub(A).toVar(), w = A.sub(ro).toVar(), b = dot(u, rd), c = dot(u, u), d = dot(u, w), e = dot(rd, w),
    s = clamp(b.mul(e).sub(d).div(max(c.sub(b.mul(b)), 1e-4)), 0, 1).toVar();
  const q = w.add(u.mul(s)).toVar(); return vec2(length(q.sub(rd.mul(max(dot(q, rd), 0)))), s);
};
// A glowing line from A to B with half width w. `place` builds the clip position in the vertex shader. In the fragment
// shader `read` returns the closest distance and position along the line, and `dist(s)` the distance to one point on it.
// A line that points at the camera needs both: there the closest position jumps from one end to the other.
export function lineVolume(name) {
  const P = vary('vec3', name + 'P'), C = vary('vec3', name + 'C'), A = vary('vec3', name + 'A'), B = vary('vec3', name + 'B');
  return {
    place(a, b, w, w2 = w) {
      const v = strip(a, b, quad, w, w2).toVar(); P.assign(v.xyw); C.assign(cameraLocal); A.assign(a); B.assign(b); return v;
    }, read: () => rayToSegment(C, pixelRay(P), A, B), dist: s => { const w = mix(A, B, s).sub(C).toVar(), rd = pixelRay(P);
    return length(w.sub(rd.mul(max(dot(w, rd), 0)))); }
  };
}
export const nearFade = (viewZ, a = 1.5, b = 5) => smoothstep(a, b, viewZ.negate());

// Fully saturated hue circle in linear light.
export const hue = h => { const k = abs(fract(vec3(h).add(vec3(0, 2 / 3, 1 / 3))).mul(6).sub(3)).sub(1); const c = saturate(k); return c.mul(c).mul(.92).add(.03); };
// Seven clean bands, x in 0..1 (red .. violet), softly blended at the seams.
const BANDS = RAINBOW.map(c => sceneColor(c));
export const bands = x => {
  const f = clamp(x, 0, .999).mul(7).toVar(); let c = vec3(BANDS[0].r, BANDS[0].g, BANDS[0].b);
  for (let i = 1; i < 7; i++) c = mix(c, vec3(BANDS[i].r, BANDS[i].g, BANDS[i].b), smoothstep(i - .18, i + .18, f));
  return c;
};
// Heat 0..1 -> stylised fire: soot, deep red, orange, gold, white-hot. HDR.
export const fireRamp = h => {
  // The film tone curve turns strong colours pale, so orange stays near 1 and only the hottest parts go far above.
  const x = saturate(h).toVar(); let c = mix(vec3(.012, .006, .008), vec3(.17, .009, .004), smoothstep(.02, .24, x));
  c = mix(c, vec3(.72, .046, .004), smoothstep(.2, .44, x)); c = mix(c, vec3(1.5, .19, .008), smoothstep(.4, .62, x));
  c = mix(c, vec3(3, .85, .035), smoothstep(.58, .8, x));
  return mix(c, vec3(7, 3.8, .7), smoothstep(.78, 1, x));
};
export const ign = frame => interleavedGradientNoise(screenCoordinate.xy.add(frame.mul(5.588238)));

// ---- geometry -------------------------------------------------------------------------------------------------
const quadPos = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
export const quad = positionGeometry.xy;           // corner of the quad, -1..1
export function quadGeometry(G = THREE.BufferGeometry) {
  const g = new G(); g.setAttribute('position', new THREE.BufferAttribute(quadPos, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
}
export function fxMesh(geometry, material, order = 0) {
  const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.renderOrder = order; m.castShadow = m.receiveShadow = false; return m;
}

// ---- instance pools -------------------------------------------------------------------------------------------
// A buffer of `vec4s` vec4 per instance, read in shaders as i0, i1, ...
export function instanceBuffer(geometry, capacity, vec4s) {
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * vec4s * 4), vec4s * 4, 1); buf.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < vec4s; i++) geometry.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(buf, 4, i * 4));
  return buf;
}
export const inst = i => attribute('i' + i, 'vec4');

// A ring of particles. The CPU writes birth data once; shaders work out everything after that from the clock.
// Convention: i0.w = birth time, i1.w = life in seconds.
export class BirthPool {
  constructor(geometry, capacity, vec4s = 5) {
    this.geometry = geometry; this.capacity = capacity; this.stride = vec4s * 4; this.buf = instanceBuffer(geometry, capacity, vec4s); this.a = this.buf.array;
    this.head = 0; this.used = 0; this.end = 0; this.dirtyFrom = 0; this.dirty = 0; this.meshes = []; geometry.instanceCount = 0;
  }
  mesh(material, order) { const m = fxMesh(this.geometry, material, order); this.meshes.push(m); return m; }
  // Reserve one slot; returns its offset in `a`. The caller fills all numbers.
  spawn(until) {
    const i = this.head; this.head = (i + 1) % this.capacity; if (!this.dirty) this.dirtyFrom = i; this.dirty++;
    this.used = Math.max(this.used, i + 1); if (until > this.end) this.end = until; return i * this.stride;
  }
  flush(now, warm) {
    if (this.dirty) {
      const n = Math.min(this.dirty, this.capacity), first = Math.min(n, this.capacity - this.dirtyFrom);
      this.buf.addUpdateRange(this.dirtyFrom * this.stride, first * this.stride); if (n > first) this.buf.addUpdateRange(0, (n - first) * this.stride);
      this.buf.needsUpdate = true; this.dirty = 0;
    }
    const live = now < this.end; if (!live) this.head = this.used = 0;
    this.geometry.instanceCount = live ? this.used : warm ? 1 : 0;
    for (const m of this.meshes) m.visible = live || warm;
  }
}

// Closed-form flight with drag, gravity and the world streaming past.
// p0, v0; age; k = drag; g = vertical acceleration; stream = 0 stays with the rig .. 1 stays in the world
export const flight = (p0, v0, age, k, g, stream) => {
  const e = exp(k.mul(age).negate()).oneMinus().div(max(k, .001)).toVar();         // distance factor of the start speed
  const late = age.sub(e);                                                          // distance factor of the wind
  return p0.add(v0.mul(e)).add(vec3(0, g.mul(late).div(max(k, .35)), stream.mul(STREAM).mul(late)));
};
export { G } from '../lib/materials.js';
