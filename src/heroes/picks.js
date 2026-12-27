// Things to collect in the air: star, heart, ring (fly through it) and gem (special charge).
//
//   const picks = createPickups();  const p = picks.make('star');  scene.add(p.object);  p.update(dt, time);
//
// Geometry and materials are made once per kind and shared. Halos and sparkles turn towards each camera in the
// shader, so both halves of the split screen are right.
import * as THREE from '../../vendor/three.js';
import { pbr, G } from '../lib/materials.js';
import { rng, v3, TAU, lerp } from '../lib/util.js';
const { attribute, float, vec3, vec4, uv, mix, smoothstep, saturate, min, max, abs, length, dot, pow, sin, cos, atan, color, positionGeometry, normalView, normalGeometry, positionViewDirection, cameraProjectionMatrix, modelViewMatrix, modelWorldMatrix, mx_noise_float } = THREE.TSL;
const rgb = c => vec3(color(c));
const additive = o => new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, ...o });
const rainbow = h => vec3(0, .33, .67).add(h).mul(6.2832).cos().mul(.5).add(.5);
const vivid = h => pow(rainbow(h), vec3(1.7)).mul(1.1);
// Different for every copy, although they share one material.
const copyPhase = modelWorldMatrix.element(3).xyz.dot(vec3(.37, .73, 0));

// ---------------------------------------------------------------- shapes
// Round the corners of a closed outline.
function chaikin(pts, times) { for (let k = 0; k < times; k++) pts = pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length]; return [[lerp(p[0], q[0], .25), lerp(p[1], q[1], .25)], [lerp(p[0], q[0], .75), lerp(p[1], q[1], .75)]]; }); return pts; }
// Inflate an outline into a chunky two-sided solid. profile: [distance from the middle 0..1, height]. uv.x = that distance.
function puff(outline, profile) {
  const pos = [], uvs = [], idx = [], n = outline.length;
  for (const s of [1, -1]) {
    const base = pos.length / 3; for (const [k, h] of profile) for (const [x, y] of outline) { pos.push(x * k, y * k, h * s); uvs.push(k, .5); }
    const mid = pos.length / 3; pos.push(0, 0, (profile.at(-1)[1] * 1.03) * s); uvs.push(0, .5); const tri = (a, b, c) => s > 0 ? idx.push(a, b, c) : idx.push(a, c, b);
    for (let j = 0; j < profile.length; j++) for (let i = 0; i < n; i++) { const a = base + j * n + i, b = base + j * n + (i + 1) % n; if (j === profile.length - 1) tri(a, b, mid); else { tri(a, b, b + n); tri(a, b + n, a + n); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function starGeometry() {
  const pts = []; for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + Math.PI / 2, r = i % 2 ? .64 : 1.12, w = i % 2 ? .1 : .13; for (const d of [-w, w]) pts.push([Math.cos(a + d) * r, Math.sin(a + d) * r]); }
  return puff(chaikin(pts, 1), [[1, 0], [1, .12], [.97, .23], [.9, .31], [.8, .32], [.75, .27], [.7, .28], [.4, .37], [.15, .42]]);
}
function heartGeometry() {
  const pts = []; for (let i = 0; i < 44; i++) { const t = i / 44 * TAU; pts.push([Math.sin(t) ** 3 * -.92, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16.5 + .12]); }
  return puff(pts, [[1, 0], [.985, .13], [.93, .25], [.83, .35], [.68, .43], [.48, .485], [.25, .51]]);
}
function gemGeometry() {
  const rows = [[0, 1.15], [.3, .72], [.58, .3], [.58, -.12], [.32, -.68], [0, -1.2]], n = 6, pos = [], bary = [];
  const at = (j, i) => { const a = (i + (j % 2) * .5) / n * TAU, [r, y] = rows[j]; return [Math.cos(a) * r, y, Math.sin(a) * r]; }, tri = (a, b, c) => { pos.push(...a, ...b, ...c); bary.push(1, 0, 0, 0, 1, 0, 0, 0, 1); };
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const o = j % 2, a = at(j, i), b = at(j, i + 1), c = at(j + 1, i), d = at(j + 1, i + 1); if (o) { tri(a, b, d); tri(a, d, c); } else { tri(a, d, c); tri(a, b, d); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('bary', new THREE.Float32BufferAttribute(bary, 3)); g.computeVertexNormals(); return g;
}
// Camera-facing quads; seed = (angle, offset, size, phase) of each
function sparkGeometry(count, seed) {
  const r = rng(seed), pos = [], sd = [], idx = []; for (let i = 0; i < count; i++) { const s = [r() * TAU, r.range(-1, 1), r.range(.5, 1), r()], b = i * 4; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, 0); sd.push(...s); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.Float32BufferAttribute(sd, 4)); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(v3(), 5); return g;
}

// ---------------------------------------------------------------- materials
const facing = (center, size) => cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(center, 1)).add(vec4(positionGeometry.xy.mul(size), 0, 0)));
// Soft glow with slowly turning rays behind an object
function haloMaterial(inner, outer, size, power) {
  const m = additive(), p = positionGeometry.xy, r = length(p), a = atan(p.y, p.x), t = G.time.add(copyPhase);
  const rays = sin(a.mul(5).add(t.mul(.8))).mul(sin(a.mul(3).sub(t.mul(.5)))).mul(.5).add(.5), soft = pow(saturate(r.oneMinus()), 2.4), pulse = sin(t.mul(3)).mul(.12).add(.9);
  m.vertexNode = facing(vec3(0), float(size)); m.colorNode = mix(rgb(outer), rgb(inner), soft).mul(soft.mul(rays.mul(.9).add(.55))).mul(power).mul(pulse); return m;
}
// Four-pointed twinkles orbiting along a ring (radius) or a shell
function sparkMaterial(radius, spread, size, speed, tint) {
  const m = additive(), s = attribute('seed', 'vec4'), t = G.time.mul(speed).mul(s.z.mul(.6).add(.6)), a = s.x.add(t), wob = sin(G.time.mul(1.7).add(s.w.mul(6.28))), R = float(radius).add(s.y.mul(spread)).add(wob.mul(spread * .5));
  const twinkle = pow(sin(G.time.mul(4).add(s.w.mul(40))).mul(.5).add(.5), 2).mul(.8).add(.2), p = positionGeometry.xy, d = abs(p);
  m.vertexNode = facing(vec3(cos(a).mul(R), sin(a).mul(R), wob.mul(s.y).mul(spread)), s.z.mul(size).mul(twinkle));
  const cross = saturate(float(.055).div(d.x.mul(d.y).mul(14).add(.05)).mul(saturate(length(p).oneMinus()))); m.colorNode = (tint ? rgb(tint) : rainbow(s.x.div(6.2832).add(G.time.mul(.1))).mul(.7).add(.4)).mul(pow(cross, 1.6)).mul(3); return m;
}
const fresnel = k => pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), k);

function ringParts() {
  const a = atan(positionGeometry.y, positionGeometry.x).div(6.2832), t = G.time;
  // Glow: a flat band, bright at the ring and fading to both sides
  const glowM = additive({ side: THREE.DoubleSide, forceSinglePass: true }), r = length(positionGeometry.xy), off = r.sub(3.4), d = abs(off), wisps = mx_noise_float(vec3(a.mul(TAU).cos().mul(3), a.mul(TAU).sin().mul(3), r.mul(1.5).sub(t.mul(1.4)))).mul(.5).add(.7);
  glowM.colorNode = vivid(a.mul(2).sub(t.mul(.25)).add(off.mul(.12))).mul(pow(saturate(d.div(off.greaterThan(0).select(.95, 1.5)).oneMinus()), 2.6)).mul(wisps).mul(.85);
  // Film: a faint soap-bubble skin across the hole, so it invites you through
  const film = additive({ side: THREE.DoubleSide, forceSinglePass: true }), wave = mx_noise_float(vec3(positionGeometry.xy.mul(.6), t.mul(.5)));
  film.colorNode = rainbow(r.mul(.28).add(wave.mul(.5)).sub(t.mul(.3))).mul(smoothstep(.3, 3.4, r).mul(.1).add(pow(saturate(sin(r.mul(4.2).add(t.mul(6))).mul(.5).add(.5)), 6).mul(.07)));
  // Two braided rainbow strands, solid so their colours stay strong in front of a bright sky. Light runs along them.
  const flow = pow(sin(a.mul(37.7).sub(t.mul(6))).mul(.5).add(.5), 6), strand = pbr('plastic', { color: '#101010', roughness: .2, rim: .2, emissive: vivid(a.mul(2).sub(t.mul(.25))).mul(flow.mul(.9).add(1.15)).add(vec3(flow.mul(.35))) });
  const braid = k => { const g = new THREE.TorusGeometry(3.4, .085, 7, 120), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), b = Math.atan2(y, x) * 8 + k * Math.PI, l = Math.hypot(x, y), s = 1 + Math.cos(b) * .19 / l; p.setXYZ(i, x * s, y * s, p.getZ(i) + Math.sin(b) * .19); } g.computeVertexNormals(); return g; };
  return [[THREE.mergeGeometries([braid(0), braid(1)]), strand], [new THREE.RingGeometry(1.9, 4.35, 96, 1), glowM], [new THREE.CircleGeometry(3.35, 48), film], [sparkGeometry(46, 3), sparkMaterial(3.4, .42, .34, .55)]];
}

export function createPickups() {
  const quad = sparkGeometry(1, 1), cache = {}; let made = 0;
  const kinds = {
    star: () => { const face = smoothstep(.76, .7, uv().x), beat = sin(G.time.mul(4).add(copyPhase)).mul(.5).add(.5); return [
      [starGeometry(), pbr('gold', { color: '#ffb62e', roughness: .22, rim: .9, emissive: rgb('#ff9a10').mul(.35).add(rgb('#ffd24a').mul(face.mul(beat.mul(.35).add(.35)))) })], [quad, haloMaterial('#ffe9a0', '#ff9a1a', 2.1, .75)], [sparkGeometry(7, 8), sparkMaterial(1.05, .3, .3, .9, '#fff0b0')]]; },
    heart: () => { const beat = pow(sin(G.time.mul(5).add(copyPhase)).mul(.5).add(.5), 3); return [
      [heartGeometry(), pbr('plastic', { color: '#e00038', roughness: .14, coat: 1, coatRoughness: .03, rim: .35, sheen: 0, emissive: rgb('#ff0f48').mul(uv().x.oneMinus().mul(.55).add(.2)).mul(beat.mul(.6).add(.8)) })], [quad, haloMaterial('#ffb0cc', '#ff2a6a', 2.1, .7)], [sparkGeometry(6, 5), sparkMaterial(1.05, .3, .28, -.7, '#ffc4da')]]; },
    gem: () => { const bary = attribute('bary', 'vec3'), line = smoothstep(.055, .015, min(bary.x, min(bary.y, bary.z))), edge = fresnel(2), core = pow(saturate(dot(normalView, positionViewDirection)), 3), hue = rainbow(positionGeometry.y.mul(.22).add(normalGeometry.x.mul(.18)).add(G.time.mul(.12))); return [
      [gemGeometry(), pbr('crystal', { color: '#5a1fd8', roughness: .08, rim: .4, emissive: mix(rgb('#7a1cff'), hue, .35).mul(edge.mul(.9).add(.25)).add(rgb('#c060ff').mul(core.mul(.4))).add(rgb('#e0b8ff').mul(line.mul(1.1))) })], [quad, haloMaterial('#e6c8ff', '#7a3cff', 2.3, .75)], [sparkGeometry(9, 12), sparkMaterial(1.05, .25, .3, 1.3)]]; },
    ring: ringParts,
  };
  // How each kind moves; t is its own clock
  const motion = {
    star: (o, t) => { const flip = Math.max(0, Math.sin(t * .9)) ** 12; o.rotation.set(Math.sin(t * 1.3) * .12, Math.sin(t * 1.9) * .55 + flip * Math.PI, Math.sin(t * 1.1) * .12); },
    heart: (o, t) => { const b = Math.max(0, Math.sin(t * 5)) ** 3; o.rotation.set(0, Math.sin(t * 1.6) * .5, Math.sin(t * 1.2) * .08); o.scale.setScalar(.95 + b * .13); },
    gem: (o, t) => { o.rotation.set(Math.sin(t * .8) * .18, t * 1.6, .12); o.position.y = Math.sin(t * 2.2) * .12; },
    ring: (o, t) => { o.rotation.z = t * .35; o.scale.setScalar(1 + Math.sin(t * 2.4) * .015); },
  };
  return {
    make(kind) {
      const parts = cache[kind] ??= kinds[kind](), object = new THREE.Group(), turn = new THREE.Group(), phase = (made++ * 1.37) % 20; object.name = kind; object.add(turn);
      parts.forEach(([g, m], i) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = i === 0; mesh.renderOrder = i; if (m.transparent) mesh.frustumCulled = false; (i === 0 || kind === 'ring' ? turn : object).add(mesh); });
      const move = motion[kind]; let clock = 0;
      return { object, update(dt, time) { clock = time ?? clock + dt; move(turn, clock + phase); } };
    },
  };
}
