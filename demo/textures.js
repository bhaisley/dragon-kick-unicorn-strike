// Material bench for the maps from tools/bake_textures.py.
//   &view=all          every pbr kind on a sphere and a sculpted shape (default); &page=0..2 shows six kinds larger
//   &view=<kind>       one kind close up: sphere, sculpted shape and a flat slab with the map tiled 2 x 2
//   &view=game         hero-sized shapes seen from the chase camera
//   &turn=<radians>    turn the shapes
import { Sculpt } from '../src/lib/sculpt.js';
import { pbr } from '../src/lib/materials.js';
import { canvasTexture } from '../src/lib/util.js';

// kind: [colour, shape, size of the real object in metres / 1 m, tiles per metre (for the slab)]
const KINDS = {
  hide: ['#d6d2d8', 'beast', 1, 1.6], scales: ['#c2202a', 'beast', 1, 1.5], membrane: ['#e0692c', 'beast', 1, 1.2],
  skin: ['#e8b08c', 'beast', .5, 3], hair: ['#4a2c1e', 'beast', .6, 1.5], fabric: ['#d9d9e0', 'beast', .5, 3],
  leather: ['#7a4526', 'beast', .6, 2], feather: ['#f0a8cc', 'beast', .8, 1.2], rubber: ['#33363d', 'gadget', .6, 3],
  metal: ['#a3adba', 'gadget', .8, .8], panel: ['#7e8a9c', 'gadget', 2.4, .35], paint: ['#2f6fd8', 'gadget', .8, .8],
  plastic: ['#f2c530', 'gadget', .6, 2], gold: ['#ffc24a', 'gadget', .6, 1], crystal: ['#7cc8ff', 'crystal', 1.6, .5],
  rock: ['#c0683c', 'cliff', 9, .11], grass: ['#5c9a34', 'cliff', 3.5, .3], bark: ['#7a5638', 'cliff', 1.2, .8],
};

const sculpts = {
  // A small dragon-like body: long along z, with neck, legs and tail, so the grain direction can be judged.
  beast(k) {
    k.limb('root', [0, 0, -.3], [0, .02, .35], .3, .26); k.limb('root', [0, .12, -.4], [0, .5, -.72], .17, .12); k.ball('root', [0, .56, -.84], [.13, .13, .2]);
    k.tube('root', [[0, 0, .5, .17], [.06, -.02, .85, .1], [.22, .1, 1.15, .05]]);
    k.mirror(x => { k.limb('root', [.17 * x, -.12, -.35], [.22 * x, -.55, -.42], .12, .07); k.limb('root', [.17 * x, -.12, .35], [.22 * x, -.55, .3], .13, .07); });
  },
  // Rounded machine parts with flats, bevels and a hole.
  gadget(k) {
    k.box('root', [0, 0, 0], [.42, .34, .55], .07, { k: .02 }); k.box('root', [0, .36, .1], [.3, .1, .36], .05, { k: .02 }); k.limb('root', [.45, -.02, -.45], [.45, -.02, .45], .16, .16, { k: .03 });
    k.limb('root', [-.45, -.02, -.45], [-.45, -.02, .45], .16, .16, { k: .03 }); k.ring('root', [0, 0, -.56], [0, 0, 1], .2, .05, { k: .02 }); k.cut.ball('root', [0, 0, -.7], .24);
  },
  cliff(k) {
    k.box('root', [0, -.1, 0], [.62, .5, .45], .1); k.box('root', [-.3, .1, .25], [.3, .55, .3], .08, { rot: [0, .5, .05] }); k.box('root', [.45, -.3, .3], [.3, .3, .3], .1, { rot: [.1, -.4, 0] });
  },
};

export default async stage => {
  const { THREE, scene, params } = stage, view = params.get('view') ?? 'all', turn = +(params.get('turn') ?? 0), movers = [];
  const cache = {}, size = (g, s) => g.clone().scale(s, s, s);
  function shape(name, s, res) {
    if (name === 'crystal') return size(new THREE.CylinderGeometry(.02, .32, 1.3, 6, 1).toNonIndexed(), s);
    if (!cache[name]) { const k = new Sculpt({ res: res ?? .03, blend: .1 }).bone('root', null); sculpts[name](k); cache[name] = k.buildStatic(pbr('skin')).geometry; }
    return size(cache[name], s);
  }
  function add(geometry, material, x, y, z, ry = 0) {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m;
  }
  function label(text, x, y, z, s = 1) {
    const map = canvasTexture(256, (c, n) => { c.fillStyle = '#101820'; c.font = 'bold 52px sans-serif'; c.textAlign = 'center'; c.fillText(text, n / 2, 60); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicNodeMaterial({ map, transparent: true, fog: false, toneMapped: false })); m.position.set(x, y - s * .5, z); scene.add(m);
  }

  if (view === 'game') {
    // Two mounts and their riders' materials at the distance and lens of the real chase camera.
    const y = -.6;
    movers.push(add(shape('beast', 1.7), pbr('hide', { color: '#d9d6dc' }), -3.4, y, 0), add(shape('beast', 1.7), pbr('scales', { color: '#c2202a' }), 3.4, y, 0));
    add(new THREE.PlaneGeometry(2.6, 1.5, 8, 4).rotateX(-1.2), pbr('membrane', { color: '#e0692c', side: THREE.DoubleSide }), 5.7, y + .6, 0, -.2);
    add(new THREE.PlaneGeometry(2.6, 1.5, 8, 4).rotateX(-1.2), pbr('feather', { color: '#f0a8cc', side: THREE.DoubleSide }), -5.7, y + .6, 0, .2);
    [-3.4, 3.4].forEach(x => { add(new THREE.CapsuleGeometry(.26, .5, 8, 24), pbr('fabric', { color: '#d9d9e0' }), x, y + 1, 0); add(new THREE.SphereGeometry(.3, 32, 24), pbr('hair', { color: '#4a2c1e' }), x, y + 1.75, 0); });
    add(shape('gadget', 1.2), pbr('panel', { color: '#7e8a9c' }), 0, 2.5, -14, .5); add(shape('gadget', 1.2), pbr('paint', { color: '#d83a3a' }), 4, 3, -14, -.5); add(shape('gadget', 1.2), pbr('metal', { color: '#a3adba' }), -4, 3, -14, .8);
    add(shape('cliff', 16), pbr('rock', { color: '#c0683c' }), -26, 0, -40); add(shape('cliff', 16), pbr('rock', { color: '#c0683c' }), 27, 0, -45, 2); add(shape('gadget', 9), pbr('panel', { color: '#8d97a8' }), 5, 8, -50, .4);
    stage.look(0, 1.5, 13, 0, 1, 0, 60);
  } else if (KINDS[view]) {
    const [color, form, s, tiles] = KINDS[view], m = pbr(view, { color }), slab = 2 / tiles, k = 1.9 * s / slab;
    movers.push(add(shape(form, s, .02), m, .1 * s, .05 * s, 0, .6), add(size(new THREE.SphereGeometry(.5, 64, 48), s), m, -1.35 * s, 0, 0));
    // The slab shows two tiles each way, whatever their real size, to check the seams.
    add(new THREE.PlaneGeometry(1.9 * s, 1.9 * s), pbr(view, { color, scale: 1 / k }), 1.75 * s, .1 * s, -.4 * s, -.15);
    stage.look(.2 * s, .7 * s, 4.1 * s, .15 * s, .02 * s, 0, 40);
  } else {
    const names = Object.keys(KINDS), page = params.has('page') ? +params.get('page') : null, list = page == null ? names : names.slice(page * 6, page * 6 + 6), cols = page == null ? 6 : 3;
    list.forEach((name, i) => {
      const [color, form, s] = KINDS[name], x = (i % cols - (cols - 1) / 2) * 2.5, y = (Math.floor((list.length - 1) / cols) / 2 - Math.floor(i / cols)) * 1.9, m = pbr(name, { color, scale: s });
      movers.push(add(shape(form, .85), m, x + .45, y + .1, 0, .7)); add(new THREE.SphereGeometry(.44, 48, 32), m, x - .6, y, .1); label(name, x, y - .5, .5, 1.1);
    });
    stage.look(0, .5, page == null ? 15.8 : 7.4, 0, -.1, 0, page == null ? 32 : 36);
  }
  movers.forEach(m => { m.rotation.y += turn; });
  return { update() {} };
};
