// Boot, menus and the main loop.
import * as THREE from '../vendor/three.js';
import { createEngine } from './engine.js';
import { CONFIG } from './config.js';
import { Rail } from './lib/rail.js';
import { texturesReady } from './lib/materials.js';
import { createWorld } from './world/world.js';
import { createFX } from './fx/fx.js';
import { createAudio } from './audio/audio.js';
import { createUI } from './ui/ui.js';
import { createInput } from './input.js';
import { createFullscreen } from './bigscreen.js';
import { createYuki } from './heroes/yuki.js';
import { createPreston } from './heroes/preston.js';
import { FILL, brighten, createSculpt, dress, dressMount, dressPup, loadModel } from './heroes/sculpt.js';
import { createCorgi } from './heroes/corgi.js';
import { addBoss, addRobot, ROBOTS } from './enemies/models.js';
import { Game } from './game/game.js';
import { MISSIONS } from './game/level.js';
import { COMIC } from './game/hero.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search);
// The menus remember these between visits and report them through onSetting
const settings = { quality: 'auto', autoYuki: true, autoPreston: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
const nextFrame = () => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 60); });
// Finished 3D models of the riders, with the colours they were painted in. Without the file the rider built in code flies.
const SCULPTS = { preston: ['assets/models/preston.glb?v=42ce30d6', { hair: '#3a261d', skin: '#edb08c', outfit: '#d9d9e0' }], yuki: ['assets/models/yuki.glb?v=bc322229', { hair: '#3a261d', skin: '#edb08c', outfit: '#d9d9e0' }], pupBlue: ['assets/models/shuki.glb?v=584562f5'], pupRed: ['assets/models/taco.glb?v=916e6121'], unicorn: ['assets/models/unicorn.glb?v=9b52a11b', { hide: 'white', own: { mount: '#d9d9e4' }, side: -1, rider: [0, .14, -.04], pup: [0, -.14, .34], pupSize: .74 }], dragon: ['assets/models/dragon.glb?v=3d396da6', { hide: 'red', own: { mount: '#b8130d' }, side: 1, rider: [0, .1, .22], pup: [0, -.36, .12], pupSize: .74 }], watcher: ['assets/models/watcher.glb?v=69a0c0a9'], saucer: ['assets/models/saucer.glb?v=5a71c1fe'], mech: ['assets/models/mech.glb?v=f4d5b733'], boss_king: ['assets/models/boss_king.glb?v=896f112d'], boss_penguin: ['assets/models/boss_penguin.glb?v=4894a3c4'], boss_yeti: ['assets/models/boss_yeti.glb?v=f21566af'], boss_shark: ['assets/models/boss_shark.glb?v=565e4fe7'], boss_mothership: ['assets/models/boss_mothership.glb?v=acb20abe'], boss_mech: ['assets/models/boss_mech.glb?v=5025e1b7'] };
const errors = window.ERRORS = [];
addEventListener('error', e => errors.push(String(e.message))); addEventListener('unhandledrejection', e => errors.push(String(e.reason?.stack ?? e.reason)));

window.BOOTED = true; $('#fail').hidden = true;
let game, ui, audio, engine, input, full, last = null, paused = false, shown = 'loading', opened = 0, quiet = 0, told = false, dropped = false, lost = false;
const callbacks = {
  onStart(o) { last = o; paused = false; shown = 'none'; audio.muffle(0); audio.stinger('start'); engine.renew(o.mode === 'coop'); game.start(o); pointer(); $('#game').focus({ preventScroll: true }); },
  onResume() { if (dropped) { dropped = false; if (!full.on) full.set(true); } paused = false; shown = 'none'; ui.show('none'); input.playing = true; audio.muffle(0); pointer(); },
  onQuit() { paused = false; audio.muffle(0); game.lobby(); show('title'); },
  onRestart() { callbacks.onStart(last); },
  // From the results screen this goes on to the next mission, from the game over screen back to the last checkpoint
  onContinue() { if (game.screen === 'win') return callbacks.onStart({ ...last, mission: game.result.next ?? last.mission }); paused = false; shown = 'none'; pointer(); engine.renew(); if (!game.resume()) callbacks.onStart(last); },
  onLook(hero, look) { game?.heroes[hero].model.setLook(look); },
  onSetting(k, v) { settings[k] = v; if (k === 'full') { if (v && !full.on) full.want?.(); } else if (k === 'quality') { if (engine) { engine.auto = v === 'auto'; engine.setQuality(v); } } else if (k === 'music' || k === 'sfx' || k === 'voice') { audio.setVolume({ [k]: v }); if (k === 'voice' && shown !== 'loading') audio.clip('woohoo_yuki'); } },
  onPause() { pause(); },
  onFull() { full.toggle(); },
  onSwap() { if (!input.pads.length) return; input.swapped = !input.swapped; keep('swapped', input.swapped); audio.play('select'); devices(); ui.hop('yuki'); ui.hop('preston'); },
  onSound(n) { audio.unlock(); audio.play(n); },
  onPreview(o) { if (o.mission) audio.bring(MISSIONS[o.mission].songs); if (game) { game.preview = o; devices(); } },
};
// What is remembered between visits besides the settings
const keep = (k, v) => { try { v ? localStorage.setItem('dk-' + k, 1) : localStorage.removeItem('dk-' + k); } catch { /* private window */ } }, kept = k => { try { return !!localStorage.getItem('dk-' + k); } catch { return false; } };
// Hands slip: pinching, swiping back, the right-click menu and closing the tab do not end a flight by accident
addEventListener('wheel', e => e.preventDefault(), { passive: false }); addEventListener('contextmenu', e => e.preventDefault()); for (const t of ['gesturestart', 'gesturechange']) addEventListener(t, e => e.preventDefault(), { passive: false });
addEventListener('beforeunload', e => { if (game?.screen === 'play' && !lost) e.preventDefault(); });
// Presses made before a page opened do not count. Results and the pause menu wait a moment, so that the presses of a child who is still fighting do nothing there
let still = 0; const pointer = () => { document.body.style.cursor = ''; clearTimeout(still); still = setTimeout(() => { if (shown === 'none') document.body.style.cursor = 'none'; }, 1800); };   // the mouse pointer hides during a flight
addEventListener('pointermove', pointer);
function show(s) { shown = s; pointer(); ui.show(s); input.menu.length = 0; opened = performance.now(); quiet = s === 'results' || s === 'gameover' ? opened + 1200 : s === 'pause' ? opened + 1000 : 0; for (const p of input.pads) p.rep = Infinity; if (s === 'title') devices(); }
function devices() { if (!game) return; const mode = game.preview?.mode ?? 'coop'; ui.title(Object.fromEntries(['yuki', 'preston'].map(id => [id, { human: mode === 'coop' || game.preview?.hero === id, device: input.device(id, mode) }]))); }
function pause() { if (paused || game.screen !== 'play') return; paused = true; input.playing = false; audio.play('pause'); audio.muffle(.8); show('pause'); }

// What to read out to whoever is asked for help
function about() {
  const u = navigator.userAgent, name = u.match(/(Firefox|Edg|OPR|Chrome|Version)\/([\d.]+)/), os = u.match(/\(([^)]*)\)/)?.[1] ?? '', b = engine?.renderer.backend; let card = '';
  try { const i = b?.device?.adapterInfo; if (i) card = [i.vendor, i.architecture, i.description].filter(Boolean).join(' '); else { const gl = b?.gl ?? document.createElement('canvas').getContext('webgl2'); if (gl) card = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER); else card = 'no WebGL 2'; } } catch { /* unknown */ }
  return `Browser: ${name ? name[1].replace('Version', 'Safari').replace('Edg', 'Edge') + ' ' + name[2] : u} (${os})\nDrawing: ${!engine ? 'not started' : engine.webgpu ? 'WebGPU' : 'WebGL 2'}\nGraphics card: ${card || 'unknown'}\nStep: ${window.READY ? 'game' : Math.round(at * 100) + ' %'}`;
}
let at = 0;
function trouble(title, text, why = '') { $('#hello')?.remove(); const f = $('#fail'); f.querySelector('h1').textContent = title; f.querySelector('div').textContent = text; f.querySelector('pre').textContent = [why, about()].filter(Boolean).join('\n'); f.hidden = false; $('#ui').hidden = true; }
// WebGPU draws best. A browser whose WebGPU cannot draw the game (or never answers) gets WebGL 2 from then on, until the browser is updated.
const simple = () => { try { return localStorage.getItem('dk-webgl') === navigator.userAgent; } catch { return false; } };
function simpler(why) { if (Q.has('gl') || Q.has('webgpu') || simple() || game?.screen === 'play') return; console.warn('Drawing with WebGL 2 instead: ' + why); try { localStorage.setItem('dk-webgl', navigator.userAgent); } catch { return; } if (simple()) location.reload(); }
// Is there really a picture? A tiny copy of it is one flat colour when the graphics card shows nothing.
let flat = 0, looks = Q.has('dry') && !Q.has('flat') ? 9 : 0; const eye = document.createElement('canvas'), sight = eye.getContext('2d', { willReadFrequently: true }); eye.width = 16; eye.height = 9;
function check() {
  if (looks >= 5 || shown !== 'title' || document.hidden || ++check.n % 20) return; looks++; let lo = 255, hi = 0; try { sight.clearRect(0, 0, 16, 9); sight.drawImage($('#view'), 0, 0, 16, 9); const d = sight.getImageData(0, 0, 16, 9).data; for (let i = 0; i < d.length; i += 4) { const v = d[i] * d[i + 3] / 255; lo = Math.min(lo, v); hi = Math.max(hi, v); } } catch { return; }
  if (hi - lo > 6) { looks = 9; return; } if (++flat < 5) return; if (engine.webgpu) simpler('the picture stays empty'); if (!engine.webgpu || Q.has('webgpu')) trouble('No picture', 'Your browser runs the game but shows no picture. Try Chrome or Edge, or turn on graphics acceleration in the settings of this browser.');
} check.n = 0;
// The page starts with a title picture of its own (index.html), which makes way once the same picture is there in the game's own page
function hideHello() { const hello = $('#hello'); if (!hello) return; const go = () => { hello.classList.add('gone'); setTimeout(() => hello.remove(), 600); }; Promise.race([Promise.allSettled([...document.querySelectorAll('#ui .loading img')].map(i => i.decode())), new Promise(done => setTimeout(done, 8000))]).then(go); }
async function boot() {
  input = createInput(); input.swapped = kept('swapped'); input.onhit = hero => { if (shown === 'title') ui.hop(hero); }; audio = createAudio(); full = createFullscreen({
    // `chosen` is false when the browser left full screen by itself (Esc). That pauses a flight, and the next visit still starts in full screen.
    onchange(on, chosen) { ui.full(on, chosen); },
    onleave() { if (game?.screen === 'play' && !paused) { dropped = true; pause(); } },
    locked: () => game?.screen === 'play' && !paused,
    onwait() { ui.note('Press V for full screen'); },
  });
  ui = createUI($('#ui'), callbacks, { full: full.can }); Object.assign(settings, ui.settings); await ui.ready; ui.show('loading'); ui.loading(.02, ''); hideHello();
  // A first start can be slow, because the graphics card prepares every effect. Say so, with the facts for whoever helps.
  const begun = performance.now(); let word = null; const patience = () => { if (performance.now() - begun < 12000) return; if (!word) { word = document.createElement('pre'); word.style.cssText = 'position:absolute;left:0;right:0;bottom:10px;margin:0;padding:0 20px;white-space:pre-wrap;text-align:center;font:600 13px/1.4 system-ui;text-shadow:0 1px 3px #000;z-index:20;pointer-events:none'; $('#ui').append(word); } word.textContent = `Getting the pictures ready can take a minute. Please wait.\n${about().replaceAll('\n', '   ')}`; }, watch = setInterval(() => { if (!window.READY) return patience(); clearInterval(watch); word?.remove(); }, 1000);
  // The signs of the flight are shown once under the loading picture. That goes on during all the steps, so each step lets a few pictures through.
  const limit = {}, signs = ui.rehearse(limit).catch(e => console.warn(e)).then(() => { limit.done = true; console.debug(`boot signs: ${Math.round(performance.now() - begun)} ms${limit.over ? ', cut short' : ''}`); });
  const step = async (p, f) => { at = p; ui.loading(p, ''); patience(); for (let n = limit.done ? 1 : 3; n; n--) await nextFrame(); const t = performance.now(), r = await f(); console.debug(`boot ${p}: ${Math.round(performance.now() - t)} ms`); return r; };
  const slow = setTimeout(() => simpler('WebGPU did not answer'), 20000);
  engine = await step(.06, () => { const q = Q.get('q') ?? settings.quality; return createEngine({ canvas: $('#view'), quality: q === 'auto' ? 'high' : q, auto: q === 'auto', forceWebGL: Q.has('gl') || (simple() && !Q.has('webgpu')), dpr: +Q.get('dpr') || undefined }); });
  clearTimeout(slow); let bad = 0; engine.renderer.backend.device?.addEventListener('uncapturederror', e => { if (++bad === 6) simpler(e.error?.message ?? ''); });
  if (Q.has('dry')) engine.render = engine.draw = () => {};                   // for tests: everything except drawing
  const onLost = engine.renderer.onDeviceLost; engine.renderer.onDeviceLost = info => {
    lost = true; onLost.call(engine.renderer, info); engine.renderer.setAnimationLoop(null); audio.music(null);
    const f = $('#fail'); f.querySelector('h1').textContent = 'The picture stopped'; f.querySelector('div').textContent = 'Press any key or tap the screen to start again.'; f.querySelector('pre').textContent = info.message ?? ''; f.hidden = false; $('#ui').hidden = true;
    for (const e of ['keydown', 'pointerdown']) addEventListener(e, () => location.reload(), { once: true });
  };
  // The bar follows the megabytes of the models, which are most of the download
  const got = {}, megabytes = () => { const l = Object.values(got), sum = i => l.reduce((a, x) => a + x[i], 0); return l.length === Object.values(SCULPTS).length && l.every(x => x[1]) ? [sum(0), sum(1)] : null; };
  const arriving = Object.fromEntries(Object.entries(SCULPTS).map(([id, [file]]) => [id, Q.has('plain') ? null : loadModel(file, (n, all) => { got[id] = [n, all]; })]));
  const rail = new Rail(1), rig = new THREE.Group(); engine.scene.add(rig);
  const fx = await step(.16, () => createFX({ scene: engine.scene, rig, camera: engine.camera }));
  const models = {};
  models.yuki = await step(.24, () => createYuki()); models.preston = await step(.36, () => createPreston());
  for (const [k, p] of [['pupBlue', CONFIG.pups.blue], ['pupRed', CONFIG.pups.red]]) models[k] = await step(.46, () => createCorgi({ collar: p.collar, blaze: p.blaze }));
  const follow = setInterval(() => { const m = megabytes(); if (m && m[0] <= m[1]) ui.loading(at = .46 + .08 * m[0] / m[1], `Loading ${(m[0] / 1e6).toFixed(0)} of ${(m[1] / 1e6).toFixed(0)} MB`); }, 250);
  for (const id in SCULPTS) { const g = Q.has('plain') ? null : await arriving[id]; if (g) id.startsWith('boss_') ? addBoss(id.slice(5), g) : ROBOTS.includes(id) ? addRobot(id, g) : id === 'unicorn' ? dressMount(models.yuki, g, SCULPTS[id][1]) : id === 'dragon' ? dressMount(models.preston, g, SCULPTS[id][1]) : id.startsWith('pup') ? dressPup(models[id], g) : dress(models[id], createSculpt(g, SCULPTS[id][1])); }
  clearInterval(follow); for (const m of Object.values(models)) brighten(m.group);
  const world = await step(.54, () => createWorld({ engine, rail })); await step(.7, () => texturesReady());
  // The lower picture settings use fewer particles, simpler explosions and thinner clouds
  const detail = () => { fx.setQuality({ medium: .6, low: .3 }[engine.tier] ?? 1); world.setDetail(engine.tier); }; detail(); engine.onquality = () => { detail(); fx.warm(); };
  game = window.GAME = new Game({ engine, world, rail, rig, fx, audio, ui, input, models, settings }); game.fill = FILL;
  const touchUI = () => { if (input.touch !== null) return; input.touch = undefined; input.lastDevice = 'touch'; input.thumbs = true; ui.touch(s => { if (s.x || s.y || s.blast || s.karate || s.special || s.pup) { input.lastDevice = 'touch'; input.thumbs = true; } input.touch = s; if (s.pause) pause(); }); };
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) touchUI(); else addEventListener('touchstart', touchUI, { once: true, passive: true });
   input.onpad = () => { if (game.screen === 'play' && !paused && input.pads.length < (boot.pads ?? 0)) pause(); boot.pads = input.pads.length; devices(); };
  const fit = () => engine.resize(innerWidth, innerHeight); engine.onresize = () => { idle = 0; }; addEventListener('resize', fit); fit();
  try { await document.fonts.load('400 40px "Dela Gothic One"', 'POW!'); } catch { /* drawn in another font */ } fx.prepareWords(engine.renderer, COMIC);
  // Draw every robot, boss and effect once behind the loading screen, so nothing stutters the first time it shows up.
  // First everything is only looked at, a few things at a time so that the bar keeps moving. That orders a program for each kind of thing, and
  // the graphics card builds them side by side. When all are there, everything is drawn once, for one player and for two.
  // Firefox builds them one after the other all the same, and holds up everything else meanwhile, so there only a few are ordered at a time.
  const jobs = [], most = /firefox/i.test(navigator.userAgent) ? 6 : 1e3; let built = 0; const open = []; const order = async (from, to) => {
    const all = []; engine.scene.traverse(o => { if (o.isMesh || o.isSprite || o.isPoints || o.isLine) { all.push([o, o.layers.mask]); o.layers.mask = 0; } });
    for (let i = 0, n = 4, took; i < all.length; i += n, n = took < 100 ? n * 2 : took > 300 ? Math.max(1, n >> 1) : n) {
      const some = all.slice(i, i + n), t = performance.now(), had = jobs.length; for (const [o, m] of some) o.layers.mask = m; await engine.draw(jobs); for (const [o] of some) o.layers.mask = 0;
      for (const j of jobs.slice(had)) open.push(j.then(() => { built++; })); while (jobs.length - built > most) await open.shift(); took = performance.now() - t; ui.loading(at = from + (to - from) * Math.min(1, (i + n) / all.length), ''); await nextFrame();
    }
    for (const [o, m] of all) o.layers.mask = m;
  };
  world.setMission('day', 1); world.setTime(.45); await step(.76, () => game.warm(true));
  for (const two of [false, true]) { engine.setSplit(two); game.update(1 / 60); const hide = showAll(engine.scene); await step(two ? .81 : .78, () => order(two ? .81 : .78, two ? .84 : .81)); hide(); }
  await step(.84, async () => { const all = Promise.all(open).then(() => { setTimeout(() => { limit.over = true; }, 1200); return signs; }); let done = false; all.then(() => { done = true; }); while (!done) { ui.loading(at = .84 + .1 * built / (jobs.length || 1), ''); await Promise.race([all, new Promise(go => setTimeout(go, 200))]); } });
  for (const two of [true, false]) { engine.setSplit(two); game.update(1 / 60); const hide = showAll(engine.scene); await step(two ? .94 : .96, () => engine.draw()); hide(); }
  game.warm(false); await step(.98, () => { game.update(1 / 60); engine.render(1 / 60, 16); });
  for (let i = 0; i < 2; i++) await nextFrame(); ui.loading(1, ''); addEventListener('pointerdown', () => { audio.unlock(); hello(); }); addEventListener('keydown', () => audio.unlock());
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }); addEventListener('blur', () => { if (!Q.has('bot') && !full.busy) pause(); });
  show('title'); word?.remove(); window.READY = true; if (Q.has('manual')) return; let was = performance.now(); engine.renderer.setAnimationLoop(now => { const ms = now - was; was = now; frame(ms / 1000, ms); });
}
// Shows everything there is, wherever it is: the lamps of the night, the props of places further on, every flame and shield.
// A frame drawn like this builds all shaders and buffers behind the loading screen instead of in the middle of a flight.
function showAll(root) {
  const list = []; root.traverse(o => { if (o.isLight || o.isCamera) return; let unused = false; for (let q = o; q; q = q.parent) unused ||= !!q.userData.unused; if (!unused) list.push([o, o.visible, o.frustumCulled]); });
  for (const [o] of list) { o.visible = true; o.frustumCulled = false; } return () => { for (const [o, v, f] of list) { o.visible = v; o.frustumCulled = f; } };
}
// The first press on the title screen is greeted by the heroes shouting the name of the game (browsers allow no sound before it)
let greeted = false; function hello() { if (greeted || !window.READY || shown !== 'title') return; greeted = true; setTimeout(() => audio.clip?.('team'), 350); }
function menus() {
  let m; while ((m = input.menu.shift())) {
    if (shown === 'none') { if (m === 'pause') pause(); continue; }
    const now = performance.now(); if (now < quiet && !(paused && (m === 'pause' || m === 'esc'))) { quiet = Math.min(opened + (paused ? 2500 : 5000), Math.max(quiet, now + 500)); continue; }
    audio.unlock(); hello(); if (m === 'pause') { if (paused) callbacks.onResume(); else ui.press(); } else if (m === 'press') ui.press(); else if (m === 'back' || m === 'esc') ui.back(); else if (m === 'swap') callbacks.onSwap(); else ui.nav(m);
  }
}
let idle = 0;
const frame = window.FRAME = (sec, ms = sec * 1000) => {
  const dt = Math.min(sec, 1 / 20); input.poll(); menus();
  if (input.padsBlocked && !told && input.touch === null) { told = true; const d = document.createElement('div'); d.textContent = 'Controllers are blocked on this page. The keyboard works.'; d.style.cssText = 'position:absolute;left:0;right:0;bottom:8px;text-align:center;font:700 16px system-ui;text-shadow:0 1px 3px #000;pointer-events:none;z-index:20'; $('#ui').append(d); setTimeout(() => d.remove(), 12000); }
  const t = paused ? 0 : game.update(dt); if (game.screen === 'over' && shown === 'none' && (game.overT -= dt) <= 0) { show('gameover'); ui.gameover({ score: game.score, continues: game.continues }); }
  if (game.screen === 'win' && shown === 'none' && (game.resultT -= dt) <= 0) { show('results'); ui.results(game.result); }
  if (!paused) idle = 0; else if (++idle > 90 && idle % 15) return;      // the pause picture stands still: leave the computer to other programs
  engine.flying = shown === 'none' && game.screen === 'play'; engine.render(t, shown === 'none' || navigator.userActivation?.hasBeenActive !== false ? ms : 0); check();
};
boot().catch(e => { console.error(e); trouble('The game could not start', 'Try a current version of Chrome, Edge, Safari or Firefox with graphics acceleration turned on.', String(e?.message ?? e)); });
