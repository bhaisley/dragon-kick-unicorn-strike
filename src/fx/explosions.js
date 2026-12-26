// Explosions, shock rings and flashes. The heart of each explosion is a small ray-marched cloud that burns,
// cools to smoke and breaks apart; sparks, puffs, gears and stars from the particle pools dress it up.
import * as THREE from '../../vendor/three.js';
import {  } from '../lib/util.js';
import { BACK, BirthPool, G, HIDDEN, STREAM, bands, cameraLocal, fireRamp, flight, fxMaterial, ign, inst, nearFade, plainColor, project, quad, quadGeometry, rand, toColor, toView, vary } from './common.js';
const { Fn, If, Loop, Break, float, int, vec2, vec3, vec4, texture3D, mix, smoothstep, saturate, fract, abs, sin, cos, exp, max, min, pow, sqrt, length, normalize, select, cross, dot, positionGeometry } = THREE.TSL;

export function createExplosions(ctx, particles) {
  const { now } = ctx, { burst, sprite, puff, chunk, KINDS } = particles, V = THREE.Vector3;

  // ---- burning cloud ------------------------------------------------------------------------------------------------
  // i0 centre, birth | i1 drift, life | i2 radius, style (0 fire, 1 rainbow, 2 plasma-hot robot), seed, soot
  const ball = new THREE.IcosahedronGeometry(1, 2), geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', ball.attributes.position);
  if (ball.index) geo.setIndex(ball.index);
  const clouds = new BirthPool(geo, 64, 3);
  {
    const P = vary('vec3', 'exPos'), C = vary('vec3', 'exCentre'), L = vary('vec4', 'exLook'), cam = vary('vec3', 'exCam');
    const growth = t => float(1).sub(exp(t.mul(-9))).mul(.62).add(.36).add(t.mul(.12)), bound = grow => min(grow.mul(1.32), 1.3);      // size over time, in radii
    const vertex = Fn(() => {
      const p = inst(0), d = inst(1), k = inst(2), age = now.sub(p.w).toVar(), t = age.div(d.w).toVar(), out = HIDDEN.toVar();
      If(age.greaterThanEqual(0).and(t.lessThan(1)), () => {
        const c = flight(p.xyz, d.xyz, age, float(1.6), float(.9), float(.4)).toVar(); C.assign(c); L.assign(vec4(k.x, t, k.z, k.y)); cam.assign(cameraLocal);
        P.assign(c.add(positionGeometry.mul(k.x.mul(bound(growth(t)).mul(1.06))))); out.assign(project(toView(P)));
      });
      return out;
    })();
    const fragment = Fn(() => {
      const R = L.x, t = L.y, seed = L.z, ro = cam.sub(C).div(R).toVar(), rd = normalize(P.sub(cam)).toVar(), grow = growth(t).toVar(), B = bound(grow);
      // Clouds that fill the screen take fewer steps, so a huge explosion costs no more than a few small ones.
      const steps = ctx.steps.mul(mix(1, .55, smoothstep(.2, .9, float(1).div(length(ro))))).floor().toVar();
      const b = dot(ro, rd), h = b.mul(b).sub(dot(ro, ro)).add(B.mul(B)).toVar(); h.lessThan(0).discard(); h.assign(sqrt(max(h, 0)));
      const t0 = max(b.negate().sub(h), 0), len = b.negate().add(h).sub(t0), dt = len.div(steps).toVar(), s = t0.add(dt.mul(ign(ctx.frame)).mul(ctx.jitter)).toVar();
      const cool = pow(t.oneMinus(), 1.7), wear = smoothstep(.22, 1, t);
      const sun = vec3(G.sunDir), acc = vec4(0).toVar(), rainbow = L.w.equal(1);
      Loop({ start: int(0), end: steps.toInt(), type: 'int' }, () => {
        const q = ro.add(rd.mul(s)).toVar(), r = length(q).toVar(), dir = q.div(max(r, .001));
        const flow = q.mul(.42).add(seed).sub(dir.mul(t.mul(.22))), n = texture3D(ctx.noise, flow, int(0)).toVar(),
          n2 = texture3D(ctx.noise, flow.mul(2.7).add(n.xzy.mul(.12)), int(0)).toVar();
        const bump = n.g.mul(.58).add(n2.g.mul(.4)).add(n.r.mul(.2)).toVar(), edge = grow.mul(bump.mul(.85).add(.42));
        const den = saturate(edge.sub(r).mul(mix(13, 5, t))).sub(wear.mul(n2.r.mul(.7).add(n.b.mul(.9)).add(.12))).toVar();
        If(den.greaterThan(.004), () => {
          const inside = saturate(edge.sub(r).div(max(edge, .01)).mul(2.2)), crust = smoothstep(.34, .8, n.g.mul(.45).add(n2.g.mul(.5)).add(n2.b.mul(.2))),
            heat = cool.mul(mix(1.18, .4, crust).add(inside.mul(.3))).toVar();
          const toSun = texture3D(ctx.noise, flow.add(sun.mul(.07)), int(0)).g, lit = saturate(dot(dir, sun).mul(.5).add(.42).add(n.g.sub(toSun).mul(2.6)));
          const sky = mix(vec3(.24, .3, .4), vec3(.04, .05, .1), G.night), soot = mix(vec3(.05, .04, .042), vec3(.2, .178, .185), smoothstep(.15, .85, t)).toVar();
          const fire = fireRamp(heat).toVar();
          If(rainbow, () => {
            const c = bands(fract(q.y.mul(.42).add(q.x.mul(.2)).add(n.r.mul(.45)).add(seed))); soot.assign(c.mul(.75).add(.12));
            fire.assign(c.mul(mix(1.7, .7, crust)).add(vec3(2.4, 2, 2.2).mul(pow(saturate(heat.sub(.35)), 2))).mul(smoothstep(.05, .5, heat)));
          });
          const smoke = soot.mul(sky.mul(1.3).add(vec3(G.sunColor).mul(lit.mul(lit)).mul(mix(1.3, .3, G.night))));
          const col = smoke.mul(smoothstep(.55, .12, heat)).add(fire), a = float(1).sub(exp(den.mul(dt).mul(-22)));
          acc.addAssign(vec4(col, 1).mul(a.mul(acc.a.oneMinus())));
        });
        If(acc.a.greaterThan(.97), () => { Break(); });
        s.addAssign(dt);
      });
      return acc.mul(nearFade(toView(P).z, 1, 4));
    })();
    ctx.root.add(clouds.mesh(fxMaterial({ vertex, fragment, side: THREE.FrontSide }), 12));
  }
  function cloud(p, radius, life, style = 0, vx = 0, vy = 0, vz = 0) {
    const t = ctx.time, o = clouds.spawn(t + life), a = clouds.a; a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = t; a[o + 4] = vx; a[o + 5] = vy;
    a[o + 6] = vz; a[o + 7] = life; a[o + 8] = radius; a[o + 9] = style; a[o + 10] = rand(); a[o + 11] = 0;
  }

  // ---- shock rings ----------------------------------------------------------------------------------------------------
  // i0 centre, birth | i1 normal, life | i2 colour, end radius | i3 style (0 plain, 1 rainbow), thickness
  const rings = new BirthPool(quadGeometry(THREE.InstancedBufferGeometry), 32, 4);
  {
    const uv = vary('vec2', 'rgUV'), look = vary('vec4', 'rgLook'), tint = vary('vec4', 'rgTint');
    const vertex = Fn(() => {
      const p = inst(0), n = inst(1), c = inst(2), s = inst(3), age = now.sub(p.w).toVar(), t = age.div(n.w).toVar(), out = HIDDEN.toVar();
      If(age.greaterThanEqual(0).and(t.lessThan(1)), () => {
        const N = normalize(n.xyz), X = normalize(cross(select(abs(N.y).greaterThan(.9), vec3(1, 0, 0), vec3(0, 1, 0)), N)), Y = cross(N, X),
          R = c.w.mul(float(1).sub(pow(t.oneMinus(), 3)));
        const centre = p.xyz.add(vec3(0, 0, age.mul(STREAM * .12))), vp = toView(centre.add(X.mul(quad.x).add(Y.mul(quad.y)).mul(R.mul(1.15)))).toVar();
        uv.assign(quad.mul(1.15)); look.assign(vec4(t, s.x, s.y, nearFade(vp.z, 1, 5))); tint.assign(vec4(c.rgb, 1)); out.assign(project(vp));
      });
      return out;
    })();
    const fragment = Fn(() => {
      const r = length(uv).toVar(), t = look.x, a = uv.y.atan(uv.x), n = texture3D(ctx.noise, vec3(uv.mul(.5), t.mul(.3)), int(0));
      const w = look.z.mul(t.oneMinus().mul(.75).add(.25)), d = r.sub(.98).add(n.r.sub(.5).mul(.05)),
        front = exp(abs(d).div(w.mul(select(d.greaterThan(0), .1, .32))).pow(2).negate());
      const tail = smoothstep(w.mul(-2), 0, d).mul(smoothstep(.02, -.01, d)).toVar(); tail.mulAssign(tail.mul(tail));
      const across = d.div(w.mul(-1.5)).toVar(), arch = smoothstep(-.02, .06, across).mul(smoothstep(1.02, .9, across)).mul(look.y), c = tint.rgb,
        fade = t.oneMinus().pow(1.7).mul(look.w);
      const streak = n.g.mul(.7).add(.55), lines = pow(abs(sin(a.mul(11).add(n.r.mul(9)))), 2).mul(.75).add(.25),
        gaps = smoothstep(.3, .55, texture3D(ctx.noise, vec3(cos(a).mul(.55), sin(a).mul(.55), look.x.mul(.25).add(tint.g)), int(0)).r).mul(.75).add(.25);
      const plain = look.y.oneMinus(), body = tail.mul(streak).mul(lines).mul(plain).mul(.55), edge = front.mul(gaps).mul(plain),
        alpha = saturate(edge.mul(.95).add(body).add(arch.mul(.92)));
      return vec4(mix(c, vec3(1), edge.mul(edge).mul(.45)).mul(edge.mul(1.9).add(body.mul(1.3))).add(bands(across).mul(arch).mul(streak.mul(.35).add(1))), alpha).mul(fade);
    })();
    ctx.root.add(rings.mesh(fxMaterial({ vertex, fragment }), 14));
  }
  function shock(pos, size = 4, color = '#bfeaff', normal = BACK, { life = .55, width = .16, rainbow = 0 } = {}) {
    const c = toColor(color), t = ctx.time, o = rings.spawn(t + life), a = rings.a; a[o] = pos.x; a[o + 1] = pos.y; a[o + 2] = pos.z; a[o + 3] = t;
    a[o + 4] = normal.x; a[o + 5] = normal.y; a[o + 6] = normal.z; a[o + 7] = life;
    a[o + 8] = c.r; a[o + 9] = c.g; a[o + 10] = c.b; a[o + 11] = size; a[o + 12] = rainbow; a[o + 13] = width; a[o + 14] = a[o + 15] = 0;
  }

  // ---- flash --------------------------------------------------------------------------------------------------------------
  function flash(pos, color = '#fff1cf', size = 3) {
    const c = toColor(color); sprite(KINDS.flare, pos, 0, 0, 0, c, size * 2.2, .15); sprite(KINDS.glint, pos, 0, 0, 0, c, size * .7, .2);
    ctx.lights.pulse(pos, plainColor(color), 60 * size * size, .3);
  }

  // ---- complete explosions ---------------------------------------------------------------------------------------------------
  const p = new V(), q = new V(), TILT = new V(.25, 1, .12), SOOT = plainColor('#6d6770'), METAL = ['#aeb6c6', '#d0d3dd', '#7f8aa3', '#ffb63a'].map(plainColor),
    ACCENT = ['#ff4b3a', '#2ec4ff', '#ffc12e', '#8b5bff'].map(plainColor);
  const near = (c, r) => { const d = particles.direction(); return q.set(c.x + d.x * r, c.y + d.y * r, c.z + d.z * r); };
  const lean = new V(), tilted = () => lean.set((rand() - .5) * 1.3, (rand() - .3) * 1.1, 1);          // rings lean a little, so they read as three-dimensional
  const fling = (n, speed, fn) => {
    n = Math.max(1, Math.round(n * ctx.density));
    for (let i = 0; i < n; i++) { const d = particles.direction(), k = speed * (.45 + rand() * .75); fn(d.x * k, d.y * k, d.z * k, i); }
  };
  const bits = (pos, n, speed, size, heat) => fling(n, speed, (x, y, z, i) => chunk(i % 3, near(pos, size), x, y + speed * .3, z, i % 4 === 3 ? ACCENT[Math.floor(rand() * 4)] : METAL[Math.floor(rand() * 4)], size * (.6 + rand() * .9), { heat: heat * rand(), life: 1.1 + rand() * .9 }));
  const trails = (pos, n, speed, size) => fling(n, speed, (x, y, z) => {
    for (let j = 0; j < 4; j++) {
      const k = .35 + j * .22;
      puff(pos, x * k, y * k + 1, z * k, SOOT, { size: size * (.3 + j * .06), end: size * (.95 - j * .12), life: .7 + rand() * .5, heat: .75 + j * .1, cool: 3.2, drag: 2.3 });
    }
  });

  const STYLES = {
    robot(pos, s) {
      flash(pos, '#c8f4ff', s * 2.1); cloud(pos, s * 1.4, 1); shock(pos, s * 3, '#8fe6ff', tilted(), { life: .36 });
      trails(pos, 5, s * 6, s * .8); bits(pos, 9, s * 5 + 4, .16 + s * .16, .9);
      burst('spark', pos, { count: 26, speed: 11 + s * 6, size: .16 + s * .03 }); burst('plasma', pos, { count: 5, speed: s * 3, size: s * .8 });
      burst('star', pos, { count: 7, speed: 6 + s * 2.5, size: .3 + s * .2 }); burst('ember', pos, { count: 14, speed: s * 4 });
    },
    fire(pos, s) {
      flash(pos, '#ffd08a', s * 2.4); cloud(pos, s * 1.4, 1.25); for (let i = 0; i < 3; i++) cloud(near(pos, s * .6), s * (.6 + rand() * .3), .9 + rand() * .4);
      shock(pos, s * 3.4, '#ffb04a', tilted(), { life: .5 }); trails(pos, 8, s * 6.5, s); burst('lick', pos, { count: 16, speed: s * 7, size: s * .5 });
      burst('ember', pos, { count: 46, speed: s * 6, size: .18 }); burst('spark', pos, { count: 22, speed: 10 + s * 7 });
    },
    rainbow(pos, s) {
      flash(pos, '#ffe0fb', s * 2.6); cloud(pos, s * 1.35, 1.2, 1); for (let i = 0; i < 2; i++) cloud(near(pos, s * .7), s * .7, 1 + rand() * .3, 1);
      shock(pos, s * 3.6, '#ffffff', BACK, { rainbow: 1, width: .26, life: .8 }); shock(pos, s * 2.2, '#ffd9f7', BACK, { life: .4 });
      burst('rainbow', pos, { count: 44, speed: 7 + s * 5, size: .34 + s * .14 }); burst('sparkle', pos, { count: 34, speed: s * 5, size: .55 });
      burst('heart', pos, { count: 7, speed: s * 3.5, size: .35 + s * .16 });
      bits(pos, 5, s * 5 + 4, .16 + s * .14, 0);
    },
    // A short sequence: warning crackles, the big blast, a chain of follow-ups, then a shower of stars.
    boss(pos, s) {
      for (let i = 0; i < 4; i++) later(i * .13, pos, s * .3, 'robot', s * .55);
      later(.55, pos, s, 'bossMain', 0); for (let i = 0; i < 6; i++) later(.75 + i * .16, pos, s * (.35 + rand() * .2), i & 1 ? 'fire' : 'robot', s * .95);
      later(1.5, pos, s, 'party', 0);
    },
    bossMain(pos, s) {
      const v = Math.min(s, 9), k = 1.4 * v / s;                                           // very big ones must not throw everything out of view
      flash(pos, '#fff4dc', s * 4.2); cloud(pos, s * 1.5, 2.4);
      for (let i = 0; i < 6; i++) {
        const c = near(pos, s * .85); cloud(c, s * (.6 + rand() * .45), 1.6 + rand() * .8, 0, (c.x - pos.x) * k, (c.y - pos.y) * k, (c.z - pos.z) * k);
      }
      shock(pos, s * 5.5, '#ffe0a0', BACK, { life: 1, width: .13 }); shock(pos, s * 6.5, '#9fe8ff', TILT, { life: 1.2, width: .15 });
      trails(pos, 16, v * 5.5, s * .8); bits(pos, 60, v * 4.5 + 6, .3 + s * .1, 1); burst('spark', pos, { count: 110, speed: 16 + v * 7, size: .2 + s * .025 });
      burst('ember', pos, { count: 110, speed: v * 7, size: .25 + s * .02 });
      ctx.lights.pulse(pos, plainColor('#ffb25a'), 260 * s * s, 1.4);
    },
    party(pos, s) {
      const v = Math.min(s, 9), k = .8 + s * .05;
      shock(pos, s * 5, '#ffffff', BACK, { rainbow: 1, width: .2, life: 1.1 }); burst('star', pos, { count: 60, speed: v * 5 + 10, size: 1.3 * k, life: 1.4 });
      burst('confetti', pos, { count: 150, speed: v * 6 + 10, size: .6 * k });
      burst('sparkle', pos, { count: 70, speed: v * 5, size: 1.4 * k }); burst('heart', pos, { count: 18, speed: v * 4 + 4, size: 1.1 * k });
    },
  };

  // Small timed queue for sequences. Slots are reused.
  const queue = []; function later(delay, pos, size, style, scatter) {
    let e = queue.find(x => !x.on); if (!e) queue.push(e = { pos: new V() });
    const d = particles.direction(); e.on = true; e.at = ctx.time + delay; e.size = size; e.style = style;
    e.pos.set(pos.x + d.x * scatter, pos.y + d.y * scatter, pos.z + d.z * scatter * .5 + scatter * .3);
  }
  return {
    shock, flash, cloud,
    explode(pos, size = 2, style = 'robot') { p.copy(pos); (STYLES[style] ?? STYLES.robot)(p, size); },
    update() { for (const e of queue) if (e.on && ctx.time >= e.at) { e.on = false; STYLES[e.style](e.pos, e.size); } },
    flush(warm) { clouds.flush(ctx.time, warm); rings.flush(ctx.time, warm); }, pools: [clouds, rings],
  };
}
