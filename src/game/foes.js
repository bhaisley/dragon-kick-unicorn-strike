// The small enemies: how they fly, when they shoot, how they fall.
import * as THREE from '../../vendor/three.js';
import { clamp, lerp, ease, damp, smooth, TAU } from '../lib/util.js';
import { createAlien } from '../enemies/robots.js';
import { createRobot } from '../enemies/models.js';
import { sleeper } from '../lib/sleeper.js';

const V = THREE.Vector3, _a = new V(), _b = new V(), _p = new V();
//            hearts, body radius, points, first shot, time between shots, shots at once
const KIND = {
  drone:   { hp: 3,  pts: 100, wait: 1.1, every: 2.6, burst: 1 },
  watcher: { hp: 4,  pts: 130, wait: 1, every: 2.3, burst: 2, spread: .07 },
  bird:    { hp: 3,  pts: 120, wait: .8, every: 2, burst: 1 },
  spinner: { hp: 4,  pts: 150, wait: 99,  every: 99,  burst: 0 },
  jelly:   { hp: 8,  pts: 200, wait: 1.4, every: 3, burst: 3, spread: .16 },
  crab:    { hp: 12,  pts: 250, wait: 1.2, every: 2.4, burst: 2, spread: .1 },
  saucer:  { hp: 8,  pts: 300, wait: 1.3, every: 2.7, burst: 2, spread: .12 },
  mech:    { hp: 62, pts: 1500, wait: 1.4, every: 1.8, burst: 3, spread: .13 },
};

// Flight patterns: t = seconds since launch, i = place in the group. Each writes a rig-space point and returns false when done.
const PATH = {
  // Fly in from far away, hold position and sway, then leave over the top.
  line(t, f, o) { const u = ease.outCubic(clamp(t / 2)), n = f.n - 1 || 1, x = f.x + (f.i - n / 2) * f.gap; o.set(lerp(x * 3, x, u) + Math.sin(t * 1.1 + f.i) * 1.3, f.y + Math.sin(t * 1.7 + f.i * .9) * 1.1, lerp(-170, f.z, u)); return leave(t, f, o); },
  // Cross the view in a wide arc, close to the players in the middle.
  sweep(t, f, o) { const u = t / 5.2; o.set(lerp(-42, 42, u) * f.side, f.y + Math.sin(u * Math.PI) * 3 * f.side * .6, -58 + Math.sin(u * Math.PI) * 36); return u < 1; },
  // Follow the leader along a winding path.
  snake(t, f, o) { const u = ease.outCubic(clamp(t / 2.4)); o.set(Math.sin(t * 1.25) * 9 * f.side, f.y + Math.sin(t * 1.9 + 1) * 3.4, lerp(-170, f.z + Math.sin(t * .8) * 6, u)); return leave(t, f, o); },
  // A turning wheel.
  ring(t, f, o) { const u = ease.outCubic(clamp(t / 2.2)), a = f.i / f.n * TAU + t * 1.1 * f.side; o.set(f.x + Math.cos(a) * f.gap * 2, f.y + Math.sin(a) * f.gap * 1.5, lerp(-170, f.z, u)); return leave(t, f, o); },
  // Wild geese: an arrowhead that slows down in front of the players, then opens in the middle and rushes past on both sides.
  wedge(t, f, o) {
    const row = Math.ceil(f.i / 2), w = f.i % 2 ? 1 : -1, u = ease.outCubic(clamp(t / 3)), k = clamp((t - 3.4) / 1.7), x = f.x + w * row * f.gap;
    o.set(x + (f.i ? w : 0) * k * k * 15 + Math.sin(t * .9) * 2.2 * (1 - k), f.y + Math.sin(t * 1.5 + row) * .9 - row * .5 + (f.i ? 2 : 15) * k * k, lerp(-170, -36 - row * 3.4, u) + k * k * (52 + row * 3.4)); return k < 1;
  },
  // Two strands of a screw winding around the flight path.
  helix(t, f, o) { const u = ease.outCubic(clamp(t / 3)), a = (f.i % 2 ? Math.PI : 0) + (f.i >> 1) * .62 + t * 1.15 * f.side; o.set(f.x + Math.cos(a) * f.gap * 2.1, f.y + Math.sin(a) * f.gap * 1.35, lerp(-190, f.z, u) - (f.i >> 1) * 4.5); return leave(t, f, o); },
  // Pop up from below, one after the other.
  rise(t, f, o) { const n = f.n - 1 || 1, x = f.x + (f.i - n / 2) * f.gap; o.set(x + Math.sin(t * .9 + f.i * 1.7) * 1.5, lerp(-34, f.y + Math.sin(f.i * 2.4) * 2.2, ease.outBack(clamp(t / 1.3))) + Math.sin(t * 1.6 + f.i) * .8, f.z + Math.cos(f.i * 2.1) * 4); return leave(t, f, o); },
  // Hover, glow, then charge straight at a hero.
  dive(t, f, o) {
    const u = ease.outCubic(clamp(t / 1.6)), x = f.x + (f.i - (f.n - 1) / 2) * f.gap, y = f.y + Math.sin(f.i * 2.1) * 2.2, go = 2 + f.i * .55;
    if (t < go) { o.set(x, y + Math.sin(t * 3 + f.i) * .5, lerp(-170, -46, u)); f.s.charge = smooth(go - .8, go, t); return true; }
    if (!f.aim) { f.aim = f.game.prey(f).pos.clone(); f.from = o.set(x, y, -46).clone(); f.game.talk.pup('behind'); f.game.audio.play('jet', { vol: .5, pitch: 1.4 }); } const k = (t - go) / 1.5; o.lerpVectors(f.from, f.aim, Math.min(k * k * .4 + k * .6, 2)); o.z = f.from.z + (f.aim.z + 4 - f.from.z) * (k * k * .5 + k * .5); return o.z < 9;
  },
  // Mechs rocket down from above, then strafe.
  mech(t, f, o) { const u = ease.outBack(clamp(t / 1.7)), side = f.x || .01; o.set(side + Math.sin(t * .55 + f.i * 2) * 6.5, lerp(46, f.y + Math.sin(t * 1.3 + f.i) * 1.2, u), f.z + Math.sin(t * .4 + f.i) * 4); return leave(t, f, o); },
};
function leave(t, f, o) { const k = t - f.stay; if (k > 0) { o.y += k * k * 9; o.z -= k * 14; } return k < 2.4; }

export class Foes {
  constructor(game) { this.game = game; this.list = []; this.pool = {}; this.aliens = ['green', 'purple', 'green', 'purple'].map(color => { const a = createAlien(color); sleeper(a.group).visible = false; game.rig.add(a.group); return { a, color, t: 0, on: false, pos: a.group.position, vel: new V() }; }); this.k = 0; }
  // Build a few of each kind up front so nothing hitches mid-battle.
  warm(counts) { for (const [t, n] of Object.entries(counts)) { const l = this.pool[t] ??= []; while (l.length < n) l.push(this.make(t)); } }
  make(type) { const m = createRobot(type); sleeper(m.group).visible = false; m.group.rotation.order = 'YXZ'; this.game.rig.add(m.group); return m; }
  count() { let n = 0; for (const f of this.list) if (!f.dead) n++; return n; }
  spawn(type, path, o = {}) {
    const g = this.game, m = (this.pool[type] ??= []).pop() ?? this.make(type), k = KIND[type], d = g.diff;
    const f = { game: g, type, m, k, r: m.radius, hp: Math.ceil(k.hp * d.hp * (o.tough ?? 1)), t: -(o.delay ?? 0), path: PATH[path], pos: m.group.position, vel: new V(), last: new V(), x: 0, y: 0, z: -34, gap: 4, side: 1, i: 0, n: 1, stay: 11, ...o,
      next: k.wait + Math.random() * 1.2, left: 0, s: { time: 0, charge: 0, hurt: 0, hp: 1, tumble: false, vx: 0, vy: 0, night: g.world.night }, dead: false, fall: 0, spin: 0, bank: 0, id: ++this.k, kickPos: null, aim: null };
    f.max = f.hp; f.damage = (n, by, how) => this.damage(f, n, by, how); f.trip = by => this.trip(f, by); m.group.visible = false; m.group.scale.setScalar(o.scale ?? 1); f.r *= o.scale ?? 1; f.pos.set(0, 0, -400); this.list.push(f); if (type === 'mech' && !f.i) g.talk.pup('big', { wait: 1.8 + (o.delay ?? 0) }); return f;
  }
  group(type, n, path, o = {}) { const out = []; n += Math.round(n * this.game.diff.more); for (let i = 0; i < n; i++) out.push(this.spawn(type, path, { i, n, ...o, delay: (o.delay ?? 0) + (o.lag ?? .22) * i })); return out; }

  update(dt) {
    const g = this.game;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i], s = f.s; if (f.gone) { this.list.splice(i, 1); f.m.group.visible = false; this.pool[f.type].push(f.m); continue; }
      f.t += dt; if (f.t < 0) continue; f.m.group.visible = true; s.time = g.time + f.id * .37; s.hurt = Math.max(0, s.hurt - dt * 6); s.hp = f.hp / f.max; s.night = g.world.night; f.last.copy(f.pos);
      if (s.tumble) this.tumble(f, dt);
      else {
        if (!f.path(f.t, f, _p)) { f.dead = f.gone = true; continue; } f.pos.copy(_p);
        if (f.t > .1) f.vel.subVectors(f.pos, f.last).divideScalar(Math.max(dt, 1e-3)); s.vx = clamp(f.vel.x / 14, -1, 1); s.vy = clamp(f.vel.y / 14, -1, 1);
        f.bank = damp(f.bank, s.vx * .5, 6, dt); const p = g.prey(f).pos; f.m.group.rotation.set(clamp((f.pos.y - p.y) * -.02, -.4, .4), Math.PI + clamp((p.x - f.pos.x) / Math.max(12, p.z - f.pos.z), -.6, .6), f.bank);
        this.attack(f, dt);
        // Bumping into a hero
        for (const h of g.fliers()) if (h.human && f.pos.distanceToSquared(h.pos) < (f.r + .9) ** 2) { if (h.hit(1) || h.kick) if (f.type !== 'mech') f.damage(99, h, 'bump'); }
      }
      f.m.update(dt, s);
    }
    for (const a of this.aliens) if (a.on) { a.t += dt; a.vel.y = damp(a.vel.y, -.8, 2, dt); a.vel.z = damp(a.vel.z, 7, .6, dt); a.pos.addScaledVector(a.vel, dt); a.pos.x += Math.sin(a.t * 2) * dt * 1.5; a.a.group.rotation.set(0, Math.PI + Math.sin(a.t) * .4, Math.sin(a.t * 2) * .25); a.a.update?.(dt, { time: a.t, night: g.world.night }); if (a.pos.z > 16 || a.t > 9) { a.on = false; a.a.group.visible = false; } }
  }
  attack(f, dt) {
    const g = this.game, k = f.k, s = f.s; if (!k.burst || f.t > f.stay || f.pos.z < -75 || f.pos.z > -7 || !g.playing) { s.charge = f.path === PATH.dive ? s.charge : 0; return; }
    f.next -= dt * g.diff.rate; s.charge = clamp(1 - f.next / Math.max(.75, .65 * g.diff.rate));
    if (f.next <= 0) {
      f.next = k.every * (.8 + Math.random() * .5); s.charge = 0; if (!g.mayShoot(k.burst)) return;
      const from = g.rig.worldToLocal(f.m.anchors.muzzle.getWorldPosition(_a)), to = g.prey(f); _b.copy(to.pos).addScaledVector(to.vel, .35).sub(from).normalize();
      for (let j = 0; j < k.burst; j++) { const v = _b.clone(), off = (j - (k.burst - 1) / 2) * (k.spread ?? 0); v.x += off; if (f.type === 'jelly') v.y += Math.abs(off) * .6; g.shootFoe('orb', from, v.normalize().multiplyScalar(g.diff.speed)); }
      if (f.type === 'mech' && Math.random() < .4) g.shootFoe('missile', from, _b.clone().multiplyScalar(20), { homing: 1.3, hp: 1 }); g.audio.play('laser', { vol: .35, pan: f.pos.x / 20, pitch: f.type === 'mech' ? .7 : 1.1 });
    }
  }
  tumble(f, dt) {
    f.fall += dt; const s = f.s, G = f.m.group;
    if (f.type === 'mech' && !f.dying) { // Big ones stumble, hang helpless for a moment (double damage), then recover
      const u = f.fall / 3.2; f.pos.y -= Math.sin(clamp(u) * TAU) * dt * 7; G.rotation.z = Math.sin(clamp(u) * Math.PI) * 1.1; G.rotation.x = Math.sin(f.fall * 7) * .15; if (u >= 1) { s.tumble = false; f.t = Math.max(2, f.t - 3); } return;
    }
    f.vel.y -= 30 * dt; f.pos.addScaledVector(f.vel, dt); G.rotation.x += dt * 7; G.rotation.z += dt * 9 * (f.id % 2 ? 1 : -1); if (Math.random() < dt * 30) this.game.fx.burst('smoke', f.pos, { count: 1, speed: 1 });
    if (f.fall > .75 || f.pos.y < -13) this.pop(f);
  }
  damage(f, n, by, how) {
    if (f.dead || f.t < .3) return; if (f.s.tumble) n *= 2; f.hp -= n; f.s.hurt = 1; this.game.hitFx(f, by, how);
    if (f.hp <= 0) { if (how === 'karate' || how === 'trip') { f.dying = true; f.dead = true; f.s.tumble = true; f.fall = .3; f.vel.set((Math.random() - .5) * 26, 12, -26); this.game.scored(f, by, how); } else { f.dead = true; this.game.scored(f, by, how); this.pop(f); } }
  }
  trip(f, by) { if (f.dead) return; const big = f.type === 'mech'; f.s.tumble = true; f.fall = 0; f.vel.set((Math.random() - .5) * 8, 7, -4); if (big) f.damage(5, by, 'trip'); else { f.dead = f.dying = true; this.game.scored(f, by, 'trip'); } }
  pop(f) {
    const g = this.game; f.gone = true; g.fx.explode(f.pos, f.type === 'mech' ? 5 : 2.2 + f.r * .5, f.type === 'mech' ? 'boss' : 'robot'); g.audio.play(f.type === 'mech' ? 'explodeBig' : 'explode', { pan: f.pos.x / 20, vol: .8 }); g.shake(f.type === 'mech' ? .7 : .16);
    if (f.type === 'mech' || Math.random() < (f.type === 'saucer' ? .5 : .12)) this.eject(f.pos, { mech: 'purple', saucer: 'green' }[f.type]);
  }
  // The pilot comes down with a parachute.
  eject(p, color) { const a = this.aliens.find(a => !a.on && a.color === color) ?? this.aliens.find(a => !a.on); if (!a) return; a.on = true; a.t = 0; a.pos.copy(p); a.vel.set((Math.random() - .5) * 5, 13, 2); a.a.group.visible = true; this.game.audio.play('eject', { vol: .6 }); }
  clear() { for (const f of this.list) { f.m.group.visible = false; this.pool[f.type].push(f.m); f.dead = true; } this.list.length = 0; for (const a of this.aliens) { a.on = false; a.a.group.visible = false; } }
}
