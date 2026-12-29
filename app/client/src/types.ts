export type ActionName =
  | "Act_Idle"
  | "Act_Walk"
  | "Act_Run"
  | "Act_Jump"
  | "Act_Sit"
  | "Act_Lie"
  | "Act_Wave"
  | "Act_Think";

export type ExpressionName =
  | "Neutral"
  | "Smile"
  | "Cry"
  | "Angry"
  | "Surprised"
  | "Thinking"
  | "Blink";

export type TimePreset = "morning" | "afternoon" | "sunset" | "night";

export type WeatherType = "clear" | "cloudy" | "overcast" | "rain" | "snow";

export type CameraViewMode = "third_back" | "first_person" | "third_front";

export type PairEmoteType = "highfive" | "heart_pose" | "think_together";

export interface BlackboardData {
  roomId: string;
  roomName: string;
  text: string;
  strokes: Array<{ color: string; width: number; points: Array<[number, number]> }>;
  updatedBy: string;
  updatedAt: number;
}

export interface RadioTrackInfo {
  id: string;
  title: string;
  artist: string;
  mood: string;
  album?: string;
  coverUrl?: string;
  audioUrl?: string;
  source?: "r2" | "synth";
  durationSec?: number;
}

export interface RadioState {
  queue: string[];
  currentIndex: number;
  trackId: string;
  playing: boolean;
  positionSec: number;
  updatedAt: number;
  startedAt: number;
  djNickname: string;
}

export type RadioActionPayload =
  | { action: "enqueue"; trackIds: string[]; autoPlay?: boolean }
  | { action: "toggle" | "play" | "pause" | "next" | "prev" | "clear_queue" }
  | { action: "play_index" | "remove_index"; index: number }
  | { action: "reorder"; fromIndex: number; toIndex: number }
  | { action: "seek"; positionSec: number }
  | { action: "ended"; index: number; trackId: string };

export interface EnvironmentState {
  timePreset: TimePreset;
  weather: WeatherType;
  updatedBy: string;
}

export type DecorAssetId =
  | "student_desk_set"
  | "student_desk"
  | "chair"
  | "table_2"
  | "table_4"
  | "table_6"
  | "bookshelf"
  | "utility_rack"
  | "metal_locker"
  | "single_sofa"
  | "pc_set"
  | "piano"
  | "guitar_stand"
  | "drum_kit"
  | "bass_stand"
  | "trumpet_stand"
  | "violin_case"
  | "book_set"
  | "gomoku_board"
  | "blackboard_podium"
  | "cassette_recorder";

export interface DecorItem {
  id: string;
  assetId: DecorAssetId;
  gx: number;
  gz: number;
  rot: number; // 0 | 1 | 2 | 3 (multiples of 90 deg CCW around Y)
  parentId?: string;
  slotIndex?: number;
}

export interface RoomDecorationData {
  roomKey: string;
  floor: number;
  roomName: string;
  items: DecorItem[];
  updatedBy: string;
  updatedAt: number;
}

export interface RoomDecorLock {
  qq: string;
  nickname: string;
}

export interface DrawingStroke {
  color: string;
  width: number;
  points: Array<[number, number]>;
}

export interface GuestbookArchiveSummary {
  bookKey: string;
  roomKey: string;
  roomName: string;
  itemId: string;
  entryCount: number;
  archivedBy: string;
  archivedAt: number;
  restoredAt: number | null;
  latestAuthor: string;
  latestSnippet: string;
  latestEntryAt: number;
}

export interface NpcSpotPreset {
  id: string;
  label: string;
  pos: [number, number, number];
  rotY: number;
  action: ActionName;
}

export interface CampusNpcConfig {
  charId: string;
  displayName: string;
  enabled: boolean;
  schedule: [string, string, string, string];
  dialogues: string[];
  defaultExpr: ExpressionName;
  createdAt: number;
  updatedAt: number;
  character?: CharacterCatalogItem | null;
}

export interface CampusNpcSnapshot {
  npcId: string;
  charId: string;
  displayName: string;
  charName: string;
  glbUrl: string;
  pos: [number, number, number];
  rotY: number;
  action: ActionName;
  expr: ExpressionName;
  spotId: string;
  spotLabel: string;
  dialogues: string[];
}
export interface GuestbookEntry {
  id: number;
  bookKey: string;
  roomKey: string;
  authorQq: string;
  authorNickname: string;
  authorCharName: string;
  text: string;
  strokes: DrawingStroke[];
  createdAt: number;
}

export interface GomokuRoomState {
  boardKey: string;
  board: number[]; // length 225: 0 empty, 1 black, 2 white
  turn: 1 | 2;
  black: { qq: string; nickname: string } | null;
  white: { qq: string; nickname: string } | null;
  winner: 0 | 1 | 2 | 3; // 0 playing, 1 black win, 2 white win, 3 draw
  winLine: number[]; // winning 5 cell indices
  lastMove: number; // -1 if none
  moveCount: number;
}

export type InstrumentKind = "piano" | "guitar" | "drum" | "bass" | "trumpet" | "violin";

export interface PlayerInstrumentState {
  qq: string;
  instrument: InstrumentKind;
  roomKey: string;
  itemId: string;
}

// ==================== Discussion 03 & 04: MIDI Band Charts & Cassette Tapes ====================
export interface BandChartNote {
  tMs: number;
  durMs: number;
  noteId: string;
  midi: number;
  freq: number;
}

export interface BandChartTrack {
  trackIndex: number;
  name: string;
  instrument: InstrumentKind;
  notes: BandChartNote[];
}

export interface BandChartSummary {
  id: string;
  title: string;
  bpm: number;
  durationMs: number;
  trackSummary: Array<{ trackIndex: number; name: string; instrument: InstrumentKind; noteCount: number }>;
  uploaderQq: string;
  uploaderNickname: string;
  createdAt: number;
  canDelete?: boolean;
}

export interface BandChartData {
  id: string;
  title: string;
  bpm: number;
  durationMs: number;
  tracks: BandChartTrack[];
  uploaderQq: string;
  uploaderNickname: string;
  createdAt: number;
}

export interface BandLobbySlot {
  slotIndex: number;
  trackIndex: number;
  trackName: string;
  instrument: InstrumentKind;
  playerQq: string | null;
  playerNickname: string;
  ready: boolean;
}

export interface BandLobbyState {
  roomKey: string;
  roomName: string;
  hostQq: string;
  hostNickname: string;
  chartId: string;
  chartTitle: string;
  speed: number;
  backingAutoPlay: boolean;
  status: "lobby" | "playing";
  startAt: number;
  slots: BandLobbySlot[];
}

export type CassetteColor =
  | "classic_blue"
  | "sakura_pink"
  | "retro_black"
  | "mustard_yellow"
  | "mint_green";

export interface RecordedNoteEvent {
  tMs: number;
  instrument: InstrumentKind;
  noteId: string;
  freq: number;
}

export interface CassetteTapeSummary {
  id: string;
  title: string;
  color: CassetteColor;
  authorQq: string;
  authorNickname: string;
  authorCharName: string;
  roomKey: string;
  roomName: string;
  recorderKey: string;
  instrument: InstrumentKind;
  durationMs: number;
  eventCount: number;
  chartId?: string;
  speed?: number;
  archivedAt: number | null;
  createdAt: number;
  canDelete?: boolean;
}

export interface CassetteTapeFull extends CassetteTapeSummary {
  events: RecordedNoteEvent[];
}

export interface TapePlaybackState {
  recorderKey: string;
  tapeId: string;
  tapeTitle: string;
  playing: boolean;
  startedAt: number;
  djNickname: string;
}

export interface PairEmoteInvite {
  inviteId: string;
  fromQq: string;
  fromNickname: string;
  fromCharName: string;
  emote: PairEmoteType;
}

export interface UserProfile {
  qq: string;
  nickname: string;
  role: "admin" | "member";
  boundCharId: string | null;
  mustChangePassword: boolean;
}

export interface CharacterClaimInfo {
  qq: string;
  nickname: string;
  isMe: boolean;
}

export interface CharacterCatalogItem {
  charId: string;
  name: string;
  alias: string;
  group: string;
  heightCm: number;
  defaultExpr: ExpressionName;
  hasIllustration: boolean;
  notes: string;
  glbUrl: string;
  portraitUrl?: string;
  hairColor?: string;
  eyeColor?: string;
  birthday?: string;
  club?: string;
  className?: string;
  traits?: string[];
  bio?: string;
  claimedBy?: CharacterClaimInfo | null;
}

export interface ContactSummary {
  qq: string;
  nickname: string;
  role: "admin" | "member";
  boundCharId: string | null;
  avatarUrl?: string;
  isMe: boolean;
  isNpc?: boolean;
  npcSpotLabel?: string;
  online: boolean;
  unreadCount: number;
  lastMessage: string;
  lastMessageAt: number;
  character: {
    charId: string;
    name: string;
    alias: string;
    group: string;
    className: string;
    club: string;
    heightCm: number;
  } | null;
}

export interface UserDossierProfile {
  qq: string;
  nickname: string;
  role: "admin" | "member";
  boundCharId: string | null;
  isMe: boolean;
  isNpc?: boolean;
  npcSpotLabel?: string;
  online: boolean;
  character: CharacterCatalogItem | null;
}

export interface AdminUserRecord {
  qq: string;
  nickname: string;
  role: "admin" | "member";
  boundCharId: string | null;
  mustChangePassword: boolean;
  createdAt: number;
  lastLoginAt: number | null;
  online: boolean;
  isMe: boolean;
  character: CharacterCatalogItem | null;
}

export interface DirectMessage {
  id: number;
  fromQq: string;
  fromNickname?: string;
  toQq: string;
  content: string;
  images?: string[];
  createdAt: number;
  readAt: number | null;
}

export interface ClientResourcePlatform {
  id: string;
  name: string;
  arch: string;
  size: string;
  url: string;
  filename: string;
}

export interface ClientResourcesInfo {
  version: string;
  updatedAt: string;
  platforms: ClientResourcePlatform[];
}

export interface RoomMeta {
  id: number;
  floor: number;
  name: string;
  category: string;
  open: boolean;
  decoratable?: boolean;
  bbox_grid: [number, number, number, number];
  bounds_three: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  center: [number, number, number];
  door_anchor: [number, number, number];
}

export interface LandmarkMeta {
  id: string;
  label: string;
  floor?: number;
  pos: [number, number, number];
}

export interface WallSegmentMeta {
  floor?: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  thick: number;
}

export interface DoorMeta {
  id: string;
  floor?: number;
  axis: "X" | "Z";
  p0: [number, number, number];
  p1: [number, number, number];
  center: [number, number, number];
  width: number;
  height: number;
  kind: string;
  isDouble: boolean;
  isGlass: boolean;
  isFrosted?: boolean;
  roomId: number;
  roomName: string;
  openable: boolean;
}

export interface StairFlightMeta {
  id: string;
  name: string;
  fromFloor: number;
  toFloor: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y0: number;
  y1: number;
  direction: "N" | "S" | "E" | "W";
  landing: number;
}

export interface LampSpotMeta {
  floor: number;
  pos: [number, number, number];
  kind: "room" | "corridor" | "gym" | "outdoor_flood";
}

export interface OpenStandaloneZoneMeta {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  groundY: number;
  isIndoors: boolean;
  label: string;
  maxFloor?: number;
  floorYs?: number[];
  outdoorFloors?: number[];
  stage?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    stairMinX: number;
    stairMaxX: number;
    stairMaxZ: number;
    topY: number;
  };
}

export interface ObservatoryTerminalMeta {
  id: string;
  floor: number;
  label: string;
  pos: [number, number, number];
  deskPos?: [number, number, number];
  towerPos?: [number, number, number];
  rotY?: number;
}

export interface FloorGridMeta {
  floor: number;
  floor_y: number;
  grid_b64: string;
  room_id_grid_b64: string;
}

export interface FurnitureColliderMeta {
  floor?: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  name: string;
  chairId?: string;
}

export interface ChairSpotMeta {
  id: string;
  floor?: number;
  roomName: string;
  label: string;
  pos: [number, number, number];
  standPos: [number, number, number];
  rotY: number;
  seatAction?: ActionName;
}

export interface WcMirrorMeta {
  floor: number;
  roomName: string;
  pos: [number, number, number];
  rotY: number;
  width: number;
  height: number;
}

export interface CampusMeta {
  version: string;
  grid_w: number;
  grid_h: number;
  cell_m: number;
  floor_height?: number;
  floor1_y: number;
  outdoor_y: number;
  open_standalone_bounds?: {
    playground?: OpenStandaloneZoneMeta;
    playground_shed?: OpenStandaloneZoneMeta;
    gym_1?: OpenStandaloneZoneMeta;
    gym_1_corridor?: OpenStandaloneZoneMeta;
    museum?: OpenStandaloneZoneMeta;
    observatory?: OpenStandaloneZoneMeta;
  };
  cell_types: {
    empty: number;
    orange_l: number;
    orange_d: number;
    corridor: number;
    stair: number;
    parking: number;
    road: number;
    courtyard: number;
    atrium?: number;
    skybridge?: number;
  };
  default_spawn: [number, number, number];
  open_room_ids: number[];
  locked_room_ids: number[];
  floors?: Record<string, FloorGridMeta>;
  rooms: RoomMeta[];
  walls?: WallSegmentMeta[];
  doors?: DoorMeta[];
  stairs?: StairFlightMeta[];
  furniture_colliders?: FurnitureColliderMeta[];
  chairs?: ChairSpotMeta[];
  lamps?: LampSpotMeta[];
  broadcast_console_pos?: [number, number, number] | null;
  observatory_terminals?: ObservatoryTerminalMeta[];
  wc_mirrors?: WcMirrorMeta[];
  landmarks: LandmarkMeta[];
  grid_b64: string;
  room_id_grid_b64: string;
}

export interface PlayerSnapshot {
  qq: string;
  nickname: string;
  charId: string;
  charName: string;
  glbUrl: string;
  pos: [number, number, number];
  rotY: number;
  action: ActionName;
  expr: ExpressionName;
  bubble?: { text: string; expiresAt: number } | null;
}

export interface ChatMessage {
  qq: string;
  nickname: string;
  charName: string;
  text: string;
  ts: number;
  durationMs: number;
}

// Mirrors blender_characters/actions_module.py VROID_EXPRESSION_PRESETS
export const EXPRESSION_PRESETS: Record<ExpressionName, Record<string, number>> = {
  Neutral: {},
  Smile: {
    Fcl_ALL_Joy: 0.55,
    Fcl_MTH_Fun: 0.45,
    Fcl_MTH_Up: 0.35,
    Fcl_EYE_Joy: 0.35,
  },
  Cry: {
    Fcl_ALL_Sorrow: 0.92,
    Fcl_BRW_Sorrow: 0.55,
    Fcl_MTH_Sorrow: 0.55,
    Fcl_EYE_Close: 0.22,
  },
  Angry: {
    Fcl_ALL_Angry: 0.95,
    Fcl_BRW_Angry: 0.55,
    Fcl_MTH_Angry: 0.65,
  },
  Surprised: {
    Fcl_ALL_Surprised: 0.92,
    Fcl_EYE_Spread: 0.45,
    Fcl_MTH_O: 0.55,
  },
  Thinking: {
    Fcl_BRW_Sorrow: 0.42,
    Fcl_BRW_Angry: 0.2,
    Fcl_EYE_Close_L: 0.16,
    Fcl_MTH_Small: 0.55,
    Fcl_MTH_U: 0.3,
  },
  Blink: {
    Fcl_EYE_Close: 1.0,
  },
};

// Note: Sitting (Act_Sit) is strictly chair-interactive only ([E] near a chair)
export const ACTION_BUTTONS: Array<{ id: ActionName; label: string; key: string }> = [
  { id: "Act_Wave", label: "挥手", key: "1" },
  { id: "Act_Lie", label: "躺平", key: "2" },
  { id: "Act_Think", label: "思考", key: "3" },
  { id: "Act_Jump", label: "跳跃", key: "4" },
];

export const EXPRESSION_BUTTONS: Array<{ id: ExpressionName; label: string }> = [
  { id: "Neutral", label: "平静" },
  { id: "Smile", label: "微笑" },
  { id: "Surprised", label: "惊讶" },
  { id: "Thinking", label: "思索" },
  { id: "Angry", label: "生气" },
  { id: "Cry", label: "委屈" },
];
