// Full screen: from the buttons in the menus or with V, and remembered for the next visit.
// Browsers only allow it right after a key press, a click or a tap. A controller button does not count,
// so a wish made with a controller waits for the next one of those.
export function createFullscreen({ onchange, onleave, onwait, locked } = {}) {
  const doc = document, root = doc.documentElement, can = !!(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled);
  const now = () => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
  let wish = false, asked = 0, leaving = false;
  async function enter() {
    wish = true; asked = performance.now();
    try { await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen()); } catch { if (!now()) onwait?.(); return; }
    // With the keyboard lock (Chrome and Edge) Esc still pauses the game; holding Esc leaves full screen
    try { await navigator.keyboard?.lock?.(['Escape']); } catch { /* Esc leaves full screen at once, which pauses the game */ }
  }
  function leave() { wish = false; asked = performance.now(); if (!now()) return; leaving = true; navigator.keyboard?.unlock?.(); (doc.exitFullscreen ?? doc.webkitExitFullscreen).call(doc)?.catch?.(() => {}); }
  const api = { can, get on() { return now(); }, get busy() { return performance.now() - asked < 1500; }, set(on) { if (can) on ? enter() : leave(); }, toggle() { api.set(!now()); } };
  if (!can) return api;
  const changed = () => { const on = now(), chosen = leaving || on; leaving = false; if (!on) wish = false; onchange?.(on, chosen); if (!chosen) onleave?.(); };
  doc.addEventListener('fullscreenchange', changed); if (!('onfullscreenchange' in doc)) doc.addEventListener('webkitfullscreenchange', changed);
  // V switches it, but only on during a flight: it sits right below the karate key. Any other key or click carries out a wish that is still open.
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target?.matches?.('input,select,textarea')) return;
    if (e.code === 'KeyV') { if (!now() || !locked?.()) api.toggle(); } else if (wish && !now() && e.code !== 'Escape' && !api.busy) enter();
  });
  addEventListener('pointerup', e => { if (wish && !now() && !api.busy && !e.target?.closest?.('[data-full]')) enter(); });
  api.want = () => { wish = true; };
  return api;
}
