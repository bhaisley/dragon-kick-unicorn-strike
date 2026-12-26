// Hidden things need no place in the world: most of the scene is robots waiting for their turn
import * as THREE from '../../vendor/three.js';
const place = THREE.Object3D.prototype.updateMatrixWorld;
export const sleeper = o => { o.updateMatrixWorld = function (f) { if (this.visible) place.call(this, f); }; return o; };
