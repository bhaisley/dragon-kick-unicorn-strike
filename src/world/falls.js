// Waterfalls that tumble down the ledges of the cliffs, with spray at the bottom.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { rng } from '../lib/util.js';
import { U, W } from './look.js';
import { noiseTexture } from './noise.js';
import { ROWS, STEP, WATER } from './terrain.js';
import { SEA } from './clouds.js';
const { attribute, texture, vec2, vec3, mix, smoothstep, saturate, normalize, pow, dot, positionWorld, cameraPosition } = THREE.TSL;

const MAX = 4, COLS = 7;
export class Falls {
  constructor(material, spray) {
    this.spray = spray;
    this.cap = MAX * 48 * COLS;
    const g = this.geometry = new THREE.BufferGeometry(), at = (k, s) => {
      const a = new THREE.BufferAttribute(new Float32Array(this.cap * s), s);
      g.setAttribute(k, a);
      return a.array;
    };
    this.pos = at('position', 3);
    this.run = at('run', 4);
    this.hor = at('horizon', 3);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(this.cap * 6), 1));
    g.boundingSphere = new THREE.Sphere();
    this.mesh = new THREE.Mesh(g, material); this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = -900;
  }
  build(k, terrain, zones) {
    const r = rng(k * 53 + zones.seed * 3 + 1), I = this.geometry.index.array, box = new THREE.Box3(), v = new THREE.Vector3(); let n = 0, q = 0, count = 0; this.spray.clear();
    for (let f = 0; f < MAX; f++) {
      const half = 2 + r.int(2), row = 3 + half + r.int(ROWS - 8 - half * 2), side = r.int(2), chance = r(), o = terrain.rows[row + 1], S = o.side[side];
      if (chance > o.p.falls * .62 || (o.p.cloud > .05 && o.p.cloud < .95)) continue;
      const lines = []; for (let j = -half; j <= half; j++) lines.push(terrain.wall(row + j, side));
      // Three bold drops: inside each drop the water hangs in front of everything that sticks out.
      const floor = Math.max(WATER, o.p.cloud > .5 ? SEA - 6 : -99), N = lines[half].length,
        near = lines[half].map((_, i) => Math.min(...lines.map(l => l[i].d)) - .5), cuts = [N, N - 8 - r.int(4), 7 + r.int(5), 0],
        prof = [{ d: S.rim + 5, y: lines[half][N - 1].y + .5 }];
      let d = S.rim + 1;
      for (let c = 0; c < 3; c++) {
        let m = d;
        for (let i = cuts[c + 1]; i < cuts[c]; i++) m = Math.min(m, near[i]);
        const y1 = lines[half][cuts[c] - 1].y, y0 = c < 2 ? lines[half][cuts[c + 1]].y : Math.min(floor, lines[half][0].y);
        for (let t = 0; t <= 8; t++) {
          const y = y1 + (y0 - y1) * t / 8;
          if (y < floor - 1) break;
          prof.push({ d: d + (m - d) * Math.min(1, t * .5) ** .6 - t * .06, y });
        }
        d = m - .5;
      }
      prof.push({ d: d - .4, y: floor - .4 });
      const w = (half + .35) * STEP, z = o.z, start = n; let run = 0;
      prof.forEach((p, i) => {
        if (i) run += Math.hypot(p.d - prof[i - 1].d, p.y - prof[i - 1].y);
        for (let c = 0; c < COLS; c++, n++) {
          const u = c / (COLS - 1) * 2 - 1, spread = 1 + .22 * i / prof.length, zz = z + u * w * spread, x = o.x + Math.tan(o.h) * (zz - z) + S.sg * (p.d - (1 - u * u) * .7) / o.c;
          this.pos.set([x, o.y + p.y, zz], n * 3);
          this.run.set([u, run, w, p.y - floor], n * 4);
          this.hor.set([0, Math.max(0, S.h + WATER - p.y) / 6, 0], n * 3);
          box.expandByPoint(v.set(x, o.y + p.y, zz));
        }
      });
      for (let i = 0; i < prof.length - 1; i++) for (let c = 0; c < COLS - 1; c++) {
        const a = start + i * COLS + c, b = a + COLS;
        I[q++] = a;
        I[q++] = b;
        I[q++] = a + 1;
        I[q++] = a + 1;
        I[q++] = b;
        I[q++] = b + 1;
      }
      count++;
      const last = prof[prof.length - 1];
      for (let i = 0; i < 11; i++) this.spray.add(o.x + S.sg * (last.d - r.range(0, 5)) / o.c + Math.tan(o.h) * 0, o.y + floor + r.range(-1, 2.5), z + r.range(-1.2, 1.2) * w, r.range(2.6, 5.4) * (.8 + half * .25), r.int(4), r() * 6, r.range(.3, .6), 1.15);
    }
    // Spray where the river drops off the edge of the world
    for (let i = 2; i < ROWS; i++) {
      const a = terrain.rows[i].p.cloud, b = terrain.rows[i + 1].p.cloud;
      if ((a < .5) !== (b < .5)) {
        const o = terrain.rows[i];
        for (let j = 0; j < 22; j++) {
          const S = o.side[r.int(2)];
          this.spray.add(o.x + S.sg * r() * S.river / o.c, o.y + SEA + r.range(-2, 5), o.z + (a < .5 ? -1 : 1) * r.range(2, 15), r.range(5, 11), r.int(4), r() * 6, r.range(.3, .6), 1.3);
        }
      }
    }
    this.spray.commit(k);
    this.mesh.visible = count > 0;
    if (!count) return;
    this.geometry.setDrawRange(0, q);
    this.geometry.index.needsUpdate = true;
    box.getBoundingSphere(this.geometry.boundingSphere);
    for (const a in this.geometry.attributes) this.geometry.attributes[a].needsUpdate = true;
  }
}
export function fallMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    run = attribute('run', 'vec4'), n = noiseTexture(), T = G.time.mul(W.flow), x = run.x.mul(run.z);
  const fast = run.y.mul(.022).sub(T.mul(.62)), a = texture(n, vec2(x.mul(.11), fast)).toVar(),
    b = texture(n, vec2(x.mul(.31).add(.4), run.y.mul(.05).sub(T.mul(1.05)))).toVar(),
    streak = a.r.mul(.6).add(b.b.mul(.55)).toVar();
  const edge = smoothstep(1, .62, run.x.abs().add(a.g.sub(.5).mul(.55))), foot = smoothstep(9, 0, run.w),
    V = normalize(positionWorld.sub(cameraPosition)), through = pow(saturate(dot(V, G.sunDir)), 4).mul(.35);
  m.colorNode = U.light.mul(streak.mul(.24).add(.06).add(through)).add(mix(vec3(W.fallA), vec3(W.fallB), smoothstep(.34, .72, streak.add(foot.mul(.3)))).mul(U.mid.mul(.55).add(U.hor.mul(.4)))).add(vec3(W.glow).mul(streak));
  m.opacityNode = edge.mul(smoothstep(.26, .6, streak.add(foot.mul(.35)))).mul(.75).add(edge.mul(.2)); return m;
}
