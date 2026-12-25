import * as THREE from 'three';
import { DEG, clamp } from './utils.js';

const FLOOR_Y = 0.21;
const OPEN_DISTANCE = 4.5;
const CLOSE_DISTANCE = 7;
const SPEED = 2.4; // 每秒开合比例

/**
 * 门的统一管理：所有门板用两个 InstancedMesh 渲染，
 * 角色靠近自动打开、离开自动关闭，也可以点击手动开关。
 */
export class DoorSystem {
  constructor(scene, specs, colors) {
    this.doors = specs.map((d) => ({ ...d, open: 0, target: 0, held: false, passable: false, slot: 0 }));
    this.byId = new Map(this.doors.map((d) => [d.id, d]));

    const geo = new THREE.BoxGeometry(1, 1, 0.08);
    geo.translate(0.5, 0.5, 0);

    const make = (list, color) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), Math.max(1, list.length));
      mesh.count = list.length;
      mesh.frustumCulled = false;
      list.forEach((d, i) => {
        d.slot = i;
        d.mesh = mesh;
      });
      scene.add(mesh);
      return mesh;
    };
    this.entryMesh = make(this.doors.filter((d) => d.kind === 'entry'), colors.entryDoor ?? '#6f8ba3');
    this.roomMesh = make(this.doors.filter((d) => d.kind === 'room'), colors.roomDoor ?? '#9a7b5a');

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this.raycaster = new THREE.Raycaster();
    for (const d of this.doors) this.writeMatrix(d);
    this.entryMesh.instanceMatrix.needsUpdate = true;
    this.roomMesh.instanceMatrix.needsUpdate = true;
  }

  writeMatrix(d) {
    const base = Math.atan2(-d.dirZ, d.dirX);
    const angle = base + d.swing * d.open * 100 * DEG;
    this._q.setFromAxisAngle(this._up, angle);
    this._p.set(d.x, FLOOR_Y + (d.lv ?? 0) * 3.6, d.z);
    this._s.set(d.width, d.height, d.hidden ? 0 : 1);
    d.mesh.setMatrixAt(d.slot, this._m.compose(this._p, this._q, this._s));
    d.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 某一层的门整体显示 / 隐藏：角色不在二层时，二层的门不该悬在半空 */
  setLevelVisible(lv, visible) {
    let changed = false;
    for (const d of this.doors) {
      if ((d.lv ?? 0) !== lv) continue;
      const hidden = !visible;
      if (d.hidden === hidden) continue;
      d.hidden = hidden;
      this.writeMatrix(d);
      changed = true;
    }
    if (changed) {
      this.entryMesh.instanceMatrix.needsUpdate = true;
      this.roomMesh.instanceMatrix.needsUpdate = true;
    }
  }

  toggle(id) {
    const d = this.byId.get(id);
    if (!d) return null;
    d.held = true;
    d.target = d.target > 0.5 ? 0 : 1;
    return d;
  }

  /** 点击拾取：返回被点中的门 */
  pick(ndc, camera) {
    this.raycaster.setFromCamera(ndc, camera);
    const hits = this.raycaster.intersectObjects([this.entryMesh, this.roomMesh], false);
    if (!hits.length) return null;
    const hit = hits[0];
    return this.doors.find((d) => d.mesh === hit.object && d.slot === hit.instanceId) ?? null;
  }

  update(dt, playerPos, world, playerLv = 0) {
    for (const d of this.doors) {
      const cx = d.x + (d.dirX * d.width) / 2, cz = d.z + (d.dirZ * d.width) / 2;
      // 不在同一个楼层的门：不会为角色打开，人走开后照常关上
      const dist = (d.lv ?? 0) === playerLv ? Math.hypot(playerPos.x - cx, playerPos.z - cz) : Infinity;
      if (dist < 2) d.held = false;
      if (!d.held) {
        if (dist < OPEN_DISTANCE) d.target = 1;
        else if (dist > CLOSE_DISTANCE) d.target = 0;
      }
      if (d.open !== d.target) {
        d.open = clamp(d.open + Math.sign(d.target - d.open) * dt * SPEED, 0, 1);
        if (Math.abs(d.open - d.target) < 0.01) d.open = d.target;
        this.writeMatrix(d);
      }
      const passable = d.open > 0.5;
      if (passable !== d.passable) {
        d.passable = passable;
        world.setObstacleEnabled(d.collider, !passable);
      }
    }
  }
}
