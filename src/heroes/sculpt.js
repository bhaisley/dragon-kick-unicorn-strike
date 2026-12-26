// A finished 3D model (GLB with bones and clips) standing in for the rider built in code. Everything the game
// needs from a rider keeps working: poses for flying, blasting, karate, specials and cheering, leaning into turns,
// the white hit flash, the light edge and the colours from the dress-up screen.
// The code-built rider stays in place, hidden, and takes over by itself when the file cannot be loaded.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, damp, lerp } from '../lib/util.js';
const { uniform, float, vec3, vec4, texture, uv, dot, pow, max, min, mix, saturate, smoothstep, normalView, positionViewDirection } = THREE.TSL ?? THREE;

export async function loadModel(file) {
  try { return await new THREE.GLTFLoader().loadAsync(globalThis.__ASSETS?.[file] ?? new URL('../../' + file, import.meta.url).href); } catch (e) { console.info('model not used: ' + file, e?.message ?? e); return null; }
}

// own: the colours the model was painted with, as the dress-up screen lists them
function paint(src, own) {
  const m = new THREE.MeshPhysicalNodeMaterial(), own1 = vec3(src.color.r, src.color.g, src.color.b), t = src.map ? texture(src.map, uv()).rgb.mul(own1) : own1, flash = uniform(0), light = uniform(2.2);
  for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (src[k]) { m[k] = src[k]; src[k].anisotropy = 4; } if (src.map) src.map.anisotropy = 8;
  if (src.normalScale) m.normalScale.copy(src.normalScale); m.roughness = src.roughnessMap ? 1 : src.roughness; m.metalness = src.metalnessMap ? 1 : src.metalness; m.sheen = .25; m.sheenRoughness = .5;
  const tint = { hair: uniform(new THREE.Color(1, 1, 1)), skin: uniform(new THREE.Color(1, 1, 1)), outfit: uniform(new THREE.Color(1, 1, 1)) };
  // The paint keeps to clear groups of colour: white cloth, warm skin, dark brown hair, cyan lights
  const hi = max(t.r, max(t.g, t.b)), lo = min(t.r, min(t.g, t.b)), sat = hi.sub(lo).div(hi.max(.001)), warm = smoothstep(.02, .3, t.r.sub(t.b).div(hi.max(.001)));
  if (!src.map) m.name = 'plain'; const cloth = smoothstep(.36, .5, lo).mul(float(1).sub(smoothstep(.12, .25, sat))), hair = warm.mul(float(1).sub(smoothstep(.1, .2, hi))), skin = warm.mul(smoothstep(.2, .34, hi)).mul(smoothstep(.2, .35, sat));
  const lamp = smoothstep(.12, .4, min(t.g, t.b).sub(t.r));
  m.colorNode = vec4(t.mul(mix(vec3(1), tint.outfit, cloth)).mul(mix(vec3(1), tint.hair, hair)).mul(mix(vec3(1), tint.skin, skin)), 1);
  const fres = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 3);
  m.emissiveNode = G.rimColor.mul(fres).mul(.14).add(vec3(1, .95, .9).mul(flash.mul(2.5))).add(t.mul(lamp).mul(light));
  const a = new THREE.Color(), b = new THREE.Color();
  m.userData = { flash, light, look(part, css) { if (!css || !tint[part] || !src.map && part !== 'hair') return; a.set(css); b.set(own[part]); tint[part].value.setRGB(Math.min(12, a.r / Math.max(.004, b.r)), Math.min(12, a.g / Math.max(.004, b.g)), Math.min(12, a.b / Math.max(.004, b.b))); } };
  return m;
}

// Clip times (seconds) of the beats the game asks for
const KICK = { leap: [0, .3], strike: [.38, .56], back: [.6, .8] };

export function createSculpt(gltf, own) {
  const root = gltf.scene, bone = n => root.getObjectByName(n) ?? root.getObjectByName(n.replace(/[.]/g, '')), clips = {}, mats = [], names = gltf.animations.map(a => a.name);
  root.traverse(o => { if (!o.isMesh) return; o.material = paint(o.material, own); mats.push(o.material); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; });
  const mixer = new THREE.AnimationMixer(root);
  // For the victory: standing on the saddle with the legs of one clip and the arms of another
  const find = n => gltf.animations.find(a => a.name === n), upper = /^(arm|forearm|hand|head|chest)/, cut = (from, name, keep) => { const c = find(from).clone(); c.name = name; c.tracks = c.tracks.filter(t => keep(t.name)); gltf.animations.push(c); names.push(name); };
  if (find('stand') && find('cheer') && !find('legs')) { cut('stand', 'legs', n => !upper.test(n)); cut('cheer', 'arms', n => upper.test(n)); }
  for (const c of gltf.animations) { const a = clips[c.name] = mixer.clipAction(c); a.play(); a.setEffectiveWeight(c.name === 'ride' ? 1 : 0); a.userTime = 0; a.setEffectiveTimeScale(0); }
  // Hips on the saddle spot, facing the way the game flies
  const hips = bone('hips'), holder = new THREE.Group(); mixer.update(0); root.updateMatrixWorld(true); const h = hips.getWorldPosition(new THREE.Vector3()); root.rotation.y = Math.PI; root.position.set(h.x, -h.y, h.z); holder.add(root);
  // How high the hips are above the feet when standing
  let tall = 0; if (clips.legs) { clips.ride.setEffectiveWeight(0); clips.legs.setEffectiveWeight(1); mixer.update(0); holder.updateMatrixWorld(true); const v = new THREE.Vector3(); let low = 0; for (const n of ['foot.L', 'foot.R']) low = Math.min(low, bone(n)?.getWorldPosition(v).y ?? 0); tall = .06 - low; clips.legs.setEffectiveWeight(0); clips.ride.setEffectiveWeight(1); mixer.update(0); }
  const chest = bone('chest'), head = bone('head'), q = new THREE.Quaternion(), e = new THREE.Euler(), bend = (b, x, y, z) => b?.quaternion.multiply(q.setFromEuler(e.set(x, y, z)));
  const w = Object.fromEntries(names.map(n => [n, n === 'ride' ? 1 : 0])), l = { vx: 0, vy: 0, boost: 0, nap: 0 }; let hurt = 0, ouch = 9, stage = '', look = 0, lookAt = 1, seen = 0;

  function update(dt, s) {
    dt = Math.min(dt, .1); const t = s.time ?? 0, kick = (s.karate ?? -1) >= 0, special = (s.special ?? -1) >= 0, charge = special && s.specialStage !== 'release', lobby = s.mode === 'lobby';
    if ((s.hurt ?? 0) > hurt + .3) ouch = 0; hurt = s.hurt ?? 0; ouch += dt;
    const now = kick && clips.kick ? 'kick' : special && clips.special ? 'special' : ouch < .42 && clips.hurt ? 'hurt' : (s.cheer || lobby && Math.sin(t * .8 + 1.2) > .35) && clips.cheer ? 'cheer' : s.firing && clips.attack ? 'attack' : 'ride';
    if (now === 'kick' && s.karateStage !== stage) stage = s.karateStage; else if (!kick) stage = '';
    const k = 1 - Math.exp(-(now === 'kick' ? 30 : now === 'ride' ? 9 : 16) * dt); for (const n of names) { w[n] += ((s.podium ? n === 'legs' || n === 'arms' : n === now) - w[n]) * k; clips[n].setEffectiveWeight(w[n] < .004 ? 0 : w[n]); }
    const loop = (n, speed) => { const a = clips[n]; if (a && w[n] > .004) a.time = (a.time + dt * speed) % a.getClip().duration; };
    loop('ride', 1 + (s.boost ? .8 : 0)); loop('cheer', 1); loop('legs', 1); loop('arms', 1); loop('attack', 1.7); if (clips.hurt) clips.hurt.time = Math.min(ouch, .46);
    if (kick && clips.kick) { const [a, b] = KICK[stage] ?? KICK.leap; clips.kick.time = lerp(a, b, clamp(s.karate)); }
    if (special && clips.special) clips.special.time = charge ? s.special < .3 ? lerp(0, .5, clamp(s.special / .3)) : .5 + (.5 - .5 * Math.cos(t * 5)) * .22 : lerp(.78, 1.2, clamp(s.special * 3));
    mixer.update(0);
    // Leaning into turns, glancing about on the title screen, nodding off in the rescue bubble
    l.vx = damp(l.vx, s.vx ?? 0, 7, dt); l.vy = damp(l.vy, s.vy ?? 0, 7, dt); l.boost = damp(l.boost, s.boost ? 1 : 0, 5, dt); l.nap = damp(l.nap, s.bubble ? 1 : 0, 4, dt);
    lookAt -= dt; if (lookAt < 0) { lookAt = 1.4 + Math.random() * 2; look = (Math.random() * 2 - 1) * .8; } seen = damp(seen, lobby ? look : 0, 5, dt);
    const seat = kick || s.podium ? 0 : 1; bend(chest, (l.boost * .22 + l.nap * .3) * seat, -l.vx * .22 * seat, l.vx * .3 * seat); bend(head, (-l.boost * .2 - l.vy * .14 + l.nap * .45) * seat, (-l.vx * .3 + seen * .7) * seat, -l.vx * .24 * seat);
    for (const m of mats) { m.userData.flash.value = hurt; m.userData.light.value = 1.6 + (s.night ?? 0) * 1.2 + (charge ? s.special * 4 : 0); }
  }
  return { root: holder, bone, tall, update, materials: mats, setLook(o = {}) { for (const m of mats) for (const part of ['hair', 'skin', 'outfit']) m.userData.look(part, o[part]); } };
}

// Puts the finished model in the saddle of a code-built hero
export function dress(hero, sculpt) {
  const { rider, anchors } = hero, { update, setLook } = hero; for (const o of rider.children) { o.visible = false; o.userData.unused = true; } rider.add(sculpt.root);
  for (const [a, b] of [['handR', 'socket_hand_r'], ['handL', 'socket_hand_l']]) { const o = sculpt.bone(b); if (o) { o.add(anchors[a]); anchors[a].position.set(0, 0, 0); } }
  hero.update = (dt, s) => { update(dt, s); sculpt.update(dt, s); }; hero.setLook = look => { setLook(look); sculpt.setLook(look); }; hero.sculpt = sculpt; return hero;
}

// A finished corgi in place of the code-built one, which keeps steering everything around it: jets, drill cone, bobbing and rolling.
export function dressPup(pup, gltf, { size = 1.12, seat = .25 } = {}) {
  const { group, anchors, update } = pup, pivot = group.children[0], root = gltf.scene, bone = n => root.getObjectByName(n) ?? root.getObjectByName(n.replace(/[.]/g, '')), mats = [], clips = {}, flames = [anchors.jetL, anchors.jetR];
  root.traverse(o => { if (!o.isMesh) return; o.material = paint(o.material); mats.push(o.material); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; });
  const mixer = new THREE.AnimationMixer(root), w = {};
  for (const c of gltf.animations) { c.tracks = c.tracks.filter(t => !t.name.startsWith('root.')); const a = clips[c.name] = mixer.clipAction(c); a.play(); w[c.name] = c.name === 'ride' ? 1 : 0; a.setEffectiveWeight(w[c.name]); a.setEffectiveTimeScale(0); }   // the roll of the attack is done by the game
  for (const o of pivot.children) if (o.isSkinnedMesh) { o.visible = false; o.userData.unused = true; }
  const holder = new THREE.Group(); root.rotation.y = Math.PI; holder.scale.setScalar(size); holder.add(root); pivot.add(holder); mixer.update(0); group.updateMatrixWorld(true);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), base = group.getWorldQuaternion(new THREE.Quaternion());
  for (const [a, b] of [[flames[0], 'socket_jet_l'], [flames[1], 'socket_jet_r'], [anchors.mouth, 'socket_mouth']]) { const o = bone(b); if (!o) continue; o.getWorldQuaternion(q).invert(); o.add(a); a.position.set(0, 0, 0); a.quaternion.copy(q).multiply(base); a.scale.setScalar(1 / size); }
  const X = new THREE.Vector3(), turn = (b, x, y, z) => { if (!b) return; b.parent.getWorldQuaternion(q).invert(); X.set(x, y, z); const a = X.length(); if (a < 1e-4) return; X.divideScalar(a).applyQuaternion(group.getWorldQuaternion(base)).applyQuaternion(q); b.quaternion.premultiply(q.setFromAxisAngle(X, a)); };   // turns a bone about the axes of the whole dog
  const head = bone('head'), earL = bone('ear.L'), earR = bone('ear.R'), tail = bone('tail'); let ride = 1, joy = 0, at = 0, yaw = 0, pitch = 0, toYaw = 0, toPitch = 0;
  pup.update = (dt, s = {}) => {
    update(dt, s); dt = Math.min(dt, .1); const mode = s.mode ?? 'ride', t = (s.time ?? 0) + size, now = mode === 'attack' ? 'attack' : mode === 'fly' ? 'fly' : mode === 'happy' && ride < .5 ? 'fly' : 'ride';
    const k = 1 - Math.exp(-10 * dt); for (const n in clips) { w[n] += ((n === now ? 1 : 0) - w[n]) * k; const a = clips[n]; a.setEffectiveWeight(w[n] < .004 ? 0 : w[n]); a.time = (a.time + dt * (n === 'fly' ? 1.3 : 1)) % a.getClip().duration; }
    ride = damp(ride, mode === 'happy' ? ride > .5 ? 1 : 0 : mode === 'ride' ? 1 : 0, 7, dt); joy = damp(joy, mode === 'happy' ? 1 : 0, 7, dt); holder.position.y = lerp(0, seat, ride);
    if ((at -= dt) < 0) { at = .9 + Math.random() * 1.8; toYaw = (Math.random() * 1.6 - .8) * (mode === 'ride' ? 1 : .3); toPitch = Math.random() * .4 - .18; } yaw = damp(yaw, mode === 'attack' ? 0 : toYaw, 5, dt); pitch = damp(pitch, mode === 'attack' ? 0 : toPitch, 5, dt);
    mixer.update(0); const wind = .35 + (1 - ride) * .5 + (s.thrust ?? 0) * .4;
    turn(head, pitch, yaw, Math.sin(t * 7) * joy * .2 - yaw * .2); turn(earL, wind * (.1 + Math.sin(t * 11) * .07), 0, Math.sin(t * 13) * .05); turn(earR, wind * (.1 + Math.sin(t * 11.7 + 1) * .07), 0, Math.sin(t * 12.2) * .05); turn(tail, 0, Math.sin(t * lerp(9, 17, joy)) * lerp(.35, .8, joy), 0);
    for (const m of mats) m.userData.light.value = .5 + (s.night ?? 0) * .6 + (s.thrust ?? 0) * .4;
  };
  pup.sculpt = holder; pup.update(0, {}); return pup;
}

// The camera looks at the riders' and mounts' shaded backs most of the time: give their own colours a little light back
export const FILL = uniform(.16);   // more of it while the heroes pose for the camera
export function brighten(root) {
  const done = new Set(); root.traverse(o => { const m = o.material; if (!m?.userData?.flash || !m.colorNode || done.has(m)) return; done.add(m); m.emissiveNode = (m.emissiveNode ?? vec3(0)).add(vec3(m.colorNode.rgb).mul(FILL)); });
}
