import * as THREE from "three";

import type { CampusMeta } from "../types";
import type { CampusNavigation } from "./collision";

export const INST_KIND_INDOOR_FURN = 0;
export const INST_KIND_INDOOR_LAMP = 1;
export const INST_KIND_OUTDOOR_TREE = 2;
export const INST_KIND_DOOR = 3;
export const INST_KIND_OUTDOOR_PROP = 4;

export type InstanceKind = 0 | 1 | 2 | 3 | 4;

export const CHUNK_KIND_INTERIOR_DETAIL = 0;
export const CHUNK_KIND_SHELL = 1;
export const CHUNK_KIND_SITE = 2;

export type StaticChunkKind = 0 | 1 | 2;

export interface InstancedPoolRegistration {
  name: string;
  mesh: THREE.InstancedMesh;
  kind: InstanceKind;
  castShadow: boolean;
  /** Initial world matrices, one 16-float slice per instance */
  matrices: Float32Array;
  /** World-space bounding spheres per instance */
  cx: Float32Array;
  cy: Float32Array;
  cz: Float32Array;
  radius: Float32Array;
  /** Floor index: 1, 2, 3 for MainBuilding floors; 0 for outdoor/shared */
  floor: Uint8Array;
  /** Whether this pool is dynamically animated (e.g. swinging doors) */
  dynamic?: boolean;
  /** Optional per-instance RGB colors (3 floats per instance) for InstancedMesh.instanceColor */
  colors?: Float32Array;
}

export interface StaticChunkRegistration {
  name: string;
  mesh: THREE.Mesh;
  kind: StaticChunkKind;
  floor: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  castShadow: boolean;
  triangles: number;
}

interface InternalPool {
  id: number;
  name: string;
  mesh: THREE.InstancedMesh;
  lod1Mesh: THREE.InstancedMesh | null;
  lod1TrisPerInstance: number;
  lod1DistSq: number;
  kind: InstanceKind;
  castShadow: boolean;
  capacity: number;
  trianglesPerInstance: number;
  matrices: Float32Array;
  cx: Float32Array;
  cy: Float32Array;
  cz: Float32Array;
  radius: Float32Array;
  floor: Uint8Array;
  gridC: Int16Array;
  gridR: Int16Array;
  nearVerticalVoid: Uint8Array;
  colors: Float32Array | null;
  visibleCount: number;
  lod1VisibleCount: number;
  lastVisCount: number;
  lastVisHash: number;
  lastLod1Count: number;
  lastLod1Hash: number;
}

interface InternalChunk {
  name: string;
  mesh: THREE.Mesh;
  kind: StaticChunkKind;
  floor: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  castShadow: boolean;
  triangles: number;
  visible: boolean;
}

export interface CullingStats {
  totalInstances: number;
  visibleInstances: number;
  instancedPoolCount: number;
  activeInstancedPools: number;
  totalStaticChunks: number;
  visibleStaticChunks: number;
  totalTrackedTris: number;
  visibleTrackedTris: number;
  culledRatio: number;
  lastCullMs: number;
}

/**
 * Classifies a mesh / asset name into an architectural floor (0 = outdoor/rooftop/whole, 1/2/3 = MainBuilding floor).
 */
export function inferFloorFromNameAndY(name: string, worldY: number): number {
  const n = name.toLowerCase();
  if (
    n.includes("site_") ||
    n.includes("tree") ||
    n.includes("sakura") ||
    n.includes("pine") ||
    n.includes("zelkova") ||
    n.includes("standalone_") ||
    n.includes("outdoor") ||
    n.includes("roof") ||
    n.includes("rooftop") ||
    n.includes("terrace") ||
    n.includes("_4f") ||
    n.includes("4f_") ||
    n.includes("ocean") ||
    n.includes("terrain") ||
    n.includes("harbor")
  ) {
    return 0;
  }
  if (n.includes("_1f") || n.includes("1f_")) return 1;
  if (n.includes("_2f") || n.includes("2f_")) return 2;
  if (n.includes("_3f") || n.includes("3f_")) return 3;
  if (worldY >= 11.05) return 0;
  if (worldY >= 7.1) return 3;
  if (worldY >= 3.5) return 2;
  if (worldY >= -0.2) return 1;
  return 0;
}

/**
 * Classifies a pooled asset into an occlusion/distance culling category.
 */
export function classifyInstanceKind(
  assetName: string,
  materialName: string,
  worldY: number,
  isIndoors: boolean,
): InstanceKind {
  const a = assetName.toLowerCase();
  const m = materialName.toLowerCase();

  if (
    a.includes("tree") ||
    a.includes("pine") ||
    a.includes("zelkova") ||
    a.includes("sakura_canopy") ||
    a.includes("sakura_blossom") ||
    m.includes("foliage") ||
    m.includes("bark") ||
    m.includes("leaf") ||
    m.includes("blossom") ||
    m.includes("sakura_petal") ||
    m.includes("pine")
  ) {
    return INST_KIND_OUTDOOR_TREE;
  }
  if (a.includes("lamp") || a.includes("pendant") || m.includes("lamp_milk_glass")) {
    return isIndoors || worldY > 1.8 ? INST_KIND_INDOOR_LAMP : INST_KIND_OUTDOOR_PROP;
  }
  if (a.includes("door")) {
    return INST_KIND_DOOR;
  }
  if (
    a.includes("desk") ||
    a.includes("chair") ||
    a.includes("podium") ||
    a.includes("bookshelf") ||
    a.includes("labbench") ||
    a.includes("computer") ||
    a.includes("wcstall") ||
    a.includes("locker") ||
    a.includes("piano") ||
    a.includes("sofa") ||
    a.includes("table") ||
    a.includes("furn")
  ) {
    return isIndoors ? INST_KIND_INDOOR_FURN : INST_KIND_OUTDOOR_PROP;
  }
  return isIndoors ? INST_KIND_INDOOR_FURN : INST_KIND_OUTDOOR_PROP;
}

/**
 * Classifies a static architectural or site mesh into a chunk culling category.
 */
export function classifyStaticChunkKind(name: string): StaticChunkKind {
  const n = name.toLowerCase();
  if (n.includes("openingspartitions") || n.includes("partition") || n.includes("mullion")) {
    return CHUNK_KIND_INTERIOR_DETAIL;
  }
  if (
    n.includes("site_") ||
    n.includes("terrain") ||
    n.includes("ocean") ||
    n.includes("harbor") ||
    n.includes("road")
  ) {
    return CHUNK_KIND_SITE;
  }
  return CHUNK_KIND_SHELL;
}

function getGeometryTriangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

interface ChunkBucket {
  indices: number[];
  vertMap: Map<number, number>;
  verts: number[];
}

function createTypedArrayLike(src: THREE.TypedArray, length: number): THREE.TypedArray {
  const Ctor = src.constructor as new (len: number) => THREE.TypedArray;
  return new Ctor(length);
}

/**
 * Splits a large static mesh (such as whole-floor 60k-tri OpeningsPartitions, SlabsWalls,
 * Site_Surrounding_Town_Harbor, or Site_Ground_Roads) into compact spatial cells so frustum
 * and floor-slab occlusion culling can discard off-screen triangles cleanly with zero visual seams.
 *
 * Preserves every vertex attribute (position, normal, uv, uv1, color, tangent) and splits
 * multi-material meshes cleanly per material group so every chunk has a single material.
 */
export function spatialChunkStaticMesh(
  mesh: THREE.Mesh,
  rootName: string,
  cellSize: number,
  minTrisToSplit = 1500,
): THREE.Mesh[] | null {
  const geo = mesh.geometry;
  const posAttr = geo?.getAttribute("position");
  if (!geo || !posAttr) return null;

  const totalTris = getGeometryTriangles(geo);
  if (totalTris < minTrisToSplit) return null;

  mesh.updateWorldMatrix(true, false);
  if (!geo.boundingBox) geo.computeBoundingBox();
  if (!geo.boundingBox) return null;

  const worldBox = geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  const spanX = worldBox.max.x - worldBox.min.x;
  const spanZ = worldBox.max.z - worldBox.min.z;
  if (Math.max(spanX, spanZ) <= cellSize * 1.25) {
    return null;
  }

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const groups =
    geo.groups && geo.groups.length > 0
      ? geo.groups
      : [{ start: 0, count: geo.index ? geo.index.count : posAttr.count, materialIndex: 0 }];

  const indexArr = geo.index ? geo.index.array : null;
  const attrNames = Object.keys(geo.attributes);
  const srcAttrs = attrNames.map((k) => ({
    name: k,
    attr: geo.attributes[k] as THREE.BufferAttribute,
  }));

  const m = mesh.matrixWorld.elements;
  const m0 = m[0],
    m1 = m[1],
    m2 = m[2];
  const m4 = m[4],
    m5 = m[5],
    m6 = m[6];
  const m8 = m[8],
    m9 = m[9],
    m10 = m[10];
  const m12 = m[12],
    m13 = m[13],
    m14 = m[14];

  const posArr = posAttr.array as Float32Array;
  const posStride = posAttr.itemSize;

  const worldPos = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();
  mesh.matrixWorld.decompose(worldPos, worldQuat, worldScale);

  const invCell = 1 / cellSize;
  const outMeshes: THREE.Mesh[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const grp = groups[gIdx];
    const mat = materials[grp.materialIndex ?? 0] ?? materials[0];
    if (!mat) continue;

    const buckets = new Map<string, ChunkBucket>();
    const start = grp.start;
    const end = Math.min(start + grp.count, indexArr ? indexArr.length : posAttr.count);
    const groupTris = Math.floor((end - start) / 3);
    const splitThisGroup = groupTris >= minTrisToSplit;

    for (let i = start; i + 2 < end; i += 3) {
      const i0 = indexArr ? indexArr[i] : i;
      const i1 = indexArr ? indexArr[i + 1] : i + 1;
      const i2 = indexArr ? indexArr[i + 2] : i + 2;

      let key = "all";
      if (splitThisGroup) {
        const p0 = i0 * posStride;
        const p1 = i1 * posStride;
        const p2 = i2 * posStride;

        const lx = (posArr[p0] + posArr[p1] + posArr[p2]) * (1 / 3);
        const ly = (posArr[p0 + 1] + posArr[p1 + 1] + posArr[p2 + 1]) * (1 / 3);
        const lz = (posArr[p0 + 2] + posArr[p1 + 2] + posArr[p2 + 2]) * (1 / 3);

        const wx = m0 * lx + m4 * ly + m8 * lz + m12;
        const wz = m2 * lx + m6 * ly + m10 * lz + m14;

        const gx = Math.floor(wx * invCell);
        const gz = Math.floor(wz * invCell);
        key = `${gx},${gz}`;
      }

      let b = buckets.get(key);
      if (!b) {
        b = { indices: [], vertMap: new Map(), verts: [] };
        buckets.set(key, b);
      }

      const mapVert = (origIdx: number): number => {
        let nv = b!.vertMap.get(origIdx);
        if (nv === undefined) {
          nv = b!.verts.length;
          b!.vertMap.set(origIdx, nv);
          b!.verts.push(origIdx);
        }
        return nv;
      };

      b.indices.push(mapVert(i0), mapVert(i1), mapVert(i2));
    }

    let cIdx = 0;
    for (const [, bucket] of buckets) {
      const vCount = bucket.verts.length;
      if (vCount === 0 || bucket.indices.length === 0) continue;

      const chunkGeo = new THREE.BufferGeometry();
      for (let a = 0; a < srcAttrs.length; a++) {
        const { name: attrName, attr } = srcAttrs[a];
        const itemSize = attr.itemSize;
        const srcData = attr.array as THREE.TypedArray;
        const dstData = createTypedArrayLike(srcData, vCount * itemSize);
        for (let v = 0; v < vCount; v++) {
          const orig = bucket.verts[v] * itemSize;
          const dst = v * itemSize;
          for (let k = 0; k < itemSize; k++) {
            dstData[dst + k] = srcData[orig + k];
          }
        }
        chunkGeo.setAttribute(
          attrName,
          new THREE.BufferAttribute(dstData, itemSize, attr.normalized),
        );
      }

      const idxArr =
        vCount <= 65535
          ? new Uint16Array(bucket.indices)
          : new Uint32Array(bucket.indices);
      chunkGeo.setIndex(new THREE.BufferAttribute(idxArr, 1));
      chunkGeo.computeBoundingBox();
      chunkGeo.computeBoundingSphere();

      const chunkMesh = new THREE.Mesh(chunkGeo, mat);
      chunkMesh.name = `${rootName}_c${gIdx}_${cIdx++}`;
      chunkMesh.position.copy(worldPos);
      chunkMesh.quaternion.copy(worldQuat);
      chunkMesh.scale.copy(worldScale);
      chunkMesh.updateMatrix();
      chunkMesh.matrixAutoUpdate = false;
      const matTransparent = Boolean(mat.transparent);
      const matIsLamp = (mat.name || "").toLowerCase().includes("lamp_milk_glass");
      chunkMesh.castShadow = mesh.castShadow && !matTransparent && !matIsLamp;
      chunkMesh.receiveShadow = mesh.receiveShadow && !matTransparent && !matIsLamp;
      // Driven directly by CampusVisibilityCuller for zero double-testing
      chunkMesh.frustumCulled = false;

      // Silence unused variable warning while keeping local->world transform exact
      void m1;
      void m5;
      void m9;
      void m13;

      outMeshes.push(chunkMesh);
    }
  }

  return outMeshes.length > 1 ? outMeshes : null;
}

/**
 * Rossignac-Borrel spatial vertex-clustering mesh simplifier for automatic LOD1
 * generation on high-poly instanced props (tree crowns, pendant lamp glass shades).
 * Preserves silhouette, smooth normals, and UVs in < 2ms with zero external deps.
 */
function buildClusteredLODGeometry(
  srcGeo: THREE.BufferGeometry,
  gridRes: number,
): THREE.BufferGeometry | null {
  const posAttr = srcGeo.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 24) return null;
  if (!srcGeo.boundingBox) srcGeo.computeBoundingBox();
  const bb = srcGeo.boundingBox;
  if (!bb) return null;

  const minX = bb.min.x;
  const minY = bb.min.y;
  const minZ = bb.min.z;
  const sizeX = Math.max(1e-4, bb.max.x - minX);
  const sizeY = Math.max(1e-4, bb.max.y - minY);
  const sizeZ = Math.max(1e-4, bb.max.z - minZ);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ);
  const invStep = gridRes / maxSpan;

  const normAttr = srcGeo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const uvAttr = srcGeo.getAttribute("uv") as THREE.BufferAttribute | undefined;

  const vertCount = posAttr.count;
  const vertToCluster = new Int32Array(vertCount);
  const cellToCluster = new Map<number, number>();
  const accPos: number[] = [];
  const accNorm: number[] = [];
  const accUv: number[] = [];
  const accCount: number[] = [];

  for (let i = 0; i < vertCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ix = Math.min(1023, Math.max(0, Math.floor((x - minX) * invStep)));
    const iy = Math.min(1023, Math.max(0, Math.floor((y - minY) * invStep)));
    const iz = Math.min(1023, Math.max(0, Math.floor((z - minZ) * invStep)));
    const key = ix + (iy << 10) + (iz << 20);

    let cid = cellToCluster.get(key);
    if (cid === undefined) {
      cid = accCount.length;
      cellToCluster.set(key, cid);
      accPos.push(x, y, z);
      if (normAttr) accNorm.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      if (uvAttr) accUv.push(uvAttr.getX(i), uvAttr.getY(i));
      accCount.push(1);
    } else {
      const b3 = cid * 3;
      accPos[b3] += x;
      accPos[b3 + 1] += y;
      accPos[b3 + 2] += z;
      if (normAttr) {
        accNorm[b3] += normAttr.getX(i);
        accNorm[b3 + 1] += normAttr.getY(i);
        accNorm[b3 + 2] += normAttr.getZ(i);
      }
      if (uvAttr) {
        const b2 = cid * 2;
        accUv[b2] += uvAttr.getX(i);
        accUv[b2 + 1] += uvAttr.getY(i);
      }
      accCount[cid]++;
    }
    vertToCluster[i] = cid;
  }

  const cCount = accCount.length;
  if (cCount < 4) return null;

  const outPos = new Float32Array(cCount * 3);
  const outNorm = normAttr ? new Float32Array(cCount * 3) : null;
  const outUv = uvAttr ? new Float32Array(cCount * 2) : null;

  for (let c = 0; c < cCount; c++) {
    const inv = 1 / accCount[c];
    const b3 = c * 3;
    outPos[b3] = accPos[b3] * inv;
    outPos[b3 + 1] = accPos[b3 + 1] * inv;
    outPos[b3 + 2] = accPos[b3 + 2] * inv;
    if (outNorm) {
      const nx = accNorm[b3];
      const ny = accNorm[b3 + 1];
      const nz = accNorm[b3 + 2];
      const nLen = Math.hypot(nx, ny, nz) || 1;
      outNorm[b3] = nx / nLen;
      outNorm[b3 + 1] = ny / nLen;
      outNorm[b3 + 2] = nz / nLen;
    }
    if (outUv) {
      const b2 = c * 2;
      outUv[b2] = accUv[b2] * inv;
      outUv[b2 + 1] = accUv[b2 + 1] * inv;
    }
  }

  const indexArr = srcGeo.index ? srcGeo.index.array : null;
  const totalIdx = indexArr ? indexArr.length : vertCount;
  const outIndices: number[] = [];
  const seenTris = new Set<string>();

  for (let i = 0; i + 2 < totalIdx; i += 3) {
    const c0 = vertToCluster[indexArr ? indexArr[i] : i];
    const c1 = vertToCluster[indexArr ? indexArr[i + 1] : i + 1];
    const c2 = vertToCluster[indexArr ? indexArr[i + 2] : i + 2];
    if (c0 === c1 || c1 === c2 || c2 === c0) continue;

    // Canonical winding-preserving duplicate key
    let a = c0,
      b = c1,
      c = c2;
    if (b < a && b < c) {
      a = c1;
      b = c2;
      c = c0;
    } else if (c < a && c < b) {
      a = c2;
      b = c0;
      c = c1;
    }
    const triKey = `${a},${b},${c}`;
    if (seenTris.has(triKey)) continue;
    seenTris.add(triKey);
    outIndices.push(c0, c1, c2);
  }

  if (outIndices.length < 12) return null;

  const lodGeo = new THREE.BufferGeometry();
  lodGeo.name = `${srcGeo.name}_LOD1`;
  lodGeo.setAttribute("position", new THREE.BufferAttribute(outPos, 3));
  if (outNorm) lodGeo.setAttribute("normal", new THREE.BufferAttribute(outNorm, 3));
  if (outUv) lodGeo.setAttribute("uv", new THREE.BufferAttribute(outUv, 2));
  lodGeo.setIndex(
    cCount <= 65535
      ? new THREE.BufferAttribute(new Uint16Array(outIndices), 1)
      : new THREE.BufferAttribute(new Uint32Array(outIndices), 1),
  );
  if (!outNorm) lodGeo.computeVertexNormals();
  lodGeo.computeBoundingBox();
  lodGeo.computeBoundingSphere();
  return lodGeo;
}

/**
 * Multi-Layer Real-Time Visibility & Occlusion Culling System for Chitosei Sakura Campus.
 *
 * Combines 4 zero-artifact visibility layers:
 *   1. Exact 6-plane camera frustum culling (per-instance & per-spatial-static-chunk)
 *      with an automatic shadow-caster guard when the sun shadow map is dirty.
 *   2. Architectural 2D Floorplan Grid DDA Occlusion: uses the exact 1.5m campus_meta
 *      room/corridor grid to cull indoor furniture, lamps, doors, and distant opposite-wing
 *      trees hidden behind >=2 solid opaque room walls.
 *   3. Vertical Concrete Slab Occlusion: culls off-floor interior props/window mullions
 *      when indoors, while strictly preserving Atrium, stairwell, and courtyard-across-wing
 *      window sightlines.
 *   4. Outdoor-to-Deep-Interior & Micro-Detail Distance Culling + Dynamic GPU InstancedMesh
 *      compaction (writes ONLY visible matrices into `instanceMatrix` and sets `visible = count > 0`
 *      for WebGPU compatibility).
 */
const FRUSTUM_PAD = 1.25;
const CAM_POS_HYSTERESIS_SQ = 0.0025; // 5cm squared
const CAM_ROT_HYSTERESIS_RAD = 0.003; // ~0.17 deg
const FNV1A_OFFSET_BASIS = 2166136261 | 0;
const FNV1A_PRIME = 16777619;

export class CampusVisibilityCuller {
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly cellM: number;
  private readonly invCellM: number;

  /**
   * Encoded per-floor architectural zone grid:
   *   0 = OUTDOOR / COURTYARD / OPEN AIR
   *   1 = CORRIDOR / STAIR / ATRIUM / SKYBRIDGE (open indoor circulation)
   *   >= 2 = OPAQUE ROOM (roomId + 1)
   */
  private readonly zoneGrids = new Map<number, Uint8Array>();
  /** Stairwell + central atrium 2D bounding boxes (world X, Z) where floors see each other */
  private readonly verticalVoids: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  /** Open standalone venue footprints (canteen, museum, observatory, gym_1, rooftop_terrace) excluded from MainBuilding grid snapping */
  private readonly openStandaloneRects: Array<{
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    floors: number[];
  }> = [];

  private readonly pools: InternalPool[] = [];
  private readonly chunks: InternalChunk[] = [];

  private readonly frustumPlanes = new Float32Array(24);
  private readonly projScreenMat = new THREE.Matrix4();
  private readonly lastCamPos = new THREE.Vector3();
  private readonly lastCamQuat = new THREE.Quaternion();
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpCamQuat = new THREE.Quaternion();
  private lastProj0 = 0;
  private lastProj5 = 0;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;
  private lastShadowHalfSize = -1;
  private hasLastCam = false;

  /** Pre-allocated scratch index buffers resized to max pool capacity for zero per-frame GC */
  private tmpVisIdx = new Int32Array(0);
  private tmpLod1Idx = new Int32Array(0);

  private lastPlayerFloor = -1;
  private lastIsIndoors = false;
  private lastMap3D = false;
  private lastShadowActive = false;
  private dirty = true;

  private totalInstances = 0;
  private totalTrackedTris = 0;

  readonly stats: CullingStats = {
    totalInstances: 0,
    visibleInstances: 0,
    instancedPoolCount: 0,
    activeInstancedPools: 0,
    totalStaticChunks: 0,
    visibleStaticChunks: 0,
    totalTrackedTris: 0,
    visibleTrackedTris: 0,
    culledRatio: 0,
    lastCullMs: 0,
  };

  constructor(meta: CampusMeta, nav: CampusNavigation) {
    const data = nav.getVisibilityGridData();
    this.gridW = data.gridW;
    this.gridH = data.gridH;
    this.cellM = data.cellM;
    this.invCellM = 1 / this.cellM;

    const ct = meta.cell_types;
    for (const fl of [1, 2, 3]) {
      const cidGrid = data.grids.get(fl);
      const ridGrid = data.roomIdGrids.get(fl);
      const zone = new Uint8Array(this.gridW * this.gridH);
      if (cidGrid && ridGrid) {
        for (let i = 0; i < zone.length; i++) {
          const rid = ridGrid[i];
          if (rid > 0) {
            zone[i] = Math.min(255, rid + 1);
          } else {
            const c = cidGrid[i];
            if (
              c === ct.corridor ||
              c === ct.stair ||
              (ct.atrium !== undefined && c === ct.atrium) ||
              (ct.skybridge !== undefined && c === ct.skybridge)
            ) {
              zone[i] = 1;
            } else {
              zone[i] = 0;
            }
          }
        }
      }
      this.zoneGrids.set(fl, zone);
    }

    // Collect vertical sightline openings: all staircases + atrium cells (padded by 7m)
    const pad = 7.0;
    for (const st of meta.stairs || []) {
      this.verticalVoids.push({
        minX: st.minX - pad,
        maxX: st.maxX + pad,
        minZ: st.minZ - pad,
        maxZ: st.maxZ + pad,
      });
    }

    // Detect central Atrium bbox from 2F/3F atrium cells if present
    if (ct.atrium !== undefined) {
      const g2 = data.grids.get(2);
      if (g2) {
        let minC = this.gridW,
          maxC = -1,
          minR = this.gridH,
          maxR = -1;
        for (let r = 0; r < this.gridH; r++) {
          for (let c = 0; c < this.gridW; c++) {
            if (g2[r * this.gridW + c] === ct.atrium) {
              if (c < minC) minC = c;
              if (c > maxC) maxC = c;
              if (r < minR) minR = r;
              if (r > maxR) maxR = r;
            }
          }
        }
        if (maxC >= minC) {
          // row = floor(gridH + z / cellM)  <=>  z = -(gridH - row) * cellM
          this.verticalVoids.push({
            minX: minC * this.cellM - pad,
            maxX: (maxC + 1) * this.cellM + pad,
            minZ: -(this.gridH - minR) * this.cellM - pad,
            maxZ: -(this.gridH - maxR - 1) * this.cellM + pad,
          });
        }
      }
    }

    if (meta.open_standalone_bounds) {
      for (const z of Object.values(meta.open_standalone_bounds)) {
        if (!z) continue;
        this.openStandaloneRects.push({
          minX: z.minX,
          maxX: z.maxX,
          minZ: z.minZ,
          maxZ: z.maxZ,
          floors: z.floors && z.floors.length > 0 ? z.floors : [1],
        });
      }
    }
  }

  private isInOpenStandalone(x: number, z: number, fl: number): boolean {
    for (let i = 0; i < this.openStandaloneRects.length; i++) {
      const b = this.openStandaloneRects[i];
      if (
        x >= b.minX &&
        x <= b.maxX &&
        z >= b.minZ &&
        z <= b.maxZ &&
        b.floors.includes(fl)
      ) {
        return true;
      }
    }
    return false;
  }

  private isNearVerticalVoid(x: number, z: number): boolean {
    for (let i = 0; i < this.verticalVoids.length; i++) {
      const b = this.verticalVoids[i];
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        return true;
      }
    }
    return false;
  }

  private clampCol(x: number): number {
    const c = Math.floor(x * this.invCellM);
    return c < 0 ? 0 : c >= this.gridW ? this.gridW - 1 : c;
  }

  private clampRow(z: number): number {
    // Matches CampusNavigation.worldToCell: row = floor(gridH - (-z) / cellM)
    const r = Math.floor(this.gridH + z * this.invCellM);
    return r < 0 ? 0 : r >= this.gridH ? this.gridH - 1 : r;
  }

  registerInstancedPool(reg: InstancedPoolRegistration): number {
    const capacity = reg.cx.length;
    const trisPerInst = getGeometryTriangles(reg.mesh.geometry);
    const gridC = new Int16Array(capacity);
    const gridR = new Int16Array(capacity);
    const nearVoid = new Uint8Array(capacity);

    for (let i = 0; i < capacity; i++) {
      let c = this.clampCol(reg.cx[i]);
      let r = this.clampRow(reg.cz[i]);
      // Snap wall-mounted indoor props/lamps whose bounding center sits slightly on an
      // exterior wall boundary (zone 0) into their adjacent indoor cell so occlusion
      // never misclassifies them as outdoors.
      const fl = reg.floor[i];
      if (fl >= 1 && fl <= 3 && !this.isInOpenStandalone(reg.cx[i], reg.cz[i], fl)) {
        const g = this.zoneGrids.get(fl);
        if (g && g[r * this.gridW + c] === 0) {
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          for (let d = 0; d < 4; d++) {
            const nc = c + dirs[d][0];
            const nr = r + dirs[d][1];
            if (nc >= 0 && nc < this.gridW && nr >= 0 && nr < this.gridH) {
              if (g[nr * this.gridW + nc] > 0) {
                c = nc;
                r = nr;
                break;
              }
            }
          }
        }
      }
      gridC[i] = c;
      gridR[i] = r;
      nearVoid[i] = this.isNearVerticalVoid(reg.cx[i], reg.cz[i]) ? 1 : 0;
    }

    if (capacity > this.tmpVisIdx.length) {
      this.tmpVisIdx = new Int32Array(capacity);
      this.tmpLod1Idx = new Int32Array(capacity);
    }

    // Three.js 0.187.0 WebGPURenderer + WebGLBackend native instancing:
    //  - InstancedMesh binds instanceMatrix via referenceAttribute('instanceMatrix', 'mat4')
    //    sized once to full `capacity` (instanceMatrix.array.byteLength), and RenderObject
    //    getDrawParameters() honors `mesh.count` directly on BOTH WebGPU and WebGL2.
    //  - We use StreamDrawUsage instead of DynamicDrawUsage because Three.js 0.187
    //    Attributes.update() unconditionally re-uploads DynamicDrawUsage attributes every
    //    frame even when needsUpdate is false; StreamDrawUsage uploads ONLY when version
    //    increments and honors partial clearUpdateRanges()/addUpdateRange() ranges.
    const srcGeo = reg.mesh.geometry;
    reg.mesh.count = capacity;
    reg.mesh.frustumCulled = false;
    reg.mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage);
    if (reg.mesh.instanceColor) {
      reg.mesh.instanceColor.setUsage(THREE.StreamDrawUsage);
    }

    // Automatic GPU-Instanced LOD1 for high-poly repeated assets (tree canopies >= 800 tris,
    // pendant lamp milk-glass shades >= 260 tris). Uses identical material & light volume.
    let lod1Mesh: THREE.InstancedMesh | null = null;
    let lod1TrisPerInstance = 0;
    let lod1DistSq = 0;

    if (
      reg.mesh.parent &&
      ((reg.kind === INST_KIND_OUTDOOR_TREE && trisPerInst >= 800) ||
        (reg.kind === INST_KIND_INDOOR_LAMP && trisPerInst >= 260))
    ) {
      const gridRes = reg.kind === INST_KIND_OUTDOOR_TREE ? 7 : 4;
      const rawLod1 = buildClusteredLODGeometry(srcGeo, gridRes);
      if (rawLod1) {
        const l1Tris = getGeometryTriangles(rawLod1);
        if (l1Tris > 0 && l1Tris < trisPerInst * 0.65) {
          lod1Mesh = new THREE.InstancedMesh(rawLod1, reg.mesh.material, capacity);
          lod1Mesh.name = `${reg.name}_LOD1`;
          lod1Mesh.count = 0;
          lod1Mesh.castShadow = reg.mesh.castShadow;
          lod1Mesh.receiveShadow = reg.mesh.receiveShadow;
          lod1Mesh.frustumCulled = false;
          lod1Mesh.visible = false;
          lod1Mesh.matrixAutoUpdate = false;
          lod1Mesh.updateMatrix();
          lod1Mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage);
          if (reg.colors) {
            const tmpC = new THREE.Color(1, 1, 1);
            for (let i = 0; i < capacity; i++) lod1Mesh.setColorAt(i, tmpC);
            if (lod1Mesh.instanceColor) {
              lod1Mesh.instanceColor.setUsage(THREE.StreamDrawUsage);
            }
          }
          reg.mesh.parent.add(lod1Mesh);
          lod1TrisPerInstance = l1Tris;
          const switchDist = reg.kind === INST_KIND_OUTDOOR_TREE ? 46 : 16;
          lod1DistSq = switchDist * switchDist;
        } else {
          rawLod1.dispose();
        }
      }
    }

    const id = this.pools.length;
    this.pools.push({
      id,
      name: reg.name,
      mesh: reg.mesh,
      lod1Mesh,
      lod1TrisPerInstance,
      lod1DistSq,
      kind: reg.kind,
      castShadow: reg.castShadow,
      capacity,
      trianglesPerInstance: trisPerInst,
      matrices: reg.matrices,
      cx: reg.cx,
      cy: reg.cy,
      cz: reg.cz,
      radius: reg.radius,
      floor: reg.floor,
      gridC,
      gridR,
      nearVerticalVoid: nearVoid,
      colors: reg.colors ?? null,
      visibleCount: capacity,
      lod1VisibleCount: 0,
      lastVisCount: -1,
      lastVisHash: -1,
      lastLod1Count: -1,
      lastLod1Hash: -1,
    });

    this.totalInstances += capacity;
    this.totalTrackedTris += capacity * trisPerInst;
    this.stats.totalInstances = this.totalInstances;
    this.stats.instancedPoolCount += lod1Mesh ? 2 : 1;
    this.stats.totalTrackedTris = this.totalTrackedTris;
    this.dirty = true;
    return id;
  }

  registerStaticChunk(reg: StaticChunkRegistration): void {
    reg.mesh.frustumCulled = false;
    this.chunks.push({
      name: reg.name,
      mesh: reg.mesh,
      kind: reg.kind,
      floor: reg.floor,
      minX: reg.minX,
      minY: reg.minY,
      minZ: reg.minZ,
      maxX: reg.maxX,
      maxY: reg.maxY,
      maxZ: reg.maxZ,
      cx: reg.cx,
      cy: reg.cy,
      cz: reg.cz,
      radius: reg.radius,
      castShadow: reg.castShadow,
      triangles: reg.triangles,
      visible: true,
    });
    this.totalTrackedTris += reg.triangles;
    this.stats.totalStaticChunks = this.chunks.length;
    this.stats.totalTrackedTris = this.totalTrackedTris;
    this.dirty = true;
  }

  /**
   * Updates the world transform and sphere center of a single animated instance
   * (used by openable doors in interactables.ts without recreating buffers).
   */
  updateInstanceMatrix(
    poolId: number,
    slotIndex: number,
    mat4: THREE.Matrix4,
    cx?: number,
    cy?: number,
    cz?: number,
  ): void {
    const pool = this.pools[poolId];
    if (!pool || slotIndex < 0 || slotIndex >= pool.capacity) return;
    const base = slotIndex * 16;
    const e = mat4.elements;
    const dst = pool.matrices;
    for (let k = 0; k < 16; k++) dst[base + k] = e[k];
    if (cx !== undefined && cy !== undefined && cz !== undefined) {
      pool.cx[slotIndex] = cx;
      pool.cy[slotIndex] = cy;
      pool.cz[slotIndex] = cz;
      pool.gridC[slotIndex] = this.clampCol(cx);
      pool.gridR[slotIndex] = this.clampRow(cz);
    }
    pool.lastVisCount = -1;
    pool.lastLod1Count = -1;
    this.dirty = true;
  }

  markDirty(): void {
    this.dirty = true;
  }

  private extractFrustumPlanes(camera: THREE.Camera): void {
    this.projScreenMat.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    const me = this.projScreenMat.elements;
    const me0 = me[0],
      me1 = me[1],
      me2 = me[2],
      me3 = me[3];
    const me4 = me[4],
      me5 = me[5],
      me6 = me[6],
      me7 = me[7];
    const me8 = me[8],
      me9 = me[9],
      me10 = me[10],
      me11 = me[11];
    const me12 = me[12],
      me13 = me[13],
      me14 = me[14],
      me15 = me[15];

    const p = this.frustumPlanes;
    const setPlane = (idx: number, x: number, y: number, z: number, w: number) => {
      const invLen = 1 / (Math.hypot(x, y, z) || 1);
      p[idx] = x * invLen;
      p[idx + 1] = y * invLen;
      p[idx + 2] = z * invLen;
      p[idx + 3] = w * invLen;
    };

    // Left, Right, Bottom, Top, Near, Far
    setPlane(0, me3 + me0, me7 + me4, me11 + me8, me15 + me12);
    setPlane(4, me3 - me0, me7 - me4, me11 - me8, me15 - me12);
    setPlane(8, me3 + me1, me7 + me5, me11 + me9, me15 + me13);
    setPlane(12, me3 - me1, me7 - me5, me11 - me9, me15 - me13);
    setPlane(16, me3 + me2, me7 + me6, me11 + me10, me15 + me14);
    setPlane(20, me3 - me2, me7 - me6, me11 - me10, me15 - me14);
  }

  private sphereInFrustum(cx: number, cy: number, cz: number, r: number): boolean {
    const p = this.frustumPlanes;
    if (p[0] * cx + p[1] * cy + p[2] * cz + p[3] < -r) return false;
    if (p[4] * cx + p[5] * cy + p[6] * cz + p[7] < -r) return false;
    if (p[8] * cx + p[9] * cy + p[10] * cz + p[11] < -r) return false;
    if (p[12] * cx + p[13] * cy + p[14] * cz + p[15] < -r) return false;
    if (p[16] * cx + p[17] * cy + p[18] * cz + p[19] < -r) return false;
    if (p[20] * cx + p[21] * cy + p[22] * cz + p[23] < -r) return false;
    return true;
  }

  /**
   * Exact conservative 3D AABB vs 6-plane frustum test (positive-vertex / p-vertex test).
   * Guaranteed ZERO false negatives while culling thin walls/slabs/glass chunks far more
   * tightly than loose bounding spheres.
   */
  private boxInFrustum(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    pad = 0,
  ): boolean {
    const p = this.frustumPlanes;
    const x0 = minX - pad;
    const y0 = minY - pad;
    const z0 = minZ - pad;
    const x1 = maxX + pad;
    const y1 = maxY + pad;
    const z1 = maxZ + pad;
    for (let i = 0; i < 24; i += 4) {
      const a = p[i];
      const b = p[i + 1];
      const c = p[i + 2];
      const px = a >= 0 ? x1 : x0;
      const py = b >= 0 ? y1 : y0;
      const pz = c >= 0 ? z1 : z0;
      if (a * px + b * py + c * pz + p[i + 3] < 0) return false;
    }
    return true;
  }

  /**
   * Fast integer-step 2D architectural floorplan wall-occlusion ray marcher.
   * Distinguishes solid opaque room-to-room partitions (cost +2 -> immediate block)
   * from semi-open corridor/window room boundaries (cost +1).
   * Returns:
   *  -1  if ray enters OUTDOORS (`zone === 0`) when `stopOnOutdoor` is true
   *  >=0 accumulated wall-occlusion cost along the ray
   */
  private marchRooms(
    grid: Uint8Array,
    c0: number,
    r0: number,
    c1: number,
    r1: number,
    camZone: number,
    targetZone: number,
    stopOnOutdoor: boolean,
    maxCost: number,
  ): number {
    const dc = c1 - c0;
    const dr = r1 - r0;
    const steps = Math.max(Math.abs(dc), Math.abs(dr));
    if (steps <= 1) {
      return camZone >= 2 && targetZone >= 2 && camZone !== targetZone ? 2 : 0;
    }

    const stepC = dc / steps;
    const stepR = dr / steps;
    const gw = this.gridW;
    const gh = this.gridH;

    let cost = 0;
    let prevZone = camZone;
    for (let s = 1; s <= steps; s++) {
      const c = Math.round(c0 + stepC * s);
      const r = Math.round(r0 + stepR * s);
      if (c < 0 || c >= gw || r < 0 || r >= gh) {
        if (stopOnOutdoor) return -1;
        prevZone = 0;
        continue;
      }
      const z = grid[r * gw + c];
      if (z === prevZone) continue;

      if (z === 0) {
        if (stopOnOutdoor) return -1;
        // Leaving a room into outdoor air counts as exiting an enclosure
        if (prevZone >= 2 && prevZone !== camZone) {
          cost += 1;
        }
      } else if (z === 1) {
        // Crossing out of an intervening room into corridor
        if (prevZone >= 2 && prevZone !== camZone) {
          cost += 1;
        }
      } else {
        // Entering a room (z >= 2)
        if (prevZone >= 2 && prevZone !== z) {
          // Direct Room-to-Room boundary: SOLID OPAQUE partition wall!
          cost += 2;
        } else if (z !== camZone && z !== targetZone) {
          // Intervening room entered from corridor/outdoor
          cost += 1;
        } else if (z === targetZone && camZone >= 2 && targetZone !== camZone) {
          // Camera in Room A -> Corridor -> Room B across the hall
          cost += 1;
        }
      }
      prevZone = z;
      if (cost >= maxCost) return cost;
    }
    return cost;
  }

  /**
   * Checks whether a 2D ray from camera to target on `floor` passes through outdoor
   * courtyard air (meaning an across-courtyard window sightline to another floor is possible).
   */
  private rayTouchesOutdoor(
    grid: Uint8Array,
    c0: number,
    r0: number,
    c1: number,
    r1: number,
  ): boolean {
    const dc = c1 - c0;
    const dr = r1 - r0;
    const steps = Math.max(Math.abs(dc), Math.abs(dr));
    if (steps <= 3) return false;
    const stepC = dc / steps;
    const stepR = dr / steps;
    const gw = this.gridW;
    const gh = this.gridH;
    let roomsCrossed = 0;
    let lastRoom = grid[r0 * gw + c0];
    for (let s = 1; s < steps; s++) {
      const c = Math.round(c0 + stepC * s);
      const r = Math.round(r0 + stepR * s);
      if (c < 0 || c >= gw || r < 0 || r >= gh) return true;
      const z = grid[r * gw + c];
      if (z === 0) return true;
      if (z >= 2 && z !== lastRoom) {
        lastRoom = z;
        roomsCrossed++;
        if (roomsCrossed >= 2) return false;
      }
    }
    return false;
  }

  /**
   * Runs per-frame multi-layer frustum + architectural occlusion + distance culling
   * and packs visible instances densely into GPU InstancedMesh buffers.
   */
  update(params: {
    camera: THREE.Camera;
    playerPos: THREE.Vector3;
    playerFloor: number;
    isIndoors: boolean;
    map3DMode: boolean;
    shadowPassActive: boolean;
    shadowHalfSize: number;
  }): void {
    const {
      camera,
      playerPos,
      playerFloor,
      isIndoors,
      map3DMode,
      shadowPassActive,
      shadowHalfSize,
    } = params;

    camera.updateMatrixWorld();
    camera.getWorldPosition(this.tmpCamPos);
    camera.getWorldQuaternion(this.tmpCamQuat);
    const pme = camera.projectionMatrix.elements;
    const proj0 = pme[0];
    const proj5 = pme[5];

    // Gentle camera-movement hysteresis: skip the full cull pass on sub-frame micro-jitters
    // (<5cm position shift AND <0.003 rad rotation) while +1.25m frustum padding prevents pop-in.
    let camChanged =
      this.dirty ||
      !this.hasLastCam ||
      playerFloor !== this.lastPlayerFloor ||
      isIndoors !== this.lastIsIndoors ||
      map3DMode !== this.lastMap3D ||
      shadowPassActive !== this.lastShadowActive ||
      shadowHalfSize !== this.lastShadowHalfSize ||
      Math.abs(proj0 - this.lastProj0) > 1e-4 ||
      Math.abs(proj5 - this.lastProj5) > 1e-4;

    if (!camChanged) {
      const cdx = this.tmpCamPos.x - this.lastCamPos.x;
      const cdy = this.tmpCamPos.y - this.lastCamPos.y;
      const cdz = this.tmpCamPos.z - this.lastCamPos.z;
      const posMoveSq = cdx * cdx + cdy * cdy + cdz * cdz;
      if (posMoveSq >= CAM_POS_HYSTERESIS_SQ) {
        camChanged = true;
      } else {
        const dot =
          this.tmpCamQuat.x * this.lastCamQuat.x +
          this.tmpCamQuat.y * this.lastCamQuat.y +
          this.tmpCamQuat.z * this.lastCamQuat.z +
          this.tmpCamQuat.w * this.lastCamQuat.w;
        const sign = dot < 0 ? -1 : 1;
        const qdx = this.tmpCamQuat.x - sign * this.lastCamQuat.x;
        const qdy = this.tmpCamQuat.y - sign * this.lastCamQuat.y;
        const qdz = this.tmpCamQuat.z - sign * this.lastCamQuat.z;
        const qdw = this.tmpCamQuat.w - sign * this.lastCamQuat.w;
        const chord = Math.hypot(qdx, qdy, qdz, qdw);
        const rotDelta = 4 * Math.asin(Math.min(1, chord * 0.5));
        if (rotDelta >= CAM_ROT_HYSTERESIS_RAD) {
          camChanged = true;
        } else if (shadowPassActive) {
          const pdx = playerPos.x - this.lastPlayerX;
          const pdz = playerPos.z - this.lastPlayerZ;
          if (pdx * pdx + pdz * pdz >= CAM_POS_HYSTERESIS_SQ) {
            camChanged = true;
          }
        }
      }
    }
    if (!camChanged) return;

    const t0 = performance.now();

    this.lastCamPos.copy(this.tmpCamPos);
    this.lastCamQuat.copy(this.tmpCamQuat);
    this.lastProj0 = proj0;
    this.lastProj5 = proj5;
    this.lastPlayerX = playerPos.x;
    this.lastPlayerZ = playerPos.z;
    this.lastPlayerFloor = playerFloor;
    this.lastIsIndoors = isIndoors;
    this.lastMap3D = map3DMode;
    this.lastShadowActive = shadowPassActive;
    this.lastShadowHalfSize = shadowHalfSize;
    this.hasLastCam = true;
    this.dirty = false;

    this.extractFrustumPlanes(camera);

    const camX = this.tmpCamPos.x;
    const camY = this.tmpCamPos.y;
    const camZ = this.tmpCamPos.z;
    const camC = this.clampCol(camX);
    const camR = this.clampRow(camZ);
    const camNearVoid = this.isNearVerticalVoid(camX, camZ);

    const px = playerPos.x;
    const pz = playerPos.z;
    const activeFloor = Math.max(1, Math.min(4, playerFloor));
    const activeGrid = activeFloor <= 3 ? this.zoneGrids.get(activeFloor) : undefined;
    const camZone = activeGrid ? activeGrid[camR * this.gridW + camC] : 0;

    // Conservative indoor/outdoor classification: camera itself may be slightly outside
    // in third-person orbit even when playerPos is inside a room near a window.
    const camIndoors = isIndoors && camZone > 0;

    const shadowBox = shadowHalfSize + 6.0;

    let visibleInstTotal = 0;
    let activePools = 0;
    let visibleChunksTotal = 0;
    let visibleTrisTotal = 0;

    // ------------------------------------------------------------------
    // 1. Architectural & site static chunks (walls, glass, mullions, slabs, roofs, site)
    //    INVARIANT: Architectural occluders (walls, glass, window frames, floors, roofs)
    //    are NEVER occlusion-culled behind rooms or floors! Only exact conservative 3D
    //    AABB frustum culling (+1.25m hysteresis margin & shadow-box guard) is applied
    //    so ZERO visible walls or glass panes can ever disappear.
    // ------------------------------------------------------------------
    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      let vis = this.boxInFrustum(
        ch.minX,
        ch.minY,
        ch.minZ,
        ch.maxX,
        ch.maxY,
        ch.maxZ,
        FRUSTUM_PAD,
      );

      // Keep shadow-casting chunks inside active local sun-shadow frustum alive
      if (!vis && shadowPassActive && ch.castShadow) {
        if (
          ch.maxX >= px - shadowBox &&
          ch.minX <= px + shadowBox &&
          ch.maxZ >= pz - shadowBox &&
          ch.minZ <= pz + shadowBox
        ) {
          vis = true;
        }
      }

      if (ch.visible !== vis) {
        ch.visible = vis;
        ch.mesh.visible = vis;
      }
      if (vis) {
        visibleChunksTotal++;
        visibleTrisTotal += ch.triangles;
      }
    }

    const grid3F = this.zoneGrids.get(3);
    const tmpVis = this.tmpVisIdx;
    const tmpLod1 = this.tmpLod1Idx;

    // ------------------------------------------------------------------
    // 2. GPU-Instanced pools (desks, lamps, trees, doors, props)
    //    Dirty-Hash Skip + Zero-Copy Unchanged Fast Path + Partial addUpdateRange()
    // ------------------------------------------------------------------
    for (let p = 0; p < this.pools.length; p++) {
      const pool = this.pools[p];
      const cap = pool.capacity;
      const srcMat = pool.matrices;
      const srcCol = pool.colors;

      const lod1Mesh = pool.lod1Mesh;
      const lod1DistSq = pool.lod1DistSq;

      const kind = pool.kind;
      const castShadow = pool.castShadow;
      const cxArr = pool.cx;
      const cyArr = pool.cy;
      const czArr = pool.cz;
      const rArr = pool.radius;
      const flArr = pool.floor;
      const gcArr = pool.gridC;
      const grArr = pool.gridR;
      const nvArr = pool.nearVerticalVoid;

      // Fast pool-level skip: in bird's-eye 3D map mode, interior furniture/lamps are
      // completely sealed inside closed roofs and sub-pixel tiny.
      if (
        map3DMode &&
        (kind === INST_KIND_INDOOR_FURN || kind === INST_KIND_INDOOR_LAMP)
      ) {
        if (pool.visibleCount !== 0 || pool.mesh.visible || pool.mesh.count !== 0) {
          pool.visibleCount = 0;
          pool.lastVisCount = 0;
          pool.lastVisHash = FNV1A_OFFSET_BASIS;
          pool.mesh.count = 0;
          pool.mesh.visible = false;
        }
        if (lod1Mesh && (pool.lod1VisibleCount !== 0 || lod1Mesh.visible || lod1Mesh.count !== 0)) {
          pool.lod1VisibleCount = 0;
          pool.lastLod1Count = 0;
          pool.lastLod1Hash = FNV1A_OFFSET_BASIS;
          lod1Mesh.count = 0;
          lod1Mesh.visible = false;
        }
        continue;
      }

      let visCount = 0;
      let visHash = FNV1A_OFFSET_BASIS;
      let lod1Count = 0;
      let lod1Hash = FNV1A_OFFSET_BASIS;
      for (let i = 0; i < cap; i++) {
        const cx = cxArr[i];
        const cy = cyArr[i];
        const cz = czArr[i];
        const r = rArr[i];

        const inView = this.sphereInFrustum(cx, cy, cz, r + FRUSTUM_PAD);

        // Shadow-caster guard when sun shadow pass is active
        let keepForShadow = false;
        if (!inView && shadowPassActive && castShadow) {
          const sx = Math.abs(cx - px);
          const sz = Math.abs(cz - pz);
          if (sx <= shadowBox + r && sz <= shadowBox + r) {
            if (kind === INST_KIND_OUTDOOR_TREE || kind === INST_KIND_OUTDOOR_PROP) {
              keepForShadow = true;
            } else if (kind === INST_KIND_DOOR || kind === INST_KIND_INDOOR_FURN) {
              // Nearby same-floor furniture/doors only (<= 20m) can cast visible shadows into view
              const fl = flArr[i];
              if ((fl === 0 || fl === activeFloor) && sx * sx + sz * sz < 20 * 20) {
                keepForShadow = true;
              }
            }
          }
        }

        if (!inView && !keepForShadow) continue;

        const dx = cx - camX;
        const dy = cy - camY;
        const dz = cz - camZ;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (!map3DMode && !keepForShadow) {
          // Conservative near-camera safety zone: never occlusion-cull anything right next
          // to the camera (e.g. standing in a doorway or right beside a window).
          const nearSafe = r + 5.5;
          const isNearCam = distSq <= nearSafe * nearSafe;

          if (kind === INST_KIND_INDOOR_FURN || kind === INST_KIND_INDOOR_LAMP) {
            const fl = flArr[i];
            const objGrid = fl >= 1 && fl <= 3 ? this.zoneGrids.get(fl) : undefined;
            const targetZone = objGrid ? objGrid[grArr[i] * this.gridW + gcArr[i]] : 0;

            if (targetZone === 0) {
              // Instance is NOT inside MainBuilding's 1F-3F floorplan grid (e.g. open standalone
              // venues: canteen, museum, observatory, gym_1, or 4F rooftop terrace / dome).
              // NEVER apply MainBuilding floor-slab or 2D DDA room-wall occlusion — use exact
              // frustum culling + generous 135m distance cutoff only.
              if (distSq > 135 * 135) continue;
            } else {
              // MainBuilding 1F-3F interior furniture / lamp (targetZone > 0)
              const maxDist = camIndoors
                ? kind === INST_KIND_INDOOR_LAMP
                  ? 56
                  : 48
                : kind === INST_KIND_INDOOR_LAMP
                  ? 68
                  : 38;
              if (distSq > maxDist * maxDist) continue;

              if (!isNearCam) {
                if (camIndoors && camZone > 0) {
                  // Vertical floor-slab occlusion: solid concrete slabs block off-floor
                  // MainBuilding furniture/lamps unless near a stairwell/atrium or looking
                  // out across the open outdoor courtyard to another wing.
                  if (fl > 0 && fl !== activeFloor) {
                    if (!camNearVoid && nvArr[i] === 0) {
                      if (
                        distSq > 55 * 55 ||
                        !activeGrid ||
                        !this.rayTouchesOutdoor(activeGrid, camC, camR, gcArr[i], grArr[i])
                      ) {
                        continue;
                      }
                    }
                  } else if (activeGrid) {
                    // Same-floor behind-wall occlusion for MainBuilding furniture/lamps ONLY
                    if (camZone >= 2 && targetZone >= 2 && camZone !== targetZone) {
                      // Inside Room A looking toward different Room B:
                      // Solid room-to-room wall (cost >= 2) always blocks; across-corridor
                      // peek (cost == 1) stays visible up to 22m (furn) / 32m (lamps).
                      const cost = this.marchRooms(
                        activeGrid,
                        camC,
                        camR,
                        gcArr[i],
                        grArr[i],
                        camZone,
                        targetZone,
                        true,
                        2,
                      );
                      const acrossHallMax = kind === INST_KIND_INDOOR_LAMP ? 32 : 22;
                      if (cost >= 2 || (cost >= 1 && distSq > acrossHallMax * acrossHallMax)) {
                        continue;
                      }
                    } else if (camZone === 1 && targetZone >= 2) {
                      // Standing in corridor: keep directly bordering rooms visible up to
                      // 34m (furn) / 46m (lamps), cull rooms buried behind another room.
                      const adjRoomMax = kind === INST_KIND_INDOOR_LAMP ? 46 : 34;
                      if (distSq > adjRoomMax * adjRoomMax) continue;
                      const cost = this.marchRooms(
                        activeGrid,
                        camC,
                        camR,
                        gcArr[i],
                        grArr[i],
                        camZone,
                        targetZone,
                        true,
                        1,
                      );
                      if (cost >= 1) continue;
                    } else if (camZone === 1 && targetZone === 1 && distSq > 20 * 20) {
                      // Corridor around an L-wing corner hidden completely behind solid rooms
                      const cost = this.marchRooms(
                        activeGrid,
                        camC,
                        camR,
                        gcArr[i],
                        grArr[i],
                        camZone,
                        targetZone,
                        true,
                        2,
                      );
                      if (cost >= 2) continue;
                    } else if (camZone >= 2 && targetZone === 1 && distSq > 20 * 20) {
                      // Inside room looking into far corridor hidden behind an adjacent room
                      const cost = this.marchRooms(
                        activeGrid,
                        camC,
                        camR,
                        gcArr[i],
                        grArr[i],
                        camZone,
                        targetZone,
                        true,
                        1,
                      );
                      const farHallMax = kind === INST_KIND_INDOOR_LAMP ? 48 : 36;
                      if (cost >= 1 || distSq > farHallMax * farHallMax) continue;
                    }
                  }
                } else if (playerFloor <= 3 && camY < 10.8 && objGrid) {
                  // Outdoor / standalone camera below 3F roof looking into MainBuilding:
                  // keep all 1st-row exterior-facing rooms visible; cull deep interior
                  // furniture/lamps buried behind >=2 solid room walls.
                  const cost = this.marchRooms(
                    objGrid,
                    camC,
                    camR,
                    gcArr[i],
                    grArr[i],
                    0,
                    targetZone,
                    false,
                    2,
                  );
                  if (cost >= 2) continue;
                }
              }
            }
          } else if (kind === INST_KIND_DOOR) {
            // Doors sit ON wall openings (never occlusion-culled behind rooms/floors!);
            // frustum + generous 165m distance only so doorways never turn into holes.
            if (distSq > 165 * 165) continue;
          } else if (kind === INST_KIND_OUTDOOR_TREE) {
            if (!isNearCam) {
              if (camIndoors && distSq > 20 * 20 && activeGrid) {
                // Indoors: cull trees completely behind solid rooms (zero window sightline)
                const cost = this.marchRooms(
                  activeGrid,
                  camC,
                  camR,
                  gcArr[i],
                  grArr[i],
                  camZone,
                  0,
                  true,
                  2,
                );
                if (cost >= 2) continue;
              } else if (
                !camIndoors &&
                playerFloor <= 3 &&
                camY < 10.8 &&
                grid3F &&
                cy + r < 10.6 &&
                distSq > 28 * 28
              ) {
                // Outdoors (below 3F roof): cull low-elevation trees whose crown stays below
                // the 3F roof (11.1m) AND whose 2D sightline passes completely through the
                // 3-story MainBuilding; rooftop viewers (4F) and hillside trees >= 10.6m are never culled.
                const cost = this.marchRooms(
                  grid3F,
                  camC,
                  camR,
                  gcArr[i],
                  grArr[i],
                  0,
                  0,
                  false,
                  2,
                );
                if (cost >= 2) continue;
              }
            }
          }
        }

        // Route far high-poly instances (trees >= 46m / map3D, pendant lamps >= 16m) to LOD1
        const useLod1 =
          lod1Mesh !== null &&
          (map3DMode || distSq >= lod1DistSq || (keepForShadow && !inView));

        if (useLod1) {
          tmpLod1[lod1Count++] = i;
          lod1Hash = Math.imul(lod1Hash ^ i, FNV1A_PRIME);
        } else {
          tmpVis[visCount++] = i;
          visHash = Math.imul(visHash ^ i, FNV1A_PRIME);
        }
      }

      // LOD0: Zero-copy unchanged fast path + partial addUpdateRange upload when changed
      pool.visibleCount = visCount;
      if (visCount === 0) {
        if (pool.mesh.visible || pool.mesh.count !== 0) {
          pool.mesh.count = 0;
          pool.mesh.visible = false;
        }
        pool.lastVisCount = 0;
        pool.lastVisHash = visHash;
      } else {
        if (visCount !== pool.lastVisCount || visHash !== pool.lastVisHash) {
          const dstMat = pool.mesh.instanceMatrix.array as Float32Array;
          for (let j = 0; j < visCount; j++) {
            const sBase = tmpVis[j] * 16;
            const dBase = j * 16;
            dstMat[dBase] = srcMat[sBase];
            dstMat[dBase + 1] = srcMat[sBase + 1];
            dstMat[dBase + 2] = srcMat[sBase + 2];
            dstMat[dBase + 3] = srcMat[sBase + 3];
            dstMat[dBase + 4] = srcMat[sBase + 4];
            dstMat[dBase + 5] = srcMat[sBase + 5];
            dstMat[dBase + 6] = srcMat[sBase + 6];
            dstMat[dBase + 7] = srcMat[sBase + 7];
            dstMat[dBase + 8] = srcMat[sBase + 8];
            dstMat[dBase + 9] = srcMat[sBase + 9];
            dstMat[dBase + 10] = srcMat[sBase + 10];
            dstMat[dBase + 11] = srcMat[sBase + 11];
            dstMat[dBase + 12] = srcMat[sBase + 12];
            dstMat[dBase + 13] = srcMat[sBase + 13];
            dstMat[dBase + 14] = srcMat[sBase + 14];
            dstMat[dBase + 15] = srcMat[sBase + 15];
          }
          pool.mesh.count = visCount;
          pool.mesh.instanceMatrix.clearUpdateRanges();
          pool.mesh.instanceMatrix.addUpdateRange(0, visCount * 16);
          pool.mesh.instanceMatrix.needsUpdate = true;

          if (srcCol && pool.mesh.instanceColor) {
            const dstCol = pool.mesh.instanceColor.array as Float32Array;
            for (let j = 0; j < visCount; j++) {
              const sc = tmpVis[j] * 3;
              const dc = j * 3;
              dstCol[dc] = srcCol[sc];
              dstCol[dc + 1] = srcCol[sc + 1];
              dstCol[dc + 2] = srcCol[sc + 2];
            }
            pool.mesh.instanceColor.clearUpdateRanges();
            pool.mesh.instanceColor.addUpdateRange(0, visCount * 3);
            pool.mesh.instanceColor.needsUpdate = true;
          }

          pool.lastVisCount = visCount;
          pool.lastVisHash = visHash;
        }
        pool.mesh.visible = true;
        activePools++;
        visibleInstTotal += visCount;
        visibleTrisTotal += visCount * pool.trianglesPerInstance;
      }

      // LOD1: Identical dirty-hash skip + partial addUpdateRange upload fast path
      if (lod1Mesh) {
        pool.lod1VisibleCount = lod1Count;
        if (lod1Count === 0) {
          if (lod1Mesh.visible || lod1Mesh.count !== 0) {
            lod1Mesh.count = 0;
            lod1Mesh.visible = false;
          }
          pool.lastLod1Count = 0;
          pool.lastLod1Hash = lod1Hash;
        } else {
          if (lod1Count !== pool.lastLod1Count || lod1Hash !== pool.lastLod1Hash) {
            const dstLod1Mat = lod1Mesh.instanceMatrix.array as Float32Array;
            for (let j = 0; j < lod1Count; j++) {
              const sBase = tmpLod1[j] * 16;
              const dBase = j * 16;
              dstLod1Mat[dBase] = srcMat[sBase];
              dstLod1Mat[dBase + 1] = srcMat[sBase + 1];
              dstLod1Mat[dBase + 2] = srcMat[sBase + 2];
              dstLod1Mat[dBase + 3] = srcMat[sBase + 3];
              dstLod1Mat[dBase + 4] = srcMat[sBase + 4];
              dstLod1Mat[dBase + 5] = srcMat[sBase + 5];
              dstLod1Mat[dBase + 6] = srcMat[sBase + 6];
              dstLod1Mat[dBase + 7] = srcMat[sBase + 7];
              dstLod1Mat[dBase + 8] = srcMat[sBase + 8];
              dstLod1Mat[dBase + 9] = srcMat[sBase + 9];
              dstLod1Mat[dBase + 10] = srcMat[sBase + 10];
              dstLod1Mat[dBase + 11] = srcMat[sBase + 11];
              dstLod1Mat[dBase + 12] = srcMat[sBase + 12];
              dstLod1Mat[dBase + 13] = srcMat[sBase + 13];
              dstLod1Mat[dBase + 14] = srcMat[sBase + 14];
              dstLod1Mat[dBase + 15] = srcMat[sBase + 15];
            }
            lod1Mesh.count = lod1Count;
            lod1Mesh.instanceMatrix.clearUpdateRanges();
            lod1Mesh.instanceMatrix.addUpdateRange(0, lod1Count * 16);
            lod1Mesh.instanceMatrix.needsUpdate = true;

            if (srcCol && lod1Mesh.instanceColor) {
              const dstLod1Col = lod1Mesh.instanceColor.array as Float32Array;
              for (let j = 0; j < lod1Count; j++) {
                const sc = tmpLod1[j] * 3;
                const dc = j * 3;
                dstLod1Col[dc] = srcCol[sc];
                dstLod1Col[dc + 1] = srcCol[sc + 1];
                dstLod1Col[dc + 2] = srcCol[sc + 2];
              }
              lod1Mesh.instanceColor.clearUpdateRanges();
              lod1Mesh.instanceColor.addUpdateRange(0, lod1Count * 3);
              lod1Mesh.instanceColor.needsUpdate = true;
            }

            pool.lastLod1Count = lod1Count;
            pool.lastLod1Hash = lod1Hash;
          }
          lod1Mesh.visible = true;
          activePools++;
          visibleInstTotal += lod1Count;
          visibleTrisTotal += lod1Count * pool.lod1TrisPerInstance;
        }
      }
    }

    const elapsedMs = performance.now() - t0;
    this.stats.visibleInstances = visibleInstTotal;
    this.stats.activeInstancedPools = activePools;
    this.stats.visibleStaticChunks = visibleChunksTotal;
    this.stats.visibleTrackedTris = visibleTrisTotal;
    this.stats.culledRatio =
      this.totalTrackedTris > 0
        ? Math.max(0, 1 - visibleTrisTotal / this.totalTrackedTris)
        : 0;
    this.stats.lastCullMs = elapsedMs;
  }
}
