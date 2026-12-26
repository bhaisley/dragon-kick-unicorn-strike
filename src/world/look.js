// Time of day: one table of colours, blended, written to shader uniforms that the sky, the fog,
// the water and the clouds all share. That is what keeps the horizon and the haze the same colour.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, lerp, smooth, TAU } from '../lib/util.js';
const { uniform, vec3, vec4, float, dot, max, exp, pow, mix, saturate, smoothstep, abs, length, normalize, cameraPosition, positionWorld, fog, Fn } = THREE.TSL;

// t: time, zen/mid/hor: sky from top to horizon, glow: horizon under the sun, sun: light colour, I: light strength,
// env: image-based light, az/el: direction of the light in degrees (0 = straight ahead, + = right), haze: fog, warm: bounce light from the rock
const KEYS = [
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
];
for (const k of KEYS) for (const n of ['zen', 'mid', 'hor', 'glow', 'bounce']) k[n] = new THREE.Color(k[n][0]).multiplyScalar(k[n][1]);
for (const k of KEYS) { k.sun = new THREE.Color(k.sun); k.tint = new THREE.Color(k.tint); }
const LAST = { ...KEYS[0], t: 1 };

export const U = {
  zen: uniform(new THREE.Color()), mid: uniform(new THREE.Color()), hor: uniform(new THREE.Color()), glow: uniform(new THREE.Color()), bounce: uniform(new THREE.Color()),
  light: uniform(new THREE.Color()),          // sun or moon colour times strength
  haze: uniform(1), sunHeight: uniform(.5), baseY: uniform(0), photo: uniform(new THREE.Vector4(0, 1, 0, 0)), puffs: uniform(1),
};
export const now = { sunDir: new THREE.Vector3(0, 1, 0), sun: new THREE.Color(), I: 1, env: 1, night: 0, sat: 1, tint: new THREE.Color() };

export function setLook(v) {
  v = ((v % 1) + 1) % 1; let i = KEYS.length - 1; while (KEYS[i].t > v) i--;
  const a = KEYS[i], b = KEYS[i + 1] ?? LAST, k = clamp((v - a.t) / (b.t - a.t)), t = k * k * (3 - 2 * k);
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
