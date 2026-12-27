// A room where bosses can be looked at again and again without reloading the page (see tools/bosslab.mjs).
//   await LAB('penguin', 'idle:0:front;punch:.6:front')      tiles: action:k:camera[:hp[:broken]]
import { texturesReady } from '../src/lib/materials.js';
const CAMS = {
  front: [0, 1.5, 36, 0, 1.5, 0, 40], close: [4, 6, 19, 0, 4, 0, 40], left: [-24, 4, 24, 0, 1.5, 0, 40], right: [24, 4, 24, 0, 1.5, 0, 40], back: [16, 7, -30, 0, 2.5, 0, 40],
  low: [8, -8, 26, 0, 3, 0, 45], game: [0, 1.5, 63, 0, 1.5, 0, 60], wide: [0, 3, 50, 0, 3, 0, 45], side: [34, 5, 4, 0, 2, 0, 40],
};
const FILES = { mech: ['bosses', 'createMegaMech'], serpent: ['bosses', 'createSerpent'], penguin: ['penguin', 'createPenguin'], yeti: ['yeti', 'createYeti'], shark: ['shark', 'createShark'], mothership: ['mothership', 'createMothership'] };
const PATHS = new Set(['serpent', 'shark']); let n = 0;
export default async stage => {
  const { THREE, scene, engine, G } = stage, rig = new THREE.Group(); scene.add(rig); stage.sunDir.set(.45, .7, .6);
  const swim = t => (u, out) => { const e = Math.min(1, u * 3.2), a = u * 7.4 + .4; return out.set(Math.sin(a - t * .5) * 12 * e + Math.sin(t * .4) * 2, 1 + Math.sin(u * 9 + 2.2 - t * .7) * 5 * e, 8 - u * 26); };
  globalThis.LAB = async (kind, sheet, { cols, parts = false, anchors = false, night = 0, target = [3, 0, 45], next } = {}) => {
    const [file, make] = FILES[kind], t0 = performance.now(), boss = (await import(`../src/enemies/${file}.js?v=${++n}`))[make](), built = Math.round(performance.now() - t0);
    rig.add(boss.group); const path = PATHS.has(kind); if (!path) boss.group.rotation.y = Math.PI; G.night.value = night;
    if (parts) for (const p of boss.parts) p.object.add(new THREE.Mesh(new THREE.SphereGeometry(p.radius, 16, 12), new THREE.MeshBasicMaterial({ color: p.weak ? '#fa0' : '#0af', wireframe: true })));
    if (anchors) for (const a of Object.values(boss.anchors)) a.add(new THREE.Mesh(new THREE.SphereGeometry(.35, 12, 8), new THREE.MeshBasicMaterial({ color: '#f0f', depthTest: false })));
    const s = { time: 0, action: 'idle', k: 0, target: new THREE.Vector3(...target), hurt: 0, hp: 1, broken: {}, next, night }, len = 3;
    const tick = dt => { s.time += dt; if (path) s.path = swim(s.time); boss.update(dt, s); };
    await texturesReady(); const tiles = sheet.split(';').filter(Boolean); cols ??= Math.ceil(Math.sqrt(tiles.length)); const rows = Math.ceil(tiles.length / cols), W = Math.floor(innerWidth / cols), H = Math.floor(innerHeight / rows);
    document.querySelectorAll('.sheet').forEach(c => c.remove());
    const out = Object.assign(document.createElement('canvas'), { className: 'sheet', width: innerWidth, height: innerHeight, style: 'position:fixed;inset:0;width:100vw;height:100vh;background:#111' }), g = out.getContext('2d', { willReadFrequently: true });
    document.body.append(out); g.fillStyle = '#111'; g.fillRect(0, 0, out.width, out.height); engine.resize(W, H); g.font = '13px sans-serif';
    for (const [i, tile] of tiles.entries()) {
      const [action, k = 0, cam = 'front', hp = 1, broken = ''] = tile.split(':'); s.hp = +hp; s.broken = Object.fromEntries(broken.split(',').filter(Boolean).map(b => [b, true])); s.shots = undefined;
      s.action = 'idle'; s.k = 0; for (let j = 0; j < 45; j++) tick(1 / 30); s.action = action; for (let t = 0; t < k * len; t += 1 / 30) { s.k = t / len; tick(1 / 30); } s.k = +k; tick(1 / 60);
      stage.look(...(CAMS[cam] ?? cam.split(',').map(Number)));
      for (let f = 6; f--;) { engine.aimSun(stage.sunCenter, stage.sunDir); engine.render(1e-4); if (f) await new Promise(r => requestAnimationFrame(r)); }
      g.drawImage(engine.renderer.domElement, i % cols * W, Math.floor(i / cols) * H, W, H); await new Promise(r => requestAnimationFrame(r)); g.fillStyle = '#fff'; g.fillText(`${action} ${k}${hp < 1 ? ' hp ' + hp : ''} ${broken}`, i % cols * W + 6, Math.floor(i / cols) * H + 16);
    }
    rig.remove(boss.group); globalThis.SHEET = out.toDataURL('image/png'); return { tris: Math.round(boss.tris), built, parts: boss.parts.map(p => p.name + (p.weak ? '*' : '')), anchors: Object.keys(boss.anchors), seconds: ((performance.now() - t0) / 1000).toFixed(1) };
  };
  return {};
};
