import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { URL, fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

import { handleBbsAndUploadRoutes } from "./bbs.mjs";
import {
  getPartySummary,
  handlePartyHttpRoutes,
  initPartyModule,
  stopPartyHeartbeat,
  tryHandlePartyUpgrade,
} from "./clubs/party.mjs";
import {
  VALID_ACTIONS,
  VALID_EXPRESSIONS,
  createSession,
  getUserByToken,
  hashPassword,
  loadCharacterCatalog,
  loadCharacterOverrideMap,
  mergeCharacterWithOverride,
  openDatabase,
  saveCharacterOverride,
  seedWhitelistIfNeeded,
  verifyPassword,
} from "./db.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENV_PATH = path.resolve(__dirname, "..", ".env");
if (typeof process.loadEnvFile === "function" && fs.existsSync(SERVER_ENV_PATH)) {
  try {
    process.loadEnvFile(SERVER_ENV_PATH);
  } catch (err) {
    console.warn("[Server] Failed to load .env:", err?.message || err);
  }
}
const CLIENT_DIST_DIR = path.resolve(__dirname, "..", "..", "client", "dist");

const PORT = Number(process.env.PORT || 3100);
const HOST = process.env.HOST || "0.0.0.0";

const db = openDatabase(process.env.CAMPUS_DB_PATH || undefined);
const seeded = seedWhitelistIfNeeded(db);
const characterCatalog = loadCharacterCatalog();
const characterById = new Map(characterCatalog.map((c) => [c.charId, c]));
initPartyModule(db, characterById);

// Simple in-memory IP login rate limiter: max 5 failures per 5 min -> 15 min lock
const loginAttempts = new Map();
const FAIL_WINDOW_MS = 5 * 60 * 1000;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil && entry.lockedUntil > now) {
    const waitSec = Math.ceil((entry.lockedUntil - now) / 1000);
    return { allowed: false, waitSec };
  }
  return { allowed: true };
}

function recordLoginFail(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip) || { fails: [], lockedUntil: 0 };
  entry.fails = entry.fails.filter((ts) => now - ts < FAIL_WINDOW_MS);
  entry.fails.push(now);
  if (entry.fails.length >= MAX_FAILS) {
    entry.lockedUntil = now + LOCK_DURATION_MS;
    entry.fails = [];
  }
  loginAttempts.set(ip, entry);
}

function clearLoginFail(ip) {
  loginAttempts.delete(ip);
}

function setSecurityHeaders(req, res) {
  const origin = req.headers.origin || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization",
  );
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS",
  );
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

function parseCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}

function extractBearerToken(req, urlObj) {
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  const qToken = urlObj?.searchParams?.get("token");
  if (qToken) return qToken.trim();
  const cToken = parseCookie(req, "chitosei_token");
  if (cToken) return cToken.trim();
  return "";
}

function setAuthCookie(res, token, maxAgeSec = 30 * 24 * 3600) {
  const secure = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `chitosei_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`,
  );
}

const STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

function tryServeBuiltBbsStatic(res, pathname) {
  if (!fs.existsSync(CLIENT_DIST_DIR)) return false;
  const isPortalRoute =
    pathname === "/" ||
    pathname === "/bbs" ||
    pathname === "/bbs/" ||
    pathname === "/clubs" ||
    pathname === "/clubs/" ||
    (pathname.startsWith("/clubs/") && !pathname.includes(".")) ||
    pathname === "/party" ||
    pathname === "/party/" ||
    pathname === "/chatroom" ||
    pathname === "/chatroom/";
  const rel = isPortalRoute ? "bbs.html" : pathname.replace(/^\/+/, "");
  const full = path.resolve(CLIENT_DIST_DIR, rel);
  if (!full.startsWith(CLIENT_DIST_DIR)) return false;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
  const ext = path.extname(full).toLowerCase();
  const isHtml = ext === ".html";
  const cacheControl = isHtml
    ? "no-cache"
    : "public, max-age=2592000, stale-while-revalidate=86400";
  res.writeHead(200, {
    "Content-Type": STATIC_MIME[ext] || "application/octet-stream",
    "Cache-Control": cacheControl,
    "X-Robots-Tag": "noindex, nofollow",
  });
  fs.createReadStream(full).pipe(res);
  return true;
}

// ============================================================================
// Live Multiplayer State (Phase 1–3)
// ============================================================================
/** @type {Map<string, { ws: import('ws').WebSocket, player: any, lastStateAt: number, lastChatAt: number }>} */
const onlineClients = new Map();

const VALID_TIME_PRESETS = new Set(["morning", "afternoon", "sunset", "night"]);
const VALID_WEATHERS = new Set(["clear", "cloudy", "overcast", "rain", "snow"]);
const VALID_PAIR_EMOTES = new Set(["highfive", "heart_pose", "think_together"]);
const VALID_DECOR_ASSETS = new Set([
  "student_desk_set",
  "student_desk",
  "chair",
  "table_2",
  "table_4",
  "table_6",
  "bookshelf",
  "utility_rack",
  "metal_locker",
  "single_sofa",
  "pc_set",
  "piano",
  "guitar_stand",
  "drum_kit",
  "bass_stand",
  "trumpet_stand",
  "violin_case",
  "book_set",
  "gomoku_board",
  "blackboard_podium",
  "cassette_recorder",
]);

function loadWorldKv(key, fallback) {
  const row = db.prepare("SELECT value_json FROM world_kv WHERE key = ?").get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json);
  } catch {
    return fallback;
  }
}

function saveWorldKv(key, value) {
  db.prepare(
    `
    INSERT INTO world_kv (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `,
  ).run(key, JSON.stringify(value), Date.now());
}

function getAllBlackboards() {
  return db
    .prepare("SELECT * FROM blackboards ORDER BY room_id ASC")
    .all()
    .map((r) => {
      let strokes = [];
      try {
        strokes = JSON.parse(r.strokes_json || "[]");
      } catch {
        strokes = [];
      }
      return {
        roomId: r.room_id,
        roomName: r.room_name,
        text: r.text,
        strokes,
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
      };
    });
}

let sharedEnvironment = loadWorldKv("environment", {
  timePreset: "afternoon",
  weather: "clear",
  updatedBy: "系统默认",
});

const RADIO_R2_PUBLIC_URL = String(process.env.RADIO_R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");
const RADIO_MANIFEST_URL = String(process.env.RADIO_MANIFEST_URL || "").trim();

function resolveRadioAudioUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (RADIO_R2_PUBLIC_URL) {
    return `${RADIO_R2_PUBLIC_URL}/${s.replace(/^\/+/, "")}`;
  }
  return s;
}

function normalizeCustomRadioTrack(raw, idx = 0) {
  const audioUrl = resolveRadioAudioUrl(raw?.audioUrl || raw?.url || raw?.key || "");
  if (!audioUrl) return null;
  const rawId = String(raw?.id || "").trim() || `r2_${Date.now()}_${idx}`;
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const coverRaw = String(raw?.coverUrl || raw?.cover || "").trim();
  const coverUrl = coverRaw ? resolveRadioAudioUrl(coverRaw) : undefined;
  return {
    id,
    title: String(raw?.title || `曲目 ${idx + 1}`).trim().slice(0, 80),
    artist: String(raw?.artist || "千岁樱专辑").trim().slice(0, 60),
    album: String(raw?.album || "校园广播专辑").trim().slice(0, 60),
    mood: String(raw?.mood || "Cloudflare R2 音频").trim().slice(0, 60),
    coverUrl,
    audioUrl,
    source: "r2",
    durationSec: Number(raw?.durationSec) > 0 ? Math.round(Number(raw.durationSec)) : undefined,
  };
}

let customRadioTracks = loadWorldKv("radio_custom_tracks", []);
if (!Array.isArray(customRadioTracks)) customRadioTracks = [];
customRadioTracks = customRadioTracks
  .map((t, i) => normalizeCustomRadioTrack(t, i))
  .filter(Boolean);

async function syncRadioTracksFromR2Manifest(explicitUrl = "") {
  const targetUrl =
    String(explicitUrl || "").trim() ||
    RADIO_MANIFEST_URL ||
    (RADIO_R2_PUBLIC_URL ? `${RADIO_R2_PUBLIC_URL}/tracks.json` : "");
  if (!targetUrl) {
    throw new Error("未配置 RADIO_MANIFEST_URL 或 RADIO_R2_PUBLIC_URL");
  }
  const res = await fetch(targetUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`拉取 R2 歌单失败 (HTTP ${res.status})`);
  }
  const data = await res.json();
  const list = Array.isArray(data) ? data : Array.isArray(data?.tracks) ? data.tracks : [];
  const defaultAlbum = typeof data?.album === "string" ? data.album : "校园广播专辑";
  const parsed = list
    .map((item, i) =>
      normalizeCustomRadioTrack(
        { ...item, album: item?.album || defaultAlbum },
        i,
      ),
    )
    .filter(Boolean);
  if (parsed.length === 0) {
    throw new Error("R2 歌单中没有有效曲目（需包含 audioUrl / key 字段）");
  }
  customRadioTracks = parsed;
  saveWorldKv("radio_custom_tracks", customRadioTracks);
  broadcast({ type: "radio_tracks_updated", tracks: customRadioTracks });
  if (typeof sharedRadio !== "undefined") reconcileRadioAfterTrackSync();
  return customRadioTracks;
}

// Optional auto-sync from Cloudflare R2 manifest on server startup
if (RADIO_MANIFEST_URL || RADIO_R2_PUBLIC_URL) {
  syncRadioTracksFromR2Manifest().then(
    (tracks) => console.log(`[Radio/R2] Synced ${tracks.length} album tracks from R2 manifest`),
    (err) => console.log(`[Radio/R2] Startup manifest sync skipped (${err.message}); using ${customRadioTracks.length} saved tracks`),
  );
}

function normalizeSharedRadioState(raw) {
  const validIds = new Set(customRadioTracks.map((t) => t.id));
  let queue = Array.isArray(raw?.queue)
    ? raw.queue.map((id) => String(id || "")).filter((id) => validIds.has(id)).slice(0, 150)
    : [];
  if (queue.length === 0 && raw?.trackId && validIds.has(raw.trackId)) {
    queue = [raw.trackId];
  }
  const currentIndex =
    queue.length > 0
      ? Math.max(0, Math.min(queue.length - 1, Math.round(Number(raw?.currentIndex) || 0)))
      : 0;
  const trackId = queue[currentIndex] || "";
  const positionSec = Math.max(0, Number(raw?.positionSec) || 0);
  const now = Date.now();
  const updatedAt = Number(raw?.updatedAt) > 0 ? Number(raw.updatedAt) : now;
  const playing = Boolean(raw?.playing) && queue.length > 0;
  return {
    queue,
    currentIndex,
    trackId,
    playing,
    positionSec,
    updatedAt,
    startedAt: Math.round(updatedAt - positionSec * 1000),
    djNickname: String(raw?.djNickname || "2F 放送室"),
  };
}

let sharedRadio = normalizeSharedRadioState(
  loadWorldKv("radio", {
    queue: customRadioTracks.length > 0 ? [customRadioTracks[0].id] : [],
    currentIndex: 0,
    trackId: customRadioTracks[0]?.id || "",
    playing: false,
    positionSec: 0,
    updatedAt: Date.now(),
    startedAt: Date.now(),
    djNickname: "2F 放送室",
  }),
);

function getRadioTrackById(id) {
  return customRadioTracks.find((t) => t.id === id) || null;
}

function getRadioLivePositionSec(now = Date.now()) {
  if (!sharedRadio.playing) return Math.max(0, sharedRadio.positionSec || 0);
  return Math.max(0, (sharedRadio.positionSec || 0) + Math.max(0, (now - sharedRadio.updatedAt) / 1000));
}

function commitAndBroadcastRadio(nextState) {
  sharedRadio = normalizeSharedRadioState(nextState);
  saveWorldKv("radio", sharedRadio);
  broadcast({ type: "radio_state", radio: sharedRadio });
}

function advanceRadioIfTrackEnded(now = Date.now()) {
  if (!sharedRadio.playing || sharedRadio.queue.length === 0) return false;
  const track = getRadioTrackById(sharedRadio.trackId);
  const dur = Number(track?.durationSec) || 0;
  if (dur <= 1) return false;
  const livePos = getRadioLivePositionSec(now);
  if (livePos < dur) return false;

  const nextIdx = (sharedRadio.currentIndex + 1) % sharedRadio.queue.length;
  commitAndBroadcastRadio({
    ...sharedRadio,
    currentIndex: nextIdx,
    trackId: sharedRadio.queue[nextIdx] || "",
    positionSec: 0,
    updatedAt: now,
    playing: true,
  });
  return true;
}

// Re-validate queue when R2 tracklist changes on startup sync
function reconcileRadioAfterTrackSync() {
  const prevLen = sharedRadio.queue.length;
  const next = normalizeSharedRadioState(sharedRadio);
  if (next.queue.length === 0 && prevLen === 0 && customRadioTracks.length > 0) {
    next.queue = [customRadioTracks[0].id];
    next.currentIndex = 0;
    next.trackId = customRadioTracks[0].id;
  }
  sharedRadio = next;
  saveWorldKv("radio", sharedRadio);
  broadcast({ type: "radio_state", radio: sharedRadio });
}

/** Currently opened door IDs synced across all online players */
const openDoorIds = new Set();

/** Pending pair emote invites: inviteId -> { fromQq, toQq, emote, expiresAt } */
const pendingPairInvites = new Map();

/** Active room decoration mutex locks: roomKey -> { qq, nickname, lockedAt } */
const roomEditLocks = new Map();

// ==================== Discussion 01: Scheduled Campus NPCs (Alumni) ====================
const NPC_SPOT_PRESETS = [
  { id: "courtyard_south_bench", label: "中庭花坛 · 南侧长椅（坐姿）", pos: [72.0, 0.05, -46.2], rotY: 0, action: "Act_Sit" },
  { id: "courtyard_north_bench", label: "中庭花坛 · 北侧长椅（坐姿）", pos: [90.0, 0.05, -52.8], rotY: 3.142, action: "Act_Sit" },
  { id: "courtyard_plaza", label: "中庭广场", pos: [113.5, 0.05, -50.8], rotY: 3.142, action: "Act_Idle" },
  { id: "library_reading", label: "1F 图书馆 · 阅览室", pos: [165.0, 0.3, -26.25], rotY: 0, action: "Act_Idle" },
  { id: "library_1f", label: "1F 图书馆 · 图书室", pos: [173.5, 0.3, -28.0], rotY: -1.57, action: "Act_Idle" },
  { id: "museum_1f", label: "1F 校史馆 · 档案展厅", pos: [26.8, 0.5, -52.2], rotY: 3.142, action: "Act_Idle" },
  { id: "class_1a", label: "1F 一年A班", pos: [131.5, 0.3, -21.0], rotY: 0, action: "Act_Idle" },
  { id: "class_1b", label: "1F 一年B班", pos: [119.5, 0.3, -21.0], rotY: 0, action: "Act_Idle" },
  { id: "light_music", label: "1F 轻音部", pos: [105.0, 0.3, -74.5], rotY: 0, action: "Act_Idle" },
  { id: "photo_club", label: "1F 影研社", pos: [53.5, 0.3, -73.0], rotY: 1.57, action: "Act_Idle" },
  { id: "music_room", label: "1F 音乐教室", pos: [54.0, 0.3, -52.5], rotY: 0, action: "Act_Idle" },
  { id: "tatami_2f", label: "2F 和室", pos: [93.2, 3.9, -74.5], rotY: 0, action: "Act_Sit" },
  { id: "gym_1", label: "1F 第一体育馆", pos: [161.25, 0.3, -72.75], rotY: 0, action: "Act_Idle" },
  { id: "observatory_4f", label: "4F 天文台穹顶层", pos: [185.25, 11.1, -172.4], rotY: 0, action: "Act_Idle" },
];
const NPC_SPOT_BY_ID = new Map(NPC_SPOT_PRESETS.map((s) => [s.id, s]));
const DEFAULT_NPC_SCHEDULE = ["class_1a", "courtyard_south_bench", "light_music", "library_1f"];
const DEFAULT_NPC_DIALOGUES = [
  "好久不见！来合张影吧～",
  "今天的千岁樱学园也很热闹呢。",
  "有空记得常来校园里逛逛呀！",
];

function getJstScheduleSlotIndex(nowMs = Date.now()) {
  const jstHour = new Date(nowMs + 9 * 3600 * 1000).getUTCHours();
  if (jstHour >= 6 && jstHour < 12) return 0; // 早晨 06:00-11:59
  if (jstHour >= 12 && jstHour < 15) return 1; // 午休 12:00-14:59
  if (jstHour >= 15 && jstHour < 19) return 2; // 放学后 15:00-18:59
  return 3; // 夜晚 19:00-05:59
}

function parseNpcRow(row) {
  let schedule = [...DEFAULT_NPC_SCHEDULE];
  try {
    const parsed = JSON.parse(row.schedule_json || "[]");
    if (Array.isArray(parsed) && parsed.length === 4) {
      schedule = parsed.map((id, i) => (NPC_SPOT_BY_ID.has(id) ? id : DEFAULT_NPC_SCHEDULE[i]));
    }
  } catch {
    // ignore
  }
  let dialogues = [...DEFAULT_NPC_DIALOGUES];
  try {
    const parsed = JSON.parse(row.dialogues_json || "[]");
    if (Array.isArray(parsed)) {
      const cleaned = parsed.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 12);
      if (cleaned.length > 0) dialogues = cleaned;
    }
  } catch {
    // ignore
  }
  return {
    charId: row.char_id,
    displayName: row.display_name,
    enabled: Boolean(row.enabled),
    schedule,
    dialogues,
    defaultExpr: VALID_EXPRESSIONS.has(row.default_expr) ? row.default_expr : "Smile",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildLiveNpcSnapshots(nowMs = Date.now()) {
  const slotIdx = getJstScheduleSlotIndex(nowMs);
  const rows = db.prepare("SELECT * FROM campus_npcs WHERE enabled = 1 ORDER BY created_at ASC").all();
  const overrideMap = loadCharacterOverrideMap(db);
  const spotOccupancy = new Map();
  const out = [];

  for (const row of rows) {
    const npc = parseNpcRow(row);
    const baseChar = characterById.get(npc.charId);
    if (!baseChar) continue;
    const ch = { ...baseChar, ...(overrideMap.get(npc.charId) || {}) };
    const spotId = npc.schedule[slotIdx] || DEFAULT_NPC_SCHEDULE[slotIdx];
    const spot = NPC_SPOT_BY_ID.get(spotId) || NPC_SPOT_PRESETS[0];
    const occ = spotOccupancy.get(spot.id) || 0;
    spotOccupancy.set(spot.id, occ + 1);

    // Slight lateral offset if multiple NPCs occupy the same spot so models never overlap
    const offsetStep = occ === 0 ? 0 : (occ % 2 === 1 ? 1 : -1) * Math.ceil(occ / 2) * 0.9;
    const pos = [
      Math.round((spot.pos[0] + Math.cos(spot.rotY) * offsetStep) * 1000) / 1000,
      spot.pos[1],
      Math.round((spot.pos[2] - Math.sin(spot.rotY) * offsetStep) * 1000) / 1000,
    ];

    out.push({
      npcId: `npc:${npc.charId}`,
      charId: npc.charId,
      displayName: npc.displayName,
      charName: ch.name,
      glbUrl: ch.glbUrl || `/assets/ysm_characters/${npc.charId}.glb?v=ysm2`,
      pos,
      rotY: spot.rotY,
      action: spot.action,
      expr: npc.defaultExpr,
      spotId: spot.id,
      spotLabel: spot.label,
      dialogues: npc.dialogues,
    });
  }
  return out;
}

let lastBroadcastNpcSlot = getJstScheduleSlotIndex();

function getAllRoomDecorations() {
  return db
    .prepare("SELECT * FROM room_decorations ORDER BY room_key ASC")
    .all()
    .map((r) => {
      let items = [];
      try {
        items = JSON.parse(r.items_json || "[]");
      } catch {
        items = [];
      }
      return {
        roomKey: r.room_key,
        floor: r.floor,
        roomName: r.room_name,
        items: Array.isArray(items) ? items : [],
        updatedBy: r.updated_by || "",
        updatedAt: r.updated_at || 0,
      };
    });
}

function getDecorLocksSnapshot() {
  const out = {};
  for (const [roomKey, lock] of roomEditLocks.entries()) {
    out[roomKey] = { qq: lock.qq, nickname: lock.nickname };
  }
  return out;
}

function releaseRoomLocksForQq(qq) {
  for (const [roomKey, lock] of Array.from(roomEditLocks.entries())) {
    if (lock.qq === qq) {
      roomEditLocks.delete(roomKey);
      broadcast({ type: "decor_lock_state", roomKey, lock: null });
    }
  }
}

function sanitizeDecorItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const out = [];
  const seenIds = new Set();
  for (const it of rawItems.slice(0, 180)) {
    if (!it || typeof it !== "object") continue;
    const assetId = String(it.assetId || "").trim();
    if (!VALID_DECOR_ASSETS.has(assetId)) continue;
    const id = String(it.id || "").trim().slice(0, 48);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const gx = Math.round(Number(it.gx) || 0);
    const gz = Math.round(Number(it.gz) || 0);
    const rot = ((Math.round(Number(it.rot) || 0) % 4) + 4) % 4;
    const item = { id, assetId, gx, gz, rot };
    if (typeof it.parentId === "string" && it.parentId.trim()) {
      item.parentId = it.parentId.trim().slice(0, 48);
      item.slotIndex = Math.max(0, Math.min(16, Math.round(Number(it.slotIndex) || 0)));
    }
    out.push(item);
  }
  return out;
}

function sanitizeDrawingStrokes(rawStrokes, maxStrokes = 160, maxPoints = 240) {
  if (!Array.isArray(rawStrokes)) return [];
  return rawStrokes
    .slice(0, maxStrokes)
    .filter((s) => s && Array.isArray(s.points) && s.points.length >= 2)
    .map((s) => ({
      color: String(s.color || "#222222").slice(0, 16),
      width: Math.max(1, Math.min(24, Number(s.width) || 3)),
      points: s.points
        .slice(0, maxPoints)
        .map((pt) => [
          Math.max(0, Math.min(1, Number(pt[0]) || 0)),
          Math.max(0, Math.min(1, Number(pt[1]) || 0)),
        ]),
    }));
}

/** Phase 3: Lightweight in-memory multiplayer 15x15 Gomoku rooms keyed by boardKey */
const gomokuRooms = new Map();

function getOrCreateGomokuRoom(boardKey) {
  let g = gomokuRooms.get(boardKey);
  if (!g) {
    g = {
      boardKey,
      board: new Array(225).fill(0),
      turn: 1,
      black: null,
      white: null,
      winner: 0,
      winLine: [],
      lastMove: -1,
      moveCount: 0,
    };
    gomokuRooms.set(boardKey, g);
  }
  return g;
}

function checkGomokuWin(board, cell, color) {
  const r0 = Math.floor(cell / 15);
  const c0 = cell % 15;
  const dirs = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    const line = [cell];
    for (let s = 1; s < 5; s++) {
      const r = r0 + dr * s;
      const c = c0 + dc * s;
      if (r < 0 || r >= 15 || c < 0 || c >= 15 || board[r * 15 + c] !== color) break;
      line.push(r * 15 + c);
    }
    for (let s = 1; s < 5; s++) {
      const r = r0 - dr * s;
      const c = c0 - dc * s;
      if (r < 0 || r >= 15 || c < 0 || c >= 15 || board[r * 15 + c] !== color) break;
      line.unshift(r * 15 + c);
    }
    if (line.length >= 5) return line;
  }
  return null;
}

function releaseGomokuSeatsForQq(qq) {
  for (const [boardKey, g] of gomokuRooms.entries()) {
    let changed = false;
    if (g.black?.qq === qq) {
      g.black = null;
      changed = true;
    }
    if (g.white?.qq === qq) {
      g.white = null;
      changed = true;
    }
    if (changed) {
      broadcast({ type: "gomoku_state", boardKey, state: g });
    }
  }
}

/** Phase 4: Active instrument players (qq -> { qq, instrument, roomKey, itemId }) */
const playerInstruments = new Map();
const VALID_INSTRUMENTS = new Set(["piano", "guitar", "drum", "bass", "trumpet", "violin"]);
const MAX_BAND_SLOTS = 10;
const VALID_CASSETTE_COLORS = new Set([
  "classic_blue",
  "sakura_pink",
  "retro_black",
  "mustard_yellow",
  "mint_green",
]);

function midiToHz(midi) {
  return Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;
}

function seedBuiltinBandChartIfNeeded() {
  const row = db.prepare("SELECT COUNT(*) AS cnt FROM band_charts").get();
  if (row && row.cnt > 0) return;

  const beat = 500; // 120 BPM
  const melodyMidis = [
    60, 60, 67, 67, 69, 69, 67, null,
    65, 65, 64, 64, 62, 62, 60, null,
    67, 67, 65, 65, 64, 64, 62, null,
    67, 67, 65, 65, 64, 64, 62, null,
    60, 60, 67, 67, 69, 69, 67, null,
    65, 65, 64, 64, 62, 62, 60, null,
  ];
  const pianoNotes = [];
  melodyMidis.forEach((m, i) => {
    if (m === null) return;
    const idx = Math.max(0, Math.min(24, m - 60));
    pianoNotes.push({
      tMs: i * beat,
      durMs: 420,
      noteId: `p${idx}`,
      midi: m,
      freq: midiToHz(m),
    });
  });

  const guitarPattern = [
    [0, "gn0", 48], [2, "gn4", 55], [4, "gn5", 57], [6, "gn4", 55],
    [8, "gn3", 53], [10, "gn2", 52], [12, "gn1", 50], [14, "gn0", 48],
    [16, "gn4", 55], [18, "gn3", 53], [20, "gn2", 52], [22, "gn1", 50],
    [24, "gn4", 55], [26, "gn3", 53], [28, "gn2", 52], [30, "gn1", 50],
    [32, "gn0", 48], [34, "gn4", 55], [36, "gn5", 57], [38, "gn4", 55],
    [40, "gn3", 53], [42, "gn2", 52], [44, "gn1", 50], [46, "gn0", 48],
  ];
  const guitarNotes = guitarPattern.map(([b, noteId, midi]) => ({
    tMs: b * beat,
    durMs: 800,
    noteId,
    midi,
    freq: midiToHz(midi),
  }));

  const drumNotes = [];
  for (let b = 0; b < 48; b++) {
    const tMs = b * beat;
    if (b % 4 === 0) drumNotes.push({ tMs, durMs: 180, noteId: "kick", midi: 36, freq: 0 });
    else if (b % 4 === 2) drumNotes.push({ tMs, durMs: 180, noteId: "snare", midi: 38, freq: 0 });
    else drumNotes.push({ tMs, durMs: 150, noteId: "hihat_c", midi: 42, freq: 0 });
  }

  const tracks = [
    { trackIndex: 0, name: "主旋律 · 钢琴", instrument: "piano", notes: pianoNotes },
    { trackIndex: 1, name: "和弦分解 · 吉他", instrument: "guitar", notes: guitarNotes },
    { trackIndex: 2, name: "基础节拍 · 鼓组", instrument: "drum", notes: drumNotes },
  ];

  db.prepare(`
    INSERT INTO band_charts (id, title, bpm, duration_ms, tracks_json, uploader_qq, uploader_nickname, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    "builtin_twinkle_band",
    "小星星 · 轻音部入门合奏",
    120,
    48 * beat,
    JSON.stringify(tracks),
    "system",
    "轻音部部长",
    Date.now(),
  );
}

seedBuiltinBandChartIfNeeded();

function sanitizeBandChartTracks(rawTracks) {
  if (!Array.isArray(rawTracks)) return [];
  const out = [];
  for (let i = 0; i < Math.min(MAX_BAND_SLOTS, rawTracks.length); i++) {
    const t = rawTracks[i];
    if (!t || typeof t !== "object") continue;
    const instrument = VALID_INSTRUMENTS.has(t.instrument) ? t.instrument : "piano";
    const name = String(t.name || `声部 ${i + 1}`).trim().slice(0, 40) || `声部 ${i + 1}`;
    const rawNotes = Array.isArray(t.notes) ? t.notes.slice(0, 1600) : [];
    const notes = [];
    for (const n of rawNotes) {
      if (!n || typeof n !== "object") continue;
      const tMs = Math.max(0, Math.min(600_000, Math.round(Number(n.tMs) || 0)));
      const durMs = Math.max(40, Math.min(12_000, Math.round(Number(n.durMs) || 240)));
      const noteId = String(n.noteId || "").trim().slice(0, 24);
      if (!noteId) continue;
      const midi = Math.max(0, Math.min(127, Math.round(Number(n.midi) || 60)));
      const freq = Math.max(0, Math.min(4000, Math.round((Number(n.freq) || 0) * 100) / 100));
      notes.push({ tMs, durMs, noteId, midi, freq });
    }
    notes.sort((a, b) => a.tMs - b.tMs);
    if (notes.length > 0) {
      out.push({ trackIndex: out.length, name, instrument, notes });
    }
  }
  return out;
}

function formatBandChartSummary(row, user) {
  let tracks = [];
  try {
    tracks = JSON.parse(row.tracks_json || "[]");
  } catch {
    tracks = [];
  }
  return {
    id: row.id,
    title: row.title,
    bpm: row.bpm,
    durationMs: row.duration_ms,
    trackSummary: Array.isArray(tracks)
      ? tracks.map((t, idx) => ({
          trackIndex: Number.isInteger(t.trackIndex) ? t.trackIndex : idx,
          name: String(t.name || `声部 ${idx + 1}`),
          instrument: VALID_INSTRUMENTS.has(t.instrument) ? t.instrument : "piano",
          noteCount: Array.isArray(t.notes) ? t.notes.length : 0,
        }))
      : [],
    uploaderQq: row.uploader_qq,
    uploaderNickname: row.uploader_nickname,
    createdAt: row.created_at,
    canDelete: Boolean(user && (user.role === "admin" || row.uploader_qq === user.qq)),
  };
}

function loadBandChartRow(chartId) {
  if (!chartId) return null;
  const row = db.prepare("SELECT * FROM band_charts WHERE id = ?").get(chartId);
  if (!row) return null;
  let tracks = [];
  try {
    tracks = JSON.parse(row.tracks_json || "[]");
  } catch {
    tracks = [];
  }
  return {
    id: row.id,
    title: row.title,
    bpm: row.bpm,
    durationMs: row.duration_ms,
    tracks: Array.isArray(tracks) ? tracks : [],
    uploaderQq: row.uploader_qq,
    uploaderNickname: row.uploader_nickname,
    createdAt: row.created_at,
  };
}

function buildSlotsFromChart(chart) {
  return (chart?.tracks || []).slice(0, MAX_BAND_SLOTS).map((t, idx) => ({
    slotIndex: idx,
    trackIndex: Number.isInteger(t.trackIndex) ? t.trackIndex : idx,
    trackName: String(t.name || `声部 ${idx + 1}`),
    instrument: VALID_INSTRUMENTS.has(t.instrument) ? t.instrument : "piano",
    playerQq: null,
    playerNickname: "",
    ready: false,
  }));
}

function formatCassetteSummary(row, user) {
  let events = [];
  try {
    events = JSON.parse(row.events_json || "[]");
  } catch {
    events = [];
  }
  return {
    id: row.id,
    title: row.title,
    color: VALID_CASSETTE_COLORS.has(row.color) ? row.color : "classic_blue",
    authorQq: row.author_qq,
    authorNickname: row.author_nickname,
    authorCharName: row.author_char_name || "",
    roomKey: row.room_key || "",
    roomName: row.room_name || "",
    recorderKey: row.recorder_key || "",
    instrument: VALID_INSTRUMENTS.has(row.instrument) ? row.instrument : "piano",
    durationMs: row.duration_ms || 0,
    eventCount: Array.isArray(events) ? events.length : 0,
    chartId: row.chart_id || "",
    speed: Number(row.speed) || 1.0,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    canDelete: Boolean(user && (user.role === "admin" || row.author_qq === user.qq)),
  };
}

/** Discussion 03: In-memory room band lobbies (roomKey -> BandLobbyState) */
const bandRooms = new Map();

/** Discussion 04: Active room cassette deck playback states (recorderKey -> TapePlaybackState) */
const activeTapePlaybacks = new Map();

function releaseBandSlotsForQq(qq) {
  for (const [roomKey, lobby] of Array.from(bandRooms.entries())) {
    let changed = false;
    for (const slot of lobby.slots) {
      if (slot.playerQq === qq) {
        slot.playerQq = null;
        slot.playerNickname = "";
        slot.ready = false;
        changed = true;
      }
    }
    if (!changed) continue;
    const claimed = lobby.slots.filter((s) => s.playerQq);
    if (claimed.length === 0) {
      bandRooms.delete(roomKey);
      broadcast({ type: "band_state", roomKey, lobby: null });
    } else {
      if (lobby.hostQq === qq) {
        lobby.hostQq = claimed[0].playerQq;
        lobby.hostNickname = claimed[0].playerNickname;
      }
      broadcast({ type: "band_state", roomKey, lobby });
    }
  }
}

function releaseInstrumentForQq(qq) {
  const prev = playerInstruments.get(qq);
  if (!prev) return;
  playerInstruments.delete(qq);
  broadcast({
    type: "instrument_state",
    qq,
    instrument: null,
    roomKey: prev.roomKey,
    itemId: prev.itemId,
  });
}

function broadcast(payload, excludeQq = null) {
  const raw = JSON.stringify(payload);
  for (const [qq, client] of onlineClients.entries()) {
    if (excludeQq && qq === excludeQq) continue;
    if (client.ws.readyState === 1) {
      client.ws.send(raw);
    }
  }
}

function sanitizeNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : fallback;
}

// ============================================================================
// HTTP Server (Whitelist Auth + Exclusive Character Binding + Privacy Headers)
// ============================================================================
const server = http.createServer(async (req, res) => {
  setSecurityHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  try {
    if (pathname === "/robots.txt") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("User-agent: *\nDisallow: /\n");
      return;
    }

    if (pathname === "/api/health" && req.method === "GET") {
      sendJson(res, 200, {
        ok: true,
        phase: "phase-3",
        onlineCount: onlineClients.size,
        characterCount: characterCatalog.length,
      });
      return;
    }

    // Serve standalone web BBS shell & static assets (login wall enforced by API + page)
    if (!pathname.startsWith("/api/") && req.method === "GET") {
      if (tryServeBuiltBbsStatic(res, pathname)) return;
    }

    // Login: QQ + password (whitelist only, no registration)
    if (pathname === "/api/auth/login" && req.method === "POST") {
      const ip = getClientIp(req);
      const limit = checkRateLimit(ip);
      if (!limit.allowed) {
        sendJson(res, 429, {
          error: `登录尝试过于频繁，请 ${limit.waitSec} 秒后再试`,
        });
        return;
      }

      const body = await readJsonBody(req);
      const qq = String(body.qq || "").trim();
      const password = String(body.password || "");
      if (!qq || !password) {
        sendJson(res, 400, { error: "请输入 QQ 号和密码" });
        return;
      }

      const userRow = db
        .prepare(
          "SELECT qq, nickname, password_hash, role, bound_char_id, must_change_password FROM users WHERE qq = ?",
        )
        .get(qq);

      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        recordLoginFail(ip);
        sendJson(res, 401, { error: "账号不在白名单中或密码错误" });
        return;
      }

      clearLoginFail(ip);
      db.prepare("UPDATE users SET last_login_at = ? WHERE qq = ?").run(
        Date.now(),
        qq,
      );
      const session = createSession(db, qq);
      setAuthCookie(res, session.token);

      sendJson(res, 200, {
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          qq: userRow.qq,
          nickname: userRow.nickname,
          role: userRow.role,
          boundCharId: userRow.bound_char_id || null,
          mustChangePassword: Boolean(userRow.must_change_password),
        },
      });
      return;
    }

    // All routes below require valid login (Login Wall)
    const token = extractBearerToken(req, urlObj);
    const user = getUserByToken(db, token);
    if (!user) {
      sendJson(res, 401, { error: "未登录或登录已过期，请先登录" });
      return;
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
      setAuthCookie(res, "", 0);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/api/auth/verify-password" && req.method === "POST") {
      const body = await readJsonBody(req);
      const password = String(body.password || "");
      const row = db
        .prepare("SELECT password_hash FROM users WHERE qq = ?")
        .get(user.qq);
      if (!row || !verifyPassword(password, row.password_hash)) {
        sendJson(res, 400, { error: "当前密码不正确" });
        return;
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/api/auth/change-password" && req.method === "POST") {
      const body = await readJsonBody(req);
      const oldPassword = String(body.oldPassword || "");
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6 || newPassword.length > 64) {
        sendJson(res, 400, { error: "新密码长度需在 6–64 位之间" });
        return;
      }
      const row = db
        .prepare("SELECT password_hash FROM users WHERE qq = ?")
        .get(user.qq);
      if (!row || !verifyPassword(oldPassword, row.password_hash)) {
        sendJson(res, 400, { error: "当前密码不正确" });
        return;
      }
      db.prepare(
        "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE qq = ?",
      ).run(hashPassword(newPassword), user.qq);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/api/me" && req.method === "GET") {
      const baseChar = user.boundCharId ? characterById.get(user.boundCharId) || null : null;
      const character = mergeCharacterWithOverride(db, baseChar);
      sendJson(res, 200, {
        user,
        character,
        online: onlineClients.has(user.qq),
      });
      return;
    }

    // Contacts directory: all whitelisted members + real-time in-game online status + DM preview
    if (pathname === "/api/contacts" && req.method === "GET") {
      const rows = db
        .prepare("SELECT qq, nickname, role, bound_char_id, avatar_url FROM users ORDER BY created_at ASC")
        .all();

      const unreadRows = db
        .prepare(
          "SELECT from_qq, COUNT(*) AS cnt FROM direct_messages WHERE to_qq = ? AND read_at IS NULL GROUP BY from_qq",
        )
        .all(user.qq);
      const unreadMap = new Map(unreadRows.map((r) => [r.from_qq, r.cnt]));

      const lastMsgStmt = db.prepare(`
        SELECT from_qq, to_qq, content, images_json, created_at
        FROM direct_messages
        WHERE (from_qq = ? AND to_qq = ?) OR (from_qq = ? AND to_qq = ?)
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `);

      const overrideMap = loadCharacterOverrideMap(db);
      const contacts = rows.map((r) => {
        const baseCh = r.bound_char_id ? characterById.get(r.bound_char_id) || null : null;
        const ch = baseCh ? { ...baseCh, ...(overrideMap.get(baseCh.charId) || {}) } : null;
        const last = r.qq === user.qq ? null : lastMsgStmt.get(user.qq, r.qq, r.qq, user.qq);
        let lastPreview = last ? last.content : "";
        if (last && !lastPreview) {
          try {
            const imgs = JSON.parse(last.images_json || "[]");
            if (Array.isArray(imgs) && imgs.length > 0) lastPreview = "[图片]";
          } catch {
            // ignore
          }
        }
        const avatarUrl =
          (ch && ch.portraitUrl) ||
          r.avatar_url ||
          (ch ? `/assets/portraits/${ch.charId}.webp` : "");
        return {
          qq: r.qq,
          nickname: r.nickname,
          role: r.role,
          boundCharId: r.bound_char_id || null,
          avatarUrl,
          isMe: r.qq === user.qq,
          online: onlineClients.has(r.qq),
          unreadCount: unreadMap.get(r.qq) || 0,
          lastMessage: lastPreview,
          lastMessageAt: last ? last.created_at : 0,
          character: ch
            ? {
                charId: ch.charId,
                name: ch.name,
                alias: ch.alias,
                group: ch.group,
                className: ch.className || ch.group,
                club: ch.club || "（未明确）",
                heightCm: ch.heightCm,
              }
            : null,
        };
      });

      // Append enabled Campus NPCs as the "校友" (Alumni) read-only archive group
      const liveNpcs = buildLiveNpcSnapshots();
      for (const npc of liveNpcs) {
        const baseCh = characterById.get(npc.charId);
        if (!baseCh) continue;
        const ch = { ...baseCh, ...(overrideMap.get(npc.charId) || {}) };
        const avatarUrl = ch.portraitUrl || `/assets/portraits/${ch.charId}.webp`;
        contacts.push({
          qq: npc.npcId,
          nickname: npc.displayName,
          role: "member",
          boundCharId: npc.charId,
          avatarUrl,
          isMe: false,
          isNpc: true,
          npcSpotLabel: npc.spotLabel,
          online: true,
          unreadCount: 0,
          lastMessage: `当前在 ${npc.spotLabel}`,
          lastMessageAt: 0,
          character: {
            charId: ch.charId,
            name: ch.name,
            alias: ch.alias,
            group: ch.group,
            className: ch.className || ch.group,
            club: ch.club || "（未明确）",
            heightCm: ch.heightCm,
          },
        });
      }

      sendJson(res, 200, { contacts });
      return;
    }

    // Self-service profile & portrait editor (normal users can edit their own dossier & photo)
    if (pathname === "/api/me/profile" && req.method === "PUT") {
      const body = await readJsonBody(req, 128 * 1024);
      const curRow = db
        .prepare("SELECT qq, nickname, bound_char_id, avatar_url FROM users WHERE qq = ?")
        .get(user.qq);
      if (!curRow) {
        sendJson(res, 404, { error: "账号不存在" });
        return;
      }

      let nextNickname = curRow.nickname;
      if (body.nickname !== undefined) {
        const trimmed = String(body.nickname || "").trim();
        if (!trimmed || trimmed.length > 24) {
          sendJson(res, 400, { error: "昵称长度需为 1–24 个字符" });
          return;
        }
        nextNickname = trimmed;
      }

      const validatePortraitUrl = (raw) => {
        const u = String(raw || "").trim();
        if (!u) return "";
        if (/^\/api\/images\/[0-9a-f-]{32,40}\.(png|jpg|webp|gif)$/i.test(u)) return u;
        if (/^\/assets\/portraits\/[a-zA-Z0-9_.-]+\.(png|jpg|webp)$/i.test(u)) return u;
        return null;
      };

      let nextAvatarUrl = curRow.avatar_url || "";
      let portraitPatch;
      if (body.portraitUrl !== undefined) {
        const validated = validatePortraitUrl(body.portraitUrl);
        if (validated === null) {
          sendJson(res, 400, { error: "无效的档案照片路径" });
          return;
        }
        nextAvatarUrl = validated;
        portraitPatch = validated;
      }

      db.prepare("UPDATE users SET nickname = ?, avatar_url = ? WHERE qq = ?").run(
        nextNickname,
        nextAvatarUrl,
        user.qq,
      );

      if (curRow.bound_char_id) {
        const ov = body.characterOverride && typeof body.characterOverride === "object"
          ? body.characterOverride
          : {};
        const patch = {};
        if (typeof ov.name === "string" && ov.name.trim()) patch.name = ov.name.trim().slice(0, 32);
        if (typeof ov.alias === "string") patch.alias = ov.alias.trim().slice(0, 48);
        if (typeof ov.className === "string") patch.className = ov.className.trim().slice(0, 32);
        if (typeof ov.club === "string") patch.club = ov.club.trim().slice(0, 48);
        if (ov.heightCm !== undefined && Number.isFinite(Number(ov.heightCm))) {
          patch.heightCm = Math.max(100, Math.min(220, Math.round(Number(ov.heightCm))));
        }
        if (typeof ov.birthday === "string") patch.birthday = ov.birthday.trim().slice(0, 32);
        if (typeof ov.hairColor === "string") patch.hairColor = ov.hairColor.trim().slice(0, 32);
        if (typeof ov.eyeColor === "string") patch.eyeColor = ov.eyeColor.trim().slice(0, 32);
        if (Array.isArray(ov.traits)) {
          patch.traits = ov.traits
            .map((t) => String(t || "").trim())
            .filter(Boolean)
            .slice(0, 12);
        }
        if (typeof ov.bio === "string") patch.bio = ov.bio.trim().slice(0, 2000);
        if (portraitPatch !== undefined) {
          patch.portraitUrl = portraitPatch || `/assets/portraits/${curRow.bound_char_id}.webp`;
        }
        if (Object.keys(patch).length > 0) {
          saveCharacterOverride(db, curRow.bound_char_id, patch);
        }
      }

      const live = onlineClients.get(user.qq);
      if (live && nextNickname !== curRow.nickname) {
        live.player.nickname = nextNickname;
        broadcast({ type: "player_profile", qq: user.qq, nickname: nextNickname });
      }

      const baseCh = curRow.bound_char_id ? characterById.get(curRow.bound_char_id) || null : null;
      const mergedCh = mergeCharacterWithOverride(db, baseCh);
      sendJson(res, 200, {
        ok: true,
        user: { ...user, nickname: nextNickname },
        character: mergedCh,
      });
      return;
    }

    // View any user's or Alumni NPC's full profile dossier
    const userProfileMatch = pathname.match(/^\/api\/users\/([^/]+)\/profile$/);
    if (userProfileMatch && req.method === "GET") {
      const targetQq = decodeURIComponent(userProfileMatch[1]);
      if (targetQq.startsWith("npc:")) {
        const charId = targetQq.slice(4);
        const npcRow = db.prepare("SELECT * FROM campus_npcs WHERE char_id = ?").get(charId);
        const baseCh = characterById.get(charId) || null;
        if (!npcRow || !baseCh) {
          sendJson(res, 404, { error: "校友档案不存在" });
          return;
        }
        const npc = parseNpcRow(npcRow);
        const ch = mergeCharacterWithOverride(db, baseCh);
        const live = buildLiveNpcSnapshots().find((x) => x.charId === charId);
        sendJson(res, 200, {
          profile: {
            qq: targetQq,
            nickname: npc.displayName,
            role: "member",
            boundCharId: charId,
            isMe: false,
            isNpc: true,
            npcSpotLabel: live?.spotLabel || "",
            online: npc.enabled,
            character: ch,
          },
        });
        return;
      }
      const targetRow = db
        .prepare("SELECT qq, nickname, role, bound_char_id FROM users WHERE qq = ?")
        .get(targetQq);
      if (!targetRow) {
        sendJson(res, 404, { error: "用户不存在" });
        return;
      }
      const baseCh = targetRow.bound_char_id
        ? characterById.get(targetRow.bound_char_id) || null
        : null;
      const ch = mergeCharacterWithOverride(db, baseCh);
      sendJson(res, 200, {
        profile: {
          qq: targetRow.qq,
          nickname: targetRow.nickname,
          role: targetRow.role,
          boundCharId: targetRow.bound_char_id || null,
          isMe: targetRow.qq === user.qq,
          online: onlineClients.has(targetRow.qq),
          character: ch,
        },
      });
      return;
    }

    // Direct Messages (Private Chat) between whitelisted members
    const dmMatch = pathname.match(/^\/api\/dm\/([^/]+)$/);
    if (dmMatch) {
      const peerQq = decodeURIComponent(dmMatch[1]);
      if (peerQq === user.qq) {
        sendJson(res, 400, { error: "不能给自己发送私聊消息" });
        return;
      }
      const peerRow = db
        .prepare("SELECT qq, nickname, bound_char_id FROM users WHERE qq = ?")
        .get(peerQq);
      if (!peerRow) {
        sendJson(res, 404, { error: "目标用户不存在" });
        return;
      }

      if (req.method === "GET") {
        const now = Date.now();
        db.prepare(
          "UPDATE direct_messages SET read_at = ? WHERE from_qq = ? AND to_qq = ? AND read_at IS NULL",
        ).run(now, peerQq, user.qq);

        const rows = db
          .prepare(
            `
            SELECT id, from_qq, to_qq, content, images_json, created_at, read_at
            FROM direct_messages
            WHERE (from_qq = ? AND to_qq = ?) OR (from_qq = ? AND to_qq = ?)
            ORDER BY created_at DESC, id DESC
            LIMIT 100
          `,
          )
          .all(user.qq, peerQq, peerQq, user.qq)
          .reverse();

        sendJson(res, 200, {
          peer: {
            qq: peerRow.qq,
            nickname: peerRow.nickname,
            boundCharId: peerRow.bound_char_id || null,
            online: onlineClients.has(peerRow.qq),
          },
          messages: rows.map((r) => {
            let images = [];
            try {
              const parsed = JSON.parse(r.images_json || "[]");
              if (Array.isArray(parsed)) images = parsed;
            } catch {
              images = [];
            }
            return {
              id: r.id,
              fromQq: r.from_qq,
              toQq: r.to_qq,
              content: r.content,
              images,
              createdAt: r.created_at,
              readAt: r.read_at || null,
            };
          }),
        });
        return;
      }

      if (req.method === "POST") {
        const body = await readJsonBody(req, 64 * 1024);
        const content = String(body.content || "").trim();
        const rawImages = Array.isArray(body.images) ? body.images : [];
        const images = [];
        for (const item of rawImages) {
          const u = String(item || "").trim();
          if (/^\/api\/images\/[0-9a-f-]{32,40}\.(png|jpg|webp|gif)$/i.test(u) && !images.includes(u)) {
            images.push(u);
          }
          if (images.length >= 4) break;
        }
        if (content.length === 0 && images.length === 0) {
          sendJson(res, 400, { error: "请输入消息内容或选择图片" });
          return;
        }
        if (content.length > 2000) {
          sendJson(res, 400, { error: "消息长度不能超过 2000 个字符" });
          return;
        }
        const now = Date.now();
        const resIns = db
          .prepare(
            "INSERT INTO direct_messages (from_qq, to_qq, content, images_json, created_at) VALUES (?, ?, ?, ?, ?)",
          )
          .run(user.qq, peerQq, content, JSON.stringify(images), now);

        const message = {
          id: Number(resIns.lastInsertRowid),
          fromQq: user.qq,
          fromNickname: user.nickname,
          toQq: peerQq,
          content,
          images,
          createdAt: now,
          readAt: null,
        };

        // Push real-time notification if recipient is currently online in-game
        const livePeer = onlineClients.get(peerQq);
        if (livePeer && livePeer.ws.readyState === 1) {
          livePeer.ws.send(JSON.stringify({ type: "dm", message }));
        }

        sendJson(res, 201, { ok: true, message });
        return;
      }
    }

    // VR Campus Client Resources (external download links for Windows / Android)
    if (pathname === "/api/resources" && req.method === "GET") {
      const version = process.env.CLIENT_VERSION || "v0.3.0";
      sendJson(res, 200, {
        version,
        updatedAt: process.env.CLIENT_UPDATED_AT || "2026-12-20",
        platforms: [
          {
            id: "windows",
            name: "Windows 客户端",
            arch: "x64 · 桌面端 (.exe)",
            size: "约 23 MB",
            url: process.env.CLIENT_DOWNLOAD_WIN_URL || "",
            filename: `chitosei-campus-${version}-win-x64.exe`,
          },
          {
            id: "android",
            name: "Android 客户端",
            arch: "ARM64 · 移动端 (.apk)",
            size: "约 32 MB",
            url: process.env.CLIENT_DOWNLOAD_ANDROID_URL || "",
            filename: `chitosei-campus-${version}-android.apk`,
          },
        ],
      });
      return;
    }

    // Update display nickname
    if (pathname === "/api/me/nickname" && req.method === "POST") {
      const body = await readJsonBody(req);
      const nickname = String(body.nickname || "").trim();
      if (nickname.length < 1 || nickname.length > 16) {
        sendJson(res, 400, { error: "昵称长度需为 1–16 个字符" });
        return;
      }
      db.prepare("UPDATE users SET nickname = ? WHERE qq = ?").run(
        nickname,
        user.qq,
      );
      const live = onlineClients.get(user.qq);
      if (live) {
        live.player.nickname = nickname;
        broadcast({ type: "player_profile", qq: user.qq, nickname });
      }
      sendJson(res, 200, { ok: true, nickname });
      return;
    }

    // List all 44 characters with exclusive claim status
    if (pathname === "/api/characters" && req.method === "GET") {
      const claimedRows = db
        .prepare(
          "SELECT qq, nickname, bound_char_id FROM users WHERE bound_char_id IS NOT NULL",
        )
        .all();
      const claimMap = new Map(
        claimedRows.map((r) => [
          r.bound_char_id,
          { qq: r.qq, nickname: r.nickname, isMe: r.qq === user.qq },
        ]),
      );

      const overrideMap = loadCharacterOverrideMap(db);
      const list = characterCatalog.map((c) => ({
        ...c,
        ...(overrideMap.get(c.charId) || {}),
        claimedBy: claimMap.get(c.charId) || null,
      }));
      sendJson(res, 200, {
        myBoundCharId: user.boundCharId,
        characters: list,
      });
      return;
    }

    // Claim an exclusive character (one per user, prevents duplicate avatars)
    if (pathname === "/api/characters/claim" && req.method === "POST") {
      const body = await readJsonBody(req);
      const charId = String(body.charId || "").trim();
      if (!characterById.has(charId)) {
        sendJson(res, 400, { error: "无效的角色 ID" });
        return;
      }
      if (user.boundCharId && user.boundCharId !== charId) {
        sendJson(res, 409, {
          error: `你已绑定专属角色（${user.boundCharId}），如需更换请联系管理员解绑`,
        });
        return;
      }
      const existing = db
        .prepare("SELECT qq, nickname FROM users WHERE bound_char_id = ?")
        .get(charId);
      if (existing && existing.qq !== user.qq) {
        sendJson(res, 409, {
          error: `该角色已被「${existing.nickname}」认领，请选择其他角色`,
        });
        return;
      }

      try {
        db.prepare("UPDATE users SET bound_char_id = ? WHERE qq = ?").run(
          charId,
          user.qq,
        );
      } catch {
        sendJson(res, 409, { error: "该角色刚刚已被其他好友认领，请重新选择" });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        boundCharId: charId,
        character: characterById.get(charId),
      });
      return;
    }

    // ==================== Campus Radio (Cloudflare R2 Album + Dynamic Track Management) ====================
    if (pathname === "/api/radio/tracks" && req.method === "GET") {
      sendJson(res, 200, {
        tracks: customRadioTracks,
        r2PublicUrl: RADIO_R2_PUBLIC_URL,
        r2ManifestConfigured: Boolean(RADIO_MANIFEST_URL || RADIO_R2_PUBLIC_URL),
      });
      return;
    }

    if (pathname === "/api/admin/radio/tracks" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可管理放送室 R2 曲库" });
        return;
      }
      const body = await readJsonBody(req);
      const track = normalizeCustomRadioTrack(body, customRadioTracks.length);
      if (!track) {
        sendJson(res, 400, { error: "请提供有效的 R2 音频直链（https://...）或相对对象路径" });
        return;
      }
      const existIdx = customRadioTracks.findIndex((t) => t.id === track.id);
      if (existIdx >= 0) customRadioTracks[existIdx] = track;
      else customRadioTracks.push(track);
      saveWorldKv("radio_custom_tracks", customRadioTracks);
      broadcast({ type: "radio_tracks_updated", tracks: customRadioTracks });
      sendJson(res, 200, { ok: true, track, tracks: customRadioTracks });
      return;
    }

    const adminRadioDelMatch = pathname.match(/^\/api\/admin\/radio\/tracks\/([^/]+)$/);
    if (adminRadioDelMatch && req.method === "DELETE") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可删除放送室曲目" });
        return;
      }
      const tid = decodeURIComponent(adminRadioDelMatch[1]);
      customRadioTracks = customRadioTracks.filter((t) => t.id !== tid);
      saveWorldKv("radio_custom_tracks", customRadioTracks);
      broadcast({ type: "radio_tracks_updated", tracks: customRadioTracks });
      sendJson(res, 200, { ok: true, tracks: customRadioTracks });
      return;
    }

    if (pathname === "/api/admin/radio/sync-r2" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可同步 R2 歌单" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const tracks = await syncRadioTracksFromR2Manifest(body?.manifestUrl || "");
        sendJson(res, 200, { ok: true, count: tracks.length, tracks });
      } catch (err) {
        sendJson(res, 400, { error: err?.message || "同步 R2 歌单失败" });
      }
      return;
    }

    // Admin endpoint: unbind a user's character or add whitelist user
    if (pathname === "/api/admin/whitelist" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可操作白名单" });
        return;
      }
      const body = await readJsonBody(req);
      const qq = String(body.qq || "").trim();
      const nickname = String(body.nickname || `同学${qq}`).trim();
      const password = String(body.password || `chitosei${qq}`);
      if (!qq) {
        sendJson(res, 400, { error: "QQ 号不能为空" });
        return;
      }
      db.prepare(
        `
        INSERT INTO users (qq, nickname, password_hash, role, must_change_password, created_at)
        VALUES (?, ?, ?, 'member', 1, ?)
        ON CONFLICT(qq) DO UPDATE SET nickname = excluded.nickname
      `,
      ).run(qq, nickname, hashPassword(password), Date.now());
      sendJson(res, 200, { ok: true, qq, nickname });
      return;
    }

    // Admin endpoint: assign a pre-allocated character to a user
    if (pathname === "/api/admin/assign-character" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可分配角色" });
        return;
      }
      const body = await readJsonBody(req);
      const targetQq = String(body.qq || "").trim();
      const charId = String(body.charId || "").trim();
      if (!characterById.has(charId)) {
        sendJson(res, 400, { error: "无效的角色 ID" });
        return;
      }
      db.prepare("UPDATE users SET bound_char_id = NULL WHERE bound_char_id = ?").run(charId);
      db.prepare("UPDATE users SET bound_char_id = ? WHERE qq = ?").run(charId, targetQq);
      sendJson(res, 200, { ok: true, qq: targetQq, boundCharId: charId });
      return;
    }

    if (pathname === "/api/admin/unbind-character" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可解绑角色" });
        return;
      }
      const body = await readJsonBody(req);
      const targetQq = String(body.qq || "").trim();
      db.prepare("UPDATE users SET bound_char_id = NULL WHERE qq = ?").run(
        targetQq,
      );
      sendJson(res, 200, { ok: true, qq: targetQq });
      return;
    }

    // ==================== Admin Console APIs (role === 'admin' ONLY) ====================
    if (pathname === "/api/admin/users" && req.method === "GET") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可访问控制台" });
        return;
      }
      const overrideMap = loadCharacterOverrideMap(db);
      const rows = db
        .prepare(
          "SELECT qq, nickname, role, bound_char_id, must_change_password, created_at, last_login_at FROM users ORDER BY role = 'admin' DESC, created_at ASC",
        )
        .all();
      const users = rows.map((r) => {
        const baseCh = r.bound_char_id ? characterById.get(r.bound_char_id) || null : null;
        const ch = baseCh ? { ...baseCh, ...(overrideMap.get(baseCh.charId) || {}) } : null;
        return {
          qq: r.qq,
          nickname: r.nickname,
          role: r.role,
          boundCharId: r.bound_char_id || null,
          mustChangePassword: Boolean(r.must_change_password),
          createdAt: r.created_at,
          lastLoginAt: r.last_login_at || null,
          online: onlineClients.has(r.qq),
          isMe: r.qq === user.qq,
          character: ch,
        };
      });
      const characters = characterCatalog.map((c) => ({
        ...c,
        ...(overrideMap.get(c.charId) || {}),
      }));
      sendJson(res, 200, { users, characters });
      return;
    }

    if (pathname === "/api/admin/users" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可新增账户" });
        return;
      }
      const body = await readJsonBody(req);
      const qq = String(body.qq || "").trim();
      const nickname = String(body.nickname || "").trim();
      const password = String(body.password || "");
      const role = body.role === "admin" ? "admin" : "member";
      const boundCharId = body.boundCharId ? String(body.boundCharId).trim() : null;

      if (!qq || qq.length > 32) {
        sendJson(res, 400, { error: "请输入有效的账号 / QQ 号" });
        return;
      }
      if (!nickname || nickname.length > 24) {
        sendJson(res, 400, { error: "昵称长度需为 1–24 个字符" });
        return;
      }
      if (password.length < 6 || password.length > 64) {
        sendJson(res, 400, { error: "密码长度需在 6–64 位之间" });
        return;
      }
      const exists = db.prepare("SELECT qq FROM users WHERE qq = ?").get(qq);
      if (exists) {
        sendJson(res, 409, { error: `账号 ${qq} 已存在` });
        return;
      }
      if (boundCharId) {
        if (!characterById.has(boundCharId)) {
          sendJson(res, 400, { error: "无效的角色 ID" });
          return;
        }
        const holder = db
          .prepare("SELECT qq, nickname FROM users WHERE bound_char_id = ?")
          .get(boundCharId);
        if (holder) {
          sendJson(res, 409, { error: `该角色已分配给 ${holder.nickname} (${holder.qq})` });
          return;
        }
      }

      db.prepare(
        `
        INSERT INTO users (qq, nickname, password_hash, role, bound_char_id, must_change_password, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `,
      ).run(qq, nickname, hashPassword(password), role, boundCharId, Date.now());

      sendJson(res, 201, { ok: true, qq });
      return;
    }

    const adminUserPwMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/password$/);
    if (adminUserPwMatch && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可修改他人密码" });
        return;
      }
      const targetQq = decodeURIComponent(adminUserPwMatch[1]);
      const target = db.prepare("SELECT qq FROM users WHERE qq = ?").get(targetQq);
      if (!target) {
        sendJson(res, 404, { error: "目标账号不存在" });
        return;
      }
      const body = await readJsonBody(req);
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6 || newPassword.length > 64) {
        sendJson(res, 400, { error: "新密码长度需在 6–64 位之间" });
        return;
      }
      db.prepare(
        "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE qq = ?",
      ).run(hashPassword(newPassword), targetQq);
      sendJson(res, 200, { ok: true, qq: targetQq });
      return;
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch && req.method === "PUT") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可修改用户档案" });
        return;
      }
      const targetQq = decodeURIComponent(adminUserMatch[1]);
      const existing = db
        .prepare("SELECT qq, nickname, role, bound_char_id FROM users WHERE qq = ?")
        .get(targetQq);
      if (!existing) {
        sendJson(res, 404, { error: "目标账号不存在" });
        return;
      }

      const body = await readJsonBody(req, 128 * 1024);
      const nextNickname =
        body.nickname !== undefined ? String(body.nickname).trim() : existing.nickname;
      if (!nextNickname || nextNickname.length > 24) {
        sendJson(res, 400, { error: "昵称长度需为 1–24 个字符" });
        return;
      }
      const nextRole =
        body.role !== undefined
          ? body.role === "admin"
            ? "admin"
            : "member"
          : existing.role;
      if (targetQq === user.qq && nextRole !== "admin") {
        sendJson(res, 400, { error: "不能取消当前登录管理员自身的管理员权限" });
        return;
      }

      let nextCharId = existing.bound_char_id || null;
      if (body.boundCharId !== undefined) {
        const rawCid = String(body.boundCharId || "").trim();
        if (!rawCid) {
          nextCharId = null;
        } else {
          if (!characterById.has(rawCid)) {
            sendJson(res, 400, { error: "无效的角色 ID" });
            return;
          }
          // Release character from previous holder if reassigning
          db.prepare("UPDATE users SET bound_char_id = NULL WHERE bound_char_id = ? AND qq != ?").run(
            rawCid,
            targetQq,
          );
          nextCharId = rawCid;
        }
      }

      db.prepare(
        "UPDATE users SET nickname = ?, role = ?, bound_char_id = ? WHERE qq = ?",
      ).run(nextNickname, nextRole, nextCharId, targetQq);

      // Persist character dossier field overrides if provided
      if (nextCharId && body.characterOverride && typeof body.characterOverride === "object") {
        const ov = body.characterOverride;
        const patch = {};
        if (typeof ov.name === "string" && ov.name.trim()) patch.name = ov.name.trim().slice(0, 32);
        if (typeof ov.alias === "string") patch.alias = ov.alias.trim().slice(0, 48);
        if (typeof ov.className === "string") patch.className = ov.className.trim().slice(0, 32);
        if (typeof ov.club === "string") patch.club = ov.club.trim().slice(0, 48);
        if (ov.heightCm !== undefined && Number.isFinite(Number(ov.heightCm))) {
          patch.heightCm = Math.max(100, Math.min(220, Math.round(Number(ov.heightCm))));
        }
        if (typeof ov.birthday === "string") patch.birthday = ov.birthday.trim().slice(0, 32);
        if (typeof ov.hairColor === "string") patch.hairColor = ov.hairColor.trim().slice(0, 32);
        if (typeof ov.eyeColor === "string") patch.eyeColor = ov.eyeColor.trim().slice(0, 32);
        if (Array.isArray(ov.traits)) {
          patch.traits = ov.traits
            .map((t) => String(t || "").trim())
            .filter(Boolean)
            .slice(0, 12);
        }
        if (typeof ov.bio === "string") patch.bio = ov.bio.trim().slice(0, 2000);
        if (Object.keys(patch).length > 0) {
          saveCharacterOverride(db, nextCharId, patch);
        }
      }

      const live = onlineClients.get(targetQq);
      if (live) {
        live.player.nickname = nextNickname;
        broadcast({ type: "player_profile", qq: targetQq, nickname: nextNickname });
      }

      sendJson(res, 200, { ok: true, qq: targetQq });
      return;
    }

    if (adminUserMatch && req.method === "DELETE") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可删除账户" });
        return;
      }
      const targetQq = decodeURIComponent(adminUserMatch[1]);
      if (targetQq === user.qq) {
        sendJson(res, 400, { error: "不能删除当前正在登录的管理员账号" });
        return;
      }
      const existing = db.prepare("SELECT qq FROM users WHERE qq = ?").get(targetQq);
      if (!existing) {
        sendJson(res, 404, { error: "目标账号不存在" });
        return;
      }

      const live = onlineClients.get(targetQq);
      if (live) {
        try {
          live.ws.send(JSON.stringify({ type: "kicked", reason: "账号已被管理员移除" }));
          live.ws.close(4003, "Account deleted");
        } catch {
          // ignore
        }
        onlineClients.delete(targetQq);
        broadcast({ type: "player_leave", qq: targetQq });
      }

      db.prepare("DELETE FROM users WHERE qq = ?").run(targetQq);
      sendJson(res, 200, { ok: true, qq: targetQq });
      return;
    }

    // ==================== Discussion 01: Admin Campus NPC Management APIs ====================
    if (pathname === "/api/admin/npcs" && req.method === "GET") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可管理校园 NPC" });
        return;
      }
      const overrideMap = loadCharacterOverrideMap(db);
      const rows = db.prepare("SELECT * FROM campus_npcs ORDER BY created_at ASC").all();
      const boundRows = db.prepare("SELECT bound_char_id, nickname FROM users WHERE bound_char_id IS NOT NULL").all();
      const boundByChar = new Map(boundRows.map((r) => [r.bound_char_id, r.nickname]));
      const npcs = rows.map((r) => {
        const parsed = parseNpcRow(r);
        const baseCh = characterById.get(parsed.charId) || null;
        return {
          ...parsed,
          character: baseCh ? { ...baseCh, ...(overrideMap.get(parsed.charId) || {}) } : null,
        };
      });
      const characters = characterCatalog.map((c) => ({
        ...c,
        ...(overrideMap.get(c.charId) || {}),
        boundByNickname: boundByChar.get(c.charId) || null,
      }));
      sendJson(res, 200, { npcs, spots: NPC_SPOT_PRESETS, characters });
      return;
    }

    if (pathname === "/api/admin/npcs" && req.method === "POST") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可添加校园 NPC" });
        return;
      }
      const body = await readJsonBody(req, 64 * 1024);
      const charId = String(body.charId || "").trim();
      if (!characterById.has(charId)) {
        sendJson(res, 400, { error: "无效的角色模型 ID" });
        return;
      }
      const boundHolder = db.prepare("SELECT nickname FROM users WHERE bound_char_id = ?").get(charId);
      if (boundHolder) {
        sendJson(res, 409, { error: `该角色已绑定给成员「${boundHolder.nickname}」，无法同时设为 NPC` });
        return;
      }
      const baseCh = mergeCharacterWithOverride(db, characterById.get(charId));
      const displayName = String(body.displayName || baseCh?.alias || baseCh?.name || charId).trim().slice(0, 24);
      const enabled = body.enabled !== false ? 1 : 0;
      const schedule = Array.isArray(body.schedule) && body.schedule.length === 4
        ? body.schedule.map((id, i) => (NPC_SPOT_BY_ID.has(id) ? id : DEFAULT_NPC_SCHEDULE[i]))
        : [...DEFAULT_NPC_SCHEDULE];
      const dialogues = Array.isArray(body.dialogues)
        ? body.dialogues.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 12)
        : [...DEFAULT_NPC_DIALOGUES];
      const defaultExpr = VALID_EXPRESSIONS.has(body.defaultExpr) ? body.defaultExpr : "Smile";
      const now = Date.now();

      db.prepare(
        `
        INSERT INTO campus_npcs (char_id, display_name, enabled, schedule_json, dialogues_json, default_expr, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(char_id) DO UPDATE SET
          display_name = excluded.display_name,
          enabled = excluded.enabled,
          schedule_json = excluded.schedule_json,
          dialogues_json = excluded.dialogues_json,
          default_expr = excluded.default_expr,
          updated_at = excluded.updated_at
      `,
      ).run(
        charId,
        displayName,
        enabled,
        JSON.stringify(schedule),
        JSON.stringify(dialogues.length > 0 ? dialogues : DEFAULT_NPC_DIALOGUES),
        defaultExpr,
        now,
        now,
      );

      broadcast({ type: "npcs_updated", npcs: buildLiveNpcSnapshots() });
      sendJson(res, 200, { ok: true, charId });
      return;
    }

    const adminNpcDelMatch = pathname.match(/^\/api\/admin\/npcs\/([^/]+)$/);
    if (adminNpcDelMatch && req.method === "DELETE") {
      if (user.role !== "admin") {
        sendJson(res, 403, { error: "仅管理员可移除校园 NPC" });
        return;
      }
      const charId = decodeURIComponent(adminNpcDelMatch[1]);
      db.prepare("DELETE FROM campus_npcs WHERE char_id = ?").run(charId);
      broadcast({ type: "npcs_updated", npcs: buildLiveNpcSnapshots() });
      sendJson(res, 200, { ok: true, charId });
      return;
    }

    // ==================== Discussion 05: Guestbook Archive & Room Entry Counts APIs ====================
    if (pathname === "/api/archives/guestbooks" && req.method === "GET") {
      const roomKey = (urlObj.searchParams.get("roomKey") || "").trim();
      const activeOnly = urlObj.searchParams.get("activeOnly") === "1";

      const where = [];
      const params = [];
      if (roomKey) {
        where.push("room_key = ?");
        params.push(roomKey);
      }
      if (activeOnly) {
        where.push("restored_at IS NULL");
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const rows = db
        .prepare(`SELECT * FROM guestbook_archives ${whereSql} ORDER BY archived_at DESC LIMIT 200`)
        .all(...params);

      const latestStmt = db.prepare(
        "SELECT author_nickname, text, created_at FROM guestbook_entries WHERE book_key = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      );
      const countStmt = db.prepare(
        "SELECT COUNT(*) AS cnt FROM guestbook_entries WHERE book_key = ?",
      );

      const archives = rows
        .map((r) => {
          const cntRow = countStmt.get(r.book_key);
          const count = cntRow ? cntRow.cnt : r.entry_count;
          const latest = latestStmt.get(r.book_key);
          return {
            bookKey: r.book_key,
            roomKey: r.room_key,
            roomName: r.room_name,
            itemId: r.item_id,
            entryCount: count,
            archivedBy: r.archived_by || "",
            archivedAt: r.archived_at,
            restoredAt: r.restored_at || null,
            latestAuthor: latest?.author_nickname || "",
            latestSnippet: (latest?.text || "").trim().slice(0, 60) || "（涂鸦留言）",
            latestEntryAt: latest?.created_at || r.archived_at,
          };
        })
        .filter((a) => a.entryCount > 0);

      sendJson(res, 200, { archives });
      return;
    }

    const roomBookCountsMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/book-entry-counts$/);
    if (roomBookCountsMatch && req.method === "GET") {
      const roomKey = decodeURIComponent(roomBookCountsMatch[1]).trim();
      const prefix = `${roomKey}:`;
      const rows = db
        .prepare(
          "SELECT book_key, COUNT(*) AS cnt FROM guestbook_entries WHERE book_key LIKE ? GROUP BY book_key",
        )
        .all(`${prefix}%`);
      const counts = {};
      for (const r of rows) {
        if (typeof r.book_key === "string" && r.book_key.startsWith(prefix)) {
          counts[r.book_key.slice(prefix.length)] = r.cnt;
        }
      }
      sendJson(res, 200, { roomKey, counts });
      return;
    }

    // Phase 3: Desktop Book Guestbook REST APIs (persistent history per book item)
    const guestbookMatch = pathname.match(/^\/api\/guestbooks\/([^/]+)$/);
    if (guestbookMatch && req.method === "GET") {
      const bookKey = decodeURIComponent(guestbookMatch[1]).trim().slice(0, 128);
      if (!bookKey) {
        sendJson(res, 400, { error: "无效的留言本标识" });
        return;
      }
      const rows = db
        .prepare(
          `
          SELECT id, book_key, room_key, author_qq, author_nickname, author_char_name,
                 text, strokes_json, created_at
          FROM guestbook_entries
          WHERE book_key = ?
          ORDER BY created_at ASC, id ASC
          LIMIT 200
        `,
        )
        .all(bookKey);
      const entries = rows.map((r) => {
        let strokes = [];
        try {
          strokes = JSON.parse(r.strokes_json || "[]");
        } catch {
          strokes = [];
        }
        return {
          id: r.id,
          bookKey: r.book_key,
          roomKey: r.room_key || "",
          authorQq: r.author_qq,
          authorNickname: r.author_nickname,
          authorCharName: r.author_char_name || "",
          text: r.text || "",
          strokes: Array.isArray(strokes) ? strokes : [],
          createdAt: r.created_at,
        };
      });
      sendJson(res, 200, { bookKey, entries });
      return;
    }

    if (guestbookMatch && req.method === "POST") {
      const bookKey = decodeURIComponent(guestbookMatch[1]).trim().slice(0, 128);
      if (!bookKey) {
        sendJson(res, 400, { error: "无效的留言本标识" });
        return;
      }
      const body = await readJsonBody(req, 512 * 1024);
      const roomKey = String(body.roomKey || "").trim().slice(0, 64);
      const text = String(body.text || "").slice(0, 1000);
      const strokes = sanitizeDrawingStrokes(body.strokes, 160, 240);
      if (!text.trim() && strokes.length === 0) {
        sendJson(res, 400, { error: "请先在左侧写点文字或在右侧涂鸦后再保存" });
        return;
      }
      const baseCh = user.boundCharId ? characterById.get(user.boundCharId) : null;
      const mergedCh = baseCh ? mergeCharacterWithOverride(db, baseCh) : null;
      const charName = mergedCh?.name || "";
      const now = Date.now();
      const info = db
        .prepare(
          `
          INSERT INTO guestbook_entries (
            book_key, room_key, author_qq, author_nickname, author_char_name,
            text, strokes_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        )
        .run(
          bookKey,
          roomKey,
          user.qq,
          user.nickname,
          charName,
          text,
          JSON.stringify(strokes),
          now,
        );
      const entry = {
        id: Number(info.lastInsertRowid),
        bookKey,
        roomKey,
        authorQq: user.qq,
        authorNickname: user.nickname,
        authorCharName: charName,
        text,
        strokes,
        createdAt: now,
      };
      broadcast({ type: "guestbook_update", bookKey, entry });
      sendJson(res, 201, { ok: true, entry });
      return;
    }

    // ==================== Discussion 03: Shared MIDI Band Chart Library ====================
    if (pathname === "/api/band/charts" && req.method === "GET") {
      const rows = db
        .prepare("SELECT * FROM band_charts ORDER BY created_at DESC")
        .all();
      const charts = rows.map((r) => formatBandChartSummary(r, user));
      sendJson(res, 200, { charts });
      return;
    }

    if (pathname === "/api/band/charts" && req.method === "POST") {
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const title = String(body.title || "").trim().slice(0, 64);
      if (!title) {
        sendJson(res, 400, { error: "请填写曲谱标题" });
        return;
      }
      const bpm = Math.max(40, Math.min(260, Math.round(Number(body.bpm) || 120)));
      const tracks = sanitizeBandChartTracks(body.tracks);
      if (tracks.length === 0) {
        sendJson(res, 400, { error: "曲谱中未找到有效音符轨道" });
        return;
      }
      let maxT = 0;
      for (const tr of tracks) {
        for (const n of tr.notes) {
          if (n.tMs + n.durMs > maxT) maxT = n.tMs + n.durMs;
        }
      }
      const durationMs = Math.max(maxT, Math.min(600_000, Math.round(Number(body.durationMs) || maxT)));
      const id = `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const now = Date.now();
      db.prepare(`
        INSERT INTO band_charts (id, title, bpm, duration_ms, tracks_json, uploader_qq, uploader_nickname, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, title, bpm, durationMs, JSON.stringify(tracks), user.qq, user.nickname, now);

      const savedRow = db.prepare("SELECT * FROM band_charts WHERE id = ?").get(id);
      sendJson(res, 201, { ok: true, chart: formatBandChartSummary(savedRow, user) });
      return;
    }

    const bandChartMatch = pathname.match(/^\/api\/band\/charts\/([^/]+)$/);
    if (bandChartMatch && req.method === "GET") {
      const chartId = decodeURIComponent(bandChartMatch[1]).trim();
      const chart = loadBandChartRow(chartId);
      if (!chart) {
        sendJson(res, 404, { error: "未找到对应曲谱" });
        return;
      }
      sendJson(res, 200, { chart });
      return;
    }

    if (bandChartMatch && req.method === "DELETE") {
      const chartId = decodeURIComponent(bandChartMatch[1]).trim();
      const row = db.prepare("SELECT uploader_qq FROM band_charts WHERE id = ?").get(chartId);
      if (!row) {
        sendJson(res, 404, { error: "未找到对应曲谱" });
        return;
      }
      if (user.role !== "admin" && row.uploader_qq !== user.qq) {
        sendJson(res, 403, { error: "仅上传者或管理员可删除曲谱" });
        return;
      }
      db.prepare("DELETE FROM band_charts WHERE id = ?").run(chartId);
      sendJson(res, 200, { ok: true });
      return;
    }

    // ==================== Discussion 04: Cassette Tape Recordings ====================
    if (pathname === "/api/tapes" && req.method === "GET") {
      const recorderKey = String(urlObj.searchParams.get("recorderKey") || "").trim();
      const mine = urlObj.searchParams.get("mine") === "1";
      const archived = urlObj.searchParams.get("archived") === "1";

      let rows = [];
      if (recorderKey) {
        rows = db
          .prepare("SELECT * FROM cassette_tapes WHERE recorder_key = ? ORDER BY created_at DESC LIMIT 80")
          .all(recorderKey);
      } else if (mine) {
        rows = db
          .prepare("SELECT * FROM cassette_tapes WHERE author_qq = ? ORDER BY created_at DESC LIMIT 100")
          .all(user.qq);
      } else if (archived) {
        rows = db
          .prepare(
            "SELECT * FROM cassette_tapes WHERE archived_at IS NOT NULL OR recorder_key != '' ORDER BY COALESCE(archived_at, created_at) DESC LIMIT 120",
          )
          .all();
      } else {
        rows = db
          .prepare("SELECT * FROM cassette_tapes ORDER BY created_at DESC LIMIT 100")
          .all();
      }
      const tapes = rows.map((r) => formatCassetteSummary(r, user));
      sendJson(res, 200, { tapes });
      return;
    }

    if (pathname === "/api/tapes" && req.method === "POST") {
      const body = await readJsonBody(req, 512 * 1024);
      const title = String(body.title || "").trim().slice(0, 48);
      if (!title) {
        sendJson(res, 400, { error: "请给磁带起个名字" });
        return;
      }
      const color = VALID_CASSETTE_COLORS.has(body.color) ? body.color : "classic_blue";
      const instrument = VALID_INSTRUMENTS.has(body.instrument) ? body.instrument : "piano";
      const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 3000) : [];
      const events = [];
      let maxT = 0;
      for (const ev of rawEvents) {
        if (!ev || typeof ev !== "object") continue;
        const tMs = Math.max(0, Math.min(600_000, Math.round(Number(ev.tMs) || 0)));
        const evInst = VALID_INSTRUMENTS.has(ev.instrument) ? ev.instrument : instrument;
        const noteId = String(ev.noteId || "").trim().slice(0, 24);
        if (!noteId) continue;
        const freq = Math.max(0, Math.min(4000, Math.round((Number(ev.freq) || 0) * 100) / 100));
        events.push({ tMs, instrument: evInst, noteId, freq });
        if (tMs > maxT) maxT = tMs;
      }
      if (events.length === 0) {
        sendJson(res, 400, { error: "录音内容为空，请先演奏至少一个音符" });
        return;
      }
      events.sort((a, b) => a.tMs - b.tMs);
      const durationMs = Math.max(maxT + 500, Math.min(600_000, Math.round(Number(body.durationMs) || maxT + 500)));
      const roomKey = String(body.roomKey || "").trim().slice(0, 64);
      const roomName = String(body.roomName || "").trim().slice(0, 48);
      const recorderKey = String(body.recorderKey || "").trim().slice(0, 128);
      const chartId = String(body.chartId || "").trim().slice(0, 64);
      const speed = Math.max(0.5, Math.min(1.5, Number(body.speed) || 1.0));

      const baseCh = user.boundCharId ? characterById.get(user.boundCharId) : null;
      const mergedCh = baseCh ? mergeCharacterWithOverride(db, baseCh) : null;
      const charName = mergedCh?.name || "";

      const id = `tape_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const now = Date.now();
      db.prepare(`
        INSERT INTO cassette_tapes (
          id, title, color, author_qq, author_nickname, author_char_name,
          room_key, room_name, recorder_key, instrument, duration_ms,
          events_json, chart_id, speed, archived_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
      `).run(
        id,
        title,
        color,
        user.qq,
        user.nickname,
        charName,
        roomKey,
        roomName,
        recorderKey,
        instrument,
        durationMs,
        JSON.stringify(events),
        chartId,
        speed,
        now,
      );
      const savedRow = db.prepare("SELECT * FROM cassette_tapes WHERE id = ?").get(id);
      sendJson(res, 201, { ok: true, tape: formatCassetteSummary(savedRow, user) });
      return;
    }

    const tapeSlotMatch = pathname.match(/^\/api\/tapes\/([^/]+)\/slot$/);
    if (tapeSlotMatch && req.method === "PUT") {
      const tapeId = decodeURIComponent(tapeSlotMatch[1]).trim();
      const row = db.prepare("SELECT * FROM cassette_tapes WHERE id = ?").get(tapeId);
      if (!row) {
        sendJson(res, 404, { error: "未找到该磁带" });
        return;
      }
      if (user.role !== "admin" && row.author_qq !== user.qq) {
        sendJson(res, 403, { error: "仅录制者或管理员可移动此磁带" });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const recorderKey = String(body.recorderKey || "").trim().slice(0, 128);
      const roomKey = String(body.roomKey || row.room_key || "").trim().slice(0, 64);
      const roomName = String(body.roomName || row.room_name || "").trim().slice(0, 48);
      db.prepare(`
        UPDATE cassette_tapes
        SET recorder_key = ?,
            room_key = ?,
            room_name = ?,
            archived_at = CASE WHEN ? != '' THEN NULL ELSE archived_at END
        WHERE id = ?
      `).run(recorderKey, roomKey, roomName, recorderKey, tapeId);
      sendJson(res, 200, { ok: true });
      return;
    }

    const tapeMatch = pathname.match(/^\/api\/tapes\/([^/]+)$/);
    if (tapeMatch && req.method === "GET") {
      const tapeId = decodeURIComponent(tapeMatch[1]).trim();
      const row = db.prepare("SELECT * FROM cassette_tapes WHERE id = ?").get(tapeId);
      if (!row) {
        sendJson(res, 404, { error: "未找到该磁带" });
        return;
      }
      let events = [];
      try {
        events = JSON.parse(row.events_json || "[]");
      } catch {
        events = [];
      }
      sendJson(res, 200, {
        tape: {
          ...formatCassetteSummary(row, user),
          events: Array.isArray(events) ? events : [],
        },
      });
      return;
    }

    if (tapeMatch && req.method === "DELETE") {
      const tapeId = decodeURIComponent(tapeMatch[1]).trim();
      const row = db.prepare("SELECT author_qq FROM cassette_tapes WHERE id = ?").get(tapeId);
      if (!row) {
        sendJson(res, 404, { error: "未找到该磁带" });
        return;
      }
      if (user.role !== "admin" && row.author_qq !== user.qq) {
        sendJson(res, 403, { error: "仅录制者或管理员可删除磁带" });
        return;
      }
      db.prepare("DELETE FROM cassette_tapes WHERE id = ?").run(tapeId);
      sendJson(res, 200, { ok: true });
      return;
    }

    // Phase 2: BBS & Private Image Host routes (all behind login wall)
    const handledBbs = await handleBbsAndUploadRoutes({
      req,
      res,
      pathname,
      urlObj,
      user,
      db,
      characterById,
      readJsonBody,
      sendJson,
      notifyUser: (targetQq, payload) => {
        const target = onlineClients.get(targetQq);
        if (target && target.ws.readyState === 1) {
          target.ws.send(JSON.stringify(payload));
        }
      },
    });
    if (handledBbs) return;

    if (pathname === "/api/clubs/summary" && req.method === "GET") {
      sendJson(res, 200, {
        clubs: {
          party: getPartySummary(),
        },
      });
      return;
    }

    const handledParty = await handlePartyHttpRoutes({
      req,
      res,
      pathname,
      user,
      db,
      characterById,
      readJsonBody,
      sendJson,
    });
    if (handledParty) return;

    sendJson(res, 404, { error: "Not Found" });
  } catch (err) {
    if (err.message === "INVALID_JSON") {
      sendJson(res, 400, { error: "请求体 JSON 格式错误" });
      return;
    }
    if (err.message === "BODY_TOO_LARGE") {
      sendJson(res, 413, { error: "请求体过大" });
      return;
    }
    console.error("[HTTP Error]", err);
    sendJson(res, 500, { error: "服务器内部错误" });
  }
});

// ============================================================================
// WebSocket Server (/ws?token=...)
// ============================================================================
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (
    tryHandlePartyUpgrade({
      req,
      socket,
      head,
      urlObj,
      extractBearerToken,
      getUserByToken,
      db,
      characterById,
    })
  ) {
    return;
  }
  if (urlObj.pathname !== "/ws") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  const token = extractBearerToken(req, urlObj);
  const user = getUserByToken(db, token);
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }
  if (!user.boundCharId || !characterById.has(user.boundCharId)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, user);
  });
});

wss.on("connection", (ws, user) => {
  // Kick previous connection of same QQ if logged in elsewhere
  const prev = onlineClients.get(user.qq);
  if (prev) {
    releaseRoomLocksForQq(user.qq);
    releaseGomokuSeatsForQq(user.qq);
    releaseInstrumentForQq(user.qq);
    releaseBandSlotsForQq(user.qq);
    try {
      prev.ws.send(
        JSON.stringify({ type: "kicked", reason: "账号已在其他客户端登录" }),
      );
      prev.ws.close(4001, "Duplicate login");
    } catch {
      // ignore
    }
    onlineClients.delete(user.qq);
  }

  const charSpec = characterById.get(user.boundCharId);
  const player = {
    qq: user.qq,
    nickname: user.nickname,
    charId: user.boundCharId,
    charName: charSpec?.name || user.boundCharId,
    glbUrl:
      charSpec?.glbUrl || `/assets/ysm_characters/${user.boundCharId}.glb?v=ysm2`,
    pos: [114.75, 0.05, -51.75],
    rotY: 3.1416,
    action: "Act_Idle",
    expr: charSpec?.defaultExpr || "Neutral",
    bubble: null,
  };

  const clientEntry = {
    ws,
    player,
    isAlive: true,
    lastStateAt: 0,
    lastChatAt: 0,
  };
  onlineClients.set(user.qq, clientEntry);

  // Send welcome snapshot to newcomer
  const peers = [];
  for (const [qq, entry] of onlineClients.entries()) {
    if (qq !== user.qq) peers.push(entry.player);
  }
  ws.send(
    JSON.stringify({
      type: "welcome",
      self: player,
      peers,
      blackboards: getAllBlackboards(),
      environment: sharedEnvironment,
      radio: sharedRadio,
      radioTracks: customRadioTracks,
      openDoors: Array.from(openDoorIds),
      decorations: getAllRoomDecorations(),
      decorLocks: getDecorLocksSnapshot(),
      instrumentStates: Array.from(playerInstruments.values()),
      npcs: buildLiveNpcSnapshots(),
      tapeStates: Array.from(activeTapePlaybacks.values()),
      bbsUnreadCount: (() => {
        const r = db
          .prepare("SELECT COUNT(*) AS cnt FROM bbs_notifications WHERE recipient_qq = ? AND is_read = 0")
          .get(user.qq);
        return r ? r.cnt : 0;
      })(),
    }),
  );

  // Notify others
  broadcast({ type: "player_join", player }, user.qq);
  console.log(
    `[WS] + ${user.nickname} (${user.qq}) joined as ${player.charName} | online=${onlineClients.size}`,
  );

  ws.on("pong", () => {
    clientEntry.isAlive = true;
  });

  ws.on("message", (rawData) => {
    let msg;
    try {
      msg = JSON.parse(rawData.toString("utf-8"));
    } catch {
      return;
    }
    const now = Date.now();

    if (msg.type === "state") {
      // Throttle state updates to <= 25Hz per client
      if (now - clientEntry.lastStateAt < 35) return;
      clientEntry.lastStateAt = now;

      if (Array.isArray(msg.pos) && msg.pos.length === 3) {
        player.pos = [
          sanitizeNumber(msg.pos[0], player.pos[0]),
          sanitizeNumber(msg.pos[1], player.pos[1]),
          sanitizeNumber(msg.pos[2], player.pos[2]),
        ];
      }
      if (msg.rotY !== undefined) {
        player.rotY = sanitizeNumber(msg.rotY, player.rotY);
      }
      if (typeof msg.action === "string" && VALID_ACTIONS.has(msg.action)) {
        player.action = msg.action;
      }
      if (typeof msg.expr === "string" && VALID_EXPRESSIONS.has(msg.expr)) {
        player.expr = msg.expr;
      }

      broadcast(
        {
          type: "player_state",
          qq: user.qq,
          pos: player.pos,
          rotY: player.rotY,
          action: player.action,
          expr: player.expr,
        },
        user.qq,
      );
      return;
    }

    if (msg.type === "emote") {
      const expr = typeof msg.expr === "string" && VALID_EXPRESSIONS.has(msg.expr)
        ? msg.expr
        : null;
      const sticker = String(msg.sticker || "").trim().slice(0, 16);
      if (expr) {
        player.expr = expr;
      }
      broadcast({
        type: "player_emote",
        qq: user.qq,
        expr: player.expr,
        sticker,
      });
      return;
    }

    if (msg.type === "chat") {
      // Rate limit chat to 1 msg / 700ms
      if (now - clientEntry.lastChatAt < 700) return;
      clientEntry.lastChatAt = now;

      const text = String(msg.text || "").trim().slice(0, 120);
      if (!text) return;

      const chatEvent = {
        type: "chat",
        qq: user.qq,
        nickname: player.nickname,
        charName: player.charName,
        text,
        ts: now,
        durationMs: 6500,
      };
      player.bubble = { text, expiresAt: now + 6500 };
      broadcast(chatEvent);
      return;
    }

    // Phase 3: Shared Classroom Blackboard Update
    if (msg.type === "blackboard_update") {
      const roomId = String(msg.roomId || "").trim().slice(0, 128);
      if (!roomId) return;
      const text = String(msg.text || "").slice(0, 500);
      const rawStrokes = Array.isArray(msg.strokes) ? msg.strokes.slice(0, 120) : [];
      const strokes = rawStrokes
        .filter((s) => s && Array.isArray(s.points) && s.points.length >= 2)
        .map((s) => ({
          color: String(s.color || "#ffffff").slice(0, 16),
          width: Math.max(1, Math.min(18, Number(s.width) || 4)),
          points: s.points
            .slice(0, 180)
            .map((pt) => [
              Math.max(0, Math.min(1, Number(pt[0]) || 0)),
              Math.max(0, Math.min(1, Number(pt[1]) || 0)),
            ]),
        }));

      const deriveCleanBoardName = (id) => {
        const m = id.match(/^decor_bb_\d+F_(.+?)_it_/);
        if (m && m[1]) return `${m[1]} 黑板`;
        if (/^decor_bb_/i.test(id)) return "教室黑板";
        return `${id} 黑板`;
      };

      const existing = db
        .prepare("SELECT room_name FROM blackboards WHERE room_id = ?")
        .get(roomId);
      const roomName =
        existing?.room_name && !/^decor_bb_/i.test(existing.room_name)
          ? existing.room_name
          : deriveCleanBoardName(roomId);

      db.prepare(
        `
        INSERT INTO blackboards (room_id, room_name, text, strokes_json, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(room_id) DO UPDATE SET
          text = excluded.text,
          strokes_json = excluded.strokes_json,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `,
      ).run(roomId, roomName, text, JSON.stringify(strokes), player.nickname, now);

      broadcast({
        type: "blackboard_update",
        blackboard: {
          roomId,
          roomName,
          text,
          strokes,
          updatedBy: player.nickname,
          updatedAt: now,
        },
      });
      return;
    }

    // Phase 3 / Discussion 02: Campus Radio Queue, Sequential Loop & Resume-from-Pause Control
    if (msg.type === "radio_duration") {
      const tid = String(msg.trackId || "").trim().slice(0, 48);
      const dur = Math.round(Number(msg.durationSec) || 0);
      if (tid && dur >= 5 && dur <= 7200) {
        const track = getRadioTrackById(tid);
        if (track && (!track.durationSec || Math.abs(track.durationSec - dur) > 2)) {
          track.durationSec = dur;
          saveWorldKv("radio_custom_tracks", customRadioTracks);
          broadcast({ type: "radio_tracks_updated", tracks: customRadioTracks });
        }
      }
      return;
    }

    if (msg.type === "radio_action") {
      advanceRadioIfTrackEnded(now);
      const action = String(msg.action || "");
      const validIds = new Set(customRadioTracks.map((t) => t.id));
      const sendErr = (error) => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "radio_error", error }));
      };

      if (action === "enqueue") {
        const incoming = Array.isArray(msg.trackIds)
          ? msg.trackIds
          : msg.trackId
            ? [msg.trackId]
            : [];
        const toAdd = incoming.map((x) => String(x || "")).filter((id) => validIds.has(id));
        if (toAdd.length === 0) return;
        const wasEmpty = sharedRadio.queue.length === 0;
        const nextQueue = [...sharedRadio.queue, ...toAdd].slice(0, 150);
        const livePos = getRadioLivePositionSec(now);
        commitAndBroadcastRadio({
          ...sharedRadio,
          queue: nextQueue,
          currentIndex: wasEmpty ? 0 : sharedRadio.currentIndex,
          trackId: wasEmpty ? nextQueue[0] : sharedRadio.trackId,
          positionSec: wasEmpty ? 0 : livePos,
          updatedAt: now,
          playing: wasEmpty ? Boolean(msg.autoPlay ?? false) : sharedRadio.playing,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "toggle" || action === "play" || action === "pause") {
        if (sharedRadio.queue.length === 0) return;
        const wantPlay = action === "toggle" ? !sharedRadio.playing : action === "play";
        if (wantPlay === sharedRadio.playing) return;
        const livePos = getRadioLivePositionSec(now);
        commitAndBroadcastRadio({
          ...sharedRadio,
          playing: wantPlay,
          positionSec: wantPlay ? sharedRadio.positionSec : livePos,
          updatedAt: now,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "play_index") {
        const idx = Math.round(Number(msg.index));
        if (!Number.isInteger(idx) || idx < 0 || idx >= sharedRadio.queue.length) return;
        commitAndBroadcastRadio({
          ...sharedRadio,
          currentIndex: idx,
          trackId: sharedRadio.queue[idx],
          positionSec: 0,
          updatedAt: now,
          playing: true,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "next" || action === "prev") {
        if (sharedRadio.queue.length === 0) return;
        const len = sharedRadio.queue.length;
        const delta = action === "next" ? 1 : -1;
        const nextIdx = (sharedRadio.currentIndex + delta + len) % len;
        commitAndBroadcastRadio({
          ...sharedRadio,
          currentIndex: nextIdx,
          trackId: sharedRadio.queue[nextIdx],
          positionSec: 0,
          updatedAt: now,
          playing: true,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "ended") {
        if (!sharedRadio.playing || sharedRadio.queue.length === 0) return;
        const expectedIdx = Math.round(Number(msg.index));
        const expectedTrackId = String(msg.trackId || "");
        if (expectedIdx !== sharedRadio.currentIndex || expectedTrackId !== sharedRadio.trackId) {
          return;
        }
        // Prevent premature trigger if track just started < 3s ago
        if (getRadioLivePositionSec(now) < 3) return;
        const nextIdx = (sharedRadio.currentIndex + 1) % sharedRadio.queue.length;
        commitAndBroadcastRadio({
          ...sharedRadio,
          currentIndex: nextIdx,
          trackId: sharedRadio.queue[nextIdx],
          positionSec: 0,
          updatedAt: now,
          playing: true,
        });
        return;
      }

      // Admin-only playlist mutations (reorder / remove / clear / seek)
      if (action === "reorder") {
        if (user.role !== "admin") {
          sendErr("仅管理员可调整播放列表顺序");
          return;
        }
        const fromIdx = Math.round(Number(msg.fromIndex));
        const toIdx = Math.round(Number(msg.toIndex));
        const len = sharedRadio.queue.length;
        if (
          !Number.isInteger(fromIdx) ||
          !Number.isInteger(toIdx) ||
          fromIdx < 0 ||
          fromIdx >= len ||
          toIdx < 0 ||
          toIdx >= len ||
          fromIdx === toIdx
        ) {
          return;
        }
        const nextQueue = [...sharedRadio.queue];
        const [moved] = nextQueue.splice(fromIdx, 1);
        nextQueue.splice(toIdx, 0, moved);

        let nextCur = sharedRadio.currentIndex;
        if (sharedRadio.currentIndex === fromIdx) {
          nextCur = toIdx;
        } else if (fromIdx < sharedRadio.currentIndex && toIdx >= sharedRadio.currentIndex) {
          nextCur -= 1;
        } else if (fromIdx > sharedRadio.currentIndex && toIdx <= sharedRadio.currentIndex) {
          nextCur += 1;
        }
        const livePos = getRadioLivePositionSec(now);
        commitAndBroadcastRadio({
          ...sharedRadio,
          queue: nextQueue,
          currentIndex: nextCur,
          trackId: nextQueue[nextCur] || "",
          positionSec: livePos,
          updatedAt: now,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "remove_index") {
        if (user.role !== "admin") {
          sendErr("仅管理员可从播放列表移除曲目");
          return;
        }
        const idx = Math.round(Number(msg.index));
        if (!Number.isInteger(idx) || idx < 0 || idx >= sharedRadio.queue.length) return;
        const nextQueue = sharedRadio.queue.filter((_, i) => i !== idx);
        if (nextQueue.length === 0) {
          commitAndBroadcastRadio({
            ...sharedRadio,
            queue: [],
            currentIndex: 0,
            trackId: "",
            positionSec: 0,
            updatedAt: now,
            playing: false,
            djNickname: player.nickname,
          });
          return;
        }
        const livePos = getRadioLivePositionSec(now);
        let nextCur = sharedRadio.currentIndex;
        let nextPos = livePos;
        if (idx < sharedRadio.currentIndex) {
          nextCur -= 1;
        } else if (idx === sharedRadio.currentIndex) {
          nextCur = idx % nextQueue.length;
          nextPos = 0;
        }
        commitAndBroadcastRadio({
          ...sharedRadio,
          queue: nextQueue,
          currentIndex: nextCur,
          trackId: nextQueue[nextCur] || "",
          positionSec: nextPos,
          updatedAt: now,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "clear_queue") {
        if (user.role !== "admin") {
          sendErr("仅管理员可清空播放列表");
          return;
        }
        commitAndBroadcastRadio({
          ...sharedRadio,
          queue: [],
          currentIndex: 0,
          trackId: "",
          positionSec: 0,
          updatedAt: now,
          playing: false,
          djNickname: player.nickname,
        });
        return;
      }

      if (action === "seek") {
        if (sharedRadio.queue.length === 0) return;
        const track = getRadioTrackById(sharedRadio.trackId);
        const maxDur = Number(track?.durationSec) || 7200;
        const targetSec = Math.max(0, Math.min(maxDur, Number(msg.positionSec) || 0));
        commitAndBroadcastRadio({
          ...sharedRadio,
          positionSec: targetSec,
          updatedAt: now,
          djNickname: player.nickname,
        });
        return;
      }
      return;
    }

    // Legacy compatibility fallback
    if (msg.type === "radio_control") {
      const trackId = String(msg.trackId || sharedRadio.trackId).slice(0, 48);
      const playing = Boolean(msg.playing);
      const livePos = getRadioLivePositionSec(now);
      const sameTrack = trackId === sharedRadio.trackId && sharedRadio.queue.length > 0;
      if (sameTrack) {
        commitAndBroadcastRadio({
          ...sharedRadio,
          playing,
          positionSec: playing ? sharedRadio.positionSec : livePos,
          updatedAt: now,
          djNickname: player.nickname,
        });
      } else if (customRadioTracks.some((t) => t.id === trackId)) {
        const idx = sharedRadio.queue.indexOf(trackId);
        const nextQueue = idx >= 0 ? sharedRadio.queue : [...sharedRadio.queue, trackId].slice(0, 150);
        const nextIdx = idx >= 0 ? idx : nextQueue.length - 1;
        commitAndBroadcastRadio({
          ...sharedRadio,
          queue: nextQueue,
          currentIndex: nextIdx,
          trackId,
          playing,
          positionSec: 0,
          updatedAt: now,
          djNickname: player.nickname,
        });
      }
      return;
    }

    // Phase 3: Server-synced Day/Night & Rain Weather
    if (msg.type === "environment_update") {
      const nextTime = VALID_TIME_PRESETS.has(msg.timePreset)
        ? msg.timePreset
        : sharedEnvironment.timePreset;
      const nextWeather = VALID_WEATHERS.has(msg.weather)
        ? msg.weather
        : sharedEnvironment.weather;
      sharedEnvironment = {
        timePreset: nextTime,
        weather: nextWeather,
        updatedBy: player.nickname,
      };
      saveWorldKv("environment", sharedEnvironment);
      broadcast({ type: "environment_state", environment: sharedEnvironment });
      return;
    }

    // Phase 3: Pair Emote Invite & Accept
    if (msg.type === "pair_invite") {
      const targetQq = String(msg.targetQq || "").trim();
      const emote = VALID_PAIR_EMOTES.has(msg.emote) ? msg.emote : "highfive";
      const target = onlineClients.get(targetQq);
      if (!target || targetQq === user.qq) return;

      const inviteId = `${user.qq}_${targetQq}_${now}`;
      pendingPairInvites.set(inviteId, {
        fromQq: user.qq,
        toQq: targetQq,
        emote,
        expiresAt: now + 15_000,
      });

      if (target.ws.readyState === 1) {
        target.ws.send(
          JSON.stringify({
            type: "pair_invite",
            invite: {
              inviteId,
              fromQq: user.qq,
              fromNickname: player.nickname,
              fromCharName: player.charName,
              emote,
            },
          }),
        );
      }
      return;
    }

    if (msg.type === "pair_respond") {
      const inviteId = String(msg.inviteId || "");
      const accept = Boolean(msg.accept);
      const inv = pendingPairInvites.get(inviteId);
      pendingPairInvites.delete(inviteId);
      if (!inv || inv.toQq !== user.qq || inv.expiresAt < now) return;

      const fromClient = onlineClients.get(inv.fromQq);
      if (!fromClient) return;

      if (!accept) {
        if (fromClient.ws.readyState === 1) {
          fromClient.ws.send(
            JSON.stringify({
              type: "pair_declined",
              byNickname: player.nickname,
            }),
          );
        }
        return;
      }

      broadcast({
        type: "pair_trigger",
        fromQq: inv.fromQq,
        fromNickname: fromClient.player.nickname,
        toQq: user.qq,
        toNickname: player.nickname,
        emote: inv.emote,
      });
      return;
    }

    // Animated Door Open/Close Sync
    if (msg.type === "door_toggle") {
      const doorId = String(msg.doorId || "").trim().slice(0, 48);
      if (!doorId) return;
      const open =
        msg.open !== undefined ? Boolean(msg.open) : !openDoorIds.has(doorId);
      if (open) openDoorIds.add(doorId);
      else openDoorIds.delete(doorId);
      broadcast({
        type: "door_state",
        doorId,
        open,
        byNickname: player.nickname,
      });
      return;
    }

    // Phase 2: Room Decoration Mutex Lock & Layout Save
    if (msg.type === "decor_lock_request") {
      const roomKey = String(msg.roomKey || "").trim().slice(0, 64);
      if (!roomKey) return;
      const cur = roomEditLocks.get(roomKey);
      if (cur && cur.qq !== user.qq) {
        if (ws.readyState === 1) {
          ws.send(
            JSON.stringify({
              type: "decor_lock_result",
              roomKey,
              ok: false,
              lockedBy: cur.nickname,
            }),
          );
        }
        return;
      }
      // Release any previous lock held by this user in another room
      releaseRoomLocksForQq(user.qq);
      const lockInfo = { qq: user.qq, nickname: player.nickname, lockedAt: now };
      roomEditLocks.set(roomKey, lockInfo);
      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: "decor_lock_result",
            roomKey,
            ok: true,
          }),
        );
      }
      broadcast({
        type: "decor_lock_state",
        roomKey,
        lock: { qq: user.qq, nickname: player.nickname },
      });
      return;
    }

    if (msg.type === "decor_lock_release") {
      const roomKey = String(msg.roomKey || "").trim().slice(0, 64);
      if (!roomKey) {
        releaseRoomLocksForQq(user.qq);
        return;
      }
      const cur = roomEditLocks.get(roomKey);
      if (cur && cur.qq === user.qq) {
        roomEditLocks.delete(roomKey);
        broadcast({ type: "decor_lock_state", roomKey, lock: null });
      }
      return;
    }

    if (msg.type === "decor_save") {
      const roomKey = String(msg.roomKey || "").trim().slice(0, 64);
      const floor = Math.max(1, Math.min(3, Math.round(Number(msg.floor) || 1)));
      const roomName = String(msg.roomName || roomKey).trim().slice(0, 48);
      if (!roomKey) return;
      const cur = roomEditLocks.get(roomKey);
      if (cur && cur.qq !== user.qq) {
        if (ws.readyState === 1) {
          ws.send(
            JSON.stringify({
              type: "decor_save_result",
              roomKey,
              ok: false,
              error: `${cur.nickname} 正在装修此房间`,
            }),
          );
        }
        return;
      }
      const items = sanitizeDecorItems(msg.items);

      // Discussion 05: Auto-archive any removed book_set that contains guestbook entries,
      // and mark restored if an archived book_set itemId is placed back into the room!
      const prevRow = db
        .prepare("SELECT items_json, room_name FROM room_decorations WHERE room_key = ?")
        .get(roomKey);
      let prevItems = [];
      if (prevRow) {
        try {
          const parsed = JSON.parse(prevRow.items_json || "[]");
          if (Array.isArray(parsed)) prevItems = parsed;
        } catch {
          prevItems = [];
        }
      }
      const nextBookIds = new Set(
        items.filter((it) => it.assetId === "book_set").map((it) => it.id),
      );
      const countBookStmt = db.prepare("SELECT COUNT(*) AS cnt FROM guestbook_entries WHERE book_key = ?");
      const archiveStmt = db.prepare(`
        INSERT INTO guestbook_archives (book_key, room_key, room_name, item_id, entry_count, archived_by, archived_at, restored_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(book_key) DO UPDATE SET
          room_name = excluded.room_name,
          entry_count = excluded.entry_count,
          archived_by = excluded.archived_by,
          archived_at = excluded.archived_at,
          restored_at = NULL
      `);
      for (const prev of prevItems) {
        if (prev.assetId !== "book_set" || nextBookIds.has(prev.id)) continue;
        const bKey = `${roomKey}:${prev.id}`;
        const cntRow = countBookStmt.get(bKey);
        if (cntRow && cntRow.cnt > 0) {
          archiveStmt.run(
            bKey,
            roomKey,
            roomName || prevRow?.room_name || roomKey,
            prev.id,
            cntRow.cnt,
            player.nickname,
            now,
          );
        }
      }
      const restoreStmt = db.prepare(
        "UPDATE guestbook_archives SET restored_at = ? WHERE book_key = ? AND restored_at IS NULL",
      );
      for (const id of nextBookIds) {
        restoreStmt.run(now, `${roomKey}:${id}`);
      }

      // Discussion 04: Auto-archive cassette tapes placed inside any removed cassette_recorder
      const nextRecorderIds = new Set(
        items.filter((it) => it.assetId === "cassette_recorder").map((it) => it.id),
      );
      const archiveTapeStmt = db.prepare(
        "UPDATE cassette_tapes SET archived_at = ?, recorder_key = '' WHERE recorder_key = ?",
      );
      for (const prev of prevItems) {
        if (prev.assetId !== "cassette_recorder" || nextRecorderIds.has(prev.id)) continue;
        const rKey = `${roomKey}:${prev.id}`;
        archiveTapeStmt.run(now, rKey);
        if (activeTapePlaybacks.has(rKey)) {
          const stopped = {
            recorderKey: rKey,
            tapeId: "",
            tapeTitle: "",
            playing: false,
            startedAt: now,
            djNickname: player.nickname,
          };
          activeTapePlaybacks.delete(rKey);
          broadcast({ type: "tape_state", state: stopped });
        }
      }

      db.prepare(
        `
        INSERT INTO room_decorations (room_key, floor, room_name, items_json, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(room_key) DO UPDATE SET
          items_json = excluded.items_json,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `,
      ).run(roomKey, floor, roomName, JSON.stringify(items), player.nickname, now);

      const decoration = {
        roomKey,
        floor,
        roomName,
        items,
        updatedBy: player.nickname,
        updatedAt: now,
      };
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "decor_save_result", roomKey, ok: true }));
      }
      broadcast({ type: "decor_update", decoration });
      return;
    }

    // Phase 3: Multiplayer 15x15 Gomoku Room Sync
    if (msg.type === "gomoku_join") {
      const boardKey = String(msg.boardKey || "").trim().slice(0, 128);
      if (!boardKey) return;
      const g = getOrCreateGomokuRoom(boardKey);
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "gomoku_state", boardKey, state: g }));
      }
      return;
    }

    if (msg.type === "gomoku_seat") {
      const boardKey = String(msg.boardKey || "").trim().slice(0, 128);
      const color = Number(msg.color);
      if (!boardKey || ![0, 1, 2].includes(color)) return;
      const g = getOrCreateGomokuRoom(boardKey);
      if (color === 0) {
        if (g.black?.qq === user.qq) g.black = null;
        if (g.white?.qq === user.qq) g.white = null;
      } else if (color === 1) {
        if (!g.black || g.black.qq === user.qq) {
          if (g.white?.qq === user.qq) g.white = null;
          g.black = { qq: user.qq, nickname: player.nickname };
        }
      } else if (color === 2) {
        if (!g.white || g.white.qq === user.qq) {
          if (g.black?.qq === user.qq) g.black = null;
          g.white = { qq: user.qq, nickname: player.nickname };
        }
      }
      broadcast({ type: "gomoku_state", boardKey, state: g });
      return;
    }

    if (msg.type === "gomoku_move") {
      const boardKey = String(msg.boardKey || "").trim().slice(0, 128);
      const cell = Math.round(Number(msg.cell));
      if (!boardKey || !Number.isInteger(cell) || cell < 0 || cell >= 225) return;
      const g = getOrCreateGomokuRoom(boardKey);
      if (g.winner !== 0 || g.board[cell] !== 0) return;

      // Determine caller color (auto-seat if seat is empty and player isn't the opposite color)
      let callerColor = 0;
      if (g.black?.qq === user.qq) callerColor = 1;
      else if (g.white?.qq === user.qq) callerColor = 2;
      else if (g.turn === 1 && !g.black) {
        g.black = { qq: user.qq, nickname: player.nickname };
        callerColor = 1;
      } else if (g.turn === 2 && !g.white) {
        g.white = { qq: user.qq, nickname: player.nickname };
        callerColor = 2;
      }
      if (callerColor !== g.turn) return;

      g.board[cell] = callerColor;
      g.lastMove = cell;
      g.moveCount += 1;
      const winLine = checkGomokuWin(g.board, cell, callerColor);
      if (winLine) {
        g.winner = callerColor;
        g.winLine = winLine;
      } else if (g.moveCount >= 225) {
        g.winner = 3;
        g.winLine = [];
      } else {
        g.turn = callerColor === 1 ? 2 : 1;
      }
      broadcast({ type: "gomoku_state", boardKey, state: g });
      return;
    }

    if (msg.type === "gomoku_reset") {
      const boardKey = String(msg.boardKey || "").trim().slice(0, 128);
      if (!boardKey) return;
      const g = getOrCreateGomokuRoom(boardKey);
      g.board = new Array(225).fill(0);
      g.turn = 1;
      g.winner = 0;
      g.winLine = [];
      g.lastMove = -1;
      g.moveCount = 0;
      broadcast({ type: "gomoku_state", boardKey, state: g });
      return;
    }

    if (msg.type === "gomoku_leave") {
      const boardKey = String(msg.boardKey || "").trim().slice(0, 128);
      if (!boardKey) return;
      const g = gomokuRooms.get(boardKey);
      if (!g) return;
      let changed = false;
      if (g.black?.qq === user.qq) {
        g.black = null;
        changed = true;
      }
      if (g.white?.qq === user.qq) {
        g.white = null;
        changed = true;
      }
      if (changed) {
        broadcast({ type: "gomoku_state", boardKey, state: g });
      }
      return;
    }

    // Phase 4: Musical Instrument State & Live Note Broadcast
    if (msg.type === "instrument_state") {
      const inst = typeof msg.instrument === "string" && VALID_INSTRUMENTS.has(msg.instrument)
        ? msg.instrument
        : null;
      const roomKey = String(msg.roomKey || "").trim().slice(0, 64);
      const itemId = String(msg.itemId || "").trim().slice(0, 64);
      if (!inst) {
        releaseInstrumentForQq(user.qq);
        return;
      }
      const entry = { qq: user.qq, instrument: inst, roomKey, itemId };
      playerInstruments.set(user.qq, entry);
      broadcast({
        type: "instrument_state",
        qq: user.qq,
        instrument: inst,
        roomKey,
        itemId,
      });
      return;
    }

    if (msg.type === "instrument_note") {
      const inst = typeof msg.instrument === "string" && VALID_INSTRUMENTS.has(msg.instrument)
        ? msg.instrument
        : null;
      if (!inst) return;
      const noteId = String(msg.noteId || "").trim().slice(0, 24);
      const freq = Math.max(0, Math.min(4000, Number(msg.freq) || 0));
      broadcast(
        {
          type: "instrument_note",
          qq: user.qq,
          nickname: player.nickname,
          instrument: inst,
          noteId,
          freq,
        },
        user.qq,
      );
      return;
    }

    // Discussion 03: Room Band Ensemble Lobby & Synchronized Performance Start
    if (msg.type === "band_action") {
      const action = String(msg.action || "");
      const roomKey = String(msg.roomKey || "").trim().slice(0, 64);
      const roomName = String(msg.roomName || roomKey).trim().slice(0, 48);
      const sendBandErr = (error) => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "band_error", error }));
      };
      if (!roomKey) return;

      if (action === "join") {
        let lobby = bandRooms.get(roomKey);
        if (!lobby) {
          const firstRow = db
            .prepare("SELECT id FROM band_charts ORDER BY created_at DESC LIMIT 1")
            .get();
          const chart = firstRow ? loadBandChartRow(firstRow.id) : null;
          lobby = {
            roomKey,
            roomName: roomName || roomKey,
            hostQq: user.qq,
            hostNickname: player.nickname,
            chartId: chart?.id || "",
            chartTitle: chart?.title || "暂无曲谱",
            speed: 1.0,
            backingAutoPlay: true,
            status: "lobby",
            startAt: 0,
            slots: buildSlotsFromChart(chart),
          };
          bandRooms.set(roomKey, lobby);
        }
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      const lobby = bandRooms.get(roomKey);
      if (!lobby) {
        sendBandErr("当前房间尚未建立乐队房间，请重新进入");
        return;
      }

      if (action === "select_chart") {
        const chartId = String(msg.chartId || "").trim();
        const chart = loadBandChartRow(chartId);
        if (!chart) {
          sendBandErr("未找到该曲谱");
          return;
        }
        lobby.chartId = chart.id;
        lobby.chartTitle = chart.title;
        lobby.status = "lobby";
        lobby.startAt = 0;
        lobby.slots = buildSlotsFromChart(chart);
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "claim_slot") {
        const slotIndex = Math.round(Number(msg.slotIndex));
        const slot = lobby.slots[slotIndex];
        if (!slot) return;
        const alreadyMine = slot.playerQq === user.qq;
        if (!alreadyMine && slot.playerQq && slot.playerQq !== user.qq) {
          sendBandErr(`该声部已被 ${slot.playerNickname} 认领`);
          return;
        }
        // Release any other slot held by this user in this room
        for (const s of lobby.slots) {
          if (s.playerQq === user.qq) {
            s.playerQq = null;
            s.playerNickname = "";
            s.ready = false;
          }
        }
        if (!alreadyMine) {
          slot.playerQq = user.qq;
          slot.playerNickname = player.nickname;
          slot.ready = false;
        }
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "toggle_ready") {
        const mySlot = lobby.slots.find((s) => s.playerQq === user.qq);
        if (!mySlot) {
          sendBandErr("请先认领一个声部");
          return;
        }
        mySlot.ready = !mySlot.ready;
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "set_options") {
        const rawSpeed = Number(msg.speed);
        if ([0.5, 0.75, 1, 1.25].includes(rawSpeed)) {
          lobby.speed = rawSpeed;
        }
        if (typeof msg.backingAutoPlay === "boolean") {
          lobby.backingAutoPlay = msg.backingAutoPlay;
        }
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "add_slot") {
        if (lobby.slots.length >= MAX_BAND_SLOTS) {
          sendBandErr(`单场乐队合奏最多支持 ${MAX_BAND_SLOTS} 人`);
          return;
        }
        const srcIdx = Math.round(Number(msg.slotIndex));
        const src = lobby.slots[srcIdx] || lobby.slots[0];
        if (!src) return;
        lobby.slots.push({
          slotIndex: lobby.slots.length,
          trackIndex: src.trackIndex,
          trackName: src.trackName,
          instrument: src.instrument,
          playerQq: null,
          playerNickname: "",
          ready: false,
        });
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "remove_slot") {
        const idx = Math.round(Number(msg.slotIndex));
        const target = lobby.slots[idx];
        if (!target) return;
        if (target.playerQq) {
          sendBandErr("有人认领的席位不可直接移除");
          return;
        }
        const sameTrackCount = lobby.slots.filter((s) => s.trackIndex === target.trackIndex).length;
        if (sameTrackCount <= 1) {
          sendBandErr("每个声部至少保留 1 个席位");
          return;
        }
        lobby.slots.splice(idx, 1);
        lobby.slots.forEach((s, i) => {
          s.slotIndex = i;
        });
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "start") {
        const claimed = lobby.slots.filter((s) => s.playerQq);
        if (claimed.length === 0) {
          sendBandErr("请至少有一名成员认领声部后再开始合奏");
          return;
        }
        if (!lobby.chartId) {
          sendBandErr("请先选择演奏曲谱");
          return;
        }
        lobby.status = "playing";
        lobby.startAt = now + 3000;
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "finish") {
        lobby.status = "lobby";
        lobby.startAt = 0;
        for (const s of lobby.slots) {
          s.ready = false;
        }
        broadcast({ type: "band_state", roomKey, lobby });
        return;
      }

      if (action === "leave") {
        for (const s of lobby.slots) {
          if (s.playerQq === user.qq) {
            s.playerQq = null;
            s.playerNickname = "";
            s.ready = false;
          }
        }
        const claimed = lobby.slots.filter((s) => s.playerQq);
        if (claimed.length === 0) {
          bandRooms.delete(roomKey);
          broadcast({ type: "band_state", roomKey, lobby: null });
        } else {
          if (lobby.hostQq === user.qq) {
            lobby.hostQq = claimed[0].playerQq;
            lobby.hostNickname = claimed[0].playerNickname;
          }
          broadcast({ type: "band_state", roomKey, lobby });
        }
        return;
      }
      return;
    }

    // Discussion 04: Tabletop Cassette Recorder Synchronized Playback Control
    if (msg.type === "tape_control") {
      const recorderKey = String(msg.recorderKey || "").trim().slice(0, 128);
      if (!recorderKey) return;
      const playing = Boolean(msg.playing);
      const tapeId = String(msg.tapeId || "").trim().slice(0, 64);

      if (!playing || !tapeId) {
        const stopped = {
          recorderKey,
          tapeId: "",
          tapeTitle: "",
          playing: false,
          startedAt: now,
          djNickname: player.nickname,
        };
        activeTapePlaybacks.delete(recorderKey);
        broadcast({ type: "tape_state", state: stopped });
        return;
      }

      const row = db.prepare("SELECT id, title FROM cassette_tapes WHERE id = ?").get(tapeId);
      if (!row) return;

      const state = {
        recorderKey,
        tapeId: row.id,
        tapeTitle: row.title,
        playing: true,
        startedAt: now,
        djNickname: player.nickname,
      };
      activeTapePlaybacks.set(recorderKey, state);
      broadcast({ type: "tape_state", state });
      return;
    }
  });

  ws.on("close", () => {
    releaseRoomLocksForQq(user.qq);
    releaseGomokuSeatsForQq(user.qq);
    releaseInstrumentForQq(user.qq);
    releaseBandSlotsForQq(user.qq);
    if (onlineClients.get(user.qq) === clientEntry) {
      onlineClients.delete(user.qq);
      broadcast({ type: "player_leave", qq: user.qq });
      console.log(
        `[WS] - ${user.nickname} (${user.qq}) left | online=${onlineClients.size}`,
      );
    }
  });
});

// Periodic 1s check for automatic sequential radio loop advancement
const radioLoopTimer = setInterval(() => {
  advanceRadioIfTrackEnded(Date.now());
}, 1000);

// Heartbeat check every 30s + JST NPC schedule slot check + stale state pruning
const heartbeat = setInterval(() => {
  const nowMs = Date.now();
  const curNpcSlot = getJstScheduleSlotIndex(nowMs);
  if (curNpcSlot !== lastBroadcastNpcSlot) {
    lastBroadcastNpcSlot = curNpcSlot;
    broadcast({ type: "npcs_updated", npcs: buildLiveNpcSnapshots(nowMs) });
  }
  for (const [id, inv] of pendingPairInvites.entries()) {
    if (inv.expiresAt < nowMs) pendingPairInvites.delete(id);
  }
  for (const [ip, entry] of loginAttempts.entries()) {
    const locked = entry.lockedUntil && entry.lockedUntil > nowMs;
    const recentFails = (entry.fails || []).filter((ts) => nowMs - ts < FAIL_WINDOW_MS);
    if (!locked && recentFails.length === 0) loginAttempts.delete(ip);
    else entry.fails = recentFails;
  }
  for (const [rKey, st] of activeTapePlaybacks.entries()) {
    if (nowMs - st.startedAt > 12 * 60 * 1000) activeTapePlaybacks.delete(rKey);
  }
  for (const [qq, entry] of onlineClients.entries()) {
    if (!entry.isAlive) {
      releaseRoomLocksForQq(qq);
      releaseGomokuSeatsForQq(qq);
      releaseInstrumentForQq(qq);
      releaseBandSlotsForQq(qq);
      entry.ws.terminate();
      onlineClients.delete(qq);
      broadcast({ type: "player_leave", qq });
      continue;
    }
    entry.isAlive = false;
    entry.ws.ping();
  }
}, 30_000);

server.on("close", () => {
  clearInterval(heartbeat);
  clearInterval(radioLoopTimer);
  stopPartyHeartbeat();
});

server.listen(PORT, HOST, () => {
  console.log(
    `[Campus Server] Listening on http://${HOST}:${PORT} (seeded ${seeded} new whitelist users, ${characterCatalog.length} characters loaded)`,
  );
});
