import * as THREE from 'three';
import { DEG, clamp, damp, dampAngle } from './utils.js';
import { makeBlobShadowTexture } from './textures.js';
import { FLOOR_H } from './world/interiors.js';

const GROUND_Y = 0.2;

/** 室内交互动作的姿态：手臂、腿的摆角与身体下沉量 */
const POSES = {
  read: { arms: [-1.75, -1.75], legs: [0, 0], y: 0, prop: true },
  sit: { arms: [-0.55, -0.55], legs: [-1.45, -1.45], y: -0.34 },
  eat: { arms: [-0.5, -2.1], legs: [-1.45, -1.45], y: -0.34 },
  type: { arms: [-1.15, -1.15], legs: [-1.45, -1.45], y: -0.34 },
  shoot: { arms: [-2.7, -2.7], legs: [0, 0], y: 0 },
  reach: { arms: [-1.5, -1.5], legs: [0, 0], y: 0 },
};

const LOOKS = {
  male: { top: '#2f6fd0', bottom: '#2b3445', hair: '#2a2420', skin: '#f2c9a4', pack: '#e2a03f' },
  female: { top: '#e86a92', bottom: '#3a3550', hair: '#3b2a26', skin: '#f6d2b8', pack: '#f4f1ea', skirt: '#f4f1ea' },
};

function buildModel(gender) {
  const look = LOOKS[gender] ?? LOOKS.male;
  const group = new THREE.Group();
  const lambert = (color) => new THREE.MeshLambertMaterial({ color });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.5, 4, 10), lambert(look.top));
  body.position.y = 1.04;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), lambert(look.skin));
  head.position.y = 1.66;
  group.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.245, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    lambert(look.hair),
  );
  hair.position.y = 1.68;
  group.add(hair);

  if (gender === 'female') {
    // 长发：后脑一片 + 马尾
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.18), lambert(look.hair));
    back.position.set(0, 1.48, -0.13);
    group.add(back);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.42, 8), lambert(look.hair));
    tail.position.set(0, 1.4, -0.3);
    tail.rotation.x = 0.35;
    group.add(tail);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.44, 0.46, 14), lambert(look.skirt));
    skirt.position.y = 0.84;
    group.add(skirt);
  }

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.16), lambert(look.pack));
  pack.position.set(0, 1.12, -0.3);
  group.add(pack);

  const limb = (radiusTop, radiusBottom, length, material, x, y) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, length, 8), material);
    mesh.position.y = -length / 2;
    pivot.add(mesh);
    group.add(pivot);
    return pivot;
  };

  // 看书时手里捧的书
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.05), lambert('#b5483f'));
  prop.position.set(0, 1.34, 0.36);
  prop.rotation.x = -0.5;
  prop.visible = false;
  group.add(prop);

  const top = lambert(look.top);
  const bottom = lambert(look.bottom);
  const arms = [limb(0.075, 0.065, 0.55, top, -0.36, 1.38), limb(0.075, 0.065, 0.55, top, 0.36, 1.38)];
  const legs = [limb(0.1, 0.085, 0.74, bottom, -0.13, 0.76), limb(0.1, 0.085, 0.74, bottom, 0.13, 0.76)];

  return { group, arms, legs, prop };
}

export class Player {
  constructor(cfg, world) {
    this.world = world;
    this.cfg = cfg;
    this.radius = cfg.player.radius ?? 0.4;
    this.speed = cfg.player.speed ?? 6;
    this.runSpeed = cfg.player.runSpeed ?? 12;
    this.rideSpeed = cfg.bikes?.speed ?? 9;
    this.rideRunSpeed = cfg.bikes?.runSpeed ?? 14;
    this.pos = new THREE.Vector3(cfg.player.start.x, 0, cfg.player.start.z);
    this.vel = new THREE.Vector2();
    // headingDeg 为罗盘方位：0 朝正北，顺时针增大
    this.heading = Math.PI - (cfg.player.start.headingDeg ?? 0) * DEG;
    this.phase = 0;
    this.path = [];
    this.stuckTime = 0;
    this.onArrive = null;
    this.onStuck = null;
    this.riding = false;
    this.lv = 0; // 所在楼层：0 一层、1 二层
    this.y = 0; // 脚下高度，上楼梯时连续变化
    this.action = null;
    this.gender = cfg.player.gender === 'female' ? 'female' : 'male';
    this._focus = new THREE.Vector3();

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({ map: makeBlobShadowTexture(), transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.06;
    this.shadow = shadow;

    this.group = new THREE.Group();
    this.group.add(shadow);
    this.model = buildModel(this.gender);
    this.group.add(this.model.group);
    this.group.position.set(this.pos.x, GROUND_Y, this.pos.z);
    this.group.rotation.y = this.heading;
  }

  /** 切换角色性别：只换模型，位置、朝向、路径都不动 */
  setGender(gender) {
    if (gender !== 'female') gender = 'male';
    if (gender === this.gender) return;
    this.gender = gender;
    this.group.remove(this.model.group);
    this.model = buildModel(gender);
    this.group.add(this.model.group);
  }

  /** 直接落到某一层（传送时用） */
  setLevel(lv) {
    this.lv = lv ? 1 : 0;
    this.y = this.lv * FLOOR_H;
  }

  /** 开始一个室内动作：pose 是姿态名，seat 是要坐过去的位置，look 是面朝的方向 */
  startAction(pose, seat = null, look = null) {
    const name = POSES[pose] ? pose : 'read';
    this.action = {
      name,
      pose: POSES[name],
      t: 0,
      from: { x: this.pos.x, z: this.pos.z },
      to: seat,
      look,
      done: !seat,
    };
    if (look && !seat) this.heading = Math.atan2(look.x - this.pos.x, look.z - this.pos.z);
    this.vel.set(0, 0);
    this.clearGuide();
  }

  stopAction() {
    if (!this.action) return;
    this.action = null;
    this.model.prop.visible = false;
    this.model.group.position.set(0, 0, 0);
  }

  get isActing() {
    return this.action !== null;
  }

  /** 上车 / 下车：骑车时模型换成坐姿，速度换成骑行速度 */
  setRiding(on) {
    this.riding = !!on;
    if (!this.riding) {
      this.model.group.position.set(0, 0, 0);
      this.model.group.rotation.set(0, 0, 0);
    }
  }

  get activeSpeed() {
    return this.riding ? this.rideSpeed : this.speed;
  }

  /** 相机注视点 */
  get focusPoint() {
    return this._focus.set(this.pos.x, GROUND_Y + this.y + 1.4, this.pos.z);
  }

  get isGuiding() {
    return this.path.length > 0;
  }

  /** points 为已规划好的路径点（含起点），角色从第二个点开始依次走过 */
  setPath(points, onArrive, onStuck, replan = null) {
    this.path = points.slice(1);
    this.onArrive = onArrive ?? null;
    this.onStuck = onStuck ?? null;
    this.replan = replan;
    this.replans = 0;
    this.stuckTime = 0;
  }

  clearGuide() {
    this.path = [];
    this.onArrive = null;
    this.onStuck = null;
    this.replan = null;
    this.replans = 0;
  }

  /**
   * @param {{x:number,y:number,run:boolean}} input x 右为正，y 前为正
   * @param {{x:number,z:number}} forward 相机在地面上的前方
   */
  /** 这一点能不能站人，并且四周留有余量（和寻路的判定一致） */
  freeAt(x, z) {
    const w = this.world;
    if (w.rampAt(x, z) !== null) {
      if (!w.isWalkable(x, z, this.lv)) return false;
      const [px, pz] = w.pushOut(x, z, this.radius, this.lv);
      return Math.abs(px - x) < 1e-3 && Math.abs(pz - z) < 1e-3;
    }
    for (const [ox, oz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
      const px0 = x + ox, pz0 = z + oz;
      if (!w.isWalkable(px0, pz0, this.lv)) return false;
      const [px, pz] = w.pushOut(px0, pz0, this.radius, this.lv);
      if (Math.abs(px - px0) > 1e-3 || Math.abs(pz - pz0) > 1e-3) return false;
    }
    return true;
  }

  /** 从当前位置能不能直着走到某个点（路点提前跳过时用） */
  clearTo(p) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.3));
    for (let k = 1; k <= steps; k++) {
      const x = this.pos.x + (dx * k) / steps, z = this.pos.z + (dz * k) / steps;
      if (!this.freeAt(x, z)) return false;
    }
    return true;
  }

  /** 动作期间：滑到座位上、摆好姿态，不走路 */
  runAction(dt) {
    const a = this.action;
    a.t += dt;
    if (a.to && !a.done) {
      const k = Math.min(1, a.t / 0.3);
      this.pos.x = a.from.x + (a.to.x - a.from.x) * k;
      this.pos.z = a.from.z + (a.to.z - a.from.z) * k;
      if (k >= 1) a.done = true;
    }
    if (a.look && a.done) {
      this.heading = dampAngle(this.heading, Math.atan2(a.look.x - this.pos.x, a.look.z - this.pos.z), 12, dt);
    }
    const { arms, legs, group, prop } = this.model;
    arms[0].rotation.x = a.pose.arms[0];
    arms[1].rotation.x = a.pose.arms[1];
    legs[0].rotation.x = a.pose.legs[0];
    legs[1].rotation.x = a.pose.legs[1];
    group.position.set(0, a.pose.y, 0);
    prop.visible = !!a.pose.prop;
    this.group.position.set(this.pos.x, GROUND_Y + this.y + a.pose.y, this.pos.z);
    this.group.rotation.y = this.heading;
  }

  update(dt, input, forward) {
    let dirX = 0, dirZ = 0, targetSpeed = 0;
    const manual = Math.hypot(input.x, input.y) > 0.05;
    const hadPath = this.path.length > 0;
    const speed = this.activeSpeed;

    if (this.action) {
      if (manual) {
        this.stopAction();
      } else {
        this.runAction(dt);
        return;
      }
    }

    if (manual) {
      if (hadPath) this.clearGuide();
      let ix = input.x, iy = input.y;
      const len = Math.hypot(ix, iy);
      if (len > 1) {
        ix /= len;
        iy /= len;
      }
      dirX = forward.x * iy - forward.z * ix;
      dirZ = forward.z * iy + forward.x * ix;
      const mag = Math.min(1, len);
      targetSpeed = (input.run ? (this.riding ? this.rideRunSpeed : this.runSpeed) : speed) * mag;
    } else {
      // 每次都朝"从当前位置能直接走到的最远路点"走：角色偏离原路线时不会斜着切进不可走的缝里。
      // 路点带着楼层：一层的路点不能从二层"抄近道"，反之亦然（楼梯上的路点除外）
      const sameLevel = (p) => p.lv === undefined || p.lv === this.lv || this.world.rampAt(p.x, p.z) !== null;
      for (let k = Math.min(this.path.length - 1, 4); k > 0; k--) {
        if (sameLevel(this.path[k]) && this.clearTo(this.path[k])) {
          this.path.splice(0, k);
          break;
        }
      }
      while (this.path.length) {
        const target = this.path[0];
        const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (!sameLevel(target)) break; // 得先走到楼梯上再说
        if (d < (this.path.length === 1 ? 1.2 : 0.35)) {
          this.path.shift();
          continue;
        }
        dirX = dx / d;
        dirZ = dz / d;
        targetSpeed = speed;
        break;
      }
      if (hadPath && !this.path.length) {
        const done = this.onArrive;
        this.clearGuide();
        done?.();
      }
    }

    this.vel.x = damp(this.vel.x, dirX * targetSpeed, this.riding ? 8 : 14, dt);
    this.vel.y = damp(this.vel.y, dirZ * targetSpeed, this.riding ? 8 : 14, dt);

    const beforeX = this.pos.x, beforeZ = this.pos.z;
    const res = this.world.move(this.pos.x, this.pos.z, this.vel.x * dt, this.vel.y * dt, this.radius, this.lv);
    this.pos.x = res.x;
    this.pos.z = res.z;
    const moved = Math.hypot(res.x - beforeX, res.z - beforeZ);

    // 脚下高度：楼梯上按坡度算，其余地方看在哪一层
    const rampY = this.world.rampAt(this.pos.x, this.pos.z);
    if (rampY !== null) {
      this.y = rampY;
      this.lv = rampY > FLOOR_H * 0.5 ? 1 : 0;
    } else if (this.lv === 1 && this.world.isWalkable(this.pos.x, this.pos.z, 1)) {
      this.y = FLOOR_H;
    } else {
      this.lv = 0;
      this.y = 0;
    }

    const v = Math.hypot(this.vel.x, this.vel.y);
    if (v > 0.4) this.heading = dampAngle(this.heading, Math.atan2(this.vel.x, this.vel.y), this.riding ? 8 : 12, dt);

    const pace = clamp(moved / Math.max(dt, 1e-4) / speed, 0, 1.6);
    this.phase += dt * (5 + 9 * pace);
    const { arms, legs, group } = this.model;

    if (this.riding) {
      const pedal = Math.sin(this.phase * 0.8) * 0.16 * Math.min(1, pace);
      group.position.set(0, 0.19, -0.25);
      legs[0].rotation.x = -0.75 + pedal;
      legs[1].rotation.x = -0.75 - pedal;
      arms[0].rotation.x = -0.9;
      arms[1].rotation.x = -0.9;
    } else {
      const swing = Math.sin(this.phase) * 0.75 * Math.min(1, pace);
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      arms[0].rotation.x = -swing * 0.8;
      arms[1].rotation.x = swing * 0.8;
    }

    this.group.position.set(
      this.pos.x,
      GROUND_Y + this.y + (this.riding ? 0 : Math.abs(Math.sin(this.phase)) * 0.05 * Math.min(1, pace)),
      this.pos.z,
    );
    this.group.rotation.y = this.heading;

    if (this.path.length) {
      if (moved < speed * dt * 0.25) this.stuckTime += dt;
      else this.stuckTime = 0;
      if (this.stuckTime > 0.8) {
        this.stuckTime = 0;
        // 走偏了先重新规划一次，实在规划不出来才放弃
        const again = this.replans < 3 ? this.replan?.() : null;
        if (again && again.length > 1) {
          this.replans++;
          this.path = again.slice(1);
        } else {
          const fail = this.onStuck;
          this.clearGuide();
          fail?.();
        }
      }
    }
  }
}
