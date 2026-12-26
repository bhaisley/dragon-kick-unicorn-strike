// Every effect in the game. All positions are in rig space; everything hangs under `rig`.
//
//   const fx = createFX({ scene, rig, camera });
//   fx.burst('star', pos, { count: 12 }); fx.explode(pos, 2, 'robot'); fx.pop(pos, 'POW!', '#ff3fae');
//   const beam = fx.rainbowBeam(); beam.set(true, origin, dir, 60, 1);
//   fx.update(dt, time);     // once per frame, after the rig has moved
//
// Particles are written once at birth and animated by the graphics card, so thousands cost the CPU nothing.
import * as THREE from '../../vendor/three.js';
import { createRainbowBeam, createEnemyLaser } from './beam.js';
import { createBolts } from './bolts.js';
import { createExplosions } from './explosions.js';
import { createFireball } from './fireball.js';
import { createPops, createShields, createSpeedLines, createTargets, createWarnLane } from './overlays.js';
import { createParticles } from './particles.js';
import { makeNoiseVolume, makePuffAtlas, makeSpriteAtlas } from './textures.js';
import { createJets, createRibbons } from './trails.js';
const { uniform } = THREE.TSL;

// At most two moving lights. Short pulses (flashes) and held lights (beam, fireball) compete; the brightest win.
function createLights(root) {
  const lights = [0, 1].map(() => { const l = new THREE.PointLight('#ffffff', 0, 90, 2); l.castShadow = false; root.add(l); return l; });
  const asks = Array.from({ length: 12 }, () => ({ pos: new THREE.Vector3(), color: new THREE.Color(), power: 0, left: 0, life: 1, held: false })); let turn = 0;
  const ask = (pos, color, power, life, held) => {
    const a = asks.find(x => x.left <= 0) ?? asks[turn++ % asks.length]; a.pos.copy(pos); a.color.copy(color); a.power = power; a.life = a.left = life;
    a.held = held;
  };
  const now = a => a.left <= 0 ? 0 : a.held ? a.power : a.power * (a.left / a.life) ** 2;
  const put = (l, x) => { l.intensity = x ? Math.min(now(x), 9000) : 0; if (x) { l.position.copy(x.pos); l.color.copy(x.color); } };
  return {
    lights, pulse: (pos, color, power, life) => ask(pos, color, power, life, false), hold: (pos, color, power) => ask(pos, color, power, 1e-6, true),
    update(dt) {
      let a = null, b = null;
      for (const x of asks) { const p = now(x); if (p <= 0) continue; if (!a || p > now(a)) { b = a; a = x; } else if (!b || p > now(b)) b = x; }
      put(lights[0], a); put(lights[1], b);
      for (const x of asks) x.left = x.held ? 0 : x.left - dt;
    },
  };
}

export function createFX({ scene, rig, camera, quality = 1 } = {}) {
  const root = new THREE.Group(); root.name = 'fx'; (rig ?? scene).add(root);
  const ctx = {
    root, camera, time: 0, now: uniform(0), step: uniform(1 / 60), frame: uniform(0), steps: uniform(22), jitter: uniform(.75), density: 1, warm: true,
      warmables: [],
    noise: makeNoiseVolume(), puffs: makePuffAtlas(), atlas: makeSpriteAtlas(), lights: createLights(root),
  };
  const particles = createParticles(ctx), boom = createExplosions(ctx, particles), bolts = createBolts(ctx, particles), ribbons = createRibbons(ctx),
    jet = createJets(ctx);
  const pops = createPops(ctx), targets = createTargets(ctx), shields = createShields(ctx, particles), lines = createSpeedLines(ctx), live = []; let warmLeft = 4;
  const add = o => { live.push(o); const d = o.dispose; o.dispose = () => { const i = live.indexOf(o); if (i >= 0) { d?.(); live.splice(i, 1); } }; return o; };

  const fx = {
    root,
    update(dt) {
      ctx.time += dt; ctx.now.value = ctx.time; ctx.step.value = Math.max(dt, 1e-4); ctx.frame.value = (ctx.frame.value + 1) % 64; ctx.warm = warmLeft > 0;
      if (dt > 0 || ctx.warm) warmLeft--;
      root.updateWorldMatrix(true, false); boom.update(); bolts.update(dt); ribbons.update(dt); pops.update(dt); targets.update(dt); shields.update(dt);
      lines.update(dt); for (const o of live) o.update(dt);
      particles.flush(ctx.warm); boom.flush(ctx.warm); ctx.lights.update(dt);
      if (ctx.warm) for (const o of ctx.warmables) o.visible = true;
    },
    burst: particles.burst, explode: boom.explode, shock: boom.shock, flash: boom.flash, pop: pops.pop, prepareWords: pops.prepare, ribbon: ribbons.ribbon, jet, bolts, shield: shields.shield,
      speedLines: lines.speedLines, target: targets.target,
    rainbowBeam: () => add(createRainbowBeam(ctx, particles)), fireball: () => add(createFireball(ctx, particles)),
      enemyLaser: () => add(createEnemyLaser(ctx, particles)),
    warnLane: () => add(createWarnLane(ctx)),            // extra: { set(visible, pos, k 0..1, radius) }, a round danger zone in the heroes' plane
    // 0 = lightest .. 1 = full. Scales particle counts and the number of steps through fire and smoke.
    setQuality(q) { ctx.density = .45 + .55 * q; ctx.steps.value = Math.round(12 + 12 * q); ctx.jitter.value = q > .5 ? .75 : .4; },
    // Draw every effect invisibly for a few frames, so no shader has to be built in the middle of a fight.
    // Runs by itself after creation; call it again after engine.setQuality().
    warm(frames = 4) { warmLeft = frames; },
    get stats() { return { particles: particles.live, bolts: bolts.list.length }; },
    ctx,
  };
  fx.setQuality(quality); return fx;
}
