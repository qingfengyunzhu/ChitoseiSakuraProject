import type {
  CampusMeta,
  DoorMeta,
  FurnitureColliderMeta,
  RoomMeta,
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
  blockedReason?: string;
  zoneLabel: string;
}

// 0.21m radius (0.42m diameter) fits comfortably down classroom desk aisles while blocking desks/walls cleanly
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

/**
 * Exact 1F wall-segment + closed-door + classroom furniture (desks, chairs, podiums, bookshelves, pianos)
 * collision controller.
 */
export class CampusNavigation {
  readonly meta: CampusMeta;
  private readonly grid: Uint8Array;
  private readonly roomIdGrid: Uint8Array;
  private readonly openRooms = new Set<number>();
  private readonly roomById = new Map<number, RoomMeta>();
  private readonly walls: WallSegmentMeta[];
  private readonly doors: DoorMeta[];
  private readonly furniture: FurnitureColliderMeta[];
  private readonly openDoorIds = new Set<string>();
  private seatedChairId: string | null = null;
  private readonly worldMaxX: number;
  private readonly worldMaxY: number;

  constructor(meta: CampusMeta) {
    this.meta = meta;
    this.grid = decodeBase64Bytes(meta.grid_b64);
    this.roomIdGrid = decodeBase64Bytes(meta.room_id_grid_b64);
    for (const id of meta.open_room_ids) this.openRooms.add(id);
    for (const rm of meta.rooms) this.roomById.set(rm.id, rm);
    this.walls = meta.walls || [];
    this.doors = meta.doors || [];
    this.furniture = meta.furniture_colliders || [];
    this.worldMaxX = meta.grid_w * meta.cell_m;
    this.worldMaxY = meta.grid_h * meta.cell_m;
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

  worldToCell(x: number, z: number): { col: number; row: number } {
    const blenderY = -z;
    const col = Math.floor(x / this.meta.cell_m);
    const row = Math.floor(this.meta.grid_h - blenderY / this.meta.cell_m);
    return { col, row };
  }

  private sampleCell(col: number, row: number): { cid: number; roomId: number } {
    if (col < 0 || col >= this.meta.grid_w || row < 0 || row >= this.meta.grid_h) {
      return { cid: -1, roomId: 0 };
    }
    const idx = row * this.meta.grid_w + col;
    return { cid: this.grid[idx], roomId: this.roomIdGrid[idx] };
  }

  private checkPointCell(
    x: number,
    z: number,
  ): { ok: boolean; groundY: number; reason?: string; zone: string } {
    const margin = 1.0;
    if (x < margin || x > this.worldMaxX - margin || -z < margin || -z > this.worldMaxY - margin) {
      return { ok: false, groundY: 0, reason: "已到达校园围墙边界", zone: "校园边界" };
    }

    const { col, row } = this.worldToCell(x, z);
    const { cid, roomId } = this.sampleCell(col, row);
    const ct = this.meta.cell_types;

    if (roomId > 0) {
      const rm = this.roomById.get(roomId);
      if (this.openRooms.has(roomId)) {
        return {
          ok: true,
          groundY: this.meta.floor1_y,
          zone: `1F · ${rm?.name || "开放教室"}`,
        };
      }
      return {
        ok: false,
        groundY: this.meta.floor1_y,
        reason: `🔒「${rm?.name || "教室"}」已锁门（暂未开放）`,
        zone: "1F · 教学楼走廊",
      };
    }

    if (cid === ct.stair) {
      return {
        ok: false,
        groundY: this.meta.floor1_y,
        reason: "🔒 楼梯暂未开放（2F/3F 将在后续阶段开放）",
        zone: "1F · 楼梯口",
      };
    }

    if (cid === ct.corridor) {
      return {
        ok: true,
        groundY: this.meta.floor1_y,
        zone: "1F · 教学楼走廊",
      };
    }

    if (cid === ct.orange_l || cid === ct.orange_d) {
      return {
        ok: false,
        groundY: this.meta.outdoor_y,
        reason: "🔒 独立场馆内部暂未开放",
        zone: "室外 · 校园庭院",
      };
    }

    let zone = "室外 · 校园广场";
    if (cid === ct.courtyard) zone = "室外 · 中庭广场";
    else if (cid === ct.road) zone = "室外 · 校园步道";
    else if (cid === ct.parking) zone = "室外 · 停车区";
    else if (x >= 190 && x <= 260 && -z >= 15 && -z <= 125) zone = "室外 · 操场";

    return { ok: true, groundY: this.meta.outdoor_y, zone };
  }

  resolveMove(fromX: number, fromZ: number, toX: number, toZ: number): MoveResult {
    let x = toX;
    let z = toZ;
    let blockedReason: string | undefined;

    for (let iter = 0; iter < 4; iter++) {
      // 1. Solid wall segments
      for (const w of this.walls) {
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

      // 2. Closed or locked doors
      for (const d of this.doors) {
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
            ? `🚪 按 E 打开「${d.roomName}」门`
            : `🔒「${d.roomName || "教室"}」已锁门（暂未开放）`;
        }
      }

      // 3. Classroom furniture AABBs (desks, chairs, teacher podiums, bookshelves, pianos, shoe lockers)
      for (const f of this.furniture) {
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
            // Center is inside AABB -> push out along nearest face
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

    // 4. Anti-tunneling segment check against walls & closed doors
    for (const w of this.walls) {
      if (segmentsCross(fromX, fromZ, x, z, w.x0, w.z0, w.x1, w.z1)) {
        x = fromX;
        z = fromZ;
        break;
      }
    }
    for (const d of this.doors) {
      if (d.openable && this.openDoorIds.has(d.id)) continue;
      if (segmentsCross(fromX, fromZ, x, z, d.p0[0], d.p0[2], d.p1[0], d.p1[2])) {
        x = fromX;
        z = fromZ;
        blockedReason = d.openable
          ? `🚪 按 E 打开「${d.roomName}」门`
          : `🔒「${d.roomName || "教室"}」已锁门（暂未开放）`;
        break;
      }
    }

    const cellCheck = this.checkPointCell(x, z);
    if (!cellCheck.ok) {
      const slideX = this.checkPointCell(x, fromZ);
      if (slideX.ok) {
        return {
          x,
          y: slideX.groundY,
          z: fromZ,
          blockedReason: blockedReason || cellCheck.reason,
          zoneLabel: slideX.zone,
        };
      }
      const slideZ = this.checkPointCell(fromX, z);
      if (slideZ.ok) {
        return {
          x: fromX,
          y: slideZ.groundY,
          z,
          blockedReason: blockedReason || cellCheck.reason,
          zoneLabel: slideZ.zone,
        };
      }
      const stay = this.checkPointCell(fromX, fromZ);
      return {
        x: fromX,
        y: stay.groundY,
        z: fromZ,
        blockedReason: blockedReason || cellCheck.reason,
        zoneLabel: stay.zone,
      };
    }

    return {
      x,
      y: cellCheck.groundY,
      z,
      blockedReason,
      zoneLabel: cellCheck.zone,
    };
  }

  getZoneAt(x: number, z: number): { groundY: number; zoneLabel: string } {
    const res = this.checkPointCell(x, z);
    return { groundY: res.groundY, zoneLabel: res.zone };
  }
}
