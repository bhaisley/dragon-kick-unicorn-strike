// Draws the same sort of thing from all chunks at once. Every draw costs the processor the same, however small it is, and with two players
// everything is drawn four times (two views, two passes). So the chunks only fill in their part of one long list, and the parts in view are drawn together.
import * as THREE from '../../vendor/three.js';

const _m = new THREE.Matrix4();
// What the cameras and the sun can see. Asked once per picture.
export class Sight {
  constructor() { this.eyes = [new THREE.Frustum(), new THREE.Frustum()]; this.n = 1; this.light = new THREE.Frustum(); }
  look(views, two, sun) {
    this.n = two ? 2 : 1;
    for (let i = 0; i < this.n; i++) { const c = views[i].camera; this.eyes[i].setFromProjectionMatrix(_m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth); }
    sun.shadow.updateMatrices(sun); this.light.copy(sun.shadow.getFrustum());
  }
  sees(ball) { for (let i = 0; i < this.n; i++) if (this.eyes[i].intersectsSphere(ball)) return true; return false; }
  lights(ball) { return this.light.intersectsSphere(ball); }
}

// The parts of all chunks for one sort of thing. A part is empty while its `n` is 0.
class Joint {
  constructor(slots) { this.parts = Array.from({ length: slots }, () => ({ n: 0, ball: new THREE.Sphere() })); this.key = -1; this.back = this.casts = false; this.list = []; }
  // order: the numbers of the chunks, nearest first. stamp: changes with the order.
  update(order, stamp, sight) {
    let key = 0; for (const i of order) { const p = this.parts[i]; key *= 3; if (!p.n) continue; if (this.casts && sight.lights(p.ball)) key += 2; else if (sight.sees(p.ball)) key++; }
    key += stamp * 6561; if (key === this.key) return; this.key = key;
    // Those that throw a shadow come first, so that the shadow pass can stop after them
    const L = this.list; let lit = 0; L.length = 0;
    for (let j = order.length - 1, k = key - stamp * 6561; j >= 0; j--) { const c = k % 3; k = (k - c) / 3; if (c) L.push(order[j] * 4 + c); }
    if (!this.back) { L.reverse(); L.sort((a, b) => (b & 2) - (a & 2)); } for (let j = 0; j < L.length; j++) { if (L[j] & 2) lit++; L[j] >>= 2; } this.pack(L, lit);
  }
  changed() { this.key = -1; }
}
function shadowStops(mesh, set, all, lit) {
  mesh.onBeforeShadow = () => set(lit()); mesh.onAfterShadow = () => set(all());
}

// Ground, water, falls: each chunk has its own corner points in one long row, and `index(i)` gives its triangles.
export class Sheet extends Joint {
  constructor(slots, points, sizes, material, { casts = false, shaded = false, back = false, order = 0, most = 3 } = {}) {
    super(slots); this.casts = casts; this.back = back; this.points = points; const g = this.geometry = new THREE.BufferGeometry(); this.all = this.lit = 0;
    for (const k in sizes) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(slots * points * sizes[k]), sizes[k]));
    this.triangles = Array(slots).fill(null); this.room(most);
    const m = this.mesh = new THREE.Mesh(g, material); m.castShadow = casts; m.receiveShadow = shaded; m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = order; shadowStops(m, n => this.range(n), () => this.all, () => this.lit);
  }
  // The stretch of an attribute that belongs to chunk i
  array(i, k) { const a = this.geometry.attributes[k], n = this.points * a.itemSize; return a.array.subarray(i * n, (i + 1) * n); }
  range(n) { this.geometry.setDrawRange(0, Math.max(3, n)); }      // never nothing at all, which Chrome warns about
  room(n) { this.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(n), 1)); }
  // Chunk i has new corners. index: its triangles, or null when there is nothing. ball: around them.
  filled(i, index, count = index?.length ?? 0) {
    this.parts[i].n = count; this.triangles[i] = index; this.changed(); if (!count) return;
    for (const k in this.geometry.attributes) { const a = this.geometry.attributes[k], n = this.points * a.itemSize; a.addUpdateRange(i * n, n); a.needsUpdate = true; }
  }
  // Other triangles for the same corners
  detail(i, index) { if (this.parts[i].n && this.triangles[i] !== index) { this.triangles[i] = index; this.parts[i].n = index.length; this.changed(); } }
  pack(list, lit) {
    let total = 0, n = 0; for (const i of list) total += this.parts[i].n; if (total > this.geometry.index.count) this.room(Math.ceil(total * 1.2)); const to = this.geometry.index.array; this.lit = 0;
    list.forEach((i, j) => { const from = this.triangles[i], shift = i * this.points, count = this.parts[i].n; for (let q = 0; q < count; q++) to[n++] = from[q] + shift; if (j < lit) this.lit = n; });
    this.all = n; this.range(n); this.mesh.visible = n > 0; if (n) { const a = this.geometry.index; a.clearUpdateRanges(); a.addUpdateRange(0, n); a.needsUpdate = true; }
  }
}

// Many copies of one thing: each chunk keeps a list of numbers per copy (`data[i]`, one array for each attribute), and they are packed one after the other.
// meshes: [mesh, set the number of copies]
export class Herd extends Joint {
  constructor(slots, targets, { casts = false, back = false } = {}) { super(slots); this.casts = casts; this.back = back; this.targets = targets; this.meshes = []; this.all = this.lit = 0; this.data = Array.from({ length: slots }, () => null); }
  add(mesh, count) { mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; if (mesh.castShadow) shadowStops(mesh, count, () => this.all, () => this.lit); this.meshes.push([mesh, count]); return mesh; }
  hide(on) { if (this.hidden !== on) { this.hidden = on; for (const [m] of this.meshes) m.visible = !on && this.all > 0; } }
  pack(list, lit) {
    let n = 0; this.lit = 0;
    list.forEach((i, j) => { const c = this.parts[i].n; this.targets.forEach((t, k) => t.array.set(this.data[i][k].subarray(0, c * t.itemSize), n * t.itemSize)); n += c; if (j < lit) this.lit = n; });
    this.all = n; if (n) for (const t of this.targets) { t.clearUpdateRanges(); t.addUpdateRange(0, n * t.itemSize); t.needsUpdate = true; }
    for (const [mesh, count] of this.meshes) { count(n); mesh.visible = n > 0 && !this.hidden; }
  }
}
