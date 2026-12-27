// The rules of the game: who hits whom, score, lives, checkpoints, cameras.
// All fighting happens in rig space (see lib/rail.js): heroes at z = 0, enemies at negative z.
import * as THREE from '../../vendor/three.js';
import { clamp, lerp, damp, ease, smooth, noise3 } from '../lib/util.js';
import { Hero, BOUNDS } from './hero.js';
import { Talk } from './talk.js';
import { Foes } from './foes.js';
import { Boss, BOSSES } from './boss.js';
import { MISSIONS } from './level.js';
import { createPickups } from '../heroes/picks.js';

const V = THREE.Vector3, _a = new V(), _b = new V(), _c = new V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
export const LEVELS = {
  //        enemy hearts, fire rate, shot speed, boss hearts, boss shots, shots in the air, lives
  easy:   { hp: .85, rate: 1,   speed: 21, boss: .75, count: .8,  max: 10, lives: 5, score: 1,   more: 0 },
  normal: { hp: 1.1, rate: 1.7, speed: 28, boss: 1.15, count: 1.3, max: 22, lives: 3, score: 1.5, more: .2 },
  hard:   { hp: 1.4, rate: 2.5, speed: 35, boss: 1.5, count: 1.8, max: 38, lives: 2, score: 2.5, more: .45 },
};
const FLIGHTS = Object.keys(MISSIONS), SPEED = 26, STAR_LIFE = 80;

export class Game {
  constructor({ engine, world, rail, rig, fx, audio, ui, input, models, settings }) {
    Object.assign(this, { engine, world, rail, rig, fx, audio, ui, input, settings });
    this.time = 0; this.s = 0; this.speed = 10; this.boost = 0; this.playing = false; this.paused = false; this.screen = 'lobby'; this.mode = 'solo'; this.lead = 'yuki'; this.diff = LEVELS.normal; this.specialCall = 0;
    this.beam = fx.rainbowBeam(); this.fireball = fx.fireball(); this.laser = fx.enemyLaser(); this.shots = []; this.picks = []; this.pickPool = {}; this.pickups = createPickups(); this.trauma = 0; this.rumbleSoft = 0; this.slowT = 0; this.slowTo = 1; this.flashV = 0; this.frame = { pos: new V(), quat: new THREE.Quaternion() };
    this.heroes = { yuki: new Hero(this, 'yuki', models.yuki, models.pupBlue), preston: new Hero(this, 'preston', models.preston, models.pupRed) }; this.both = [this.heroes.yuki, this.heroes.preston];
    this.foes = new Foes(this); this.talk = new Talk(this); this.bosses = Object.fromEntries(BOSSES.map(kind => [kind, new Boss(this, kind)])); this.boss = null; this.cams = [0, 1].map(() => ({ pos: new V(0, 2, 13), look: new V(0, 0, -30), fov: 60, roll: 0 })); this.camT = 0;
    this.hud = { yuki: { screen: { x: .5, y: .5, visible: true } }, preston: { screen: { x: .5, y: .5, visible: true } }, boss: null }; this.lobby();
  }
  // --- modes ---------------------------------------------------------------------------------------------------------------
  isHuman(id) { return this.mode === 'coop' || id === this.lead; }
  partner(h) { return h === this.heroes.yuki ? this.heroes.preston : this.heroes.yuki; }
  fliers() { return this.both.filter(h => !h.out && h.bubbleT <= 0); }
  autoFire(h) { return h.human && this.settings[h.id === 'yuki' ? 'autoYuki' : 'autoPreston'] && (!!this.pickTarget(h)); }
  prey(f) { if (this.mode === 'solo') return this.heroes[this.lead]; const h = this.both[(f.id ?? Math.floor(this.time / 6)) % 2]; return h.out || h.bubbleT > 0 ? this.partner(h) : h; }
  rumble(h, a, b, ms) { if (h.human) this.input.rumble(h.id, this.mode, a, b, ms); }

  lobby() {
    this.clearAll(); this.screen = 'lobby'; this.playing = false; this.input.playing = false; this.both.forEach(h => { h.reset(3); h.pos.x = -h.home.x * .85; h.safe = 0; h.st.mode = 'lobby'; h.st.cheer = false; h.trail.setActive(false); }); this.engine.setSplit(false); this.audio.music('menu'); this.script = null; this.camT = 0;
  }
  start({ mode, hero, mission, level }, from = null) {
    this.clearAll(); this.mode = mode; this.lead = hero ?? 'yuki'; this.mission = mission; this.level = level; this.diff = LEVELS[level]; const M = this.map = MISSIONS[mission]; this.audio.bring?.(M.songs); this.talk.reset();
    if (from == null) { this.score = 0; this.stars = 0; this.kills = 0; this.playT = 0; this.continues = 3; this.falls = 0; this.hurts = 0; this.nextLife = STAR_LIFE; from = 0; this.s = 0; this.rail.reset(M.seed); this.world.setMission(mission, M.seed, M.land, M.sky[0][0]); }
    this.combo = 0; this.comboT = 0; this.section = from; this.both.forEach(h => { h.reset(this.diff.lives); h.st.mode = 'fly'; h.st.cheer = false; h.pos.x = h.home.x; if (this.mode === 'solo' && h.human) h.pos.x = 0; h.special = from ? .5 : .25; });
    this.engine.setSplit(mode === 'coop'); this.ui.layout(mode, this.lead); this.ui.show('none'); this.screen = 'play'; this.playing = true; this.input.playing = true; this.camT = 0; this.tod = M.sky[from][0]; this.world.setTime(this.tod); this.begin(from); this.ended = false; this.bossGone = false;
  }
  // Shows the button picture for an action to every player until they use it
  teach(action) { for (const h of this.both) if (h.human) { h.lesson = action; this.ui.hint(h.id, action); } this.lessonT = 9; }
  learned(h) { h.lesson = null; this.ui.hint(h.id, h.special >= 1 ? 'special' : null); }
  // Puts one of everything in front of the camera so that all shaders are ready before play starts
  warm(on) {
    if (!on) { this.warmed.forEach(f => f()); this.warmed = null; this.camT = 0; return; }
    this.foes.warm({ drone: 8, watcher: 10, spinner: 6, jelly: 5, saucer: 6, bird: 12, crab: 4, mech: 3 }); this.warmed = []; let x = -14;
    for (const [type, list] of Object.entries(this.foes.pool)) { const g = list[0]?.group; if (!g) continue; const v = g.visible; g.visible = true; g.position.set(x += 4, 5, 14); this.rig.add(g); this.warmed.push(() => { g.visible = v; }); }
    for (const b of Object.values(this.bosses)) { const g = b.m.group, v = g.visible; g.visible = true; g.position.set(0, 0, 60); this.warmed.push(() => { g.visible = v; }); }
    for (const k of ['star', 'heart', 'ring', 'gem']) this.pick(k, 0, 4, 3); _a.set(0, 3, 6); this.fx.explode(_a, 2, 'robot'); this.fx.explode(_a, 2, 'fire'); this.fx.explode(_a, 2, 'rainbow'); this.fx.shock(_a, 3, '#ffffff'); this.beam.set(true, _a, _b.set(0, 0, 1), 10, 1); this.fireball.set(true, _a, 1, 1); this.laser.set(true, _a, _c.set(4, 3, 6), 1); this.markLane(_a, 1);
    this.warmed.push(() => { this.clearAll(); this.lobby(); });
  }
  begin(i) { this.section = i; this.script = this.map.sections[i](this); this.wait = 0; this.secT = 0; this.audio.music(this.map.music[i]); }
  clearAll() { this.boostTo = 0; this.boostEnd = 0; this.team = false; this.strikeT = 0; this.lastSpecial = null; this.specialCall = 0; this.ringRow = 0; this.foes?.clear(); this.shots?.forEach(b => this.fx.bolts.kill(b.h)); if (this.shots) this.shots.length = 0; this.picks?.forEach(p => this.dropPick(p)); if (this.picks) this.picks.length = 0; if (this.bosses) for (const b of Object.values(this.bosses)) b.stop(); this.boss = null; this.beam.set(false, _a, _b.set(0, 0, -1), 0, 0); this.fireball.set(false, _a, 0, 0); this.laser.set(false, _a, _b, 0); this.markLane(null, 0); this.fx.target(null, '#fff', 0); this.fx.target(null, '#fff', 1); }

  // A spoken line: a recording from assets/audio/manifest.json ("voice") if there is one, otherwise the computer voice says the text
  // Radio call with a face. Talk that only adds colour waits its turn, so the screen never fills with it.
  radio(who, text, { clip = null, yell = false, time, force = false } = {}) { if (!force && this.time - (this.radioT ?? -9) < 6) return; this.radioT = this.time; this.ui.radio?.(who, text, { yell, time }); if (clip) this.line(clip, who, text); }
  // Who speaks: the player in solo, either hero with two players
  talker() { return this.mode === 'coop' ? (Math.random() < .5 ? 'yuki' : 'preston') : this.lead; }
  line(name, who, text) { if (!this.audio.clip?.(who ? `${name}_${who}` : name) && text) this.audio.say(text, who); }

  // --- one step of the game ---------------------------------------------------------------------------------------------------
  update(real) {
    // Slow motion and hit-stop bend game time; menus and cameras keep moving
    this.slowT = Math.max(0, this.slowT - real); const scale = this.stop > 0 ? .04 : this.slowT > 0 ? this.slowTo : 1; this.stop = Math.max(0, (this.stop ?? 0) - real); this.rate = damp(this.rate ?? 1, scale, scale < (this.rate ?? 1) ? 40 : 6, real); const dt = real * this.rate;
    this.time += dt; if (this.screen === 'play') this.playT += dt; if (this.lessonT > 0 && (this.lessonT -= dt) <= 0) this.both.forEach(h => h.lesson && this.learned(h));
    const fast = this.screen === 'lobby' ? 9 : this.screen === 'play' ? (this.boss ? 20 : SPEED) + this.boost * 16 : 4; this.speed = damp(this.speed, fast, 1.4, real); this.s += this.speed * dt; this.boost = damp(this.boost, this.boostTo ?? 0, 2, dt);
    this.rail.frame(this.s, this.frame, .55); this.rig.position.copy(this.frame.pos); this.rig.quaternion.copy(this.frame.quat); this.rig.updateMatrixWorld();
    if (this.screen === 'play') this.runScript(dt); this.talk.update();
    for (const h of this.both) h.update(dt, this.screen !== 'play' ? IDLE : h.human ? this.input.read(h.id, this.mode) : h.think(dt)); this.specialCall = Math.max(0, this.specialCall - dt); this.teamMove(dt);
    this.foes.update(dt); this.boss?.update(dt); this.moveShots(dt); this.movePicks(dt); if (this.combo && (this.comboT -= dt) <= 0) this.combo = 0;
    if (this.screen === 'win' && (this.partyT -= dt) < 0) { this.partyT = .75; const h = this.both[Math.random() < .5 ? 0 : 1]; this.fx.burst('confetti', _a.copy(h.pos).setY(h.pos.y + 1.6), { count: 26, speed: 9 }); this.fx.burst('star', _a, { count: 8, speed: 7, color: h.color }); this.fx.explode(_a.set((Math.random() - .5) * 34, 5 + Math.random() * 9, 24 + Math.random() * 14), 4 + Math.random() * 2, 'rainbow'); this.audio.play('explode', { vol: .35, pitch: 1.3 }); }
    this.fx.speedLines(clamp(this.boost + (this.screen === 'play' ? .12 : 0))); if (this.screen === 'play') this.reticles(); this.fx.update(dt, this.time);
    this.world.update(dt, { time: this.time, s: this.s, rigPos: this.rig.position, rigQuat: this.rig.quaternion, speed: this.speed }); this.camera(real); this.effects(real); if (this.screen === 'play' || this.screen === 'over') this.sendHud(); return dt;
  }
  runScript(dt) {
    this.secT += dt; const [a, b, len] = this.map.sky[this.section], to = lerp(a, b, smooth(0, len, this.secT)); this.tod = damp(this.tod, to, .6, dt); this.world.setTime(this.tod);
    if (this.ended || !this.script) return; if (this.wait === 'clear') { this.clearT -= dt; if (this.foes.count() && this.clearT > 0) return; } else if (this.wait === 'boss') { if (!this.bossGone) return; } else if ((this.wait -= dt) > 0) return;
    const r = this.script.next(); if (!r.done) { this.wait = r.value; this.clearT = 15; return; }
    if (this.section + 1 < this.map.sections.length) { this.begin(this.section + 1); this.audio.play('levelUp'); this.ui.announce('Checkpoint!', { kind: 'good' }); this.both.forEach(h => { if (h.out) h.revive(1); else h.heal(this.level === 'easy' ? 5 : this.level === 'normal' ? 2 : 1); }); } else this.win();
  }
  startBoss(kind, hp, o) { const b = this.boss = this.bosses[kind]; this.bossGone = false; b.start(hp, o); this.ui.announce(b.name + '!', { kind: 'boss' }); this.radio(this.talker(), 'Watch out!', { clip: 'watch', yell: true, force: true }); this.audio.music(o?.song || 'boss'); this.talk.cry(kind, 'intro', .6); this.talk.sound('growl', 'yuki', 1.5); this.talk.pup('big', { hero: 'preston', wait: 1.8 }); this.markBoss = this.time; }
  bossReady() { this.ui.announce('FIGHT!', { kind: 'warn' }); this.talk.king(['ready_' + this.boss?.kind, 'ready', 'intro'], this.boss?.K.ready ?? ''); }
  bossDown(b) { for (const h of this.both) h.safe = Math.max(h.safe, 9); this.audio.play('bossRoar', { pitch: .8 }); this.clearShots(_a.set(0, 0, -20), 200, null); this.score += Math.round(10000 * this.diff.score); this.ui.announce(b.name + ' defeated!', { kind: 'good' }); this.talk.sound('howl', null, 2.5); }
  win() { this.ended = true; this.playing = false; this.input.playing = false; this.screen = 'win'; this.camT = .1; this.partyT = .4; this.engine.setSplit(false); this.ui.show('win'); this.boss = null; this.both.forEach(h => { h.st.cheer = true; h.trail.setActive(false); h.safe = 99; if (h.out) h.revive(1); }); this.audio.music('victory'); this.line('win', this.talker(), 'We did it!'); this.talk.pup('won', { hero: 'yuki', wait: 2.4, force: true }); this.talk.pup('won', { hero: 'preston', wait: 5.4, force: true }); const n = this.hurts / (this.mode === 'coop' ? 2 : 1) / ({ normal: 1.3, hard: 2 }[this.level] ?? 1) / ((this.map.sections.length - 1) / 2), rank = !this.falls && n <= 5 ? 3 : this.falls <= 1 && n <= 14 ? 2 : 1; this.result = { mission: this.mission, stars: this.stars, score: this.score, robots: this.kills, time: this.playT, rank, next: FLIGHTS[FLIGHTS.indexOf(this.mission) + 1] ?? null }; this.resultT = 4; for (const h of this.both) this.fx.burst('confetti', h.pos, { count: 60, speed: 12 }); }
  heroOut(h) { this.falls++; if (this.both.some(o => o.human && !o.out)) { this.ui.announce(h.cfg.name + ' needs a life!', { kind: 'warn' }); return; } this.ended = true; this.playing = false; this.input.playing = false; this.screen = 'over'; this.fx.target(null, '#fff', 0); this.fx.target(null, '#fff', 1); this.slow(.3, 1.5); this.audio.music(null); this.audio.stinger('gameover'); this.overT = 1.8; this.talk.reset(); this.talk.sound('whimper', h.id, .3); this.talk.laugh(1.2); }
  resume() { if (this.level !== 'easy') { if (this.continues > 0) this.continues--; else return false; } this.score = Math.floor(this.score / 2); const keep = [this.mode, this.lead, this.mission, this.level]; this.start({ mode: keep[0], hero: keep[1], mission: keep[2], level: keep[3] }, this.section); return true; }

  // --- shots -------------------------------------------------------------------------------------------------------------------
  shoot(style, from, vel, o) { if (this.shots.length > 150) return; this.shots.push({ h: this.fx.bolts.spawn(style, from, vel), ours: true, t: 0, life: 1.6, r: .5, ...o, prev: from.clone() }); this.fx.flash(from, o.hero.color, .5); }
  mayShoot(n) { let k = 0; for (const b of this.shots) if (!b.ours) k++; return k + n <= this.diff.max; }
  shootFoe(style, from, vel, o = {}) { const h = this.fx.bolts.spawn(style, from, vel); h.size = (h.size ?? 1) * (o.size ?? 1); this.shots.push({ h, ours: false, t: 0, life: 7, r: .8 * (o.size ?? 1), ...o, prev: from.clone(), prey: this.both[Math.random() < .5 ? 0 : 1] }); }
  moveShots(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const b = this.shots[i], h = b.h, p = h.pos; b.t += dt; if (!h.alive) { this.shots.splice(i, 1); continue; } let dead = b.t > b.life || p.z > 11 || p.z < -150;
      if (b.ours) {
        const t = b.target; if (t && !t.dead && b.turn) { const sp = b.speed ? b.speed = b.speed : h.vel.length(); _b.copy(t.pos).sub(p); if (_b.z < 2) { _b.setLength(sp); h.vel.lerp(_b, 1 - Math.exp(-b.turn * dt)).setLength(sp); } }
      } else if (b.homing) { const t = b.prey.human && !b.prey.out ? b.prey : this.prey({}); if (p.z < -4) { const sp = lerp(20, 27, clamp(b.t / 2)); _b.copy(t.pos).sub(p).setLength(sp); h.vel.lerp(_b, 1 - Math.exp(-b.homing * dt)); h.vel.setLength(sp); } }
      if (!this.fx.bolts.moves) p.addScaledVector(h.vel, dt);
      if (!dead && b.ours) {
        for (const e of this.targets()) if (segment(b.prev, p, e.pos, (e.r ?? 1) + b.r)) { e.damage(b.dmg, b.hero, 'shot'); this.fx.burst(b.hero.id === 'yuki' ? 'sparkle' : 'plasma', p, { count: b.dmg > 2 ? 14 : 5, speed: 7 }); if (b.dmg > 2) this.fx.explode(p, 1.3, 'fire'); dead = true; break; }
        if (!dead) for (const o of this.shots) if (!o.ours && o.hp && !o.gone && segment(b.prev, p, o.h.pos, 1.2)) { o.gone = true; this.fx.explode(o.h.pos, 1.4, 'fire'); this.audio.play('hit', { vol: .5 }); this.score += 25; dead = true; break; }
      } else if (!dead && !b.gone) for (const u of this.both) if (u.human && !u.out && u.bubbleT <= 0 && segment(b.prev, p, u.group.position, .85 + b.r * .7)) { if (u.hit(1) || u.kick) { this.fx.burst('ember', p, { count: 12, speed: 9 }); dead = true; } break; }
      b.prev.copy(p); if (dead || b.gone) { this.fx.bolts.kill(h); this.shots.splice(i, 1); }
    }
  }
  clearShots(p, r, by) { for (const b of this.shots) if (!b.ours && !b.gone && b.h.pos.distanceTo(p) < r) { b.gone = true; this.fx.burst('sparkle', b.h.pos, { count: 5, speed: 5 }); if (by) { this.score += 10; by.gain(.004); } } }
  *targets() { for (const f of this.foes.list) if (!f.dead && f.t > .3 && f.pos.z > -120) yield f; if (this.boss && !this.boss.dead && this.boss.s.action !== 'intro') yield* this.boss.parts; }
  inReach() { for (const e of this.targets()) if (e.pos.z > -80) return true; return false; }
  // Aim help: the enemy closest to where the hero is pointing. `strong` prefers big targets, `wide` accepts any angle.
  pickTarget(h, strong = false, wide = false) {
    let best = null, low = 1e9; for (const e of this.targets()) { if (e.pos.z > h.pos.z - 4) continue; const d = -(e.pos.z - h.pos.z), off = Math.hypot(e.pos.x - h.pos.x - h.st.vx * d * .12, e.pos.y - h.pos.y - h.st.vy * d * .1); if (!wide && off > (!h.human || this.level === 'easy' || this.settings[h.id === 'yuki' ? 'autoYuki' : 'autoPreston'] ? 4 + d * .3 : this.level === 'hard' ? 2.5 + d * .11 : 3 + d * .16)) continue; let c = off + d * .12; if (strong) c -= (e.max ?? 60) * .35; if (e.boss) c += e.dead ? 40 : e.weak ? -6 : 0; if (e.s?.tumble) c -= 4; if (c < low) { low = c; best = e; } } return best;
  }
  karateTarget(h, from, range, skip) { let best = null, low = range; for (const e of this.targets()) { if (e.dead || skip?.has(e) && !e.boss || e.pos.z > 3) continue; const d = e.pos.distanceTo(from) + Math.hypot(e.pos.x - h.pos.x, e.pos.y - h.pos.y) * .4 + (e.boss ? 6 : 0) - (e.boss ? 14 : 0); if (d < low) { low = d; best = e; } } return best; }
  pupTarget(h, from, done) { let best = null, low = 80; for (const f of this.foes.list) { if (f.dead || done.has(f) || f.s.tumble || f.pos.z < -70 || f.pos.z > -3) continue; const d = f.pos.distanceTo(from) - (f.type === 'mech' ? 25 : 0); if (d < low) { low = d; best = f; } } if (!best && this.boss && !this.boss.dead && this.boss.s.action !== 'intro' && !done.has(this.boss)) { const b = this.boss, p = b.parts.find(p => !p.dead) ?? b.parts[0]; done.add(b); return { pos: p.pos, r: p.r, trip: by => b.trip(by) }; } return best; }
  pupFetch(h, from, done) { let best = null, low = 60; for (const p of this.picks) { if (p.dead || done.has(p) || p.kind === 'ring' || p.pos.z > 0) continue; const d = p.pos.distanceTo(from); if (d < low) { low = d; best = p; } } return best; }
  hitLine(from, dir, len, r, dmg, by) {
    const near = (p, R) => { const u = clamp(_c.copy(p).sub(from).dot(dir), 0, len); return _c.copy(from).addScaledVector(dir, u).distanceTo(p) < R; };
    for (const e of [...this.targets()]) if (near(e.pos, r + (e.r ?? 1))) { e.damage(dmg, by, 'beam'); if (Math.random() < .3) this.fx.burst(by.id === 'yuki' ? 'rainbow' : 'ember', e.pos, { count: 3, speed: 9 }); }
    for (const b of this.shots) if (!b.ours && !b.gone && near(b.h.pos, r + 1)) { b.gone = true; this.score += 10; this.fx.burst('sparkle', b.h.pos, { count: 4, speed: 5 }); }
  }
  blast(p, r, dmg, by, style) { this.fx.explode(p, r * .55, style); this.fx.shock(p, r, style === 'fire' ? '#ff9a3c' : '#ff8be0'); this.audio.play('explodeBig'); this.shake(1); this.flash(.55, style === 'fire' ? '#ffc070' : '#ffd0f5'); this.slow(.3, .3); this.rumble(by, 1, 1, 420); this.clearShots(p, r * 1.6, by); for (const e of [...this.targets()]) { const d = e.pos.distanceTo(p) - (e.r ?? 1); if (d < r) e.damage(dmg * lerp(1, .5, clamp(d / r)) * (e.boss ? .45 : 1), by, 'blast'); } }

  // Two specials close together set off the finishing move that gives the game its name
  onSpecial(h) { this.boostTo = .6; const p = this.partner(h); if (h.human) this.specialCall = 3; if (this.lastSpecial && this.lastSpecial.h === p && this.time - this.lastSpecial.t < 5) this.team = true; this.lastSpecial = { h, t: this.time };
    // With two players the partner's power jumps to full, so that both can set off the big move together
    if (h.human && p.human && !p.out && !p.sp && p.special < 1 && p.special > .4) { p.special = 1; this.audio.play('ready'); this.ui.hint(p.id, 'special'); this.ui.announce('Together!', { kind: 'good', who: p.id }); }
  }
  afterSpecial() { this.boostTo = 0; }
  // The big move waits until there is something to hit; then both riders leap at it, and the blast comes when they land
  teamMove(dt) {
    if (this.strikeT > 0 && (this.strikeT -= dt) <= 0) { _a.copy(this.strikeAt); this.fx.explode(_a, 12, 'rainbow'); this.fx.explode(_a, 9, 'fire'); this.fx.shock(_a, 40, '#ffffff'); this.audio.play('explodeBig', { pitch: .8 }); this.flash(.8, '#fff0fb'); this.shake(1); this.clearShots(_a, 200, this.both[0]); for (const e of [...this.targets()]) e.damage(e.boss ? 40 : 60, this.both[0], 'blast'); }
    if (!this.team || this.both.some(h => h.sp)) return; if (!this.playing || this.time - this.lastSpecial.t > 14) { this.team = false; return; }
    const t = this.pickTarget(this.both[0], true, true); if (!t || t.pos.z < -62) return; this.team = false; this.lastSpecial = null; (this.strikeAt ??= new V()).copy(t.pos); this.strikeT = .27;
    this.ui.announce('DRAGON KICK UNICORN STRIKE!', { kind: 'special' }); this.line('team', null, 'Dragon Kick Unicorn Strike!'); this.slow(.3, .9); for (const h of this.both) if (!h.out && h.bubbleT <= 0) { h.kickCool = 0; h.karate(); }
  }

  // --- score --------------------------------------------------------------------------------------------------------------------
  hitFx(f, by, how, boss) { if (how === 'shot' && this.time - (this.lastHit ?? 0) > .05) { this.lastHit = this.time; this.audio.play('hit', { vol: .32 }); } by?.gain(how === 'shot' ? .0028 : .0006); }
  scored(f, by) { this.kills++; this.combo++; this.comboT = 3.2; const mult = Math.min(5, 1 + Math.floor(this.combo / 6)); this.score += Math.round(f.k.pts * mult * this.diff.score); by?.gain(.026); if (this.combo % 10 === 0) { this.ui.announce(this.combo + ' combo!', { kind: 'good' }); this.audio.play('levelUp', { vol: .6 }); const id = by?.human ? by.id : this.talker(); if (this.combo % 20 === 0) this.line('woohoo', id); else this.talk.pup('praise', { hero: id, wait: .5 }); } const n = f.type === 'mech' ? 6 : Math.random() < .5 ? 1 : 0; for (let i = 0; i < n; i++) this.pick(i === 5 ? 'heart' : 'star', f.pos.x + (Math.random() - .5) * n * 1.4, f.pos.y + (Math.random() - .5) * n, f.pos.z, true); }
  bossScore(n) { this.score += Math.round(n * 12 * this.diff.score); }

  // --- pickups --------------------------------------------------------------------------------------------------------------------
  pick(kind, x, y, z = -165, pull = false) { const o = (this.pickPool[kind] ??= []).pop() ?? this.pickups.make(kind); this.rig.add(o.object); o.object.visible = true; const p = { kind, o, pos: o.object.position.set(clamp(x, -BOUNDS.x, BOUNDS.x), clamp(y, BOUNDS.bottom, BOUNDS.top), z), dead: false, fetch: true, pull, t: Math.random() * 3, take: h => this.take(p, h) }; this.picks.push(p); return p; }
  dropPick(p) { p.o.object.visible = false; this.pickPool[p.kind].push(p.o); }
  starTrail(n, x, y, shape = 'line') { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; shape === 'circle' ? this.pick('star', x + Math.cos(a) * 3, y + Math.sin(a) * 2.6, -165) : shape === 'wave' ? this.pick('star', x + Math.sin(i * .55) * 5, y + Math.cos(i * .4) * 2, -165 - i * 5) : this.pick('star', x, y, -165 - i * 5); } }
  rings(list) { list.forEach(([x, y], i) => { const p = this.pick('ring', x, y, -165 - i * 26); p.last = i === list.length - 1; p.all = list.length; }); }
  movePicks(dt) {
    for (let i = this.picks.length - 1; i >= 0; i--) {
      const p = this.picks[i]; p.t += dt; const was = p.pos.z; if (!p.held) p.pos.z += this.speed * dt * (p.pull ? .8 : 1);
      if (!p.dead && p.kind === 'ring') { if (was < 0 && p.pos.z >= 0) { let got = false; for (const h of this.fliers()) if (h.human && Math.hypot(h.pos.x - p.pos.x, h.pos.y - p.pos.y) < 3.3) { h.gain(.07); got = true; } if (got) { this.ringRow = (this.ringRow ?? 0) + 1; this.audio.play('ring', { pitch: 1 + Math.min(this.ringRow, 8) * .06 }); this.score += 200 * this.ringRow; this.fx.burst('rainbow', p.pos, { count: 26, speed: 9 }); this.boostTo = 1; this.boostEnd = this.time + .9; if (p.last && this.ringRow === p.all) this.allRings(p); } else this.ringRow = 0; if (p.last) this.ringRow = 0; } }
      else if (!p.dead) {   // the nearest hero pulls it in; while it is held it no longer drifts past
        let h = null, d = 1e9; for (const o of this.fliers()) { const q = p.pos.distanceTo(o.pos); if (q < d) { d = q; h = o; } }
        if (d < (h?.human ? 6 : 3.5) || h && p.pull && p.t > .5 && p.pos.z > -14 && d < 13) { p.held = (p.held || 0) + dt; p.pos.lerp(h.pos, 1 - Math.exp(-(p.pull ? 6 : 9) * dt)); }
        else p.held = 0;
        if (d < 1.7 || p.held > .4) this.take(p, h);
      }
      p.o.update(dt, p.t); if (p.dead || p.pos.z > 12) { this.dropPick(p); this.picks.splice(i, 1); }
    }
    if (this.boostEnd && this.time > this.boostEnd) { this.boostTo = 0; this.boostEnd = 0; }
  }
  // Every ring of a row: a big bang, power for everyone and a shower of stars
  allRings(p) { this.ui.announce('Superstar!', { kind: 'good' }); this.audio.play('levelUp'); this.line('woohoo', this.talker()); this.fx.explode(_a.copy(p.pos).setZ(-14), 5, 'rainbow'); for (const h of this.both) h.gain(.25); for (let i = 0; i < 10; i++) this.pick('star', p.pos.x + Math.cos(i * .63) * 3.5, p.pos.y + Math.sin(i * .63) * 3, -46 - i * 3); }
  take(p, h) {
    if (p.dead) return; p.dead = true; if (!h.human) h = this.partner(h);
    if (p.kind === 'star') { this.stars++; this.score += 50; h.gain(.016); this.audio.play('star', { pitch: 1 + (this.stars % 8) * .07 }); this.fx.burst('star', p.pos, { count: 7, speed: 6 }); if (this.stars >= this.nextLife) { this.nextLife += STAR_LIFE; const t = this.both.find(o => o.human && o.out) ?? h; if (t.out) t.revive(1); else t.lives++; this.audio.play('levelUp'); this.ui.announce('Extra life!', { kind: 'good', who: t.id }); } }
    else if (p.kind === 'heart') { const o = this.partner(h); if (o.human && o.out) o.revive(1); else h.heal(1); this.audio.play('heart'); this.talk.pup('pick', { wait: .5 }); } else if (p.kind === 'gem') { h.gain(.34); this.audio.play('gem'); this.fx.burst('plasma', p.pos, { count: 16, speed: 8, color: h.color }); }
  }

  // --- feel: shake, slow motion, flashes, cameras ------------------------------------------------------------------------------
  shake(v, soft) { if (soft) this.rumbleSoft = Math.max(this.rumbleSoft, v); else this.trauma = Math.min(1, Math.max(this.trauma, v)); }
  freeze(s) { this.stop = Math.max(this.stop ?? 0, s); }
  slow(to, s) { this.slowTo = to; this.slowT = s; }
  flash(v, c) { this.flashV = Math.max(this.flashV, v); this.engine.post.flashColor.value.set(c); }
  effects(dt) { const p = this.engine.post; this.flashV = damp(this.flashV, 0, 7, dt); p.flash.value = this.flashV < .004 ? 0 : this.flashV; this.trauma = Math.max(0, this.trauma - dt * 1.6); this.rumbleSoft = damp(this.rumbleSoft, 0, 8, dt); if (this.fill) this.fill.value = damp(this.fill.value, this.screen === 'win' ? .5 : this.screen === 'lobby' ? .34 : .16, 3, dt); }
  // A red striped danger zone shows where a boss is about to strike. It fills up until the hit.
  markLane(p, k) { const on = !!p && k > 0; if (!this.lane) { if (!on) return; this.lane = this.fx.warnLane(); } if (on) _c.set(p.x, p.y, 0); this.lane.set(on, _c, k, 4.4); }
  reticles() { this.both.forEach((h, i) => this.fx.target(h.human && !h.out && !h.kick ? this.pickTarget(h)?.pos ?? null : null, h.color, i)); }

  camera(dt) {
    this.camT += dt; const two = this.engine.split, t = this.time, sh = this.settings.calm ? .3 : 1, tr = (this.trauma ** 2 + this.rumbleSoft * .5) * sh;
    this.engine.views.forEach((view, i) => {
      if (i && !two) return; const c = this.cams[i], h = two ? this.both[i] : this.heroes[this.lead]; let P = _a, L = _b, fov = 60, rate = 6;
      if (this.screen === 'lobby') { const f = this.preview?.mode === 'solo' && this.heroes[this.preview.hero], a = Math.sin(t * .22) * .28 + (f ? Math.sign(f.pos.x) * -.25 : 0), d = f ? 7 : 9.4, x = f ? f.pos.x * .8 : 0; P.set(x + Math.sin(a) * d, 1.1 + Math.sin(t * .31) * .35, -Math.cos(a) * d); L.set(x, f ? .55 : 1.3, 0); fov = view.camera.aspect < 1.2 ? 62 : 44; rate = 3; }
      else if (this.screen === 'win') { const e = ease.inOut(clamp(this.camT / 2.4)), a = lerp(Math.PI, Math.sin(t * .3) * .16, e), d = lerp(13, 8.8, e); P.set(Math.sin(a) * d, lerp(4.2, 1.7, e), -Math.cos(a) * d); L.set(0, lerp(.8, .3, e), 0); fov = lerp(60, view.camera.aspect < 1.2 ? 70 : 48, e); rate = 9; }   // swings round to the front, where both heroes line up beside the results
      else {
        if (two) { P.set(h.pos.x * .78, h.pos.y * .66 + 4.2, 12.6); L.set(h.pos.x * .7 + h.st.vx * 1.5, h.pos.y * .54 + .6, -34); fov = 64; } else { P.set(h.pos.x * .6, h.pos.y * .62 + 4.2, 13); L.set(h.pos.x * .56 + h.st.vx * 2, h.pos.y * .52 + .6, -34); fov = 60; }
        const u = clamp(this.camT / 3.4); if (u < 1) { const e = ease.inOut(u), a = (1 - e) * 2.6 * (i ? -1 : 1); _c.set(Math.sin(a) * 12 + P.x, P.y + (1 - e) * 1.4, Math.cos(a) * P.z); P.copy(_c); L.lerp(h.pos, 1 - e ** 5); rate = 30; }
        fov += this.boost * 13 + (h.sp?.stage === 'release' ? 5 : 0);
      }
      const k = 1 - Math.exp(-rate * dt); c.pos.lerp(P, this.camT < dt * 2 ? 1 : k); c.look.lerp(L, this.camT < dt * 2 ? 1 : k); c.fov = damp(c.fov, fov, 5, dt); c.roll = damp(c.roll, this.screen === 'play' ? -h.st.vx * .055 : 0, 5, dt);
      const n = (o) => noise3(t * 14 + o * 17, i * 5, o) * tr; _a.copy(c.pos); _a.x += n(1) * 1.5; _a.y += n(2) * 1.3; _m.lookAt(_a, c.look, UP); _q.setFromRotationMatrix(_m); const cam = view.camera; cam.position.copy(_a).applyMatrix4(this.rig.matrixWorld); cam.quaternion.copy(this.rig.quaternion).multiply(_q).multiply(_q2.setFromAxisAngle(FWD, c.roll + n(3) * .09)); if (Math.abs(cam.fov - c.fov) > .01) { cam.fov = c.fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
      if (two || h) for (const o of two ? [h] : this.both) { _c.copy(o.group.position).applyMatrix4(this.rig.matrixWorld).project(cam); const s = o.view; s.x = _c.x * .5 + .5; s.y = .5 - _c.y * .5; s.visible = _c.z < 1; }
    });
    this.engine.aimSun(_a.set(0, 0, -16).applyMatrix4(this.rig.matrixWorld), this.world.sunDir);
  }
  sendHud() {
    const H = this.hud; for (const h of this.both) { const o = H[h.id]; o.hp = h.hp; o.maxHp = h.maxHp; o.lives = h.lives; o.special = h.special; o.pup = h.run ? 0 : h.pupCharge; o.human = h.human; o.device = h.human ? this.input.device(h.id, this.mode) : 'ai'; o.bubble = h.bubbleT > 0 || h.out; o.out = h.out; o.screen = h.view; }
    H.score = this.score; H.mission = this.mission; H.stars = this.stars; H.combo = this.combo; H.progress = clamp((this.section + clamp(this.secT / this.map.sky[this.section][2])) / this.map.sections.length); H.boss = this.boss && this.boss.on ? (this._b ??= {}, this._b.name = this.boss.name, this._b.hp = this.boss.hp / this.boss.max, this._b) : null; this.ui.hud(H);
  }
}
const IDLE = { x: 0, y: 0 }, UP = new V(0, 1, 0), FWD = new V(0, 0, 1), _q2 = new THREE.Quaternion(), _s = new V();
// Does the path from a to b pass within r of point p?
function segment(a, b, p, r) { _s.subVectors(b, a); const l = _s.lengthSq(), u = l ? clamp(((p.x - a.x) * _s.x + (p.y - a.y) * _s.y + (p.z - a.z) * _s.z) / l) : 0; const x = a.x + _s.x * u - p.x, y = a.y + _s.y * u - p.y, z = a.z + _s.z * u - p.z; return x * x + y * y + z * z < r * r; }
