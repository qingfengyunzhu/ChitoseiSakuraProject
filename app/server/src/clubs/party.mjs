import crypto from "node:crypto";
import { WebSocketServer } from "ws";

import { loadCharacterOverrideMap } from "../db.mjs";

const MAX_CHAT_IMAGES = 4;
const SOUP_VOTE_DURATION_MS = 10_000;
const PARTY_KV_KEY = "party_room_state";
const DICE_COOLDOWN_MS = 2_000;
const CHAT_RATE_WINDOW_MS = 1_500;
const CHAT_RATE_MAX = 3;

function sanitizeImageUrls(rawImages, maxCount = MAX_CHAT_IMAGES) {
  if (!Array.isArray(rawImages)) return [];
  const out = [];
  for (const item of rawImages) {
    const u = String(item || "").trim();
    if (/^\/api\/images\/[0-9a-f-]{32,40}\.(png|jpg|webp|gif)$/i.test(u)) {
      if (!out.includes(u)) out.push(u);
    }
    if (out.length >= maxCount) break;
  }
  return out;
}

function rollDie1to6() {
  return crypto.randomInt(1, 7);
}

/**
 * Generates initial dice roll + automatic tie-breaker re-rolls until
 * strictly 1 unique Maximum player and 1 unique Minimum player emerge.
 */
function generateDiceSequence(players) {
  const rounds = [];
  let safety = 0;
  let initialRolls = [];
  let maxVal = 0;
  let minVal = 0;

  do {
    safety += 1;
    initialRolls = players.map((p) => ({
      qq: p.qq,
      nickname: p.nickname,
      avatarUrl: p.avatarUrl,
      val: rollDie1to6(),
    }));
    const vals = initialRolls.map((r) => r.val);
    maxVal = Math.max(...vals);
    minVal = Math.min(...vals);

    if (maxVal === minVal && safety < 15) {
      rounds.push({
        title: `第 ${rounds.length + 1} 轮 · 全员同点重掷`,
        note: `全员同为 ${maxVal} 点，自动重掷`,
        rolls: initialRolls,
      });
    } else {
      break;
    }
  } while (safety < 15);

  if (maxVal === minVal && initialRolls.length >= 2) {
    initialRolls[0].val = 6;
    initialRolls[1].val = 1;
    maxVal = 6;
    minVal = 1;
  }

  let maxTied = initialRolls.filter((r) => r.val === maxVal);
  let minTied = initialRolls.filter((r) => r.val === minVal);

  const tieParts = [];
  if (maxTied.length > 1) {
    tieParts.push(`最大 ${maxVal} 点并列（${maxTied.map((x) => x.nickname).join("、")}）`);
  }
  if (minTied.length > 1) {
    tieParts.push(`最小 ${minVal} 点并列（${minTied.map((x) => x.nickname).join("、")}）`);
  }

  rounds.push({
    title: `第 ${rounds.length + 1} 轮 · 全员掷骰`,
    note: tieParts.length > 0 ? `${tieParts.join("；")}，并列加赛` : "已决出唯一最大与最小",
    rolls: initialRolls,
  });

  let maxGuard = 0;
  while (maxTied.length > 1 && maxGuard < 15) {
    maxGuard += 1;
    const subRolls = maxTied.map((p) => ({
      qq: p.qq,
      nickname: p.nickname,
      avatarUrl: p.avatarUrl,
      val: rollDie1to6(),
    }));
    if (maxGuard === 15) {
      subRolls[0].val = 6;
      for (let i = 1; i < subRolls.length; i += 1) subRolls[i].val = 1;
    }
    const hi = Math.max(...subRolls.map((r) => r.val));
    const nextMax = subRolls.filter((r) => r.val === hi);
    rounds.push({
      title: `最大加赛（${maxTied.map((x) => x.nickname).join(" vs ")}）`,
      note:
        nextMax.length > 1
          ? `${nextMax.length} 人并列 ${hi} 点，继续重掷`
          : `${nextMax[0].nickname} 以 ${hi} 点锁定出题方`,
      rolls: subRolls,
    });
    maxTied = nextMax;
  }

  let minGuard = 0;
  while (minTied.length > 1 && minGuard < 15) {
    minGuard += 1;
    const subRolls = minTied.map((p) => ({
      qq: p.qq,
      nickname: p.nickname,
      avatarUrl: p.avatarUrl,
      val: rollDie1to6(),
    }));
    if (minGuard === 15) {
      subRolls[0].val = 1;
      for (let i = 1; i < subRolls.length; i += 1) subRolls[i].val = 6;
    }
    const lo = Math.min(...subRolls.map((r) => r.val));
    const nextMin = subRolls.filter((r) => r.val === lo);
    rounds.push({
      title: `最小加赛（${minTied.map((x) => x.nickname).join(" vs ")}）`,
      note:
        nextMin.length > 1
          ? `${nextMin.length} 人并列 ${lo} 点，继续重掷`
          : `${nextMin[0].nickname} 以 ${lo} 点锁定答题方`,
      rolls: subRolls,
    });
    minTied = nextMin;
  }

  return {
    runId: `dice_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    createdAt: Date.now(),
    rounds,
    winnerQq: maxTied[0].qq,
    winnerNickname: maxTied[0].nickname,
    loserQq: minTied[0].qq,
    loserNickname: minTied[0].nickname,
  };
}

function computePresenterScore(correctCount, totalVoters) {
  if (totalVoters <= 0) return 0;
  if (correctCount === 0) return 5;
  if (correctCount === totalVoters) return 0;
  const ratio = correctCount / totalVoters;
  return ratio <= 0.5 ? 3 : 1;
}

// ============================================================================
// Live In-Memory Party Room State + Dedicated WebSocket Server
// ============================================================================
const partyWss = new WebSocketServer({
  noServer: true,
  maxPayload: 64 * 1024,
});

/** @type {Map<string, Set<import('ws').WebSocket>>} */
const partyClientsByQq = new Map();
/** @type {Map<string, number>} */
const joinedAtByQq = new Map();
/** @type {Map<string, number[]>} */
const chatRateByQq = new Map();

let lastDiceRollAt = 0;
let partyHeartbeatTimer = null;

function createEmptyDiceState() {
  return {
    runId: "",
    createdAt: 0,
    rounds: [],
    winnerQq: "",
    winnerNickname: "",
    loserQq: "",
    loserNickname: "",
  };
}

function createEmptyTlState(presenterQq = "", variant = "2t1l") {
  return {
    roundId: `tl_${Date.now().toString(36)}`,
    variant: variant === "2l1t" ? "2l1t" : "2t1l",
    stage: "setup", // 'setup' | 'voting' | 'revealed'
    presenterQq,
    options: ["", "", ""],
    secretIdx: 0,
    votes: {}, // { [qq]: 0 | 1 | 2 }
    revealedIdx: -1,
    settlementLines: [],
  };
}

function createEmptySoupState(presenterQq = "") {
  return {
    soupId: `sp_${Date.now().toString(36)}`,
    stage: "setup", // 'setup' | 'playing' | 'ended'
    subStage: "idle", // 'idle' | 'voting_q' | 'awaiting_ans'
    presenterQq,
    maxQuestions: 15,
    surface: "",
    truth: "",
    truthRevealed: false,
    pendingQ: null,
    voteTimer: null,
    lastRejectMsg: "",
    history: [],
  };
}

const roomState = {
  hostMode: "rotate", // 'rotate' | 'volunteer'
  hostQq: "",
  dice: createEmptyDiceState(),
  tl: createEmptyTlState("", "2t1l"),
  soup: createEmptySoupState(""),
};

let boundDb = null;
let boundCharById = null;

// ============================================================================
// Persistence via world_kv (survives server restarts without losing active games)
// ============================================================================
function persistRoomState(db) {
  const targetDb = db || boundDb;
  if (!targetDb) return;
  try {
    const soupCopy = {
      soupId: roomState.soup.soupId,
      stage: roomState.soup.stage,
      subStage: roomState.soup.subStage === "voting_q" ? "idle" : roomState.soup.subStage,
      presenterQq: roomState.soup.presenterQq,
      maxQuestions: roomState.soup.maxQuestions,
      surface: roomState.soup.surface,
      truth: roomState.soup.truth,
      truthRevealed: roomState.soup.truthRevealed,
      pendingQ: roomState.soup.subStage === "awaiting_ans" ? roomState.soup.pendingQ : null,
      lastRejectMsg: roomState.soup.lastRejectMsg,
      history: roomState.soup.history,
    };
    const payload = {
      hostMode: roomState.hostMode,
      dice: roomState.dice,
      tl: roomState.tl,
      soup: soupCopy,
    };
    targetDb
      .prepare(
        `
        INSERT INTO world_kv (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
      `,
      )
      .run(PARTY_KV_KEY, JSON.stringify(payload), Date.now());
  } catch (err) {
    console.warn("[Party] Failed to persist room state:", err?.message || err);
  }
}

function loadPersistedRoomState(db) {
  if (!db) return;
  try {
    const row = db
      .prepare("SELECT value_json FROM world_kv WHERE key = ?")
      .get(PARTY_KV_KEY);
    if (!row || !row.value_json) return;
    const saved = JSON.parse(row.value_json);
    if (!saved || typeof saved !== "object") return;

    if (saved.hostMode === "volunteer" || saved.hostMode === "rotate") {
      roomState.hostMode = saved.hostMode;
    }
    if (saved.dice && typeof saved.dice === "object" && Array.isArray(saved.dice.rounds)) {
      roomState.dice = {
        runId: String(saved.dice.runId || ""),
        createdAt: Number(saved.dice.createdAt) || 0,
        rounds: saved.dice.rounds,
        winnerQq: String(saved.dice.winnerQq || ""),
        winnerNickname: String(saved.dice.winnerNickname || ""),
        loserQq: String(saved.dice.loserQq || ""),
        loserNickname: String(saved.dice.loserNickname || ""),
      };
    }
    if (saved.tl && typeof saved.tl === "object") {
      const stage = ["setup", "voting", "revealed"].includes(saved.tl.stage)
        ? saved.tl.stage
        : "setup";
      roomState.tl = {
        roundId: String(saved.tl.roundId || `tl_${Date.now().toString(36)}`),
        variant: saved.tl.variant === "2l1t" ? "2l1t" : "2t1l",
        stage,
        presenterQq: String(saved.tl.presenterQq || ""),
        options:
          Array.isArray(saved.tl.options) && saved.tl.options.length === 3
            ? saved.tl.options.map((x) => String(x || ""))
            : ["", "", ""],
        secretIdx: [0, 1, 2].includes(Number(saved.tl.secretIdx)) ? Number(saved.tl.secretIdx) : 0,
        votes: saved.tl.votes && typeof saved.tl.votes === "object" ? saved.tl.votes : {},
        revealedIdx: Number.isInteger(saved.tl.revealedIdx) ? saved.tl.revealedIdx : -1,
        settlementLines: Array.isArray(saved.tl.settlementLines)
          ? saved.tl.settlementLines.map((x) => String(x || ""))
          : [],
      };
    }
    if (saved.soup && typeof saved.soup === "object") {
      const stage = ["setup", "playing", "ended"].includes(saved.soup.stage)
        ? saved.soup.stage
        : "setup";
      const subStage =
        stage === "playing" && saved.soup.subStage === "awaiting_ans" && saved.soup.pendingQ
          ? "awaiting_ans"
          : "idle";
      roomState.soup = {
        soupId: String(saved.soup.soupId || `sp_${Date.now().toString(36)}`),
        stage,
        subStage,
        presenterQq: String(saved.soup.presenterQq || ""),
        maxQuestions: Math.min(99, Math.max(1, Number(saved.soup.maxQuestions) || 15)),
        surface: String(saved.soup.surface || ""),
        truth: String(saved.soup.truth || ""),
        truthRevealed: Boolean(saved.soup.truthRevealed),
        pendingQ: subStage === "awaiting_ans" ? saved.soup.pendingQ : null,
        voteTimer: null,
        lastRejectMsg: String(saved.soup.lastRejectMsg || ""),
        history: Array.isArray(saved.soup.history) ? saved.soup.history : [],
      };
    }
  } catch (err) {
    console.warn("[Party] Failed to load persisted room state:", err?.message || err);
  }
}

export function initPartyModule(db, characterById) {
  boundDb = db;
  boundCharById = characterById;
  loadPersistedRoomState(db);
  startPartyHeartbeat();
}

export function stopPartyHeartbeat() {
  if (partyHeartbeatTimer) {
    clearInterval(partyHeartbeatTimer);
    partyHeartbeatTimer = null;
  }
  clearSoupVoteTimer();
}

function startPartyHeartbeat() {
  if (partyHeartbeatTimer) return;
  partyHeartbeatTimer = setInterval(() => {
    let anyRemoved = false;
    for (const [qq, sockets] of partyClientsByQq.entries()) {
      for (const ws of Array.from(sockets)) {
        if (ws.readyState !== 1) {
          sockets.delete(ws);
          anyRemoved = true;
          continue;
        }
        if (ws._partyAlive === false) {
          sockets.delete(ws);
          try {
            ws.terminate();
          } catch {
            // ignore
          }
          anyRemoved = true;
          continue;
        }
        ws._partyAlive = false;
        try {
          ws.ping();
        } catch {
          sockets.delete(ws);
          anyRemoved = true;
        }
      }
      if (sockets.size === 0) {
        partyClientsByQq.delete(qq);
        joinedAtByQq.delete(qq);
        anyRemoved = true;
      }
    }
    // Prune stale chat rate buckets
    const now = Date.now();
    for (const [qq, stamps] of chatRateByQq.entries()) {
      const fresh = stamps.filter((ts) => now - ts < CHAT_RATE_WINDOW_MS);
      if (fresh.length === 0) chatRateByQq.delete(qq);
      else chatRateByQq.set(qq, fresh);
    }
    if (anyRemoved) {
      if (roomState.soup.stage === "playing" && roomState.soup.subStage === "voting_q") {
        evaluateSoupVote(false);
      }
      ensureValidHost();
      broadcastPartyState();
    }
  }, 30_000);
}

// ============================================================================
// Roster, Independent Party Nickname & Profile Helpers
// ============================================================================
function getOnlineQqsOrdered() {
  const activeQqs = [];
  for (const [qq, sockets] of partyClientsByQq.entries()) {
    let hasOpen = false;
    for (const s of sockets) {
      if (s.readyState === 1) {
        hasOpen = true;
        break;
      }
    }
    if (hasOpen) activeQqs.push(qq);
  }
  activeQqs.sort((a, b) => (joinedAtByQq.get(a) || 0) - (joinedAtByQq.get(b) || 0));
  return activeQqs;
}

function ensureValidHost() {
  const online = getOnlineQqsOrdered();
  if (online.length === 0) {
    roomState.hostQq = "";
    return;
  }
  if (roomState.hostQq && online.includes(roomState.hostQq)) {
    syncSetupPresenters();
    return;
  }
  if (roomState.hostMode === "rotate") {
    roomState.hostQq = online[0];
  } else {
    roomState.hostQq = "";
  }
  syncSetupPresenters();
}

function syncSetupPresenters() {
  if (roomState.tl.stage === "setup") {
    roomState.tl.presenterQq = roomState.hostQq;
  }
  if (roomState.soup.stage === "setup") {
    roomState.soup.presenterQq = roomState.hostQq;
  }
}

function ensurePlayerStatsRow(db, qq) {
  db.prepare(
    `
    INSERT INTO party_player_stats (qq, party_nickname, dice_max_count, dice_min_count, tl_score, tl_streak, updated_at)
    VALUES (?, '', 0, 0, 0, 0, ?)
    ON CONFLICT(qq) DO NOTHING
  `,
  ).run(qq, Date.now());
}

/**
 * Resolves a member's independent Tea Party display name:
 * prefers party_player_stats.party_nickname, falls back to users.nickname.
 */
function getPlayerPartyProfile(db, qq, fallbackNickname = "") {
  const u = db
    .prepare("SELECT qq, nickname, role, bound_char_id, avatar_url FROM users WHERE qq = ?")
    .get(qq);
  const st = db
    .prepare("SELECT party_nickname FROM party_player_stats WHERE qq = ?")
    .get(qq);
  const partyNickname = String(st?.party_nickname || "").trim();
  const campusNickname = String(u?.nickname || fallbackNickname || qq).trim();
  return {
    qq,
    displayNickname: partyNickname || campusNickname,
    partyNickname,
    campusNickname,
    role: u?.role || "member",
    boundCharId: u?.bound_char_id || null,
    avatarUrlRaw: u?.avatar_url || "",
  };
}

function buildOnlinePlayersList(db, characterById) {
  const onlineQqs = getOnlineQqsOrdered();
  if (onlineQqs.length === 0) return [];
  const overrideMap = loadCharacterOverrideMap(db);
  const userStmt = db.prepare(
    "SELECT qq, nickname, role, bound_char_id, avatar_url FROM users WHERE qq = ?",
  );
  const statStmt = db.prepare(
    "SELECT party_nickname, dice_max_count, dice_min_count, tl_score, tl_streak FROM party_player_stats WHERE qq = ?",
  );

  const list = [];
  for (const qq of onlineQqs) {
    const u = userStmt.get(qq);
    if (!u) continue;
    ensurePlayerStatsRow(db, qq);
    const st = statStmt.get(qq) || {
      party_nickname: "",
      dice_max_count: 0,
      dice_min_count: 0,
      tl_score: 0,
      tl_streak: 0,
    };
    const cid = u.bound_char_id || null;
    const baseCh = cid && characterById ? characterById.get(cid) || null : null;
    const ov = cid ? overrideMap.get(cid) || null : null;
    const charName = (ov && ov.name) || (baseCh && baseCh.name) || "";
    const charAlias = (ov && ov.alias) || (baseCh && baseCh.alias) || "";
    const avatarUrl =
      (ov && typeof ov.portraitUrl === "string" && ov.portraitUrl) ||
      (u.avatar_url && String(u.avatar_url)) ||
      (cid ? `/assets/portraits/${cid}.webp` : "");

    const partyNickname = String(st.party_nickname || "").trim();
    const displayNickname = partyNickname || u.nickname;

    list.push({
      qq: u.qq,
      nickname: displayNickname,
      campusNickname: u.nickname,
      partyNickname,
      role: u.role,
      charName,
      charAlias,
      avatarUrl,
      joinedAt: joinedAtByQq.get(qq) || 0,
      diceMaxCount: Number(st.dice_max_count) || 0,
      diceMinCount: Number(st.dice_min_count) || 0,
      tlScore: Number(st.tl_score) || 0,
      tlStreak: Number(st.tl_streak) || 0,
    });
  }
  return list;
}

function getRecentChatMessages(db, characterById, limit = 80) {
  const overrideMap = loadCharacterOverrideMap(db);
  const rows = db
    .prepare(
      `
      SELECT m.*, u.bound_char_id, u.avatar_url, u.nickname AS campus_nickname,
             ps.party_nickname AS cur_party_nickname
      FROM public_chat_messages m
      LEFT JOIN users u ON u.qq = m.author_qq
      LEFT JOIN party_player_stats ps ON ps.qq = m.author_qq
      WHERE m.room_id = 'main'
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ?
    `,
    )
    .all(limit)
    .reverse();

  return rows.map((r) => {
    let images = [];
    try {
      images = JSON.parse(r.images_json || "[]");
    } catch {
      images = [];
    }
    const cid = r.bound_char_id || null;
    const baseCh = cid && characterById ? characterById.get(cid) || null : null;
    const ov = cid ? overrideMap.get(cid) || null : null;
    const resolvedCharName =
      r.kind === "system"
        ? ""
        : (ov && ov.name) || (baseCh && baseCh.name) || r.author_char_name || "";
    const avatarUrl =
      r.kind === "system"
        ? ""
        : (ov && typeof ov.portraitUrl === "string" && ov.portraitUrl) ||
          (r.avatar_url && String(r.avatar_url)) ||
          (cid ? `/assets/portraits/${cid}.webp` : "");
    const resolvedNickname =
      r.kind === "system"
        ? r.author_nickname
        : String(r.cur_party_nickname || "").trim() ||
          r.campus_nickname ||
          r.author_nickname;
    return {
      id: r.id,
      authorQq: r.author_qq,
      authorNickname: resolvedNickname,
      authorCharName: resolvedCharName,
      authorAvatarUrl: avatarUrl,
      kind: r.kind || "user",
      content: r.content || "",
      images: Array.isArray(images) ? images : [],
      createdAt: r.created_at,
    };
  });
}

function insertPublicChatMessage(
  db,
  characterById,
  { authorQq, authorNickname, boundCharId, kind = "user", content, images = [] },
) {
  const now = Date.now();
  const overrideMap = loadCharacterOverrideMap(db);
  const profile =
    kind === "system" ? null : getPlayerPartyProfile(db, authorQq, authorNickname);
  const cid = profile?.boundCharId || boundCharId || null;
  const baseCh = cid && characterById ? characterById.get(cid) || null : null;
  const ov = cid ? overrideMap.get(cid) || null : null;
  const charName =
    kind === "system" ? "" : (ov && ov.name) || (baseCh && baseCh.name) || "";
  const displayNickname =
    kind === "system" ? authorNickname : profile?.displayNickname || authorNickname;

  const info = db
    .prepare(
      `
      INSERT INTO public_chat_messages (
        room_id, author_qq, author_nickname, author_char_name, kind, content, images_json, created_at
      ) VALUES ('main', ?, ?, ?, ?, ?, ?, ?)
    `,
    )
    .run(
      authorQq,
      displayNickname,
      charName,
      kind,
      content,
      JSON.stringify(images),
      now,
    );

  // Keep table bounded to last 500 messages so DB stays compact
  db.prepare(
    `
    DELETE FROM public_chat_messages
    WHERE room_id = 'main' AND id NOT IN (
      SELECT id FROM public_chat_messages WHERE room_id = 'main' ORDER BY id DESC LIMIT 500
    )
  `,
  ).run();

  const avatarUrl =
    kind === "system"
      ? ""
      : (ov && typeof ov.portraitUrl === "string" && ov.portraitUrl) ||
        (profile?.avatarUrlRaw && String(profile.avatarUrlRaw)) ||
        (cid ? `/assets/portraits/${cid}.webp` : "");

  return {
    id: Number(info.lastInsertRowid),
    authorQq,
    authorNickname: displayNickname,
    authorCharName: charName,
    authorAvatarUrl: avatarUrl,
    kind,
    content,
    images,
    createdAt: now,
  };
}

function getSoupGuesserQqs() {
  return getOnlineQqsOrdered().filter((qq) => qq !== roomState.soup.presenterQq);
}

function getSoupRequiredYes(guesserCount) {
  if (guesserCount <= 1) return 1;
  if (guesserCount === 2) return 2;
  return Math.ceil(guesserCount / 2);
}

export function getPartySummary() {
  ensureValidHost();
  const onlineCount = getOnlineQqsOrdered().length;
  let activeGame = "";
  if (roomState.soup.stage === "playing") {
    activeGame = "海龟汤进行中";
  } else if (roomState.tl.stage === "voting") {
    activeGame = roomState.tl.variant === "2t1l" ? "两真一假投票中" : "两假一真投票中";
  }
  return {
    id: "party",
    onlineCount,
    activeGame,
    hostMode: roomState.hostMode,
  };
}

/**
 * Builds a viewer-safe snapshot (hides TL secretIdx during voting, hides dark-ballot choices
 * of peers until reveal, and hides Soup truth from non-presenters until revealed).
 */
function buildRoomSnapshotForViewer(db, characterById, viewerQq) {
  ensureValidHost();
  const players = buildOnlinePlayersList(db, characterById);
  const viewerProfile = getPlayerPartyProfile(db, viewerQq);
  const tl = roomState.tl;
  const isRevealed = tl.stage === "revealed";
  const votedQqs = Object.keys(tl.votes);
  const myVote = tl.votes[viewerQq] !== undefined ? tl.votes[viewerQq] : null;
  const tlPresenterProfile = tl.presenterQq
    ? getPlayerPartyProfile(db, tl.presenterQq)
    : null;

  const soup = roomState.soup;
  const guessers = getSoupGuesserQqs();
  const reqYes = getSoupRequiredYes(guessers.length);
  const soupPresenterProfile = soup.presenterQq
    ? getPlayerPartyProfile(db, soup.presenterQq)
    : null;
  const soupPresenterOnline = Boolean(
    soup.presenterQq && players.some((p) => p.qq === soup.presenterQq),
  );

  let pendingQView = null;
  if (soup.pendingQ) {
    const yesCount = guessers.filter((qq) => soup.pendingQ.votes[qq] === "yes").length;
    pendingQView = {
      qId: soup.pendingQ.qId,
      text: soup.pendingQ.text,
      proposerQq: soup.pendingQ.proposerQq,
      proposerNickname: soup.pendingQ.proposerNickname,
      yesCount,
      requiredYes: reqYes,
      guesserCount: guessers.length,
      myVote: soup.pendingQ.votes[viewerQq] || null,
      remainingMs: Math.max(0, soup.pendingQ.endsAt - Date.now()),
    };
  }

  return {
    myDisplayNickname: viewerProfile.displayNickname,
    myPartyNickname: viewerProfile.partyNickname,
    myCampusNickname: viewerProfile.campusNickname,
    hostMode: roomState.hostMode,
    hostQq: roomState.hostQq,
    players,
    dice: roomState.dice,
    tl: {
      roundId: tl.roundId,
      variant: tl.variant,
      stage: tl.stage,
      presenterQq: tl.presenterQq,
      presenterNickname: tlPresenterProfile?.displayNickname || "",
      options: tl.options,
      mySecretIdx: viewerQq === tl.presenterQq ? tl.secretIdx : null,
      votedQqs,
      myVote,
      revealedIdx: isRevealed ? tl.revealedIdx : -1,
      revealedVotes: isRevealed ? tl.votes : null,
      settlementLines: tl.settlementLines,
    },
    soup: {
      soupId: soup.soupId,
      stage: soup.stage,
      subStage: soup.subStage,
      presenterQq: soup.presenterQq,
      presenterNickname: soupPresenterProfile?.displayNickname || "",
      presenterOnline: soupPresenterOnline,
      maxQuestions: soup.maxQuestions,
      surface: soup.surface,
      truth: soup.truthRevealed || viewerQq === soup.presenterQq ? soup.truth : "",
      truthRevealed: soup.truthRevealed,
      requiredYes: reqYes,
      guesserCount: guessers.length,
      pendingQ: pendingQView,
      lastRejectMsg: soup.lastRejectMsg,
      history: soup.history,
    },
  };
}

function broadcastPartyState() {
  if (!boundDb) return;
  for (const [qq, sockets] of partyClientsByQq.entries()) {
    const snap = buildRoomSnapshotForViewer(boundDb, boundCharById, qq);
    const payload = JSON.stringify({ type: "party_state", state: snap });
    for (const ws of sockets) {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }
}

function broadcastPartyEvent(eventPayload) {
  const raw = JSON.stringify(eventPayload);
  for (const sockets of partyClientsByQq.values()) {
    for (const ws of sockets) {
      if (ws.readyState === 1) {
        ws.send(raw);
      }
    }
  }
}

function postSystemNotice(db, characterById, text) {
  const msg = insertPublicChatMessage(db, characterById, {
    authorQq: "system",
    authorNickname: "茶话会播报",
    boundCharId: null,
    kind: "system",
    content: text,
    images: [],
  });
  broadcastPartyEvent({ type: "party_chat", message: msg });
}

function clearSoupVoteTimer() {
  if (roomState.soup.voteTimer) {
    clearTimeout(roomState.soup.voteTimer);
    roomState.soup.voteTimer = null;
  }
}

function evaluateSoupVote(isTimeout = false) {
  const pq = roomState.soup.pendingQ;
  if (!pq || roomState.soup.subStage !== "voting_q") return;

  const guessers = getSoupGuesserQqs();
  const totalV = guessers.length;
  const reqYes = getSoupRequiredYes(totalV);

  let yesCnt = 0;
  let noCnt = 0;
  for (const qq of guessers) {
    if (pq.votes[qq] === "yes") yesCnt += 1;
    else if (pq.votes[qq] === "no") noCnt += 1;
  }

  if (yesCnt >= reqYes) {
    clearSoupVoteTimer();
    roomState.soup.subStage = "awaiting_ans";
    roomState.soup.lastRejectMsg = "";
    persistRoomState(boundDb);
    broadcastPartyState();
  } else if (isTimeout || totalV - noCnt < reqYes) {
    clearSoupVoteTimer();
    roomState.soup.subStage = "idle";
    roomState.soup.pendingQ = null;
    roomState.soup.lastRejectMsg = `上一题同意 ${yesCnt}/${totalV}（需 ${reqYes} 人），未通过`;
    persistRoomState(boundDb);
    broadcastPartyState();
  }
}

function executePartyAction(db, characterById, user, body) {
  boundDb = db;
  boundCharById = characterById;
  ensureValidHost();

  const action = String(body.action || "").trim();
  const onlinePlayers = buildOnlinePlayersList(db, characterById);
  const isOnlineInRoom = onlinePlayers.some((p) => p.qq === user.qq);
  const isHost = roomState.hostQq === user.qq;
  const isAdmin = user.role === "admin";
  const hasHost = Boolean(roomState.hostQq && onlinePlayers.some((p) => p.qq === roomState.hostQq));
  const actorProfile = getPlayerPartyProfile(db, user.qq, user.nickname);
  const actorName = actorProfile.displayNickname;

  // 0. Independent Tea Party Nickname (never modifies users.nickname)
  if (action === "set_nickname") {
    const nextNick = String(body.nickname ?? "").trim().slice(0, 20);
    ensurePlayerStatsRow(db, user.qq);
    db.prepare(
      "UPDATE party_player_stats SET party_nickname = ?, updated_at = ? WHERE qq = ?",
    ).run(nextNick, Date.now(), user.qq);
    broadcastPartyState();
    const updated = getPlayerPartyProfile(db, user.qq, user.nickname);
    return {
      ok: true,
      partyNickname: updated.partyNickname,
      displayNickname: updated.displayNickname,
    };
  }

  // 1. Host Mode & Host Rotation / Volunteering
  if (action === "set_host_mode") {
    if (!isHost && !isAdmin && hasHost) {
      throw new Error("仅当前房主或管理员可切换模式");
    }
    if (!isOnlineInRoom && !isAdmin) {
      throw new Error("请先进入茶话会房间");
    }
    const nextMode = body.mode === "volunteer" ? "volunteer" : "rotate";
    roomState.hostMode = nextMode;
    ensureValidHost();
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "rotate_host") {
    if (!isHost && !isAdmin && hasHost) {
      throw new Error("仅当前房主或管理员可轮换房主");
    }
    if (onlinePlayers.length < 2) return { ok: true };
    const idx = onlinePlayers.findIndex((p) => p.qq === roomState.hostQq);
    const nextP = onlinePlayers[(idx + 1) % onlinePlayers.length];
    roomState.hostQq = nextP.qq;
    syncSetupPresenters();
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "volunteer_host") {
    if (!isOnlineInRoom) {
      throw new Error("请先进入茶话会房间");
    }
    if (roomState.hostMode !== "volunteer" && hasHost) {
      throw new Error("当前为轮流当房主模式");
    }
    const activeRoundRunning =
      roomState.tl.stage === "voting" || roomState.soup.stage === "playing";
    if (hasHost && roomState.hostQq !== user.qq && activeRoundRunning && !isAdmin) {
      throw new Error("对局进行中，暂不可抢占房主");
    }
    roomState.hostQq = user.qq;
    syncSetupPresenters();
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "yield_host") {
    if (!isHost && !isAdmin) {
      throw new Error("仅当前房主可让出房主");
    }
    if (roomState.hostMode === "rotate" && onlinePlayers.length >= 2) {
      const idx = onlinePlayers.findIndex((p) => p.qq === roomState.hostQq);
      roomState.hostQq = onlinePlayers[(idx + 1) % onlinePlayers.length].qq;
    } else {
      roomState.hostQq = "";
    }
    syncSetupPresenters();
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  // 2. Game 1: Dice Truth or Dare
  if (action === "dice_roll") {
    if (!isHost) throw new Error("仅当前房主可发起掷骰");
    if (onlinePlayers.length < 2) throw new Error("房间内至少需 2 名在线成员");
    const now = Date.now();
    if (now - lastDiceRollAt < DICE_COOLDOWN_MS) {
      throw new Error("掷骰冷却中，请稍候");
    }
    lastDiceRollAt = now;

    const seq = generateDiceSequence(onlinePlayers);
    roomState.dice = seq;

    ensurePlayerStatsRow(db, seq.winnerQq);
    ensurePlayerStatsRow(db, seq.loserQq);
    db.prepare(
      "UPDATE party_player_stats SET dice_max_count = dice_max_count + 1, updated_at = ? WHERE qq = ?",
    ).run(now, seq.winnerQq);
    db.prepare(
      "UPDATE party_player_stats SET dice_min_count = dice_min_count + 1, updated_at = ? WHERE qq = ?",
    ).run(now, seq.loserQq);

    persistRoomState(db);
    broadcastPartyEvent({ type: "party_dice_run", dice: seq });
    broadcastPartyState();
    postSystemNotice(
      db,
      characterById,
      `真心话大冒险掷骰：最大【${seq.winnerNickname}】向最小【${seq.loserNickname}】出题`,
    );
    return { ok: true, dice: seq };
  }

  if (action === "dice_reset_stats") {
    if (!isHost && !isAdmin) throw new Error("仅房主或管理员可重置排行榜");
    db.prepare(
      "UPDATE party_player_stats SET dice_max_count = 0, dice_min_count = 0, updated_at = ?",
    ).run(Date.now());
    broadcastPartyState();
    return { ok: true };
  }

  // 3. Game 2: Two Truths & A Lie / Two Lies & A Truth
  if (action === "tl_set_variant") {
    const v = body.variant === "2l1t" ? "2l1t" : "2t1l";
    const canSwitch =
      user.qq === roomState.tl.presenterQq || isHost || isAdmin || !hasHost;
    if (!canSwitch) {
      throw new Error("仅房主或出题方可切换玩法");
    }
    roomState.tl.variant = v;
    if (roomState.tl.stage !== "setup") {
      roomState.tl.stage = "setup";
      roomState.tl.presenterQq = roomState.hostQq;
      roomState.tl.votes = {};
      roomState.tl.revealedIdx = -1;
      roomState.tl.settlementLines = [];
    }
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "tl_publish") {
    if (!isHost) throw new Error("仅当前房主可出题");
    if (onlinePlayers.length < 2) throw new Error("房间内至少需 2 名在线成员");
    const opts = Array.isArray(body.options)
      ? body.options.slice(0, 3).map((s) => String(s || "").trim().slice(0, 200))
      : [];
    if (opts.length < 3 || !opts[0] || !opts[1] || !opts[2]) {
      throw new Error("请完整填写 3 个选项");
    }
    const secretIdx = Number(body.secretIdx);
    if (![0, 1, 2].includes(secretIdx)) {
      throw new Error("请指定目标选项");
    }

    roomState.tl = {
      roundId: `tl_${Date.now().toString(36)}`,
      variant: body.variant === "2l1t" ? "2l1t" : roomState.tl.variant,
      stage: "voting",
      presenterQq: user.qq,
      options: opts,
      secretIdx,
      votes: {},
      revealedIdx: -1,
      settlementLines: [],
    };
    persistRoomState(db);
    broadcastPartyState();
    const modeLabel = roomState.tl.variant === "2t1l" ? "两真一假" : "两假一真";
    postSystemNotice(
      db,
      characterById,
      `【${actorName}】发布了新一轮${modeLabel}，前往游戏台投票`,
    );
    return { ok: true };
  }

  if (action === "tl_vote") {
    if (roomState.tl.stage !== "voting") throw new Error("当前不在投票阶段");
    if (!isOnlineInRoom) throw new Error("仅房间在线成员可投票");
    if (user.qq === roomState.tl.presenterQq) throw new Error("出题方无需投票");
    const choice = Number(body.choiceIdx);
    if (![0, 1, 2].includes(choice)) throw new Error("无效选项");
    roomState.tl.votes[user.qq] = choice;
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "tl_reveal") {
    if (roomState.tl.stage !== "voting") throw new Error("当前没有待揭晓题目");
    if (user.qq !== roomState.tl.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅本轮出题方或房主可揭晓");
    }

    const ansIdx = roomState.tl.secretIdx;
    const presQq = roomState.tl.presenterQq;
    const presProfile = getPlayerPartyProfile(db, presQq);
    const presName = presProfile.displayNickname;

    // Only settle members who actually voted in this round so late joiners
    // don't lose their streaks or distort the presenter's ratio score.
    const votedQqs = Object.keys(roomState.tl.votes).filter((qq) => qq !== presQq);
    const totalVoters = votedQqs.length;
    const correctCount = votedQqs.filter((qq) => roomState.tl.votes[qq] === ansIdx).length;
    const presPts = computePresenterScore(correctCount, totalVoters);

    const now = Date.now();
    const lines = [];

    ensurePlayerStatsRow(db, presQq);
    const presStat = db
      .prepare("SELECT tl_streak FROM party_player_stats WHERE qq = ?")
      .get(presQq);
    if (presPts > 0) {
      db.prepare(
        "UPDATE party_player_stats SET tl_score = tl_score + ?, updated_at = ? WHERE qq = ?",
      ).run(presPts, now, presQq);
    }

    if (totalVoters === 0) {
      lines.push(`本轮无人投票，不计分（所有连对安全保留）`);
    } else {
      lines.push(
        `出题方 ${presName}：${correctCount}/${totalVoters} 人猜对，+${presPts} 分（连对 ${presStat?.tl_streak || 0} 次冻结保留）`,
      );
    }

    const statGetStmt = db.prepare("SELECT tl_streak FROM party_player_stats WHERE qq = ?");
    const winUpdateStmt = db.prepare(
      "UPDATE party_player_stats SET tl_score = tl_score + ?, tl_streak = ?, updated_at = ? WHERE qq = ?",
    );
    const loseUpdateStmt = db.prepare(
      "UPDATE party_player_stats SET tl_streak = 0, updated_at = ? WHERE qq = ?",
    );

    for (const vQq of votedQqs) {
      ensurePlayerStatsRow(db, vQq);
      const vName = getPlayerPartyProfile(db, vQq).displayNickname;
      const curStreak = Number(statGetStmt.get(vQq)?.tl_streak) || 0;
      const picked = roomState.tl.votes[vQq];
      if (picked === ansIdx) {
        const nextStreak = curStreak + 1;
        const bonus = nextStreak >= 3 ? 1 : 0;
        const gain = 1 + bonus;
        winUpdateStmt.run(gain, nextStreak, now, vQq);
        lines.push(
          bonus > 0
            ? `${vName}：答对 +${gain} 分（${nextStreak} 连对，含 +1 加成）`
            : `${vName}：答对 +1 分（${nextStreak} 连对）`,
        );
      } else {
        loseUpdateStmt.run(now, vQq);
        lines.push(
          `${vName}：答错 +0 分${curStreak >= 3 ? "（连对重置）" : ""}`,
        );
      }
    }

    roomState.tl.stage = "revealed";
    roomState.tl.revealedIdx = ansIdx;
    roomState.tl.settlementLines = lines;
    persistRoomState(db);
    broadcastPartyState();

    const labels = ["①", "②", "③"];
    const targetWord = roomState.tl.variant === "2t1l" ? "假的" : "真的";
    postSystemNotice(
      db,
      characterById,
      `真相揭晓：【${presName}】选项 ${labels[ansIdx]} 是${targetWord}（${correctCount}/${totalVoters} 猜对，出题方 +${presPts} 分）`,
    );
    return { ok: true };
  }

  if (action === "tl_next") {
    if (user.qq !== roomState.tl.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅房主可开启下一轮");
    }
    const rotate = Boolean(body.rotateHost);
    if (rotate) {
      if (roomState.hostMode === "rotate" && onlinePlayers.length >= 2) {
        const idx = onlinePlayers.findIndex((p) => p.qq === roomState.hostQq);
        roomState.hostQq = onlinePlayers[(idx + 1) % onlinePlayers.length].qq;
      } else if (roomState.hostMode === "volunteer") {
        roomState.hostQq = "";
      }
    }
    roomState.tl = createEmptyTlState(roomState.hostQq, roomState.tl.variant);
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "tl_reset_scores") {
    if (!isHost && !isAdmin) throw new Error("仅房主或管理员可重置积分榜");
    db.prepare(
      "UPDATE party_player_stats SET tl_score = 0, tl_streak = 0, updated_at = ?",
    ).run(Date.now());
    broadcastPartyState();
    return { ok: true };
  }

  // 4. Game 3: Interactive Turtle Soup (No Scoring)
  if (action === "soup_start") {
    if (!isHost) throw new Error("仅当前房主可发布海龟汤");
    const surface = String(body.surface || "").trim().slice(0, 1500);
    const truth = String(body.truth || "").trim().slice(0, 1500);
    const maxQ = Math.min(99, Math.max(1, Number(body.maxQuestions) || 15));
    if (!surface) throw new Error("请填写海龟汤汤面");

    clearSoupVoteTimer();
    roomState.soup = {
      soupId: `sp_${Date.now().toString(36)}`,
      stage: "playing",
      subStage: "idle",
      presenterQq: user.qq,
      maxQuestions: maxQ,
      surface,
      truth,
      truthRevealed: false,
      pendingQ: null,
      voteTimer: null,
      lastRejectMsg: "",
      history: [],
    };
    persistRoomState(db);
    broadcastPartyState();
    postSystemNotice(
      db,
      characterById,
      `【${actorName}】开了一局海龟汤（限 ${maxQ} 题）`,
    );
    return { ok: true };
  }

  if (action === "soup_propose_q") {
    const soup = roomState.soup;
    if (soup.stage !== "playing") throw new Error("当前没有进行中的海龟汤");
    if (!isOnlineInRoom) throw new Error("仅房间在线成员可提问");
    if (user.qq === soup.presenterQq) throw new Error("出题人不能自己提问");
    if (soup.subStage !== "idle") throw new Error("当前已有问题待表决或待回答");
    if (soup.history.length >= soup.maxQuestions) throw new Error("问题数量已达上限");

    const text = String(body.text || "").trim().slice(0, 240);
    if (!text) throw new Error("请输入问题内容");

    const now = Date.now();
    clearSoupVoteTimer();
    soup.pendingQ = {
      qId: `sq_${now.toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
      text,
      proposerQq: user.qq,
      proposerNickname: actorName,
      votes: { [user.qq]: "yes" },
      startedAt: now,
      endsAt: now + SOUP_VOTE_DURATION_MS,
    };
    soup.subStage = "voting_q";
    soup.lastRejectMsg = "";

    const guessers = getSoupGuesserQqs();
    if (guessers.length <= 1) {
      soup.subStage = "awaiting_ans";
      persistRoomState(db);
      broadcastPartyState();
    } else {
      soup.voteTimer = setTimeout(() => {
        evaluateSoupVote(true);
      }, SOUP_VOTE_DURATION_MS);
      broadcastPartyState();
    }
    return { ok: true };
  }

  if (action === "soup_vote_q") {
    const soup = roomState.soup;
    if (soup.stage !== "playing" || soup.subStage !== "voting_q" || !soup.pendingQ) {
      throw new Error("当前不在问题表决阶段");
    }
    if (!isOnlineInRoom || user.qq === soup.presenterQq) {
      throw new Error("仅答题方可参与表决");
    }
    const voteVal = body.vote === "no" ? "no" : "yes";
    soup.pendingQ.votes[user.qq] = voteVal;
    evaluateSoupVote(false);
    if (soup.subStage === "voting_q") {
      broadcastPartyState();
    }
    return { ok: true };
  }

  if (action === "soup_answer_q") {
    const soup = roomState.soup;
    if (soup.stage !== "playing" || soup.subStage !== "awaiting_ans" || !soup.pendingQ) {
      throw new Error("当前没有待回答的问题");
    }
    if (user.qq !== soup.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅出题人或房主可回答");
    }
    const ans = ["yes", "no", "irrelevant"].includes(body.ans) ? body.ans : "irrelevant";
    soup.history.push({
      num: soup.history.length + 1,
      text: soup.pendingQ.text,
      proposerQq: soup.pendingQ.proposerQq,
      proposerNickname: soup.pendingQ.proposerNickname,
      ans,
    });
    soup.pendingQ = null;
    soup.subStage = "idle";
    soup.lastRejectMsg = "";
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "soup_add_quota") {
    const soup = roomState.soup;
    if (user.qq !== soup.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅出题人或房主可增加额度");
    }
    const delta = Math.min(20, Math.max(1, Number(body.delta) || 5));
    soup.maxQuestions = Math.min(99, soup.maxQuestions + delta);
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  if (action === "soup_end") {
    const soup = roomState.soup;
    if (user.qq !== soup.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅出题人或房主可结束本局");
    }
    if (typeof body.truth === "string" && body.truth.trim()) {
      soup.truth = body.truth.trim().slice(0, 1500);
    }
    clearSoupVoteTimer();
    soup.pendingQ = null;
    soup.subStage = "idle";
    soup.stage = "ended";
    soup.truthRevealed = true;
    persistRoomState(db);
    broadcastPartyState();
    if (soup.truth) {
      postSystemNotice(db, characterById, `海龟汤汤底揭晓：${soup.truth}`);
    }
    return { ok: true };
  }

  if (action === "soup_reset") {
    const soup = roomState.soup;
    if (user.qq !== soup.presenterQq && !isHost && !isAdmin) {
      throw new Error("仅房主可开启下一局");
    }
    const rotate = Boolean(body.rotateHost);
    if (rotate) {
      if (roomState.hostMode === "rotate" && onlinePlayers.length >= 2) {
        const idx = onlinePlayers.findIndex((p) => p.qq === roomState.hostQq);
        roomState.hostQq = onlinePlayers[(idx + 1) % onlinePlayers.length].qq;
      } else if (roomState.hostMode === "volunteer") {
        roomState.hostQq = "";
      }
    }
    clearSoupVoteTimer();
    roomState.soup = createEmptySoupState(roomState.hostQq);
    persistRoomState(db);
    broadcastPartyState();
    return { ok: true };
  }

  throw new Error("未知操作指令");
}

// ============================================================================
// HTTP Routes Handler (/api/party/*)
// ============================================================================
export async function handlePartyHttpRoutes({
  req,
  res,
  pathname,
  user,
  db,
  characterById,
  readJsonBody,
  sendJson,
}) {
  boundDb = db;
  boundCharById = characterById;

  if (pathname === "/api/party/init" && req.method === "GET") {
    ensurePlayerStatsRow(db, user.qq);
    sendJson(res, 200, {
      state: buildRoomSnapshotForViewer(db, characterById, user.qq),
      messages: getRecentChatMessages(db, characterById, 80),
    });
    return true;
  }

  if (pathname === "/api/party/nickname" && req.method === "PUT") {
    const body = await readJsonBody(req, 8 * 1024);
    try {
      const result = executePartyAction(db, characterById, user, {
        action: "set_nickname",
        nickname: body.nickname,
      });
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || "修改失败" });
    }
    return true;
  }

  if (pathname === "/api/party/chat" && req.method === "POST") {
    const now = Date.now();
    const recent = (chatRateByQq.get(user.qq) || []).filter(
      (ts) => now - ts < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX) {
      sendJson(res, 429, { error: "发送太快，请稍候" });
      return true;
    }
    recent.push(now);
    chatRateByQq.set(user.qq, recent);

    const body = await readJsonBody(req, 64 * 1024);
    const content = String(body.content || "").trim();
    const images = sanitizeImageUrls(body.images, MAX_CHAT_IMAGES);
    if (!content && images.length === 0) {
      sendJson(res, 400, { error: "请输入消息或图片" });
      return true;
    }
    if (content.length > 2000) {
      sendJson(res, 400, { error: "单条消息不超过 2000 字" });
      return true;
    }
    const msg = insertPublicChatMessage(db, characterById, {
      authorQq: user.qq,
      authorNickname: user.nickname,
      boundCharId: user.boundCharId,
      kind: "user",
      content,
      images,
    });
    broadcastPartyEvent({ type: "party_chat", message: msg });
    sendJson(res, 201, { ok: true, message: msg });
    return true;
  }

  const delMatch = pathname.match(/^\/api\/party\/chat\/(\d+)$/);
  if (delMatch && req.method === "DELETE") {
    const msgId = Number(delMatch[1]);
    const row = db
      .prepare("SELECT id, author_qq FROM public_chat_messages WHERE id = ?")
      .get(msgId);
    if (!row) {
      sendJson(res, 404, { error: "消息不存在" });
      return true;
    }
    if (row.author_qq !== user.qq && user.role !== "admin") {
      sendJson(res, 403, { error: "无权撤回他人消息" });
      return true;
    }
    db.prepare("DELETE FROM public_chat_messages WHERE id = ?").run(msgId);
    broadcastPartyEvent({ type: "party_chat_delete", messageId: msgId });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === "/api/party/action" && req.method === "POST") {
    const body = await readJsonBody(req, 64 * 1024);
    try {
      const result = executePartyAction(db, characterById, user, body);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || "操作失败" });
    }
    return true;
  }

  if (pathname === "/api/party/refresh-profile" && req.method === "POST") {
    broadcastPartyState();
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

// ============================================================================
// WebSocket Upgrade Handler (/ws?channel=party or /ws/party)
// ============================================================================
export function tryHandlePartyUpgrade({
  req,
  socket,
  head,
  urlObj,
  extractBearerToken,
  getUserByToken,
  db,
  characterById,
}) {
  const isPartyChannel =
    urlObj.pathname === "/ws/party" ||
    (urlObj.pathname === "/ws" && urlObj.searchParams.get("channel") === "party");
  if (!isPartyChannel) return false;

  boundDb = db;
  boundCharById = characterById;
  startPartyHeartbeat();

  const token = extractBearerToken(req, urlObj);
  const user = getUserByToken(db, token);
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return true;
  }

  partyWss.handleUpgrade(req, socket, head, (ws) => {
    ws._partyAlive = true;
    ws.on("pong", () => {
      ws._partyAlive = true;
    });

    let set = partyClientsByQq.get(user.qq);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      partyClientsByQq.set(user.qq, set);
    }
    set.add(ws);
    if (wasOffline || !joinedAtByQq.has(user.qq)) {
      joinedAtByQq.set(user.qq, Date.now());
    }

    ensurePlayerStatsRow(db, user.qq);
    ensureValidHost();

    ws.send(
      JSON.stringify({
        type: "party_welcome",
        state: buildRoomSnapshotForViewer(db, characterById, user.qq),
        messages: getRecentChatMessages(db, characterById, 80),
      }),
    );
    broadcastPartyState();

    ws.on("message", (raw) => {
      ws._partyAlive = true;
      let msg;
      try {
        msg = JSON.parse(raw.toString("utf-8"));
      } catch {
        return;
      }
      if (msg.type === "ping") {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      if (msg.type === "party_action" && msg.payload) {
        try {
          const freshUser =
            db
              .prepare(
                "SELECT qq, nickname, role, bound_char_id FROM users WHERE qq = ?",
              )
              .get(user.qq) || user;
          executePartyAction(
            db,
            characterById,
            {
              qq: freshUser.qq,
              nickname: freshUser.nickname,
              role: freshUser.role,
              boundCharId: freshUser.bound_char_id || null,
            },
            msg.payload,
          );
        } catch (err) {
          if (ws.readyState === 1) {
            ws.send(
              JSON.stringify({
                type: "party_error",
                error: err?.message || "操作失败",
              }),
            );
          }
        }
      }
    });

    ws.on("close", () => {
      const curSet = partyClientsByQq.get(user.qq);
      if (curSet) {
        curSet.delete(ws);
        if (curSet.size === 0) {
          partyClientsByQq.delete(user.qq);
          joinedAtByQq.delete(user.qq);
          if (roomState.soup.stage === "playing" && roomState.soup.subStage === "voting_q") {
            evaluateSoupVote(false);
          }
          ensureValidHost();
          broadcastPartyState();
        }
      }
    });
  });

  return true;
}
