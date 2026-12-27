// Time of day: one table of colours, blended, written to shader uniforms that the sky, the fog,
// the water and the clouds all share. That is what keeps the horizon and the haze the same colour.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, lerp, smooth, TAU } from '../lib/util.js';
const { uniform, vec3, vec4, float, dot, max, exp, pow, mix, saturate, smoothstep, abs, length, normalize, cameraPosition, positionWorld, normalWorldGeometry, fog, Fn } = THREE.TSL;

// One table for each land.
// t: time, zen/mid/hor: sky from top to horizon, glow: horizon under the sun, sun: light colour, I: light strength,
// env: image-based light, az/el: direction of the light in degrees (0 = straight ahead, + = right), haze: fog, warm: bounce light from the rock
const LOOKS = {
  earth: [
  {
    t: 0,    zen: ['#4966c4', .62], mid: ['#b9a2dc', .8],  hor: ['#ffd0b4', 1.0],  glow: ['#ff9a6a', 1.1], sun: '#ffb98a', I: 3.6, env: .7, az: 38,  el: 13, haze: 1.25, night: 0,  photo: [1, 0, 0, 0], sat: 1.12, tint: '#fff6f2', bounce: ['#c8785a', .5]
  },
  {
    t: .12,  zen: ['#2f6fdc', .72], mid: ['#7fb6f2', .95], hor: ['#ffe9d2', 1.05], glow: ['#ffd9a8', .6], sun: '#ffe2bd', I: 4.2, env: .62, az: 78,  el: 32, haze: 1,    night: 0,  photo: [.4, .6, 0, 0], sat: 1.14, tint: '#ffffff', bounce: ['#d08a5a', .55]
  },
  {
    t: .25,  zen: ['#1a5fd8', .72], mid: ['#4f9ff2', .95], hor: ['#d6ecf8', 1.02], glow: ['#fff0d0', .35], sun: '#fff0d6', I: 4.8, env: .58, az: 118, el: 48, haze: .85, night: 0,  photo: [0, 1, 0, 0], sat: 1.16, tint: '#ffffff', bounce: ['#d8925c', .6]
  },
  {
    t: .38,  zen: ['#2560c8', .66], mid: ['#5f9fee', .9],  hor: ['#ffdfae', 1],    glow: ['#ffc070', .7], sun: '#ffd896', I: 4.6, env: .58, az: 66,  el: 33, haze: .85,    night: 0,  photo: [0, .6, .4, 0], sat: 1.16, tint: '#fffaf2', bounce: ['#d8864c', .6]
  },
  {
    t: .5,   zen: ['#34489c', .5],  mid: ['#d2809a', .72], hor: ['#ffb468', 1.08], glow: ['#ff7a30', 1.7], sun: '#ff9d52', I: 4.6, env: .66,  az: -27, el: 12, haze: 1.3, night: 0,  photo: [0, 0, 1, 0], sat: 1.16, tint: '#fff4ea', bounce: ['#d0643c', .55]
  },
  {
    t: .59,  zen: ['#1c2a72', .36], mid: ['#7a4f9c', .5],  hor: ['#ee7a72', .7],   glow: ['#ff5a3c', .9], sun: '#ff7a5a', I: .3,  env: .75, az: -36, el: 2,  haze: 1.2, night: .5, photo: [0, 0, .6, .4], sat: 1.14, tint: '#fbf2ff', bounce: ['#804a70', .4]
  },
  {
    t: .61,  zen: ['#182468', .33], mid: ['#5c4596', .46], hor: ['#c46a86', .58],  glow: ['#a878d8', .3], sun: '#b8c4ff', I: .3,  env: .75, az: 44,  el: 20, haze: 1.2, night: .6, photo: [0, 0, .45, .55], sat: 1.14, tint: '#f6f2ff', bounce: ['#604a80', .4]
  },
  {
    t: .75,  zen: ['#0a1448', .3],  mid: ['#1b3c94', .36], hor: ['#4a84c8', .44],  glow: ['#8ab8ff', .3], sun: '#a6c4ff', I: 2.4, env: 1.25, az: 30,  el: 30, haze: 1,   night: 1,  photo: [0, 0, 0, 1], sat: 1.18, tint: '#f2f6ff', bounce: ['#4a6cb4', 1.3]
  },
  {
    t: .91,  zen: ['#1a2a74', .36], mid: ['#5a62b4', .5],  hor: ['#d8a0b8', .7],   glow: ['#ff9a90', .5], sun: '#c0ccff', I: .3,  env: .85, az: 20,  el: 14, haze: 1.2, night: .5, photo: [.5, 0, 0, .5], sat: 1.14, tint: '#fbf6ff', bounce: ['#705a80', .4]
  },
  {
    t: .93,  zen: ['#22347e', .4],  mid: ['#7a70bc', .56], hor: ['#f0b0a8', .8],   glow: ['#ff9478', .8], sun: '#ffa888', I: .3,  env: .85, az: 36,  el: 3,  haze: 1.2, night: .35, photo: [.7, 0, 0, .3], sat: 1.12, tint: '#fff6fa', bounce: ['#906070', .45]
  },
],
  // Snow country: a pink sunrise, a crisp pale noon, a violet dusk, then northern lights. Runs from 0 to 1 and does not wrap around.
  ice: [
    { t: 0,   zen: ['#4a78d4', .62], mid: ['#c2a4dc', .82], hor: ['#ffc6c2', 1.0], glow: ['#ff9484', 1.1], sun: '#ffc0a4', I: 3.3, env: .74, az: 40,  el: 13, haze: 1.2, night: 0, photo: [1, 0, 0, 0], sat: 1.12, tint: '#fbf8ff', bounce: ['#9ab0e4', .5] },
    { t: .3,  zen: ['#2468d4', .72], mid: ['#78b8f4', .95], hor: ['#def0fc', 1.0], glow: ['#fff0dc', .4],  sun: '#fff4e6', I: 3.7, env: .6,  az: 82,  el: 33, haze: .95, night: 0, photo: [.3, .7, 0, 0], sat: 1.14, tint: '#fafdff', bounce: ['#8ab4e8', .55] },
    { t: .52, zen: ['#30409e', .52], mid: ['#a884cc', .72], hor: ['#ffb2b4', .98], glow: ['#ff8a7c', 1.4], sun: '#ffa890', I: 3.8, env: .68, az: -24, el: 12, haze: 1.2, night: 0, photo: [0, 0, 1, 0], sat: 1.14, tint: '#fff8fa', bounce: ['#9a88d4', .5] },
    { t: .62, zen: ['#1a2c78', .36], mid: ['#5c58ac', .5],  hor: ['#c884b4', .68], glow: ['#ff6a7c', .7],  sun: '#ff8a80', I: .3,  env: .8,  az: -34, el: 2,  haze: 1.1, night: .5, photo: [0, 0, .5, .5], sat: 1.14, tint: '#f8f4ff', bounce: ['#6a5a9c', .4] },
    { t: .65, zen: ['#142668', .34], mid: ['#3f58a4', .46], hor: ['#8a86b8', .58], glow: ['#8ac8d8', .3],  sun: '#b4d0ff', I: .3,  env: .85, az: 42,  el: 20, haze: 1.1, night: .62, photo: [0, 0, .3, .7], sat: 1.15, tint: '#f4f6ff', bounce: ['#5a6cac', .5] },
    { t: .8,  zen: ['#07164a', .3],  mid: ['#124a94', .37], hor: ['#48a8c4', .46], glow: ['#8affdc', .3],  sun: '#b0d6ff', I: 2.5, env: 1.2, az: 32,  el: 30, haze: .95, night: 1, photo: [0, 0, 0, 1], sat: 1.18, tint: '#f2f8ff', bounce: ['#4a84c4', 1.2] },
    { t: 1,   zen: ['#061244', .3],  mid: ['#0f5488', .38], hor: ['#46b8b8', .48], glow: ['#8affdc', .4],  sun: '#b8e0ff', I: 2.6, env: 1.2, az: 26,  el: 28, haze: .95, night: 1, photo: [0, 0, 0, 1], sat: 1.2,  tint: '#f2faff', bounce: ['#4a90c4', 1.2] },
  ],
  // The Octopus King's planet: always night. The glow on the horizon turns from violet to teal to an angry red.
  space: [
    { t: 0,   zen: ['#070522', .3], mid: ['#2c1270', .38], hor: ['#8a38b4', .5],  glow: ['#ff6ad0', .4], sun: '#d0baff', I: 2.6, env: 1.15, az: 34,  el: 27, haze: .9, night: 1, photo: [0, 0, 0, 1], sat: 1.2,  tint: '#fbf4ff', bounce: ['#8a58cc', 1.2] },
    { t: .4,  zen: ['#040a26', .3], mid: ['#123070', .38], hor: ['#2c98b0', .48], glow: ['#7affd8', .4], sun: '#b8dcff', I: 2.6, env: 1.15, az: 24,  el: 30, haze: .9, night: 1, photo: [0, 0, 0, 1], sat: 1.2,  tint: '#f4faff', bounce: ['#5a78d0', 1.2] },
    { t: .7,  zen: ['#0a0628', .3], mid: ['#3c1468', .38], hor: ['#b03c94', .5],  glow: ['#ff7ab0', .5], sun: '#e4c0ff', I: 2.6, env: 1.15, az: 10,  el: 27, haze: .9, night: 1, photo: [0, 0, 0, 1], sat: 1.2,  tint: '#fff4fb', bounce: ['#9a58c4', 1.2] },
    { t: 1,   zen: ['#0c0418', .3], mid: ['#54123c', .4],  hor: ['#d84c50', .52], glow: ['#ffa040', .6], sun: '#ffc8b4', I: 2.7, env: 1.15, az: -16, el: 26, haze: 1,  night: 1, photo: [0, 0, 0, 1], sat: 1.2,  tint: '#fff6f0', bounce: ['#b05a78', 1.2] },
  ],
};
for (const k of Object.values(LOOKS).flat()) {
  for (const n of ['zen', 'mid', 'hor', 'glow', 'bounce']) k[n] = new THREE.Color(k[n][0]).multiplyScalar(k[n][1]);
  k.sun = new THREE.Color(k.sun); k.tint = new THREE.Color(k.tint);
}
LOOKS.earth.push({ ...LOOKS.earth[0], t: 1 });

// What the ground, the plants and the water are made of in each land. All materials read these, so changing the land needs no new shaders.
// row: rock layers (see strata in terrain.js)   rock: tint of props made of rock, a: how much   snow: on everything that faces up
// lawn: open ground, dark and light   leaf: colours of leaves, dark and light, mix: how much   water: deep, shallow, glow of its own
// fall: falling water, dark and light, flow: how fast   aurora, clouds, stars: how much of each   air: 1 snowflakes   planet: 1 the ringed planet
const LANDS = {
  earth: { row: 0, rock: '#ffffff', rockMix: 0, snow: 0, lawnA: [.075, .2, .02], lawnB: [.26, .42, .045], sand: [.62, .42, .24], wet: [.06, .13, .06], leafA: '#ffffff', leafB: '#ffffff', leafMix: 0,
    deep: [.003, .085, .115], shallow: [.07, .37, .31], glow: [0, 0, 0], fallA: [.12, .42, .5], fallB: [1, 1, 1], flow: 1, aurora: [1, 1], clouds: 1, stars: .975, air: 0, planet: 0 },
  ice: { row: 1, rock: '#a8c8f0', rockMix: .92, snow: 1, lawnA: [.5, .62, .8], lawnB: [.8, .88, .97], sand: [.6, .72, .86], wet: [.1, .3, .42], leafA: '#3f8a8c', leafB: '#a8d8e8', leafMix: .55,
    deep: [.02, .24, .32], shallow: [.2, .62, .66], glow: [0, 0, 0], fallA: [.25, .62, .8], fallB: [.92, 1, 1.05], flow: .16, aurora: [2.1, 1], clouds: .8, stars: .97, air: 1, planet: 0 },
  space: { row: 2, rock: '#8a5ad8', rockMix: .95, snow: 0, lawnA: [.03, .1, .2], lawnB: [.1, .34, .42], sand: [.3, .17, .5], wet: [.02, .2, .1], leafA: '#5a2ad0', leafB: '#ff6ad8', leafMix: .9,
    deep: [.0, .16, .05], shallow: [.08, .7, .2], glow: [.05, 1.1, .22], fallA: [.05, .7, .25], fallB: [.7, 1.3, .6], flow: .6, aurora: [.75, 0], clouds: .4, stars: .945, air: .35, planet: 1 },
};
export const W = {};
for (const [k, v] of Object.entries(LANDS.earth)) W[k] = uniform(typeof v === 'string' ? new THREE.Color(v) : Array.isArray(v) ? v.length === 3 ? new THREE.Vector3(...v) : new THREE.Vector2(...v) : v);
export let land = 'earth';
export function setLand(name) {
  land = LANDS[name] ? name : 'earth';
  for (const [k, v] of Object.entries(LANDS[land])) typeof v === 'string' ? W[k].value.set(v) : Array.isArray(v) ? W[k].value.set(...v) : W[k].value = v;
}
const grey = c => dot(c, vec3(.3, .55, .15));
// Rock colours of props (they are made in canyon red) turned into those of the land, with snow on top.
export const landRock = c => snowy(mix(c, vec3(W.rock).mul(grey(c).mul(1.9).add(.12)), W.rockMix));
export const snowy = (c, up = normalWorldGeometry.y) => mix(c, vec3(.8, .87, .96), smoothstep(.3, .62, up).mul(W.snow));
export const landLeaf = (c, shade) => mix(c, mix(vec3(W.leafA), vec3(W.leafB), saturate(shade)).mul(grey(c).mul(1.7).add(.1)), W.leafMix);

export const U = {
  zen: uniform(new THREE.Color()), mid: uniform(new THREE.Color()), hor: uniform(new THREE.Color()), glow: uniform(new THREE.Color()), bounce: uniform(new THREE.Color()),
  light: uniform(new THREE.Color()),          // sun or moon colour times strength
  haze: uniform(1), sunHeight: uniform(.5), baseY: uniform(0), photo: uniform(new THREE.Vector4(0, 1, 0, 0)), puffs: uniform(1),
};
export const now = { sunDir: new THREE.Vector3(0, 1, 0), sun: new THREE.Color(), I: 1, env: 1, night: 0, sat: 1, tint: new THREE.Color() };

export function setLook(v) {
  const keys = LOOKS[land]; v = land === 'earth' ? ((v % 1) + 1) % 1 : clamp(v); let i = keys.length - 2; while (keys[i].t > v) i--;
  const a = keys[i], b = keys[i + 1], k = clamp((v - a.t) / (b.t - a.t)), t = k * k * (3 - 2 * k);
  for (const n of ['zen', 'mid', 'hor', 'glow', 'bounce']) U[n].value.lerpColors(a[n], b[n], t);
  now.sun.lerpColors(a.sun, b.sun, t); now.tint.lerpColors(a.tint, b.tint, t); for (const n of ['I', 'env', 'night', 'sat']) now[n] = lerp(a[n], b[n], t);
  const az = lerp(a.az, b.az, t) / 360 * TAU, el = lerp(a.el, b.el, t) / 360 * TAU; now.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  U.haze.value = lerp(a.haze, b.haze, t); U.sunHeight.value = now.sunDir.y; U.light.value.copy(now.sun).multiplyScalar(now.I);
  U.photo.value.set(...a.photo.map((x, j) => lerp(x, b.photo[j], t)));
  now.lamp = smooth(.3, .7, now.night); return now;
}

// Clear sky without clouds, for any direction. Also used as the colour of distant haze.
export const skyColor = dir => {
  const h = max(dir.y, 0), c = dot(dir, G.sunDir), up = mix(U.hor, U.mid, saturate(float(1).sub(exp(h.mul(-7))))), top = mix(up, U.zen, smoothstep(.08, .85, h));
  const near = saturate(c.mul(.5).add(.5)), low = exp(h.mul(-4.5));
  return top.add(U.glow.mul(pow(near, 6).mul(low).mul(.75))).add(U.light.mul(pow(near, 48).mul(.09)));
};

// Fog: thin air everywhere plus a layer that thickens towards the river, glowing around the sun.
const DENSITY = .0004, LAYER = .0012, FALL = .04;
export const haze = Fn(([world]) => {
  const v = world.sub(cameraPosition), dist = length(v), dir = v.div(max(dist, .01)), h0 = cameraPosition.y.sub(U.baseY).add(13), dy = v.y.mul(FALL);
  const flat = abs(dy).lessThan(.001), mean = flat.select(float(1), float(1).sub(exp(dy.negate())).div(flat.select(float(1), dy)));
  const optical = dist.mul(DENSITY).add(exp(h0.mul(-FALL)).mul(mean).mul(dist).mul(LAYER)).add(pow(dist.mul(.0012), 4)).mul(U.haze);
  const c = skyColor(normalize(vec3(dir.x, max(dir.y, 0).mul(.8).add(.015), dir.z)));
  return vec4(c, float(1).sub(exp(optical.negate())));
});
export const applyFog = scene => { const h = haze(positionWorld).toVar(); scene.fogNode = fog(h.rgb, h.a); };
