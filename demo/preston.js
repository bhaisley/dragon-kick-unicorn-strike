// Preston and the dragon.
//   &view=game|rear|rear34|front|front34|side|top|under|head|face|back|wing|states|karate|rider   (&cam=px,py,pz,tx,ty,tz,fov for a free camera)
//   &state=fly|left|right|up|down|boost|fire|leap|strike|flip|charge|release|bubble|cheer|lobby|hurt   &pup shows a stand-in corgi   &mount=1e6bd0 &outfit=.. &hair=.. &skin=..
import { createPreston } from '../src/heroes/preston.js';
const BASE = { vx: 0, vy: 0, boost: false, firing: false, karate: -1, karateStage: 'leap', special: -1, specialStage: 'charge', hurt: 0, bubble: false, cheer: false, mode: 'fly', night: 0 };
const STATES = {
  fly: {}, left: { vx: -1 }, right: { vx: 1 }, up: { vy: 1 }, down: { vy: -1 }, boost: { boost: true }, fire: { firing: true }, leap: { karate: .2, karateStage: 'leap' }, strike: { karate: .5, karateStage: 'strike' }, flip: { karate: .8, karateStage: 'back' },
  charge: { special: .8, specialStage: 'charge' }, release: { special: .3, specialStage: 'release' }, bubble: { bubble: true }, cheer: { cheer: true }, lobby: { mode: 'lobby' }, hurt: { hurt: .6 },
};
const VIEWS = {
  game: [0, 1.5, 13, 0, 0, -20, 60], rear: [0, 1.9, 6.4, 0, .35, 0, 40], rear34: [2.7, 2.1, 4.6, 0, .4, -.2, 44], front: [0, .9, -6.4, 0, .45, 0, 40], front34: [3.1, 1.2, -4.6, 0, .4, -.2, 44], side: [6.2, .8, -.1, 0, .35, .1, 40], top: [0, 7, .6, 0, 0, 0, 42], under: [2.4, -2.8, -3.4, 0, 0, 0, 46],
  head: [1.2, 1.35, -3.2, 0, .95, -1.3, 32], face: [.45, 1.75, -2.1, 0, 1.4, -.5, 26], back: [.7, 1.9, 1.8, 0, 1.0, -.4, 40], wing: [2, 2.4, 3, 1.3, .6, 0, 40], rider: [1.2, .7, -2.6, 0, .1, 0, 34], riderback: [1, .8, 2.6, 0, .1, 0, 34],
};
export default async stage => {
  const { THREE, scene, params } = stage, night = params.get('sky') === 'night' ? 1 : 0, list = [];
  const add = (state, x = 0, y = 0) => { const t0 = performance.now(), p = createPreston(); p.group.position.set(x, y, 0); scene.add(p.group); list.push({ p, s: { ...BASE, ...STATES[state], night } }); console.log(`[preston ${Math.round(performance.now() - t0)} ms, ${p.stats.triangles} triangles, ${p.stats.meshes} meshes]`); return p; };
  const alone = p => { p.group.children[0].visible = false; p.group.add(p.rider); };          // the way the game borrows the rider for karate
  let time = 0; stage.tick = dt => { time += dt; for (const { p, s } of list) { s.time = time; p.update(dt, s); } };
  stage.set = (view, state, cam) => {
    const e = list[0]; e.s = { ...BASE, ...STATES[state], night }; if (/^rider/.test(view)) alone(e.p); else { e.p.group.children[0].visible = true; e.p.saddle.add(e.p.rider); }
    stage.look(...(cam ?? params.get('cam'))?.split(',').map(Number) ?? VIEWS[view]);
  };
  const view = params.get('view') ?? 'rear34', state = params.get('state') ?? 'fly';
  if (view === 'states') { (params.get('list') ?? 'left,right,boost,fire,charge,release,bubble,cheer').split(',').forEach((n, i) => add(n, (i % 4 - 1.5) * 5.2, 1.9 - Math.floor(i / 4) * 3.9)); stage.look(0, 2.5, params.has('front') ? -15 : 15, 0, .3, 0, 44); }
  else if (view === 'karate') { ['leap', 'strike', 'flip'].forEach((n, i) => alone(add(n, (i - 1) * 1.7))); const a = +(params.get('a') ?? .6); stage.look(Math.sin(a) * 4, .8, Math.cos(a) * 4, 0, .15, 0, 42); }
  else {
    const p = add(state); stage.set(view, state); const look = {}; for (const k of ['mount', 'outfit', 'hair', 'skin']) if (params.has(k)) look[k] = '#' + params.get(k); p.setLook(look);
    if (params.has('pup')) p.pupSeat.add(new THREE.Mesh(new THREE.CapsuleGeometry(.16, .3, 6, 16).translate(0, .3, 0), new THREE.MeshStandardNodeMaterial({ color: '#cc9955' })));
  }
  return { update: dt => stage.tick(dt) };
};
