import { fetchGuestbookEntries, saveGuestbookEntry } from "../api";
import type { DrawingStroke, GomokuRoomState, GuestbookEntry } from "../types";
import {
  computeTohokuSunState,
  fetchTohokuLiveWeather,
  getCachedOnagawaWeather,
  type LiveWeatherState,
} from "./skyAndLighting";
import { getOnagawaSkySummary } from "./starfield";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function drawStrokesOnWhiteCanvas(
  canvas: HTMLCanvasElement,
  strokes: DrawingStroke[],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper border margin
  ctx.strokeStyle = "rgba(180, 168, 148, 0.28)";
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, canvas.width - 21, canvas.height - 21);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    if (!s.points || s.points.length < 2) continue;
    ctx.strokeStyle = s.color || "#222222";
    ctx.lineWidth = s.width || 3;
    ctx.beginPath();
    ctx.moveTo(s.points[0][0] * canvas.width, s.points[0][1] * canvas.height);
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i][0] * canvas.width, s.points[i][1] * canvas.height);
    }
    ctx.stroke();
  }
}

// ============================================================================
// 1. Desktop Book Guestbook Modal (Left lined/gridded text + Right white doodle + History)
// ============================================================================
export interface BookGuestbookController {
  pushLiveEntry: (entry: GuestbookEntry) => void;
  close: () => void;
}

export function openBookGuestbookModal(opts: {
  rootEl: HTMLElement;
  bookKey: string;
  roomKey: string;
  roomName: string;
  onToast: (msg: string, ms?: number) => void;
  onClose: () => void;
}): BookGuestbookController {
  const { rootEl, bookKey, roomKey, roomName, onToast, onClose } = opts;

  let closed = false;
  let loading = true;
  let saving = false;
  let entries: GuestbookEntry[] = [];
  let mode: "history" | "compose" = "compose";
  let pageIndex = 0;
  let confirmOpen = false;

  // Draft state for Compose mode (persisted while toggling to browse history)
  let draftText = "";
  let draftStrokes: DrawingStroke[] = [];
  let activeColor = "#24292f";
  let activeWidth = 3;

  const isDirty = () => draftText.trim().length > 0 || draftStrokes.length > 0;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const requestClose = () => {
    if (saving) return;
    if (isDirty()) {
      confirmOpen = true;
      renderConfirmVisibility();
      return;
    }
    cleanup();
  };

  const doSave = async (closeAfter = false): Promise<boolean> => {
    if (saving) return false;
    if (!isDirty()) {
      onToast("请先在左侧写点文字或在右侧涂鸦后再保存", 2000);
      return false;
    }
    saving = true;
    updateSaveBtnState();
    try {
      const res = await saveGuestbookEntry(bookKey, {
        roomKey,
        text: draftText,
        strokes: draftStrokes,
      });
      if (!entries.some((e) => e.id === res.entry.id)) {
        entries.push(res.entry);
      }
      draftText = "";
      draftStrokes = [];
      confirmOpen = false;
      pageIndex = Math.max(0, entries.length - 1);
      mode = "history";
      onToast("留言已保存到书本！", 2000);
      if (closeAfter) {
        cleanup();
        return true;
      }
      render();
      return true;
    } catch (err: any) {
      onToast(err?.message || "保存留言失败", 2400);
      return false;
    } finally {
      saving = false;
      updateSaveBtnState();
    }
  };

  const updateSaveBtnState = () => {
    const btn = document.getElementById("gb-btn-save") as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = saving;
      btn.textContent = saving ? "保存中..." : "保存留言 [S]";
    }
  };

  const renderConfirmVisibility = () => {
    const el = document.getElementById("gb-unsaved-modal");
    if (el) el.classList.toggle("hidden", !confirmOpen);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    const typing = tag === "textarea" || tag === "input";

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (confirmOpen) {
        confirmOpen = false;
        renderConfirmVisibility();
      } else {
        requestClose();
      }
      return;
    }

    if (confirmOpen) return;

    // Ctrl+S saves from anywhere; plain S saves when not typing inside textarea
    if (
      (e.key === "s" || e.key === "S") &&
      !e.repeat &&
      (e.ctrlKey || e.metaKey || (!typing && mode === "compose"))
    ) {
      e.preventDefault();
      e.stopPropagation();
      void doSave(false);
      return;
    }

    if (!typing && mode === "history" && entries.length > 1) {
      if (e.key === "ArrowLeft" && pageIndex > 0) {
        e.preventDefault();
        pageIndex -= 1;
        render();
      } else if (e.key === "ArrowRight" && pageIndex < entries.length - 1) {
        e.preventDefault();
        pageIndex += 1;
        render();
      }
    }
  };

  window.addEventListener("keydown", onKeyDown, true);

  const render = () => {
    if (closed) return;
    const currentEntry = entries[pageIndex] || null;
    const canBrowse = entries.length > 0;

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="gb-modal-bg">
        <div class="gb-book-shell">
          <div class="gb-book-header">
            <div class="gb-book-title-wrap">
              <span class="gb-book-icon">📖</span>
              <div>
                <div class="gb-book-kicker">${escapeHtml(roomName)} · 桌面留言本</div>
                <div class="gb-book-title">千岁樱随笔纪念册（共 ${entries.length} 页历史留言）</div>
              </div>
            </div>
            <div class="gb-book-header-actions">
              <div class="gb-mode-tabs">
                <button id="gb-tab-history" class="gb-tab-btn ${mode === "history" ? "active" : ""}" type="button" ${canBrowse ? "" : "disabled"}>
                  翻阅历史 (${entries.length})
                </button>
                <button id="gb-tab-compose" class="gb-tab-btn ${mode === "compose" ? "active" : ""}" type="button">
                  ✎ 写新一页${isDirty() ? " *" : ""}
                </button>
              </div>
              <button id="gb-btn-close" class="btn btn-ghost btn-sm" type="button">✕ 退出 [ESC]</button>
            </div>
          </div>

          ${
            loading
              ? `<div class="gb-loading-pane">正在翻开留言本...</div>`
              : mode === "history" && currentEntry
                ? `
            <div class="gb-spread">
              <div class="gb-page gb-page-left">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">✍ ${escapeHtml(currentEntry.authorNickname)}${currentEntry.authorCharName ? ` · ${escapeHtml(currentEntry.authorCharName)}` : ""}</span>
                  <span class="gb-date-tag">${formatTimestamp(currentEntry.createdAt)}</span>
                </div>
                <div class="gb-grid-paper gb-grid-readonly">${
                  currentEntry.text.trim()
                    ? escapeHtml(currentEntry.text)
                    : `<span class="gb-empty-note">（这一页只留下了右侧的手绘涂鸦）</span>`
                }</div>
                <div class="gb-page-num">第 ${pageIndex + 1} 页 · 左侧方格文稿</div>
              </div>
              <div class="gb-spine" aria-hidden="true"></div>
              <div class="gb-page gb-page-right">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">🎨 随手涂鸦</span>
                  <span class="gb-date-tag">${currentEntry.strokes.length > 0 ? `${currentEntry.strokes.length} 笔` : "空白"}</span>
                </div>
                <div class="gb-canvas-wrap">
                  <canvas id="gb-history-canvas" width="520" height="400" class="gb-white-canvas"></canvas>
                </div>
                <div class="gb-page-num">第 ${pageIndex + 1} 页 · 右侧白纸画页</div>
              </div>
            </div>

            <div class="gb-book-footer">
              <div class="gb-pager">
                <button id="gb-prev-page" class="btn btn-ghost btn-sm" type="button" ${pageIndex <= 0 ? "disabled" : ""}>◀ 上一页</button>
                <span class="gb-pager-info">第 ${pageIndex + 1} / ${entries.length} 页</span>
                <button id="gb-next-page" class="btn btn-ghost btn-sm" type="button" ${pageIndex >= entries.length - 1 ? "disabled" : ""}>下一页 ▶</button>
              </div>
              <button id="gb-go-compose" class="btn btn-primary btn-sm" style="width:auto;" type="button">✎ 我也来写一页</button>
            </div>
          `
                : `
            <div class="gb-spread">
              <div class="gb-page gb-page-left">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">✍ 左侧格纸 · 文字留言</span>
                  <span id="gb-char-count" class="gb-date-tag">${draftText.length} / 1000</span>
                </div>
                <textarea id="gb-text-input" class="gb-grid-paper gb-grid-textarea" maxlength="1000" placeholder="在方格纸上写下你的心情、约定或到此一游吧...">${escapeHtml(draftText)}</textarea>
                <div class="gb-page-num">新页面 · 左侧方格稿纸</div>
              </div>
              <div class="gb-spine" aria-hidden="true"></div>
              <div class="gb-page gb-page-right">
                <div class="gb-draw-toolbar">
                  <div class="gb-color-row">
                    ${[
                      ["#24292f", "墨黑"],
                      ["#1d4ed8", "钢笔蓝"],
                      ["#e11d48", "绯红"],
                      ["#ec4899", "樱花粉"],
                      ["#15803d", "松绿"],
                      ["#d97706", "琥珀"],
                      ["#ffffff", "橡皮擦"],
                    ]
                      .map(
                        ([col, label]) =>
                          `<button class="gb-color-dot ${activeColor === col ? "active" : ""} ${col === "#ffffff" ? "eraser" : ""}" data-color="${col}" style="background:${col};" title="${label}" type="button"></button>`,
                      )
                      .join("")}
                  </div>
                  <div class="gb-tool-row">
                    ${[
                      [2, "细"],
                      [4, "中"],
                      [9, "粗"],
                    ]
                      .map(
                        ([w, lbl]) =>
                          `<button class="gb-size-btn ${activeWidth === w ? "active" : ""}" data-width="${w}" type="button">${lbl}</button>`,
                      )
                      .join("")}
                    <button id="gb-draw-undo" class="gb-mini-btn" type="button">撤销</button>
                    <button id="gb-draw-clear" class="gb-mini-btn" type="button">清空</button>
                  </div>
                </div>
                <div class="gb-canvas-wrap">
                  <canvas id="gb-compose-canvas" width="520" height="400" class="gb-white-canvas drawable"></canvas>
                </div>
                <div class="gb-page-num">新页面 · 右侧白纸涂鸦</div>
              </div>
            </div>

            <div class="gb-book-footer">
              <span class="gb-shortcut-tip">提示：按 Ctrl+S（或非输入状态按 S）保存 · 按 ESC 退出</span>
              <button id="gb-btn-save" class="btn btn-primary btn-sm" style="width:auto;" type="button">保存留言 [S]</button>
            </div>
          `
          }

          <div id="gb-unsaved-modal" class="modal-backdrop ${confirmOpen ? "" : "hidden"}" style="z-index:80;">
            <div class="exit-dialog" style="width:min(360px,92vw);">
              <div class="exit-dialog-title">留言尚未保存，是否退出？</div>
              <div class="exit-dialog-actions" style="flex-wrap:wrap;justify-content:center;">
                <button id="gb-confirm-cancel" class="btn btn-ghost" type="button">继续编辑</button>
                <button id="gb-confirm-discard" class="btn btn-ghost" type="button" style="color:#c94a4a;">不保存退出</button>
                <button id="gb-confirm-save-exit" class="btn btn-primary" style="width:auto;" type="button">保存并退出</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Common modal controls
    document.getElementById("gb-btn-close")!.onclick = requestClose;
    document.getElementById("gb-modal-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "gb-modal-bg") requestClose();
    };
    document.getElementById("gb-tab-history")!.onclick = () => {
      if (!canBrowse) return;
      mode = "history";
      render();
    };
    document.getElementById("gb-tab-compose")!.onclick = () => {
      mode = "compose";
      render();
    };

    // Unsaved confirmation modal buttons
    document.getElementById("gb-confirm-cancel")!.onclick = () => {
      confirmOpen = false;
      renderConfirmVisibility();
    };
    document.getElementById("gb-confirm-discard")!.onclick = () => cleanup();
    document.getElementById("gb-confirm-save-exit")!.onclick = () => {
      void doSave(true);
    };
    document.getElementById("gb-unsaved-modal")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "gb-unsaved-modal") {
        confirmOpen = false;
        renderConfirmVisibility();
      }
    };

    if (loading) return;

    if (mode === "history" && currentEntry) {
      const hCanvas = document.getElementById("gb-history-canvas") as HTMLCanvasElement | null;
      if (hCanvas) drawStrokesOnWhiteCanvas(hCanvas, currentEntry.strokes);
      const prevBtn = document.getElementById("gb-prev-page");
      const nextBtn = document.getElementById("gb-next-page");
      const goCompose = document.getElementById("gb-go-compose");
      if (prevBtn) {
        prevBtn.onclick = () => {
          if (pageIndex > 0) {
            pageIndex -= 1;
            render();
          }
        };
      }
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (pageIndex < entries.length - 1) {
            pageIndex += 1;
            render();
          }
        };
      }
      if (goCompose) {
        goCompose.onclick = () => {
          mode = "compose";
          render();
        };
      }
    } else {
      const textEl = document.getElementById("gb-text-input") as HTMLTextAreaElement;
      const countEl = document.getElementById("gb-char-count")!;
      textEl.oninput = () => {
        draftText = textEl.value;
        countEl.textContent = `${draftText.length} / 1000`;
      };

      const drawCanvas = document.getElementById("gb-compose-canvas") as HTMLCanvasElement;
      drawStrokesOnWhiteCanvas(drawCanvas, draftStrokes);

      let drawing = false;
      let curStroke: DrawingStroke | null = null;
      const normPos = (e: PointerEvent): [number, number] => {
        const rect = drawCanvas.getBoundingClientRect();
        return [
          Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
          Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
        ];
      };

      drawCanvas.onpointerdown = (e) => {
        e.preventDefault();
        drawCanvas.setPointerCapture(e.pointerId);
        drawing = true;
        const p = normPos(e);
        const w = activeColor === "#ffffff" ? Math.max(12, activeWidth * 3) : activeWidth;
        curStroke = { color: activeColor, width: w, points: [p, p] };
        draftStrokes.push(curStroke);
        drawStrokesOnWhiteCanvas(drawCanvas, draftStrokes);
      };
      drawCanvas.onpointermove = (e) => {
        if (!drawing || !curStroke) return;
        const p = normPos(e);
        const prev = curStroke.points[curStroke.points.length - 1];
        if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 0.003) {
          curStroke.points.push(p);
          drawStrokesOnWhiteCanvas(drawCanvas, draftStrokes);
        }
      };
      const stopDraw = () => {
        drawing = false;
        curStroke = null;
      };
      drawCanvas.onpointerup = stopDraw;
      drawCanvas.onpointercancel = stopDraw;

      rootEl.querySelectorAll<HTMLButtonElement>(".gb-color-dot").forEach((btn) => {
        btn.onclick = () => {
          activeColor = btn.dataset.color || "#24292f";
          rootEl
            .querySelectorAll(".gb-color-dot")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        };
      });
      rootEl.querySelectorAll<HTMLButtonElement>(".gb-size-btn").forEach((btn) => {
        btn.onclick = () => {
          activeWidth = Number(btn.dataset.width) || 3;
          rootEl
            .querySelectorAll(".gb-size-btn")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        };
      });
      document.getElementById("gb-draw-undo")!.onclick = () => {
        draftStrokes.pop();
        drawStrokesOnWhiteCanvas(drawCanvas, draftStrokes);
      };
      document.getElementById("gb-draw-clear")!.onclick = () => {
        draftStrokes = [];
        drawStrokesOnWhiteCanvas(drawCanvas, draftStrokes);
      };
      document.getElementById("gb-btn-save")!.onclick = () => {
        void doSave(false);
      };
    }
  };

  render();

  fetchGuestbookEntries(bookKey)
    .then((res) => {
      if (closed) return;
      entries = res.entries || [];
      loading = false;
      if (entries.length > 0) {
        mode = "history";
        pageIndex = entries.length - 1;
      } else {
        mode = "compose";
      }
      render();
    })
    .catch((err: any) => {
      if (closed) return;
      loading = false;
      mode = "compose";
      onToast(err?.message || "加载留言历史失败", 2200);
      render();
    });

  return {
    pushLiveEntry(entry: GuestbookEntry) {
      if (closed || entry.bookKey !== bookKey) return;
      if (entries.some((e) => e.id === entry.id)) return;
      entries.push(entry);
      if (mode === "history") {
        render();
      } else {
        // Refresh tab badge without interrupting active drawing/typing
        const tab = document.getElementById("gb-tab-history") as HTMLButtonElement | null;
        if (tab) {
          tab.disabled = false;
          tab.textContent = `翻阅历史 (${entries.length})`;
        }
      }
    },
    close: cleanup,
  };
}

// ============================================================================
// 2. Built-in 15x15 Gomoku Mini-Game Modal (vs AI + Live Multiplayer Room Sync)
// ============================================================================
const BOARD_N = 15;
const STAR_POINTS: Array<[number, number]> = [
  [3, 3],
  [3, 11],
  [7, 7],
  [11, 3],
  [11, 11],
];

function checkLocalGomokuWin(board: number[], cell: number, color: number): number[] | null {
  const r0 = Math.floor(cell / BOARD_N);
  const c0 = cell % BOARD_N;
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
      if (r < 0 || r >= BOARD_N || c < 0 || c >= BOARD_N || board[r * BOARD_N + c] !== color) break;
      line.push(r * BOARD_N + c);
    }
    for (let s = 1; s < 5; s++) {
      const r = r0 - dr * s;
      const c = c0 - dc * s;
      if (r < 0 || r >= BOARD_N || c < 0 || c >= BOARD_N || board[r * BOARD_N + c] !== color) break;
      line.unshift(r * BOARD_N + c);
    }
    if (line.length >= 5) return line;
  }
  return null;
}

function scoreDirectionForColor(
  board: number[],
  r0: number,
  c0: number,
  dr: number,
  dc: number,
  color: number,
): number {
  let count = 1;
  let openEnds = 0;

  let r = r0 + dr;
  let c = c0 + dc;
  while (r >= 0 && r < BOARD_N && c >= 0 && c < BOARD_N && board[r * BOARD_N + c] === color) {
    count++;
    r += dr;
    c += dc;
  }
  if (r >= 0 && r < BOARD_N && c >= 0 && c < BOARD_N && board[r * BOARD_N + c] === 0) {
    openEnds++;
  }

  r = r0 - dr;
  c = c0 - dc;
  while (r >= 0 && r < BOARD_N && c >= 0 && c < BOARD_N && board[r * BOARD_N + c] === color) {
    count++;
    r -= dr;
    c -= dc;
  }
  if (r >= 0 && r < BOARD_N && c >= 0 && c < BOARD_N && board[r * BOARD_N + c] === 0) {
    openEnds++;
  }

  if (count >= 5) return 1_000_000;
  if (count === 4) return openEnds === 2 ? 120_000 : openEnds === 1 ? 12_000 : 0;
  if (count === 3) return openEnds === 2 ? 10_000 : openEnds === 1 ? 800 : 0;
  if (count === 2) return openEnds === 2 ? 500 : openEnds === 1 ? 80 : 0;
  return openEnds === 2 ? 16 : 4;
}

function chooseAiMove(board: number[], aiColor: 1 | 2): number {
  const oppColor = aiColor === 1 ? 2 : 1;
  const dirs = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];

  let anyStone = false;
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== 0) {
      anyStone = true;
      break;
    }
  }
  if (!anyStone) return 7 * BOARD_N + 7; // Center (天元)

  let bestCell = -1;
  let bestScore = -1;

  for (let cell = 0; cell < BOARD_N * BOARD_N; cell++) {
    if (board[cell] !== 0) continue;
    const r = Math.floor(cell / BOARD_N);
    const c = cell % BOARD_N;

    // Only consider cells within 2 steps of an existing stone
    let near = false;
    for (let dr = -2; dr <= 2 && !near; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < BOARD_N && nc >= 0 && nc < BOARD_N && board[nr * BOARD_N + nc] !== 0) {
          near = true;
          break;
        }
      }
    }
    if (!near) continue;

    let atk = 0;
    let def = 0;
    for (const [dr, dc] of dirs) {
      atk += scoreDirectionForColor(board, r, c, dr, dc, aiColor);
      def += scoreDirectionForColor(board, r, c, dr, dc, oppColor);
    }

    const centerBonus = 14 - (Math.abs(r - 7) + Math.abs(c - 7));
    // Slightly prioritize winning immediately, otherwise balance offense & strong defense
    const score = atk >= 1_000_000 ? 10_000_000 : def >= 1_000_000 ? 5_000_000 : atk * 1.08 + def * 0.98 + centerBonus;
    if (score > bestScore) {
      bestScore = score;
      bestCell = cell;
    }
  }

  return bestCell >= 0 ? bestCell : board.indexOf(0);
}

export interface GomokuModalController {
  applyRemoteState: (state: GomokuRoomState) => void;
  close: () => void;
}

export function openGomokuModal(opts: {
  rootEl: HTMLElement;
  boardKey: string;
  roomName: string;
  myQq: string;
  onJoinOnline: (boardKey: string) => void;
  onSeatOnline: (boardKey: string, color: 0 | 1 | 2) => void;
  onMoveOnline: (boardKey: string, cell: number) => void;
  onResetOnline: (boardKey: string) => void;
  onLeaveOnline: (boardKey: string) => void;
  onClose: () => void;
}): GomokuModalController {
  const {
    rootEl,
    boardKey,
    roomName,
    myQq,
    onJoinOnline,
    onSeatOnline,
    onMoveOnline,
    onResetOnline,
    onLeaveOnline,
    onClose,
  } = opts;

  let closed = false;
  let mode: "ai" | "online" = "ai";
  let joinedOnline = false;
  let hoverCell = -1;
  let aiThinkingTimer: number | null = null;

  // Local AI match state
  let humanColor: 1 | 2 = 1;
  let aiBoard: number[] = new Array(225).fill(0);
  let aiHistory: number[] = [];
  let aiTurn: 1 | 2 = 1;
  let aiWinner: 0 | 1 | 2 | 3 = 0;
  let aiWinLine: number[] = [];

  // Remote synced state
  let remoteState: GomokuRoomState = {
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

  const resetAiGame = (nextHumanColor: 1 | 2 = humanColor) => {
    if (aiThinkingTimer !== null) {
      window.clearTimeout(aiThinkingTimer);
      aiThinkingTimer = null;
    }
    humanColor = nextHumanColor;
    aiBoard = new Array(225).fill(0);
    aiHistory = [];
    aiTurn = 1;
    aiWinner = 0;
    aiWinLine = [];
    render();
    if (humanColor === 2) {
      scheduleAiMove();
    }
  };

  const scheduleAiMove = () => {
    if (closed || mode !== "ai" || aiWinner !== 0) return;
    const aiColor: 1 | 2 = humanColor === 1 ? 2 : 1;
    if (aiTurn !== aiColor) return;
    aiThinkingTimer = window.setTimeout(() => {
      aiThinkingTimer = null;
      if (closed || mode !== "ai" || aiWinner !== 0 || aiTurn !== aiColor) return;
      const cell = chooseAiMove(aiBoard, aiColor);
      if (cell < 0 || aiBoard[cell] !== 0) return;
      aiBoard[cell] = aiColor;
      aiHistory.push(cell);
      const win = checkLocalGomokuWin(aiBoard, cell, aiColor);
      if (win) {
        aiWinner = aiColor;
        aiWinLine = win;
      } else if (aiHistory.length >= 225) {
        aiWinner = 3;
        aiWinLine = [];
      } else {
        aiTurn = humanColor;
      }
      render();
    }, 220);
  };

  const undoAiMove = () => {
    if (aiThinkingTimer !== null) {
      window.clearTimeout(aiThinkingTimer);
      aiThinkingTimer = null;
    }
    if (aiHistory.length === 0) return;
    // Pop until it's human's turn again (usually 2 plies, or 1 if human just won)
    const steps = aiTurn === humanColor && aiHistory.length >= 2 ? 2 : 1;
    for (let i = 0; i < steps && aiHistory.length > 0; i++) {
      const c = aiHistory.pop()!;
      aiBoard[c] = 0;
    }
    aiWinner = 0;
    aiWinLine = [];
    aiTurn = aiHistory.length % 2 === 0 ? 1 : 2;
    render();
    if (aiTurn !== humanColor) scheduleAiMove();
  };

  const getCurrentView = () => {
    if (mode === "ai") {
      return {
        board: aiBoard,
        turn: aiTurn,
        winner: aiWinner,
        winLine: aiWinLine,
        lastMove: aiHistory.length > 0 ? aiHistory[aiHistory.length - 1] : -1,
      };
    }
    return {
      board: remoteState.board,
      turn: remoteState.turn,
      winner: remoteState.winner,
      winLine: remoteState.winLine,
      lastMove: remoteState.lastMove,
    };
  };

  const drawBoard = () => {
    const canvas = document.getElementById("gomoku-canvas") as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const pad = 30;
    const step = (W - pad * 2) / (BOARD_N - 1);
    const { board, turn, winner, winLine, lastMove } = getCurrentView();

    // Warm kaya wood board background
    const grad = ctx.createLinearGradient(0, 0, W, W);
    grad.addColorStop(0, "#e2b878");
    grad.addColorStop(0.5, "#d8a862");
    grad.addColorStop(1, "#c8944d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, W);

    // Subtle wood grain lines
    ctx.strokeStyle = "rgba(115, 72, 28, 0.08)";
    ctx.lineWidth = 1;
    for (let y = 6; y < W; y += 11) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y + Math.sin(y * 0.05) * 3);
      ctx.stroke();
    }

    // Outer frame
    ctx.strokeStyle = "#4b3218";
    ctx.lineWidth = 2;
    ctx.strokeRect(pad - 2, pad - 2, step * (BOARD_N - 1) + 4, step * (BOARD_N - 1) + 4);

    // 15x15 Grid lines
    ctx.strokeStyle = "#5a3d1e";
    ctx.lineWidth = 1;
    for (let i = 0; i < BOARD_N; i++) {
      const p = pad + i * step;
      ctx.beginPath();
      ctx.moveTo(pad, p);
      ctx.lineTo(pad + step * (BOARD_N - 1), p);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p, pad);
      ctx.lineTo(p, pad + step * (BOARD_N - 1));
      ctx.stroke();
    }

    // 5 Star points (星位 & 天元)
    ctx.fillStyle = "#3f2810";
    for (const [sr, sc] of STAR_POINTS) {
      ctx.beginPath();
      ctx.arc(pad + sc * step, pad + sr * step, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hover preview stone
    if (winner === 0 && hoverCell >= 0 && board[hoverCell] === 0) {
      const hr = Math.floor(hoverCell / BOARD_N);
      const hc = hoverCell % BOARD_N;
      const hx = pad + hc * step;
      const hy = pad + hr * step;
      const canPlace =
        mode === "ai"
          ? turn === humanColor
          : (turn === 1 && (!remoteState.black || remoteState.black.qq === myQq)) ||
            (turn === 2 && (!remoteState.white || remoteState.white.qq === myQq));
      if (canPlace) {
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = turn === 1 ? "#16181c" : "#f7f7f5";
        ctx.beginPath();
        ctx.arc(hx, hy, step * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Placed stones
    const winSet = new Set(winLine);
    const radius = step * 0.43;
    for (let cell = 0; cell < BOARD_N * BOARD_N; cell++) {
      const val = board[cell];
      if (val === 0) continue;
      const r = Math.floor(cell / BOARD_N);
      const c = cell % BOARD_N;
      const x = pad + c * step;
      const y = pad + r * step;

      // Soft drop shadow
      ctx.fillStyle = "rgba(35, 22, 10, 0.34)";
      ctx.beginPath();
      ctx.arc(x + 1.8, y + 2.4, radius, 0, Math.PI * 2);
      ctx.fill();

      // 3D radial-shaded stone
      const sg = ctx.createRadialGradient(
        x - radius * 0.32,
        y - radius * 0.32,
        radius * 0.1,
        x,
        y,
        radius,
      );
      if (val === 1) {
        sg.addColorStop(0, "#4c5460");
        sg.addColorStop(0.35, "#1f2329");
        sg.addColorStop(1, "#0d0f12");
      } else {
        sg.addColorStop(0, "#ffffff");
        sg.addColorStop(0.65, "#f0efe9");
        sg.addColorStop(1, "#c8c5bc");
      }
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (val === 2) {
        ctx.strokeStyle = "rgba(90, 82, 70, 0.35)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      // Highlight winning 5 stones
      if (winSet.has(cell)) {
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(x, y, radius + 1.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Last move dot
      if (cell === lastMove) {
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (aiThinkingTimer !== null) {
      window.clearTimeout(aiThinkingTimer);
      aiThinkingTimer = null;
    }
    window.removeEventListener("keydown", onKeyDown, true);
    if (joinedOnline) {
      onLeaveOnline(boardKey);
    }
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const render = () => {
    if (closed) return;
    const { turn, winner } = getCurrentView();

    let statusText = "";
    if (winner === 1) statusText = "🎉 黑棋五连获胜！";
    else if (winner === 2) statusText = "🎉 白棋五连获胜！";
    else if (winner === 3) statusText = "棋盘已满，双方平局";
    else if (mode === "ai") {
      statusText =
        turn === humanColor
          ? `轮到你落子（${humanColor === 1 ? "黑棋" : "白棋"}）`
          : `电脑思考中（${humanColor === 1 ? "白棋" : "黑棋"}）...`;
    } else {
      const turnWho = turn === 1 ? remoteState.black?.nickname || "黑方待入座" : remoteState.white?.nickname || "白方待入座";
      statusText = `当前回合：${turn === 1 ? "黑棋" : "白棋"}（${turnWho}）`;
    }

    const mySeat =
      remoteState.black?.qq === myQq ? 1 : remoteState.white?.qq === myQq ? 2 : 0;

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="gomoku-modal-bg">
        <div class="gomoku-shell">
          <div class="gomoku-header">
            <div>
              <div class="gb-book-kicker">${escapeHtml(roomName)} · 桌面五子棋</div>
              <div class="gb-book-title">十五路五子棋</div>
            </div>
            <div class="gb-book-header-actions">
              <div class="gb-mode-tabs">
                <button id="gomoku-tab-ai" class="gb-tab-btn ${mode === "ai" ? "active" : ""}" type="button">人机对战</button>
                <button id="gomoku-tab-online" class="gb-tab-btn ${mode === "online" ? "active" : ""}" type="button">同桌联机</button>
              </div>
              <button id="gomoku-close" class="btn btn-ghost btn-sm" type="button">✕ 退出 [ESC]</button>
            </div>
          </div>

          <div class="gomoku-body">
            <canvas id="gomoku-canvas" width="480" height="480" class="gomoku-canvas"></canvas>

            <div class="gomoku-side">
              <div class="gomoku-status-card ${winner !== 0 ? "win" : ""}">
                <span class="gomoku-stone-badge ${turn === 1 ? "black" : "white"}"></span>
                <span>${escapeHtml(statusText)}</span>
              </div>

              ${
                mode === "ai"
                  ? `
                <div class="gomoku-panel-block">
                  <div class="gomoku-block-label">选择执子</div>
                  <div class="gomoku-btn-row">
                    <button id="gomoku-pick-black" class="decor-btn ${humanColor === 1 ? "active" : ""}" type="button">● 执黑先手</button>
                    <button id="gomoku-pick-white" class="decor-btn ${humanColor === 2 ? "active" : ""}" type="button">○ 执白后手</button>
                  </div>
                </div>
                <div class="gomoku-panel-block">
                  <div class="gomoku-block-label">对局操作</div>
                  <div class="gomoku-btn-row">
                    <button id="gomoku-undo" class="decor-btn" type="button" ${aiHistory.length === 0 ? "disabled" : ""}>悔棋</button>
                    <button id="gomoku-restart" class="decor-btn primary" type="button">重新开始</button>
                  </div>
                </div>
                <div class="gomoku-tip">黑棋先手，横/竖/斜任意方向先连成五子即胜。也可切到「同桌联机」和朋友一起下！</div>
              `
                  : `
                <div class="gomoku-panel-block">
                  <div class="gomoku-block-label">同桌棋位（实时同步）</div>
                  <div class="gomoku-seat-row">
                    <span>● 黑方：<strong>${escapeHtml(remoteState.black?.nickname || "空位")}</strong></span>
                    ${
                      mySeat === 1
                        ? `<button id="gomoku-seat-leave" class="decor-btn" type="button">离座</button>`
                        : !remoteState.black
                          ? `<button id="gomoku-seat-black" class="decor-btn primary" type="button">执黑入座</button>`
                          : ""
                    }
                  </div>
                  <div class="gomoku-seat-row">
                    <span>○ 白方：<strong>${escapeHtml(remoteState.white?.nickname || "空位")}</strong></span>
                    ${
                      mySeat === 2
                        ? `<button id="gomoku-seat-leave" class="decor-btn" type="button">离座</button>`
                        : !remoteState.white
                          ? `<button id="gomoku-seat-white" class="decor-btn primary" type="button">执白入座</button>`
                          : ""
                    }
                  </div>
                </div>
                <div class="gomoku-panel-block">
                  <div class="gomoku-block-label">棋局控制</div>
                  <div class="gomoku-btn-row">
                    <button id="gomoku-online-reset" class="decor-btn primary" type="button">重开一局</button>
                  </div>
                </div>
                <div class="gomoku-tip">在同一张五子棋盘按 E 打开即可联机对弈或旁观。</div>
              `
              }
            </div>
          </div>
        </div>
      </div>
    `;

    drawBoard();

    document.getElementById("gomoku-close")!.onclick = cleanup;
    document.getElementById("gomoku-modal-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "gomoku-modal-bg") cleanup();
    };
    document.getElementById("gomoku-tab-ai")!.onclick = () => {
      mode = "ai";
      render();
    };
    document.getElementById("gomoku-tab-online")!.onclick = () => {
      mode = "online";
      if (!joinedOnline) {
        joinedOnline = true;
        onJoinOnline(boardKey);
      }
      render();
    };

    if (mode === "ai") {
      document.getElementById("gomoku-pick-black")!.onclick = () => resetAiGame(1);
      document.getElementById("gomoku-pick-white")!.onclick = () => resetAiGame(2);
      document.getElementById("gomoku-undo")!.onclick = undoAiMove;
      document.getElementById("gomoku-restart")!.onclick = () => resetAiGame(humanColor);
    } else {
      const btnB = document.getElementById("gomoku-seat-black");
      const btnW = document.getElementById("gomoku-seat-white");
      const btnL = document.getElementById("gomoku-seat-leave");
      if (btnB) btnB.onclick = () => onSeatOnline(boardKey, 1);
      if (btnW) btnW.onclick = () => onSeatOnline(boardKey, 2);
      if (btnL) btnL.onclick = () => onSeatOnline(boardKey, 0);
      document.getElementById("gomoku-online-reset")!.onclick = () => onResetOnline(boardKey);
    }

    const canvas = document.getElementById("gomoku-canvas") as HTMLCanvasElement;
    const hitCell = (e: MouseEvent): number => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const pad = 30;
      const step = (canvas.width - pad * 2) / (BOARD_N - 1);
      const col = Math.round((x - pad) / step);
      const row = Math.round((y - pad) / step);
      if (col < 0 || col >= BOARD_N || row < 0 || row >= BOARD_N) return -1;
      const dist = Math.hypot(x - (pad + col * step), y - (pad + row * step));
      return dist <= step * 0.48 ? row * BOARD_N + col : -1;
    };

    canvas.onmousemove = (e) => {
      const next = hitCell(e);
      if (next !== hoverCell) {
        hoverCell = next;
        drawBoard();
      }
    };
    canvas.onmouseleave = () => {
      if (hoverCell !== -1) {
        hoverCell = -1;
        drawBoard();
      }
    };
    canvas.onclick = (e) => {
      const cell = hitCell(e);
      if (cell < 0) return;
      if (mode === "ai") {
        if (aiWinner !== 0 || aiTurn !== humanColor || aiBoard[cell] !== 0) return;
        aiBoard[cell] = humanColor;
        aiHistory.push(cell);
        const win = checkLocalGomokuWin(aiBoard, cell, humanColor);
        if (win) {
          aiWinner = humanColor;
          aiWinLine = win;
        } else if (aiHistory.length >= 225) {
          aiWinner = 3;
          aiWinLine = [];
        } else {
          aiTurn = humanColor === 1 ? 2 : 1;
        }
        render();
        if (aiWinner === 0) scheduleAiMove();
      } else {
        if (remoteState.winner !== 0 || remoteState.board[cell] !== 0) return;
        onMoveOnline(boardKey, cell);
      }
    };
  };

  render();

  return {
    applyRemoteState(state: GomokuRoomState) {
      if (closed || state.boardKey !== boardKey) return;
      remoteState = state;
      if (mode === "online") render();
    },
    close: cleanup,
  };
}

// ============================================================================
// 3. Observatory Meteorological & Astronomy Forecast Terminal (Yesterday -> +5 Days)
// ============================================================================
function formatDayOffsetBadge(offset: number, dateStr: string): string {
  const shortDate = dateStr.length >= 10 ? dateStr.slice(5) : dateStr;
  if (offset === -1) return `昨天 (${shortDate})`;
  if (offset === 0) return `今天 (${shortDate})`;
  if (offset === 1) return `明天 (${shortDate})`;
  if (offset === 2) return `后天 (${shortDate})`;
  const d = new Date(`${dateStr}T12:00:00+09:00`);
  const weekNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const wk = Number.isNaN(d.getTime()) ? `+${offset}天` : weekNames[d.getDay()];
  return `${wk} (${shortDate})`;
}

export function openWeatherTerminalModal(opts: {
  rootEl: HTMLElement;
  onWeatherRefreshed?: (state: LiveWeatherState) => void;
  onClose: () => void;
}): void {
  const { rootEl, onWeatherRefreshed, onClose } = opts;

  let closed = false;
  let loading = false;
  let state: LiveWeatherState | null = getCachedOnagawaWeather();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const render = () => {
    if (closed) return;
    const now = new Date();
    const sun = computeTohokuSunState(now);
    const sky = getOnagawaSkySummary(now);

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="obs-weather-bg">
        <div class="obs-term-shell">
          <div class="obs-term-header">
            <div class="gb-book-title-wrap">
              <span class="gb-book-icon">🔭</span>
              <div>
                <div class="gb-book-kicker">宫城县石卷市女川町 · 38.5°N, 141.5°E (JST UTC+9)</div>
                <div class="gb-book-title">千岁樱天文台 · 气象与星象观测终端</div>
              </div>
            </div>
            <div class="gb-book-header-actions">
              <button id="obs-weather-refresh" class="decor-btn" type="button" ${loading ? "disabled" : ""}>
                ${loading ? "刷新中..." : "↻ 刷新实况"}
              </button>
              <button id="obs-weather-close" class="btn btn-ghost btn-sm" type="button">✕ 退出 [ESC]</button>
            </div>
          </div>

          ${
            !state
              ? `<div class="gb-loading-pane">正在连接女川町气象观测数据...</div>`
              : `
            <div class="obs-summary-grid">
              <div class="obs-now-card">
                <div class="obs-now-main">
                  <span class="obs-now-icon">${state.weatherIcon}</span>
                  <div>
                    <div class="obs-now-temp">${state.temperatureC.toFixed(1)}°C · ${escapeHtml(state.weatherLabel)}</div>
                    <div class="obs-now-sub">
                      云量 ${Math.round(state.cloudCover * 100)}% · 湿度 ${state.humidityPct}% · 风速 ${state.windKmh} km/h · 降水 ${state.precipitationMm} mm
                    </div>
                  </div>
                </div>
                <div class="obs-source-tag">
                  ${state.source === "live" ? "● 实时气象 API（Open-Meteo）" : "○ 离线默认气象模型"} · 更新于 ${formatTimestamp(state.updatedAt)}
                </div>
              </div>

              <div class="obs-astro-card">
                <div class="obs-astro-title">🌌 当前女川町实时天象</div>
                <div class="obs-astro-row">
                  <span>地方恒星时 (LST)：<strong>${sky.lstText}</strong></span>
                  <span>太阳高度角：<strong>${sun.altitudeDeg.toFixed(1)}°</strong></span>
                </div>
                <div class="obs-astro-row">
                  <span>北极星仰角：<strong>${sky.polarisAltDeg.toFixed(1)}°（正北）</strong></span>
                </div>
                <div class="obs-astro-const">
                  当前天顶/高空主要星座：<strong>${escapeHtml(sky.visibleConstellations.join(" · ") || "北极星 / 仙后座")}</strong>
                </div>
              </div>
            </div>

            <div class="obs-forecast-section">
              <div class="obs-section-label">昨天至未来五天天气预报（共 7 日）</div>
              <div class="obs-forecast-grid">
                ${state.daily
                  .map(
                    (d) => `
                  <div class="obs-day-card ${d.dayOffset === 0 ? "today" : d.dayOffset === -1 ? "past" : ""}">
                    <div class="obs-day-date">${escapeHtml(formatDayOffsetBadge(d.dayOffset, d.date))}</div>
                    <div class="obs-day-icon">${d.weatherIcon}</div>
                    <div class="obs-day-cond">${escapeHtml(d.weatherLabel)}</div>
                    <div class="obs-day-temp">
                      <span class="hi">${d.tempMax}°</span>
                      <span class="sep">/</span>
                      <span class="lo">${d.tempMin}°</span>
                    </div>
                    <div class="obs-day-meta">降水 ${d.precipProb}% (${d.precipMm}mm)</div>
                    <div class="obs-day-meta">风力 ${d.windMaxKmh} km/h</div>
                    <div class="obs-day-sun">🌅 ${d.sunrise} · 🌇 ${d.sunset}</div>
                  </div>
                `,
                  )
                  .join("")}
              </div>
            </div>
          `
          }
        </div>
      </div>
    `;

    document.getElementById("obs-weather-close")!.onclick = cleanup;
    document.getElementById("obs-weather-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "obs-weather-bg") cleanup();
    };
    document.getElementById("obs-weather-refresh")!.onclick = () => {
      void loadFresh();
    };
  };

  const loadFresh = async () => {
    loading = true;
    render();
    const fresh = await fetchTohokuLiveWeather();
    if (closed) return;
    state = fresh;
    loading = false;
    onWeatherRefreshed?.(fresh);
    render();
  };

  render();
  if (!state || Date.now() - state.updatedAt > 5 * 60 * 1000) {
    void loadFresh();
  }
}
