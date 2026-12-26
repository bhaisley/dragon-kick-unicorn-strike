// Turns a job name into a finished clip. Jobs: 'music:menu', 'sting:victory', 'sfx:kick:2', 'ir'.
// Returns a generator, so it can run at full speed in a worker or in small slices on the main thread.
import { SONGS, STINGERS } from './songs.js';
import { makeSound } from './sounds.js';
import { SR, stereo, noise, OnePole, samples, rng } from './dsp.js';

// Impulse response for the shared live reverb: a short, bright room with early reflections.
function impulse(sec = 1.5) {
  const n = samples(sec), c = stereo(n), a = noise(501), b = noise(502), fl = new OnePole(6000), fr = new OnePole(6000), hl = new OnePole(240), hr = new OnePole(240), R = rng(5);
  for (let i = 0; i < n; i++) { const t = i / SR; if ((i & 63) === 0) { const f = 1200 + 7000 * Math.exp(-t / .35); fl.set(f); fr.set(f); } const e = Math.exp(-t / .26) * Math.min(1, t / .012), x = fl.run(a() * e), y = fr.run(b() * e); c.l[i] = x - hl.run(x); c.r[i] = y - hr.run(y); }
  for (let k = 0; k < 9; k++) { const i = samples(.007 + R() * .045), g = .9 * Math.exp(-i / SR / .04); c.l[i] += g * (R() - .3); c.r[i + 37] += g * (R() - .3); }
  let e = 0; for (let i = 0; i < n; i++) e += c.l[i] ** 2 + c.r[i] ** 2; const g = 1 / Math.sqrt(e / 2); for (let i = 0; i < n; i++) { c.l[i] *= g; c.r[i] *= g; }
  return c;
}

export function* job(name) {
  const [kind, id, v] = name.split(':');
  if (kind === 'music') return yield* SONGS[id]().render();
  if (kind === 'sting') return yield* STINGERS[id]().render();
  yield; return kind === 'ir' ? impulse() : makeSound(id, +v || 0);
}
// Facts the mixer needs before the audio exists.
export const songInfo = (kind, id) => { const s = (kind === 'sting' ? STINGERS : SONGS)[id](); return { bpm: s.bpm, root: s.root, loop: s.loopLen / SR }; };
