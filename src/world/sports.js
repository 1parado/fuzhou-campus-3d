import * as THREE from 'three';
import { DEG } from '../utils.js';
import { makeTrackTexture, makeCourtTexture } from '../textures.js';
import { makeObb } from '../collision.js';

export function buildSports(cfg) {
  const group = new THREE.Group();
  const colors = cfg.theme.colors;
  const rects = [];
  const meshes = [];

  for (const s of cfg.sports) {
    const rot = (s.rotationDeg ?? 0) * DEG;
    const isTrack = s.kind === 'track';
    const map = isTrack
      ? makeTrackTexture(colors.track, colors.field)
      : makeCourtTexture(s.color ?? colors.court);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(s.length, s.width),
      new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = rot;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(s.x, 0.16, s.z);
    mesh.name = `sport-${s.id}`;
    group.add(mesh);
    meshes.push(mesh);

    rects.push({ id: s.id, kind: s.kind, anchorY: isTrack ? 10 : 6, ...makeObb(s.x, s.z, s.length / 2, s.width / 2, rot) });
  }

  return { group, meshes, rects };
}
