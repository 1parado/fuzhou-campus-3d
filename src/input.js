const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  constructor() {
    this.keys = new Set();
    this.joy = { x: 0, y: 0, active: false };

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (MOVE_KEYS.has(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  bindJoystick(root, knob) {
    let pointerId = null;
    const radius = () => root.getBoundingClientRect().width / 2 - knob.offsetWidth / 2;

    const move = (e) => {
      const rect = root.getBoundingClientRect();
      const r = radius();
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > r) {
        dx = (dx / len) * r;
        dy = (dy / len) * r;
      }
      this.joy.x = dx / r;
      this.joy.y = -dy / r;
      knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    };

    const end = (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      this.joy.active = false;
      this.joy.x = 0;
      this.joy.y = 0;
      knob.style.transform = '';
    };

    root.addEventListener('pointerdown', (e) => {
      pointerId = e.pointerId;
      root.setPointerCapture(e.pointerId);
      this.joy.active = true;
      move(e);
      e.preventDefault();
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId === pointerId) move(e);
    });
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
  }

  get state() {
    const k = this.keys;
    let x = 0, y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (this.joy.active) {
      x += this.joy.x;
      y += this.joy.y;
    }
    const joyMag = Math.hypot(this.joy.x, this.joy.y);
    return {
      x,
      y,
      run: k.has('ShiftLeft') || k.has('ShiftRight') || (this.joy.active && joyMag > 0.85),
    };
  }
}
