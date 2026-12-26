// The world by itself: ?demo=world&bare&s=400&tod=.25
// Options: seed, mission, yaw (degrees), look (pitch), cam=x,y,z, fov, dummy, fly (metres per second, with &live or &move), sky (cloud picture width)
import { Rail } from '../src/lib/rail.js'; import { createWorld } from '../src/world/world.js'; import { pbr } from '../src/lib/materials.js';
export default async st => {
  const { THREE, engine, scene, camera, params } = st, rail = new Rail(+(params.get('seed') ?? 0)), t0 = performance.now(), world = await createWorld({ engine, rail, skySize: +(params.get('sky') ?? 1024) });
  if (params.has('mission')) world.setMission(params.get('mission'), rail.seed);
  const rig = new THREE.Group(), f = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, move = params.has('move') || params.has('live'); let s = 0, clock = 0; scene.add(rig); rig.add(camera);
  if (params.has('dummy')) for (const x of [-4, 4]) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(.6, 1.8, 8, 20).rotateX(Math.PI / 2), pbr('paint', { color: x < 0 ? '#f0d0e4' : '#c22a2a' })); m.position.x = x; m.castShadow = m.receiveShadow = true; rig.add(m); }
  const place = dt => { rail.frame(s, f); rig.position.copy(f.pos); rig.quaternion.copy(f.quat); rig.updateMatrixWorld(true); world.update(dt, { time: clock, s, rigPos: rig.position, rigQuat: rig.quaternion, speed: 26 }); };
  const goTo = window.goTo = q => {                              // jump to any place and time (also used from the console)
    const num = (k, d) => +(q.get(k) ?? params.get(k) ?? d), c = (q.get('cam') ?? params.get('cam') ?? '0,1.5,13').split(',').map(Number); s = num('s', 60); world.setTime(num('tod', .25)); world.ready(s);
    camera.position.set(...c); camera.rotation.set(num('look', 0) * Math.PI / 180, num('yaw', 0) * Math.PI / 180, 0, 'YXZ'); camera.fov = num('fov', 60); camera.updateProjectionMatrix(); place(1);
  };
  window.flyBy = (metres, dt) => { s += metres; clock += dt; place(dt); };
  goTo(params); st.sunDir = world.sunDir; st.sunCenter = rig.position; window.world = world; console.log(`[world ${Math.round(performance.now() - t0)}ms]`);
  return { update(dt, t) { clock = t; if (move) s += dt * +(params.get('fly') ?? 26); place(dt); } };
};
