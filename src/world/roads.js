import * as THREE from 'three';
import { GeoBuilder, addDisc, addBox } from '../geo.js';
import { makeRoadTexture, makePavingTexture } from '../textures.js';

const LEVEL = { plaza: 0.15, path: 0.18, main: 0.2, corridor: 0.2 };
const LAYER = { plaza: 1, path: 2, main: 3, corridor: 3 };

export function buildRoads(cfg, mats) {
  const group = new THREE.Group();
  const colors = cfg.theme.colors;
  const builders = new Map();
  const materials = new Map();
  const meshes = [];

  const builderFor = (key, material) => {
    if (!builders.has(key)) {
      builders.set(key, new GeoBuilder());
      materials.set(key, material);
    }
    return builders.get(key);
  };

  const roadTex = makeRoadTexture(colors.road, 3);
  const pavingCache = new Map();
  const pavingFor = (color, seed) => {
    if (!pavingCache.has(color)) pavingCache.set(color, makePavingTexture(color, seed));
    return pavingCache.get(color);
  };

  for (const road of cfg.roads) {
    const isMain = road.kind === 'main';
    const color = road.color ?? (isMain ? colors.road : road.kind === 'corridor' ? colors.corridor : colors.path);
    const material = isMain ? mats.groundTex(roadTex, LAYER.main) : mats.groundTex(pavingFor(color, 11), LAYER[road.kind] ?? 2);
    const b = builderFor(road.kind, material);
    const joints = builderFor(`${road.kind}-joint`, mats.ground(color, LAYER[road.kind] ?? 2));
    const y = LEVEL[road.kind] ?? 0.18;
    const half = road.width / 2;
    const pts = road.points;

    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const nx = -dz, nz = dx;
      const v = isMain ? len / 16 : len / 3;
      const u = isMain ? 1 : road.width / 3;
      b.quad(
        [ax + nx * half, y, az + nz * half],
        [bx + nx * half, y, bz + nz * half],
        [bx - nx * half, y, bz - nz * half],
        [ax - nx * half, y, az - nz * half],
        [0, 1, 0],
        [[0, 0], [0, v], [u, v], [u, 0]],
      );

      if (road.roof) {
        // 风雨长廊：沿路段架设顶棚与立柱
        const rb = builderFor('corridorRoof', mats.lambert(colors.corridorRoof));
        const m = new THREE.Matrix4()
          .makeRotationY(Math.atan2(-dz, dx))
          .setPosition((ax + bx) / 2, 0, (az + bz) / 2);
        rb.setTransform(m);
        addBox(rb, 0, 3.95, 0, len + 1.6, 0.3, road.width + 1.6);
        const count = Math.max(2, Math.round(len / 6));
        for (let k = 0; k <= count; k++) {
          const lx = -len / 2 + (len * k) / count;
          for (const side of [-1, 1]) addBox(rb, lx, 1.9, side * (half + 0.5), 0.32, 3.8, 0.32);
        }
        rb.setTransform(null);
      }
    }
    for (const [px, pz] of pts) addDisc(joints, px, pz, half, y, 18);
  }

  for (const plaza of cfg.plazas) {
    const color = plaza.color ?? colors.plaza;
    const b = builderFor('plaza', mats.groundTex(pavingFor(color, 13), LAYER.plaza));
    const y = LEVEL.plaza;
    const contour = plaza.points.map(([x, z]) => new THREE.Vector2(x, z));
    for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const p = [plaza.points[i0], plaza.points[i1], plaza.points[i2]];
      const up = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) > 0;
      const order = up ? [0, 1, 2] : [0, 2, 1];
      const uv = (q) => [q[0] / 3, q[1] / 3];
      b.tri(
        ...order.map((k) => [p[k][0], y, p[k][1]]),
        [0, 1, 0],
        order.map((k) => uv(p[k])),
      );
    }
  }

  for (const [key, builder] of builders) {
    if (builder.empty) continue;
    const mesh = new THREE.Mesh(builder.build(), materials.get(key));
    mesh.name = `road-${key}`;
    mesh.receiveShadow = true;
    if (key === 'corridorRoof') mesh.castShadow = true;
    group.add(mesh);
    meshes.push(mesh);
  }

  return { group, meshes };
}
