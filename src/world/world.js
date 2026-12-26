// The world: sky, light, fog, and an endless canyon built in chunks around the players.
import * as THREE from '../../vendor/three.js';
import { loadHDRI } from '../engine.js';
import { G, assetURL } from '../lib/materials.js';
import { clamp, damp, rng } from '../lib/util.js';
import { Path } from './path.js';
import { Zones } from './zones.js';
import { U, now, setLook, applyFog } from './look.js';
import { createSky, Environment, sunAngle } from './sky.js';
import { CHUNK, TerrainChunk, section, terrainMaterial } from './terrain.js';
import { CloudPanorama, CloudSea, SEA, Puffs, bakePuffs, cloudSeaMaterial, puffMaterial } from './clouds.js';
import { Life, PropChunk, createAir } from './props.js';
import { Falls, fallMaterial } from './falls.js';
import { WaterChunk, waterMaterial } from './water.js';

const AHEAD = 6, BEHIND = 1, BUDGET = 2.5;       // chunks each way, and milliseconds of building per frame

export async function createWorld({ engine, rail, skySize = 2048 }) {
  const { scene, sun, post } = engine, root = new THREE.Group(); root.name = 'world'; scene.add(root);
  const path = new Path(rail), zones = new Zones(rail.seed), v = setLook(.25);
  const photos = await Promise.all(['dawn', 'day', 'sunset', 'night'].map(async n => { const map = await loadHDRI(assetURL(`assets/hdri/${n}.png`)), a = sunAngle(map); return { map, az: a.az, gain: ({ dawn: .7, day: .8, sunset: .6, night: .3 })[n] / Math.max(.05, a.mean) }; }));
  const clouds = new CloudPanorama(engine.renderer, skySize); G.sunDir.value.copy(now.sunDir); clouds.update(now.sunDir, 0, true);
  root.add(createSky(clouds)); applyFog(scene); scene.background = null;
  const env = new Environment(engine, photos, clouds); scene.environment = env.update(now.sunDir);
  const tMat = terrainMaterial(), wMat = waterMaterial(scene.environment), cMat = cloudSeaMaterial(), puffs = bakePuffs(engine.renderer), pMat = puffMaterial(puffs), sMat = puffMaterial(puffs, { rise: .16, near: [3, 14], bright: 1.05 }), fMat = fallMaterial();

  const air = createAir(); root.add(air.mesh);

  // Chunks are recycled: `slots` is a ring, each slot holds everything for one stretch of canyon.
  const slots = Array.from({ length: AHEAD + BEHIND + 1 }, () => { const t = new TerrainChunk(tMat), w = new WaterChunk(wMat), c = new CloudSea(cMat), p = new Puffs(pMat, 250), d = new PropChunk(), m = new Puffs(sMat, 70), f = new Falls(fMat, m), n = new Life(), g = new THREE.Group(); g.add(t.mesh, w.mesh, c.mesh, p.mesh, d.group, m.mesh, f.mesh, n.group); g.visible = false; root.add(g); return { k: null, t, w, c, p, d, f, n, g }; });
  let job = null, center = 0;
  function* fill(slot, k) { slot.g.visible = false; slot.k = k; const z0 = -k * CHUNK; yield* slot.t.build(path, zones, z0); yield; slot.w.build(slot.t.rows, z0); yield* slot.c.build(path, zones, z0); yield; banks(slot, k); yield; slot.f.build(k, slot.t, zones); yield; slot.n.build(k, slot.t.rows, zones); yield* slot.d.build(k, slot, zones, path); slot.g.visible = true; }
  // Cloud banks: heaps covering the sea of clouds, and a few loose ones high above the canyon.
  function banks(slot, k) {
    const p = slot.p, r = rng(k * 77 + zones.seed + 9), o = {}, cut = {}; p.clear();
    for (let i = 0; i < 200; i++) {
      const z = -(k + r()) * CHUNK; path.at(z, o); const q = zones.at(o.s), side = r.sign(), d = i < 60 ? 42 * r() : 36 + 270 * r() ** 1.3, x = o.x + side * d / o.c;
      if (q.cloud > .4) {
        const size = (12 + d * .07) * r.range(.7, 1.35), top = d < 38 ? -12.5 : -7 + d * .03; p.add(x, o.y + Math.min(SEA - 5 + CloudSea.height(x, z) + size * r.range(.05, .4), top - size * .5), z, size, r.int(4), r.range(-.25, .25), r.range(.85, 1), r.range(1.2, 1.8));
        if (i > 195) { const X = o.x + side * r.range(150, 280) / o.c, R = r.range(20, 32); for (let j = 0; j < 9; j++) { const h = (j % 3) / 3; p.add(X + r.range(-1, 1) * R * (1.2 - h), o.y + SEA + 6 + h * R * 2, z + r.range(-8, 8), R * (1.05 - h * .45), r.int(4), r.range(-.3, .3), 1, r.range(1, 1.35)); } }      // a tower of cloud
      } else if (i < 4) p.add(o.x + side * (60 + d * .6) / o.c, o.y + r.range(38, 90), z, r.range(14, 28), r.int(4), r.range(-.3, .3), r.range(.4, .75), r.range(1.4, 2.2));
      else if (i < 12) { section(path, zones, z, cut); const S = cut.side[side < 0 ? 0 : 1], size = r.range(8, 15); p.add(o.x + side * Math.max(30, S.w - r.range(-4, 14)) / o.c, o.y - 12 + size * .25, z, size, r.int(4), r.range(-.2, .2), r.range(.12, .26), r.range(1.8, 2.8)); }      // mist at the foot of the walls
    }
    p.commit(k);
  }
  const wanted = k => k >= center - BEHIND && k <= center + AHEAD;
  function nextJob() {
    for (let k = center; k <= center + AHEAD; k++) if (!slots.some(s => s.k === k)) { const s = slots.find(s => s.k === null || !wanted(s.k)); if (s) return fill(s, k); }
    for (let k = center - 1; k >= center - BEHIND; k--) if (!slots.some(s => s.k === k)) { const s = slots.find(s => s.k === null || !wanted(s.k)); if (s) return fill(s, k); }
    return null;
  }
  const chunkAt = s => Math.floor(-rail.pos(s).z / CHUNK);
  function stream(ms) { const end = performance.now() + ms; do { job ??= nextJob(); if (!job) return true; if (job.next().done) job = null; } while (performance.now() < end); return false; }

  const mood = {}; let lookAt = -1, envAt = -1, envWait = 0;
  const api = {
    time: 0, sunDir: now.sunDir, night: 0, root, zones, path, clouds,
    setMission(name, seed = rail.seed) { zones.reset(seed); for (const s of slots) { s.k = null; s.g.visible = false; } job = null; api.setTime(name === 'night' ? .75 : .22); envAt = -1; api.ready(0); },
    // Build everything around rail distance s now (loading screen, checkpoints).
    ready(s) { center = chunkAt(s); while (!stream(1000)); envAt = -1; },
    setTime(t) {
      if (t === lookAt) return; lookAt = t; api.time = t; setLook(t); api.night = now.night;
      sun.color.copy(now.sun); sun.intensity = now.I; G.sunDir.value.copy(now.sunDir); G.sunColor.value.copy(now.sun); G.night.value = now.night; G.rimColor.value.copy(now.sun).lerp(U.mid.value, .5);
      scene.environmentIntensity = now.env; post.saturation.value = now.sat; post.tint.value.copy(now.tint);
    },
    update(dt, { time = 0, s = 0, rigPos } = {}) {
      center = chunkAt(s); stream(BUDGET); U.baseY.value = rigPos ? rigPos.y : rail.pos(s).y;
      for (const c of slots) if (c.g.visible) { const far = c.k > center + 2 ? 1 : 0; c.t.lod(far); c.d.lod(far); c.n.show(now.night); }
      const here = zones.at(s, mood); air.rig.copy(rigPos ?? rail.pos(s)); air.amount.value = damp(air.amount.value, Math.max(now.night * .8, clamp(here.sakura * 1.3)), 1, dt); air.mesh.visible = air.amount.value > .02;
      envWait -= dt; clouds.update(now.sunDir, dt, envAt < 0);
      if (Math.abs(envAt - lookAt) > .004 && envWait <= 0 || envAt < 0) { env.update(now.sunDir); envAt = lookAt; envWait = .5; }
    },
  };
  api.setMission('day', rail.seed);
  return api;
}
