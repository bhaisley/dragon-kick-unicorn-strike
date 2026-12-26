// Three particle pools, all animated on the graphics card from birth data:
//   sprites  stars, hearts, sparks, confetti ... (shapes from the atlas)
//   puffs    lit smoke that starts as fire and cools down
//   debris   real metal gears, plates and bolts that tumble and catch the light
import * as THREE from '../../vendor/three.js';
import { TAU } from '../lib/util.js';
import { BirthPool, G, HIDDEN, RAINBOW, fireRamp, fxMaterial, flight, inst, nearFade, plainColor, project, quad, quadGeometry, rand, rot2, strip, toColor, toView, vary } from './common.js';
import { SHAPE } from './textures.js';
const { Fn, If, float, vec2, vec3, vec4, texture, mix, smoothstep, saturate, fract, floor, abs, sin, cos, exp, max, min, pow, length, normalize, select, cross, dot, positionGeometry, normalGeometry, positionPrevious, transformNormalToView, cameraViewMatrix } = THREE.TSL;

const WARM = ['#ffd21a', '#ffe98a', '#ffb02e'], MIX = [...RAINBOW, '#ff7ad9', '#fff1a8'];
// size in metres (width), speed in m/s, life in seconds, g = vertical acceleration, stream = how much the passing
// world carries it along, spin in turns per second, tumble = flips like a leaf, glow = brightness, cover = how solid.
const KINDS = {
  sparkle:  { shape: ['sparkle', 'sparkle', 'twinkle'], colors: ['#ffd95a', '#ff8fe0', '#7fd6ff', '#fff3c0'], size: .6, speed: 5, life: [.45, .95], drag: 2.6, g: -.5, stream: .35, spin: .35, glow: 1.8, cover: .9, shrink: 1 },
  star:     { shape: ['star'], colors: WARM, size: .55, speed: 8, life: [.8, 1.4], drag: 1.7, g: -6, stream: .3, spin: .8, tumble: .5, glow: 1.5, cover: 1 },
  heart:    { shape: ['heart'], colors: ['#ff3d7f', '#ff6fb0', '#ff2b4f'], size: .5, speed: 4, life: [.9, 1.5], drag: 2.2, g: 2.4, stream: .25, spin: .08, sway: .25, glow: 1.35, cover: 1 },
  ember:    { shape: ['dot'], colors: ['#ff8a1c', '#ffb02e', '#ff5a14'], size: .26, speed: 6, life: [.6, 1.6], drag: 1.6, g: 1.5, stream: .5, sway: .5, glow: 2.2, cover: .9, shrink: 1 },
  spark:    { shape: ['spark'], colors: ['#ffb52e', '#ff8a1c', '#ffe07a'], size: .26, speed: 20, life: [.25, .7], drag: 2.2, g: -12, stream: .35, stretch: .06, glow: 2.2, cover: .9, shrink: 1 },
  plasma:   { shape: ['plasma', 'plasma', 'dot'], colors: ['#27d8ff', '#5ea8ff', '#8ff4ff'], size: .8, speed: 4, life: [.15, .42], drag: 3, g: 0, stream: .2, spin: 1.2, glow: 1.7, cover: .85 },
  confetti: { shape: ['confetti'], colors: RAINBOW, size: .3, speed: 10, life: [1.4, 2.6], drag: 2.4, g: -4, stream: .3, spin: .5, tumble: 2.2, sway: .5, glow: 1.15, cover: 1 },
  bubble:   { shape: ['bubble'], colors: ['#a8f0ff', '#ffc9f2', '#d9d2ff'], size: .5, speed: 3, life: [.8, 1.7], drag: 1.8, g: 1.2, stream: .3, sway: .4, glow: 1.5, cover: .75 },
  rainbow:  { shape: ['star', 'dot', 'sparkle', 'star', 'heart'], colors: MIX, size: .5, speed: 8, life: [.6, 1.3], drag: 1.9, g: -2, stream: .3, spin: .6, glow: 1.9, cover: .95, shrink: 1 },
  feather:  { shape: ['feather'], colors: ['#f6e9ff', '#ffd6ef', '#d7ecff'], size: .6, speed: 4, life: [1.5, 2.6], drag: 2.8, g: -1.4, stream: .25, spin: .25, tumble: .5, sway: .9, glow: 1, cover: 1 },
  // building blocks used by the explosions
  flare:    { shape: ['flare'], colors: ['#fff1cf'], size: 6, speed: 0, life: [.16, .16], drag: 1, g: 0, stream: .1, spin: .1, glow: 2.6, cover: .5, shrink: 1 },
  glint:    { shape: ['ring'], colors: ['#ffffff'], size: 3, speed: 0, life: [.3, .3], drag: 1, g: 0, stream: .1, glow: .8, cover: .3, grow: 2.6, shrink: 1 },
  lick:     { shape: ['lick'], colors: ['#ff8a1c', '#ffb52e', '#ff5a14'], size: .8, speed: 5, life: [.25, .55], drag: 2.4, g: 4, stream: .4, stretch: .06, glow: 1, cover: .9, shrink: 1 },
};
const pick = a => a[Math.floor(rand() * a.length)];
const _d = new THREE.Vector3(), _c = new THREE.Color();
// A random direction; with `dir`, a cone around it (spread 0 = straight, 1 = wide). Not normalised on purpose.
function direction(dir, spread) {
  const z = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - z * z); _d.set(r * Math.cos(a), r * Math.sin(a), z);
  return dir ? _d.multiplyScalar(spread).addScaledVector(dir, 1 / (dir.length() || 1)) : _d;
}

export function createParticles(ctx) {
  const { now } = ctx;

  // ---- sprites ---------------------------------------------------------------------------------------------------
  // i0 pos, birth | i1 vel, life | i2 colour, shape | i3 width, drag, gravity, stream | i4 spin, tumble or -stretch, glow+shrink, sway+grow
  const sprites = new BirthPool(quadGeometry(THREE.InstancedBufferGeometry), 8192);
  {
    const uv = vary('vec2', 'spUV'), color = vary('vec4', 'spColor'), life = vary('vec4', 'spLife');
    const vertex = Fn(() => {
      const [p, v, c, m, x] = [0, 1, 2, 3, 4].map(inst), age = now.sub(p.w).toVar(), t = age.div(v.w).toVar(), out = HIDDEN.toVar();
      If(age.greaterThanEqual(0).and(t.lessThan(1)), () => {
        const seed = fract(p.w.mul(91.7).add(v.x.mul(3.1)).add(v.y.mul(7.7))).toVar(), sway = fract(x.w).mul(4), grow = floor(x.w).mul(.1);
        const at = a => flight(p.xyz, v.xyz, a, m.y, m.z, m.w).add(vec3(sin(a.mul(3.1).add(seed.mul(40))), sin(a.mul(2.3).add(seed.mul(70))).mul(.5), cos(a.mul(2.7).add(seed.mul(90)))).mul(sway).mul(min(a, 1)));
        const pos = at(age).toVar(), size = m.x.mul(.5).mul(smoothstep(0, .06, t).mul(.6).add(.4)).mul(t.mul(grow).add(1)).toVar();
        const shrink = select(fract(x.z).greaterThan(.5), smoothstep(1, .35, t), smoothstep(1, .86, t)); size.mulAssign(shrink);
        const shape = floor(c.w), stretch = max(x.y.negate(), 0);
        If(stretch.greaterThan(0), () => { out.assign(strip(at(max(age.sub(stretch), 0)), pos, quad, size)); }).Else(() => {
          const q = quad.toVar(), turn = seed.mul(6.283).add(x.x.mul(age).mul(6.283));
          If(x.y.greaterThan(0), () => { q.x.mulAssign(cos(age.mul(x.y).mul(6.283).add(seed.mul(20)))); });
          const vp = toView(pos).toVar(); vp.xy.addAssign(rot2(q, turn).mul(size)); out.assign(project(vp));
        });
        const cell = vec2(shape.mod(4), floor(shape.div(4)));
        uv.assign(quad.mul(.5 * .97).add(.5).add(cell).mul(.25)); color.assign(vec4(c.rgb, fract(c.w).mul(1.02)));
        const twinkle = sin(age.mul(38).add(seed.mul(60))).mul(.25).add(.85), flip = x.y.greaterThan(0);
        life.assign(vec4(floor(x.z).mul(.1).mul(select(flip, 1, twinkle)), nearFade(toView(pos).z, .8, 3), select(flip, sin(age.mul(x.y).mul(6.283).add(seed.mul(20))).mul(.35).add(.75), 1), 0));
      });
      return out;
    })();
    const fragment = Fn(() => {
      const s = texture(ctx.atlas, uv), k = s.g.mul(life.z), body = mix(color.rgb.mul(color.rgb).mul(.5), color.rgb, k).mul(life.x), white = max(life.x, 1).mul(s.a);
      const rgb = body.mul(s.r).add(vec3(1, .98, .94).mul(white.mul(s.r))).add(color.rgb.mul(s.b).mul(life.x).mul(.5));
      return vec4(rgb, saturate(s.r.add(s.b.mul(.35))).mul(color.a)).mul(life.y);
    })();
    ctx.root.add(sprites.mesh(fxMaterial({ vertex, fragment }), 30));
  }
  // Write one sprite. K = entry of KINDS; the other arguments override it.
  function sprite(K, p, vx, vy, vz, color, size, life) {
    const t = ctx.time, o = sprites.spawn(t + life), a = sprites.a;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = t; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life;
    a[o + 8] = color.r; a[o + 9] = color.g; a[o + 10] = color.b; a[o + 11] = SHAPE[pick(K.shape)] + K.cover * .98;
    a[o + 12] = size; a[o + 13] = K.drag; a[o + 14] = K.g; a[o + 15] = K.stream;
    a[o + 16] = (K.spin ?? 0) * (rand() < .5 ? -1 : 1); a[o + 17] = K.stretch ? -K.stretch : (K.tumble ?? 0) * (.6 + rand() * .8);
    a[o + 18] = Math.round(K.glow * 10) + (K.shrink ? .75 : .25); a[o + 19] = Math.round((K.grow ?? 0) * 10) + (K.sway ?? 0) * .24;
  }

  // ---- fire and smoke puffs ------------------------------------------------------------------------------------------
  // i0 pos, birth | i1 vel, life | i2 smoke colour, heat | i3 start size, drag, buoyancy, stream | i4 end size, spin, opacity, cooling
  const puffs = new BirthPool(quadGeometry(THREE.InstancedBufferGeometry), 1536);
  {
    const uv = vary('vec2', 'pfUV'), look = vary('vec4', 'pfLook'), tint = vary('vec3', 'pfTint'), turn = vary('vec2', 'pfTurn'), light = vary('vec3', 'pfLight');
    const vertex = Fn(() => {
      const [p, v, c, m, x] = [0, 1, 2, 3, 4].map(inst), age = now.sub(p.w).toVar(), t = age.div(v.w).toVar(), out = HIDDEN.toVar();
      If(age.greaterThanEqual(0).and(t.lessThan(1)), () => {
        const seed = fract(p.w.mul(57.3).add(v.x.mul(5.3)).add(v.y.mul(2.9)).add(p.x)).toVar();
        const vp = toView(flight(p.xyz, v.xyz, age, m.y, m.z, m.w)).toVar(), size = mix(m.x, x.x, float(1).sub(pow(t.oneMinus(), 2.6))).mul(.5);
        const a = seed.mul(6.283).add(x.y.mul(age)); vp.xy.addAssign(rot2(quad, a).mul(size)); out.assign(project(vp));
        const pickOne = floor(seed.mul(3.999)), cell = vec2(pickOne.mod(2), floor(pickOne.div(2)));
        uv.assign(quad.mul(.5 * .985).add(.5).add(cell).mul(.5)); turn.assign(vec2(cos(a), sin(a))); tint.assign(c.rgb);
        look.assign(vec4(c.w.mul(exp(age.mul(x.w).negate())), t, x.z.mul(nearFade(vp.z, 2.5, 8)).mul(smoothstep(0, .05, t)), seed));
        light.assign(cameraViewMatrix.mul(vec4(G.sunDir, 0)).xyz);
      });
      return out;
    })();
    const fragment = Fn(() => {
      const s = texture(ctx.puffs, uv).toVar(), n2 = s.xy.mul(2).sub(1).mul(.75),
        n = vec3(n2.x.mul(turn.x).sub(n2.y.mul(turn.y)), n2.x.mul(turn.y).add(n2.y.mul(turn.x)), 0).toVar();
      n.z.assign(pow(max(float(1).sub(dot(n.xy, n.xy)), .02), .5));
      const thick = s.z, t = look.y, wear = t.mul(t).mul(.95).add(.02);
      const cover = smoothstep(wear, wear.add(mix(.4, .2, saturate(look.x.mul(3)))).add(t.mul(.2)), thick.mul(.62).add(s.w.mul(.38)).mul(smoothstep(0, .1, thick))).mul(smoothstep(1, .7, t)).toVar();
      const sun = saturate(dot(n, light).mul(.62).add(.38)), sky = mix(vec3(.2, .26, .36), vec3(.035, .045, .09), G.night).mul(n.y.mul(.4).add(.75));
      const smoke = tint.mul(sky.mul(1.5).add(vec3(G.sunColor).mul(sun.mul(sun)).mul(mix(.95, .25, G.night)))).mul(thick.mul(.3).add(.72));
      const heat = look.x.mul(thick.mul(.5).add(.42).add(s.w.sub(.5).mul(.9))), fire = fireRamp(heat);
      return vec4(smoke.mul(smoothstep(.5, .1, heat)).add(fire.mul(smoothstep(.03, .2, heat))), 1).mul(cover.mul(look.z));
    })();
    ctx.root.add(puffs.mesh(fxMaterial({ vertex, fragment }), 10));
  }
  function puff(p, vx, vy, vz, color, { size = 1, end = 2.5, life = 1.2, heat = 0, cool = 3, drag = 2, g = 1.2, stream = .45, alpha = .9 }) {
    const t = ctx.time, o = puffs.spawn(t + life), a = puffs.a;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = t; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life;
    a[o + 8] = color.r; a[o + 9] = color.g; a[o + 10] = color.b; a[o + 11] = heat; a[o + 12] = size; a[o + 13] = drag; a[o + 14] = g; a[o + 15] = stream;
    a[o + 16] = end; a[o + 17] = (rand() - .5) * 1.6; a[o + 18] = alpha; a[o + 19] = cool;
  }

  // ---- debris ----------------------------------------------------------------------------------------------------------
  // i0 pos, birth | i1 vel, life | i2 colour, heat | i3 size, drag, gravity, stream | i4 spin axis * speed, start angle
  const debris = [gearGeometry(), plateGeometry(), boltGeometry()].map(g => new BirthPool(g, 160));
  {
    const turned = (v, k, a) => { const c = cos(a), s = sin(a); return v.mul(c).add(cross(k, v).mul(s)).add(k.mul(dot(k, v)).mul(c.oneMinus())); };
    const mat = new THREE.MeshStandardNodeMaterial({ metalness: .75, roughness: .34 }), tint = vary('vec4', 'dbTint'), nrm = vary('vec3', 'dbNormal');
    mat.positionNode = Fn(() => {
      const [p, v, c, m, x] = [0, 1, 2, 3, 4].map(inst), at = clock => {
        const age = clock.sub(p.w), size = m.x.mul(smoothstep(1, .8, age.div(v.w))).mul(select(age.lessThan(0).or(age.greaterThan(v.w)), 0, 1));
        return flight(p.xyz, v.xyz, age, m.y, m.z, m.w).add(turned(positionGeometry, normalize(x.xyz), age.mul(length(x.xyz)).add(x.w)).mul(size));
      };
      positionPrevious.assign(at(now.sub(ctx.step)));
      const age = now.sub(p.w); tint.assign(vec4(c.rgb, c.w.mul(exp(age.mul(-2.2)))));
      nrm.assign(transformNormalToView(turned(normalGeometry, normalize(x.xyz), age.mul(length(x.xyz)).add(x.w))));
      return at(now);
    })();
    mat.normalNode = normalize(nrm); mat.colorNode = vec4(tint.rgb, 1); mat.fog = false;
    const fres = pow(saturate(float(1).sub(abs(normalize(nrm).z))), 3);
    mat.emissiveNode = fireRamp(tint.w).mul(smoothstep(.02, .3, tint.w)).mul(.8).add(G.rimColor.mul(fres).mul(.4));
    for (const d of debris) ctx.root.add(d.mesh(mat, 0));
  }
  function chunk(kind, p, vx, vy, vz, color, size, { life = 1.6, heat = 0, g = -14, drag = .7, stream = .3 } = {}) {
    const pool = debris[kind], t = ctx.time, o = pool.spawn(t + life), a = pool.a, spin = 5 + rand() * 9;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = t; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life;
    a[o + 8] = color.r; a[o + 9] = color.g; a[o + 10] = color.b; a[o + 11] = heat; a[o + 12] = size; a[o + 13] = drag; a[o + 14] = g; a[o + 15] = stream;
    const d = direction(); a[o + 16] = d.x * spin; a[o + 17] = d.y * spin; a[o + 18] = d.z * spin; a[o + 19] = rand() * TAU;
  }

  // ---- the public burst ------------------------------------------------------------------------------------------------------
  const none = {}, METAL = ['#c9ccd6', '#ffc24a', '#9aa3b5'].map(plainColor), SMOKE = plainColor('#aaa6b0');
  function burst(kind, pos, o = none) {
    const count = Math.max(1, Math.round((o.count ?? 12) * ctx.density)), spread = o.spread ?? (o.dir ? .35 : 1);
    if (kind === 'smoke') {
      const s = o.size ?? 1.2, v = o.speed ?? 3, c = o.color == null ? SMOKE : plainColor(o.color);
      for (let i = 0; i < count; i++) {
        const d = direction(o.dir, spread), k = v * (.4 + rand() * .8);
        puff(pos, d.x * k, d.y * k, d.z * k, c, { size: s * .5, end: s * (1.2 + rand() * .8), life: .8 + rand() * .7, alpha: .8 });
      }
      return;
    }
    if (kind === 'gear') {
      const s = o.size ?? .45, v = o.speed ?? 10;
      for (let i = 0; i < count; i++) {
        const d = direction(o.dir, spread), k = v * (.5 + rand() * .7);
        chunk(i % 3 === 2 ? 2 : 0, pos, d.x * k, d.y * k + v * .25, d.z * k, o.color == null ? pick(METAL) : plainColor(o.color), s * (.6 + rand() * .7));
      }
      return;
    }
    const K = KINDS[kind]; if (!K) throw new Error('fx.burst: unknown kind ' + kind);
    const speed = o.speed ?? K.speed, size = o.size ?? K.size, list = o.color == null ? K.colors : Array.isArray(o.color) ? o.color : null,
      one = list ? null : toColor(o.color);
    for (let i = 0; i < count; i++) {
      const d = direction(o.dir, spread), k = speed * (.35 + rand() * .85), c = one ? _c.copy(one).lerp(toColor('#ffffff'), rand() * .25) : toColor(pick(list));
      sprite(K, pos, d.x * k, d.y * k, d.z * k, c, size * (.6 + rand() * .7), (K.life[0] + rand() * (K.life[1] - K.life[0])) * (o.life ?? 1));
    }
  }
  return {
    burst, sprite, puff, chunk, KINDS, direction,
    flush(warm) { sprites.flush(ctx.time, warm); puffs.flush(ctx.time, warm); for (const d of debris) d.flush(ctx.time, warm); },
    get live() { return sprites.used + puffs.used; }, pools: [sprites, puffs, ...debris],
  };
}

// ---- debris shapes, about 1 m wide -----------------------------------------------------------------------------------------------
function asInstanced(g) {
  const n = g.index ? g.toNonIndexed() : g, o = new THREE.InstancedBufferGeometry(); o.setAttribute('position', n.attributes.position); n.computeVertexNormals();
  o.setAttribute('normal', n.attributes.normal); return o;
}
function gearGeometry() {
  const s = new THREE.Shape(), N = 8;
  for (let i = 0; i < N * 4; i++) {
    const a = (i + .5) / (N * 4) * TAU, r = (i % 4 === 1 || i % 4 === 2) ? .5 : .37; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath(); const h = new THREE.Path();
  for (let i = 0; i <= 8; i++) { const a = -i / 8 * TAU; h[i ? 'lineTo' : 'moveTo'](Math.cos(a) * .17, Math.sin(a) * .17); } s.holes.push(h);
  return asInstanced(new THREE.ExtrudeGeometry(s, { depth: .16, bevelEnabled: true, bevelThickness: .03, bevelSize: .025, bevelSegments: 1 }).translate(0, 0, -.08));
}
function plateGeometry() {
  const g = new THREE.BoxGeometry(1, .07, .7, 4, 1, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setXYZ(i, x + (Math.abs(z) > .3 ? Math.sin(x * 9) * .07 : 0), p.getY(i) + x * x * .45 - z * z * .3, z + (Math.abs(x) > .45 ? Math.cos(z * 8) * .09 : 0));
  }
  return asInstanced(g);
}
function boltGeometry() {
  const a = new THREE.CylinderGeometry(.24, .24, .2, 6).translate(0, .36, 0), b = new THREE.CylinderGeometry(.12, .12, .7, 8).translate(0, -.08, 0);
  return asInstanced(THREE.mergeGeometries([a, b]));
}
