import * as THREE from 'three';
import { shade } from './utils.js';

const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC","Hiragino Sans GB",sans-serif';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 单个开间的立面贴图：按 开间数 × 层数 平铺 */
export function makeFacadeTexture(wall, glass, style = 'window') {
  const S = 64;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.fillStyle = wall;
  g.fillRect(0, 0, S, S);
  g.fillStyle = shade(wall, -0.12);
  g.fillRect(0, S - 6, S, 6);

  if (style === 'balcony') {
    g.fillStyle = shade(wall, -0.2);
    g.fillRect(4, 16, S - 8, 34);
    g.fillStyle = glass;
    g.fillRect(8, 20, S - 16, 20);
    g.fillStyle = shade(glass, 0.22);
    g.fillRect(8, 20, S - 16, 5);
    g.fillStyle = shade(wall, 0.14);
    g.fillRect(4, 44, S - 8, 3);
  } else if (style === 'glass') {
    g.fillStyle = glass;
    g.fillRect(5, 8, S - 10, S - 20);
    g.fillStyle = shade(glass, 0.24);
    g.fillRect(5, 8, S - 10, 8);
    g.fillStyle = shade(wall, -0.1);
    g.fillRect(0, S - 10, S, 10);
  } else {
    g.fillStyle = shade(wall, -0.22);
    g.fillRect(16, 11, 32, 38);
    g.fillStyle = glass;
    g.fillRect(19, 14, 26, 32);
    g.fillStyle = shade(glass, 0.24);
    g.fillRect(19, 14, 26, 7);
    g.fillStyle = shade(wall, 0.12);
    g.fillRect(13, 49, 38, 3);
  }
  return toTexture(c, true);
}

/** 楼名牌图集：所有文字画在一张画布上，合成一个网格 */
export function makeSignAtlas(texts, bg = '#1f3a5f', fg = '#ffffff') {
  const cols = 2, cellW = 512, cellH = 128;
  const rows = Math.max(1, Math.ceil(texts.length / cols));
  const c = makeCanvas(cols * cellW, rows * cellH);
  const g = c.getContext('2d');
  texts.forEach((text, i) => {
    const x = (i % cols) * cellW, y = Math.floor(i / cols) * cellH;
    g.fillStyle = bg;
    roundRectPath(g, x + 4, y + 4, cellW - 8, cellH - 8, 16);
    g.fill();
    g.fillStyle = fg;
    let size = 68;
    g.font = `600 ${size}px ${FONT}`;
    const width = g.measureText(text).width;
    if (width > cellW - 60) {
      size = Math.floor((size * (cellW - 60)) / width);
      g.font = `600 ${size}px ${FONT}`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x + cellW / 2, y + cellH / 2 + 2);
  });
  return {
    texture: toTexture(c),
    uvFor(i) {
      const col = i % cols, row = Math.floor(i / cols);
      return { u0: col / cols, u1: (col + 1) / cols, v0: 1 - (row + 1) / rows, v1: 1 - row / rows };
    },
  };
}

function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) {
    g.roundRect(x, y, w, h, r);
    return;
  }
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function stadiumPath(g, x, y, w, h) {
  const r = h / 2;
  g.beginPath();
  g.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  g.arc(x + r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
  g.closePath();
}

export function makeTrackTexture(trackColor, fieldColor) {
  const W = 1024, H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = fieldColor;
  g.fillRect(0, 0, W, H);

  const m = 12, tw = 60;
  g.fillStyle = trackColor;
  stadiumPath(g, m, m, W - 2 * m, H - 2 * m);
  g.fill();
  g.fillStyle = fieldColor;
  stadiumPath(g, m + tw, m + tw, W - 2 * (m + tw), H - 2 * (m + tw));
  g.fill();

  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 1.5;
  for (let i = 0; i <= 8; i++) {
    const o = m + (tw * i) / 8;
    stadiumPath(g, o, o, W - 2 * o, H - 2 * o);
    g.stroke();
  }

  // 足球场标线
  const fx = m + tw + 26, fy = m + tw + 14, fw = W - 2 * fx, fh = H - 2 * fy;
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 3;
  g.strokeRect(fx, fy, fw, fh);
  g.beginPath();
  g.moveTo(W / 2, fy);
  g.lineTo(W / 2, fy + fh);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, H / 2, 46, 0, Math.PI * 2);
  g.stroke();
  for (const side of [0, 1]) {
    const bx = side === 0 ? fx : fx + fw - 78;
    g.strokeRect(bx, H / 2 - 90, 78, 180);
    const px = side === 0 ? fx + 34 : fx + fw - 34;
    g.beginPath();
    g.arc(px, H / 2, 44, 0, Math.PI * 2);
    g.stroke();
  }
  return toTexture(c);
}

export function makeCourtTexture(color) {
  // 画布按 2 倍分辨率生成，坐标仍按 512×256 的逻辑尺寸写，线条才够锐
  const W = 512, H = 256;
  const c = makeCanvas(W * 2, H * 2);
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.fillStyle = shade(color, -0.18);
  g.fillRect(14, H / 2 - 46, 96, 92);
  g.fillRect(W - 110, H / 2 - 46, 96, 92);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 4;
  g.strokeRect(14, 14, W - 28, H - 28);
  g.beginPath();
  g.moveTo(W / 2, 14);
  g.lineTo(W / 2, H - 14);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, H / 2, 36, 0, Math.PI * 2);
  g.stroke();
  g.strokeRect(14, H / 2 - 46, 96, 92);
  g.strokeRect(W - 110, H / 2 - 46, 96, 92);
  g.beginPath();
  g.arc(14 + 30, H / 2, 120, -Math.PI / 2.6, Math.PI / 2.6);
  g.stroke();
  g.beginPath();
  g.arc(W - 44, H / 2, 120, Math.PI - Math.PI / 2.6, Math.PI + Math.PI / 2.6);
  g.stroke();
  return toTexture(c);
}

export function makeBlobShadowTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return toTexture(c);
}

// ---------- 场景美化用贴图 ----------

function seededRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 天空渐变（作为场景背景） */
export function makeSkyTexture(top = '#6fb0e8', horizon = '#e8f3f9') {
  const c = makeCanvas(4, 256);
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.5, '#b4d9f2');
  grad.addColorStop(1, horizon);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 草地：带随机深浅斑块，四方连续 */
export function makeLawnTexture(base = '#8db87c', seed = 7) {
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = seededRand(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 700; i++) {
    const x = rnd() * S, y = rnd() * S, r = 2 + rnd() * 7;
    g.fillStyle = rnd() < 0.5 ? shade(base, 0.07) : shade(base, -0.08);
    g.globalAlpha = 0.3;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.globalAlpha = 1;
  return toTexture(c, true);
}

/** 广场铺装：2×2 地砖 */
export function makePavingTexture(base = '#cfc8ba', seed = 11) {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = seededRand(seed);
  const half = S / 2;
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      g.fillStyle = shade(base, (rnd() - 0.5) * 0.08);
      g.fillRect(i * half, j * half, half, half);
    }
  }
  g.strokeStyle = shade(base, -0.16);
  g.lineWidth = 2;
  g.strokeRect(0, 0, half, half);
  g.strokeRect(half, 0, half, half);
  g.strokeRect(0, half, half, half);
  g.strokeRect(half, half, half, half);
  return toTexture(c, true);
}

/** 沥青路面：两侧边线 + 中心虚线。u 横跨路宽，v 沿路长平铺 */
export function makeRoadTexture(base = '#5c6168', seed = 3) {
  const W = 128, H = 256;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = seededRand(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = rnd() < 0.5 ? shade(base, 0.08) : shade(base, -0.1);
    g.globalAlpha = 0.35;
    g.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillRect(5, 0, 4, H);
  g.fillRect(W - 9, 0, 4, H);
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.fillRect(W / 2 - 2, 0, 4, H * 0.42);
  return toTexture(c, true);
}

/** 室内地面：tile 地砖或 wood 木地板 */
export function makeFloorTexture(base = '#d9d2c5', style = 'tile') {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  if (style === 'wood') {
    const rnd = seededRand(5);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = shade(base, (rnd() - 0.5) * 0.1);
      g.fillRect(0, (i * S) / 4, S, S / 4);
      g.fillStyle = shade(base, -0.18);
      g.fillRect(0, (i * S) / 4, S, 1.5);
    }
  } else {
    g.strokeStyle = shade(base, -0.14);
    g.lineWidth = 2;
    g.strokeRect(0, 0, S / 2, S / 2);
    g.strokeRect(S / 2, 0, S / 2, S / 2);
    g.strokeRect(0, S / 2, S / 2, S / 2);
    g.strokeRect(S / 2, S / 2, S / 2, S / 2);
  }
  return toTexture(c, true);
}
