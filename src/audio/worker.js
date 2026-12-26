// Renders audio jobs away from the main thread. In: a job name. Out: { name, l, r } (r is null for mono).
import { job } from './render.js';
import { finish } from './dsp.js';

onmessage = ({ data: name }) => {
  try { const c = finish(job(name)), two = c.l !== c.r; postMessage({ name, l: c.l, r: two ? c.r : null }, two ? [c.l.buffer, c.r.buffer] : [c.l.buffer]); } catch (e) { postMessage({ name, error: String(e?.stack || e) }); }
};
