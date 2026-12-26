// Looks up the rail by world z. The rail always moves towards -z, so every z has exactly one
// rail point, and terrain laid out in (z, sideways) can never fold over itself in a bend.
import { clamp, lerp } from '../lib/util.js';

export class Path {
  constructor(rail) { this.rail = rail; }
  // Fills { s, x, y, h (heading), c (cos of heading) } for world z.
  at(z, o = {}) {
    if (z >= 0) { o.s = -z; o.x = o.y = o.h = 0; o.c = 1; return o; }
    const r = this.rail; while (r.pts[r.pts.length - 1].z > z) r._extend(r.pts.length + 64);
    const p = r.pts; let a = 0, b = p.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (p[m].z > z) a = m; else b = m; }
    const t = clamp((z - p[a].z) / (p[b].z - p[a].z));
    o.s = (a + t) * (r.pts.length > 1 ? 4 : 0); o.x = lerp(p[a].x, p[b].x, t); o.y = lerp(p[a].y, p[b].y, t);
    o.h = r.heading(o.s); o.c = Math.cos(o.h); return o;
  }
}
