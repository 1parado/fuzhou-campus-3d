export class Minimap {
  constructor(canvas, cfg, buildings, sports, pois) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cfg = cfg;
    this.buildings = buildings.info;
    this.sports = sports.rects;
    this.pois = pois.items.filter((it) => !it.interior);
    this.layer = document.createElement('canvas');

    const xs = cfg.campusOutline.map((p) => p[0]);
    const zs = cfg.campusOutline.map((p) => p[1]);
    this.bbox = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 200;
    const h = this.canvas.clientHeight || 150;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.layer.width = this.canvas.width;
    this.layer.height = this.canvas.height;

    const pad = 8;
    const spanX = this.bbox.maxX - this.bbox.minX;
    const spanZ = this.bbox.maxZ - this.bbox.minZ;
    this.scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    this.ox = (w - spanX * this.scale) / 2 - this.bbox.minX * this.scale;
    this.oy = (h - spanZ * this.scale) / 2 - this.bbox.minZ * this.scale;
    this.drawStatic();
  }

  toCanvas(x, z) {
    return [x * this.scale + this.ox, z * this.scale + this.oy];
  }

  drawStatic() {
    const g = this.layer.getContext('2d');
    const { cfg, scale } = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);

    g.beginPath();
    cfg.campusOutline.forEach(([x, z], i) => {
      const [px, py] = this.toCanvas(x, z);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.closePath();
    g.fillStyle = '#e6f0e2';
    g.fill();
    g.strokeStyle = '#8ea88b';
    g.lineWidth = 1;
    g.stroke();

    g.fillStyle = '#dcd5c8';
    for (const plaza of cfg.plazas) {
      g.beginPath();
      plaza.points.forEach(([x, z], i) => {
        const [px, py] = this.toCanvas(x, z);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      });
      g.closePath();
      g.fill();
    }

    g.lineCap = 'round';
    for (const road of cfg.roads) {
      g.beginPath();
      road.points.forEach(([x, z], i) => {
        const [px, py] = this.toCanvas(x, z);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      });
      g.strokeStyle = road.kind === 'main' ? '#8b9199' : '#b9b2a5';
      g.lineWidth = Math.max(1.2, road.width * scale);
      g.stroke();
    }

    for (const s of this.sports) {
      g.save();
      const [cx, cy] = this.toCanvas(s.cx, s.cz);
      g.translate(cx, cy);
      g.rotate(-Math.atan2(s.sin, s.cos));
      g.fillStyle = s.kind === 'track' ? '#d98b76' : '#6aa5b3';
      g.fillRect(-s.hw * scale, -s.hd * scale, s.hw * 2 * scale, s.hd * 2 * scale);
      g.restore();
    }

    for (const b of this.buildings) {
      g.fillStyle = this.cfg.theme.colors[b.type] ?? '#999';
      for (const o of b.obbs) {
        g.save();
        const [cx, cy] = this.toCanvas(o.cx, o.cz);
        g.translate(cx, cy);
        g.rotate(-Math.atan2(o.sin, o.cos));
        g.fillRect(-o.hw * scale, -o.hd * scale, Math.max(1.5, o.hw * 2 * scale), Math.max(1.5, o.hd * 2 * scale));
        g.restore();
      }
    }

    // 指北针
    g.fillStyle = '#4a5a6a';
    g.font = '10px sans-serif';
    g.textAlign = 'center';
    g.fillText('N', this.w - 12, 14);
    g.beginPath();
    g.moveTo(this.w - 12, 16);
    g.lineTo(this.w - 8, 26);
    g.lineTo(this.w - 16, 26);
    g.closePath();
    g.fill();
  }

  draw(playerPos, heading, activeId) {
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.layer, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    for (const it of this.pois) {
      const [x, y] = this.toCanvas(it.ground.x, it.ground.z);
      const active = it.id === activeId;
      g.beginPath();
      g.arc(x, y, active ? 4.5 : 3, 0, Math.PI * 2);
      g.fillStyle = active ? '#2f6fd0' : '#ffffff';
      g.fill();
      g.lineWidth = active ? 2 : 1.2;
      g.strokeStyle = active ? '#ffffff' : '#2f6fd0';
      g.stroke();
    }

    const [px, py] = this.toCanvas(playerPos.x, playerPos.z);
    g.save();
    g.translate(px, py);
    g.rotate(Math.PI / 2 - heading);
    g.beginPath();
    g.moveTo(7, 0);
    g.lineTo(-5, 4.5);
    g.lineTo(-2.5, 0);
    g.lineTo(-5, -4.5);
    g.closePath();
    g.fillStyle = '#e5484d';
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.restore();
  }

  hit(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left, my = clientY - rect.top;
    let best = null, bestDist = 14;
    for (const it of this.pois) {
      const [x, y] = this.toCanvas(it.ground.x, it.ground.z);
      const d = Math.hypot(mx - x, my - y);
      if (d < bestDist) {
        bestDist = d;
        best = it.id;
      }
    }
    return best;
  }
}
