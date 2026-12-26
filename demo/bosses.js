// Look at the bosses.
//   ?view=mech|serpent &action=idle &k=.5 &cam=front|close|... or x,y,z,tx,ty,tz,fov &hp=1 &broken=chest,head &hurt=0 &parts
//   &sheet=idle:0:front;aim:.8:close;...   draws many states into one picture (action:k:camera[:hp[:broken]])
// Without &k the action loops.
import { createMegaMech, createSerpent } from '../src/enemies/bosses.js';
import { texturesReady } from '../src/lib/materials.js';

const CAMS = {
  front: [0, 1.5, 36, 0, 1.5, 0, 40], close: [4, 8, 19, 0, 5.8, 0, 40], left: [-24, 4, 24, 0, 1.5, 0, 40], right: [24, 4, 24, 0, 1.5, 0, 40],
  back: [16, 7, -30, 0, 2.5, 0, 40], low: [8, -8, 26, 0, 3, 0, 45],
  face: [2, 9.5, 10, 0, 8, 0, 40], arm: [-12, 3, 15, -7, 1, 3, 40], game: [0, 1.5, 63, 0, 1.5, 0, 60], wide: [0, 3, 50, 0, 3, 0, 45],
  head: [4, 4, 22, 0, 2, 5, 40],
  side: [26, 6, 14, 0, 2, 0, 40],
};
const numbers = t => t.split(',').map(Number), names = t => Object.fromEntries((t ?? '').split(',').filter(Boolean).map(n => [n, true]));

export default async stage => {
  const { THREE, scene, engine, params: q } = stage, serpent = q.get('view') === 'serpent', t0 = performance.now(),
    boss = serpent ? createSerpent() : createMegaMech();
  console.log(`[boss ${boss.tris} tris, ${Math.round(performance.now() - t0)} ms]`);
  const rig = new THREE.Group(); scene.add(rig); rig.add(boss.group); if (!serpent) boss.group.rotation.y = Math.PI;
  // &game: placed, scaled and seen as in the real game
  const inGame = q.has('game'), size = +(q.get('scale') ?? (serpent ? 1 : 1.55));
  if (inGame) {
    rig.position.z = 0; boss.group.scale.setScalar(size); if (!serpent) boss.group.position.set(0, 3 - size * 5.2, -50);
    CAMS.front = [0, 1.5, 13, 0, 1, -30, 60];
    stage.sunCenter.set(0, 0, -45); stage.sun.shadow.camera.far = 400;
  }
  stage.sunDir.set(.45, .7, .6); const look = c => stage.look(...(CAMS[c] ?? numbers(c)));
  if (q.has('parts')) for (const p of boss.parts) p.object.add(new THREE.Mesh(new THREE.SphereGeometry(p.radius, 16, 12), new THREE.MeshBasicMaterial({ color: p.weak ? '#fa0' : '#0af', wireframe: true })));
  if (q.has('anchors')) for (const a of Object.values(boss.anchors)) a.add(new THREE.Mesh(new THREE.SphereGeometry(.25, 12, 8), new THREE.MeshBasicMaterial({ color: '#f0f', depthTest: false })));

  const route = t => (u, o) => {
    const d = t * 17 + 60 - u * 58 * size, w = d / 15;
    return o.set(Math.sin(w * .62) * 21, Math.sin(w * .93 + 1) * 8 + 1.5, -46 + Math.cos(w * .47) * 13 - u * 14);
  };
  const swim = t => (u, out) => {
    const e = Math.min(1, u * 3.2), a = u * 7.4 + .4;
    return out.set(Math.sin(a - t * .5) * 15 * e + Math.sin(t * .4) * 2, 1 + Math.sin(u * 9 + 2.2 - t * .7) * 6 * e, 8 - u * 22);
  };
  const s = { time: 0, action: 'idle', k: 0, target: new THREE.Vector3(...numbers(q.get('target') ?? (inGame ? '4,0,0' : '3,0,45'))),
    hurt: +(q.get('hurt') ?? 0),
    hp: +(q.get('hp') ?? 1), broken: names(q.get('broken')), next: q.get('next') ?? undefined, night: q.get('sky') === 'night' ? 1 : 0 };
  const tick = dt => { s.time += dt; if (serpent) s.path = (inGame ? route : swim)(s.time); boss.update(dt, s); }, len = +(q.get('len') ?? 3);
  // Idle for a moment, then play the action from the start up to k.
  const play = (action, k) => {
    s.action = 'idle'; s.k = 0; for (let i = 0; i < 45; i++) tick(1 / 30); s.action = action;
    for (let t = 0; t < k * len; t += 1 / 30) { s.k = t / len; tick(1 / 30); }
    s.k = k; tick(1 / 60);
  };

  if (q.has('sheet')) {
    await texturesReady();
    const tiles = q.get('sheet').split(';').filter(Boolean), cols = +(q.get('cols') ?? Math.ceil(Math.sqrt(tiles.length))),
      rows = Math.ceil(tiles.length / cols),
      W = Math.floor(innerWidth / cols), H = Math.floor(innerHeight / rows);
    const out = Object.assign(document.createElement('canvas'),
      { width: innerWidth, height: innerHeight, style: 'position:fixed;inset:0;width:100vw;height:100vh;background:#111' }), g = out.getContext('2d');
    document.body.append(out); engine.resize(W, H); g.font = '13px sans-serif';
    for (const [i, tile] of tiles.entries()) {
      const [action, k = 0, cam = 'front', hp = 1, broken = ''] = tile.split(':'); s.hp = +hp; s.broken = names(broken); play(action, +k); look(cam);
      for (let f = +(q.get('n') ?? 7); f--;) {
        engine.aimSun(stage.sunCenter, stage.sunDir); engine.render(1e-4); if (f) await new Promise(r => requestAnimationFrame(r));
      }
      g.drawImage(engine.renderer.domElement, i % cols * W, Math.floor(i / cols) * H, W, H); g.fillStyle = '#fff';
      g.fillText(`${action} ${k}${hp < 1 ? ' hp ' + hp : ''} ${broken}`, i % cols * W + 6, Math.floor(i / cols) * H + 16);
    }
    return {};
  }
  look(q.get('cam') ?? 'front'); const action = q.get('action') ?? 'idle';
  if (q.has('k')) { play(action, +q.get('k')); return { update: dt => boss.update(dt, s) }; }
  return { update(dt, t) { s.action = action; s.k = (t / len) % 1; tick(dt); } };
};
