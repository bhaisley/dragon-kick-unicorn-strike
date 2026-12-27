// Small robots that come as finished 3D models (GLB): the grumpy one-eyed watcher. They work like the ones in robots.js, which also stands in when a file is missing.
//   addRobot('watcher', gltf);  const e = createRobot('watcher');  e.update(dt, { time, charge, hurt, hp, tumble, vx, vy });
// The models look along +Z, have the clips fly, shoot and hit, and an empty node socket_muzzle in front of the weapon.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, damp } from '../lib/util.js';
import { createEnemy, warning } from './robots.js';

const { texture, uniform, uv, vec3, mix, float, dot, pow, saturate, sin, normalView, positionViewDirection } = THREE.TSL;
const KINDS = { watcher: { size: 2.6, radius: 1.85, halo: 2.6, stand: 'drone' } }, ready = {};

// The paint of the file with what every robot has: a rim of sky light, a white flash when hit, lamps that heat up before a shot and go dark when it is almost broken.
function paint(src) {
  const m = new THREE.MeshStandardNodeMaterial(), fx = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => object.userData.fx);
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (src[k]) { m[k] = src[k]; src[k].anisotropy = 4; } m.roughness = 1; m.metalness = 1; if (src.normalScale) m.normalScale.copy(src.normalScale);
  const fres = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 3), lamp = src.emissiveMap ? texture(src.emissiveMap, uv()).rgb : vec3(0), beat = sin(G.time.mul(38)).mul(.2).add(1), weak = mix(float(1), sin(G.time.mul(17)).mul(.5).add(.5), fx.z.sub(.5).mul(2).saturate());
  m.emissiveNode = G.rimColor.mul(fres).mul(.28).add(vec3(1, .95, .9).mul(fx.x.mul(1.1))).add(lamp.mul(fx.y.mul(3.2).mul(beat).add(1.5)).mul(weak)); return m;
}

export function addRobot(type, gltf) {
  const K = KINDS[type]; if (!K || !gltf || ready[type]) return; let mesh; gltf.scene.traverse(o => { if (o.isMesh) mesh ??= o; }); const mat = paint(mesh.material);
  gltf.scene.traverse(o => { if (o.isMesh) o.material = mat; }); ready[type] = { gltf, clips: Object.fromEntries(gltf.animations.map(c => [c.name, c])) };
}

export function createRobot(type) {
  const K = KINDS[type]; if (!K) return createEnemy(type); const R = ready[type]; if (!R) return createEnemy(K.stand);
  const group = new THREE.Group(), body = new THREE.Group(), o = THREE.cloneSkinned(R.gltf.scene), fx = new THREE.Vector4(0, 0, 0, 1), phase = Math.random() * 20; o.scale.setScalar(K.size); o.rotation.y = Math.PI; body.add(o); group.add(body);
  o.traverse(m => { if (m.isMesh) { m.userData.fx = fx; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; } });
  const muzzle = o.getObjectByName('socket_muzzle') ?? body, feet = new THREE.Object3D(), halo = warning(fx, K.halo); feet.position.y = -1.1; body.add(feet); muzzle.add(halo);
  const mixer = new THREE.AnimationMixer(o), act = name => { const c = R.clips[name]; return c ? mixer.clipAction(c) : null; }, fly = act('fly'), once = { shoot: act('shoot'), hit: act('hit') }; if (fly) { fly.play(); fly.time = Math.random() * fly.getClip().duration; }
  for (const a of Object.values(once)) a?.setLoop(THREE.LoopOnce); const play = name => once[name]?.reset().fadeIn(.05).play();
  let jolt = 0, was = 0, loaded = 0, vx = 0, vy = 0, f = 0;
  function update(dt, q = {}) {
    const t = (q.time ?? 0) + phase, charge = clamp(q.charge ?? 0), hurt = clamp(q.hurt ?? 0); vx = damp(vx, clamp(q.vx ?? 0, -1, 1), 6, dt); vy = damp(vy, clamp(q.vy ?? 0, -1, 1), 6, dt); f = damp(f, q.tumble ? 1 : 0, 8, dt);
    if (hurt > was + .3) { jolt = 1; play('hit'); } was = hurt; jolt = damp(jolt, 0, 7, dt); if (loaded > .7 && charge < .2) play('shoot'); loaded = charge; mixer.update(dt);
    // hover, bank into turns, shiver while charging, rock when hit, reel when tripped
    const shiver = charge ** 2 * .02; body.position.set(Math.sin(t * 71) * shiver, Math.sin(t * 2.3) * .1 + Math.sin(t * 83) * shiver, jolt * .3);
    body.rotation.set(vy * .22 + charge * .1 + jolt * Math.sin(t * 31) * .22 + f * Math.sin(t * 6.1) * .45, Math.sin(t * .8) * .12 * (1 - charge) + f * Math.sin(t * 4.7) * .5, -vx * .36 + Math.sin(t * 1.3) * .05 + jolt * Math.sin(t * 27) * .16 + f * Math.sin(t * 7.3) * .55);
    fx.set(hurt, charge, 1 - clamp(q.hp ?? 1), 1); halo.visible = charge > .01;
  }
  update(0); return { group, type, radius: K.radius, anchors: { muzzle, feet }, update };
}
