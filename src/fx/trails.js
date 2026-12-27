// Ribbons that stream behind moving things, and thruster flames.
import * as THREE from '../../vendor/three.js';
import { clamp, damp } from '../lib/util.js';
import { STREAM, bands, fireRamp, fxMaterial, fxMesh, lineVolume, nearFade, project, quad, quadGeometry, rand, strip, toColor, toView, toViewDir, vary } from './common.js';
const { Fn, If, float, int, vec3, vec4, attribute, texture3D, uniform, mix, smoothstep, saturate, select, abs, sin, exp, max, pow, length, normalize, cross } = THREE.TSL;

const STYLE = { rainbow: 0, fire: 1, plasma: 2, jet: 3 }, POINTS = 36, MAX = 24, FLOATS = 13;
// Per vertex: position, side, metres from the head | tangent, 0..1 from head to tail | width, style, seed, strength

// All ribbons share one mesh. The CPU remembers a few past positions; the shader turns the strip to each camera.
export function createRibbons(ctx) {
  const { now } = ctx, V = POINTS * 2, data = new Float32Array(MAX * V * FLOATS), buf = new THREE.InterleavedBuffer(data, FLOATS);
  buf.setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry(), index = [];
  for (let r = 0; r < MAX; r++) for (let i = 0; i < POINTS - 1; i++) { const a = r * V + i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(index); geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
  geo.setAttribute('rbA', new THREE.InterleavedBufferAttribute(buf, 2, 3)); geo.setAttribute('rbT', new THREE.InterleavedBufferAttribute(buf, 4, 5));
  geo.setAttribute('rbS', new THREE.InterleavedBufferAttribute(buf, 4, 9));

  const uv = vary('vec4', 'rbUV'), k = vary('vec4', 'rbK');
  const vertex = Fn(() => {
    const p = attribute('position', 'vec3'), A = attribute('rbA', 'vec2'), side = A.x, T = attribute('rbT', 'vec4'), s = attribute('rbS', 'vec4'),
      vp = toView(p).toVar(), tv = toViewDir(T.xyz).add(vec3(0, 1e-4, 0)), across = normalize(cross(tv, vp));
    vp.addAssign(across.mul(side.mul(s.x).mul(select(s.y.equal(1), .95, .5))));          // flames need room to flicker
    uv.assign(vec4(side.mul(.5).add(.5), T.w, s.y, s.z)); k.assign(vec4(s.w, nearFade(vp.z, 2, 7), s.x, A.y)); return project(vp);
  })();
  const fragment = Fn(() => {
    const x = uv.x, u = uv.y, e = abs(x.sub(.5)).mul(2).toVar(), out = vec4(0).toVar(),
      n = texture3D(ctx.noise, vec3(x.mul(.5), k.w.mul(.075).sub(now.mul(1.4)), uv.w), int(0)).toVar(), life = u.oneMinus().toVar();
    If(uv.z.lessThan(.5), () => {
      const m = smoothstep(1, .86, e.add(u.mul(u).mul(n.g.oneMinus()).mul(1.3))).mul(smoothstep(0, .35, life)),
        gloss = pow(saturate(sin(k.w.mul(2.2).sub(now.mul(9)).add(x.mul(2))).mul(.5).add(.5)), 8).mul(.55);
      out.assign(vec4(bands(x).mul(1.05).add(gloss).add(vec3(1.4, 1.2, 1.3).mul(exp(u.mul(-12)))).mul(m), m.mul(.93)));
    })
      .ElseIf(uv.z.lessThan(1.5), () => {
        const n2 = texture3D(ctx.noise, vec3(x.mul(.9), k.w.mul(.15).sub(now.mul(2.6)), uv.w.add(.5)), int(0)).g,
          burn = e.mul(.85).add(u.mul(.28)).add(n.g.mul(.6).add(n2.mul(.5)).oneMinus().mul(u.mul(.6).add(.75))).sub(.12), m = smoothstep(1.15, .62, burn),
          h = smoothstep(1.2, .1, burn).mul(.75).add(life.mul(life).mul(.32));
        out.assign(vec4(fireRamp(h).mul(m), m.mul(.92)));
      })
      .ElseIf(uv.z.lessThan(2.5), () => {
        const w = n.r.sub(.5).mul(u.mul(1.6).add(.35)), arc = exp(x.sub(.5).add(w).mul(13).pow(2).negate()),
          arc2 = exp(x.sub(.5).sub(w.mul(1.3)).add(.1).mul(17).pow(2).negate()).mul(.7), veil = smoothstep(1, .2, e).mul(.35),
          m = saturate(arc.add(arc2).add(veil)).mul(smoothstep(0, .5, life));
        out.assign(vec4(vec3(.04, .7, 2.3).mul(arc.add(arc2).mul(1.3).add(veil)).add(vec3(1.6, 2.6, 3).mul(arc.mul(arc))).mul(smoothstep(0, .5, life)), m.mul(.85)));
      })
      .Else(() => {
        const m = smoothstep(1, .1, e).mul(life).mul(smoothstep(0, .08, u)).mul(n.r.mul(.7).add(.6));
        out.assign(vec4(vec3(.86, .93, 1).mul(m.mul(1.05)), m.mul(.62)));
      });
    return out.mul(k.x.mul(k.y));
  })();
  const mesh = fxMesh(geo, fxMaterial({ vertex, fragment }), 8); mesh.visible = false; ctx.root.add(mesh); ctx.warmables.push(mesh);

  const all = [], w = new THREE.Vector3(), inv = new THREE.Matrix4();
  function ribbon(object, { style = 'rainbow', width = 1, length = 8 } = {}) {
    const r = { object, style: STYLE[style] ?? 0, width, length, on: false, power: 0, seed: rand(), pts: new Float32Array(POINTS * 3), fresh: true, dead: false };
    all.push(r); if (all.length > MAX) console.warn('fx: more than ' + MAX + ' ribbons, the oldest are not drawn');
    return {
      setActive(v) { if (v && r.power < .02) r.fresh = true; r.on = v; }, dispose() { r.dead = true; }, set width(v) { r.width = v; },
        set length(v) { r.length = v; }
    };
  }
  function update(dt) {
    let any = false; for (let i = all.length - 1; i >= 0; i--) if (all[i].dead) all.splice(i, 1);
    inv.copy(ctx.root.matrixWorld).invert(); const first = Math.max(0, all.length - MAX);
    for (let n = 0; n < MAX; n++) {
      const r = all[first + n], o0 = n * V * FLOATS; if (r) r.power = r.on ? damp(r.power, 1, 12, dt) : r.power * Math.exp(-4.5 * dt);
      if (!r || (!r.on && r.power < .02)) { if (data[o0 + 12] !== 0) { for (let i = 0; i < V; i++) data[o0 + i * FLOATS + 12] = 0; any = true; } continue; }
      any = true; const P = r.pts, step = r.length / (POINTS - 1);
      r.object.updateWorldMatrix(true, false); w.setFromMatrixPosition(r.object.matrixWorld).applyMatrix4(inv);
      if (r.fresh) { for (let i = 0; i < POINTS; i++) { P[i * 3] = w.x; P[i * 3 + 1] = w.y; P[i * 3 + 2] = w.z + i * .001; } r.fresh = false; }
      // The wind carries old points back; then the chain is pulled taut so points stay evenly spaced.
      for (let i = 1; i < POINTS; i++) P[i * 3 + 2] += STREAM * dt;
      P[0] = w.x; P[1] = w.y; P[2] = w.z;
      for (let i = 1; i < POINTS; i++) {
        const a = i * 3, b = a - 3, dx = P[a] - P[b], dy = P[a + 1] - P[b + 1], dz = P[a + 2] - P[b + 2], l = Math.hypot(dx, dy, dz) || 1e-5,
          q = l > step ? step / l : 1;
        P[a] = P[b] + dx * q; P[a + 1] = P[b + 1] + dy * q; P[a + 2] = P[b + 2] + dz * q;
      }
      // The ribbon fades out over the length it has now, so one that is still growing has a soft end too
      let whole = 1e-4, at = 0; for (let i = 3; i < POINTS * 3; i += 3) whole += Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2], P[i + 2] - P[i - 1]);
      for (let i = 0; i < POINTS; i++) {
        const c = i * 3; if (i) at += Math.hypot(P[c] - P[c - 3], P[c + 1] - P[c - 2], P[c + 2] - P[c - 1]);
        const a = Math.max(0, i - 1) * 3, b = Math.min(POINTS - 1, i + 1) * 3, u = at / whole, taper = Math.sqrt(Math.min(1, .12 + i * .2));
        for (let s = 0; s < 2; s++) {
          const o = o0 + (i * 2 + s) * FLOATS; data[o] = P[i * 3]; data[o + 1] = P[i * 3 + 1]; data[o + 2] = P[i * 3 + 2]; data[o + 3] = s * 2 - 1;
          data[o + 4] = at; data[o + 5] = P[b] - P[a]; data[o + 6] = P[b + 1] - P[a + 1]; data[o + 7] = P[b + 2] - P[a + 2]; data[o + 8] = u;
          data[o + 9] = r.width * taper; data[o + 10] = r.style; data[o + 11] = r.seed; data[o + 12] = r.power;
        }
      }
    }
    mesh.visible = any || ctx.warm; if (any) { buf.clearUpdateRanges(); buf.addUpdateRange(0, Math.min(all.length + 1, MAX) * V * FLOATS); buf.needsUpdate = true; }
  }
  return { ribbon, update };
}

// Thruster flame along the parent's +z: white-hot core with shock diamonds, coloured mantle, round glow when seen from behind.
export function createJets(ctx) {
  const { now } = ctx, geo = quadGeometry(), tint = uniform(new THREE.Color()).onObjectUpdate(({ object }, self) => self.value.copy(object.userData.tint)),
    k = uniform(new THREE.Vector3()).onObjectUpdate(({ object }, self) => self.value.copy(object.userData.jet));
  const line = lineVolume('jt'), f = vary('float', 'jtF');
  const vertex = Fn(() => {
    const L = k.x.mul(k.y.mul(4.2).add(.6)).mul(sin(now.mul(53).add(k.z.mul(40))).mul(.07).add(1)), tip = vec3(0, 0, L);
    f.assign(nearFade(mix(toView(vec3(0)).z, toView(tip).z, quad.y.mul(.5).add(.5)), 1, 4)); return line.place(vec3(0), tip, k.x.mul(2.3));
  })();
  const flame = Fn(([d, t]) => {
    const x = d.div(k.x).toVar(), n = texture3D(ctx.noise, vec3(x.mul(.25).add(k.z), t.mul(.5).sub(now.mul(3.2)), k.z), int(0));
    const w = mix(.62, .1, pow(t, .75)).mul(n.g.mul(.45).add(.8)), body = smoothstep(w.mul(1.5), w.mul(.35), x).mul(smoothstep(1, .4, t)),
      core = smoothstep(w.mul(.75), 0, x).mul(smoothstep(.7, .1, t)), diamond = pow(sin(t.mul(30)).mul(.5).add(.5), 2).mul(.6).add(.6);
    return vec4(tint.mul(body.mul(1.25)).add(vec3(1, .97, .92).mul(core.mul(diamond).mul(2.4))), saturate(body.mul(.9)));
  });
  const fragment = Fn(() => {
    const hit = line.read().toVar(), root = line.dist(float(0)).toVar(), g = root.div(k.x), glow = exp(g.mul(g).mul(-1.1)).mul(smoothstep(2.3, 1.4, g)).mul(.55);
    const c = max(max(flame(hit.x, hit.y), flame(root, float(0))), flame(line.dist(float(.3)), float(.3)));
    return c.add(vec4(tint.mul(glow), glow.mul(.55)).mul(c.a.oneMinus())).mul(f.mul(smoothstep(0, .12, k.y)));
  })();
  const mat = fxMaterial({ vertex, fragment });
  return function jet(object, { color = '#5fd0ff', size = .3 } = {}) {
    const m = fxMesh(geo, mat, 9); m.userData.tint = toColor(color).clone(); m.userData.jet = new THREE.Vector3(size, 0, rand()); m.visible = false; object.add(m);
    return { mesh: m, set(p) { const v = m.userData.jet; v.y = clamp(p, 0, 1.5); m.visible = v.y > .01; }, dispose() { m.removeFromParent(); } };
  };
}
