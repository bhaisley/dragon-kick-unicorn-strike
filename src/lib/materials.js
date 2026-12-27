// One physically based material library for the whole game, so every object is lit the same way.
//
//   pbr('metal', { color:'#8899aa', roughness:.3 })      see KINDS for the surface kinds
//   pbr('hide',  { vertexColors:true, rim:.6 })          vertexColors: use the sculpted colours
//   glow('#22c8ff', 4)                                   HDR light source; 1 = white paper, 3..12 blooms
//
// Every kind has a tiling detail map: RG = tangent normal, B = roughness variation, A = height/cavity.
// It is projected in the mesh's own space from three sides, so sculpted meshes need no UVs.
import * as THREE from '../../vendor/three.js';
const { Fn, uniform, float, vec2, vec3, vec4, texture, positionGeometry, normalGeometry, positionView, positionWorld, normalWorldGeometry, normalView, normalViewGeometry, dFdx, dFdy, abs, sign, dot, cross, normalize, max, mix, pow, clamp, saturate, cameraPosition, faceDirection, color: tcolor, materialColor, vertexColor, positionViewDirection } = THREE.TSL;

// Shared, animated values. The engine and the world write them; any material may read them.
// Meshes on this layer are drawn by the pre-pass only, to say how something moves that the main picture draws without depth
export const STAMP = 5;
export const G = {
  time: uniform(0),
  sunDir: uniform(new THREE.Vector3(.4, .6, -.6).normalize()),   // towards the sun or moon
  sunColor: uniform(new THREE.Color(1, .95, .85)),
  rimColor: uniform(new THREE.Color(.6, .8, 1)),
  night: uniform(0),        // 0 day .. 1 night
};

// tex, tiles per metre, bump strength, roughness, how much B varies roughness, metalness, cavity darkening, extras
const KINDS = {
  hide:    { tex: 'hide',    scale: 1.4, bump: .5,  rough: .62, vary: .25, metal: 0,   cav: .25, sheen: .3, flow: [0, 0, 1] },
  scales:  { tex: 'scales',  scale: .85, bump: 1.3, rough: .4,  vary: .35, metal: .05, cav: .65, coat: .35, flow: [0, 0, 1] },
  membrane:{ tex: 'leather', scale: .9,  bump: .9,  rough: .5,  vary: .3,  metal: 0,   cav: .4 },
  skin:    { tex: 'skin',    scale: 3,   bump: .15, rough: .5,  vary: .15, metal: 0,  cav: .05, sheen: .25 },
  hair:    { tex: 'hair',    scale: 1.4, bump: 1,   rough: .42, vary: .3,  metal: 0,   cav: .5,  sheen: .3, flow: [0, -.7, .7] },
  fabric:  { tex: 'fabric',  scale: 3,   bump: .8,  rough: .85, vary: .15, metal: 0,   cav: .4,  sheen: .3 },
  leather: { tex: 'leather', scale: 1.6, bump: .8,  rough: .55, vary: .3,  metal: 0,   cav: .45 },
  metal:   { tex: 'metal',   scale: .8,  bump: .25, rough: .28, vary: .35, metal: 1,   cav: .15 },
  panel:   { tex: 'panel',   scale: .45, bump: 1,   rough: .38, vary: .4,  metal: .85, cav: .6 },
  paint:   { tex: 'metal',   scale: .8,  bump: .12, rough: .34, vary: .3,  metal: .25, cav: .1, coat: .8 },
  plastic: { tex: 'skin',    scale: 2,   bump: .12, rough: .35, vary: .1,  metal: 0,  cav: .05, coat: .3 },
  gold:    { tex: 'metal',   scale: 1,   bump: .2,  rough: .2,  vary: .25, metal: 1,   cav: .15 },
  rubber:  { tex: 'leather', scale: 3,   bump: .4,  rough: .8,  vary: .15, metal: 0,  cav: .2 },
  rock:    { tex: 'rock',    scale: .11, bump: 1.8, rough: .88, vary: .3,  metal: 0,   cav: .8 },
  grass:   { tex: 'grass',   scale: .3,  bump: 1.1, rough: .9,  vary: .2,  metal: 0,  cav: .7, sheen: .3 },
  bark:    { tex: 'rock',    scale: .8,  bump: 1.2, rough: .9,  vary: .2,  metal: 0,  cav: .6 },
  crystal: { tex: 'ice',     scale: .6,  bump: .9,  rough: .1,  vary: .15, metal: 0,   cav: .1,  coat: 1 },
  feather: { tex: 'hair',    scale: 1.2, bump: .8,  rough: .6,  vary: .2,  metal: 0,   cav: .4,  sheen: .3, flow: [0, 0, 1] },
};
export const TEXTURE_NAMES = [...new Set(Object.values(KINDS).map(k => k.tex))];

// Detail maps live in assets/tex/<name>.png. A flat pixel stands in until each one has loaded.
const maps = {}; const loading = [];
const TEX = globalThis.__ASSETS ?? null;                                     // the single-file build embeds assets here
export const assetURL = p => TEX?.[p] ?? new URL('../../' + p, import.meta.url).href;
export function detailMap(name) {
  if (maps[name]) return maps[name];
  const t = maps[name] = new THREE.Texture(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  t.image = flat(); t.needsUpdate = true;
  loading.push(new Promise(res => { const im = new Image(); im.onload = () => { t.dispose(); t.image = im; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; res(); }; im.onerror = () => { console.warn('missing texture ' + name); res(); }; im.src = assetURL(`assets/tex/${name}.png`); }));
  return t;
}
// A painted picture with a transparent background, assets/img/<name>.webp
export function picture(name) {
  if (maps[name]) return maps[name]; const t = maps[name] = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.image = document.createElement('canvas'); t.image.width = t.image.height = 4; t.image.getContext('2d'); t.needsUpdate = true;
  loading.push(new Promise(res => { const im = new Image(); im.onload = () => { t.dispose(); t.image = im; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; res(); }; im.onerror = res; im.src = assetURL(`assets/img/${name}.webp`); }));
  return t;
}
let _flat; const flat = () => { if (!_flat) { _flat = document.createElement('canvas'); _flat.width = _flat.height = 4; const c = _flat.getContext('2d'); c.fillStyle = 'rgb(128,128,128)'; c.fillRect(0, 0, 4, 4); } return _flat; };
export const texturesReady = () => Promise.all(loading);
for (const n of TEXTURE_NAMES) detailMap(n);

// Three-sided projection in mesh space. Returns the height gradient and B (roughness).
// `flow` is the way fur, scales or hair point, in mesh space: each side turns the map so its +v runs along it.
const triplanar = (map, scale, p, n, flow) => {
  const w0 = pow(abs(n), vec3(4)).toVar(), w = w0.div(w0.x.add(w0.y).add(w0.z)).toVar(), q = p.mul(scale).toVar();
  const side = (ab, shift, a = 0, b = 1) => {
    const l = Math.hypot(a, b), d = l > .05 ? [a / l, b / l] : [0, -1], U = vec2(d[1], -d[0]), V = vec2(...d);
    const t = texture(map, vec2(dot(ab, U), dot(ab, V)).add(shift)).bias(-.5).toVar(), s = t.xy.mul(2).sub(1);
    return { g: U.mul(s.x).add(V.mul(s.y)), rough: t.z };
  };
  const f = flow ?? [0, 1, 0], X = side(q.zy, 0, f[2], f[1]), Y = side(q.xz, .37, flow ? f[0] : 0, flow ? f[2] : 1), Z = side(q.xy, .71, f[0], f[1]);
  const g = vec3(0, X.g.y, X.g.x).mul(w.x).add(vec3(Y.g.x, 0, Y.g.y).mul(w.y)).add(vec3(Z.g.x, Z.g.y, 0).mul(w.z)).negate();
  return { grad: g, rough: X.rough.mul(w.x).add(Y.rough.mul(w.y)).add(Z.rough.mul(w.z)) };
};
// Tilt the shaded normal by a height gradient given in mesh space (works on skinned and instanced meshes).
const perturb = Fn(([g, p, amount]) => {
  const N = normalViewGeometry.toVar(), sx = dFdx(positionView), sy = dFdy(positionView), hx = dot(g, dFdx(p)), hy = dot(g, dFdy(p));
  const R1 = cross(sy, N), R2 = cross(N, sx), det = dot(sx, R1).mul(faceDirection);
  const surf = sign(det).mul(R1.mul(hx).add(R2.mul(hy)));
  return normalize(abs(det).mul(N).sub(surf.mul(amount)));
});

export function pbr(kind, o = {}) {
  const k = { ...KINDS[kind] }; if (!KINDS[kind]) throw new Error('pbr: unknown kind ' + kind);
  const physical = (o.coat ?? k.coat ?? 0) > 0 || (o.sheen ?? k.sheen ?? 0) > 0 || o.iridescence || o.transmission;
  const m = physical ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  m.color.set(o.color ?? '#ffffff'); m.vertexColors = !!o.vertexColors; m.side = o.side ?? THREE.FrontSide;
  m.metalness = o.metalness ?? k.metal; if (o.transparent) { m.transparent = true; m.opacity = o.opacity ?? 1; }
  const scale = float((o.scale ?? 1) * k.scale), bump = uniform((o.bump ?? 1) * k.bump);
  const p = o.world ? positionWorld : positionGeometry, n = o.world ? normalWorldGeometry : normalGeometry;
  const t = triplanar(detailMap(o.tex ?? k.tex), scale, p, n, o.flow ?? k.flow), rough = t.rough.toVar();
  m.normalNode = perturb(t.grad, p, bump); if (m.side === THREE.DoubleSide) m.normalNode = m.normalNode.mul(faceDirection);   // both sides are lit with their own normal
  m.roughnessNode = clamp(float(o.roughness ?? k.rough).add(rough.sub(.5).mul(2 * (o.vary ?? k.vary))), .045, 1);
  const cav = o.cavity ?? k.cav, base = o.colorNode ?? materialColor;
  // Rougher spots are the dusty recesses of the height field: darken them a little for depth.
  const shade = mix(float(1), saturate(rough.oneMinus().mul(1.6).add(.2)), cav);
  m.colorNode = vec4(vec3(base.rgb ?? base).mul(shade), 1);
  if (physical) {
    m.clearcoat = o.coat ?? k.coat ?? 0; m.clearcoatRoughness = o.coatRoughness ?? .12;
    m.sheen = o.sheen ?? k.sheen ?? 0; m.sheenRoughness = .5; m.sheenColor.set(o.sheenColor ?? '#ffffff').multiplyScalar(.35);
    if (o.iridescence) { m.iridescence = o.iridescence; m.iridescenceIOR = 1.5; m.iridescenceThicknessMinimum = 120; m.iridescenceThicknessMaximum = 420; }
  }
  // A soft light edge keeps characters readable against busy backgrounds. `flash` is the white hit flash (0..1).
  const fres = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 3), flash = uniform(0);
  let em = G.rimColor.mul(fres).mul(o.rim ?? .15).add(vec3(1, .95, .9).mul(flash.mul(2.5)));
  if (o.emissive) em = em.add(o.emissive.isNode ? o.emissive : vec3(tcolor(o.emissive)).mul(o.emissiveIntensity ?? 1));
  if (o.emissiveMask) em = em.add(o.emissiveMask);
  m.emissiveNode = em; m.userData.flash = flash; m.userData.kind = kind;
  if (o.envMapIntensity != null) m.envMapIntensity = o.envMapIntensity;
  return m;
}
// Bright unlit surface (lamps, eyes, thrusters). pulse: beats per second.
export function glow(c, power = 3, { pulse = 0, additive = false, opacity = 1, side } = {}) {
  const m = new THREE.MeshBasicNodeMaterial(); const u = uniform(new THREE.Color(c)), k = uniform(power);
  let v = vec3(u).mul(k); if (pulse) v = v.mul(G.time.mul(pulse * 6.283).sin().mul(.35).add(.75));
  m.colorNode = vec4(v, opacity); m.userData.color = u; m.userData.power = k;
  if (additive) { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; m.fog = false; }
  if (side) m.side = side; return m;
}
// Set the white hit flash on every material under an object.
export function setFlash(obj, v) { obj.traverse(o => { const f = o.material?.userData?.flash; if (f) f.value = v; }); }
