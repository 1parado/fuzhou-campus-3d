import * as THREE from 'three';
import { inObb } from './collision.js';

const _v = new THREE.Vector3();

export class PoiLayer {
  constructor({ cfg, camera, overlay, scene, buildings, sports, onSelect }) {
    this.camera = camera;
    this.overlay = overlay;
    this.onSelect = onSelect;
    this.items = [];
    this.activeId = null;
    this.interiorId = null;
    this.pickables = [...buildings.meshes, ...sports.meshes];
    this.raycaster = new THREE.Raycaster();
    this.circles = [];

    for (const p of cfg.pois) {
      const building = buildings.info.find((x) => x.id === p.buildingId) ?? null;
      const sport = sports.rects.find((x) => x.id === p.sportId) ?? null;
      const ground = building?.door
        ?? (building ? { x: building.x, z: building.z } : sport ? { x: sport.cx, z: sport.cz } : { x: p.x ?? 0, z: p.z ?? 0 });
      const anchorY = building ? building.height + 6 : sport ? sport.anchorY : 8;
      const entry = p.entry
        ? { x: p.entry[0], z: p.entry[1] }
        : building?.entryPoint ?? { x: ground.x, z: ground.z };

      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'poi';
      el.dataset.id = p.id;
      el.title = p.name;
      el.innerHTML = `<span class="poi__icon">${p.icon ?? '📍'}</span><span class="poi__name"></span>`;
      el.querySelector('.poi__name').textContent = p.name;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelect?.(p.id);
      });
      overlay.appendChild(el);

      this.items.push({
        ...p,
        el,
        building,
        sport,
        ground,
        entry,
        anchor: new THREE.Vector3(ground.x, anchorY, ground.z),
        radius: p.triggerRadius ?? 14,
        near: false,
        pillarIndex: -1,
      });
    }

    // 室内热点（教室、书架、窗口等）：只有进入对应建筑后才显示；一层二层都有
    for (const it of buildings.interiors ?? []) {
      for (const level of it.levels ?? []) {
        for (const h of level.hotspots) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'poi poi--room';
        el.dataset.id = h.id;
        el.title = h.name;
        el.innerHTML = `<span class="poi__icon">${h.icon ?? '📍'}</span><span class="poi__name"></span>`;
        el.querySelector('.poi__name').textContent = h.name;
        el.style.display = 'none';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onSelect?.(h.id);
        });
        overlay.appendChild(el);
        this.items.push({
          ...h,
          el,
          building: null,
          sport: null,
          ground: { x: h.x, z: h.z },
          entry: { x: h.x, z: h.z },
          anchor: new THREE.Vector3(h.x, h.y, h.z),
          radius: 2.6,
          near: false,
          pillarIndex: -1,
          interior: it.buildingId,
          lv: h.lv ?? 0,
          shown: false,
        });
        }
      }
    }

    // 门前立柱与地面光圈（实例化渲染）
    const pillarItems = this.items.filter((it) => it.building?.door);
    const poleGeo = new THREE.CylinderGeometry(0.16, 0.16, 3.2, 10);
    poleGeo.translate(0, 1.6, 0);
    const ringGeo = new THREE.RingGeometry(0.85, 1.2, 28);
    ringGeo.rotateX(-Math.PI / 2);

    this.poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), Math.max(1, pillarItems.length));
    this.rings = new THREE.InstancedMesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }),
      Math.max(1, pillarItems.length),
    );
    this.poles.count = pillarItems.length;
    this.rings.count = pillarItems.length;

    const dummy = new THREE.Object3D();
    pillarItems.forEach((it, i) => {
      it.pillarIndex = i;
      // 立柱立在门洞一侧，不能堵住入口
      const door = buildings.doors?.find((d) => d.buildingId === it.building.id && d.kind === 'entry');
      let px = it.ground.x, pz = it.ground.z;
      if (door) {
        const out = it.building.outward ?? { x: 0, z: 0 };
        const side = door.width / 2 + 0.9;
        // dir 是沿墙方向：立柱放在门扇末端的墙边，再往外挪一点
        px = door.x + door.dirX * (door.width / 2 + side) + out.x * 0.6;
        pz = door.z + door.dirZ * (door.width / 2 + side) + out.z * 0.6;
      }
      dummy.position.set(px, 0.2, pz);
      dummy.updateMatrix();
      this.poles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(it.ground.x, 0.26, it.ground.z);
      dummy.updateMatrix();
      this.rings.setMatrixAt(i, dummy.matrix);
      this.circles.push({ x: px, z: pz, r: 0.35 });
    });
    this.poles.instanceMatrix.needsUpdate = true;
    this.rings.instanceMatrix.needsUpdate = true;
    this.poles.computeBoundingSphere();
    this.rings.computeBoundingSphere();
    this.poles.frustumCulled = false;
    this.rings.frustumCulled = false;
    scene.add(this.poles, this.rings);

    this.baseColors = new Map();
    for (const it of this.items) {
      this.baseColors.set(it.id, new THREE.Color(cfg.theme.colors[it.type] ?? '#4f6fd0'));
    }
    this.refreshTints();

    this.you = document.createElement('div');
    this.you.className = 'you';
    this.you.innerHTML = '<span>你在这里</span>';
    this.you.style.display = 'none';
    overlay.appendChild(this.you);
  }

  get(id) {
    return this.items.find((it) => it.id === id) ?? null;
  }

  /** 当前角色所在的建筑；传 null 表示在室外 */
  setInterior(buildingId) {
    this.interiorId = buildingId;
  }

  setActive(id) {
    this.activeId = id;
    for (const it of this.items) it.el.classList.toggle('is-active', it.id === id);
    this.refreshTints();
  }

  refreshTints() {
    const c = new THREE.Color();
    for (const it of this.items) {
      if (it.pillarIndex < 0) continue;
      c.copy(this.baseColors.get(it.id));
      if (it.id === this.activeId || it.near) c.lerp(new THREE.Color('#ffffff'), 0.35);
      this.poles.setColorAt(it.pillarIndex, c);
      this.rings.setColorAt(it.pillarIndex, c);
    }
    if (this.poles.instanceColor) this.poles.instanceColor.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
  }

  nearIds() {
    return this.items.filter((it) => it.near).map((it) => it.id);
  }

  update(playerPos, width, height, showPlayerMarker, playerLv = 0) {
    this.camera.updateMatrixWorld();
    for (const it of this.items) {
      if (it.interior && (it.interior !== this.interiorId || (it.lv ?? 0) !== playerLv)) {
        if (it.shown !== false) {
          it.el.style.display = 'none';
          it.shown = false;
        }
        continue;
      }
      _v.copy(it.anchor).applyMatrix4(this.camera.matrixWorldInverse);
      const inFront = _v.z < -0.5;
      _v.applyMatrix4(this.camera.projectionMatrix);
      const visible = inFront && Math.abs(_v.x) < 1.2 && Math.abs(_v.y) < 1.2;
      if (!visible) {
        if (it.shown !== false) {
          it.el.style.display = 'none';
          it.shown = false;
        }
      } else {
        if (it.shown !== true) {
          it.el.style.display = '';
          it.shown = true;
        }
        const x = (_v.x * 0.5 + 0.5) * width;
        const y = (-_v.y * 0.5 + 0.5) * height;
        it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }

      const near = (it.lv ?? 0) === playerLv && Math.hypot(playerPos.x - it.entry.x, playerPos.z - it.entry.z) < it.radius;
      if (near !== it.near) {
        it.near = near;
        it.el.classList.toggle('is-near', near);
        this.refreshTints();
      }
    }

    if (showPlayerMarker) {
      _v.set(playerPos.x, 3.2 + (playerLv ? 3.6 : 0), playerPos.z).applyMatrix4(this.camera.matrixWorldInverse);
      const inFront = _v.z < -0.5;
      _v.applyMatrix4(this.camera.projectionMatrix);
      if (inFront) {
        const x = (_v.x * 0.5 + 0.5) * width;
        const y = (-_v.y * 0.5 + 0.5) * height;
        this.you.style.display = '';
        this.you.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      } else {
        this.you.style.display = 'none';
      }
    } else if (this.you.style.display !== 'none') {
      this.you.style.display = 'none';
    }
  }

  /** 屏幕坐标拾取：命中建筑或运动场地时返回对应点位 */
  pick(clientX, clientY, rect) {
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (!hits.length) return null;
    return this.poiAt(hits[0].point.x, hits[0].point.z);
  }

  poiAt(x, z) {
    for (const it of this.items) {
      if (it.building && it.building.obbs.some((o) => inObb(x, z, o, 0.6))) return it.id;
      if (it.sport && inObb(x, z, it.sport, 0.6)) return it.id;
    }
    return null;
  }
}
