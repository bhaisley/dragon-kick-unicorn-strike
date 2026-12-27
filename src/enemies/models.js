// Robots that come as finished 3D models (GLB): the grumpy one-eyed watcher, the alien in a flying saucer and the one in an orange mech. They work like the ones in robots.js, which also stand in when a file is missing.
//   addRobot('watcher', gltf);  const e = createRobot('watcher');  e.update(dt, { time, charge, hurt, hp, tumble, vx, vy });
// The models look along +Z, have the clips fly, shoot and hit, and an empty node socket_muzzle in front of the weapon, or socket_muzzle_l and socket_muzzle_r, which take turns. A mesh called …_glass is the window over the pilot.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, damp } from '../lib/util.js';
import { createBossModel } from './bossmodel.js';
import { createEnemy, glass, noise, thruster, warning } from './robots.js';

const { texture, uniform, uv, vec3, mix, float, dot, pow, saturate, sin, smoothstep, normalView, positionViewDirection } = THREE.TSL;
// size: how much larger than the file. radius: for hits. stand: who stands in. jet: flame of the thruster (width, length, color)
const KINDS = {
  watcher: { size: 2.6, radius: 1.85, halo: 2.6, stand: 'drone' },
  saucer: { size: 1.4, radius: 1.9, halo: 2.4, stand: 'jelly', glass: '#7fd6ea' },
  mech: { size: 1.45, radius: 2.1, halo: 3, stand: 'mech', jet: [.24, 1.3, '#ff8a2a'] },
}, ready = {};
export const ROBOTS = Object.keys(KINDS);
let dark;    // for models without lamps, so that all of them share one shader

// The paint of the file with what every robot has: a rim of sky light, a white flash when hit, soot that spreads with the damage, lamps that heat up before a shot and go dark when it is almost broken.
function paint(src) {
  dark ??= Object.assign(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), { needsUpdate: true }); const m = new THREE.MeshStandardNodeMaterial(), fx = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => object.userData.fx);
  for (const k of ['normalMap', 'roughnessMap', 'metalnessMap']) if (src[k]) { m[k] = src[k]; src[k].anisotropy = 4; } m.roughness = 1; m.metalness = 1; m.side = THREE.DoubleSide; if (src.normalScale) m.normalScale.copy(src.normalScale);
  const fres = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 3), lamp = texture(src.emissiveMap ?? dark, uv()).rgb, beat = sin(G.time.mul(38)).mul(.2).add(1), weak = mix(float(1), sin(G.time.mul(17)).mul(.5).add(.5), fx.z.sub(.5).mul(2).saturate());
  const burnt = smoothstep(0, .3, fx.z.mul(1.1).sub(texture(noise(), uv().mul(3)).r)).mul(.8).toVar(); m.colorNode = mix(texture(src.map, uv()).rgb, vec3(.022, .02, .02), burnt);
  m.emissiveNode = G.rimColor.mul(fres).mul(.28).add(vec3(1, .95, .9).mul(fx.x.mul(1.1))).add(lamp.mul(fx.y.mul(3.2).mul(beat).add(1.5)).mul(weak)); return m;
}

export function addRobot(type, gltf) {
  const K = KINDS[type]; if (!K || !gltf || ready[type]) return; let mat;
  gltf.scene.traverse(o => { if (o.isMesh && !/glass/.test(o.name)) o.material = mat ??= paint(o.material); }); ready[type] = { gltf, clips: Object.fromEntries(gltf.animations.map(c => [c.name, c])) };
}

// The big ones. The king sits in the files that have a seat for him, and comes down with the parachute at the end.
const bosses = {}; let king = null;
export function addBoss(kind, gltf) { if (kind === 'king') king = gltf; else bosses[kind] = gltf; }
export const bossModel = kind => bosses[kind] ? createBossModel(kind, bosses[kind], king) : null;      // null: there is no file, the one from code stands in

export function createRobot(type) {
  const K = KINDS[type]; if (!K) return createEnemy(type); const R = ready[type]; if (!R) return createEnemy(K.stand);
  const group = new THREE.Group(), body = new THREE.Group(), o = THREE.cloneSkinned(R.gltf.scene), fx = new THREE.Vector4(0, 0, 0, 1), phase = Math.random() * 20; o.scale.setScalar(K.size); o.rotation.y = Math.PI; body.add(o); group.add(body);
  o.traverse(m => { if (m.isMesh) { m.userData.fx = fx; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; if (/glass/.test(m.name)) glass(m, fx, K.glass); } });
  const find = n => o.getObjectByName('socket_' + n), guns = [find('muzzle_l'), find('muzzle_r')].filter(Boolean), feet = new THREE.Object3D(), halo = warning(fx, K.halo); feet.position.y = -1.1; body.add(feet); if (!guns.length) guns.push(find('muzzle') ?? body); guns[0].add(halo); if (K.jet) find('jet')?.add(thruster(fx, ...K.jet));
  const mixer = new THREE.AnimationMixer(o), act = name => { const c = R.clips[name]; return c ? mixer.clipAction(c) : null; }, fly = act('fly'), once = { shoot: act('shoot'), hit: act('hit') }; if (fly) { fly.play(); fly.time = Math.random() * fly.getClip().duration; }
  for (const a of Object.values(once)) a?.setLoop(THREE.LoopOnce); const play = name => once[name]?.reset().fadeIn(.05).play();
  let jolt = 0, was = 0, loaded = 0, gun = 0, vx = 0, vy = 0, f = 0;
  function update(dt, q = {}) {
    const t = (q.time ?? 0) + phase, charge = clamp(q.charge ?? 0), hurt = clamp(q.hurt ?? 0); vx = damp(vx, clamp(q.vx ?? 0, -1, 1), 6, dt); vy = damp(vy, clamp(q.vy ?? 0, -1, 1), 6, dt); f = damp(f, q.tumble ? 1 : 0, 8, dt);
    if (hurt > was + .3) { jolt = 1; play('hit'); } was = hurt; jolt = damp(jolt, 0, 7, dt); if (loaded > .7 && charge < .2) { play('shoot'); gun = (gun + 1) % guns.length; guns[gun].add(halo); } loaded = charge; mixer.update(dt);
    // hover, bank into turns, shiver while charging, rock when hit, reel when tripped
    const shiver = charge ** 2 * .02; body.position.set(Math.sin(t * 71) * shiver, Math.sin(t * 2.3) * .1 + Math.sin(t * 83) * shiver, jolt * .3);
    body.rotation.set(vy * .22 + charge * .1 + jolt * Math.sin(t * 31) * .22 + f * Math.sin(t * 6.1) * .45, Math.sin(t * .8) * .12 * (1 - charge) + f * Math.sin(t * 4.7) * .5, -vx * .36 + Math.sin(t * 1.3) * .05 + jolt * Math.sin(t * 27) * .16 + f * Math.sin(t * 7.3) * .55);
    fx.set(hurt, charge, 1 - clamp(q.hp ?? 1), (.85 + Math.min(1, Math.hypot(vx, vy)) * .35) * (1 - f * .7)); halo.visible = charge > .01;
  }
  update(0); return { group, type, radius: K.radius, anchors: { get muzzle() { return guns[gun]; }, feet }, update };
}
