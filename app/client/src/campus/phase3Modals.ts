import {
  addAdminRadioTrack,
  deleteAdminRadioTrack,
  syncAdminRadioR2,
} from "../api";
import { resolveAuthImageUrl, type PhotoWallEntry } from "../bbs/api";
import type { BlackboardData, RadioState, RadioTrackInfo } from "../types";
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
  const normPos = (e: MouseEvent): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    ];
  };

  canvas.onmousedown = (e) => {
    drawing = true;
    const p = normPos(e);
    currentStroke = { color: activeColor, width: 4, points: [p] };
    strokes.push(currentStroke);
  };
  canvas.onmousemove = (e) => {
    if (!drawing || !currentStroke) return;
    currentStroke.points.push(normPos(e));
    redraw();
  };
  const stopDraw = () => {
    drawing = false;
    currentStroke = null;
  };
  canvas.onmouseup = stopDraw;
  canvas.onmouseleave = stopDraw;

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
 * 3. Campus Broadcast Radio Console Modal (2F 放送室 · Cloudflare R2 Album + Synth Tracks)
 */
export function openRadioModal(opts: {
  rootEl: HTMLElement;
  radioEngine: CampusRadioEngine;
  isAdmin?: boolean;
  onControl: (trackId: string, playing: boolean) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
}): void {
  const { rootEl, radioEngine, isAdmin = false, onControl, onToast, onClose } = opts;
  let closed = false;
  let volValue = Math.round(radioEngine.getVolume() * 100);
  let showAdminAdd = false;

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
    radioEngine.setOnTrackListChange(undefined);
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  window.addEventListener("keydown", onKeyDown, true);
  radioEngine.setOnTrackListChange(() => {
    if (!closed) renderRadio(radioEngine.getState());
  });

  const renderRadio = (state: RadioState) => {
    const activeTrack = radioEngine.getTrackInfo(state.trackId);
    const r2Tracks = radioEngine.getCustomTracks();

    const renderTrackButton = (t: RadioTrackInfo, deletable = false) => `
      <div style="display:flex; align-items:center; gap:6px;">
        <button class="radio-track-item ${t.id === state.trackId ? "active" : ""}" data-track="${escapeHtml(t.id)}" style="flex:1; min-width:0;">
          <div style="display:flex; flex-direction:column; align-items:flex-start; min-width:0; text-align:left;">
            <span style="font-weight:600; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%;">${escapeHtml(t.title)}</span>
            <span style="font-size:11px; opacity:0.65;">${escapeHtml(t.artist)}${t.album ? ` · ${escapeHtml(t.album)}` : ""}</span>
          </div>
          <span style="font-size:11px; color:var(--primary); font-weight:600; flex-shrink:0;">${t.id === state.trackId && state.playing ? "●" : "▸"}</span>
        </button>
        ${
          deletable
            ? `<button class="btn btn-ghost btn-sm" data-del-track="${escapeHtml(t.id)}" title="移除曲目" style="padding:4px 8px; flex-shrink:0;">✕</button>`
            : ""
        }
      </div>
    `;

    rootEl.innerHTML = `
      <div class="modal-backdrop" id="radio-bg">
        <div class="jb-card" style="width:min(490px, 92vw); max-height:86vh; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div style="display:flex; align-items:center; gap:8px;">
              ${flatIcon("radio", 20)}
              <div class="jb-card-title" style="font-size:17px; margin:0;">2F 放送室</div>
            </div>
            <button id="radio-close" class="btn btn-ghost btn-sm" title="关闭 [ESC]">✕</button>
          </div>

          <div class="radio-now-card">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div style="font-size:15px; font-weight:700; color:var(--card-foreground); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${activeTrack ? escapeHtml(activeTrack.title) : "暂无广播曲目"}</div>
              <span style="font-size:11px; color:var(--primary); font-weight:600; flex-shrink:0;">${activeTrack && state.playing ? "放送中" : "已暂停"}</span>
            </div>
            <div style="font-size:11px; opacity:0.7; margin-top:2px;">${activeTrack ? `${escapeHtml(activeTrack.artist)}${activeTrack.album ? ` · ${escapeHtml(activeTrack.album)}` : ""}` : "等待管理员通过 Cloudflare R2 导入专辑曲目"}</div>
            <div style="display:flex; gap:8px; align-items:center; margin-top:10px;">
              <button id="radio-toggle-play" class="btn btn-primary btn-sm" style="width:auto;" ${activeTrack ? "" : "disabled"}>
                ${state.playing && activeTrack ? "暂停" : "播放"}
              </button>
              <button id="radio-mute" class="btn btn-ghost btn-sm">
                ${radioEngine.isMuted() ? flatIcon("volumeOff", 16) : flatIcon("volumeOn", 16)}
              </button>
              <input id="radio-vol" type="range" min="0" max="100" value="${volValue}" style="flex:1; accent-color:var(--primary);" />
            </div>
          </div>

          <div style="overflow-y:auto; display:flex; flex-direction:column; gap:10px; padding-right:2px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:12px; font-weight:700; opacity:0.75;">广播专辑曲库（${r2Tracks.length}）</span>
              ${
                isAdmin
                  ? `<div style="display:flex; gap:6px;">
                      <button id="radio-r2-sync" class="btn btn-ghost btn-sm" type="button" style="font-size:11px;">同步 R2 歌单</button>
                      <button id="radio-r2-add-toggle" class="btn btn-ghost btn-sm" type="button" style="font-size:11px;">${showAdminAdd ? "收起" : "+ 添加曲目"}</button>
                    </div>`
                  : ""
              }
            </div>

            ${
              isAdmin && showAdminAdd
                ? `
              <form id="radio-r2-form" style="display:flex; flex-direction:column; gap:6px; padding:10px; border:1px solid var(--border); background:var(--muted);">
                <input id="r2-title" class="input" type="text" placeholder="曲目名称（如 01. 樱花飘落）" required />
                <div style="display:flex; gap:6px;">
                  <input id="r2-artist" class="input" type="text" placeholder="艺术家" style="flex:1;" />
                  <input id="r2-album" class="input" type="text" placeholder="专辑名" style="flex:1;" />
                </div>
                <input id="r2-url" class="input" type="text" placeholder="R2 公开直链 (https://.../01.mp3) 或相对路径 (album01/01.mp3)" required />
                <button type="submit" class="btn btn-primary btn-sm" style="width:auto; align-self:flex-end;">保存到广播曲库</button>
              </form>
            `
                : ""
            }

            ${
              r2Tracks.length > 0
                ? `<div style="display:flex; flex-direction:column; gap:6px;">${r2Tracks.map((t) => renderTrackButton(t, isAdmin)).join("")}</div>`
                : `<div style="font-size:12px; opacity:0.68; padding:10px 4px; line-height:1.6;">尚未导入 Cloudflare R2 专辑曲目。${isAdmin ? "点击右上角「+ 添加曲目」贴入 R2 直链，或配置好 tracks.json 后点击「同步 R2 歌单」（详见 README.md）。" : "请联系管理员导入校园广播专辑。"}</div>`
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById("radio-close")!.onclick = cleanup;
    document.getElementById("radio-bg")!.onclick = (e) => {
      if ((e.target as HTMLElement).id === "radio-bg") cleanup();
    };
    document.getElementById("radio-toggle-play")!.onclick = () => {
      if (!activeTrack) return;
      radioEngine.unlockAudio();
      const tid = activeTrack.id;
      onControl(tid, !state.playing);
      renderRadio({ ...state, trackId: tid, playing: !state.playing });
    };
    document.getElementById("radio-mute")!.onclick = () => {
      radioEngine.setMuted(!radioEngine.isMuted());
      renderRadio(radioEngine.getState());
    };
    const volEl = document.getElementById("radio-vol") as HTMLInputElement;
    volEl.oninput = () => {
      volValue = Number(volEl.value);
      radioEngine.setVolume(volValue / 100);
    };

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
      btn.onclick = async () => {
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

    rootEl.querySelectorAll<HTMLButtonElement>("[data-track]").forEach((btn) => {
      btn.onclick = () => {
        radioEngine.unlockAudio();
        const tid = btn.dataset.track!;
        onControl(tid, true);
        renderRadio({ ...state, trackId: tid, playing: true });
      };
    });
  };

  renderRadio(radioEngine.getState());
}
