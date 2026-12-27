// Music, sound effects and voices for the whole game.
//
//   const audio = createAudio();            // starts rendering sounds in the background straight away
//   audio.unlock();                         // on the first click, key or touch
//   audio.music('battle');                  // changes on the next bar
//   audio.bring(['ice', 'iceBattle']);      // songs of one level: they are loaded when that level is picked
//   audio.play('kick', { pan: -.3 });       // vol 1, pitch 1 (a speed factor), pan -1..1
//
// Signal path: voices -> sfx bus -\
//              voices -> reverb ---+-> master -> limiter -> soft clip -> speakers
//              music -> duck -> muffle -/      (big sounds, speech and stingers dip the music)
import { SR, db, loudness } from './dsp.js';
import { SOUNDS } from './sounds.js';
import { SONGS, STINGERS } from './songs.js';
import { songInfo } from './render.js';
import { createStudio } from './studio.js';

const MAX_VOICES = 26;
const LADDER = [-5, -3, 0, 2, 4, 7, 9, 12];                     // collecting stars quickly climbs a pentatonic scale
// Nearest note of the scale for a speed factor, in semitones: tonal sounds move by notes, not by cents.
const inScale = pitch => { const s = 12 * Math.log2(pitch), o = Math.floor(s / 12) * 12; return o + [0, 2, 4, 7, 9, 12].reduce((a, b) => Math.abs(b + o - s) < Math.abs(a + o - s) ? b : a); };
const STING_ALIAS = { gameover: 'gameOver', win: 'victory', checkpoint: 'level', levelUp: 'level', stage: 'level', go: 'start', launch: 'start', warning: 'boss' };
const RESUME = { menu: 8, fly: 8 };                            // these pick up near where they stopped (in bars)
// Songs that only one level needs come as files, when that level is picked. Until one is here, or when there is none, another song plays.
const STAND_IN = { ice: 'fly', iceBattle: 'battleWords', space: 'fly', spaceBattle: 'battleWords', finalBoss: 'boss' };
const SPEAKERS = { yuki: { pitch: 1.65, rate: 1.12 }, preston: { pitch: 1.3, rate: 1.12 }, pup: { pitch: 1.9, rate: 1.25 }, boss: { pitch: .4, rate: .9 }, announcer: { pitch: 1.12, rate: 1.05 } };
// Slider position (0..1) to gain. Balanced for the default sliders below.
const DEFAULTS = { music: .7, sfx: .9, voice: .9 }, musicLevel = v => 1.3 * v * v, sfxLevel = v => 1.23 * v * v;
const smallDevice = () => (navigator.deviceMemory || 8) <= 4 || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 700);

// The single-file build embeds its assets in __ASSETS.
const asset = p => globalThis.__ASSETS ? globalThis.__ASSETS[p] : new URL('../../' + p, import.meta.url).href;

export function createAudio({ context = null, manifest = 'assets/audio/manifest.json?v=c57be36f', workers } = {}) {
  let ctx = null, out = null, muted = false, unlocked = false, key = 0, wanted = null, current = null, previous = null, spoken = 0, keep = 0, bestVoice = null;
  const volume = { ...DEFAULTS }, voices = [], last = {}, info = {}, resumeAt = {}, fileTakes = {}, duckState = { depth: 0, until: 0 }, ladder = { n: 0, t: -9 };

  // Everything to prepare, most wanted first.
  const takes = names => names.flatMap(n => Array.from({ length: SOUNDS[n].v }, (_, v) => `sfx:${n}:${v}`)), menuSounds = ['select', 'confirm', 'back'];
  const jobs = ['ir', ...takes(menuSounds), 'music:menu', ...takes(Object.keys(SOUNDS).filter(n => !menuSounds.includes(n))), 'sting:start', 'music:fly', 'music:battle',
    'sting:level', 'sting:boss', 'music:boss', 'sting:victory', 'sting:gameOver', 'music:victory'];
  const extra = {};                                            // name -> promise: true once that song is loaded
  const list = (async () => { const url = manifest && asset(manifest); return url ? (await fetch(url)).json() : {}; })().catch(() => ({}));
  const takesOf = (n, files) => Math.max(SOUNDS[n].v, files.length);
  const known = list.then(l => [...['music', 'sting'].flatMap(k => Object.keys(l[k] || {}).filter(n => !STAND_IN[n]).map(n => `${k}:${n}`)), ...Object.entries(l.sfx || {}).flatMap(([n, files]) => SOUNDS[n] && files.length ? Array.from({ length: takesOf(n, files) }, (_, v) => `sfx:${n}:${v}`) : [])]);
  const studio = createStudio({ jobs, known, workers, keepSongs: !context && smallDevice() ? 3 : 99, onReady(name, p) {
    const [kind, id] = name.split(':'); if (kind === 'ir') room(); else if (kind === 'music') facts(kind, id);
    api.onProgress?.(p);
  } });
  // What the mixer knows about a piece: tempo, key, loop region in seconds and level.
  const facts = (kind, id) => { const k = kind + ':' + id; if (!info[k]) { const s = songInfo(kind, id); info[k] = { bpm: s.bpm, root: s.root, from: 0, to: s.loop, gain: 1 }; } return info[k]; };

  // ---------------------------------------------------------------- the mixing desk
  function build() {
    if (context) ctx = context;
    else { const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return false; try { ctx = new AC({ latencyHint: 'interactive', sampleRate: SR }); } catch { ctx = new AC(); } }
    const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const master = gain(muted ? 0 : 1), music = gain(musicLevel(volume.music)), duck = gain(), muffle = ctx.createBiquadFilter(), sfx = gain(sfxLevel(volume.sfx)), verb = ctx.createConvolver(), wet = gain(.5);
    muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = .5; verb.normalize = false;
    const limiter = ctx.createDynamicsCompressor(), trim = gain(.82), clip = ctx.createWaveShaper(), headroom = 1.6, curve = new Float32Array(2049);
    limiter.threshold.value = -5; limiter.knee.value = 5; limiter.ratio.value = 12; limiter.attack.value = .002; limiter.release.value = .14;
    // The clipper is straight up to .7, then bends towards .885: nothing can leave above -1 dBFS.
    for (let i = 0; i < curve.length; i++) { const x = (i / 1024 - 1) * headroom, a = Math.abs(x); curve[i] = Math.sign(x) * (a < .7 ? a : .7 + .185 * Math.tanh((a - .7) / .185)); }
    clip.curve = curve;
    music.connect(duck).connect(muffle).connect(master); sfx.connect(master); verb.connect(wet).connect(sfx);
    master.connect(limiter).connect(trim).connect(gain(1 / headroom)).connect(clip).connect(ctx.destination);
    out = { master, music, duck, muffle, sfx, verb }; room(); return true;
  }
  // The reverb needs both the desk and its impulse response, in either order. Browsers that refuse the sample rate stay dry.
  function room() { try { if (out) out.verb.buffer = studio.buffers.get('ir') || null; } catch { } }
  const live = () => ctx && (context || ctx.state === 'running');

  // ---------------------------------------------------------------- music
  // The next bar line of the playing track, at least `ahead` seconds from now.
  function nextBar(track, ahead = .06) {
    const now = ctx.currentTime + ahead; if (!track) return now;
    const bar = 240 / track.bpm; return Math.max(now, track.zero + Math.ceil((now - track.zero) / bar) * bar);
  }
  function stopTrack(t, at, fade) {
    const g = t.gain.gain, from = Math.max(at, t.start + .03), step = RESUME[t.name];
    g.cancelScheduledValues(at); g.setValueAtTime(1, from); g.setTargetAtTime(0, from, fade / 4);
    try { t.src.stop(at + fade * 1.6); } catch { }
    t.src.onended = () => t.gain.disconnect();
    if (step) { const part = step * 240 / t.bpm; resumeAt[t.name] = t.from + Math.max(0, Math.ceil((at - t.zero) / part - .01) * part) % t.loop; }
  }
  // Changed our mind before the bar line: throw the waiting track away and bring the old one back.
  function dropPending() {
    const now = ctx.currentTime; if (!current || current.start <= now + .02) return false;
    try { current.src.stop(); } catch { }
    current.gain.disconnect(); current = previous; previous = null;
    if (current) { const g = current.gain.gain; g.cancelScheduledValues(now); g.setTargetAtTime(1, now, .05); try { current.src.stop(1e9); } catch { } }
    return true;
  }
  function startTrack(name, buffer, fade, at = null) {
    const f = facts('music', name);
    if (dropPending() && current?.name === name) { key = f.root; return; }
    const when = at ?? nextBar(current), src = ctx.createBufferSource(), g = ctx.createGain(), offset = Math.min(resumeAt[name] ?? f.start ?? 0, f.to - .1);
    src.buffer = buffer; src.loop = !f.once; if (f.once) src.addEventListener('ended', () => { if (current?.src === src && wanted === name) { current = null; api.music('menu'); } }); src.loopStart = f.from; src.loopEnd = f.to; src.connect(g);
    if (f.gain === 1) g.connect(out.music); else { const level = ctx.createGain(); level.gain.value = f.gain; g.connect(level).connect(out.music); }
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + (current ? .03 : Math.min(.6, fade))); src.start(when, offset);
    if (current) stopTrack(current, when, fade);
    previous = current; key = f.root;
    current = { name, src, gain: g, start: when, zero: when - offset + f.from, from: f.from, loop: f.to - f.from, bpm: f.bpm, sung: f.sung };     // zero: when bar 1 of the loop was or would have been
  }

  const bring = name => STAND_IN[name] ? extra[name] ??= list.then(async files => { const x = files.music?.[name]; if (x) await loadSong('music', name, x, manifest.replace(/[^/]*$/, '')); return studio.buffers.has('music:' + name); }).catch(() => false) : null;

  // ---------------------------------------------------------------- effects
  // Lower the music for a while. A smaller dip never cuts a bigger one short.
  function dip(amount, seconds) {
    if (!out || amount <= 0) return; const now = ctx.currentTime, d = duckState, g = out.duck.gain;
    if (now < d.until && amount < d.depth) return;
    d.depth = amount; d.until = now + seconds;
    g.cancelScheduledValues(now); g.setTargetAtTime(1 - Math.min(1, amount), now, .025); g.setTargetAtTime(1, now + seconds, .22);
  }
  const forget = v => { v.over = true; const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); };
  function release(v, fade = .012) {
    if (v.over) return; forget(v); const now = ctx.currentTime, g = v.gain.gain;
    g.cancelScheduledValues(now); g.setTargetAtTime(0, now, fade / 3); try { v.src.stop(now + fade * 1.5); } catch { }
  }
  function voice(buffer, { gain, pan = 0, rate = 1, verb = 0, name = '', pri = 1, delay = 0, loop = false, bus = out.sfx }) {
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner?.(), send = verb ? ctx.createGain() : null, tail = p || g;
    src.buffer = buffer; src.playbackRate.value = rate; src.loop = loop; g.gain.value = gain; src.connect(g);
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); }
    tail.connect(bus); if (send) { send.gain.value = verb; tail.connect(send).connect(out.verb); }
    const v = { name, pri, src, gain: g, pan: p, rate, over: false }; voices.push(v);
    src.onended = () => { forget(v); tail.disconnect(); send?.disconnect(); }; src.start(ctx.currentTime + delay); return v;
  }

  // ---------------------------------------------------------------- speech
  const NICE = [/natural/i, /Aria|Jenny|Ana\b/i, /Samantha|Karen|Moira/i, /Google US/i, /en-US/i];       // best sounding first
  function pickVoice() {
    const score = v => { const i = NICE.findIndex(r => r.test(v.name + ' ' + v.lang)); return i < 0 ? 99 : i; };
    return bestVoice ??= speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)).sort((a, b) => score(a) - score(b))[0] ?? null;
  }

  const clips = {}, words = {}, said = {}, talking = {}, KID = /^(yuki|preston|both)$/, SOFT = { king: .78, yeti: .72 };      // the growly ones a little softer, for small ears
  const api = {
    onProgress: null,                      // called with 0..1 while sounds are being made
    get progress() { return studio.progress; },
    get ready() { return Promise.all([studio.want('ir'), studio.want('music:menu')]).then(() => true); },
    get context() { return ctx; }, get musicName() { return wanted; },

    // Call from a click, key or touch. Safe to call again.
    unlock() {
      if (!ctx && !build()) return; if (!context && ctx.state !== 'running') ctx.resume().catch(() => { });
      if (!unlocked) { unlocked = true; if (wanted) { const n = wanted; wanted = null; api.music(n); } }
    },

    // Loop a track: menu, fly, battle, night (battle by night), boss, victory, the songs of one level (STAND_IN), or null for silence.
    // fade: seconds the old track rings out. now: do not wait for the bar line.
    music(name, { fade = 1.4, now = false } = {}) {
      if (name === wanted) return; wanted = name || null; if (!unlocked) return;
      if (!name) { dropPending(); if (current) stopTrack(current, ctx.currentTime, fade); previous = current = null; return; }
      const play = n => studio.want('music:' + n).then(b => { if (b && wanted === name && current?.name !== n) startTrack(n, b, fade, now ? ctx.currentTime + .02 : null); });
      if (!STAND_IN[name]) { if (SONGS[name]) play(name); return; }
      // A song that is still on its way gets a moment. After that its stand-in plays until the song is here.
      const song = bring(name); Promise.race([song, new Promise(r => setTimeout(r, studio.buffers.has('music:' + name) ? 0 : 2500, null))]).then(ok => { if (ok) play(name); else { play(STAND_IN[name]); if (ok === null) song.then(here => { if (here && wanted === name) play(name); }); } });
    },

    // Get these songs ready and let go of the other songs that belong to one level (a song takes about 30 MB).
    bring(names = []) {
      for (const n of Object.keys(STAND_IN)) if (!names.includes(n) && n !== wanted && n !== current?.name) { studio.buffers.delete('music:' + n); delete extra[n]; }
      names.forEach(bring);
    },

    // A short musical moment on top of the music: victory, boss, gameOver, start, level.
    stinger(name) {
      name = STING_ALIAS[name] || name; if (!STINGERS[name]) { api.play(name); return; }
      if (!live() || muted) return; const t = ctx.currentTime;
      studio.want('sting:' + name).then(b => {
        if (!b || ctx.currentTime - t > 1.5) return;             // too late to make sense
        dip(name === 'level' || name === 'start' ? .7 : .9, Math.max(.5, b.duration - 2.2));
        voice(b, { gain: musicLevel(volume.music) * 1.15 * facts('sting', name).gain, name: 'sting', pri: 9, bus: out.master });
      });
    },

    // Play a sound. Returns { stop(fade), set({ vol, pitch, pan }) }. variant picks a take, delay is in seconds, loop repeats.
    play(name, { vol = 1, pitch = 1, pan = 0, delay = 0, loop = false, variant = null } = {}) {
      const s = SOUNDS[name]; if (!s || muted || !live() || vol <= 0) return SILENT;
      const now = ctx.currentTime + delay, l = last[name] ??= { t: -9, v: -1 }; if (Math.abs(now - l.t) < s.gap) return SILENT;
      const takes = fileTakes[name] || s.v; let v = variant ?? Math.floor(Math.random() * takes); if (variant === null && takes > 1 && v === l.v) v = (v + 1) % takes;
      const buffer = studio.buffers.get(`sfx:${name}:${v % takes}`) || studio.buffers.get(`sfx:${name}:0`); if (!buffer) return SILENT; l.t = now; l.v = v;
      const same = voices.filter(x => x.name === name); if (same.length >= s.voices) release(same[0], .03);
      if (voices.length >= MAX_VOICES) { let w = voices[0]; for (const x of voices) if (x.pri < w.pri) w = x; if (w.pri > s.pri) return SILENT; release(w, .02); }
      let semi = (Math.random() * 2 - 1) * s.jit;
      if (s.key) {                                         // tonal: into the key of the music, and only by steps of its scale
        semi += buffer.fromFile ? 0 : key > 6 ? key - 12 : key;
        if (name === 'star') { ladder.n = now - ladder.t < 1.1 ? Math.min(ladder.n + 1, LADDER.length - 1) : 0; ladder.t = now; semi += LADDER[ladder.n]; } else semi += inScale(pitch);
        pitch = 1;
      }
      if (s.duck) dip(s.duck * Math.min(1, vol), Math.min(3, buffer.duration * .55));
      const h = voice(buffer, { gain: vol * s.gain * (buffer.level || 1) * (.92 + Math.random() * .16), pan, rate: pitch * 2 ** (semi / 12), verb: s.verb, name, pri: s.pri, delay, loop });
      return {
        stop: (fade = .08) => release(h, fade),
        set({ vol: a, pitch: b, pan: c } = {}) {
          if (h.over) return; const t = ctx.currentTime;
          if (a !== undefined) h.gain.gain.setTargetAtTime(a * s.gain * (buffer.level || 1), t, .03);
          if (b !== undefined) h.src.playbackRate.setTargetAtTime(b * h.rate / pitch, t, .03);
          if (c !== undefined && h.pan) h.pan.pan.setTargetAtTime(c, t, .03);
        },
      };
    },

    has: name => !!clips[name],
    words: name => words[name] ?? null,                                     // what a recording says, if the manifest tells
    // Seconds until everybody has finished speaking, 0 when it is quiet.
    get speaking() { let end = 0; for (const t of Object.values(talking)) if (!t.v.over) end = Math.max(end, t.end - ctx.currentTime); return Math.max(end, globalThis.speechSynthesis?.speaking ? .1 : 0); },

    // The heroes' real voices: hiya, special, pup, hurt, help, win, start, watch and woohoo, each _yuki or _preston, and team. Those of the puppies and the villains are in game/talk.js.
    // Returns false when there is no recording, so that the caller can use something else. A hero says one thing at a time.
    clip(name, { vol = 1 } = {}) {
      const b = clips[name]; if (!b) return false; if (muted || !live() || volume.voice <= 0) return true;
      const now = ctx.currentTime, who = /_(yuki|preston|shuki|taco)\d?$/.exec(name)?.[1] ?? /^(king|penguin|yeti|shark|mech|serpent|mothership)_/.exec(name)?.[1] ?? 'both', shout = name.startsWith('hiya'), busy = talking[who];
      if (now - (said[name] ?? -99) < (shout ? .5 : 4) || (shout && busy && now < busy.end)) return true;
      if (busy && !busy.v.over) release(busy.v, .06);
      if (!shout && KID.test(who)) for (const [id, t] of Object.entries(talking)) if (!KID.test(id) && !t.v.over) t.v.gain.gain.setTargetAtTime(t.v.gain.gain.value * .35, now, .05);    // the kids are always the clearest
      said[name] = now; talking[who] = { end: now + b.duration, v: voice(b, { gain: vol * 1.1 * volume.voice * (SOFT[who] ?? 1), rate: 1 + (Math.random() - .5) * .05, verb: .06, name: 'clip', pri: 9, bus: out.master }) };
      dip((shout ? .15 : .38) + (current?.sung ? .15 : 0), b.duration); if (!shout && performance.now() > keep) { try { globalThis.speechSynthesis?.cancel(); } catch { } spoken = performance.now(); } return true;    // a karate shout never cuts a spoken line short
    },

    // Speak a short line. who: yuki, preston, pup, boss or announcer. Lines that come too fast are skipped.
    say(text, who = 'announcer') {
      try {
        const sp = globalThis.speechSynthesis, now = performance.now(); if (!sp || !text || muted || volume.voice <= 0 || (who !== 'boss' && now - spoken < 1400) || sp.speaking) return; keep = now + 500 + text.length * 75;
        const u = new SpeechSynthesisUtterance(String(text).slice(0, 90)), s = SPEAKERS[who] || SPEAKERS.announcer, v = pickVoice(); if (v) u.voice = v; u.lang = v?.lang || 'en-US'; u.pitch = s.pitch;
        u.rate = s.rate; u.volume = volume.voice; spoken = now; sp.speak(u); if (live()) dip(.4, .5 + text.length * .06);
      } catch { /* speech is a bonus */ }
    },

    // Slider positions, 0..1. Leave out what should stay.
    setVolume(v = {}) {
      for (const k of Object.keys(volume)) if (Number.isFinite(v[k])) volume[k] = Math.max(0, Math.min(1, v[k]));
      if (out) { const t = ctx.currentTime; out.music.gain.setTargetAtTime(musicLevel(volume.music), t, .03); out.sfx.gain.setTargetAtTime(sfxLevel(volume.sfx), t, .03); }
    },
    getVolume: () => ({ ...volume }),
    // Lower the music by `amount` (0..1) for some seconds.
    duck(amount = .5, seconds = 1) { dip(amount, seconds); },
    // Pause screen: the music moves behind a door. 0 is normal, 1 is very soft and dull.
    muffle(amount = 0, seconds = .25) { if (out) out.muffle.frequency.setTargetAtTime(20000 * .028 ** amount, ctx.currentTime, seconds / 3); },
    get muted() { return muted; },
    set muted(on) { muted = !!on; if (out) out.master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, .02); if (muted) try { globalThis.speechSynthesis?.cancel(); } catch { } },
  };

  // Files listed in the manifest replace synthesised sounds, as soon as they have loaded:
  //   { "music": { "menu": "menu.mp3", "boss": { "file": "boss.mp3", "bpm": 130, "root": 7, "loopStart": 8, "loopEnd": 68, "gain": 0, "lufs": -16, "words": true } },
  //     "sting": { ... }, "sfx": { "kick": ["kick1.mp3", "kick2.mp3"] } }
  // A piece with "loop": false plays once, then the menu music comes back. root is the major key in semitones above C (A minor counts as C). What comes before loopStart plays once.
  // Files are brought to the loudness of the built-in sounds; gain (dB) adjusts that.
  // "lufs" in the manifest saves measuring a whole song. The songs come three at a time, the first ones needed first.
  async function load(file, lufs, done, names = []) {
    try {
      const b = await new OfflineAudioContext(2, 1, SR).decodeAudioData(await (await fetch(asset(file))).arrayBuffer()); let loud = { lufs };
      if (lufs === undefined) { const g = loudness({ l: b.getChannelData(0), r: b.getChannelData(b.numberOfChannels - 1), n: b.length }, {}); let s, t = performance.now(); while (!(s = g.next()).done) if (performance.now() - t > 4) { await new Promise(r => setTimeout(r)); t = performance.now(); } loud = s.value; }
      b.fromFile = true; done(b, loud);
    } catch (e) { console.warn('audio file ' + file, e); names.forEach(n => studio.missed(n)); }
  }
  const loadSong = (kind, n, x, folder) => load(folder + (x.file || x), x.lufs, (b, loud) => {
    const f = STAND_IN[n] ? { bpm: 120, root: 0 } : facts(kind, n); info[kind + ':' + n] = { bpm: x.bpm || f.bpm, root: x.root ?? f.root, sung: !!x.words, from: x.loopStart || 0, start: x.start || 0, once: x.loop === false, to: x.loopEnd || b.duration, gain: db(-17.5 - loud.lufs + (x.gain || 0)) }; studio.replace(`${kind}:${n}`, b);
  }, [`${kind}:${n}`]);
  async function loadFiles() {
    const files = await list, folder = manifest.replace(/[^/]*$/, ''), tasks = [];
    for (const [n, sounds] of Object.entries(files.sfx || {})) if (SOUNDS[n] && sounds.length) {
      const takes = takesOf(n, sounds); fileTakes[n] = takes;
      sounds.forEach((file, i) => { const mine = []; for (let v = i; v < takes; v += sounds.length) mine.push(`sfx:${n}:${v}`); tasks.push(() => load(folder + file, undefined, (b, loud) => { b.level = Math.min(4, db(-10 - loud.max)); mine.forEach(m => studio.replace(m, b)); }, mine)); });
    }
    const pieces = [['music', SONGS], ['sting', STINGERS]].flatMap(([kind, all]) => Object.entries(files[kind] || {}).filter(([n]) => all[n]).map(([n, x]) => () => loadSong(kind, n, x, folder)));
    if (pieces.length) tasks.unshift(pieces.shift());
    for (const [n, file] of Object.entries(files.voice || {})) { if (file.words) words[n] = file.words; tasks.push(() => load(folder + (file.file ?? file), 0, b => { clips[n] = b; })); }
    tasks.push(...pieces); await Promise.all([0, 1, 2].map(async () => { while (tasks.length) await tasks.shift()(); }));
  }
  if (manifest) loadFiles().catch(() => { });

  if (!context && typeof document !== 'undefined') {
    const wake = () => { if (!unlocked || ctx?.state !== 'running') api.unlock(); }; for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => { }); });
    try { speechSynthesis?.addEventListener?.('voiceschanged', () => { bestVoice = null; }); } catch { }
  }
  return api;
}
const SILENT = { stop() { }, set() { } };
