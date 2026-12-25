import * as THREE from 'three';
import { makeFacadeTexture } from './textures.js';

export function createMaterials(cfg) {
  const cache = new Map();
  const get = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };

  return {
    lambert: (color, opts = {}) =>
      get(`l|${color}|${JSON.stringify(opts)}`, () => new THREE.MeshLambertMaterial({ color, ...opts })),
    basic: (color, opts = {}) =>
      get(`b|${color}|${JSON.stringify(opts)}`, () => new THREE.MeshBasicMaterial({ color, ...opts })),
    tile: (wall, glass, style) =>
      get(`t|${wall}|${glass}|${style}`, () => new THREE.MeshLambertMaterial({ map: makeFacadeTexture(wall, glass, style) })),
    /** 地面类材质：用 polygonOffset 避免与下层地面闪烁 */
    ground: (color, layer = 1) =>
      get(`g|${color}|${layer}`, () =>
        new THREE.MeshLambertMaterial({
          color,
          polygonOffset: true,
          polygonOffsetFactor: -layer,
          polygonOffsetUnits: -layer,
        }),
      ),
    /** 带贴图的地面材质 */
    groundTex: (texture, layer = 1) =>
      get(`x|${texture.uuid}|${layer}`, () =>
        new THREE.MeshLambertMaterial({
          map: texture,
          polygonOffset: true,
          polygonOffsetFactor: -layer,
          polygonOffsetUnits: -layer,
        }),
      ),
    /** 不参与阴影的室内材质（屋顶隐藏后仍被阳光照亮） */
    interior: (color, opts = {}) =>
      get(`i|${color}|${JSON.stringify(opts)}`, () => new THREE.MeshLambertMaterial({ color, ...opts })),
    interiorTex: (texture) => get(`it|${texture.uuid}`, () => new THREE.MeshLambertMaterial({ map: texture })),
  };
}
