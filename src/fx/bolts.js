// All shots in one place. The game may read and change pos, vel and size of a handle at any time (homing);
// the shots move by themselves in update(). Each shot is a camera-facing head plus a stretched tail.
import * as THREE from '../../vendor/three.js';
import { TAU } from '../lib/util.js';
import { G, HIDDEN, fireRamp, fxMaterial, fxMesh, bands, inst, instanceBuffer, lineVolume, nearFade, plainColor, quad, quadGeometry, rand, rot2, sprite, toColor, toView, vary } from './common.js';
import { SHAPE } from './textures.js';
const { Fn, If, clamp, float, int, vec2, vec3, vec4, texture, texture3D, mix, smoothstep, saturate, fract, abs, cos, exp, max, min, pow, sqrt, length, normalize, select, cross, positionGeometry, normalGeometry, attribute, transformNormalToView, positionPrevious } = THREE.TSL;

const STYLE = { magic: 0, tech: 1, missile: 2, orb: 3, laser: 4 };
const SIZE = { magic: .62, tech: .5, missile: .55, orb: 1, laser: .4 };      // half width in metres of the solid part
const MAX = 192;

export function createBolts(ctx, particles) {
  const { now } = ctx, list = [], spare = [], dead = [];
  // i0 pos, style | i1 velocity, size | i2 age, seed, -, -
  const headGeo = quadGeometry(THREE.InstancedBufferGeometry), buf = instanceBuffer(headGeo, MAX, 3), tailGeo = quadGeometry(THREE.InstancedBufferGeometry);
  for (const n of ['i0', 'i1', 'i2']) tailGeo.setAttribute(n, headGeo.attributes[n]);

  // ---- heads --------------------------------------------------------------------------------------------------------
  const q = vary('vec2', 'blUV'), k = vary('vec4', 'blK'), GLOW = 2.4, node = c => vec3(c.r, c.g, c.b), PINK = node(toColor('#ff4fc0')),
    PINK_DARK = node(toColor('#b8107c'));
  const head = Fn(() => {
    const s = k.x, age = k.y, r = length(q).toVar(), out = vec4(0).toVar();
    If(s.lessThan(.5), () => {                                                                 // magic: glossy pink star with a rainbow halo
      const p = rot2(q, age.mul(6).add(k.z.mul(6))).div(1.25), inside = max(abs(p.x), abs(p.y)).lessThan(.98),
        m = texture(ctx.atlas, clamp(p, -.98, .98).mul(.485).add(.5).add(vec2(SHAPE.star % 4, SHAPE.star >> 2)).mul(.25)).toVar(),
        body = m.r.mul(select(inside, 1, 0));
      const halo = exp(max(r.sub(.55), 0).mul(-2.4)).mul(smoothstep(GLOW, 1.2, r)),
        c = mix(PINK_DARK, PINK, m.g).mul(1.35).add(vec3(1.7, 1.2, 1.5).mul(smoothstep(.75, 1, m.g).mul(.55).add(m.a)));
      const tint = mix(PINK, bands(fract(r.mul(.3).sub(now.mul(1.2)).add(k.z))), smoothstep(.9, 1.6, r).mul(.8));
      out.assign(mix(vec4(tint.mul(halo), halo.mul(.6)), vec4(c, 1), body));
    }).ElseIf(s.lessThan(1.5), () => {                                                         // tech: cyan plasma with a spinning hexagon
      const p = rot2(q, age.mul(-9)), a = p.y.atan(p.x), m = abs(fract(a.div(TAU / 6)).sub(.5)).mul(TAU / 6), hex = r.mul(cos(m)).sub(.98),
        ring = exp(hex.mul(11).pow(2).negate()).mul(.9), core = exp(r.mul(r).mul(-5)), hot = exp(r.mul(r).mul(-15));
      const halo = exp(r.mul(-1.7)).mul(smoothstep(GLOW, 1, r));
      out.assign(vec4(vec3(.03, .75, 2.4).mul(core.mul(1.6).add(halo.mul(.75))).add(vec3(.3, 2, 3).mul(ring)).add(vec3(2.6, 3.4, 3.6).mul(hot)), saturate(core.mul(1.4).add(ring.mul(.8)).add(halo.mul(.5)))));
    }).ElseIf(s.lessThan(2.5), () => {                                                         // missile: exhaust glow (the body is a real model)
      const g = exp(r.mul(r).mul(-3.2)), hot = exp(r.mul(r).mul(-11)); out.assign(vec4(vec3(2.6, .65, .06).mul(g).add(vec3(3.5, 2.6, 1.3).mul(hot)), g.mul(.6)));
    }).ElseIf(s.lessThan(3.5), () => {                                                         // orb: boiling red-orange ball, dark outline, slow warning ring
      const z = sqrt(max(float(1).sub(r.mul(r)), 0)),
        n = texture3D(ctx.noise, vec3(q.mul(.3), z.mul(.3).add(k.z)).add(vec3(0, now.mul(.35), now.mul(.22))), int(0)).toVar(),
        n2 = texture3D(ctx.noise, vec3(q.mul(.62), z.mul(.6)).add(n.rbr.mul(.25)).sub(vec3(0, now.mul(.6), 0)), int(0)).toVar();
      const body = smoothstep(1.02, .94, r), v = n2.g.mul(.6).add(n.g.mul(.4)).toVar(),
        c = fireRamp(z.mul(.5).add(smoothstep(.62, .2, v).mul(.62)).sub(.02)).add(vec3(.35, .004, .004)).mul(smoothstep(0, .3, z).mul(.75).add(.25));
      const beat = fract(now.mul(1.3).add(k.z)), ring = exp(r.sub(beat.mul(.9).add(1.05)).mul(13).pow(2).negate()).mul(beat.oneMinus()),
        halo = exp(r.sub(.95).max(0).mul(-3)).mul(smoothstep(GLOW, 1.2, r));
      const outer = vec4(vec3(.85, .03, .006).mul(halo.mul(.95)).add(vec3(1.6, .3, .02).mul(ring)), saturate(halo.mul(.72).add(ring.mul(.8))));
      out.assign(mix(outer, vec4(c, 1), body));
    }).Else(() => { const g = exp(r.mul(r).mul(-4)), hot = exp(r.mul(r).mul(-14));
    out.assign(vec4(vec3(2.8, .1, .06).mul(g).add(vec3(3, 2.5, 2.2).mul(hot)), g.mul(.8))); });
    return out.mul(k.w);
  });
  const headMat = fxMaterial({
    vertex: Fn(() => {
      const p = inst(0), v = inst(1), a = inst(2), out = HIDDEN.toVar(), born = smoothstep(0, .07, a.x), s = p.w, dir = normalize(v.xyz.add(vec3(0, 0, 1e-4)));
      const at = p.xyz.sub(dir.mul(select(abs(s.sub(2)).lessThan(.5), v.w.mul(1.35), 0))); q.assign(quad.mul(GLOW));
      k.assign(vec4(s, a.x, a.y, nearFade(toView(p.xyz).z, .5, 2))); out.assign(sprite(at, quad, v.w.mul(GLOW).mul(born))); return out;
    })(), fragment: head(),
  });

  // ---- tails ---------------------------------------------------------------------------------------------------------------
  const line = lineVolume('bt'), wide = vary('float', 'btW');
  const tail = Fn(([d, t]) => {                                                                // t: 0 = end of the tail, 1 = at the head
    const s = k.x, x = d.div(wide).toVar(), out = vec4(0).toVar(), n = texture3D(ctx.noise, vec3(x.mul(.22), t.mul(.45).add(now.mul(1.7)), k.z), int(0)).toVar();
    If(s.lessThan(.5), () => {
      const w = pow(t, .75).mul(.85), m = smoothstep(w, w.mul(.25), x.add(n.r.sub(.5).mul(.3).mul(t.oneMinus()))).mul(t).mul(smoothstep(0, .25, t)),
        c = mix(bands(t.oneMinus().mul(1.2)), vec3(.9, .06, .4), t);
      out.assign(vec4(c.mul(m.mul(1.2)).add(vec3(1.3).mul(pow(m, 4))), m.mul(.8)));
    })
      .ElseIf(s.lessThan(1.5), () => {
        const w = pow(t, .6).mul(.55), m = smoothstep(w, 0, x).mul(smoothstep(0, .5, t)), hot = smoothstep(w.mul(.4), 0, x).mul(t);
        out.assign(vec4(vec3(.004, .34, 1.7).mul(m.mul(1.8)).add(vec3(1.2, 2.6, 3).mul(hot)), saturate(m.mul(1.3))));
      })
      .ElseIf(s.lessThan(3.5), () => {
        const w = sqrt(t).mul(.75).mul(n.g.mul(.6).add(.7)), m = smoothstep(w, w.mul(.2), x).mul(smoothstep(0, .4, t));
        out.assign(vec4(fireRamp(m.mul(t).mul(.6).add(.32)).mul(m), m.mul(.85)));
      })
      .Else(() => {
        const caps = smoothstep(0, .12, t).mul(smoothstep(1, .9, t)), m = exp(x.mul(2.1).pow(2).negate()).mul(caps), hot = exp(x.mul(5).pow(2).negate()).mul(caps);
        out.assign(vec4(vec3(1.3, .012, .01).mul(m).add(vec3(2.6, 1.8, 1.4).mul(hot)), m.mul(.92)));
      });
    return out.mul(k.w);
  });
  const tailShape = Fn(() => { const hit = line.read().toVar(); return max(tail(hit.x, hit.y), tail(line.dist(float(.72)), float(.72))); });
  const tailMat = fxMaterial({
    vertex: Fn(() => {
      const p = inst(0), v = inst(1), a = inst(2), s = p.w, dir = normalize(v.xyz.add(vec3(0, 0, 1e-4))), grow = min(a.x.mul(9), 1);
      const len = select(s.lessThan(.5), 11, select(s.lessThan(1.5), 14, select(s.lessThan(2.5), 3.4, select(s.lessThan(3.5), 3.2, 16)))).mul(v.w).mul(grow),
        front = select(s.greaterThan(3.5), len.mul(.5), select(abs(s.sub(2)).lessThan(.5), v.w.mul(-1.2), 0));
      const B = p.xyz.add(dir.mul(front)), A = B.sub(dir.mul(len)), w = v.w.mul(select(s.lessThan(1.5), 1.05, 1)); wide.assign(w);
      k.assign(vec4(s, a.x, a.y, nearFade(mix(toView(A).z, toView(B).z, quad.y.mul(.5).add(.5)), .5, 3).mul(smoothstep(.02, .16, a.x)))); return line.place(A, B, w);
    })(), fragment: tailShape(),
  });
  const heads = fxMesh(headGeo, headMat, 17), tails = fxMesh(tailGeo, tailMat, 16);

  // ---- missile bodies ----------------------------------------------------------------------------------------------------------------
  const rocketGeo = missileGeometry(), rocketBuf = instanceBuffer(rocketGeo, 48, 3),
    rocketMat = new THREE.MeshStandardNodeMaterial({ metalness: .35, roughness: .32 }), rn = vary('vec3', 'msN');
  rocketMat.positionNode = Fn(() => {
    const p = inst(0), v = inst(1), a = inst(2), F = normalize(v.xyz.add(vec3(0, 0, 1e-4))), X = normalize(cross(vec3(.01, 1, .02), F)), Y = cross(F, X),
      turn = a.x.mul(5).add(a.y.mul(6)), place = g => {
      const r = rot2(g.xy, turn); return X.mul(r.x).add(Y.mul(r.y)).add(F.mul(g.z));
    };
    const o = place(positionGeometry).mul(v.w); rn.assign(transformNormalToView(place(normalGeometry)));
    positionPrevious.assign(p.xyz.sub(v.xyz.mul(ctx.step)).add(o)); return p.xyz.add(o);
  })();
  rocketMat.normalNode = normalize(rn); rocketMat.colorNode = vec4(attribute('color', 'vec3'), 1); rocketMat.fog = false;
  rocketMat.emissiveNode = attribute('color', 'vec3').mul(.18).add(G.rimColor.mul(pow(saturate(float(1).sub(abs(normalize(rn).z))), 3)).mul(.35));
  const rockets = fxMesh(rocketGeo, rocketMat);
  ctx.root.add(tails, heads, rockets);

  // ---- control --------------------------------------------------------------------------------------------------------------------------------
  const back = new THREE.Vector3(), SMOKE = plainColor('#b9b4be'), DUST = ['#ff7fd8', '#ffd45a', '#7fd8ff', '#fff3d0'].map(toColor), GLOW_RED = toColor('#ff6a2a'),
    { KINDS } = particles;
  function spawn(style, pos, vel, size) {
    if (!(style in STYLE)) throw new Error('fx.bolts: unknown style ' + style); if (list.length >= MAX) kill(list[0]);
    const h = spare.pop() ?? { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
    h.pos.copy(pos); h.vel.copy(vel); h.style = style; h.size = size ?? SIZE[style]; h.alive = true; h.age = 0; h.seed = rand(); h.feed = rand(); h.gone = false;
    list.push(h); return h;
  }
  const dust = (K, p, speed, color, size, life) => {
    const d = particles.direction(); particles.sprite(K, p, d.x * speed, d.y * speed, d.z * speed, color, size * (.6 + rand() * .6), life * (.6 + rand() * .6));
  };
  function kill(h) { if (h) h.alive = false; }
  return {
    spawn, kill, list, moves: true,                             // moves = false: the game sets pos itself
    update(dt) {
      let n = 0, r = 0; const a = buf.array, b = rocketBuf.array;
      for (let i = list.length - 1; i >= 0; i--) {
        const h = list[i]; h.age += dt; if (this.moves) h.pos.addScaledVector(h.vel, dt);
        if (h.pos.z < -220 || h.pos.z > 30 || h.age > 12 || Math.abs(h.pos.x) > 160) h.alive = false;
        // A dead handle rests for a while before it is reused, so late reads by the game stay harmless.
        if (!h.alive) { list.splice(i, 1); h.died = ctx.time; dead.push(h); continue; }
        const o = n++ * 12; a[o] = h.pos.x; a[o + 1] = h.pos.y; a[o + 2] = h.pos.z; a[o + 3] = STYLE[h.style]; a[o + 4] = h.vel.x; a[o + 5] = h.vel.y;
        a[o + 6] = h.vel.z; a[o + 7] = h.size; a[o + 8] = h.age; a[o + 9] = h.seed;
        if (h.style === 'missile') {
          if (r < 48) { for (let j = 0; j < 12; j++) b[r * 12 + j] = a[o + j]; r++; }
          h.feed += dt * 42;
          while (h.feed > 1) {
            h.feed--; back.copy(h.vel).normalize().multiplyScalar(-h.size * 1.6).add(h.pos);
            particles.puff(back, 0, 0, 0, SMOKE, { size: h.size * .7, end: h.size * 2.2, life: .65, heat: .72, cool: 9, stream: .5, alpha: .7, drag: 1.4 });
          }
        } else if (h.style === 'magic') {
          h.feed += dt * 34; while (h.feed > 1) { h.feed--; dust(KINDS.sparkle, h.pos, 2.2, DUST[Math.floor(rand() * 4)], .8 * h.size, .55); }
        } else if (h.style === 'orb') { h.feed += dt * 12; while (h.feed > 1) { h.feed--; dust(KINDS.ember, h.pos, 2.5, GLOW_RED, .24 * h.size, .7); } }
      }
      while (dead.length && ctx.time - dead[0].died > 1) spare.push(dead.shift());
      headGeo.instanceCount = tailGeo.instanceCount = n || (ctx.warm ? 1 : 0); heads.visible = tails.visible = n > 0 || ctx.warm;
      if (n) { buf.addUpdateRange(0, n * 12); buf.needsUpdate = true; }
      rocketGeo.instanceCount = r || (ctx.warm ? 1 : 0); rockets.visible = r > 0 || ctx.warm;
      if (r) { rocketBuf.addUpdateRange(0, r * 12); rocketBuf.needsUpdate = true; }
    },
    clear() { for (const h of list) h.alive = false; },
  };
}

// A chubby toy rocket, 2.6 long, pointing to +z: white body, red nose and fins, blue band.
function missileGeometry() {
  const paint = (g, c) => {
    g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n * 3), k = plainColor(c);
    for (let i = 0; i < n; i++) k.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  };
  const lathe = pts => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 14).rotateX(Math.PI / 2);
  const parts = [paint(lathe([[.2, -1.25], [.3, -1.2], [.42, -.8], [.46, -.2], [.45, .35]]), '#d9d9e4'), paint(lathe([[.46, .3], [.4, .75], [.24, 1.12], [.08, 1.3], [0, 1.33]]), '#e8262b'), paint(lathe([[.47, -.32], [.49, -.28], [.49, -.02], [.47, .02]]), '#2a6bff'), paint(lathe([[0, -1.2], [.22, -1.22], [.27, -1.4], [.2, -1.2]]), '#3a3f4c')];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.BoxGeometry(.6, .07, .62, 1, 1, 1), p = f.attributes.position;
    for (let j = 0; j < p.count; j++) if (p.getX(j) > 0) p.setZ(j, p.getZ(j) * .55 - .28);
    parts.push(paint(f.translate(.6, 0, -.85).rotateZ(i * Math.PI / 2 + .78), '#e8262b'));
  }
  const g = THREE.mergeGeometries(parts), o = new THREE.InstancedBufferGeometry();
  for (const n of ['position', 'normal', 'color']) o.setAttribute(n, g.attributes[n]); return o;
}
