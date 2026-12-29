import * as THREE from "three";

import type { DecorAssetId } from "../types";

export const DECOR_CELL_SIZE = 0.5;

export type DecorCategory = "desk_chair" | "storage" | "desktop" | "instrument" | "teaching";
export type DecorPlacementRule = "floor" | "wall" | "any_desk" | "table_only";
export type DeskSurfaceKind = "school_desk" | "table";

export interface DeskSlotDef {
  /** Local offset from parent desk center in meters (rot = 0, desk facing +Z) */
  lx: number;
  ly: number; // Tabletop Y height
  lz: number;
  /** Facing angle in local space (0 = +Z, Math.PI = -Z) for item placed on this slot */
  localRotY: number;
  /** Floor offset under this slot where a PC tower sits */
  towerLx: number;
  towerLz: number;
}

export interface DecorSeatDef {
  /** Local offset for character sit position */
  lx: number;
  lz: number;
  /** Local stand-up offset beside/behind seat */
  standLx: number;
  standLz: number;
  /** Character facing in local space (0 = +Z) */
  localRotY: number;
  labelSuffix: string;
}

export interface DecorBoxDef {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  seatIndex?: number;
}

export interface DecorAssetSpec {
  id: DecorAssetId;
  name: string;
  category: DecorCategory;
  categoryLabel: string;
  icon: string;
  /** Grid footprint in 0.5m cells at rot = 0 (spanX along X, spanZ along Z) */
  spanX: number;
  spanZ: number;
  placement: DecorPlacementRule;
  /** If this asset provides desktop slots for desktop items */
  surfaceKind?: DeskSurfaceKind;
  slots?: DeskSlotDef[];
  /** Sittable seats built into this asset */
  seats?: DecorSeatDef[];
  /** Local collision AABBs (if omitted for floor items, auto-derived from footprint) */
  colliders?: DecorBoxDef[];
  /** Optional interactive action kind triggered by [E] */
  actionKind?: "pc_bbs" | "book_guestbook" | "gomoku" | "blackboard" | "instrument_piano" | "instrument_guitar" | "instrument_drum" | "instrument_bass" | "instrument_trumpet" | "instrument_violin" | "cassette_recorder";
  actionLabel?: string;
  /** Local position of [E] interact trigger (defaults to 0, 0) */
  actionLocalPos?: [number, number];
  hint: string;
}

export const DECOR_ASSET_CATALOG: DecorAssetSpec[] = [
  // ==================== 桌椅 ====================
  {
    id: "student_desk_set",
    name: "课桌椅（套装）",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "🪑",
    spanX: 2,
    spanZ: 3,
    placement: "floor",
    surfaceKind: "school_desk",
    slots: [{ lx: 0, ly: 0.74, lz: -0.22, localRotY: 0, towerLx: 0, towerLz: -0.22 }],
    seats: [{ lx: 0, lz: 0.34, standLx: 0.56, standLz: 0.34, localRotY: Math.PI, labelSuffix: "课桌椅" }],
    colliders: [
      { minX: -0.38, maxX: 0.38, minZ: -0.50, maxZ: 0.04 },
      { minX: -0.22, maxX: 0.22, minZ: 0.14, maxZ: 0.54, seatIndex: 0 },
    ],
    hint: "成套课桌椅（不可拆开），桌面可放书本，椅子可按 R 坐下",
  },
  {
    id: "student_desk",
    name: "课桌",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "🪵",
    spanX: 2,
    spanZ: 2,
    placement: "floor",
    surfaceKind: "school_desk",
    slots: [{ lx: 0, ly: 0.74, lz: 0, localRotY: 0, towerLx: 0, towerLz: 0 }],
    colliders: [{ minX: -0.38, maxX: 0.38, minZ: -0.28, maxZ: 0.28 }],
    hint: "单人木质课桌，桌面可放书本",
  },
  {
    id: "chair",
    name: "椅子",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "💺",
    spanX: 1,
    spanZ: 1,
    placement: "floor",
    seats: [{ lx: 0, lz: 0, standLx: 0, standLz: -0.52, localRotY: 0, labelSuffix: "椅子" }],
    colliders: [{ minX: -0.21, maxX: 0.21, minZ: -0.21, maxZ: 0.21, seatIndex: 0 }],
    hint: "单人木椅，可自由搭配桌具，靠近按 R 坐下",
  },
  {
    id: "table_2",
    name: "双人桌",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "▬",
    spanX: 3,
    spanZ: 2,
    placement: "floor",
    surfaceKind: "table",
    slots: [
      { lx: -0.36, ly: 0.75, lz: 0, localRotY: 0, towerLx: -0.52, towerLz: -0.18 },
      { lx: 0.36, ly: 0.75, lz: 0, localRotY: 0, towerLx: 0.52, towerLz: -0.18 },
    ],
    colliders: [{ minX: -0.72, maxX: 0.72, minZ: -0.38, maxZ: 0.38 }],
    hint: "极简双人长桌（2 工位），可放计算机、书本或五子棋",
  },
  {
    id: "table_4",
    name: "四人桌",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "▭",
    spanX: 3,
    spanZ: 3,
    placement: "floor",
    surfaceKind: "table",
    slots: [
      { lx: -0.36, ly: 0.75, lz: 0.30, localRotY: 0, towerLx: -0.52, towerLz: 0.28 },
      { lx: 0.36, ly: 0.75, lz: 0.30, localRotY: 0, towerLx: 0.52, towerLz: 0.28 },
      { lx: -0.36, ly: 0.75, lz: -0.30, localRotY: Math.PI, towerLx: -0.52, towerLz: -0.28 },
      { lx: 0.36, ly: 0.75, lz: -0.30, localRotY: Math.PI, towerLx: 0.52, towerLz: -0.28 },
    ],
    colliders: [{ minX: -0.72, maxX: 0.72, minZ: -0.66, maxZ: 0.66 }],
    hint: "极简四人桌（4 工位），可放计算机、书本或五子棋",
  },
  {
    id: "table_6",
    name: "六人桌",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "━",
    spanX: 5,
    spanZ: 3,
    placement: "floor",
    surfaceKind: "table",
    slots: [
      { lx: -0.82, ly: 0.75, lz: 0.30, localRotY: 0, towerLx: -0.96, towerLz: 0.28 },
      { lx: 0.0, ly: 0.75, lz: 0.30, localRotY: 0, towerLx: 0.16, towerLz: 0.28 },
      { lx: 0.82, ly: 0.75, lz: 0.30, localRotY: 0, towerLx: 0.96, towerLz: 0.28 },
      { lx: -0.82, ly: 0.75, lz: -0.30, localRotY: Math.PI, towerLx: -0.96, towerLz: -0.28 },
      { lx: 0.0, ly: 0.75, lz: -0.30, localRotY: Math.PI, towerLx: -0.16, towerLz: -0.28 },
      { lx: 0.82, ly: 0.75, lz: -0.30, localRotY: Math.PI, towerLx: 0.96, towerLz: -0.28 },
    ],
    colliders: [{ minX: -1.22, maxX: 1.22, minZ: -0.66, maxZ: 0.66 }],
    hint: "极简六人长桌（6 工位），可放计算机、书本或五子棋",
  },
  {
    id: "single_sofa",
    name: "单人沙发",
    category: "desk_chair",
    categoryLabel: "桌椅",
    icon: "🛋️",
    spanX: 2,
    spanZ: 2,
    placement: "floor",
    seats: [{ lx: 0, lz: 0.04, standLx: 0, standLz: 0.88, localRotY: 0, labelSuffix: "单人沙发" }],
    colliders: [{ minX: -0.44, maxX: 0.44, minZ: -0.42, maxZ: 0.42, seatIndex: 0 }],
    hint: "大正绒面单人沙发，靠近按 R 坐下",
  },

  // ==================== 收纳与柜架 ====================
  {
    id: "bookshelf",
    name: "书架",
    category: "storage",
    categoryLabel: "柜架",
    icon: "📚",
    spanX: 4,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.95, maxX: 0.95, minZ: -0.24, maxZ: 0.24 }],
    hint: "实木高书架（2.0m × 0.5m）",
  },
  {
    id: "utility_rack",
    name: "杂物架",
    category: "storage",
    categoryLabel: "柜架",
    icon: "📦",
    spanX: 4,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.92, maxX: 0.92, minZ: -0.24, maxZ: 0.24 }],
    hint: "多层收纳杂物架（2.0m × 0.5m）",
  },
  {
    id: "metal_locker",
    name: "铁皮柜",
    category: "storage",
    categoryLabel: "柜架",
    icon: "🗄️",
    spanX: 2,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.48, maxX: 0.48, minZ: -0.23, maxZ: 0.23 }],
    hint: "双门金属铁皮储物柜（1.0m × 0.5m）",
  },

  // ==================== 教学设施 ====================
  {
    id: "blackboard_podium",
    name: "黑板与讲台",
    category: "teaching",
    categoryLabel: "教学",
    icon: "🟩",
    spanX: 8,
    spanZ: 4,
    placement: "wall",
    // Chalkboard flush on local -Z wall (z = -0.96); lectern at z = +0.18..+0.78 -> 1.05m walkable gap!
    colliders: [{ minX: -0.62, maxX: 0.62, minZ: 0.16, maxZ: 0.78 }],
    actionKind: "blackboard",
    actionLabel: "书写 / 涂鸦黑板",
    actionLocalPos: [0, -0.45],
    hint: "必须靠着房间实墙放置；黑板贴墙且与讲桌间可通行，按 E 可书写涂鸦",
  },

  // ==================== 桌面物品 ====================
  {
    id: "pc_set",
    name: "一套计算机",
    category: "desktop",
    categoryLabel: "桌面",
    icon: "🖥️",
    spanX: 1,
    spanZ: 1,
    placement: "table_only",
    actionKind: "pc_bbs",
    actionLabel: "使用计算机 · 打开校内 BBS",
    hint: "须放在双人/四人/六人桌桌面，主机自动置于桌下地面，显示器按 E 进 BBS",
  },
  {
    id: "book_set",
    name: "一套书本",
    category: "desktop",
    categoryLabel: "桌面",
    icon: "📖",
    spanX: 1,
    spanZ: 1,
    placement: "any_desk",
    actionKind: "book_guestbook",
    actionLabel: "翻开书本 · 教室留言本",
    hint: "可放在课桌或任意桌面上，按 E 进入翻书留言/涂鸦本",
  },
  {
    id: "gomoku_board",
    name: "五子棋棋盘",
    category: "desktop",
    categoryLabel: "桌面",
    icon: "⚫",
    spanX: 1,
    spanZ: 1,
    placement: "table_only",
    actionKind: "gomoku",
    actionLabel: "游玩五子棋",
    hint: "须放在双人/四人/六人桌桌面，按 E 进入五子棋小游戏",
  },

  // ==================== 乐器 ====================
  {
    id: "piano",
    name: "钢琴",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🎹",
    spanX: 3,
    spanZ: 3,
    placement: "floor",
    seats: [{ lx: 0, lz: 0.56, standLx: 0, standLz: 1.08, localRotY: Math.PI, labelSuffix: "钢琴凳" }],
    colliders: [
      { minX: -0.72, maxX: 0.72, minZ: -0.62, maxZ: 0.08 },
      { minX: -0.36, maxX: 0.36, minZ: 0.36, maxZ: 0.72, seatIndex: 0 },
    ],
    actionKind: "instrument_piano",
    actionLabel: "弹奏钢琴",
    actionLocalPos: [0, 0.32],
    hint: "立式钢琴与琴凳：按 R 坐琴凳，按 E 进入钢琴演奏",
  },
  {
    id: "guitar_stand",
    name: "吉他",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🎸",
    spanX: 1,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.22, maxX: 0.22, minZ: -0.22, maxZ: 0.22 }],
    actionKind: "instrument_guitar",
    actionLabel: "拿起吉他弹奏",
    hint: "落地吉他与琴架：按 E 拿起吉他进入演奏",
  },
  {
    id: "drum_kit",
    name: "架子鼓",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🥁",
    spanX: 3,
    spanZ: 3,
    placement: "floor",
    seats: [{ lx: 0, lz: 0.52, standLx: 0, standLz: 1.05, localRotY: Math.PI, labelSuffix: "鼓凳" }],
    colliders: [
      { minX: -0.68, maxX: 0.68, minZ: -0.66, maxZ: 0.22 },
      { minX: -0.24, maxX: 0.24, minZ: 0.34, maxZ: 0.70, seatIndex: 0 },
    ],
    actionKind: "instrument_drum",
    actionLabel: "敲击架子鼓",
    actionLocalPos: [0, 0.28],
    hint: "爵士架子鼓与鼓凳：按 R 坐鼓凳，按 E 进入打击乐演奏",
  },
  {
    id: "bass_stand",
    name: "贝斯",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🎸",
    spanX: 1,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.22, maxX: 0.22, minZ: -0.22, maxZ: 0.22 }],
    actionKind: "instrument_bass",
    actionLabel: "拿起贝斯弹奏",
    hint: "落地电贝斯与琴架：按 E 拿起贝斯进入演奏",
  },
  {
    id: "trumpet_stand",
    name: "小号",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🎺",
    spanX: 1,
    spanZ: 1,
    placement: "floor",
    colliders: [{ minX: -0.20, maxX: 0.20, minZ: -0.20, maxZ: 0.20 }],
    actionKind: "instrument_trumpet",
    actionLabel: "拿起小号吹奏",
    hint: "落地小号支架：按 E 拿起小号进入吹奏",
  },
  {
    id: "violin_case",
    name: "小提琴",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "🎻",
    spanX: 1,
    spanZ: 1,
    placement: "any_desk",
    actionKind: "instrument_violin",
    actionLabel: "取出小提琴演奏",
    hint: "须放在课桌或任意桌面上，按 E 取出小提琴与琴弓演奏",
  },
  {
    id: "cassette_recorder",
    name: "卡带录音机",
    category: "instrument",
    categoryLabel: "乐器",
    icon: "📼",
    spanX: 1,
    spanZ: 1,
    placement: "any_desk",
    actionKind: "cassette_recorder",
    actionLabel: "使用「复古卡带录音机」",
    hint: "可放在课桌或任意桌面上，放入同学录制的磁带并全室同步播放",
  },
];

export const DECOR_ASSET_BY_ID = new Map<DecorAssetId, DecorAssetSpec>(
  DECOR_ASSET_CATALOG.map((a) => [a.id, a]),
);

// Shared Taisho PBR materials for all dynamic room decoration assets
interface SharedDecorMats {
  woodLight: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  metalDark: THREE.MeshStandardMaterial;
  metalSteel: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  fabric: THREE.MeshStandardMaterial;
  screen: THREE.MeshStandardMaterial;
  screenGlow: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  bookRed: THREE.MeshStandardMaterial;
  bookBlue: THREE.MeshStandardMaterial;
  blackboard: THREE.MeshStandardMaterial;
  boardWood: THREE.MeshStandardMaterial;
  drumRed: THREE.MeshStandardMaterial;
  guitarSunburst: THREE.MeshStandardMaterial;
}

let cachedMats: SharedDecorMats | null = null;

function getMats(): SharedDecorMats {
  if (cachedMats) return cachedMats;
  cachedMats = {
    woodLight: new THREE.MeshStandardMaterial({ name: "Decor_WoodLight", color: 0x8f5b30, roughness: 0.46 }),
    woodDark: new THREE.MeshStandardMaterial({ name: "Decor_WoodDark", color: 0x4b2a14, roughness: 0.44 }),
    metalDark: new THREE.MeshStandardMaterial({ name: "Decor_MetalDark", color: 0x383430, roughness: 0.48, metalness: 0.35 }),
    metalSteel: new THREE.MeshStandardMaterial({ name: "Decor_MetalSteel", color: 0x677078, roughness: 0.42, metalness: 0.55 }),
    brass: new THREE.MeshStandardMaterial({ name: "Decor_Brass", color: 0xcba14b, roughness: 0.32, metalness: 0.78 }),
    fabric: new THREE.MeshStandardMaterial({ name: "Decor_Fabric", color: 0x4c2b32, roughness: 0.85 }),
    screen: new THREE.MeshStandardMaterial({ name: "Decor_Screen", color: 0x1e222a, roughness: 0.28, metalness: 0.12 }),
    screenGlow: new THREE.MeshStandardMaterial({ name: "Decor_ScreenGlow", color: 0x2f4b68, emissive: 0x264463, emissiveIntensity: 0.35, roughness: 0.2 }),
    paper: new THREE.MeshStandardMaterial({ name: "Decor_Paper", color: 0xf0eadc, roughness: 0.78 }),
    bookRed: new THREE.MeshStandardMaterial({ name: "Decor_BookRed", color: 0x7c3426, roughness: 0.72 }),
    bookBlue: new THREE.MeshStandardMaterial({ name: "Decor_BookBlue", color: 0x2c4764, roughness: 0.72 }),
    blackboard: new THREE.MeshStandardMaterial({ name: "Decor_Blackboard", color: 0x1c3d2d, roughness: 0.75 }),
    boardWood: new THREE.MeshStandardMaterial({ name: "Decor_GomokuWood", color: 0xd3a55f, roughness: 0.45 }),
    drumRed: new THREE.MeshStandardMaterial({ name: "Decor_DrumRed", color: 0x7e2524, roughness: 0.35, metalness: 0.15 }),
    guitarSunburst: new THREE.MeshStandardMaterial({ name: "Decor_GuitarBody", color: 0xb25624, roughness: 0.32 }),
  };
  return cachedMats;
}

const sharedBoxGeoPool = new Map<string, THREE.BoxGeometry>();
const sharedCylGeoPool = new Map<string, THREE.CylinderGeometry>();

function getPooledBoxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w.toFixed(4)}_${h.toFixed(4)}_${d.toFixed(4)}`;
  let g = sharedBoxGeoPool.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    sharedBoxGeoPool.set(key, g);
  }
  return g;
}

function getPooledCylGeo(rt: number, rb: number, h: number, seg: number): THREE.CylinderGeometry {
  const key = `${rt.toFixed(4)}_${rb.toFixed(4)}_${h.toFixed(4)}_${seg}`;
  let g = sharedCylGeoPool.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    sharedCylGeoPool.set(key, g);
  }
  return g;
}

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
): THREE.Mesh {
  const m = new THREE.Mesh(getPooledBoxGeo(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  seg = 12,
): THREE.Mesh {
  const m = new THREE.Mesh(getPooledCylGeo(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildChairSubgroup(m: SharedDecorMats, seatZ: number, faceNegZ: boolean): THREE.Group {
  const g = new THREE.Group();
  g.position.set(0, 0, seatZ);
  if (faceNegZ) g.rotation.y = Math.PI;
  // Seat
  addBox(g, 0.42, 0.04, 0.42, 0, 0.44, 0, m.woodLight);
  // 4 legs
  for (const lx of [-0.18, 0.18]) {
    for (const lz of [-0.18, 0.18]) {
      addBox(g, 0.04, 0.42, 0.04, lx, 0.21, lz, m.woodDark);
    }
  }
  // Backrest at -Z (behind seated person who faces +Z)
  addBox(g, 0.04, 0.40, 0.04, -0.18, 0.65, -0.19, m.woodDark);
  addBox(g, 0.04, 0.40, 0.04, 0.18, 0.65, -0.19, m.woodDark);
  addBox(g, 0.38, 0.13, 0.035, 0, 0.74, -0.19, m.woodLight);
  addBox(g, 0.38, 0.08, 0.03, 0, 0.57, -0.19, m.woodLight);
  return g;
}

/**
 * Builds a clean Taisho-styled 3D Three.js Group for any decoration asset.
 * Centered at local (0, 0, 0) with floor at y = 0 and default front facing +Z.
 */
export function buildDecorAssetMesh(assetId: DecorAssetId): THREE.Group {
  const m = getMats();
  const g = new THREE.Group();
  g.name = `DecorAsset_${assetId}`;

  switch (assetId) {
    case "student_desk_set": {
      // Desk centered at z = -0.22
      addBox(g, 0.76, 0.045, 0.52, 0, 0.72, -0.22, m.woodLight);
      addBox(g, 0.66, 0.12, 0.44, 0, 0.635, -0.22, m.woodDark);
      for (const lx of [-0.34, 0.34]) {
        for (const lz of [-0.44, 0.0]) {
          addBox(g, 0.045, 0.70, 0.045, lx, 0.35, lz, m.woodDark);
        }
      }
      addBox(g, 0.03, 0.035, 0.44, -0.34, 0.18, -0.22, m.woodDark);
      addBox(g, 0.03, 0.035, 0.44, 0.34, 0.18, -0.22, m.woodDark);
      // Accompanying chair at z = +0.34 facing -Z toward desk
      g.add(buildChairSubgroup(m, 0.34, true));
      break;
    }

    case "student_desk": {
      addBox(g, 0.76, 0.045, 0.52, 0, 0.72, 0, m.woodLight);
      addBox(g, 0.66, 0.12, 0.44, 0, 0.635, 0, m.woodDark);
      for (const lx of [-0.34, 0.34]) {
        for (const lz of [-0.22, 0.22]) {
          addBox(g, 0.045, 0.70, 0.045, lx, 0.35, lz, m.woodDark);
        }
      }
      break;
    }

    case "chair": {
      g.add(buildChairSubgroup(m, 0, false));
      break;
    }

    case "table_2":
    case "table_4":
    case "table_6": {
      // Minimalist open table: ONLY tabletop + legs + slim structural apron bars (no drawers/panels!)
      const w = assetId === "table_6" ? 2.42 : 1.42;
      const d = assetId === "table_2" ? 0.76 : 1.32;
      addBox(g, w, 0.05, d, 0, 0.725, 0, m.woodLight);
      const legXs = assetId === "table_6" ? [-w * 0.5 + 0.06, 0, w * 0.5 - 0.06] : [-w * 0.5 + 0.06, w * 0.5 - 0.06];
      for (const lx of legXs) {
        for (const lz of [-d * 0.5 + 0.06, d * 0.5 - 0.06]) {
          addBox(g, 0.06, 0.70, 0.06, lx, 0.35, lz, m.woodDark);
        }
      }
      // Minimal under-top frame rails for structural rigidity
      addBox(g, w - 0.12, 0.04, 0.035, 0, 0.68, -d * 0.5 + 0.06, m.woodDark);
      addBox(g, w - 0.12, 0.04, 0.035, 0, 0.68, d * 0.5 - 0.06, m.woodDark);
      addBox(g, 0.035, 0.04, d - 0.12, -w * 0.5 + 0.06, 0.68, 0, m.woodDark);
      addBox(g, 0.035, 0.04, d - 0.12, w * 0.5 - 0.06, 0.68, 0, m.woodDark);
      break;
    }

    case "single_sofa": {
      for (const lx of [-0.36, 0.36]) {
        for (const lz of [-0.34, 0.34]) {
          addBox(g, 0.07, 0.14, 0.07, lx, 0.07, lz, m.woodDark);
        }
      }
      addBox(g, 0.80, 0.28, 0.78, 0, 0.28, 0.02, m.fabric);
      addBox(g, 0.80, 0.44, 0.20, 0, 0.64, -0.29, m.fabric);
      addBox(g, 0.12, 0.22, 0.76, -0.40, 0.52, 0.0, m.woodDark);
      addBox(g, 0.12, 0.22, 0.76, 0.40, 0.52, 0.0, m.woodDark);
      break;
    }

    case "bookshelf": {
      addBox(g, 0.05, 2.02, 0.46, -0.925, 1.01, 0, m.woodDark);
      addBox(g, 0.05, 2.02, 0.46, 0.925, 1.01, 0, m.woodDark);
      addBox(g, 1.82, 2.02, 0.04, 0, 1.01, -0.21, m.woodDark);
      for (const sy of [0.10, 0.50, 0.90, 1.30, 1.70, 2.00]) {
        addBox(g, 1.84, 0.04, 0.44, 0, sy, 0, m.woodLight);
        if (sy < 1.90) {
          const bmat = Math.round(sy * 10) % 2 === 0 ? m.bookRed : m.bookBlue;
          addBox(g, 1.66, 0.26, 0.28, 0, sy + 0.15, -0.02, bmat);
        }
      }
      break;
    }

    case "utility_rack": {
      for (const lx of [-0.88, 0.88]) {
        for (const lz of [-0.22, 0.22]) {
          addBox(g, 0.045, 1.94, 0.045, lx, 0.97, lz, m.metalSteel);
        }
      }
      for (const sy of [0.14, 0.64, 1.14, 1.64, 1.92]) {
        addBox(g, 1.80, 0.035, 0.46, 0, sy, 0, m.woodLight);
      }
      addBox(g, 0.56, 0.34, 0.36, -0.45, 0.33, 0, m.woodDark);
      addBox(g, 0.52, 0.28, 0.34, 0.42, 0.30, 0, m.bookRed);
      addBox(g, 0.62, 0.28, 0.34, -0.22, 0.80, 0, m.paper);
      addBox(g, 0.48, 0.32, 0.34, 0.46, 0.82, 0, m.woodDark);
      addBox(g, 0.80, 0.26, 0.34, 0.0, 1.29, 0, m.bookBlue);
      break;
    }

    case "metal_locker": {
      addBox(g, 0.94, 1.90, 0.44, 0, 0.95, 0, m.metalSteel);
      addBox(g, 0.42, 1.74, 0.025, -0.23, 0.95, 0.22, m.metalDark);
      addBox(g, 0.42, 1.74, 0.025, 0.23, 0.95, 0.22, m.metalDark);
      addBox(g, 0.03, 0.14, 0.04, -0.06, 1.00, 0.24, m.paper);
      addBox(g, 0.03, 0.14, 0.04, 0.06, 1.00, 0.24, m.paper);
      break;
    }

    case "blackboard_podium": {
      // Back wall is at z = -1.0; chalkboard sits flush against z = -0.96 facing +Z
      addBox(g, 3.92, 0.14, 1.86, 0, 0.07, -0.07, m.woodDark); // Rostrum platform
      addBox(g, 3.68, 1.32, 0.06, 0, 1.63, -0.96, m.blackboard);
      addBox(g, 3.80, 0.07, 0.10, 0, 0.94, -0.94, m.woodDark);
      addBox(g, 3.80, 0.07, 0.08, 0, 2.31, -0.95, m.woodDark);
      addBox(g, 0.07, 1.44, 0.08, -1.87, 1.63, -0.95, m.woodDark);
      addBox(g, 0.07, 1.44, 0.08, 1.87, 1.63, -0.95, m.woodDark);
      // Teacher lectern at z = +0.46 -> 1.08m clean walkable gap behind lectern!
      addBox(g, 1.16, 0.90, 0.56, 0, 0.59, 0.46, m.woodDark);
      addBox(g, 1.24, 0.06, 0.62, 0, 1.06, 0.46, m.woodLight);
      break;
    }

    case "pc_set": {
      // Desktop components built at y = 0 (mounted at slot tabletop Y):
      // Monitor facing +Z
      addBox(g, 0.54, 0.34, 0.04, 0, 0.30, -0.14, m.screen);
      addBox(g, 0.49, 0.29, 0.015, 0, 0.30, -0.116, m.screenGlow);
      addBox(g, 0.07, 0.13, 0.04, 0, 0.08, -0.15, m.metalDark);
      addBox(g, 0.22, 0.02, 0.16, 0, 0.01, -0.12, m.metalDark);
      // Keyboard & mouse in front
      addBox(g, 0.38, 0.022, 0.14, -0.05, 0.012, 0.08, m.screen);
      addBox(g, 0.07, 0.026, 0.11, 0.22, 0.014, 0.09, m.screen);
      break;
    }

    case "book_set": {
      // Open leather-bound guestbook + stacked reference books
      addBox(g, 0.32, 0.024, 0.24, -0.04, 0.012, 0.02, m.bookRed);
      addBox(g, 0.29, 0.022, 0.21, -0.04, 0.028, 0.02, m.paper);
      addBox(g, 0.01, 0.015, 0.21, -0.04, 0.040, 0.02, m.woodDark);
      // Side stack of two books
      addBox(g, 0.16, 0.036, 0.22, 0.22, 0.018, -0.04, m.bookBlue);
      addBox(g, 0.15, 0.032, 0.20, 0.21, 0.052, -0.05, m.bookRed);
      break;
    }

    case "gomoku_board": {
      // Traditional thick wooden Goban board + black & white stone bowls
      addBox(g, 0.44, 0.045, 0.44, 0, 0.024, 0, m.boardWood);
      // Subtle grid lines surface accent
      addBox(g, 0.38, 0.005, 0.38, 0, 0.048, 0, m.woodDark);
      addBox(g, 0.36, 0.006, 0.36, 0, 0.050, 0, m.boardWood);
      // Stone bowls on left & right
      addCyl(g, 0.055, 0.045, 0.055, -0.29, 0.028, 0.04, m.woodDark, 10);
      addCyl(g, 0.055, 0.045, 0.055, 0.29, 0.028, -0.04, m.woodLight, 10);
      addCyl(g, 0.04, 0.04, 0.01, -0.29, 0.058, 0.04, m.screen, 10);
      addCyl(g, 0.04, 0.04, 0.01, 0.29, 0.058, -0.04, m.paper, 10);
      break;
    }

    case "piano": {
      // Upright Taisho lacquered piano facing +Z
      addBox(g, 1.42, 1.24, 0.56, 0, 0.62, -0.32, m.screen);
      // Keybed & white/black keys
      addBox(g, 1.38, 0.09, 0.26, 0, 0.72, 0.02, m.screen);
      addBox(g, 1.28, 0.035, 0.18, 0, 0.77, 0.05, m.paper);
      addBox(g, 1.22, 0.03, 0.08, 0, 0.79, -0.01, m.metalDark);
      // Brass pedals
      for (const px of [-0.10, 0, 0.10]) {
        addBox(g, 0.03, 0.025, 0.10, px, 0.04, -0.02, m.brass);
      }
      // Piano bench at z = +0.56
      addBox(g, 0.70, 0.06, 0.34, 0, 0.48, 0.56, m.woodDark);
      for (const lx of [-0.30, 0.30]) {
        for (const lz of [0.43, 0.69]) {
          addBox(g, 0.045, 0.46, 0.045, lx, 0.23, lz, m.woodDark);
        }
      }
      break;
    }

    case "guitar_stand": {
      // A-frame metal stand
      addBox(g, 0.36, 0.03, 0.30, 0, 0.015, 0, m.metalDark);
      addBox(g, 0.03, 0.62, 0.03, -0.14, 0.32, -0.06, m.metalDark);
      addBox(g, 0.03, 0.62, 0.03, 0.14, 0.32, -0.06, m.metalDark);
      addBox(g, 0.03, 0.58, 0.03, 0, 0.30, -0.14, m.metalDark);
      // Acoustic/electric guitar resting on stand (tagged for hide-on-pickup in Phase 4)
      const guitar = new THREE.Group();
      guitar.name = "Decor_GuitarBodyGroup";
      guitar.position.set(0, 0.10, 0.02);
      guitar.rotation.x = -0.16;
      addCyl(guitar, 0.17, 0.17, 0.08, 0, 0.20, 0, m.guitarSunburst, 14).rotation.x = Math.PI / 2;
      addCyl(guitar, 0.13, 0.13, 0.08, 0, 0.42, 0, m.guitarSunburst, 14).rotation.x = Math.PI / 2;
      addCyl(guitar, 0.05, 0.05, 0.085, 0, 0.34, 0.005, m.screen, 10).rotation.x = Math.PI / 2;
      addBox(guitar, 0.055, 0.52, 0.03, 0, 0.74, 0, m.woodDark);
      addBox(guitar, 0.085, 0.13, 0.025, 0, 1.04, 0, m.woodDark);
      g.add(guitar);
      break;
    }

    case "drum_kit": {
      // Bass drum (center-front)
      const kick = addCyl(g, 0.30, 0.30, 0.44, 0, 0.31, -0.22, m.drumRed, 16);
      kick.rotation.x = Math.PI / 2;
      const head = addCyl(g, 0.27, 0.27, 0.45, 0, 0.31, -0.22, m.paper, 16);
      head.rotation.x = Math.PI / 2;
      // Snare drum (left) + floor tom (right) + 2 rack toms
      addCyl(g, 0.16, 0.16, 0.12, -0.38, 0.62, 0.12, m.paper, 12);
      addCyl(g, 0.02, 0.02, 0.60, -0.38, 0.30, 0.12, m.metalSteel, 8);
      addCyl(g, 0.20, 0.20, 0.36, 0.44, 0.42, 0.12, m.drumRed, 12);
      addCyl(g, 0.13, 0.13, 0.16, -0.15, 0.78, -0.18, m.drumRed, 12);
      addCyl(g, 0.14, 0.14, 0.16, 0.15, 0.78, -0.18, m.drumRed, 12);
      // Hi-hat & crash/ride cymbals
      for (const [cx, cy, cz, cr] of [
        [-0.56, 0.96, 0.02, 0.18],
        [-0.44, 1.24, -0.38, 0.22],
        [0.48, 1.18, -0.34, 0.24],
      ]) {
        addCyl(g, 0.015, 0.015, cy, cx, cy * 0.5, cz, m.metalSteel, 6);
        addCyl(g, cr, cr, 0.015, cx, cy, cz, m.brass, 14);
      }
      // Drum throne (stool) at z = +0.52
      addCyl(g, 0.18, 0.18, 0.07, 0, 0.49, 0.52, m.fabric, 12);
      addCyl(g, 0.03, 0.03, 0.46, 0, 0.23, 0.52, m.metalSteel, 8);
      break;
    }

    case "bass_stand": {
      // A-frame metal stand (identical floor footprint to guitar_stand)
      addBox(g, 0.36, 0.03, 0.30, 0, 0.015, 0, m.metalDark);
      addBox(g, 0.03, 0.64, 0.03, -0.14, 0.33, -0.06, m.metalDark);
      addBox(g, 0.03, 0.64, 0.03, 0.14, 0.33, -0.06, m.metalDark);
      addBox(g, 0.03, 0.60, 0.03, 0, 0.31, -0.14, m.metalDark);
      // Sleek dark-blue electric bass resting on stand
      const bass = new THREE.Group();
      bass.name = "Decor_HandheldInstrumentGroup";
      bass.position.set(0, 0.10, 0.02);
      bass.rotation.x = -0.15;
      addBox(bass, 0.30, 0.38, 0.055, 0, 0.24, 0, m.bookBlue);
      addBox(bass, 0.19, 0.22, 0.06, 0.02, 0.22, 0.004, m.paper); // pickguard
      addBox(bass, 0.09, 0.035, 0.065, 0, 0.24, 0.005, m.screen); // pickup
      addBox(bass, 0.05, 0.64, 0.028, 0, 0.74, 0, m.woodLight); // longer bass neck
      addBox(bass, 0.075, 0.15, 0.025, 0.01, 1.11, 0, m.bookBlue); // headstock
      g.add(bass);
      break;
    }

    case "trumpet_stand": {
      // Floor tripod stand with upright center peg
      for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
        const leg = new THREE.Mesh(getPooledBoxGeo(0.028, 0.024, 0.26), m.metalDark);
        leg.position.set(Math.sin(ang) * 0.11, 0.025, Math.cos(ang) * 0.11);
        leg.rotation.y = ang;
        g.add(leg);
      }
      addCyl(g, 0.022, 0.028, 0.62, 0, 0.32, 0, m.metalDark, 10);
      addCyl(g, 0.05, 0.02, 0.14, 0, 0.68, 0, m.screen, 12);
      // Brass trumpet resting bell-down on the floor stand
      const trumpet = new THREE.Group();
      trumpet.name = "Decor_HandheldInstrumentGroup";
      trumpet.position.set(0, 0.64, 0);
      addCyl(trumpet, 0.024, 0.078, 0.20, 0, 0.08, 0, m.brass, 14); // bell flare
      addCyl(trumpet, 0.014, 0.014, 0.34, 0, 0.31, 0, m.brass, 10); // main tube
      addCyl(trumpet, 0.011, 0.011, 0.24, 0.048, 0.28, 0, m.brass, 10); // loop tube
      addBox(trumpet, 0.052, 0.08, 0.026, 0.022, 0.28, 0, m.brass); // 3 valves block
      addCyl(trumpet, 0.016, 0.008, 0.04, 0.048, 0.43, 0, m.metalSteel, 10); // mouthpiece
      g.add(trumpet);
      break;
    }

    case "violin_case": {
      // Open hard-shell violin case resting on desk (red velvet lining + angled open lid)
      addBox(g, 0.56, 0.055, 0.23, 0, 0.028, 0, m.screen);
      addBox(g, 0.52, 0.018, 0.19, 0, 0.056, 0, m.fabric); // plush interior
      // Open lid leaning slightly backward (-Z)
      const lid = new THREE.Group();
      lid.position.set(0, 0.055, -0.11);
      lid.rotation.x = -1.18;
      addBox(lid, 0.56, 0.032, 0.22, 0, 0.016, 0.11, m.screen);
      addBox(lid, 0.52, 0.012, 0.18, 0, 0.002, 0.11, m.fabric);
      g.add(lid);
      // Violin + bow nestled inside the case (hidden while picked up)
      const violin = new THREE.Group();
      violin.name = "Decor_HandheldInstrumentGroup";
      violin.position.set(0, 0.072, 0);
      addCyl(violin, 0.072, 0.072, 0.028, -0.11, 0.012, 0, m.guitarSunburst, 12);
      addCyl(violin, 0.056, 0.056, 0.028, 0.0, 0.012, 0, m.guitarSunburst, 12);
      addBox(violin, 0.18, 0.016, 0.024, 0.13, 0.016, 0, m.woodDark); // fingerboard & neck
      addBox(violin, 0.44, 0.008, 0.008, 0.0, 0.024, 0.068, m.woodLight); // bow
      g.add(violin);
      break;
    }

    case "cassette_recorder": {
      // Retro tabletop boombox / cassette deck facing +Z
      addBox(g, 0.42, 0.19, 0.14, 0, 0.105, 0, m.metalDark);
      // Brushed steel top bezel & feet
      addBox(g, 0.43, 0.015, 0.15, 0, 0.20, 0, m.metalSteel);
      for (const fx of [-0.16, 0.16]) {
        for (const fz of [-0.045, 0.045]) {
          addBox(g, 0.04, 0.012, 0.03, fx, 0.006, fz, m.screen);
        }
      }
      // Twin speaker grilles (left & right)
      for (const sx of [-0.145, 0.145]) {
        addCyl(g, 0.056, 0.056, 0.012, sx, 0.10, 0.07, m.screen, 14).rotation.x = Math.PI / 2;
        addCyl(g, 0.045, 0.045, 0.014, sx, 0.10, 0.071, m.metalSteel, 14).rotation.x = Math.PI / 2;
        addCyl(g, 0.016, 0.016, 0.016, sx, 0.10, 0.072, m.brass, 10).rotation.x = Math.PI / 2;
      }
      // Center cassette bay door & twin tape reels
      addBox(g, 0.135, 0.088, 0.014, 0, 0.095, 0.07, m.screen);
      addBox(g, 0.105, 0.052, 0.016, 0, 0.095, 0.071, m.bookBlue);
      addCyl(g, 0.014, 0.014, 0.018, -0.025, 0.095, 0.073, m.paper, 10).rotation.x = Math.PI / 2;
      addCyl(g, 0.014, 0.014, 0.018, 0.025, 0.095, 0.073, m.paper, 10).rotation.x = Math.PI / 2;
      // Top transport buttons (Play / Stop / Rec / Eject)
      for (let i = 0; i < 5; i++) {
        addBox(g, 0.026, 0.018, 0.028, -0.072 + i * 0.036, 0.215, 0.01, i === 0 ? m.drumRed : m.paper);
      }
      // Metal carrying handle
      addBox(g, 0.014, 0.058, 0.014, -0.15, 0.235, -0.02, m.metalSteel);
      addBox(g, 0.014, 0.058, 0.014, 0.15, 0.235, -0.02, m.metalSteel);
      addBox(g, 0.314, 0.016, 0.018, 0, 0.264, -0.02, m.metalSteel);
      break;
    }
  }

  return g;
}

/** Floor PC tower placed underneath parent table when `pc_set` is placed on a table slot. */
export function buildPcTowerMesh(): THREE.Group {
  const m = getMats();
  const g = new THREE.Group();
  g.name = "DecorAsset_PcTower";
  addBox(g, 0.21, 0.44, 0.44, 0, 0.22, 0, m.screen);
  addBox(g, 0.17, 0.05, 0.01, 0, 0.36, 0.222, m.metalSteel);
  addBox(g, 0.03, 0.03, 0.015, 0.05, 0.28, 0.222, m.screenGlow);
  return g;
}

/** Held guitar mesh attached to character torso when picked up from a guitar stand. */
export function buildHeldGuitarMesh(): THREE.Group {
  const m = getMats();
  const root = new THREE.Group();
  root.name = "Avatar_HeldGuitar";

  const body = new THREE.Group();
  // Diagonal strap angle across chest (neck points up-left, body rests near right hip)
  body.rotation.set(0.08, 0.18, -1.08);
  body.position.set(-0.08, -0.04, 0);

  // Guitar body & soundhole
  addCyl(body, 0.16, 0.16, 0.075, 0, -0.14, 0, m.guitarSunburst, 14).rotation.x = Math.PI / 2;
  addCyl(body, 0.125, 0.125, 0.075, 0, 0.07, 0, m.guitarSunburst, 14).rotation.x = Math.PI / 2;
  addCyl(body, 0.048, 0.048, 0.08, 0, 0.0, 0.005, m.screen, 10).rotation.x = Math.PI / 2;
  // Bridge & strings accent
  addBox(body, 0.11, 0.025, 0.015, 0, -0.14, 0.04, m.woodDark);
  // Neck & headstock
  addBox(body, 0.052, 0.52, 0.028, 0, 0.39, 0, m.woodDark);
  addBox(body, 0.082, 0.13, 0.024, 0, 0.69, 0, m.woodDark);
  // Strap hint
  addBox(body, 0.035, 0.42, 0.012, 0.06, 0.12, -0.05, m.fabric);

  root.add(body);
  return root;
}

/** Held electric bass mesh attached to character torso. */
export function buildHeldBassMesh(): THREE.Group {
  const m = getMats();
  const root = new THREE.Group();
  root.name = "Avatar_HeldBass";

  const body = new THREE.Group();
  body.rotation.set(0.08, 0.18, -1.04);
  body.position.set(-0.08, -0.04, 0);

  addBox(body, 0.28, 0.36, 0.055, 0, -0.10, 0, m.bookBlue);
  addBox(body, 0.17, 0.20, 0.06, 0.02, -0.12, 0.004, m.paper);
  addBox(body, 0.085, 0.03, 0.065, 0, -0.08, 0.005, m.screen);
  addBox(body, 0.048, 0.62, 0.026, 0, 0.40, 0, m.woodLight);
  addBox(body, 0.072, 0.14, 0.024, 0.01, 0.76, 0, m.bookBlue);
  addBox(body, 0.036, 0.42, 0.012, 0.06, 0.12, -0.05, m.fabric);

  root.add(body);
  return root;
}

/** Held brass trumpet raised forward at mouth level. */
export function buildHeldTrumpetMesh(): THREE.Group {
  const m = getMats();
  const root = new THREE.Group();
  root.name = "Avatar_HeldTrumpet";

  const t = new THREE.Group();
  // Point along +Z away from character face
  t.position.set(0, 0.36, 0.16);
  t.rotation.x = Math.PI / 2 - 0.12;
  addCyl(t, 0.015, 0.008, 0.045, 0, -0.16, 0, m.metalSteel, 10); // mouthpiece near lips
  addCyl(t, 0.013, 0.013, 0.34, 0, 0.02, 0, m.brass, 10);
  addCyl(t, 0.011, 0.011, 0.22, 0.045, 0.04, 0, m.brass, 10);
  addBox(t, 0.048, 0.075, 0.024, 0.022, 0.04, 0, m.brass); // valve casing
  addCyl(t, 0.072, 0.022, 0.18, 0, 0.25, 0, m.brass, 14); // bell flare
  root.add(t);
  return root;
}

/** Held violin resting on left shoulder with bow across strings. */
export function buildHeldViolinMesh(): THREE.Group {
  const m = getMats();
  const root = new THREE.Group();
  root.name = "Avatar_HeldViolin";

  const v = new THREE.Group();
  v.position.set(-0.14, 0.28, 0.14);
  v.rotation.set(0.28, 0.42, -0.35);
  addCyl(v, 0.075, 0.075, 0.032, 0, 0, -0.06, m.guitarSunburst, 12);
  addCyl(v, 0.058, 0.058, 0.032, 0, 0, 0.06, m.guitarSunburst, 12);
  addBox(v, 0.026, 0.018, 0.22, 0, 0.018, 0.18, m.woodDark);
  // Bow resting crosswise
  addBox(v, 0.46, 0.008, 0.008, 0.08, 0.035, 0.03, m.woodLight);
  root.add(v);
  return root;
}
