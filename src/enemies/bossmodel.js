// A finished 3D model (GLB with bones and clips) as a boss.
//
//   const { group, parts, anchors, update, tris } = createBossModel(kind, gltf, king);
//     kind   mech | penguin | yeti | shark | mothership
//     gltf   the loaded file of that boss, king: the loaded king.glb (optional; without it the parachute comes down empty)
//
// It gives back exactly what createYeti() and the others give back: same names, same sizes, front to -z, and it plays s.action
// from s.k = 0 to 1 with the same moments (punch lands at .55, beam .34 to .95, big blast of the defeat at .5).
//
//   section 1  the bosses in numbers
//   section 2  the one material that all of them share
//   section 3  effects: flames, glows, stars, chains, parachute (made with bosskit.js)
//   section 4  the boss itself
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { TAU, clamp, lerp, smooth, damp, ease } from '../lib/util.js';
import { Beats, Kit, NONE, PI, Rig, V, ZERO, ball, flameShape, hump, orbShape, parachute, seg, step } from './bosskit.js';
const { uniform, uniformArray, varying, float, vec2, vec3, vec4, mix, pow, dot, max, saturate, smoothstep, texture, uv, normalMap, sin, length, normalView, positionGeometry, positionViewDirection, mx_noise_float } = THREE.TSL;

// ───────────────────────────── 1. the bosses in numbers ─────────────────────────────
// size: from metres in the file to the sizes the game works with. parts: [name, place in the file, radius, weak]
// look: bones that turn to the players [bone, share of the turn]. flame: [radius, length, colour, hot colour, direction]
// fill: extra soft light, for white fur at night. glow: colour of the charge. Sizes of effects are metres in the file.
const BOSSES = {
  mech: {
    size: 1.7, seat: 1.15, look: [['pilot', .25], ['torso', .3]], core: 1.15, glow: '#5aff3c', charge: '#7dff4a', flame: [.42, 2.6, '#ffb03a', '#fff0c0'], jets: ['jet_l', 'jet_r'],
    parts: [['chest', 'hit_core', 2, true], ['head', 'hit_pilot', 2.4], ['cannon', 'hit_cannon', 2.2], ['fist', 'hit_claw', 2.4], ['missilesL', 'missilesL', 2], ['missilesR', 'missilesR', 2]],
    fist: { bone: 'claw', tip: 'claw_tip', chain: '#8d96a8' }, chute: ['#d9d4c6', '#8a35d8'],
  },
  penguin: {
    size: 2.5, look: [['head', .8]], core: .8, glow: '#58d8ff', charge: '#a8ecff', flame: [.3, 1.9, '#ff9a2e', '#fff0c0'], jets: ['jet_l', 'jet_r'], hold: { punch: [.55, .66] },
    parts: [['chest', 'hit_reactor', 2.1, true], ['head', 'hit_head', 3], ['cannon', 'hit_flipR', 2], ['flipper', 'hit_flipL', 2], ['missilesL', 'missilesL', 1.8], ['missilesR', 'missilesR', 1.8]],
    fist: null, chute: ['#ffc21f', '#e2293c'],
  },
  yeti: {
    size: 1.9, fill: 2.4, look: [['neck', .7]], core: 1.1, glow: '#4ae8ff', charge: '#c8f6ff', flame: [.5, 2.6, '#3ab4ff', '#c8f4ff'], jets: ['jet_l', 'jet_r'],
    parts: [['chest', 'hit_core', 2.1, true], ['head', 'hit_head', 2.9], ['cannon', 'hit_fistR', 2.9], ['fist', 'hit_fistL', 2.9], ['missilesL', 'missilesL', 2.2], ['missilesR', 'missilesR', 2.2]],
    fist: { ice: 'hit_fistL', r: 1.5 }, chute: ['#d9d4c6', '#8a35d8'],
  },
  shark: {
    size: 2.5, look: [], core: 0, glow: '#ff9a2e', charge: '#ffc86a', flame: [.55, 3.6, '#ff7a2e', '#fff0c0', 'back'], jets: ['jet_l', 'jet_r'], path: { length: 44, spine: ['hips', 'tail_1', 'tail_2', 'tail_3', 'tail_4', 'tail_5'] },
    parts: [['head', 'hit_head', 4], ['core1', 'hit_gills', 3.6, true], ['core2', 'tail_2', 3.2, true], ['core3', 'tail_4', 2.6, true]],
    fist: null, chute: ['#ffc21a', '#ff1f86'],
  },
  mothership: {
    size: 1.2, look: [['eye.L', .8], ['eye.R', .8]], core: 1.75, glow: '#ff3ae0', charge: '#ff9af2', flame: [.7, 3.8, '#c050ff', '#ffd8ff'], jets: ['jet_1', 'jet_2', 'jet_3'],
    parts: [['chest', 'hit_core', 2.2, true], ['head', 'mouth', 3.4], ['cannon', 'hit_armR', 2.3], ['fist', 'hit_armL', 2.4], ['missilesL', 'missilesL', 2.2], ['missilesR', 'missilesR', 2.2]],
    seat: 2.5, king: 1.3, fist: { arm: ['arm_1', 'arm_1_2', 'arm_1_3', 'arm_1_4', 'arm_1_5'], chain: '#ff4ae4' }, chute: ['#ffcf5a', '#c0289a'],
  },
};
// What the king does while his robot does this: [clip, speed]
const ACTING = { idle: ['idle', 1], intro: ['cheer', 1], aim: ['point', 1], fire: ['laugh', 1], missiles: ['laugh', 1], punch: ['point', 1], laser: ['laugh', 1.2], stagger: ['shock', .6], defeat: ['panic', 1.2] };
const ACTIONS = ['idle', 'intro', 'aim', 'fire', 'missiles', 'punch', 'laser', 'stagger', 'defeat'], SPOTS = 8;

// ───────────────────────────── 2. the material ─────────────────────────────
// Every boss gets the same node graph with the same number of textures and tables, so the graphics card builds it once.
const plain = new Map(), one = (r, g, b) => { const k = r + ',' + g + ',' + b; if (!plain.has(k)) { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; plain.set(k, t); } return plain.get(k); };
function paint(src) {
  const m = new THREE.MeshStandardNodeMaterial(), at = uv(), white = src.map ?? one(255, 255, 255), glowing = src.emissiveMap ?? one(0, 0, 0), relief = src.normalMap ?? one(128, 128, 255), surface = src.roughnessMap ?? src.metalnessMap ?? one(255, 160, 40);
  white.colorSpace = THREE.SRGBColorSpace; glowing.colorSpace = THREE.SRGBColorSpace; white.anisotropy = 8; relief.anisotropy = surface.anisotropy = 4;
  const time = uniform(0), hit = uniform(0), run = uniform(1), core = uniform(1), bright = uniform(1), burn = uniformArray(new Array(SPOTS).fill(0), 'float'), spot = uniformArray(Array.from({ length: SPOTS }, () => new THREE.Vector4(0, 1e6, 0, 1)), 'vec4'), p = positionGeometry;
  // How burnt this point is: near a broken part, or everywhere (table entry 0, which also marks the glowing core)
  let sum = burn.element(0); for (let i = 1; i < SPOTS; i++) { const c = spot.element(i); sum = max(sum, smoothstep(1.25, .6, length(p.sub(c.xyz)).div(c.w)).mul(burn.element(i))); }
  const burnt = varying(sum), heart = varying(smoothstep(1.35, .9, length(p.sub(spot.element(0).xyz)).div(spot.element(0).w))), c = texture(white, at).rgb.mul(vec3(src.color.r, src.color.g, src.color.b)), s = texture(surface, at);
  const facing = saturate(dot(normalView, positionViewDirection)), above = pow(dot(normalView, vec3(-.42, .72, .55)).mul(.5).add(.5), 2.2),
    fill = above.mul(mix(float(.26), float(.3), G.night)).mul(bright).add(hit.mul(facing)).mul(burnt.oneMinus());
  const soot = saturate(burnt.mul(1.35).sub(mx_noise_float(p.mul(1.9)).mul(.5).add(.25).mul(burnt.oneMinus()))).toVar(),
    ember = smoothstep(.3, .75, mx_noise_float(p.mul(2.2).add(vec3(0, time.mul(-.25), 0)))).mul(soot.mul(soot)).mul(sin(time.mul(3).add(p.y)).mul(.25).add(.75));
  const lamps = texture(glowing, at).rgb.mul(src.emissiveIntensity * Math.max(src.emissive.r, src.emissive.g, src.emissive.b)).mul(mix(run, core, heart)).mul(burnt.mul(.85).oneMinus());
  m.colorNode = vec4(c.mul(mix(float(1), float(.15), soot)), 1); m.roughnessNode = mix(s.g.mul(src.roughness), float(.92), soot); m.metalnessNode = s.b.mul(src.metalness).mul(soot.oneMinus());
  m.normalNode = normalMap(texture(relief, at), vec2(src.normalScale?.x ?? 1, src.normalScale?.y ?? 1)); m.side = THREE.DoubleSide;
  m.emissiveNode = c.mul(fill).add(lamps).add(G.rimColor.mul(pow(facing.oneMinus(), 3)).mul(.22)).add(vec3(2.6, .55, .08).mul(ember).mul(.38));
  return Object.assign(m, { name: 'boss', userData: { time, hit, run, core, bright, burn: burn.array, spot: spot.array } });
}

// ───────────────────────────── 3. effects ─────────────────────────────
const star = (R, r) => [...Array(10)].map((_, i) => { const a = i / 10 * TAU, l = i & 1 ? r : R; return [Math.sin(a) * l, Math.cos(a) * l]; });
const tiny = x => Math.max(1e-4, x);
function effects(D) {
  const k = new Kit(11), [r, l, warm, hot, way] = D.flame, back = way === 'back' ? [PI / 2, 0, 0] : undefined, orb = (bone, color, size, lamp = bone) => { k.bone(bone, null); k.on(bone); k.add('energy', color, orbShape(size), [0, 0, 0], { lamp }); };
  D.jets.forEach((_, i) => { k.bone('jet' + i, null); k.on('jet' + i); k.within([0, 0, 0], back, () => { k.add('energy', warm, flameShape(r, l), [0, 0, 0], { lamp: 'flame' }); k.add('energy', hot, flameShape(r * .55, l * .56), [0, 0, 0], { lamp: 'flame' }); }); });
  orb('coreFx', D.glow, 1); orb('charge', D.charge, 1); orb('muzzle', '#ffe0a0', 1); orb('breath', D.glow, 1); orb('podL', '#ff8a3c', .8, 'pods'); orb('podR', '#ff8a3c', .8, 'pods'); orb('fistFx', D.fist?.chain && D.fist.arm ? D.glow : '#ff7a3c', 1);
  for (const [n] of D.parts) k.bone('at_' + n, null);
  k.bone('stars', null); k.on('stars'); for (let i = 0; i < 6; i++) k.within([0, 0, 0], [0, i / 6 * TAU, 0], () => k.plate('glow', i & 1 ? '#ffd000' : '#ff5fb0', star(.32, .15), .12, [0, 0, -1.7], { c: .04, lamp: 'stars', tone: 0 }));
  if (D.fist) {
    k.bone('trail', null); k.on('trail'); k.add('energy', D.fist.ice ? '#5ad4ff' : warm, flameShape(.6, 4), [0, 0, 0], { lamp: 'trail' }); k.add('energy', '#fff0d0', flameShape(.34, 2.2), [0, 0, 0], { lamp: 'trail' });
    // a chain of links, or a tube of light, between the machine and its flying fist: one unit long, along -y
    k.bone('link', null); k.on('link'); if (D.fist.arm) { k.lathe('glow', D.fist.chain, [[.34, 0], [.34, -1]], [0, 0, 0], { sides: 12, lamp: 'link' }); k.lathe('energy', D.fist.chain, [[.75, 0], [.75, -1]], [0, 0, 0], { sides: 12, lamp: 'link' }); }
    else if (D.fist.chain) for (let i = 0; i < 20; i++) k.torus('metal', D.fist.chain, [0, -(i + .5) / 20, 0], .2, .07, { rot: i & 1 ? [0, 0, PI / 2] : [PI / 2, 0, 0], s: 1, sides: 10, tube: 5 });
    if (D.fist.ice) {      // a block of ice that grows around the fist and flies off
      k.bone('ice', null); k.on('ice'); const R = D.fist.r; for (let i = 0; i < 9; i++) { const a = i * 2.4, u = (i + .5) / 9 * 2 - 1, q = Math.sqrt(1 - u * u); k.box('glow', i % 3 ? '#38c8ff' : '#b8f4ff', [Math.cos(a) * q * R * .55, u * R * .6, Math.sin(a) * q * R * .55], [R * .95, R * .95, R * .95], { rot: [a, a * 1.7, u * 2], c: R * .14, lamp: 'ice', power: .5 }); }
      k.add('energy', '#3ab8ff', orbShape(R * 1.7), [0, 0, 0], { lamp: 'iceFx' });
    }
  }
  k.bone('chute', null); parachute(k, 'chute', ...D.chute); return new Rig(k);
}

// ───────────────────────────── 4. the boss ─────────────────────────────
const M = new THREE.Matrix4(), I = new THREE.Matrix4(), A = new V(), B = new V(), C = new V(), X = new V(), Y = new V(), Z = new V(), UP = new V(0, 1, 0), DOWN = new V(0, -1, 0), S1 = new V(), Q = new THREE.Quaternion(), P1 = new THREE.Quaternion(), P2 = new THREE.Quaternion(), E = new THREE.Euler();
// Put a bone at a place and turn given in the space of the whole scene
const put = (b, pos, q) => { const up = b.parent; up.updateWorldMatrix(false, false); M.copy(up.matrixWorld).invert(); b.position.copy(pos).applyMatrix4(M); up.getWorldQuaternion(P2).invert(); b.quaternion.copy(P2.multiply(q)); b.updateMatrixWorld(true); };

// A model with clips that fade into each other. find() takes names as they were before the loader took the dots out.
function actor(gltf) {
  // A copy, because one king sits in several bosses. It shares its triangles and pictures with the others.
  const root = THREE.cloneSkinned(gltf.scene), find = n => root.getObjectByName(n) ?? root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n)), mixer = new THREE.AnimationMixer(root), clips = {}, w = {}, mats = []; let tris = 0;
  root.traverse(o => { if (!o.isMesh) return; o.material = paint(o.material); mats.push(o.material.userData); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
  for (const c of gltf.animations) { const a = clips[c.name] = mixer.clipAction(c); a.play(); a.setEffectiveTimeScale(0); w[c.name] = +(c.name === 'idle'); a.setEffectiveWeight(w[c.name]); }
  const bones = []; root.traverse(o => { if (o.isBone) bones.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  // The game bends bones further than the clip does. The mixer only writes what changed since its last turn, so its own pose has to be put back first.
  const play = (goal, rate, dt) => { const k = 1 - Math.exp(-rate * dt); for (const n in clips) { w[n] += ((goal[n] ?? 0) - w[n]) * k; clips[n].setEffectiveWeight(w[n] < .003 ? 0 : w[n]); }
    for (const [o, p, q, s] of bones) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); } mixer.update(0); for (const [o, p, q, s] of bones) { p.copy(o.position); q.copy(o.quaternion); s.copy(o.scale); } };
  return { root, find, clips, w, mats, bones, play, tris, at: (n, u) => { const a = clips[n]; if (a) a.time = clamp(u, 0, .9999) * a.getClip().duration; }, loop: (n, dt, speed = 1) => { const a = clips[n]; if (a && w[n] > .003) a.time = (a.time + dt * speed) % a.getClip().duration; } };
}

export function createBossModel(kind, gltf, kingFile = null) {
  const D = BOSSES[kind], me = actor(gltf), rig = effects(D), { group, root, b } = rig, m = new Beats(), body = new THREE.Group(), mat = me.mats, has = n => me.find(n);
  body.rotation.y = PI; body.scale.setScalar(D.size); body.add(me.root); root.add(body); group.updateMatrixWorld(true);
  // Places in the file, as they are at rest
  const inBody = (o, out = new V()) => body.worldToLocal(o.getWorldPosition(out)), fixed = new THREE.Quaternion(), turn = o => o.getWorldQuaternion(fixed).invert().multiply(body.getWorldQuaternion(new THREE.Quaternion()));
  // Hang an effect on a place in the file. At rest it stands upright, whatever the turn of the bone there.
  const hang = (name, place, dy = 0, dz = 0) => { const o = has(place), f = b[name]; if (!o || !f) return; f.quaternion.copy(turn(o)); f.position.set(0, dy, dz).applyQuaternion(f.quaternion); o.add(f); };
  const mark = place => { const o = new THREE.Object3D(), h = has(place) ?? has('chest') ?? body; h.add(o); return o; };
  const parts = D.parts.map(([name, place, radius, weak = false]) => ({ name, object: mark(place), radius, weak })), core = D.parts.find(p => p[3]);
  const anchors = { mouth: mark('mouth'), cannon: mark(has('cannon') ? 'cannon' : 'mouth'), chest: mark('chest'), missilesL: mark('missilesL'), missilesR: mark('missilesR'), cockpit: mark(has('king') ? 'king' : 'mouth'), fist: mark(D.fist?.tip ?? (has('fist') ? 'fist' : D.parts.some(p => p[0] === 'fist') ? 'hit_armL' : 'mouth')) };
  // Burnt spots are measured where the paint is computed: in the space of the vertices, before the bones move them
  me.root.traverse(o => { if (!o.isSkinnedMesh) return; const u = o.material.userData, s = o.skeleton; I.copy(s.boneInverses[0]).invert(); M.copy(s.bones[0].matrixWorld).invert(); I.multiply(M); const unit = I.getMaxScaleOnAxis() * D.size;   // from the scene to the vertices
    D.parts.forEach(([, , radius, weak], i) => { A.setFromMatrixPosition(parts[i].object.matrixWorld).applyMatrix4(I); if (i + 1 < SPOTS) u.spot[i + 1].set(A.x, A.y, A.z, radius / D.size * unit); if (weak && D.parts[i] === core) u.spot[0].set(A.x, A.y, A.z, Math.max(.01, (D.core || radius / D.size) * unit)); }); });
  D.jets.forEach((n, i) => hang('jet' + i, n)); hang('coreFx', 'chest'); hang('charge', has('cannon') ? 'cannon' : 'mouth'); hang('muzzle', has('cannon') ? 'cannon' : 'mouth'); hang('breath', 'mouth'); hang('podL', 'missilesL'); hang('podR', 'missilesR'); D.parts.forEach(([n, place]) => hang('at_' + n, place));
  const smoke = D.parts.map(([n]) => [n, rig.emitter('at_' + n, [0, 0, 0], [0, 1, .3], 1.8, 3, 1)]), steam = ['L', 'R'].map(s => rig.emitter('at_' + D.parts[0][0], [s === 'L' ? 2 : -2, 1, 0], [s === 'L' ? .8 : -.8, .7, 0], 1.3, 5)), cold = rig.emitter('breath', [0, 0, 0], [0, -.1, 1], 1.7, 8); rig.finish(); for (const v of rig.fx.pos) v.w = 0;      // table entries nobody uses would puff steam at the middle of the boss, which a shark leaves behind
  const stars = b.stars, head = has(D.parts.find(p => p[0] === 'head')?.[1] ?? 'mouth'); { const h = inBody(head).y, top = new THREE.Box3().setFromObject(me.root), q = has('hit_head') ?? head; q.add(stars); stars.quaternion.copy(turn(q)); stars.position.set(0, 1.2, 0).applyQuaternion(stars.quaternion); }

  // ── the fist that flies: a hand cut free from its arm, a block of ice, or a whole arm that stretches
  const F = D.fist, lane = new V(), target = new V(); let hand = null;
  if (F?.bone) { const bone = has(F.bone), tip = has(F.tip); hand = { bone, reach: bone.worldToLocal(tip.getWorldPosition(new V())), rest: bone.getWorldQuaternion(new THREE.Quaternion()) }; hand.len = hand.reach.length(); cutFree(me.root, F.bone, hand); bone.add(b.trail); b.trail.quaternion.setFromUnitVectors(UP, A.copy(hand.reach).normalize()); hand.home = bone.parent; root.add(b.link); }
  if (F?.ice) { root.add(b.ice, b.trail); hand = { from: has(F.ice) }; }
  if (F?.arm) { const chain = F.arm.map(has), tip = has('hit_armL') ?? chain.at(-1), p = chain.map(o => o.getWorldPosition(new V())), end = p.at(-1).clone().add(A.copy(p.at(-1)).sub(p.at(-2))), far = [0]; [...p, end].forEach((v, i, a) => { if (i) far.push(far[i - 1] + v.distanceTo(a[i - 1])); });
    hand = { chain, far, axis: chain.map((o, i) => o.worldToLocal((p[i + 1] ?? end).clone()).normalize()), pos: chain.map(() => new V()), q: chain.map(() => new THREE.Quaternion()) }; root.add(b.link, b.trail); }
  const near = fly => lerp(1, .42, fly);      // the block of ice gets smaller on its way, or it would hide both heroes when it arrives; there it breaks (boss.js, punch)
  function reach(fly, t) {
    const on = fly > .002; if (b.link) b.link.scale.setScalar(1e-4); if (b.trail) b.trail.scale.setScalar(1e-4); hand?.show?.(on); if (!on || !hand) return;
    const goal = group.parent ? group.parent.localToWorld(A.copy(lane)) : A.copy(lane), along = B, unit = group.getWorldScale(S1).x * D.size;
    if (hand.reach) {
      const o = hand.bone, from = o.getWorldPosition(C); along.copy(goal).sub(from).normalize(); goal.addScaledVector(along, -hand.len * unit * .8); const stump = X.copy(from);
      P1.setFromUnitVectors(Y.copy(hand.reach).normalize().applyQuaternion(o.getWorldQuaternion(Q)), along).multiply(Q); Q.slerp(P1, Math.min(1, fly * 6)); put(o, Z.copy(from).lerp(goal, fly), Q); b.trail.scale.setScalar(tiny(step(fly, 0, .1))); link(stump, Z, unit * 1.3);
    } else if (hand.from) {
      const from = hand.from.getWorldPosition(C); along.copy(goal).sub(from).normalize(); Z.copy(from).lerp(goal, fly); M.copy(root.matrixWorld).invert(); b.ice.position.copy(Z).applyMatrix4(M); b.trail.position.copy(b.ice.position); b.trail.quaternion.setFromUnitVectors(UP, Y.copy(along).transformDirection(M)); b.trail.scale.setScalar(tiny(2 * D.size * v.ice * near(fly)));
    } else {
      const { chain, far, axis, pos, q } = hand, base = chain[0].getWorldPosition(C), all = far.at(-1); along.copy(goal).sub(base); const span = along.length(); along.divideScalar(span); X.set(-along.z, 0, along.x).normalize();
      chain.forEach((o, i) => { o.getWorldPosition(pos[i]); o.getWorldQuaternion(q[i]); });
      chain.forEach((o, i) => { const u = far[i] / all, bow = Math.sin(u * PI) * span * .16 * (1 - fly) * Math.min(1, fly * 4); pos[i].lerp(Z.copy(base).addScaledVector(along, span * u * .96).addScaledVector(UP, bow), i ? fly : 0);
        P1.setFromUnitVectors(Y.copy(axis[i]).applyQuaternion(q[i]), along).multiply(q[i]); q[i].slerp(P1, Math.min(1, fly * 3)); put(o, pos[i], q[i]); const long = lerp(1, clamp(span / (all * unit) * .75, 1, 3.4), fly); o.scale.setScalar(1); stretch(o, axis[i], long, i); });
      link(base, pos.at(-1), unit);
    }
  }
  // Longer along the arm only. The next bone must not inherit it, so it is taken out again there.
  const strain = []; function stretch(o, a, k, i) { const big = lerp(1, k, .35 + .4 * i / (hand.chain.length - 1)); o.scale.setScalar(big / (strain[i - 1] ?? 1)); strain[i] = big; o.updateMatrixWorld(true); }
  function link(a, c, wide) { M.copy(root.matrixWorld).invert(); const o = b.link, l = Y.copy(c).sub(a).length(), s = M.getMaxScaleOnAxis(); if (l < .3) return; o.position.copy(a).applyMatrix4(M); o.quaternion.setFromUnitVectors(DOWN, Y.normalize().transformDirection(M)); o.scale.set(wide * s, l * s, wide * s); }

  // ── the king in his seat, and under his parachute
  for (const u of mat) u.bright.value = D.fill ?? 1;
  const seat = has('king'), king = kingFile && actor(kingFile), kg = king && new THREE.Group(), tall = 3.9, kingSize = D.king ?? (seat ? 1 : 3.2 / D.size / 2), seatTurn = seat ? turn(seat) : new THREE.Quaternion(), skirt = king ? king.bones.map(q => q[0]).filter(o => /^kleg/.test(o.name)) : []; let out = false, ka = 'idle';
  if (king) kg.add(king.root); const chuteSize = kingSize * tall * D.size / 2.7, from = new V();
  function sit() { out = false; b.chute.scale.setScalar(1e-4); if (!king) return; kg.scale.setScalar(kingSize); kg.position.set(0, D.seat ?? 0, 0); if (seat) { seat.add(kg); kg.quaternion.copy(seatTurn); kg.position.applyQuaternion(seatTurn); } else { root.add(kg); kg.visible = false; } }
  function bail(e, t) {
    if (e <= 0) { if (out) sit(); return; }
    if (!out) { out = true; (seat ?? anchors.chest).getWorldPosition(from); group.parent?.worldToLocal(from); if (king) { root.add(kg); kg.visible = true; kg.scale.setScalar(kingSize * D.size); } }
    const open = step(e, .2, .34); A.copy(from); A.x += Math.sin(e * 5) * 2.5 * open; A.y += 12 * ease.outCubic(seg(e, 0, .3)) - 5 * seg(e, .3, 1); group.updateMatrix(); root.updateMatrix(); M.copy(group.matrix).multiply(root.matrix).invert(); A.applyMatrix4(M);
    P1.copy(group.quaternion).multiply(root.quaternion).invert(); if (king) { kg.position.copy(A); kg.quaternion.copy(P1).multiply(Q.setFromEuler(E.set(0, (1 - open) * e * 24, Math.sin(e * 14) * .22 * open))); }
    b.chute.position.copy(A); b.chute.quaternion.copy(P1).multiply(Q.setFromEuler(E.set(0, 0, Math.sin(e * 14 - .5) * .15))); b.chute.scale.set(open, .4 + .6 * open, open).multiplyScalar(open > .01 ? chuteSize : 1e-4); if (b.chute.scale.x < 1e-4) b.chute.scale.setScalar(1e-4);
  }

  // ── swimming along the path of the game: every bone of the spine takes the place on the path that belongs to it
  let spine = null; if (D.path) { const box = new THREE.Box3().setFromObject(me.root), nose = body.worldToLocal(new V(0, 0, box.min.z)).z; me.root.updateMatrixWorld(true);
    spine = D.path.spine.map(has).map(o => { const r = new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(o.matrixWorld), z = r.elements[14]; r.elements[14] = 0; return { o, z: nose - z, rest: r, back: o.matrix.clone().invert(), want: new THREE.Matrix4(), own: new THREE.Matrix4(), way: new V() }; }); }
  const N = 56, pts = Array.from({ length: N + 1 }, () => new V()), len = new Float32Array(N + 1), J = new V(), G1 = new THREE.Matrix4(), BEND = .27; let roll = 0;
  function swim(s, t, dt) {
    if (!s.path) return; for (let i = 0; i <= N; i++) { s.path(i / N, pts[i]); len[i] = i ? len[i - 1] + pts[i].distanceTo(pts[i - 1]) : 0; }
    const gs = group.scale.x * D.size, to = (d, out) => { let i = 1; while (i < N && len[i] < d) i++; const a = (d - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1]); return out.copy(pts[i - 1]).lerp(pts[i], a); };
    X.copy(pts[0]).sub(to(6 * gs, A)).normalize(); Y.copy(to(8 * gs, B)).sub(to(14 * gs, C)).normalize(); roll = damp(roll, clamp((X.x - Y.x) * 1.4, -.7, .7), 3, dt);
    // From the nose backwards, piece by piece. The front turns to the players when he aims, the rest follows the path, and no joint bends further than its armour covers.
    const last = spine.length - 1, joint = J.copy(pts[0]), face = C.copy(target).sub(pts[0]).normalize(); G1.identity(); if (group.parent) G1.copy(group.parent.matrixWorld);
    spine.forEach((p, i) => {
      const z0 = i ? p.z : 0, z1 = i < last ? spine[i + 1].z : p.z + 1, mid = (z0 + z1) / 2 * gs, way = p.way; way.copy(to(Math.max(0, mid - gs), A)).sub(to(mid + gs, B)).normalize();
      if (!i) way.lerp(face, .8 * aimed).normalize(); else { const w = spine[i - 1].way, a = way.angleTo(w); if (a > BEND) { P1.setFromUnitVectors(w, way); Q.identity().slerp(P1, BEND / a); way.copy(w).applyQuaternion(Q); } }
      X.crossVectors(UP, way).normalize(); Y.crossVectors(way, X); Q.setFromRotationMatrix(M.makeBasis(X, Y, way)).multiply(P1.setFromAxisAngle(Z.set(0, 0, 1), -roll * Math.exp(-p.z * .05)));
      A.copy(joint); if (!i) A.addScaledVector(way, -p.z * gs); joint.addScaledVector(way, -(z1 - z0) * gs); p.want.compose(A, Q, S1.setScalar(gs));           // place and turn of this piece, in the space of the boss's parent
      p.own.copy(p.back).multiply(p.o.matrix).setPosition(0, 0, 0); p.o.parent.updateWorldMatrix(false, false); M.copy(p.o.parent.matrixWorld).invert().multiply(G1).multiply(p.want).multiply(p.rest).multiply(p.own).decompose(p.o.position, p.o.quaternion, p.o.scale); p.o.updateMatrix(); p.o.updateWorldMatrix(false, false);
    });
  }

  const look = D.look.map(([n, k]) => [has(n), k]).filter(x => x[0]), idle = { action: 'idle', k: 0 }, v = { yaw: 0, pitch: 0, core: 1, charge: 0, fist: 0, pods: 0, mouth: 0, thrust: .7, stars: 0, run: 1, ice: 0, open: 0 }, f = {}; let aimed = 0, fire = 0;
  const turnBy = (o, yaw, pitch) => { o.parent.getWorldQuaternion(P2); body.getWorldQuaternion(P1); Q.copy(P2).invert().multiply(P1); o.quaternion.premultiply(P1.setFromAxisAngle(X.set(0, 1, 0).applyQuaternion(Q), yaw)).premultiply(P1.setFromAxisAngle(X.set(1, 0, 0).applyQuaternion(Q), pitch)); };

  function update(dt, s = idle) {
    dt = Math.min(dt, .1); const a = s.action ?? 'idle', k = clamp(s.k ?? 0), t = rig.t + dt, hp = s.hp ?? 1, br = s.broken ?? NONE, night = s.night ?? 0; m.tick(dt, a, k, s);
    if (m.fresh) { lane.copy(s.target ?? ZERO); if (a === 'intro') { rig.repair(); for (const u of mat) u.burn.fill(0); sit(); } } target.copy(s.target ?? ZERO);
    // ── the clips. While he aims, the first moments of the coming attack are mixed in, so that every attack can be told by its start.
    const next = s.next ?? 'fire', goal = a === 'aim' && me.clips[next] ? { aim: .4, [next]: .6 } : { [me.clips[a] ? a : 'idle']: 1 }, cut = D.hold?.[a]; let u = k; if (cut) u = k < cut[0] ? k : k < cut[1] ? cut[0] : lerp(cut[0], 1, (k - cut[1]) / (1 - cut[1]));
    if (a === 'aim') me.at(next, .2 * ease.outCubic(k)); if (a !== 'idle') me.at(a, u); me.loop('idle', dt); me.play(goal, m.last === 'idle' ? 6 : 11, dt);
    root.position.set(m.jx, m.jy, 0); group.updateMatrixWorld(true);
    // ── turning to the players
    rig.local(target, A); v.yaw = damp(v.yaw, clamp(Math.atan2(-A.x, -A.z), -.6, .6), 5, dt); v.pitch = damp(v.pitch, clamp(Math.atan2(A.y - 3, Math.hypot(A.x, A.z)), -.4, .4), 5, dt); const still = a === 'stagger' || a === 'defeat' ? 0 : 1; for (const [o, share] of look) turnBy(o, v.yaw * share * still, -v.pitch * share * still);
    aimed = damp(aimed, a === 'laser' || a === 'fire' || a === 'aim' ? 1 : a === 'punch' ? 1 - seg(k, .6, .8) : .25, 4, dt); if (spine) swim(s, t, dt);
    // ── what every attack looks like
    Object.assign(f, { core: .85 + .15 * Math.sin(t * 2.6), coreFx: .12, charge: 0, muzzle: 0, breath: 0, pods: 0, fist: 0, fly: 0, thrust: .7, dizzy: 0, run: 1, ice: 0, hiss: Math.max(0, Math.sin(t * .8) - .8) * 3, cold: 0, shake: 0, dead: 0, eject: 0 });
    const beat = .5 + .5 * Math.sin(t * 26), mouthy = kind === 'yeti' || kind === 'shark';
    if (a === 'aim') { f.shake = .04; if (next === 'fire') f.charge = k; if (next === 'laser') { f.core = 1 + k; f.coreFx = .3 + .7 * k; f.breath = mouthy ? k * .6 : 0; } if (next === 'missiles') f.pods = k * (.6 + .4 * beat); if (next === 'punch') { f.fist = k; f.ice = k * .5; } }
    if (a === 'intro') { f.run = step(k, .28, .5) * (k < .5 && beat > .7 ? .3 : 1); f.core = step(k, .3, .55); f.thrust = 1; f.shake = .22 * hump(k, .58, .66, .84, .94); f.breath = mouthy ? .5 * hump(k, .58, .66, .84, .94) : 0; f.hiss = hump(k, .4, .5, .6, .8); }
    if (a === 'fire') { f.charge = (1 - m.kick) * (1 - step(k, .9, 1)); f.muzzle = m.kick; root.position.z += m.kick * .5; f.shake = m.kick * .05; }
    if (a === 'missiles') { f.pods = 1 - step(k, .85, 1) + m.kick * .6; f.hiss = .8; f.shake = .05; }
    if (a === 'punch') { f.fly = F ? k < .55 ? step(k, .42, .55) ** 2 : k < .66 ? 1 : 1 - ease.inOut(seg(k, .66, .92)) : 0; f.fist = hump(k, 0, .4, .56, .8); f.ice = k < .56 ? step(k, .02, .4) : 0; f.thrust = kind === 'penguin' || kind === 'shark' ? 1 + hump(k, .3, .45, .7, .85) * .8 : .7; }
    if (a === 'laser') { const load = seg(k, 0, .34), on = k > .34 && k < .95 ? 1 : 0; f.core = 1.2 + load + on * .8; f.coreFx = on ? 1.25 + beat * .2 : load * (.7 + .3 * beat); f.breath = mouthy ? f.coreFx : 0; f.shake = on * .12 + load * .05; f.hiss = on; f.cold = mouthy && on ? 1 : 0; }
    if (a === 'stagger') { const w = hump(k, .04, .1, .8, .95); f.dizzy = w; f.core = 1 + w * (.7 + .7 * beat); f.coreFx = w * (.6 + .4 * beat); f.run = 1 - w * (beat > .55 ? .6 : .1); f.thrust = .35; f.hiss = w; }
    if (a === 'defeat') { const fit = 1 - step(k, .4, .6); f.dead = Math.max(k, .001); f.eject = seg(k, .5, 1); f.core = fit * (.6 + 1.2 * beat); f.coreFx = fit * .9; f.run = fit * (beat > .5 ? 1 : .1); f.dizzy = fit; f.thrust = fit * (.5 + .4 * Math.sin(t * 19)); f.shake = .5 * fit; f.hiss = 1; }
    if (hp < .35 && !f.dead) { f.run *= Math.sin(t * 13) + Math.sin(t * 29) > -1 ? 1 : .15; f.hiss += .25; } if (br.cannon) f.charge *= .3; if (br.fist) f.fist *= .4;
    m.shiver(dt, t, f.shake, s.hurt ?? 0); group.updateMatrixWorld(true); reach(f.fly, t);
    // ── lights
    const L = (n, x) => rig.setLamp(n, x), size = (n, x) => b[n]?.scale.setScalar(tiny(x)), R0 = D.core || 1; v.thrust = damp(v.thrust, f.thrust, 6, dt); v.ice = f.ice < v.ice - .5 ? f.ice : damp(v.ice, f.ice, 14, dt); v.stars = damp(v.stars, f.dizzy, 7, dt);
    L('flame', .5 * Math.min(1.4, v.thrust)); const lick = Math.max(.01, v.thrust * (1 + Math.sin(t * 47) * .08 + Math.sin(t * 31) * .06)); D.jets.forEach((_, i) => b['jet' + i].scale.set(1, spine ? 1 : lick, spine ? lick : 1));
    L('coreFx', f.coreFx * .6); size('coreFx', D.core * (.95 + f.coreFx * .42)); L('charge', f.charge * .8); size('charge', f.charge * R0 * (.7 + Math.sin(t * 31) * .06)); L('muzzle', f.muzzle); size('muzzle', f.muzzle * R0 * 1.1); L('breath', f.breath * .6); size('breath', f.breath * R0 * 1.1 || 0); L('pods', f.pods); size('podL', br.missilesL ? 0 : f.pods * R0 * .55); size('podR', br.missilesR ? 0 : f.pods * R0 * .55);
    L('fistFx', f.fist * .6); if (F) { const g = anchors.fist.getWorldPosition(A); M.copy(root.matrixWorld).invert(); b.fistFx.position.copy(g.applyMatrix4(M)); } size('fistFx', F ? f.fist * R0 * D.size * (.8 + .1 * beat) : 0);
    L('trail', .8); L('link', .8); L('stars', 1); size('stars', v.stars); stars.rotateOnAxis(UP, dt * 4); if (b.ice) { L('ice', .8); L('iceFx', v.ice * .3); if (f.fly < .002) { M.copy(root.matrixWorld).invert(); b.ice.position.copy(hand.from.getWorldPosition(A).applyMatrix4(M)); } b.ice.scale.setScalar(tiny(v.ice * D.size * near(f.fly))); }
    // ── wear
    fire = damp(fire, smooth(.5, 0, hp) * .25 + (f.dead ? step(k, .3, .8) * .45 : 0), 3, dt);
    for (const mt of mat) { mt.time.value = t; mt.hit.value = (s.hurt ?? 0) ** 2 * .35; mt.run.value = f.run * (1 + night * .2); mt.core.value = f.core; mt.burn[0] = fire; parts.forEach((p, i) => { if (i + 1 < SPOTS) mt.burn[i + 1] = damp(mt.burn[i + 1], br[p.name] ? p.name === 'head' ? .55 : .95 : 0, 4, dt); }); }
    for (const [n, e] of smoke) { const on = br[n] ? 1 : 0; e.power = damp(e.power, on || f.dead && (n === 'chest' || n === 'head') && k > .2 ? .8 : 0, 2, dt); e.spark = on || f.dead && f.dead < .7 ? 1 : 0; }
    for (const e of steam) e.power = damp(e.power, clamp(f.hiss) * .7, f.hiss > e.power ? 9 : 2, dt); cold.power = damp(cold.power, f.cold * .9, 6, dt);
    // ── the king
    bail(f.eject, t); if (king) { let [clip, speed] = ACTING[a] ?? ACTING.idle; if (a === 'idle' && Math.sin(t * .55) > .6) clip = 'laugh'; if (a === 'stagger' && k > .45) clip = 'panic'; if (clip !== ka) { ka = clip; if (clip === 'shock' || clip === 'cheer') king.at(clip, 0); } for (const n in king.clips) if (n === 'shock' || n === 'cheer') { const c = king.clips[n]; if (n === ka) c.time = Math.min(c.time + dt * speed, c.getClip().duration * .999); } else king.loop(n, dt, speed); king.play({ [ka]: 1 }, 9, dt); if (!out && seat) for (const o of skirt) o.scale.multiplyScalar(.55); for (const mt of king.mats) { mt.time.value = t; mt.run.value = 1; } }
    rig.settle(dt, s, f.dead);
  }
  sit();
  update(0, idle); return { group, parts, anchors, update, tris: me.tris + rig.tris + (king?.tris ?? 0) };
}

// Splits the hand off the arm: a second mesh that hangs on the hand's bone alone. It is only seen while the hand flies.
function cutFree(root, name, hand) {
  const swaps = []; root.traverse(o => {
    if (!o.isSkinnedMesh) return; const g = o.geometry, ix = g.index.array, j = o.skeleton.bones.findIndex(b => b === hand.bone), si = g.attributes.skinIndex, sw = g.attributes.skinWeight; if (j < 0) return; const mine = i => { let w = 0; for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === j) w += sw.getComponent(i, c); return w; };
    const arm = [], fist = []; for (let i = 0; i < ix.length; i += 3) (mine(ix[i]) + mine(ix[i + 1]) + mine(ix[i + 2]) > 1.5 ? fist : arm).push(ix[i], ix[i + 1], ix[i + 2]); if (!fist.length) return;
    const all = g.index, rest = new THREE.BufferAttribute(new ix.constructor(arm), 1), h = new THREE.BufferGeometry(); for (const n in g.attributes) h.setAttribute(n, g.attributes[n]); const n = si.count, a = new Uint16Array(n * 4), w = new Float32Array(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = j; w[i * 4] = 1; } h.setAttribute('skinIndex', new THREE.BufferAttribute(a, 4)); h.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4)); h.setIndex(new THREE.BufferAttribute(new ix.constructor(fist), 1));
    const body = new THREE.BufferGeometry(); for (const q in g.attributes) body.setAttribute(q, g.attributes[q]); body.setIndex(rest);
    // what is left of the wrist stays with the arm
    const up = o.skeleton.bones.indexOf(hand.bone.parent), stay = new Uint16Array(n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const q = si.getComponent(i, c); stay[i * 4 + c] = q === j && up >= 0 ? up : q; } body.setAttribute('skinIndex', new THREE.BufferAttribute(stay, 4));
    const two = [body, h].map(q => { const x = new THREE.SkinnedMesh(q, o.material); x.bind(o.skeleton, o.bindMatrix); x.castShadow = x.receiveShadow = true; x.frustumCulled = false; x.visible = false; o.parent.add(x); return x; }); swaps.push([o, two]);
  });
  hand.show = on => { for (const [o, two] of swaps) { o.visible = !on; for (const x of two) x.visible = on; } };
}
