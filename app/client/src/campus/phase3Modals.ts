import {
  addAdminRadioTrack,
  deleteAdminRadioTrack,
  syncAdminRadioR2,
} from "../api";
import { resolveAuthImageUrl, type PhotoWallEntry } from "../bbs/api";
import type {
  BlackboardData,
  RadioActionPayload,
  RadioState,
  RadioTrackInfo,
} from "../types";
import { flatIcon } from "../ui/flatIcons";
import type { CampusRadioEngine } from "./radio";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 1. Shared Classroom Blackboard Modal (Chalk text + multi-color freehand drawing)
 */
export function openBlackboardModal(opts: {
  rootEl: HTMLElement;
  board: BlackboardData;
  onSave: (
    roomId: string,
    text: string,
    strokes: BlackboardData["strokes"],
  ) => void;
  onClose: () => void;
}): void {
  const { rootEl, board, onSave, onClose } = opts;
  const strokes: BlackboardData["strokes"] = JSON.parse(
    JSON.stringify(board.strokes || []),
  );
  let activeColor = "#ffffff";

  rootEl.innerHTML = `
    <div class="modal-backdrop" id="bb-modal-bg">
      <div class="jb-card" style="width:min(880px, 94vw); max-height:90vh; display:flex; flex-direction:column; gap:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; align-items:center; gap:10px;">
            ${flatIcon("chalkboard", 22)}
            <div class="jb-card-title" style="font-size:19px; margin:0;">黑板留言</div>
          </div>
          <button id="bb-close" class="btn btn-ghost btn-sm">关闭</button>
        </div>

        <div class="bb-editor-grid">
          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; font-size:13px;">
              <button class="bb-color-btn active" data-c="#ffffff" style="background:#ffffff;" title="白粉笔"></button>
              <button class="bb-color-btn" data-c="#facc15" style="background:#facc15;" title="黄粉笔"></button>
              <button class="bb-color-btn" data-c="#ff6b6b" style="background:#ff6b6b;" title="红粉笔"></button>
              <button class="bb-color-btn" data-c="#7dd3fc" style="background:#7dd3fc;" title="蓝粉笔"></button>
              <button id="bb-undo" class="btn btn-ghost btn-sm" style="margin-left:auto;">撤销</button>
              <button id="bb-clear-draw" class="btn btn-ghost btn-sm">擦除</button>
            </div>
            <canvas id="bb-draw-canvas" width="640" height="320" class="bb-draw-canvas"></canvas>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px;">
            <textarea id="bb-text" class="bbs-textarea" style="flex:1; min-height:210px;" maxlength="500" placeholder="写点什么...">${escapeHtml(board.text || "")}</textarea>
            <div style="font-size:12.5px; font-weight:500; color:var(--muted-foreground);">${escapeHtml(board.updatedBy)}</div>
            <button id="bb-save" class="btn btn-primary btn-sm">保存上墙</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = document.getElementById("bb-draw-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const textEl = document.getElementById("bb-text") as HTMLTextAreaElement;

  const redraw = () => {
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, "#275442");
    grad.addColorStop(1, "#1e4335");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Preview handwritten chalk text behind drawing (FZFengYKSJ)
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 25px 'FZFengYKSJ', 'KaiTi', 'STKaiti', serif";
    const lines = textEl.value.split(/\r?\n/);
    let y = 40;
    for (const line of lines.slice(0, 8)) {
      ctx.fillText(line.slice(0, 28), 22, y);
      y += 32;
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(s.points[0][0] * canvas.width, s.points[0][1] * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i][0] * canvas.width, s.points[i][1] * canvas.height);
      }
      ctx.stroke();
    }
  };
  redraw();

  textEl.oninput = redraw;

  let drawing = false;
  let currentStroke: BlackboardData["strokes"][number] | null = null;
  canvas.style.touchAction = "none";
  const normPos = (e: PointerEvent): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    ];
  };

  canvas.onpointerdown = (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    drawing = true;
    const p = normPos(e);
    currentStroke = { color: activeColor, width: 4, points: [p] };
    strokes.push(currentStroke);
    redraw();
  };
  canvas.onpointermove = (e) => {
    if (!drawing || !currentStroke) return;
    e.preventDefault();
    currentStroke.points.push(normPos(e));
    redraw();
  };
  const stopDraw = () => {
    drawing = false;
    currentStroke = null;
  };
  canvas.onpointerup = stopDraw;
  canvas.onpointercancel = stopDraw;
  canvas.onpointerleave = stopDraw;

  rootEl.querySelectorAll<HTMLButtonElement>(".bb-color-btn").forEach((btn) => {
    btn.onclick = () => {
      activeColor = btn.dataset.c || "#f7fff8";
      rootEl
        .querySelectorAll(".bb-color-btn")
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    };
  });

  document.getElementById("bb-undo")!.onclick = () => {
    strokes.pop();
    redraw();
  };
  document.getElementById("bb-clear-draw")!.onclick = () => {
    strokes.length = 0;
    redraw();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  const cleanup = () => {
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };
  window.addEventListener("keydown", onKeyDown, true);
  document.getElementById("bb-close")!.onclick = cleanup;
  document.getElementById("bb-modal-bg")!.onclick = (e) => {
    if ((e.target as HTMLElement).id === "bb-modal-bg") cleanup();
  };
  document.getElementById("bb-save")!.onclick = () => {
    onSave(board.roomId, textEl.value.trim(), strokes);
    cleanup();
  };
}

/**
 * 2. Campus Photo Wall Gallery Modal (Linked to BBS Featured Photos)
 */
export function openPhotoWallModal(opts: {
  rootEl: HTMLElement;
  entries: PhotoWallEntry[];
  onRefresh: () => Promise<PhotoWallEntry[]>;
  onOpenBbs: () => void;
  onClose: () => void;
}): void {
  const { rootEl, onRefresh, onOpenBbs, onClose } = opts;

  let closed = false;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };
  window.addEventListener("keydown", onKeyDown, true);

  const renderGallery = (entries: PhotoWallEntry[]) => {
    rootEl.innerHTML = `
      <div class="modal-backdrop" id="pw-wall-bg">
        <div class="jb-card" style="width:min(900px, 94vw); max-height:88vh; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div class="jb-card-title" style="font-size:18px; margin:0;">校园照片墙</div>
            <div style="display:flex; gap:8px;">
              <button id="pw-wall-refresh" class="btn btn-ghost btn-sm">刷新</button>
              <button id="pw-wall-bbs" class="btn btn-primary btn-sm" style="width:auto;">${flatIcon("bbs", 15)} BBS</button>
              <button id="pw-wall-close" class="btn btn-ghost btn-sm">关闭</button>
            </div>
          </div>

          <div class="photowall-grid">
            ${
              entries.length === 0
                ? `<div style="grid-column:1/-1; text-align:center; padding:42px; color:var(--muted-foreground);">
                    照片墙暂无作品 · 用手机相机拍张校园合影并上传到 BBS（管理员加精可优先上墙）！
                   </div>`
                : entries
                    .map(
                      (e) => `
                  <div class="photowall-card" data-zoom="${escapeHtml(e.imageUrl)}">
                    <img src="${escapeHtml(resolveAuthImageUrl(e.imageUrl))}" alt="${escapeHtml(e.title)}" />
                    <div class="photowall-meta">
                      <div class="photowall-title">${e.isFeatured ? "★ " : ""}${escapeHtml(e.title)}</div>
                      <div class="photowall-sub">${escapeHtml(e.authorName)} · ♥ ${e.likeCount}</div>
                    </div>
                  </div>
                `,
                    )
                    .join("")
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById("pw-wall-close")!.onclick = cleanup;
    document.getElementById("pw-wall-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "pw-wall-bg") cleanup();
    };
    document.getElementById("pw-wall-bbs")!.onclick = () => {
      cleanup();
      onOpenBbs();
    };
    document.getElementById("pw-wall-refresh")!.onclick = async () => {
      const fresh = await onRefresh();
      renderGallery(fresh);
    };

    rootEl.querySelectorAll<HTMLElement>("[data-zoom]").forEach((card) => {
      card.onclick = () => {
        const box = document.createElement("div");
        box.className = "bbs-lightbox";
        box.innerHTML = `<img src="${escapeHtml(resolveAuthImageUrl(card.dataset.zoom!))}" alt="照片墙大图" />`;
        box.onclick = () => box.remove();
        document.body.appendChild(box);
      };
    });
  };

  renderGallery(opts.entries);
}

/**
 * 3. Campus Broadcast Radio Studio Console (2F 放送室 · Discussion 02 Overhaul)
 * - Left pane: Wooden album bookshelf (click album -> track list; click or drag song/whole album -> playlist)
 * - Right pane: Shared sequential looping playlist (admins can drag-reorder / move / remove / clear)
 * - Bottom bar: Live progress bar + prev / play-pause (exact resume!) / next + volume & mute
 */
const ALBUM_PALETTE: ReadonlyArray<[string, string]> = [
  ["#2c4a6b", "#dce7f2"],
  ["#7d4347", "#f4e1de"],
  ["#2f5d50", "#dfeee7"],
  ["#6e5436", "#f2e7d5"],
  ["#4b456e", "#e5e2f3"],
  ["#335966", "#dcecf0"],
];

function getAlbumColors(albumName: string): [string, string] {
  let h = 0;
  for (let i = 0; i < albumName.length; i++) {
    h = (h * 33 + albumName.charCodeAt(i)) >>> 0;
  }
  return ALBUM_PALETTE[h % ALBUM_PALETTE.length];
}

function formatSecClock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function openRadioModal(opts: {
  rootEl: HTMLElement;
  radioEngine: CampusRadioEngine;
  isAdmin?: boolean;
  onAction: (payload: RadioActionPayload) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
}): void {
  const { rootEl, radioEngine, isAdmin = false, onAction, onToast, onClose } = opts;
  let closed = false;
  let volValue = Math.round(radioEngine.getVolume() * 100);
  let showAdminAdd = false;
  let selectedAlbum: string | null = null;
  let seekingLocal = false;
  let progressTimer: number | null = null;

  const onKeyDown = (e: KeyboardEvent) => {
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (e.key === "Escape") {
      if (tag === "input") {
        (document.activeElement as HTMLElement).blur();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (progressTimer !== null) {
      window.clearInterval(progressTimer);
      progressTimer = null;
    }
    radioEngine.setOnTrackListChange(undefined);
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const updateProgressBarDom = () => {
    if (closed || seekingLocal) return;
    const { currentSec, durationSec } = radioEngine.getPlaybackProgress();
    const curEl = document.getElementById("radio-time-cur");
    const durEl = document.getElementById("radio-time-dur");
    const barEl = document.getElementById("radio-seek-bar") as HTMLInputElement | null;
    if (curEl) curEl.textContent = formatSecClock(currentSec);
    if (durEl) durEl.textContent = durationSec > 0 ? formatSecClock(durationSec) : "--:--";
    if (barEl) {
      barEl.max = String(durationSec > 0 ? Math.ceil(durationSec) : 100);
      barEl.value = String(durationSec > 0 ? Math.min(Math.ceil(durationSec), Math.floor(currentSec)) : 0);
      barEl.disabled = durationSec <= 0;
    }
  };

  window.addEventListener("keydown", onKeyDown, true);
  radioEngine.setOnTrackListChange(() => {
    if (!closed) renderRadio(radioEngine.getState());
  });
  progressTimer = window.setInterval(updateProgressBarDom, 250);

  const renderRadio = (state: RadioState) => {
    const allTracks = radioEngine.getCustomTracks();
    const trackById = new Map<string, RadioTrackInfo>(allTracks.map((t) => [t.id, t]));
    const activeTrack = radioEngine.getTrackInfo(state.trackId);

    // Group library tracks by album name
    const albumMap = new Map<string, RadioTrackInfo[]>();
    for (const t of allTracks) {
      const alb = (t.album || "校园广播专辑").trim() || "校园广播专辑";
      const arr = albumMap.get(alb) || [];
      arr.push(t);
      albumMap.set(alb, arr);
    }
    if (selectedAlbum !== null && !albumMap.has(selectedAlbum)) {
      selectedAlbum = null;
    }

    const albums = Array.from(albumMap.entries()).map(([name, list]) => ({
      name,
      tracks: list,
      artist: list[0]?.artist || "千岁樱专辑",
      coverUrl: list.find((x) => x.coverUrl)?.coverUrl || "",
    }));

    const queue = Array.isArray(state.queue) ? state.queue : [];
    const { currentSec, durationSec } = radioEngine.getPlaybackProgress();

    const leftBodyHtml =
      allTracks.length === 0
        ? `<div class="radio-empty-hint">尚未导入 Cloudflare R2 专辑曲目。${
            isAdmin
              ? "点击右上角「+ 添加曲目」贴入 R2 直链，或点击「同步 R2 歌单」。"
              : "请联系管理员导入校园广播专辑。"
          }</div>`
        : selectedAlbum === null
          ? `
            <div class="radio-shelf-grid">
              ${albums
                .map((alb) => {
                  const [bg, ink] = getAlbumColors(alb.name);
                  return `
                    <div class="radio-album-card" draggable="true" data-drag-album="${escapeHtml(alb.name)}" data-open-album="${escapeHtml(alb.name)}" title="点击查看专辑歌曲，或直接拖拽到右侧播放列表">
                      <div class="radio-album-sleeve" style="background:${bg}; color:${ink};">
                        ${
                          alb.coverUrl
                            ? `<img class="radio-album-cover-img" src="${escapeHtml(alb.coverUrl)}" alt="${escapeHtml(alb.name)}" />`
                            : `<div class="radio-album-art-inner">
                                <span class="radio-vinyl-disc" aria-hidden="true"></span>
                                <span class="radio-album-monogram">${escapeHtml(alb.name.slice(0, 2))}</span>
                              </div>`
                        }
                        <span class="radio-album-count">${alb.tracks.length} 首</span>
                        <button type="button" class="radio-album-add-btn" data-add-album="${escapeHtml(alb.name)}" title="将整张专辑加入播放列表">＋</button>
                      </div>
                      <div class="radio-album-name">${escapeHtml(alb.name)}</div>
                      <div class="radio-album-artist">${escapeHtml(alb.artist)}</div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
          : `
            <div class="radio-album-detail-head">
              <button id="radio-back-shelf" class="btn btn-ghost btn-sm" type="button">◂ 返回书架</button>
              <div class="radio-album-detail-title">${escapeHtml(selectedAlbum)}</div>
              <button class="btn btn-primary btn-sm" style="width:auto;" type="button" data-add-album="${escapeHtml(selectedAlbum)}">＋ 整张加入</button>
            </div>
            <div class="radio-lib-track-list">
              ${(albumMap.get(selectedAlbum) || [])
                .map(
                  (t, idx) => `
                <div class="radio-lib-row" draggable="true" data-drag-track="${escapeHtml(t.id)}">
                  <span class="radio-lib-num">${String(idx + 1).padStart(2, "0")}</span>
                  <div class="radio-lib-meta" data-add-track="${escapeHtml(t.id)}" title="点击或拖拽到右侧播放列表">
                    <div class="radio-lib-title">${escapeHtml(t.title)}</div>
                    <div class="radio-lib-sub">${escapeHtml(t.artist)}${t.durationSec ? ` · ${formatSecClock(t.durationSec)}` : ""}</div>
                  </div>
                  <button class="btn btn-ghost btn-sm radio-mini-icon-btn" type="button" data-add-track="${escapeHtml(t.id)}" title="加入播放列表">＋</button>
                  ${
                    isAdmin
                      ? `<button class="btn btn-ghost btn-sm radio-mini-icon-btn" type="button" data-del-track="${escapeHtml(t.id)}" title="从曲库删除">✕</button>`
                      : ""
                  }
                </div>
              `,
                )
                .join("")}
            </div>
          `;

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="radio-bg">
        <div class="jb-card radio-studio-card">
          <div class="radio-studio-header">
            <div style="display:flex; align-items:center; gap:8px;">
              ${flatIcon("radio", 20)}
              <div>
                <div class="jb-card-title" style="font-size:17px; margin:0;">2F 放送室 · 校园唱片点歌台</div>
                <div style="font-size:11px; color:var(--muted-foreground);">点击或拖拽专辑/单曲到右侧播放列表 · 顺序循环 · 暂停保留断点</div>
              </div>
            </div>
            <button id="radio-close" class="btn btn-ghost btn-sm" title="关闭 [ESC]" type="button">✕</button>
          </div>

          <div class="radio-split-grid">
            <!-- Left Half: Album Bookshelf / Album Tracks -->
            <section class="radio-pane radio-pane-left">
              <div class="radio-pane-head">
                <span class="radio-pane-title">${selectedAlbum === null ? `唱片书架 (${albums.length} 张专辑)` : "专辑曲目"}</span>
                ${
                  isAdmin
                    ? `<div style="display:flex; gap:6px;">
                        <button id="radio-r2-sync" class="btn btn-ghost btn-sm" type="button" style="font-size:11px;">同步 R2</button>
                        <button id="radio-r2-add-toggle" class="btn btn-ghost btn-sm" type="button" style="font-size:11px;">${showAdminAdd ? "收起" : "+ 加歌"}</button>
                      </div>`
                    : ""
                }
              </div>

              ${
                isAdmin && showAdminAdd
                  ? `
                <form id="radio-r2-form" class="radio-admin-add-form">
                  <input id="r2-title" class="input" type="text" placeholder="曲目名称（如 01. 樱花飘落）" required />
                  <div style="display:flex; gap:6px;">
                    <input id="r2-artist" class="input" type="text" placeholder="艺术家" style="flex:1;" />
                    <input id="r2-album" class="input" type="text" placeholder="专辑名" style="flex:1;" value="${escapeHtml(selectedAlbum || "")}" />
                  </div>
                  <input id="r2-url" class="input" type="text" placeholder="R2 公开直链 (https://.../01.mp3) 或相对路径" required />
                  <button type="submit" class="btn btn-primary btn-sm" style="width:auto; align-self:flex-end;">保存到曲库</button>
                </form>
              `
                  : ""
              }

              <div class="radio-pane-scroll">
                ${leftBodyHtml}
              </div>
            </section>

            <!-- Right Half: Shared Sequential Looping Playlist -->
            <section class="radio-pane radio-pane-right" id="radio-drop-zone">
              <div class="radio-pane-head">
                <span class="radio-pane-title">播放列表 (${queue.length}) · 顺序循环</span>
                ${
                  isAdmin && queue.length > 0
                    ? `<button id="radio-clear-queue" class="btn btn-ghost btn-sm" type="button" style="font-size:11px; color:var(--destructive);">清空列表</button>`
                    : `<span style="font-size:11px; color:var(--muted-foreground);">${isAdmin ? "管理员可拖拽排序" : "可点歌与控制播放"}</span>`
                }
              </div>

              <div class="radio-pane-scroll radio-queue-list" id="radio-queue-list">
                ${
                  queue.length === 0
                    ? `<div class="radio-empty-hint">播放列表为空。<br/>从左侧书架点击或拖拽一首歌 / 整张专辑到这里即可开始循环播放。</div>`
                    : queue
                        .map((tid, idx) => {
                          const t = trackById.get(tid);
                          const isCurrent = idx === state.currentIndex;
                          const title = t?.title || tid;
                          const sub = t ? `${t.artist}${t.album ? ` · ${t.album}` : ""}` : "未知曲目";
                          return `
                            <div class="radio-queue-row ${isCurrent ? "active" : ""}" ${isAdmin ? 'draggable="true"' : ""} data-q-idx="${idx}">
                              <button type="button" class="radio-queue-main" data-play-idx="${idx}">
                                <span class="radio-queue-badge">${
                                  isCurrent ? (state.playing ? "▶" : "❚❚") : String(idx + 1).padStart(2, "0")
                                }</span>
                                <span class="radio-queue-text">
                                  <span class="radio-queue-title">${escapeHtml(title)}</span>
                                  <span class="radio-queue-sub">${escapeHtml(sub)}</span>
                                </span>
                                ${t?.durationSec ? `<span class="radio-queue-dur">${formatSecClock(t.durationSec)}</span>` : ""}
                              </button>
                              ${
                                isAdmin
                                  ? `
                                <div class="radio-queue-ops">
                                  <button type="button" class="radio-op-btn" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""} title="上移">↑</button>
                                  <button type="button" class="radio-op-btn" data-move-down="${idx}" ${idx === queue.length - 1 ? "disabled" : ""} title="下移">↓</button>
                                  <button type="button" class="radio-op-btn danger" data-remove-idx="${idx}" title="移除">✕</button>
                                </div>
                              `
                                  : ""
                              }
                            </div>
                          `;
                        })
                        .join("")
                }
              </div>
            </section>
          </div>

          <!-- Bottom Transport & Progress Bar -->
          <div class="radio-transport-bar">
            <div class="radio-now-info">
              <div class="radio-now-title">${activeTrack ? escapeHtml(activeTrack.title) : "当前无播放曲目"}</div>
              <div class="radio-now-sub">
                ${
                  activeTrack
                    ? `${escapeHtml(activeTrack.artist)}${activeTrack.album ? ` · ${escapeHtml(activeTrack.album)}` : ""} · ${
                        state.playing ? "放送中" : "已暂停（续播断点已保留）"
                      }`
                    : "从左侧书架添加歌曲到播放列表"
                }
              </div>
            </div>

            <div class="radio-progress-row">
              <span id="radio-time-cur" class="radio-time-lbl">${formatSecClock(currentSec)}</span>
              <input
                id="radio-seek-bar"
                class="radio-seek-bar"
                type="range"
                min="0"
                max="${durationSec > 0 ? Math.ceil(durationSec) : 100}"
                value="${durationSec > 0 ? Math.min(Math.ceil(durationSec), Math.floor(currentSec)) : 0}"
                ${durationSec <= 0 ? "disabled" : ""}
              />
              <span id="radio-time-dur" class="radio-time-lbl">${durationSec > 0 ? formatSecClock(durationSec) : "--:--"}</span>
            </div>

            <div class="radio-controls-row">
              <div class="radio-transport-btns">
                <button id="radio-prev" class="btn btn-ghost btn-sm" type="button" ${queue.length === 0 ? "disabled" : ""} title="上一首">⏮</button>
                <button id="radio-toggle-play" class="btn btn-primary btn-sm" style="width:auto; min-width:74px;" type="button" ${queue.length === 0 ? "disabled" : ""}>
                  ${state.playing ? "❚❚ 暂停" : "▶ 播放"}
                </button>
                <button id="radio-next" class="btn btn-ghost btn-sm" type="button" ${queue.length === 0 ? "disabled" : ""} title="下一首">⏭</button>
              </div>

              <div class="radio-volume-wrap">
                <button id="radio-mute" class="btn btn-ghost btn-sm" type="button" title="静音">
                  ${radioEngine.isMuted() ? flatIcon("volumeOff", 16) : flatIcon("volumeOn", 16)}
                </button>
                <input id="radio-vol" type="range" min="0" max="100" value="${volValue}" style="width:110px; accent-color:var(--primary);" />
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Close handlers
    document.getElementById("radio-close")!.onclick = cleanup;
    document.getElementById("radio-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "radio-bg") cleanup();
    };

    // Left pane navigation & click-to-enqueue
    document.getElementById("radio-back-shelf")?.addEventListener("click", () => {
      selectedAlbum = null;
      renderRadio(radioEngine.getState());
    });

    rootEl.querySelectorAll<HTMLElement>("[data-open-album]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("[data-add-album]")) return;
        selectedAlbum = card.dataset.openAlbum || null;
        renderRadio(radioEngine.getState());
      });
    });

    rootEl.querySelectorAll<HTMLButtonElement>("[data-add-album]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const albName = btn.dataset.addAlbum || "";
        const ids = (albumMap.get(albName) || []).map((t) => t.id);
        if (ids.length === 0) return;
        radioEngine.unlockAudio();
        onAction({ action: "enqueue", trackIds: ids, autoPlay: false });
        onToast?.(`已将专辑「${albName}」（${ids.length} 首）加入播放列表`);
      });
    });

    rootEl.querySelectorAll<HTMLElement>("[data-add-track]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const tid = el.dataset.addTrack || "";
        if (!tid) return;
        radioEngine.unlockAudio();
        onAction({ action: "enqueue", trackIds: [tid], autoPlay: false });
        const title = trackById.get(tid)?.title || "歌曲";
        onToast?.(`已加入播放列表：${title}`);
      });
    });

    // Drag & Drop from Left Bookshelf / Album Tracks -> Right Playlist (and Admin Reorder!)
    rootEl.querySelectorAll<HTMLElement>("[data-drag-album]").forEach((el) => {
      el.addEventListener("dragstart", (e) => {
        const albName = el.dataset.dragAlbum || "";
        e.dataTransfer?.setData("application/x-radio-album", albName);
        e.dataTransfer?.setData("text/plain", albName);
      });
    });

    rootEl.querySelectorAll<HTMLElement>("[data-drag-track]").forEach((el) => {
      el.addEventListener("dragstart", (e) => {
        const tid = el.dataset.dragTrack || "";
        e.dataTransfer?.setData("application/x-radio-track", tid);
        e.dataTransfer?.setData("text/plain", tid);
      });
    });

    const dropZone = document.getElementById("radio-drop-zone");
    if (dropZone) {
      dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropZone.classList.add("drag-over");
      });
      dropZone.addEventListener("dragleave", (e) => {
        if (!dropZone.contains(e.relatedTarget as Node | null)) {
          dropZone.classList.remove("drag-over");
        }
      });
      dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropZone.classList.remove("drag-over");
        const dt = e.dataTransfer;
        if (!dt) return;

        const albName = dt.getData("application/x-radio-album");
        if (albName) {
          const ids = (albumMap.get(albName) || []).map((t) => t.id);
          if (ids.length > 0) {
            radioEngine.unlockAudio();
            onAction({ action: "enqueue", trackIds: ids, autoPlay: false });
            onToast?.(`已拖入整张专辑「${albName}」（${ids.length} 首）`);
          }
          return;
        }

        const tid = dt.getData("application/x-radio-track");
        if (tid) {
          radioEngine.unlockAudio();
          onAction({ action: "enqueue", trackIds: [tid], autoPlay: false });
          onToast?.(`已拖入播放列表：${trackById.get(tid)?.title || tid}`);
          return;
        }
      });
    }

    // Right pane playback & admin reorder/delete
    rootEl.querySelectorAll<HTMLButtonElement>("[data-play-idx]").forEach((btn) => {
      btn.onclick = () => {
        radioEngine.unlockAudio();
        onAction({ action: "play_index", index: Number(btn.dataset.playIdx) });
      };
    });

    if (isAdmin) {
      rootEl.querySelectorAll<HTMLElement>(".radio-queue-row[data-q-idx]").forEach((row) => {
        row.addEventListener("dragstart", (e) => {
          e.dataTransfer?.setData("application/x-radio-reorder", row.dataset.qIdx || "");
          row.classList.add("dragging");
        });
        row.addEventListener("dragend", () => row.classList.remove("dragging"));
        row.addEventListener("dragover", (e) => {
          e.preventDefault();
          row.classList.add("drop-target");
        });
        row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
        row.addEventListener("drop", (e) => {
          row.classList.remove("drop-target");
          const fromRaw = e.dataTransfer?.getData("application/x-radio-reorder");
          if (fromRaw !== undefined && fromRaw !== "") {
            e.preventDefault();
            e.stopPropagation();
            const fromIndex = Number(fromRaw);
            const toIndex = Number(row.dataset.qIdx);
            if (Number.isInteger(fromIndex) && Number.isInteger(toIndex) && fromIndex !== toIndex) {
              onAction({ action: "reorder", fromIndex, toIndex });
            }
          }
        });
      });

      rootEl.querySelectorAll<HTMLButtonElement>("[data-move-up]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.moveUp);
          if (idx > 0) onAction({ action: "reorder", fromIndex: idx, toIndex: idx - 1 });
        };
      });
      rootEl.querySelectorAll<HTMLButtonElement>("[data-move-down]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.moveDown);
          if (idx < queue.length - 1) onAction({ action: "reorder", fromIndex: idx, toIndex: idx + 1 });
        };
      });
      rootEl.querySelectorAll<HTMLButtonElement>("[data-remove-idx]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          onAction({ action: "remove_index", index: Number(btn.dataset.removeIdx) });
        };
      });
      document.getElementById("radio-clear-queue")?.addEventListener("click", () => {
        onAction({ action: "clear_queue" });
      });
    }

    // Bottom transport controls
    document.getElementById("radio-toggle-play")?.addEventListener("click", () => {
      radioEngine.unlockAudio();
      onAction({ action: "toggle" });
    });
    document.getElementById("radio-prev")?.addEventListener("click", () => {
      radioEngine.unlockAudio();
      onAction({ action: "prev" });
    });
    document.getElementById("radio-next")?.addEventListener("click", () => {
      radioEngine.unlockAudio();
      onAction({ action: "next" });
    });
    document.getElementById("radio-mute")?.addEventListener("click", () => {
      radioEngine.setMuted(!radioEngine.isMuted());
      renderRadio(radioEngine.getState());
    });
    const volEl = document.getElementById("radio-vol") as HTMLInputElement | null;
    if (volEl) {
      volEl.oninput = () => {
        volValue = Number(volEl.value);
        radioEngine.setVolume(volValue / 100);
      };
    }

    const seekEl = document.getElementById("radio-seek-bar") as HTMLInputElement | null;
    if (seekEl) {
      seekEl.onpointerdown = () => {
        seekingLocal = true;
      };
      seekEl.oninput = () => {
        const curEl = document.getElementById("radio-time-cur");
        if (curEl) curEl.textContent = formatSecClock(Number(seekEl.value));
      };
      seekEl.onchange = () => {
        seekingLocal = false;
        radioEngine.unlockAudio();
        onAction({ action: "seek", positionSec: Number(seekEl.value) });
      };
    }

    // Admin R2 library controls
    document.getElementById("radio-r2-add-toggle")?.addEventListener("click", () => {
      showAdminAdd = !showAdminAdd;
      renderRadio(radioEngine.getState());
    });

    document.getElementById("radio-r2-sync")?.addEventListener("click", async () => {
      try {
        const res = await syncAdminRadioR2();
        radioEngine.setCustomTracks(res.tracks);
        onToast?.(`已从 R2 同步 ${res.count} 首专辑曲目`);
      } catch (err: any) {
        onToast?.(err?.message || "同步 R2 歌单失败");
      }
    });

    document.getElementById("radio-r2-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = (document.getElementById("r2-title") as HTMLInputElement).value.trim();
      const artist = (document.getElementById("r2-artist") as HTMLInputElement).value.trim();
      const album = (document.getElementById("r2-album") as HTMLInputElement).value.trim();
      const audioUrl = (document.getElementById("r2-url") as HTMLInputElement).value.trim();
      if (!title || !audioUrl) return;
      try {
        const res = await addAdminRadioTrack({ title, artist, album, audioUrl });
        radioEngine.setCustomTracks(res.tracks);
        showAdminAdd = false;
        onToast?.(`已添加 R2 曲目「${res.track.title}」`);
      } catch (err: any) {
        onToast?.(err?.message || "添加曲目失败");
      }
    });

    rootEl.querySelectorAll<HTMLButtonElement>("[data-del-track]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const tid = btn.dataset.delTrack!;
        try {
          const res = await deleteAdminRadioTrack(tid);
          radioEngine.setCustomTracks(res.tracks);
          onToast?.("已移除该 R2 曲目");
        } catch (err: any) {
          onToast?.(err?.message || "移除失败");
        }
      };
    });
  };

  renderRadio(radioEngine.getState());
}
