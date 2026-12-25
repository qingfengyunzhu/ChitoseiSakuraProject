import * as THREE from "three";

import type { LampSpotMeta, WeatherType } from "../types";
import {
  ONAGAWA_LAT_DEG,
  ONAGAWA_LON_DEG,
  OnagawaRealStarfield,
} from "./starfield";

// Onagawa-cho, Ishinomaki, Miyagi Prefecture (日本宫城县石卷市女川町, 38.5°N, 141.5°E, UTC+9)
const TOHOKU_LAT_DEG = ONAGAWA_LAT_DEG;
const TOHOKU_LON_DEG = ONAGAWA_LON_DEG;
const JST_MERIDIAN_DEG = 135.0;

export interface TohokuSunState {
  jstHour: number; // Fractional hour in JST [0..24)
  altitudeDeg: number; // Sun elevation above horizon (-90..+90)
  azimuthDeg: number; // 0 = North, 90 = East, 180 = South, 270 = West
  sunDir: THREE.Vector3; // Normalized vector toward sun in Three.js (+X=E, -Z=N, +Y=Up)
  moonDir: THREE.Vector3;
  dayFactor: number; // 0 at night, 1 in full day
  sunsetFactor: number; // Peaks around golden hour / dusk / dawn (-4° .. +10°)
  nightFactor: number; // 0 in daytime (alt >= 4°), smoothly 1 at night (alt <= -3°)
}

export interface DailyWeatherForecast {
  date: string; // YYYY-MM-DD
  dayOffset: number; // -1 = yesterday, 0 = today, 1..5 = next 5 days
  weather: WeatherType;
  weatherLabel: string;
  weatherIcon: string;
  tempMax: number;
  tempMin: number;
  precipProb: number;
  precipMm: number;
  windMaxKmh: number;
  sunrise: string;
  sunset: string;
}

export interface LiveWeatherState {
  weather: WeatherType;
  weatherLabel: string;
  weatherIcon: string;
  cloudCover: number; // 0..1
  temperatureC: number;
  humidityPct: number;
  windKmh: number;
  precipitationMm: number;
  updatedAt: number;
  source: "live" | "fallback";
  daily: DailyWeatherForecast[];
}

export function classifyWmoWeather(
  code: number,
  cloudCoverPct = 25,
): { weather: WeatherType; label: string; icon: string } {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { weather: "snow", label: "雪", icon: "❄️" };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
    return { weather: "rain", label: "雨", icon: "🌧️" };
  }
  if (code === 3 || code === 45 || code === 48 || cloudCoverPct >= 82) {
    return { weather: "overcast", label: "阴", icon: "☁️" };
  }
  if (code === 2 || cloudCoverPct >= 42) {
    return { weather: "cloudy", label: "多云", icon: "⛅" };
  }
  return { weather: "clear", label: "晴", icon: "☀️" };
}

let cachedWeatherState: LiveWeatherState | null = null;

export function getCachedOnagawaWeather(): LiveWeatherState | null {
  return cachedWeatherState;
}

function buildFallbackOnagawaWeather(): LiveWeatherState {
  const now = new Date();
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jstToday = new Date(jstMs);
  const month = jstToday.getUTCMonth() + 1;
  const isWinter = month === 12 || month <= 2;
  const isSummer = month >= 6 && month <= 8;
  const baseHi = isWinter ? 7 : isSummer ? 26 : 16;
  const baseLo = isWinter ? 0 : isSummer ? 19 : 8;
  const cycleCodes = isWinter ? [1, 2, 3, 71, 2, 0, 1] : [0, 2, 3, 61, 2, 0, 1];

  const daily: DailyWeatherForecast[] = [];
  for (let offset = -1; offset <= 5; offset++) {
    const d = new Date(jstMs + offset * 86_400_000);
    const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const code = cycleCodes[offset + 1];
    const cls = classifyWmoWeather(code, code === 3 ? 88 : code === 2 ? 55 : 20);
    daily.push({
      date: dateStr,
      dayOffset: offset,
      weather: cls.weather,
      weatherLabel: cls.label,
      weatherIcon: cls.icon,
      tempMax: baseHi + ((offset + 3) % 3) - 1,
      tempMin: baseLo + ((offset + 2) % 3) - 1,
      precipProb: cls.weather === "rain" || cls.weather === "snow" ? 70 : cls.weather === "overcast" ? 30 : 10,
      precipMm: cls.weather === "rain" || cls.weather === "snow" ? 3.5 : 0,
      windMaxKmh: 16 + ((offset + 4) % 4) * 3,
      sunrise: isWinter ? "06:44" : "04:42",
      sunset: isWinter ? "16:22" : "18:52",
    });
  }
  const today = daily[1];
  return {
    weather: today.weather,
    weatherLabel: today.weatherLabel,
    weatherIcon: today.weatherIcon,
    cloudCover: today.weather === "overcast" ? 0.88 : today.weather === "cloudy" ? 0.55 : 0.22,
    temperatureC: Math.round((today.tempMax + today.tempMin) * 0.5),
    humidityPct: 62,
    windKmh: 15,
    precipitationMm: 0,
    updatedAt: Date.now(),
    source: "fallback",
    daily,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes physically-based solar position for Tohoku, Northeast Japan (38.44°N, 141.44°E, JST UTC+9).
 * For example, on Dec 20 at 16:00 JST, altitude is ~+2.3° (authentic golden Tohoku sunset!).
 */
export function computeTohokuSunState(now: Date = new Date()): TohokuSunState {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jst = new Date(jstMs);

  const yearStart = Date.UTC(jst.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((jstMs - yearStart) / 86_400_000) + 1;

  const jstHour =
    jst.getUTCHours() +
    jst.getUTCMinutes() / 60 +
    jst.getUTCSeconds() / 3600;

  // Solar declination & equation of time (Spencer approximation)
  const b = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  const eqTimeMin = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const declRad = (23.44 * Math.PI) / 180 * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81));

  // True solar time in hours (141.44°E is +25.76 min ahead of 135°E JST meridian)
  const lonOffsetHr = (TOHOKU_LON_DEG - JST_MERIDIAN_DEG) / 15;
  const solarTimeHr = jstHour + lonOffsetHr + eqTimeMin / 60;
  const hourAngleRad = ((solarTimeHr - 12) * 15 * Math.PI) / 180;
  const latRad = (TOHOKU_LAT_DEG * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const altitudeDeg = (altRad * 180) / Math.PI;

  const cosAlt = Math.max(1e-5, Math.cos(altRad));
  const sinAz = (-Math.cos(declRad) * Math.sin(hourAngleRad)) / cosAlt;
  const cosAz =
    (Math.sin(declRad) - Math.sin(latRad) * Math.sin(altRad)) /
    (Math.cos(latRad) * cosAlt);
  let azRad = Math.atan2(sinAz, cosAz);
  if (azRad < 0) azRad += Math.PI * 2;
  const azimuthDeg = (azRad * 180) / Math.PI;

  // Map azimuth (0=N, 90=E, 180=S, 270=W) to Three.js (+X=E, -Z=N, +Y=Up)
  const sunDir = new THREE.Vector3(
    Math.cos(altRad) * Math.sin(azRad),
    Math.sin(altRad),
    -Math.cos(altRad) * Math.cos(azRad),
  ).normalize();

  // Gentle elevated moon direction opposite solar azimuth at night
  const moonAz = azRad + Math.PI * 0.85;
  const moonAlt = Math.max(0.32, Math.min(0.88, -altRad + 0.42));
  const moonDir = new THREE.Vector3(
    Math.cos(moonAlt) * Math.sin(moonAz),
    Math.sin(moonAlt),
    -Math.cos(moonAlt) * Math.cos(moonAz),
  ).normalize();

  const dayFactor = smoothstep(-5, 10, altitudeDeg);
  // Sunset/sunrise warmth peaks right between -2° and +8°
  const sunsetFactor =
    smoothstep(-7, 1.5, altitudeDeg) * (1 - smoothstep(4.5, 16, altitudeDeg));
  // Interior lights strictly OFF in daylight (alt >= 4.5°), smoothly turning ON at dusk and FULL at night (alt <= -2°)
  const nightFactor = 1 - smoothstep(-2.0, 4.5, altitudeDeg);

  return {
    jstHour,
    altitudeDeg,
    azimuthDeg,
    sunDir,
    moonDir,
    dayFactor,
    sunsetFactor,
    nightFactor,
  };
}

/**
 * Fetches live real-world weather & 7-day forecast (yesterday -> next 5 days) for
 * Onagawa-cho, Ishinomaki, Miyagi Prefecture (38.5°N, 141.5°E) via Open-Meteo.
 */
export async function fetchTohokuLiveWeather(): Promise<LiveWeatherState> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${TOHOKU_LAT_DEG}&longitude=${TOHOKU_LON_DEG}` +
      "&current=weather_code,cloud_cover,temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset" +
      "&past_days=1&forecast_days=6&timezone=Asia%2FTokyo";
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const cur = data?.current || {};
    const code = Number(cur.weather_code ?? 0);
    const cloudPct = Number(cur.cloud_cover ?? 25);
    const cloudCover = clamp01(cloudPct / 100);
    const curCls = classifyWmoWeather(code, cloudPct);

    const dObj = data?.daily || {};
    const dates: string[] = Array.isArray(dObj.time) ? dObj.time : [];
    const daily: DailyWeatherForecast[] = dates.slice(0, 7).map((dateStr, idx) => {
      const dc = Number(dObj.weather_code?.[idx] ?? 0);
      const cls = classifyWmoWeather(dc, dc === 3 ? 90 : dc === 2 ? 55 : 20);
      const srRaw = String(dObj.sunrise?.[idx] || "");
      const ssRaw = String(dObj.sunset?.[idx] || "");
      return {
        date: dateStr,
        dayOffset: idx - 1,
        weather: cls.weather,
        weatherLabel: cls.label,
        weatherIcon: cls.icon,
        tempMax: Math.round(Number(dObj.temperature_2m_max?.[idx] ?? 10)),
        tempMin: Math.round(Number(dObj.temperature_2m_min?.[idx] ?? 2)),
        precipProb: Math.round(Number(dObj.precipitation_probability_max?.[idx] ?? 0)),
        precipMm: Math.round(Number(dObj.precipitation_sum?.[idx] ?? 0) * 10) / 10,
        windMaxKmh: Math.round(Number(dObj.wind_speed_10m_max?.[idx] ?? 10)),
        sunrise: srRaw.includes("T") ? srRaw.split("T")[1].slice(0, 5) : "--:--",
        sunset: ssRaw.includes("T") ? ssRaw.split("T")[1].slice(0, 5) : "--:--",
      };
    });

    const state: LiveWeatherState = {
      weather: curCls.weather,
      weatherLabel: curCls.label,
      weatherIcon: curCls.icon,
      cloudCover,
      temperatureC: Math.round(Number(cur.temperature_2m ?? 8) * 10) / 10,
      humidityPct: Math.round(Number(cur.relative_humidity_2m ?? 60)),
      windKmh: Math.round(Number(cur.wind_speed_10m ?? 12) * 10) / 10,
      precipitationMm: Math.round(Number(cur.precipitation ?? 0) * 10) / 10,
      updatedAt: Date.now(),
      source: "live",
      daily,
    };
    cachedWeatherState = state;
    return state;
  } catch {
    if (cachedWeatherState) return cachedWeatherState;
    const fb = buildFallbackOnagawaWeather();
    cachedWeatherState = fb;
    return fb;
  }
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uCloudCover;
uniform float uStarAlpha;
uniform float uSunsetFactor;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = dir.y;

  // Smooth vertical Rayleigh/horizon gradient
  vec3 sky;
  if (h >= 0.0) {
    float tMid = smoothstep(0.0, 0.24, h);
    float tZen = smoothstep(0.18, 0.82, h);
    sky = mix(uHorizonColor, uMidColor, tMid);
    sky = mix(sky, uZenithColor, tZen);
  } else {
    sky = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.25, h));
  }

  // Sun glow & crisp solar disc
  float sunCos = max(0.0, dot(dir, normalize(uSunDir)));
  float sunHorizonBand = exp(-abs(h) * 6.5) * pow(sunCos, 3.0) * (0.32 + 0.65 * uSunsetFactor);
  sky += uSunColor * sunHorizonBand * (1.0 - 0.55 * uCloudCover);

  if (uSunDir.y > -0.08) {
    float sunVisibility = smoothstep(-0.08, 0.04, uSunDir.y) * (1.0 - 0.72 * uCloudCover);
    float halo = pow(sunCos, 42.0) * 0.55 + pow(sunCos, 6.0) * 0.14;
    float disc = smoothstep(0.99935, 0.99982, sunCos) * 2.2;
    sky += uSunColor * (halo + disc) * sunVisibility * smoothstep(-0.02, 0.02, h);
  }

  // Moon at night (real astronomical stars are rendered by OnagawaRealStarfield!)
  if (uStarAlpha > 0.01 && h > 0.01) {
    float moonCos = max(0.0, dot(dir, normalize(uMoonDir)));
    float moonHalo = pow(moonCos, 36.0) * 0.22;
    float moonDisc = smoothstep(0.99955, 0.99986, moonCos) * 1.15;
    sky += vec3(0.82, 0.89, 1.0) * (moonHalo + moonDisc) * uStarAlpha * (1.0 - 0.78 * uCloudCover);
  }

  // Soft layered Tohoku coastal clouds
  if (h > 0.02 && uCloudCover > 0.05) {
    vec2 cloudUv = dir.xz / (h + 0.16) * 0.95 + vec2(uTime * 0.0045, uTime * 0.002);
    float n = fbm(cloudUv);
    float thresh = mix(0.68, 0.34, uCloudCover);
    float cloud = smoothstep(thresh, thresh + 0.28, n) * smoothstep(0.02, 0.18, h);
    vec3 cloudDay = mix(vec3(0.95, 0.96, 0.98), vec3(0.66, 0.70, 0.76), uCloudCover * 0.7);
    vec3 cloudSunset = mix(vec3(1.0, 0.62, 0.42), vec3(0.75, 0.42, 0.46), n);
    vec3 cloudNight = vec3(0.11, 0.14, 0.20);
    vec3 cloudCol = mix(cloudNight, cloudDay, 1.0 - uStarAlpha);
    cloudCol = mix(cloudCol, cloudSunset, uSunsetFactor * (0.55 + 0.45 * pow(sunCos, 2.0)));
    sky = mix(sky, cloudCol, cloud * (0.35 + 0.52 * uCloudCover));
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

/**
 * Physically-inspired Tohoku Atmospheric Sky Dome + Dynamic Real-Time Lighting & Interior Lamp Pool.
 */
export class TohokuAtmosphereController {
  readonly skyMesh: THREE.Mesh;
  readonly realStarfield: OnagawaRealStarfield;
  readonly interiorLightsGroup = new THREE.Group();
  readonly activeLightDir = new THREE.Vector3(0.4, 0.5, 0.6).normalize();

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly envScene: THREE.Scene;
  private readonly envSkyMat: THREE.ShaderMaterial;
  private readonly envSkyMesh: THREE.Mesh;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private skyEnvRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvUpdateSec = -999;
  private lastEnvAltDeg = 999;
  private lastEnvOvercast = -1;

  private readonly lampPool: THREE.PointLight[] = [];
  private readonly indoorFillLight: THREE.PointLight;
  private lampSpots: LampSpotMeta[] = [];
  private lampMaterials: THREE.MeshStandardMaterial[] = [];
  private reflectiveMaterials: THREE.MeshStandardMaterial[] = [];

  private readonly cZenithDay = new THREE.Color(0x3a76b8);
  private readonly cMidDay = new THREE.Color(0x7fb4e2);
  private readonly cHorizDay = new THREE.Color(0xd2e6f5);

  private readonly cZenithSunset = new THREE.Color(0x2d4374);
  private readonly cMidSunset = new THREE.Color(0xb86d6a);
  private readonly cHorizSunset = new THREE.Color(0xf69a5c);

  private readonly cZenithNight = new THREE.Color(0x070d1c);
  private readonly cMidNight = new THREE.Color(0x101c33);
  private readonly cHorizNight = new THREE.Color(0x1c2b47);

  private readonly cOvercastSky = new THREE.Color(0x8894a1);
  private readonly cOvercastHoriz = new THREE.Color(0xb3bcc4);

  private readonly tmpZen = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHor = new THREE.Color();
  private readonly tmpSun = new THREE.Color();
  private readonly cSunsetSun = new THREE.Color(0xff8e47);
  private readonly cWhite = new THREE.Color(0xffffff);
  private readonly cNightGround = new THREE.Color(0x232533);

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: this.cZenithDay.clone() },
        uMidColor: { value: this.cMidDay.clone() },
        uHorizonColor: { value: this.cHorizDay.clone() },
        uGroundColor: { value: new THREE.Color(0x283340) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.6).normalize() },
        uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, -0.5).normalize() },
        uSunColor: { value: new THREE.Color(0xfff1d6) },
        uTime: { value: 0 },
        uCloudCover: { value: 0.25 },
        uStarAlpha: { value: 0 },
        uSunsetFactor: { value: 0 },
      },
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(860, 32, 20), this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    this.realStarfield = new OnagawaRealStarfield(815);
    scene.add(this.realStarfield.group);

    // Lightweight offscreen sky dome for low-frequency PMREM glass & ocean reflections
    this.envScene = new THREE.Scene();
    this.envSkyMat = this.skyMat.clone();
    this.envSkyMat.uniforms = this.skyMat.uniforms;
    this.envSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 14), this.envSkyMat);
    this.envScene.add(this.envSkyMesh);
    if (renderer) {
      this.pmremGenerator = new THREE.PMREMGenerator(renderer);
      this.pmremGenerator.compileCubemapShader();
    }

    // 14 proximity-pooled warm interior PointLights (calibrated decay for dense 600-lamp campus)
    const poolSize = 14;
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xffe5b8, 0, 16, 1.75);
      pl.visible = false;
      this.interiorLightsGroup.add(pl);
      this.lampPool.push(pl);
    }

    // Subtle soft indoor fill that follows player ONLY indoors at night
    this.indoorFillLight = new THREE.PointLight(0xffe9c7, 0, 14, 1.5);
    this.indoorFillLight.visible = false;
    this.interiorLightsGroup.add(this.indoorFillLight);

    scene.add(this.interiorLightsGroup);
  }

  registerCampusLamps(lamps: LampSpotMeta[], campusRoot: THREE.Object3D): void {
    this.lampSpots = lamps;
    this.lampMaterials = [];
    this.reflectiveMaterials = [];
    this.registerReflectiveObject(campusRoot, true);
  }

  /**
   * Registers architectural glass & water materials to receive the live PMREM sky envMap
   * (zero fake yellow glass emissive — pure physical Fresnel sky reflection).
   */
  registerReflectiveObject(root: THREE.Object3D, collectLamps = false): void {
    const seen = new Set<THREE.Material>([...this.lampMaterials, ...this.reflectiveMaterials]);
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mats = Array.isArray((obj as THREE.Mesh).material)
        ? ((obj as THREE.Mesh).material as THREE.Material[])
        : [(obj as THREE.Mesh).material as THREE.Material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        const lower = (m.name || "").toLowerCase();
        if (collectLamps && lower.includes("lamp_milk_glass")) {
          const std = m as THREE.MeshStandardMaterial;
          std.emissive = new THREE.Color(0xffe2a6);
          std.emissiveIntensity = 0;
          this.lampMaterials.push(std);
        } else if (
          !lower.includes("frosted") &&
          (lower.includes("glass_window") ||
            lower.includes("door_glass") ||
            lower.includes("mirror_silver") ||
            lower.includes("ocean")) &&
          (m as THREE.MeshStandardMaterial).isMeshStandardMaterial
        ) {
          const std = m as THREE.MeshStandardMaterial;
          if (this.skyEnvRT) {
            std.envMap = this.skyEnvRT.texture;
            std.needsUpdate = true;
          }
          this.reflectiveMaterials.push(std);
        }
      }
    });
  }

  private refreshSkyEnvMapIfNeeded(
    elapsedSec: number,
    altitudeDeg: number,
    weatherOvercast: number,
  ): void {
    if (!this.pmremGenerator) return;
    const needUpdate =
      !this.skyEnvRT ||
      Math.abs(altitudeDeg - this.lastEnvAltDeg) > 0.6 ||
      Math.abs(weatherOvercast - this.lastEnvOvercast) > 0.08 ||
      elapsedSec - this.lastEnvUpdateSec > 30;
    if (!needUpdate) return;

    this.lastEnvUpdateSec = elapsedSec;
    this.lastEnvAltDeg = altitudeDeg;
    this.lastEnvOvercast = weatherOvercast;

    const prevRT = this.skyEnvRT;
    this.skyEnvRT = this.pmremGenerator.fromScene(this.envScene, 0.02);
    const tex = this.skyEnvRT.texture;
    for (let i = 0; i < this.reflectiveMaterials.length; i++) {
      const mat = this.reflectiveMaterials[i];
      const firstAttach = mat.envMap === null;
      mat.envMap = tex;
      if (firstAttach) mat.needsUpdate = true;
    }
    if (prevRT) prevRT.dispose();
  }

  update(params: {
    elapsedSec: number;
    sunState: TohokuSunState;
    weather: WeatherType;
    cloudCover: number;
    playerPos: THREE.Vector3;
    playerFloor: number;
    isIndoors: boolean;
    cameraPos: THREE.Vector3;
    sunLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    ambientLight: THREE.AmbientLight;
    scene: THREE.Scene;
    lightmapsReady?: boolean;
    shadowsEnabled?: boolean;
    manageSunTransform?: boolean;
  }): number {
    const {
      elapsedSec,
      sunState,
      weather,
      cloudCover,
      playerPos,
      playerFloor,
      isIndoors,
      cameraPos,
      sunLight,
      hemiLight,
      ambientLight,
      scene,
      lightmapsReady = false,
      shadowsEnabled = true,
      manageSunTransform = false,
    } = params;

    // Keep sky dome centered around camera so player never approaches dome wall
    this.skyMesh.position.set(cameraPos.x, 0, cameraPos.z);

    const { dayFactor, sunsetFactor, nightFactor, sunDir, moonDir } = sunState;
    const weatherOvercast =
      weather === "rain" || weather === "snow"
        ? Math.max(0.84, cloudCover)
        : weather === "overcast"
          ? Math.max(0.88, cloudCover)
          : weather === "cloudy"
            ? Math.max(0.52, Math.min(0.74, cloudCover))
            : Math.min(0.28, cloudCover);

    // Blend sky palette: Night -> Day -> Sunset -> Overcast
    this.tmpZen.copy(this.cZenithNight).lerp(this.cZenithDay, dayFactor).lerp(this.cZenithSunset, sunsetFactor * 0.85);
    this.tmpMid.copy(this.cMidNight).lerp(this.cMidDay, dayFactor).lerp(this.cMidSunset, sunsetFactor * 0.9);
    this.tmpHor.copy(this.cHorizNight).lerp(this.cHorizDay, dayFactor).lerp(this.cHorizSunset, sunsetFactor * 0.95);

    const cloudTint =
      weather === "overcast"
        ? dayFactor * 0.78
        : weatherOvercast * dayFactor * 0.65;
    this.tmpZen.lerp(this.cOvercastSky, cloudTint);
    this.tmpMid.lerp(this.cOvercastSky, cloudTint);
    this.tmpHor.lerp(this.cOvercastHoriz, cloudTint);

    this.tmpSun.setHex(0xfff5e4).lerp(this.cSunsetSun, sunsetFactor);

    const u = this.skyMat.uniforms;
    u.uZenithColor.value.copy(this.tmpZen);
    u.uMidColor.value.copy(this.tmpMid);
    u.uHorizonColor.value.copy(this.tmpHor);
    u.uGroundColor.value.copy(this.tmpHor).multiplyScalar(0.32);
    u.uSunDir.value.copy(sunDir);
    u.uMoonDir.value.copy(moonDir);
    u.uSunColor.value.copy(this.tmpSun);
    u.uTime.value = elapsedSec;
    u.uCloudCover.value = weatherOvercast;
    u.uStarAlpha.value = nightFactor;
    u.uSunsetFactor.value = sunsetFactor;

    // Update real J2000 Onagawa (38.5°N, 141.5°E) astronomical starfield aligned to exact current date/time
    const effectiveStarAlpha = nightFactor * (1.0 - 0.82 * weatherOvercast);
    this.realStarfield.update(cameraPos, elapsedSec, effectiveStarAlpha);

    // Update low-frequency PMREM sky cubemap for realistic Fresnel glass & ocean reflections
    this.refreshSkyEnvMapIfNeeded(elapsedSec, sunState.altitudeDeg, weatherOvercast);

    // Matching exponential distance haze (subtle so Tohoku bay & hills stay crisp)
    const fogDensity =
      weather === "rain" || weather === "snow"
        ? 0.0022
        : weather === "overcast"
          ? 0.00175
          : weather === "cloudy"
            ? 0.00135
            : 0.00085 + nightFactor * 0.00055;
    if (!(scene.fog instanceof THREE.FogExp2)) {
      scene.fog = new THREE.FogExp2(this.tmpHor.getHex(), fogDensity);
    } else {
      scene.fog.color.copy(this.tmpHor);
      scene.fog.density = fogDensity;
    }

    // Directional Sun / Moon light with smooth zero-crossing twilight handoff (no abrupt snap at dusk)
    const isMoonPhase = nightFactor > 0.72;
    const rawDir = isMoonPhase ? moonDir : sunDir;
    this.activeLightDir
      .set(rawDir.x, Math.max(0.18, rawDir.y), rawDir.z)
      .normalize();

    if (!manageSunTransform) {
      const campusCenterX = 140;
      const campusCenterZ = -58;
      sunLight.position.set(
        campusCenterX + this.activeLightDir.x * 210,
        this.activeLightDir.y * 210,
        campusCenterZ + this.activeLightDir.z * 210,
      );
      sunLight.target.position.set(campusCenterX, 0, campusCenterZ);
      sunLight.target.updateMatrixWorld();
    }

    const cloudSunDamp = 1 - weatherOvercast * 0.45;
    // When shadow maps are off (Low quality preset), gently attenuate direct sky light indoors
    // so sunlight/moonlight does not glare straight through solid roofs and walls.
    const unshadowedIndoorScale =
      !shadowsEnabled && isIndoors ? (isMoonPhase ? 0.18 : 0.28) : 1.0;

    if (isMoonPhase) {
      const moonFade = smoothstep(0.72, 0.94, nightFactor);
      sunLight.color.setHex(0x88aef0);
      sunLight.intensity =
        0.46 * (1 - weatherOvercast * 0.35) * moonFade * unshadowedIndoorScale;
    } else {
      const sunFade = 1 - smoothstep(0.42, 0.72, nightFactor);
      sunLight.color.copy(this.tmpSun);
      sunLight.intensity =
        (0.30 + 1.65 * dayFactor) * cloudSunDamp * sunFade * unshadowedIndoorScale;
    }

    // Hemisphere & Ambient bounce (slightly deeper night base when baked light volumes illuminate rooms)
    hemiLight.color.copy(this.tmpMid).lerp(this.cWhite, 0.28 * dayFactor);
    hemiLight.groundColor.setHex(0x8e7c6a).lerp(this.cNightGround, nightFactor);
    const nightHemiBase = lightmapsReady ? 0.24 : 0.42;
    const nightAmbBase = lightmapsReady ? 0.13 : 0.24;
    hemiLight.intensity =
      nightHemiBase + (1.02 - nightHemiBase) * dayFactor * (1 - weatherOvercast * 0.18);
    ambientLight.intensity = nightAmbBase + (0.34 - nightAmbBase) * dayFactor;

    // ==================== Interior Lighting (OFF in Daytime; Baked Volume at Night -> 0 PointLights!) ====================
    const lampOn = nightFactor > 0.04;
    const lampGlow = lampOn ? 1.75 * nightFactor : 0;
    for (const mat of this.lampMaterials) {
      mat.emissiveIntensity = lampGlow;
    }

    if (lightmapsReady || !lampOn || this.lampSpots.length === 0) {
      for (const pl of this.lampPool) {
        pl.visible = false;
        pl.intensity = 0;
      }
      this.indoorFillLight.visible = false;
      this.indoorFillLight.intensity = 0;
    } else {
      // Select nearest ceiling lamps to the player, strongly preferring the player's current floor
      const scored: Array<{ lamp: LampSpotMeta; score: number }> = [];
      for (const lamp of this.lampSpots) {
        const dx = lamp.pos[0] - playerPos.x;
        const dy = lamp.pos[1] - (playerPos.y + 2.4);
        const dz = lamp.pos[2] - playerPos.z;
        const maxDist = lamp.kind === "outdoor_flood" ? 64 : lamp.kind === "gym" ? 50 : 42;
        const distSq = dx * dx + dz * dz + dy * dy * (lamp.kind === "room" || lamp.kind === "corridor" ? 1.8 : 0.45);
        if (distSq > maxDist * maxDist) continue;
        const floorPenalty = lamp.floor === playerFloor ? 1.0 : 2.8;
        scored.push({ lamp, score: distSq * floorPenalty });
      }
      scored.sort((a, b) => a.score - b.score);

      const baseLampIntensity = 6.8 * nightFactor;
      for (let i = 0; i < this.lampPool.length; i++) {
        const pl = this.lampPool[i];
        const pick = scored[i];
        if (pick) {
          pl.visible = true;
          pl.position.set(pick.lamp.pos[0], pick.lamp.pos[1], pick.lamp.pos[2]);
          if (pick.lamp.kind === "gym") {
            pl.distance = 28;
            pl.intensity = baseLampIntensity * 2.4;
          } else if (pick.lamp.kind === "outdoor_flood") {
            pl.distance = 48;
            pl.intensity = baseLampIntensity * 3.5;
          } else {
            pl.distance = 16;
            pl.intensity = pick.lamp.kind === "room" ? baseLampIntensity : baseLampIntensity * 0.78;
          }
        } else {
          pl.visible = false;
          pl.intensity = 0;
        }
      }

      // Gentle warm indoor fill right above player when indoors at night
      if (isIndoors) {
        this.indoorFillLight.visible = true;
        this.indoorFillLight.position.set(playerPos.x, playerPos.y + 2.45, playerPos.z);
        this.indoorFillLight.intensity = 1.8 * nightFactor;
      } else {
        this.indoorFillLight.visible = false;
        this.indoorFillLight.intensity = 0;
      }
    }

    return 0.95 + 0.12 * dayFactor;
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.realStarfield.dispose();
    this.envSkyMesh.geometry.dispose();
    this.envSkyMat.dispose();
    if (this.skyEnvRT) {
      this.skyEnvRT.dispose();
      this.skyEnvRT = null;
    }
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }
  }
}
