import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { VALID_BOARDS, getUploadsDir, loadCharacterOverrideMap } from "./db.mjs";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB per image
const MAX_POST_IMAGES = 9;
const MAX_REPLY_IMAGES = 4;

const EXT_TO_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/**
 * Inspect real magic bytes so spoofed extensions or non-image files are rejected.
 */
function detectImageMagic(buf) {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: "png", mime: "image/png" };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  // GIF: GIF87a / GIF89a
  if (buf.toString("ascii", 0, 3) === "GIF") {
    return { ext: "gif", mime: "image/gif" };
  }
  return null;
}

function sanitizeImageUrls(rawImages, maxCount) {
  if (!Array.isArray(rawImages)) return [];
  const out = [];
  for (const item of rawImages) {
    const u = String(item || "").trim();
    // Only allow safe internal image host paths (/api/images/<uuid>.<ext>)
    if (/^\/api\/images\/[0-9a-f-]{32,40}\.(png|jpg|webp|gif)$/i.test(u)) {
      if (!out.includes(u)) out.push(u);
    }
    if (out.length >= maxCount) break;
  }
  return out;
}

function buildAuthorAvatarMap(db) {
  const overrideMap = loadCharacterOverrideMap(db);
  const rows = db.prepare("SELECT qq, bound_char_id, avatar_url FROM users").all();
  const map = new Map();
  for (const r of rows) {
    const cid = r.bound_char_id || null;
    const ov = cid ? overrideMap.get(cid) : null;
    const url =
      (ov && typeof ov.portraitUrl === "string" && ov.portraitUrl) ||
      (r.avatar_url && String(r.avatar_url)) ||
      (cid ? `/assets/portraits/${cid}.webp` : "");
    map.set(r.qq, url);
  }
  return map;
}

function formatPostRow(row, currentUser, likedPostIds, avatarByQq) {
  const isAnon = Boolean(row.is_anonymous);
  const isMine = row.author_qq === currentUser.qq;
  const isAdmin = currentUser.role === "admin";
  let images = [];
  try {
    images = JSON.parse(row.images_json || "[]");
  } catch {
    images = [];
  }

  return {
    id: row.id,
    board: row.board,
    title: row.title,
    content: row.content,
    images,
    isAnonymous: isAnon,
    authorName: isAnon ? "千岁樱匿名同学" : row.author_nickname,
    authorCharName: isAnon ? "匿名" : row.author_char_name || "",
    authorAvatarUrl: isAnon ? "" : (avatarByQq?.get(row.author_qq) || ""),
    isMine,
    canDelete: isMine || isAdmin,
    canModerate: isAdmin,
    isPinned: Boolean(row.is_pinned),
    isFeatured: Boolean(row.is_featured),
    likeCount: row.like_count,
    replyCount: row.reply_count,
    likedByMe: likedPostIds.has(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    editedAt: row.edited_at || null,
  };
}

function formatReplyRow(row, currentUser, avatarByQq) {
  const isAnon = Boolean(row.is_anonymous);
  const isMine = row.author_qq === currentUser.qq;
  const isAdmin = currentUser.role === "admin";
  let images = [];
  try {
    images = JSON.parse(row.images_json || "[]");
  } catch {
    images = [];
  }

  return {
    id: row.id,
    postId: row.post_id,
    content: row.content,
    images,
    isAnonymous: isAnon,
    authorName: isAnon ? "千岁樱匿名同学" : row.author_nickname,
    authorCharName: isAnon ? "匿名" : row.author_char_name || "",
    authorAvatarUrl: isAnon ? "" : (avatarByQq?.get(row.author_qq) || ""),
    isMine,
    canDelete: isMine || isAdmin,
    createdAt: row.created_at,
  };
}

/**
 * Handles all /api/uploads/*, /api/images/*, and /api/bbs/* routes.
 * Caller guarantees `user` is already authenticated (login wall enforced).
 * Returns `true` if handled, `false` otherwise.
 */
export async function handleBbsAndUploadRoutes({
  req,
  res,
  pathname,
  urlObj,
  user,
  db,
  characterById,
  readJsonBody,
  sendJson,
  notifyUser,
}) {
  const getUnreadNotifCount = (qq) => {
    const r = db
      .prepare("SELECT COUNT(*) AS cnt FROM bbs_notifications WHERE recipient_qq = ? AND is_read = 0")
      .get(qq);
    return r ? r.cnt : 0;
  };

  const pushBbsNotification = ({
    recipientQq,
    actorQq,
    actorName,
    isAnonymous = false,
    kind,
    postId,
    postTitle,
    excerpt = "",
  }) => {
    if (!recipientQq || recipientQq === actorQq) return;
    const now = Date.now();
    const safeActor = isAnonymous ? "千岁樱匿名同学" : String(actorName || "同学").slice(0, 48);
    const safeTitle = String(postTitle || "").slice(0, 80);
    const safeExcerpt = String(excerpt || "").replace(/\s+/g, " ").trim().slice(0, 80);
    let notifId = 0;

    if (kind === "like") {
      const existing = db
        .prepare(
          "SELECT id FROM bbs_notifications WHERE recipient_qq = ? AND actor_qq = ? AND post_id = ? AND kind = 'like'",
        )
        .get(recipientQq, actorQq, postId);
      if (existing) {
        db.prepare(
          "UPDATE bbs_notifications SET actor_name = ?, post_title = ?, is_read = 0, created_at = ? WHERE id = ?",
        ).run(safeActor, safeTitle, now, existing.id);
        notifId = existing.id;
      }
    }
    if (!notifId) {
      const info = db
        .prepare(
          `
          INSERT INTO bbs_notifications (
            recipient_qq, actor_qq, actor_name, is_anonymous, kind,
            post_id, post_title, excerpt, is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `,
        )
        .run(
          recipientQq,
          isAnonymous ? "" : actorQq,
          safeActor,
          isAnonymous ? 1 : 0,
          kind,
          postId,
          safeTitle,
          safeExcerpt,
          now,
        );
      notifId = Number(info.lastInsertRowid);
    }

    const unreadCount = getUnreadNotifCount(recipientQq);
    notifyUser?.(recipientQq, {
      type: "bbs_notification",
      unreadCount,
      notification: {
        id: notifId,
        kind,
        actorName: safeActor,
        isAnonymous: Boolean(isAnonymous),
        postId,
        postTitle: safeTitle,
        excerpt: safeExcerpt,
        isRead: false,
        createdAt: now,
      },
    });
  };
  // =========================================================================
  // 1. Private Image Host: Upload & Authenticated Retrieval
  // =========================================================================
  if (pathname === "/api/uploads/image" && req.method === "POST") {
    // Allow up to ~7.5MB JSON payload for base64-encoded 5MB image
    const body = await readJsonBody(req, 8 * 1024 * 1024);
    let b64 = String(body.dataUrl || body.base64 || "").trim();
    if (!b64) {
      sendJson(res, 400, { error: "缺少图片数据" });
      return true;
    }
    const commaIdx = b64.indexOf(",");
    if (b64.startsWith("data:") && commaIdx !== -1) {
      b64 = b64.slice(commaIdx + 1);
    }
    const buf = Buffer.from(b64, "base64");
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
      sendJson(res, 413, { error: "图片大小不能超过 5MB" });
      return true;
    }

    const detected = detectImageMagic(buf);
    if (!detected) {
      sendJson(res, 400, { error: "仅支持 PNG / JPG / WebP / GIF 格式图片" });
      return true;
    }

    const id = crypto.randomUUID();
    const filename = `${id}.${detected.ext}`;
    const uploadsDir = getUploadsDir();
    fs.writeFileSync(path.join(uploadsDir, filename), buf);

    db.prepare(
      `
      INSERT INTO uploads (id, ext, mime_type, size_bytes, uploader_qq, storage, created_at)
      VALUES (?, ?, ?, ?, ?, 'local', ?)
    `,
    ).run(id, detected.ext, detected.mime, buf.length, user.qq, Date.now());

    sendJson(res, 200, {
      ok: true,
      id,
      url: `/api/images/${filename}`,
      sizeBytes: buf.length,
      mimeType: detected.mime,
    });
    return true;
  }

  const imageMatch = pathname.match(
    /^\/api\/images\/([0-9a-f-]{32,40})\.(png|jpg|webp|gif)$/i,
  );
  if (imageMatch && req.method === "GET") {
    const [, id, extRaw] = imageMatch;
    const ext = extRaw.toLowerCase();
    const filePath = path.join(getUploadsDir(), `${id}.${ext}`);
    if (!fs.existsSync(filePath)) {
      sendJson(res, 404, { error: "图片不存在" });
      return true;
    }
    res.writeHead(200, {
      "Content-Type": EXT_TO_MIME[ext] || "application/octet-stream",
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Robots-Tag": "noindex, nofollow",
    });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }

  // =========================================================================
  // 2. BBS Posts List & Create
  // =========================================================================
  if (pathname === "/api/bbs/posts" && req.method === "GET") {
    const board = (urlObj.searchParams.get("board") || "all").trim();
    const featuredOnly = urlObj.searchParams.get("featured") === "1";
    const query = (urlObj.searchParams.get("q") || "").trim();
    const page = Math.max(1, Number(urlObj.searchParams.get("page") || 1));
    const pageSize = Math.min(
      50,
      Math.max(1, Number(urlObj.searchParams.get("pageSize") || 20)),
    );
    const offset = (page - 1) * pageSize;

    const where = [];
    const params = [];
    if (board !== "all" && VALID_BOARDS.has(board)) {
      where.push("board = ?");
      params.push(board);
    }
    if (featuredOnly) {
      where.push("is_featured = 1");
    }
    if (query) {
      where.push("(title LIKE ? OR content LIKE ?)");
      params.push(`%${query}%`, `%${query}%`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const totalRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM bbs_posts ${whereSql}`)
      .get(...params);

    const rows = db
      .prepare(
        `
        SELECT * FROM bbs_posts
        ${whereSql}
        ORDER BY is_pinned DESC, created_at DESC
        LIMIT ? OFFSET ?
      `,
      )
      .all(...params, pageSize, offset);

    const likedRows = db
      .prepare("SELECT post_id FROM bbs_likes WHERE qq = ?")
      .all(user.qq);
    const likedSet = new Set(likedRows.map((r) => r.post_id));
    const avatarByQq = buildAuthorAvatarMap(db);

    sendJson(res, 200, {
      total: totalRow?.cnt || 0,
      page,
      pageSize,
      posts: rows.map((r) => formatPostRow(r, user, likedSet, avatarByQq)),
    });
    return true;
  }

  if (pathname === "/api/bbs/posts" && req.method === "POST") {
    const body = await readJsonBody(req, 128 * 1024);
    const board = VALID_BOARDS.has(body.board) ? body.board : "daily";
    const title = String(body.title || "").trim();
    const content = String(body.content || "").trim();
    const isAnonymous = Boolean(body.isAnonymous);
    const images = sanitizeImageUrls(body.images, MAX_POST_IMAGES);

    if (title.length < 1 || title.length > 80) {
      sendJson(res, 400, { error: "标题长度需为 1–80 个字符" });
      return true;
    }
    if (content.length < 1 || content.length > 5000) {
      sendJson(res, 400, { error: "正文长度需为 1–5000 个字符" });
      return true;
    }

    const charName = user.boundCharId
      ? characterById.get(user.boundCharId)?.name || ""
      : "";
    const now = Date.now();

    const result = db
      .prepare(
        `
        INSERT INTO bbs_posts (
          board, author_qq, author_nickname, author_char_name, is_anonymous,
          title, content, images_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        board,
        user.qq,
        user.nickname,
        charName,
        isAnonymous ? 1 : 0,
        title,
        content,
        JSON.stringify(images),
        now,
        now,
      );

    const created = db
      .prepare("SELECT * FROM bbs_posts WHERE id = ?")
      .get(result.lastInsertRowid);
    const avatarByQq = buildAuthorAvatarMap(db);
    sendJson(res, 201, {
      ok: true,
      post: formatPostRow(created, user, new Set(), avatarByQq),
    });
    return true;
  }

  // =========================================================================
  // 3. Single Post Detail / Delete / Like / Moderate / Replies
  // =========================================================================
  const postIdMatch = pathname.match(/^\/api\/bbs\/posts\/(\d+)$/);
  if (postIdMatch) {
    const postId = Number(postIdMatch[1]);
    const postRow = db
      .prepare("SELECT * FROM bbs_posts WHERE id = ?")
      .get(postId);
    if (!postRow) {
      sendJson(res, 404, { error: "帖子不存在或已被删除" });
      return true;
    }

    if (req.method === "GET") {
      const liked = db
        .prepare("SELECT 1 FROM bbs_likes WHERE post_id = ? AND qq = ?")
        .get(postId, user.qq);
      const replyRows = db
        .prepare(
          "SELECT * FROM bbs_replies WHERE post_id = ? ORDER BY created_at ASC",
        )
        .all(postId);
      const avatarByQq = buildAuthorAvatarMap(db);
      sendJson(res, 200, {
        post: formatPostRow(postRow, user, new Set(liked ? [postId] : []), avatarByQq),
        replies: replyRows.map((r) => formatReplyRow(r, user, avatarByQq)),
      });
      return true;
    }

    if (req.method === "PUT") {
      // Strictly author-only edit (admins cannot edit others' posts)
      if (postRow.author_qq !== user.qq) {
        sendJson(res, 403, { error: "仅原作者可修改帖子内容" });
        return true;
      }
      const body = await readJsonBody(req, 128 * 1024);
      const board = VALID_BOARDS.has(body.board) ? body.board : postRow.board;
      const title = String(body.title ?? "").trim();
      const content = String(body.content ?? "").trim();
      const images = Array.isArray(body.images)
        ? sanitizeImageUrls(body.images, MAX_POST_IMAGES)
        : (() => {
            try {
              return JSON.parse(postRow.images_json || "[]");
            } catch {
              return [];
            }
          })();

      if (title.length < 1 || title.length > 80) {
        sendJson(res, 400, { error: "标题长度需为 1–80 个字符" });
        return true;
      }
      if (content.length < 1 || content.length > 5000) {
        sendJson(res, 400, { error: "正文长度需为 1–5000 个字符" });
        return true;
      }

      const now = Date.now();
      db.prepare(
        `
        UPDATE bbs_posts
        SET board = ?, title = ?, content = ?, images_json = ?, updated_at = ?, edited_at = ?
        WHERE id = ?
      `,
      ).run(board, title, content, JSON.stringify(images), now, now, postId);

      const updated = db
        .prepare("SELECT * FROM bbs_posts WHERE id = ?")
        .get(postId);
      const liked = db
        .prepare("SELECT 1 FROM bbs_likes WHERE post_id = ? AND qq = ?")
        .get(postId, user.qq);
      const avatarByQq = buildAuthorAvatarMap(db);
      sendJson(res, 200, {
        ok: true,
        post: formatPostRow(
          updated,
          user,
          new Set(liked ? [postId] : []),
          avatarByQq,
        ),
      });
      return true;
    }

    if (req.method === "DELETE") {
      if (postRow.author_qq !== user.qq && user.role !== "admin") {
        sendJson(res, 403, { error: "无权删除他人帖子" });
        return true;
      }
      db.prepare("DELETE FROM bbs_posts WHERE id = ?").run(postId);
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  const likeMatch = pathname.match(/^\/api\/bbs\/posts\/(\d+)\/like$/);
  if (likeMatch && req.method === "POST") {
    const postId = Number(likeMatch[1]);
    const postRow = db
      .prepare("SELECT id, author_qq, title, like_count FROM bbs_posts WHERE id = ?")
      .get(postId);
    if (!postRow) {
      sendJson(res, 404, { error: "帖子不存在" });
      return true;
    }

    const existing = db
      .prepare("SELECT 1 FROM bbs_likes WHERE post_id = ? AND qq = ?")
      .get(postId, user.qq);

    let liked = false;
    if (existing) {
      db.prepare("DELETE FROM bbs_likes WHERE post_id = ? AND qq = ?").run(
        postId,
        user.qq,
      );
      db.prepare(
        "UPDATE bbs_posts SET like_count = MAX(0, like_count - 1) WHERE id = ?",
      ).run(postId);
      liked = false;
    } else {
      db.prepare(
        "INSERT INTO bbs_likes (post_id, qq, created_at) VALUES (?, ?, ?)",
      ).run(postId, user.qq, Date.now());
      db.prepare(
        "UPDATE bbs_posts SET like_count = like_count + 1 WHERE id = ?",
      ).run(postId);
      liked = true;
      pushBbsNotification({
        recipientQq: postRow.author_qq,
        actorQq: user.qq,
        actorName: user.nickname,
        isAnonymous: false,
        kind: "like",
        postId,
        postTitle: postRow.title,
      });
    }

    const updated = db
      .prepare("SELECT like_count FROM bbs_posts WHERE id = ?")
      .get(postId);
    sendJson(res, 200, {
      ok: true,
      liked,
      likeCount: updated.like_count,
    });
    return true;
  }

  const modMatch = pathname.match(/^\/api\/bbs\/posts\/(\d+)\/moderate$/);
  if (modMatch && req.method === "POST") {
    if (user.role !== "admin") {
      sendJson(res, 403, { error: "仅管理员可置顶或加精" });
      return true;
    }
    const postId = Number(modMatch[1]);
    const postRow = db
      .prepare("SELECT * FROM bbs_posts WHERE id = ?")
      .get(postId);
    if (!postRow) {
      sendJson(res, 404, { error: "帖子不存在" });
      return true;
    }
    const body = await readJsonBody(req);
    const isPinned =
      body.isPinned !== undefined ? (body.isPinned ? 1 : 0) : postRow.is_pinned;
    const isFeatured =
      body.isFeatured !== undefined
        ? body.isFeatured
          ? 1
          : 0
        : postRow.is_featured;
    db.prepare(
      "UPDATE bbs_posts SET is_pinned = ?, is_featured = ?, updated_at = ? WHERE id = ?",
    ).run(isPinned, isFeatured, Date.now(), postId);
    sendJson(res, 200, {
      ok: true,
      isPinned: Boolean(isPinned),
      isFeatured: Boolean(isFeatured),
    });
    return true;
  }

  const repliesPostMatch = pathname.match(/^\/api\/bbs\/posts\/(\d+)\/replies$/);
  if (repliesPostMatch && req.method === "POST") {
    const postId = Number(repliesPostMatch[1]);
    const postRow = db
      .prepare("SELECT id, author_qq, title FROM bbs_posts WHERE id = ?")
      .get(postId);
    if (!postRow) {
      sendJson(res, 404, { error: "帖子不存在" });
      return true;
    }
    const body = await readJsonBody(req, 64 * 1024);
    const content = String(body.content || "").trim();
    const isAnonymous = Boolean(body.isAnonymous);
    const images = sanitizeImageUrls(body.images, MAX_REPLY_IMAGES);
    if (content.length < 1 || content.length > 2000) {
      sendJson(res, 400, { error: "回复内容需为 1–2000 个字符" });
      return true;
    }
    const charName = user.boundCharId
      ? characterById.get(user.boundCharId)?.name || ""
      : "";
    const now = Date.now();
    const resIns = db
      .prepare(
        `
        INSERT INTO bbs_replies (
          post_id, author_qq, author_nickname, author_char_name, is_anonymous,
          content, images_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        postId,
        user.qq,
        user.nickname,
        charName,
        isAnonymous ? 1 : 0,
        content,
        JSON.stringify(images),
        now,
      );
    db.prepare(
      "UPDATE bbs_posts SET reply_count = reply_count + 1, updated_at = ? WHERE id = ?",
    ).run(now, postId);

    pushBbsNotification({
      recipientQq: postRow.author_qq,
      actorQq: user.qq,
      actorName: user.nickname,
      isAnonymous,
      kind: "reply",
      postId,
      postTitle: postRow.title,
      excerpt: content,
    });

    const created = db
      .prepare("SELECT * FROM bbs_replies WHERE id = ?")
      .get(resIns.lastInsertRowid);
    const avatarByQq = buildAuthorAvatarMap(db);
    sendJson(res, 201, {
      ok: true,
      reply: formatReplyRow(created, user, avatarByQq),
    });
    return true;
  }

  const replyDeleteMatch = pathname.match(/^\/api\/bbs\/replies\/(\d+)$/);
  if (replyDeleteMatch && req.method === "DELETE") {
    const replyId = Number(replyDeleteMatch[1]);
    const replyRow = db
      .prepare("SELECT * FROM bbs_replies WHERE id = ?")
      .get(replyId);
    if (!replyRow) {
      sendJson(res, 404, { error: "回复不存在" });
      return true;
    }
    if (replyRow.author_qq !== user.qq && user.role !== "admin") {
      sendJson(res, 403, { error: "无权删除他人回复" });
      return true;
    }
    db.prepare("DELETE FROM bbs_replies WHERE id = ?").run(replyId);
    db.prepare(
      "UPDATE bbs_posts SET reply_count = MAX(0, reply_count - 1) WHERE id = ?",
    ).run(replyRow.post_id);
    sendJson(res, 200, { ok: true });
    return true;
  }

  // =========================================================================
  // 3b. BBS Notifications (Replies & Likes on User's Own Posts)
  // =========================================================================
  if (pathname === "/api/bbs/notifications" && req.method === "GET") {
    const rows = db
      .prepare(
        `
        SELECT id, kind, actor_name, is_anonymous, post_id, post_title, excerpt, is_read, created_at
        FROM bbs_notifications
        WHERE recipient_qq = ?
        ORDER BY is_read ASC, created_at DESC, id DESC
        LIMIT 50
      `,
      )
      .all(user.qq);
    const unreadCount = getUnreadNotifCount(user.qq);
    sendJson(res, 200, {
      unreadCount,
      notifications: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        actorName: r.is_anonymous ? "千岁樱匿名同学" : r.actor_name,
        isAnonymous: Boolean(r.is_anonymous),
        postId: r.post_id,
        postTitle: r.post_title,
        excerpt: r.excerpt || "",
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
      })),
    });
    return true;
  }

  if (pathname === "/api/bbs/notifications/read" && req.method === "POST") {
    const body = await readJsonBody(req, 16 * 1024);
    const ids = Array.isArray(body.ids)
      ? body.ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    if (ids.length > 0) {
      const stmt = db.prepare(
        "UPDATE bbs_notifications SET is_read = 1 WHERE recipient_qq = ? AND id = ?",
      );
      for (const id of ids.slice(0, 100)) {
        stmt.run(user.qq, id);
      }
    } else {
      db.prepare(
        "UPDATE bbs_notifications SET is_read = 1 WHERE recipient_qq = ? AND is_read = 0",
      ).run(user.qq);
    }
    sendJson(res, 200, { ok: true, unreadCount: getUnreadNotifCount(user.qq) });
    return true;
  }

  // =========================================================================
  // 4. Phase 3: Campus Photo Wall & Persistent Blackboards API
  // =========================================================================
  if (pathname === "/api/campus/photo-wall" && req.method === "GET") {
    // Prefer featured posts with images; fall back to latest photo-board posts with images
    const rows = db
      .prepare(
        `
        SELECT id, board, title, author_nickname, is_anonymous, images_json, is_featured, like_count, created_at
        FROM bbs_posts
        WHERE images_json != '[]'
        ORDER BY is_featured DESC, like_count DESC, created_at DESC
        LIMIT 12
      `,
      )
      .all();

    const photos = [];
    for (const r of rows) {
      let imgs = [];
      try {
        imgs = JSON.parse(r.images_json || "[]");
      } catch {
        imgs = [];
      }
      if (!imgs.length) continue;
      photos.push({
        postId: r.id,
        title: r.title,
        imageUrl: imgs[0],
        authorName: r.is_anonymous ? "千岁樱匿名同学" : r.author_nickname,
        isFeatured: Boolean(r.is_featured),
        likeCount: r.like_count,
        createdAt: r.created_at,
      });
      if (photos.length >= 9) break;
    }

    sendJson(res, 200, { photos });
    return true;
  }

  if (pathname === "/api/campus/blackboards" && req.method === "GET") {
    const rows = db.prepare("SELECT * FROM blackboards ORDER BY room_id ASC").all();
    sendJson(res, 200, {
      blackboards: rows.map((r) => ({
        roomId: r.room_id,
        roomName: r.room_name,
        text: r.text,
        strokes: safeParseJson(r.strokes_json, []),
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
      })),
    });
    return true;
  }

  return false;
}

function safeParseJson(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
