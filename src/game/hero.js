// One hero: rider, mount and corgi. Handles flying, shooting, karate, the special attack, the corgi attack, hearts and lives.
import * as THREE from '../../vendor/three.js';
import { CONFIG } from '../config.js';
import { clamp, lerp, damp, ease, smooth } from '../lib/util.js';

export const BOUNDS = { x: 10.5, top: 5.6, bottom: -5 };
const V = THREE.Vector3, _a = new V(), _b = new V(), _c = new V(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const UP = new V(0, 1, 0);

export class Hero {
  constructor(game, id, model, pup) {
    Object.assign(this, { game, id, model, pup, cfg: CONFIG.heroes[id], pupName: Object.values(CONFIG.pups).find(p => p.helps === id).name });
    this.pos = new V(); this.vel = new V(); this.group = model.group; this.color = this.cfg.color; this.view = { x: .5, y: .5, visible: true };
    if (id === 'yuki' && !model.mount?.dressed) { model.pupSeat.position.y -= .15; model.pupSeat.position.z += .3; model.pupSeat.scale.setScalar(.8); model.saddle.position.y += .15; }   // seen from behind, Shuki must not hide her
    game.rig.add(this.group); model.saddle.add(model.rider); model.pupSeat.add(pup.group);
    this.st = { time: 0, vx: 0, vy: 0, boost: 0, firing: false, karate: -1, karateStage: 'leap', special: -1, specialStage: 'charge', hurt: 0, bubble: false, cheer: false, mode: 'fly', night: 0 };
    this.pst = { time: 0, mode: 'ride', thrust: 0, night: 0 };
    this.shield = game.fx.shield(this.group, 2.5);
    this.trail = game.fx.ribbon(model.anchors.tail, { style: id === 'yuki' ? 'rainbow' : 'fire', width: id === 'yuki' ? .55 : .4, length: 26 });
    this.kickTrail = game.fx.ribbon(model.rider, { style: id === 'yuki' ? 'rainbow' : 'fire', width: 1.6, length: 34 }); this.kickTrail.setActive(false);
    this.jets = [pup.anchors.jetL, pup.anchors.jetR].map(a => game.fx.jet(a, { color: id === 'yuki' ? '#5fc8ff' : '#ff9a3a', size: .3 }));
    this.home = new V(id === 'yuki' ? -4 : 4, 0, 0); this.reset(3);
  }
  get human() { return this.game.isHuman(this.id); }
  reset(lives) {
    this.pos.copy(this.home); this.vel.set(0, 0, 0); this.maxHp = this.hp = this.game.settings?.[this.id === 'yuki' ? 'autoYuki' : 'autoPreston'] ? 5 : { normal: 4, hard: 3 }[this.game.level] ?? 5; this.lives = lives; this.special = 0; this.pupCharge = .5;
    this.fireT = 0; this.shots = 0; this.safe = 2; this.hurtT = 0; this.bubbleT = 0; this.out = false; this.outT = 0; this.kick = null; this.sp = null; this.run = null; this.kickCool = 0; this.prev = {}; this.ai = { t: 0, x: 0, y: 0, side: Math.sign(this.home.x) };
    Object.assign(this.st, { podium: false, bubble: false, special: -1, specialStage: 'charge', firing: false }); this.lesson = null; this.takeRiderHome(); this.takePupHome(); this.shield.set(false, 0); this.group.visible = true; this.trail.setActive(true);
  }
  busy() { return this.kick || this.sp; }
  takeRiderHome() { const r = this.model.rider; this.model.saddle.add(r); r.position.set(0, 0, 0); r.quaternion.identity(); r.scale.set(1, 1, 1); this.st.karate = -1; }
  takePupHome() { const g = this.pup.group; this.model.pupSeat.add(g); g.position.set(0, 0, 0); g.quaternion.identity(); g.scale.setScalar(1); this.pst.mode = 'ride'; this.pst.thrust = 0; this.jets.forEach(j => j.set(0)); }
  local(o, out) { return this.game.rig.worldToLocal(o.getWorldPosition(out)); }

  update(dt, inp) {
    const g = this.game, s = this.st;
    if (this.out) inp = { x: 0, y: 0 };
    // Flying: quick to respond, eases to a stop, stays inside the play area
    const k = this.bubbleT > 0 || this.out ? .35 : 1, ax = inp.x * 16.5 * k, ay = inp.y * 12.5 * k;
    this.vel.x = damp(this.vel.x, ax, 9, dt); this.vel.y = damp(this.vel.y, ay, 9, dt);
    this.pos.x = clamp(this.pos.x + this.vel.x * dt, -BOUNDS.x, BOUNDS.x); this.pos.y = clamp(this.pos.y + this.vel.y * dt, BOUNDS.bottom, BOUNDS.top);
    // The two never fly inside each other: when they get close they slide softly apart, and the computer's hero gives way to the player's
    const o = g.partner(this); if (g.playing && o && !o.out && (g.mode === 'coop' || !this.human)) { const dx = this.pos.x - o.pos.x, gap = 3.8 - Math.hypot(dx, this.pos.y - o.pos.y); if (gap > 0) this.pos.x = clamp(this.pos.x + (Math.sign(dx) || Math.sign(this.home.x)) * gap * 14 * dt, -BOUNDS.x, BOUNDS.x); }
    // After the last boss the heroes line up for the picture: seen from the front, Yuki on the left and Preston on the right
    if (g.screen === 'win') {
      const x = -this.home.x * Math.min(1.08, (g.engine.camera?.aspect ?? 1.8) * .6), y = .1 + Math.min(1, Math.abs(x - this.pos.x) / 5) * (this.id === 'yuki' ? 2.4 : -1.6), px = this.pos.x, py = this.pos.y;
      // The rider jumps up and stands on the saddle, cheering at the camera
      const r = this.model.rider, up = this.model.sculpt?.tall ?? 0, u = clamp((g.camT - 1.2) / .9), e = ease.inOut(u), big = 1 + .5 * e; s.podium = up > 0 && u > .25; r.position.set(0, up * big * e + Math.sin(u * Math.PI) * .7, 0); r.rotation.set(0, e * Math.sign(this.pos.x) * -.75, 0); r.scale.setScalar(big);
      this.pos.x = damp(this.pos.x, x, 2.6, dt); this.pos.y = damp(this.pos.y, y, 3, dt); if (dt > 0) this.vel.set((this.pos.x - px) / dt, (this.pos.y - py) / dt, 0);
    }
    // In the menus the riders stand up too, or the heads of unicorn and dragon hide what is picked on the dress-up page
    if (g.screen === 'lobby' && this.model.sculpt?.tall) { const r = this.model.rider, big = 1.2; s.podium = true; r.position.set(0, this.model.sculpt.tall * big, 0); r.rotation.set(0, Math.sign(this.pos.x) * -.75, 0); r.scale.setScalar(big); }
    s.time = g.time; s.vx = damp(s.vx, this.vel.x / 16.5, 10, dt); s.vy = damp(s.vy, this.vel.y / 12.5, 10, dt); s.night = g.world.night; s.boost = damp(s.boost, g.boost, 4, dt);
    this.safe = Math.max(0, this.safe - dt); this.hurtT = Math.max(0, this.hurtT - dt * 2.2); s.hurt = this.hurtT; this.kickCool -= dt; this.fireT -= dt;
    const bob = Math.sin(g.time * 2.1 + (this.id === 'yuki' ? 0 : 2)) * .13;
    this.group.position.set(this.pos.x, this.pos.y + bob, this.out ? damp(this.group.position.z, 4, 2, dt) : damp(this.group.position.z, 0, 4, dt));
    this.facing = damp(this.facing ?? 0, Math.sign(this.pos.x) * (g.screen === 'win' || g.screen === 'lobby' ? 1.1 : 0), 2.2, dt); this.group.rotation.set(s.vy * .32, -s.vx * .3 + this.facing, -s.vx * .55, 'YXZ');
    this.group.visible = !(this.safe > .35 && !this.sp && !this.kick && this.bubbleT <= 0 && g.playing && Math.sin(g.time * 34) > .55 && this.safe < 1.6);

    if (this.out) this.stayOut(dt);
    else if (this.bubbleT > 0) { this.bubbleT -= dt; if (this.bubbleT <= 0) { this.shield.set(false, 0); s.bubble = false; this.safe = 2.6; this.hp = this.maxHp; g.audio.play('bubblePop'); g.fx.burst('bubble', this.pos, { count: 26, speed: 6 }); } }
    else if (g.playing) {
      const press = a => inp[a] && !this.prev[a];
      if (press('karate')) this.karate(); if (press('special')) this.startSpecial(); if (press('pup')) this.sendPup();
      s.firing = false; if ((inp.blast || g.autoFire(this)) && !this.sp) { s.firing = true; this.shoot(dt); }
      this.pupCharge = clamp(this.pupCharge + dt / 15); if (this.lesson && inp[this.lesson]) g.learned(this);
    } else s.firing = false;
    this.prev = { ...inp };
    this.kickTrail.setActive(!!this.kick); if (this.kick) this.updateKick(dt); if (this.sp) this.updateSpecial(dt); if (this.run) this.updatePup(dt);
    this.model.update(dt, s); this.pst.time = g.time; this.pst.night = s.night; if (!this.run) this.pst.mode = s.cheer ? 'happy' : 'ride'; if (g.screen === 'win' && !this.run && g.camT > 1.6) this.pupParty(dt); this.pup.update(dt, this.pst);
  }
  // After winning the corgi flies happy circles around its hero
  pupParty(dt) {
    const o = this.pup.group, g = this.game, d = this.id === 'yuki' ? 1 : -1, a = g.time * 2.4 * d; if (o.parent !== g.rig) g.rig.attach(o);
    o.position.lerp(_a.set(this.pos.x + Math.cos(a) * 3, this.pos.y + 1.9 + Math.sin(a * 2) * .7, Math.sin(a) * 1.8 + .6), 1 - Math.exp(-5 * dt)); o.rotation.set(0, Math.atan2(Math.sin(a) * d, -Math.cos(a) * d), -.35 * d, 'YXZ'); o.scale.setScalar(damp(o.scale.x, 1.9, 3, dt)); this.pst.mode = 'fly'; this.pst.thrust = 1; this.jets.forEach(j => j.set(.5));
  }

  // --- shooting -----------------------------------------------------------------------------------------------------
  shoot(dt) {
    if (this.fireT > 0) return;
    const g = this.game, y = this.id === 'yuki'; this.fireT = y ? .135 : .12; this.shots++;
    const from = this.local(y ? this.model.anchors.muzzle : this.shots % 2 ? this.model.anchors.handL : this.model.anchors.handR, _a), t = this.aim = g.pickTarget(this);
    if (t) _b.copy(t.pos).addScaledVector(t.vel ?? ZERO, from.distanceTo(t.pos) / 120).sub(from).normalize(); else _b.set(this.st.vx * .12, this.st.vy * .1, -1).normalize();
    g.shoot(y ? 'magic' : 'tech', from, _b.multiplyScalar(y ? 105 : 125), { hero: this, target: t, dmg: this.human ? y ? 1.4 : 1 : .35, turn: y ? 5 : 3 });
    if (this.human) g.audio.play(y ? 'magic' : 'tech', { vol: .5, pan: this.pos.x / 16 });
    if (!y && this.human && this.shots % 12 === 0) { for (const o of [this.model.anchors.handL, this.model.anchors.handR]) g.shoot('missile', this.local(o, _a), _b.set((o === this.model.anchors.handL ? -1 : 1) * 14, 10, -34), { hero: this, target: g.pickTarget(this, true), dmg: 3, turn: 9, speed: 74 }); g.audio.play('missile', { vol: .5 }); }
  }

  // --- karate: leap off, kick an enemy, leap to the next, flip back home --------------------------------------------------
  karate() {
    const g = this.game;
    if (this.kick) { if (this.kick.stage === 'strike' || this.kick.stage === 'back' && this.kick.t < .16) this.kick.again = true; return; }
    if (this.kickCool > 0 || this.sp) return;
    const t = g.karateTarget(this, this.pos, 52), r = this.model.rider; g.rig.attach(r);
    this.kick = { stage: 'leap', t: 0, from: r.position.clone(), to: new V(), target: t, n: 0, again: false, hit: new Set() };
    g.audio.play('swoosh'); if (this.human && !g.audio.clip?.('hiya_' + this.id)) g.audio.play('hiya', { pitch: this.id === 'yuki' ? 1.25 : .95 });
    if (!t) this.kick.to.copy(this.pos).add(_a.set(0, 1.6, -5));
  }
  updateKick(dt) {
    const g = this.game, k = this.kick, r = this.model.rider, s = this.st, dur = { leap: k.n ? .2 : .26, strike: .24, back: .42 }[k.stage]; k.t += dt; const u = clamp(k.t / dur); s.karate = u; s.karateStage = k.stage;
    if (k.stage !== 'back') this.safe = Math.max(this.safe, .1);
    if (k.stage === 'leap') {
      if (k.target?.dead) { const next = g.karateTarget(this, r.position, 38, k.hit); if (next) { k.target = next; k.from.copy(r.position); k.t = 0; } }
      if (k.target && !k.target.dead) k.to.copy(k.target.kickPos ?? k.target.pos).add(_a.set(0, .4, 2 + (k.target.r ?? 1) * .6)); if (k.t <= dt) { k.size0 = r.scale.x; k.size = clamp(1 + Math.abs(k.to.z) * .06, 1.5, 3.2); }
      const e = u * u * (2 - u); r.position.lerpVectors(k.from, k.to, e); r.position.y += Math.sin(u * Math.PI) * 1.6;
      _b.subVectors(k.to, k.from); r.quaternion.setFromEuler(_e.set(-ease.inOut(u) * Math.PI * 2, Math.atan2(-_b.x, -_b.z), 0, 'YXZ')); r.scale.setScalar(lerp(k.size0 ?? 1, k.size ?? 1.5, u));
      if (u >= 1) { k.stage = 'strike'; k.t = 0; this.land(k); }
    } else if (k.stage === 'strike') {
      if (u >= 1) {
        const next = k.again && k.n < 4 ? g.karateTarget(this, r.position, 38, k.hit) : null; k.again = false;
        if (next) { Object.assign(k, { stage: 'leap', t: 0, target: next }); k.from.copy(r.position); g.audio.play('swoosh', { pitch: 1 + k.n * .1 }); } else { k.stage = 'back'; k.t = 0; k.from.copy(r.position); }
      }
    } else {
      if (k.again && k.n < 4) { const next = g.karateTarget(this, r.position, 38, k.hit); k.again = false; if (next) { Object.assign(k, { stage: 'leap', t: 0, target: next }); k.from.copy(r.position); return; } }
      this.local(this.model.saddle, _a); const e = ease.inOut(u); r.position.lerpVectors(k.from, _a, e); r.position.y += Math.sin(u * Math.PI) * 2.4; r.quaternion.setFromEuler(_e.set(u * Math.PI * 2, 0, 0)); r.scale.setScalar(lerp(k.size ?? 1.5, 1, u));
      if (u >= 1) { this.kick = null; this.kickCool = .9; this.takeRiderHome(); }
    }
  }
  land(k) {
    const g = this.game, p = this.model.rider.position; k.n++;
    g.fx.shock(p, 4 + k.n, this.color); g.fx.burst('star', p, { count: 14, speed: 12, color: this.color }); g.clearShots(p, 5, this);
    if (k.target && !k.target.dead) {
      k.hit.add(k.target); g.fx.pop(_a.copy(p).add(_b.set(0, 6.5, 0)), WORDS[this.id][Math.floor(Math.random() * WORDS[this.id].length)], this.color);
      k.target.damage(6 + k.n * 2, this, 'karate'); g.audio.play(k.n > 1 ? 'punch' : 'kick'); g.shake(.3 + k.n * .06); g.freeze(.03); g.rumble(this, .8, .4, 140); this.gain(.02);
    } else for (const f of g.foes.list) if (!f.dead && Math.min(f.pos.distanceTo(p), f.pos.distanceTo(this.pos)) < 8) f.damage(8, this, 'karate');
  }

  // --- special attacks -------------------------------------------------------------------------------------------------
  startSpecial() {
    const g = this.game; if (this.special < 1 || this.busy() || g.boss?.on && g.boss.s.action === 'intro') return; this.special = 0; this.sp = { t: 0, stage: 'charge', dir: new V(0, 0, -1), pos: new V(), len: 0 };
    g.onSpecial(this); g.audio.play(this.id === 'yuki' ? 'neigh' : 'roar'); if (this.id === 'preston') g.audio.play('fireCharge');
    if (this.human) { g.ui.hint(this.id, this.lesson ?? null); g.ui.announce(this.cfg.special + '!', { kind: 'special', who: this.id }); g.line('special', this.id, this.cfg.special + '!'); }
  }
  updateSpecial(dt) {
    const g = this.game, sp = this.sp, s = this.st; sp.t += dt; this.safe = Math.max(this.safe, .3); s.specialStage = sp.stage;
    const t = g.pickTarget(this, true, true);
    if (this.id === 'yuki') {
      const from = this.local(this.model.anchors.muzzle, _a);
      if (sp.stage === 'charge') { s.special = clamp(sp.t / .55); if (Math.random() < dt * 60) g.fx.burst('rainbow', from, { count: 2, speed: 3 }); if (sp.t > .55 && (g.inReach() || sp.t > 6)) { sp.stage = 'release'; sp.t = 0; g.audio.play('rainbow'); g.flash(.35, '#ffd6f5'); g.shake(.35); } return; }
      const D = 3.1, u = clamp(sp.t / D), pw = smooth(0, .08, u) * (1 - smooth(.9, 1, u)); s.special = u;
      if (t) _b.copy(t.pos).sub(from).normalize(); else _b.set(this.st.vx * .25, this.st.vy * .2, -1).normalize(); sp.dir.lerp(_b, 1 - Math.exp(-7 * dt)).normalize(); sp.len = damp(sp.len, 95, 9, dt);
      g.beam.set(true, from, sp.dir, sp.len, pw); g.shake(.1 * pw, true); g.rumble(this, .3, .6, 60);
      g.hitLine(from, sp.dir, sp.len, 2.6 * pw, 24 * dt * pw, this); if (u >= 1) { g.beam.set(false, from, sp.dir, 0, 0); this.endSpecial(); }
    } else {
      const m = this.local(this.model.anchors.mouth, _a);
      if (sp.stage === 'charge') {
        const u = clamp(sp.t / 1.25); s.special = u;
        // Preston rolls the ball between his hands, throws it to the dragon's mouth, and there it swells up
        const hands = this.local(this.model.anchors.handL, _c).add(this.local(this.model.anchors.handR, _b)).multiplyScalar(.5), give = smooth(.5, .72, u); m.z -= .5 + u * 1.3; sp.pos.lerpVectors(hands, m, give); sp.pos.y += Math.sin(give * Math.PI) * 1.1;
        g.fireball.set(true, sp.pos, lerp(.1, .42, clamp(u / .5)) + ease.outCubic(clamp((u - .6) / .4)) * 1.1, u); if (Math.random() < dt * 70) g.fx.burst('ember', sp.pos, { count: 2, speed: 4 });
        if (u >= 1 && (g.inReach() || sp.t > 6)) { sp.stage = 'release'; sp.t = 0; sp.target = t; sp.fly = true; g.audio.play('fireball'); g.audio.play('roar', { pitch: 1.1 }); g.shake(.5); g.flash(.3, '#ffb060'); }
      } else {
        s.special = clamp(sp.t / .5); if (sp.t > .5) s.special = -1;
        if (sp.fly) {
          const live = sp.target && !sp.target.dead ? sp.target : t; if (live) _b.copy(live.pos).sub(sp.pos).normalize(); else _b.set(0, 0, -1); sp.dir.lerp(_b, 1 - Math.exp(-8 * dt)).normalize(); const step = 62 * dt; sp.pos.addScaledVector(sp.dir, step);
          const R = Math.min(3.2, 1.5 + sp.t * 2.4); g.fireball.set(true, sp.pos, R, 1); g.fx.burst('ember', sp.pos, { count: 3, speed: 7 }); g.hitLine(sp.pos, sp.dir, step, R, 14 * dt, this);
          if (live && sp.pos.distanceTo(live.pos) < R + (live.r ?? 1) * .7 || sp.pos.z < -85 || sp.t > 2.2) { sp.fly = false; g.fireball.set(false, sp.pos, 0, 0); g.blast(sp.pos, 17, 46, this, 'fire'); this.endSpecial(); }
        }
      }
    }
  }
  endSpecial() { this.sp = null; this.st.special = -1; this.game.afterSpecial(this); }
  gain(v) { const was = this.special, p = this.game.partner(this); if (this.human && !p.human && !p.sp) p.special = clamp(p.special + v * .5); this.special = clamp(this.special + v * (this.human ? 1 : .55)); if (was < 1 && this.special >= 1 && this.human) { this.game.audio.play('ready'); this.game.ui.hint(this.id, 'special'); this.game.radio(this.id === 'yuki' ? 'unicorn' : 'dragon', this.id === 'yuki' ? 'Rainbow power is ready!' : 'My fire is ready!'); this.game.fx.burst('star', this.pos, { count: 20, speed: 8, color: this.color }); } }

  // --- battle corgi: jump off, rocket low under the enemies, trip them, fly home ------------------------------------------
  sendPup() {
    const g = this.game; if (this.pupCharge < 1 || this.run) return; this.pupCharge = 0; const o = this.pup.group; g.rig.attach(o);
    this.run = { stage: 'jump', t: 0, from: o.position.clone(), n: 0, max: 3, target: null, mid: new V(), to: new V(), done: new Set() }; g.audio.play('bark', { variant: this.id === 'yuki' ? 0 : 1 }); g.audio.play('jet');
    if (this.human) { g.ui.hint(this.id, this.special >= 1 ? 'special' : null); g.ui.announce('Go ' + this.pupName + '!', { kind: 'good', who: this.id }); g.line('pup', this.id, 'Go ' + this.pupName + '!'); this.sent = (this.sent ?? 0) + 1; if (this.sent % 2) g.talk.pup('jet', { hero: this.id, wait: .8 }); }
  }
  nextPrey() { const g = this.game, r = this.run; if (r.n >= r.max) return null; return g.pupTarget(this, this.pup.group.position, r.done) ?? g.pupFetch(this, this.pup.group.position, r.done); }
  updatePup(dt) {
    const g = this.game, r = this.run, o = this.pup.group, p = this.pst; r.t += dt; let dur = .4; const last = _c.copy(o.position);
    const go = () => { r.t = 0; r.from.copy(o.position); r.target = this.nextPrey(); r.stage = r.target ? 'dive' : 'home'; };
    if (r.stage === 'jump') { const u = clamp(r.t / dur); o.position.lerpVectors(r.from, _a.copy(this.pos).add(_b.set(this.id === 'yuki' ? -2.2 : 2.2, 1.4, -2.5)), ease.outCubic(u)); p.mode = 'fly'; p.thrust = u; if (u >= 1) go(); }
    else if (r.stage === 'dive') {
      const t = r.target; dur = t.fetch ? .3 : .55; if (t.dead) return go(); const u = clamp(r.t / dur), feet = _a.copy(t.pos); if (!t.fetch) feet.y -= (t.r ?? 1) * .9;
      r.mid.lerpVectors(r.from, feet, .6); if (!t.fetch) r.mid.y = Math.min(r.from.y, feet.y) - 4.5; const v = 1 - u; o.position.set(0, 0, 0).addScaledVector(r.from, v * v).addScaledVector(r.mid, 2 * v * u).addScaledVector(feet, u * u);
      p.mode = u > .55 && !t.fetch ? 'attack' : 'fly'; p.thrust = 1;
      if (u >= 1) { r.n++; r.done.add(t); if (t.fetch) t.take(this); else { t.trip(this); g.audio.play('bark', { pitch: 1.1 + r.n * .08, variant: this.id === 'yuki' ? 0 : 1 }); g.fx.pop(_b.copy(t.pos).add(_a.set(0, 1.5, 0)), WOOFS[r.n % 4], WOOF_COLOR[this.id]); g.fx.shock(o.position, 3, '#ffffff'); g.shake(.2); this.gain(.03); if (r.n === 1 && this.human && this.sent % 2 === 0) g.talk.pup('bad', { hero: this.id, wait: .1 }); } go(); }
    } else {
      const u = clamp(r.t / .75), e = ease.inOut(u); this.local(this.model.pupSeat, _a); o.position.lerpVectors(r.from, _a, e); o.position.y += Math.sin(u * Math.PI) * 2.2; p.mode = 'fly'; p.thrust = 1 - u * .8;
      if (u >= 1) { this.run = null; this.takePupHome(); if (this.human) g.talk.sound('yap', this.id); return; }
    }
    last.sub(o.position).negate(); if (last.lengthSq() > 1e-6 && r.stage !== 'home') { _q.setFromUnitVectors(_b.set(0, 0, -1), last.normalize()); o.quaternion.slerp(_q, 1 - Math.exp(-14 * dt)); } else o.quaternion.slerp(_q.identity(), 1 - Math.exp(-8 * dt));
    this.jets.forEach(j => j.set(p.thrust));
  }

  // --- hearts and lives -----------------------------------------------------------------------------------------------------
  hit(dmg = 1) {
    const g = this.game; if (this.safe > 0 || this.bubbleT > 0 || this.out || !g.playing || !this.human) return false;
    this.hp -= dmg; g.hurts++; this.safe = 1.7; this.hurtT = 1; g.combo = 0; g.shake(.6); g.audio.play('hurt'); g.ui.hurt(this.id); g.rumble(this, 1, .8, 260); g.fx.burst(this.id === 'yuki' ? 'feather' : 'spark', this.pos, { count: 16, speed: 8 });
    if (this.hp <= 0) this.fall(); else { g.line('hurt', this.id); if (this.hp === 1) g.talk.pup('save', { hero: this.id, wait: .9 }); } return true;
  }
  fall() {
    const g = this.game; this.hp = 0; this.lives--; if (this.sp) { g.beam.set(false, this.pos, UP, 0, 0); g.fireball.set(false, this.pos, 0, 0); this.sp = null; this.st.special = -1; } if (this.kick) { this.kick = null; this.takeRiderHome(); }
    this.st.bubble = true; this.st.firing = false; this.shield.set(true, this.id === 'yuki' ? .9 : .55); const over = this.lives <= 0 && !g.both.some(o => o !== this && o.human && !o.out); g.audio.play(over ? 'bubble' : 'lifeLost');
    if (!over) g.talk.sound('whimper', this.id, 1.5); if (this.lives === 1) g.line('help', this.id, 'Help me!'); if (this.lives > 0) { this.bubbleT = 2.4; g.audio.duck(.6, 1.7); } else { this.lives = 0; this.out = true; this.outT = 0; this.trail.setActive(false); g.heroOut(this); }
  }
  // Out of lives in two-player mode: float along in a bubble and borrow a life from the partner if they can spare one.
  stayOut(dt) { this.outT += dt; const p = this.game.partner(this); if (this.outT > 3 && p.human && p.lives > 1 && !p.out) { p.lives--; this.revive(1); } }
  revive(lives) { this.lives = lives; this.out = false; this.hp = this.maxHp; this.safe = 3; this.bubbleT = 0; this.st.bubble = false; this.shield.set(false, 0); this.trail.setActive(true); this.game.audio.play('levelUp'); this.game.fx.burst('heart', this.pos, { count: 24, speed: 8 }); }
  heal(n = 1) { this.hp = Math.min(this.maxHp, this.hp + n); this.game.fx.burst('heart', this.pos, { count: 14, speed: 6 }); }

  // --- the wingman: a computer friend flies this hero in solo mode ---------------------------------------------------------
  think(dt) {
    const g = this.game, a = this.ai, lead = g.partner(this); a.t -= dt;
    if (!a.side || lead.pos.x * a.side > 4) a.side = lead.pos.x > 0 ? -1 : 1;   // stays on its side of the player until the player crowds it
    if (a.t <= 0) { a.t = .8 + Math.random() * .9; const t = g.pickTarget(this); a.off = 5 + Math.random() * 2.5; a.h = clamp(t ? lerp(lead.pos.y, t.pos.y * .4, .5) : lead.pos.y + Math.random() * 3 - 1.5, BOUNDS.bottom + 1, BOUNDS.top - 1); }
    a.x = clamp(lead.pos.x + a.side * a.off, -BOUNDS.x + 1, BOUNDS.x - 1); a.y = (this.pos.x - lead.pos.x) * a.side < 3.5 ? lead.pos.y + (lead.pos.y > 1 ? -4 : 4) : a.h;   // passes above or below, never through the player
    const o = { x: clamp((a.x - this.pos.x) * .35, -1, 1), y: clamp((a.y - this.pos.y) * .4, -1, 1), blast: !!g.pickTarget(this), karate: false, special: false, pup: false };
    if (g.playing && this.pupCharge >= 1 && g.foes.count() > 2 && Math.random() < dt * .25) o.pup = true;
    if (g.playing && Math.random() < dt * .12 && g.karateTarget(this, this.pos, 34)) o.karate = true;
    if (this.special >= 1 && g.specialCall > 0 && !this.busy()) o.special = true; return o;
  }
}
const WOOFS = ['TRIP!', 'WOOF!', 'CHOMP!', 'ZOOM!'], WOOF_COLOR = { yuki: '#4d9bff', preston: '#ff5a4d' };
const ZERO = new V(), WORDS = { yuki: ['HI-YA!', 'POW!', 'KICK!', 'STAR KICK!', 'BAM!'], preston: ['KA-POW!', 'BOOM!', 'HI-YA!', 'DRAGON KICK!', 'WHAM!'] };
// Every comic word with its colour, to be drawn before the game starts
export const COMIC = ['yuki', 'preston'].flatMap(id => [...WORDS[id].map(w => [w, CONFIG.heroes[id].color]), ...WOOFS.map(w => [w, WOOF_COLOR[id]])]);
