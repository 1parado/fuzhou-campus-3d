import { loadConfig, externalMapLinks } from './config.js';
import { createScene } from './scene.js';
import { createMaterials } from './materials.js';
import { CollisionWorld, inObb, makeObb } from './collision.js';
import { buildGround } from './world/ground.js';
import { buildRoads } from './world/roads.js';
import { buildBuildings } from './world/buildings.js';
import { buildSports } from './world/sports.js';
import { buildGreenery } from './world/greenery.js';
import { Player } from './player.js';
import { CameraRig } from './cameraRig.js';
import { PoiLayer } from './poi.js';
import { Minimap } from './minimap.js';
import { NavGrid } from './nav.js';
import { DoorSystem } from './doors.js';
import { BikeSystem } from './world/bikes.js';
import { Students } from './students.js';
import { Input } from './input.js';
import { UI } from './ui.js';

const FOCUS_DISTANCE = 210;
const SHELL_GLASS = 0.12; // 进入室内后上层外墙的不透明度
const ROOF_GLASS = 0.2; // 进入室内后屋顶的不透明度：楼还在，只是变成玻璃顶

const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* 无痕模式下写不进去，忽略即可 */
    }
  },
};

async function boot() {
  const cfg = await loadConfig('./config/campus.config.json');
  const ui = new UI(cfg, externalMapLinks(cfg));

  const canvas = document.getElementById('scene');
  const { renderer, scene, camera, resize, coarse } = createScene(canvas, cfg);
  const mats = createMaterials(cfg);

  const world = new CollisionWorld(cfg.campusOutline);
  for (const road of cfg.roads) world.addRoad(road);
  for (const plaza of cfg.plazas) world.addPoly(plaza.points);

  const ground = buildGround(cfg, mats);
  const roads = buildRoads(cfg, mats);
  const buildings = buildBuildings(cfg, mats);
  const sports = buildSports(cfg);
  for (const obb of buildings.obbs) world.addObstacle(obb);
  for (const circle of buildings.circles) world.addCircle(circle);
  for (const rect of buildings.walkRects) world.addWalkRect(rect);
  for (const door of buildings.doors) {
    door.collider.door = true;
    world.addObstacle(door.collider);
    const cx = door.x + (door.dirX * door.width) / 2, cz = door.z + (door.dirZ * door.width) / 2;
    const zone = makeObb(cx, cz, door.width / 2 + 0.3, 1.6, Math.atan2(-door.dirZ, door.dirX));
    zone.door = { dirX: door.dirX, dirZ: door.dirZ };
    zone.lv = door.lv ?? 0;
    world.addDoorZone(zone);
  }
  for (const zone of buildings.openings) world.addDoorZone(zone);
  for (const ramp of buildings.ramps) world.addRamp(ramp);
  for (const rect of sports.rects) world.addWalkRect(rect);

  const greenery = buildGreenery(cfg, mats, world);
  for (const circle of greenery.circles) world.addCircle(circle);

  scene.add(ground, roads.group, buildings.group, sports.group, greenery.group);

  const doors = new DoorSystem(scene, buildings.doors, cfg.theme.interior ?? {});
  const player = new Player(cfg, world);
  scene.add(player.group);

  const rig = new CameraRig(camera, canvas, cfg);
  rig.onModeChange = (mode) => ui.setMode(mode);

  let activeId = null;
  const pois = new PoiLayer({
    cfg,
    camera,
    overlay: document.getElementById('markers'),
    scene,
    buildings,
    sports,
    onSelect: (id) => select(id),
  });
  for (const circle of pois.circles) world.addCircle(circle);

  const minimap = new Minimap(document.getElementById('minimap'), cfg, buildings, sports, pois);
  const input = new Input();
  const bikes = new BikeSystem(scene, cfg, world);

  const xs = cfg.campusOutline.map((p) => p[0]);
  const zs = cfg.campusOutline.map((p) => p[1]);
  const nav = new NavGrid(
    world,
    { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) },
    1.25,
    cfg.player.radius ?? 0.4,
  );
  // 单车是寻路网格建好之后才加进来的阻挡物，补算它们周围的几格
  bikes.nav = nav;
  for (const bike of bikes.list) nav.refresh(bike.x, bike.z);

  const students = new Students({
    cfg,
    scene,
    nav,
    world,
    camera,
    overlay: document.getElementById('markers'),
  });

  function select(id, { focus = true } = {}) {
    const item = pois.get(id);
    if (!item) return;
    activeId = id;
    pois.setActive(id);
    ui.showCard(item);
    ui.setActivePlace(id);
    if (focus && rig.mode === 'overview' && !item.interior) rig.focusOn(item.ground, FOCUS_DISTANCE);
    // 手机上卡片会占掉半个屏幕，列表先收起来
    if (isNarrow()) ui.collapsePlaces(true);
  }

  function clearSelection() {
    activeId = null;
    pois.setActive(null);
    ui.hideCard();
    ui.setActivePlace(null);
  }

  function toggleView() {
    rig.toggle(player.focusPoint);
  }

  const isNarrow = () => window.innerWidth <= 720;

  /** 直接传送到点位：室外点位落在门口，室内热点落在热点上（热点在二层就直接落到二层） */
  function teleport(item) {
    if (!item) return;
    player.clearGuide();
    player.stopAction();
    player.setLevel(item.lv ?? 0);
    player.pos.set(item.entry.x, 0, item.entry.z);
    player.vel.set(0, 0);
    if (rig.mode !== 'follow') rig.setMode('follow', { target: player.focusPoint, duration: 0.6 });
    flash();
    ui.toast(`已传送到 ${item.name}`);
  }

  function flash() {
    const el = document.getElementById('fade');
    el.classList.add('is-on');
    setTimeout(() => el.classList.remove('is-on'), 260);
  }

  function toggleBike() {
    if (bikes.riding) {
      bikes.dismount(player);
      ui.toast('已下车，单车停在旁边');
      return;
    }
    const bike = bikes.nearest(player.pos.x, player.pos.z);
    if (!bike) {
      ui.toast('附近没有共享单车');
      return;
    }
    bikes.mount(bike, player);
    ui.toast('已上车，按 E 下车');
  }

  ui.buildPlaces(
    pois.items.filter((it) => !it.interior),
    (id) => select(id),
  );
  if (isNarrow()) ui.collapsePlaces(true);

  const genderBtn = document.getElementById('btn-gender');
  const syncGender = () => {
    genderBtn.textContent = player.gender === 'female' ? '👩' : '👨';
    genderBtn.title = player.gender === 'female' ? '当前：女生角色（点击切换）' : '当前：男生角色（点击切换）';
  };
  const savedGender = store.get('campus-gender');
  if (savedGender) player.setGender(savedGender);
  syncGender();
  genderBtn.addEventListener('click', () => {
    player.setGender(player.gender === 'female' ? 'male' : 'female');
    store.set('campus-gender', player.gender);
    syncGender();
    ui.toast(player.gender === 'female' ? '已切换为女生角色' : '已切换为男生角色');
  });
  /** 身边可交互的家具：同一栋楼、同一层、离得最近的那个 */
  const interactByBuilding = new Map();
  for (const it of buildings.interactables) {
    if (!interactByBuilding.has(it.buildingId)) interactByBuilding.set(it.buildingId, []);
    interactByBuilding.get(it.buildingId).push(it);
  }
  function nearestInteractable() {
    if (!currentInterior) return null;
    let best = null, bestDist = Infinity;
    for (const it of interactByBuilding.get(currentInterior.buildingId) ?? []) {
      if (it.lv !== player.lv) continue;
      if (!inObb(player.pos.x, player.pos.z, it.obb, 1.4)) continue;
      const d = Math.hypot(player.pos.x - it.x, player.pos.z - it.z);
      if (d < bestDist) {
        bestDist = d;
        best = it;
      }
    }
    return best;
  }

  /** E 键与顶部提示条：身边有家具就互动，否则是骑车 / 下车 */
  function primaryAction() {
    if (player.isActing) {
      player.stopAction();
      return;
    }
    const it = nearestInteractable();
    if (it) {
      player.startAction(it.pose, it.seat, it.look ?? { x: it.x, z: it.z });
      ui.toast(`${it.icon ?? '✨'} ${it.label}…（走动或再按 E 结束）`);
      return;
    }
    toggleBike();
  }

  document.getElementById('hint').addEventListener('click', primaryAction);

  document.getElementById('btn-overview').addEventListener('click', () => rig.setMode('overview'));
  document.getElementById('btn-follow').addEventListener('click', () => rig.setMode('follow', { target: player.focusPoint }));
  document.getElementById('btn-reset').addEventListener('click', () => rig.reset());
  document.getElementById('btn-help').addEventListener('click', () => ui.toggleHelp());
  document.getElementById('help-close').addEventListener('click', () => ui.toggleHelp(false));
  document.getElementById('places-toggle').addEventListener('click', () =>
    ui.collapsePlaces(!document.getElementById('places').classList.contains('is-collapsed')),
  );
  document.getElementById('card-close').addEventListener('click', clearSelection);

  document.getElementById('card-go').addEventListener('click', () => {
    const item = pois.get(activeId);
    if (!item) return;
    if (Math.hypot(player.pos.x - item.entry.x, player.pos.z - item.entry.z) < 2) {
      ui.toast('你已经在这里了');
      return;
    }
    const path = nav.findPath(player.pos.x, player.pos.z, item.entry.x, item.entry.z, player.lv, item.lv ?? 0);
    if (!path) {
      ui.toast('暂时走不到这个地点');
      return;
    }
    if (rig.mode !== 'follow') rig.setMode('follow', { target: player.focusPoint });
    player.setPath(
      path,
      () => ui.toast(`已到达 ${item.name}`),
      () => ui.toast('被挡住了，请手动绕行'),
      () => nav.findPath(player.pos.x, player.pos.z, item.entry.x, item.entry.z, player.lv, item.lv ?? 0),
    );
    ui.toast(`正在前往 ${item.name}…`);
  });

  document.getElementById('card-focus').addEventListener('click', () => {
    const item = pois.get(activeId);
    if (item && !item.interior) rig.focusOn(item.ground, FOCUS_DISTANCE);
  });

  document.getElementById('card-teleport').addEventListener('click', () => teleport(pois.get(activeId)));

  document.getElementById('minimap').addEventListener('click', (e) => {
    const id = minimap.hit(e.clientX, e.clientY);
    if (id) select(id);
  });

  // 点击：先看是不是门，再看是不是建筑或运动场地；区分点击与拖拽
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || down.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 500;
    down = null;
    if (moved > 6 || !quick) return;

    const rect = canvas.getBoundingClientRect();
    const ndc = {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
    };
    const door = doors.pick(ndc, camera);
    if (door) {
      const d = doors.toggle(door.id);
      ui.toast(d.target > 0.5 ? '门已打开' : '门已关闭');
      return;
    }
    if (currentInterior) return;
    const id = pois.pick(e.clientX, e.clientY, rect);
    if (id) select(id);
    else clearSelection();
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyV') toggleView();
    else if (e.code === 'KeyR') rig.reset();
    else if (e.code === 'KeyH') ui.toggleHelp();
    else if (e.code === 'KeyE') primaryAction();
    else if (e.code === 'Escape') {
      ui.toggleHelp(false);
      clearSelection();
    }
  });

  // 触屏：显示摇杆
  const joystick = document.getElementById('joystick');
  const enableTouch = () => {
    if (document.body.classList.contains('is-touch')) return;
    document.body.classList.add('is-touch');
    joystick.hidden = false;
    input.bindJoystick(joystick, document.getElementById('joystick-knob'));
  };
  if (coarse) enableTouch();
  else window.addEventListener('touchstart', enableTouch, { once: true, passive: true });

  let viewportW = window.innerWidth;
  let viewportH = window.innerHeight;
  let wasNarrow = isNarrow();
  const onResize = () => {
    resize();
    minimap.resize();
    viewportW = canvas.clientWidth;
    viewportH = canvas.clientHeight;
    const narrow = isNarrow();
    if (narrow && !wasNarrow) ui.collapsePlaces(true);
    wasNarrow = narrow;
  };
  window.addEventListener('resize', onResize);
  onResize();

  // 室内状态：上层外壳隐藏、屋顶变成半透明、切换镜头、显示所在房间
  let currentInterior = null;
  function setGlass(material, solid, opacity) {
    material.transparent = !solid;
    material.opacity = solid ? 1 : opacity;
    material.depthWrite = solid;
    material.needsUpdate = true;
  }
  function setRoofed(it, solid) {
    for (const part of it.glassParts) setGlass(part.material, solid, SHELL_GLASS);
    setGlass(it.roofMaterial, solid, ROOF_GLASS);
  }
  const buildingName = (id) => cfg.buildings.find((b) => b.id === id)?.name ?? '';
  function updateInterior() {
    let inside = null;
    for (const it of buildings.interiors) {
      if (inObb(player.pos.x, player.pos.z, it.rect)) {
        inside = it;
        break;
      }
    }
    if (inside !== currentInterior) {
      currentInterior = inside;
      for (const it of buildings.interiors) setRoofed(it, it !== inside);
      pois.setInterior(inside ? inside.buildingId : null);
      // 楼越大镜头拉得越远，进门时能一眼看到整层的布置
      const span = inside ? Math.max(inside.rect.hw, inside.rect.hd) * 2 : 0;
      rig.setInterior(!!inside, inside ? Math.min(34, Math.max(18, span * 0.5)) : undefined);
      if (!inside) ui.setLocation(null);
    }
    // 二层只在角色站上去（或走到楼梯上半段）时才显示，免得把一层挡住
    for (const it of buildings.interiors) {
      const show = it === inside && player.lv === 1;
      if (it.group2.visible !== show) it.group2.visible = show;
    }
    doors.setLevelVisible(1, player.lv === 1);
    if (inside) {
      const level = inside.levels[player.lv] ?? inside.levels[0];
      const room = level.rooms.find((r) => inObb(player.pos.x, player.pos.z, r.obb));
      const name = buildingName(inside.buildingId);
      const roomName = room?.name ?? '室内';
      ui.setLocation(roomName === name ? name : `${name} · ${roomName}`);
    }
  }

  let last = performance.now();
  let frameIndex = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    frameIndex++;

    player.update(dt, input.state, rig.forward);
    if (bikes.riding && player.lv !== 0) {
      bikes.dismount(player);
      ui.toast('楼里不能骑车，已下车');
    }
    doors.update(dt, player.pos, world, player.lv);
    updateInterior();
    rig.update(dt, player.focusPoint);
    pois.update(player.pos, viewportW, viewportH, rig.mode === 'overview', player.lv);
    students.update(dt, player.pos, viewportW, viewportH);
    const near = nearestInteractable();
    ui.setHint(
      player.isActing
        ? '按 E 结束'
        : near
          ? `按 E ${near.label}`
          : bikes.riding
            ? '按 E 下车'
            : bikes.nearest(player.pos.x, player.pos.z)
              ? '按 E 骑车'
              : null,
    );

    if (frameIndex % 2 === 0) minimap.draw(player.pos, player.heading, activeId);
    if (frameIndex % 6 === 0) {
      ui.setNear(pois.nearIds());
      const item = pois.get(activeId);
      if (item) ui.setDistance(Math.hypot(player.pos.x - item.entry.x, player.pos.z - item.entry.z));
    }

    renderer.render(scene, camera);
  }

  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  ui.finishLoading();
  if (new URLSearchParams(location.search).has('debug')) {
    window.__campus = { cfg, player, rig, pois, world, nav, doors, buildings, renderer, bikes, students };
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  const text = document.getElementById('loading-text');
  const title = document.querySelector('#loading strong');
  if (title) title.textContent = '无法启动校园场景';
  if (text) text.textContent = err?.message ?? String(err);
});
