import "./party.css";

import { buildWsUrl, getSavedToken, getServerBaseUrl } from "../../../api";
import { resolveAuthImageUrl, uploadImageToHost } from "../../../bbs/api";
import {
  bindMdToolbar,
  buildEmojiDrawerHtml,
  buildMdToolbarHtml,
  renderSafeMarkdown,
} from "../../../ui/richText";
import { renderDiceGame } from "./games/diceGame";
import { renderTurtleSoupGame, type SoupGameDraftState } from "./games/turtleSoupGame";
import { renderTwoTruthsGame, type TlGameDraftState } from "./games/twoTruthsGame";
import {
  AVATAR_PALETTE,
  escapeHtml,
  PARTY_ICONS,
  type GameTabId,
  type MobilePaneId,
  type PartyChatroomViewOptions,
  type PartyDiceState,
  type PartyRoomSnapshot,
  type PublicChatMessage,
  type RightTabId,
} from "./types";

function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function getInitialChar(name: string): string {
  const t = (name || "").trim();
  return t ? t.slice(0, 1) : "学";
}

function resolveAvatar(raw?: string): string {
  if (!raw) return "";
  return raw.startsWith("/api/images/") ? resolveAuthImageUrl(raw) : raw;
}

function formatClock(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function partyApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${getServerBaseUrl()}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export class PartyChatroomView {
  private readonly opts: PartyChatroomViewOptions;
  private ws: WebSocket | null = null;
  private wsConnected = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private soupTicker: number | null = null;
  private diceTimers: number[] = [];
  private toastTimer: number | null = null;
  private disposed = false;

  private activeGameTab: GameTabId = "dice";
  private activeRightTab: RightTabId = "chat";
  private mobilePane: MobilePaneId = "game";
  private renaming = false;
  private myDisplayNickname: string;
  private myPartyNickname = "";

  private state: PartyRoomSnapshot | null = null;
  private messages: PublicChatMessage[] = [];
  private draftChatImages: string[] = [];

  private animatingDiceRunId = "";
  private diceAnimating = false;
  private visibleDiceRounds = 0;

  private readonly tlDraft: TlGameDraftState = {
    opts: ["", "", ""],
    secretIdx: 0,
    inspIdx: 0,
  };

  private readonly soupDraft: SoupGameDraftState = {
    quota: 15,
    surface: "",
    truth: "",
    proposal: "",
    endTruth: "",
    endingPromptOpen: false,
    presetIdx: 0,
  };

  private localSoupEndsAt = 0;
  private trackedPendingQId = "";
  private lastRenderedStageKey = "";
  private lightboxCleanup: (() => void) | null = null;

  constructor(opts: PartyChatroomViewOptions) {
    this.opts = opts;
    this.myDisplayNickname = opts.currentUser.nickname;
    this.renderShell();
    void this.loadInitialHttpState();
    this.connectWs();
  }

  dispose(): void {
    this.disposed = true;
    this.closeLightbox();
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.soupTicker !== null) window.clearInterval(this.soupTicker);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.diceTimers.forEach((t) => window.clearTimeout(t));
    this.diceTimers = [];
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private showToast(text: string): void {
    const el = this.opts.container.querySelector<HTMLElement>("#party-toast");
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      el.hidden = true;
    }, 2400);
  }

  private openLightbox(src: string): void {
    this.closeLightbox();
    const overlay = document.createElement("div");
    overlay.className = "party-lightbox";
    overlay.innerHTML = `
      <div class="party-lightbox-inner">
        <img src="${escapeHtml(src)}" alt="图片预览" />
        <button type="button" class="party-lightbox-close" aria-label="关闭预览">×</button>
      </div>
    `;
    const close = () => this.closeLightbox();
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || (e.target as HTMLElement).closest(".party-lightbox-close")) {
        close();
      }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);
    this.lightboxCleanup = () => {
      window.removeEventListener("keydown", onKey);
      overlay.remove();
    };
  }

  private closeLightbox(): void {
    this.lightboxCleanup?.();
    this.lightboxCleanup = null;
  }

  private async loadInitialHttpState(): Promise<void> {
    try {
      const res = await partyApi<{ state: PartyRoomSnapshot; messages: PublicChatMessage[] }>(
        "/api/party/init",
      );
      if (this.disposed) return;
      if (!this.state) {
        this.applyIncomingState(res.state);
      }
      if (this.messages.length === 0 && Array.isArray(res.messages)) {
        this.messages = res.messages;
        this.renderChatStream(true);
      }
    } catch {
      // WebSocket will hydrate on connect
    }
  }

  private connectWs(): void {
    if (this.disposed) return;
    const token = getSavedToken();
    if (!token) return;

    const url = `${buildWsUrl(token)}&channel=party`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) return;
      this.wsConnected = true;
      this.renderTopBar();
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 22_000);
    };

    ws.onmessage = (ev) => {
      if (this.disposed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === "party_welcome") {
        const st = msg.state as PartyRoomSnapshot | undefined;
        const msgs = msg.messages as PublicChatMessage[] | undefined;
        if (Array.isArray(msgs)) {
          this.messages = msgs;
          this.renderChatStream(true);
        }
        if (st) this.applyIncomingState(st);
      } else if (msg.type === "party_state" && msg.state) {
        this.applyIncomingState(msg.state as PartyRoomSnapshot);
      } else if (msg.type === "party_dice_run" && msg.dice) {
        this.startDiceAnimation(msg.dice as PartyDiceState);
      } else if (msg.type === "party_chat" && msg.message) {
        const incoming = msg.message as PublicChatMessage;
        if (!this.messages.some((m) => m.id === incoming.id)) {
          this.messages.push(incoming);
          this.renderChatStream(true);
        }
      } else if (msg.type === "party_chat_delete" && typeof msg.messageId === "number") {
        this.messages = this.messages.filter((m) => m.id !== msg.messageId);
        this.renderChatStream(false);
      } else if (msg.type === "party_error" && typeof msg.error === "string") {
        this.showToast(msg.error);
      }
    };

    ws.onclose = () => {
      this.wsConnected = false;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!this.disposed) {
        this.renderTopBar();
        this.reconnectTimer = window.setTimeout(() => this.connectWs(), 2200);
      }
    };
  }

  private async dispatchAction(payload: Record<string, unknown>): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "party_action", payload }));
      return;
    }
    try {
      await partyApi("/api/party/action", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const latest = await partyApi<{ state: PartyRoomSnapshot; messages: PublicChatMessage[] }>(
        "/api/party/init",
      );
      if (!this.disposed) {
        this.applyIncomingState(latest.state);
      }
    } catch (err: unknown) {
      this.showToast(err instanceof Error ? err.message : "操作失败");
    }
  }

  private applyIncomingState(next: PartyRoomSnapshot): void {
    const prevTlRound = this.state?.tl.roundId;
    const prevTlStage = this.state?.tl.stage;
    this.state = next;

    if (next.myDisplayNickname) {
      this.myDisplayNickname = next.myDisplayNickname;
    }
    this.myPartyNickname = next.myPartyNickname || "";

    if (next.tl.stage === "setup" && (prevTlStage !== "setup" || prevTlRound !== next.tl.roundId)) {
      if (prevTlStage && prevTlStage !== "setup") {
        this.tlDraft.opts = ["", "", ""];
      }
    }

    if (next.soup.subStage === "voting_q" && next.soup.pendingQ) {
      if (this.trackedPendingQId !== next.soup.pendingQ.qId) {
        this.trackedPendingQId = next.soup.pendingQ.qId;
        this.localSoupEndsAt = Date.now() + Math.max(500, next.soup.pendingQ.remainingMs);
        this.startSoupCountdownTicker();
      }
    } else {
      this.trackedPendingQId = "";
      if (this.soupTicker !== null) {
        window.clearInterval(this.soupTicker);
        this.soupTicker = null;
      }
    }

    if (next.dice.runId && next.dice.runId !== this.animatingDiceRunId && !this.diceAnimating) {
      this.visibleDiceRounds = next.dice.rounds.length;
    }

    // Keep live chat message author names synced if someone updated their Tea Party nickname
    let chatNamesChanged = false;
    const playerNameByQq = new Map(next.players.map((p) => [p.qq, p.nickname]));
    for (const m of this.messages) {
      if (m.kind !== "user") continue;
      const latestName = playerNameByQq.get(m.authorQq);
      if (latestName && latestName !== m.authorNickname) {
        m.authorNickname = latestName;
        chatNamesChanged = true;
      }
    }

    this.renderTopBar();
    this.renderRoster();
    this.renderTabCounters();
    if (chatNamesChanged) {
      this.renderChatStream(false);
    }
    this.renderGamePaneSafely();
  }

  private startDiceAnimation(dice: PartyDiceState): void {
    this.diceTimers.forEach((t) => window.clearTimeout(t));
    this.diceTimers = [];
    this.animatingDiceRunId = dice.runId;
    this.diceAnimating = true;
    this.visibleDiceRounds = 0;
    if (this.state) this.state.dice = dice;
    if (this.activeGameTab === "dice") {
      this.renderGamePane();
    }

    const total = dice.rounds.length;
    for (let i = 0; i < total; i += 1) {
      const tm = window.setTimeout(() => {
        if (this.disposed) return;
        this.visibleDiceRounds = i + 1;
        if (i === total - 1) {
          this.diceAnimating = false;
        }
        if (this.activeGameTab === "dice") {
          this.renderGamePane();
        }
      }, 550 + i * 1150);
      this.diceTimers.push(tm);
    }
  }

  private startSoupCountdownTicker(): void {
    if (this.soupTicker !== null) window.clearInterval(this.soupTicker);
    this.soupTicker = window.setInterval(() => {
      if (this.disposed || !this.state || this.state.soup.subStage !== "voting_q") {
        if (this.soupTicker !== null) window.clearInterval(this.soupTicker);
        this.soupTicker = null;
        return;
      }
      const remMs = Math.max(0, this.localSoupEndsAt - Date.now());
      const numEl = this.opts.container.querySelector<HTMLElement>("#party-soup-timer-num");
      const barEl = this.opts.container.querySelector<HTMLElement>("#party-soup-timer-bar");
      if (numEl) numEl.textContent = `${(remMs / 1000).toFixed(1)}s`;
      if (barEl) barEl.style.width = `${Math.min(100, (remMs / 10000) * 100)}%`;
    }, 100);
  }

  // ==========================================================================
  // Persistent Shell & Chat Composer
  // ==========================================================================
  private renderShell(): void {
    this.opts.container.innerHTML = `
      <div class="party-page anim-page" data-mobile-pane="game">
        <div id="party-toast" class="party-toast" hidden></div>

        <header class="party-topbar" id="party-topbar"></header>

        <div class="party-mobile-switcher" id="party-mobile-switcher" role="tablist" aria-label="视图切换">
          <button type="button" class="party-mobile-tab active" data-mpane="game">${PARTY_ICONS.dice}<span>游戏台</span></button>
          <button type="button" class="party-mobile-tab" data-mpane="chat">${PARTY_ICONS.chat}<span>聊天</span></button>
          <button type="button" class="party-mobile-tab" data-mpane="roster" id="party-mobile-roster-btn">${PARTY_ICONS.trophy}<span>榜单</span></button>
        </div>

        <div class="party-grid">
          <section class="party-panel party-panel-game">
            <div class="party-tabs-bar" id="party-game-tabs">
              <button type="button" class="party-tab-btn active" data-gtab="dice">${PARTY_ICONS.dice}<span>真心话大冒险</span></button>
              <button type="button" class="party-tab-btn" data-gtab="tl">${PARTY_ICONS.mask}<span>两真一假</span></button>
              <button type="button" class="party-tab-btn" data-gtab="soup">${PARTY_ICONS.soup}<span>海龟汤</span></button>
            </div>
            <div class="party-game-body" id="party-game-body">
              <div class="party-muted">正在连接茶话会…</div>
            </div>
          </section>

          <aside class="party-panel party-panel-right">
            <div class="party-tabs-bar party-right-tabs-desktop" id="party-right-tabs">
              <button type="button" class="party-tab-btn active" data-rtab="chat">${PARTY_ICONS.chat}<span>公共聊天</span></button>
              <button type="button" class="party-tab-btn" data-rtab="roster" id="party-roster-tab-btn">${PARTY_ICONS.trophy}<span>在线榜单</span></button>
            </div>

            <div class="party-right-body" id="party-chat-pane">
              <div class="party-chat-stream" id="party-chat-stream">
                <div class="party-muted">正在载入聊天记录…</div>
              </div>

              <form class="party-chat-composer" id="party-chat-form">
                <div class="dm-toolbar-row">
                  ${buildMdToolbarHtml("party-msg", true)}
                  <label class="md-tb-btn dm-img-btn" title="发送图片（最多 4 张，支持粘贴）">
                    ${PARTY_ICONS.image}
                    <span>图片</span>
                    <input id="party-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
                  </label>
                  <span id="party-upload-status" class="dm-upload-status"></span>
                </div>
                ${buildEmojiDrawerHtml("party-msg")}
                <div id="party-image-previews" class="dm-upload-grid"></div>
                <div class="party-composer-row">
                  <textarea
                    id="party-chat-input"
                    class="dm-textarea"
                    rows="2"
                    maxlength="2000"
                    placeholder="发条消息（Enter 发送，Shift+Enter 换行，支持粘贴图片）"
                  ></textarea>
                  <button id="party-chat-send" type="submit" class="dm-send-btn">
                    ${PARTY_ICONS.send}
                    <span>发送</span>
                  </button>
                </div>
              </form>
            </div>

            <div class="party-right-body" id="party-roster-pane" hidden>
              <div class="party-roster-pane" id="party-roster-list"></div>
            </div>
          </aside>
        </div>
      </div>
    `;

    this.opts.container.querySelectorAll<HTMLButtonElement>("[data-gtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.gtab as GameTabId;
        if (next === this.activeGameTab) return;
        this.activeGameTab = next;
        this.opts.container
          .querySelectorAll<HTMLButtonElement>("[data-gtab]")
          .forEach((b) => b.classList.toggle("active", b.dataset.gtab === this.activeGameTab));
        this.renderGamePane();
      });
    });

    this.opts.container.querySelectorAll<HTMLButtonElement>("[data-rtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.rtab as RightTabId;
        if (next === this.activeRightTab) return;
        this.activeRightTab = next;
        this.mobilePane = next;
        this.syncPaneVisibility();
      });
    });

    this.opts.container.querySelectorAll<HTMLButtonElement>("[data-mpane]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.mpane as MobilePaneId;
        if (!next || next === this.mobilePane) return;
        this.mobilePane = next;
        if (next === "chat" || next === "roster") {
          this.activeRightTab = next;
        }
        this.syncPaneVisibility();
      });
    });

    this.bindChatComposer();
    this.syncPaneVisibility();
  }

  private syncPaneVisibility(): void {
    const page = this.opts.container.querySelector<HTMLElement>(".party-page");
    if (page) page.dataset.mobilePane = this.mobilePane;

    this.opts.container
      .querySelectorAll<HTMLButtonElement>("[data-rtab]")
      .forEach((b) => b.classList.toggle("active", b.dataset.rtab === this.activeRightTab));

    this.opts.container
      .querySelectorAll<HTMLButtonElement>("[data-mpane]")
      .forEach((b) => b.classList.toggle("active", b.dataset.mpane === this.mobilePane));

    const chatPane = this.opts.container.querySelector<HTMLElement>("#party-chat-pane");
    const rosterPane = this.opts.container.querySelector<HTMLElement>("#party-roster-pane");
    if (chatPane) chatPane.hidden = this.activeRightTab !== "chat";
    if (rosterPane) rosterPane.hidden = this.activeRightTab !== "roster";
  }

  private renderTabCounters(): void {
    const count = this.state?.players.length || 0;
    const rosterBtn = this.opts.container.querySelector<HTMLButtonElement>("#party-roster-tab-btn");
    if (rosterBtn) {
      rosterBtn.innerHTML = `${PARTY_ICONS.trophy}<span>在线榜单 (${count})</span>`;
    }
    const mobileRosterBtn = this.opts.container.querySelector<HTMLButtonElement>(
      "#party-mobile-roster-btn",
    );
    if (mobileRosterBtn) {
      mobileRosterBtn.innerHTML = `${PARTY_ICONS.trophy}<span>榜单 (${count})</span>`;
    }
    this.syncPaneVisibility();
  }

  private bindChatComposer(): void {
    const form = this.opts.container.querySelector<HTMLFormElement>("#party-chat-form")!;
    const input = this.opts.container.querySelector<HTMLTextAreaElement>("#party-chat-input")!;
    const sendBtn = this.opts.container.querySelector<HTMLButtonElement>("#party-chat-send")!;
    const fileInput = this.opts.container.querySelector<HTMLInputElement>("#party-file-input")!;
    const previewsEl = this.opts.container.querySelector<HTMLElement>("#party-image-previews")!;
    const statusEl = this.opts.container.querySelector<HTMLElement>("#party-upload-status")!;

    bindMdToolbar(form, "party-msg", input);

    const renderPreviews = () => {
      previewsEl.innerHTML = "";
      this.draftChatImages.forEach((url, idx) => {
        const tile = document.createElement("div");
        tile.className = "dm-upload-tile";
        tile.innerHTML = `
          <img src="${escapeHtml(resolveAuthImageUrl(url))}" alt="待发图片" />
          <button type="button" class="dm-upload-remove" title="移除">×</button>
        `;
        tile.querySelector("button")!.addEventListener("click", () => {
          this.draftChatImages.splice(idx, 1);
          renderPreviews();
        });
        previewsEl.appendChild(tile);
      });
    };

    const uploadBatch = async (files: File[]) => {
      const remain = 4 - this.draftChatImages.length;
      if (remain <= 0) {
        this.showToast("单条最多 4 张图片");
        return;
      }
      const batch = files.slice(0, remain);
      statusEl.textContent = `上传中 (0/${batch.length})`;
      let done = 0;
      for (const f of batch) {
        try {
          const up = await uploadImageToHost(f);
          this.draftChatImages.push(up.url);
          done += 1;
          statusEl.textContent = `已上传 (${done}/${batch.length})`;
          renderPreviews();
        } catch (err: unknown) {
          this.showToast(err instanceof Error ? err.message : "上传失败");
        }
      }
      statusEl.textContent = "";
    };

    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        void uploadBatch(Array.from(fileInput.files));
        fileInput.value = "";
      }
    });

    input.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgs: File[] = [];
      for (const it of Array.from(items)) {
        if (it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) imgs.push(f);
        }
      }
      if (imgs.length > 0) {
        e.preventDefault();
        void uploadBatch(imgs);
      }
    });

    const doSend = async () => {
      const text = input.value.trim();
      if ((!text && this.draftChatImages.length === 0) || sendBtn.disabled) return;
      sendBtn.disabled = true;
      try {
        const res = await partyApi<{ ok: boolean; message: PublicChatMessage }>("/api/party/chat", {
          method: "POST",
          body: JSON.stringify({ content: text, images: [...this.draftChatImages] }),
        });
        input.value = "";
        this.draftChatImages = [];
        renderPreviews();
        if (!this.messages.some((m) => m.id === res.message.id)) {
          this.messages.push(res.message);
          this.renderChatStream(true);
        }
      } catch (err: unknown) {
        this.showToast(err instanceof Error ? err.message : "发送失败");
      } finally {
        sendBtn.disabled = false;
        input.focus();
      }
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void doSend();
      }
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void doSend();
    });
  }

  // ==========================================================================
  // Top Bar: Back to Clubs Hub + Independent Tea Party Nickname + Host Mode
  // ==========================================================================
  private renderTopBar(): void {
    const bar = this.opts.container.querySelector<HTMLElement>("#party-topbar");
    if (!bar) return;

    if (this.renaming && document.activeElement?.id === "party-rename-input") {
      return;
    }

    const st = this.state;
    const onlineCount = st?.players.length || 0;
    const hostMode = st?.hostMode || "rotate";
    const hostPlayer = st?.players.find((p) => p.qq === st.hostQq) || null;
    const myQq = this.opts.currentUser.qq;
    const isMeHost = Boolean(hostPlayer && hostPlayer.qq === myQq);
    const isAdmin = this.opts.currentUser.role === "admin";
    const canManageHost = isMeHost || isAdmin || !hostPlayer;

    let hostActionBtn = "";
    if (st) {
      if (hostMode === "rotate") {
        if (onlineCount >= 2 && canManageHost) {
          hostActionBtn = `<button type="button" class="nga-ghost-btn party-btn-compact" id="party-act-rotate-host">轮换</button>`;
        }
      } else if (isMeHost) {
        hostActionBtn = `<button type="button" class="nga-ghost-btn party-btn-compact" id="party-act-yield-host">让出</button>`;
      } else {
        const busy = st.tl.stage === "voting" || st.soup.stage === "playing";
        if (!hostPlayer || !busy || isAdmin) {
          hostActionBtn = `<button type="button" class="nga-primary-btn party-btn-compact" id="party-act-vol-host">我当房主</button>`;
        }
      }
    }

    bar.innerHTML = `
      <div class="party-topbar-left">
        ${
          this.opts.onBackToHub
            ? `<button type="button" class="nga-back-btn" id="party-back-hub">${PARTY_ICONS.back}<span>社团网站</span></button>`
            : ""
        }
        <div class="party-title-group">
          <h2 class="party-title">娜歌朵雷的茶话会</h2>
          <span class="party-status-pill">
            <span class="party-status-dot ${this.wsConnected ? "online" : ""}"></span>
            <span>${this.wsConnected ? `${onlineCount} 人在线` : "重连中"}</span>
          </span>
        </div>

        ${
          this.renaming
            ? `
          <div class="party-rename-inline">
            <input id="party-rename-input" type="text" maxlength="20" class="party-input party-input-sm" value="${escapeHtml(this.myPartyNickname || this.myDisplayNickname)}" placeholder="仅茶话会生效" />
            <button type="button" class="nga-primary-btn party-btn-compact" id="party-rename-save">保存</button>
            ${
              this.myPartyNickname
                ? `<button type="button" class="nga-ghost-btn party-btn-compact" id="party-rename-reset" title="恢复为站内默认昵称">恢复</button>`
                : ""
            }
            <button type="button" class="nga-ghost-btn party-btn-compact" id="party-rename-cancel">取消</button>
          </div>
        `
            : `
          <div class="party-me-chip" title="茶话会独立昵称，不影响站内其他区域">
            <span class="party-truncate">${escapeHtml(this.myDisplayNickname)}</span>
            <button type="button" class="nga-ghost-btn party-btn-compact" id="party-rename-open">改名</button>
          </div>
        `
        }
      </div>

      <div class="party-topbar-right">
        <div class="party-host-box">
          <div class="party-seg" role="group" aria-label="房主模式">
            <button type="button" class="party-seg-btn ${hostMode === "rotate" ? "active" : ""}" data-hmode="rotate" ${canManageHost ? "" : "disabled"}>轮流</button>
            <button type="button" class="party-seg-btn ${hostMode === "volunteer" ? "active" : ""}" data-hmode="volunteer" ${canManageHost ? "" : "disabled"}>自荐</button>
          </div>
          <span class="party-host-badge">
            ${PARTY_ICONS.crown}
            <span>${
              hostPlayer
                ? `${escapeHtml(hostPlayer.nickname)}${isMeHost ? " (我)" : ""}`
                : "房主空缺"
            }</span>
          </span>
          ${hostActionBtn}
        </div>
      </div>
    `;

    bar.querySelector("#party-back-hub")?.addEventListener("click", () => {
      this.opts.onBackToHub?.();
    });

    bar.querySelector("#party-rename-open")?.addEventListener("click", () => {
      this.renaming = true;
      this.renderTopBar();
      const inp = bar.querySelector<HTMLInputElement>("#party-rename-input");
      inp?.focus();
      inp?.select();
    });

    bar.querySelector("#party-rename-cancel")?.addEventListener("click", () => {
      this.renaming = false;
      this.renderTopBar();
    });

    const savePartyNickname = async (rawName: string) => {
      const nextName = rawName.trim().slice(0, 20);
      try {
        const res = await partyApi<{
          ok: boolean;
          partyNickname: string;
          displayNickname: string;
        }>("/api/party/nickname", {
          method: "PUT",
          body: JSON.stringify({ nickname: nextName }),
        });
        this.myPartyNickname = res.partyNickname || "";
        this.myDisplayNickname = res.displayNickname || this.opts.currentUser.nickname;
        this.renaming = false;
        this.renderTopBar();
        this.showToast(nextName ? "茶话会昵称已更新" : "已恢复默认昵称");
      } catch (err: unknown) {
        this.showToast(err instanceof Error ? err.message : "改名失败");
      }
    };

    bar.querySelector("#party-rename-save")?.addEventListener("click", () => {
      const inp = bar.querySelector<HTMLInputElement>("#party-rename-input");
      const val = (inp?.value || "").trim();
      if (!val) {
        this.showToast("请输入昵称或点「恢复」");
        return;
      }
      void savePartyNickname(val);
    });

    bar.querySelector("#party-rename-reset")?.addEventListener("click", () => {
      void savePartyNickname("");
    });

    bar.querySelector<HTMLInputElement>("#party-rename-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const val = (e.currentTarget as HTMLInputElement).value.trim();
        if (!val) {
          this.showToast("请输入昵称");
          return;
        }
        void savePartyNickname(val);
      } else if (e.key === "Escape") {
        this.renaming = false;
        this.renderTopBar();
      }
    });

    bar.querySelectorAll<HTMLButtonElement>("[data-hmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.hmode;
        if (mode && mode !== hostMode) {
          void this.dispatchAction({ action: "set_host_mode", mode });
        }
      });
    });

    bar.querySelector("#party-act-rotate-host")?.addEventListener("click", () => {
      void this.dispatchAction({ action: "rotate_host" });
    });
    bar.querySelector("#party-act-vol-host")?.addEventListener("click", () => {
      void this.dispatchAction({ action: "volunteer_host" });
    });
    bar.querySelector("#party-act-yield-host")?.addEventListener("click", () => {
      void this.dispatchAction({ action: "yield_host" });
    });
  }

  // ==========================================================================
  // Right Column: Public Chat Stream & Online Scoreboard
  // ==========================================================================
  private renderChatStream(autoScroll: boolean): void {
    const stream = this.opts.container.querySelector<HTMLElement>("#party-chat-stream");
    if (!stream) return;

    const nearBottom =
      stream.scrollHeight - stream.scrollTop - stream.clientHeight < 120 || autoScroll;

    if (this.messages.length === 0) {
      stream.innerHTML = `<div class="party-muted">暂无发言</div>`;
      return;
    }

    const myQq = this.opts.currentUser.qq;
    const isAdmin = this.opts.currentUser.role === "admin";

    stream.innerHTML = this.messages
      .map((m) => {
        if (m.kind === "system") {
          return `<div class="party-sys-msg">${escapeHtml(m.content)}</div>`;
        }
        const mine = m.authorQq === myQq;
        const canDel = mine || isAdmin;
        const bg = getAvatarColor(m.authorQq || m.authorNickname);
        const avSrc = resolveAvatar(m.authorAvatarUrl);
        const imgsHtml =
          Array.isArray(m.images) && m.images.length > 0
            ? `<div class="party-msg-images">${m.images
                .map(
                  (u) =>
                    `<img src="${escapeHtml(resolveAuthImageUrl(u))}" data-party-img="${escapeHtml(u)}" alt="聊天图片" loading="lazy" />`,
                )
                .join("")}</div>`
            : "";

        return `
          <div class="party-msg-item ${mine ? "mine" : ""}">
            <span class="party-avatar" style="background:${bg};">
              ${avSrc ? `<img class="party-avatar-img" src="${escapeHtml(avSrc)}" alt="" />` : ""}
              <span>${escapeHtml(getInitialChar(m.authorNickname))}</span>
            </span>
            <div class="party-msg-col">
              <div class="party-msg-meta">
                <span>${escapeHtml(m.authorNickname)}</span>
                ${m.authorCharName ? `<span>· ${escapeHtml(m.authorCharName)}</span>` : ""}
                <span>${formatClock(m.createdAt)}</span>
                ${
                  canDel
                    ? `<button type="button" class="party-msg-del" data-del-msg="${m.id}" title="撤回">撤回</button>`
                    : ""
                }
              </div>
              <div class="party-msg-bubble">
                ${m.content ? `<div class="md-content">${renderSafeMarkdown(m.content)}</div>` : ""}
                ${imgsHtml}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    stream.querySelectorAll<HTMLImageElement>(".party-avatar-img").forEach((img) => {
      img.addEventListener("error", () => img.remove());
    });

    stream.querySelectorAll<HTMLButtonElement>("[data-del-msg]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.delMsg);
        if (!id) return;
        try {
          await partyApi(`/api/party/chat/${id}`, { method: "DELETE" });
        } catch (err: unknown) {
          this.showToast(err instanceof Error ? err.message : "撤回失败");
        }
      });
    });

    stream.querySelectorAll<HTMLImageElement>("[data-party-img]").forEach((img) => {
      img.addEventListener("click", () => {
        this.openLightbox(img.src);
      });
    });

    if (nearBottom) {
      stream.scrollTop = stream.scrollHeight;
    }
  }

  private renderRoster(): void {
    const box = this.opts.container.querySelector<HTMLElement>("#party-roster-list");
    if (!box || !this.state) return;

    const myQq = this.opts.currentUser.qq;
    const isHostOrAdmin =
      this.state.hostQq === myQq || this.opts.currentUser.role === "admin";
    const sorted = [...this.state.players].sort((a, b) => b.tlScore - a.tlScore);

    const headBar = `
      <div class="party-section-head">
        <span class="party-muted">当前在线成员</span>
        ${
          isHostOrAdmin
            ? `<button type="button" class="nga-ghost-btn party-btn-compact" id="party-reset-tl-scores">重置积分</button>`
            : ""
        }
      </div>
    `;

    const rows = sorted
      .map((p, idx) => {
        const rankLabel = `${idx + 1}. `;
        const isMe = p.qq === myQq;
        const isHost = p.qq === this.state?.hostQq;
        const bg = getAvatarColor(p.qq || p.nickname);
        const avSrc = resolveAvatar(p.avatarUrl);
        const streakHtml =
          p.tlStreak >= 3
            ? `<span class="party-streak-pill buff">${p.tlStreak} 连对 (+1)</span>`
            : p.tlStreak > 0
              ? `<span class="party-streak-pill">${p.tlStreak} 连对</span>`
              : "";

        return `
          <div class="party-roster-item ${isMe ? "is-me" : ""}">
            <div class="party-roster-left">
              <span class="party-avatar party-avatar-sm" style="background:${bg};">
                ${avSrc ? `<img class="party-avatar-img" src="${escapeHtml(avSrc)}" alt="" />` : ""}
                <span>${escapeHtml(getInitialChar(p.nickname))}</span>
              </span>
              <strong class="party-roster-name">${rankLabel}${escapeHtml(p.nickname)}</strong>
              ${isHost ? `<span class="party-mini-chip done">${PARTY_ICONS.crown}<span>房主</span></span>` : ""}
              ${streakHtml}
            </div>
            <strong class="party-roster-score">${p.tlScore} 分</strong>
          </div>
        `;
      })
      .join("");

    box.innerHTML = headBar + rows;
    box.querySelectorAll<HTMLImageElement>(".party-avatar-img").forEach((img) => {
      img.addEventListener("error", () => img.remove());
    });
    box.querySelector("#party-reset-tl-scores")?.addEventListener("click", () => {
      void this.dispatchAction({ action: "tl_reset_scores" });
    });
  }

  // ==========================================================================
  // Left Column: Game Console
  // ==========================================================================
  private getStageSignature(): string {
    if (!this.state) return "loading";
    const myQq = this.opts.currentUser.qq;
    return [
      this.activeGameTab,
      this.state.hostQq === myQq ? "H" : "G",
      this.state.tl.stage,
      this.state.tl.variant,
      this.state.tl.presenterQq,
      this.state.soup.stage,
      this.state.soup.subStage,
      this.state.soup.presenterQq,
      this.state.soup.presenterOnline ? "1" : "0",
    ].join("|");
  }

  private renderGamePaneSafely(): void {
    const activeId = document.activeElement?.id || "";
    const isTypingInGameInput =
      activeId.startsWith("party-tl-opt-") ||
      activeId === "party-soup-quota" ||
      activeId === "party-soup-surface" ||
      activeId === "party-soup-truth" ||
      activeId === "party-soup-proposal" ||
      activeId === "party-soup-end-truth";

    const nextSig = this.getStageSignature();
    if (isTypingInGameInput && nextSig === this.lastRenderedStageKey) {
      return;
    }
    this.renderGamePane();
  }

  private renderGamePane(): void {
    const body = this.opts.container.querySelector<HTMLElement>("#party-game-body");
    if (!body) return;
    if (!this.state) {
      body.innerHTML = `<div class="party-muted">正在同步状态…</div>`;
      return;
    }
    this.lastRenderedStageKey = this.getStageSignature();

    const myQq = this.opts.currentUser.qq;
    const isAdmin = this.opts.currentUser.role === "admin";
    const dispatch = (payload: Record<string, unknown>) => this.dispatchAction(payload);

    if (this.activeGameTab === "dice") {
      renderDiceGame({
        body,
        state: this.state,
        myQq,
        isAdmin,
        diceAnimating: this.diceAnimating,
        visibleDiceRounds: this.visibleDiceRounds,
        dispatchAction: dispatch,
      });
    } else if (this.activeGameTab === "tl") {
      renderTwoTruthsGame({
        body,
        state: this.state,
        myQq,
        isAdmin,
        draft: this.tlDraft,
        dispatchAction: dispatch,
        rerender: () => this.renderGamePane(),
      });
    } else {
      renderTurtleSoupGame({
        body,
        state: this.state,
        myQq,
        isAdmin,
        draft: this.soupDraft,
        localSoupEndsAt: this.localSoupEndsAt,
        dispatchAction: dispatch,
        showToast: (text) => this.showToast(text),
        rerender: () => this.renderGamePane(),
      });
    }
  }
}
