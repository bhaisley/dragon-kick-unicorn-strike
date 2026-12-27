// A finished 3D model (GLB with bones and clips) standing in for the rider built in code. Everything the game
// needs from a rider keeps working: poses for flying, blasting, karate, specials and cheering, leaning into turns,
// the white hit flash, the light edge and the colours from the dress-up screen.
// The code-built rider stays in place, hidden, and takes over by itself when the file cannot be loaded.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { clamp, damp, ease, lerp } from '../lib/util.js';
const { uniform, float, vec2, vec3, vec4, length, step, positionGeometry, texture, uv, dot, pow, max, min, mix, saturate, smoothstep, normalView, positionViewDirection } = THREE.TSL ?? THREE;

export async function loadModel(file, progress) {
  // When nothing has arrived for half a minute, the game starts with the model built in code
  let timer, stop; const late = new Promise((_, no) => { stop = no; }), more = () => { clearTimeout(timer); timer = setTimeout(stop, 30000, Error('stopped arriving')); }; more();
  try { return await Promise.race([late, new THREE.GLTFLoader().setMeshoptDecoder(THREE.MeshoptDecoder).loadAsync(globalThis.__ASSETS?.[file] ?? new URL('../../' + file, import.meta.url).href, e => { more(); progress?.(e.loaded, e.total); })]); } catch (e) { console.info('model not used: ' + file, e?.message ?? e); return null; } finally { clearTimeout(timer); }
}

// own: the colours the model was painted with, as the dress-up screen lists them. Mounts have no lamps in their paint, but gold that lights up with the magic.
function paint(src, own, mount) {
  const m = new THREE.MeshPhysicalNodeMaterial(), own1 = vec3(src.color.r, src.color.g, src.color.b), map = src.map && texture(src.map, uv()), t = map ? map.rgb.mul(own1) : own1, flash = uniform(0), light = uniform(2.2);
  for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (src[k]) { m[k] = src[k]; src[k].anisotropy = 4; } if (src.map) src.map.anisotropy = 8;
  if (src.normalScale) m.normalScale.copy(src.normalScale); m.roughness = src.roughnessMap ? 1 : src.roughness; m.metalness = src.metalnessMap ? 1 : src.metalness; m.sheen = .25; m.sheenRoughness = .5;
  const tint = { hair: uniform(new THREE.Color(1, 1, 1)), skin: uniform(new THREE.Color(1, 1, 1)), outfit: uniform(new THREE.Color(1, 1, 1)), mount: uniform(new THREE.Color(1, 1, 1)) };
  // The paint keeps to clear groups of colour: white cloth, warm skin, dark brown hair, cyan lights
  // The belt is half transparent in the paint, which marks it: its white stripe is not cloth and keeps its colour
  const hi = max(t.r, max(t.g, t.b)), lo = min(t.r, min(t.g, t.b)), sat = hi.sub(lo).div(hi.max(.001)), warm = smoothstep(.02, .3, t.r.sub(t.b).div(hi.max(.001)));
  // Above the collar white is eyes and teeth, not cloth, and the brown of the eyes is not hair. (Heights are those of the model at rest, where the top of the head is 1.)
  const p = positionGeometry, face = src.map && !mount, below = !face ? float(1) : smoothstep(.47, .455, p.y), eyes = !face ? float(0) : smoothstep(.095, .08, length(vec2(p.x.abs().sub(.108), p.y.sub(.642)))).mul(step(.08, p.z));
  if (!src.map) m.name = 'plain'; const belt = map && !mount ? smoothstep(.55, .9, map.a) : float(1), cloth = smoothstep(.36, .5, lo).mul(float(1).sub(smoothstep(.12, .25, sat))).mul(below).mul(belt), hair = warm.mul(float(1).sub(smoothstep(.1, .2, hi))).mul(eyes.oneMinus()), skin = warm.mul(smoothstep(.2, .34, hi)).mul(smoothstep(.2, .35, sat));
  const lamp = mount ? warm.mul(smoothstep(.35, .55, sat)).mul(smoothstep(.3, .5, t.g)) : smoothstep(.12, .4, min(t.g, t.b).sub(t.r)), hide = mount === 'white' ? cloth : smoothstep(.2, .1, t.g.div(t.r.max(.001))).mul(smoothstep(.5, .75, sat)), swap = uniform(0);
  // Red scales take on a new colour by their brightness, because red paint has no blue or green to make stronger. Orange wings and golden horns stay as they are.
  if (mount) light.value = 0; m.colorNode = mount === 'red' ? vec4(mix(t, tint.mount.mul(t.r.mul(1.9)), hide.mul(swap)), 1) : mount ? vec4(t.mul(mix(vec3(1), tint.mount, hide)), 1) : vec4(t.mul(mix(vec3(1), tint.outfit, cloth)).mul(mix(vec3(1), tint.hair, hair)).mul(mix(vec3(1), tint.skin, skin)), 1);
  const fres = pow(saturate(float(1).sub(dot(normalView, positionViewDirection))), 3);
  m.emissiveNode = G.rimColor.mul(fres).mul(.14).add(vec3(1, .95, .9).mul(flash.mul(2.5))).add(t.mul(lamp).mul(light)); if (mount && src.emissiveMap) m.emissiveNode = m.emissiveNode.add(texture(src.emissiveMap, uv()).rgb.mul(vec3(src.emissive.r, src.emissive.g, src.emissive.b)).mul(light.add(src.emissiveIntensity)));     // lamps with a glow of their own
  const a = new THREE.Color(), b = new THREE.Color();
  m.userData = { flash, light, look(part, css) { if (!css || !tint[part] || !own?.[part] || !src.map && part !== 'hair') return; a.set(css); b.set(own[part]); if (mount === 'red') { tint.mount.value.copy(a); swap.value = +(css.toLowerCase() !== own.mount); return; } tint[part].value.setRGB(Math.min(12, a.r / Math.max(.004, b.r)), Math.min(12, a.g / Math.max(.004, b.g)), Math.min(12, a.b / Math.max(.004, b.b))); } };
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
  const chest = bone('chest'), head = bone('head'), q = new THREE.Quaternion(), e = new THREE.Euler(), bend = (b, x, y, z) => b?.quaternion.multiply(q.setFromEuler(e.set(x, y, z))), clean = unbent([chest, head]);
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
    clean.back(); mixer.update(0); clean.keep();
    // Leaning into turns, glancing about on the title screen, nodding off in the rescue bubble
    l.vx = damp(l.vx, s.vx ?? 0, 7, dt); l.vy = damp(l.vy, s.vy ?? 0, 7, dt); l.boost = damp(l.boost, s.boost ? 1 : 0, 5, dt); l.nap = damp(l.nap, s.bubble ? 1 : 0, 4, dt);
    lookAt -= dt; if (lookAt < 0) { lookAt = 1.4 + Math.random() * 2; look = (Math.random() * 2 - 1) * .8; } seen = damp(seen, lobby ? look : 0, 5, dt);
    const seat = kick || s.podium ? 0 : 1; bend(chest, (l.boost * .22 + l.nap * .3) * seat, -l.vx * .22 * seat, l.vx * .3 * seat); bend(head, (-l.boost * .2 - l.vy * .14 + l.nap * .45) * seat, (-l.vx * .3 + seen * .7) * seat, -l.vx * .24 * seat);
    for (const m of mats) { m.userData.flash.value = hurt; m.userData.light.value = 1.6 + (s.night ?? 0) * 1.2 + (charge ? s.special * 4 : 0); }
  }
  return { root: holder, bone, tall, update, materials: mats, setLook(o = {}) { for (const m of mats) for (const part of ['hair', 'skin', 'outfit']) m.userData.look(part, o[part]); } };
}

// The game turns some bones a little further than the clip does. The mixer writes a bone only when the clip moves it, so where a clip
// holds still the extra turns would pile up until the head spins. back() undoes them before the clip is applied, keep() notes the clean pose.
function unbent(bones) {
  const list = bones.filter(Boolean).map(b => [b, b.quaternion.clone()]);
  return { back() { for (const [b, q] of list) b.quaternion.copy(q); }, keep() { for (const [b, q] of list) q.copy(b.quaternion); } };
}
// A jewel set in the harness: it follows the same bones as the ring around it, or the ring would slip away from it when the neck moves.
export function cling(jewel, root) {
  root.updateWorldMatrix(true, true); const V = THREE.Vector3, v = new V(), c = new V(), all = [], sum = {}, at = (m, i) => m.localToWorld(m.applyBoneTransform(i, v.fromBufferAttribute(m.geometry.attributes.position, i)));
  const n = jewel.geometry.attributes.position.count; for (let i = 0; i < n; i++) c.add(at(jewel, i)); c.divideScalar(n); let r = 0; for (let i = 0; i < n; i++) r = Math.max(r, at(jewel, i).distanceTo(c));
  root.traverse(m => { if (!m.isSkinnedMesh || m === jewel || /wing/.test(m.name)) return; for (let i = 0; i < m.geometry.attributes.position.count; i++) { const d = at(m, i).sub(c).length(); if (d < r * 1.3 && v.z > r * -.25) all.push([d, m, i]); } });   // only the rim in front, not the neck behind it
  all.sort((a, b) => Math.abs(a[0] - r) - Math.abs(b[0] - r)); all.length = Math.min(all.length, 400); if (!all.length) return;
  for (const [, m, i] of all) for (let k = 0; k < 4; k++) { const w = m.geometry.attributes.skinWeight.getComponent(i, k), b = m.skeleton.bones[m.geometry.attributes.skinIndex.getComponent(i, k)].name; if (w > 0) sum[b] = (sum[b] ?? 0) + w; }
  const best = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 4), total = best.reduce((a, x) => a + x[1], 0), ix = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
  best.forEach(([name, w], k) => { const b = jewel.skeleton.bones.findIndex(q => q.name === name); if (b >= 0) for (let i = 0; i < n; i++) { ix[i * 4 + k] = b; wt[i * 4 + k] = w / total; } });
  jewel.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(ix, 4)); jewel.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4)); jewel.userData.holds = best.map(([b, w]) => b + ' ' + (w / total).toFixed(2));
}

// Puts the finished model in the saddle of a code-built hero
export function dress(hero, sculpt) {
  const { rider, anchors } = hero, { update, setLook } = hero; for (const o of rider.children) { o.visible = false; o.userData.unused = true; } rider.add(sculpt.root);
  for (const [a, b] of [['handR', 'socket_hand_r'], ['handL', 'socket_hand_l']]) { const o = sculpt.bone(b); if (o) { o.add(anchors[a]); anchors[a].position.set(0, 0, 0); } }
  hero.update = (dt, s) => { update(dt, s); sculpt.update(dt, s); }; hero.setLook = look => { setLook(look); sculpt.setLook(look); }; hero.sculpt = sculpt; hero.mount.live.rider = false; return hero;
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
  const head = bone('head'), earL = bone('ear.L'), earR = bone('ear.R'), tail = bone('tail'), clean = unbent([head, earL, earR, tail]); let ride = 1, joy = 0, at = 0, yaw = 0, pitch = 0, toYaw = 0, toPitch = 0;
  pup.update = (dt, s = {}) => {
    update(dt, s); dt = Math.min(dt, .1); const mode = s.mode ?? 'ride', t = (s.time ?? 0) + size, now = mode === 'attack' ? 'attack' : mode === 'fly' ? 'fly' : mode === 'happy' && ride < .5 ? 'fly' : 'ride';
    const k = 1 - Math.exp(-10 * dt); for (const n in clips) { w[n] += ((n === now ? 1 : 0) - w[n]) * k; const a = clips[n]; a.setEffectiveWeight(w[n] < .004 ? 0 : w[n]); a.time = (a.time + dt * (n === 'fly' ? 1.3 : 1)) % a.getClip().duration; }
    ride = damp(ride, mode === 'happy' ? ride > .5 ? 1 : 0 : mode === 'ride' ? 1 : 0, 7, dt); joy = damp(joy, mode === 'happy' ? 1 : 0, 7, dt); holder.position.y = lerp(0, seat, ride);
    if ((at -= dt) < 0) { at = .9 + Math.random() * 1.8; toYaw = (Math.random() * 1.6 - .8) * (mode === 'ride' ? 1 : .3); toPitch = Math.random() * .4 - .18; } yaw = damp(yaw, mode === 'attack' ? 0 : toYaw, 5, dt); pitch = damp(pitch, mode === 'attack' ? 0 : toPitch, 5, dt);
    clean.back(); mixer.update(0); clean.keep(); const wind = .35 + (1 - ride) * .5 + (s.thrust ?? 0) * .4;
    turn(head, pitch, yaw, Math.sin(t * 7) * joy * .2 - yaw * .2); turn(earL, wind * (.1 + Math.sin(t * 11) * .07), 0, Math.sin(t * 13) * .05); turn(earR, wind * (.1 + Math.sin(t * 11.7 + 1) * .07), 0, Math.sin(t * 12.2) * .05); turn(tail, 0, Math.sin(t * lerp(9, 17, joy)) * lerp(.35, .8, joy), 0);
    for (const m of mats) m.userData.light.value = .5 + (s.night ?? 0) * .6 + (s.thrust ?? 0) * .4;
  };
  pup.sculpt = holder; pup.update(0, {}); return pup;
}

// A finished unicorn or dragon in place of the code-built one, which keeps banking, climbing and bobbing for it.
// opts: { hide: 'white' or 'red' (what the dress-up colour changes), own, size, rider, pup (seats moved from their sockets), wind: seconds of the special clip, side: -1 when it poses on the left of the picture, 1 on the right }
export function dressMount(hero, gltf, { hide, own, size = 1, rider = [0, 0, 0], pup = [0, 0, 0], pupSize = 1, wind = [.33, .73, 1.05], side = 0 } = {}) {
  const { tilt, parts, live } = hero.mount, { anchors, update, setLook } = hero, root = gltf.scene, bone = n => root.getObjectByName(n) ?? root.getObjectByName(n.replace(/[.]/g, '')), mats = [], clips = {}, w = {};
  root.traverse(o => { if (!o.isMesh) return; const wing = /wing/.test(o.name); o.material = paint(o.material, own, hide); if (wing) o.material.side = THREE.DoubleSide; mats.push(o.material); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; });
  // The wings beat at their own pace, so each clip is cut in two
  const mixer = new THREE.AnimationMixer(root), wings = /^wing/; for (const c of [...gltf.animations]) for (const part of ['', ':w']) { const k = c.clone(); k.name = c.name + part; k.tracks = c.tracks.filter(t => !t.name.startsWith('root.') && wings.test(t.name) === !!part); const a = clips[k.name] = mixer.clipAction(k); a.play(); w[k.name] = c.name === 'fly' ? 1 : 0; a.setEffectiveWeight(w[k.name]); a.setEffectiveTimeScale(0); }
  root.traverse(o => { if (/_core$/.test(o.name) && o.isSkinnedMesh) cling(o, root); });
  const holder = new THREE.Group(); root.rotation.y = Math.PI; holder.scale.setScalar(size); holder.add(root); tilt.add(holder); mixer.update(0); hero.group.updateMatrixWorld(true);
  const q = new THREE.Quaternion(), base = tilt.getWorldQuaternion(new THREE.Quaternion());
  const hang = (o, socket, at = [0, 0, 0]) => { const b = bone(socket); if (!o || !b) return; const n = new THREE.Group(); b.getWorldQuaternion(q).invert(); b.add(n); n.quaternion.copy(q).multiply(base); n.scale.setScalar(1 / size); n.add(o); o.position.set(...at); o.quaternion.identity(); };
  hang(hero.saddle, 'socket_rider', rider); hang(hero.pupSeat, 'socket_corgi', pup); hero.pupSeat.scale.setScalar(pupSize); hang(anchors.mouth, bone('socket_mouth') ? 'socket_mouth' : 'socket_horn'); if (bone('socket_horn')) hang(anchors.muzzle, 'socket_muzzle');
  const tail = ['tail5', 'tail4', 'tail3'].map(bone).find(Boolean); if (tail) { tail.add(anchors.tail); anchors.tail.position.set(0, .45, 0); }
  for (const p of parts) p.removeFromParent(); live.mount = false;
  const X = new THREE.Vector3(), turn = (b, x, y, z) => { if (!b) return; X.set(x, y, z); const a = X.length(); if (a < 1e-3) return; b.parent.getWorldQuaternion(q).invert(); X.divideScalar(a).applyQuaternion(tilt.getWorldQuaternion(base)).applyQuaternion(q); b.quaternion.premultiply(q.setFromAxisAngle(X, a)); };   // turns a bone about the axes of the whole animal
  const necks = ['neck1', 'neck2', 'neck3'].map(bone).filter(Boolean), head = bone('head'), tails = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'].map(bone).filter(Boolean), l = { vx: 0, lag: 0, vy: 0, lobby: 0, calm: 0, glow: 0, bow: 0 }, clean = unbent([...necks, head, ...tails]); let hurt = 0, ouch = 9, leap = 9, was = false, out = 0;
  function pose(dt, s) {
    dt = Math.min(dt, .1); const t = s.time ?? 0, kick = (s.karate ?? -1) >= 0, special = (s.special ?? -1) >= 0, release = special && s.specialStage === 'release', lobby = s.mode === 'lobby', boost = s.boost || 0;
    if ((s.hurt ?? 0) > hurt + .3) ouch = 0; hurt = s.hurt ?? 0; ouch += dt; if (kick && !was) leap = 0; was = kick; leap += dt; out = release ? out + dt : 0;
    const now = special ? 'special' : leap < .78 ? 'attack' : ouch < .62 ? 'hurt' : s.cheer && !s.podium ? 'cheer' : lobby || s.podium || s.bubble ? 'glide' : 'fly', flap = now !== 'fly' && now !== 'glide' ? now : !lobby && !s.podium && (s.bubble || (s.vy ?? 0) < -.45 || boost > .5) ? 'glide' : 'fly';
    const k = 1 - Math.exp(-(now === 'fly' || now === 'glide' ? 7 : 14) * dt); for (const n in clips) { const part = n.endsWith(':w'), on = n === (part ? flap + ':w' : now); w[n] += (on - w[n]) * k; clips[n].setEffectiveWeight(w[n] < .004 ? 0 : w[n]); }
    const loop = (n, speed) => { const a = clips[n]; if (a) a.time = (a.time + dt * speed) % a.getClip().duration; }, at = (n, v) => { for (const p of ['', ':w']) if (clips[n + p]) clips[n + p].time = Math.min(v, clips[n + p].getClip().duration - .001); };
    loop('fly', 1 + boost * .5); loop('fly:w', (1 + Math.max(0, s.vy ?? 0) * .45) * (lobby || s.podium ? .6 : 1)); loop('glide', lobby ? .8 : 1); loop('glide:w', 1); loop('cheer', 1); loop('cheer:w', 1); at('attack', leap); at('hurt', ouch);
    if (special) at('special', release ? out < .22 ? lerp(wind[0], wind[1], ease.outCubic(out / .22)) : lerp(wind[1], wind[2], .5 - .5 * Math.cos((out - .22) * 4)) : Math.min(1, s.special * 1.2) * wind[0] + Math.sin(t * 38) * .008);
    clean.back(); mixer.update(0); clean.keep();
    l.vx = damp(l.vx, s.vx ?? 0, 7, dt); l.lag = damp(l.lag, l.vx, 5, dt); l.vy = damp(l.vy, s.vy ?? 0, 7, dt); l.lobby = damp(l.lobby, lobby ? 1 : 0, 5, dt); l.calm = damp(l.calm, s.bubble ? 1 : 0, 4, dt);
    // While the riders stand on the saddle, the mount turns its side to the camera and lowers its head, looking at the player
    l.bow = damp(l.bow, s.podium ? 1 : 0, 5, dt); tilt.rotation.y -= side * l.bow * .4; const look = side * l.lobby * (.36 + Math.sin(t * .5) * .16) - l.vx * .2; holder.updateWorldMatrix(true, true); for (const b of necks) turn(b, l.vy * .08 - l.calm * .16 - l.bow * .5 / necks.length, look * 2 / necks.length, 0); turn(head, l.vy * .1 - l.calm * .1 + l.bow * .3, look * .5, -l.vx * .1);
    tails.forEach((b, i) => turn(b, 0, l.lag * .16 + Math.sin(t * 2.2 - i * .8) * .05, 0));
    l.glow = damp(l.glow, release ? 5 : special ? 1 + 3 * s.special : (s.night ?? 0) * .25, 8, dt); for (const m of mats) { m.userData.flash.value = hurt; m.userData.light.value = l.glow; }
  }
  hero.update = (dt, s) => { update(dt, s); pose(dt, s); }; hero.setLook = o => { setLook(o); for (const m of mats) m.userData.look('mount', o?.mount); }; hero.mount.dressed = true; pose(0, {}); return hero;
}

// The camera looks at the riders' and mounts' shaded backs most of the time: give their own colours a little light back
export const FILL = uniform(.16);   // more of it while the heroes pose for the camera
export function brighten(root) {
  const done = new Set(); root.traverse(o => { const m = o.material; if (!m?.userData?.flash || !m.colorNode || done.has(m)) return; done.add(m); m.emissiveNode = (m.emissiveNode ?? vec3(0)).add(vec3(m.colorNode.rgb).mul(FILL)); });
}
