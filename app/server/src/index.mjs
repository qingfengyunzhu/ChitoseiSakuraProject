import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { URL, fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

import { handleBbsAndUploadRoutes } from "./bbs.mjs";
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
  let rel = pathname === "/" || pathname === "/bbs" || pathname === "/bbs/" ? "bbs.html" : pathname.replace(/^\/+/, "");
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
  "book_set",
  "gomoku_board",
  "blackboard_podium",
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
  return {
    id,
    title: String(raw?.title || `曲目 ${idx + 1}`).trim().slice(0, 80),
    artist: String(raw?.artist || "千岁樱专辑").trim().slice(0, 60),
    album: String(raw?.album || "校园广播专辑").trim().slice(0, 60),
    mood: String(raw?.mood || "Cloudflare R2 音频").trim().slice(0, 60),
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
  return customRadioTracks;
}

// Optional auto-sync from Cloudflare R2 manifest on server startup
if (RADIO_MANIFEST_URL || RADIO_R2_PUBLIC_URL) {
  syncRadioTracksFromR2Manifest().then(
    (tracks) => console.log(`[Radio/R2] Synced ${tracks.length} album tracks from R2 manifest`),
    (err) => console.log(`[Radio/R2] Startup manifest sync skipped (${err.message}); using ${customRadioTracks.length} saved tracks`),
  );
}

let sharedRadio = loadWorldKv("radio", {
  trackId: customRadioTracks[0]?.id || "",
  playing: false,
  startedAt: Date.now(),
  djNickname: "2F 放送室",
});
// Clear stale legacy synth track IDs when no longer present
if (sharedRadio.trackId && !customRadioTracks.some((t) => t.id === sharedRadio.trackId)) {
  sharedRadio = {
    ...sharedRadio,
    trackId: customRadioTracks[0]?.id || "",
    playing: false,
  };
}

/** Currently opened door IDs synced across all online players */
const openDoorIds = new Set();

/** Pending pair emote invites: inviteId -> { fromQq, toQq, emote, expiresAt } */
const pendingPairInvites = new Map();

/** Active room decoration mutex locks: roomKey -> { qq, nickname, lockedAt } */
const roomEditLocks = new Map();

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
const VALID_INSTRUMENTS = new Set(["piano", "guitar", "drum"]);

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
        .prepare("SELECT qq, nickname, role, bound_char_id FROM users ORDER BY created_at ASC")
        .all();

      const unreadRows = db
        .prepare(
          "SELECT from_qq, COUNT(*) AS cnt FROM direct_messages WHERE to_qq = ? AND read_at IS NULL GROUP BY from_qq",
        )
        .all(user.qq);
      const unreadMap = new Map(unreadRows.map((r) => [r.from_qq, r.cnt]));

      const lastMsgStmt = db.prepare(`
        SELECT from_qq, to_qq, content, created_at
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
        return {
          qq: r.qq,
          nickname: r.nickname,
          role: r.role,
          boundCharId: r.bound_char_id || null,
          isMe: r.qq === user.qq,
          online: onlineClients.has(r.qq),
          unreadCount: unreadMap.get(r.qq) || 0,
          lastMessage: last ? last.content : "",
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

      sendJson(res, 200, { contacts });
      return;
    }

    // View any user's full profile dossier (table fields + assigned 3D model info + game online status)
    const userProfileMatch = pathname.match(/^\/api\/users\/([^/]+)\/profile$/);
    if (userProfileMatch && req.method === "GET") {
      const targetQq = decodeURIComponent(userProfileMatch[1]);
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
            SELECT id, from_qq, to_qq, content, created_at, read_at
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
          messages: rows.map((r) => ({
            id: r.id,
            fromQq: r.from_qq,
            toQq: r.to_qq,
            content: r.content,
            createdAt: r.created_at,
            readAt: r.read_at || null,
          })),
        });
        return;
      }

      if (req.method === "POST") {
        const body = await readJsonBody(req, 32 * 1024);
        const content = String(body.content || "").trim();
        if (content.length < 1 || content.length > 1000) {
          sendJson(res, 400, { error: "消息长度需为 1–1000 个字符" });
          return;
        }
        const now = Date.now();
        const resIns = db
          .prepare(
            "INSERT INTO direct_messages (from_qq, to_qq, content, created_at) VALUES (?, ?, ?, ?)",
          )
          .run(user.qq, peerQq, content, now);

        const message = {
          id: Number(resIns.lastInsertRowid),
          fromQq: user.qq,
          fromNickname: user.nickname,
          toQq: peerQq,
          content,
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
    });
    if (handledBbs) return;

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
      const roomId = String(msg.roomId || "").trim().slice(0, 32);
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

      const existing = db
        .prepare("SELECT room_name FROM blackboards WHERE room_id = ?")
        .get(roomId);
      const roomName = existing?.room_name || `${roomId} 黑板`;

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

    // Phase 3: Zero-bandwidth Campus Radio Control (2F 放送室)
    if (msg.type === "radio_control") {
      const trackId = String(msg.trackId || sharedRadio.trackId).slice(0, 48);
      const playing = Boolean(msg.playing);
      sharedRadio = {
        trackId,
        playing,
        startedAt: now,
        djNickname: player.nickname,
      };
      saveWorldKv("radio", sharedRadio);
      broadcast({ type: "radio_state", radio: sharedRadio });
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
  });

  ws.on("close", () => {
    releaseRoomLocksForQq(user.qq);
    releaseGomokuSeatsForQq(user.qq);
    releaseInstrumentForQq(user.qq);
    if (onlineClients.get(user.qq) === clientEntry) {
      onlineClients.delete(user.qq);
      broadcast({ type: "player_leave", qq: user.qq });
      console.log(
        `[WS] - ${user.nickname} (${user.qq}) left | online=${onlineClients.size}`,
      );
    }
  });
});

// Heartbeat check every 30s
const heartbeat = setInterval(() => {
  for (const [qq, entry] of onlineClients.entries()) {
    if (!entry.isAlive) {
      releaseRoomLocksForQq(qq);
      releaseGomokuSeatsForQq(qq);
      releaseInstrumentForQq(qq);
      entry.ws.terminate();
      onlineClients.delete(qq);
      broadcast({ type: "player_leave", qq });
      continue;
    }
    entry.isAlive = false;
    entry.ws.ping();
  }
}, 30_000);

server.on("close", () => clearInterval(heartbeat));

server.listen(PORT, HOST, () => {
  console.log(
    `[Campus Server] Listening on http://${HOST}:${PORT} (seeded ${seeded} new whitelist users, ${characterCatalog.length} characters loaded)`,
  );
});
