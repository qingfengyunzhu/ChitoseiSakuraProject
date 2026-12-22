import * as THREE from "three";

// Miyagi Prefecture, Ishinomaki / Onagawa-cho (日本宫城县石卷市女川町)
export const ONAGAWA_LAT_DEG = 38.5;
export const ONAGAWA_LON_DEG = 141.5;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Real J2000 Bright Star Catalog: [name, constellationCN, raHours, decDeg, vMag, bvColorIndex]
 * Covers all major constellations visible from Onagawa (38.5°N) across all four seasons.
 */
type CatalogStar = readonly [string, string, number, number, number, number];

const BRIGHT_STARS: readonly CatalogStar[] = [
  // Orion (猎户座 - Winter signature)
  ["Betelgeuse", "猎户座", 5.9195, 7.4071, 0.42, 1.85],
  ["Rigel", "猎户座", 5.2423, -8.2016, 0.13, -0.03],
  ["Bellatrix", "猎户座", 5.4189, 6.3497, 1.64, -0.22],
  ["Alnilam", "猎户座", 5.6036, -1.2019, 1.69, -0.18],
  ["Alnitak", "猎户座", 5.6793, -1.9426, 1.77, -0.21],
  ["Mintaka", "猎户座", 5.5334, -0.2991, 2.23, -0.22],
  ["Saiph", "猎户座", 5.7959, -9.6696, 2.09, -0.17],
  ["Meissa", "猎户座", 5.5856, 9.9342, 3.39, -0.19],

  // Canis Major & Minor (大犬座 / 小犬座 - Winter Triangle)
  ["Sirius", "大犬座", 6.7525, -16.7161, -1.46, 0.0],
  ["Adhara", "大犬座", 6.9771, -28.9721, 1.5, -0.21],
  ["Wezen", "大犬座", 7.1399, -26.3932, 1.83, 0.67],
  ["Mirzam", "大犬座", 6.3783, -17.9559, 1.98, -0.23],
  ["Aludra", "大犬座", 7.4016, -29.3031, 2.45, -0.08],
  ["Procyon", "小犬座", 7.655, 5.225, 0.34, 0.42],
  ["Gomeisa", "小犬座", 7.4525, 8.2893, 2.89, -0.09],

  // Taurus & Pleiades (金牛座 / 昴星团)
  ["Aldebaran", "金牛座", 4.5987, 16.5093, 0.86, 1.54],
  ["Elnath", "金牛座", 5.4382, 28.6075, 1.65, -0.13],
  ["Alcyone", "金牛座", 3.7914, 24.1051, 2.87, -0.09],
  ["Atlas", "金牛座", 3.8195, 24.0534, 3.63, -0.09],
  ["Electra", "金牛座", 3.7481, 24.1133, 3.7, -0.11],
  ["Maia", "金牛座", 3.7642, 24.3678, 3.87, -0.07],
  ["Tianguan", "金牛座", 5.6274, 21.1425, 3.0, -0.19],

  // Auriga (御夫座)
  ["Capella", "御夫座", 5.2782, 45.998, 0.08, 0.8],
  ["Menkalinan", "御夫座", 5.9921, 44.9474, 1.9, 0.03],
  ["Mahasim", "御夫座", 5.9953, 37.2126, 2.62, -0.08],
  ["Hassaleh", "御夫座", 4.9499, 33.1661, 2.69, 1.53],

  // Gemini (双子座)
  ["Pollux", "双子座", 7.7553, 28.0262, 1.14, 1.0],
  ["Castor", "双子座", 7.5767, 31.8883, 1.58, 0.03],
  ["Alhena", "双子座", 6.6285, 16.3993, 1.93, 0.0],
  ["Tejat", "双子座", 6.3827, 22.5136, 2.87, 1.64],
  ["Mebsuta", "双子座", 6.7322, 25.1311, 3.06, 1.4],

  // Ursa Minor (小熊座 - Polaris)
  ["Polaris", "小熊座", 2.5303, 89.2641, 1.98, 0.6],
  ["Kochab", "小熊座", 14.8451, 74.1555, 2.08, 1.47],
  ["Pherkad", "小熊座", 15.3455, 71.834, 3.05, 0.05],

  // Ursa Major (大熊座 / 北斗七星)
  ["Dubhe", "北斗七星", 11.0621, 61.751, 1.79, 1.07],
  ["Merak", "北斗七星", 11.0307, 56.3824, 2.37, -0.02],
  ["Phecda", "北斗七星", 11.8972, 53.6948, 2.44, 0.0],
  ["Megrez", "北斗七星", 12.257, 57.0326, 3.31, 0.08],
  ["Alioth", "北斗七星", 12.9005, 55.9598, 1.77, -0.02],
  ["Mizar", "北斗七星", 13.3988, 54.9254, 2.23, 0.02],
  ["Alkaid", "北斗七星", 13.7923, 49.3133, 1.86, -0.19],

  // Cassiopeia (仙后座 W形)
  ["Schedar", "仙后座", 0.6751, 56.5373, 2.24, 1.17],
  ["Caph", "仙后座", 0.1529, 59.1498, 2.27, 0.34],
  ["GammaCas", "仙后座", 0.9451, 60.7167, 2.47, -0.15],
  ["Ruchbah", "仙后座", 1.4303, 60.2353, 2.68, 0.13],
  ["Segin", "仙后座", 1.9066, 63.6701, 3.38, -0.15],

  // Perseus (英仙座)
  ["Mirfak", "英仙座", 3.4054, 49.8612, 1.79, 0.48],
  ["Algol", "英仙座", 3.1361, 40.9556, 2.12, -0.05],
  ["ZetaPer", "英仙座", 3.9025, 31.8836, 2.85, 0.12],
  ["EpsilonPer", "英仙座", 3.9642, 40.0102, 2.89, -0.18],

  // Lyra / Cygnus / Aquila (织女星 / 天津四 / 牛郎星 - Summer Triangle)
  ["Vega", "天琴座", 18.6156, 38.7837, 0.03, 0.0],
  ["Sheliak", "天琴座", 18.8347, 33.3627, 3.52, 0.0],
  ["Sulafat", "天琴座", 18.9824, 32.6896, 3.25, -0.05],
  ["Deneb", "天鹅座", 20.6905, 45.2803, 1.25, 0.09],
  ["Sadr", "天鹅座", 20.3705, 40.2567, 2.23, 0.67],
  ["GienahCyg", "天鹅座", 20.7702, 33.9703, 2.48, 1.03],
  ["Fawaris", "天鹅座", 19.7496, 45.1308, 2.87, -0.03],
  ["Albireo", "天鹅座", 19.512, 27.9597, 3.05, 1.13],
  ["Altair", "天鹰座", 19.8464, 8.8683, 0.76, 0.22],
  ["Tarazed", "天鹰座", 19.771, 10.6133, 2.72, 1.52],
  ["Okab", "天鹰座", 19.0902, 13.8635, 2.99, 0.01],

  // Pegasus & Andromeda (飞马座 / 仙女座 - Autumn Square)
  ["Enif", "飞马座", 21.7364, 9.875, 2.38, 1.52],
  ["Scheat", "飞马座", 23.0629, 28.0828, 2.42, 1.67],
  ["Markab", "飞马座", 23.0793, 15.2053, 2.49, -0.04],
  ["Algenib", "飞马座", 0.2206, 15.1836, 2.83, -0.23],
  ["Alpheratz", "仙女座", 0.1398, 29.0904, 2.06, -0.11],
  ["Mirach", "仙女座", 1.1622, 35.6206, 2.05, 1.58],
  ["Almach", "仙女座", 2.065, 42.3297, 2.1, 1.21],

  // Leo (狮子座 - Spring)
  ["Regulus", "狮子座", 10.1395, 11.9672, 1.35, -0.11],
  ["Denebola", "狮子座", 11.8177, 14.5721, 2.14, 0.09],
  ["Algieba", "狮子座", 10.3329, 19.8415, 2.01, 1.15],
  ["Zosma", "狮子座", 11.2351, 20.5237, 2.56, 0.12],
  ["Chertan", "狮子座", 11.2373, 15.4296, 3.33, -0.01],

  // Boötes / Virgo / Corona Borealis (牧夫座 / 室女座 / 北冕座 - Spring Triangle)
  ["Arcturus", "牧夫座", 14.261, 19.1824, -0.05, 1.23],
  ["Izar", "牧夫座", 14.7498, 27.0742, 2.35, 0.97],
  ["Muphrid", "牧夫座", 13.9114, 18.3977, 2.68, 0.58],
  ["Seginus", "牧夫座", 14.5347, 38.3083, 3.04, 0.19],
  ["Spica", "室女座", 13.4199, -11.1613, 0.97, -0.23],
  ["Vindemiatrix", "室女座", 13.0363, 10.9591, 2.85, 0.94],
  ["Porrima", "室女座", 12.6943, -1.4494, 2.74, 0.36],
  ["Alphecca", "北冕座", 15.5781, 26.7147, 2.22, -0.02],

  // Scorpius & Sagittarius (天蝎座 / 人马座)
  ["Antares", "天蝎座", 16.4901, -26.432, 0.96, 1.83],
  ["Shaula", "天蝎座", 17.5601, -37.1038, 1.62, -0.22],
  ["Sargas", "天蝎座", 17.622, -42.9978, 1.86, 0.4],
  ["Dschubba", "天蝎座", 16.0055, -22.6217, 2.29, -0.12],
  ["Acrab", "天蝎座", 16.0906, -19.8054, 2.62, -0.07],
  ["KausAustralis", "人马座", 18.4029, -34.3846, 1.79, -0.03],
  ["Nunki", "人马座", 18.9211, -26.2967, 2.05, -0.22],
  ["Ascella", "人马座", 19.0435, -29.8801, 2.6, 0.08],
  ["KausMedia", "人马座", 18.3499, -29.8281, 2.72, 1.38],

  // Ophiuchus / Hercules / Draco / Cepheus
  ["Rasalhague", "蛇夫座", 17.5822, 12.56, 2.08, 0.15],
  ["Sabik", "蛇夫座", 17.173, -15.7249, 2.43, 0.06],
  ["Kornephoros", "武仙座", 16.5037, 21.4896, 2.78, 0.94],
  ["Eltanin", "天龙座", 17.9434, 51.4889, 2.24, 1.52],
  ["Rastaban", "天龙座", 17.5072, 52.3014, 2.79, 0.98],
  ["Alderamin", "仙王座", 21.3096, 62.5856, 2.45, 0.22],
  ["Alfirk", "仙王座", 21.4777, 70.5607, 3.23, -0.22],

  // Southern Autumn/Winter bright stars visible from 38.5°N
  ["Fomalhaut", "南鱼座", 22.9608, -29.6222, 1.16, 0.09],
  ["Diphda", "鲸鱼座", 0.7265, -17.9866, 2.04, 1.02],
  ["Menkar", "鲸鱼座", 3.038, 4.0897, 2.54, 1.64],
  ["Hamal", "白羊座", 2.1195, 23.4624, 2.01, 1.15],
  ["Sheratan", "白羊座", 1.9107, 20.808, 2.64, 0.13],
  ["Alphard", "长蛇座", 9.4598, -8.6586, 1.99, 1.44],
  ["Cursa", "波江座", 5.1308, -5.0864, 2.78, 0.13],
  ["Arneb", "天兔座", 5.5455, -17.8223, 2.58, 0.21],
  ["Nihal", "天兔座", 5.4707, -20.7594, 2.81, 0.82],
  ["CorCaroli", "猎犬座", 12.9338, 38.3184, 2.89, -0.12],
];

/** Convert B-V stellar color index to crisp RGB tint. */
function bvToRgb(bv: number): [number, number, number] {
  const t = Math.max(-0.35, Math.min(2.0, bv));
  if (t < 0.0) {
    // Hot O/B blue-white stars (Rigel, Spica, Bellatrix)
    const k = (t + 0.35) / 0.35;
    return [0.72 + 0.25 * k, 0.84 + 0.14 * k, 1.0];
  }
  if (t < 0.45) {
    // A/F white stars (Sirius, Vega, Altair, Procyon)
    const k = t / 0.45;
    return [0.97 + 0.03 * k, 0.98, 1.0 - 0.10 * k];
  }
  if (t < 1.15) {
    // G/K warm yellow-gold stars (Capella, Pollux, Polaris)
    const k = (t - 0.45) / 0.7;
    return [1.0, 0.96 - 0.14 * k, 0.90 - 0.30 * k];
  }
  // M/K cool orange-red giants (Betelgeuse, Aldebaran, Antares, Arcturus)
  const k = Math.min(1, (t - 1.15) / 0.85);
  return [1.0, 0.82 - 0.22 * k, 0.60 - 0.24 * k];
}

/**
 * Exact Greenwich Mean Sidereal Time & Local Sidereal Time at Onagawa (141.5°E) in radians.
 */
export function computeOnagawaLstRad(date: Date = new Date()): number {
  const jd = date.getTime() / 86_400_000 + 2440587.5;
  const d = jd - 2451545.0;
  let gmstDeg = (280.46061837 + 360.98564736629 * d) % 360;
  if (gmstDeg < 0) gmstDeg += 360;
  let lstDeg = (gmstDeg + ONAGAWA_LON_DEG) % 360;
  if (lstDeg < 0) lstDeg += 360;
  return lstDeg * DEG2RAD;
}

/**
 * Computes orthonormal 3x3 rotation matrix transforming J2000 equatorial unit vectors
 * `(cos δ cos α, cos δ sin α, sin δ)` to Three.js horizontal frame (`+X=East, +Y=Up, +Z=South/-Z=North`).
 */
export function buildEquatorialToHorizontalMatrix(
  lstRad: number,
  latDeg = ONAGAWA_LAT_DEG,
  out = new THREE.Matrix4(),
): THREE.Matrix4 {
  const phi = latDeg * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const sinL = Math.sin(lstRad);
  const cosL = Math.cos(lstRad);

  // Row 0 (+X East):  [-sinL,          cosL,          0      ]
  // Row 1 (+Y Up):    [cosPhi * cosL,  cosPhi * sinL, sinPhi ]
  // Row 2 (+Z South): [sinPhi * cosL,  sinPhi * sinL, -cosPhi]
  out.set(
    -sinL, cosL, 0, 0,
    cosPhi * cosL, cosPhi * sinL, sinPhi, 0,
    sinPhi * cosL, sinPhi * sinL, -cosPhi, 0,
    0, 0, 0, 1,
  );
  return out;
}

export interface OnagawaSkySummary {
  lstText: string;
  visibleConstellations: string[];
  polarisAltDeg: number;
}

/** Summarizes current real night-sky visibility over Onagawa (38.5°N, 141.5°E) for the Observatory Terminal. */
export function getOnagawaSkySummary(date: Date = new Date()): OnagawaSkySummary {
  const lstRad = computeOnagawaLstRad(date);
  const lstHours = ((lstRad * RAD2DEG) / 15 + 24) % 24;
  const hh = Math.floor(lstHours);
  const mm = Math.floor((lstHours - hh) * 60);
  const lstText = `${String(hh).padStart(2, "0")}h ${String(mm).padStart(2, "0")}m`;

  const phi = ONAGAWA_LAT_DEG * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);

  const bestAltByConst = new Map<string, number>();
  for (const [, constCn, raHr, decDeg, vMag] of BRIGHT_STARS) {
    if (vMag > 2.3) continue;
    const raRad = raHr * 15 * DEG2RAD;
    const decRad = decDeg * DEG2RAD;
    const ha = lstRad - raRad;
    const sinAlt = sinPhi * Math.sin(decRad) + cosPhi * Math.cos(decRad) * Math.cos(ha);
    const altDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD2DEG;
    if (altDeg >= 16) {
      const prev = bestAltByConst.get(constCn) ?? -90;
      if (altDeg > prev) bestAltByConst.set(constCn, altDeg);
    }
  }

  const visibleConstellations = Array.from(bestAltByConst.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([name]) => name);

  return {
    lstText,
    visibleConstellations,
    polarisAltDeg: ONAGAWA_LAT_DEG,
  };
}

const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;

uniform float uTime;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vTwinkle;
varying float vWorldDirY;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec3 rel = normalize(worldPos.xyz - cameraPosition);
  vWorldDirY = rel.y;
  vColor = aColor;
  vTwinkle = 0.78 + 0.22 * sin(uTime * (1.3 + fract(aPhase) * 2.2) + aPhase * 6.28318);

  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(aSize * uPixelRatio, 1.2, 16.0);
}
`;

const STAR_FRAG = /* glsl */ `
uniform float uStarAlpha;

varying vec3 vColor;
varying float vTwinkle;
varying float vWorldDirY;

void main() {
  // Smoothly hide stars below horizon + realistic atmospheric extinction near 0°..8°
  float horizonMask = smoothstep(0.015, 0.16, vWorldDirY);
  if (horizonMask <= 0.002 || uStarAlpha <= 0.002) discard;

  vec2 uv = gl_PointCoord - vec2(0.5);
  float r = length(uv) * 2.0;
  if (r > 1.0) discard;

  // Crisp bright core + soft optical diffraction halo
  float core = exp(-r * r * 7.5);
  float halo = exp(-r * r * 2.4) * 0.35;
  float alpha = (core + halo) * vTwinkle * horizonMask * uStarAlpha;

  gl_FragColor = vec4(vColor * (1.15 + core * 0.6), clamp(alpha, 0.0, 1.0));
}
`;

/**
 * Astronomically accurate real-time night starfield + J2000 Milky Way band
 * computed for Onagawa-cho, Ishinomaki, Miyagi Prefecture (38.5°N, 141.5°E).
 */
export class OnagawaRealStarfield {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly rotMat = new THREE.Matrix4();
  private lastLstUpdateSec = -999;

  constructor(radius = 815) {
    this.group.name = "OnagawaRealStarfield";
    const positions: number[] = [];
    const colors: number[] = [];
    const sizes: number[] = [];
    const phases: number[] = [];

    const pushStar = (
      raRad: number,
      decRad: number,
      vMag: number,
      bv: number,
      seed: number,
      boost = 1.0,
    ) => {
      const cosD = Math.cos(decRad);
      positions.push(
        radius * cosD * Math.cos(raRad),
        radius * cosD * Math.sin(raRad),
        radius * Math.sin(decRad),
      );
      const [r, g, b] = bvToRgb(bv);
      const brightness = Math.pow(10, -0.22 * (vMag + 0.4));
      const lum = Math.max(0.22, Math.min(1.35, brightness * 0.95 * boost));
      colors.push(r * lum, g * lum, b * lum);
      const size = Math.max(1.8, Math.min(11.5, (4.8 - vMag) * 1.65 * boost));
      sizes.push(size);
      phases.push(seed);
    };

    // 1. Exact real J2000 Bright Star Catalog
    BRIGHT_STARS.forEach((s, idx) => {
      const raRad = s[2] * 15 * DEG2RAD;
      const decRad = s[3] * DEG2RAD;
      pushStar(raRad, decRad, s[4], s[5], (idx * 0.6180339) % 1, 1.15);
    });

    // 2. Deterministic fainter field stars + authentic J2000 Milky Way galactic plane band
    // North Galactic Pole (J2000): RA = 192.8595°, Dec = +27.1284°
    const ngpRa = 192.8595 * DEG2RAD;
    const ngpDec = 27.1284 * DEG2RAD;
    const ngp = new THREE.Vector3(
      Math.cos(ngpDec) * Math.cos(ngpRa),
      Math.cos(ngpDec) * Math.sin(ngpRa),
      Math.sin(ngpDec),
    ).normalize();
    const gU = new THREE.Vector3(0, 0, 1).cross(ngp).normalize();
    const gV = ngp.clone().cross(gU).normalize();

    let rng = 261214;
    const nextRand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    // ~620 faint Milky Way band stars clustered within ±13° of true Galactic Equator
    for (let i = 0; i < 620; i++) {
      const lon = nextRand() * Math.PI * 2;
      // Gaussian-like latitude concentration around galactic equator
      const lat = (nextRand() + nextRand() + nextRand() - 1.5) * (18 * DEG2RAD);
      const cosB = Math.cos(lat);
      const dir = new THREE.Vector3()
        .addScaledVector(gU, cosB * Math.cos(lon))
        .addScaledVector(gV, cosB * Math.sin(lon))
        .addScaledVector(ngp, Math.sin(lat))
        .normalize();
      const decRad = Math.asin(Math.max(-1, Math.min(1, dir.z)));
      const raRad = Math.atan2(dir.y, dir.x);
      const vMag = 3.4 + nextRand() * 2.4;
      const bv = -0.1 + nextRand() * 1.1;
      pushStar(raRad, decRad, vMag, bv, nextRand(), 0.72);
    }

    // ~480 uniform background faint stars across the entire celestial sphere
    for (let i = 0; i < 480; i++) {
      const raRad = nextRand() * Math.PI * 2;
      const decRad = Math.asin(nextRand() * 2 - 1);
      const vMag = 3.3 + nextRand() * 2.3;
      const bv = -0.15 + nextRand() * 1.45;
      pushStar(raRad, decRad, vMag, bv, nextRand(), 0.76);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.Float32BufferAttribute(sizes, 1));
    geo.setAttribute("aPhase", new THREE.Float32BufferAttribute(phases, 1));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uStarAlpha: { value: 0 },
      },
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = -9;
    this.group.add(this.points);
  }

  update(
    cameraPos: THREE.Vector3,
    elapsedSec: number,
    starAlpha: number,
    date?: Date,
  ): void {
    this.group.position.copy(cameraPos);
    this.points.visible = starAlpha > 0.005;
    if (!this.points.visible) return;

    if (date || elapsedSec - this.lastLstUpdateSec >= 1.0) {
      this.lastLstUpdateSec = elapsedSec;
      const lstRad = computeOnagawaLstRad(date || new Date());
      buildEquatorialToHorizontalMatrix(lstRad, ONAGAWA_LAT_DEG, this.rotMat);
      this.group.quaternion.setFromRotationMatrix(this.rotMat);
    }
    this.mat.uniforms.uTime.value = elapsedSec;
    this.mat.uniforms.uStarAlpha.value = starAlpha;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
