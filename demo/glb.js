// A finished 3D model beside the one built in code: &file=preston &clips=ride,attack &t=... (view=close for the face)
import { createPreston } from '../src/heroes/preston.js';
export default async stage => {
  const { THREE, scene, params } = stage, file = params.get('file') ?? 'preston', g = await new THREE.GLTFLoader().loadAsync(`../assets/models/${file}.glb`), clips = (params.get('clips') ?? 'stand,ride,attack,kick,special,cheer').split(','), mixers = [];
  const w = 1.5, x0 = -(clips.length) / 2 * w; g.scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  clips.forEach((name, i) => { const o = THREE.cloneSkinned ? THREE.cloneSkinned(g.scene) : i ? null : g.scene; if (!o) return; o.position.set(x0 + (i + 1) * w, .68, 0); o.rotation.y = params.has('back') ? 0 : Math.PI; scene.add(o); const m = new THREE.AnimationMixer(o); m.clipAction(g.animations.find(a => a.name === name)).play(); mixers.push(m); });
  const p = createPreston(); p.group.children[0].visible = false; p.group.add(p.rider); p.group.position.set(x0, .55, 0); if (params.has('back')) p.group.rotation.y = Math.PI; scene.add(p.group); let t = 0;
  if (params.get('view') === 'close') stage.look(x0 + w * .5, .9, -2.6, x0 + w * .5, .85, 0, 40); else stage.look(0, 1.0, -5.2, 0, .68, 0, 36);
  return { update(dt) { t += dt; for (const m of mixers) m.update(dt); p.update(dt, { vx: 0, vy: 0, karate: -1, special: -1, specialStage: 'charge', mode: 'fly', time: t, night: 0, hurt: 0 }); } };
};
