import * as THREE from 'three';
import { makeSkyTexture } from './textures.js';

export function createScene(canvas, cfg) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));

  const scene = new THREE.Scene();
  const horizon = cfg.theme.skyHorizon ?? '#e8f3f9';
  scene.background = makeSkyTexture(cfg.theme.skyTop ?? '#6fb0e8', horizon);
  scene.fog = new THREE.Fog(cfg.theme.fog?.color ?? horizon, cfg.theme.fog?.near ?? 800, cfg.theme.fog?.far ?? 3600);

  const camera = new THREE.PerspectiveCamera(50, 1, 1, 4000);

  const ambient = new THREE.AmbientLight(cfg.lights.ambient.color, cfg.lights.ambient.intensity);
  const sun = new THREE.DirectionalLight(cfg.lights.sun.color, cfg.lights.sun.intensity);

  // 阴影只渲染一次（场景静态，角色用贴地阴影），不占用每帧开销
  const xs = cfg.campusOutline.map((p) => p[0]);
  const zs = cfg.campusOutline.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const [px, py, pz] = cfg.lights.sun.position;
  sun.position.set(cx + px, py, cz + pz);
  sun.target.position.set(cx, 0, cz);
  scene.add(ambient, sun, sun.target);

  if (!coarse) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const cam = sun.shadow.camera;
    cam.left = -470;
    cam.right = 470;
    cam.top = 470;
    cam.bottom = -470;
    cam.near = 50;
    cam.far = 1400;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.5;
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 竖屏时加大视场角，避免全景被裁得太窄
    camera.fov = w < h ? 62 : 50;
    camera.updateProjectionMatrix();
  }
  resize();

  return { renderer, scene, camera, sun, resize, coarse };
}
