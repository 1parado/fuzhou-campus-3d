import * as THREE from 'three';
import { mulberry32 } from '../utils.js';

const GROUND_Y = 0.2;
const UP = new THREE.Vector3(0, 1, 0);

/** 把若干带变换的图元合并成一个带顶点色的几何体（车架、车轮、座椅各一种颜色） */
function merge(parts) {
  const pos = [], nor = [], col = [], idx = [];
  let offset = 0;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  for (const part of parts) {
    const g = part.geo.clone().applyMatrix4(part.matrix);
    nm.getNormalMatrix(part.matrix);
    const p = g.attributes.position, q = g.attributes.normal;
    const c = new THREE.Color(part.color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize();
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
      col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + offset);
    offset += p.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

const box = (sx, sy, sz) => new THREE.BoxGeometry(sx, sy, sz);
const at = (x, y, z, rx = 0) =>
  new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z);

/** 共享单车低模：车头朝 +z，地面在 y = 0 */
function buildBikeGeometry(colors) {
  const wheel = new THREE.TorusGeometry(0.33, 0.035, 6, 18);
  const wheelM = (z) => new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0.33, z);
  const parts = [
    { geo: wheel, matrix: wheelM(0.55), color: colors.wheel },
    { geo: wheel, matrix: wheelM(-0.55), color: colors.wheel },
    { geo: box(0.05, 0.05, 0.68), matrix: at(0, 0.92, 0.08), color: colors.frame },
    { geo: box(0.05, 0.05, 0.75), matrix: at(0, 0.65, 0.175, 0.927), color: colors.frame },
    { geo: box(0.05, 0.05, 0.6), matrix: at(0, 0.635, -0.15, 1.237), color: colors.frame },
    { geo: box(0.04, 0.04, 0.5), matrix: at(0, 0.34, -0.3), color: colors.frame },
    { geo: box(0.05, 0.05, 0.64), matrix: at(0, 0.64, 0.475, 1.338), color: colors.frame },
    { geo: box(0.04, 0.12, 0.04), matrix: at(0, 0.97, 0.41), color: colors.frame },
    { geo: box(0.5, 0.04, 0.04), matrix: at(0, 1.03, 0.42), color: colors.metal },
    { geo: box(0.14, 0.05, 0.26), matrix: at(0, 0.95, -0.27), color: colors.seat },
    { geo: box(0.3, 0.2, 0.22), matrix: at(0, 0.86, 0.63), color: colors.basket },
  ];
  return merge(parts);
}

/**
 * 共享单车：沿道路两侧停放，角色走近可以骑走，骑到别处再放下。
 * 停着的车参与碰撞与寻路；被骑走后原位置刷新网格；放下的车只做展示，
 * 不再设碰撞——否则在走廊里下车会把整条通道堵死。
 */
export class BikeSystem {
  constructor(scene, cfg, world) {
    this.world = world;
    this.nav = null; // 寻路网格建好后由 main.js 注入
    const conf = cfg.bikes ?? {};
    const colors = {
      frame: conf.color ?? '#f5b83d',
      wheel: '#2b2f36',
      seat: '#2b2f36',
      metal: '#9aa0a6',
      basket: '#e4ded2',
    };
    this.geometry = buildBikeGeometry(colors);
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });

    const rand = mulberry32(conf.seed ?? 20261225);
    const roads = cfg.roads.filter((r) => (conf.roadIds ?? cfg.roads.map((x) => x.id)).includes(r.id));
    const spacing = conf.spacing ?? 46;
    const spots = [];
    for (const road of roads) {
      for (let i = 0; i < road.points.length - 1; i++) {
        const [ax, az] = road.points[i];
        const [bx, bz] = road.points[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 4) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        const off = road.width / 2 - 0.8;
        for (let s = spacing * (0.35 + rand() * 0.3); s < len - 2; s += spacing * (0.7 + rand() * 0.6)) {
          const side = spots.length % 2 ? 1 : -1;
          const x = ax + dx * s - dz * off * side;
          const z = az + dz * s + dx * off * side;
          if (!world.isWalkable(x, z) || world.isBlocked(x, z, 0.9)) continue;
          spots.push({ x, z, heading: Math.atan2(dx, dz) });
        }
      }
    }
    // 洗牌后取前 count 辆，避免都挤在同一条路上
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    const picked = spots.slice(0, conf.count ?? 14);

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, Math.max(1, picked.length));
    this.mesh.count = picked.length;
    this.mesh.frustumCulled = false;
    this.list = picked.map((s, i) => {
      const bike = { id: `bike-${i}`, slot: i, taken: false, ...s };
      bike.obstacle = world.addCircle({ x: s.x, z: s.z, r: 0.45 });
      this.writeMatrix(bike, 1);
      return bike;
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);

    this.rideMesh = new THREE.Mesh(this.geometry, this.material);
    this.rideMesh.visible = false;
    this.riding = null;
  }

  writeMatrix(bike, scale) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, bike.heading);
    this.mesh.setMatrixAt(
      bike.slot,
      new THREE.Matrix4().compose(new THREE.Vector3(bike.x, GROUND_Y, bike.z), q, new THREE.Vector3(scale, scale, scale)),
    );
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 离角色最近、可以骑的车 */
  nearest(x, z, maxDist = 2.6) {
    let best = null, bestDist = maxDist;
    for (const bike of this.list) {
      if (bike.taken) continue;
      const d = Math.hypot(bike.x - x, bike.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = bike;
      }
    }
    return best;
  }

  mount(bike, player) {
    bike.taken = true;
    this.writeMatrix(bike, 0);
    this.world.setObstacleEnabled(bike.obstacle, false);
    this.nav?.refresh(bike.x, bike.z);
    this.riding = bike;
    this.rideMesh.visible = true;
    player.group.add(this.rideMesh);
    player.setRiding(true);
  }

  dismount(player) {
    const bike = this.riding;
    if (!bike) return null;
    // 车放在角色左手边一点，别挡住自己
    const side = player.heading + Math.PI / 2;
    let x = player.pos.x + Math.sin(side) * 0.9;
    let z = player.pos.z + Math.cos(side) * 0.9;
    if (!this.world.isWalkable(x, z) || this.world.isBlocked(x, z, 0.5)) {
      x = player.pos.x;
      z = player.pos.z;
    }
    bike.x = x;
    bike.z = z;
    bike.heading = player.heading;
    bike.taken = false;
    this.writeMatrix(bike, 1);
    this.rideMesh.visible = false;
    player.group.remove(this.rideMesh);
    player.setRiding(false);
    this.riding = null;
    return bike;
  }
}
