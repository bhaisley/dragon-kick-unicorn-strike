// The world: sky, light, fog, and an endless canyon built in chunks around the players.
import * as THREE from '../../vendor/three.js';
import { loadHDRI } from '../engine.js';
import { sleeper } from '../lib/sleeper.js';
import { G, assetURL } from '../lib/materials.js';
import { clamp, damp, lerp, rng } from '../lib/util.js';
import { Path } from './path.js';
import { Zones } from './zones.js';
import { U, W, now, setLook, setLand, applyFog } from './look.js';
import { createSky, Environment, sunAngle } from './sky.js';
import { CHUNK, TerrainChunk, section, terrainMaterial } from './terrain.js';
import { CloudPanorama, CloudSea, SEA, Puffs, bakePuffs, cloudSeaMaterial, puffMaterial } from './clouds.js';
import { Life, PropChunk, createAir } from './props.js';
import { Falls, fallMaterial } from './falls.js';
import { WaterChunk, waterMaterial } from './water.js';

const AHEAD = 6, BEHIND = 1, BUDGET = 2.5;       // chunks each way, and milliseconds of building per frame

export async function createWorld({ engine, rail, skySize = 2048 }) {
  const { scene, sun, post } = engine, root = new THREE.Group(); root.name = 'world'; scene.add(root);
  const path = new Path(rail), zones = new Zones(rail.seed); setLook(.25);
  const photos = await Promise.all(['dawn', 'day', 'sunset', 'night'].map(async n => {
    const map = await loadHDRI(assetURL(`assets/hdri/${n}.png`)), a = sunAngle(map);
    return { map, az: a.az, gain: ({ dawn: .7, day: .8, sunset: .6, night: .3 })[n] / Math.max(.05, a.mean) };
  }));
  const clouds = new CloudPanorama(engine.renderer, skySize); G.sunDir.value.copy(now.sunDir); clouds.update(now.sunDir, 0, true);
  root.add(createSky(clouds)); applyFog(scene); scene.background = null;
  const env = new Environment(engine, photos, clouds); scene.environment = env.update(now.sunDir);
  const tMat = terrainMaterial(), wMat = waterMaterial(scene.environment), cMat = cloudSeaMaterial(),
    puffs = bakePuffs(engine.renderer), pMat = puffMaterial(puffs),
    sMat = puffMaterial(puffs, { rise: .16, near: [3, 14], bright: 1.05 }), fMat = fallMaterial();

  const air = createAir(); root.add(air.mesh);

  // Chunks are recycled: `slots` is a ring, each slot holds everything for one stretch of canyon.
  const slots = Array.from({ length: AHEAD + BEHIND + 1 }, () => {
    const spray = new Puffs(sMat, 70), group = new THREE.Group();
    const slot = { k: null, group, terrain: new TerrainChunk(tMat), water: new WaterChunk(wMat), sea: new CloudSea(cMat), puffs: new Puffs(pMat, 250), props: new PropChunk(), falls: new Falls(fMat, spray), life: new Life() };
    group.add(slot.terrain.mesh, slot.water.mesh, slot.sea.mesh, slot.puffs.mesh, slot.falls.mesh, spray.mesh, slot.props.group, slot.life.group);
    sleeper(group).visible = false; root.add(group); return slot;
  });
  let job = null, center = 0;
  // Builds one chunk in small steps; every `yield` is a place where the rest can wait for the next frame.
  function* fill(slot, k) {
    const z0 = -k * CHUNK; slot.group.visible = false; slot.k = k;
    yield* slot.terrain.build(path, zones, z0); yield;
    slot.water.build(slot.terrain.rows, z0); yield;
    yield* slot.sea.build(path, zones, z0); yield;
    banks(slot.puffs, k); yield;
    slot.falls.build(k, slot.terrain, zones); yield;
    slot.life.build(k, slot.terrain.rows, zones); yield;
    yield* slot.props.build(k, slot.terrain, zones); slot.group.visible = true;
  }
  // Cloud banks: heaps covering the sea of clouds, and a few loose ones high above the canyon.
  function banks(p, k) {
    const r = rng(k * 77 + zones.seed + 9), o = {}, cut = {}; p.clear();
    for (let i = 0; i < 200; i++) {
      const z = -(k + r()) * CHUNK; path.at(z, o); const q = zones.at(o.s), side = r.sign(), d = i < 60 ? 42 * r() : 36 + 270 * r() ** 1.3, x = o.x + side * d / o.c;
      if (q.cloud > .4) {
        const size = (12 + d * .07) * r.range(.7, 1.35), top = (d < 38 ? -12.5 : -7 + d * .03) - size * .5, y = SEA - 5 + CloudSea.height(x, z) + size * r.range(.05, .4);
        p.add(x, o.y + Math.min(y, top), z, size, r.int(4), r.range(-.25, .25), r.range(.85, 1), r.range(1.2, 1.8));
        if (i > 195) tower(p, r, o.x + side * r.range(150, 280) / o.c, o.y + SEA + 6, z);
      } else if (i < 4) {
        p.add(o.x + side * (60 + d * .6) / o.c, o.y + r.range(38, 90), z, r.range(14, 28), r.int(4), r.range(-.3, .3), r.range(.4, .75), r.range(1.4, 2.2));
      } else if (i < 14) {                                    // thin mist on the river, clear of the walls
        section(path, zones, z, cut); const size = r.range(5, 9), room = cut.side[side < 0 ? 0 : 1].w - size * 2.4;
        if (room > 21) p.add(o.x + side * lerp(21, room, r() ** .5) / o.c, o.y - 13 + size * .4, z, size, r.int(4), r.range(-.15, .15), r.range(.14, .3), r.range(1.8, 2.6));
      }
    }
    p.commit(k);
  }
  function tower(p, r, x, y, z) {
    const R = r.range(20, 32);
    for (let j = 0; j < 9; j++) {
      const h = (j % 3) / 3;
      p.add(x + r.range(-1, 1) * R * (1.2 - h), y + h * R * 2, z + r.range(-8, 8), R * (1.05 - h * .45), r.int(4), r.range(-.3, .3), 1, r.range(1, 1.35));
    }
  }

  const wanted = k => k >= center - BEHIND && k <= center + AHEAD;
  // The nearest missing chunk, ahead first.
  function nextJob() {
    for (let i = 0; i < slots.length; i++) {
      const k = center + (i <= AHEAD ? i : AHEAD - i); let free = null, there = false;
      for (const s of slots) { if (s.k === k) there = true; else if (s.k === null || !wanted(s.k)) free ??= s; }
      if (!there) return free && fill(free, k);
    }
    return null;
  }
  const spot = new THREE.Vector3(), chunkAt = s => Math.floor(-rail.pos(s, spot).z / CHUNK);
  // Works on chunks for at most `ms` milliseconds. True when nothing is left to do.
  function stream(ms) {
    const end = performance.now() + ms;
    do { job ??= nextJob(); if (!job) return true; if (job.next().done) job = null; } while (performance.now() < end);
    return false;
  }

  const mood = {}; let near = 2, lookAt = -1, envAt = -1, envWait = 0;
  const api = {
    time: 0, sunDir: now.sunDir, night: 0, root, zones, path, clouds,
    // land: 'earth', 'ice' or 'space'. time: on the scale of that land (see look.js).
    setMission(name, seed = rail.seed, land = 'earth', time = name === 'night' ? .75 : .22) {
      setLand(land); lookAt = -1; air.many(W.air.value > .5);
      zones.reset(seed, land);
      for (const s of slots) {
        s.k = null;
        s.group.visible = false;
      }
      job = null;
      api.setTime(time);
      envAt = -1;
      api.ready(0);
    },
    // 'low' thins out the clouds and brings the coarse models closer.
    setDetail(tier) { near = tier === 'low' ? 1 : 2; U.puffs.value = tier === 'low' ? .55 : tier === 'medium' ? .8 : 1; },
    // Build everything around rail distance s now (loading screen, checkpoints).
    ready(s) { center = chunkAt(s); while (!stream(1000)); envAt = -1; },
    setTime(t) {
      if (t === lookAt) return; lookAt = t; api.time = t; setLook(t); api.night = now.night;
      sun.color.copy(now.sun);
      sun.intensity = now.I;
      G.sunDir.value.copy(now.sunDir);
      G.sunColor.value.copy(now.sun);
      G.night.value = now.night;
      G.rimColor.value.copy(now.sun).lerp(U.mid.value, .5);
      scene.environmentIntensity = now.env; post.saturation.value = now.sat; post.tint.value.copy(now.tint);
    },
    update(dt, { time = 0, s = 0, rigPos } = {}) {
      center = chunkAt(s); stream(BUDGET); const at = rigPos ?? rail.pos(s, spot); U.baseY.value = at.y;
      for (const c of slots) if (c.group.visible) { const far = c.k > center + near ? 1 : 0; c.terrain.lod(far); c.props.lod(far); c.life.show(now.night); }
      const here = zones.at(s, mood);
      air.rig.copy(at);
      air.amount.value = damp(air.amount.value, Math.max(now.night * .8, W.air.value, clamp(here.sakura * 1.3)), 1, dt);
      air.mesh.visible = air.amount.value > .02;
      envWait -= dt; clouds.update(now.sunDir, dt, envAt < 0);
      if (Math.abs(envAt - lookAt) > .004 && envWait <= 0 || envAt < 0) { env.update(now.sunDir); envAt = lookAt; envWait = .5; }
    },
  };
  api.setMission('day', rail.seed);
  return api;
}
