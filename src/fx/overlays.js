// Things that help the player read the action: comic words, lock-on reticles, bubble shields and speed lines.
import * as THREE from '../../vendor/three.js';
import { TAU, clamp, damp, ease } from '../lib/util.js';
import { STAMP } from '../lib/materials.js';
import { G, STREAM, fxMaterial, fxMesh, hue, nearFade, plainColor, project, sceneColorNode, quad, quadGeometry, rand, rot2, strip, toColor, toView, toViewDir, vary } from './common.js';
const { Fn, float, int, vec2, vec3, vec4, instanceIndex, texture, texture3D, uniform, mix, smoothstep, saturate, fract, abs, sin, cos, max, min, pow, length, normalize, select, dot, positionGeometry, mrt } = THREE.TSL;

// ---- comic words -------------------------------------------------------------------------------------------------------------
const FONT = '"Dela Gothic One", "Luckiest Guy", Impact, "Arial Black", sans-serif', words = new Map(), W = 512, H = 288;
function wordTexture(text, color, inUse) {
  // the display type of the UI
  const ready = [...(document.fonts ?? [])].some(f => f.family.includes('Dela Gothic') && f.status === 'loaded'), key = text + '|' + color + '|' + ready,
    weight = ready ? 400 : 900;
  let t = words.get(key); if (t) { words.delete(key); words.set(key, t); return t; }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), k = plainColor(color), css = (l, s = 1) => {
    const h = {}; k.getHSL(h, THREE.SRGBColorSpace); return `hsl(${h.h * 360} ${Math.min(100, h.s * 100 * s)}% ${l}%)`;
  };
  x.translate(W / 2, H / 2); x.lineJoin = 'round';
  const burst = (n, a, b, dx = 0, dy = 0) => {
    x.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const g = i / (n * 2) * TAU - 1.6, j = i & 1 ? .66 + .07 * Math.sin(i * 4.7) : .9 + .1 * Math.sin(i * 2.9);
      x.lineTo(Math.cos(g) * a * j + dx, Math.sin(g) * b * j + dy);
    } x.closePath();
  };
  burst(13, 244, 136, 6, 8); x.fillStyle = 'rgba(20,10,40,.55)'; x.fill();
  burst(13, 244, 136); x.fillStyle = '#1b1030'; x.fill(); burst(13, 228, 124); x.fillStyle = '#fffdf2'; x.fill(); burst(13, 206, 110);
  const bg = x.createRadialGradient(0, 0, 10, 0, 0, 200); bg.addColorStop(0, css(66)); bg.addColorStop(1, css(44)); x.fillStyle = bg; x.fill();
  x.save(); x.clip(); x.fillStyle = 'rgba(255,255,255,.2)';
  for (let i = -12; i < 13; i++) for (let j = -8; j < 9; j++) {
    const px = i * 19 + (j & 1) * 9.5, py = j * 16, r = Math.hypot(px / 206, py / 110); x.beginPath(); x.arc(px, py, Math.max(0, r * 8.5 - 2), 0, TAU); x.fill();
  } x.restore();
  let size = 138; x.font = `${weight} ${size}px ${FONT}`; size = Math.min(138, size * 350 / x.measureText(text).width); x.font = `${weight} ${size}px ${FONT}`;
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.transform(1, -.09, -.14, 1, 0, size * .05);
  x.lineWidth = size * .3; x.strokeStyle = '#1b1030'; x.strokeText(text, size * .03, size * .05); x.lineWidth = size * .13; x.strokeStyle = '#fff';
  x.strokeText(text, 0, 0); const g = x.createLinearGradient(0, -size * .45, 0, size * .4); g.addColorStop(0, '#fff06a'); g.addColorStop(.45, '#ffc400');
  g.addColorStop(1, '#ff4d00'); x.fillStyle = g; x.fillText(text, 0, 0);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; words.set(key, t);
  if (words.size > 32) for (const [old, tex] of words) if (!inUse(tex)) { words.delete(old); tex.dispose(); break; }
  return t;
}
export function createPops(ctx) {
  const geo = quadGeometry(), blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const slots = Array.from({ length: 6 }, () => {
    const pos = uniform(new THREE.Vector3()), look = uniform(new THREE.Vector4(1, 0, 0, 1)), map = texture(blank), q = vary('vec2', 'cpUV');
    // Grows with distance a little, so a far-away hit is still readable for a small child.
    const vertex = () => Fn(() => {
      q.assign(quad.mul(.5).add(.5)); const vp = toView(pos).toVar(), s = look.x.mul(max(vp.z.negate().div(17), .55));
      vp.xy.addAssign(rot2(quad.mul(vec2(1, H / W)), look.y).mul(s)); return project(vp);
    })();
    const mat = fxMaterial({ depthTest: false, vertex: vertex(), fragment: Fn(() => { const c = map.sample(vec2(q.x, q.y)); return vec4(sceneColorNode(c.rgb), 1).mul(c.a.mul(look.w)); })() });
    // A word stands still on the screen. Without this stamp in the pre-pass, smoothing and motion blur would follow what rushes past behind it and tear its edges.
    const still = new THREE.MeshStandardNodeMaterial({ depthFunc: THREE.AlwaysDepth, alphaTest: .5, side: THREE.DoubleSide, fog: false });
    Object.assign(still, { vertexNode: vertex(), colorNode: vec4(0, 0, 0, map.sample(vec2(q.x, q.y)).a.mul(look.w)), normalNode: vec3(0, 0, 1), metalnessNode: float(0), roughnessNode: float(1), mrtNode: mrt({ velocity: vec2(0) }) });
    const m = fxMesh(geo, mat, 60), stamp = fxMesh(geo, still, 60); stamp.layers.set(STAMP); for (const o of [m, stamp]) { o.visible = false; ctx.root.add(o); ctx.warmables.push(o); }
    return { m, stamp, pos, look, map, age: 9, tilt: 0 };
  }); let next = 0;
  return {
    // Drawing a word and sending it to the graphics card takes long enough to be felt, so all of them are made while the game loads.
    prepare(renderer, list) { for (const [text, color] of list) renderer.initTexture(wordTexture(text, color, () => true)); },
    pop(pos, text, color = '#ff3fae') {
      const s = slots[next++ % slots.length]; s.pos.value.copy(pos); s.map.value = wordTexture(String(text), color, t => slots.some(x => x.map.value === t));
      s.age = 0; s.tilt = (rand() - .5) * .35; s.life = 1;
    },
    update(dt) {
      for (const s of slots) {
        s.age += dt; const t = s.age / .95, on = t < 1; s.m.visible = s.stamp.visible = on || ctx.warm;
        if (!on) { s.look.value.set(0, 0, 0, 0); continue; } const grow = t < .28 ? ease.outBack(t / .28) : 1 + (t - .28) * .12; s.pos.value.y += dt * 1.3;
        s.look.value.set(2.7 * grow, s.tilt * (1 + Math.max(0, .3 - t) * 3), 0, clamp((1 - t) / .22));
      }
    },
  };
}

// ---- lock-on reticles ------------------------------------------------------------------------------------------------------------
export function createTargets(ctx) {
  const { now } = ctx;
  const make = index => {
    // size, snap 0..1, alpha, age
    const pos = uniform(new THREE.Vector3()), tint = uniform(new THREE.Color()), look = uniform(new THREE.Vector4(2, 1, 0, 0)), q = vary('vec2', 'tgUV');
    const mat = fxMaterial({
      depthTest: false,
      vertex: Fn(() => {
        q.assign(quad.mul(1.45)); const vp = toView(pos).toVar(), s = max(look.x, vp.z.negate().mul(.06)).mul(look.y.oneMinus().mul(1.6).add(1));
        vp.xy.addAssign(quad.mul(1.45).mul(s)); return project(vp);
      })(),
      fragment: Fn(() => {
        const p = rot2(q, look.y.oneMinus().mul(2.4).add(now.mul(index ? -.7 : .7))).toVar(), r = length(p), a = p.y.atan(p.x),
          px = max(length(vec2(q.x.dFdx(), q.y.dFdy())).mul(.75), .006), line = (d, w) => smoothstep(w.add(px), w.sub(px), abs(d));
        let shape, gap, zone;                                                                        // mask, distance to its middle line, where it exists
        // tech: square brackets
        if (index) {
          const s = abs(p); gap = abs(max(s.x, s.y).sub(.98)); zone = select(min(s.x, s.y).greaterThan(.5), 1, 0); shape = line(gap, float(.075)).mul(zone);
        }
        else {                                                                                       // magic: three arcs with points
          const seg = abs(fract(a.div(TAU / 3)).sub(.5)), m = abs(fract(a.div(TAU / 3).add(.5)).sub(.5)).mul(TAU / 3); gap = abs(r.sub(1));
          zone = smoothstep(.4, .38, seg);
          shape = max(line(gap, float(.075)).mul(zone), smoothstep(px, px.negate(), max(abs(r.mul(sin(m))).sub(float(1.24).sub(r.mul(cos(m))).mul(.6)), float(.98).sub(r.mul(cos(m))))));
        }
        const dash = smoothstep(.12, .14, abs(fract(q.y.atan(q.x).div(TAU / 8).add(now.mul(index ? .25 : -.25))).sub(.5))),
          ring = line(r.sub(.72), float(.03)).mul(dash).mul(.8), dot4 = smoothstep(.09, .06, r), k = saturate(max(shape, max(ring, dot4))).toVar();
        const dark = smoothstep(.24, .06, gap).mul(zone).mul(.6);                                     // soft dark edge for bright skies
        const c = mix(tint.mul(1.15), vec3(1.6), look.w.mul(-6).exp().mul(.8));
        return mix(vec4(vec3(.012, .01, .03).mul(dark), dark), vec4(c, 1), k).mul(look.z);
      })(),
    });
    const m = fxMesh(quadGeometry(), mat, 55); m.visible = false; ctx.root.add(m); ctx.warmables.push(m);
    return { m, pos, tint, look, goal: new THREE.Vector3(), on: false };
  };
  const slots = [make(0), make(1)], BASE = ['#ff5cc0', '#22d4ff'];
  return {
    target(pos, color, index = 0, size = 1.7) {
      const s = slots[index]; if (!pos) { s.on = false; return; }
      if (!s.on || s.goal.distanceToSquared(pos) > 9) { s.look.value.y = 0; s.look.value.w = 0; if (!s.on) s.pos.value.copy(pos); } s.on = true; s.goal.copy(pos);
      s.tint.value.copy(toColor(color ?? BASE[index])); s.look.value.x = size;
    },
    update(dt) {
      for (const s of slots) {
        const v = s.look.value; v.y = damp(v.y, 1, 9, dt); v.z = damp(v.z, s.on ? 1 : 0, 16, dt); v.w += dt; s.m.visible = v.z > .01 || ctx.warm;
        const k = 1 - Math.exp(-(v.y < .8 ? 20 : 60) * dt); s.pos.value.lerp(s.goal, k);
      }
    },
  };
}

// ---- soap-bubble shield --------------------------------------------------------------------------------------------------------------
export function createShields(ctx, particles) {
  // radius, show, hue, seed
  const { now } = ctx, geo = new THREE.IcosahedronGeometry(1, 12),
    k = uniform(new THREE.Vector4()).onObjectUpdate(({ object }, self) => self.value.copy(object.userData.look));
  const N = vary('vec3', 'shN'), V = vary('vec3', 'shV'), L = vary('vec3', 'shL');
  const vertex = Fn(() => {
    const p = positionGeometry, wob = sin(p.y.mul(3).add(now.mul(2.6)).add(k.w)).mul(.022).add(sin(p.x.mul(4).sub(now.mul(3.3))).mul(.018)),
      vp = toView(p.mul(k.x.mul(wob.add(1)))).toVar();
    N.assign(toViewDir(p)); L.assign(p); V.assign(vp.negate()); return project(vp);
  })();
  const fragment = Fn(() => {
    const n = normalize(N), v = normalize(V), nv = abs(dot(n, v)).toVar(), rim = pow(nv.oneMinus(), 2.2).toVar(),
      w = texture3D(ctx.noise, L.mul(.28).add(vec3(now.mul(.03), now.mul(-.06), k.w)), int(0)).toVar(),
      w2 = texture3D(ctx.noise, L.mul(.5).add(w.rbr.mul(.35)), int(0)).toVar();
    // thin-film colours: the film gets thicker towards the bottom and swirls
    const film = hue(k.z.add(nv.oneMinus().mul(1.15)).add(w2.r.mul(.95)).add(L.y.mul(.2))).mul(1.1).add(.12),
      sun = normalize(THREE.TSL.cameraViewMatrix.mul(vec4(G.sunDir, 0)).xyz), h = normalize(sun.add(v));
    const spec = pow(saturate(dot(n, h)), 160).mul(4).add(pow(saturate(dot(n, normalize(vec3(-.45, .62, .65)))), 60).mul(1.1)).add(pow(saturate(dot(n, normalize(vec3(.5, -.55, .6)))), 90).mul(.5));
    const swirl = smoothstep(.42, .7, w2.g).mul(.16), a = saturate(rim.mul(.9).add(.025).add(swirl.mul(nv.oneMinus().mul(.8).add(.25)))),
      edge = smoothstep(.22, .06, nv);
    return vec4(film.mul(a.mul(1.25)).add(vec3(1.3).mul(edge.mul(.55))).add(vec3(spec)), saturate(a.mul(.75).add(edge.mul(.4)).add(spec.mul(.5)))).mul(k.y);
  })();
  const mat = fxMaterial({ vertex, fragment, side: THREE.FrontSide }), all = [], at = new THREE.Vector3();
  function shield(object, radius = 2) {
    const m = fxMesh(geo, mat, 26); m.visible = false; m.userData.look = new THREE.Vector4(radius, 0, .55, rand() * 6); object.add(m); ctx.warmables.push(m);
    const s = { m, radius, on: false, age: 9, h: .55 }; all.push(s);
    return { mesh: m, set(visible, h = s.h) {
      if (visible !== s.on) {
        s.on = visible; s.age = 0;
        if (!visible) {
          m.updateWorldMatrix(true, false); at.setFromMatrixPosition(m.matrixWorld); ctx.root.worldToLocal(at);
          particles.burst('bubble', at, { count: 22, speed: radius * 4, size: radius * .16 }); particles.burst('sparkle', at, { count: 16, speed: radius * 4.5 });
        }
      } s.h = h;
    },
      dispose() { m.removeFromParent(); all.splice(all.indexOf(s), 1); } };
  }
  return {
    shield, update(dt) {
      for (const s of all) {
        s.age += dt; const v = s.m.userData.look, t = s.age;
        if (s.on) {
          v.x = s.radius * (t < .7 ? .25 + .75 * ease.outElastic(Math.min(1, t / .7)) : 1); v.y = clamp(t * 8);
        } else { v.x = s.radius * (1 + t * 2.2); v.y = clamp(1 - t * 7); } v.z = s.h;
        s.m.visible = v.y > .01;
      }
    }
  };
}

// ---- danger zone --------------------------------------------------------------------------------------------------------------------------
// A round warning in the plane of the heroes: "something heavy lands here". k 0..1 fills it up until the hit.
export function createWarnLane(ctx) {
  const { now } = ctx, pos = uniform(new THREE.Vector3()), k = uniform(0), size = uniform(4.2), show = uniform(0), q = vary('vec2', 'wlUV'),
    near = vary('float', 'wlN');
  const vertex = Fn(() => {
    q.assign(quad.mul(1.12)); const v = toView(pos.add(vec3(quad.mul(1.12).mul(size), 0))).toVar(); near.assign(nearFade(v.z, 1, 4)); return project(v);
  })();
  const fragment = Fn(() => {
    const r = length(q).toVar(), a = q.y.atan(q.x), px = max(r.fwidth(), .004), band = (x, w) => smoothstep(w.add(px), w.sub(px), abs(x)),
      beat = sin(now.mul(k.mul(18).add(10))).mul(.25).add(.75);
    const rim = band(r.sub(1), float(.035)),
      stripes = smoothstep(.45, .55, abs(fract(a.div(TAU / 24).add(r.mul(1.2)).sub(now.mul(.8))).sub(.5)).mul(2)).mul(band(r.sub(.88), float(.07))),
      fill = smoothstep(px, px.negate(), r.sub(k.mul(.8))).mul(r.mul(.35).add(.12)), front = band(r.sub(k.mul(.8)), float(.018));
    const line = saturate(rim.add(stripes).add(front)).mul(beat), edge = band(r.sub(.94), float(.17)).mul(.35);
    return vec4(vec3(1.15, .035, .012).mul(line).add(vec3(.75, .02, .008).mul(fill)), saturate(line.add(fill).add(edge))).mul(show.mul(near));
  })();
  const m = fxMesh(quadGeometry(), fxMaterial({ vertex, fragment }), 13); m.visible = false; ctx.root.add(m); ctx.warmables.push(m); let on = false;
  return {
    set(visible, p, progress = 0, radius = 4.2) {
      on = visible; if (!visible || !p) return; pos.value.copy(p); k.value = clamp(progress); size.value = radius;
    }, update(dt) { show.value = damp(show.value, on ? 1 : 0, 18, dt); m.visible = show.value > .01; }, dispose() { m.removeFromParent(); }
  };
}

// ---- speed lines ------------------------------------------------------------------------------------------------------------------------
export function createSpeedLines(ctx) {
  const COUNT = 130, geo = quadGeometry(THREE.InstancedBufferGeometry), power = uniform(0), run = uniform(0), q = vary('vec2', 'slUV'), k = vary('float', 'slK');
  geo.instanceCount = COUNT;
  const vertex = Fn(() => {
    const i = float(instanceIndex), h = [3.1, 7.7, 11.3, 17.9].map(s => fract(sin(i.mul(s * 7.13).add(s)).mul(43758.5453))), a = h[0].mul(TAU),
      r = h[1].mul(h[1]).mul(17).add(6.5), span = 110, z = fract(h[2].add(run.div(span).mul(h[3].mul(.6).add(.8)))).mul(span).sub(92);
    const len = h[3].mul(6).add(4).mul(power.mul(.9).add(.35)), A = vec3(cos(a).mul(r), sin(a).mul(r.mul(.72)), z), B = A.sub(vec3(0, 0, len)); q.assign(quad);
    const zv = toView(A).z; k.assign(smoothstep(-90, -55, z).mul(nearFade(zv, 3, 15)).mul(h[3].mul(.5).add(.5)));
    return strip(A, B, quad, float(.05).add(power.mul(.05)));
  })();
  const fragment = Fn(() => {
    const m = smoothstep(1, .2, abs(q.x)).mul(smoothstep(1, 0, abs(q.y))).mul(k).mul(power);
    return vec4(mix(vec3(1.5, 1.6, 1.75), vec3(.55, .75, 1.3), G.night).mul(m), m.mul(.6));
  })();
  const mesh = fxMesh(geo, fxMaterial({ vertex, fragment }), 7); mesh.visible = false; ctx.root.add(mesh); ctx.warmables.push(mesh); let want = 0;
  return {
    speedLines(p) { want = clamp(p); }, update(dt) {
      power.value = damp(power.value, want, 6, dt); run.value += dt * (STREAM * 2 + power.value * 90); mesh.visible = power.value > .01 || ctx.warm;
    }
  };
}
