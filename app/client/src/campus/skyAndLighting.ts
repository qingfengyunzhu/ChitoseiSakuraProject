import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
  Fn,
  abs,
  asin,
  atan2,
  clamp,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  select,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
} from "three/tsl";

import type { LampSpotMeta, RoomMeta, WeatherType } from "../types";

interface FixedSpotAnchor {
  key: string;
  pos: THREE.Vector3;      // 100% FIXED world position (NEVER follows player!)
  target: THREE.Vector3;   // 100% FIXED world aim point (NEVER rotates toward player!)
  probePos: THREE.Vector3; // World point used for smooth distance fade weighting
  distance: number;
  angle: number;
  penumbra: number;
  baseIntensity: number;
  fadeInner: number;
  fadeOuter: number;
  floor: number;
}

interface StationarySpotSlot {
  light: THREE.SpotLight;
  lockedKey: string | null;
  intensity: number;
  shadowBaked: boolean;
}

// Onagawa / Ishinomaki, Miyagi Prefecture (Tohoku, Northeast Japan, UTC+9)
const TOHOKU_LAT_DEG = 38.44;
const TOHOKU_LON_DEG = 141.44;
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

export interface LiveWeatherState {
  weather: WeatherType;
  cloudCover: number; // 0..1
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstepScalar(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes physically-based solar position for Tohoku, Northeast Japan (38.44°N, 141.44°E, JST UTC+9).
 * For example, on Dec 20 at 16:00 JST, altitude is ~+2.3° (authentic golden Tohoku sunset!).
 */
export function computeTohokuSunState(
  now: Date = new Date(),
  overrideJstHour: number | null = null,
): TohokuSunState {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jst = new Date(jstMs);

  const yearStart = Date.UTC(jst.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((jstMs - yearStart) / 86_400_000) + 1;

  const jstHour =
    overrideJstHour !== null
      ? ((overrideJstHour % 24) + 24) % 24
      : jst.getUTCHours() +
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

  const dayFactor = smoothstepScalar(-5, 10, altitudeDeg);
  // Sunset/sunrise warmth peaks right between -2° and +8°
  const sunsetFactor =
    smoothstepScalar(-7, 1.5, altitudeDeg) * (1 - smoothstepScalar(4.5, 16, altitudeDeg));
  // Interior lights strictly OFF in daylight (alt >= 4.5°), smoothly turning ON at dusk and FULL at night (alt <= -2°)
  const nightFactor = 1 - smoothstepScalar(-2.0, 4.5, altitudeDeg);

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
 * Fetches live real-world weather for Tohoku / Miyagi (Onagawa, 38.44°N 141.44°E) via Open-Meteo.
 * Gracefully falls back to clear/partly cloudy seasonal Tohoku weather if offline.
 */
export async function fetchTohokuLiveWeather(): Promise<LiveWeatherState> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const url =
      "https://api.open-meteo.com/v1/forecast?latitude=38.44&longitude=141.44&current=weather_code,cloud_cover,precipitation&timezone=Asia%2FTokyo";
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const cur = data?.current;
    const code = Number(cur?.weather_code ?? 0);
    const cloudCover = clamp01(Number(cur?.cloud_cover ?? 25) / 100);

    let weather: WeatherType = "clear";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
      weather = "snow";
    } else if (
      (code >= 51 && code <= 67) ||
      (code >= 80 && code <= 82) ||
      code >= 95
    ) {
      weather = "rain";
    } else if (code >= 2 || cloudCover >= 0.6) {
      weather = "cloudy";
    }

    return { weather, cloudCover };
  } catch {
    return { weather: "clear", cloudCover: 0.28 };
  }
}

/**
 * Builds the Tohoku Atmospheric Sky Dome color graph in native Three.js TSL
 * so it compiles identically to WGSL on WebGPU and GLSL 300 es on WebGL 2.
 */
function buildTohokuSkyNode(uniforms: {
  uZenithColor: ReturnType<typeof uniform<THREE.Color>>;
  uMidColor: ReturnType<typeof uniform<THREE.Color>>;
  uHorizonColor: ReturnType<typeof uniform<THREE.Color>>;
  uGroundColor: ReturnType<typeof uniform<THREE.Color>>;
  uSunDir: ReturnType<typeof uniform<THREE.Vector3>>;
  uMoonDir: ReturnType<typeof uniform<THREE.Vector3>>;
  uSunColor: ReturnType<typeof uniform<THREE.Color>>;
  uTime: ReturnType<typeof uniform<number>>;
  uCloudCover: ReturnType<typeof uniform<number>>;
  uStarAlpha: ReturnType<typeof uniform<number>>;
  uSunsetFactor: ReturnType<typeof uniform<number>>;
}) {
  const hash21 = (p: ReturnType<typeof vec2>) => {
    const q = fract(p.mul(vec2(123.34, 456.21)));
    const d = dot(q, q.add(45.32));
    const r = q.add(d);
    return fract(r.x.mul(r.y));
  };

  const noise2 = (p: ReturnType<typeof vec2>) => {
    const i = floor(p);
    const f = fract(p);
    const u = f.mul(f).mul(vec2(3.0, 3.0).sub(f.mul(2.0)));
    const a = hash21(i);
    const b = hash21(i.add(vec2(1.0, 0.0)));
    const c = hash21(i.add(vec2(0.0, 1.0)));
    const d = hash21(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  };

  // Unrolled 4-octave FBM (uniform WGSL & GLSL)
  const fbm4 = (p: ReturnType<typeof vec2>) => {
    const n0 = noise2(p).mul(0.5);
    const p1 = p.mul(2.03).add(vec2(17.1, 31.7));
    const n1 = noise2(p1).mul(0.25);
    const p2 = p1.mul(2.03).add(vec2(17.1, 31.7));
    const n2 = noise2(p2).mul(0.125);
    const p3 = p2.mul(2.03).add(vec2(17.1, 31.7));
    const n3 = noise2(p3).mul(0.0625);
    return n0.add(n1).add(n2).add(n3);
  };

  const skyFn = Fn(() => {
    const dir = normalize(positionLocal);
    const h = dir.y;
    const hClamped = max(h, float(0.0));

    // Smooth vertical Rayleigh/horizon gradient
    const tMid = smoothstep(float(0.0), float(0.24), hClamped);
    const tZen = smoothstep(float(0.18), float(0.82), hClamped);
    const upperSky = mix(
      mix(uniforms.uHorizonColor, uniforms.uMidColor, tMid),
      uniforms.uZenithColor,
      tZen,
    );
    const lowerSky = mix(
      uniforms.uHorizonColor,
      uniforms.uGroundColor,
      smoothstep(float(0.0), float(-0.25), h),
    );
    const baseSky = select(h.greaterThanEqual(0.0), upperSky, lowerSky);

    // Sun glow & crisp solar disc (pow base clamped >= 0.0001 for WGSL safety)
    const sunCos = max(float(0.0001), dot(dir, normalize(uniforms.uSunDir)));
    const sunHorizonBand = exp(abs(h).mul(-6.5))
      .mul(pow(sunCos, float(3.0)))
      .mul(float(0.32).add(uniforms.uSunsetFactor.mul(0.65)));
    const withBand = baseSky.add(
      uniforms.uSunColor.mul(sunHorizonBand).mul(float(1.0).sub(uniforms.uCloudCover.mul(0.55))),
    );

    const sunVisibility = smoothstep(float(-0.08), float(0.04), uniforms.uSunDir.y).mul(
      float(1.0).sub(uniforms.uCloudCover.mul(0.72)),
    );
    const halo = pow(sunCos, float(42.0))
      .mul(0.55)
      .add(pow(sunCos, float(6.0)).mul(0.14));
    const disc = smoothstep(float(0.99935), float(0.99982), sunCos).mul(2.2);
    const withSun = withBand.add(
      uniforms.uSunColor
        .mul(halo.add(disc))
        .mul(sunVisibility)
        .mul(smoothstep(float(-0.02), float(0.02), h)),
    );

    // Moon & crisp Tohoku starry sky at night
    const moonCos = max(float(0.0001), dot(dir, normalize(uniforms.uMoonDir)));
    const moonHalo = pow(moonCos, float(36.0)).mul(0.22);
    const moonDisc = smoothstep(float(0.99955), float(0.99986), moonCos).mul(1.15);
    const nightUpper = uniforms.uStarAlpha.mul(smoothstep(float(0.0), float(0.02), h));
    const withMoon = withSun.add(
      vec3(0.82, 0.89, 1.0)
        .mul(moonHalo.add(moonDisc))
        .mul(nightUpper)
        .mul(float(1.0).sub(uniforms.uCloudCover.mul(0.75))),
    );

    const starUv = vec2(
      atan2(dir.z, dir.x),
      asin(clamp(dir.y, float(-1.0), float(1.0))),
    ).mul(78.0);
    const cell = floor(starUv);
    const frac = fract(starUv).sub(0.5);
    const rnd = hash21(cell);
    const dStar = length(frac);
    const twinkle = float(0.72).add(
      sin(uniforms.uTime.mul(1.8).add(rnd.mul(90.0))).mul(0.28),
    );
    const starSpark = select(
      rnd.greaterThan(0.968),
      smoothstep(float(0.22), float(0.02), dStar).mul(twinkle),
      float(0.0),
    );
    const starMask = uniforms.uStarAlpha
      .mul(smoothstep(float(0.05), float(0.28), h))
      .mul(float(1.0).sub(uniforms.uCloudCover.mul(0.85)));
    const withStars = withMoon.add(vec3(0.9, 0.94, 1.0).mul(starSpark).mul(starMask));

    // Soft layered Tohoku coastal clouds
    const cloudUv = dir.xz
      .div(hClamped.add(0.16))
      .mul(0.95)
      .add(vec2(uniforms.uTime.mul(0.0045), uniforms.uTime.mul(0.002)));
    const nCloud = fbm4(cloudUv);
    const thresh = mix(float(0.68), float(0.34), uniforms.uCloudCover);
    const cloudMask = smoothstep(thresh, thresh.add(0.28), nCloud)
      .mul(smoothstep(float(0.02), float(0.18), h))
      .mul(smoothstep(float(0.04), float(0.08), uniforms.uCloudCover));
    const cloudDay = mix(
      vec3(0.95, 0.96, 0.98),
      vec3(0.66, 0.7, 0.76),
      uniforms.uCloudCover.mul(0.7),
    );
    const cloudSunset = mix(vec3(1.0, 0.62, 0.42), vec3(0.75, 0.42, 0.46), nCloud);
    const cloudNight = vec3(0.11, 0.14, 0.2);
    const cloudBase = mix(cloudNight, cloudDay, float(1.0).sub(uniforms.uStarAlpha));
    const cloudCol = mix(
      cloudBase,
      cloudSunset,
      uniforms.uSunsetFactor.mul(float(0.55).add(pow(sunCos, float(2.0)).mul(0.45))),
    );

    return mix(
      withStars,
      cloudCol,
      cloudMask.mul(float(0.35).add(uniforms.uCloudCover.mul(0.52))),
    );
  });

  return skyFn();
}

/**
 * Physically-inspired Tohoku Atmospheric Sky Dome + Dynamic Real-Time Lighting & Interior Lamp Pool.
 * Native WebGPU / WebGL2 TSL Sky + Texel-Snapped Local Sun Shadow Frustum with Smart Dirty Updates.
 */
export class TohokuAtmosphereController {
  readonly skyMesh: THREE.Mesh;
  readonly interiorLightsGroup = new THREE.Group();

  private readonly skyMat: MeshBasicNodeMaterial;
  private readonly skyUniforms = {
    uZenithColor: uniform(new THREE.Color(0x3a76b8)),
    uMidColor: uniform(new THREE.Color(0x7fb4e2)),
    uHorizonColor: uniform(new THREE.Color(0xd2e6f5)),
    uGroundColor: uniform(new THREE.Color(0x283340)),
    uSunDir: uniform(new THREE.Vector3(0.4, 0.5, 0.6).normalize()),
    uMoonDir: uniform(new THREE.Vector3(-0.4, 0.6, -0.5).normalize()),
    uSunColor: uniform(new THREE.Color(0xfff1d6)),
    uTime: uniform(0),
    uCloudCover: uniform(0.25),
    uStarAlpha: uniform(0),
    uSunsetFactor: uniform(0),
  };
  // 2 always-on smooth close-range specular accent lights (NEVER toggle .visible -> zero shader recompile!)
  private readonly accentLights: THREE.PointLight[] = [];
  private readonly accentTargets: THREE.Vector3[] = [];
  private readonly accentTargetIntensity: number[] = [];
  private lampSpots: LampSpotMeta[] = [];
  private lampMaterials: THREE.MeshStandardMaterial[] = [];
  private windowMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseOpacity: number }> = [];
  private lastShadowHalfSize = -1;
  private lastShadowCenter = new THREE.Vector3(1e9, 1e9, 1e9);
  private lastShadowDir = new THREE.Vector3(0, 1, 0);
  private shadowPassActive = true;
  private shadowInvalidated = true;

  invalidateShadows(): void {
    this.shadowInvalidated = true;
  }

  // World-anchored stationary shadow spotlight pools (NEVER move or rotate with playerPos!).
  // Inactive slots set shadow.autoUpdate = false (0ms GPU shadow cost, 0 shader recompiles).
  private readonly indoorSlots: StationarySpotSlot[] = [];
  private readonly windowSlots: StationarySpotSlot[] = [];
  private indoorAnchors: FixedSpotAnchor[] = [];
  private windowAnchors: FixedSpotAnchor[] = [];
  private readonly lastSpotShadowPos = new THREE.Vector3(NaN, NaN, NaN);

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

  private readonly cSunsetTint = new THREE.Color(0xff8e47);
  private readonly cWhite = new THREE.Color(0xffffff);
  private readonly cNightGround = new THREE.Color(0x232533);
  private readonly tmpZen = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHor = new THREE.Color();
  private readonly tmpSun = new THREE.Color();
  private readonly tmpSunDirNorm = new THREE.Vector3();
  private readonly tmpSunRight = new THREE.Vector3();
  private readonly tmpSunUp = new THREE.Vector3();
  private readonly tmpWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpSnapCenter = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.skyMat = new MeshBasicNodeMaterial();
    this.skyMat.colorNode = buildTohokuSkyNode(this.skyUniforms);
    this.skyMat.side = THREE.BackSide;
    this.skyMat.depthWrite = false;
    this.skyMat.fog = false;
    this.skyMat.toneMapped = false;

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(860, 32, 20), this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    // 2 always-on gentle close-range specular accent lights (kept visible=true permanently
    // so Three.js NEVER recompiles shaders on dusk/night/room transitions; all 600 campus
    // lamps are illuminated campus-wide via Cycles-baked lightmaps + 3-floor probe grid).
    for (let i = 0; i < 2; i++) {
      const pl = new THREE.PointLight(0xffe6bc, 0, 14, 2.0);
      pl.visible = true;
      this.interiorLightsGroup.add(pl);
      this.accentLights.push(pl);
      this.accentTargets.push(new THREE.Vector3(96, 2.8, -50));
      this.accentTargetIntensity.push(0);
    }

    const createStationarySlot = (
      colorHex: number,
      distance: number,
      angle: number,
      penumbra: number,
      decay: number,
    ): StationarySpotSlot => {
      const sp = new THREE.SpotLight(colorHex, 0, distance, angle, penumbra, decay);
      sp.visible = true;
      sp.castShadow = true;
      sp.shadow.mapSize.set(1024, 1024);
      sp.shadow.camera.near = 0.45;
      sp.shadow.camera.far = distance + 2;
      sp.shadow.camera.layers.enable(2); // Include local first-person avatar shadow!
      sp.shadow.bias = -0.00055;
      sp.shadow.normalBias = 0.025;
      sp.shadow.autoUpdate = false; // Zero GPU cost while intensity === 0
      sp.position.set(114, 3.0, -50);
      sp.target.position.set(114, 0.0, -50);
      this.interiorLightsGroup.add(sp);
      this.interiorLightsGroup.add(sp.target);
      return { light: sp, lockedKey: null, intensity: 0, shadowBaked: false };
    };

    // 2 fixed indoor room/corridor ceiling shadow slots
    for (let i = 0; i < 2; i++) {
      this.indoorSlots.push(createStationarySlot(0xffe7c2, 13.5, Math.PI * 0.44, 0.88, 1.55));
    }
    // 2 fixed exterior classroom window-spill shadow slots
    for (let i = 0; i < 2; i++) {
      this.windowSlots.push(createStationarySlot(0xffdba0, 19.0, Math.PI * 0.42, 0.80, 1.50));
    }

    scene.add(this.interiorLightsGroup);
  }

  registerCampusLamps(
    lamps: LampSpotMeta[],
    campusRoot: THREE.Object3D,
    rooms: RoomMeta[] = [],
    isIndoorsAt?: (x: number, z: number) => boolean,
  ): void {
    this.lampSpots = lamps;
    this.lampMaterials = [];
    this.windowMaterials = [];
    this.indoorAnchors = [];
    this.windowAnchors = [];

    const seen = new Set<THREE.Material>();
    campusRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mats = Array.isArray((obj as THREE.Mesh).material)
        ? ((obj as THREE.Mesh).material as THREE.Material[])
        : [(obj as THREE.Mesh).material as THREE.Material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        const lower = (m.name || "").toLowerCase();
        if (lower.includes("lamp_milk_glass")) {
          const std = m as THREE.MeshStandardMaterial;
          std.emissive = new THREE.Color(0xffe2a6);
          std.emissiveIntensity = 0;
          this.lampMaterials.push(std);
        } else if (lower.includes("glass_window")) {
          const std = m as THREE.MeshStandardMaterial;
          std.emissive = new THREE.Color(0xffc97d);
          std.emissiveIntensity = 0;
          this.windowMaterials.push({ mat: std, baseOpacity: std.opacity });
        }
      }
    });

    // ---- Precompute 100% FIXED Indoor Room & Corridor Ceiling Shadow Anchors ----
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      if (!rm.open) continue;
      const floorBaseY = Math.max(0.05, (rm.floor - 1) * 3.6 + 0.05);
      const cx = rm.center[0];
      const cz = rm.center[2];
      this.indoorAnchors.push({
        key: `room:${rm.id}`,
        pos: new THREE.Vector3(cx, floorBaseY + 3.05, cz),
        target: new THREE.Vector3(cx, floorBaseY, cz),
        probePos: new THREE.Vector3(cx, floorBaseY + 0.5, cz),
        distance: 14.0,
        angle: Math.PI * 0.44,
        penumbra: 0.88,
        baseIntensity: 6.2,
        fadeInner: 11.5,
        fadeOuter: 19.5,
        floor: rm.floor,
      });
    }

    // Add well-spaced fixed corridor & gym ceiling anchors (>= 10.5m apart on same floor)
    for (let i = 0; i < lamps.length; i++) {
      const lp = lamps[i];
      if (lp.kind !== "corridor" && lp.kind !== "gym") continue;
      const floorBaseY = Math.max(0.05, (lp.floor - 1) * 3.6 + 0.05);
      const minSpacingSq = lp.kind === "gym" ? 13.0 * 13.0 : 10.5 * 10.5;
      let tooClose = false;
      for (let j = 0; j < this.indoorAnchors.length; j++) {
        const a = this.indoorAnchors[j];
        if (a.floor !== lp.floor) continue;
        const dx = a.pos.x - lp.pos[0];
        const dz = a.pos.z - lp.pos[2];
        const threshold = a.key.startsWith("room:") ? 6.5 * 6.5 : minSpacingSq;
        if (dx * dx + dz * dz < threshold) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const isGym = lp.kind === "gym";
      this.indoorAnchors.push({
        key: `hall:${i}`,
        pos: new THREE.Vector3(lp.pos[0], isGym ? lp.pos[1] : floorBaseY + 3.0, lp.pos[2]),
        target: new THREE.Vector3(lp.pos[0], floorBaseY, lp.pos[2]),
        probePos: new THREE.Vector3(lp.pos[0], floorBaseY + 0.5, lp.pos[2]),
        distance: isGym ? 19.0 : 13.5,
        angle: Math.PI * 0.44,
        penumbra: 0.88,
        baseIntensity: isGym ? 11.0 : 5.8,
        fadeInner: isGym ? 14.0 : 10.5,
        fadeOuter: isGym ? 24.0 : 18.5,
        floor: lp.floor,
      });
    }

    // ---- Precompute 100% FIXED Exterior Building Window-Spill Anchors ----
    if (isIndoorsAt) {
      const cardinals: Array<[number, number]> = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];
      const windowDirs: Array<[number, number]> = [];
      for (let i = 0; i < lamps.length; i++) {
        const lp = lamps[i];
        if (lp.floor !== 1 || lp.kind !== "room") continue;
        for (let c = 0; c < cardinals.length; c++) {
          const [nx, nz] = cardinals[c];
          // Window-row lamps sit ~2.8m behind exterior glass: 3.6m crosses ONLY an immediate
          // exterior window wall (never jumps across an interior corridor), and 6.6m verifies open ground.
          const outNear = !isIndoorsAt(lp.pos[0] + nx * 3.6, lp.pos[2] + nz * 3.6);
          const outFar = !isIndoorsAt(lp.pos[0] + nx * 6.6, lp.pos[2] + nz * 6.6);
          if (!outNear || !outFar) continue;

          // Keep exterior window bays neatly spaced (>= 9.5m apart along the same facade normal)
          let duplicate = false;
          for (let j = 0; j < this.windowAnchors.length; j++) {
            const w = this.windowAnchors[j];
            const wd = windowDirs[j];
            if (wd[0] !== nx || wd[1] !== nz) continue;
            const dx = w.pos.x - lp.pos[0];
            const dz = w.pos.z - lp.pos[2];
            if (dx * dx + dz * dz < 9.5 * 9.5) {
              duplicate = true;
              break;
            }
          }
          if (duplicate) continue;

          windowDirs.push([nx, nz]);
          this.windowAnchors.push({
            key: `win:${i}:${nx},${nz}`,
            pos: new THREE.Vector3(lp.pos[0], lp.pos[1] - 0.15, lp.pos[2]),
            target: new THREE.Vector3(lp.pos[0] + nx * 6.8, 0.0, lp.pos[2] + nz * 6.8),
            probePos: new THREE.Vector3(lp.pos[0] + nx * 4.6, 0.5, lp.pos[2] + nz * 4.6),
            distance: 19.0,
            angle: Math.PI * 0.42,
            penumbra: 0.80,
            baseIntensity: 17.5,
            fadeInner: 11.5,
            fadeOuter: 21.0,
            floor: 1,
          });
        }
      }
    }
  }

  isShadowPassActive(): boolean {
    return this.shadowPassActive;
  }

  getShadowHalfSize(): number {
    return this.lastShadowHalfSize > 0 ? this.lastShadowHalfSize : 58;
  }

  update(params: {
    dt: number;
    elapsedSec: number;
    sunState: TohokuSunState;
    weather: WeatherType;
    cloudCover: number;
    playerPos: THREE.Vector3;
    playerFloor: number;
    isIndoors: boolean;
    map3DMode: boolean;
    lightmapsReady: boolean;
    forceShadowRefresh?: boolean;
    cameraPos: THREE.Vector3;
    sunLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    ambientLight: THREE.AmbientLight;
    scene: THREE.Scene;
  }): number {
    const {
      dt,
      elapsedSec,
      sunState,
      weather,
      cloudCover,
      playerPos,
      playerFloor,
      isIndoors,
      map3DMode,
      lightmapsReady,
      forceShadowRefresh,
      cameraPos,
      sunLight,
      hemiLight,
      ambientLight,
      scene,
    } = params;

    // Keep sky dome centered around camera so player never approaches dome wall
    this.skyMesh.position.set(cameraPos.x, 0, cameraPos.z);

    const { dayFactor, sunsetFactor, nightFactor, sunDir, moonDir } = sunState;
    const weatherOvercast =
      weather === "rain" || weather === "snow"
        ? Math.max(0.75, cloudCover)
        : weather === "cloudy"
          ? Math.max(0.55, cloudCover)
          : cloudCover;

    // Blend sky palette: Night -> Day -> Sunset -> Overcast
    this.tmpZen.copy(this.cZenithNight).lerp(this.cZenithDay, dayFactor).lerp(this.cZenithSunset, sunsetFactor * 0.85);
    this.tmpMid.copy(this.cMidNight).lerp(this.cMidDay, dayFactor).lerp(this.cMidSunset, sunsetFactor * 0.9);
    this.tmpHor.copy(this.cHorizNight).lerp(this.cHorizDay, dayFactor).lerp(this.cHorizSunset, sunsetFactor * 0.95);

    const cloudTint = weatherOvercast * dayFactor * 0.62;
    this.tmpZen.lerp(this.cOvercastSky, cloudTint);
    this.tmpMid.lerp(this.cOvercastSky, cloudTint);
    this.tmpHor.lerp(this.cOvercastHoriz, cloudTint);

    this.tmpSun.setHex(0xfff5e4).lerp(this.cSunsetTint, sunsetFactor);

    const u = this.skyUniforms;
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

    // Matching exponential distance haze (subtle so Tohoku bay & hills stay crisp)
    const fogDensity =
      weather === "rain" || weather === "snow"
        ? 0.0022
        : weather === "cloudy"
          ? 0.0014
          : 0.00085 + nightFactor * 0.00055;
    if (!(scene.fog instanceof THREE.FogExp2)) {
      scene.fog = new THREE.FogExp2(this.tmpHor.getHex(), fogDensity);
    } else {
      scene.fog.color.copy(this.tmpHor);
      scene.fog.density = fogDensity;
    }

    // Texel-Snapped Local Directional Sun/Moon Shadow Frustum + Smart Dirty Updates:
    // - Indoors: d=34m -> ~3.3cm/texel crisp window/desk/door/character shadows (~85% fewer shadow tris!)
    // - Outdoors: d=58m -> ~5.6cm/texel crisp courtyard/wing/tree shadows
    // - 3D Map: d=155m -> whole-campus bird's-eye coverage
    // Light-space texel snapping guarantees ZERO shadow edge crawling while walking,
    // and autoUpdate=false avoids re-rendering shadows on frames where nothing moved!
    const activeDir = nightFactor > 0.72 ? moonDir : sunDir;
    const lightElevY = Math.max(0.24, activeDir.y);
    this.tmpSunDirNorm.set(activeDir.x, lightElevY, activeDir.z).normalize();

    const desiredHalfSize = map3DMode ? 155 : isIndoors ? 34 : 58;
    const wasInvalidated = Boolean(forceShadowRefresh) || this.shadowInvalidated;
    let shadowDirty = wasInvalidated;
    this.shadowInvalidated = false;

    if (desiredHalfSize !== this.lastShadowHalfSize) {
      this.lastShadowHalfSize = desiredHalfSize;
      sunLight.shadow.camera.left = -desiredHalfSize;
      sunLight.shadow.camera.right = desiredHalfSize;
      sunLight.shadow.camera.top = desiredHalfSize;
      sunLight.shadow.camera.bottom = -desiredHalfSize;
      sunLight.shadow.camera.updateProjectionMatrix();
      shadowDirty = true;
    }

    if (map3DMode) {
      this.tmpSnapCenter.set(140, 0, -58);
    } else {
      // Snap focus center in light-space (right, up) to exact shadow-texel increments
      this.tmpSunRight.crossVectors(this.tmpWorldUp, this.tmpSunDirNorm);
      if (this.tmpSunRight.lengthSq() < 1e-4) {
        this.tmpSunRight.set(1, 0, 0);
      } else {
        this.tmpSunRight.normalize();
      }
      this.tmpSunUp.crossVectors(this.tmpSunDirNorm, this.tmpSunRight).normalize();

      const shadowRes = Math.max(512, sunLight.shadow.mapSize.x || 2048);
      const texelWorld = (desiredHalfSize * 2) / shadowRes;
      const uProj = playerPos.dot(this.tmpSunRight);
      const vProj = playerPos.dot(this.tmpSunUp);
      const dProj = playerPos.dot(this.tmpSunDirNorm);
      const uSnap = Math.round(uProj / texelWorld) * texelWorld;
      const vSnap = Math.round(vProj / texelWorld) * texelWorld;

      this.tmpSnapCenter
        .set(0, 0, 0)
        .addScaledVector(this.tmpSunRight, uSnap)
        .addScaledVector(this.tmpSunUp, vSnap)
        .addScaledVector(this.tmpSunDirNorm, dProj);
    }

    if (
      this.tmpSnapCenter.distanceToSquared(this.lastShadowCenter) > 1e-4 ||
      this.tmpSunDirNorm.distanceToSquared(this.lastShadowDir) > 1e-6
    ) {
      this.lastShadowCenter.copy(this.tmpSnapCenter);
      this.lastShadowDir.copy(this.tmpSunDirNorm);
      shadowDirty = true;
    }

    sunLight.position.set(
      this.tmpSnapCenter.x + this.tmpSunDirNorm.x * 190,
      this.tmpSnapCenter.y + this.tmpSunDirNorm.y * 190,
      this.tmpSnapCenter.z + this.tmpSunDirNorm.z * 190,
    );
    sunLight.target.position.copy(this.tmpSnapCenter);
    sunLight.target.updateMatrixWorld();

    sunLight.shadow.autoUpdate = false;
    if (shadowDirty && sunLight.castShadow) {
      sunLight.shadow.needsUpdate = true;
    }
    this.shadowPassActive = shadowDirty && sunLight.castShadow;

    const cloudSunDamp = 1 - weatherOvercast * 0.45;
    if (nightFactor > 0.72) {
      sunLight.color.setHex(0x8bb2f2);
      sunLight.intensity = 0.46 * (1 - weatherOvercast * 0.35);
    } else {
      sunLight.color.copy(this.tmpSun);
      // Crisp sunlit contrast so window mullions, classroom desks, open doors & characters cast rich shadows
      sunLight.intensity = (0.38 + 2.15 * dayFactor) * cloudSunDamp;
    }

    // Hemisphere & Ambient bounce (balanced sky/shadow contrast in daytime; calm cool-night base for warm lamps)
    hemiLight.color.copy(this.tmpMid).lerp(this.cWhite, 0.3 * dayFactor);
    hemiLight.groundColor.setHex(0x8e7c6a).lerp(this.cNightGround, nightFactor);
    const nightHemiBase = lightmapsReady ? 0.25 : 0.42;
    const nightAmbientBase = lightmapsReady ? 0.12 : 0.24;
    hemiLight.intensity = nightHemiBase + (0.98 - nightHemiBase) * dayFactor * (1 - weatherOvercast * 0.18);
    ambientLight.intensity = nightAmbientBase + (0.35 - nightAmbientBase) * dayFactor;

    // ==================== Interior Lamp & Glowing Window Panes ====================
    const lampOn = nightFactor > 0.02;
    const lampGlow = lampOn ? 1.95 * nightFactor : 0;
    for (let i = 0; i < this.lampMaterials.length; i++) {
      this.lampMaterials[i].emissiveIntensity = lampGlow;
    }
    const winGlow = lampOn ? 0.54 * nightFactor : 0;
    for (let i = 0; i < this.windowMaterials.length; i++) {
      const entry = this.windowMaterials[i];
      entry.mat.emissiveIntensity = winGlow;
      entry.mat.opacity = Math.min(0.62, entry.baseOpacity + 0.14 * nightFactor);
    }

    // When whole-map baked light volumes are active, keep dynamic PointLights strictly at 0
    // so walking anywhere across the campus NEVER triggers light-source jumps or wall bleed!
    if (lightmapsReady || !lampOn || this.lampSpots.length === 0) {
      for (let i = 0; i < this.accentLights.length; i++) {
        this.accentLights[i].intensity = 0;
        this.accentTargetIntensity[i] = 0;
      }
    } else {
      // Graceful fallback ONLY if baked volume textures failed to load
      let best1: LampSpotMeta | null = null;
      let best2: LampSpotMeta | null = null;
      let score1 = Infinity;
      let score2 = Infinity;
      for (let i = 0; i < this.lampSpots.length; i++) {
        const lamp = this.lampSpots[i];
        const dx = lamp.pos[0] - playerPos.x;
        const dz = lamp.pos[2] - playerPos.z;
        const maxR = lamp.kind === "outdoor_flood" ? 42 : lamp.kind === "gym" ? 28 : 18;
        const horizSq = dx * dx + dz * dz;
        if (horizSq > maxR * maxR) continue;
        const dy = lamp.pos[1] - (playerPos.y + 2.4);
        const floorMult = lamp.floor === playerFloor ? 1.0 : 4.5;
        const score = (horizSq + dy * dy * 2.0) * floorMult;
        if (score < score1) {
          score2 = score1;
          best2 = best1;
          score1 = score;
          best1 = lamp;
        } else if (score < score2) {
          score2 = score;
          best2 = lamp;
        }
      }
      const picks = [best1, best2];
      const smoothK = 1 - Math.exp(-6 * Math.max(0.001, dt));
      for (let i = 0; i < this.accentLights.length; i++) {
        const pl = this.accentLights[i];
        const pick = picks[i];
        if (pick) {
          this.accentTargets[i].set(pick.pos[0], pick.pos[1], pick.pos[2]);
          pl.position.lerp(this.accentTargets[i], smoothK);
          pl.distance = pick.kind === "outdoor_flood" ? 36 : pick.kind === "gym" ? 22 : 14;
          this.accentTargetIntensity[i] = 6.0 * nightFactor;
        } else {
          this.accentTargetIntensity[i] = 0;
        }
        pl.intensity += (this.accentTargetIntensity[i] - pl.intensity) * smoothK;
      }
    }

    // ==================== Additive Dynamic Shadows on Top of Baked Whole-Map Volume ====================
    const spotShadowDirty =
      wasInvalidated ||
      !Number.isFinite(this.lastSpotShadowPos.x) ||
      playerPos.distanceToSquared(this.lastSpotShadowPos) > 0.0012;
    if (spotShadowDirty) {
      this.lastSpotShadowPos.copy(playerPos);
    }

    this.updateDynamicShadowSpotlights({
      dt,
      nightFactor,
      playerPos,
      playerFloor,
      isIndoors,
      map3DMode,
      spotShadowDirty,
    });

    return 0.98 + 0.14 * dayFactor;
  }

  /**
   * Updates a pool of stationary shadow spotlights under the ZERO-DRIFT invariant:
   * - A slot NEVER moves or rotates while its intensity > 0.04.
   * - If an anchor remains in the active set, it stays locked to the exact same slot.
   * - A slot only snaps to a new world anchor AFTER smoothly fading down to ~0.
   * - All stationary slots keep shadow.autoUpdate = false and ONLY refresh on anchor change,
   *   player movement, or door/scene invalidation (0 extra shadow passes while idle at night).
   */
  private updateStationaryPool(
    slots: StationarySpotSlot[],
    desired: Array<{ anchor: FixedSpotAnchor; targetIntensity: number }>,
    dt: number,
    spotShadowDirty: boolean,
  ): boolean {
    const smoothK = 1 - Math.exp(-6.5 * Math.max(0.001, dt));
    const matchedSlot = new Array<boolean>(slots.length).fill(false);
    const matchedDesired = new Array<boolean>(desired.length).fill(false);
    const reassigned = new Array<boolean>(slots.length).fill(false);

    // Pass 1: Keep already-locked anchors pinned to their exact slots (ZERO position/target drift!)
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      if (!slot.lockedKey) continue;
      for (let d = 0; d < desired.length; d++) {
        if (matchedDesired[d]) continue;
        if (desired[d].anchor.key === slot.lockedKey) {
          matchedSlot[s] = true;
          matchedDesired[d] = true;
          slot.intensity += (desired[d].targetIntensity - slot.intensity) * smoothK;
          break;
        }
      }
    }

    // Pass 2: Fade out released slots; ONLY reassign to a waiting anchor once dark (< 0.04)
    for (let s = 0; s < slots.length; s++) {
      if (matchedSlot[s]) continue;
      const slot = slots[s];
      slot.intensity += (0 - slot.intensity) * smoothK;

      if (slot.intensity < 0.04) {
        slot.intensity = 0;
        slot.lockedKey = null;
        slot.shadowBaked = false;
        // Pick first waiting desired anchor
        for (let d = 0; d < desired.length; d++) {
          if (matchedDesired[d]) continue;
          const next = desired[d];
          if (next.targetIntensity <= 0.04) continue;
          matchedDesired[d] = true;
          slot.lockedKey = next.anchor.key;
          const sp = slot.light;
          sp.position.copy(next.anchor.pos);
          sp.target.position.copy(next.anchor.target);
          sp.target.updateMatrixWorld();
          sp.distance = next.anchor.distance;
          sp.angle = next.anchor.angle;
          sp.penumbra = next.anchor.penumbra;
          sp.shadow.camera.far = next.anchor.distance + 2;
          sp.shadow.camera.updateProjectionMatrix();
          reassigned[s] = true;
          break;
        }
      }
    }

    // Apply intensity & dirty-driven shadow gating (autoUpdate ALWAYS false)
    let anyShadowUpdated = false;
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      const sp = slot.light;
      const active = slot.intensity > 0.02;
      sp.intensity = active ? slot.intensity : 0;
      sp.shadow.autoUpdate = false;
      if (active) {
        if (reassigned[s] || spotShadowDirty || !slot.shadowBaked) {
          sp.shadow.needsUpdate = true;
          slot.shadowBaked = true;
          anyShadowUpdated = true;
        }
      } else {
        slot.shadowBaked = false;
      }
    }
    return anyShadowUpdated;
  }

  /**
   * Drives 2 strictly world-anchored stationary shadow spotlight pools on top of the seamless baked volume:
   *  1. indoorSlots (1 active + 1 cross-fade spare): fixed room-center & corridor ceiling anchors.
   *  2. windowSlots (1 active + 1 cross-fade spare): fixed outward-facing 1F classroom windows.
   * Steady state activates at most 1 spotlight with dirty-only shadow updates.
   */
  private updateDynamicShadowSpotlights(opts: {
    dt: number;
    nightFactor: number;
    playerPos: THREE.Vector3;
    playerFloor: number;
    isIndoors: boolean;
    map3DMode: boolean;
    spotShadowDirty: boolean;
  }): void {
    const { dt, nightFactor, playerPos, playerFloor, isIndoors, map3DMode, spotShadowDirty } = opts;
    const nightActive = nightFactor > 0.03 && !map3DMode;

    // ---- 1. Stationary Indoor Ceiling Anchors (1 nearest active; 2nd slot reserved for fade-out) ----
    const desiredIndoor: Array<{ anchor: FixedSpotAnchor; targetIntensity: number; distSq: number }> = [];
    if (nightActive && isIndoors && this.indoorAnchors.length > 0) {
      for (let i = 0; i < this.indoorAnchors.length; i++) {
        const a = this.indoorAnchors[i];
        if (a.floor !== playerFloor) continue;
        const dx = a.probePos.x - playerPos.x;
        const dz = a.probePos.z - playerPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq >= a.fadeOuter * a.fadeOuter) continue;
        const dist = Math.sqrt(distSq);
        const fade = 1 - smoothstepScalar(a.fadeInner, a.fadeOuter, dist);
        const inten = a.baseIntensity * nightFactor * fade;
        if (inten > 0.05) {
          desiredIndoor.push({ anchor: a, targetIntensity: inten, distSq });
        }
      }
      desiredIndoor.sort((a, b) => a.distSq - b.distSq);
      if (desiredIndoor.length > 1) {
        desiredIndoor.length = 1;
      }
    }
    const indoorUpdated = this.updateStationaryPool(this.indoorSlots, desiredIndoor, dt, spotShadowDirty);

    // ---- 2. Stationary Exterior Window-Spill Anchors (1 nearest active; 2nd slot reserved for fade-out) ----
    const desiredWindows: Array<{ anchor: FixedSpotAnchor; targetIntensity: number; distSq: number }> = [];
    if (nightActive && !isIndoors && this.windowAnchors.length > 0) {
      for (let i = 0; i < this.windowAnchors.length; i++) {
        const a = this.windowAnchors[i];
        const dx = a.probePos.x - playerPos.x;
        const dz = a.probePos.z - playerPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq >= a.fadeOuter * a.fadeOuter) continue;
        const dist = Math.sqrt(distSq);
        const fade = 1 - smoothstepScalar(a.fadeInner, a.fadeOuter, dist);
        const inten = a.baseIntensity * nightFactor * fade;
        if (inten > 0.05) {
          desiredWindows.push({ anchor: a, targetIntensity: inten, distSq });
        }
      }
      desiredWindows.sort((a, b) => a.distSq - b.distSq);
      if (desiredWindows.length > 1) {
        desiredWindows.length = 1;
      }
    }
    const windowUpdated = this.updateStationaryPool(this.windowSlots, desiredWindows, dt, spotShadowDirty);

    if (indoorUpdated || windowUpdated) {
      this.shadowPassActive = true;
    }
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
  }
}
