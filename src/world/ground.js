import * as THREE from 'three';
import { makeLawnTexture, makeRoadTexture } from '../textures.js';

export function buildGround(cfg, mats) {
  const group = new THREE.Group();
  const colors = cfg.theme.colors;
  const outline = cfg.campusOutline;

  // 外围地面
  const outerTex = makeLawnTexture(colors.outer, 21);
  outerTex.repeat.set(8000 / 60, 8000 / 60);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.MeshLambertMaterial({ map: outerTex }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.6;
  outer.receiveShadow = true;
  group.add(outer);

  // 校区草地（ShapeGeometry 的 UV 就是米制坐标）
  const lawnTex = makeLawnTexture(colors.ground, 7);
  lawnTex.repeat.set(1 / 28, 1 / 28);
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const campus = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ map: lawnTex }));
  campus.rotation.x = -Math.PI / 2;
  campus.receiveShadow = true;
  group.add(campus);

  // 校区围墙（校门附近留缺口）
  const gate = cfg.buildings.find((b) => b.type === 'gate');
  const dummy = new THREE.Object3D();
  const posts = [];
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const n = Math.max(1, Math.round(len / 3));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (gate && Math.hypot(x - gate.x, z - gate.z) < 24) continue;
      posts.push({ x, z, rot: Math.atan2(-dz, dx), len: len / n });
    }
  }
  const wall = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.lambert('#ddd7cb'), posts.length);
  posts.forEach((p, i) => {
    dummy.position.set(p.x, 0.75, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(p.len + 0.05, 1.5, 0.35);
    dummy.updateMatrix();
    wall.setMatrixAt(i, dummy.matrix);
  });
  wall.instanceMatrix.needsUpdate = true;
  wall.computeBoundingSphere();
  wall.castShadow = true;
  wall.receiveShadow = true;
  group.add(wall);

  // 滨海大道与海面：沿校区最南侧边界向外延伸
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const cz = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  let south = null;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!south || mid[1] > south.mid[1]) south = { a, b, mid };
  }
  const ex = south.b[0] - south.a[0], ez = south.b[1] - south.a[1];
  const elen = Math.hypot(ex, ez);
  let nx = -ez / elen, nz = ex / elen;
  if ((south.mid[0] - cx) * nx + (south.mid[1] - cz) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  const rotY = Math.atan2(-ez / elen, ex / elen);
  const roadLen = elen + 1200;
  const roadTex = makeRoadTexture(colors.road, 3);
  roadTex.repeat.set(1, roadLen / 16);
  const coastRoad = new THREE.Mesh(new THREE.PlaneGeometry(roadLen, 22), new THREE.MeshLambertMaterial({ map: roadTex }));
  coastRoad.rotation.order = 'YXZ';
  coastRoad.rotation.y = rotY;
  coastRoad.rotation.x = -Math.PI / 2;
  coastRoad.position.set(south.mid[0] + nx * 34, -0.45, south.mid[1] + nz * 34);
  coastRoad.receiveShadow = true;
  group.add(coastRoad);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(roadLen + 4000, 4000), mats.lambert('#7fb9dd'));
  sea.rotation.order = 'YXZ';
  sea.rotation.y = rotY;
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(south.mid[0] + nx * (45 + 2000), -0.5, south.mid[1] + nz * (45 + 2000));
  group.add(sea);

  return group;
}
