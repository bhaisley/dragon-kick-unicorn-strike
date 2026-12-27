// All small enemies. ?type=drone|...|watcher|alien  &view=front|back|side|top|low|face|states  &charge= &hp= &hurt= &vx= &tumble
// Without a type: the whole line-up, or &view=game for what the player sees at playing distance.
import { createAlien, ENEMY_TYPES } from '../src/enemies/robots.js';
import { addRobot, createRobot as createEnemy } from '../src/enemies/models.js';
export default async stage => {
  const { scene, params, THREE } = stage, type = params.get('type'), view = params.get('view') ?? 'front', list = [], t0 = performance.now(), BASE = { charge: 0, hurt: 0, hp: 1, tumble: false, vx: 0, vy: 0 };
  addRobot('watcher', await new THREE.GLTFLoader().setMeshoptDecoder(THREE.MeshoptDecoder).loadAsync('../assets/models/watcher.glb'));
  const put = (kind, x, y, z, s = {}, ry = 0) => { const e = kind.startsWith('alien') ? createAlien(kind.slice(6) || undefined) : createEnemy(kind); e.group.position.set(x, y, z); e.group.rotation.y = ry; scene.add(e.group); list.push([e, { ...BASE, ...s }]); return e; };
  const num = (k, d) => +(params.get(k) ?? d);
  const state = { charge: num('charge', 0), hp: num('hp', 1), hurt: num('hurt', 0), tumble: params.has('tumble'), vx: num('vx', 0), vy: num('vy', 0) };
  if (type && view === 'states') {
    const w = type === 'mech' ? 4.8 : 5.8; [{}, { charge: .45 }, { charge: 1 }, { hurt: .7, hp: .7 }, { hp: .25 }, { tumble: true }].forEach((s, i) => put(type, (i % 3 - 1) * w, (i < 3 ? .5 : -.5) * (w + .4), 0, s)); stage.look(0, 0, -w * 4.2, 0, 0, 0, 38);
  } else if (type) {
    put(type, 0, 0, 0, state); const d = num('d', type === 'mech' ? 8.5 : 7.5), a = { front: [-.25, .12], back: [Math.PI - .5, .3], side: [HALF, .1], top: [-.4, .9], low: [-.3, -.35], face: [0, 0] }[view] ?? [num('ry', 0), num('rx', 0)];
    stage.look(Math.sin(a[0]) * Math.cos(a[1]) * d, Math.sin(a[1]) * d + num('y', 0), -Math.cos(a[0]) * Math.cos(a[1]) * d, 0, num('y', 0), 0, num('fov', 38));
  } else if (view === 'game') { // what the player sees: chase camera, enemies ahead turned to face it
    ENEMY_TYPES.forEach((k, i) => { put(k, (i - 2.5) * 6, (i % 2) * 5 - 2, -18 - (i % 3) * 5, { charge: i % 3 === 1 ? .7 : 0 }, Math.PI); put(k, (i - 2.5) * 7, 7 - (i % 2) * 3, -38, {}, Math.PI); }); put('alien green', 4, 2, -14, {}, Math.PI); stage.look(0, 1.5, 13, 0, 1, -20, 60);
  } else {
    [['drone', -7.2, 2.6], ['spinner', -2.2, 2.6], ['jelly', 2.4, 2.6], ['bird', -6.6, -2.7], ['crab', -.6, -2.9], ['mech', 5.6, -.4], ['alien green', 9.2, 1.8], ['alien purple', 9.2, -2.4]].forEach(([k, x, y]) => put(k, -x, y, 0, state)); stage.look(0, 0, -19, 0, 0, 0, 36);
  }
  stage.sunDir.set(-.5, .7, -.55); let tris = 0; scene.traverse(o => { if (o.isSkinnedMesh && o.geometry.index) tris += o.geometry.index.count / 3; });
  const per = {}; for (const [e] of list) if (e.type) per[e.type] = e.group.children[0].children.filter(o => o.isSkinnedMesh).map(o => o.geometry.index.count / 3).join('+'); console.log(`[built in ${Math.round(performance.now() - t0)} ms, triangles ${JSON.stringify(per)} total ${tris}]`);
  return { update(dt, t) { for (const [e, s] of list) { s.time = t; e.update(dt, s); } } };
};
const HALF = Math.PI / 2;
