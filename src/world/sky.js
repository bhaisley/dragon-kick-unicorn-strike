// Sky dome: gradient, sun or moon, moving clouds, stars and aurora. Works for any camera (direction comes from the shader).
import * as THREE from '../../vendor/three.js';
import { G, picture } from '../lib/materials.js';
import { U, W, skyColor } from './look.js';
import { noiseTexture } from './noise.js';
const { positionGeometry, cameraProjectionMatrix, cameraViewMatrix, normalize, texture, vec2, vec3, vec4, float, mix, smoothstep, saturate, dot, max,
  abs, pow, exp, sin, fract, floor, cross, step, int, Loop, If, Fn, equirectUV } = THREE.TSL;

// Thin high streaks above the baked clouds.
const cirrus = dir => {
  const n = noiseTexture(), T = G.time, q = dir.xz.div(max(dir.y, .02).add(.18)),
    a = texture(n, q.mul(vec2(.05, .16)).add(vec2(T.mul(.0008), T.mul(.0004)))), b = texture(n, q.mul(vec2(.21, .5)).add(.4));
  return smoothstep(.5, .95, a.r.mul(.7).add(b.b.mul(.42))).mul(smoothstep(.1, .45, dir.y));
};
// Northern lights: a few slices through a curtain of drifting noise.
const aurora = Fn(([dir]) => {
  const n = noiseTexture(), T = G.time, sum = vec3(0).toVar(), q = dir.xz.div(dir.y.add(.12)).toVar();
  Loop({ start: int(0), end: int(12), type: 'int' }, ({ i }) => {
    const k = float(i).div(12), p = q.mul(k.mul(.34).add(.8)).mul(.075).add(vec2(T.mul(.0016), T.mul(-.0007))),
      w = texture(n, p.mul(.8), 0).r.sub(.5).mul(.36), a = texture(n, p.mul(vec2(1.5, .55)).add(w), 0).r,
      line = smoothstep(.075, 0, abs(a.sub(.52)));
    sum.addAssign(mix(mix(vec3(1, .25, .75), vec3(.08, 1, .5), W.aurora.y), mix(vec3(.2, .5, 1), vec3(.72, .2, 1), W.aurora.y), k.pow(.8)).mul(line).mul(exp(k.mul(-2.2))));
  });
  return sum.mul(W.aurora.x.mul(.17)).mul(smoothstep(.04, .3, dir.y)).mul(texture(n, q.mul(.035).add(T.mul(.001)), 0).a.mul(1.5));
});
// Painted things far out in space: a ringed planet low over the canyon ahead, and the moon of that world, where the light comes from.
// The lower edge of the planet sinks into the haze.
const at = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
const PLANET = at(-.17, .25), RIGHT = new THREE.Vector3(0, 1, 0).cross(PLANET).negate().normalize(), UP = new THREE.Vector3().crossVectors(RIGHT, PLANET).normalize(), SIZE = .26;
const planet = (dir, col) => {
  const p = vec2(dot(dir, vec3(RIGHT)), dot(dir, vec3(UP))).div(SIZE).toVar(), t = texture(picture('planet'), p.mul(.5).add(.5)), inside = step(max(abs(p.x), abs(p.y)), .99).mul(step(0, dot(dir, vec3(PLANET))));
  return mix(col, t.rgb.mul(1.15).add(col.mul(.12)), t.a.mul(inside).mul(smoothstep(.04, .3, dir.y)));
};
export function skyShade(dir, clouds, full = true) {
  const c = dot(dir, G.sunDir).toVar(), base = skyColor(dir).toVar(), cl = clouds.shade(dir, base).toVar(), night = G.night, col = base.toVar();
  If(night.greaterThan(.05), () => { col.addAssign(aurora(dir).mul(night.mul(night)).mul(full ? 1 : 1.5)); });
  if (full) {
    const cell = dir.mul(150), f = fract(cell).sub(.5), id = floor(cell),
      r = fract(sin(dot(id, vec3(12.99, 78.23, 37.72))).mul(43758.5)),
      star = smoothstep(.3, 0, f.length()).mul(smoothstep(W.stars, 1, r)).mul(sin(G.time.mul(2).add(r.mul(900))).mul(.35).add(.75));
    col.addAssign(vec3(.8, .9, 1).mul(star.mul(5)).mul(smoothstep(.3, 1, night)).mul(smoothstep(.02, .25, dir.y)));
    // The sun is a small hot disc; the moon is large, soft and spotted.
    const glare = U.light.mul(pow(saturate(c), 900).mul(1.2).add(pow(saturate(c), 90).mul(.16))), sun = U.light.mul(smoothstep(.99945, .9997, c)).mul(9);
    const side = normalize(cross(vec3(0, 1, 0), G.sunDir)), up = cross(G.sunDir, side),
      m = vec2(dot(dir, side), dot(dir, up)).div(.048).toVar(), rr = dot(m, m), limb = pow(saturate(float(1).sub(rr)), .35),
      seas = texture(noiseTexture(), m.mul(.16).add(.37), 0).r;
    const moon = vec3(.95, .97, 1).mul(limb.mul(.35).add(.75)).mul(smoothstep(.62, .4, seas).mul(.5).add(.5)).mul(1.75), face = smoothstep(1, .93, rr).mul(step(0, c));
    const low = smoothstep(.42, .56, night); col.addAssign(glare.add(sun.mul(low.oneMinus()))); col.assign(mix(col, moon, face.mul(low).mul(W.planet.oneMinus())));
    If(W.planet.greaterThan(.5), () => {
      const q = m.mul(.68).toVar(), t = texture(picture('moon'), vec2(q.x.negate(), q.y).mul(.5).add(.5)); col.assign(planet(dir, col));
      col.assign(mix(col, t.rgb.mul(1.7), t.a.mul(step(max(abs(q.x), abs(q.y)), .99)).mul(step(0, c))));
    });
  }
  col.assign(mix(col, U.light.mul(.16).add(U.hor.mul(.55)), cirrus(dir).mul(W.clouds.mul(.5))));
  return mix(col, cl.rgb, cl.a.mul(W.clouds));
}
export function createSky(clouds) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false }), dir = normalize(positionGeometry);
  const v = cameraViewMatrix.mul(vec4(positionGeometry, 0)).xyz, clip = cameraProjectionMatrix.mul(vec4(v, 1));
  m.vertexNode = vec4(clip.xy, clip.w, clip.w);                    // always exactly at the far plane, centred on the camera
  m.colorNode = vec4(Fn(() => skyShade(dir, clouds))(), 1); m.depthWrite = false;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1e6, 48, 32), m); mesh.frustumCulled = false; mesh.renderOrder = 1000; mesh.name = 'sky'; return mesh;
}

// Image-based light: a small scene with the sky and the photo of the same time of day, filtered into an environment map.
export class Environment {
  constructor(engine, photos, clouds) {
    this.engine = engine; this.gen = new THREE.PMREMGenerator(engine.renderer); this.scene = new THREE.Scene();
    const dir = normalize(positionGeometry), m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, toneMapped: false });
    const spin = photos.map(p => THREE.TSL.uniform(0)); this.spin = spin; this.photos = photos;
    const pic = i => {
      const a = spin[i], x = dir.x.mul(a.cos()).add(dir.z.mul(a.sin())), z = dir.z.mul(a.cos()).sub(dir.x.mul(a.sin()));
      return texture(photos[i].map, equirectUV(vec3(x, dir.y, z))).rgb.min(vec3(5)).mul(photos[i].gain);
    };
    const photo = pic(0).mul(U.photo.x).add(pic(1).mul(U.photo.y)).add(pic(2).mul(U.photo.z)).add(pic(3).mul(U.photo.w));
    const sky = Fn(() => skyShade(dir, clouds, false))(), ground = U.bounce.mul(U.light.mul(.16).add(U.mid.mul(.6)));
    m.colorNode = vec4(mix(ground, mix(sky, photo, .3), smoothstep(-.12, .06, dir.y)), 1);
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m)); this.target = null;
  }
  update(sunDir) {
    const az = Math.atan2(sunDir.z, sunDir.x); this.photos.forEach((p, i) => { this.spin[i].value = az - p.az; });
    const r = this.engine.renderer; this.target = this.gen.fromScene(this.scene, 0, .1, 100, this.target ? { renderTarget: this.target } : {}); return this.target.texture;
  }
}
// Horizontal angle of the brightest spot of a photo, so its light can be turned towards the game's sun.
export function sunAngle(map) {
  const { data, width: W, height: H } = map.image, f = THREE.DataUtils.fromHalfFloat; let best = -1, at = 0, sum = 0, n = 0;
  for (let y = 0; y < H / 2; y += 2) for (let x = 0; x < W; x += 2) {
    const i = (y * W + x) * 4, l = f(data[i]) + f(data[i + 1]) + f(data[i + 2]);
    sum += Math.min(15, l);
    n += 3;
    if (l > best) {
      best = l;
      at = x;
    }
  }
  return { az: ((at + .5) / W - .5) * Math.PI * 2, mean: sum / n };
}
