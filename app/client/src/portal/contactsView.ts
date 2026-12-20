import {
  fetchContacts,
  fetchDirectMessages,
  fetchUserProfile,
  sendDirectMessage,
} from "../api";
import type { ContactSummary, DirectMessage, UserDossierProfile } from "../types";
import { ProfileDossierView } from "./profileView";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const AVATAR_PALETTE = [
  "#345275",
  "#4c6480",
  "#61547a",
  "#3e7063",
  "#8b5a46",
  "#5a6b4e",
  "#7b4e65",
  "#2f5c6e",
];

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

function formatShortTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ICON_SEARCH = `<svg class="contacts-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/></svg>`;
const ICON_BACK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;
const ICON_CHAT = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5c-1.4 0-2.7-.3-3.9-.9L3 20.5l1.4-4.9A8.4 8.4 0 0 1 3.5 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/></svg>`;
const ICON_PROFILE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10.5" r="2.2"/><path d="M5.8 16.5a3.5 3.5 0 0 1 6.4 0"/><line x1="14.5" y1="9.5" x2="18.5" y2="9.5"/><line x1="14.5" y1="13.5" x2="18.5" y2="13.5"/></svg>`;
const ICON_SEND = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6a.9.9 0 0 0-1.26 1.05l2.1 5.85L13 12l-8.76 1.5-2.1 5.85a.9.9 0 0 0 1.26 1.05z"/></svg>`;
const ICON_GAME = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="4"/><line x1="6" y1="12.5" x2="10" y2="12.5"/><line x1="8" y1="10.5" x2="8" y2="14.5"/><circle cx="15.5" cy="11.5" r="0.9" fill="currentColor"/><circle cx="17.8" cy="13.5" r="0.9" fill="currentColor"/></svg>`;

export interface ContactsViewOptions {
  container: HTMLElement;
  myQq: string;
  compact?: boolean;
  onToast?: (msg: string) => void;
  onUnreadChange?: (totalUnread: number) => void;
}

/**
 * Editorial Contacts Directory + Real-time In-Game Online Status + Private Chat (DM)
 * + Embedded Peer Profile Dossier.
 * Uses CSS @container master-detail so wide portal shows 340px + 1fr split and
 * narrow viewports / in-game phone (compact: true) push cleanly into detail with a back button.
 */
export class ContactsView {
  private readonly opts: ContactsViewOptions;
  private contacts: ContactSummary[] = [];
  private searchQuery = "";
  private onlineOnly = false;
  private selectedQq: string | null = null;
  private subTab: "chat" | "profile" = "chat";
  private messages: DirectMessage[] = [];
  private loadedProfile: UserDossierProfile | null = null;
  private profileWidget: ProfileDossierView | null = null;
  private pollTimer: number | null = null;
  private disposed = false;

  constructor(opts: ContactsViewOptions) {
    this.opts = opts;
    this.renderShell();
    this.refreshContacts(true);
    this.pollTimer = window.setInterval(() => {
      if (this.disposed) return;
      this.refreshContacts(false);
      if (this.selectedQq && this.subTab === "chat") {
        this.refreshMessages(this.selectedQq, false);
      }
    }, 5000);
  }

  dispose(): void {
    this.disposed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.profileWidget?.dispose();
    this.profileWidget = null;
  }

  /** Called externally when WS receives a live DM (phoneOverlay.ts compatibility) */
  notifyIncomingDm(msg: DirectMessage): void {
    if (this.disposed) return;
    if (
      this.selectedQq &&
      (msg.fromQq === this.selectedQq || msg.toQq === this.selectedQq) &&
      this.subTab === "chat"
    ) {
      if (!this.messages.some((m) => m.id === msg.id)) {
        this.messages.push(msg);
        this.renderMessagesOnly();
      }
    }
    this.refreshContacts(false);
  }

  /** Alias for realtime DM delivery */
  receiveRealtimeMessage(msg: DirectMessage): void {
    this.notifyIncomingDm(msg);
  }

  private emitUnreadCount(): void {
    const total = this.contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    this.opts.onUnreadChange?.(total);
  }

  private renderShell(): void {
    const compact = Boolean(this.opts.compact);
    this.opts.container.innerHTML = `
      <div class="contacts-page anim-page ${compact ? "compact" : ""}" id="contacts-root">
        ${
          !compact
            ? `
          <div class="contacts-page-head">
            <div>
              <h1 class="contacts-page-title">校园通讯录</h1>
              <p class="contacts-page-sub">查看同学档案、实时游戏在线状态并发起一对一私聊</p>
            </div>
            <div class="contacts-online-pill" id="contacts-online-pill">
              <span class="contacts-online-dot anim-online-dot"></span>
              <span id="contacts-online-summary">游戏中在线：0 人</span>
            </div>
          </div>
        `
            : ""
        }

        <div class="contacts-grid" id="contacts-grid">
          <!-- Left: Directory List -->
          <aside class="contacts-list-pane" id="contacts-list-pane">
            <div class="contacts-filter-bar">
              <div class="contacts-search-wrap">
                ${ICON_SEARCH}
                <input
                  id="contacts-search-input"
                  type="search"
                  class="contacts-search-input"
                  placeholder="搜索昵称、角色名、班级或社团…"
                  autocomplete="off"
                />
              </div>

              <div class="contacts-filter-pills" role="tablist" aria-label="成员筛选">
                <button
                  id="contacts-filter-all"
                  type="button"
                  role="tab"
                  aria-selected="true"
                  class="contacts-filter-pill active"
                >全部成员 (0)</button>
                <button
                  id="contacts-filter-online"
                  type="button"
                  role="tab"
                  aria-selected="false"
                  class="contacts-filter-pill"
                >游戏中在线 (0)</button>
              </div>
            </div>

            <div class="contacts-list" id="contacts-list">
              <div class="contacts-empty">正在载入通讯录…</div>
            </div>
          </aside>

          <!-- Right: Detail Workspace (Private Chat / Peer Dossier) -->
          <section class="contacts-detail-pane" id="contacts-detail-pane">
            <div class="contacts-placeholder-card">
              <img
                class="contacts-placeholder-crest"
                src="/assets/ui/school_crest_navy.png"
                alt=""
                aria-hidden="true"
                draggable="false"
              />
              <p class="contacts-placeholder-title">请从左侧通讯录选择一位同学</p>
              <p class="contacts-placeholder-sub">点击任意成员即可查看个人档案、确认游戏在线状态或发起一对一私聊</p>
            </div>
          </section>
        </div>
      </div>
    `;

    const searchInput = this.opts.container.querySelector<HTMLInputElement>("#contacts-search-input");
    searchInput?.addEventListener("input", () => {
      this.searchQuery = searchInput.value;
      this.renderContactList();
    });

    const allBtn = this.opts.container.querySelector<HTMLButtonElement>("#contacts-filter-all");
    const onlineBtn = this.opts.container.querySelector<HTMLButtonElement>("#contacts-filter-online");

    allBtn?.addEventListener("click", () => {
      this.onlineOnly = false;
      this.syncFilterButtons();
      this.renderContactList();
    });

    onlineBtn?.addEventListener("click", () => {
      this.onlineOnly = true;
      this.syncFilterButtons();
      this.renderContactList();
    });
  }

  private syncFilterButtons(): void {
    const allBtn = this.opts.container.querySelector<HTMLButtonElement>("#contacts-filter-all");
    const onlineBtn = this.opts.container.querySelector<HTMLButtonElement>("#contacts-filter-online");
    const onlineCount = this.contacts.filter((c) => c.online).length;

    if (allBtn) {
      allBtn.textContent = `全部成员 (${this.contacts.length})`;
      allBtn.classList.toggle("active", !this.onlineOnly);
      allBtn.setAttribute("aria-selected", String(!this.onlineOnly));
    }
    if (onlineBtn) {
      onlineBtn.textContent = `游戏中在线 (${onlineCount})`;
      onlineBtn.classList.toggle("active", this.onlineOnly);
      onlineBtn.classList.toggle("is-online-filter", this.onlineOnly);
      onlineBtn.setAttribute("aria-selected", String(this.onlineOnly));
    }

    const summaryEl = this.opts.container.querySelector<HTMLElement>("#contacts-online-summary");
    if (summaryEl) {
      summaryEl.textContent = `游戏中在线：${onlineCount} 人`;
    }
  }

  private syncSelectionState(): void {
    const root = this.opts.container.querySelector<HTMLElement>("#contacts-root");
    if (!root) return;
    root.classList.toggle("has-selection", Boolean(this.selectedQq));
  }

  private async refreshContacts(selectFirstIfDesktop: boolean): Promise<void> {
    try {
      const res = await fetchContacts();
      if (this.disposed) return;

      const others = res.contacts
        .filter((c) => !c.isMe)
        .sort((a, b) => {
          if (a.online !== b.online) return a.online ? -1 : 1;
          return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
        });
      const me = res.contacts.filter((c) => c.isMe);
      this.contacts = [...others, ...me];

      this.emitUnreadCount();
      this.renderContactList();

      const gridEl = this.opts.container.querySelector<HTMLElement>("#contacts-grid");
      const isWideDesktop = !this.opts.compact && (gridEl ? gridEl.clientWidth >= 760 : true);

      if (selectFirstIfDesktop && isWideDesktop && !this.selectedQq && others.length > 0) {
        this.selectContact(others[0].qq, "chat");
      } else if (this.selectedQq) {
        this.updateDetailHeaderStatus();
      }
    } catch (err: any) {
      if (!this.disposed) {
        this.opts.onToast?.(err?.message || "加载通讯录失败");
      }
    }
  }

  private renderContactList(): void {
    const listEl = this.opts.container.querySelector<HTMLElement>("#contacts-list");
    if (!listEl) return;

    this.syncFilterButtons();

    const kw = this.searchQuery.trim().toLowerCase();
    const filtered = this.contacts.filter((c) => {
      if (this.onlineOnly && !c.online) return false;
      if (!kw) return true;
      const hay = [
        c.nickname,
        c.qq,
        c.character?.name || "",
        c.character?.alias || "",
        c.character?.className || "",
        c.character?.club || "",
        c.character?.group || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(kw);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="contacts-empty">${
        this.contacts.length === 0 ? "暂无校园成员" : "未找到匹配的校园成员"
      }</div>`;
      this.syncSelectionState();
      return;
    }

    listEl.innerHTML = "";
    for (const c of filtered) {
      const displayName = c.character?.name || c.nickname;
      const avatarBg = getAvatarColor(c.qq || displayName);
      const classLabel = c.character?.className || c.character?.group || "";
      const subText = c.lastMessage
        ? c.lastMessage
        : c.character?.club
          ? c.character.club
          : c.character?.name && c.character.name !== c.nickname
            ? c.character.name
            : `ID ${c.qq}`;

      const item = document.createElement("button");
      item.type = "button";
      item.className = `contact-row ${this.selectedQq === c.qq ? "active" : ""}`;
      item.innerHTML = `
        <div class="contact-avatar-wrap">
          <span class="contact-avatar-sq" style="background:${avatarBg};">
            ${escapeHtml(getInitialChar(displayName))}
          </span>
          <i class="contact-dot ${c.online ? "online" : ""}" title="${c.online ? "游戏中在线" : "游戏离线"}"></i>
        </div>

        <div class="contact-meta">
          <div class="contact-top">
            <div class="contact-name-group">
              <span class="contact-name">${escapeHtml(c.nickname)}${c.isMe ? " (我)" : ""}</span>
              ${classLabel ? `<span class="contact-class-pill">${escapeHtml(classLabel)}</span>` : ""}
            </div>
            ${
              c.unreadCount > 0
                ? `<span class="contact-unread">${c.unreadCount > 99 ? "99+" : c.unreadCount}</span>`
                : c.lastMessageAt
                  ? `<span class="contact-time">${formatShortTime(c.lastMessageAt)}</span>`
                  : ""
            }
          </div>

          <div class="contact-preview">${escapeHtml(subText)}</div>

          <div class="contact-status-line">
            ${
              c.online
                ? `<span class="contact-status-on">${ICON_GAME}<span>游戏中在线</span></span>`
                : `<span class="contact-status-off">游戏离线</span>`
            }
            ${
              c.unreadCount > 0 && c.lastMessageAt
                ? `<span class="contact-time">${formatShortTime(c.lastMessageAt)}</span>`
                : ""
            }
          </div>
        </div>
      `;

      item.addEventListener("click", () => {
        this.selectContact(c.qq, c.isMe ? "profile" : this.subTab === "profile" ? "profile" : "chat");
      });
      listEl.appendChild(item);
    }

    this.syncSelectionState();
  }

  private updateDetailHeaderStatus(): void {
    const c = this.contacts.find((x) => x.qq === this.selectedQq);
    const pill = this.opts.container.querySelector<HTMLElement>("#cd-online-pill");
    if (c && pill) {
      pill.className = `dossier-status-pill ${c.online ? "online" : ""}`;
      pill.innerHTML = `
        <span class="dossier-status-dot ${c.online ? "anim-online-dot" : ""}"></span>
        <span>${c.online ? "游戏中在线" : "游戏离线"}</span>
      `;
    }
  }

  private async selectContact(qq: string, tab: "chat" | "profile"): Promise<void> {
    this.selectedQq = qq;
    this.subTab = tab;
    this.profileWidget?.dispose();
    this.profileWidget = null;
    this.renderContactList();

    const contact = this.contacts.find((c) => c.qq === qq);
    const detailPane = this.opts.container.querySelector<HTMLElement>("#contacts-detail-pane");
    if (!detailPane || !contact) return;

    const displayName = contact.character?.name || contact.nickname;
    const avatarBg = getAvatarColor(contact.qq || displayName);
    const classLabel = contact.character?.className || contact.character?.group || "";

    detailPane.innerHTML = `
      <div class="cd-stack">
        <!-- Contact Header Card -->
        <div class="cd-header-card">
          <div class="cd-header-left">
            <button
              id="cd-back"
              type="button"
              class="cd-back-btn"
              aria-label="返回通讯录列表"
            >
              ${ICON_BACK}
              <span>返回列表</span>
            </button>

            <span class="cd-avatar-sq" style="background:${avatarBg};">${escapeHtml(
              getInitialChar(displayName),
            )}</span>

            <div class="cd-identity">
              <div class="cd-title-row">
                <h2 class="cd-title">${escapeHtml(contact.nickname)}</h2>
                ${
                  contact.character && contact.character.name !== contact.nickname
                    ? `<span class="cd-char-sub">${escapeHtml(contact.character.name)}</span>`
                    : ""
                }
                ${classLabel ? `<span class="contact-class-pill">${escapeHtml(classLabel)}</span>` : ""}
              </div>
              <div class="cd-meta-row">
                <span id="cd-online-pill" class="dossier-status-pill ${contact.online ? "online" : ""}">
                  <span class="dossier-status-dot ${contact.online ? "anim-online-dot" : ""}"></span>
                  <span>${contact.online ? "游戏中在线" : "游戏离线"}</span>
                </span>
                <span class="cd-id-mono">ID ${escapeHtml(contact.qq)}</span>
              </div>
            </div>
          </div>

          <!-- Segmented Switcher -->
          <div class="cd-segment" role="tablist" aria-label="详情视图切换">
            ${
              !contact.isMe
                ? `
              <button
                type="button"
                role="tab"
                aria-selected="${this.subTab === "chat"}"
                class="cd-seg-btn ${this.subTab === "chat" ? "active" : ""}"
                data-cd-tab="chat"
              >
                ${ICON_CHAT}
                <span>私聊</span>
                ${
                  contact.unreadCount > 0 && this.subTab !== "chat"
                    ? `<span class="contact-unread">${contact.unreadCount}</span>`
                    : ""
                }
              </button>
            `
                : ""
            }
            <button
              type="button"
              role="tab"
              aria-selected="${this.subTab === "profile"}"
              class="cd-seg-btn ${this.subTab === "profile" ? "active" : ""}"
              data-cd-tab="profile"
            >
              ${ICON_PROFILE}
              <span>个人档案</span>
            </button>
          </div>
        </div>

        <div class="cd-body" id="cd-body"></div>
      </div>
    `;

    detailPane.querySelector("#cd-back")?.addEventListener("click", () => {
      this.selectedQq = null;
      this.profileWidget?.dispose();
      this.profileWidget = null;
      this.renderContactList();
    });

    detailPane.querySelectorAll<HTMLButtonElement>("[data-cd-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = btn.dataset.cdTab as "chat" | "profile";
        if (nextTab !== this.subTab && this.selectedQq) {
          this.selectContact(this.selectedQq, nextTab);
        }
      });
    });

    const bodyEl = detailPane.querySelector<HTMLElement>("#cd-body")!;
    if (this.subTab === "chat" && !contact.isMe) {
      this.mountChatBody(bodyEl, contact);
      await this.refreshMessages(qq, true);
    } else {
      bodyEl.innerHTML = `<div class="contacts-card-loading">正在读取对方档案…</div>`;
      try {
        const res = await fetchUserProfile(qq);
        if (this.disposed || this.selectedQq !== qq || this.subTab !== "profile") return;
        this.loadedProfile = res.profile;
        this.profileWidget = new ProfileDossierView({
          container: bodyEl,
          profile: this.loadedProfile,
          compact: Boolean(this.opts.compact),
          onToast: this.opts.onToast,
        });
      } catch (err: any) {
        bodyEl.innerHTML = `<div class="contacts-card-loading">${escapeHtml(
          err?.message || "加载档案失败",
        )}</div>`;
      }
    }
  }

  private mountChatBody(bodyEl: HTMLElement, contact: ContactSummary): void {
    bodyEl.innerHTML = `
      <div class="dm-card">
        <div class="dm-card-head">
          <span>与 <strong>${escapeHtml(contact.nickname)}</strong> 的私聊记录</span>
          <span class="dm-head-tag">支持实时收发</span>
        </div>

        <div class="dm-messages" id="dm-messages">
          <div class="contacts-empty">正在载入消息记录…</div>
        </div>

        <form id="dm-form" class="dm-form">
          <div id="dm-send-err" class="dm-send-err" hidden></div>
          <div class="dm-form-row">
            <textarea
              id="dm-input"
              class="dm-textarea"
              rows="2"
              maxlength="1000"
              placeholder="输入私聊消息（Enter 发送，Shift + Enter 换行）…"
            ></textarea>
            <button id="dm-send-btn" type="submit" class="dm-send-btn">
              ${ICON_SEND}
              <span>发送</span>
            </button>
          </div>
        </form>
      </div>
    `;

    const form = bodyEl.querySelector<HTMLFormElement>("#dm-form")!;
    const input = bodyEl.querySelector<HTMLTextAreaElement>("#dm-input")!;
    const sendBtn = bodyEl.querySelector<HTMLButtonElement>("#dm-send-btn")!;
    const errEl = bodyEl.querySelector<HTMLElement>("#dm-send-err")!;

    const doSend = async () => {
      const text = input.value.trim();
      if (!text || sendBtn.disabled) return;
      errEl.hidden = true;
      sendBtn.disabled = true;
      try {
        const res = await sendDirectMessage(contact.qq, text);
        input.value = "";
        if (!this.messages.some((m) => m.id === res.message.id)) {
          this.messages.push(res.message);
        }
        this.renderMessagesOnly();
        this.refreshContacts(false);
      } catch (err: any) {
        const msg = err?.message || "发送失败";
        errEl.textContent = msg;
        errEl.hidden = false;
        this.opts.onToast?.(msg);
      } finally {
        sendBtn.disabled = false;
        input.focus();
      }
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        doSend();
      }
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      doSend();
    });
  }

  private async refreshMessages(peerQq: string, scrollBottom: boolean): Promise<void> {
    try {
      const res = await fetchDirectMessages(peerQq);
      if (this.disposed || this.selectedQq !== peerQq || this.subTab !== "chat") return;
      const changed =
        res.messages.length !== this.messages.length ||
        res.messages[res.messages.length - 1]?.id !== this.messages[this.messages.length - 1]?.id;
      this.messages = res.messages;
      if (changed || scrollBottom) {
        this.renderMessagesOnly();
      }
      const c = this.contacts.find((x) => x.qq === peerQq);
      if (c && c.unreadCount > 0) {
        c.unreadCount = 0;
        this.emitUnreadCount();
        this.renderContactList();
      }
    } catch {
      // ignore transient poll errors
    }
  }

  private renderMessagesOnly(): void {
    const box = this.opts.container.querySelector<HTMLElement>("#dm-messages");
    if (!box) return;
    if (this.messages.length === 0) {
      box.innerHTML = `
        <div class="dm-empty-state">
          <p>暂无私聊记录</p>
          <p class="dm-empty-sub">发送第一条消息打个招呼吧</p>
        </div>
      `;
      return;
    }
    box.innerHTML = this.messages
      .map((m) => {
        const mine = m.fromQq === this.opts.myQq;
        return `
          <div class="dm-row ${mine ? "mine" : "peer"}">
            <div class="dm-bubble">
              <div class="dm-text">${escapeHtml(m.content)}</div>
            </div>
            <time class="dm-time">${formatShortTime(m.createdAt)}</time>
          </div>
        `;
      })
      .join("");
    box.scrollTop = box.scrollHeight;
  }
}
