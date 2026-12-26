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
import { createFullscreen } from './fullscreen.js';
import { createYuki } from './heroes/yuki.js';
import { createPreston } from './heroes/preston.js';
import { FILL, brighten, createSculpt, dress, dressPup, loadModel } from './heroes/sculpt.js';
import { createCorgi } from './heroes/corgi.js';
import { Game } from './game/game.js';
import { COMIC } from './game/hero.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search);
// The menus remember these between visits and report them through onSetting
const settings = { quality: 'auto', autoYuki: true, autoPreston: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
const nextFrame = () => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 60); });
// Finished 3D models of the riders, with the colours they were painted in. Without the file the rider built in code flies.
const SCULPTS = { preston: ['assets/models/preston.glb?v=2273c097', { hair: '#3a261d', skin: '#edb08c', outfit: '#d9d9e0' }], yuki: ['assets/models/yuki.glb?v=95103640', { hair: '#3a261d', skin: '#edb08c', outfit: '#d9d9e0' }], pupBlue: ['assets/models/shuki.glb?v=bbb11834'] };
const errors = window.ERRORS = [];
addEventListener('error', e => errors.push(String(e.message))); addEventListener('unhandledrejection', e => errors.push(String(e.reason?.stack ?? e.reason)));

let game, ui, audio, engine, input, full, last = null, paused = false, shown = 'loading', opened = 0, quiet = 0, told = false;
const callbacks = {
  onStart(o) { last = o; paused = false; shown = 'none'; audio.muffle(0); audio.stinger('start'); engine.renew(); game.start(o); pointer(); $('#game').focus({ preventScroll: true }); },
  onResume() { paused = false; shown = 'none'; ui.show('none'); input.playing = true; audio.muffle(0); },
  onQuit() { paused = false; audio.muffle(0); game.lobby(); show('title'); },
  onRestart() { callbacks.onStart(last); },
  // From the results screen this goes on to the next mission, from the game over screen back to the last checkpoint
  onContinue() { if (game.screen === 'win') return callbacks.onStart({ ...last, mission: game.result.next ?? last.mission }); paused = false; shown = 'none'; if (!game.resume()) callbacks.onStart(last); },
  onLook(hero, look) { game?.heroes[hero].model.setLook(look); },
  onSetting(k, v) { settings[k] = v; if (k === 'full') { if (v && !full.on) full.want?.(); } else if (k === 'quality') { if (engine) { engine.auto = v === 'auto'; engine.setQuality(v); } } else if (k === 'music' || k === 'sfx' || k === 'voice') audio.setVolume({ [k]: v }); },
  onPause() { pause(); },
  onFull() { full.toggle(); },
  onSwap() { input.swapped = !input.swapped; audio.play('select'); devices(); },
  onSound(n) { audio.unlock(); audio.play(n); },
  onPreview(o) { if (game) { game.preview = o; devices(); } },
};
// Presses made before a page opened do not count, and results stay up for a moment so that button mashing does not skip them
let still = 0; const pointer = () => { document.body.style.cursor = ''; clearTimeout(still); still = setTimeout(() => { if (shown === 'none') document.body.style.cursor = 'none'; }, 1800); };   // the mouse pointer hides during a flight
addEventListener('pointermove', pointer);
function show(s) { shown = s; pointer(); ui.show(s); input.menu.length = 0; opened = performance.now(); quiet = s === 'results' || s === 'gameover' ? opened + 1200 : 0; for (const p of input.pads) p.rep = Infinity; if (s === 'title') devices(); }
function devices() { if (!game) return; const mode = game.preview?.mode ?? 'coop'; ui.title(Object.fromEntries(['yuki', 'preston'].map(id => [id, { human: mode === 'coop' || game.preview?.hero === id, device: input.device(id, mode) }]))); }
function pause() { if (paused || game.screen !== 'play') return; paused = true; input.playing = false; audio.play('pause'); audio.muffle(.8); show('pause'); }

async function boot() {
  input = createInput(); audio = createAudio(); full = createFullscreen({
    // `chosen` is false when the browser left full screen by itself (Esc). That pauses a flight, and the next visit still starts in full screen.
    onchange(on, chosen) { ui.full(on, chosen); },
    onleave() { if (game?.screen === 'play' && !paused) { pause(); quiet = performance.now() + 300; } },
    onwait() { ui.note('Press V for full screen'); },
  });
  ui = createUI($('#ui'), callbacks, { full: full.can }); Object.assign(settings, ui.settings); await ui.ready; ui.show('loading'); ui.loading(.02, '');
  const step = async (p, f) => { ui.loading(p, ''); await nextFrame(); const t = performance.now(), r = await f(); console.debug(`boot ${p}: ${Math.round(performance.now() - t)} ms`); return r; };
  engine = await step(.06, () => { const q = Q.get('q') ?? settings.quality; return createEngine({ canvas: $('#view'), quality: q === 'auto' ? 'high' : q, auto: q === 'auto', forceWebGL: Q.has('gl'), dpr: +Q.get('dpr') || undefined }); });
  if (Q.has('dry')) engine.render = () => {};                   // for tests: everything except drawing
  const onLost = engine.renderer.onDeviceLost; engine.renderer.onDeviceLost = info => {
    onLost.call(engine.renderer, info); engine.renderer.setAnimationLoop(null); audio.music(null);
    const f = $('#fail'); f.querySelector('h1').textContent = 'The picture stopped'; f.querySelector('div').textContent = 'Press any key or tap the screen to start again.'; f.querySelector('pre').textContent = info.message ?? ''; f.hidden = false; $('#ui').hidden = true;
    for (const e of ['keydown', 'pointerdown']) addEventListener(e, () => location.reload(), { once: true });
  };
  const arriving = Object.fromEntries(Object.entries(SCULPTS).map(([id, [file]]) => [id, Q.has('plain') ? null : loadModel(file)]));
  const rail = new Rail(1), rig = new THREE.Group(); engine.scene.add(rig);
  const fx = await step(.16, () => createFX({ scene: engine.scene, rig, camera: engine.camera }));
  const models = {};
  models.yuki = await step(.24, () => createYuki()); models.preston = await step(.36, () => createPreston());
  for (const [k, p] of [['pupBlue', CONFIG.pups.blue], ['pupRed', CONFIG.pups.red]]) models[k] = await step(.46, () => createCorgi({ collar: p.collar, blaze: p.blaze }));
  for (const id in SCULPTS) { const g = Q.has('plain') ? null : await arriving[id]; if (g) id.startsWith('pup') ? dressPup(models[id], g) : dress(models[id], createSculpt(g, SCULPTS[id][1])); }
  for (const m of Object.values(models)) brighten(m.group);
  const world = await step(.54, () => createWorld({ engine, rail })); await step(.7, () => texturesReady());
  // The lower picture settings use fewer particles, simpler explosions and thinner clouds
  const detail = () => { fx.setQuality({ medium: .6, low: .3 }[engine.tier] ?? 1); world.setDetail(engine.tier); }; detail(); engine.onquality = () => { detail(); fx.warm(); };
  game = window.GAME = new Game({ engine, world, rail, rig, fx, audio, ui, input, models, settings }); game.fill = FILL;
  const touchUI = () => { if (input.touch !== null) return; input.touch = undefined; input.lastDevice = 'touch'; input.thumbs = true; ui.touch(s => { if (s.x || s.y || s.blast || s.karate || s.special || s.pup) { input.lastDevice = 'touch'; input.thumbs = true; } input.touch = s; if (s.pause) pause(); }); };
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) touchUI(); else addEventListener('touchstart', touchUI, { once: true, passive: true });
   input.onpad = () => { if (game.screen === 'play' && !paused && input.pads.length < (boot.pads ?? 0)) pause(); boot.pads = input.pads.length; devices(); };
  const fit = () => engine.resize(innerWidth, innerHeight); addEventListener('resize', fit); fit();
  try { await document.fonts.load('400 40px "Dela Gothic One"', 'POW!'); } catch { /* drawn in another font */ } fx.prepareWords(engine.renderer, COMIC);
  // Draw every robot, boss and effect once behind the loading screen, so nothing stutters the first time it shows up
  world.setMission('day', 1); world.setTime(.45); await step(.76, () => game.warm(true)); game.update(1 / 60); let hide = showAll(engine.scene); await step(.8, () => engine.render(1 / 60, 16)); hide();
  engine.setSplit(true); game.update(1 / 60); hide = showAll(engine.scene); await step(.9, () => engine.render(1 / 60, 16)); hide(); engine.setSplit(false); game.warm(false); await step(.97, () => { game.update(1 / 60); engine.render(1 / 60, 16); });
  for (let i = 0; i < 2; i++) await nextFrame(); ui.loading(1, ''); addEventListener('pointerdown', () => { audio.unlock(); hello(); }); addEventListener('keydown', () => audio.unlock());
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }); addEventListener('blur', () => { if (!Q.has('bot') && !full.busy) pause(); });
  show('title'); window.READY = true; if (Q.has('manual')) return; let was = performance.now(); engine.renderer.setAnimationLoop(now => { const ms = now - was; was = now; frame(ms / 1000, ms); });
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
    if (shown === 'none') { if (m === 'pause') pause(); else if (m === 'swap' && game.mode === 'coop') callbacks.onSwap(); continue; }
    const now = performance.now(); if (now < quiet) { quiet = Math.min(opened + 5000, Math.max(quiet, now + 500)); continue; }
    audio.unlock(); hello(); if (m === 'pause') { if (paused) callbacks.onResume(); else ui.press(); } else if (m === 'press') ui.press(); else if (m === 'back') ui.back(); else if (m === 'swap') callbacks.onSwap(); else ui.nav(m);
  }
}
const frame = window.FRAME = (sec, ms = sec * 1000) => {
  const dt = Math.min(sec, 1 / 20); input.poll(); menus();
  if (input.padsBlocked && !told && input.touch === null) { told = true; const d = document.createElement('div'); d.textContent = 'Controllers are blocked on this page. The keyboard works.'; d.style.cssText = 'position:absolute;left:0;right:0;bottom:8px;text-align:center;font:700 16px system-ui;text-shadow:0 1px 3px #000;pointer-events:none;z-index:20'; $('#ui').append(d); setTimeout(() => d.remove(), 12000); }
  const t = paused ? 0 : game.update(dt); if (game.screen === 'over' && shown === 'none' && (game.overT -= dt) <= 0) { show('gameover'); ui.gameover({ score: game.score, continues: game.continues }); }
  if (game.screen === 'win' && shown === 'none' && (game.resultT -= dt) <= 0) { show('results'); ui.results(game.result); }
  engine.render(t, shown === 'none' || navigator.userActivation?.hasBeenActive !== false ? ms : 0);
};
boot().catch(e => { console.error(e); const f = $('#fail'); f.hidden = false; f.querySelector('pre').textContent = String(e?.message ?? e); $('#ui').hidden = true; });
