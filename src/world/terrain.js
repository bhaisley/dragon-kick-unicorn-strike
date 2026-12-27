// The canyon. Each chunk is one mesh swept along the rail: river bed, banks, layered cliffs, flat tops.
import * as THREE from '../../vendor/three.js';
import { pbr, detailMap, G } from '../lib/materials.js';
import { clamp, fbm, lerp, noise3, ridged, smooth } from '../lib/util.js';
import { noiseTexture, waveTexture } from './noise.js';
import { U, W } from './look.js';
const { attribute, texture, vec2, vec3, vec4, float, mix, smoothstep, saturate, positionWorld, normalWorldGeometry, max, abs, cross, Fn } = THREE.TSL;

export const WATER = -13, CHUNK = 160, ROWS = 61, STEP = CHUNK / (ROWS - 1);
const FLOOR = 14, RIM = [0, 2.5, 7, 15, 28, 48, 78, 120, 180, 260, 370, 520], FACE = 3;
// Rock layers from the river up: share of the height, step back in metres before each layer, length of its blocks.
const LAYERS = [[.17, 0, 9], [.07, 2.4, 6], [.13, -.5, 11], [.05, 2.6, 5], [.13, .4, 8], [.1, 2.9, 7], [.05, -1, 6], [.17, 2.2, 12], [.13, 1.2, 9]];
const CUM = LAYERS.reduce((a, l) => [...a, a[a.length - 1] + l[0]], [0]);
const WALL = LAYERS.length * (FACE + 2), SIDE = FLOOR + WALL + RIM.length, COLS = SIDE * 2;
const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };

// Everything the terrain needs to know about one cross-section.
export function section(path, zones, z, o = {}) {
  path.at(z, o); const p = o.p = zones.at(o.s, o.p); o.z = z; o.side ??= [{}, {}];
  for (let i = 0; i < 2; i++) {
    const S = o.side[i], sg = i ? 1 : -1, k = sg * 57, w = i ? p.wR : p.wL, h = i ? p.hR : p.hL, wide = clamp((w - 30) / 60);
    S.sg = sg; S.w = Math.max(25.5, w + (w - 22) * .34 * fbm(z * .0062, k, 0, 2) * 1.6 + lerp(5, 13, wide) * fbm(z * .021, k, 4, 2) - 5 * wide * (ridged(z * .013, k, 9, 2) - .55));
    const t = fbm(z * .0085, k, 7, 2) * 3.2, st = Math.floor(t) + smooth(.3, .7, t - Math.floor(t));      // tops step up and down
    S.h = Math.max(9, h * (1 + .16 * st + .1 * fbm(z * .03, k, 2, 2))); S.river = Math.min(p.river * (1 + .3 * fbm(z * .011, k, 12, 2)), S.w + 6);
    S.rim = S.w + 12;
  }
  o.drop = p.cloud ** 1.4 * 84; return o;
}
// Height of the open ground between the river and the cliff, relative to the rail.
export function floorY(o, S, d) {
  const x = S.sg * d, t = smooth(S.river - 5, S.river + 7, d), rise = clamp((d - S.river) / Math.max(20, S.w - S.river));
  let y = lerp(-17.5, -11.3, t) + rise * rise * 4.5 + t * 1.8 * fbm((o.x + x) * .05, o.z * .05, 1, 3); if (d < 24) y = Math.min(y, -10.6);
  return y - o.drop;
}
export function topY(o, S, out) {
  const x = o.x + S.sg * (S.w + out), g = smooth(3, 60, out), m = fbm(x * .0052, o.z * .0052, 3, 3);
  return WATER + S.h + fbm(x * .03, o.z * .03, 5, 2) * 3 * smooth(0, 8, out) + g * (fbm(x * .011, o.z * .011, 8, 3) * 16 + smooth(.1, .17, m) * 22 + smooth(.24, .3, m) * 20);
}
// Distance of the cliff surface for layer k at height share t inside it.
function wallD(o, S, k, t, y) {
  const z = o.z, sg = S.sg; let set = 0; for (let j = 1; j <= k; j++) set += LAYERS[j][1] * (.55 + 1.1 * (noise3(z * .035, j * 5.1, sg * 3) * .5 + .5));
  const L = LAYERS[k], u = (z + 6 * noise3(z * .03, k * 3.3, sg)) / L[2], v = (z + 9 * noise3(z * .017, 2, sg * 5)) / 17, fv = v - Math.floor(v), edge = Math.min(fv, 1 - fv);
  const block = hash(Math.floor(u), k, sg) * 1.15 + hash(Math.floor(v), 9, sg) * 2.6, crack = Math.exp(-edge * edge * 90) * 2.6;
  const hollow = Math.sin(t * Math.PI) * (.5 + .7 * (k % 2)), rough = fbm((o.x + sg * S.w) * .11, y * .16, z * .11, 3) * 2.6;
  return S.w + set + block + crack + hollow + rough;
}

// Shared topology: quads between neighbouring columns, skipping the doubled edges that keep ledges crisp.
const PAIRS = [];
{
  let c = 0;
  const run = n => {
    for (let i = 0; i < n - 1; i++) PAIRS.push(c + i);
    c += n;
  };
  run(FLOOR);
  for (let k = 0; k < LAYERS.length; k++) {
    run(FACE);
    run(2);
  }
  run(RIM.length);
}
function indexFor(rows, stride) {
  const I = [];
  for (let r = 0; r < rows - 1; r += stride) for (let s = 0; s < 2; s++) for (const j of PAIRS) {
    const a = r * COLS + s * SIDE + j, b = a + 1, c = a + stride * COLS, d = c + 1;
    s ? I.push(a, b, c, b, d, c) : I.push(a, c, b, b, c, d);
  }
  return new THREE.BufferAttribute(rows * COLS > 65535 ? new Uint32Array(I) : new Uint16Array(I), 1);
}
const GHOST = ROWS + 2, IG = indexFor(GHOST, 1).array; let INDEX;
const tmp = { pos: new Float32Array(GHOST * COLS * 3), nor: new Float32Array(GHOST * COLS * 3) };

export class TerrainChunk {
  constructor(material) {
    INDEX ??= [indexFor(ROWS, 1), indexFor(ROWS, 2)];
    const n = ROWS * COLS, g = this.geometry = new THREE.BufferGeometry(), at = (k, s) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * s), s);
      g.setAttribute(k, a);
      return a.array;
    };
    this.pos = at('position', 3);
    this.nor = at('normal', 3);
    this.info = at('info', 4);
    this.hor = at('horizon', 3);
    this.glow = at('glow', 1);
    g.setIndex(INDEX[0]);
    g.boundingSphere = new THREE.Sphere();
    this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.rows = Array.from({ length: GHOST }, () => ({}));
  }
  lod(i) { if (this.geometry.index !== INDEX[i]) this.geometry.setIndex(INDEX[i]); }
  // The ledge above layer l at row r: height, inner and outer edge.
  ledge(r, side, l) {
    const q = (r * COLS + side * SIDE + FLOOR + l * (FACE + 2) + FACE) * 3, P = this.pos;
    const x0 = P[q], x1 = P[q + 3];
    return { x0, x1, y: P[q + 1], width: Math.abs(x1 - x0) };
  }
  // The cliff line at row r from bottom to top, as distance from the rail and height relative to it.
  wall(r, side) {
    const o = this.rows[r + 1], S = o.side[side], out = [];
    for (let l = 0; l < LAYERS.length; l++) for (let i = 0; i < FACE; i++) {
      const q = (r * COLS + side * SIDE + FLOOR + l * (FACE + 2) + i) * 3;
      out.push({ d: (this.pos[q] - o.x) * S.sg * o.c, y: this.pos[q + 1] - o.y });
    }
    return out;
  }
  *build(path, zones, z0) {
    const P = tmp.pos, N = tmp.nor; this.z0 = z0;
    for (let r = 0; r < GHOST; r++) {
      const o = section(path, zones, z0 - (r - 1) * STEP, this.rows[r]), real = r > 0 && r <= ROWS, base = o.y, tops = [o.side[0].h + WATER, o.side[1].h + WATER];
      for (let s = 0; s < 2; s++) {
        const S = o.side[s], sg = S.sg; let c = r * COLS + s * SIDE; const narrow = smooth(150, 40, o.side[0].w + o.side[1].w), crystal = o.p.crystal;
        const put = (d, y, strat, green, ao) => {
          P[c * 3] = o.x + sg * d / o.c; P[c * 3 + 1] = base + y; P[c * 3 + 2] = o.z;
          if (real) {
            const q = c - COLS, x = sg * d;
            this.info[q * 4] = strat;
            this.info[q * 4 + 1] = green;
            this.info[q * 4 + 2] = ao;
            this.info[q * 4 + 3] = y - WATER;
            this.hor[q * 3] = Math.max(0, tops[0] - y) / Math.max(1.5, x + o.side[0].rim);
            this.hor[q * 3 + 1] = Math.max(0, tops[1] - y) / Math.max(1.5, o.side[1].rim - x);
            this.hor[q * 3 + 2] = o.h;
            this.glow[q] = crystal * smooth(26, 0, y - WATER + o.drop) * smooth(S.river - 6, S.river + 2, d + 4);
          }
          c++;
        };
        const inRiver = S.river > S.w - 4 ? FLOOR : 5, lush = o.p.lush;
        for (let j = 0; j < FLOOR; j++) {
          const d = j < inRiver ? S.w * (inRiver === FLOOR ? j / (FLOOR - 1) : Math.min(1, S.river / S.w) * j / inRiver) : lerp(S.river, S.w, (j - inRiver) / (FLOOR - 1 - inRiver));
          const dd = Math.min(d, S.w);
          put(dd + (j === FLOOR - 1 ? 2 : 0), floorY(o, S, dd), .02, lush, lerp(1, .72, narrow) * lerp(1, .7, smooth(S.w - 14, S.w, dd)));
        }
        const y0 = floorY(o, S, S.w) - .5, H = WATER + S.h - y0; let d = 0;
        for (let k = 0; k < LAYERS.length; k++) {
          const ya = y0 + H * CUM[k], yb = y0 + H * CUM[k + 1],
            shade = t => lerp(lerp(.42, .75, 1 - narrow), 1, smooth(0, .8, CUM[k] + (CUM[k + 1] - CUM[k]) * t)) * lerp(.62, 1, smooth(0, .4, t)) * lerp(1, .86, smooth(.7, 1, t));
          for (let i = 0; i < FACE; i++) {
            const t = i / (FACE - 1), y = lerp(ya, yb, t);
            d = wallD(o, S, k, t, y);
            if (d < 24) d = 24;
            put(d, y, (k + t * .98) / LAYERS.length, 0, shade(t));
          }
          let e = k + 1 < LAYERS.length ? wallD(o, S, k + 1, 0, yb) : d + 1.5; if (e < 24) e = 24; const g = lush * (.4 + .6 * noise3(o.z * .06, k * 4, sg * 2));
          put(d, yb, (k + .98) / LAYERS.length, g, 1); put(e, yb + .25, (k + 1) / LAYERS.length, g, .6);
        }
        S.rim = d; for (let j = 0; j < RIM.length; j++) { const out = RIM[j]; put(d + out, topY(o, S, out), .97, lush, j ? 1 : .9); }
      }
      if (r % 3 === 2) yield;
    }
    N.fill(0); for (let i = 0; i < IG.length; i += 3) {
      const a = IG[i] * 3, b = IG[i + 1] * 3, c = IG[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const q of [a, b, c]) { N[q] += nx; N[q + 1] += ny; N[q + 2] += nz; } if (i % 12000 === 11997) yield;
    }
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0, n = ROWS * COLS; i < n; i++) {
      const q = (i + COLS) * 3, l = Math.hypot(N[q], N[q + 1], N[q + 2]) || 1;
      for (let k = 0; k < 3; k++) {
        this.pos[i * 3 + k] = P[q + k];
        this.nor[i * 3 + k] = N[q + k] / l;
      }
      if (i % 7 === 0) box.expandByPoint(v.set(P[q], P[q + 1], P[q + 2]));
    }
    box.getBoundingSphere(this.geometry.boundingSphere); this.geometry.boundingSphere.radius += 12; for (const k in this.geometry.attributes) this.geometry.attributes[k].needsUpdate = true;
  }
}

// Rock bands from the river up, repeated colours give the layered look. One row for each land: sandstone, blue ice, violet crystal rock.
const ROCKS = [
  ['#7c3020', '#a5472a', '#b9562e', '#a84a2a', '#c9703a', '#b7532d', '#c46433', '#ad4b2a', '#e0a468', '#bb582f', '#c86a36', '#a24427', '#c2622f', '#d68a4a', '#b04c2a', '#c96e3a', '#e8b67c', '#b9562e', '#9c4026', '#c46836'],
  ['#2c5c94', '#4a86c0', '#6aa4d8', '#4f8cc6', '#8cc0e8', '#5c98d0', '#78b2e0', '#4680ba', '#c4e2f6', '#5e9ad2', '#86bce6', '#4078b2', '#74aee0', '#a8d4f2', '#4c88c2', '#80b8e4', '#d0e8f8', '#5a96ce', '#3c70a8', '#7ab4e2'],
  ['#2a1450', '#46207c', '#5a2c98', '#421e76', '#7240b4', '#54288e', '#6636a6', '#3e1c70', '#b06ad8', '#582c96', '#7a48bc', '#381868', '#6838a8', '#9458cc', '#4a2484', '#7444b6', '#c880e4', '#5a2e98', '#341660', '#6a3aaa'],
];
const LANDS = ROCKS.length;
function strataTexture() {
  const n = 256, d = new Uint8Array(n * LANDS * 4), o = new THREE.Color();
  ROCKS.forEach((names, row) => {
    const c = names.map(x => new THREE.Color(x));
    for (let i = 0; i < n; i++) {
      const x = i / n * c.length, k = Math.floor(x), t = smooth(.72, 1, x - k);
      o.lerpColors(c[k], c[(k + 1) % c.length], t).multiplyScalar(1 + .16 * noise3(i * .33) + .1 * noise3(i * .9, 4)).convertLinearToSRGB();
      d.set([o.r * 255, o.g * 255, o.b * 255, 255].map(v => clamp(v, 0, 255)), (row * n + i) * 4);
    }
  });
  const t = new THREE.DataTexture(d, n, LANDS);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let _strata; const strata = () => _strata ??= strataTexture();
export const rockLayer = x => texture(strata(), vec2(x, W.row.add(.5).div(LANDS))).rgb;

// Cast shadow of the canyon walls far beyond the shadow map: compare the sun with the height of the rims.
export const canyonSun = hor => {
  const a = G.sunDir.x.mul(hor.z.cos()).sub(G.sunDir.z.mul(hor.z.sin())), slope = G.sunDir.y.div(max(abs(a), .06)), h = mix(hor.x, hor.y, smoothstep(-.08, .08, a));
  return smoothstep(h.mul(.8), h.mul(1.12).add(.06), slope);
};

export function terrainMaterial() {
  const info = attribute('info', 'vec4'), hor = attribute('horizon', 'vec3'), noise = noiseTexture(), p = positionWorld, N = normalWorldGeometry;
  const wide = texture(noise, p.xz.mul(.0045)).toVar(), side = texture(noise, vec2(p.x.add(p.z).mul(.02), p.y.mul(.045))).toVar(), fine = texture(noise, p.xz.mul(.09)).toVar();
  const band = info.x.mul(1.35).add(wide.r.sub(.5).mul(.3)).add(side.r.sub(.5).mul(.05));
  const thin = texture(noise, vec2(.31, p.y.mul(.11).add(side.r.mul(.12)))).b;
  const rock = rockLayer(band).mul(thin.mul(.3).add(.85)).mul(side.g.mul(.6).add(.68));
  // Fracture lines: a cell pattern laid on the walls, tall blocks near the river and flatter ones above.
  const steep = saturate(float(1.25).sub(N.y.abs().mul(2))), wall = vec2(p.x.mul(.6).add(p.z).add(side.r.mul(5)), p.y.mul(.62).add(wide.b.mul(8))), split = q => texture(waveTexture(), q).a;
  const crack = max(smoothstep(.5, 1, split(wall.mul(.019))), smoothstep(.55, 1, split(wall.mul(vec2(.061, .043)).add(.4))).mul(.6)).mul(steep).toVar();
  const stain = smoothstep(.56, .75, texture(noise, vec2(p.x.add(p.z).mul(.05), p.y.mul(.006))).r).mul(saturate(float(1).sub(N.y.mul(2)))),
    dry = mix(rock, rock.mul(vec3(.42, .36, .38)), stain.mul(.55));
  const g = texture(detailMap('grass'), p.xz.mul(.22)).b, flat = smoothstep(.52, .8, N.y.add(fine.r.sub(.5).mul(.5))),
    green = flat.mul(smoothstep(.2, .5, info.y.add(wide.r.sub(.5).mul(.7)))).mul(smoothstep(.7, 1.9, info.w.add(fine.r.sub(.5).mul(2.4))));
  const lawn = mix(vec3(W.lawnA), vec3(W.lawnB), saturate(fine.r.mul(.8).add(wide.b.sub(.5).mul(1.4)))).mul(g.oneMinus().mul(1.1).add(.45));
  const sand = mix(dry, vec3(W.sand).mul(fine.b.mul(.5).add(.7)), flat.mul(.75));
  let c = mix(sand.mul(crack.mul(.45).oneMinus()), lawn, green); const wet = smoothstep(1.6, .1, info.w.add(fine.r.sub(.5).mul(1.6)));
  c = mix(c, mix(c.mul(.42), vec3(W.wet), .35), wet).mul(info.z);
  const m = pbr('rock', { world: true, colorNode: c, rim: .04, bump: 1.1 });
  m.roughnessNode = mix(m.roughnessNode, float(.42), wet.mul(.8));
  m.receivedShadowNode = Fn(([s]) => s.mul(canyonSun(hor)));
  m.emissiveNode = m.emissiveNode.add(c.mul(U.bounce).mul(info.z).mul(U.light.r.add(U.light.g).mul(.09)));      // light bounced between the walls
  // Glow of the giant crystals on the rock around them at night, pink and blue in turns.
  const spot = texture(noise, vec2(p.x.add(p.z).mul(.017), p.y.mul(.011))), hue = smoothstep(.36, .64, spot.r);
  m.emissiveNode = m.emissiveNode.add(mix(vec3(.05, .55, 1), vec3(1, .16, .8), hue).mul(c.r.add(.12)).mul(attribute('glow', 'float')).mul(smoothstep(.3, .85, spot.g)).mul(G.night).mul(.6));
  return m;
}
