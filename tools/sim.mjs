// Plays whole missions without graphics, with simple bots as players, to check the rules and the difficulty.
// node tools/sim.mjs [runs] [only, like 'space hard']
import { registerHooks } from 'module';
const MK = `(names)=>{const group=new T.Group(),anchors={},parts=[];for(const [n,x,y,w] of names){const o=new T.Object3D();o.position.set(x,y,-2);group.add(o);parts.push({name:n,object:o,radius:w?2.4:3,weak:!!w});}for(const [i,n] of ['cannon','fist','chest','missilesL','missilesR','mouth','cockpit'].entries()){const o=new T.Object3D();o.position.set(i-3,3,-3);group.add(o);anchors[n]=o;}return{group,parts,anchors,update(){}}}`;
const FAKE = {
  robots: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const R={drone:.9,watcher:1.1,spinner:1,jelly:1.1,saucer:1.3,bird:1,crab:1.3,mech:2.4}; const mk=t=>{const group=new T.Group(),muzzle=new T.Object3D(),feet=new T.Object3D();group.add(muzzle,feet);muzzle.position.z=-1;return{group,radius:R[t]??1,anchors:{muzzle,feet},update(){}}}; export const createEnemy=mk, createAlien=()=>mk('a');`,
  models: `export { createEnemy as createRobot } from '/robots.js'; export const bossModel = () => null;`,
  bosses: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const mk=(names)=>{const group=new T.Group(),anchors={},parts=[];for(const [n,x,y,w] of names){const o=new T.Object3D();o.position.set(x,y,-2);group.add(o);parts.push({name:n,object:o,radius:w?2.4:3,weak:!!w});}for(const [i,n] of ['cannon','fist','chest','missilesL','missilesR','mouth','cockpit'].entries()){const o=new T.Object3D();o.position.set(i-3,3,-3);group.add(o);anchors[n]=o;}return{group,parts,anchors,update(){}}}; export const createMegaMech=()=>mk([['cannonArm',-7,0,0],['fistArm',7,0,0],['reactor',0,1,1],['cockpit',0,6,1]]), createSerpent=()=>mk([['head',0,0,1],['body',3,0,0],['tail',6,0,0]]);`,
  penguin: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const mk=${MK}; export const createPenguin=()=>mk([['chest',0,-1,1],['head',0,5,0],['cannon',-5,0,0],['flipper',5,0,0]]);`,
  yeti: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const mk=${MK}; export const createYeti=()=>mk([['chest',0,0,1],['head',0,5,0],['cannon',-7,-2,0],['fist',7,-2,0],['missilesL',5,7,0],['missilesR',-5,7,0]]);`,
  shark: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const mk=${MK}; export const createShark=()=>mk([['head',0,0,0],['core1',2,0,1],['core2',4,0,1],['core3',6,0,1]]);`,
  mothership: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; const mk=${MK}; export const createMothership=()=>mk([['chest',0,0,1],['head',0,4,0],['cannon',-8,2,0],['fist',8,2,0],['missilesL',9,6,0],['missilesR',-9,6,0]]);`,
  picks: `import * as T from '${new URL('../vendor/three.js', import.meta.url)}'; export const createPickups=()=>({make(){return{object:new T.Group(),update(){}}}});`,
};
globalThis.self ??= globalThis;
registerHooks({ resolve(s, c, n) { for (const k in FAKE) if (s.endsWith(`/${k}.js`)) return { url: 'fake:' + k, shortCircuit: true, format: 'module' }; return n(s, c); }, load(u, c, n) { return u.startsWith('fake:') ? { format: 'module', source: FAKE[u.slice(5)], shortCircuit: true } : n(u, c); } });
const T = await import('../vendor/three.js'), { Rail } = await import('../src/lib/rail.js'), { Game } = await import('../src/game/game.js'), { bot, SKILL } = await import('./bot.js');

const log = [], any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : any(), apply: () => any() });
const node = () => new T.Object3D();
const hero = y => { const group = node(), saddle = node(), rider = node(), pupSeat = node(), anchors = {}; for (const k of ['muzzle', 'mouth', 'handL', 'handR', 'tail']) { anchors[k] = node(); anchors[k].position.set(0, .5, -1.5); group.add(anchors[k]); } group.add(saddle, pupSeat); saddle.add(rider); saddle.position.y = 1; pupSeat.position.set(0, 1, .7); return { group, saddle, rider, pupSeat, anchors, radius: 1, setLook() {}, update() {} }; };
const pup = () => { const group = node(), jetL = node(), jetR = node(); group.add(jetL, jetR); return { group, anchors: { jetL, jetR }, update() {} }; };

function play(mission, level, mode, skills, verbose) {
  const rail = new Rail(1), rig = new T.Group(), say = []; let g; const hs = {};
  const fx = { bolts: { spawn: (style, p, v) => ({ style, pos: p.clone(), vel: v.clone(), size: 1, alive: true }), kill(h) { h.alive = false; } }, rainbowBeam: () => ({ set() {} }), fireball: () => ({ set() {} }), enemyLaser: () => ({ set() {} }), shield: () => ({ set() {} }), warnLane: () => ({ set() {} }), ribbon: () => ({ setActive() {}, dispose() {} }), jet: () => ({ set() {} }) };
  for (const k of ['update', 'burst', 'explode', 'shock', 'flash', 'pop', 'speedLines', 'target']) fx[k] = () => {};
  const engine = { split: false, setSplit(v) { this.split = v; }, views: [0, 1].map(() => ({ camera: new T.PerspectiveCamera(60, 1.7, .1, 900) })), aimSun() {}, post: { flash: { value: 0 }, flashColor: { value: new T.Color() } } };
  const world = { update() {}, setMission() {}, setTime() {}, night: 0, sunDir: new T.Vector3(0, 1, 0) };
  const audio = new Proxy({}, { get: () => () => {} }), ui = new Proxy({ announce: t => say.push(`${g.playT.toFixed(0)}s ${t}`) }, { get: (t, k) => t[k] ?? (() => {}) });
  const input = { playing: false, rumble() {}, device: () => 'pad', read: id => bot(g, hs[id], skills[id] ?? skills.any) };
  g = new Game({ engine, world, rail, rig, fx, audio, ui, input, models: { yuki: hero(), preston: hero(), pupBlue: pup(), pupRed: pup() }, settings: { autoYuki: true } }); Object.assign(hs, g.heroes);
  g.start({ mode, hero: 'preston', mission, level }); let cont = 0, max = 0, hurt = 0, t = 0; const secs = []; let sec = -1; const hit = g.heroes.yuki.constructor.prototype.hit; for (const h of g.both) h.hit = function (n) { const r = hit.call(this, n); if (r) hurt++; return r; };
  while (g.screen !== 'win' && t < 60 * 60 * 20) { g.update(1 / 60); t++; max = Math.max(max, g.shots.filter(s => !s.ours).length); if (g.section !== sec) { sec = g.section; secs.push(+g.playT.toFixed(0)); } if (g.screen === 'over') { cont++; if (!g.resume()) break; } for (const h of g.both) if (!Number.isFinite(h.pos.x + h.pos.y + h.special)) throw new Error('bad number'); }
  if (verbose) console.log(say.join('\n'));
  return { win: g.screen === 'win', time: +g.playT.toFixed(0), sections: secs.join('/'), continues: cont, hurt, falls: g.falls, maxOrbs: max, score: g.score, stars: g.stars, kills: g.kills, lives: g.both.map(h => h.lives).join('+') };
}
const n = +process.argv[2] || 3, rows = [];
const only = process.argv[3] ? new RegExp(process.argv[3]) : /./;
for (const [mission, level, mode, skills, name] of [['day', 'easy', 'coop', { yuki: SKILL.child4, preston: SKILL.child8 }, 'kids'], ['day', 'normal', 'coop', { yuki: SKILL.child4, preston: SKILL.child8 }, 'kids'], ['day', 'normal', 'solo', { any: SKILL.child8 }, 'child8'], ['day', 'easy', 'solo', { any: SKILL.child4 }, 'child4'], ['day', 'hard', 'solo', { any: SKILL.adult }, 'adult'], ['night', 'normal', 'coop', { yuki: SKILL.child4, preston: SKILL.child8 }, 'kids'], ['night', 'normal', 'solo', { any: SKILL.child8 }, 'child8'], ['night', 'hard', 'solo', { any: SKILL.adult }, 'adult'], ...['ice', 'space'].flatMap(m => [[m, 'easy', 'coop', { yuki: SKILL.child4, preston: SKILL.child8 }, 'kids'], [m, 'normal', 'coop', { yuki: SKILL.child4, preston: SKILL.child8 }, 'kids'], [m, 'normal', 'solo', { any: SKILL.child8 }, 'child8'], [m, 'hard', 'solo', { any: SKILL.adult }, 'adult']])]) if (only.test(mission + ' ' + level + ' ' + mode)) for (let i = 0; i < n; i++) rows.push({ mission, level, mode, name, ...play(mission, level, mode, skills) });
console.table(rows);
