import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { Node, UniformNode } from "three/webgpu";
import {
  Fn,
  If,
  abs,
  clamp,
  dot,
  exp,
  float,
  floor,
  int,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  select,
  sin,
  smoothstep,
  uint,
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
  colorHex: number;
  decay: number;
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

interface SkyUniforms {
  uZenithColor: UniformNode<"color">;
  uMidColor: UniformNode<"color">;
  uHorizonColor: UniformNode<"color">;
  uGroundColor: UniformNode<"color">;
  uSunDir: UniformNode<"vec3">;
  uMoonDir: UniformNode<"vec3">;
  uSunColor: UniformNode<"color">;
  uTime: UniformNode<"float">;
  uCloudCover: UniformNode<"float">;
  uStarAlpha: UniformNode<"float">;
  uSunsetFactor: UniformNode<"float">;
}

/**
 * Builds the Tohoku Atmospheric Sky Dome color graph in native Three.js TSL
 * so it compiles identically to WGSL on WebGPU and GLSL 300 es on WebGL 2.
 * Outputs linear HDR radiance designed for ACESFilmicToneMapping (`toneMapped = true`)
 * so the horizon blends seamlessly with ACES-tonemapped `scene.fog`.
 */
function buildTohokuSkyNode(uniforms: SkyUniforms) {
  // Exact 32-bit uint bitwise lattice hash (immune to Intel/FXC float fract/FMA reassociation bugs).
  // Cast via i32 -> u32 (bit-preserving two's complement across the full 32-bit range in WGSL & GLSL 300 es).
  const hash21i = Fn(([ix, iy]: [Node<"int">, Node<"int">]) => {
    const x = uint(ix);
    const y = uint(iy);
    const n = x.mul(uint(374761393)).add(y.mul(uint(668265263))).toVar();
    n.assign(n.bitXor(n.shiftRight(uint(13))).mul(uint(1274126177)));
    n.assign(n.bitXor(n.shiftRight(uint(16))));
    return float(n.bitAnd(uint(0xffff))).div(float(65535.0));
  });

  // Quintic value noise (C2 continuous — exact integer corners + consistent f = p - floor(p))
  const noise2 = (p: Node<"vec2">) => {
    const i = floor(p);
    const f = p.sub(i);
    const u = f.mul(f).mul(f).mul(f.mul(f.mul(6.0).sub(15.0)).add(10.0));
    const ix = int(i.x);
    const iy = int(i.y);
    const a = hash21i(ix, iy);
    const b = hash21i(ix.add(int(1)), iy);
    const c = hash21i(ix, iy.add(int(1)));
    const d = hash21i(ix.add(int(1)), iy.add(int(1)));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  };

  // Orthonormal 2D octave rotation [[0.8, 0.6], [-0.6, 0.8]] eliminates axis-aligned cloud blocks
  const rotOctave = (p: Node<"vec2">) =>
    vec2(
      p.x.mul(0.8).add(p.y.mul(0.6)),
      p.x.mul(-0.6).add(p.y.mul(0.8)),
    );

  // Unrolled rotated-octave 4-octave FBM (uniform WGSL & GLSL; crisp multi-scale cumulus detail)
  const fbm4 = (p: Node<"vec2">) => {
    const n0 = noise2(p).mul(0.46);
    const p1 = rotOctave(p).mul(2.07).add(vec2(17.3, 31.7));
    const n1 = noise2(p1).mul(0.28);
    const p2 = rotOctave(p1).mul(2.13).add(vec2(41.9, 13.1));
    const n2 = noise2(p2).mul(0.16);
    const p3 = rotOctave(p2).mul(2.19).add(vec2(11.7, 57.3));
    const n3 = noise2(p3).mul(0.10);
    return n0.add(n1).add(n2).add(n3);
  };

  const skyFn = Fn(() => {
    const dir = normalize(positionLocal);
    const h = dir.y;
    const hClamped = max(h, float(0.0));

    // Smooth exponential Rayleigh gradient (h = 0 matches uHorizonColor / scene.fog identically)
    const oneMinusH = max(float(0.0001), float(1.0).sub(hClamped));
    const midBand = pow(oneMinusH, float(2.2));
    const horizBand = pow(oneMinusH, float(7.5));
    const upperSky = mix(
      mix(uniforms.uZenithColor, uniforms.uMidColor, midBand),
      uniforms.uHorizonColor,
      horizBand,
    );
    // Smooth coastal aerial-haze transition below horizon (clean for 3D Map bird's-eye mode)
    // Note: keep smoothstep edge0 < edge1 strictly for WGSL & GLSL 300 es spec compliance!
    const lowerSky = mix(
      uniforms.uHorizonColor,
      uniforms.uGroundColor,
      smoothstep(float(0.0), float(0.35), h.negate()),
    );
    const skyCol = vec3(select(h.greaterThanEqual(0.0), upperSky, lowerSky)).toVar();

    const sunDirNorm = normalize(uniforms.uSunDir);
    const sunCos = max(float(0.0001), dot(dir, sunDirNorm));
    const sunHorizVis = smoothstep(float(-0.14), float(0.06), sunDirNorm.y);

    // Sun horizon scatter + HDR Mie glow + crisp solar disc (uniform-gated: 0 cost & 0 glow at midnight!)
    If(uniforms.uSunDir.y.greaterThan(-0.14), () => {
      const clearFactor = float(1.0).sub(uniforms.uCloudCover.mul(0.65));
      const sunHorizonBand = exp(hClamped.mul(-7.5))
        .mul(pow(sunCos, float(4.0)))
        .mul(float(0.18).add(uniforms.uSunsetFactor.mul(0.55)))
        .mul(sunHorizVis)
        .mul(smoothstep(float(-0.06), float(0.02), h))
        .mul(clearFactor);

      const sunVis = smoothstep(float(-0.06), float(0.04), sunDirNorm.y)
        .mul(float(1.0).sub(uniforms.uCloudCover.mul(0.76)))
        .mul(smoothstep(float(-0.02), float(0.015), h));
      const mieWide = pow(sunCos, float(10.0)).mul(0.14);
      const mieTight = pow(sunCos, float(96.0)).mul(0.62);
      const sunCore = pow(sunCos, float(720.0)).mul(1.85);
      const sunDisc = smoothstep(float(0.99945), float(0.99978), sunCos).mul(6.5);

      const discTint = mix(uniforms.uSunColor, vec3(1.0, 0.98, 0.94), float(0.55));
      const sunGlow = uniforms.uSunColor
        .mul(sunHorizonBand.add(mieWide.add(mieTight).mul(sunVis)))
        .add(discTint.mul(sunCore.add(sunDisc).mul(sunVis)));
      skyCol.assign(skyCol.add(sunGlow));
    });

    const moonDirNorm = normalize(uniforms.uMoonDir);
    const moonCos = max(float(0.0001), dot(dir, moonDirNorm));

    // Refined night moon & seamless 3D cube-face starfield (uniform-gated: 0 GPU cycles in daytime!)
    If(uniforms.uStarAlpha.greaterThan(0.01).and(h.greaterThan(0.01)), () => {
      const nightClear = float(1.0).sub(uniforms.uCloudCover.mul(0.75));
      const moonVis = uniforms.uStarAlpha
        .mul(smoothstep(float(0.01), float(0.04), h))
        .mul(nightClear);

      // Subtle cool moonlight halo + crisp limb-darkened lunar disc with faint maria shading
      const moonHalo = pow(moonCos, float(24.0))
        .mul(0.045)
        .add(pow(moonCos, float(220.0)).mul(0.22));
      const moonDiscMask = smoothstep(float(0.99978), float(0.99990), moonCos);
      const moonLimb = smoothstep(float(0.99978), float(0.99996), moonCos);
      const moonLocal = dir.sub(moonDirNorm);
      const maria = float(0.84).add(
        sin(moonLocal.x.mul(220.0).add(moonLocal.y.mul(160.0)))
          .mul(sin(moonLocal.z.mul(240.0).sub(moonLocal.y.mul(140.0))))
          .mul(0.14),
      );
      const moonDisc = moonDiscMask
        .mul(float(0.76).add(moonLimb.mul(0.74)))
        .mul(maria)
        .mul(1.75);
      const moonContribution = vec3(0.76, 0.84, 1.0)
        .mul(moonHalo)
        .add(vec3(0.88, 0.92, 0.98).mul(moonDisc))
        .mul(moonVis);

      // Dominant cube-face projection (zero atan2 seam, zero zenith pinching)
      const ad = abs(dir);
      const isX = ad.x.greaterThanEqual(ad.y).and(ad.x.greaterThanEqual(ad.z));
      const isY = ad.y.greaterThanEqual(ad.x).and(ad.y.greaterThanEqual(ad.z));
      const faceUvX = dir.yz.div(max(ad.x, float(0.0001)));
      const faceUvY = dir.xz.div(max(ad.y, float(0.0001)));
      const faceUvZ = dir.xy.div(max(ad.z, float(0.0001)));
      const faceUv = select(isX, faceUvX, select(isY, faceUvY, faceUvZ));
      const faceId = select(
        isX,
        select(dir.x.greaterThan(0.0), float(0.0), float(1.0)),
        select(
          isY,
          select(dir.y.greaterThan(0.0), float(2.0), float(3.0)),
          select(dir.z.greaterThan(0.0), float(4.0), float(5.0)),
        ),
      );

      // Integer scale 135 aligns cube edges with cell borders; jitter + radius strictly inside cell
      const starGrid = faceUv.mul(135.0);
      const cell = floor(starGrid);
      const fCell = starGrid.sub(cell);
      const faceInt = int(faceId);
      const cx = int(cell.x).add(faceInt.mul(int(1024)));
      const cy = int(cell.y).add(faceInt.mul(int(2048)));

      const r0 = hash21i(cx, cy);
      const r1 = hash21i(cx.add(int(10007)), cy.add(int(20011)));
      const r2 = hash21i(cx.add(int(30013)), cy.add(int(40009)));
      const r3 = hash21i(cx.add(int(50021)), cy.add(int(60013)));

      const starCenter = vec2(0.24, 0.24).add(vec2(r1, r2).mul(0.52));
      const dStar = length(fCell.sub(starCenter));
      const starChance = smoothstep(float(0.980), float(0.9995), r0);
      const starMag = pow(max(starChance, float(0.0001)), float(2.2));
      const starRad = mix(float(0.14), float(0.21), starChance);
      const spark = float(1.0).sub(smoothstep(float(0.02), starRad, dStar));
      const starShape = spark.mul(spark);

      const twinkle = float(0.76).add(
        sin(uniforms.uTime.mul(float(1.6).add(r3.mul(2.2))).add(r3.mul(62.83))).mul(0.24),
      );
      const blueWhite = vec3(0.68, 0.82, 1.0);
      const pureWhite = vec3(0.98, 0.97, 0.95);
      const warmGold = vec3(1.0, 0.80, 0.52);
      const starHue = mix(
        mix(blueWhite, pureWhite, smoothstep(float(0.0), float(0.55), r3)),
        warmGold,
        smoothstep(float(0.55), float(1.0), r3),
      );

      // Hide stars behind the lunar disc and dim smoothly near horizon haze
      const outsideMoon = float(1.0).sub(smoothstep(float(0.9985), float(0.99985), moonCos));
      const starMask = uniforms.uStarAlpha
        .mul(smoothstep(float(0.03), float(0.24), h))
        .mul(float(1.0).sub(uniforms.uCloudCover.mul(0.82)))
        .mul(outsideMoon);
      const starEnergy = starMag.mul(2.8).add(starChance.mul(0.28)).mul(starShape).mul(twinkle);

      skyCol.assign(skyCol.add(moonContribution).add(starHue.mul(starEnergy).mul(starMask)));
    });

    // Natural Tohoku coastal clouds (rotated-octave 4-octave FBM, crisp cumulus wisps & decks, linear space, guarded!)
    If(h.greaterThan(0.015).and(uniforms.uCloudCover.greaterThan(0.02)), () => {
      const cloudUv = dir.xz
        .div(hClamped.add(0.28))
        .mul(1.85)
        .add(vec2(uniforms.uTime.mul(0.0085), uniforms.uTime.mul(0.0036)));
      const nCloud = fbm4(cloudUv);

      // Two-octave directional offset toward active celestial light for crisp volumetric cloud billows
      const lightDirXZ = select(
        uniforms.uStarAlpha.greaterThan(0.72),
        moonDirNorm.xz,
        sunDirNorm.xz,
      );
      const litUv = cloudUv.add(lightDirXZ.mul(0.22));
      const nTowardLight = noise2(litUv)
        .mul(0.65)
        .add(noise2(rotOctave(litUv).mul(2.07).add(vec2(17.3, 31.7))).mul(0.35));

      const thresh = mix(float(0.60), float(0.36), uniforms.uCloudCover);
      const edgeWidth = mix(float(0.10), float(0.14), uniforms.uCloudCover);
      const rawDensity = smoothstep(thresh, thresh.add(edgeWidth), nCloud);
      const horizonFade = smoothstep(float(0.025), float(0.22), h);
      const coverFade = smoothstep(float(0.02), float(0.08), uniforms.uCloudCover);
      const cloudMask = rawDensity.mul(horizonFade).mul(coverFade);

      const densityShade = float(1.0).sub(rawDensity.mul(0.28));
      const sunLit = clamp(
        float(0.56).add(nCloud.sub(nTowardLight).mul(2.25)).mul(densityShade),
        float(0.0),
        float(1.0),
      );

      // TRUE LINEAR SPACE cloud lighting palettes (ACES-ready, zero grey-mud night smudges)
      const overcastMix = uniforms.uCloudCover.mul(0.72);
      const dayLitTop = mix(vec3(0.96, 0.94, 0.89), vec3(0.46, 0.50, 0.56), overcastMix);
      const dayShadowUnder = mix(vec3(0.34, 0.43, 0.56), vec3(0.20, 0.23, 0.28), overcastMix);
      const cloudDay = mix(dayShadowUnder, dayLitTop, sunLit);

      const sunsetLit = clamp(
        sunLit.mul(0.78).add(pow(sunCos, float(2.5)).mul(0.52)),
        float(0.0),
        float(1.0),
      );
      const cloudSunset = mix(vec3(0.16, 0.08, 0.13), vec3(1.15, 0.44, 0.14), sunsetLit);

      const moonRim = pow(moonCos, float(10.0))
        .mul(0.42)
        .add(pow(moonCos, float(36.0)).mul(0.82));
      const cloudNight = vec3(0.006, 0.011, 0.024).add(
        vec3(0.045, 0.068, 0.115).mul(moonRim.mul(float(0.35).add(sunLit.mul(0.65)))),
      );

      const dayWeight = float(1.0).sub(uniforms.uStarAlpha);
      const cloudBase = mix(cloudNight, cloudDay, dayWeight);
      const silverLining = pow(sunCos, float(10.0))
        .mul(float(1.0).sub(rawDensity.mul(0.55)))
        .mul(sunHorizVis)
        .mul(float(1.0).sub(uniforms.uCloudCover.mul(0.45)));
      const cloudCol = mix(cloudBase, cloudSunset, uniforms.uSunsetFactor.mul(0.92)).add(
        uniforms.uSunColor.mul(silverLining).mul(0.85),
      );

      const cloudOpacity = cloudMask.mul(mix(float(0.68), float(0.92), uniforms.uCloudCover));
      skyCol.assign(mix(skyCol, cloudCol, cloudOpacity));
    });

    return skyCol;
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
  private readonly skyUniforms: SkyUniforms = {
    uZenithColor: uniform(new THREE.Color(0x2864b4)),
    uMidColor: uniform(new THREE.Color(0x74b0e4)),
    uHorizonColor: uniform(new THREE.Color(0xd2e6f5)),
    uGroundColor: uniform(new THREE.Color(0x5b7c96)),
    uSunDir: uniform(new THREE.Vector3(0.4, 0.5, 0.6).normalize()),
    uMoonDir: uniform(new THREE.Vector3(-0.4, 0.6, -0.5).normalize()),
    uSunColor: uniform(new THREE.Color(0xfff1d6)),
    uTime: uniform(0),
    uCloudCover: uniform(0.25),
    uStarAlpha: uniform(0),
    uSunsetFactor: uniform(0),
  };
  // Lazy fallback PointLights: created & attached ONLY if !lightmapsReady fallback is entered at night
  private readonly accentLights: THREE.PointLight[] = [];
  private readonly accentTargets: THREE.Vector3[] = [];
  private readonly accentTargetIntensity: number[] = [];
  private lampSpots: LampSpotMeta[] = [];
  private lampMaterials: THREE.MeshStandardMaterial[] = [];
  private windowMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseOpacity: number }> = [];
  private lastShadowHalfSize = -1;
  private lastShadowMap3D = false;
  private lastShadowCenter = new THREE.Vector3(1e9, 1e9, 1e9);
  private lastShadowDir = new THREE.Vector3(0, 1, 0);
  private lastShadowPlayerPos = new THREE.Vector3(NaN, NaN, NaN);
  private lastShadowRefreshTime = -1;
  private shadowPassActive = true;
  private shadowInvalidated = true;

  invalidateShadows(): void {
    this.shadowInvalidated = true;
  }

  // Unified 2-slot world-anchored stationary shadow spotlight pool (1 active + 1 cross-fade spare;
  // picks from indoorAnchors indoors and windowAnchors outdoors; visible=false all daytime!).
  private readonly spotSlots: StationarySpotSlot[] = [];
  private spotsEnabled = false;
  private indoorAnchors: FixedSpotAnchor[] = [];
  private windowAnchors: FixedSpotAnchor[] = [];
  private readonly lastSpotShadowPos = new THREE.Vector3(NaN, NaN, NaN);
  private lastSpotShadowTime = -1;
  private pendingSpotInvalidation = false;

  private readonly cZenithDay = new THREE.Color(0x2864b4);
  private readonly cMidDay = new THREE.Color(0x74b0e4);
  private readonly cHorizDay = new THREE.Color(0xd2e6f5);

  private readonly cZenithSunset = new THREE.Color(0x253b6e);
  private readonly cMidSunset = new THREE.Color(0xb86a6b);
  private readonly cHorizSunset = new THREE.Color(0xf79958);

  private readonly cZenithNight = new THREE.Color(0x050a18);
  private readonly cMidNight = new THREE.Color(0x0c172d);
  private readonly cHorizNight = new THREE.Color(0x182640);

  private readonly cOvercastSky = new THREE.Color(0x8693a2);
  private readonly cOvercastHoriz = new THREE.Color(0xb8c1ca);

  private readonly cGroundDay = new THREE.Color(0x5b7c96);
  private readonly cGroundNight = new THREE.Color(0x09101e);

  private readonly cSunsetTint = new THREE.Color(0xff8e47);
  private readonly cWhite = new THREE.Color(0xffffff);
  private readonly cNightGround = new THREE.Color(0x232533);
  private readonly tmpZen = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHor = new THREE.Color();
  private readonly tmpGround = new THREE.Color();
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
    this.skyMat.depthTest = true;
    this.skyMat.depthWrite = false;
    this.skyMat.transparent = false;
    this.skyMat.fog = false;
    this.skyMat.toneMapped = true;

    // Radius 2200m sits safely behind 1150m bay ocean and inside camera.far = 2600m.
    // renderOrder = 10000 renders sky LAST among opaque objects (BEFORE transparent glass)
    // so hardware Early-Z skips sky shading on all occluded indoor/terrain/building pixels!
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2200, 48, 28), this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.castShadow = false;
    this.skyMesh.receiveShadow = false;
    this.skyMesh.renderOrder = 10000;
    scene.add(this.skyMesh);

    // 2 unified world-anchored stationary shadow spotlights (1 active + 1 cross-fade spare).
    // Starts visible = false in daytime (0 SpotLight fragment cost until nightFactor > 0.02).
    for (let i = 0; i < 2; i++) {
      const sp = new THREE.SpotLight(0xffe7c2, 0, 19.0, Math.PI * 0.44, 0.88, 1.55);
      sp.visible = false;
      sp.castShadow = true;
      sp.shadow.mapSize.set(1024, 1024);
      sp.shadow.radius = 2.0;
      sp.shadow.camera.near = 0.45;
      sp.shadow.camera.far = 21.0;
      sp.shadow.camera.layers.enable(2); // Include local first-person avatar shadow!
      sp.shadow.bias = -0.00055;
      sp.shadow.normalBias = 0.025;
      sp.shadow.autoUpdate = false; // Zero GPU shadow cost while idle or intensity === 0
      sp.position.set(114, 3.0, -50);
      sp.target.position.set(114, 0.0, -50);
      this.interiorLightsGroup.add(sp);
      this.interiorLightsGroup.add(sp.target);
      this.spotSlots.push({ light: sp, lockedKey: null, intensity: 0, shadowBaked: false });
    }

    scene.add(this.interiorLightsGroup);
  }

  private ensureFallbackAccentLights(): void {
    if (this.accentLights.length > 0) return;
    for (let i = 0; i < 2; i++) {
      const pl = new THREE.PointLight(0xffe6bc, 0, 14, 2.0);
      pl.visible = true;
      this.interiorLightsGroup.add(pl);
      this.accentLights.push(pl);
      this.accentTargets.push(new THREE.Vector3(96, 2.8, -50));
      this.accentTargetIntensity.push(0);
    }
  }

  private detachFallbackAccentLights(): void {
    if (this.accentLights.length === 0) return;
    for (let i = 0; i < this.accentLights.length; i++) {
      const pl = this.accentLights[i];
      pl.intensity = 0;
      pl.visible = false;
      this.interiorLightsGroup.remove(pl);
    }
    this.accentLights.length = 0;
    this.accentTargets.length = 0;
    this.accentTargetIntensity.length = 0;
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
        colorHex: 0xffe7c2,
        decay: 1.55,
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
        colorHex: 0xffe7c2,
        decay: 1.55,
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
            colorHex: 0xffdba0,
            decay: 1.50,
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
    return this.lastShadowHalfSize > 0 ? this.lastShadowHalfSize : 64;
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

    // Keep sky dome centered on full camera position so horizon stays at eye-level on 2F/3F & 3D Map
    this.skyMesh.position.copy(cameraPos);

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

    // Below-horizon coastal sea-haze tone blended toward horizon fog for seamless 3D Map backdrops
    this.tmpGround
      .copy(this.cGroundNight)
      .lerp(this.cGroundDay, dayFactor)
      .lerp(this.tmpHor, 0.38);

    this.tmpSun.setHex(0xfff5e4).lerp(this.cSunsetTint, sunsetFactor);

    // Decouple star/moon sky visibility from indoor nightFactor using civil/nautical twilight
    // so golden-hour sunset (alt > -1°) never renders stars or moon above a visible sun!
    const starAlpha = 1 - smoothstepScalar(-6.5, -1.0, sunState.altitudeDeg);

    const u = this.skyUniforms;
    u.uZenithColor.value.copy(this.tmpZen);
    u.uMidColor.value.copy(this.tmpMid);
    u.uHorizonColor.value.copy(this.tmpHor);
    u.uGroundColor.value.copy(this.tmpGround);
    u.uSunDir.value.copy(sunDir);
    u.uMoonDir.value.copy(moonDir);
    u.uSunColor.value.copy(this.tmpSun);
    u.uTime.value = elapsedSec;
    u.uCloudCover.value = weatherOvercast;
    u.uStarAlpha.value = starAlpha;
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

    // Coarse Texel-Quantized Sun/Moon Shadow Frustum with Hysteresis + 30 Hz Movement Throttling:
    // - Indoors: d=38m (9m hysteresis margin before recenter)
    // - Outdoors: d=64m (15m hysteresis margin before recenter)
    // - 3D Map: d=155m whole-campus bird's-eye coverage
    // Light-space texel snapping guarantees ZERO shadow edge swim on recenter;
    // stationary frames perform 0 shadow passes, walking refreshes player shadow at <= 30 Hz.
    const activeDir = nightFactor > 0.72 ? moonDir : sunDir;
    const lightElevY = Math.max(0.24, activeDir.y);
    this.tmpSunDirNorm.set(activeDir.x, lightElevY, activeDir.z).normalize();

    const desiredHalfSize = map3DMode ? 155 : isIndoors ? 38 : 64;
    const wasInvalidated = Boolean(forceShadowRefresh) || this.shadowInvalidated;
    this.shadowInvalidated = false;

    const frustumChanged =
      desiredHalfSize !== this.lastShadowHalfSize || map3DMode !== this.lastShadowMap3D;
    if (frustumChanged) {
      this.lastShadowHalfSize = desiredHalfSize;
      this.lastShadowMap3D = map3DMode;
      sunLight.shadow.camera.left = -desiredHalfSize;
      sunLight.shadow.camera.right = desiredHalfSize;
      sunLight.shadow.camera.top = desiredHalfSize;
      sunLight.shadow.camera.bottom = -desiredHalfSize;
      sunLight.shadow.camera.updateProjectionMatrix();
    }

    const sunDirChanged =
      !Number.isFinite(this.lastShadowCenter.x) ||
      this.lastShadowCenter.x > 1e8 ||
      this.tmpSunDirNorm.distanceToSquared(this.lastShadowDir) > 0.003 * 0.003;
    const recenterRadius = isIndoors ? 9.0 : 15.0;
    const playerDrifted =
      !map3DMode &&
      playerPos.distanceToSquared(this.lastShadowCenter) > recenterRadius * recenterRadius;
    const recentered = frustumChanged || sunDirChanged || playerDrifted;

    if (recentered) {
      this.lastShadowDir.copy(this.tmpSunDirNorm);
      if (map3DMode) {
        this.tmpSnapCenter.set(140, 0, -58);
      } else {
        // Snap focus center in light-space (right, up) to exact shadow-texel increments
        this.tmpSunRight.crossVectors(this.tmpWorldUp, this.lastShadowDir);
        if (this.tmpSunRight.lengthSq() < 1e-4) {
          this.tmpSunRight.set(1, 0, 0);
        } else {
          this.tmpSunRight.normalize();
        }
        this.tmpSunUp.crossVectors(this.lastShadowDir, this.tmpSunRight).normalize();

        const shadowRes = Math.max(512, sunLight.shadow.mapSize.x || 2048);
        const texelWorld = (desiredHalfSize * 2) / shadowRes;
        const uProj = playerPos.dot(this.tmpSunRight);
        const vProj = playerPos.dot(this.tmpSunUp);
        const dProj = playerPos.dot(this.lastShadowDir);
        const uSnap = Math.round(uProj / texelWorld) * texelWorld;
        const vSnap = Math.round(vProj / texelWorld) * texelWorld;
        const dSnap = Math.round(dProj / texelWorld) * texelWorld;

        this.tmpSnapCenter
          .set(0, 0, 0)
          .addScaledVector(this.tmpSunRight, uSnap)
          .addScaledVector(this.tmpSunUp, vSnap)
          .addScaledVector(this.lastShadowDir, dSnap);
      }
      this.lastShadowCenter.copy(this.tmpSnapCenter);

      // Keep sunLight locked to the exact shadow-baked center & dir (zero shadow matrix drift!)
      sunLight.position.set(
        this.lastShadowCenter.x + this.lastShadowDir.x * 190,
        this.lastShadowCenter.y + this.lastShadowDir.y * 190,
        this.lastShadowCenter.z + this.lastShadowDir.z * 190,
      );
      sunLight.target.position.copy(this.lastShadowCenter);
      sunLight.target.updateMatrixWorld();
    }

    const isMoonShadow = nightFactor > 0.72;
    const sunMoveThreshSq = isMoonShadow ? 0.05 * 0.05 : 0.015 * 0.015;
    const playerMovedForSun =
      !Number.isFinite(this.lastShadowPlayerPos.x) ||
      playerPos.distanceToSquared(this.lastShadowPlayerPos) > sunMoveThreshSq;
    const immediateSunRefresh = wasInvalidated || recentered;
    // Indoors at night, ceiling SpotLight + baked lightmap dominate: skip nocturnal moonlight walk
    // shadow passes completely; outdoors at night, throttle moonlight walk shadow refresh to ~8 Hz (0.12s).
    const sunWalkInterval = isMoonShadow ? (isIndoors ? Infinity : 0.12) : 0.033;
    const throttledSunRefresh =
      playerMovedForSun &&
      Number.isFinite(sunWalkInterval) &&
      (this.lastShadowRefreshTime < 0 || elapsedSec - this.lastShadowRefreshTime >= sunWalkInterval);
    const shadowDirty = immediateSunRefresh || throttledSunRefresh;
    if (shadowDirty) {
      this.lastShadowRefreshTime = elapsedSec;
      this.lastShadowPlayerPos.copy(playerPos);
    }

    sunLight.shadow.autoUpdate = false;
    const sunShadowUpdated = shadowDirty && sunLight.castShadow;
    if (sunShadowUpdated) {
      sunLight.shadow.needsUpdate = true;
    }
    this.shadowPassActive = sunShadowUpdated;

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

    // When whole-map baked light volumes are active, keep ZERO dynamic PointLights attached
    // (0 PointLight fragment cost; lazy-create only if !lightmapsReady fallback is actually entered).
    if (lightmapsReady) {
      this.detachFallbackAccentLights();
    } else if (!lampOn || this.lampSpots.length === 0) {
      for (let i = 0; i < this.accentLights.length; i++) {
        this.accentLights[i].intensity = 0;
        this.accentLights[i].visible = false;
        this.accentTargetIntensity[i] = 0;
      }
    } else {
      // Graceful fallback ONLY if baked volume textures are not loaded
      this.ensureFallbackAccentLights();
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
        pl.visible = true;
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

    // ==================== Unified Stationary Night Shadow Spotlights (Day/Night Visibility Gated) ====================
    const isNight = nightFactor > 0.02;
    if (isNight && !this.spotsEnabled) {
      this.spotsEnabled = true;
      for (let s = 0; s < this.spotSlots.length; s++) {
        this.spotSlots[s].light.visible = true;
      }
    }

    if (this.spotsEnabled) {
      if (wasInvalidated) {
        this.pendingSpotInvalidation = true;
      }

      // Stagger against sunLight so at most 1 shadow pass fires per frame (prevents night walk DC spikes!).
      let spotShadowDirty = false;
      if (!sunShadowUpdated) {
        const playerMovedForSpot =
          !Number.isFinite(this.lastSpotShadowPos.x) ||
          playerPos.distanceToSquared(this.lastSpotShadowPos) > 0.08 * 0.08;
        const spotCooldownReady =
          this.lastSpotShadowTime < 0 || elapsedSec - this.lastSpotShadowTime >= 0.033;
        if (this.pendingSpotInvalidation || (playerMovedForSpot && spotCooldownReady)) {
          spotShadowDirty = true;
          this.pendingSpotInvalidation = false;
          this.lastSpotShadowPos.copy(playerPos);
          this.lastSpotShadowTime = elapsedSec;
        }
      }

      this.updateDynamicShadowSpotlights({
        dt,
        nightFactor,
        playerPos,
        playerFloor,
        isIndoors,
        map3DMode,
        spotShadowDirty,
        sunShadowUpdated,
      });

      // Turn SpotLights completely invisible once daytime arrives and both slots finish fading to 0
      if (!isNight) {
        let anyLit = false;
        for (let s = 0; s < this.spotSlots.length; s++) {
          if (this.spotSlots[s].intensity > 0.02) {
            anyLit = true;
            break;
          }
        }
        if (!anyLit) {
          this.spotsEnabled = false;
          this.pendingSpotInvalidation = false;
          for (let s = 0; s < this.spotSlots.length; s++) {
            const slot = this.spotSlots[s];
            slot.intensity = 0;
            slot.lockedKey = null;
            slot.shadowBaked = false;
            slot.light.intensity = 0;
            slot.light.visible = false;
          }
        }
      }
    }

    return 0.98 + 0.14 * dayFactor;
  }

  /**
   * Updates a pool of stationary shadow spotlights under the ZERO-DRIFT invariant:
   * - A slot NEVER moves or rotates while its intensity > 0.04.
   * - If an anchor remains in the active set, it stays locked to the exact same slot.
   * - A slot only snaps to a new world anchor AFTER smoothly fading down to ~0.
   * - All stationary slots keep shadow.autoUpdate = false and ONLY refresh on anchor change,
   *   throttled player movement (> 8cm @ <= 30 Hz), or door/scene invalidation.
   */
  private updateStationaryPool(
    slots: StationarySpotSlot[],
    desired: Array<{ anchor: FixedSpotAnchor; targetIntensity: number }>,
    dt: number,
    spotShadowDirty: boolean,
    sunShadowUpdated: boolean,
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
          sp.color.setHex(next.anchor.colorHex);
          sp.decay = next.anchor.decay;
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

    // Apply intensity & dirty-driven shadow gating (autoUpdate ALWAYS false).
    // Fading-out slots (!matchedSlot[s]) reuse their already-baked shadow map (0 extra shadow passes),
    // and walk refreshes are staggered against sunLight so at most 1 shadow pass fires per frame.
    let anyShadowUpdated = false;
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      const sp = slot.light;
      const active = slot.intensity > 0.02;
      sp.intensity = active ? slot.intensity : 0;
      sp.shadow.autoUpdate = false;
      if (active) {
        const needsInitialBake = reassigned[s] || !slot.shadowBaked;
        const needsWalkRefresh =
          matchedSlot[s] && spotShadowDirty && !sunShadowUpdated && !anyShadowUpdated;
        if (needsInitialBake || needsWalkRefresh) {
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
   * Drives the unified 2-slot world-anchored stationary shadow spotlight pool (1 active + 1 cross-fade spare):
   * selects the nearest indoor ceiling anchor when indoors or nearest exterior 1F window-spill anchor outdoors.
   * Steady state activates at most 1 spotlight with staggered dirty-only shadow updates.
   */
  private updateDynamicShadowSpotlights(opts: {
    dt: number;
    nightFactor: number;
    playerPos: THREE.Vector3;
    playerFloor: number;
    isIndoors: boolean;
    map3DMode: boolean;
    spotShadowDirty: boolean;
    sunShadowUpdated: boolean;
  }): void {
    const {
      dt,
      nightFactor,
      playerPos,
      playerFloor,
      isIndoors,
      map3DMode,
      spotShadowDirty,
      sunShadowUpdated,
    } = opts;
    const nightActive = nightFactor > 0.03 && !map3DMode;

    const desired: Array<{ anchor: FixedSpotAnchor; targetIntensity: number; distSq: number }> = [];
    if (nightActive) {
      const anchors = isIndoors ? this.indoorAnchors : this.windowAnchors;
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        if (isIndoors && a.floor !== playerFloor) continue;
        const dx = a.probePos.x - playerPos.x;
        const dz = a.probePos.z - playerPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq >= a.fadeOuter * a.fadeOuter) continue;
        const dist = Math.sqrt(distSq);
        const fade = 1 - smoothstepScalar(a.fadeInner, a.fadeOuter, dist);
        const inten = a.baseIntensity * nightFactor * fade;
        if (inten > 0.05) {
          desired.push({ anchor: a, targetIntensity: inten, distSq });
        }
      }
      desired.sort((a, b) => a.distSq - b.distSq);
      if (desired.length > 1) {
        desired.length = 1;
      }
    }

    const spotUpdated = this.updateStationaryPool(
      this.spotSlots,
      desired,
      dt,
      spotShadowDirty,
      sunShadowUpdated,
    );
    if (spotUpdated) {
      this.shadowPassActive = true;
    }
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
  }
}
