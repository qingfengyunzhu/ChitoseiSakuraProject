import * as THREE from "three";

import type {
  CampusMeta,
  DecorAssetId,
  DecorItem,
  DoorMeta,
  FurnitureColliderMeta,
  RoomDecorLock,
  RoomDecorationData,
  RoomMeta,
} from "../types";
import type { CampusNavigation } from "./collision";
import {
  DECOR_ASSET_BY_ID,
  DECOR_CELL_SIZE,
  buildDecorAssetMesh,
  buildPcTowerMesh,
  type DecorAssetSpec,
} from "./decorAssets";
import type { CampusInteractSpot, CampusInteractables } from "./interactables";
import type { CampusLightmapSystem } from "./lightmapSystem";

export interface RoomGridSpec {
  roomKey: string;
  floor: number;
  floorY: number;
  room: RoomMeta;
  originX: number;
  originZ: number;
  cols: number;
  rows: number;
  /** Grid cell keys ("gx,gz") reserved for doorway clearance (cannot place floor items) */
  blockedCells: Set<string>;
}

export function getRoomKey(room: Pick<RoomMeta, "floor" | "name">): string {
  return `${room.floor || 1}F_${room.name}`;
}

export function getEffectiveSpan(spec: DecorAssetSpec, rot: number): { effW: number; effD: number } {
  const r = ((rot % 4) + 4) % 4;
  return r % 2 === 0 ? { effW: spec.spanX, effD: spec.spanZ } : { effW: spec.spanZ, effD: spec.spanX };
}

export function rotateLocalXZ(lx: number, lz: number, rot: number): { x: number; z: number } {
  // Matches Three.js Object3D.rotation.y = rot * (Math.PI / 2):
  // x' = x * cos(a) + z * sin(a), z' = -x * sin(a) + z * cos(a)
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return { x: lx, z: lz };
  if (r === 1) return { x: lz, z: -lx };
  if (r === 2) return { x: -lx, z: -lz };
  return { x: -lz, z: lx };
}

export function computeRoomGridSpec(
  room: RoomMeta,
  floorY: number,
  doors: DoorMeta[],
): RoomGridSpec {
  const b = room.bounds_three;
  const inset = 0.25;
  const usableW = Math.max(1.0, b.maxX - b.minX - inset * 2);
  const usableD = Math.max(1.0, b.maxZ - b.minZ - inset * 2);
  const cols = Math.max(2, Math.floor(usableW / DECOR_CELL_SIZE));
  const rows = Math.max(2, Math.floor(usableD / DECOR_CELL_SIZE));
  const originX = b.minX + (b.maxX - b.minX - cols * DECOR_CELL_SIZE) * 0.5;
  const originZ = b.minZ + (b.maxZ - b.minZ - rows * DECOR_CELL_SIZE) * 0.5;

  const blockedCells = new Set<string>();
  const roomDoors = doors.filter(
    (d) =>
      (d.floor || 1) === (room.floor || 1) &&
      d.openable &&
      d.center[0] >= b.minX - 0.6 &&
      d.center[0] <= b.maxX + 0.6 &&
      d.center[2] >= b.minZ - 0.6 &&
      d.center[2] <= b.maxZ + 0.6,
  );

  for (const d of roomDoors) {
    const clearRadius = Math.max(1.15, d.width * 0.5 + 0.35);
    for (let gx = 0; gx < cols; gx++) {
      const cx = originX + (gx + 0.5) * DECOR_CELL_SIZE;
      for (let gz = 0; gz < rows; gz++) {
        const cz = originZ + (gz + 0.5) * DECOR_CELL_SIZE;
        if (Math.hypot(cx - d.center[0], cz - d.center[2]) <= clearRadius) {
          blockedCells.add(`${gx},${gz}`);
        }
      }
    }
  }

  return {
    roomKey: getRoomKey(room),
    floor: room.floor || 1,
    floorY,
    room,
    originX,
    originZ,
    cols,
    rows,
    blockedCells,
  };
}

export interface ItemWorldTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  towerPos?: { x: number; y: number; z: number; rotY: number };
}

export function computeItemWorldTransform(
  grid: RoomGridSpec,
  allItems: DecorItem[],
  item: DecorItem,
): ItemWorldTransform | null {
  const spec = DECOR_ASSET_BY_ID.get(item.assetId);
  if (!spec) return null;

  if (spec.placement === "any_desk" || spec.placement === "table_only") {
    if (!item.parentId) return null;
    const parent = allItems.find((p) => p.id === item.parentId);
    if (!parent) return null;
    const parentSpec = DECOR_ASSET_BY_ID.get(parent.assetId);
    if (!parentSpec?.slots || parentSpec.slots.length === 0) return null;
    const slot = parentSpec.slots[item.slotIndex ?? 0];
    if (!slot) return null;
    const parentTf = computeItemWorldTransform(grid, allItems, parent);
    if (!parentTf) return null;

    const off = rotateLocalXZ(slot.lx, slot.lz, parent.rot);
    const extraRotY = ((((item.rot || 0) % 4) + 4) % 4) * (Math.PI / 2);
    const rotY = parentTf.rotY + slot.localRotY + extraRotY;
    const tf: ItemWorldTransform = {
      x: parentTf.x + off.x,
      y: grid.floorY + slot.ly,
      z: parentTf.z + off.z,
      rotY,
    };
    if (item.assetId === "pc_set") {
      const tOff = rotateLocalXZ(slot.towerLx, slot.towerLz, parent.rot);
      tf.towerPos = {
        x: parentTf.x + tOff.x,
        y: grid.floorY,
        z: parentTf.z + tOff.z,
        rotY,
      };
    }
    return tf;
  }

  const { effW, effD } = getEffectiveSpan(spec, item.rot);
  return {
    x: grid.originX + (item.gx + effW * 0.5) * DECOR_CELL_SIZE,
    y: grid.floorY,
    z: grid.originZ + (item.gz + effD * 0.5) * DECOR_CELL_SIZE,
    rotY: ((((item.rot % 4) + 4) % 4) * Math.PI) / 2,
  };
}

export interface DesktopSlotCandidate {
  parentId: string;
  slotIndex: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  rotY: number;
  occupied: boolean;
  compatible: boolean;
}

export function enumerateDesktopSlots(
  grid: RoomGridSpec,
  items: DecorItem[],
  assetId: DecorAssetId,
): DesktopSlotCandidate[] {
  const spec = DECOR_ASSET_BY_ID.get(assetId);
  if (!spec || (spec.placement !== "any_desk" && spec.placement !== "table_only")) {
    return [];
  }
  const occupied = new Set<string>();
  for (const it of items) {
    if (it.parentId !== undefined && it.slotIndex !== undefined) {
      occupied.add(`${it.parentId}:${it.slotIndex}`);
    }
  }
  const out: DesktopSlotCandidate[] = [];
  for (const parent of items) {
    const pSpec = DECOR_ASSET_BY_ID.get(parent.assetId);
    if (!pSpec?.slots || !pSpec.surfaceKind) continue;
    const compatible =
      spec.placement === "any_desk" ||
      (spec.placement === "table_only" && pSpec.surfaceKind === "table");
    const pTf = computeItemWorldTransform(grid, items, parent);
    if (!pTf) continue;
    pSpec.slots.forEach((slot, idx) => {
      const off = rotateLocalXZ(slot.lx, slot.lz, parent.rot);
      out.push({
        parentId: parent.id,
        slotIndex: idx,
        worldX: pTf.x + off.x,
        worldY: grid.floorY + slot.ly,
        worldZ: pTf.z + off.z,
        rotY: pTf.rotY + slot.localRotY,
        occupied: occupied.has(`${parent.id}:${idx}`),
        compatible,
      });
    });
  }
  return out;
}

export function validateFloorPlacement(
  grid: RoomGridSpec,
  items: DecorItem[],
  assetId: DecorAssetId,
  gx: number,
  gz: number,
  rot: number,
  ignoreItemId?: string,
): { ok: boolean; reason?: string } {
  const spec = DECOR_ASSET_BY_ID.get(assetId);
  if (!spec) return { ok: false, reason: "未知资产" };
  const r = ((rot % 4) + 4) % 4;
  const { effW, effD } = getEffectiveSpan(spec, r);

  if (gx < 0 || gz < 0 || gx + effW > grid.cols || gz + effD > grid.rows) {
    return { ok: false, reason: "超出房间网格边界" };
  }

  // Wall-mounted rule (blackboard_podium must have its back flush against a room wall!)
  if (spec.placement === "wall") {
    const flushNorth = r === 0 && gz === 0;
    const flushWest = r === 1 && gx === 0;
    const flushSouth = r === 2 && gz + effD === grid.rows;
    const flushEast = r === 3 && gx + effW === grid.cols;
    if (!flushNorth && !flushWest && !flushSouth && !flushEast) {
      return { ok: false, reason: "黑板与讲台必须紧贴房间墙面放置（按 R 旋转朝向）" };
    }
  }

  // Door clearance check
  for (let x = gx; x < gx + effW; x++) {
    for (let z = gz; z < gz + effD; z++) {
      if (grid.blockedCells.has(`${x},${z}`)) {
        return { ok: false, reason: "门口通行区域禁止摆放家具" };
      }
    }
  }

  // Overlap check against existing floor/wall items
  for (const other of items) {
    if (other.id === ignoreItemId) continue;
    const oSpec = DECOR_ASSET_BY_ID.get(other.assetId);
    if (!oSpec || oSpec.placement === "any_desk" || oSpec.placement === "table_only") continue;
    const { effW: ow, effD: od } = getEffectiveSpan(oSpec, other.rot);
    const overlap =
      gx < other.gx + ow &&
      gx + effW > other.gx &&
      gz < other.gz + od &&
      gz + effD > other.gz;
    if (overlap) {
      return { ok: false, reason: "与已有家具位置重叠" };
    }
  }

  return { ok: true };
}

/**
 * Manages live 3D rendering, collisions, interactive spots & room locks for all 46 decoratable rooms.
 */
export class CampusDecorManager {
  readonly group = new THREE.Group();
  private readonly meta: CampusMeta;
  private readonly nav: CampusNavigation;
  private readonly interactables: CampusInteractables;
  private readonly lightmaps: CampusLightmapSystem;
  private readonly onSceneChanged?: () => void;

  private readonly gridByRoomKey = new Map<string, RoomGridSpec>();
  private readonly roomGroups = new Map<string, THREE.Group>();
  private readonly savedDecorations = new Map<string, RoomDecorationData>();
  private readonly roomLocks = new Map<string, RoomDecorLock>();
  private readonly takenGuitars = new Set<string>();

  constructor(
    meta: CampusMeta,
    nav: CampusNavigation,
    interactables: CampusInteractables,
    lightmaps: CampusLightmapSystem,
    onSceneChanged?: () => void,
  ) {
    this.meta = meta;
    this.nav = nav;
    this.interactables = interactables;
    this.lightmaps = lightmaps;
    this.onSceneChanged = onSceneChanged;
    this.group.name = "CampusDynamicDecorations";

    const floorY = (f: number) =>
      meta.floors?.[String(f)]?.floor_y ?? meta.floor1_y + (f - 1) * (meta.floor_height ?? 3.6);

    for (const rm of meta.rooms) {
      if (!rm.decoratable) continue;
      const spec = computeRoomGridSpec(rm, floorY(rm.floor || 1), meta.doors || []);
      this.gridByRoomKey.set(spec.roomKey, spec);
    }
  }

  getRoomGridSpec(roomKey: string): RoomGridSpec | null {
    return this.gridByRoomKey.get(roomKey) || null;
  }

  getRoomGroup(roomKey: string): THREE.Group | null {
    return this.roomGroups.get(roomKey) || null;
  }

  getSavedItems(roomKey: string): DecorItem[] {
    const saved = this.savedDecorations.get(roomKey);
    return saved ? saved.items.map((it) => ({ ...it })) : [];
  }

  setAllLocks(locks: Record<string, RoomDecorLock>): void {
    this.roomLocks.clear();
    for (const [k, v] of Object.entries(locks || {})) {
      if (v) this.roomLocks.set(k, v);
    }
  }

  setRoomLock(roomKey: string, lock: RoomDecorLock | null): void {
    if (lock) this.roomLocks.set(roomKey, lock);
    else this.roomLocks.delete(roomKey);
  }

  getRoomLock(roomKey: string): RoomDecorLock | null {
    return this.roomLocks.get(roomKey) || null;
  }

  setGuitarTaken(roomKey: string, itemId: string, taken: boolean): void {
    const key = `${roomKey}:${itemId}`;
    if (taken) this.takenGuitars.add(key);
    else this.takenGuitars.delete(key);

    const rGroup = this.roomGroups.get(roomKey);
    if (!rGroup) return;
    for (const child of rGroup.children) {
      if (child.userData?.decorItemId === itemId) {
        const body =
          child.getObjectByName("Decor_GuitarBodyGroup") ||
          child.getObjectByName("Decor_HandheldInstrumentGroup");
        if (body) body.visible = !taken;
      }
    }
  }

  loadAllDecorations(list: RoomDecorationData[]): void {
    for (const dec of list) {
      this.applyRoomDecoration(dec);
    }
  }

  applyRoomDecoration(dec: RoomDecorationData): void {
    this.savedDecorations.set(dec.roomKey, dec);
    this.rebuildRoomVisualsAndPhysics(dec.roomKey, dec.items, true);
  }

  /** Renders draft items in real time while editing without overwriting saved state or physics yet. */
  previewRoomItems(roomKey: string, draftItems: DecorItem[]): void {
    this.rebuildRoomVisualsAndPhysics(roomKey, draftItems, false);
  }

  /** Restores saved visuals & physics (e.g. when discarding edits on ESC). */
  restoreSavedRoom(roomKey: string): void {
    const saved = this.savedDecorations.get(roomKey);
    this.rebuildRoomVisualsAndPhysics(roomKey, saved ? saved.items : [], true);
  }

  private rebuildRoomVisualsAndPhysics(
    roomKey: string,
    items: DecorItem[],
    syncPhysics: boolean,
  ): void {
    const grid = this.gridByRoomKey.get(roomKey);
    if (!grid) return;

    // Remove previous room group
    const prev = this.roomGroups.get(roomKey);
    if (prev) {
      this.group.remove(prev);
      this.roomGroups.delete(roomKey);
    }

    const rGroup = new THREE.Group();
    rGroup.name = `DecorRoom_${roomKey}`;

    const colliders: FurnitureColliderMeta[] = [];
    const spots: CampusInteractSpot[] = [];
    const dynamicBlackboards: Array<{
      boardKey: string;
      boardLabel: string;
      worldPos: THREE.Vector3;
      rotY: number;
    }> = [];

    for (const item of items) {
      const spec = DECOR_ASSET_BY_ID.get(item.assetId);
      if (!spec) continue;
      const tf = computeItemWorldTransform(grid, items, item);
      if (!tf) continue;

      const meshGroup = buildDecorAssetMesh(item.assetId);
      meshGroup.position.set(tf.x, tf.y, tf.z);
      meshGroup.rotation.y = tf.rotY;
      meshGroup.userData.decorItemId = item.id;
      if (
        (item.assetId === "guitar_stand" ||
          item.assetId === "bass_stand" ||
          item.assetId === "trumpet_stand" ||
          item.assetId === "violin_case") &&
        this.takenGuitars.has(`${roomKey}:${item.id}`)
      ) {
        const body =
          meshGroup.getObjectByName("Decor_GuitarBodyGroup") ||
          meshGroup.getObjectByName("Decor_HandheldInstrumentGroup");
        if (body) body.visible = false;
      }
      rGroup.add(meshGroup);

      if (tf.towerPos) {
        const tower = buildPcTowerMesh();
        tower.position.set(tf.towerPos.x, tf.towerPos.y, tf.towerPos.z);
        tower.rotation.y = tf.towerPos.rotY;
        tower.userData.decorItemId = item.id;
        rGroup.add(tower);
      }

      if (!syncPhysics) continue;

      // Build rotated AABB colliders for floor/wall items
      if (spec.colliders) {
        for (const box of spec.colliders) {
          const corners = [
            rotateLocalXZ(box.minX, box.minZ, item.rot),
            rotateLocalXZ(box.maxX, box.minZ, item.rot),
            rotateLocalXZ(box.minX, box.maxZ, item.rot),
            rotateLocalXZ(box.maxX, box.maxZ, item.rot),
          ];
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const c of corners) {
            const wx = tf.x + c.x;
            const wz = tf.z + c.z;
            if (wx < minX) minX = wx;
            if (wx > maxX) maxX = wx;
            if (wz < minZ) minZ = wz;
            if (wz > maxZ) maxZ = wz;
          }
          const chairId =
            box.seatIndex !== undefined ? `decor_${item.id}_seat_${box.seatIndex}` : undefined;
          colliders.push({
            floor: grid.floor,
            minX,
            maxX,
            minZ,
            maxZ,
            name: `${grid.room.name}${spec.name}`,
            chairId,
          });
        }
      }

      // Build sittable seat spots ([R] key)
      if (spec.seats) {
        spec.seats.forEach((s, idx) => {
          const seatOff = rotateLocalXZ(s.lx, s.lz, item.rot);
          const standOff = rotateLocalXZ(s.standLx, s.standLz, item.rot);
          const cid = `decor_${item.id}_seat_${idx}`;
          spots.push({
            id: cid,
            kind: "seat",
            label: `坐在「${grid.room.name}」${s.labelSuffix}上`,
            pos: new THREE.Vector3(tf.x + seatOff.x, grid.floorY, tf.z + seatOff.z),
            standPos: new THREE.Vector3(tf.x + standOff.x, grid.floorY, tf.z + standOff.z),
            radius: 1.25,
            roomId: grid.room.name,
            roomKey,
            itemId: item.id,
            chairId: cid,
            seatAction: "Act_Sit",
            seatRotY: tf.rotY + s.localRotY,
          });
        });
      }

      // Build interactive item spots ([E] key)
      if (spec.actionKind && spec.actionLabel) {
        const [alx, alz] = spec.actionLocalPos || [0, 0];
        const aOff =
          spec.placement === "any_desk" || spec.placement === "table_only"
            ? { x: 0, z: 0 }
            : rotateLocalXZ(alx, alz, item.rot);
        const interactPos = new THREE.Vector3(tf.x + aOff.x, grid.floorY, tf.z + aOff.z);

        if (spec.actionKind === "blackboard") {
          const boardKey = `decor_bb_${roomKey}_${item.id}`;
          const boardOff = rotateLocalXZ(0, -0.925, item.rot);
          dynamicBlackboards.push({
            boardKey,
            boardLabel: `${grid.room.name} 黑板`,
            worldPos: new THREE.Vector3(tf.x + boardOff.x, grid.floorY + 1.63, tf.z + boardOff.z),
            rotY: tf.rotY,
          });
          spots.push({
            id: `spot_${boardKey}`,
            kind: "blackboard",
            label: `书写 / 涂鸦「${grid.room.name} 黑板」`,
            pos: interactPos,
            radius: 2.4,
            roomId: boardKey,
            roomKey,
            itemId: item.id,
          });
        } else {
          spots.push({
            id: `spot_${roomKey}_${item.id}`,
            kind: spec.actionKind,
            label: spec.actionLabel,
            pos: interactPos,
            radius: spec.placement === "any_desk" || spec.placement === "table_only" ? 1.7 : 1.6,
            roomId: grid.room.name,
            roomKey,
            itemId: item.id,
          });
        }
      }
    }

    // Hook baked light-volume illumination onto all newly created dynamic furniture meshes
    this.lightmaps.attachToObject(rGroup);
    this.group.add(rGroup);
    this.roomGroups.set(roomKey, rGroup);

    if (syncPhysics) {
      this.nav.setDynamicRoomColliders(roomKey, grid.floor, colliders);
      this.interactables.setDynamicRoomInteractables(roomKey, spots, dynamicBlackboards);
    }
    this.onSceneChanged?.();
  }
}
