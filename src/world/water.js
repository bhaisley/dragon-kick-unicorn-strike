// River and lake: opaque glossy water with moving waves, foam at the shore, white falls at the edge of the world.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { waveTexture, noiseTexture } from './noise.js';
import { ROWS, STEP, WATER, rockLayer, canyonSun } from './terrain.js';
import { U, W } from './look.js';
import { clamp } from '../lib/util.js';
const { attribute, texture, vec2, vec3, vec4, float, mix, smoothstep, saturate, positionWorld, cameraPosition, cameraViewMatrix, normalize, reflect, max,
  abs, dot, pow, pmremTexture, sin, cos, Fn } = THREE.TSL;

const HALF = [0, .12, .26, .42, .58, .72, .84, .93, 1], COLS = HALF.length * 2 - 1;
let INDEX;
export class WaterChunk {
  constructor(material) {
    if (!INDEX) {
      const I = [];
      for (let r = 0; r < ROWS - 1; r++) for (let j = 0; j < COLS - 1; j++) {
        const a = r * COLS + j, c = a + COLS;
        I.push(a, a + 1, c, a + 1, c + 1, c);
      }
      INDEX = new THREE.BufferAttribute(new Uint16Array(I), 1);
    }
    const n = ROWS * COLS, g = this.geometry = new THREE.BufferGeometry(), at = (k, s) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * s), s);
      g.setAttribute(k, a);
      return a.array;
    };
    this.pos = at('position', 3);
    this.nor = at('normal', 3);
    this.flow = at('flow', 4);
    this.walls = at('walls', 4);
    this.hor = at('horizon', 3);
    g.setIndex(INDEX);
    g.boundingSphere = new THREE.Sphere();
    this.mesh = new THREE.Mesh(g, material); this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false;
  }
  build(rows, z0) {                                   // rows: the sections already worked out by the terrain chunk
    const box = new THREE.Box3(), v = new THREE.Vector3(); let show = false;
    for (let r = 0, i = 0; r < ROWS; r++) {
      const o = rows[r + 1], b = rows[r + 2], slope = Math.abs(b.drop - o.drop) / STEP; if (o.p.cloud < .97) show = true;
      for (let j = 0; j < COLS; j++, i++) {
        const q = j - HALF.length + 1, S = o.side[q < 0 ? 0 : 1], reach = Math.min(S.river + 9, S.w + 5), d = HALF[Math.abs(q)] * reach, x = (q < 0 ? -1 : 1) * d, y = WATER - o.drop;
        this.pos.set([o.x + x / o.c, o.y + y, o.z], i * 3); this.nor.set([0, 1, 0], i * 3); box.expandByPoint(v.set(o.x + x / o.c, o.y + y, o.z));
        this.flow.set([x, o.s, Math.min(S.river + 2.6, S.w - .5) - d, clamp(slope * .7)], i * 4);
        this.walls.set([o.side[0].w + x, o.side[1].w - x, o.side[0].h, o.side[1].h], i * 4);
        this.hor.set([o.side[0].h / Math.max(2, x + o.side[0].rim), o.side[1].h / Math.max(2, o.side[1].rim - x), o.h], i * 3);
      }
    }
    this.mesh.visible = show; box.getBoundingSphere(this.geometry.boundingSphere); for (const k in this.geometry.attributes) this.geometry.attributes[k].needsUpdate = true;
  }
}

export function waterMaterial(env) {
  const m = new THREE.MeshStandardNodeMaterial(), flow = attribute('flow', 'vec4'), walls = attribute('walls', 'vec4'), hor = attribute('horizon', 'vec3'), w = waveTexture(), T = G.time;
  const uv = flow.xy, fall = flow.w, dist = positionWorld.sub(cameraPosition).length(), calm = smoothstep(420, 30, dist);
  const a = texture(w, uv.mul(.021).add(vec2(T.mul(.004), T.mul(-.035)))).toVar(),
    b = texture(w, vec2(uv.x.mul(.041).add(uv.y.mul(.029)), uv.y.mul(.037).sub(uv.x.mul(.024))).add(vec2(T.mul(-.03), T.mul(-.045)))).toVar(),
    c = texture(w, uv.mul(.17).add(vec2(T.mul(.03), T.mul(-.11)))).toVar();
  const ripple = smoothstep(190, 40, dist), s = a.xy.sub(.5).mul(.24).add(b.xy.sub(.5).mul(.17)).add(c.xy.sub(.5).mul(.15).mul(ripple)).mul(calm.mul(.7).add(.3)).toVar();
  const n = normalize(vec3(s.x.negate(), 1, s.y)).toVar(), V = normalize(cameraPosition.sub(positionWorld)),
    R0 = reflect(V.negate(), n), R = normalize(vec3(R0.x, abs(R0.y).add(.02), R0.z)).toVar();
  const fres = pow(saturate(float(1).sub(dot(n, V))), 5).mul(.94).add(.035).toVar();
  // What the water mirrors: the sky, or the canyon wall where the reflected ray would hit it.
  const side = R.x.mul(cos(hor.z)).sub(R.z.mul(sin(hor.z))),
    run = mix(walls.x, walls.y, smoothstep(-.02, .02, side)).div(max(abs(side), .03)),
    top = mix(walls.z, walls.w, smoothstep(-.02, .02, side)), hit = R.y.mul(run).toVar();
  const lit = mix(float(.12), float(.42), smoothstep(-.1, .5, G.sunDir.x.mul(cos(hor.z)).sub(G.sunDir.z.mul(sin(hor.z))).mul(side.sign().negate())));
  const cliff = rockLayer(hit.div(top).mul(2.1)).mul(U.light.mul(lit).add(U.mid.mul(.35))), far = float(1).sub(run.mul(-.004).exp());
  const sky = pmremTexture(env, R, float(.05)).rgb, mirror = mix(sky, mix(cliff, U.hor.mul(.8), far), smoothstep(top.mul(1.08), top.mul(.86), hit));
  const edge = flow.z.add(sin(T.mul(.9).add(uv.y.mul(.11))).mul(.35)).toVar(),
    shore = smoothstep(3.4, .2, edge.add(b.z.sub(.5).mul(2.2))), shallow = smoothstep(17, 1, edge.add(a.z.mul(5))),
    body = mix(vec3(W.deep), vec3(W.shallow), saturate(shallow.mul(.85).add(a.z.sub(.4).mul(.35)))).mul(U.light.mul(.2).add(U.mid.mul(.75)))
      .add(vec3(W.glow).mul(shallow.mul(.5).add(smoothstep(.35, .8, a.z.add(b.z.sub(.5).mul(.6)))).add(.12)));
  const lace = texture(w, uv.mul(.075).add(vec2(b.x.mul(.08), T.mul(-.05)))).a,
    foam = saturate(smoothstep(.3, .95, lace.mul(.95).add(shore.mul(.85)).sub(.72)).mul(shore).add(smoothstep(1.0, 1.12, b.z.add(a.z.mul(.5))).mul(.25)));
  const streak = texture(noiseTexture(), vec2(uv.x.mul(.09), uv.y.mul(.03).sub(T.mul(.55)))).r,
    froth = saturate(fall.mul(1.6).mul(smoothstep(.25, .62, streak.add(fall.mul(.25)))).add(foam)).toVar();
  const white = U.light.mul(.22).add(U.mid.mul(.4)).add(U.hor.mul(.12));
  m.colorNode = vec3(.02, .05, .06).mul(froth.oneMinus()).add(vec3(.5).mul(froth));
  m.metalness = 0;
  m.roughnessNode = mix(float(.07).add(calm.oneMinus().mul(.12)), float(.8), froth);
  m.envMapIntensity = 0;
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz);
  m.emissiveNode = mix(body.mul(fres.oneMinus()).add(mirror.mul(fres)), white, froth.mul(.85));
  m.receivedShadowNode = Fn(([x]) => x.mul(canyonSun(hor)));
  return m;
}
