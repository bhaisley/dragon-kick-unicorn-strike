// The rainbow Blaster Corn beam: seven real glowing cords twist around a white-hot core like a unicorn horn,
// wrapped in a rainbow aura, travelling energy rings and orbiting stars. Also the enemy laser with its warning line.
import * as THREE from '../../vendor/three.js';
import { TAU, clamp, damp } from '../lib/util.js';
import { G, RAINBOW, bands, cameraLocal, fxMaterial, fxMesh, hue, lineVolume, nearFade, pixelRay, plainColor, project, quad, quadGeometry, rot2, sprite, strip, toColor, toView, toViewDir, vary } from './common.js';
import { SHAPE } from './textures.js';
const { Fn, If, Loop, float, vec2, vec3, vec4, attribute, instanceIndex, texture, texture3D, int, uniform, mix, smoothstep, saturate, clamp: clampN, fract, floor, abs, sin, cos, exp, max, min, pow, sqrt, length, normalize, select, cross, dot } = THREE.TSL;

const FORWARD = new THREE.Vector3(0, 0, 1);

// Tube grid: x = position along (0..1), y = angle around. Instanced once per cord.
function cordGeometry(cords, along = 150, around = 8) {
  const g = new THREE.InstancedBufferGeometry(), P = [], I = [];
  for (let i = 0; i <= along; i++) for (let j = 0; j <= around; j++) {
    P.push(i / along, j / around, 0); if (i < along && j < around) { const a = i * (around + 1) + j, b = a + around + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
  g.setAttribute('cordA', new THREE.InstancedBufferAttribute(new Float32Array(cords.flatMap(c => [c.phase, c.orbit, c.thick, c.twist])), 4));
  g.setAttribute('cordB', new THREE.InstancedBufferAttribute(new Float32Array(cords.flatMap(c => [...toColor(c.color).toArray(), c.white ?? 0])), 4));
  g.instanceCount = cords.length; return g;
}
let cordGeo, starGeo, ringGeo;

export function createRainbowBeam(ctx, particles) {
  const { now } = ctx, group = new THREE.Group(); group.visible = false; ctx.root.add(group);
  cordGeo ??= cordGeometry([
    ...RAINBOW.map((color, i) => ({ phase: i / 7 * TAU, orbit: 1, thick: .37, twist: .26, color })),
    { phase: 0, orbit: 1.42, thick: .04, twist: -.4, color: '#ffc021', white: .12 },
      { phase: Math.PI, orbit: 1.42, thick: .04, twist: -.4, color: '#ff4fc3', white: .12 },
  ]);
  starGeo ??= Object.assign(quadGeometry(THREE.InstancedBufferGeometry), { instanceCount: 220 });
  ringGeo ??= Object.assign(quadGeometry(THREE.InstancedBufferGeometry), { instanceCount: 5 });
  const reach = uniform(0), power = uniform(0), spin = uniform(0), fade = uniform(1);
  // Radius of the cord bundle at s metres: a tight throat that opens up, with energy pulses racing along it.
  const radius = s => power.mul(exp(s.mul(-.24)).oneMinus().mul(3).add(.32).add(s.mul(.012))).mul(sin(s.mul(.42).sub(now.mul(24))).mul(.08).add(1)).mul(float(1).add(exp(s.sub(reach).mul(.5)).mul(.35)));

  // ---- cords ---------------------------------------------------------------------------------------------------------
  {
    const N = vary('vec3', 'bmN'), V = vary('vec3', 'bmV'), K = vary('vec4', 'bmK'), C = vary('vec4', 'bmC');
    const vertex = Fn(() => {
      const u = attribute('position', 'vec3'), a = attribute('cordA', 'vec4'), b = attribute('cordB', 'vec4'), s = pow(u.x, 1.6).mul(reach).toVar(),
        R = radius(s).toVar();
      const angle = a.x.add(s.mul(a.w)).sub(spin.mul(sin(a.w).sign())), wob = sin(s.mul(.9).add(a.x.mul(3)).sub(now.mul(17))).mul(.07).add(1),
        orbit = R.mul(a.y).mul(wob);
      const out = vec3(cos(angle), sin(angle), 0), side = vec3(sin(angle).negate(), cos(angle), 0), T = normalize(vec3(0, 0, 1).add(side.mul(orbit.mul(a.w)))),
        B = normalize(cross(T, out));
      const v = u.y.mul(TAU), n = out.mul(cos(v)).add(B.mul(sin(v))),
        thick = R.mul(a.z).mul(smoothstep(0, .02, u.x)).mul(sin(s.mul(1.3).sub(now.mul(31)).add(a.x)).mul(.12).add(1));
      const p = out.mul(orbit).add(vec3(0, 0, s)).add(n.mul(thick)), vp = toView(p).toVar();
      N.assign(toViewDir(n)); V.assign(vp.negate()); K.assign(vec4(s, u.y, a.x, nearFade(vp.z, .5, 3))); C.assign(b); return project(vp);
    })();
    const fragment = Fn(() => {
      const n = normalize(N), v = normalize(V), nv = abs(dot(n, v)).toVar(), s = K.x;
      const flow = texture3D(ctx.noise, vec3(s.mul(.075).sub(now.mul(2.2)), K.y.mul(2), K.z.mul(.7)), int(0)).toVar(), pulse = smoothstep(.42, .8, flow.g).toVar(),
        vein = smoothstep(.09, .0, abs(flow.r.sub(.5))).mul(smoothstep(.25, .7, nv)).toVar();
      const base = C.rgb, body = mix(base.mul(.42), base.mul(.95), smoothstep(.05, .6, nv)).add(base.mul(pulse).mul(1.2));
      const hot = pow(nv, 9).mul(pulse.mul(.7).add(.05)).add(vein.mul(.75)).add(C.w), start = exp(s.mul(-1.1));
      return vec4(body.add(vec3(1, .96, .92).mul(hot.mul(1.2).add(start.mul(1.6)))).mul(G.night.mul(.12).add(1)), 1).mul(fade.mul(K.w));
    })();
    // Cords hide each other correctly, so they write depth although they are drawn with the effects.
    group.add(fxMesh(cordGeo, fxMaterial({ vertex, fragment, side: THREE.FrontSide, depthWrite: true }), 21));
  }

  // ---- white core and rainbow aura ----------------------------------------------------------------------------------------
  // For each pixel, find where the view ray passes the cord bundle most closely (measured in bundle radii). That distance
  // picks the rainbow band, so the seven colours outline the beam cleanly from the side and from behind.
  {
    const P = vary('vec3', 'auP'), cam = vary('vec3', 'auC'), REACH = 2.7, wide = 4.3 * REACH;
    const vertex = Fn(() => {
      cam.assign(cameraLocal); const w = power.mul(wide).add(.01), v = strip(vec3(0), vec3(0, 0, max(reach, .1)), quad, w).toVar(); P.assign(v.xyw); return v;
    })();
    const fragment = Fn(() => {
      const rd = pixelRay(P).toVar(), ro = cam, W = power.mul(wide);
      // the part of the ray inside a cylinder around the beam
      const a = max(dot(rd.xy, rd.xy), 1e-6), b = dot(ro.xy, rd.xy), h = b.mul(b).sub(a.mul(dot(ro.xy, ro.xy).sub(W.mul(W)))).toVar(); h.lessThan(0).discard();
      h.assign(sqrt(max(h, 0)));
      const rz = select(abs(rd.z).lessThan(1e-4), 1e-4, rd.z), z0 = ro.z.negate().div(rz), z1 = reach.sub(ro.z).div(rz),
        t0 = max(max(b.add(h).negate().div(a), min(z0, z1)), 0).toVar(), t1 = min(h.sub(b).div(a), max(z0, z1)).toVar();
      t1.lessThan(t0).discard();
      const best = float(9).toVar(), at = t0.toVar(), N = 12, gap = t1.sub(t0).div(N).toVar(), test = t => {
        const p = ro.add(rd.mul(t)).toVar(), d = length(p.xy).div(max(radius(p.z), .02)).toVar(); If(d.lessThan(best), () => { best.assign(d); at.assign(t); });
      };
      Loop(N + 1, ({ i }) => { test(t0.add(gap.mul(float(i))).toVar()); });
      Loop(5, () => { gap.mulAssign(.5); test(clampN(at.sub(gap), t0, t1).toVar()); test(clampN(at.add(gap), t0, t1).toVar()); });
      const p = ro.add(rd.mul(at)).toVar(), s = p.z, angle = p.y.atan(p.x), d = best;
      const n = texture3D(ctx.noise, vec3(cos(angle).mul(.4), sin(angle).mul(.4), s.mul(.035).sub(now.mul(1.1))), int(0)).toVar();
      const ring = d.sub(1.1).div(REACH - 1.2).add(n.r.sub(.5).mul(.09)).toVar(),
        aura = smoothstep(1.05, .35, ring).mul(smoothstep(-.6, -.1, ring)).mul(n.g.mul(1.1).add(.3)).toVar();
      const rays = pow(abs(sin(angle.mul(3.5).sub(s.mul(.09)).add(spin.mul(.5)))), 2).mul(.6).add(.5), core = exp(d.mul(d).mul(-3)),
        glow = exp(max(d.sub(.7), 0).mul(-2.6)).mul(.55), k = saturate(aura.mul(rays)).toVar();
      const light = bands(ring.oneMinus()).mul(k.mul(1.35)).add(vec3(1, .95, .98).mul(core.mul(3.4))).add(vec3(1, .7, .92).mul(glow.mul(.8)));
      return vec4(light, saturate(k.mul(.62).add(core).add(glow.mul(.4)))).mul(fade.mul(nearFade(at.negate(), 2, 9)).mul(smoothstep(0, .25, power)));
    })();
    group.add(fxMesh(quadGeometry(), fxMaterial({ vertex, fragment }), 20));
  }

  // ---- energy rings racing along the beam -------------------------------------------------------------------------------------------
  {
    const q = vary('vec2', 'erUV'), k = vary('vec4', 'erK');
    const vertex = Fn(() => {
      const i = float(instanceIndex), t = fract(i.div(5).add(now.mul(.95))), s = pow(t, 1.5).mul(reach), R = radius(s).mul(t.mul(1.5).add(1.25)),
        vp = toView(vec3(quad.mul(R.mul(1.15)), s)).toVar();
      q.assign(quad.mul(1.15)); k.assign(vec4(smoothstep(0, .12, t).mul(smoothstep(1, .72, t)), i.div(5), 0, nearFade(vp.z, 1, 5))); return project(vp);
    })();
    const fragment = Fn(() => {
      const r = length(q), a = q.y.atan(q.x), d = r.sub(.9), line = exp(d.mul(26).pow(2).negate()),
        veil = smoothstep(-.42, 0, d).mul(smoothstep(.03, 0, d)).mul(.28), c = hue(a.div(TAU).add(k.y).add(now.mul(.8)));
      return vec4(c.mul(line.mul(.85).add(veil)), saturate(line.mul(.6).add(veil))).mul(k.x.mul(k.w).mul(fade).mul(smoothstep(0, .4, power)));
    })();
    group.add(fxMesh(ringGeo, fxMaterial({ vertex, fragment }), 22));
  }

  // ---- stars and sparkles swirling around ----------------------------------------------------------------------------------------------
  {
    const q = vary('vec2', 'ssUV'), c = vary('vec4', 'ssC');
    const vertex = Fn(() => {
      const i = float(instanceIndex), h = [1.7, 5.3, 9.1, 13.9].map(k => fract(sin(i.mul(k * 12.9898).add(k)).mul(43758.5453))),
        t = fract(h[0].add(now.mul(h[1].mul(.6).add(.75))));
      const s = t.mul(reach), a = h[2].mul(TAU).add(s.mul(.3)).add(now.mul(h[3].sub(.3).mul(7))), R = radius(s).mul(h[1].mul(1.5).add(1.25)),
        p = vec3(cos(a).mul(R), sin(a).mul(R), s);
      const kind = floor(h[3].mul(3.999)),
        shape = select(kind.lessThan(1), float(SHAPE.star), select(kind.lessThan(2), float(SHAPE.heart), select(kind.lessThan(3), float(SHAPE.twinkle), float(SHAPE.sparkle)))),
        solid = kind.lessThan(2);
      const vp = toView(p).toVar(),
        size = h[2].mul(.2).add(select(solid, .17, .34)).mul(smoothstep(0, .06, t)).mul(smoothstep(1, .8, t)).mul(power.mul(.7).add(.3)).mul(sin(now.mul(24).add(i)).mul(.2).add(1));
      vp.xy.addAssign(rot2(quad, now.mul(h[0].sub(.5).mul(9))).mul(size)); q.assign(quad.mul(.485).add(.5).add(vec2(shape.mod(4), floor(shape.div(4)))).mul(.25));
      c.assign(vec4(mix(hue(h[0].add(h[2])), vec3(1, .95, .8), select(solid, .25, .75)).mul(select(solid, 1.7, 4)), select(solid, 1, .35).mul(nearFade(vp.z, 2, 6))));
      return project(vp);
    })();
    const fragment = Fn(() => {
      const s = texture(ctx.atlas, q);
      return vec4(c.rgb.mul(s.g).mul(s.r).add(vec3(1.4).mul(s.a.mul(s.r))).add(c.rgb.mul(s.b).mul(.4)), saturate(s.r.add(s.b.mul(.3)))).mul(c.a.mul(fade).mul(smoothstep(0, .15, power)));
    })();
    group.add(fxMesh(starGeo, fxMaterial({ vertex, fragment }), 23));
  }

  // ---- magic circle at the muzzle, burst of light at the far end --------------------------------------------------------------------------
  {
    const q = vary('vec2', 'mcUV'), near = vary('float', 'mcN');
    const vertex = Fn(() => {
      q.assign(quad.mul(1.2)); const vp = toView(vec3(quad.mul(power.mul(2.5)), .15)).toVar(); near.assign(nearFade(vp.z, 1, 4)); return project(vp);
    })();
    const fragment = Fn(() => {
      const r = length(q).toVar(), line = (d, w) => exp(d.div(w).pow(2).negate()), turn = spin.mul(.35), c = hue(q.y.atan(q.x).div(TAU).add(now.mul(.5)));
      // polygon edge distance
      const star = (p, n) => { const a = p.y.atan(p.x), k = TAU / n, m = abs(fract(a.div(k)).sub(.5)).mul(k); return r.mul(cos(m)); };
      const s1 = line(star(rot2(q, turn), 3).sub(.43), .016), s2 = line(star(rot2(q, turn.add(Math.PI / 3)), 3).sub(.43), .016), rim = line(r.sub(.96), .022),
        rim2 = line(r.sub(.84), .012);
      const a2 = rot2(q, turn.negate().mul(1.4)), ticks = smoothstep(.55, .75, abs(sin(a2.y.atan(a2.x).mul(14)))).mul(line(r.sub(.9), .035)).mul(.8),
        inner = r.lessThan(.86);
      const k = saturate(rim.add(rim2).add(ticks).add(select(inner, max(s1, s2), 0))).toVar(), haze = smoothstep(1, .2, r).mul(.22);
      return vec4(mix(c, vec3(1), k.mul(.4)).mul(k.mul(3)).add(c.mul(haze)), saturate(k.mul(.9).add(haze.mul(.6)))).mul(fade.mul(near).mul(smoothstep(0, .3, power)));
    })();
    group.add(fxMesh(quadGeometry(), fxMaterial({ vertex, fragment }), 19));
  }
  {
    const q = vary('vec2', 'ebUV'), k = vary('vec2', 'ebK');
    const tip = attribute('tip', 'float'), geo = quadGeometry(THREE.InstancedBufferGeometry);
    geo.setAttribute('tip', new THREE.InstancedBufferAttribute(new Float32Array([0, 1]), 1)); geo.instanceCount = 2;
    const vertex = Fn(() => {
      q.assign(quad); const size = mix(power.mul(10), power.mul(13), tip).mul(sin(now.mul(41)).mul(.08).add(1)), v = vec3(0, 0, reach.mul(tip));
      k.assign(vec2(tip, nearFade(toView(v).z, 1, 4))); return sprite(v, rot2(quad, spin.mul(.2)), size);
    })();
    const fragment = Fn(() => {
      const r = length(q), a = q.y.atan(q.x), n = texture3D(ctx.noise, vec3(cos(a).mul(.4), sin(a).mul(.4), r.mul(.5).sub(now.mul(2.2))), int(0)),
        s = texture(ctx.atlas, q.mul(.485).add(.5).add(vec2(SHAPE.flare % 4, SHAPE.flare >> 2)).mul(.25));
      const burst = smoothstep(1, .15, r.add(n.g.oneMinus().mul(.55))).mul(k.x), c = bands(saturate(r.mul(1.15)).oneMinus().sub(n.r.sub(.5).mul(.3))),
        hot = exp(r.mul(r).mul(-26)).mul(k.x);
      // at the muzzle: a sunburst of fourteen coloured rays behind the hero
      const turn = a.div(TAU).add(spin.mul(.012)).fract().mul(14), wedge = abs(turn.fract().sub(.5)).mul(2), beamLen = n.r.mul(.5).add(.72),
        ray = smoothstep(1.05, .2, wedge.add(r.mul(.2))).mul(smoothstep(1, .7, r)).mul(smoothstep(beamLen, .08, r)).mul(smoothstep(.02, .14, r)).mul(k.x.oneMinus()).mul(.8),
        rc = bands(floor(turn).mod(7).add(.5).div(7));
      const spark = exp(r.mul(r).mul(-700)).mul(k.x.oneMinus());
      return vec4(c.mul(burst.mul(1.7)).add(rc.mul(ray.mul(1.35))).add(vec3(1, .9, .97).mul(hot.mul(3.5).add(spark.mul(3)).add(s.b.mul(k.x).mul(1.2)))), saturate(burst.mul(.8).add(hot).add(ray.mul(.62)).add(spark))).mul(fade.mul(k.y).mul(smoothstep(0, .25, power)));
    })();
    group.add(fxMesh(geo, fxMaterial({ vertex, fragment }), 18));
  }

  const dirN = new THREE.Vector3(), mid = new THREE.Vector3(), tip = new THREE.Vector3(), PINK = plainColor('#ff9ae6');
  let on = false, want = 0, len = 60, shot = 0, feed = 0;
  ctx.warmables.push(group);
  const api = {
    group,
    // power 0..1 is thickness and brightness. The front of the beam races out by itself, and the beam thins out when it stops.
    set(active, origin, dir, length = 60, p = 1) {
      if (active && !on) { shot = 0; } on = active; want = active ? clamp(p) : 0; if (!active || !origin) return;
      group.position.copy(origin); len = length; dirN.copy(dir).normalize(); group.quaternion.setFromUnitVectors(FORWARD, dirN);
    },
    update(dt) {
      power.value = on ? damp(power.value, want, 14, dt) : power.value * Math.exp(-9 * dt); fade.value = clamp(power.value * 6); spin.value += dt * 7.5;
      shot = Math.min(len, shot + dt * 230); reach.value = shot;
      const seen = on || power.value > .02; group.visible = seen; if (!seen) { power.value = 0; return; }
      tip.copy(group.position).addScaledVector(dirN, shot); mid.copy(group.position).addScaledVector(dirN, Math.min(10, shot * .4));
      ctx.lights.hold(mid, PINK, 320 * power.value);
      if (on && dt > 0 && shot >= len) {
        feed += dt * 34 * power.value;
        while (feed > 1) {
          feed--; particles.burst('rainbow', tip, { count: 1, speed: 17, size: 1.1 }); particles.burst('sparkle', tip, { count: 1, speed: 13, size: 1.5 });
        }
      }
    },
    dispose() { group.removeFromParent(); },
  };
  return api;
}

// ---- enemy laser -------------------------------------------------------------------------------------------------------------------------------
export function createEnemyLaser(ctx, particles) {
  const { now } = ctx, A = uniform(new THREE.Vector3()), B = uniform(new THREE.Vector3()), warn = uniform(0), fire = uniform(0), show = uniform(0);
  const q = vary('vec2', 'elUV'), line3 = lineVolume('el'), k = vary('float', 'elK');
  const width = mix(mix(.2, .42, warn), 1.45, fire).mul(sin(now.mul(70)).mul(.05).mul(fire).add(1));                  // half width in metres
  const vertex = Fn(() => {
    const v = line3.place(A, B, width.mul(1.3)); k.assign(nearFade(mix(toView(A).z, toView(B).z, quad.y.mul(.5).add(.5)), .5, 3)); return v;
  })();
  const fragment = Fn(() => {
    const hit = line3.read().toVar(), x = hit.x.div(width).toVar(), s = hit.y.mul(length(B.sub(A))),
      n = texture3D(ctx.noise, vec3(s.mul(.11).sub(now.mul(3)), x.mul(.35), now.mul(.4)), int(0));
    // warning: a dashed line that runs towards the target and blinks faster and faster, with a dark edge for bright skies
    const dash = smoothstep(.3, .36, abs(fract(s.mul(.4).sub(now.mul(2.4))).sub(.5))).oneMinus(),
      blink = mix(.8, sin(now.mul(34)).mul(.35).add(.65), smoothstep(.55, .9, warn)), on = max(dash, smoothstep(.75, 1, warn)).mul(blink).toVar();
    const thin = smoothstep(.62, .4, x).mul(on), edge = smoothstep(1, .5, x).mul(on),
      line = vec4(mix(vec3(.95, .02, .01), vec3(3, 1.1, .5), smoothstep(.35, .0, x).mul(warn)).mul(thin).add(vec3(.16, .001, .004).mul(edge.sub(thin).max(0))), edge.mul(.85));
    // beam: white-hot thread, scarlet body with licking edges, dark red rim that stands out against a bright sky
    const rim = n.g.mul(.42).add(.42), body = smoothstep(rim.add(.3), rim.sub(.06), x), hot = smoothstep(.36, .06, x.add(n.r.sub(.5).mul(.2)));
    const beam = vec4(mix(vec3(.4, .004, .006), vec3(1.5, .05, .012), smoothstep(.62, .3, x)).mul(body).add(vec3(3, 2, 1.3).mul(hot)), body.mul(.96));
    return mix(line, beam, fire).mul(show.mul(k));
  })();
  const mesh = fxMesh(quadGeometry(), fxMaterial({ vertex, fragment }), 18); mesh.visible = false; ctx.root.add(mesh); ctx.warmables.push(mesh);

  // glow at the cannon and at the point of impact, plus a closing ring at the target while warning
  const mark = vary('vec3', 'elM'), endGeo = quadGeometry(THREE.InstancedBufferGeometry), end = attribute('tip', 'float');
  endGeo.setAttribute('tip', new THREE.InstancedBufferAttribute(new Float32Array([0, 1]), 1)); endGeo.instanceCount = 2;
  const ends = fxMesh(endGeo, fxMaterial({
    vertex: Fn(() => {
      q.assign(quad); const p = mix(A, B, end); mark.assign(vec3(end, nearFade(toView(p).z, 1, 4), 0));
      return sprite(p, quad, mix(mix(warn.mul(.9).add(.3), 2.6, fire), mix(1.8, 2.6, fire), end));
    })(),
    fragment: Fn(() => {
      const r = length(q), a = q.y.atan(q.x), close = mix(.95, .34, warn),
        ring = exp(r.sub(close).mul(15).pow(2).negate()).mul(smoothstep(.2, .3, abs(sin(a.mul(2).add(now.mul(5)))))).mul(mark.x);
      const n = texture3D(ctx.noise, vec3(cos(a).mul(.35), sin(a).mul(.35), r.mul(.4).sub(now.mul(2.5))), int(0)).g,
        orb = exp(r.mul(r).mul(-9)).mul(mark.x.oneMinus()), hit = smoothstep(1, .1, r.add(n.oneMinus().mul(.7)));
      const w = vec4(vec3(1.3, .03, .012).mul(ring.add(orb)).add(vec3(2, 1.2, .8).mul(exp(r.mul(r).mul(-40)).mul(mark.x.oneMinus()))), saturate(ring.add(orb)));
      const f = vec4(mix(vec3(.7, .012, .006), vec3(2.4, .5, .06), hit).mul(hit).add(vec3(3, 2, 1.2).mul(exp(r.mul(r).mul(-26)))), hit.mul(.9));
      return mix(w, f, fire).mul(show.mul(mark.y));
    })(),
  }), 19); ends.visible = false; ctx.root.add(ends); ctx.warmables.push(ends);
  const RED = plainColor('#ff3020'); let on = false, feed = 0;
  return {
    // warn 0..1 = the telegraph builds up; warn >= 1 = the beam fires.
    set(active, from, to, w = 1) {
      on = active; if (!active) return; A.value.copy(from); B.value.copy(to); warn.value = clamp(w); if (w < 1 && fire.value > .5) fire.value = 0;
    },
    update(dt) {
      fire.value = damp(fire.value, on && warn.value >= 1 ? 1 : 0, 26, dt); show.value = damp(show.value, on ? 1 : 0, on ? 30 : 12, dt);
      mesh.visible = ends.visible = show.value > .01; if (!mesh.visible) fire.value = 0;
      if (on && fire.value > .6) {
        ctx.lights.hold(B.value, RED, 90); feed += dt * 40;
        while (feed > 1) { feed--; particles.burst('spark', B.value, { count: 1, speed: 15, color: '#ff9a5a' }); }
      }
    },
    dispose() { mesh.removeFromParent(); ends.removeFromParent(); },
  };
}
