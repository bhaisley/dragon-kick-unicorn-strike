// The two bosses. Each runs through a cycle of attacks; every attack is announced by a movement or a glow first.
import * as THREE from '../../vendor/three.js';
import { CONFIG } from '../config.js';
import { clamp, lerp, damp, ease, TAU } from '../lib/util.js';
import { createMegaMech, createSerpent } from '../enemies/bosses.js';
import { sleeper } from '../lib/sleeper.js';

const V = THREE.Vector3, _a = new V(), _b = new V(), _c = new V();
const CYCLES = { mech: ['fire', 'missiles', 'punch', 'laser'], serpent: ['fire', 'punch', 'missiles', 'laser'] };
const ANGRY = ['punch', 'punch', 'missiles', 'laser', 'punch', 'punch', 'fire'];      // from half health on: two punches in a row
const STEPS = new Set(['intro', 'fire', 'missiles', 'punch', 'laser', 'stagger']);
const TIMES = { intro: 4.6, idle: 1.3, aim: 1, fire: 2.6, missiles: 2.2, punch: 2.4, laser: 4.2, stagger: 3, defeat: 6.4 }, BANG = .56;

export class Boss {
  constructor(game, kind) {
    this.game = game; this.kind = kind; this.m = kind === 'mech' ? createMegaMech() : createSerpent(); this.scale = kind === 'mech' ? 2.2 : 1.6; this.m.group.scale.setScalar(this.scale); sleeper(this.m.group).visible = false; game.rig.add(this.m.group);
    this.name = CONFIG.bosses[kind]; this.pos = new V(); this.target = new V(); this.laserFrom = new V(); this.laserTo = new V(); this.on = false; this.vel = new V();
    this.s = { time: 0, action: 'idle', k: 0, target: this.target, hurt: 0, hp: 1, broken: {}, night: 0, path: (u, o) => { this.body(this.travel - u * 58 * this.scale, o); o.z -= u * 14; return o; } };
    this.parts = this.m.parts.map(p => ({ ...p, r: p.radius * this.scale, pos: new V(), vel: this.vel, dead: false, boss: this, damage: (n, by, how) => this.damage(this.parts.find(q => q.name === p.name), n, by, how), trip: by => this.trip(by), get kickPos() { return this.pos; } }));
  }
  start(hp) { this.angry = false; this.on = true; this.dead = false; this.max = this.hp = Math.round(hp * this.game.diff.boss); this.turn = 0; this.t = 0; this.travel = 0; this.s.broken = {}; this.s.hp = 1; this.partHp = {}; this.parts.forEach(p => { p.dead = false; this.partHp[p.name] = this.max * .2; }); this.act('intro'); this.m.group.visible = true; }
  stop() { this.on = false; this.m.group.visible = false; this.game.laser.set(false, _a, _b, 0); }
  act(a) { this.s.action = a; this.t = 0; this.shots = 0; this.len = TIMES[a] * (a === 'intro' || a === 'stagger' || a === 'defeat' ? 1 : this.hp < this.max * .5 ? .78 : 1); if (a !== 'laser') this.game.laser?.set(false, _a, _b, 0); if (a !== 'punch') this.game.markLane(null, 0); }
  weak() { return this.parts.filter(p => p.weak && !p.dead); }
  anchor(n, out) { return this.game.rig.worldToLocal((this.m.anchors[n] ?? this.m.anchors.chest ?? this.m.anchors.mouth).getWorldPosition(out)); }
  // The serpent's route around the arena, as a function of distance travelled.
  body(d, o) { const t = d / 15; return o.set(Math.sin(t * .62) * 21, Math.sin(t * .93 + 1) * 8 + 1.5, -46 + Math.cos(t * .47) * 13 - Math.max(0, (30 - d) * 2.2)); }

  update(dt) {
    if (!this.on) return; const g = this.game, s = this.s, hero = g.prey(this); this.t += dt; s.time = g.time; s.k = clamp(this.t / this.len); s.hurt = Math.max(0, s.hurt - dt * 5); s.hp = this.hp / this.max; s.night = g.world.night; this.target.lerp(hero.pos, 1 - Math.exp(-3 * dt));
    const k = s.k, a = s.action, G = this.m.group;
    if (this.kind === 'mech') {
      const y = a === 'intro' ? lerp(-60, -5, ease.outCubic(clamp(k * 1.25))) : a === 'defeat' ? -5 - k * k * 40 - Math.max(0, k - BANG) * 160 : -5 + Math.sin(g.time * .8) * 1.4; this.pos.set(a === 'defeat' ? this.pos.x : damp(this.pos.x, Math.sin(g.time * .33) * 9, 1.2, dt), y, -50 + (a === 'punch' ? Math.sin(k * Math.PI) * 9 : 0)); G.position.copy(this.pos);
      G.rotation.set(a === 'stagger' ? Math.sin(k * Math.PI) * -.22 : 0, Math.PI + clamp((this.target.x - this.pos.x) * .018, -.35, .35), a === 'stagger' ? Math.sin(this.t * 9) * .05 * (1 - k) : 0);
    } else { this.travel += dt * (a === 'stagger' ? 5 : a === 'punch' ? 30 : 17); s.path(0, this.pos); if (a === 'defeat') G.position.y = -k * k * 45 - Math.max(0, k - BANG) * 160; else G.position.set(0, 0, 0); }
    s.next = this.next; s.shots = this.shots; this.m.update(dt, s); g.rig.updateMatrixWorld(); for (const p of this.parts) g.rig.worldToLocal(p.object.getWorldPosition(p.pos));
    if (this.angry && !this.dead && Math.random() < dt * 14) { const p = this.parts[Math.floor(Math.random() * this.parts.length)]; g.fx.burst('ember', p.pos, { count: 8, speed: 10, size: .5 }); g.fx.burst('smoke', p.pos, { count: 2, speed: 4, size: 2.4 }); }
    if (a === 'defeat') this.defeating(dt); else if (STEPS.has(a)) this[a](dt, k); if (this.t < this.len || !this.on) return;
    if (a === 'defeat') return this.finish(); if (a === 'intro') g.bossReady();
    if (a === 'idle') { if (!g.playing) { this.t = 0; return; } const c = this.angry ? ANGRY : CYCLES[this.kind], was = this.next; this.next = c[this.turn++ % c.length]; this.act('aim'); if (this.angry && was === 'punch' && this.next === 'punch') this.len *= .5; g.audio.play('warn', { vol: .6 }); } else if (a === 'aim') this.act(g.playing ? this.next : 'idle'); else this.act('idle');
  }
  intro(dt, k) { if (this.t < dt * 1.5) this.game.audio.play('bossRoar'); if (k > .3) this.game.shake(.12, true); }
  // Fans and rings of slow glowing orbs with gaps to slip through
  fire(dt, k) {
    const g = this.game, want = Math.floor(k * (this.kind === 'mech' ? 4 : 5) * g.diff.count + .01); while (this.shots < want) {
      this.shots++; const from = this.anchor(this.kind === 'mech' ? 'cannon' : 'mouth', _a), n = this.kind === 'mech' ? 5 : 9; _b.copy(this.target).sub(from).normalize(); g.audio.play('laser', { vol: .6, pitch: .6 }); g.fx.flash(from, '#ff7a3c', 3);
      for (let i = 0; i < n; i++) { const v = _b.clone(); if (this.kind === 'mech') { v.x += (i - 2) * .13; v.y += Math.sin(this.shots + i) * .05; } else { const q = i / 8 * TAU + this.shots * .3, w = i < 8 ? 1 : 0; v.x += Math.cos(q) * .2 * w; v.y += Math.sin(q) * .15 * w; } g.shootFoe('orb', from, v.normalize().multiplyScalar(g.diff.speed * .95), { size: 1.25 }); }
    }
  }
  missiles(dt, k) { const g = this.game, want = Math.floor(k * 6 * g.diff.count + .01); while (this.shots < want) { const side = this.shots++ % 2 ? 'missilesL' : 'missilesR', from = this.anchor(side, _a); g.shootFoe('missile', from, _b.set((this.shots % 2 ? 1 : -1) * 13, 17, 8), { homing: g.level === 'easy' ? 1.8 : 2.4, hp: 1, size: 1.5, life: 6 }); g.audio.play('missile', { vol: .6 }); } }
  // The giant fist (or the serpent's own body) rushes through one side of the screen: get out of the way
  punch(dt, k) {
    const g = this.game; if (!this.lane || this.t < dt * 1.5) { this.lane = this.target.clone(); this.did = false; g.ui.announce('DODGE!', { kind: 'warn' }); g.audio.play('swoosh', { pitch: .6 }); } g.markLane(this.lane, k < .55 ? k / .55 : 0);
    if (k > .55 && !this.did) { this.did = true; g.shake(.9); g.audio.play('bigHit'); g.fx.shock(_a.copy(this.lane).setZ(-2), 9, '#ff5a3c'); g.fx.burst('smoke', _a, { count: 20, speed: 16 }); for (const h of g.fliers()) if (Math.hypot(h.pos.x - this.lane.x, (h.pos.y - this.lane.y) * 1.2) < 4.2) h.hit(1); }
  }
  // Reactor beam: a thin warning line, then a thick beam that sweeps across. The reactor is open, so it takes extra damage.
  laser(dt, k) {
    const g = this.game, from = this.anchor(this.kind === 'mech' ? 'chest' : 'mouth', this.laserFrom), w = clamp(k / .34); if (this.t < dt * 1.5) { this.dir = this.target.x > 0 ? -1 : 1; this.ly = this.target.y; g.audio.play('fireCharge', { pitch: .7 }); }
    const u = clamp((k - .34) / .6), x = this.dir * lerp(-15, 15, k < .34 ? 0 : ease.inOut(u)); this.ly = damp(this.ly, this.target.y, .5, dt); this.laserTo.set(x, this.ly, 6); g.laser.set(k < .95, from, this.laserTo, w);
    if (k > .34 && k < .95) { g.shake(.16, true); if (!this.lz) { this.lz = true; g.audio.play('rainbow', { pitch: .5, vol: .7 }); } const f = (0 - from.z) / (6 - from.z), px = lerp(from.x, x, f), py = lerp(from.y, this.ly, f); for (const h of g.fliers()) if (Math.hypot(h.pos.x - px, h.pos.y - py) < 1.9) h.hit(1); } else this.lz = false;
  }
  stagger(dt) { if (Math.random() < dt * 14) { const p = this.parts[Math.floor(Math.random() * this.parts.length)]; this.game.fx.burst('spark', p.pos, { count: 8, speed: 12 }); } }
  damage(p, n, by, how) {
    const g = this.game, s = this.s; if (this.dead || !this.on || s.action === 'intro' || s.action === 'defeat') return; const open = s.action === 'stagger' || s.action === 'laser';
    n *= (p.weak ? open ? 2.2 : 1.35 : p.dead ? .3 : .8); this.hp -= n; s.hurt = Math.max(s.hurt, .7); g.hitFx(p, by, how, true); g.bossScore(n, by);
    if (!p.weak && !p.dead && (this.partHp[p.name] -= n) <= 0) { p.dead = true; s.broken[p.name] = true; g.fx.explode(p.pos, 6, 'boss'); g.audio.play('explodeBig'); g.shake(.8); g.slow(.35, .5); g.ui.announce('SMASH!', { kind: 'good' }); if (s.action !== 'stagger') this.act('stagger'); }
    if (this.hp <= 0) this.defeat(); else if (!this.angry && this.hp < this.max * (this.kind === 'mech' && this.game.mission === 'night' ? .75 : .5)) this.rage();
  }
  rage() { const g = this.game; this.angry = true; this.turn = 0; g.audio.play('bossRoar', { pitch: .85 }); g.shake(.8); g.slow(.35, .6); g.ui.announce('Now he is angry!', { kind: 'warn' }); g.radio('octopus_king', 'Now I am REALLY angry!', { force: true, time: 3000 }); if (this.s.action !== 'stagger') this.act('idle'); }
  trip(by) { const g = this.game; if (this.dead || this.s.action === 'intro') return; this.hp -= 10; g.bossScore(10, by); if (this.s.action !== 'stagger' && !(this.tripT > g.time)) { this.tripT = g.time + 12; this.act('stagger'); g.audio.play('bossRoar', { pitch: 1.2 }); } if (this.hp <= 0) this.defeat(); }
  defeat() { const g = this.game; this.hp = 0; this.dead = true; this.parts.forEach(p => p.dead = true); g.slow(.22, 1.4); this.act('defeat'); this.boom = 0; this.bang = this.fuse = false; g.bossDown(this); }
  // Small blasts, then the big one while the machine is still in the picture. After it the pilot hangs alone under his parachute.
  defeating(dt) {
    const g = this.game, k = this.s.k; if (k > BANG - .086 && !this.fuse) { this.fuse = true; g.fx.explode(this.parts[0].pos, 24, 'boss'); }       // its main blast comes .55 s later
    if (k > BANG && !this.bang) { this.bang = true; g.audio.play('explodeBig', { pitch: .7 }); g.flash(.9, '#fff3dc'); g.shake(1); g.radio('octopus_king', 'Noooo! My beautiful robot!', { force: true, time: 3200 }); }
    if (this.fuse) return; this.boom -= dt; if (this.boom <= 0) { const p = this.parts[Math.floor(Math.random() * this.parts.length)]; this.boom = .16; g.fx.explode(_c.copy(p.pos).add(_b.set(Math.random() * 8 - 4, Math.random() * 8 - 4, 3)), 3 + Math.random() * 4, 'boss'); g.audio.play('explode', { vol: .7, pitch: .8 }); g.shake(.5); } }
  finish() { const g = this.game, c = this.m.group.getObjectByName('chute') ?? this.m.group; g.rig.worldToLocal(c.getWorldPosition(_a)); g.fx.shock(_a, 7, '#ffffff'); g.fx.burst('star', _a, { count: 30, speed: 14 }); g.audio.play('star'); this.stop(); g.boss = null; g.bossGone = true; }
}
