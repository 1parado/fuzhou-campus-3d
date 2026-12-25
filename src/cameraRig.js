import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEG, clamp, easeInOut } from './utils.js';

const _v = new THREE.Vector3();

function poseFrom(target, distance, pitchDeg, azimuth) {
  const polar = (90 - pitchDeg) * DEG;
  return new THREE.Vector3(
    target.x + distance * Math.sin(polar) * Math.sin(azimuth),
    target.y + distance * Math.cos(polar),
    target.z + distance * Math.sin(polar) * Math.cos(azimuth),
  );
}

export class CameraRig {
  constructor(camera, dom, cfg) {
    this.camera = camera;
    this.cfg = cfg;
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.9;

    const xs = cfg.campusOutline.map((p) => p[0]);
    const zs = cfg.campusOutline.map((p) => p[1]);
    this.bounds = {
      minX: Math.min(...xs), maxX: Math.max(...xs),
      minZ: Math.min(...zs), maxZ: Math.max(...zs),
    };

    this.mode = 'overview';
    this.anim = null;
    this.onModeChange = null;
    this.interior = false;
    this.interiorDistance = null;
    this.playerTarget = null;

    const o = cfg.camera.overview;
    const target = new THREE.Vector3(o.target[0], 0, o.target[1]);
    this.controls.target.copy(target);
    this.camera.position.copy(poseFrom(target, this.initialDistance(), o.pitchDeg, (o.azimuthDeg ?? 0) * DEG));
    this.applyLimits('overview');
    this.controls.update();
  }

  /** 竖屏时把镜头拉远，保证整个校区都在画面内 */
  initialDistance() {
    const o = this.cfg.camera.overview;
    return o.distance * clamp(1.25 / this.camera.aspect, 1, 2.4);
  }

  applyLimits(mode) {
    const c = this.interior && mode === 'follow' ? this.cfg.camera.interior ?? this.cfg.camera.follow : this.cfg.camera[mode];
    this.controls.minDistance = c.minDistance;
    this.controls.maxDistance = mode === 'overview' ? Math.max(c.maxDistance, this.initialDistance() * 1.15) : c.maxDistance;
    this.controls.minPolarAngle = mode === 'overview' ? 8 * DEG : 12 * DEG;
    this.controls.maxPolarAngle = mode === 'overview' ? 78 * DEG : 86 * DEG;
    this.controls.enablePan = mode === 'overview';
  }

  get azimuth() {
    const dx = this.camera.position.x - this.controls.target.x;
    const dz = this.camera.position.z - this.controls.target.z;
    return Math.atan2(dx, dz);
  }

  /** 相机在地面上的前方（用于把键盘输入换算成移动方向） */
  get forward() {
    _v.subVectors(this.controls.target, this.camera.position);
    _v.y = 0;
    const len = _v.length();
    return len > 1e-4 ? { x: _v.x / len, z: _v.z / len } : { x: 0, z: -1 };
  }

  setMode(mode, opts = {}) {
    const c = this.interior && mode === 'follow' ? this.cfg.camera.interior ?? this.cfg.camera.follow : this.cfg.camera[mode];
    const azimuth = opts.azimuth ?? this.azimuth;
    const target = mode === 'follow'
      ? opts.target.clone()
      : new THREE.Vector3(opts.focus ? opts.focus.x : c.target[0], 0, opts.focus ? opts.focus.z : c.target[1]);
    const distance = opts.distance
      ?? (mode === 'overview' ? this.initialDistance() : this.interiorDistance ?? c.distance);
    const pitch = opts.pitchDeg ?? c.pitchDeg;
    this.mode = mode;
    this.anim = {
      t: 0,
      duration: opts.duration ?? 1,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: poseFrom(target, distance, pitch, azimuth),
      toTarget: target,
    };
    this.controls.enabled = false;
    this.onModeChange?.(mode);
  }

  toggle(playerTarget) {
    this.setMode(this.mode === 'overview' ? 'follow' : 'overview', { target: playerTarget });
  }

  reset() {
    this.setMode('overview', { azimuth: (this.cfg.camera.overview.azimuthDeg ?? 0) * DEG });
  }

  focusOn(point, distance) {
    this.setMode('overview', { focus: point, distance });
  }

  /** 进入/离开建筑：跟随视角切到俯视室内的近景，distance 可按建筑大小覆盖 */
  setInterior(on, distance) {
    const next = on ? distance ?? null : null;
    if (this.interior === on && this.interiorDistance === next) return;
    this.interior = on;
    this.interiorDistance = next;
    if (this.mode === 'follow' && this.playerTarget) {
      this.setMode('follow', { target: this.playerTarget, distance: next ?? undefined, duration: 0.6 });
    }
  }

  update(dt, playerTarget) {
    this.playerTarget = playerTarget;
    const a = this.anim;
    if (a) {
      if (this.mode === 'follow') {
        // 过渡期间角色仍在移动，让终点跟着角色走，避免结束时跳变
        _v.subVectors(playerTarget, a.toTarget);
        if (_v.lengthSq() > 0) {
          a.toTarget.copy(playerTarget);
          a.toPos.add(_v);
        }
      }
      a.t = Math.min(1, a.t + dt / a.duration);
      const k = easeInOut(a.t);
      this.camera.position.lerpVectors(a.fromPos, a.toPos, k);
      this.controls.target.lerpVectors(a.fromTarget, a.toTarget, k);
      this.camera.lookAt(this.controls.target);
      if (a.t >= 1) {
        this.anim = null;
        this.applyLimits(this.mode);
        this.controls.enabled = true;
        this.controls.update();
      }
      return;
    }

    if (this.mode === 'follow') {
      _v.subVectors(playerTarget, this.controls.target);
      this.camera.position.add(_v);
      this.controls.target.copy(playerTarget);
    } else {
      const b = this.bounds, t = this.controls.target;
      const cx = clamp(t.x, b.minX, b.maxX);
      const cz = clamp(t.z, b.minZ, b.maxZ);
      const cy = 0;
      if (cx !== t.x || cz !== t.z || cy !== t.y) {
        this.camera.position.x += cx - t.x;
        this.camera.position.y += cy - t.y;
        this.camera.position.z += cz - t.z;
        t.set(cx, cy, cz);
      }
    }
    this.controls.update();
  }
}
