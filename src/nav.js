import { inObb } from './collision.js';

const ZONE_CELL = 6;
const DOOR_TOL = 0.5;
const zoneKey = (i, j) => (i + 4096) * 8192 + (j + 4096);

/**
 * 在可走区域上建立均匀网格，用 A* 找路，再做一次视线拉直。
 * 网格直接复用碰撞世界的规则，因此不需要在配置里额外维护路网。
 * 一层与二层各一张网格，楼梯所在的格子在两层之间有竖向连接。
 */
export class NavGrid {
  constructor(world, bounds, cell = 2, radius = 0.5) {
    this.world = world;
    this.cell = cell;
    this.radius = radius;
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.nx = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.nz = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    this.N = this.nx * this.nz;
    this.walk = new Uint8Array(this.N * 2);
    // A* 的工作数组只分配一次，跨多次寻路复用
    this.g = new Float32Array(this.N * 2);
    this.from = new Int32Array(this.N * 2);
    this.closed = new Uint8Array(this.N * 2);
    // 相邻两格之间是否真的走得通：0 未检查、1 可走、2 被墙隔断（跨次寻路缓存）
    this.edges = new Uint8Array(this.N * 2 * 8);
    // 楼梯上的格子：两层之间可以直接换层
    this.link = new Uint8Array(this.N);
    // 门洞按点判定：门洞里的点不看门板与门框，否则细墙会从格心之间漏过去
    this.zoneGrid = new Map();
    for (const zone of world.doorZones ?? []) {
      const ex = Math.abs(zone.cos) * zone.hw + Math.abs(zone.sin) * zone.hd + 0.5;
      const ez = Math.abs(zone.sin) * zone.hw + Math.abs(zone.cos) * zone.hd + 0.5;
      for (let i = Math.floor((zone.cx - ex) / ZONE_CELL); i <= Math.floor((zone.cx + ex) / ZONE_CELL); i++) {
        for (let j = Math.floor((zone.cz - ez) / ZONE_CELL); j <= Math.floor((zone.cz + ez) / ZONE_CELL); j++) {
          const k = zoneKey(i, j);
          if (!this.zoneGrid.has(k)) this.zoneGrid.set(k, []);
          this.zoneGrid.get(k).push(zone);
        }
      }
    }
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const idx = j * this.nx + i;
        const x = this.cx(i), z = this.cz(j);
        this.walk[idx] = this.isFree(x, z, 0) ? 1 : 0;
        this.walk[this.N + idx] = this.isFree(x, z, 1) ? 1 : 0;
        if (world.rampAt(x, z) !== null) this.link[idx] = 1;
      }
    }
  }

  cx(i) {
    return this.minX + (i + 0.5) * this.cell;
  }

  cz(j) {
    return this.minZ + (j + 0.5) * this.cell;
  }

  inDoorZone(x, z, lv) {
    const list = this.zoneGrid.get(zoneKey(Math.floor(x / ZONE_CELL), Math.floor(z / ZONE_CELL)));
    if (!list) return false;
    for (const zone of list) {
      if ((zone.lv ?? 0) === lv && inObb(x, z, zone, DOOR_TOL)) return true;
    }
    return false;
  }

  isFree(x, z, lv = 0) {
    if (!this.world.isWalkable(x, z, lv)) return false;
    if (this.inDoorZone(x, z, lv)) return true;
    const [px, pz] = this.world.pushOut(x, z, this.radius, lv);
    return Math.abs(px - x) < 1e-3 && Math.abs(pz - z) < 1e-3;
  }

  /** 留一点余量：贴着可走区域边缘的线不能走，否则角色一步就跨出去被卡住 */
  isSafe(x, z, lv = 0) {
    if (!this.isFree(x, z, lv)) return false;
    // 楼梯上本来就只有一条道，不留余量，否则格子会不够用
    if (this.world.rampAt(x, z) !== null) return true;
    const w = this.world;
    // 中心点已经保证半径内没有阻挡物，四个方向再各探一步，看会不会跨出可走区域
    return (
      w.isWalkable(x + 0.3, z, lv) && w.isWalkable(x - 0.3, z, lv) &&
      w.isWalkable(x, z + 0.3, lv) && w.isWalkable(x, z - 0.3, lv)
    );
  }

  /** 场景里的阻挡物变了（单车被骑走或放下）时，重算这一小块网格 */
  refresh(x, z, r = 2) {
    this.edges.fill(0); // 阻挡物变了，缓存的边全部作废
    const i0 = Math.max(0, Math.floor((x - r - this.minX) / this.cell));
    const i1 = Math.min(this.nx - 1, Math.floor((x + r - this.minX) / this.cell));
    const j0 = Math.max(0, Math.floor((z - r - this.minZ) / this.cell));
    const j1 = Math.min(this.nz - 1, Math.floor((z + r - this.minZ) / this.cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const idx = j * this.nx + i;
        this.walk[idx] = this.isFree(this.cx(i), this.cz(j), 0) ? 1 : 0;
        this.walk[this.N + idx] = this.isFree(this.cx(i), this.cz(j), 1) ? 1 : 0;
      }
    }
  }

  index(x, z) {
    const i = Math.floor((x - this.minX) / this.cell);
    const j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }

  /** 离给定点最近的可走格子 */
  nearestFree(x, z, lv = 0) {
    const i0 = Math.floor((x - this.minX) / this.cell);
    const j0 = Math.floor((z - this.minZ) / this.cell);
    let best = -1, bestDist = Infinity;
    for (let r = 0; r <= 12; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = i0 + di, j = j0 + dj;
          if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          const idx = j * this.nx + i;
          if (!this.walk[lv * this.N + idx]) continue;
          const d = Math.hypot(this.cx(i) - x, this.cz(j) - z);
          if (d < bestDist) {
            bestDist = d;
            best = idx;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  lineClear(ax, az, bx, bz, lv = 0, looseEnds = false) {
    const len = Math.hypot(bx - ax, bz - az);
    // 采样要比角色一步的位移细，否则两块可走区域之间不到一格宽的缝会被漏掉
    const steps = Math.max(1, Math.ceil(len / 0.25));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      // 起点与终点常常就贴着墙站着，这两端只要求"能站人"
      const loose = looseEnds && (k === 0 || k === steps);
      if (loose ? !this.isFree(x, z, lv) : !this.isSafe(x, z, lv)) return false;
    }
    return true;
  }

  findPath(sx, sz, tx, tz, lv0 = 0, lv1 = 0) {
    const N = this.N;
    const start = this.nearestFree(sx, sz, lv0);
    const goal = this.nearestFree(tx, tz, lv1);
    if (start < 0 || goal < 0) return null;
    if (start === goal && lv0 === lv1) return [{ x: sx, z: sz, lv: lv0 }, { x: tx, z: tz, lv: lv1 }];

    const startNode = lv0 * N + start, goalNode = lv1 * N + goal;
    const g = this.g.fill(Infinity);
    const from = this.from.fill(-1);
    const closed = this.closed.fill(0);
    const edges = this.edges;
    // 堆用两个平行数组存，不为每个节点新建对象
    const heapF = [], heapI = [];
    const push = (idx, f) => {
      let c = heapF.length;
      heapF.push(f);
      heapI.push(idx);
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heapF[p] <= heapF[c]) break;
        const tf = heapF[p], ti = heapI[p];
        heapF[p] = heapF[c];
        heapI[p] = heapI[c];
        heapF[c] = tf;
        heapI[c] = ti;
        c = p;
      }
    };
    let popped = 0;
    const pop = () => {
      const top = heapI[0];
      popped = heapF[0];
      const lastF = heapF.pop(), lastI = heapI.pop();
      const n = heapF.length;
      if (n) {
        heapF[0] = lastF;
        heapI[0] = lastI;
        let p = 0;
        for (;;) {
          const l = p * 2 + 1, r = l + 1;
          let m = p;
          if (l < n && heapF[l] < heapF[m]) m = l;
          if (r < n && heapF[r] < heapF[m]) m = r;
          if (m === p) break;
          const tf = heapF[p], ti = heapI[p];
          heapF[p] = heapF[m];
          heapI[p] = heapI[m];
          heapF[m] = tf;
          heapI[m] = ti;
          p = m;
        }
      }
      return top;
    };

    const gi = goal % this.nx, gj = (goal / this.nx) | 0;
    const h = (node) => {
      const idx = node % N;
      const di = Math.abs((idx % this.nx) - gi), dj = Math.abs(((idx / this.nx) | 0) - gj);
      // 稍微放大一点启发值：路会长一点点，但展开的格子少得多
      return (Math.max(di, dj) + (Math.SQRT2 - 1) * Math.min(di, dj)) * this.cell * 1.2;
    };

    g[startNode] = 0;
    push(startNode, h(startNode));
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

    let expanded = 0;
    while (heapF.length) {
      const cur = pop();
      if (cur === goalNode) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      expanded++;
      const lv = cur >= N ? 1 : 0;
      const cell = cur - lv * N;
      const ci = cell % this.nx, cj = (cell / this.nx) | 0;
      for (let d = 0; d < DIRS.length; d++) {
        const [di, dj, cost] = DIRS[d];
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.nz) continue;
        const nextCell = nj * this.nx + ni;
        const next = lv * N + nextCell;
        if (!this.walk[next] || closed[next]) continue;
        if (di !== 0 && dj !== 0 && (!this.walk[lv * N + cj * this.nx + ni] || !this.walk[lv * N + nj * this.nx + ci])) {
          // 斜向移动默认不允许切角；门洞常与网格斜交，此时只要两格中点可通行就放行
          if (!this.isFree((this.cx(ci) + this.cx(ni)) / 2, (this.cz(cj) + this.cz(nj)) / 2, lv)) continue;
        }
        // 墙比网格薄，格心都空也不代表中间没有墙：每条边都要看一眼
        const e = cur * 8 + d;
        // 起点/终点常常贴着墙站着，这两条边要放宽；放宽的边不能走缓存，否则会被别的寻路留下的严格结果堵死
        const loose = cur === startNode || next === goalNode;
        let ok = loose ? 0 : edges[e];
        if (ok === 0) {
          ok = this.lineClear(this.cx(ci), this.cz(cj), this.cx(ni), this.cz(nj), lv, loose) ? 1 : 2;
          if (!loose) edges[e] = ok;
        }
        if (ok === 2) continue;
        const ng = g[cur] + cost * this.cell;
        if (ng < g[next]) {
          g[next] = ng;
          from[next] = cur;
          push(next, ng + h(next));
        }
      }
      // 楼梯上的格子可以直接换层：坡道高度只由位置决定，换层不改变脚下高度
      if (this.link[cell]) {
        const other = (1 - lv) * N + cell;
        if (!closed[other]) {
          const ng = g[cur] + 0.2;
          if (ng < g[other]) {
            g[other] = ng;
            from[other] = cur;
            push(other, ng + h(other));
          }
        }
      }
    }
    this.lastExpanded = expanded;
    if (from[goalNode] < 0 && goalNode !== startNode) return null;

    const nodes = [];
    for (let c = goalNode; c >= 0; c = from[c]) nodes.push(c);
    nodes.reverse();
    const raw = [{ x: sx, z: sz, lv: lv0 }];
    for (let k = 1; k < nodes.length - 1; k++) {
      const node = nodes[k];
      const cell = node % N;
      raw.push({ x: this.cx(cell % this.nx), z: this.cz((cell / this.nx) | 0), lv: node >= N ? 1 : 0 });
    }
    raw.push({ x: tx, z: tz, lv: lv1 });

    // 视线拉直：能直达的中间点全部跳过，但必经点与换层点不能跳
    const straighten = (points) => {
      const out = [points[0]];
      let i = 0;
      while (i < points.length - 1) {
        let limit = Math.min(points.length - 1, i + 60);
        for (let k = i + 1; k <= limit; k++) {
          if (points[k].pin || points[k].lv !== points[i].lv) {
            limit = k;
            break;
          }
        }
        let j = limit;
        while (j > i + 1 && !this.lineClear(points[i].x, points[i].z, points[j].x, points[j].z, points[i].lv)) j--;
        out.push(points[j]);
        i = j;
      }
      return out;
    };

    // 先拉直，再在拉直后的路径上找真正穿过门洞的地方，插入"门前-门中-门后"三个必经点；
    // 只是从门边路过、或进去又马上退出来的都不插，否则会把角色硬拽进房间再拽出来。
    // 拉直会改写线段，所以要反复检查：新拉直出来的线段可能又擦着门洞边缘穿墙。
    let base = straighten(raw);
    for (let pass = 0; pass < 3; pass++) {
      const pinned = [];
      for (const zone of this.world.doorZones ?? []) {
        if (base.some((p) => p.pin && Math.hypot(p.x - zone.cx, p.z - zone.cz) < 0.3)) continue;
        const { dirX, dirZ } = zone.door;
        const nx = -dirZ, nz = dirX;
        const crossings = [];
        for (let k = 0; k < base.length - 1; k++) {
          const a = base[k], b = base[k + 1];
          if (a.lv !== b.lv || (zone.lv ?? 0) !== a.lv) continue;
          const da = (a.x - zone.cx) * nx + (a.z - zone.cz) * nz;
          const db = (b.x - zone.cx) * nx + (b.z - zone.cz) * nz;
          if (da * db > 0 || Math.min(Math.abs(da), Math.abs(db)) < 0.05) continue;
          const t = da / (da - db);
          const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
          if (Math.abs((px - zone.cx) * dirX + (pz - zone.cz) * dirZ) > zone.hw + DOOR_TOL + 0.05) continue;
          crossings.push({ k, t, side: da >= 0 ? 1 : -1 });
        }
        for (let i = 0; i < crossings.length; i++) {
          const cur = crossings[i];
          const next = crossings[i + 1];
          if (next && next.side !== cur.side && next.k - cur.k <= 1) {
            i++; // 进去又马上退出来，等于没穿过
            continue;
          }
          const side = cur.side;
          const lv = base[cur.k].lv;
          pinned.push({
            index: cur.k + 1,
            t: cur.t,
            points: [
              { x: zone.cx + nx * side * 1.3, z: zone.cz + nz * side * 1.3, pin: true, lv },
              { x: zone.cx, z: zone.cz, pin: true, lv },
              { x: zone.cx - nx * side * 1.3, z: zone.cz - nz * side * 1.3, pin: true, lv },
            ],
          });
        }
      }
      if (!pinned.length) break;
      // 同一段路径上可能连穿几扇门：按先后顺序插入，位置才不会乱
      pinned.sort((a, b) => a.index - b.index || a.t - b.t);
      let offset = 0;
      for (const p of pinned) {
        base.splice(p.index + offset, 0, ...p.points);
        offset += p.points.length;
      }
      base = straighten(base);
    }
    return base;
  }
}
