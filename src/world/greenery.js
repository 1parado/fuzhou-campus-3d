import * as THREE from 'three';
import { mulberry32, pointInPolygon } from '../utils.js';

export function buildGreenery(cfg, mats, world) {
  const group = new THREE.Group();
  const colors = cfg.theme.colors;
  const rnd = mulberry32(cfg.trees?.seed ?? 1);
  const spots = [];

  const tryAdd = (x, z) => {
    if (!world.isFreeSpot(x, z, 2.2)) return false;
    for (const s of spots) if (Math.hypot(s.x - x, s.z - z) < 4.5) return false;
    spots.push({
      x,
      z,
      scale: 0.85 + rnd() * 0.5,
      kind: rnd() < 0.68 ? 'round' : 'cone',
      rot: rnd() * Math.PI * 2,
      tint: rnd(),
    });
    return true;
  };

  for (const item of cfg.trees?.items ?? []) tryAdd(item.x, item.z);

  for (const rule of cfg.trees?.scatter ?? []) {
    if (rule.area === 'road-side') {
      const road = cfg.roads.find((r) => r.id === rule.roadId);
      if (!road) continue;
      const spacing = rule.spacing ?? 16;
      const offset = road.width / 2 + (rule.offset ?? 3.5);
      for (let i = 0; i < road.points.length - 1; i++) {
        const [ax, az] = road.points[i];
        const [bx, bz] = road.points[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        const n = Math.max(1, Math.floor(len / spacing));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * (len / n);
          for (const side of [-1, 1]) tryAdd(ax + dx * t - dz * side * offset, az + dz * t + dx * side * offset);
        }
      }
    } else if (rule.area === 'poly') {
      const pts = rule.points;
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const want = rule.count ?? 20;
      let placed = 0, tries = 0;
      while (placed < want && tries < want * 30) {
        tries++;
        const x = minX + rnd() * (maxX - minX);
        const z = minZ + rnd() * (maxZ - minZ);
        if (!pointInPolygon(x, z, pts)) continue;
        if (tryAdd(x, z)) placed++;
      }
    }
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const addInstanced = (geo, material, list, tint) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((s, i) => {
      dummy.position.set(s.x, 0, s.z);
      dummy.rotation.set(0, s.rot ?? 0, 0);
      dummy.scale.setScalar(s.scale ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (tint) {
        tint(color, s);
        mesh.setColorAt(i, color);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.4, 6);
  trunkGeo.translate(0, 1.2, 0);
  const roundGeo = new THREE.IcosahedronGeometry(2.2, 1);
  roundGeo.translate(0, 3.9, 0);
  const coneGeo = new THREE.ConeGeometry(1.8, 4.8, 8);
  coneGeo.translate(0, 4.4, 0);

  const crownMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const treeColor = new THREE.Color(colors.tree);
  const treeAlt = new THREE.Color(colors.treeAlt);
  const treeCone = new THREE.Color(colors.treeCone ?? colors.treeAlt);

  addInstanced(trunkGeo, mats.lambert(colors.trunk), spots);
  addInstanced(roundGeo, crownMaterial, spots.filter((s) => s.kind === 'round'), (c, s) => c.copy(treeColor).lerp(treeAlt, s.tint));
  addInstanced(coneGeo, crownMaterial, spots.filter((s) => s.kind === 'cone'), (c, s) => c.copy(treeCone).lerp(treeColor, s.tint * 0.5));

  const lampSpots = [];
  const spacing = cfg.lamps?.spacing ?? 34;
  for (const id of cfg.lamps?.roadIds ?? []) {
    const road = cfg.roads.find((r) => r.id === id);
    if (!road) continue;
    const offset = road.width / 2 + 1.2;
    for (let i = 0; i < road.points.length - 1; i++) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const n = Math.max(1, Math.floor(len / spacing));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * (len / n);
        const side = k % 2 === 0 ? 1 : -1;
        const x = ax + dx * t - dz * side * offset;
        const z = az + dz * t + dx * side * offset;
        if (world.isFreeSpot(x, z, 0.6)) lampSpots.push({ x, z });
      }
    }
  }

  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 4.6, 6);
  poleGeo.translate(0, 2.3, 0);
  const headGeo = new THREE.SphereGeometry(0.34, 10, 8);
  headGeo.translate(0, 4.8, 0);
  addInstanced(poleGeo, mats.lambert('#4b5058'), lampSpots);
  addInstanced(headGeo, mats.basic(colors.lamp), lampSpots);

  return {
    group,
    circles: lampSpots.map((s) => ({ x: s.x, z: s.z, r: 0.3 })),
    treeCount: spots.length,
    lampCount: lampSpots.length,
  };
}
