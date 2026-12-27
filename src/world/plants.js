// Trees, bushes, grass and flowers: clusters of leaf cards with round, soft shading. One picture and one material for all.
import * as THREE from '../../vendor/three.js';
import { G } from '../lib/materials.js';
import { rng, TAU } from '../lib/util.js';
import { U, landLeaf, snowy } from './look.js';
import { noiseTexture } from './noise.js';
const { texture, uv, vec3, vec4, mix, saturate, dot, pow, normalize, positionWorld, normalView, normalWorldGeometry, cameraPosition, vertexColor, faceDirection } = THREE.TSL;

// Atlas, 4 x 2 cells: leaves, blossom, needles, grass / flowers, fern, vine, solid.
const CELL = 256, at = i => [(i % 4) * CELL, Math.floor(i / 4) * CELL];
function atlas() {
  const r = rng(21), c = document.createElement('canvas'); c.width = CELL * 4; c.height = CELL * 2; const x = c.getContext('2d');
  const cell = (i, fn) => { x.save(); const [a, b] = at(i); x.beginPath(); x.rect(a + 2, b + 2, CELL - 4, CELL - 4); x.clip(); x.translate(a + CELL / 2, b + CELL / 2); fn(); x.restore(); };
  const grey = v => { const g = Math.round(255 * v); return `rgb(${g},${g},${g})`; };
  const leaf = (px, py, a, l, w, v) => {
    x.save();
    x.translate(px, py);
    x.rotate(a);
    x.fillStyle = grey(v);
    x.beginPath();
    x.moveTo(0, 0);
    x.quadraticCurveTo(w, -l * .45, 0, -l);
    x.quadraticCurveTo(-w, -l * .45, 0, 0);
    x.fill();
    x.strokeStyle = grey(v * .72);
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(0, -l * .8);
    x.stroke();
    x.restore();
  };
  cell(0, () => {
    for (let k = 0; k < 190; k++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 96 * (.8 + .2 * Math.sin(a * 5)), t = k / 190;
      leaf(Math.cos(a) * d, Math.sin(a) * d, a + Math.PI / 2 + r.range(-.9, .9), r.range(22, 34), r.range(8, 12), .45 + .5 * t * r.range(.8, 1.1));
    }
  });
  // Blossom: loose bunches of five-petalled flowers with gaps between them
  cell(1, () => {
    const bunch = Array.from({ length: 11 }, (_, i) => {
      const a = i * 2.4 + r(), d = i ? r.range(38, 88) : 0;
      return [Math.cos(a) * d, Math.sin(a) * d, r.range(20, 32)];
    });
    for (const [bx, by] of bunch) {
      x.strokeStyle = grey(.3);
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(0, 0);
      x.quadraticCurveTo(bx * .4, by * .7, bx, by);
      x.stroke();
    }
    for (let k = 0; k < 210; k++) { const t = k / 210, [bx, by, br] = bunch[k % 11], a = r() * TAU, d = Math.sqrt(r()) * br, X = bx + Math.cos(a) * d, Y = by + Math.sin(a) * d, q = r() * TAU, s = r.range(6, 9), v = (.42 + .58 * t) * (1 - .25 * Math.max(0, Math.sin(a)) * d / br); x.fillStyle = grey(v); for (let j = 0; j < 5; j++) { x.beginPath(); x.ellipse(X + Math.cos(q + j * TAU / 5) * s * .8, Y + Math.sin(q + j * TAU / 5) * s * .8, s * .7, s * .46, q + j * TAU / 5, 0, TAU); x.fill(); } x.fillStyle = grey(v * .55); x.beginPath(); x.arc(X, Y, 1.8, 0, TAU); x.fill(); } });
  cell(2, () => {
    for (let k = 0; k < 34; k++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 84, X = Math.cos(a) * d, Y = Math.sin(a) * d * .8, v = .4 + .55 * k / 34;
      for (let j = 0; j < 26; j++) {
        const q = r() * TAU, l = r.range(18, 36);
        x.strokeStyle = grey(v * r.range(.75, 1.1));
        x.lineWidth = r.range(1.8, 3.2);
        x.beginPath();
        x.moveTo(X, Y);
        x.lineTo(X + Math.cos(q) * l, Y + Math.sin(q) * l * .85 - 6);
        x.stroke();
      }
    }
  });
  const blades = (n, h, w0, tip) => {
    for (let k = 0; k < n; k++) {
      const X = r.range(-112, 112), H = h * r.range(.45, 1) * (1 - (X / 150) ** 2), lean = r.range(-34, 34), v = .5 + .5 * k / n, g = x.createLinearGradient(0, 124, 0, 124 - H);
      g.addColorStop(0, grey(v * .45));
      g.addColorStop(1, grey(v));
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(X - w0, 126);
      x.quadraticCurveTo(X - w0 * .6 + lean * .3, 124 - H * .6, X + lean, 124 - H);
      x.quadraticCurveTo(X + w0 * .8 + lean * .3, 124 - H * .55, X + w0, 126);
      x.fill();
      tip?.(X + lean, 124 - H, v);
    }
  };
  cell(3, () => blades(90, 225, 4.6));
  cell(4, () => blades(46, 200, 3, (X, Y, v) => {
    const h = r.pick(['#ff7ac8', '#ffd24a', '#ffffff', '#c79bff', '#ff9a5a']), s = r.range(9, 15);
    x.fillStyle = h;
    for (let j = 0; j < 5; j++) {
      x.beginPath();
      x.arc(X + Math.cos(j * TAU / 5) * s * .6, Y + Math.sin(j * TAU / 5) * s * .6, s * .48, 0, TAU);
      x.fill();
    }
    x.fillStyle = '#ffc020';
    x.beginPath();
    x.arc(X, Y, s * .3, 0, TAU);
    x.fill();
  }));
  cell(5, () => {
    for (let k = 0; k < 13; k++) {
      const a = -Math.PI / 2 + (k - 6) * .23 + r.range(-.06, .06), L = r.range(120, 200);
      for (let t = 0; t < 1; t += .05) {
        const q = a + t * t * (k - 6) * .1, X = Math.cos(q) * L * t, Y = 122 + Math.sin(q) * L * t + t * t * 40, s = 26 * Math.sin(Math.PI * (.12 + t * .86));
        leaf(X, Y, q + Math.PI / 2 + 1.1, s, 5, .5 + .4 * k / 13);
        leaf(X, Y, q + Math.PI / 2 - 1.1, s, 5, .55 + .4 * k / 13);
      }
    }
  });
  cell(6, () => {
    for (let k = 0; k < 15; k++) {
      const X = r.range(-104, 104), L = r.range(110, 240);
      for (let t = 0; t < 1; t += .06) {
        const Y = -124 + L * t, s = r.range(13, 22) * (1.1 - t * .6), v = .45 + .5 * k / 15;
        leaf(X + Math.sin(t * 7 + k) * 5, Y, Math.PI + r.range(-1.3, 1.3), s, s * .4, v);
      }
    }
  });
  cell(7, () => { x.fillStyle = '#fff'; x.fillRect(-CELL, -CELL, CELL * 2, CELL * 2); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Collects cards and stems into one geometry.
class Leaves {
  constructor(seed) { this.r = rng(seed); this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  _uv(cell, a, b) { return [((cell % 4) + .02 + .96 * a) / 4, 1 - (Math.floor(cell / 4) + .02 + .96 * (1 - b)) / 2]; }
  // A card at p facing f (unit), `up` its top, with the shading normal n and colours at bottom and top.
  card(cell, p, f, up, w, h, n, lo, hi, tipNormal = n) {
    const k = this.p.length / 3, R = new THREE.Vector3().crossVectors(up, f).normalize(), P = new THREE.Vector3(), U2 = new THREE.Vector3().crossVectors(f, R);
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      P.copy(p).addScaledVector(R, (a - .5) * w).addScaledVector(U2, (b - .5) * h);
      this.p.push(P.x, P.y, P.z);
      const N = b ? tipNormal : n;
      this.n.push(N.x, N.y, N.z);
      this.u.push(...this._uv(cell, a, b));
      const c = b ? hi : lo;
      this.c.push(c.r, c.g, c.b);
    }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // A round clump of cards; the shading normals point out from `heart` so the crown is lit like one soft body.
  clump(cell, c, rad, flat, count, size, heart, lo, hi) {
    const r = this.r, d = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(),
      f = new THREE.Vector3(), a = new THREE.Color(), b = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const y = 1 - 2 * (i + .5) / count, q = i * 2.399 + r() * .6, s = Math.sqrt(1 - y * y);
      d.set(Math.cos(q) * s, y, Math.sin(q) * s);
      p.copy(d).multiply(new THREE.Vector3(rad, rad * flat, rad)).multiplyScalar(r.range(.62, .95)).add(c);
      n.copy(p).sub(heart).normalize().lerp(d, .45).add(new THREE.Vector3(0, .25, 0)).normalize();
      f.copy(d).add(new THREE.Vector3(r.range(-.6, .6), r.range(-.3, .6), r.range(-.6, .6))).normalize();
      up.set(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).normalize();
      const t = THREE.MathUtils.clamp(d.y * .42 + .55 + r.range(-.12, .12), 0, 1);
      a.lerpColors(lo, hi, t * .85);
      b.lerpColors(lo, hi, Math.min(1, t + .1));
      this.card(cell, p, f, up, size, size, n, a, b);
    }
  }
  stem(pts, color) {                                  // [[x,y,z,r], ...] six-sided tapering tube
    const k = this.p.length / 3, S = 6, c = new THREE.Color(color), u = this._uv(7, .5, .5), T = new THREE.Vector3(), X = new THREE.Vector3(), Z = new THREE.Vector3();
    pts.forEach((p, j) => {
      const q = pts[Math.min(j + 1, pts.length - 1)], o = pts[Math.max(0, j - 1)];
      T.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize();
      X.set(1, 0, .01).addScaledVector(T, -T.x).normalize();
      Z.crossVectors(T, X);
      for (let i = 0; i < S; i++) {
        const a = i / S * TAU, x = Math.cos(a), z = Math.sin(a), n = [X.x * x + Z.x * z, X.y * x + Z.y * z, X.z * x + Z.z * z];
        this.p.push(p[0] + n[0] * p[3], p[1] + n[1] * p[3], p[2] + n[2] * p[3]);
        this.n.push(...n);
        this.u.push(...u);
        const v = .75 + .25 * j / pts.length;
        this.c.push(c.r * v, c.g * v, c.b * v);
      }
    });
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < S; i++) { const a = k + j * S + i, b = k + j * S + (i + 1) % S; this.i.push(a, a + S, b, b, a + S, b + S); }
  }
  build() {
    const g = new THREE.BufferGeometry(), f = (k, a, s) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
    f('position', this.p, 3);
    f('normal', this.n, 3);
    f('uv', this.u, 2);
    f('color', this.c, 3);
    g.setIndex(this.i);
    return g;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z), C = c => new THREE.Color(c);

function roundTree(seed, cell, lo, hi, bark, far) {        // about 10 m tall
  const L = new Leaves(seed), r = L.r, heart = V(0, 6.2, 0), lean = r.range(-.5, .5);
  L.stem([[0, -1, 0, .55], [lean * .3, 1.4, .1, .36], [lean, 3.4, 0, .3], [lean * 1.2, 5.6, .2, .18]], bark);
  const blobs = [[lean, 7.6, 0, 2.5]];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU + r.range(-.3, .3), d = r.range(2, 2.9);
    blobs.push([Math.cos(a) * d + lean, r.range(4.7, 6.6), Math.sin(a) * d, r.range(1.7, 2.3)]);
    if (!far) L.stem([[lean, 3 + i * .2, 0, .2], [Math.cos(a) * d * .8 + lean, 5, Math.sin(a) * d * .8, .08]], bark);
  }
  for (const b of blobs) L.clump(cell, V(b[0], b[1], b[2]), b[3], .78, far ? 6 : 19, b[3] * (far ? 2.1 : cell ? 1.3 : 1.35), heart, C(lo), C(hi)); return L.build();
}
function padPine(seed, far) {                              // windswept Japanese pine with flat pads of needles, about 9 m
  const L = new Leaves(seed), r = L.r, trunk = [[0, -1, 0, .5], [.5, 1.6, .1, .38], [-.2, 3.4, .2, .3], [.7, 5.2, 0, .22], [.4, 7.4, -.2, .12]]; L.stem(trunk, '#6a4634');
  const pads = [[.4, 7.9, -.2, 1.7], [2.3, 5.9, .3, 1.8], [-1.9, 5.1, .6, 1.8], [.5, 4.6, -2.2, 1.6], [2.6, 3.7, -.7, 1.4], [-1.2, 6.7, -.9, 1.4]];
  for (const [x, y, z, s] of pads) {
    if (!far) L.stem([[.2, y - 1.1, 0, .13], [x * .8, y - .3, z * .8, .06]], '#6a4634');
    L.clump(2, V(x, y, z), s, .34, far ? 4 : 13, s * (far ? 2 : 1.25), V(x, y - 1.6, z), C('#1d4a22'), C('#5d9a35'));
  }
  return L.build();
}
function cypress(seed) {                              // tall dark spire, about 13 m
  const L = new Leaves(seed), r = L.r; L.stem([[0, -1, 0, .4], [0, 5, 0, .25], [0, 12, 0, .06]], '#5a3c2e');
  for (let i = 0; i < 62; i++) {
    const t = i / 62, y = 1.6 + t * 11, a = i * 2.4 + r() * .5, d = (1 - t) ** .8 * 2.1 + .12,
      n = V(Math.cos(a), .35, Math.sin(a)).normalize(), s = 1.1 + (1 - t) * 1.5, lo = C('#173d22'), hi = C('#4a8a3a');
    L.card(2, V(Math.cos(a) * d * .72, y, Math.sin(a) * d * .72), n, V(-Math.cos(a) * .3 + r.range(-.5, .5), 1, -Math.sin(a) * .3 + r.range(-.5, .5)).normalize(), s, s * 1.2, V(n.x, 0, n.z), lo, hi, V(n.x, .8, n.z).normalize());
  }
  return L.build();
}
function bush(seed) {
  const L = new Leaves(seed), r = L.r;
  for (let i = 0; i < 3; i++) L.clump(i === 1 ? 5 : 0, V(r.range(-1.1, 1.1), .7, r.range(-.8, .8)), r.range(.9, 1.3), .7, 9, 1.7, V(0, -.4, 0), C('#1f5022'), C('#7db83e'));
  return L.build();
}
function tuft(seed, cell, w, h, lo, hi) {
  const L = new Leaves(seed), N = V(0, 1, 0);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI + .2;
    L.card(cell, V(L.r.range(-.3, .3), h * .46, L.r.range(-.3, .3)), V(Math.cos(a), .12, Math.sin(a)).normalize(), N, w, h, N, C(lo), C(hi));
  }
  return L.build();
}
function vine(seed) {
  const L = new Leaves(seed);
  for (let i = 0; i < 3; i++) L.card(6, V((i - 1) * 2.1, -3.2 - (i % 2) * .7, .3 + (i % 2) * .4), V((i - 1) * .16, .1, 1).normalize(), V(0, 1, 0), 3, 7 + (i % 2) * 2, V(0, .25, 1).normalize(), C('#1f5a26'), C('#6fb040'));
  return L.build();
}

// Each plant as [near, far]; the far one has a third of the cards. Grass and flowers are not drawn far away.
const pair = fn => [fn(false), fn(true)];
export const plantGeometries = () => ({
  tree: pair(f => roundTree(3, 0, '#1c5423', '#8cc63c', '#6b4a38', f)), tree2: pair(f => roundTree(8, 0, '#27622a', '#b3d13e', '#6b4a38', f)), sakura: pair(f => roundTree(5, 1, '#d8408c', '#ffc4de', '#5a3a38', f)),
  pine: pair(f => padPine(4, f)), cypress: [cypress(6)], bush: [bush(2)], grass: [tuft(1, 3, 3.4, 1.5, '#5c9a2c', '#cfe85a'), 'none'], flowers: [tuft(7, 4, 2.8, 1.5, '#6aa838', '#ffffff'), 'none'], vine: [vine(9)],
});

export function plantMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: .82, metalness: 0 }),
    t = texture(atlas(), uv()), vc = vertexColor().rgb, n = texture(noiseTexture(), positionWorld.xz.mul(.013));
  const tint = mix(vec3(.82, .92, .8), vec3(1.18, 1.08, .92), saturate(n.r.mul(1.6).sub(.3))), up = normalWorldGeometry.y,
    base = snowy(landLeaf(t.rgb.mul(vc).mul(tint), n.r.mul(2.4).sub(.7)), up.add(t.g.sub(.5).mul(.5))).toVar();
  m.colorNode = vec4(base, 1); m.opacityNode = t.a; m.alphaTest = .42; m.alphaTestShadow = .5;
  // Leaves let light through when the sun is behind them, and keep a soft round shading on both sides.
  const V2 = normalize(cameraPosition.sub(positionWorld)), through = pow(saturate(dot(V2.negate(), G.sunDir)), 3).mul(.55).add(.06);
  m.emissiveNode = base.mul(U.light).mul(through).add(base.mul(U.bounce).mul(.12)); m.normalNode = normalView.mul(faceDirection);
  return m;
}
