const METERS_PER_DEG_LAT = 110540;
const METERS_PER_DEG_LNG = 111320;

export async function loadConfig(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`配置加载失败（HTTP ${res.status}）`);
  const cfg = await res.json();
  if (!cfg?.meta?.origin || !Array.isArray(cfg.campusOutline)) {
    throw new Error('配置文件缺少 meta.origin 或 campusOutline');
  }
  return cfg;
}

/** 经纬度 -> 场景坐标（米）。x 向东，z 向南 */
export function worldFromLatLng(cfg, lat, lng) {
  const { lat: lat0, lng: lng0 } = cfg.meta.origin;
  return [
    (lng - lng0) * METERS_PER_DEG_LNG * Math.cos((lat0 * Math.PI) / 180),
    -(lat - lat0) * METERS_PER_DEG_LAT,
  ];
}

export function latLngFromWorld(cfg, x, z) {
  const { lat: lat0, lng: lng0 } = cfg.meta.origin;
  return {
    lat: lat0 - z / METERS_PER_DEG_LAT,
    lng: lng0 + x / (METERS_PER_DEG_LNG * Math.cos((lat0 * Math.PI) / 180)),
  };
}

// ---- WGS-84 -> GCJ-02 -> BD-09（外部地图跳转用）----
const PI = Math.PI;
const AXIS = 6378245.0;
const EE = 0.00669342162296594323;

function transformLat(x, y) {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  ret += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return ret;
}

function transformLng(x, y) {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  ret += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return ret;
}

export function wgs84ToGcj02(lat, lng) {
  let dLat = transformLat(lng - 105, lat - 35);
  let dLng = transformLng(lng - 105, lat - 35);
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((AXIS * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((AXIS / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

export function gcj02ToBd09(lat, lng) {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin((lat * PI * 3000) / 180);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos((lng * PI * 3000) / 180);
  return { lat: z * Math.sin(theta) + 0.006, lng: z * Math.cos(theta) + 0.006 };
}

export function externalMapLinks(cfg) {
  const { lat, lng } = cfg.meta.origin;
  const name = encodeURIComponent(cfg.meta.school);
  const gcj = wgs84ToGcj02(lat, lng);
  const bd = gcj02ToBd09(gcj.lat, gcj.lng);
  return {
    amap: `https://uri.amap.com/marker?position=${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}&name=${name}&coordinate=gaode&callnative=0`,
    baidu: `https://api.map.baidu.com/marker?location=${bd.lat.toFixed(6)},${bd.lng.toFixed(6)}&title=${name}&output=html&coord_type=bd09&src=webapp.campus3d`,
  };
}
