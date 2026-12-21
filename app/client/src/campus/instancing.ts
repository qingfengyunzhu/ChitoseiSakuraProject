import * as THREE from "three";

import {
  classifyInstanceKind,
  classifyStaticChunkKind,
  inferFloorFromNameAndY,
  spatialChunkStaticMesh,
  type InstancedPoolRegistration,
  type StaticChunkRegistration,
} from "./culling";

export interface StaticMeshEntry {
  mesh: THREE.Mesh;
  rootName: string;
}

export interface CampusOptimizationReport {
  originalMeshCount: number;
  instancedMeshCount: number;
  instancedSourceMeshes: number;
  staticMeshCount: number;
  spatialChunkCount: number;
  prunedEmptyNodes: number;
  instancedMaterials: Set<THREE.MeshStandardMaterial>;
  instancedMeshes: THREE.InstancedMesh[];
  instancedPools: InstancedPoolRegistration[];
  staticMeshes: StaticMeshEntry[];
  staticChunks: StaticChunkRegistration[];
}

function getTopLevelObjectName(obj: THREE.Object3D, stopAt: THREE.Object3D): string {
  let cur: THREE.Object3D | null = obj;
  let lastName = obj.name || "";
  while (cur && cur !== stopAt) {
    if (cur.name) lastName = cur.name;
    cur = cur.parent;
  }
  return lastName;
}

function isGroundOrFarSiteName(name: string): boolean {
  return (
    name.includes("Site_Onagawa_Bay_Ocean") ||
    name.includes("Site_Ground_Roads") ||
    name.includes("Site_Courtyard_Plaza") ||
    name.includes("Site_Parking_Lots") ||
    name.includes("Site_Onagawa_Coastal_Terrain") ||
    name.includes("Site_Surrounding_Town_Harbor")
  );
}

function getGeometryTriCount(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

/**
 * Computes a structural fingerprint for single-material BufferGeometries so even
 * GLTF nodes with duplicate BufferGeometry instances of the same prop get unified
 * into a single GPU InstancedMesh pool.
 */
function computeGeometryGroupKey(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
): string {
  const pos = geo.getAttribute("position");
  if (!pos) return `${geo.uuid}::${mat.uuid}`;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (!bb) return `${geo.uuid}::${mat.uuid}`;

  const q = (v: number) => Math.round(v * 200); // 5mm quantization
  const idxCount = geo.index ? geo.index.count : 0;
  // Sample first & last vertex positions to avoid accidental collisions between different shapes
  const pArr = pos.array as Float32Array;
  const last = Math.max(0, (pos.count - 1) * pos.itemSize);
  const sig = `${q(pArr[0] || 0)},${q(pArr[1] || 0)},${q(pArr[2] || 0)}|${q(pArr[last] || 0)},${q(pArr[last + 1] || 0)},${q(pArr[last + 2] || 0)}`;
  const sz = `${q(bb.min.x)},${q(bb.min.y)},${q(bb.min.z)}:${q(bb.max.x)},${q(bb.max.y)},${q(bb.max.z)}`;
  return `fp:${pos.count}:${idxCount}:${sz}:${sig}::${mat.uuid}`;
}

function chooseStaticChunkCellSize(rootName: string): number {
  const n = rootName.toLowerCase();
  if (n.includes("openingspartitions")) return 64;
  if (n.includes("slabswalls")) return 80;
  if (n.includes("roof")) return 96;
  if (n.includes("ground_roads") || n.includes("perimeter") || n.includes("plaza")) return 128;
  if (n.includes("town_harbor") || n.includes("terrain")) return 148;
  return 80;
}

function chooseMinTrisToSplit(rootName: string): number {
  const n = rootName.toLowerCase();
  // Coarser sweet-spot chunking (~160-220 total chunks, ~120-165 steady-state DC):
  // split only giant whole-floor wall, glass & window-frame groups (>=6.5k tris) so
  // exact conservative AABB frustum culling discards off-screen architectural wings
  // without fragmenting static meshes into hundreds of tiny draw calls.
  if (n.includes("openingspartitions") || n.includes("slabswalls")) return 6500;
  return 10000;
}

/**
 * Optimizes a loaded GLTF campus scene for high-FPS WebGPU/WebGL2 rendering:
 *  1. Maximizes GPU Instancing (minInstanceCount = 2 + structural geometry fingerprinting)
 *     and unifies repeated assets into dynamic per-handedness GPU InstancedMesh pools
 *     driven by CampusVisibilityCuller (zero floor-wide un-cullable bounding spheres!).
 *  2. Splits giant static meshes (whole-floor 60k-tri OpeningsPartitions, SlabsWalls,
 *     Site_Surrounding_Town_Harbor, Site_Ground_Roads, Coastal Terrain) into compact
 *     spatial chunks for aggressive frustum & floor-slab occlusion culling.
 *  3. Configures selective shadow casting, anisotropic filtering, frozen matrices, and
 *     empty-node pruning.
 */
export function optimizeCampusScene(
  campusRoot: THREE.Object3D,
  maxAnisotropy: number,
  minInstanceCount = 2,
): CampusOptimizationReport {
  campusRoot.updateMatrixWorld(true);

  const allMeshes: THREE.Mesh[] = [];
  campusRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      allMeshes.push(obj as THREE.Mesh);
    }
  });

  // Configure shared material texture anisotropy & glass depthWrite once
  const configuredMats = new Set<THREE.Material>();
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  for (const mesh of allMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || configuredMats.has(m)) continue;
      configuredMats.add(m);
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) {
        std.map.anisotropy = aniso;
      }
      if (std.transparent) {
        std.depthWrite = false;
      }
    }
  }

  // Group single-material meshes by structural geometry fingerprint + material
  const groupsByGeoMat = new Map<string, THREE.Mesh[]>();
  const nonEligibleMeshes: THREE.Mesh[] = [];

  for (const mesh of allMeshes) {
    if (Array.isArray(mesh.material) || !mesh.material || !mesh.geometry) {
      nonEligibleMeshes.push(mesh);
      continue;
    }
    const key = computeGeometryGroupKey(mesh.geometry, mesh.material);
    let list = groupsByGeoMat.get(key);
    if (!list) {
      list = [];
      groupsByGeoMat.set(key, list);
    }
    list.push(mesh);
  }

  const instancedContainer = new THREE.Group();
  instancedContainer.name = "Campus_GPU_Instanced";
  instancedContainer.matrixAutoUpdate = false;

  const chunksContainer = new THREE.Group();
  chunksContainer.name = "Campus_Spatial_Chunks";
  chunksContainer.matrixAutoUpdate = false;

  const instancedMaterials = new Set<THREE.MeshStandardMaterial>();
  const instancedMeshes: THREE.InstancedMesh[] = [];
  const instancedPools: InstancedPoolRegistration[] = [];
  const staticMeshes: StaticMeshEntry[] = [];
  const staticChunks: StaticChunkRegistration[] = [];

  let instancedMeshCount = 0;
  let instancedSourceMeshes = 0;
  let spatialChunkCount = 0;

  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpSphere = new THREE.Sphere();
  const tmpBox = new THREE.Box3();

  for (const meshes of groupsByGeoMat.values()) {
    if (meshes.length < minInstanceCount) {
      for (const m of meshes) nonEligibleMeshes.push(m);
      continue;
    }

    const sample = meshes[0];
    const geo = sample.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const localSphere = geo.boundingSphere
      ? geo.boundingSphere.clone()
      : new THREE.Sphere(new THREE.Vector3(), 1.0);

    const mat = sample.material as THREE.MeshStandardMaterial;
    const sampleRootName = getTopLevelObjectName(sample, campusRoot);
    const meshAndRootName = `${sample.name} ${sampleRootName} ${mat.name}`;

    const isLamp =
      meshAndRootName.includes("Lamp") ||
      mat.name.toLowerCase().includes("lamp_milk_glass");

    // Split ONLY by matrixWorld handedness (pos vs neg determinant) so all instances
    // of an asset share ONE GPU InstancedMesh compacted per frame by CampusVisibilityCuller!
    const handednessBuckets = new Map<string, THREE.Mesh[]>();
    for (const m of meshes) {
      const detSign = m.matrixWorld.determinant() < 0 ? "neg" : "pos";
      let bList = handednessBuckets.get(detSign);
      if (!bList) {
        bList = [];
        handednessBuckets.set(detSign, bList);
      }
      bList.push(m);
    }

    for (const [detSign, bucketMeshes] of handednessBuckets) {
      const count = bucketMeshes.length;
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.name = `Inst_${sample.name}_${detSign}`;

      const matrices = new Float32Array(count * 16);
      const cx = new Float32Array(count);
      const cy = new Float32Array(count);
      const cz = new Float32Array(count);
      const radius = new Float32Array(count);
      const floor = new Uint8Array(count);

      let avgY = 0;
      let indoorsVote = 0;

      for (let i = 0; i < count; i++) {
        const src = bucketMeshes[i];
        const mw = src.matrixWorld;
        im.setMatrixAt(i, mw);
        const base = i * 16;
        const me = mw.elements;
        for (let k = 0; k < 16; k++) matrices[base + k] = me[k];

        // World-space tight bounding sphere per instance
        mw.decompose(tmpPos, tmpQuat, tmpScale);
        tmpSphere.copy(localSphere).applyMatrix4(mw);
        cx[i] = tmpSphere.center.x;
        cy[i] = tmpSphere.center.y;
        cz[i] = tmpSphere.center.z;
        radius[i] = Math.max(0.25, tmpSphere.radius);

        const srcRoot = getTopLevelObjectName(src, campusRoot);
        const fl = inferFloorFromNameAndY(`${src.name} ${srcRoot}`, tmpSphere.center.y);
        floor[i] = fl;
        avgY += tmpSphere.center.y;
        if (fl > 0) indoorsVote++;
      }

      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();

      const castShadow = !isLamp && !mat.transparent;
      im.castShadow = castShadow;
      im.receiveShadow = !isLamp && !mat.transparent;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      im.frustumCulled = false;

      const kind = classifyInstanceKind(
        meshAndRootName,
        mat.name || "",
        avgY / Math.max(1, count),
        indoorsVote >= count * 0.5,
      );

      instancedContainer.add(im);
      instancedMeshes.push(im);
      instancedPools.push({
        name: im.name,
        mesh: im,
        kind,
        castShadow,
        matrices,
        cx,
        cy,
        cz,
        radius,
        floor,
      });

      instancedMeshCount++;
      instancedSourceMeshes += count;
    }

    if (!isLamp && !mat.transparent) {
      instancedMaterials.add(mat);
    }

    // Detach original individual mesh nodes from scene graph
    for (const m of meshes) {
      m.parent?.remove(m);
    }
  }

  // Configure & spatially chunk remaining unique static architectural / site meshes
  for (const mesh of nonEligibleMeshes) {
    const rootName = getTopLevelObjectName(mesh, campusRoot);
    const isLamp = mesh.name.includes("Lamp");
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const allTransparent = mats.every((m) => !m || Boolean(m.transparent));
    const skipCast =
      isLamp || allTransparent || isGroundOrFarSiteName(rootName);

    mesh.castShadow = !skipCast;
    mesh.receiveShadow = !isLamp && !allTransparent;

    const cellSize = chooseStaticChunkCellSize(rootName);
    const minTris = chooseMinTrisToSplit(rootName);
    const splitChunks = spatialChunkStaticMesh(mesh, rootName, cellSize, minTris);

    if (splitChunks && splitChunks.length > 1) {
      // Replace huge un-cullable mesh with compact spatial chunks
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();

      const chunkKind = classifyStaticChunkKind(rootName);
      for (const ch of splitChunks) {
        chunksContainer.add(ch);
        ch.updateMatrixWorld(true);
        const bb = ch.geometry.boundingBox;
        tmpBox.copy(bb ?? new THREE.Box3()).applyMatrix4(ch.matrixWorld);
        tmpBox.getBoundingSphere(tmpSphere);
        const fl = inferFloorFromNameAndY(rootName, tmpSphere.center.y);
        const tris = getGeometryTriCount(ch.geometry);

        staticMeshes.push({ mesh: ch, rootName });
        staticChunks.push({
          name: ch.name,
          mesh: ch,
          kind: chunkKind,
          floor: fl,
          minX: tmpBox.min.x,
          minY: tmpBox.min.y,
          minZ: tmpBox.min.z,
          maxX: tmpBox.max.x,
          maxY: tmpBox.max.y,
          maxZ: tmpBox.max.z,
          cx: tmpSphere.center.x,
          cy: tmpSphere.center.y,
          cz: tmpSphere.center.z,
          radius: Math.max(0.5, tmpSphere.radius),
          castShadow: ch.castShadow,
          triangles: tris,
        });
        spatialChunkCount++;
      }
    } else {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      tmpBox
        .copy(mesh.geometry.boundingBox ?? new THREE.Box3())
        .applyMatrix4(mesh.matrixWorld);
      tmpBox.getBoundingSphere(tmpSphere);
      const fl = inferFloorFromNameAndY(rootName, tmpSphere.center.y);
      const tris = getGeometryTriCount(mesh.geometry);

      staticMeshes.push({ mesh, rootName });
      staticChunks.push({
        name: mesh.name || rootName,
        mesh,
        kind: classifyStaticChunkKind(rootName),
        floor: fl,
        minX: tmpBox.min.x,
        minY: tmpBox.min.y,
        minZ: tmpBox.min.z,
        maxX: tmpBox.max.x,
        maxY: tmpBox.max.y,
        maxZ: tmpBox.max.z,
        cx: tmpSphere.center.x,
        cy: tmpSphere.center.y,
        cz: tmpSphere.center.z,
        radius: Math.max(0.5, tmpSphere.radius),
        castShadow: mesh.castShadow,
        triangles: tris,
      });
    }
  }

  // Prune emptied ancestor groups left behind by removed repeated assets
  let prunedEmptyNodes = 0;
  const pruneEmpty = (node: THREE.Object3D): boolean => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      if (pruneEmpty(child)) {
        node.remove(child);
        prunedEmptyNodes++;
      }
    }
    if (node === campusRoot) return false;
    if ((node as THREE.Mesh).isMesh || (node as THREE.InstancedMesh).isInstancedMesh) {
      return false;
    }
    return node.children.length === 0;
  };
  pruneEmpty(campusRoot);

  campusRoot.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  if (instancedMeshCount > 0) {
    campusRoot.add(instancedContainer);
  }
  if (spatialChunkCount > 0) {
    campusRoot.add(chunksContainer);
  }
  campusRoot.updateMatrixWorld(true);

  console.info(
    `[CampusPerf] Instanced ${instancedSourceMeshes} meshes -> ${instancedMeshCount} dynamic GPU pools; spatialChunks=${spatialChunkCount}; static=${staticMeshes.length}; pruned=${prunedEmptyNodes} empty nodes`,
  );

  return {
    originalMeshCount: allMeshes.length,
    instancedMeshCount,
    instancedSourceMeshes,
    staticMeshCount: staticMeshes.length,
    spatialChunkCount,
    prunedEmptyNodes,
    instancedMaterials,
    instancedMeshes,
    instancedPools,
    staticMeshes,
    staticChunks,
  };
}
