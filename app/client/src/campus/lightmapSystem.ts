import * as THREE from "three";

interface VolumeFloorEntry {
  url: string;
  width: number;
  height: number;
  sliceHeight: number;
  lowZ: number;
  highZ: number;
}

interface LightVolumeManifest {
  version: string;
  mode?: string;
  hdrScale: number;
  threeIntensityMultiplier: number;
  worldWidth: number;
  worldDepth: number;
  sliceWidth: number;
  sliceHeight: number;
  floorBaseY?: number[];
  floorHeight?: number;
  sliceHeightsY?: number[];
  volumes?: {
    "1f"?: VolumeFloorEntry;
    "2f"?: VolumeFloorEntry;
    "3f"?: VolumeFloorEntry;
  };
}

interface SharedVolumeUniforms {
  uCampusVol1f: { value: THREE.Texture };
  uCampusVol2f: { value: THREE.Texture };
  uCampusVol3f: { value: THREE.Texture };
  uCampusVolIntensity: { value: number };
  uCampusVolBounds: { value: THREE.Vector4 };
  uCampusVolSlices12: { value: THREE.Vector4 }; // (f1Low, f1Span, f2Low, f2Span)
  uCampusVolSlices3R: { value: THREE.Vector4 }; // (f3Low, f3Span, slab12Mid, slab23Mid)
}

interface SharedGlassUniforms {
  uGlassBaseAlpha: { value: number };
  uGlassGrazingAlpha: { value: number };
  uGlassSpecBoost: { value: number };
}

const VOL_VERT_PARS = /* glsl */ `
varying vec3 vCampusWorldPos;
varying vec3 vCampusWorldNormal;
`;

const VOL_VERT_BODY = /* glsl */ `
#include <worldpos_vertex>
{
  vec4 campusWp = vec4( transformed, 1.0 );
  vec3 campusWn = objectNormal;
  #ifdef USE_INSTANCING
    campusWp = instanceMatrix * campusWp;
    campusWn = mat3( instanceMatrix ) * campusWn;
  #endif
  campusWp = modelMatrix * campusWp;
  vCampusWorldPos = campusWp.xyz;
  vCampusWorldNormal = normalize( mat3( modelMatrix ) * campusWn );
}
`;

const VOL_FRAG_PARS = /* glsl */ `
uniform sampler2D uCampusVol1f;
uniform sampler2D uCampusVol2f;
uniform sampler2D uCampusVol3f;
uniform float uCampusVolIntensity;
uniform vec4 uCampusVolBounds;
uniform vec4 uCampusVolSlices12;
uniform vec4 uCampusVolSlices3R;
varying vec3 vCampusWorldPos;
varying vec3 vCampusWorldNormal;

vec3 sampleCampusFloorAtlas(sampler2D tex, float uCoord, float vFloor, float upperWeight, float halfV) {
  // flipY = false on all light-volume textures:
  //   image top half [0.0..0.5] = high slice (Y_max at v=0, Y_min at v=0.5)
  //   image bottom half [0.5..1.0] = low slice (Y_max at v=0.5, Y_min at v=1.0)
  float vLowGL = clamp(vFloor * 0.5, halfV, 0.5 - halfV);
  float vHighGL = clamp(vFloor * 0.5 + 0.5, 0.5 + halfV, 1.0 - halfV);
  float vLow = 1.0 - vLowGL;
  float vHigh = 1.0 - vHighGL;
  vec3 cLow = texture2D(tex, vec2(uCoord, vLow)).rgb;
  vec3 cHigh = texture2D(tex, vec2(uCoord, vHigh)).rgb;
  return mix(cLow, cHigh, upperWeight);
}

vec3 evalCampusLightVolume(vec3 wp, vec3 wnRaw) {
  if (uCampusVolIntensity <= 0.0005) {
    return vec3(0.0);
  }
  float faceSign = gl_FrontFacing ? 1.0 : -1.0;
  vec3 cWN = normalize(wnRaw) * faceSign;

  // Offset horizontally along geometric normal so interior faces sample inside their room
  // and exterior facade faces sample cleanly outdoors (prevents indoor light leaking outside).
  float halfU = 0.5 / uCampusVolBounds.z;
  float halfV = 0.5 / (uCampusVolBounds.w * 2.0);
  float cU = clamp((wp.x + cWN.x * 0.26) / uCampusVolBounds.x, halfU, 1.0 - halfU);
  float cV = clamp(-(wp.z + cWN.z * 0.26) / uCampusVolBounds.y, 0.0, 1.0);

  // Smooth fade outside campus bounds so distant coastal hills & ocean stay naturally moonlit
  float inX = smoothstep(-1.0, 1.5, wp.x) * (1.0 - smoothstep(uCampusVolBounds.x - 1.5, uCampusVolBounds.x + 1.0, wp.x));
  float negZ = -wp.z;
  float inZ = smoothstep(-1.0, 1.5, negZ) * (1.0 - smoothstep(uCampusVolBounds.y - 1.5, uCampusVolBounds.y + 1.0, negZ));

  // Offset vertically along geometric normal to separate 1F ceiling from 2F floor across slab
  float cY = wp.y + cWN.y * 0.24;
  float s12 = uCampusVolSlices3R.z;
  float s23 = uCampusVolSlices3R.w;

  // Floor-band gated lookups: only 2 texture fetches per pixel across ~95% of fragments
  vec3 irr1 = vec3(0.0);
  if (cY < s12 + 0.35) {
    float t1 = clamp((cY - uCampusVolSlices12.x) / uCampusVolSlices12.y, 0.0, 1.0);
    irr1 = sampleCampusFloorAtlas(uCampusVol1f, cU, cV, t1, halfV);
  }
  vec3 irr2 = vec3(0.0);
  if (cY > s12 - 0.35 && cY < s23 + 0.35) {
    float t2 = clamp((cY - uCampusVolSlices12.z) / uCampusVolSlices12.w, 0.0, 1.0);
    irr2 = sampleCampusFloorAtlas(uCampusVol2f, cU, cV, t2, halfV);
  }
  vec3 irr3 = vec3(0.0);
  if (cY > s23 - 0.35) {
    float t3 = clamp((cY - uCampusVolSlices3R.x) / uCampusVolSlices3R.y, 0.0, 1.0);
    irr3 = sampleCampusFloorAtlas(uCampusVol3f, cU, cV, t3, halfV);
  }

  float b12 = smoothstep(s12 - 0.22, s12 + 0.22, cY);
  float b23 = smoothstep(s23 - 0.22, s23 + 0.22, cY);
  vec3 volIrr = mix(mix(irr1, irr2, b12), irr3, b23);

  // Upward-facing roofs above the 3F ceiling stay naturally moonlit outdoors
  float roofMask = 1.0 - smoothstep(10.85, 11.35, wp.y) * smoothstep(0.25, 0.65, cWN.y);

  // Subtle vertical normal response (our baked high slices already capture upward bounce,
  // so only gentle micro-shading is needed for walls vs floors vs ceilings)
  float dirWeight = mix(0.88, 1.0, smoothstep(-0.85, 0.25, cWN.y));

  return volIrr * (uCampusVolIntensity * inX * inZ * roofMask * dirWeight);
}
`;

const VOL_FRAG_INJECT = /* glsl */ `
#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse )
  irradiance += evalCampusLightVolume(vCampusWorldPos, vCampusWorldNormal);
#endif
`;

const GLASS_FRAG_PARS = /* glsl */ `
uniform float uGlassBaseAlpha;
uniform float uGlassGrazingAlpha;
uniform float uGlassSpecBoost;
`;

const GLASS_FRAG_INJECT = /* glsl */ `
{
  vec3 gN = normalize( vNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );
  vec3 gV = normalize( vViewPosition );
  float ndotv = clamp( abs( dot( gN, gV ) ), 0.0, 1.0 );
  // Physical Schlick Fresnel (glass IOR ~1.52): crystal clear straight-on, crisp reflection at grazing angles
  float fresnel = pow( 1.0 - ndotv, 4.0 );
  float specLum = max( reflectedLight.indirectSpecular.r, max( reflectedLight.indirectSpecular.g, reflectedLight.indirectSpecular.b ) );
  // Keep specular highlights crisp and un-washed by alpha while keeping direct view-through clear
  outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * uGlassSpecBoost;
  diffuseColor.a = clamp( mix( uGlassBaseAlpha, uGlassGrazingAlpha, fresnel ) + specLum * 0.22, 0.06, 0.62 );
}
#include <opaque_fragment>
`;

/**
 * WebGL2 Whole-Map Bidirectional Light-Volume + Physically-Based Architectural Glass System.
 *
 * - Injects the 6-slice Cycles-baked night light volume cleanly into Three.js 0.172
 *   MeshStandardMaterial PBR indirect diffuse via `onBeforeCompile` (works seamlessly across
 *   static architecture, furniture, animated doors, and SkinnedMesh YSM characters).
 * - Upgrades architectural glass (`Mat_glass_window`, `Mat_door_glass`) with zero fake emissive,
 *   real-time PMREM sky reflections, and view-dependent Schlick Fresnel opacity so windows stay
 *   crystal clear when looking out at night while reflecting the sky cleanly at grazing angles.
 */
export class CampusLightmapSystem {
  private readonly loader = new THREE.TextureLoader();
  private readonly textures: THREE.Texture[] = [];
  private readonly fallbackTex: THREE.DataTexture;
  private readonly patchedVolumeMats = new WeakSet<THREE.Material>();
  private readonly patchedGlassMats = new WeakSet<THREE.Material>();
  private readonly glassMaterials: THREE.MeshStandardMaterial[] = [];

  private readonly volUniforms: SharedVolumeUniforms;
  private readonly glassUniforms: SharedGlassUniforms = {
    uGlassBaseAlpha: { value: 0.11 },
    uGlassGrazingAlpha: { value: 0.44 },
    uGlassSpecBoost: { value: 1.55 },
  };

  private intensityMultiplier = 2.0 * Math.PI;
  private currentNightFactor = 0;
  private ready = false;
  private disposed = false;
  private preloadPromise: Promise<boolean> | null = null;

  constructor() {
    this.fallbackTex = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.fallbackTex.colorSpace = THREE.SRGBColorSpace;
    this.fallbackTex.flipY = false;
    this.fallbackTex.minFilter = THREE.LinearFilter;
    this.fallbackTex.magFilter = THREE.LinearFilter;
    this.fallbackTex.generateMipmaps = false;
    this.fallbackTex.needsUpdate = true;

    this.volUniforms = {
      uCampusVol1f: { value: this.fallbackTex },
      uCampusVol2f: { value: this.fallbackTex },
      uCampusVol3f: { value: this.fallbackTex },
      uCampusVolIntensity: { value: 0 },
      uCampusVolBounds: { value: new THREE.Vector4(315.0, 187.5, 2048.0, 1024.0) },
      uCampusVolSlices12: { value: new THREE.Vector4(0.85, 1.65, 4.45, 1.65) },
      uCampusVolSlices3R: { value: new THREE.Vector4(8.05, 1.65, 3.85, 7.45) },
    };
  }

  isReady(): boolean {
    return this.ready;
  }

  private isGlassMaterial(mat: THREE.MeshStandardMaterial): boolean {
    const n = (mat.name || "").toLowerCase();
    if (n.includes("frosted") || n.includes("lamp_milk_glass")) return false;
    return n.includes("glass_window") || n.includes("door_glass");
  }

  private shouldAttachVolume(mat: THREE.Material | null | undefined): mat is THREE.MeshStandardMaterial {
    if (!mat || this.patchedVolumeMats.has(mat)) return false;
    if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return false;
    const std = mat as THREE.MeshStandardMaterial;
    const n = (std.name || "").toLowerCase();
    if (
      n.includes("lamp_milk_glass") ||
      n.includes("glass_window") ||
      n.includes("door_glass") ||
      n.includes("ocean") ||
      (std.transparent && std.opacity < 0.55)
    ) {
      return false;
    }
    return true;
  }

  private patchVolumeMaterial(mat: THREE.MeshStandardMaterial): void {
    if (this.patchedVolumeMats.has(mat)) return;
    this.patchedVolumeMats.add(mat);

    const prevCompile = mat.onBeforeCompile;
    const uniforms = this.volUniforms;

    mat.customProgramCacheKey = () => "campus_lightvol_hemi_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile.call(mat, shader, renderer);

      shader.uniforms.uCampusVol1f = uniforms.uCampusVol1f;
      shader.uniforms.uCampusVol2f = uniforms.uCampusVol2f;
      shader.uniforms.uCampusVol3f = uniforms.uCampusVol3f;
      shader.uniforms.uCampusVolIntensity = uniforms.uCampusVolIntensity;
      shader.uniforms.uCampusVolBounds = uniforms.uCampusVolBounds;
      shader.uniforms.uCampusVolSlices12 = uniforms.uCampusVolSlices12;
      shader.uniforms.uCampusVolSlices3R = uniforms.uCampusVolSlices3R;

      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${VOL_VERT_PARS}`)
        .replace("#include <worldpos_vertex>", VOL_VERT_BODY);

      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${VOL_FRAG_PARS}`)
        .replace("#include <lights_fragment_maps>", VOL_FRAG_INJECT);
    };
    mat.needsUpdate = true;
  }

  private patchGlassMaterial(mat: THREE.MeshStandardMaterial): void {
    if (this.patchedGlassMats.has(mat)) return;
    this.patchedGlassMats.add(mat);

    // Clear, physically neutral vintage architectural glass — ZERO fake yellow emissive!
    mat.color.setHex(0xc6dce8);
    mat.emissive.setHex(0x000000);
    mat.emissiveIntensity = 0;
    mat.roughness = 0.05;
    mat.metalness = 0.02;
    mat.transparent = true;
    mat.opacity = 0.14;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.envMapIntensity = 1.2;

    const prevCompile = mat.onBeforeCompile;
    const gUniforms = this.glassUniforms;
    mat.customProgramCacheKey = () => "campus_glass_fresnel_v1";
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile.call(mat, shader, renderer);

      shader.uniforms.uGlassBaseAlpha = gUniforms.uGlassBaseAlpha;
      shader.uniforms.uGlassGrazingAlpha = gUniforms.uGlassGrazingAlpha;
      shader.uniforms.uGlassSpecBoost = gUniforms.uGlassSpecBoost;

      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${GLASS_FRAG_PARS}`)
        .replace("#include <opaque_fragment>", GLASS_FRAG_INJECT);
    };
    mat.needsUpdate = true;
    this.glassMaterials.push(mat);
  }

  /**
   * Attaches baked light-volume sampling to all opaque PBR materials in `root`
   * and upgrades architectural glass materials to crisp Fresnel-reflective clear glass.
   */
  attachToObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (this.isGlassMaterial(std)) {
          this.patchGlassMaterial(std);
        } else if (this.shouldAttachVolume(std)) {
          this.patchVolumeMaterial(std);
        }
      }
    });
  }

  preloadVolumes(): Promise<boolean> {
    if (this.preloadPromise) return this.preloadPromise;
    this.preloadPromise = this.loadVolumesInternal();
    return this.preloadPromise;
  }

  private async loadVolumesInternal(): Promise<boolean> {
    let manifest: LightVolumeManifest;
    try {
      const res = await fetch(`/assets/lightmaps/manifest.json?v=${Date.now()}`);
      if (!res.ok) {
        console.warn("[CampusLightVol] manifest.json not found; using dynamic fallback.");
        return false;
      }
      manifest = (await res.json()) as LightVolumeManifest;
    } catch (err) {
      console.warn("[CampusLightVol] Failed to fetch manifest:", err);
      return false;
    }
    if (this.disposed) return false;

    const vols = manifest.volumes;
    if (!vols?.["1f"] || !vols["2f"] || !vols["3f"]) {
      console.warn("[CampusLightVol] Manifest missing 1f/2f/3f entries.");
      return false;
    }

    this.intensityMultiplier =
      manifest.threeIntensityMultiplier || (manifest.hdrScale || 2.0) * Math.PI;
    this.volUniforms.uCampusVolBounds.value.set(
      manifest.worldWidth || 315.0,
      manifest.worldDepth || 187.5,
      manifest.sliceWidth || 2048.0,
      manifest.sliceHeight || 1024.0,
    );

    const f1 = vols["1f"];
    const f2 = vols["2f"];
    const f3 = vols["3f"];
    const baseY = manifest.floorBaseY || [0.3, 3.9, 7.5];
    const slab12 = baseY[1] - 0.08;
    const slab23 = baseY[2] - 0.08;

    this.volUniforms.uCampusVolSlices12.value.set(
      f1.lowZ,
      Math.max(0.5, f1.highZ - f1.lowZ),
      f2.lowZ,
      Math.max(0.5, f2.highZ - f2.lowZ),
    );
    this.volUniforms.uCampusVolSlices3R.value.set(
      f3.lowZ,
      Math.max(0.5, f3.highZ - f3.lowZ),
      slab12,
      slab23,
    );

    const ver = encodeURIComponent(manifest.version || "1");
    const loadOne = async (url: string): Promise<THREE.Texture> => {
      const tex = await this.loader.loadAsync(`${url}?v=${ver}`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    };

    try {
      const [t1, t2, t3] = await Promise.all([
        loadOne(f1.url),
        loadOne(f2.url),
        loadOne(f3.url),
      ]);
      if (this.disposed) {
        t1.dispose();
        t2.dispose();
        t3.dispose();
        return false;
      }
      this.textures.push(t1, t2, t3);
      this.volUniforms.uCampusVol1f.value = t1;
      this.volUniforms.uCampusVol2f.value = t2;
      this.volUniforms.uCampusVol3f.value = t3;
      this.ready = true;
      this.setNightFactor(this.currentNightFactor);
      return true;
    } catch (err) {
      console.warn("[CampusLightVol] Failed to load volume textures:", err);
      return false;
    }
  }

  /**
   * Updates baked night light intensity and physical glass reflection strength for the current time of day.
   */
  setNightFactor(nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    this.currentNightFactor = nf;
    // Slight 0.92 artistic calibration keeps warm Taisho rooms cozy without blowing out lime-plaster walls
    this.volUniforms.uCampusVolIntensity.value = this.ready
      ? nf * this.intensityMultiplier * 0.92
      : 0;

    // Glass stays even clearer straight-on at night (0.09) so outdoor starry sky & lit interiors read cleanly,
    // while grazing Fresnel reflection softens naturally with the darker night sky.
    this.glassUniforms.uGlassBaseAlpha.value = 0.13 - 0.04 * nf;
    this.glassUniforms.uGlassGrazingAlpha.value = 0.46 - 0.10 * nf;
    this.glassUniforms.uGlassSpecBoost.value = 1.65 - 0.35 * nf;

    const envInt = 1.35 - 0.55 * nf;
    for (let i = 0; i < this.glassMaterials.length; i++) {
      this.glassMaterials[i].envMapIntensity = envInt;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.fallbackTex.dispose();
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;
  }
}
