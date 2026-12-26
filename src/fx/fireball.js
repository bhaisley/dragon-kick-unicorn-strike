// The dragon fireball: a ray-marched ball of boiling fire. Hot currents push up through dark crusts of soot,
// flames lick off the surface and stream away behind it when it flies.
import * as THREE from '../../vendor/three.js';
import { clamp, damp } from '../lib/util.js';
import { cameraLocal, fireRamp, fxMaterial, fxMesh, ign, nearFade, plainColor, project, quad, quadGeometry, rand, sprite, toView, vary } from './common.js';
const { Fn, If, Loop, Break, float, int, vec2, vec3, vec4, texture3D, uniform, mix, smoothstep, saturate, sin, cos, exp, max, min, pow, sqrt, length, normalize, dot, positionGeometry } = THREE.TSL;
let ballGeo;

export function createFireball(ctx, particles) {
  const { now } = ctx, group = new THREE.Group(); group.visible = false; ctx.root.add(group); ctx.warmables.push(group);
  const radius = uniform(1), heat = uniform(1), wind = uniform(new THREE.Vector3()), roll = uniform(0), show = uniform(0), seed = rand();
  ballGeo ??= new THREE.IcosahedronGeometry(1, 3);

  {
    // The bounding ball grows backwards with the flame tail. Everything is measured in fireball radii.
    const P = vary('vec3', 'fbP'), cam = vary('vec3', 'fbC'), bound = length(wind).mul(.8).add(2.05), middle = wind.mul(1.05);
    const vertex = Fn(() => { cam.assign(cameraLocal); P.assign(positionGeometry.mul(bound.mul(1.03)).add(middle).mul(radius)); return project(toView(P)); })();
    const fragment = Fn(() => {
      const ro = cam.div(radius).toVar(), rd = normalize(P.sub(cam)).toVar(), oc = ro.sub(middle).toVar(), b = dot(oc, rd).toVar(),
        h = b.mul(b).sub(dot(oc, oc)).add(bound.mul(bound)).toVar();
      h.lessThan(0).discard(); h.assign(sqrt(max(h, 0)));
      const t0 = max(b.negate().sub(h), 0), dt = b.negate().add(h).sub(t0).div(ctx.steps.mul(1.5)).toVar(),
        s = t0.add(dt.mul(ign(ctx.frame)).mul(ctx.jitter)).toVar(), acc = vec4(0).toVar(), blow = length(wind).toVar(), W = wind.div(max(blow, .001)).toVar();
      Loop({ start: int(0), end: ctx.steps.mul(1.5).toInt(), type: 'int' }, () => {
        const p = ro.add(rd.mul(s)).toVar(), along = dot(p, W).toVar(), behind = max(along, 0).mul(min(blow, 1)).toVar();
        // squeeze space behind the ball so the flames form a tail
        // axis: the tail is hottest in the middle
        const q = p.sub(W.mul(along)).mul(behind.mul(.42).add(1)).add(W.mul(along).mul(float(1).div(behind.mul(1.5).add(1)))).toVar(), r = length(q).toVar(),
          dir = q.div(max(r, .001)), axis = smoothstep(.85, .1, length(p.sub(W.mul(along)))).mul(min(blow, 1)).toVar();
        const c = cos(roll), sn = sin(roll), m = vec3(q.x.mul(c).sub(q.z.mul(sn)), q.y, q.x.mul(sn).add(q.z.mul(c))),
          f0 = m.mul(.34).add(seed).sub(W.mul(now.mul(blow.mul(.5)))).toVar(), w = texture3D(ctx.noise, f0.add(vec3(0, now.mul(-.16), 0)), int(0)).toVar();
        const f1 = f0.mul(1.6).add(w.rbr.sub(.5).mul(.34)).add(vec3(0, now.mul(-.38), 0)), n = texture3D(ctx.noise, f1, int(0)).toVar(),
          n2 = texture3D(ctx.noise, f1.mul(2.6).sub(vec3(0, now.mul(.7), 0)), int(0)).toVar();
        const billow = n.g.mul(.55).add(n2.g.mul(.3)).add(w.g.mul(.3)).toVar(), skin = billow.mul(.46).add(.72);                      // surface of the ball
        const tongue = pow(saturate(n.r.mul(1.25).add(n2.b.mul(.35)).sub(.34)), 2).mul(1.35).mul(saturate(q.y.mul(.35).add(.75)).add(blow.mul(.5))),
          flame = saturate(skin.add(tongue).sub(r).mul(3.2)).mul(smoothstep(2.05, 1.5, r)).mul(smoothstep(blow.mul(1.7).add(1.7), blow.mul(.6).add(1.3), behind));
        const solid = saturate(skin.sub(r).mul(9)).mul(smoothstep(1.7, .8, behind)).toVar(),
          den = max(solid, flame.mul(blow.mul(.2).add(.34)).mul(axis.mul(-.45).add(1))).toVar();
        If(den.greaterThan(.004), () => {
          const crust = smoothstep(.36, .74, billow.add(n2.r.sub(.5).mul(.5)));
          const temp = mix(flame.mul(.34).add(.26).add(n2.r.sub(.5).mul(.5)).sub(behind.mul(.035)).add(axis.mul(.42)), crust.oneMinus().mul(.66).add(.2).add(min(blow, 1).mul(.16).mul(smoothstep(.9, -.6, along))), solid).mul(heat.mul(.3).add(.74)).toVar();
          const a = float(1).sub(exp(den.mul(dt).mul(mix(4.5, 15, solid)).negate()));
          acc.addAssign(vec4(fireRamp(temp), 1).mul(a.mul(acc.a.oneMinus())));
        });
        If(acc.a.greaterThan(.97), () => { Break(); });
        s.addAssign(dt);
      });
      return acc.mul(show.mul(nearFade(toView(P).z, .8, 3)));
    })();
    group.add(fxMesh(ballGeo, fxMaterial({ vertex, fragment, side: THREE.FrontSide }), 16));
  }
  {
    // corona: warm light around the ball with slow rays, dark enough at the rim to read against a white cloud
    const q = vary('vec2', 'fcUV'), near = vary('float', 'fcN');
    const vertex = Fn(() => { q.assign(quad.mul(3.6)); near.assign(nearFade(toView(vec3(0)).z, 1, 4)); return sprite(vec3(0), quad, radius.mul(3.6)); })();
    const fragment = Fn(() => {
      const r = length(q).toVar(), a = q.y.atan(q.x), n = texture3D(ctx.noise, vec3(cos(a).mul(.32), sin(a).mul(.32), r.mul(.16).sub(now.mul(.7))), int(0)),
        k = exp(max(r.sub(.8), 0).mul(n.g.mul(-1.1).sub(1.25).add(n.r.mul(.6)))).mul(smoothstep(3.5, 1.6, r)).toVar();
      return vec4(mix(vec3(.8, .06, .006), vec3(2.4, .6, .04), k).mul(k), k.mul(.55)).mul(show.mul(heat.mul(.5).add(.5)).mul(near));
    })();
    group.add(fxMesh(quadGeometry(), fxMaterial({ vertex, fragment }), 15));
  }

  const last = new THREE.Vector3(), v = new THREE.Vector3(), p = new THREE.Vector3(), ORANGE = plainColor('#ff8a2a'); let on = false, fresh = true, feed = 0;
  return {
    group,
    set(visible, pos, r = 1, h = 1) {
      on = visible; if (!visible) { fresh = true; return; } group.position.copy(pos); radius.value = Math.max(.01, r); heat.value = clamp(h);
      if (fresh) { last.copy(pos); fresh = false; wind.value.set(0, 0, 0); }
    },
    update(dt) {
      show.value = damp(show.value, on ? 1 : 0, on ? 30 : 16, dt); group.visible = show.value > .01; if (!group.visible) return;
      if (dt > 0) {
        v.subVectors(last, group.position).divideScalar(dt); last.copy(group.position); const k = clamp(v.length() / 30) * 1.5; v.normalize().multiplyScalar(k);
        wind.value.lerp(v, 1 - Math.exp(-9 * dt)); roll.value += dt * (.5 + k * 2.2);
      }
      const r = radius.value, fly = wind.value.length(); if (!on) return; ctx.lights.hold(group.position, ORANGE, (50 + 130 * r) * (.4 + .6 * heat.value));
      feed += dt * (26 + 50 * fly) * Math.min(1.5, .4 + r * .5);
      while (feed > 1) {
        feed--; const lick = rand() < .22, d = particles.direction(); p.copy(group.position).addScaledVector(d, r * .95); v.copy(d).addScaledVector(wind.value, 3);
        particles.burst(lick ? 'lick' : 'ember', p, { count: 1, dir: v, spread: .4, speed: 3 + fly * 7 + r, size: lick ? r * .55 : .1 + r * .07 });
      }
    },
    dispose() { group.removeFromParent(); },
  };
}
