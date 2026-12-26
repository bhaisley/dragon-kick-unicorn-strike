// The flight path: an endless, gently winding rail. Everything that fights lives in "rig space",
// a frame that slides along this rail: +x right, +y up, -z forward. The world is static around it.
import * as THREE from '../../vendor/three.js';

const STEP = 4;                       // metres between stored samples
export class Rail {
  constructor(seed = 0) { this.reset(seed); }
  reset(seed = 0) {
    this.seed = seed; this.pts = []; this.head = []; this.pitch = [];
    this._p = new THREE.Vector3(0, 0, 0); this._extend(200);
  }
  heading(s) { const k = this.seed * 13.7; const e = Math.min(1, s / 300); return e * (.55 * Math.sin(s * .0042 + k) + .32 * Math.sin(s * .0091 + 1.3 + k)); }
  slope(s) { const k = this.seed * 7.1; const e = Math.min(1, s / 300); return e * (.07 * Math.sin(s * .0063 + 2 + k)); }
  _extend(n) {
    while (this.pts.length < n) {
      const s = this.pts.length * STEP, h = this.heading(s), p = this.slope(s);
      this.pts.push(this._p.clone());
      this._p.x += -Math.sin(h) * Math.cos(p) * STEP; this._p.y += Math.sin(p) * STEP; this._p.z += -Math.cos(h) * Math.cos(p) * STEP;
    }
  }
  // World position of rail distance s (metres). Negative s is allowed (straight line behind the start).
  pos(s, out = new THREE.Vector3()) {
    if (s < 0) return out.set(0, 0, -s);
    const f = s / STEP, i = Math.floor(f); this._extend(i + 2);
    return out.lerpVectors(this.pts[i], this.pts[i + 1], f - i);
  }
  // Orientation of the rig at s: yaw, pitch and a banked roll. {pos, quat}
  frame(s, out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, bank = 1) {
    this.pos(s, out.pos);
    const ss = Math.max(0, s), dh = (this.heading(ss + 6) - this.heading(ss)) / 6;
    _e.set(this.slope(ss), this.heading(ss), dh * 22 * bank, 'YXZ'); out.quat.setFromEuler(_e);
    return out;
  }
  // Level frame (yaw only) used to lay out terrain and props: right vector is horizontal.
  side(s, lateral, y, out = new THREE.Vector3()) {
    this.pos(s, out); const h = this.heading(Math.max(0, s));
    out.x += Math.cos(h) * lateral; out.z += -Math.sin(h) * lateral; out.y = out.y * 1 + y; return out;
  }
}
const _e = new THREE.Euler();
