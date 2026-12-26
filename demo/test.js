import { Sculpt } from '../src/lib/sculpt.js'; import { pbr, glow } from '../src/lib/materials.js';
export default async s => {
  const { THREE, scene } = s; let t0 = performance.now();
  const k = new Sculpt({ res: .04, blend: .15 }); k.bone('body', null).bone('head', 'body', 0, .3, -.8);
  k.ball('body', [0, 0, 0], [.4, .38, .8], { color: '#fff' }); k.limb('body', [0, .1, -.6], [0, .7, -1], .24, .16, { color: '#fff' }); k.ball('head', [0, .8, -1.15], [.2, .2, .3], { color: '#ffc0dd' });
  k.mirror(x => { k.limb('body', [.22 * x, -.2, -.5], [.24 * x, -.8, -.6], .13, .09); k.limb('body', [.22 * x, -.2, .5], [.24 * x, -.8, .6], .14, .09); });
  const m = k.build(pbr('hide', { vertexColors: true })); scene.add(m); console.log('[sculpt ' + Math.round(performance.now() - t0) + 'ms ' + m.geometry.attributes.position.count + ' verts]');
  const kinds = ['metal', 'gold', 'paint', 'scales', 'rock', 'crystal', 'panel', 'fabric']; kinds.forEach((n, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(.45, 48, 32), pbr(n, { color: ['#99a', '#ffc24a', '#e33', '#c33', '#987', '#8cf', '#889', '#36c'][i] })); b.position.set(-3 + i * .95, -1.7, 1.5); b.castShadow = b.receiveShadow = true; scene.add(b); });
  const g = new THREE.Mesh(new THREE.SphereGeometry(.2, 24, 16), glow('#ff3aa8', 6)); g.position.set(1.4, .8, 0); scene.add(g);
  s.look(0, 1.2, 7, 0, -.4, 0, 40); return { update(d, t) { m.bones.head.rotation.y = Math.sin(t) * .5; g.position.x = 1.4 + Math.sin(t * 3); } };
};
