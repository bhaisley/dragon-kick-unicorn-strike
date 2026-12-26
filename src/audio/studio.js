// Gets every sound ready as an AudioBuffer: from a file if the manifest names one, otherwise synthesised in
// workers (or in 4 ms slices on the main thread when workers are not available). Most wanted jobs come first.
import { job } from './render.js';
import { SR } from './dsp.js';

const pause = () => new Promise(r => setTimeout(r));

// Copies in pieces: a whole song at once would take longer than a frame.
async function toBuffer({ l, r }) {
  const buf = new AudioBuffer({ length: l.length, sampleRate: SR, numberOfChannels: r && r !== l ? 2 : 1 }), step = 1 << 18;
  for (let i = 0; i < l.length; i += step) { buf.copyToChannel(l.subarray(i, i + step), 0, i); if (buf.numberOfChannels > 1) buf.copyToChannel(r.subarray(i, i + step), 1, i); if (l.length > step) await pause(); }
  return buf;
}

// jobs: names in the order to prepare them. keepSongs: how many music loops to hold (each takes about 30 MB);
// on small devices the ones used longest ago are dropped and made again when needed.
// known: resolves with the names that come from files. Those are not synthesised, unless their file fails (see `missed`).
export function createStudio({ jobs, known = null, workers = (navigator.hardwareConcurrency || 4) >= 8 ? 2 : 1, keepSongs = 99, onReady }) {
  let songs = 0; const plan = jobs.filter(n => !n.startsWith('music:') || ++songs <= keepSongs), queue = [...plan], buffers = new Map(), waiting = new Map(), busy = new Set(), files = new Set(), coming = new Set(); let started = false, pool = [], slicing = false, made = 0;

  function settle(name, buffer) { waiting.get(name)?.forEach(f => f(buffer)); waiting.delete(name); }
  async function done(name, clip) {
    const b = clip && !buffers.has(name) ? await toBuffer(clip) : null; busy.delete(name); if (b && !buffers.has(name)) buffers.set(name, b);
    const loops = [...buffers.keys()].filter(n => n.startsWith('music:')); if (loops.length > keepSongs) buffers.delete(loops.find(n => n !== name && !waiting.has(n) && !files.has(n)));
    made++; onReady?.(name, Math.min(1, made / plan.length)); settle(name, buffers.get(name) || null); feed();
  }
  function feed() {
    if (!started) return;
    if (!pool.length) { slice(); return; }
    for (const w of pool) while (w.jobs.length < 2 && queue.length) { const name = queue.shift(); busy.add(name); w.jobs.push(name); w.postMessage(name); }
  }
  // Fallback: one job at a time, a few milliseconds per tick. Effects cannot be cut up, so they go first, behind the loading screen.
  async function slice() {
    if (slicing) return; slicing = true; queue.sort((a, b) => a.startsWith('music') - b.startsWith('music'));
    while (queue.length) { const name = queue.shift(), g = job(name); busy.add(name); let s, t = performance.now(), clip = null; try { while (!(s = g.next()).done) if (performance.now() - t > 4) { await new Promise(r => setTimeout(r, 6)); t = performance.now(); } clip = s.value; } catch (e) { console.warn('audio: ' + name, e); } await pause(); await done(name, clip); }
    slicing = false;
  }
  function lose(w) { if (!pool.includes(w)) return; pool = pool.filter(x => x !== w); w.terminate(); queue.unshift(...w.jobs); feed(); }

  try {
    const src = globalThis.AUDIO_WORKER_SOURCE;         // a single-file build can put the bundled worker here
    for (let i = 0; i < workers; i++) {
      const w = src ? new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))) : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.jobs = [];
      w.onmessage = ({ data }) => { w.jobs.splice(w.jobs.indexOf(data.name), 1); if (data.error) console.warn('audio: ' + data.name + ' ' + data.error); done(data.name, data.error ? null : data); };
      w.onerror = e => { e.preventDefault?.(); lose(w); }; pool.push(w);
    }
  } catch { pool = []; }
  Promise.resolve(known).then(names => { for (const n of names ?? []) { coming.add(n); const i = queue.indexOf(n); if (i >= 0) queue.splice(i, 1); } }, () => { }).then(() => setTimeout(() => { started = true; feed(); }));

  return {
    buffers,
    get progress() { return Math.min(1, made / plan.length); },
    // Resolves with the buffer, and moves the job to the front of the queue. Null if it cannot be made.
    want(name) {
      if (buffers.has(name)) { const b = buffers.get(name); buffers.delete(name); buffers.set(name, b); return Promise.resolve(b); }       // most recently used last
      const i = queue.indexOf(name); if (i >= 0) queue.splice(i, 1); if (!busy.has(name) && !coming.has(name)) queue.unshift(name); const p = new Promise(r => { waiting.set(name, [...(waiting.get(name) || []), r]); }); feed(); return p;
    },
    // A file replaces the synthesised version, now or later.
    replace(name, buffer) { files.add(name); buffers.set(name, buffer); const i = queue.indexOf(name), due = coming.delete(name) && plan.includes(name); if (i >= 0) queue.splice(i, 1); if (i >= 0 || due) { made++; onReady?.(name, Math.min(1, made / plan.length)); } settle(name, buffer); },
    // The file did not arrive: make the sound after all.
    missed(name) { if (!coming.delete(name)) return; if (waiting.has(name)) queue.unshift(name); else if (plan.includes(name)) queue.push(name); feed(); },
  };
}
