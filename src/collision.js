import { clamp, pointInPolygon, distToSegment, distToPolygonEdge } from './utils.js';

const CELL = 12;
const cellKey = (i, j) => (i + 4096) * 8192 + (j + 4096);
const _out = [0, 0]; // pushOut 的返回值，每次寻路要调上百万次，不能每次都新建数组

export function inObb(x, z, o, tol = 0) {
  const dx = x - o.cx, dz = z - o.cz;
  const lx = dx * o.cos - dz * o.sin;
  const lz = dx * o.sin + dz * o.cos;
  return Math.abs(lx) <= o.hw + tol && Math.abs(lz) <= o.hd + tol;
}

/**
 * lv 是楼层：0 一层、1 二层。圆与没有写 lv 的东西默认只挡一层；
 * lv = -1 表示每一层都挡（楼梯扶手这类跨层的东西）。
 */
export function makeObb(cx, cz, hw, hd, rot, lv = 0) {
  return { cx, cz, hw, hd, cos: Math.cos(rot), sin: Math.sin(rot), enabled: true, stamp: 0, lv };
}

const appliesTo = (item, lv) => (item.lv === undefined ? lv === 0 : item.lv === -1 || item.lv === lv);

/**
 * 场景的通行与阻挡规则：
 * - 可走区域 = 道路（线段 + 宽度）、广场（多边形）、运动场地、建筑入口铺装与室内地面（矩形）
 * - 阻挡 = 建筑墙体与家具（有向矩形）、立柱与塔楼（圆）；门是可开关的阻挡
 * - 楼层：可走矩形与阻挡物都带 lv（0 一层 / 1 二层），楼梯是连接两层的坡道
 * 阻挡物放进均匀网格，查询时只检查附近的格子。
 */
export class CollisionWorld {
  constructor(outline) {
    this.outline = outline;
    this.segments = [];
    this.polys = [];
    this.rects = [];
    this.obbs = [];
    this.circles = [];
    this.doorZones = [];
    this.ramps = [];
    this.grid = new Map();
    this.walkGrid = new Map(); // 可走区域也按格子存，isWalkable 不用每次扫全表
    this.stamp = 0;
  }

  /** 门洞：寻路时视为可通行，并作为必须经过的路点 */
  addDoorZone(zone) {
    this.doorZones.push(zone);
  }

  /**
   * 楼梯：坡道在 (cx, cz) 处、占地 hw × hd（建筑自身坐标轴向），
   * axis 是上行的方向轴，sign 是上行方向的正负，y0 → y1 是两端的高度。
   */
  addRamp(ramp) {
    this.ramps.push(ramp);
    this.addWalkRect({ ...ramp, lv: 0 });
    this.addWalkRect({ ...ramp, lv: 1 });
  }

  /** 该点是否在楼梯上；是则返回这一点的高度 */
  rampAt(x, z) {
    for (const r of this.ramps) {
      const dx = x - r.cx, dz = z - r.cz;
      const lx = dx * r.cos - dz * r.sin;
      const lz = dx * r.sin + dz * r.cos;
      if (Math.abs(lx) > r.hw || Math.abs(lz) > r.hd) continue;
      const half = r.axis === 'x' ? r.hw : r.hd;
      const along = (r.axis === 'x' ? lx : lz) * r.sign;
      const t = clamp((along + half) / (2 * half), 0, 1);
      return r.y0 + (r.y1 - r.y0) * t;
    }
    return null;
  }

  _insert(item, minX, minZ, maxX, maxZ, map = this.grid) {
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL);
    const j0 = Math.floor(minZ / CELL), j1 = Math.floor(maxZ / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = cellKey(i, j);
        let list = map.get(k);
        if (!list) {
          list = [];
          map.set(k, list);
        }
        list.push(item);
      }
    }
  }

  _insertWalk(item, minX, minZ, maxX, maxZ) {
    this._insert(item, minX, minZ, maxX, maxZ, this.walkGrid);
  }

  addRoad(road) {
    const half = road.width / 2;
    for (let i = 0; i < road.points.length - 1; i++) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const seg = { kind: 'seg', ax, az, bx, bz, half };
      this.segments.push(seg);
      this._insertWalk(seg, Math.min(ax, bx) - half, Math.min(az, bz) - half, Math.max(ax, bx) + half, Math.max(az, bz) + half);
    }
  }

  addPoly(points) {
    this.polys.push(points);
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
    this._insertWalk({ kind: 'poly', points }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }

  addWalkRect(rect) {
    this.rects.push(rect);
    const ex = Math.abs(rect.cos) * rect.hw + Math.abs(rect.sin) * rect.hd;
    const ez = Math.abs(rect.sin) * rect.hw + Math.abs(rect.cos) * rect.hd;
    this._insertWalk(rect, rect.cx - ex, rect.cz - ez, rect.cx + ex, rect.cz + ez);
  }

  addObstacle(obb) {
    this.obbs.push(obb);
    const ex = Math.abs(obb.cos) * obb.hw + Math.abs(obb.sin) * obb.hd;
    const ez = Math.abs(obb.sin) * obb.hw + Math.abs(obb.cos) * obb.hd;
    this._insert(obb, obb.cx - ex, obb.cz - ez, obb.cx + ex, obb.cz + ez);
  }

  addCircle(circle) {
    if (circle.lv === undefined) circle.lv = 0;
    this.circles.push(circle);
    this._insert(circle, circle.x - circle.r, circle.z - circle.r, circle.x + circle.r, circle.z + circle.r);
    return circle;
  }

  setObstacleEnabled(obb, enabled) {
    obb.enabled = enabled;
  }

  _near(x, z, r) {
    const stamp = ++this.stamp;
    const out = [];
    const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL);
    const j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = this.grid.get(cellKey(i, j));
        if (!list) continue;
        for (const item of list) {
          if (item.stamp === stamp) continue;
          item.stamp = stamp;
          out.push(item);
        }
      }
    }
    return out;
  }

  isWalkable(x, z, lv = 0) {
    const list = this.walkGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const item of list) {
      if (item.kind === 'seg') {
        if (lv === 0 && distToSegment(x, z, item.ax, item.az, item.bx, item.bz) <= item.half) return true;
      } else if (item.kind === 'poly') {
        if (lv === 0 && pointInPolygon(x, z, item.points)) return true;
      } else if ((item.lv ?? 0) === lv && inObb(x, z, item)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 把半径为 radius 的圆从阻挡物里推出来。
   * 返回的是共用数组，拿到后立刻取值，不要存下来。
   */
  pushOut(x, z, radius, lv = 0) {
    for (const item of this._near(x, z, radius + 0.5)) {
      if (item.enabled === false || !appliesTo(item, lv)) continue;
      if (item.r !== undefined) {
        if (item.skipRect && inObb(x, z, item.skipRect)) continue;
        const dx = x - item.x, dz = z - item.z;
        const d = Math.hypot(dx, dz);
        const min = radius + item.r;
        if (d >= min) continue;
        if (d < 1e-6) {
          x += min;
        } else {
          const k = (min - d) / d;
          x += dx * k;
          z += dz * k;
        }
        continue;
      }
      const o = item;
      const dx = x - o.cx, dz = z - o.cz;
      const lx = dx * o.cos - dz * o.sin;
      const lz = dx * o.sin + dz * o.cos;
      const ex = lx - clamp(lx, -o.hw, o.hw);
      const ez = lz - clamp(lz, -o.hd, o.hd);
      const d = Math.hypot(ex, ez);
      if (d >= radius) continue;
      let px, pz;
      if (d > 1e-6) {
        const k = (radius - d) / d;
        px = ex * k;
        pz = ez * k;
      } else {
        const penX = o.hw - Math.abs(lx), penZ = o.hd - Math.abs(lz);
        if (penX < penZ) {
          px = (lx >= 0 ? 1 : -1) * (penX + radius);
          pz = 0;
        } else {
          px = 0;
          pz = (lz >= 0 ? 1 : -1) * (penZ + radius);
        }
      }
      x += px * o.cos + pz * o.sin;
      z += -px * o.sin + pz * o.cos;
    }
    _out[0] = x;
    _out[1] = z;
    return _out;
  }

  /** 带碰撞的移动：先整体尝试，被挡时退化为单轴滑动 */
  move(x, z, dx, dz, radius, lv = 0) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
    const sx = dx / steps, sz = dz / steps;
    let blocked = false;
    for (let i = 0; i < steps; i++) {
      const [nx, nz] = this.pushOut(x + sx, z + sz, radius, lv);
      if (this.isWalkable(nx, nz, lv)) {
        x = nx;
        z = nz;
        continue;
      }
      blocked = true;
      const [ax, az] = this.pushOut(x + sx, z, radius, lv);
      if (this.isWalkable(ax, az, lv)) {
        x = ax;
        z = az;
        continue;
      }
      const [bx, bz] = this.pushOut(x, z + sz, radius, lv);
      if (this.isWalkable(bx, bz, lv)) {
        x = bx;
        z = bz;
        continue;
      }
      break;
    }
    return { x, z, blocked };
  }

  /** 该点周围 margin 内是否有阻挡物（摆放单车、生成学生时用） */
  isBlocked(x, z, margin, lv = 0) {
    for (const item of this._near(x, z, margin + 0.5)) {
      if (item.enabled === false || !appliesTo(item, lv)) continue;
      if (item.r !== undefined) {
        if (Math.hypot(x - item.x, z - item.z) < item.r + margin) return true;
      } else if (inObb(x, z, item, margin)) {
        return true;
      }
    }
    return false;
  }

  /** 摆放树木、路灯等装饰物时使用：是否离道路、广场、建筑都有足够距离 */
  isFreeSpot(x, z, margin) {
    if (!pointInPolygon(x, z, this.outline)) return false;
    for (const item of this._near(x, z, margin + 0.5)) {
      if (item.lv !== undefined && item.lv !== 0) continue;
      if (item.r !== undefined) {
        if (Math.hypot(x - item.x, z - item.z) < item.r + margin) return false;
      } else if (inObb(x, z, item, margin)) {
        return false;
      }
    }
    for (const s of this.segments) {
      if (distToSegment(x, z, s.ax, s.az, s.bx, s.bz) <= s.half + margin) return false;
    }
    for (const p of this.polys) {
      if (pointInPolygon(x, z, p) || distToPolygonEdge(x, z, p) <= margin) return false;
    }
    for (const r of this.rects) {
      if (inObb(x, z, r, margin)) return false;
    }
    return true;
  }
}
