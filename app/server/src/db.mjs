import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(SERVER_ROOT, "data");
const DB_PATH = path.join(DATA_DIR, "campus.db");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const CHARACTERS_PATH = path.resolve(SERVER_ROOT, "..", "shared", "characters.json");

export const VALID_ACTIONS = new Set([
  "Act_Idle",
  "Act_Walk",
  "Act_Run",
  "Act_Jump",
  "Act_Sit",
  "Act_Lie",
  "Act_Wave",
  "Act_Think",
]);

export const VALID_EXPRESSIONS = new Set([
  "Neutral",
  "Smile",
  "Cry",
  "Angry",
  "Surprised",
  "Thinking",
  "Blink",
]);

export const VALID_BOARDS = new Set(["daily", "photo", "notice"]);

export function getUploadsDir() {
  const custom = process.env.CAMPUS_UPLOADS_DIR;
  const dir = custom || UPLOADS_DIR;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadCharacterCatalog() {
  const raw = fs.readFileSync(CHARACTERS_PATH, "utf-8");
  return JSON.parse(raw);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function openDatabase(dbPath = DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      qq TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      bound_char_id TEXT UNIQUE,
      must_change_password INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_qq ON sessions(qq);

    -- Phase 2: Campus BBS & Private Image Host
    CREATE TABLE IF NOT EXISTS bbs_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board TEXT NOT NULL DEFAULT 'daily',
      author_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      author_nickname TEXT NOT NULL,
      author_char_name TEXT NOT NULL DEFAULT '',
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      images_json TEXT NOT NULL DEFAULT '[]',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      like_count INTEGER NOT NULL DEFAULT 0,
      reply_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bbs_posts_board_time
      ON bbs_posts(is_pinned DESC, created_at DESC);

    CREATE TABLE IF NOT EXISTS bbs_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES bbs_posts(id) ON DELETE CASCADE,
      author_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      author_nickname TEXT NOT NULL,
      author_char_name TEXT NOT NULL DEFAULT '',
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL,
      images_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bbs_replies_post
      ON bbs_replies(post_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS bbs_likes (
      post_id INTEGER NOT NULL REFERENCES bbs_posts(id) ON DELETE CASCADE,
      qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, qq)
    );

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      ext TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploader_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      storage TEXT NOT NULL DEFAULT 'local',
      created_at INTEGER NOT NULL
    );

    -- Phase 3: Persistent Classroom Blackboards & Shared World State
    CREATE TABLE IF NOT EXISTS blackboards (
      room_id TEXT PRIMARY KEY,
      room_name TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      strokes_json TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT NOT NULL DEFAULT '值日生',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS world_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Direct Messages for Contacts (Web Portal & In-Game Phone)
    CREATE TABLE IF NOT EXISTS direct_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      to_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_dm_pair
      ON direct_messages(from_qq, to_qq, created_at);

    CREATE INDEX IF NOT EXISTS idx_dm_to_unread
      ON direct_messages(to_qq, read_at);

    -- Admin-editable personal character dossier overrides
    CREATE TABLE IF NOT EXISTS character_overrides (
      char_id TEXT PRIMARY KEY,
      override_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Phase 2: Player-decorated room layouts (grid-placed furniture & desktop items)
    CREATE TABLE IF NOT EXISTS room_decorations (
      room_key TEXT PRIMARY KEY,
      floor INTEGER NOT NULL,
      room_name TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );

    -- Phase 3: Desktop Book Guestbook persistent history entries
    CREATE TABLE IF NOT EXISTS guestbook_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_key TEXT NOT NULL,
      room_key TEXT NOT NULL DEFAULT '',
      author_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      author_nickname TEXT NOT NULL,
      author_char_name TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      strokes_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_guestbook_book_time
      ON guestbook_entries(book_key, created_at ASC);

    -- Archived classroom guestbooks (auto-archived when book_set is deleted during room decoration)
    CREATE TABLE IF NOT EXISTS guestbook_archives (
      book_key TEXT PRIMARY KEY,
      room_key TEXT NOT NULL,
      room_name TEXT NOT NULL,
      item_id TEXT NOT NULL,
      entry_count INTEGER NOT NULL DEFAULT 0,
      archived_by TEXT NOT NULL DEFAULT '',
      archived_at INTEGER NOT NULL,
      restored_at INTEGER
    );

    -- Scheduled Campus NPCs (Alumni / former members bound to unbound YSM models)
    CREATE TABLE IF NOT EXISTS campus_npcs (
      char_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      schedule_json TEXT NOT NULL DEFAULT '[]',
      dialogues_json TEXT NOT NULL DEFAULT '[]',
      default_expr TEXT NOT NULL DEFAULT 'Smile',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Discussion 03: Shared MIDI Rhythm Charts for Band & Solo Follow-Along
    CREATE TABLE IF NOT EXISTS band_charts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      bpm INTEGER NOT NULL DEFAULT 120,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      tracks_json TEXT NOT NULL DEFAULT '[]',
      uploader_qq TEXT NOT NULL,
      uploader_nickname TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    -- Discussion 04: Event-Stream Cassette Tape Recordings
    CREATE TABLE IF NOT EXISTS cassette_tapes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'classic_blue',
      author_qq TEXT NOT NULL,
      author_nickname TEXT NOT NULL,
      author_char_name TEXT NOT NULL DEFAULT '',
      room_key TEXT NOT NULL DEFAULT '',
      room_name TEXT NOT NULL DEFAULT '',
      recorder_key TEXT NOT NULL DEFAULT '',
      instrument TEXT NOT NULL DEFAULT 'piano',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      events_json TEXT NOT NULL DEFAULT '[]',
      chart_id TEXT NOT NULL DEFAULT '',
      speed REAL NOT NULL DEFAULT 1.0,
      archived_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tapes_recorder
      ON cassette_tapes(recorder_key);

    CREATE INDEX IF NOT EXISTS idx_tapes_author
      ON cassette_tapes(author_qq, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_tapes_archived
      ON cassette_tapes(archived_at);

    -- BBS Notifications (replies & likes on user's own posts)
    CREATE TABLE IF NOT EXISTS bbs_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_qq TEXT NOT NULL REFERENCES users(qq) ON DELETE CASCADE,
      actor_qq TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL,
      post_id INTEGER NOT NULL REFERENCES bbs_posts(id) ON DELETE CASCADE,
      post_title TEXT NOT NULL,
      excerpt TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bbs_notif_recipient
      ON bbs_notifications(recipient_qq, is_read, created_at DESC);

    -- Club Site: Tea Party Public Chatroom & Multiplayer Party Game Stats
    CREATE TABLE IF NOT EXISTS public_chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL DEFAULT 'main',
      author_qq TEXT NOT NULL,
      author_nickname TEXT NOT NULL,
      author_char_name TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'user',
      content TEXT NOT NULL DEFAULT '',
      images_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_public_chat_room_time
      ON public_chat_messages(room_id, created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS party_player_stats (
      qq TEXT PRIMARY KEY REFERENCES users(qq) ON DELETE CASCADE,
      party_nickname TEXT NOT NULL DEFAULT '',
      dice_max_count INTEGER NOT NULL DEFAULT 0,
      dice_min_count INTEGER NOT NULL DEFAULT 0,
      tl_score INTEGER NOT NULL DEFAULT 0,
      tl_streak INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);

  // Safe backwards-compatible migrations for live production campus.db
  const ensureColumn = (table, column, ddl) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
    }
  };
  ensureColumn("direct_messages", "images_json", "images_json TEXT NOT NULL DEFAULT '[]'");
  ensureColumn("users", "avatar_url", "avatar_url TEXT NOT NULL DEFAULT ''");
  ensureColumn("bbs_posts", "edited_at", "edited_at INTEGER");
  ensureColumn("party_player_stats", "party_nickname", "party_nickname TEXT NOT NULL DEFAULT ''");

  return db;
}

export function loadCharacterOverrideMap(db) {
  const rows = db.prepare("SELECT char_id, override_json FROM character_overrides").all();
  const map = new Map();
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.override_json || "{}");
      if (parsed && typeof parsed === "object") {
        map.set(r.char_id, parsed);
      }
    } catch {
      // ignore malformed override
    }
  }
  return map;
}

export function mergeCharacterWithOverride(db, baseChar) {
  if (!baseChar) return null;
  const row = db
    .prepare("SELECT override_json FROM character_overrides WHERE char_id = ?")
    .get(baseChar.charId);
  if (!row) return baseChar;
  try {
    const ov = JSON.parse(row.override_json || "{}");
    return { ...baseChar, ...ov, charId: baseChar.charId };
  } catch {
    return baseChar;
  }
}

export function saveCharacterOverride(db, charId, patch) {
  const existingRow = db
    .prepare("SELECT override_json FROM character_overrides WHERE char_id = ?")
    .get(charId);
  let prev = {};
  if (existingRow) {
    try {
      prev = JSON.parse(existingRow.override_json || "{}");
    } catch {
      prev = {};
    }
  }
  const merged = { ...prev, ...patch };
  db.prepare(
    `
    INSERT INTO character_overrides (char_id, override_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(char_id) DO UPDATE SET override_json = excluded.override_json, updated_at = excluded.updated_at
  `,
  ).run(charId, JSON.stringify(merged), Date.now());
  return merged;
}

export function seedWhitelistIfNeeded(db) {
  const whitelistPath = path.join(SERVER_ROOT, "whitelist.json");
  const examplePath = path.join(SERVER_ROOT, "whitelist.example.json");
  const sourcePath = fs.existsSync(whitelistPath) ? whitelistPath : examplePath;

  if (!fs.existsSync(sourcePath)) return 0;

  const data = JSON.parse(fs.readFileSync(sourcePath, "utf-8"));
  const users = Array.isArray(data.users) ? data.users : [];
  const now = Date.now();

  const existsStmt = db.prepare("SELECT qq, bound_char_id FROM users WHERE qq = ?");
  const charTakenStmt = db.prepare("SELECT qq FROM users WHERE bound_char_id = ?");
  const assignStmt = db.prepare("UPDATE users SET bound_char_id = ? WHERE qq = ?");
  const insertStmt = db.prepare(`
    INSERT INTO users (qq, nickname, password_hash, role, bound_char_id, must_change_password, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  let added = 0;
  for (const u of users) {
    const qq = String(u.qq || "").trim();
    if (!qq) continue;
    const boundCharId = u.boundCharId ? String(u.boundCharId) : null;
    const existing = existsStmt.get(qq);
    if (existing) {
      if (!existing.bound_char_id && boundCharId && !charTakenStmt.get(boundCharId)) {
        assignStmt.run(boundCharId, qq);
      }
      continue;
    }

    const nickname = String(u.nickname || `同学${qq}`).trim();
    const initialPassword = String(u.initialPassword || `chitosei${qq}`);
    const role = u.role === "admin" ? "admin" : "member";
    const safeCharId = boundCharId && !charTakenStmt.get(boundCharId) ? boundCharId : null;

    insertStmt.run(
      qq,
      nickname,
      hashPassword(initialPassword),
      role,
      safeCharId,
      1,
      now,
    );
    added += 1;
  }

  // Seed one pinned welcome notice post if BBS is completely empty
  const postCount = db.prepare("SELECT COUNT(*) AS cnt FROM bbs_posts").get();
  if (postCount && postCount.cnt === 0) {
    const adminRow = db
      .prepare("SELECT qq, nickname FROM users ORDER BY role = 'admin' DESC, created_at ASC LIMIT 1")
      .get();
    if (adminRow) {
      db.prepare(`
        INSERT INTO bbs_posts (
          board, author_qq, author_nickname, author_char_name, is_anonymous,
          title, content, images_json, is_pinned, is_featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, ?, ?, '[]', 1, 1, ?, ?)
      `).run(
        "notice",
        adminRow.qq,
        adminRow.nickname,
        "学生会公告",
        "欢迎来到「千岁樱学园」校内 BBS！",
        "这里是千岁樱女高熟人专属论坛（chitoseiblog.qingfengyunzhu.date），与游戏内角色手机实时互通。\n\n" +
          "• 【校园日常】：分享日常吐槽、约时间上线逛校园\n" +
          "• 【摄影相册】：用手机相机拍完合影后，从本地相册挑选满意的照片传图床发帖\n" +
          "• 【匿名模式】：发帖和回复都支持一键开启「匿名」，前台将显示为「千岁樱匿名同学」\n\n" +
          "全站仅限白名单好友访问，禁止外部收录，放心发帖玩耍吧！",
        now,
        now,
      );
    }
  }

  return added;
}

export function createSession(db, qq, ttlDays = 30) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const expiresAt = now + ttlDays * 24 * 60 * 60 * 1000;
  db.prepare(
    "INSERT INTO sessions (token, qq, created_at, expires_at) VALUES (?, ?, ?, ?)",
  ).run(token, qq, now, expiresAt);
  return { token, expiresAt };
}

export function getUserByToken(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `
      SELECT u.qq, u.nickname, u.role, u.bound_char_id, u.must_change_password, s.expires_at
      FROM sessions s
      JOIN users u ON u.qq = s.qq
      WHERE s.token = ?
    `,
    )
    .get(token);

  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }
  return {
    qq: row.qq,
    nickname: row.nickname,
    role: row.role,
    boundCharId: row.bound_char_id || null,
    mustChangePassword: Boolean(row.must_change_password),
  };
}
