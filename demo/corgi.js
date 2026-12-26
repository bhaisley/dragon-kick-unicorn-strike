// ?view=turn (both pups from four sides) | modes (every mode, front and back) | face | back | game | attack    &mode=ride|fly|attack|happy  &thrust=0..1
import { createCorgi } from '../src/heroes/corgi.js';
import { CONFIG } from '../src/config.js';
const MODES = ['ride', 'fly', 'attack', 'happy'];
export default async s => {
  const get = (k, d) => s.params.get(k) ?? d, view = get('view', 'turn'), mode = get('mode', 'fly'), t0 = performance.now(), { blue, red } = CONFIG.pups, list = [], mounts = [];
  const add = (pup, x, y, z, turn, m = mode) => { const c = createCorgi(pup); c.group.position.set(x, y, z); c.group.rotation.y = turn; s.scene.add(c.group); list.push([c, m]); return c; };
  if (view === 'turn') { [Math.PI + .5, 1.45, .55, -.12].forEach((a, i) => { add(blue, i * .95 - 1.42, .42, 0, a); add(red, i * .95 - 1.42, -.42, 0, a); }); s.look(0, 1.5, 7.2, 0, .06, 0, 14.5); }
  else if (view === 'modes') { MODES.forEach((m, i) => { add(blue, i * .95 - 1.42, .42, 0, Math.PI + .3, m); add(red, i * .95 - 1.42, -.42, 0, .3, m); }); s.look(0, 1.5, 7.2, 0, .06, 0, 14.5); }
  else if (view === 'face') { add(blue, -.36, 0, 0, Math.PI + .25); add(red, .36, 0, 0, Math.PI - .25); s.look(0, .4, 3, 0, .16, 0, 17); }
  else if (view === 'back') { add(blue, -.4, 0, 0, .3); add(red, .4, 0, 0, -.3); s.look(0, 1.1, 2.6, 0, .12, 0, 20); }
  else if (view === 'game') { add(blue, -2, .4, 0, 0, 'ride'); add(red, 2, .4, 0, 0, 'ride'); add(blue, -1, 0, -3, 0, 'attack'); add(red, 1, 0, -3, 0, 'fly'); s.look(0, 1.5, 10, 0, .3, 0, 40); }
  else if (view === 'mount') {                                                                // on the real mounts, from the game camera
    const { createYuki } = await import('../src/heroes/yuki.js'), { createPreston } = await import('../src/heroes/preston.js'), near = get('near', '');
    [[createYuki, blue, -2.7], [createPreston, red, 2.7]].forEach(([make, pup, x]) => { const h = make(); h.saddle.add(h.rider); h.group.position.x = x; s.scene.add(h.group); mounts.push(h); const c = add(pup, 0, 0, 0, 0, get('mode', 'ride')); h.pupSeat.add(c.group); });
    if (near) s.look(near === 'blue' ? -1.4 : 4, 1.7, 3.4, near === 'blue' ? -2.7 : 2.7, .6, .3, 34); else s.look(0, 1.5, 11, 0, .2, 0, 45);
  }
  else { add(blue, -.8, 0, 0, Math.PI - .7, 'attack'); add(red, .8, 0, 0, .7, 'attack'); s.look(0, .8, 4, 0, 0, 0, 24); }
  let tris = 0, meshes = 0; list.at(-1)[0].group.traverse(o => { if (o.isMesh) { meshes++; tris += o.geometry.index.count / 3; } }); console.log(`[corgi ${Math.round(performance.now() - t0)} ms, ${tris} triangles, ${meshes} meshes]`);
  return { update(dt, t) { for (const h of mounts) h.update(dt, { time: t, vx: 0, vy: 0, boost: 0, firing: false, karate: -1, special: -1, hurt: 0, mode: 'fly', night: s.G.night.value }); for (const [c, m] of list) c.update(dt, { time: t, mode: m, thrust: +get('thrust', m === 'ride' ? 0 : .8), night: s.G.night.value }); } };
};
