// Every effect by name: ?demo=fx&fx=rainbow&t=1.2   Extra: &view=game|side|close|front, &size=2, &style=orb, &every=1.5
// &world&bare shows it in the real world, flying along the rail: &s=400 (where), &tod=.25 (time of day)
import { createFX } from '../src/fx/fx.js';
import { pbr, glow } from '../src/lib/materials.js';
import { v3 } from '../src/lib/util.js';

const VIEWS = { game: [0, 1.5, 13, 0, 0, -20, 60], side: [26, 6, -12, 0, 0, -14, 55], close: [4, 2, 6, 0, 0, -3, 45], front: [6, 2, -34, 0, 0, 0, 50], near: [0, 1, 9, 0, 0, 0, 50] };

export default async stage => {
  const { THREE, scene, camera, params } = stage, get = (k, d) => params.get(k) ?? d, name = get('fx', 'rainbow'), size = +get('size', 0);
  const rig = new THREE.Group(); scene.add(rig); const fx = createFX({ scene, rig, camera }), at = [];
  if (get('quality')) fx.setQuality(+get('quality')); stage.fx = fx;
  stage.look(...VIEWS[get('view', 'game')]);

  // stand-ins for scale: a hero mount at the origin and a robot in the distance
  const hero = new THREE.Group(), mat = pbr('paint', { color: '#d9d9e4' }), part = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
  hero.add(part(new THREE.CapsuleGeometry(.45, 1.7, 6, 16).rotateX(Math.PI / 2), mat, 0, 0, 0), part(new THREE.SphereGeometry(.36, 24, 16), mat, 0, .75, -1.35), part(new THREE.CapsuleGeometry(.26, .5, 6, 12), pbr('fabric', { color: '#e0449a' }), 0, .85, .1));
  const robot = new THREE.Group(); robot.add(part(new THREE.SphereGeometry(1, 32, 24), pbr('panel', { color: '#7f8aa3' }), 0, 0, 0), part(new THREE.SphereGeometry(.4, 24, 16), glow('#ff4a2a', 4), 0, .1, .75)); robot.position.set(3, 1, -26);
  const show = (h, r) => { if (h && !params.has('nohero')) rig.add(hero); if (r) rig.add(robot); };
  let run = () => {};

  const EFFECTS = {
    rainbow() { show(1, 1); const b = fx.rainbowBeam(), from = v3(0, .8, -1.9), to = v3(3, 1, -60), d = v3(); run = (dt, t) => b.set(t > .05 && t < +get('stop', 99), from, d.subVectors(to, from), 62, Math.min(1, t * 1.6)); },
    fireball() {
      show(1, 1); const f = fx.fireball(), p = v3(), mode = get('mode', 'charge');
      run = (dt, t) => { if (mode === 'charge') { const k = Math.min(1, t / 1.5); p.set(0, 1.9, -1.7); f.set(true, p, size || .25 + k * .75, k); } else if (mode === 'big') { p.set(0, 0, -8); f.set(true, p, size || 3, 1); } else { p.set(1 + t * 2, 1, -6 - t * 26); f.set(true, p, size || 2.6, 1); } };
    },
    explode() { const s = get('style', 'robot'), n = +get('every', 1.6), p = v3(+get('x', 0), +get('y', 1), +get('z', -20)); let next = .1; show(0, 0); run = (dt, t) => { if (t >= next) { next += n; fx.explode(p, size || 2, s); } }; },
    boss() { const p = v3(0, 0, -42); let next = .1; run = (dt, t) => { if (t >= next) { next += 5; fx.explode(p, size || 7, 'boss'); } }; },
    bursts() { const kinds = ['sparkle', 'star', 'heart', 'ember', 'spark', 'smoke', 'plasma', 'confetti', 'gear', 'bubble', 'rainbow', 'feather']; let next = .1; run = (dt, t) => { if (t >= next) { next += +get('every', 1.2); kinds.forEach((k, i) => fx.burst(k, v3((i % 4 - 1.5) * 5.5, (1 - Math.floor(i / 4)) * 4.4, -4), { count: 22 })); } }; },
    burst() { let next = .1; const o = { count: +get('count', 24) }; if (size) o.size = size; run = (dt, t) => { if (t >= next) { next += 1.2; fx.burst(get('kind', 'star'), v3(0, 0, -2), o); } }; },
    pop() { const w = [['POW!', '#ff3fae'], ['KICK!', '#2ea8ff'], ['HI-YA!', '#ff8a1c']]; let next = .1; show(0, 1); run = (dt, t) => { if (t >= next) { next += 1; w.forEach(([s, c], i) => fx.pop(v3((i - 1) * 7, 1, -8 - i * 8), s, c)); } }; },
    bolts() {
      show(1, 1); const styles = get('style') ? [get('style')] : ['magic', 'tech', 'missile', 'orb', 'laser']; let next = .1;
      run = (dt, t) => { if (t >= next) { next += .28; styles.forEach((s, i) => { const foe = s === 'orb' || s === 'laser', x = (i - (styles.length - 1) / 2) * 3.4, spd = { magic: 46, tech: 70, missile: 24, orb: 15, laser: 60 }[s]; fx.bolts.spawn(s, foe ? v3(x, 1.5, -36) : v3(x, 0, -2), v3(foe ? 0 : .02 * spd * -x, foe ? -.5 : 1, foe ? spd : -spd)); }); } };
    },
    ribbon() { show(1); const objs = ['rainbow', 'fire', 'plasma', 'jet'].map((s, i) => { const o = new THREE.Object3D(); rig.add(o); const r = fx.ribbon(o, { style: s, width: [1.5, 1.1, .9, .5][i], length: +get('len', 9) }); r.setActive(true); return o; }); run = (dt, t) => objs.forEach((o, i) => o.position.set((i - 1.5) * 4 + Math.sin(t * 3 + i) * 1.4, Math.cos(t * 4 + i) * 1.2, -3)); },
    jet() { show(1); const j = ['#5fd0ff', '#ff8a2a', '#ff5cc0', '#8dff6a'].map((c, i) => { const o = new THREE.Object3D(); o.position.set((i - 1.5) * 2.6, 0, -1); rig.add(o); return fx.jet(o, { color: c, size: .3 + i * .1 }); }); run = (dt, t) => j.forEach((x, i) => x.set(.55 + .45 * Math.sin(t * 2 + i))); },
    laser() { show(1, 1); const l = fx.enemyLaser(), a = v3(), b = v3(); run = (dt, t) => { const k = t % 3; a.copy(robot.position); b.set(-4 + k * 2, 0, 0); l.set(k < 2.6, a, b, k / 1.5); }; },
    lane() { show(1); const l = fx.warnLane(), p = v3(1, 0, -1); run = (dt, t) => l.set(t % 1.6 < 1.3, p, (t % 1.6) / 1.3); },
    shield() { show(1); const s = fx.shield(hero, 2.1), s2 = fx.shield(robot, 2); rig.add(robot); robot.position.set(5, 1, -3); run = (dt, t) => { s.set(t > .1 && t < +get('stop', 99), .55); s2.set(t > .3, .9); }; },
    speed() { show(1, 1); run = () => fx.speedLines(+get('power', 1)); },
    target() { show(0, 1); const p = v3(-5, 0, -20), r2 = robot.clone(); r2.position.copy(p); rig.add(r2); run = (dt, t) => { fx.target(t > .1 ? robot.position : null, '#ff5cc0', 0); fx.target(t > .1 ? p : null, '#22d4ff', 1); }; },
    shock() { let next = .1; run = (dt, t) => { if (t >= next) { next += .9; fx.shock(v3(-6, 0, -10), 5, '#8fe6ff'); fx.shock(v3(6, 0, -10), 5, '#ffb04a', v3(.3, 1, .4)); fx.flash(v3(0, 3, -10), '#fff1cf', 2); } }; },
    atlas() { for (const [i, t] of [fx.ctx.atlas, fx.ctx.puffs].entries()) { const m = new THREE.MeshBasicNodeMaterial(); const s = THREE.TSL.texture(t); m.colorNode = i ? s.rgb : THREE.TSL.vec3(s.r.mul(s.g), s.b, s.a); const o = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), m); o.position.set(i * 9.5 - 4.75, 0, 0); scene.add(o); } stage.look(0, 0, 13, 0, 0, 0, 45); },
  };
  (EFFECTS[name] ?? EFFECTS.rainbow)(); if (params.has('view')) stage.look(...VIEWS[get('view')]);
  if (params.has('cam')) stage.look(...get('cam').split(',').map(Number));
  let fly = () => {};
  if (params.has('world')) {
    const { Rail } = await import('../src/lib/rail.js'), { createWorld } = await import('../src/world/world.js'), rail = new Rail(0), world = await createWorld({ engine: stage.engine, rail, skySize: 1024 });
    const f = { pos: v3(), quat: new THREE.Quaternion() }; let s = +get('s', 400); rig.add(camera); world.setTime(+get('tod', .25)); world.ready(s); stage.sunDir = world.sunDir; stage.sunCenter = rig.position;
    fly = (dt, t) => { s += dt * 26; rail.frame(s, f); rig.position.copy(f.pos); rig.quaternion.copy(f.quat); rig.updateMatrixWorld(true); world.update(dt, { time: t, s, rigPos: rig.position, rigQuat: rig.quaternion, speed: 26 }); };
  }
  const update = (dt, t) => { fly(dt, t); run(dt, t); fx.update(dt, t); }; stage.fxStep = update;
  return { update };
};
