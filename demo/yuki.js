// Yuki and the unicorn. view: back | front | side | top | lobby | face | uface | game; state: fly | bank | fire | leap | strike | back | charge | release | bubble | cheer | boost | lobby
import { createYuki } from '../src/heroes/yuki.js';
const VIEWS = {
  back: [1.9, 1.9, 5.2, 0, .3, 0, 36], game: [0, 1.5, 9.5, 0, .2, 0, 50], front: [-2.6, .7, -5.4, 0, .15, -.1, 40], side: [-6, .6, .2, 0, .2, .1, 42], top: [0, 6.5, 2.5, 0, 0, .1, 42],
  face: [.62, 1.32, -1.25, .02, 1.13, 0, 34], uface: [-.75, 1.35, -3.1, .05, 1.0, -.9, 30], eyes: [.05, 1.2, -1.1, .05, 1.13, 0, 24], lobby: [0, 1.0, -5.4, 0, .3, 0, 36], close: [1.1, 1.5, 2.6, 0, .75, 0, 40], kick: [2.6, 2.3, 1.9, .1, 1.45, -.2, 36], karate: [-2.3, 2.4, 8.2, -2.3, 1.15, 0, 44], sheet: [0, 3.2, 17, 0, .2, 0, 40],
};
export const STATE = {
  fly: {}, bank: { vx: 1 }, climb: { vy: 1 }, dive: { vy: -1 }, fire: { firing: true }, boost: { boost: 1 }, leap: { karate: .15, karateStage: 'leap' }, strike: { karate: .5, karateStage: 'strike' }, back: { karate: .85, karateStage: 'back' },
  charge: { special: .7, specialStage: 'charge' }, release: { special: .7, specialStage: 'release' }, bubble: { bubble: true }, cheer: { cheer: true }, lobby: { mode: 'lobby' }, hurt: { hurt: 1 },
};
export default async s => {
  const t0 = performance.now(), view = s.params.get('view') ?? 'back', names = (s.params.get('state') ?? 'fly').split(','), night = s.params.get('sky') === 'night' ? 1 : 0, heroes = [];
  names.forEach((n, i) => { const h = createYuki(), g = i - (names.length - 1) / 2; h.group.position.set(names.length > 1 ? (i % 4 - 1.5) * (view === 'karate' ? 2.3 : 4.6) - (view === 'karate' ? 1.15 : 0) : 0, names.length > 4 ? (i < 4 ? 1.7 : -1.9) : 0, 0); h.group.rotation.y = +(s.params.get('yaw') ?? 0); s.scene.add(h.group); if (/leap|strike|back/.test(n) && view !== 'saddle') h.rider.position.y += .75; heroes.push([h, STATE[n]]); });
  let tris = 0, meshes = 0; const mats = new Set(); heroes[0][0].group.traverse(o => { if (o.isMesh) { meshes++; tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; mats.add(o.material); } });
  console.log(`[yuki ${Math.round(performance.now() - t0)} ms, ${tris} triangles, ${meshes} meshes, ${mats.size} materials]`);
  if (s.params.has('count')) heroes[0][0].group.traverse(o => { if (o.isMesh && o.geometry.index?.count > 2100) console.log('[' + (o.geometry.index.count / 3) + ' ' + o.material.userData.kind + ' verts ' + o.geometry.attributes.position.count + ' under ' + o.parent.name + ']'); });
  if (VIEWS[view]) s.look(...VIEWS[view]); globalThis.hero = heroes[0][0];
  return { update(dt, t) { for (const [h, st] of heroes) h.update(dt, { time: t, vx: 0, vy: 0, karate: -1, special: -1, hurt: 0, mode: 'fly', night, ...st }); } };
};
