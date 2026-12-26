// ?view=close|far|ring
import { createPickups } from '../src/heroes/picks.js';
export default async s => {
  const picks = createPickups(), list = [], view = s.params.get('view') ?? 'close', put = (kind, x, y, z) => { const p = picks.make(kind); p.object.position.set(x, y, z); s.scene.add(p.object); list.push(p); };
  if (view === 'close') { put('star', -3.2, 0, 0); put('heart', 0, 0, 0); put('gem', 3.2, 0, 0); put('ring', 0, 2, -12); s.look(0, .6, 9, 0, .3, 0, 38); }
  else if (view === 'ring') { put('ring', 0, 0, 0); s.look(3, 1, 9, 0, 0, 0, 55); }
  else { ['star', 'heart', 'gem', 'star', 'star'].forEach((k, i) => put(k, -9 + i * 4.5, 0, -60)); put('ring', 14, 3, -60); put('ring', -8, 5, -30); put('star', -6, -3, -30); put('heart', 0, -3, -30); put('gem', 6, -3, -30); s.look(0, 1.5, 13, 0, 1, -40, 60); }
  let tris = 0; for (const p of list) p.object.traverse(o => { if (o.isMesh) tris += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; }); console.log(`[picks ${tris} triangles]`);
  return { update(dt, t) { for (const p of list) p.update(dt, t); } };
};
