import * as THREE from 'three';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * 手工几何构建器：所有图元在"当前变换"下直接写入同一个缓冲区，
 * 便于把同材质的图元合并成一个网格，降低 draw call。
 */
export class GeoBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.idx = [];
    this.matrix = null;
    this.normalMatrix = new THREE.Matrix3();
  }

  setTransform(matrix) {
    this.matrix = matrix;
    if (matrix) this.normalMatrix.getNormalMatrix(matrix);
    return this;
  }

  vert(x, y, z, nx, ny, nz, u = 0, v = 0) {
    if (this.matrix) {
      _v.set(x, y, z).applyMatrix4(this.matrix);
      _n.set(nx, ny, nz).applyMatrix3(this.normalMatrix).normalize();
      x = _v.x; y = _v.y; z = _v.z;
      nx = _n.x; ny = _n.y; nz = _n.z;
    }
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  /** a,b,c,d 逆时针（从法线方向看） */
  quad(a, b, c, d, n, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const i0 = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], uvs[0][0], uvs[0][1]);
    const i1 = this.vert(b[0], b[1], b[2], n[0], n[1], n[2], uvs[1][0], uvs[1][1]);
    const i2 = this.vert(c[0], c[1], c[2], n[0], n[1], n[2], uvs[2][0], uvs[2][1]);
    const i3 = this.vert(d[0], d[1], d[2], n[0], n[1], n[2], uvs[3][0], uvs[3][1]);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  tri(a, b, c, n, uvs = [[0, 0], [1, 0], [0.5, 1]]) {
    const i0 = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], uvs[0][0], uvs[0][1]);
    const i1 = this.vert(b[0], b[1], b[2], n[0], n[1], n[2], uvs[1][0], uvs[1][1]);
    const i2 = this.vert(c[0], c[1], c[2], n[0], n[1], n[2], uvs[2][0], uvs[2][1]);
    this.idx.push(i0, i1, i2);
  }

  get empty() {
    return this.idx.length === 0;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** 四面外墙，UV 按开间数 × 层数平铺窗格贴图 */
export function addWalls(b, cx, cz, w, d, y0, y1, colsX, colsZ, rows) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const z0 = cz - d / 2, z1 = cz + d / 2;
  const uvX = [[0, 0], [colsX, 0], [colsX, rows], [0, rows]];
  const uvZ = [[0, 0], [colsZ, 0], [colsZ, rows], [0, rows]];
  b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], uvX);
  b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], uvX);
  b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], uvZ);
  b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], uvZ);
}

export function addTop(b, cx, cz, w, d, y) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const z0 = cz - d / 2, z1 = cz + d / 2;
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0]);
}

export function addBox(b, cx, cy, cz, sx, sy, sz) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
  b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
  b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  b.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
  b.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
}

/** 双坡屋顶，屋脊沿 x 方向 */
export function addGableRoof(b, cx, cz, w, d, y, rise, overhang = 0.6) {
  const x0 = cx - w / 2 - overhang, x1 = cx + w / 2 + overhang;
  const z0 = cz - d / 2 - overhang, z1 = cz + d / 2 + overhang;
  const top = y + rise;
  const half = d / 2 + overhang;
  const ny = half, nz = rise;
  const len = Math.hypot(ny, nz);
  b.quad([x0, y, z1], [x1, y, z1], [x1, top, cz], [x0, top, cz], [0, ny / len, nz / len]);
  b.quad([x1, y, z0], [x0, y, z0], [x0, top, cz], [x1, top, cz], [0, ny / len, -nz / len]);
  b.tri([x1, y, z1], [x1, y, z0], [x1, top, cz], [1, 0, 0]);
  b.tri([x0, y, z0], [x0, y, z1], [x0, top, cz], [-1, 0, 0]);
}

/** 拱形屋顶，沿 x 方向，长 len、跨度 wid、拱高 rise */
export function addArchRoof(b, cx, cz, len, wid, y, rise, segs = 12) {
  const r = wid / 2;
  const x0 = cx - len / 2, x1 = cx + len / 2;
  for (let k = 0; k < segs; k++) {
    const t0 = (Math.PI * k) / segs, t1 = (Math.PI * (k + 1)) / segs;
    const zA = cz - r * Math.cos(t0), yA = y + rise * Math.sin(t0);
    const zB = cz - r * Math.cos(t1), yB = y + rise * Math.sin(t1);
    const tm = (t0 + t1) / 2;
    const n = [0, Math.sin(tm), -Math.cos(tm)];
    b.quad([x1, yA, zA], [x0, yA, zA], [x0, yB, zB], [x1, yB, zB], n);
    b.tri([x1, y, cz], [x1, yA, zA], [x1, yB, zB], [1, 0, 0]);
    b.tri([x0, y, cz], [x0, yB, zB], [x0, yA, zA], [-1, 0, 0]);
  }
}

export function addCylinder(b, cx, cz, r, y0, y1, segs = 16) {
  for (let k = 0; k < segs; k++) {
    const a0 = (Math.PI * 2 * k) / segs, a1 = (Math.PI * 2 * (k + 1)) / segs;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const am = (a0 + a1) / 2;
    const n = [Math.cos(am), 0, Math.sin(am)];
    b.quad(
      [cx + r * c1, y0, cz + r * s1],
      [cx + r * c0, y0, cz + r * s0],
      [cx + r * c0, y1, cz + r * s0],
      [cx + r * c1, y1, cz + r * s1],
      n,
    );
  }
}

export function addCone(b, cx, cz, r, y0, h, segs = 16) {
  const apex = [cx, y0 + h, cz];
  const slope = Math.hypot(r, h);
  for (let k = 0; k < segs; k++) {
    const a0 = (Math.PI * 2 * k) / segs, a1 = (Math.PI * 2 * (k + 1)) / segs;
    const am = (a0 + a1) / 2;
    const n = [(h * Math.cos(am)) / slope, r / slope, (h * Math.sin(am)) / slope];
    b.tri([cx + r * Math.cos(a1), y0, cz + r * Math.sin(a1)], [cx + r * Math.cos(a0), y0, cz + r * Math.sin(a0)], apex, n);
  }
}

/** 水平圆盘（法线朝上） */
export function addDisc(b, cx, cz, r, y, segs = 16) {
  for (let k = 0; k < segs; k++) {
    const a0 = (Math.PI * 2 * k) / segs, a1 = (Math.PI * 2 * (k + 1)) / segs;
    b.tri(
      [cx, y, cz],
      [cx + r * Math.cos(a1), y, cz + r * Math.sin(a1)],
      [cx + r * Math.cos(a0), y, cz + r * Math.sin(a0)],
      [0, 1, 0],
    );
  }
}
