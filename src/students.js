import * as THREE from 'three';
import { mulberry32, dampAngle } from './utils.js';

const GROUND_Y = 0.2;
const SKIN = ['#f2c9a4', '#f6d2b8', '#e8b48c'];
const TOPS = ['#2f6fd0', '#e86a92', '#f4f4f4', '#3fa37a', '#f2a03d', '#7c5cd6', '#d9534f', '#2aa7b8'];
const BOTTOMS = ['#2b3445', '#3a3550', '#55606e', '#1f2933'];
const HAIRS = ['#2a2420', '#3b2a26', '#5a3b2a', '#1f1f24'];
const PACKS = ['#e2a03f', '#3c4a5a', '#c85a5a', '#5b8c6a'];

const _v = new THREE.Vector3();
const _dummy = new THREE.Object3D();
_dummy.rotation.order = 'YXZ';

/**
 * 路上的其他学生：沿可走区域在校园里闲逛，角色走近时随机停下来打招呼。
 * 所有学生共用 7 个 InstancedMesh（身体、头、头发、马尾、手臂、腿、背包），每帧只更新矩阵。
 */
export class Students {
  constructor({ cfg, scene, nav, world, overlay, camera }) {
    this.cfg = cfg;
    this.nav = nav;
    this.world = world;
    this.overlay = overlay;
    this.camera = camera;
    const conf = cfg.students ?? {};
    this.rand = mulberry32(conf.seed ?? 7);
    this.greetings = conf.greetings?.length ? conf.greetings : ['你好呀！'];
    this.chance = conf.greetingChance ?? 0.6;
    this.cooldown = conf.greetingCooldown ?? 20;
    this.count = conf.count ?? 16;

    const body = new THREE.CapsuleGeometry(0.25, 0.48, 4, 8);
    body.translate(0, 1.02, 0);
    const head = new THREE.SphereGeometry(0.22, 12, 10);
    head.translate(0, 1.62, 0);
    const hair = new THREE.SphereGeometry(0.235, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    hair.translate(0, 1.64, 0);
    const tail = new THREE.CylinderGeometry(0.05, 0.085, 0.4, 6);
    tail.rotateX(0.35);
    tail.translate(0, 1.4, -0.28);
    const arm = new THREE.CylinderGeometry(0.07, 0.06, 0.52, 6);
    arm.translate(0, -0.26, 0);
    const leg = new THREE.CylinderGeometry(0.095, 0.08, 0.72, 6);
    leg.translate(0, -0.36, 0);
    const pack = new THREE.BoxGeometry(0.3, 0.38, 0.14);
    pack.translate(0, 1.1, -0.27);

    const n = this.count;
    const lambert = () => new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const make = (geo, count) => {
      const mesh = new THREE.InstancedMesh(geo, lambert(), Math.max(1, count));
      mesh.count = count;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.parts = {
      body: make(body, n),
      head: make(head, n),
      hair: make(hair, n),
      arm: make(arm, n * 2),
      leg: make(leg, n * 2),
      pack: make(pack, n),
    };

    this.list = [];
    for (let i = 0; i < n; i++) {
      const spot = this.randomRoadPoint();
      if (!spot) continue;
      const s = {
        index: i,
        x: spot.x,
        z: spot.z,
        heading: this.rand() * Math.PI * 2,
        speed: 1.2 + this.rand() * 0.7,
        phase: this.rand() * 10,
        path: [],
        state: 'idle',
        timer: this.rand() * 3,
        cool: 0,
        inRange: false,
        female: this.rand() < 0.5,
        bubble: null,
        el: null,
        greetTime: 0,
      };
      this.list.push(s);
      const top = TOPS[Math.floor(this.rand() * TOPS.length)];
      const bottom = BOTTOMS[Math.floor(this.rand() * BOTTOMS.length)];
      const hairColor = HAIRS[Math.floor(this.rand() * HAIRS.length)];
      const skin = SKIN[Math.floor(this.rand() * SKIN.length)];
      this.parts.body.setColorAt(i, new THREE.Color(top));
      this.parts.head.setColorAt(i, new THREE.Color(skin));
      this.parts.hair.setColorAt(i, new THREE.Color(hairColor));
      this.parts.pack.setColorAt(i, new THREE.Color(PACKS[Math.floor(this.rand() * PACKS.length)]));
      this.parts.arm.setColorAt(i * 2, new THREE.Color(top));
      this.parts.arm.setColorAt(i * 2 + 1, new THREE.Color(top));
      this.parts.leg.setColorAt(i * 2, new THREE.Color(bottom));
      this.parts.leg.setColorAt(i * 2 + 1, new THREE.Color(bottom));
    }
    for (const mesh of Object.values(this.parts)) {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    // 女生多一条马尾
    const girls = this.list.filter((s) => s.female);
    this.tails = make(tail, girls.length);
    girls.forEach((s, k) => {
      s.tailSlot = k;
      this.tails.setColorAt(k, new THREE.Color(HAIRS[Math.floor(this.rand() * HAIRS.length)]));
    });
    if (this.tails.instanceColor) this.tails.instanceColor.needsUpdate = true;

    this.write();
  }

  randomRoadPoint() {
    const { roads } = this.cfg;
    for (let tries = 0; tries < 30; tries++) {
      const road = roads[Math.floor(this.rand() * roads.length)];
      const i = Math.floor(this.rand() * (road.points.length - 1));
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 4) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const off = (this.rand() - 0.5) * Math.max(1, road.width - 2.4);
      const t = this.rand();
      const x = ax + (bx - ax) * t - dz * off;
      const z = az + (bz - az) * t + dx * off;
      if (this.world.isWalkable(x, z) && !this.world.isBlocked(x, z, 0.8)) return { x, z };
    }
    return null;
  }

  /** 就在附近找个可走的点：路短，寻路开销小，不会因为满校园乱跑把帧率拖垮 */
  pickDestination(s) {
    for (let tries = 0; tries < 6; tries++) {
      const a = this.rand() * Math.PI * 2;
      const r = 18 + this.rand() * 46;
      const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      // 二层可走的范围就是楼内，学生只在室外活动
      if (this.world.isWalkable(x, z) && !this.world.isWalkable(x, z, 1) && !this.world.isBlocked(x, z, 0.8)) return { x, z };
    }
    return this.randomRoadPoint();
  }

  assign(s) {
    const target = this.pickDestination(s);
    const path = target ? this.nav.findPath(s.x, s.z, target.x, target.z) : null;
    if (!path) {
      s.state = 'idle';
      s.timer = 2 + this.rand() * 3;
      return;
    }
    s.path = path.slice(1);
    s.state = 'walk';
  }

  greet(s) {
    s.state = 'greet';
    s.timer = 2.8;
    s.greetTime = 0;
    s.cool = this.cooldown;
    s.bubble = this.greetings[Math.floor(this.rand() * this.greetings.length)];
    if (!s.el) {
      s.el = document.createElement('div');
      s.el.className = 'bubble';
      this.overlay.appendChild(s.el);
    }
    s.el.textContent = s.bubble;
  }

  update(dt, playerPos, width, height) {
    let assigned = 0; // 每帧最多给一个学生重新规划路径
    for (const s of this.list) {
      const dx = playerPos.x - s.x, dz = playerPos.z - s.z;
      const dist = Math.hypot(dx, dz);
      s.cool = Math.max(0, s.cool - dt);

      // 走进 5.5 m 时掷一次骰子，决定这次要不要打招呼
      if (dist < 5.5 && !s.inRange) {
        s.inRange = true;
        if (s.cool <= 0 && s.state !== 'greet' && this.rand() < this.chance) this.greet(s);
      } else if (dist > 8) {
        s.inRange = false;
      }

      if (s.state === 'greet') {
        s.timer -= dt;
        s.greetTime += dt;
        s.heading = dampAngle(s.heading, Math.atan2(dx, dz), 10, dt);
        if (s.timer <= 0) {
          s.state = 'walk';
          s.el.style.display = 'none';
        }
      } else if (s.state === 'idle') {
        s.timer -= dt;
        if (s.timer <= 0) {
          if (assigned < 1) {
            this.assign(s);
            assigned++;
          } else {
            s.timer = 0.3; // 排队等下一帧
          }
        }
      } else if (dist > 1.3) {
        // 角色挡在面前时停下让路
        const target = s.path[0];
        if (!target) {
          s.state = 'idle';
          s.timer = 2 + this.rand() * 4;
        } else if (this.world.isWalkable(target.x, target.z, 1)) {
          // 路线要进楼：学生不进楼，重新找个目标
          s.path = [];
          s.state = 'idle';
          s.timer = 0.5;
        } else {
          const tx = target.x - s.x, tz = target.z - s.z;
          const d = Math.hypot(tx, tz);
          if (d < 0.6) {
            s.path.shift();
          } else {
            s.x += (tx / d) * s.speed * dt;
            s.z += (tz / d) * s.speed * dt;
            s.heading = dampAngle(s.heading, Math.atan2(tx, tz), 8, dt);
            s.phase += dt * (4 + s.speed * 3);
          }
        }
      }
    }
    this.write();
    this.placeBubbles(width, height);
  }

  /** 把每个学生的各部件矩阵写进 InstancedMesh */
  write() {
    const { body, head, hair, arm, leg, pack } = this.parts;
    for (const s of this.list) {
      const i = s.index;
      const walking = s.state === 'walk';
      const swing = walking ? Math.sin(s.phase) * 0.6 : 0;
      const bob = walking ? Math.abs(Math.sin(s.phase)) * 0.04 : 0;
      const y = GROUND_Y + bob;
      const cos = Math.cos(s.heading), sin = Math.sin(s.heading);

      _dummy.rotation.set(0, s.heading, 0);
      _dummy.position.set(s.x, y, s.z);
      _dummy.updateMatrix();
      body.setMatrixAt(i, _dummy.matrix);
      head.setMatrixAt(i, _dummy.matrix);
      hair.setMatrixAt(i, _dummy.matrix);
      pack.setMatrixAt(i, _dummy.matrix);
      if (s.tailSlot !== undefined) this.tails.setMatrixAt(s.tailSlot, _dummy.matrix);

      const limb = (mesh, slot, lx, ly, rx) => {
        _dummy.rotation.set(rx, s.heading, 0);
        _dummy.position.set(s.x + lx * cos, y + ly, s.z - lx * sin);
        _dummy.updateMatrix();
        mesh.setMatrixAt(slot, _dummy.matrix);
      };
      const wave = s.state === 'greet' ? -2.5 + Math.sin(s.greetTime * 12) * 0.35 : -swing * 0.8;
      limb(arm, i * 2, -0.34, 1.36, s.state === 'greet' ? -0.15 : -swing * 0.8);
      limb(arm, i * 2 + 1, 0.34, 1.36, wave);
      limb(leg, i * 2, -0.12, 0.74, swing);
      limb(leg, i * 2 + 1, 0.12, 0.74, -swing);
    }
    for (const mesh of Object.values(this.parts)) mesh.instanceMatrix.needsUpdate = true;
    if (this.tails) this.tails.instanceMatrix.needsUpdate = true;
  }

  placeBubbles(width, height) {
    this.camera.updateMatrixWorld();
    for (const s of this.list) {
      if (s.state !== 'greet' || !s.el) continue;
      _v.set(s.x, GROUND_Y + 2.35, s.z).applyMatrix4(this.camera.matrixWorldInverse);
      const inFront = _v.z < -0.5;
      _v.applyMatrix4(this.camera.projectionMatrix);
      if (!inFront || Math.abs(_v.x) > 1.2 || Math.abs(_v.y) > 1.2) {
        s.el.style.display = 'none';
        continue;
      }
      s.el.style.display = '';
      const x = (_v.x * 0.5 + 0.5) * width;
      const y = (-_v.y * 0.5 + 0.5) * height;
      s.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }
}
