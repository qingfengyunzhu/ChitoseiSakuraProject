import type {
  CampusMeta,
  DoorMeta,
  FurnitureColliderMeta,
  RoomMeta,
  StairFlightMeta,
  WallSegmentMeta,
} from "../types";

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export interface MoveResult {
  x: number;
  y: number;
  z: number;
  floor: number;
  isIndoors: boolean;
  blockedReason?: string;
  zoneLabel: string;
}

const PLAYER_RADIUS = 0.21;

function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { cx: number; cz: number; distSq: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  }
  const cx = ax + t * vx;
  const cz = az + t * vz;
  const dx = px - cx;
  const dz = pz - cz;
  return { cx, cz, distSq: dx * dx + dz * dz };
}

function segmentsCross(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const orient = (x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) =>
    (x2 - x1) * (z3 - z1) - (z2 - z1) * (x3 - x1);
  const o1 = orient(ax, az, bx, bz, cx, cz);
  const o2 = orient(ax, az, bx, bz, dx, dz);
  const o3 = orient(cx, cz, dx, dz, ax, az);
  const o4 = orient(cx, cz, dx, dz, bx, bz);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function evalStairProgress(stair: StairFlightMeta, x: number, z: number): number {
  const { minX, maxX, minZ, maxZ, direction, landing } = stair;
  if (direction === "N") {
    // Blender +Y => Three.js -Z: bottom at maxZ - landing, top at minZ + landing
    const run = Math.max(0.5, maxZ - minZ - 2 * landing);
    return Math.max(0, Math.min(1, (maxZ - landing - z) / run));
  }
  if (direction === "S") {
    const run = Math.max(0.5, maxZ - minZ - 2 * landing);
    return Math.max(0, Math.min(1, (z - (minZ + landing)) / run));
  }
  if (direction === "E") {
    const run = Math.max(0.5, maxX - minX - 2 * landing);
    return Math.max(0, Math.min(1, (x - (minX + landing)) / run));
  }
  // W
  const run = Math.max(0.5, maxX - minX - 2 * landing);
  return Math.max(0, Math.min(1, (maxX - landing - x) / run));
}

function pointInStair(stair: StairFlightMeta, x: number, z: number, pad = 0.05): boolean {
  return (
    x >= stair.minX - pad &&
    x <= stair.maxX + pad &&
    z >= stair.minZ - pad &&
    z <= stair.maxZ + pad
  );
}

/**
 * Multi-Floor (1F / 2F / 3F) Wall-Segment, Swinging-Door, Furniture AABB & Smooth Staircase Collision Engine.
 * Strictly keeps outdoor exploration inside the fenced school perimeter.
 */
export class CampusNavigation {
  readonly meta: CampusMeta;
  private readonly grids = new Map<number, Uint8Array>();
  private readonly roomIdGrids = new Map<number, Uint8Array>();
  private readonly floorY = new Map<number, number>();
  private readonly roomByFloorAndId = new Map<string, RoomMeta>();
  private readonly wallsByFloor = new Map<number, WallSegmentMeta[]>();
  private readonly doorsByFloor = new Map<number, DoorMeta[]>();
  private readonly furnitureByFloor = new Map<number, FurnitureColliderMeta[]>();
  private readonly dynamicFurnitureByRoom = new Map<
    string,
    { floor: number; boxes: FurnitureColliderMeta[] }
  >();
  private readonly stairs: StairFlightMeta[];
  private readonly openDoorIds = new Set<string>();
  private seatedChairId: string | null = null;
  private readonly worldMaxX: number;
  private readonly worldMaxY: number;

  constructor(meta: CampusMeta) {
    this.meta = meta;
    this.worldMaxX = meta.grid_w * meta.cell_m;
    this.worldMaxY = meta.grid_h * meta.cell_m;
    this.stairs = meta.stairs || [];

    if (meta.floors) {
      for (const fnum of [1, 2, 3]) {
        const fg = meta.floors[String(fnum)];
        if (fg) {
          this.grids.set(fnum, decodeBase64Bytes(fg.grid_b64));
          this.roomIdGrids.set(fnum, decodeBase64Bytes(fg.room_id_grid_b64));
          this.floorY.set(fnum, fg.floor_y);
        }
      }
    }
    if (!this.grids.has(1)) {
      this.grids.set(1, decodeBase64Bytes(meta.grid_b64));
      this.roomIdGrids.set(1, decodeBase64Bytes(meta.room_id_grid_b64));
      this.floorY.set(1, meta.floor1_y);
    }

    for (const fnum of [1, 2, 3, 4]) {
      this.wallsByFloor.set(fnum, []);
      this.doorsByFloor.set(fnum, []);
      this.furnitureByFloor.set(fnum, []);
    }
    if (!this.floorY.has(4)) {
      this.floorY.set(4, (this.floorY.get(1) ?? meta.floor1_y) + (meta.floor_height ?? 3.6) * 3);
    }

    for (const rm of meta.rooms) {
      this.roomByFloorAndId.set(`${rm.floor || 1}_${rm.id}`, rm);
    }
    for (const w of meta.walls || []) {
      const f = w.floor || 1;
      this.wallsByFloor.get(f)?.push(w);
    }
    for (const d of meta.doors || []) {
      const f = d.floor || 1;
      this.doorsByFloor.get(f)?.push(d);
    }
    for (const furn of meta.furniture_colliders || []) {
      const f = furn.floor || 1;
      this.furnitureByFloor.get(f)?.push(furn);
    }

    // Ensure 2F 校史馆 center office desk & chair colliders are always registered
    if (meta.open_standalone_bounds?.museum) {
      const f2Furn = this.furnitureByFloor.get(2);
      if (f2Furn && !f2Furn.some((x) => x.name === "校史馆2F办公桌")) {
        f2Furn.push(
          {
            floor: 2,
            minX: 25.12,
            maxX: 26.48,
            minZ: -58.88,
            maxZ: -58.12,
            name: "校史馆2F办公桌",
          },
          {
            floor: 2,
            minX: 25.54,
            maxX: 26.06,
            minZ: -59.48,
            maxZ: -58.96,
            name: "校史馆2F办公椅",
            chairId: "chair_2f_museum_desk",
          },
        );
      }
    }
  }

  setDoorOpen(doorId: string, open: boolean): void {
    if (open) this.openDoorIds.add(doorId);
    else this.openDoorIds.delete(doorId);
  }

  isDoorOpen(doorId: string): boolean {
    return this.openDoorIds.has(doorId);
  }

  setSeatedChairId(chairId: string | null): void {
    this.seatedChairId = chairId;
  }

  setDynamicRoomColliders(roomKey: string, floor: number, boxes: FurnitureColliderMeta[]): void {
    if (boxes.length === 0) {
      this.dynamicFurnitureByRoom.delete(roomKey);
    } else {
      this.dynamicFurnitureByRoom.set(roomKey, { floor, boxes });
    }
  }

  getRoomAt(x: number, z: number, y: number): RoomMeta | null {
    const floor = this.floorFromY(y);
    const col = Math.floor(x / this.meta.cell_m);
    const row = Math.floor(this.meta.grid_h + z / this.meta.cell_m);
    if (col < 0 || col >= this.meta.grid_w || row < 0 || row >= this.meta.grid_h) {
      return null;
    }
    const rgrid = this.roomIdGrids.get(floor) || this.roomIdGrids.get(1)!;
    const rid = rgrid[row * this.meta.grid_w + col];
    if (!rid) return null;
    return this.roomByFloorAndId.get(`${floor}_${rid}`) || null;
  }

  floorFromY(y: number): number {
    const f1 = this.floorY.get(1) ?? 0.3;
    const fh = this.meta.floor_height ?? 3.6;
    if (y >= f1 + fh * 2.5) return 4;
    if (y >= f1 + fh * 1.5) return 3;
    if (y >= f1 + fh * 0.5) return 2;
    return 1;
  }

  worldToCell(x: number, z: number): { col: number; row: number } {
    const blenderY = -z;
    const col = Math.floor(x / this.meta.cell_m);
    const row = Math.floor(this.meta.grid_h - blenderY / this.meta.cell_m);
    return { col, row };
  }

  private sampleCell(floor: number, col: number, row: number): { cid: number; roomId: number } {
    if (col < 0 || col >= this.meta.grid_w || row < 0 || row >= this.meta.grid_h) {
      return { cid: -1, roomId: 0 };
    }
    const g = this.grids.get(floor);
    const rg = this.roomIdGrids.get(floor);
    if (!g || !rg) return { cid: -1, roomId: 0 };
    const idx = row * this.meta.grid_w + col;
    return { cid: g[idx], roomId: rg[idx] };
  }

  private findActiveStair(x: number, z: number, currentY: number): {
    stair: StairFlightMeta;
    t: number;
    y: number;
  } | null {
    const matches = this.stairs.filter((s) => pointInStair(s, x, z, 0.04));
    if (matches.length === 0) return null;

    // Evaluate height on each matching flight (1F->2F and/or 2F->3F) and pick the one closest to currentY
    let best: { stair: StairFlightMeta; t: number; y: number; diff: number } | null = null;
    for (const s of matches) {
      const t = evalStairProgress(s, x, z);
      const sy = s.y0 + t * (s.y1 - s.y0);
      const diff = Math.abs(sy - currentY);
      // Only engage a flight if player's current elevation is reasonably close to the step height at (x, z)
      if (diff <= 1.25 && (!best || diff < best.diff)) {
        best = { stair: s, t, y: sy, diff };
      }
    }
    return best ? { stair: best.stair, t: best.t, y: best.y } : null;
  }

  private checkPointCell(
    x: number,
    z: number,
    currentY: number,
  ): { ok: boolean; groundY: number; floor: number; isIndoors: boolean; reason?: string; zone: string } {
    const margin = 1.2;
    if (x < margin || x > this.worldMaxX - margin || -z < margin || -z > this.worldMaxY - margin) {
      return {
        ok: false,
        groundY: currentY,
        floor: this.floorFromY(currentY),
        isIndoors: false,
        reason: "已到达校园围墙边界",
        zone: "校园边界",
      };
    }

    // 1. Check active interior staircase flight first (smooth 1F <-> 2F <-> 3F <-> 4F elevation)
    const stairHit = this.findActiveStair(x, z, currentY);
    if (stairHit) {
      const fl = stairHit.t >= 0.5 ? stairHit.stair.toFloor : stairHit.stair.fromFloor;
      const isDomeExit = stairHit.stair.toFloor === 4 && stairHit.t >= 0.85;
      return {
        ok: true,
        groundY: stairHit.y,
        floor: fl,
        isIndoors: !isDomeExit,
        zone: `${fl}F · ${stairHit.stair.name}`,
      };
    }

    const floor = this.floorFromY(currentY);
    const { col, row } = this.worldToCell(x, z);
    const { cid, roomId } = this.sampleCell(floor, col, row);
    const ct = this.meta.cell_types;
    const zf = this.floorY.get(floor) ?? this.meta.floor1_y;

    // 2. Room cell on current floor (all rooms on 1F/2F/3F are open!)
    if (roomId > 0) {
      const rm = this.roomByFloorAndId.get(`${floor}_${roomId}`);
      return {
        ok: true,
        groundY: zf,
        floor,
        isIndoors: true,
        zone: `${floor}F · ${rm?.name || "教室"}`,
      };
    }

    // 3. Corridor / 3F Skybridge
    if (cid === ct.corridor) {
      return {
        ok: true,
        groundY: zf,
        floor,
        isIndoors: true,
        zone: `${floor}F · 教学楼走廊`,
      };
    }
    if (ct.skybridge !== undefined && cid === ct.skybridge) {
      return {
        ok: true,
        groundY: zf,
        floor,
        isIndoors: true,
        zone: "3F · 空中连廊",
      };
    }

    // 4. Stair cell (landing edge where player may have just arrived on 2F/3F)
    if (cid === ct.stair) {
      return {
        ok: true,
        groundY: zf,
        floor,
        isIndoors: true,
        zone: `${floor}F · 楼梯间`,
      };
    }

    // 5. Open Multi-Floor Standalone Venues (School History Museum 1F-2F, Observatory 1F-4F, Gym 1, Equipment Shed, Playground)
    const openVenues = this.meta.open_standalone_bounds;
    const multiFloorVenues = [openVenues?.museum, openVenues?.observatory];
    for (const venue of multiFloorVenues) {
      if (!venue) continue;
      if (x >= venue.minX && x <= venue.maxX && z >= venue.minZ && z <= venue.maxZ) {
        const maxFl = venue.maxFloor ?? 1;
        if (floor <= maxFl) {
          const gy = venue.floorYs?.[floor - 1] ?? venue.groundY + (floor - 1) * (this.meta.floor_height ?? 3.6);
          const isOutdoorFloor = Boolean(venue.outdoorFloors?.includes(floor));
          const zoneLabel =
            floor === 4 && venue === openVenues?.observatory
              ? "4F · 天文台穹顶层"
              : `${floor}F · ${venue.label}`;
          return {
            ok: true,
            groundY: gy,
            floor,
            isIndoors: isOutdoorFloor ? false : venue.isIndoors,
            zone: zoneLabel,
          };
        }
      }
    }

    // 6. On 2F/3F (Main Building), prevent walking off atrium railing or into outside air
    if (floor >= 2) {
      if (ct.atrium !== undefined && cid === ct.atrium) {
        return {
          ok: false,
          groundY: zf,
          floor,
          isIndoors: true,
          zone: `${floor}F · 中庭栏杆`,
        };
      }
      return {
        ok: false,
        groundY: zf,
        floor,
        isIndoors: true,
        zone: `${floor}F · 教学楼`,
      };
    }

    // 7. Open 1F Standalone Venues: First Gymnasium Corridor, First Gymnasium (第一体育馆), Equipment Shed & Playground
    const gym1Corr = openVenues?.gym_1_corridor;
    if (
      gym1Corr &&
      x >= gym1Corr.minX &&
      x <= gym1Corr.maxX &&
      z >= gym1Corr.minZ &&
      z <= gym1Corr.maxZ
    ) {
      return {
        ok: true,
        groundY: gym1Corr.groundY,
        floor: 1,
        isIndoors: true,
        zone: gym1Corr.label,
      };
    }

    const gym1 = openVenues?.gym_1;
    if (gym1 && x >= gym1.minX && x <= gym1.maxX && z >= gym1.minZ && z <= gym1.maxZ) {
      const stg = gym1.stage;
      if (stg && x >= stg.minX && x <= stg.maxX && z >= stg.minZ && z <= stg.stairMaxZ) {
        if (z <= stg.maxZ) {
          // On stage deck — block climbing sheer front apron directly unless already elevated via center stairs
          if (currentY < stg.topY - 0.42 && (x < stg.stairMinX - 0.1 || x > stg.stairMaxX + 0.1)) {
            return {
              ok: false,
              groundY: gym1.groundY,
              floor: 1,
              isIndoors: true,
              zone: "1F · 第一体育馆",
            };
          }
          return {
            ok: true,
            groundY: stg.topY,
            floor: 1,
            isIndoors: true,
            zone: "1F · 第一体育馆舞台",
          };
        }
        // Center wooden stage stairs (smooth ramp from floor to stage deck)
        if (x >= stg.stairMinX && x <= stg.stairMaxX) {
          const t = Math.max(
            0,
            Math.min(1, (stg.stairMaxZ - z) / Math.max(0.2, stg.stairMaxZ - stg.maxZ)),
          );
          return {
            ok: true,
            groundY: gym1.groundY + t * (stg.topY - gym1.groundY),
            floor: 1,
            isIndoors: true,
            zone: "1F · 第一体育馆舞台台阶",
          };
        }
      }
      return {
        ok: true,
        groundY: gym1.groundY,
        floor: 1,
        isIndoors: true,
        zone: gym1.label,
      };
    }

    const shed = openVenues?.playground_shed;
    if (shed && x >= shed.minX && x <= shed.maxX && z >= shed.minZ && z <= shed.maxZ) {
      return {
        ok: true,
        groundY: shed.groundY,
        floor: 1,
        isIndoors: true,
        zone: shed.label,
      };
    }

    const pg = openVenues?.playground;
    if (pg && x >= pg.minX && x <= pg.maxX && z >= pg.minZ && z <= pg.maxZ) {
      return {
        ok: true,
        groundY: pg.groundY,
        floor: 1,
        isIndoors: false,
        zone: pg.label,
      };
    }

    // 7. Other 1F Standalone building exteriors (not interior-modeled yet)
    if (cid === ct.orange_l || cid === ct.orange_d) {
      return {
        ok: false,
        groundY: this.meta.outdoor_y,
        floor: 1,
        isIndoors: false,
        reason: "该独立场馆内部暂未开放",
        zone: "室外 · 校园庭院",
      };
    }

    // 7. 1F Outdoor Campus Grounds
    let zone = "室外 · 校园广场";
    let groundY = this.meta.outdoor_y;
    if (cid === ct.courtyard) {
      zone = "室外 · 中庭广场";
      groundY = 0.05;
    } else if (cid === ct.road) {
      zone = "室外 · 校园步道";
      groundY = 0.04;
    } else if (cid === ct.parking) {
      zone = "室外 · 停车区";
      groundY = 0.045;
    } else if (x >= 190 && x <= 260 && -z >= 15 && -z <= 125) {
      zone = "室外 · 操场";
      groundY = 0.05;
    }

    return { ok: true, groundY, floor: 1, isIndoors: false, zone };
  }

  resolveMove(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    currentY = 0.3,
  ): MoveResult {
    let x = toX;
    let z = toZ;
    let blockedReason: string | undefined;

    const floor = this.floorFromY(currentY);
    const walls = this.wallsByFloor.get(floor) || [];
    const doors = this.doorsByFloor.get(floor) || [];
    const furniture = this.furnitureByFloor.get(floor) || [];

    for (let iter = 0; iter < 4; iter++) {
      // 1. Solid wall segments on current floor
      for (const w of walls) {
        const pad = PLAYER_RADIUS + w.thick * 0.5 + 0.05;
        if (
          x < Math.min(w.x0, w.x1) - pad ||
          x > Math.max(w.x0, w.x1) + pad ||
          z < Math.min(w.z0, w.z1) - pad ||
          z > Math.max(w.z0, w.z1) + pad
        ) {
          continue;
        }
        const minDist = PLAYER_RADIUS + w.thick * 0.5;
        const { cx, cz, distSq } = closestPointOnSegment(x, z, w.x0, w.z0, w.x1, w.z1);
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = minDist - dist;
            x += ((x - cx) / dist) * push;
            z += ((z - cz) / dist) * push;
          } else {
            x = fromX;
            z = fromZ;
          }
        }
      }

      // 2. Closed doors on current floor
      for (const d of doors) {
        if (d.openable && this.openDoorIds.has(d.id)) continue;
        const ax = d.p0[0];
        const az = d.p0[2];
        const bx = d.p1[0];
        const bz = d.p1[2];
        const pad = PLAYER_RADIUS + 0.14;
        if (
          x < Math.min(ax, bx) - pad ||
          x > Math.max(ax, bx) + pad ||
          z < Math.min(az, bz) - pad ||
          z > Math.max(az, bz) + pad
        ) {
          continue;
        }
        const minDist = PLAYER_RADIUS + 0.08;
        const { cx, cz, distSq } = closestPointOnSegment(x, z, ax, az, bx, bz);
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = minDist - dist;
            x += ((x - cx) / dist) * push;
            z += ((z - cz) / dist) * push;
          } else {
            x = fromX;
            z = fromZ;
          }
          blockedReason = d.openable
            ? `按 E 打开「${d.roomName}」门`
            : `「${d.roomName || "通道"}」暂未开放`;
        }
      }

      // 3. Static + dynamic player-decorated Furniture AABBs on current floor
      const dynLists: FurnitureColliderMeta[][] = [furniture];
      for (const entry of this.dynamicFurnitureByRoom.values()) {
        if (entry.floor === floor && entry.boxes.length > 0) {
          dynLists.push(entry.boxes);
        }
      }
      for (const flist of dynLists) {
        for (const f of flist) {
          if (this.seatedChairId && f.chairId === this.seatedChairId) continue;
          if (
            x < f.minX - PLAYER_RADIUS ||
            x > f.maxX + PLAYER_RADIUS ||
            z < f.minZ - PLAYER_RADIUS ||
            z > f.maxZ + PLAYER_RADIUS
          ) {
            continue;
          }
          const clampedX = Math.max(f.minX, Math.min(f.maxX, x));
          const clampedZ = Math.max(f.minZ, Math.min(f.maxZ, z));
          const dx = x - clampedX;
          const dz = z - clampedZ;
          const distSq = dx * dx + dz * dz;
          if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
            if (distSq > 1e-7) {
              const dist = Math.sqrt(distSq);
              const push = PLAYER_RADIUS - dist;
              x += (dx / dist) * push;
              z += (dz / dist) * push;
            } else {
              const dl = Math.abs(x - f.minX);
              const dr = Math.abs(f.maxX - x);
              const dt = Math.abs(z - f.minZ);
              const db = Math.abs(f.maxZ - z);
              const m = Math.min(dl, dr, dt, db);
              if (m === dl) x = f.minX - PLAYER_RADIUS;
              else if (m === dr) x = f.maxX + PLAYER_RADIUS;
              else if (m === dt) z = f.minZ - PLAYER_RADIUS;
              else z = f.maxZ + PLAYER_RADIUS;
            }
          }
        }
      }
    }

    // 4. Anti-tunneling segment check against current floor walls & closed doors
    for (const w of walls) {
      if (segmentsCross(fromX, fromZ, x, z, w.x0, w.z0, w.x1, w.z1)) {
        x = fromX;
        z = fromZ;
        break;
      }
    }
    for (const d of doors) {
      if (d.openable && this.openDoorIds.has(d.id)) continue;
      if (segmentsCross(fromX, fromZ, x, z, d.p0[0], d.p0[2], d.p1[0], d.p1[2])) {
        x = fromX;
        z = fromZ;
        blockedReason = d.openable
          ? `按 E 打开「${d.roomName}」门`
          : `「${d.roomName || "通道"}」暂未开放`;
        break;
      }
    }

    const cellCheck = this.checkPointCell(x, z, currentY);
    if (!cellCheck.ok) {
      const slideX = this.checkPointCell(x, fromZ, currentY);
      if (slideX.ok) {
        return {
          x,
          y: slideX.groundY,
          z: fromZ,
          floor: slideX.floor,
          isIndoors: slideX.isIndoors,
          blockedReason: blockedReason || cellCheck.reason,
          zoneLabel: slideX.zone,
        };
      }
      const slideZ = this.checkPointCell(fromX, z, currentY);
      if (slideZ.ok) {
        return {
          x: fromX,
          y: slideZ.groundY,
          z,
          floor: slideZ.floor,
          isIndoors: slideZ.isIndoors,
          blockedReason: blockedReason || cellCheck.reason,
          zoneLabel: slideZ.zone,
        };
      }
      const stay = this.checkPointCell(fromX, fromZ, currentY);
      return {
        x: fromX,
        y: stay.groundY,
        z: fromZ,
        floor: stay.floor,
        isIndoors: stay.isIndoors,
        blockedReason: blockedReason || cellCheck.reason,
        zoneLabel: stay.zone,
      };
    }

    return {
      x,
      y: cellCheck.groundY,
      z,
      floor: cellCheck.floor,
      isIndoors: cellCheck.isIndoors,
      blockedReason,
      zoneLabel: cellCheck.zone,
    };
  }

  getZoneAt(
    x: number,
    z: number,
    currentY = 0.3,
  ): { groundY: number; floor: number; isIndoors: boolean; zoneLabel: string } {
    const res = this.checkPointCell(x, z, currentY);
    return {
      groundY: res.groundY,
      floor: res.floor,
      isIndoors: res.isIndoors,
      zoneLabel: res.zone,
    };
  }
}
