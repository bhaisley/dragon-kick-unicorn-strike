// What the world is like along the rail. Distances in metres, sizes measured from the rail.
//   wL wR   distance of the cliff foot on each side      hL hR  cliff height above the water
//   river   half width of the water                      cloud  1 = the ground falls away into a sea of clouds
//   lush    how green                                    the rest: how many of each prop
import { lerp, rng, smooth } from '../lib/util.js';

const BASE = { wL: 60, wR: 60, hL: 60, hR: 60, river: 26, cloud: 0, lush: .8, sakura: 0, falls: 0, arch: 0, torii: 0, islands: 0, stacks: 0, crystal: 0, alien: 0, castle: 0, lantern: .3 };
const KINDS = {
  meadow:  { wL: 58, wR: 104, hL: 58, hR: 40, river: 24, lush: 1, sakura: .8, falls: .6, torii: 1, lantern: 1 },
  gorge:   { wL: 34, wR: 37, hL: 88, hR: 78, river: 90, lush: .55, falls: 1, arch: 1 },
  valley:  { wL: 128, wR: 66, hL: 62, hR: 74, river: 34, lush: 1, sakura: .35, falls: .7, stacks: .25, lantern: .8 },
  clouds:  { wL: 330, wR: 290, hL: 46, hR: 62, river: 60, cloud: 1, lush: .9, islands: 1, castle: 1, sakura: .5 },
  lake:    { wL: 150, wR: 230, hL: 64, hR: 48, river: 400, lush: .8, stacks: 1, arch: .6, torii: 1, falls: .5 },
  crystal: { wL: 40, wR: 36, hL: 76, hR: 92, river: 90, lush: .3, crystal: 1, falls: .5, arch: .5 },
  alien:   { wL: 74, wR: 118, hL: 70, hR: 58, river: 40, lush: .4, alien: 1, crystal: .5, stacks: .4 },
};
// Other lands have the same kinds of places with other things in them. swap: this prop stands in for that one (null: leave it out).
const LANDS = {
  ice: {
    all: { sakura: 0, lantern: .6 },
    meadow: { wL: 66, wR: 112, hL: 58, hR: 42, river: 30, crystal: .4, falls: .8, torii: 1, castle: 0 }, gorge: { hL: 94, hR: 82, crystal: .55, lush: .8 }, valley: { hL: 68, hR: 86, river: 46, stacks: .7, crystal: .5, lush: 1 },
    clouds: { crystal: .4 }, lake: { stacks: 1, crystal: .6, lush: 1 }, crystal: { lush: .7 }, alien: { alien: .5, crystal: .8, lush: .9 },
    swap: { tree: 'pine', tree2: 'cypress', sakura: 'pine', grass: null, flowers: null, mushroom: 'crystal' },
  },
  space: {
    all: { sakura: 0, lantern: -.4, torii: 0, castle: 0 },
    meadow: { wL: 64, wR: 108, hL: 62, hR: 46, river: 26, lush: .75, alien: .7, crystal: .6, falls: .6 }, gorge: { crystal: .9, lush: .4 }, valley: { alien: 1, crystal: .7, stacks: .6, lush: .7 },
    clouds: { crystal: .6, islands: 1, lush: .7 }, lake: { stacks: 1, crystal: .7, alien: .6, lush: .6 }, crystal: { crystal: 1, alien: .4 }, alien: { alien: 1, crystal: .8, stacks: .7 },
    swap: { sakura: 'tree2', pine: 'tree', cypress: 'tree2', flowers: 'mushroom', torii: null, castle: null },
  },
};
const FIRST = ['gorge', 'clouds', 'valley', 'crystal', 'lake'], LATER = ['gorge', 'clouds', 'alien', 'valley', 'crystal', 'clouds', 'lake', 'alien'];
const KEYS = Object.keys(BASE), WIDE = 75, SHARP = 16;

export class Zones {
  constructor(seed = 0) { this.reset(seed); }
  reset(seed, land = 'earth') {
    this.seed = seed; this.land = LANDS[land]; this.swap = this.land?.swap ?? {};
    this.r = rng(seed * 31 + 5); this.list = [{ s: -1e4, kind: 'meadow', p: this.place('meadow') }]; this.end = 270; this.n = 0;
    const cut = this.r.int(3); this.order = seed ? [...FIRST.slice(cut), ...FIRST.slice(0, cut)] : FIRST;
  }
  place(kind) { return { ...BASE, ...KINDS[kind], ...this.land?.all, ...this.land?.[kind] }; }
  _grow(s) {
    while (this.end < s + 200) {
      const r = this.r, n = this.n++, kind = n < this.order.length ? this.order[n] : LATER[(n - this.order.length) % LATER.length];
      const p = this.place(kind);
      if (r() < .5) { [p.wL, p.wR] = [p.wR, p.wL]; [p.hL, p.hR] = [p.hR, p.hL]; }
      p.hL *= r.range(.88, 1.12); p.hR *= r.range(.88, 1.12);
      this.list.push({ s: this.end, kind, p }); this.end += r.range(430, 560) * (kind === 'gorge' || kind === 'crystal' ? .9 : 1.1);
    }
  }
  index(s) { this._grow(s); let i = this.list.length - 1; while (i > 0 && this.list[i].s > s) i--; return i; }
  kind(s) { return this.list[this.index(s)].kind; }
  // Blended values at rail distance s.
  at(s, o = {}) {
    const i = this.index(s), L = this.list, z = L[i], near = i + 1 < L.length && L[i + 1].s - s < s - z.s ? i + 1 : i;
    const a = L[Math.max(0, near - 1)], b = L[near], d = s - b.s, t = near === 0 ? 1 : smooth(-WIDE, WIDE, d), q = near === 0 ? 1 : smooth(-SHARP, SHARP, d);
    for (const k of KEYS) o[k] = lerp(a.p[k], b.p[k], k === 'cloud' ? q : t);
    return o;
  }
}
