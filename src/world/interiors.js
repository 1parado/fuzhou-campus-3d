/**
 * 室内布局生成器（纯数据，不依赖 three.js）。
 * 坐标为建筑自身坐标系：x 沿建筑宽度方向，z 沿进深方向，原点在主楼体中心。
 * 一层与二层用同一套生成器：level = 0 有入口门厅，level = 1 没有；
 * 两层的楼梯间位置完全一致，这样楼梯才能从一层通到二层。
 */

export const WALL_T = 0.3; // 外墙厚度
export const FLOOR_H = 3.6; // 层高
export const PART_T = 0.16; // 室内隔墙厚度
export const STAIR_W = 2.4; // 楼梯宽
export const STAIR_L = 5; // 楼梯的水平长度
export const STAIR_CLEAR = 1.5; // 楼梯两端留出的空地

const BOOK_COLORS = ['#b5483f', '#3f6f8f', '#d9a441', '#4f8a5b', '#7a5a8f', '#d8d0c0'];

/** 家具配色兜底：配置 theme.interior 里没写的种类用这里 */
export const FURNITURE_COLORS = {
  chair: '#7f8b99',
  sofa: '#5b7fa6',
  plant: '#4f9463',
  bleacher: '#b9c2c9',
  scoreboard: '#2b3440',
  menu: '#d9534f',
  product: '#f2a03d',
  fridge: '#dfe5ea',
  screen: '#f4f4f4',
  balcony: '#8fb4d9',
  shelf: '#a98763',
};

/** 把 [a,b] 按门洞切分成若干实墙段 */
function splitGaps(a, b, gaps) {
  const segs = [];
  let cur = a;
  for (const g of [...gaps].sort((p, q) => p.c - q.c)) {
    const s = g.c - g.w / 2, e = g.c + g.w / 2;
    if (s > cur) segs.push([cur, s]);
    cur = Math.max(cur, e);
  }
  if (cur < b) segs.push([cur, b]);
  return segs;
}

function entryLocal(side, W, D, offset = 0) {
  switch (side) {
    case 'S':
      return { x: offset, z: D / 2, nx: 0, nz: -1 };
    case 'N':
      return { x: offset, z: -D / 2, nx: 0, nz: 1 };
    case 'E':
      return { x: W / 2, z: offset, nx: -1, nz: 0 };
    default:
      return { x: -W / 2, z: offset, nx: 1, nz: 0 };
  }
}

/** 家具是否压到楼梯（留一点余量），二层的家具要避开楼梯口 */
function hitsStairs(f, stairs, margin = 0.4) {
  if (!stairs) return false;
  return (
    Math.abs(f.x - stairs.x) < stairs.w / 2 + margin + f.w / 2 &&
    Math.abs(f.z - stairs.z) < stairs.d / 2 + margin + f.d / 2
  );
}

export function layoutInterior(b, part) {
  const type = b.interior?.type ?? 'hall';
  const isDorm = type === 'dorm';
  const ground = type === 'hall' ? layoutHall(b, part, 0) : layoutRooms(b, part, isDorm, 0);
  const upper = type === 'hall' ? layoutHall(b, part, 1) : layoutRooms(b, part, isDorm, 1);
  return { ...ground, upper };
}

function layoutRooms(b, part, isDorm, level = 0) {
  const W = part.w, D = part.d;
  const side = b.door ?? 'S';
  const alongX = side === 'N' || side === 'S';
  const doorOffset = alongX ? b.doorOffset ?? 0 : 0;
  const cw = isDorm ? 2.4 : 3.2; // 走廊宽
  const roomTarget = isDorm ? 5.6 : 11;
  const x0 = -W / 2 + WALL_T, x1 = W / 2 - WALL_T;
  const n = Math.max(1, Math.round((x1 - x0) / roomTarget));
  const rw = (x1 - x0) / n;
  // 入口门洞要落在某间房的正中：房间边界整体平移半个开间，两端各留半间
  const shift = alongX ? (((doorOffset - x0) % rw) + rw) % rw - rw / 2 : 0;
  const cuts = [x0];
  for (let k = 0; k <= n; k++) {
    const cut = x0 + k * rw + shift;
    if (cut > x0 + 1.5 && cut < x1 - 1.5) cuts.push(cut);
  }
  cuts.push(x1);
  const roomCount = cuts.length - 1;

  const rows = [
    { key: 'N', z0: -D / 2 + WALL_T, z1: -cw / 2, wallZ: -cw / 2, outerZ: -D / 2 + WALL_T, swing: 1 },
    { key: 'S', z0: cw / 2, z1: D / 2 - WALL_T, wallZ: cw / 2, outerZ: D / 2 - WALL_T, swing: -1 },
  ];
  const entryRow = rows.find((r) => r.key === side) ?? rows[0];
  const rowDir = entryRow.key === 'N' ? 1 : -1; // 从外墙指向走廊

  // 门厅所在的开间：楼梯间紧挨着它，房间太窄（宿舍）就再占一间
  let lobbyIdx = -1;
  if (alongX) {
    lobbyIdx = cuts.findIndex((c, k) => k < roomCount && doorOffset >= c - 1e-6 && doorOffset < cuts[k + 1] - 1e-6);
  }
  if (lobbyIdx < 0) lobbyIdx = Math.floor(roomCount / 2);
  let zoneA = lobbyIdx > 0 ? lobbyIdx - 1 : 1;
  let zoneB = zoneA;
  if (zoneA >= roomCount || zoneA === lobbyIdx) {
    zoneA = zoneB = -1; // 只有一间房，放不下楼梯间
  } else if (cuts[zoneB + 1] - cuts[zoneA] < STAIR_L + STAIR_CLEAR * 2) {
    const next = zoneA > lobbyIdx ? zoneA + 1 : zoneA - 1;
    if (next >= 0 && next < roomCount && next !== lobbyIdx) {
      zoneA = Math.min(zoneA, next);
      zoneB = Math.max(zoneB, next);
    }
  }
  const zoneX0 = zoneA < 0 ? 0 : cuts[zoneA];
  const zoneX1 = zoneA < 0 ? 0 : cuts[zoneB + 1];
  const zoneDepth = Math.abs(entryRow.z1 - entryRow.z0);
  let stairs = null;
  if (zoneA >= 0) {
    if (zoneX1 - zoneX0 >= STAIR_L + STAIR_CLEAR * 2) {
      // 沿开间方向，靠外墙
      stairs = {
        x: (zoneX0 + zoneX1) / 2,
        z: entryRow.outerZ + rowDir * (0.15 + STAIR_W / 2),
        w: STAIR_L,
        d: STAIR_W,
        axis: 'x',
        sign: 1,
      };
    } else if (zoneDepth >= STAIR_L + STAIR_CLEAR * 2) {
      // 沿进深方向，靠开间左侧的隔墙，朝走廊上行
      stairs = {
        x: zoneX0 + 0.15 + STAIR_W / 2,
        z: entryRow.outerZ + rowDir * (zoneDepth / 2),
        w: STAIR_W,
        d: STAIR_L,
        axis: 'z',
        sign: rowDir,
      };
    }
  }

  const walls = [], doors = [], rooms = [], furniture = [], hotspots = [], openings = [];
  const roomName = b.interior?.roomName ?? (isDorm ? '宿舍' : '教室');
  let counter = 1;

  for (const row of rows) {
    for (let k = 0; k < roomCount; k++) {
      const inZone = row.key === entryRow.key && zoneA >= 0 && k >= zoneA && k <= zoneB;
      if (inZone && k !== zoneA) continue; // 楼梯间跨两间时，中间那堵隔墙不要
      const rx0 = inZone ? zoneX0 : cuts[k];
      const rx1 = inZone ? zoneX1 : cuts[k + 1];
      const cx = (rx0 + rx1) / 2;
      // 门洞偏移正好落在房间边界上时归下一间，避免浮点误差让两间房都变成门厅
      const lobby = level === 0 && alongX && side === row.key && doorOffset >= rx0 - 1e-6 && doorOffset < rx1 - 1e-6;
      const number = String(counter++).padStart(3, '0');
      const room = {
        id: `${b.id}-${row.key}${k}${level ? '-2f' : ''}`,
        name: inZone ? '楼梯间' : lobby ? '门厅' : `${number} ${roomName}`,
        kind: inZone ? 'stairwell' : lobby ? 'lobby' : 'room',
        x0: rx0, z0: row.z0, x1: rx1, z1: row.z1,
      };
      rooms.push(room);

      const gapC = lobby ? doorOffset : cx;
      const gapW = lobby || inZone ? 2.6 : 1.4;
      for (const [s, e] of splitGaps(rx0, rx1, [{ c: gapC, w: gapW }])) {
        if (e - s > 0.05) walls.push({ x0: s, z0: row.wallZ, x1: e, z1: row.wallZ });
      }
      if (lobby || inZone) openings.push({ x: gapC, z: row.wallZ, width: gapW });
      if (!lobby && !inZone) {
        doors.push({ x: cx, z: row.wallZ, axis: 'x', width: 1.4, height: 2.3, kind: 'room', swing: row.swing });
      }
      if (k > 0 && !inZone) walls.push({ x0: rx0, z0: row.z0, x1: rx0, z1: row.z1 });
      if (!lobby && !inZone) furnishRoom(b, room, row, isDorm, furniture, hotspots);
    }
  }

  rooms.push({ id: `${b.id}-corridor${level ? '-2f' : ''}`, name: '走廊', kind: 'corridor', x0, z0: -cw / 2, x1, z1: cw / 2 });
  return { walls, doors, rooms, furniture, hotspots, openings, stairs, entry: { side, offset: doorOffset, width: 2.4, height: 2.8 } };
}

function furnishRoom(b, room, row, isDorm, furniture, hotspots) {
  const cx = (room.x0 + room.x1) / 2;
  const width = room.x1 - room.x0;
  const depth = Math.abs(row.z1 - row.z0);
  const dir = row.key === 'N' ? 1 : -1; // 从外墙指向走廊
  const outerZ = row.outerZ;

  if (isDorm) {
    furniture.push({
      kind: 'bed', x: room.x0 + 1.3, z: outerZ + dir * 1.3, w: 2.0, d: 1.1, h: 0.55,
      act: { label: '躺下休息', icon: '🛏️', pose: 'sit' },
    });
    furniture.push({ kind: 'desk', x: room.x1 - 1.0, z: outerZ + dir * 0.9, w: 1.2, d: 0.6, h: 0.75 });
    furniture.push({
      kind: 'chair', x: room.x1 - 1.0, z: outerZ + dir * 1.6, w: 0.45, d: 0.45, h: 0.45, solid: false,
      act: { label: '坐下学习', icon: '📖', pose: 'sit' },
      seat: { x: room.x1 - 1.0, z: outerZ + dir * 1.6 },
      look: { x: room.x1 - 1.0, z: outerZ + dir * 0.9 },
    });
    furniture.push({
      kind: 'wardrobe', x: room.x1 - 0.7, z: outerZ + dir * (depth - 1.0), w: 0.7, d: 0.7, h: 1.9,
      act: { label: '拿衣服', icon: '👕', pose: 'reach' },
    });
    // 阳台门
    furniture.push({ kind: 'balcony', x: cx, z: outerZ + dir * 0.07, w: 1.3, d: 0.12, h: 2.3, solid: false });
    hotspots.push({
      id: `${room.id}-spot`,
      roomId: room.id,
      name: room.name,
      icon: '🛏️',
      summary: '四人间，上床下桌',
      detail: '配独立卫生间、空调、洗衣机与 24 小时热水。',
      x: cx,
      y: 1.6,
      z: outerZ + dir * 1.6,
    });
    return;
  }

  const lab = b.interior?.furniture === 'lab';
  const aisle = 2.6; // 教室中间留一条通道，保证能走到黑板前
  furniture.push({ kind: 'board', x: cx, z: outerZ + dir * 0.1, w: Math.min(5, width - 2), d: 0.1, h: 1.3, y: 1.0 });
  furniture.push({
    kind: 'podium', x: cx + aisle / 2 + 0.9, z: outerZ + dir * 1.6, w: 1.6, d: 0.7, h: 1.0,
    act: { label: '上台讲课', icon: '🧑‍🏫', pose: 'reach' },
  });
  // 黑板旁的投影幕
  furniture.push({ kind: 'screen', x: cx - aisle / 2 - 1.2, z: outerZ + dir * 0.12, w: 2.2, d: 0.08, h: 1.3, y: 1.0, solid: false });
  // 后墙的书柜
  furniture.push({
    kind: 'shelf', x: room.x0 + 0.55, z: row.z1 - dir * 0.35, w: 0.9, d: 0.5, h: 1.7,
    act: { label: '取书', icon: '📚', pose: 'reach' },
  });

  const colsPerSide = Math.max(1, Math.floor(((width - aisle) / 2 - 0.6) / 1.7));
  const rowsN = Math.max(1, Math.floor((depth - 3.2 - 2.0) / 1.5) + 1);
  for (let r = 0; r < rowsN; r++) {
    for (const side of [-1, 1]) {
      for (let c = 0; c < colsPerSide; c++) {
        const x = cx + side * (aisle / 2 + 0.85 + c * 1.7);
        const z = outerZ + dir * (3.2 + r * 1.5);
        furniture.push({ kind: lab ? 'pcDesk' : 'desk', x, z, w: 1.3, d: 0.6, h: 0.75 });
        furniture.push({
          kind: 'chair', x, z: z + dir * 0.55, w: 0.45, d: 0.45, h: 0.45, solid: false,
          act: { label: lab ? '上机实训' : '坐下自习', icon: lab ? '💻' : '✏️', pose: lab ? 'type' : 'sit' },
          seat: { x, z: z + dir * 0.55 },
          look: { x, z },
        });
      }
    }
  }

  hotspots.push({
    id: `${room.id}-spot`,
    roomId: room.id,
    name: room.name,
    icon: lab ? '💻' : '🧑‍🏫',
    summary: lab ? '机房实训室' : '多媒体教室',
    detail: lab
      ? '配备云桌面一体机与投影，可容纳约 40 人上机实训。'
      : '配多媒体讲台、投影与中央空调，可容纳约 40 人上课。',
    x: cx,
    y: 1.8,
    z: outerZ + dir * 0.6,
  });
}

function layoutHall(b, part, level = 0) {
  const W = part.w, D = part.d;
  const side = b.door ?? 'S';
  const doorOffset = side === 'N' || side === 'S' ? b.doorOffset ?? 0 : 0;
  const entryPt = entryLocal(side, W, D, doorOffset);
  const x0 = -W / 2 + WALL_T, x1 = W / 2 - WALL_T, z0 = -D / 2 + WALL_T, z1 = D / 2 - WALL_T;
  const rooms = [{ id: `${b.id}-hall${level ? '-2f' : ''}`, name: b.name, kind: 'hall', x0, z0, x1, z1 }];
  const furniture = [], hotspots = [];

  const place = (item) => {
    if (Math.hypot(item.x - entryPt.x, item.z - entryPt.z) < 5) return;
    furniture.push(item);
  };
  const spot = (id, name, icon, summary, detail, x, z, y = 1.8) =>
    hotspots.push({ id: `${b.id}-${id}${level ? '-2f' : ''}`, roomId: rooms[0].id, name, icon, summary, detail, x, y, z });
  /** 桌子四周围一圈椅子（纯装饰，不挡路），每把椅子都能坐下来 */
  const chairsAround = (x, z, w, d, act) => {
    const off = 0.5;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = x + sx * (w / 2 - 0.25), cz = z + sz * (d / 2 + off);
        furniture.push({
          kind: 'chair', x: cx, z: cz, w: 0.42, d: 0.42, h: 0.45, solid: false,
          act, seat: { x: cx, z: cz }, look: { x, z },
        });
      }
    }
  };
  // 以入口为原点的局部坐标：depth 是进门方向上的进深，lat 是横向偏移
  const n = { x: entryPt.nx, z: entryPt.nz };
  const t = { x: -n.z, z: n.x };
  const span = n.x ? W : D; // 进门方向的房间总长
  const wide = n.x ? D : W; // 横向总长
  const at = (depth, lat) => ({
    x: entryPt.x + n.x * depth + t.x * lat,
    z: entryPt.z + n.z * depth + t.z * lat,
  });
  /** 一件家具：sizeAlong 是沿横向的长度，sizeDeep 是沿进深的长度 */
  const box = (kind, depth, lat, sizeDeep, sizeAlong, h, extra = {}) => {
    const p = at(depth, lat);
    const alongX = !n.x; // 横向与 x 轴平行
    return { kind, ...p, w: alongX ? sizeAlong : sizeDeep, d: alongX ? sizeDeep : sizeAlong, h, ...extra };
  };

  const kind = b.interior?.furniture ?? 'hall';
  // 楼梯：每种大厅挑一块靠墙的空地（位置写死，保证一二层一致）
  let stairs = null;
  const stairAt = (x, z, axis) => ({
    x, z,
    w: axis === 'x' ? STAIR_L : STAIR_W,
    d: axis === 'x' ? STAIR_W : STAIR_L,
    axis,
    sign: 1,
  });

  if (kind === 'library') {
    stairs = stairAt(W / 2 - WALL_T - 0.15 - STAIR_W / 2, 0, 'z');
    for (const sx of [-22, -14, -6, 2, 10]) {
      place({ kind: 'shelf', x: sx, z: -6, w: 0.7, d: 9, h: 2.2, act: { label: '看书', icon: '📖', pose: 'read' } });
      // 书架两侧的书：三层错落摆开，颜色轮换
      [-3.6, -1.8, 0, 1.8, 3.6].forEach((pz, k) => {
        for (const side of [-1, 1]) {
          [0.4, 1.05, 1.7].forEach((y, lv) => {
            furniture.push({
              kind: 'book',
              color: BOOK_COLORS[(k * 2 + lv + (side > 0 ? 3 : 0)) % BOOK_COLORS.length],
              x: sx + side * 0.42, z: -6 + pz, w: 0.3, d: 1.4, h: 0.45, y, solid: false,
            });
          });
        }
      });
    }
    for (const tx of [-20, -10, 0, 10, 20]) {
      place({ kind: 'table', x: tx, z: 7, w: 2.4, d: 1.2, h: 0.75 });
      chairsAround(tx, 7, 2.4, 1.2, { label: '坐下看书', icon: '📖', pose: 'sit' });
    }
    // 靠墙一整排书架
    place({ kind: 'shelf', x: 0, z: z0 + 0.3, w: W - 16, d: 0.5, h: 2.2, act: { label: '看书', icon: '📖', pose: 'read' } });
    place(box('counter', 5, 6, 1.1, 4, 1.1, { act: { label: '借书', icon: '📚', pose: 'reach' } }));
    spot('shelf', '书架区', '📚', '纸质藏书约 85 万册', '按学科分类上架，可自助检索与借阅。', -10, -6, 2.6);
    spot('read', '阅览区', '🪑', '阅览座位 560 余个', '一层为自习室，五层为开放式阅览室。', 5, 7, 1.4);
  } else if (kind === 'canteen') {
    stairs = stairAt(0, D / 2 - WALL_T - 0.15 - STAIR_W / 2, 'x');
    for (const tx of [-24, -16, -8, 0, 8, 16, 24]) {
      for (const tz of [-10, -3, 4, 11]) {
        place({ kind: 'table', x: tx, z: tz, w: 1.4, d: 1.4, h: 0.75 });
        chairsAround(tx, tz, 1.4, 1.4, { label: '坐下吃饭', icon: '🍽️', pose: 'eat' });
      }
    }
    place({ kind: 'counter', x: 0, z: -D / 2 + 1.6, w: 34, d: 1.1, h: 1.1, act: { label: '打饭', icon: '🍱', pose: 'reach' } });
    // 打餐窗口上方的菜单牌
    for (const mx of [-12, -4, 4, 12]) {
      furniture.push({ kind: 'menu', x: mx, z: z0 + 0.1, w: 3.2, d: 0.1, h: 0.9, y: 2.5, solid: false });
    }
    spot('window', '打餐窗口', '🍱', '自选餐厅与风味档口', '支持人脸识别结算，餐具自动清洗。', 0, -D / 2 + 3.4, 1.8);
    spot('seat', '就餐区', '🍽️', '可同时容纳近 2000 人', '就餐高峰建议错峰。', 4, 4, 1.4);
  } else if (kind === 'gym') {
    stairs = stairAt(W / 2 - WALL_T - 0.15 - STAIR_W / 2, 8.5, 'z');
    for (const hx of [-W / 2 + 4, W / 2 - 4]) {
      furniture.push({ kind: 'hoop', x: hx, z: 0, w: 0.3, d: 1.8, h: 3.2, act: { label: '投篮', icon: '🏀', pose: 'shoot' } });
    }
    // 两侧看台：三级台阶，靠墙最高
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        place({
          kind: 'bleacher', x: 0, z: s * (D / 2 - WALL_T - 0.5 - i * 0.9), w: W - 14, d: 0.9, h: 1.35 - i * 0.45,
          act: { label: '坐下看球', icon: '🏀', pose: 'sit' },
        });
      }
    }
    furniture.push({ kind: 'scoreboard', x: 0, z: z0 + 0.15, w: 7, d: 0.2, h: 1.4, y: 2.6, solid: false });
    spot('court', '室内球场', '🏀', '室内篮球场', '雨天也能上体育课，课后向学生开放。', 0, 0, 1.6);
  } else if (kind === 'admin') {
    stairs = stairAt(14, -(D / 2 - WALL_T - 0.15 - STAIR_W / 2), 'x');
    // 办事柜台横在进门正对面的墙前
    place(box('counter', span - 2.4, 0, 1.1, Math.min(22, wide - 8), 1.1, { act: { label: '办理事务', icon: '🗂️', pose: 'reach' } }));
    for (const back of [3.2, 5.4]) {
      for (const lat of [-6, -3, 0, 3, 6]) {
        place(box('chair', span - 2.4 - back, lat, 0.7, 0.7, 0.5, {
          solid: false,
          act: { label: '坐下等候', icon: '🪑', pose: 'sit' },
          seat: at(span - 2.4 - back, lat),
          look: at(span - 2.4, lat),
        }));
      }
    }
    // 两侧墙边的等候沙发与角落绿植
    for (const s of [-1, 1]) {
      place(box('sofa', span / 2, s * (wide / 2 - WALL_T - 0.7), 0.9, 3.2, 0.8, { act: { label: '坐下等候', icon: '🛋️', pose: 'sit' } }));
      place(box('plant', span - 1.2, s * (wide / 2 - WALL_T - 1.0), 0.7, 0.7, 1.3, { solid: false }));
    }
    const desk = at(span - 4.4, 0);
    spot('desk', '办事窗口', '🗂️', '学籍、缴费、证明等事务', '建议携带学生证或身份证办理。', desk.x, desk.z, 1.8);
  } else if (kind === 'market') {
    stairs = stairAt(0, D / 2 - WALL_T - 0.15 - STAIR_W / 2, 'x');
    for (const sx of [-12, -6, 0, 6, 12]) {
      place({ kind: 'shelf', x: sx, z: -entryPt.nz * 3, w: 0.7, d: 9, h: 1.8, act: { label: '挑选商品', icon: '🛒', pose: 'reach' } });
      // 货架两侧的货品
      [-3.2, -1.6, 0, 1.6, 3.2].forEach((pz, k) => {
        for (const side of [-1, 1]) {
          furniture.push({
            kind: 'product',
            x: sx + side * 0.45,
            z: -entryPt.nz * 3 + pz,
            w: 0.35, d: 0.9, h: 0.28, y: 0.45 + (k % 2) * 0.5, solid: false,
          });
        }
      });
    }
    place({ kind: 'fridge', x: x0 + 0.4, z: 0, w: 0.7, d: 14, h: 2.0, act: { label: '拿饮料', icon: '🥤', pose: 'reach' } });
    place(box('counter', 4, 6, 1.1, 3, 1.1, { act: { label: '结账', icon: '💳', pose: 'reach' } }));
    spot('goods', '货架区', '🛒', '日用百货与文具', '支持扫码支付与校园卡。', 3, -entryPt.nz * 3, 2.2);
  }

  // 二层：家具与热点都要让开楼梯口
  const kept = level === 0 ? furniture : furniture.filter((f) => !hitsStairs(f, stairs));
  const keptSpots = level === 0 ? hotspots : hotspots.filter((h) => !hitsStairs({ x: h.x, z: h.z, w: 0, d: 0 }, stairs, 1.2));

  return { walls: [], doors: [], rooms, furniture: kept, hotspots: keptSpots, openings: [], stairs, entry: { side, offset: doorOffset, width: 2.4, height: 2.8 } };
}
