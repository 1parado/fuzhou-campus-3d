const $ = (id) => document.getElementById(id);

export class UI {
  constructor(cfg, links) {
    this.card = $('card');
    this.cardItem = null;
    this.itemEls = new Map();
    this.toastTimer = null;

    $('school-name').textContent = cfg.meta.school;
    const { lat, lng } = cfg.meta.origin;
    $('school-coord').textContent = `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E · ${cfg.meta.campus ?? ''}`;
    $('link-amap').href = links.amap;
    $('link-baidu').href = links.baidu;
  }

  buildPlaces(items, onPick) {
    const list = $('places-list');
    $('places-count').textContent = String(items.length);
    list.textContent = '';
    for (const it of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'places__item';
      const icon = document.createElement('span');
      icon.textContent = it.icon ?? '📍';
      const name = document.createElement('span');
      name.textContent = it.name;
      btn.append(icon, name);
      btn.addEventListener('click', () => onPick(it.id));
      li.appendChild(btn);
      list.appendChild(li);
      this.itemEls.set(it.id, btn);
    }
  }

  setActivePlace(id) {
    for (const [key, el] of this.itemEls) el.classList.toggle('is-active', key === id);
  }

  setNear(ids) {
    const set = new Set(ids);
    for (const [key, el] of this.itemEls) el.classList.toggle('is-near', set.has(key));
  }

  showCard(item) {
    this.cardItem = item;
    $('card-icon').textContent = item.icon ?? '📍';
    $('card-title').textContent = item.name;
    $('card-summary').textContent = item.summary ?? '';
    $('card-detail').textContent = item.detail ?? '';
    $('card-detail').hidden = !item.detail;

    const tags = $('card-tags');
    tags.textContent = '';
    for (const tag of item.tags ?? []) {
      const li = document.createElement('li');
      li.textContent = tag;
      tags.appendChild(li);
    }
    tags.hidden = !(item.tags?.length);
    $('card-hours').textContent = item.openHours ? `开放时间 ${item.openHours}` : '';
    this.card.hidden = false;
  }

  hideCard() {
    this.cardItem = null;
    this.card.hidden = true;
  }

  setDistance(meters) {
    if (!this.cardItem) return;
    $('card-distance').textContent = meters < 2 ? '就在这里' : `距你约 ${Math.round(meters)} m`;
  }

  setLocation(text) {
    const el = $('where');
    el.hidden = !text;
    if (text) el.textContent = text;
  }

  /** 场景里的操作提示（如"按 E 骑车"），点一下也能触发 */
  setHint(text) {
    const el = $('hint');
    if (el.textContent !== (text ?? '')) el.textContent = text ?? '';
    el.hidden = !text;
  }

  setMode(mode) {
    $('btn-overview').classList.toggle('is-on', mode === 'overview');
    $('btn-follow').classList.toggle('is-on', mode === 'follow');
  }

  collapsePlaces(collapsed) {
    $('places').classList.toggle('is-collapsed', collapsed);
    $('places-toggle').setAttribute('aria-expanded', String(!collapsed));
  }

  toast(text, ms = 2400) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('is-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('is-on'), ms);
  }

  toggleHelp(force) {
    const el = $('help');
    el.hidden = force === undefined ? !el.hidden : !force;
  }

  finishLoading() {
    $('loading').classList.add('is-done');
  }
}
