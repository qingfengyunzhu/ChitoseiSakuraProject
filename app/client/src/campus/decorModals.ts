import {
  assignTapeToRecorder,
  deleteCassetteTape,
  fetchArchivedGuestbooks,
  fetchCassetteTapeDetail,
  fetchCassetteTapes,
  fetchGuestbookEntries,
  saveGuestbookEntry,
} from "../api";
import type {
  CassetteColor,
  CassetteTapeSummary,
  DrawingStroke,
  GomokuRoomState,
  GuestbookArchiveSummary,
  GuestbookEntry,
  InstrumentKind,
  RecordedNoteEvent,
  TapePlaybackState,
} from "../types";
import { flatIcon, weatherFlatIcon } from "../ui/flatIcons";
import { sharedInstrumentSynth } from "./instrumentModal";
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
  readOnly?: boolean;
  onToast: (msg: string, ms?: number) => void;
  onClose: () => void;
}): BookGuestbookController {
  const { rootEl, bookKey, roomKey, roomName, readOnly = false, onToast, onClose } = opts;

  let closed = false;
  let loading = true;
  let saving = false;
  let entries: GuestbookEntry[] = [];
  let mode: "history" | "compose" = readOnly ? "history" : "compose";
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
              <span class="gb-book-icon">${flatIcon("book", 22)}</span>
              <div>
                <div class="gb-book-kicker">${escapeHtml(roomName)}</div>
                <div class="gb-book-title">教室留言本 (${entries.length})</div>
              </div>
            </div>
            <div class="gb-book-header-actions">
              <div class="gb-mode-tabs">
                <button id="gb-tab-history" class="gb-tab-btn ${mode === "history" ? "active" : ""}" type="button" ${canBrowse ? "" : "disabled"}>
                  历史 (${entries.length})
                </button>
                ${
                  !readOnly
                    ? `<button id="gb-tab-compose" class="gb-tab-btn ${mode === "compose" ? "active" : ""}" type="button">写新留言${isDirty() ? " *" : ""}</button>`
                    : ""
                }
              </div>
              <button id="gb-btn-close" class="btn btn-ghost btn-sm" type="button">退出 [ESC]</button>
            </div>
          </div>

          ${
            loading
              ? `<div class="gb-loading-pane">加载中...</div>`
              : mode === "history" && currentEntry
                ? `
            <div class="gb-spread">
              <div class="gb-page gb-page-left">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">${escapeHtml(currentEntry.authorNickname)}${currentEntry.authorCharName ? ` · ${escapeHtml(currentEntry.authorCharName)}` : ""}</span>
                  <span class="gb-date-tag">${formatTimestamp(currentEntry.createdAt)}</span>
                </div>
                <div class="gb-grid-paper gb-grid-readonly">${
                  currentEntry.text.trim()
                    ? escapeHtml(currentEntry.text)
                    : `<span class="gb-empty-note">（无文字）</span>`
                }</div>
                <div class="gb-page-num">${pageIndex + 1} / ${entries.length}</div>
              </div>
              <div class="gb-spine" aria-hidden="true"></div>
              <div class="gb-page gb-page-right">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">${flatIcon("brush", 14)} 涂鸦</span>
                  <span class="gb-date-tag">${currentEntry.strokes.length > 0 ? `${currentEntry.strokes.length} 笔` : ""}</span>
                </div>
                <div class="gb-canvas-wrap">
                  <canvas id="gb-history-canvas" width="520" height="400" class="gb-white-canvas"></canvas>
                </div>
                <div class="gb-page-num">${pageIndex + 1} / ${entries.length}</div>
              </div>
            </div>

            <div class="gb-book-footer">
              <div class="gb-pager">
                <button id="gb-prev-page" class="btn btn-ghost btn-sm" type="button" ${pageIndex <= 0 ? "disabled" : ""}>上一页</button>
                <span class="gb-pager-info">${pageIndex + 1} / ${entries.length}</span>
                <button id="gb-next-page" class="btn btn-ghost btn-sm" type="button" ${pageIndex >= entries.length - 1 ? "disabled" : ""}>下一页</button>
              </div>
              <button id="gb-go-compose" class="btn btn-primary btn-sm" style="width:auto;" type="button">写新留言</button>
            </div>
          `
                : `
            <div class="gb-spread">
              <div class="gb-page gb-page-left">
                <div class="gb-page-meta">
                  <span class="gb-author-tag">${flatIcon("edit", 14)} 文字</span>
                  <span id="gb-char-count" class="gb-date-tag">${draftText.length} / 1000</span>
                </div>
                <textarea id="gb-text-input" class="gb-grid-paper gb-grid-textarea" maxlength="1000" placeholder="写点什么...">${escapeHtml(draftText)}</textarea>
                <div class="gb-page-num">新页面</div>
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
    const composeTabBtn = document.getElementById("gb-tab-compose");
    if (composeTabBtn && !readOnly) {
      composeTabBtn.onclick = () => {
        mode = "compose";
        render();
      };
    }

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
    if (winner === 1) statusText = "黑棋获胜";
    else if (winner === 2) statusText = "白棋获胜";
    else if (winner === 3) statusText = "双方平局";
    else if (mode === "ai") {
      statusText = turn === humanColor ? `${humanColor === 1 ? "黑方" : "白方"}回合` : "电脑思考中...";
    } else {
      const turnWho = turn === 1 ? remoteState.black?.nickname || "待入座" : remoteState.white?.nickname || "待入座";
      statusText = `${turn === 1 ? "黑方" : "白方"}回合 · ${turnWho}`;
    }

    const mySeat =
      remoteState.black?.qq === myQq ? 1 : remoteState.white?.qq === myQq ? 2 : 0;

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="gomoku-modal-bg">
        <div class="gomoku-shell">
          <div class="gomoku-header">
            <div class="gb-book-title-wrap">
              <span class="gb-book-icon">${flatIcon("gomoku", 22)}</span>
              <div>
                <div class="gb-book-kicker">${escapeHtml(roomName)}</div>
                <div class="gb-book-title">五子棋</div>
              </div>
            </div>
            <div class="gb-book-header-actions">
              <div class="gb-mode-tabs">
                <button id="gomoku-tab-ai" class="gb-tab-btn ${mode === "ai" ? "active" : ""}" type="button">人机</button>
                <button id="gomoku-tab-online" class="gb-tab-btn ${mode === "online" ? "active" : ""}" type="button">联机</button>
              </div>
              <button id="gomoku-close" class="btn btn-ghost btn-sm" type="button">退出 [ESC]</button>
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
                  <div class="gomoku-block-label">执子</div>
                  <div class="gomoku-btn-row">
                    <button id="gomoku-pick-black" class="decor-btn ${humanColor === 1 ? "active" : ""}" type="button">执黑先手</button>
                    <button id="gomoku-pick-white" class="decor-btn ${humanColor === 2 ? "active" : ""}" type="button">执白后手</button>
                  </div>
                </div>
                <div class="gomoku-panel-block">
                  <div class="gomoku-block-label">操作</div>
                  <div class="gomoku-btn-row">
                    <button id="gomoku-undo" class="decor-btn" type="button" ${aiHistory.length === 0 ? "disabled" : ""}>悔棋</button>
                    <button id="gomoku-restart" class="decor-btn primary" type="button">重新开局</button>
                  </div>
                </div>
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
              <span class="gb-book-icon">${flatIcon("telescope", 22)}</span>
              <div>
                <div class="gb-book-kicker">38.5°N · 141.5°E · JST</div>
                <div class="gb-book-title">女川町观测终端</div>
              </div>
            </div>
            <div class="gb-book-header-actions">
              <button id="obs-weather-refresh" class="decor-btn" type="button" ${loading ? "disabled" : ""}>
                ${loading ? "刷新中..." : "刷新"}
              </button>
              <button id="obs-weather-close" class="btn btn-ghost btn-sm" type="button">退出 [ESC]</button>
            </div>
          </div>

          ${
            !state
              ? `<div class="gb-loading-pane">加载气象数据...</div>`
              : `
            <div class="obs-summary-grid">
              <div class="obs-now-card">
                <div class="obs-now-main">
                  <span class="obs-now-icon">${weatherFlatIcon(state.weather, 44)}</span>
                  <div>
                    <div class="obs-now-temp">${state.temperatureC.toFixed(1)}°C · ${escapeHtml(state.weatherLabel)}</div>
                    <div class="obs-now-sub">
                      云量 ${Math.round(state.cloudCover * 100)}% · 湿度 ${state.humidityPct}% · 风速 ${state.windKmh} km/h · 降水 ${state.precipitationMm} mm
                    </div>
                  </div>
                </div>
                <div class="obs-source-tag">
                  ${state.source === "live" ? "实时" : "离线"} · ${formatTimestamp(state.updatedAt)}
                </div>
              </div>

              <div class="obs-astro-card">
                <div class="obs-astro-title">实时天象</div>
                <div class="obs-astro-row">
                  <span>LST <strong>${sky.lstText}</strong></span>
                  <span>太阳高度 <strong>${sun.altitudeDeg.toFixed(1)}°</strong></span>
                  <span>北极星 <strong>${sky.polarisAltDeg.toFixed(1)}°</strong></span>
                </div>
                <div class="obs-astro-const">
                  <strong>${escapeHtml(sky.visibleConstellations.join(" · ") || "北极星 · 仙后座")}</strong>
                </div>
              </div>
            </div>

            <div class="obs-forecast-section">
              <div class="obs-forecast-grid">
                ${state.daily
                  .map(
                    (d) => `
                  <div class="obs-day-card ${d.dayOffset === 0 ? "today" : d.dayOffset === -1 ? "past" : ""}">
                    <div class="obs-day-date">${escapeHtml(formatDayOffsetBadge(d.dayOffset, d.date))}</div>
                    <div class="obs-day-icon">${weatherFlatIcon(d.weather, 34)}</div>
                    <div class="obs-day-cond">${escapeHtml(d.weatherLabel)}</div>
                    <div class="obs-day-temp">
                      <span class="hi">${d.tempMax}°</span>
                      <span class="sep">/</span>
                      <span class="lo">${d.tempMin}°</span>
                    </div>
                    <div class="obs-day-meta">降水 ${d.precipProb}%</div>
                    <div class="obs-day-sun">${d.sunrise} — ${d.sunset}</div>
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

// ============================================================================
// 4. Lightweight Event-Stream Cassette Player + Retro Tabletop Cassette Deck Modal
// ============================================================================
export const CASSETTE_COLOR_META: Record<
  CassetteColor,
  { label: string; hex: string; accent: string }
> = {
  classic_blue: { label: "经典海蓝", hex: "#2f5f8f", accent: "#a8d0f8" },
  sakura_pink: { label: "千岁樱粉", hex: "#c96a84", accent: "#ffd6e2" },
  retro_black: { label: "复古黑胶", hex: "#2b2b30", accent: "#d4b46a" },
  mustard_yellow: { label: "昭和芥黄", hex: "#b88928", accent: "#fff0b8" },
  mint_green: { label: "汽水薄荷", hex: "#358873", accent: "#c5f4e6" },
};

const INSTRUMENT_LABEL_ZH: Record<InstrumentKind, string> = {
  piano: "钢琴",
  guitar: "吉他",
  drum: "架子鼓",
  bass: "贝斯",
  trumpet: "小号",
  violin: "小提琴",
};

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export class CassetteEventPlayer {
  private timers: number[] = [];
  private playing = false;
  private rafId: number | null = null;
  private startedAt = 0;
  private durationMs = 0;

  isPlaying(): boolean {
    return this.playing;
  }

  play(opts: {
    events: RecordedNoteEvent[];
    durationMs: number;
    startOffsetMs?: number;
    volumeScale?: number;
    onProgress?: (elapsedMs: number, durationMs: number) => void;
    onEnded?: () => void;
  }): void {
    this.stop();
    const {
      events,
      durationMs,
      startOffsetMs = 0,
      volumeScale = 0.85,
      onProgress,
      onEnded,
    } = opts;
    if (!events.length) {
      onEnded?.();
      return;
    }
    const maxEvT = events[events.length - 1]?.tMs ?? 0;
    const totalDur = Math.max(durationMs || 0, maxEvT + 450);
    if (startOffsetMs >= totalDur) {
      onEnded?.();
      return;
    }

    this.playing = true;
    this.durationMs = totalDur;
    this.startedAt = performance.now() - startOffsetMs;

    // Convert volumeScale to virtual distance for playRemoteNote or direct synth call
    const distMeters = Math.max(0, (1 - Math.min(1, volumeScale) / 0.72) * 19);

    for (const ev of events) {
      const delay = ev.tMs - startOffsetMs;
      if (delay < -40) continue;
      const tid = window.setTimeout(() => {
        if (!this.playing) return;
        sharedInstrumentSynth.playRemoteNote(
          ev.instrument,
          ev.noteId,
          ev.freq,
          distMeters,
        );
      }, Math.max(0, delay));
      this.timers.push(tid);
    }

    const endTid = window.setTimeout(() => {
      if (!this.playing) return;
      this.stop();
      onEnded?.();
    }, Math.max(80, totalDur - startOffsetMs));
    this.timers.push(endTid);

    if (onProgress) {
      const tick = () => {
        if (!this.playing) return;
        const elapsed = Math.min(this.durationMs, performance.now() - this.startedAt);
        onProgress(elapsed, this.durationMs);
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    }
  }

  stop(): void {
    this.playing = false;
    for (const tid of this.timers) {
      window.clearTimeout(tid);
    }
    this.timers = [];
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

export interface CassetteRecorderModalController {
  updatePlaybackState: (state: TapePlaybackState | null) => void;
  close: () => void;
}

export function openCassetteRecorderModal(opts: {
  rootEl: HTMLElement;
  recorderKey: string;
  roomKey: string;
  roomName: string;
  myQq: string;
  activeTapeState: TapePlaybackState | null;
  onTapeControl: (payload: { recorderKey: string; tapeId: string; playing: boolean }) => void;
  onToast: (msg: string, ms?: number) => void;
  onClose: () => void;
}): CassetteRecorderModalController {
  const {
    rootEl,
    recorderKey,
    roomKey,
    roomName,
    onTapeControl,
    onToast,
    onClose,
  } = opts;

  let closed = false;
  let activeTab: "deck" | "mine" = "deck";
  let loading = true;
  let deckTapes: CassetteTapeSummary[] = [];
  let myTapes: CassetteTapeSummary[] = [];
  let playbackState: TapePlaybackState | null = opts.activeTapeState;
  let localPreviewTapeId: string | null = null;
  const localPlayer = new CassetteEventPlayer();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    localPlayer.stop();
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const loadData = async () => {
    loading = true;
    render();
    try {
      const [deckRes, mineRes] = await Promise.all([
        fetchCassetteTapes({ recorderKey }),
        fetchCassetteTapes({ mine: true }),
      ]);
      if (closed) return;
      deckTapes = deckRes.tapes || [];
      myTapes = mineRes.tapes || [];
    } catch (err: any) {
      if (!closed) onToast(err?.message || "读取磁带列表失败", 2200);
    } finally {
      if (!closed) {
        loading = false;
        render();
      }
    }
  };

  const startLocalPreview = async (tapeId: string) => {
    if (localPreviewTapeId === tapeId && localPlayer.isPlaying()) {
      localPlayer.stop();
      localPreviewTapeId = null;
      render();
      return;
    }
    localPlayer.stop();
    localPreviewTapeId = tapeId;
    render();
    try {
      const { tape } = await fetchCassetteTapeDetail(tapeId);
      if (closed || localPreviewTapeId !== tapeId) return;
      localPlayer.play({
        events: tape.events,
        durationMs: tape.durationMs,
        volumeScale: 0.72,
        onEnded: () => {
          if (!closed && localPreviewTapeId === tapeId) {
            localPreviewTapeId = null;
            render();
          }
        },
      });
    } catch (err: any) {
      localPreviewTapeId = null;
      onToast(err?.message || "试听失败", 2200);
      render();
    }
  };

  const renderTapeCard = (t: CassetteTapeSummary, mode: "deck" | "mine") => {
    const cm = CASSETTE_COLOR_META[t.color] || CASSETTE_COLOR_META.classic_blue;
    const isRoomPlaying = Boolean(
      playbackState?.playing && playbackState.tapeId === t.id,
    );
    const isLocalPlaying = localPreviewTapeId === t.id;
    const alreadyInThisDeck = t.recorderKey === recorderKey;

    return `
      <div class="cassette-item" style="--tape-color:${cm.hex}; --tape-accent:${cm.accent};">
        <div class="cassette-stripe"></div>
        <div class="cassette-body">
          <div class="cassette-title-row">
            <strong>${escapeHtml(t.title)}</strong>
            <span class="cassette-badge">${INSTRUMENT_LABEL_ZH[t.instrument] || "乐器"}</span>
            <span class="cassette-badge">${formatDurationMs(t.durationMs)}</span>
          </div>
          <div class="cassette-meta">
            录制：${escapeHtml(t.authorNickname)}${t.authorCharName ? `（${escapeHtml(t.authorCharName)}）` : ""}
            · ${t.eventCount} 音符 · ${formatTimestamp(t.createdAt)}
          </div>
        </div>
        <div class="cassette-actions">
          ${
            mode === "deck"
              ? `
                <button type="button" class="btn btn-sm ${isRoomPlaying ? "btn-destructive" : "btn-primary"}" data-room-play="${escapeHtml(t.id)}" style="width:auto;">
                  ${isRoomPlaying ? "■ 停止全室播放" : "▶ 全室播放"}
                </button>
                ${
                  t.canDelete
                    ? `<button type="button" class="btn btn-sm btn-ghost" data-eject-tape="${escapeHtml(t.id)}" style="width:auto;">取出</button>`
                    : ""
                }
              `
              : `
                <button type="button" class="btn btn-sm btn-ghost" data-preview-tape="${escapeHtml(t.id)}" style="width:auto;">
                  ${isLocalPlaying ? "■ 停止" : "▶ 试听"}
                </button>
                <button type="button" class="btn btn-sm ${alreadyInThisDeck ? "btn-ghost" : "btn-primary"}" data-insert-tape="${escapeHtml(t.id)}" ${alreadyInThisDeck ? "disabled" : ""} style="width:auto;">
                  ${alreadyInThisDeck ? "已放入本机" : "放入此录音机"}
                </button>
                ${
                  t.canDelete
                    ? `<button type="button" class="btn btn-sm btn-ghost" data-delete-tape="${escapeHtml(t.id)}" style="width:auto; color:var(--destructive);">删除</button>`
                    : ""
                }
              `
          }
        </div>
      </div>
    `;
  };

  const render = () => {
    if (closed) return;
    const isPlaying = Boolean(playbackState?.playing);
    rootEl.innerHTML = `
      <div class="modal-backdrop" id="cassette-deck-bg">
        <div class="jb-card cassette-deck-modal" style="width:min(720px, 94vw); max-height:86vh; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:9px;">
              ${flatIcon("music", 20)}
              <div>
                <div class="jb-card-title" style="font-size:17px; margin:0;">复古卡带录音机 · ${escapeHtml(roomName)}</div>
                <div style="font-size:11.5px; color:var(--muted-foreground);">在乐器演奏界面录制磁带后，可放入此录音机向全教室同步播放</div>
              </div>
            </div>
            <button id="cassette-deck-close" class="btn btn-ghost btn-sm" type="button">退出 [ESC]</button>
          </div>

          <div class="cassette-deck-window ${isPlaying ? "is-playing" : ""}">
            <div class="cassette-reels">
              <div class="cassette-reel"></div>
              <div class="cassette-reel-label">
                ${
                  isPlaying && playbackState
                    ? `<div class="deck-now-title">正在播放：${escapeHtml(playbackState.tapeTitle)}</div>
                       <div class="deck-now-sub">由 ${escapeHtml(playbackState.djNickname)} 按下播放 · 同教室同学可实时收听</div>`
                    : `<div class="deck-now-title">待机中 · 请选择下方磁带</div>
                       <div class="deck-now-sub">若在装修时撤下录音机，机内磁带将自动归档至校史馆 1F 档案书架</div>`
                }
              </div>
              <div class="cassette-reel"></div>
            </div>
            ${
              isPlaying
                ? `<button id="cassette-deck-stop" type="button" class="btn btn-sm btn-destructive" style="width:auto; flex-shrink:0;">■ 停止播放</button>`
                : ""
            }
          </div>

          <div style="display:flex; gap:8px; border-bottom:1px solid var(--border); padding-bottom:8px;">
            <button type="button" class="btn btn-sm ${activeTab === "deck" ? "btn-primary" : "btn-ghost"}" data-deck-tab="deck" style="width:auto;">本机磁带 (${deckTapes.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "mine" ? "btn-primary" : "btn-ghost"}" data-deck-tab="mine" style="width:auto;">我的磁带盒 (${myTapes.length})</button>
          </div>

          <div style="overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:8px; min-height:200px;">
            ${
              loading
                ? `<div style="padding:28px; text-align:center; color:var(--muted-foreground); font-size:13px;">正在读取卡带数据…</div>`
                : activeTab === "deck"
                  ? deckTapes.length === 0
                    ? `<div style="padding:32px 16px; text-align:center; color:var(--muted-foreground); font-size:13px; line-height:1.7;">
                        这台录音机里还没有放入磁带。<br/>
                        前往钢琴 / 吉他 / 架子鼓点击「● 录音」灌录磁带后，可切换到「我的磁带盒」将磁带放入本机！
                      </div>`
                    : deckTapes.map((t) => renderTapeCard(t, "deck")).join("")
                  : myTapes.length === 0
                    ? `<div style="padding:32px 16px; text-align:center; color:var(--muted-foreground); font-size:13px; line-height:1.7;">
                        你的磁带盒还是空的。<br/>
                        走近任意乐器按 [E] 进入演奏，点击顶部「● 录音」即可录制属于你的第一盘卡带！
                      </div>`
                    : myTapes.map((t) => renderTapeCard(t, "mine")).join("")
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById("cassette-deck-close")!.onclick = cleanup;
    document.getElementById("cassette-deck-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "cassette-deck-bg") cleanup();
    };
    const stopBtn = document.getElementById("cassette-deck-stop");
    if (stopBtn) {
      stopBtn.onclick = () => {
        onTapeControl({ recorderKey, tapeId: "", playing: false });
      };
    }
    rootEl.querySelectorAll<HTMLButtonElement>("[data-deck-tab]").forEach((btn) => {
      btn.onclick = () => {
        activeTab = (btn.dataset.deckTab as "deck" | "mine") || "deck";
        render();
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-room-play]").forEach((btn) => {
      btn.onclick = () => {
        const tapeId = btn.dataset.roomPlay!;
        const isCurrentlyPlaying = Boolean(
          playbackState?.playing && playbackState.tapeId === tapeId,
        );
        localPlayer.stop();
        localPreviewTapeId = null;
        onTapeControl({
          recorderKey,
          tapeId: isCurrentlyPlaying ? "" : tapeId,
          playing: !isCurrentlyPlaying,
        });
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-eject-tape]").forEach((btn) => {
      btn.onclick = async () => {
        const tapeId = btn.dataset.ejectTape!;
        try {
          if (playbackState?.playing && playbackState.tapeId === tapeId) {
            onTapeControl({ recorderKey, tapeId: "", playing: false });
          }
          await assignTapeToRecorder(tapeId, "", roomKey, roomName);
          onToast("已从录音机取出磁带", 1800);
          await loadData();
        } catch (err: any) {
          onToast(err?.message || "取出失败", 2200);
        }
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-insert-tape]").forEach((btn) => {
      btn.onclick = async () => {
        const tapeId = btn.dataset.insertTape!;
        try {
          await assignTapeToRecorder(tapeId, recorderKey, roomKey, roomName);
          onToast("磁带已放入本机，切换到「本机磁带」即可全室播放！", 2200);
          activeTab = "deck";
          await loadData();
        } catch (err: any) {
          onToast(err?.message || "放入失败", 2200);
        }
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-preview-tape]").forEach((btn) => {
      btn.onclick = () => {
        void startLocalPreview(btn.dataset.previewTape!);
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-delete-tape]").forEach((btn) => {
      btn.onclick = async () => {
        const tapeId = btn.dataset.deleteTape!;
        if (!window.confirm("确定永久删除这盘磁带吗？")) return;
        try {
          if (localPreviewTapeId === tapeId) {
            localPlayer.stop();
            localPreviewTapeId = null;
          }
          await deleteCassetteTape(tapeId);
          onToast("磁带已删除", 1800);
          await loadData();
        } catch (err: any) {
          onToast(err?.message || "删除失败", 2200);
        }
      };
    });
  };

  void loadData();

  return {
    updatePlaybackState: (state) => {
      playbackState = state;
      if (!closed) render();
    },
    close: cleanup,
  };
}

// ============================================================================
// 5. School History Museum 1F Archive Bookshelf Modal (Archived Guestbooks & Tapes)
// ============================================================================
export function openMuseumArchiveModal(opts: {
  rootEl: HTMLElement;
  onToast: (msg: string, ms?: number) => void;
  onClose: () => void;
}): void {
  const { rootEl, onToast, onClose } = opts;
  let closed = false;
  let loading = true;
  let activeTab: "guestbooks" | "tapes" = "guestbooks";
  let archives: GuestbookArchiveSummary[] = [];
  let archivedTapes: CassetteTapeSummary[] = [];
  let playingTapeId: string | null = null;
  let errorMsg = "";
  const tapePlayer = new CassetteEventPlayer();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    tapePlayer.stop();
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const togglePlayArchivedTape = async (tapeId: string) => {
    if (playingTapeId === tapeId && tapePlayer.isPlaying()) {
      tapePlayer.stop();
      playingTapeId = null;
      render();
      return;
    }
    tapePlayer.stop();
    playingTapeId = tapeId;
    render();
    try {
      const { tape } = await fetchCassetteTapeDetail(tapeId);
      if (closed || playingTapeId !== tapeId) return;
      tapePlayer.play({
        events: tape.events,
        durationMs: tape.durationMs,
        volumeScale: 0.72,
        onEnded: () => {
          if (!closed && playingTapeId === tapeId) {
            playingTapeId = null;
            render();
          }
        },
      });
    } catch (err: any) {
      playingTapeId = null;
      onToast(err?.message || "播放磁带档案失败", 2200);
      render();
    }
  };

  const render = () => {
    if (closed) return;
    rootEl.innerHTML = `
      <div class="modal-backdrop" id="museum-arch-bg">
        <div class="jb-card" style="width:min(760px, 94vw); max-height:86vh; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${flatIcon("book", 20)}
              <div>
                <div class="jb-card-title" style="font-size:17px; margin:0;">校史馆 · 档案书架</div>
                <div style="font-size:11.5px; color:var(--muted-foreground);">装修撤下的旧留言本与校园录音磁带均会自动归档保存于此</div>
              </div>
            </div>
            <button id="museum-arch-close" class="btn btn-ghost btn-sm" type="button">退出 [ESC]</button>
          </div>

          <div style="display:flex; gap:8px; border-bottom:1px solid var(--border); padding-bottom:8px;">
            <button type="button" class="btn btn-sm ${activeTab === "guestbooks" ? "btn-primary" : "btn-ghost"}" data-arch-tab="guestbooks" style="width:auto;">旧留言本 (${archives.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "tapes" ? "btn-primary" : "btn-ghost"}" data-arch-tab="tapes" style="width:auto;">磁带录音档案 (${archivedTapes.length})</button>
          </div>

          <div style="overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:8px; min-height:220px;">
            ${
              activeTab === "tapes"
                ? loading
                  ? `<div style="padding:32px; text-align:center; color:var(--muted-foreground); font-size:13px;">正在检索馆藏磁带…</div>`
                  : archivedTapes.length === 0
                    ? `<div style="padding:36px 16px; text-align:center; color:var(--muted-foreground); font-size:13px; line-height:1.7;">
                        当前暂无收录的磁带录音档案。<br/>在教室放入卡带录音机的演奏磁带（含装修撤下录音机时自动归档的磁带）都会收录于此，供随时重温播放。
                      </div>`
                    : archivedTapes
                        .map((t) => {
                          const cm = CASSETTE_COLOR_META[t.color] || CASSETTE_COLOR_META.classic_blue;
                          const isPlaying = playingTapeId === t.id;
                          return `
                            <div class="cassette-item" style="--tape-color:${cm.hex}; --tape-accent:${cm.accent};">
                              <div class="cassette-stripe"></div>
                              <div class="cassette-body">
                                <div class="cassette-title-row">
                                  <strong>${escapeHtml(t.title)}</strong>
                                  <span class="cassette-badge">${INSTRUMENT_LABEL_ZH[t.instrument] || "乐器"}</span>
                                  <span class="cassette-badge">${formatDurationMs(t.durationMs)}</span>
                                  <span class="cassette-badge">${t.archivedAt ? "馆藏归档" : escapeHtml(t.roomName || "教室在播")}</span>
                                </div>
                                <div class="cassette-meta">
                                  演奏：${escapeHtml(t.authorNickname)}${t.authorCharName ? `（${escapeHtml(t.authorCharName)}）` : ""}
                                  ${t.roomName ? ` · 录自 ${escapeHtml(t.roomName)}` : ""}
                                  · ${formatTimestamp(t.archivedAt || t.createdAt)}
                                </div>
                              </div>
                              <div class="cassette-actions">
                                <button type="button" class="btn btn-sm ${isPlaying ? "btn-destructive" : "btn-primary"}" data-play-arch-tape="${escapeHtml(t.id)}" style="width:auto;">
                                  ${isPlaying ? "■ 停止" : "▶ 播放"}
                                </button>
                              </div>
                            </div>
                          `;
                        })
                        .join("")
                : loading
                  ? `<div style="padding:32px; text-align:center; color:var(--muted-foreground); font-size:13px;">正在检索校史馆馆藏档案…</div>`
                  : errorMsg
                    ? `<div style="padding:24px; text-align:center; color:var(--destructive); font-size:13px;">${escapeHtml(errorMsg)}</div>`
                    : archives.length === 0
                      ? `<div style="padding:36px 16px; text-align:center; color:var(--muted-foreground); font-size:13px; line-height:1.7;">
                          当前暂无归档的旧留言本。<br/>今后在教室装修时移除含有留言的书本，其全部文字与涂鸦会自动归档至这里。
                        </div>`
                      : archives
                          .map(
                            (a) => `
                        <button type="button" class="radio-track-item" data-open-arch="${escapeHtml(a.bookKey)}" style="width:100%; text-align:left; padding:11px 13px;">
                          <div style="display:flex; flex-direction:column; gap:3px; min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                              <strong style="font-size:13.5px;">${escapeHtml(a.roomName)} · 旧留言本</strong>
                              <span style="font-size:11px; padding:1px 6px; border:1px solid var(--border); color:var(--primary);">${a.entryCount} 条留言</span>
                              ${
                                a.restoredAt
                                  ? `<span style="font-size:11px; color:var(--muted-foreground);">已放回教室</span>`
                                  : `<span style="font-size:11px; color:var(--muted-foreground);">馆藏归档中</span>`
                              }
                            </div>
                            <div style="font-size:12px; color:var(--muted-foreground); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                              最新：${escapeHtml(a.latestAuthor || "同学")} — ${escapeHtml(a.latestSnippet)}
                            </div>
                            <div style="font-size:11px; opacity:0.68;">
                              归档于 ${formatTimestamp(a.archivedAt)}${a.archivedBy ? ` · 由 ${escapeHtml(a.archivedBy)} 移入` : ""}
                            </div>
                          </div>
                          <span style="font-size:12px; font-weight:600; color:var(--primary); flex-shrink:0;">翻阅 ▸</span>
                        </button>
                      `,
                          )
                          .join("")
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById("museum-arch-close")!.onclick = cleanup;
    document.getElementById("museum-arch-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "museum-arch-bg") cleanup();
    };
    rootEl.querySelectorAll<HTMLButtonElement>("[data-arch-tab]").forEach((btn) => {
      btn.onclick = () => {
        activeTab = (btn.dataset.archTab as "guestbooks" | "tapes") || "guestbooks";
        render();
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-play-arch-tape]").forEach((btn) => {
      btn.onclick = () => {
        void togglePlayArchivedTape(btn.dataset.playArchTape!);
      };
    });
    rootEl.querySelectorAll<HTMLButtonElement>("[data-open-arch]").forEach((btn) => {
      btn.onclick = () => {
        const bookKey = btn.dataset.openArch!;
        const arch = archives.find((x) => x.bookKey === bookKey);
        if (!arch) return;
        tapePlayer.stop();
        playingTapeId = null;
        // Temporarily detach our ESC listener while reading the archived guestbook
        window.removeEventListener("keydown", onKeyDown, true);
        openBookGuestbookModal({
          rootEl,
          bookKey: arch.bookKey,
          roomKey: arch.roomKey,
          roomName: `${arch.roomName}（校史馆档案）`,
          readOnly: true,
          onToast,
          onClose: () => {
            if (!closed) {
              window.addEventListener("keydown", onKeyDown, true);
              render();
            }
          },
        });
      };
    });
  };

  render();
  Promise.all([
    fetchArchivedGuestbooks(),
    fetchCassetteTapes({ archived: true }).catch(() => ({ tapes: [] as CassetteTapeSummary[] })),
  ])
    .then(([bookRes, tapeRes]) => {
      if (closed) return;
      archives = bookRes.archives || [];
      archivedTapes = tapeRes.tapes || [];
      loading = false;
      render();
    })
    .catch((err: any) => {
      if (closed) return;
      errorMsg = err?.message || "读取档案书架失败";
      loading = false;
      render();
    });
}
