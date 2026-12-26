// Keyboard halves, game controllers and touch, turned into the same simple state:
// { x, y, blast, karate, special, pup }  (x right, y up, buttons are held-down booleans)
const KEYS = {
  left:  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], blast: ['Space'], karate: ['KeyF'], special: ['KeyG'], pup: ['KeyE'] },
  right: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], blast: ['Enter', 'NumpadEnter', 'Numpad0'], karate: ['KeyL', 'Numpad1'], special: ['KeyK', 'Numpad2'], pup: ['KeyJ', 'Numpad3'] },
};
const GAME_KEYS = new Set(Object.values(KEYS).flatMap(k => Object.values(k).flat()));
const ACTIONS = ['blast', 'karate', 'special', 'pup'];
const blank = () => ({ x: 0, y: 0, blast: false, karate: false, special: false, pup: false });

export function createInput() {
  const down = new Set(), tapped = new Set(), menu = [], wait = { yuki: {}, preston: {} }, seats = [null, null];   // menu: queued 'up' 'down' 'left' 'right' 'press' 'back' 'esc' 'pause' 'swap'
  let gone = [], late = [], playing = false;
  // Buttons still held from the menu do nothing in the game until they are released
  const api = { get playing() { return playing; }, set playing(v) { if (v && !playing) for (const id in wait) for (const a of ACTIONS) wait[id][a] = true; playing = v; }, thumbs: false, padsBlocked: false, swapped: false, touch: null, pads: [], menu, lastDevice: 'keys-left', onpad: null, onhit: null };

  addEventListener('keydown', e => {
    // In a flight every key belongs to the game (not F1 to F12): a thumb on Command, beside Space, must not switch the keys off or close the page
    const c = e.code; if ((e.ctrlKey || e.metaKey || e.altKey) && !api.playing || e.target?.matches?.('input,select,textarea')) return;
    if (api.playing ? !/^F\d/.test(c) : GAME_KEYS.has(c) || c === 'Escape' || c === 'Backspace') e.preventDefault();
    if (e.repeat) { if (api.playing) down.add(c); return; } down.add(c); tapped.add(c); gone = gone.filter(k => k !== c); late = late.filter(k => k !== c);
    // The key pictures follow the hand on the action keys, not the one that steers
    for (const side in KEYS) { if (ACTIONS.some(a => KEYS[side][a].includes(c))) { api.lastDevice = 'keys-' + side; if (side === 'left') api.thumbs = false; } if (!api.playing && Object.values(KEYS[side]).some(a => a.includes(c))) api.onhit?.(side === 'left' ? 'yuki' : 'preston'); }
    if (c === 'Escape' || c === 'KeyP' && !api.playing) menu.push(api.playing ? 'pause' : 'esc');
    else if (!api.playing) for (const d of ['up', 'down', 'left', 'right']) { if (KEYS.left[d].includes(c) || KEYS.right[d].includes(c)) menu.push(d); }
    if (!api.playing && (c === 'Enter' || c === 'Space' || c === 'NumpadEnter')) menu.push('press');
    if (!api.playing && c === 'Backspace') menu.push('back');
  });
  addEventListener('keyup', e => { if (/^Meta/.test(e.code)) return down.clear();   // a Mac does not report keys let go while Command is down
    if (tapped.has(e.code)) late.push(e.code); else down.delete(e.code); });   // a tap shorter than a frame still counts
  const release = () => down.clear(); addEventListener('blur', release); document.addEventListener('visibilitychange', release);

  const held = list => list.some(c => down.has(c));
  function keys(side, out) {
    const k = KEYS[side]; out.x += held(k.right) - held(k.left); out.y += held(k.up) - held(k.down);
    for (const a of ACTIONS) out[a] ||= held(k[a]);
  }

  // Controllers. Most browsers report the "standard" layout; older Firefox reports PlayStation pads raw, so translate those.
  const RAW_PS = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const kind = id => /054c|playstation|dualsense|dualshock|ps[45]/i.test(id) ? 'ps' : /045e|xbox|xinput/i.test(id) ? 'xbox' : 'pad';
  function readPad(p) {
    const raw = p.mapping !== 'standard' && kind(p.id) === 'ps', B = i => { const b = p.buttons[raw ? RAW_PS[i] ?? i : i]; return !!b && (b.pressed || b.value > .4); };
    const dead = v => Math.abs(v) < .22 ? 0 : (v - Math.sign(v) * .22) / .78;
    let x = dead(p.axes[0] || 0), y = -dead(p.axes[1] || 0), du = B(12), dd = B(13), dl = B(14), dr = B(15);
    if (raw) { const h = p.axes[9]; du = dd = dl = dr = false; if (h != null && h >= -1.01 && h <= 1.01) { const a = Math.round((h + 1) * 3.5); du = a === 7 || a <= 1; dr = a >= 1 && a <= 3; dd = a >= 3 && a <= 5; dl = a >= 5 && a <= 7; } }
    x += dr - dl; y += du - dd;
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)), blast: B(0) || B(7) || B(5), karate: B(2), special: B(3) || B(6), pup: B(1) || B(4), start: B(9), view: B(8), a: B(0), b: B(1) };
  }
  api.poll = () => {
    for (const c of gone) down.delete(c); gone = late; late = []; tapped.clear();
    let list = []; try { list = [...(navigator.getGamepads?.() ?? [])].filter(p => p && p.connected); } catch { api.padsBlocked = true; }
    const old = api.pads; api.pads = list.map(p => { const s = readPad(p), o = old.find(q => q.index === p.index); return { index: p.index, kind: kind(p.id), pad: p, s, o: o?.s ?? s, rep: o?.rep ?? 0, seen: o?.seen || Object.values(s).some(v => v === true || Math.abs(v) > .5) }; });
    // The first controller to press something plays Yuki, the second Preston. Each keeps its seat when the other one drops out.
    const was = seats.join(); for (const p of api.pads) if (p.seen && !seats.includes(p.index)) { const i = [0, 1].find(i => seats[i] == null || !api.pads.some(q => q.index === seats[i])); if (i != null) seats[i] = p.index; }
    if (api.pads.length !== old.length || seats.join() !== was) api.onpad?.();
    for (const p of api.pads) {
      const { s, o } = p, hit = k => s[k] && !o[k];
      if (!api.playing && seats.includes(p.index) && (Object.keys(s).some(k => s[k] === true && !o[k]) || Math.hypot(s.x, s.y) > .6 && Math.hypot(o.x, o.y) <= .6)) api.onhit?.((p.index === seats[0]) !== api.swapped ? 'yuki' : 'preston');
      // The first press of a second controller only joins, so that its player sees which card it moves
      if (!api.playing && p.seen && p.index === seats[1] && !old.find(q => q.index === p.index)?.seen) { p.rep = performance.now() + 420; continue; }
      if (hit('start')) menu.push('pause'); if (hit('view')) menu.push('swap');
      if (!api.playing) {
        if (hit('a')) menu.push('press'); if (hit('b')) menu.push('back');
        const d = s.x > .6 ? 'right' : s.x < -.6 ? 'left' : s.y > .6 ? 'up' : s.y < -.6 ? 'down' : null, was = o.x > .6 ? 'right' : o.x < -.6 ? 'left' : o.y > .6 ? 'up' : o.y < -.6 ? 'down' : null;
        if (d && d !== was) { menu.push(d); p.rep = performance.now() + 420; } else if (d && performance.now() > p.rep) { menu.push(d); p.rep = performance.now() + 160; }
      }
      if (Object.values(s).some(v => v === true)) api.lastDevice = p.kind;
    }
  };
  const merge = (out, s) => { if (Math.hypot(s.x, s.y) > Math.hypot(out.x, out.y)) { out.x = s.x; out.y = s.y; } for (const a of ACTIONS) out[a] ||= s[a]; };
  // The pad each hero uses in two-player mode: first pad Yuki, second Preston, unless swapped.
  api.padFor = hero => { const i = (hero === 'yuki') !== api.swapped ? 0 : 1; return api.pads.find(p => p.index === seats[i]); };
  api.read = (hero, mode) => {
    const out = blank();
    if (mode === 'solo') { keys('left', out); keys('right', out); for (const p of api.pads) merge(out, p.s); if (api.touch) merge(out, api.touch); }
    else { keys(hero === 'yuki' ? 'left' : 'right', out); const p = api.padFor(hero); if (p) merge(out, p.s); if (api.touch && hero === 'yuki') merge(out, api.touch); }
    const w = wait[hero]; for (const a of ACTIONS) if (w[a]) { if (out[a]) out[a] = false; else w[a] = false; }
    const l = Math.hypot(out.x, out.y); if (l > 1) { out.x /= l; out.y /= l; } return out;
  };
  api.device = (hero, mode) => mode === 'solo' ? api.lastDevice : api.padFor(hero)?.kind ?? (hero === 'yuki' ? api.thumbs ? 'touch' : 'keys-left' : 'keys-right');
  api.rumble = (hero, mode, strong = .5, weak = .5, ms = 160) => {
    for (const p of mode === 'solo' ? api.pads : [api.padFor(hero)]) try { p?.pad.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); } catch { /* not supported */ }
  };
  return api;
}
