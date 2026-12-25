import * as THREE from 'three';
import { GeoBuilder, addWalls, addBox, addGableRoof, addArchRoof, addCylinder, addCone } from '../geo.js';
import { DEG, clamp } from '../utils.js';
import { makeSignAtlas, makeFloorTexture, makeCourtTexture } from '../textures.js';
import { makeObb } from '../collision.js';
import { layoutInterior, FURNITURE_COLORS, WALL_T, FLOOR_H, PART_T } from './interiors.js';

const TILE_STYLE = {
  academic: 'window',
  library: 'window',
  lab: 'window',
  admin: 'window',
  dorm: 'balcony',
  canteen: 'glass',
  market: 'glass',
  gym: 'glass',
  gate: 'window',
};

const FLOOR_Y = 0.21;

/** 在盒子的某个立面上贴一块矩形（门牌、楼名牌） */
function addFaceQuad(builder, side, cx, cz, w, d, along, halfW, y0, y1, out, uv) {
  const uvs = uv ? [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]] : undefined;
  if (side === 'S') {
    const z = cz + d / 2 + out, x0 = cx + along - halfW, x1 = cx + along + halfW;
    builder.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, 1], uvs);
  } else if (side === 'N') {
    const z = cz - d / 2 - out, x0 = cx + along - halfW, x1 = cx + along + halfW;
    builder.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], [0, 0, -1], uvs);
  } else if (side === 'E') {
    const x = cx + w / 2 + out, z0 = cz + along - halfW, z1 = cz + along + halfW;
    builder.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], [1, 0, 0], uvs);
  } else {
    const x = cx - w / 2 - out, z0 = cz + along - halfW, z1 = cz + along + halfW;
    builder.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], [-1, 0, 0], uvs);
  }
}

/** 侧面序号 -> 把"标准侧面（S 面）"坐标转到建筑自身坐标 */
function rotSide(x, z, k) {
  switch (k) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
}

const SIDE_INDEX = { S: 0, E: 1, N: 2, W: 3 };

export function buildBuildings(cfg, mats) {
  const colors = cfg.theme.colors;
  const roofColors = cfg.theme.roofColors ?? {};
  const inner = cfg.theme.interior ?? {};
  const styles = cfg.theme.interiorStyles ?? {};
  const group = new THREE.Group();
  const meshes = [];
  const info = [];
  const obstacles = [];
  const circles = [];
  const aprons = [];
  const walkRects = [];
  const doors = [];
  const interiors = [];
  const openings = [];
  const ramps = [];
  const interactables = [];

  const wallBuilders = new Map();
  const roofBuilders = new Map();
  const plainBuilders = new Map();
  const innerBuilders = new Map();
  const furnBuilders = new Map();
  const floors = []; // 每栋有室内的建筑一块地板，材质按建筑类型区分
  const signBuilder = new GeoBuilder();
  const get = (map, key) => {
    if (!map.has(key)) map.set(key, new GeoBuilder());
    return map.get(key);
  };

  const signTexts = [];
  const signIndex = new Map();
  const signId = (text) => {
    if (!signIndex.has(text)) {
      signIndex.set(text, signTexts.length);
      signTexts.push(text);
    }
    return signIndex.get(text);
  };
  for (const b of cfg.buildings) signId(b.type === 'gate' ? cfg.meta.school : b.sign ?? b.name);
  const atlas = makeSignAtlas(signTexts);

  for (const b of cfg.buildings) {
    const rot = (b.rotationDeg ?? 0) * DEG;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const M = new THREE.Matrix4().makeRotationY(rot).setPosition(b.x, 0, b.z);
    const wallColor = b.color ?? colors[b.type] ?? '#cccccc';
    const roofColor = b.roofColor ?? roofColors[b.type] ?? '#666b73';
    const style = b.tileStyle ?? TILE_STYLE[b.type] ?? 'window';
    const toWorld = (lx, lz) => [b.x + lx * cos + lz * sin, b.z - lx * sin + lz * cos];
    const entry = {
      id: b.id, name: b.name, type: b.type, x: b.x, z: b.z, height: 0,
      obbs: [], door: null, outward: null, entryPoint: null, apron: null, interior: null,
    };

    if (b.type === 'gate') {
      const h = b.height ?? 10;
      const pw = 3.2;
      const half = b.w / 2 - pw / 2;
      const pb = get(plainBuilders, wallColor);
      const rb = get(roofBuilders, roofColor);
      pb.setTransform(M);
      rb.setTransform(M);
      for (const s of [-1, 1]) {
        addBox(pb, s * half, h / 2, 0, pw, h, b.d);
        const [cx, cz] = toWorld(s * half, 0);
        const o = makeObb(cx, cz, pw / 2, b.d / 2, rot);
        entry.obbs.push(o);
        obstacles.push(o);
      }
      const beamW = b.w + 1.2, beamD = b.d + 0.6;
      addBox(rb, 0, h - 2, 0, beamW, 4, beamD);
      const sw = Math.min(b.w - 4, 16), sh = sw / 4;
      const uv = atlas.uvFor(signId(cfg.meta.school));
      signBuilder.setTransform(M);
      for (const side of ['S', 'N']) {
        addFaceQuad(signBuilder, side, 0, 0, beamW, beamD, 0, sw / 2, h - 2 - sh / 2, h - 2 + sh / 2, 0.08, uv);
      }
      entry.height = h;
      info.push(entry);
      continue;
    }

    const parts = b.parts?.length ? b.parts : [{ dx: 0, dz: 0, w: b.w, d: b.d, floors: b.floors, height: b.height }];
    const hasInterior = !!b.interior;
    const main = parts[0];
    const wb = get(wallBuilders, `${wallColor}|${style}`);
    const rb = get(roofBuilders, roofColor);
    const pb = get(plainBuilders, wallColor);
    // 有室内的建筑：上层与屋顶单独成组，进入时隐藏
    const upper = hasInterior ? { walls: new GeoBuilder(), roofs: new GeoBuilder(), plains: new GeoBuilder(), inner: new GeoBuilder() } : null;
    const upWalls = hasInterior ? upper.walls : wb;
    const upRoofs = hasInterior ? upper.roofs : rb;
    const upPlains = hasInterior ? upper.plains : pb;

    let maxH = 0;
    parts.forEach((p, index) => {
      const h = p.height ?? b.height ?? (p.floors ?? 1) * FLOOR_H;
      maxH = Math.max(maxH, h);
      const colsX = Math.max(1, Math.round(p.w / 4.2));
      const colsZ = Math.max(1, Math.round(p.d / 4.2));
      const rows = Math.max(1, Math.round(h / FLOOR_H));
      const footprint = makeObb(...toWorld(p.dx, p.dz), p.w / 2, p.d / 2, rot);
      entry.obbs.push(footprint);

      const isMainInterior = hasInterior && index === 0;
      const y0 = isMainInterior ? FLOOR_H : 0;
      const rowsUp = Math.max(1, rows - (isMainInterior ? 1 : 0));
      upWalls.setTransform(M);
      addWalls(upWalls, p.dx, p.dz, p.w, p.d, y0, h, colsX, colsZ, rowsUp);

      const roof = p.roof ?? b.roof ?? 'flat';
      upRoofs.setTransform(M);
      if (roof === 'gable') {
        const rise = clamp(Math.min(p.w, p.d) * 0.32, 2, 6);
        if (p.d > p.w) {
          upRoofs.setTransform(M.clone().multiply(new THREE.Matrix4().makeTranslation(p.dx, 0, p.dz)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
          addGableRoof(upRoofs, 0, 0, p.d, p.w, h, rise);
        } else {
          addGableRoof(upRoofs, p.dx, p.dz, p.w, p.d, h, rise);
        }
      } else if (roof === 'arch') {
        const rise = Math.min(p.w, p.d) * 0.3;
        if (p.d > p.w) {
          upRoofs.setTransform(M.clone().multiply(new THREE.Matrix4().makeTranslation(p.dx, 0, p.dz)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
          addArchRoof(upRoofs, 0, 0, p.d, p.w, h, rise);
        } else {
          addArchRoof(upRoofs, p.dx, p.dz, p.w, p.d, h, rise);
        }
      } else {
        addBox(upRoofs, p.dx, h + 0.25, p.dz, p.w + 0.8, 0.5, p.d + 0.8);
        // 屋顶设备
        const unit = get(plainBuilders, '#9aa0a6');
        unit.setTransform(M);
        for (const ux of [-0.28, 0.28]) {
          addBox(unit, p.dx + ux * p.w, h + 1.0, p.dz, 2.2, 1.0, 1.6);
        }
      }

      if (!isMainInterior) obstacles.push(footprint);
    });

    for (const t of b.towers ?? []) {
      const th = maxH + (t.extraFloors ?? 2) * FLOOR_H;
      upPlains.setTransform(M);
      addCylinder(upPlains, t.dx, t.dz, t.radius, 0, th, 14);
      upRoofs.setTransform(M);
      addCone(upRoofs, t.dx, t.dz, t.radius * 1.25, th, t.radius * 1.9, 14);
      const [cx, cz] = toWorld(t.dx, t.dz);
      // 塔楼属于上层体量，进入室内后会隐藏，所以它在室内地面范围内不参与碰撞
      const skipRect = hasInterior ? makeObb(...toWorld(main.dx, main.dz), main.w / 2, main.d / 2, rot) : null;
      circles.push({ x: cx, z: cz, r: t.radius, skipRect });
      entry.height = Math.max(entry.height, th);
    }
    entry.height = Math.max(entry.height, maxH);

    // ---------- 室内 ----------
    if (hasInterior) {
      const layout = layoutInterior(b, main);
      const look = { floor: inner.floor ?? '#d9d2c5', floorStyle: inner.floorStyle ?? 'tile', wall: inner.wall ?? '#f1ede4', court: false, ...(styles[b.type] ?? {}) };
      const innerWall = get(innerBuilders, look.wall);
      const partM = M.clone().multiply(new THREE.Matrix4().makeTranslation(main.dx, 0, main.dz));
      const toPartWorld = (lx, lz) => toWorld(lx + main.dx, lz + main.dz);
      const side = layout.entry.side;
      const k = SIDE_INDEX[side];

      // 一层外墙（含入口门洞）
      for (const s of ['S', 'E', 'N', 'W']) {
        const kk = SIDE_INDEX[s];
        const isEntry = s === side;
        const halfLen = kk % 2 === 0 ? main.w / 2 : main.d / 2;
        const depth = kk % 2 === 0 ? main.d / 2 : main.w / 2;
        const gx = isEntry ? rotSide(layout.entry.offset, 0, kk)[0] : 0;
        const gw = isEntry ? layout.entry.width : 0;
        const gh = isEntry ? layout.entry.height : 0;
        const T = partM.clone().multiply(new THREE.Matrix4().makeRotationY(kk * Math.PI / 2));
        wb.setTransform(T);
        innerWall.setTransform(T);
        const zOut = depth, zIn = depth - WALL_T;
        const seg = (x0, x1, y0, y1, capPlusX, capMinusX, collide = true) => {
          if (x1 - x0 < 0.02) return;
          const cols = Math.max(1, Math.round((x1 - x0) / 4.2));
          wb.quad([x0, y0, zOut], [x1, y0, zOut], [x1, y1, zOut], [x0, y1, zOut], [0, 0, 1], [[0, 0], [cols, 0], [cols, 1], [0, 1]]);
          innerWall.quad([x1, y0, zIn], [x0, y0, zIn], [x0, y1, zIn], [x1, y1, zIn], [0, 0, -1]);
          if (capPlusX) innerWall.quad([x1, y0, zOut], [x1, y0, zIn], [x1, y1, zIn], [x1, y1, zOut], [1, 0, 0]);
          if (capMinusX) innerWall.quad([x0, y0, zIn], [x0, y0, zOut], [x0, y1, zOut], [x0, y1, zIn], [-1, 0, 0]);
          if (!collide) return;
          // 碰撞：标准侧面坐标 -> 建筑坐标
          const [lx, lz] = rotSide((x0 + x1) / 2, depth - WALL_T / 2, kk);
          const hw = (x1 - x0) / 2, hd = WALL_T / 2;
          obstacles.push(makeObb(...toPartWorld(lx, lz), kk % 2 === 0 ? hw : hd, kk % 2 === 0 ? hd : hw, rot));
        };
        if (isEntry) {
          const g0 = gx - gw / 2, g1 = gx + gw / 2;
          seg(-halfLen, g0, 0, FLOOR_H, true, false);
          seg(g1, halfLen, 0, FLOOR_H, false, true);
          if (gh < FLOOR_H) {
            seg(g0, g1, gh, FLOOR_H, false, false, false);
            innerWall.quad([g0, gh, zOut], [g1, gh, zOut], [g1, gh, zIn], [g0, gh, zIn], [0, -1, 0]);
          }
          // 入口门、雨棚、台阶
          const [hx, hz] = rotSide(gx - gw / 2, depth - WALL_T / 2, kk);
          const [dxl, dzl] = rotSide(1, 0, kk);
          const [whx, whz] = toPartWorld(hx, hz);
          const [wdx, wdz] = toWorld(dxl, dzl);
          doors.push({
            id: `${b.id}-entry`,
            buildingId: b.id,
            kind: 'entry',
            x: whx,
            z: whz,
            dirX: wdx - b.x,
            dirZ: wdz - b.z,
            width: gw,
            height: gh,
            swing: 1,
            collider: makeObb(...toPartWorld(...rotSide(gx, depth - WALL_T / 2, kk)), kk % 2 === 0 ? gw / 2 : 0.12, kk % 2 === 0 ? 0.12 : gw / 2, rot),
          });
          const canopy = get(roofBuilders, roofColor);
          canopy.setTransform(T);
          addBox(canopy, gx, 3.05, depth + 0.9, gw + 1.6, 0.25, 1.8);
          const step = get(plainBuilders, '#b9b3a8');
          step.setTransform(T);
          addBox(step, gx, 0.1, depth + 0.9, gw + 1.2, 0.2, 1.8);
        } else {
          seg(-halfLen, halfLen, 0, FLOOR_H, false, false);
        }
      }

      // 楼梯：台阶、扶手与碰撞（台阶属于一层，始终可见）
      const st = layout.stairs;
      if (st) {
        const stepB = get(plainBuilders, '#c9c2b6');
        const railB = get(plainBuilders, '#8a8f96');
        stepB.setTransform(partM);
        railB.setTransform(partM);
        const len = st.axis === 'x' ? st.w : st.d;
        const wid = st.axis === 'x' ? st.d : st.w;
        const steps = 18;
        for (let i = 0; i < steps; i++) {
          const along = st.sign * (-len / 2 + ((i + 0.5) * len) / steps);
          const run = len / steps;
          const top = ((i + 1) / steps) * FLOOR_H;
          if (st.axis === 'x') {
            addBox(stepB, st.x + along, top / 2 + FLOOR_Y, st.z, run, top, wid);
            for (const sd of [-1, 1]) {
              addBox(railB, st.x + along, top + 0.45 + FLOOR_Y, st.z + sd * (wid / 2 - 0.04), run, 0.9, 0.08);
            }
          } else {
            addBox(stepB, st.x, top / 2 + FLOOR_Y, st.z + along, wid, top, run);
            for (const sd of [-1, 1]) {
              addBox(railB, st.x + sd * (wid / 2 - 0.04), top + 0.45 + FLOOR_Y, st.z + along, 0.08, 0.9, run);
            }
          }
        }
        // 坡道本身：位置决定脚下高度
        const [rx, rz] = toPartWorld(st.x, st.z);
        ramps.push({
          buildingId: b.id,
          cx: rx, cz: rz,
          hw: st.axis === 'x' ? len / 2 : wid / 2,
          hd: st.axis === 'x' ? wid / 2 : len / 2,
          cos: Math.cos(rot), sin: Math.sin(rot),
          axis: st.axis, sign: st.sign, y0: 0, y1: FLOOR_H,
        });
        // 两侧扶手两层都挡；低端只挡二层（防止从二层掉下去），高端只挡一层（防止从一层穿上去）
        const railT = 0.1;
        for (const sd of [-1, 1]) {
          const [ox, oz] = st.axis === 'x' ? [0, sd * (wid / 2 + railT / 2)] : [sd * (wid / 2 + railT / 2), 0];
          obstacles.push(makeObb(
            ...toPartWorld(st.x + ox, st.z + oz),
            st.axis === 'x' ? len / 2 : railT / 2,
            st.axis === 'x' ? railT / 2 : len / 2,
            rot, -1,
          ));
        }
        for (const [end, lv] of [[-1, 1], [1, 0]]) {
          const off = end * st.sign * (len / 2 + 0.15);
          const [ox, oz] = st.axis === 'x' ? [off, 0] : [0, off];
          obstacles.push(makeObb(
            ...toPartWorld(st.x + ox, st.z + oz),
            st.axis === 'x' ? 0.1 : wid / 2,
            st.axis === 'x' ? wid / 2 : 0.1,
            rot, lv,
          ));
        }
      }

      // 隔墙、房门、敞口、家具：一层与二层各生成一遍
      const up2 = { floor: new GeoBuilder(), walls: new GeoBuilder(), rails: new GeoBuilder(), furn: new Map() };
      const get2 = (color) => {
        if (!up2.furn.has(color)) up2.furn.set(color, new GeoBuilder());
        return up2.furn.get(color);
      };
      const levelInfo = [];
      for (const lv of [0, 1]) {
        const L = lv === 0 ? layout : layout.upper;
        const baseY = lv * FLOOR_H;

        const wallB = lv === 0 ? innerWall : up2.walls;
        wallB.setTransform(partM);
        for (const w of L.walls) {
          const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
          const cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2;
          const alongX = Math.abs(w.x1 - w.x0) >= Math.abs(w.z1 - w.z0);
          addBox(wallB, cx, baseY + FLOOR_H / 2, cz, alongX ? len : PART_T, FLOOR_H, alongX ? PART_T : len);
          obstacles.push(makeObb(...toPartWorld(cx, cz), alongX ? len / 2 : PART_T / 2, alongX ? PART_T / 2 : len / 2, rot, lv));
        }

        for (const d of L.doors) {
          const [hx, hz] = toPartWorld(d.x - d.width / 2, d.z);
          const [wdx, wdz] = toWorld(1, 0);
          doors.push({
            id: `${b.id}-${lv}-${d.x.toFixed(1)}-${d.z.toFixed(1)}`,
            buildingId: b.id,
            kind: 'room',
            lv,
            x: hx,
            z: hz,
            dirX: wdx - b.x,
            dirZ: wdz - b.z,
            width: d.width,
            height: d.height,
            swing: d.swing,
            collider: makeObb(...toPartWorld(d.x, d.z), d.width / 2, 0.12, rot, lv),
          });
        }

        // 门厅、楼梯间与走廊之间的敞口：没有门板，但同样要保证寻路能穿过
        for (const o of L.openings ?? []) {
          const [wdx, wdz] = toWorld(1, 0);
          const zone = makeObb(...toPartWorld(o.x, o.z), o.width / 2 + 0.3, 1.6, rot, lv);
          zone.door = { dirX: wdx - b.x, dirZ: wdz - b.z };
          openings.push(zone);
        }

        for (const f of L.furniture) {
          const color = f.color ?? inner[f.kind] ?? FURNITURE_COLORS[f.kind] ?? inner.desk ?? '#c9a57a';
          const fb = lv === 0 ? get(furnBuilders, color) : get2(color);
          fb.setTransform(partM);
          const y = (f.y ?? 0) + baseY;
          addBox(fb, f.x, y + f.h / 2 + FLOOR_Y, f.z, f.w, f.h, f.d);
          if (f.kind === 'pcDesk') {
            const screen = lv === 0 ? get(furnBuilders, inner.screen ?? '#2b3440') : get2(inner.screen ?? '#2b3440');
            screen.setTransform(partM);
            addBox(screen, f.x, y + f.h + 0.2 + FLOOR_Y, f.z, 0.5, 0.34, 0.05);
          } else if (f.kind === 'hoop') {
            const boardB = lv === 0 ? get(furnBuilders, '#f4f4f4') : get2('#f4f4f4');
            boardB.setTransform(partM);
            addBox(boardB, f.x + Math.sign(f.x) * -0.4, baseY + 3.0, f.z, 0.1, 1.1, 1.8);
          }
          // 纯装饰的家具（椅子、屏幕、货品等）不设碰撞，免得把通道堵死
          if (f.solid !== false && f.kind !== 'board' && f.kind !== 'hoop') {
            obstacles.push(makeObb(...toPartWorld(f.x, f.z), f.w / 2, f.d / 2, rot, lv));
          }
          if (f.act) {
            const [wx, wz] = toPartWorld(f.x, f.z);
            const seat = f.seat ? toPartWorld(f.seat.x, f.seat.z) : null;
            const look = f.look ? toPartWorld(f.look.x, f.look.z) : null;
            interactables.push({
              id: `${b.id}-${lv}-${f.kind}-${f.x.toFixed(1)}-${f.z.toFixed(1)}`,
              buildingId: b.id,
              lv,
              kind: f.kind,
              x: wx,
              z: wz,
              obb: makeObb(wx, wz, f.w / 2, f.d / 2, rot, lv),
              seat: seat ? { x: seat[0], z: seat[1] } : null,
              look: look ? { x: look[0], z: look[1] } : null,
              ...f.act,
            });
          }
        }

        levelInfo.push({
          lv,
          rooms: L.rooms.map((r) => ({
            id: r.id,
            name: r.name,
            kind: r.kind,
            obb: makeObb(...toPartWorld((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2), (r.x1 - r.x0) / 2, (r.z1 - r.z0) / 2, rot, lv),
          })),
          hotspots: L.hotspots.map((h) => {
            const [wx, wz] = toPartWorld(h.x, h.z);
            return { ...h, buildingId: b.id, lv, x: wx, z: wz, y: h.y + baseY };
          }),
        });
      }

      // 地面、天花与二层楼板：中间留出楼梯口
      const fw = main.w, fd = main.d;
      const hole = st ? { x0: st.x - st.w / 2, x1: st.x + st.w / 2, z0: st.z - st.d / 2, z1: st.z + st.d / 2 } : null;
      const uvOf = (x, z) => (look.court ? [(x + fw / 2) / fw, (fd / 2 - z) / fd] : [(x + fw / 2) / 3, (fd / 2 - z) / 3]);
      const slabs = (builder, y, up) => {
        builder.setTransform(partM);
        const rects = hole
          ? [
            [-fw / 2, -fd / 2, hole.x0, fd / 2],
            [hole.x1, -fd / 2, fw / 2, fd / 2],
            [hole.x0, -fd / 2, hole.x1, hole.z0],
            [hole.x0, hole.z1, hole.x1, fd / 2],
          ]
          : [[-fw / 2, -fd / 2, fw / 2, fd / 2]];
        for (const [ax, az, bx, bz] of rects) {
          if (bx - ax < 0.02 || bz - az < 0.02) continue;
          if (up) {
            builder.quad([ax, y, bz], [bx, y, bz], [bx, y, az], [ax, y, az], [0, 1, 0], [uvOf(ax, bz), uvOf(bx, bz), uvOf(bx, az), uvOf(ax, az)]);
          } else {
            builder.quad([bx, y, bz], [ax, y, bz], [ax, y, az], [bx, y, az], [0, -1, 0]);
          }
        }
      };
      const floorBuilder = new GeoBuilder();
      slabs(floorBuilder, FLOOR_Y, true);
      floors.push({ builder: floorBuilder, look });
      slabs(upper.inner, FLOOR_H, false);
      slabs(up2.floor, FLOOR_H + FLOOR_Y, true);

      // 二层楼梯口四周的栏杆（高端留出进出口）
      if (st) {
        const len = st.axis === 'x' ? st.w : st.d;
        const wid = st.axis === 'x' ? st.d : st.w;
        const y = FLOOR_H + FLOOR_Y + 0.5;
        up2.rails.setTransform(partM);
        for (const sd of [-1, 1]) {
          if (st.axis === 'x') addBox(up2.rails, st.x, y, st.z + sd * (wid / 2 + 0.04), len, 1.0, 0.08);
          else addBox(up2.rails, st.x + sd * (wid / 2 + 0.04), y, st.z, 0.08, 1.0, len);
        }
        const off = -st.sign * (len / 2 + 0.04);
        if (st.axis === 'x') addBox(up2.rails, st.x + off, y, st.z, 0.08, 1.0, wid);
        else addBox(up2.rails, st.x, y, st.z + off, wid, 1.0, 0.08);
      }

      const rect = makeObb(...toPartWorld(0, 0), main.w / 2, main.d / 2, rot, 0);
      walkRects.push(rect);
      walkRects.push(makeObb(...toPartWorld(0, 0), main.w / 2, main.d / 2, rot, 1));
      entry.interior = { rect, rooms: levelInfo[0].rooms, hotspots: levelInfo[0].hotspots };
      interiors.push({ buildingId: b.id, upper, up2, levels: levelInfo, rect, look });
    }

    // ---------- 门牌、楼名牌、入口铺装 ----------
    if (b.door) {
      const off = b.doorOffset ?? 0;
      const side = b.door;
      const h = main.height ?? b.height ?? (main.floors ?? 1) * FLOOR_H;
      const faceW = side === 'N' || side === 'S' ? main.w : main.d;
      const sw = Math.min(12, faceW * 0.7), sh = sw / 4;
      const signY = clamp(h - sh / 2 - 0.5, 4.4, 5.6);
      signBuilder.setTransform(M);
      addFaceQuad(signBuilder, side, main.dx, main.dz, main.w, main.d, off, sw / 2, signY - sh / 2, signY + sh / 2, 0.14, atlas.uvFor(signId(b.sign ?? b.name)));

      const local =
        side === 'S' ? [main.dx + off, main.dz + main.d / 2, 0, 1]
        : side === 'N' ? [main.dx + off, main.dz - main.d / 2, 0, -1]
        : side === 'E' ? [main.dx + main.w / 2, main.dz + off, 1, 0]
        : [main.dx - main.w / 2, main.dz + off, -1, 0];
      const [lx, lz, ox, oz] = local;
      const [dxw, dzw] = toWorld(lx, lz);
      const outward = toWorld(ox, oz);
      entry.door = { x: dxw, z: dzw };
      entry.outward = { x: outward[0] - b.x, z: outward[1] - b.z };

      const len = cfg.player?.apronLength ?? 6;
      const wid = cfg.player?.apronWidth ?? 8;
      const [ax, az] = toWorld(lx + ox * (len / 2), lz + oz * (len / 2));
      entry.apron = side === 'N' || side === 'S' ? makeObb(ax, az, wid / 2, len / 2, rot) : makeObb(ax, az, len / 2, wid / 2, rot);
      aprons.push(entry.apron);
      walkRects.push(entry.apron);
      const [ex, ez] = toWorld(lx + ox * 3.2, lz + oz * 3.2);
      entry.entryPoint = { x: ex, z: ez };
    }

    info.push(entry);
  }

  const addMesh = (builder, material, name, parent = group) => {
    if (builder.empty) return null;
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.name = name;
    parent.add(mesh);
    meshes.push(mesh);
    return mesh;
  };

  for (const [key, builder] of wallBuilders) {
    const [wall, style] = key.split('|');
    const mesh = addMesh(builder, mats.tile(wall, colors.window, style), 'walls');
    if (mesh) mesh.castShadow = true;
  }
  for (const [key, builder] of roofBuilders) {
    const mesh = addMesh(builder, mats.lambert(key), 'roofs');
    if (mesh) mesh.castShadow = true;
  }
  for (const [key, builder] of plainBuilders) {
    const mesh = addMesh(builder, mats.lambert(key), 'plains');
    if (mesh) mesh.castShadow = true;
  }
  for (const [key, builder] of innerBuilders) addMesh(builder, mats.interior(key), 'inner-walls');
  for (const [key, builder] of furnBuilders) addMesh(builder, mats.interior(key), 'furniture');
  for (const f of floors) {
    const tex = f.look.court
      ? makeCourtTexture(f.look.floor)
      : makeFloorTexture(f.look.floor, f.look.floorStyle);
    addMesh(f.builder, mats.interiorTex(tex), 'interior-floor');
  }
  addMesh(signBuilder, new THREE.MeshBasicMaterial({ map: atlas.texture }), 'signs');

  // 每栋有室内的建筑：上层单独成组
  for (const it of interiors) {
    const g = new THREE.Group();
    g.name = `upper-${it.buildingId}`;
    const b = cfg.buildings.find((x) => x.id === it.buildingId);
    const wallColor = b.color ?? colors[b.type] ?? '#cccccc';
    const roofColor = b.roofColor ?? roofColors[b.type] ?? '#666b73';
    const style = b.tileStyle ?? TILE_STYLE[b.type] ?? 'window';
    const roofMat = mats.lambert(roofColor).clone();
    const w = addMesh(it.upper.walls, mats.tile(wallColor, colors.window, style).clone(), 'upper-walls', g);
    const r = addMesh(it.upper.roofs, roofMat, 'upper-roofs', g);
    const p = addMesh(it.upper.plains, mats.lambert(wallColor).clone(), 'upper-plains', g);
    // 天花只从下往上看得见（法线朝下），进入室内时保留，屋顶改成半透明
    addMesh(it.upper.inner, mats.interior(it.look.wall), 'ceiling', g);
    for (const m of [w, r, p]) if (m) m.castShadow = true;
    group.add(g);
    it.group = g;
    // 进入室内时整栋楼变"玻璃"：外壳与屋顶保留轮廓，但改成半透明
    it.glassParts = [w, p].filter(Boolean).map((m) => ({ mesh: m, material: m.material }));
    it.roofMaterial = roofMat;

    // 二层：楼板、隔墙、栏杆与家具单独成组，角色在二层时才显示
    const g2 = new THREE.Group();
    g2.name = `second-${it.buildingId}`;
    const tex = it.look.court ? makeCourtTexture(it.look.floor) : makeFloorTexture(it.look.floor, it.look.floorStyle);
    addMesh(it.up2.floor, mats.interiorTex(tex), 'floor-2f', g2);
    addMesh(it.up2.walls, mats.interior(it.look.wall), 'walls-2f', g2);
    addMesh(it.up2.rails, mats.interior('#8a8f96'), 'rails-2f', g2);
    for (const [color, builder] of it.up2.furn) addMesh(builder, mats.interior(color), 'furniture-2f', g2);
    g2.visible = false;
    group.add(g2);
    it.group2 = g2;
  }

  return { group, meshes, info, obbs: obstacles, circles, aprons, walkRects, doors, interiors, openings, ramps, interactables };
}
