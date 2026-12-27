// The rendering pipeline. Every object in the scene goes through the same steps:
//
//   depth + normal + velocity + metal/roughness pre-pass
//     -> GTAO ambient occlusion and screen-space contact shadows, fed into the lighting itself
//   lit scene (PBR materials, HDRI image-based light, sun with soft shadow map, height fog)
//     -> screen-space reflections on glossy surfaces, on top of the HDRI reflections
//     -> volumetric sun shafts
//     -> temporal anti-aliasing (with temporal upscaling on slower machines)
//     -> velocity-based motion blur
//     -> bloom, lens dirt-free glow, impact flash and chroma split
//     -> ACES filmic tone mapping, colour grade, vignette, fine grain
//
// Quality tiers trade steps for speed. `auto` measures frame time and moves between them.
import * as THREE from '../vendor/three.js';
import { G, STAMP } from './lib/materials.js';
import { clamp, damp } from './lib/util.js';
const { pass, mrt, output, velocity, normalView, metalness, roughness, vec2, vec3, vec4, float, int, uniform, sample, screenUV, uv, packNormalToRGB, unpackRGBToNormal, builtinAOContext, builtinShadowContext, renderOutput, mix, smoothstep, length, dot, fract, sin, saturate, max, min, Fn, Loop, luminance, time, interleavedGradientNoise, screenCoordinate, texture, color, context, diffuseColor } = THREE.TSL;

export const TIERS = {
  //        res scale, shadow map, pre-pass effects,            blur taps         most pixels drawn (screens with more get a slightly softer picture)
  ultra:  { scale: 1,   shadow: 4096, ao: 1, contact: 1, ssr: 1, rays: 1, taa: 1, blur: 12, bloom: 1, dpr: 2, pixels: 6.0e6 },
  high:   { scale: .77, shadow: 2048, ao: 1, contact: 0, ssr: 1, rays: 0, taa: 1, blur: 8,  bloom: 1, dpr: 1.5, pixels: 2.6e6 },
  medium: { scale: .67, shadow: 2048, ao: 1, contact: 0, ssr: 0, rays: 0, taa: 1, blur: 6,  bloom: 1, dpr: 1.25, pixels: 1.9e6 },
  low:    { scale: .8,  shadow: 1024, ao: 0, contact: 0, ssr: 0, rays: 0, taa: 0, blur: 0,  bloom: 1, dpr: 1, pixels: 1.4e6 },
};
const ORDER = ['low', 'medium', 'high', 'ultra'], SIZES = [1, .86, .74, .63];   // SIZES: steps of the picture size while the tier stays
// Split screen draws everything twice, so each view gives up its most expensive steps.
const splitTier = t => ({ ...t, scale: t.scale * .86, rays: 0, ssr: t.shadow > 2048 ? 1 : 0, contact: t.shadow > 2048 ? 1 : 0, blur: Math.min(t.blur, 6), dpr: Math.min(t.dpr, 1.5) });

// Firefox refuses shader code that calculates with bare numbers only, such as mix( 0.62, 0.1, pow( 0.0, 0.75 ) ). With the type written behind them (0.62f) it works everywhere.
const plain = THREE.NodeBuilder.prototype.generateConst;
THREE.NodeBuilder.prototype.generateConst = function (type, value = null) { const s = plain.call(this, type, value); return type === 'float' && this.renderer.backend.isWebGPUBackend && /^-?[\d.]+(e[+-]?\d+)?$/i.test(s) ? s + 'f' : s; };

// Programs take most of the loading time, so they contain only what they draw. The pre-pass writes normals, movement and metalness: it needs
// no light, no fog, no varnish, and no colour unless a material has holes in it. The same goes for shadows, which are only a depth.
const inPre = b => !!b.renderer.getMRT()?.outputNodes.velocity, solid = m => !m.alphaTest && !m.alphaTestNode && !m.maskNode && !m.alphaHash;
{
  const N = THREE.NodeMaterial.prototype, skip = (proto, name, bare, when = inPre) => { const full = proto[name]; proto[name] = function (b, ...rest) { return when(b, this) ? bare.call(this, b, ...rest) : full.call(this, b, ...rest); }; };
  skip(N, 'setupLighting', () => vec3(0)); skip(N, 'setupOutput', (b, out) => out); skip(N, 'setupAmbientOcclusion', () => {}, (b, m) => inPre(b) || m.name === 'ShadowMaterial'); skip(N, 'setupDiffuseColor', () => { diffuseColor.assign(vec4(0, 0, 0, 1)); }, (b, m) => inPre(b) && solid(m));
  skip(THREE.MeshPhysicalNodeMaterial.prototype, 'setupVariants', THREE.MeshStandardNodeMaterial.prototype.setupVariants);
  // Shadows are the same for every view. Drawn with the context of one view, their programs would be thrown away and made again whenever the number of players changes.
  const S = THREE.ShadowNode.prototype, cast = S.updateShadow, none = context({}); S.updateShadow = function (frame) { const r = frame.renderer, was = r.contextNode; r.contextNode = none; try { cast.call(this, frame); } finally { r.contextNode = was; } };
}

// Every skeleton gets room for 48 bones. Their number is part of a program's text, so without this every figure would need its own set of programs.
{
  const K = THREE.Skeleton.prototype, init = K.init, spare = new THREE.Bone(), unit = new THREE.Matrix4(), m = new THREE.Matrix4(), ROOM = 48;
  K.init = function () {
    init.call(this); const n = this.used = this.bones.length, more = Math.max(0, ROOM - n); if (!more) return;
    this.bones = [...this.bones, ...Array(more).fill(spare)]; this.boneInverses = [...this.boneInverses, ...Array(more).fill(unit)]; const all = new Float32Array(ROOM * 16); for (let i = n; i < ROOM; i++) unit.toArray(all, i * 16); this.boneMatrices = all;
  };
  K.update = function () { const n = this.used; for (let i = 0; i < n; i++) m.multiplyMatrices(this.bones[i]?.matrixWorld ?? unit, this.boneInverses[i]).toArray(this.boneMatrices, i * 16); if (this.boneTexture) this.boneTexture.needsUpdate = true; };
}

// three.js remembers each object's last matrix per draw, which breaks object motion vectors when two views
// are drawn in one frame. Keep our own record, advanced once per frame.
let tick = 0; const moves = new WeakMap();
const baseUpdate = THREE.VelocityNode.prototype.update;
THREE.VelocityNode.prototype.update = function (frame) {
  baseUpdate.call(this, frame); const o = frame.object; let r = moves.get(o);
  if (!r) moves.set(o, r = { prev: o.matrixWorld.clone(), cur: o.matrixWorld.clone(), tick });
  if (r.tick !== tick) { r.prev.copy(tick - r.tick > 2 ? o.matrixWorld : r.cur); r.cur.copy(o.matrixWorld); r.tick = tick; }
  // A skinned mesh is placed by its bones, and its shader takes the mesh's own place out again with today's matrix, so the matrix put back must be today's too
  this.previousModelWorldMatrix.value.copy(o.isSkinnedMesh && o.bindMode === THREE.AttachedBindMode ? o.matrixWorld : r.prev);
};

export async function createEngine({ canvas, quality = 'high', auto = true, forceWebGL = false, dpr = null } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
  const casts = renderer._getShadowNodes; renderer._getShadowNodes = function (m) { const c = casts.call(this, m); if (solid(m) && !m.castShadowNode && !m.maskShadowNode) c.colorNode = null; return c; };
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  await renderer.init();
  const webgpu = !!renderer.backend.isWebGPUBackend;
  // While the game loads, the graphics card builds many programs side by side. Whatever has none yet is left out of the picture.
  // A program that is thrown away while it is still being built (three.js does that now and then) goes only once it is finished, because WebGL 2 would wait for it for ever.
  let jobs = null; const back = renderer.backend, make = back.createRenderPipeline, scrap = back.destroyPipeline, busy = new Map();
  back.createRenderPipeline = function (o, list = null) {
    if (list || !jobs) return make.call(this, o, list); const own = [], p = o.pipeline; make.call(this, o, own); if (own.length) { const job = own[0].then(() => { busy.delete(p); }); busy.set(p, job); jobs.push(job); }
  };
  back.destroyPipeline = function (p) { const job = busy.get(p); if (job) job.then(() => scrap.call(this, p)); else scrap.call(this, p); };

  const scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = false;      // render() places everything once per picture; three.js would do it again for every pass
  // three.js uploads every changed value of an object by itself, ten to fifteen small writes each. One write per object is much cheaper.
  const B = renderer.backend, put = B.updateBinding; B.updateBinding = function (b) {
    if (b.isNodeUniformsGroup) { let P = b; while (!Object.hasOwn(P, 'addUniformUpdateRange')) P = Object.getPrototypeOf(P); P.addUniformUpdateRange = () => {}; b.clearUpdateRanges(); delete B.updateBinding; }
    return put.call(this, b);
  };
  // Two views: solo uses the first one full screen; split screen gives each hero one.
  const newCamera = () => new THREE.PerspectiveCamera(60, 16 / 9, .3, 1600);
  const views = [{ camera: newCamera(), canvas, target: renderer.getCanvasTarget?.() }, { camera: newCamera(), canvas: null, target: null }];
  const camera = views[0].camera; let split = false;
  const sun = new THREE.DirectionalLight('#fff2dc', 4); sun.castShadow = true;
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .06; sun.shadow.radius = 3; sun.shadow.intensity = 1;
  Object.assign(sun.shadow.camera, { near: 1, far: 260, left: -46, right: 46, top: 46, bottom: -46 });
  scene.add(sun, sun.target);

  // Live controls for the look. The game animates these.
  const post = {
    flash: uniform(0), flashColor: uniform(new THREE.Color(1, 1, 1)), chroma: uniform(0), blur: uniform(1),
    vignette: uniform(.32), bloom: uniform(.32), saturation: uniform(1.12), contrast: uniform(1.04),
    lift: uniform(new THREE.Color(0, 0, 0)), tint: uniform(new THREE.Color(1, 1, 1)), grain: uniform(.018), fade: uniform(0),
  };
  const blurScale = uniform(1);
  const sluggish = !webgpu || /firefox/i.test(navigator.userAgent); let tier, name; const kept = new Map(), preMRT = [], stamped = new THREE.Layers(); stamped.enable(STAMP);         // finished pipelines are kept, so switching between one and two players is instant

  function build(q) {
    name = q; tier = split ? splitTier(TIERS[q]) : { ...TIERS[q] };
    sun.shadow.mapSize.set(tier.shadow, tier.shadow);
    for (const [k, list] of kept) if (k.split(':')[0] !== q) { for (const b of list) { b.passes.forEach(p => p.dispose?.()); b.pipeline.dispose(); } kept.delete(k); }
    const key = q + ':' + split; if (!kept.has(key)) kept.set(key, views.slice(0, split ? 2 : 1).map(v => { v.passes = []; buildView(v); return { passes: v.passes, pipeline: v.pipeline }; }));
    kept.get(key).forEach((b, i) => Object.assign(views[i], b)); api.tier = name; api.settings = tier; acc = n = 0; settle = 1500;
  }
  function buildView(view) {
    const { camera, passes } = view, pipeline = view.pipeline = new THREE.RenderPipeline(renderer); pipeline.outputColorTransform = false;
    const main = pass(scene, camera); passes.push(main); main.setResolutionScale(tier.scale); main.setMRT(mrt({ output }));   // its own MRT per view: without it both views share, and rebuild, one set of shaders
    let img, vel, depth;
    if (tier.taa) {
      const pre = pass(scene, camera); passes.push(pre); pre.setResolutionScale(tier.scale); pre.transparent = false; pre.setLayers(stamped);
      // Split screen draws the metalness too, unused, because then it needs no programs of its own for this pass
      const metal = TIERS[name].ssr;
      pre.setMRT(preMRT[+!!metal] ??= mrt({ output: packNormalToRGB(normalView), velocity, ...(metal ? { metalrough: vec2(metalness, roughness) } : {}) }));
      pre.getTexture('output').type = THREE.UnsignedByteType; if (metal) pre.getTexture('metalrough').type = THREE.UnsignedByteType;
      const nrm = sample(u => unpackRGBToNormal(pre.getTextureNode().sample(u)));
      depth = pre.getTextureNode('depth'); vel = pre.getTextureNode('velocity');
      let ctx = null; const join = c => { ctx = ctx ? ctx.context ? { ...ctx, ...c } : c : c; };
      if (tier.ao) { const a = ao_(depth, nrm, camera); passes.push(a); join(builtinAOContext(a.getTextureNode().sample(screenUV).r)); }
      if (tier.contact) {
        const c = once(THREE.sss(depth, camera, sun)); c.maxDistance.value = .7; c.thickness.value = .12; c.quality.value = .35; c.useTemporalFiltering = true; c.resolutionScale = .5; passes.push(c);
        const sh = builtinShadowContext(c.getTextureNode().sample(screenUV).r, sun);
        main.contextNode = ctx ? sh.context ? context({ ...ctx.value, ...sh.value }) : sh : sh;
      } else if (ctx) main.contextNode = ctx;

      let lit = main.getTextureNode();
      if (tier.ssr) {
        const mr = pre.getTextureNode('metalrough');
        const r = once(THREE.ssr(lit, depth, nrm, { metalnessNode: mr.r, roughnessNode: mr.g, reflectNonMetals: true, camera }));
        r.maxDistance.value = 60; r.thickness.value = 1.2; r.quality.value = .35; r.intensity.value = .7; r.resolutionScale = .5; r.maxLuminance.value = 6; passes.push(r);
        lit = lit.add(vec4(r.rgb, 0));
      }
      if (tier.rays) {
        const g = once(THREE.godrays(depth, camera, sun)); g.raymarchSteps.value = 32; g.density.value = .35; g.maxDensity.value = .45; g.resolutionScale = .5; passes.push(g);
        lit = lit.add(vec4(vec3(G.sunColor).mul(g.getTextureNode().sample(screenUV).r.mul(.16)), 0));
      }
      const taa = tier.scale < 1 ? THREE.taau(lit, depth, vel, camera) : THREE.traa(lit, depth, vel, camera);
      taa.useSubpixelCorrection = false; passes.push(taa); img = taa;
    } else {
      img = main.getTextureNode();
    }

    // Motion blur along each pixel's own velocity, with a jittered start so few taps look smooth.
    let c = img.rgb;
    if (tier.blur) {
      const src = img.getTextureNode ? img.getTextureNode() : img;
      c = Fn(() => {
        const v = vel.sample(screenUV).xy.mul(vec2(.5, -.5)).mul(blurScale).mul(post.blur).toVar(), len = length(v).toVar();
        v.mulAssign(min(float(1), float(.035).div(max(len, 1e-5))));
        const j = interleavedGradientNoise(screenCoordinate.xy).sub(.5), sum = vec3(0).toVar();
        Loop({ start: int(0), end: int(tier.blur), type: 'int' }, ({ i }) => { sum.addAssign(src.sample(screenUV.add(v.mul(float(i).add(j).add(.5).div(tier.blur).sub(.5)))).rgb); });
        return sum.div(tier.blur);
      })();
    }
    const glowIn = vec4(min(c, vec3(24)), 1), bl = THREE.bloom(glowIn, 1, .55, 1.25); passes.push(bl);
    const out = Fn(() => {
      const d = screenUV.sub(.5).toVar(), r2 = dot(d, d);
      const hdr = c.add(bl.rgb.mul(post.bloom)).toVar();
      hdr.assign(mix(hdr, vec3(post.flashColor).mul(3), post.flash.mul(smoothstep(.75, 0, r2.mul(1.2)).mul(.7).add(.3))));
      hdr.mulAssign(vec3(post.tint));
      const ldr = renderOutput(vec4(hdr, 1), THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace).rgb.toVar();
      ldr.assign(mix(vec3(luminance(ldr)), ldr, post.saturation));
      ldr.assign(ldr.sub(.5).mul(post.contrast).add(.5).add(vec3(post.lift).mul(ldr.oneMinus())));
      ldr.mulAssign(float(1).sub(smoothstep(.12, .62, r2).mul(post.vignette)));
      ldr.addAssign(interleavedGradientNoise(screenCoordinate.xy.add(fract(time.mul(7.13)).mul(97))).sub(.5).mul(post.grain));
      return vec4(mix(saturate(ldr), vec3(0), post.fade), 1);
    })();
    pipeline.outputNode = out;
  }
  // The program of an effect is made once. Left alone, three.js makes that of the ambient occlusion again for every material that is lit with it, over eighty times in all.
  const once = node => { const make = node.setup; let done; node.setup = function (b) { return done ??= make.call(this, b); }; return node; };
  const ao_ = (depth, nrm, camera) => { const a = once(THREE.ao(depth, nrm, camera)); a.radius.value = .9; a.thickness.value = 1; a.scale.value = 1.25; a.samples.value = 8; a.resolutionScale = .5; a.useTemporalFiltering = true; return a; };

  let w = 0, h = 0, copy = null, size = 0;
  // Split screen uses two canvases side by side. WebGPU can draw to both; WebGL2 draws the left view first and copies it across.
  function resize(W = innerWidth, H = innerHeight) {
    w = W; h = H; const ratio = (dpr ?? Math.min(devicePixelRatio || 1, tier.dpr, Math.sqrt(tier.pixels / (w * h)))) * SIZES[size], vw = split ? Math.floor(w / 2) : w;
    views.forEach((v, i) => {
      if (!v.canvas || (i && !split)) { if (v.canvas) v.canvas.style.display = 'none'; return; }
      v.camera.aspect = vw / h; v.camera.updateProjectionMatrix();
      const right = webgpu ? i === 1 : i === 0; Object.assign(v.canvas.style, { display: 'block', position: 'absolute', top: 0, left: split && right ? w - vw + 'px' : 0, width: vw + 'px', height: h + 'px' });
      if (!webgpu && i) { v.canvas.width = Math.round(vw * ratio); v.canvas.height = Math.round(h * ratio); return; }
      if (webgpu) renderer.setCanvasTarget(v.target);
      renderer.setPixelRatio(ratio); renderer.setSize(vw, h, false);
    });
    if (webgpu) renderer.setCanvasTarget(views[0].target); api.onresize?.(w, h);
  }
  function setSplit(on) {
    if (on === split) return; split = on; test = first = soft = sure = mute = 0; proven = false; if (on && autoOn) size = Math.max(size, fit);
    if (on && !views[1].canvas) { const c = views[1].canvas = document.createElement('canvas'); canvas.after(c); if (webgpu) views[1].target = new THREE.CanvasTarget(c); else copy = c.getContext('2d'); }
    build(name); resize(w || innerWidth, h || innerHeight);
  }

  // Follow the action with the shadow map, snapped to texels so edges do not crawl.
  const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
  function aimSun(center, dir) {
    const cam = sun.shadow.camera, texel = (cam.right - cam.left) / sun.shadow.mapSize.x;
    _f.copy(dir).normalize(); _r.set(0, 1, 0).cross(_f).normalize(); _u.crossVectors(_f, _r);
    const a = Math.round(center.dot(_r) / texel) * texel, b = Math.round(center.dot(_u) / texel) * texel, c = center.dot(_f);
    sun.target.position.set(0, 0, 0).addScaledVector(_r, a).addScaledVector(_u, b).addScaledVector(_f, c);
    sun.position.copy(sun.target.position).addScaledVector(_f, 130); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
    G.sunDir.value.copy(_f); G.sunColor.value.copy(sun.color);
  }

  // Automatic quality. The picture size follows the speed within about a second, in small steps that need no new shaders,
  // so a computer that is busy with something else for a while just gets a softer picture.
  // A lower tier needs new shaders, and building them stops the game for up to three seconds. So it has to be worth it and it has to wait:
  // when the smallest picture is still too slow, the full size is tried for a moment. If that is hardly slower, the graphics card is not what
  // is slow and nothing here can help. If it is, the lower tier is due at the start of the next flight, or at once when the game is really slow.
  // The aim is every frame in time: some frames shown twice (50 to 56 a second) already make the picture smaller. A 50 Hz television is steady at 20 ms and counts as fluent.
  const LAST = SIZES.length - 1, AWFUL = sluggish ? 40 : 28; let acc = 0, n = 0, missed = 0, autoOn = auto, settle = 0, slow = 0, late = 0, calm = 0, wait = 5000, grown = Infinity, first = 0, soft = 0, mute = 0;
  let test = 0, proven = false, awful = 0; const due = new Set();   // test: the time of the smallest picture while the full size is tried. due: true for split screen, false for solo
  let other = 0, sure = 0, rest = 60000; const fell = {};      // other: the time per picture when something else than the graphics card was slow, believed for `sure` ms
  let fit = 0;                                                 // the picture size that split screen needed last time
  function setSize(i) { size = i; resize(w, h); settle = 350; acc = n = missed = late = calm = 0; if (split) fit = i; }
  function drop() { fell[name] = (fell[name] ?? 0) + 1; const q = ORDER[ORDER.indexOf(name) - 1]; due.clear(); proven = false; first = soft = awful = 0; size = 1; setQuality(q); }
  function govern(ms) {
    if (!autoOn || document.hidden || !ms) return; if (settle > 0) { settle -= Math.min(ms, 250); return; } grown += ms; mute -= ms; sure -= ms;
    if (ms > 250) { if (++slow < 3) return; } else slow = 0; acc += Math.min(ms, 1000); n++; if (ms > 24) missed++; if (acc < 500) return;
    const avg = acc / n, some = avg > 17.8 && missed > 1 && mute <= 0; acc = n = missed = 0;
    if (test) {
      const small = test; test = 0; if (avg > small * 1.12) { setSize(LAST); proven = true; return; }
      other = Math.max(avg, small); mute = sure = rest; rest = Math.min(rest * 2, 480000); first = soft = 0; return;
    }
    if (sure > 0 && avg < other * 1.3) return;
    if (avg > 21 || some) {
      calm = 0; if ((late += avg > 30 ? 4 : avg > 21 ? 2 : 1) < 4) return; late = 0;
      if (grown < 6000) { wait = Math.min(wait * 2, 80000); grown = Infinity; }          // the bigger picture was too much: wait longer before the next try
      if (avg > 21) first ||= avg; else soft ||= avg;
      if (size < LAST) setSize(Math.min(LAST, size + (avg > 32 ? 2 : 1)));
      else if (avg < 21) { if (avg > soft * .97) { mute = 90000; setSize(0); } soft = 0; }           // a smaller picture did not help, so give it back
      else if (!proven && avg > first * .7) { setSize(0); test = avg; }
      else if (name !== 'low') { due.add(split); proven = true; awful = avg > AWFUL ? awful + 1 : 0; if (!api.flying || awful > 5) drop(); }
    } else { late = Math.max(0, late - 1); if (size && (calm += 500) > wait) { setSize(size - 1); grown = 0; due.delete(split); proven = false; } if (!size) first = soft = 0; awful = 0; }
  }
  function setQuality(q) {
    if (q === 'auto') { autoOn = true; first = soft = mute = acc = n = calm = late = test = awful = sure = size = 0; due.clear(); proven = false; wait = 5000; rest = 60000; q = 'high'; } else if (!autoOn) size = 0;
    if (q !== name) { build(q); api.onquality?.(q); } resize(w, h);
  }

  let t = 0;
  const api = {
    renderer, scene, camera, views, sun, post, G, webgpu, tier: quality, settings: null, flying: false, resize, aimSun, setQuality, setSplit, govern,
    get split() { return split; }, get size() { return SIZES[size]; },
    // Between flights: the lower tier that is due, or one up again if the picture has been fluent (not when that was too much twice)
    renew(two = split) { const up = ORDER[ORDER.indexOf(name) + 1]; if (!autoOn) return; if (due.has(two)) drop(); else if (!size && !late && sure <= 0 && up && up !== 'ultra' && !(fell[up] > 1)) setQuality(up); },
    get auto() { return autoOn; }, set auto(v) { autoOn = v; },
    // One picture for the loading screen. It counts as a frame of its own, and it is done when the graphics card is done with it.
    // With a list, the programs it needs are only ordered: the list gets a promise for each of them, and there is nothing to wait for here.
    async draw(list = null) {
      jobs = list; renderer._nodes.nodeFrame.update(); try { api.render(1 / 60, 16); } finally { jobs = null; }
      if (webgpu && !list) await Promise.race([renderer.backend.device.queue.onSubmittedWorkDone(), new Promise(done => setTimeout(done, 30000))]);
    },
    // dt: game seconds (for time), real: wall-clock milliseconds since the last frame (for quality control)
    render(dt, real = 16) {
      govern(real); scene.updateMatrixWorld(); t += dt; G.time.value = t; blurScale.value = clamp(.34 * (1 / 60) / Math.max(dt, 1 / 240), 0, 2);
      tick++; sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
      if (!split) views[0].pipeline.render();
      else if (webgpu) { for (const v of views) { renderer.setCanvasTarget(v.target); v.pipeline.render(); } renderer.setCanvasTarget(views[0].target); }
      else { views[0].pipeline.render(); copy.drawImage(canvas, 0, 0, views[1].canvas.width, views[1].canvas.height); views[1].pipeline.render(); }
    },
  };
  build(quality);
  return api;
}

// Load a sky photograph stored as a tone-safe PNG pair (see tools/hdri.py): top half = colour, bottom half = exponent.
export async function loadHDRI(url) {
  const file = url.startsWith('data:') ? new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))], { type: 'image/png' }) : await (await fetch(url)).blob();
  const b = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const W = b.width, H = b.height / 2, c = document.createElement('canvas'); c.width = W; c.height = H * 2; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0);
  const d = x.getImageData(0, 0, W, H * 2).data, out = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat, one = half(1), off = W * H * 4;
  for (let i = 0; i < W * H; i++) { const e = 2 ** (d[off + i * 4] - 136); for (let k = 0; k < 3; k++) out[i * 4 + k] = half(Math.min(60000, d[i * 4 + k] * e)); out[i * 4 + 3] = one; }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = true; t.needsUpdate = true; return t;
}
