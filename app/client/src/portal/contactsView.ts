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

function formatShortTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface ContactsViewOptions {
  container: HTMLElement;
  myQq: string;
  compact?: boolean;
  onToast?: (msg: string) => void;
}

/**
 * Contacts Directory + Real-time In-Game Online Status + Private Chat (DM) + Peer Profile Dossier.
 * Adapts cleanly to both Web Portal (split view) and In-Game Phone (stacked navigation).
 */
export class ContactsView {
  private readonly opts: ContactsViewOptions;
  private contacts: ContactSummary[] = [];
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
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.profileWidget?.dispose();
    this.profileWidget = null;
  }

  /** Called externally when WS receives a live DM */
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

  private renderShell(): void {
    const compact = Boolean(this.opts.compact);
    this.opts.container.innerHTML = `
      <div class="contacts-shell ${compact ? "compact" : ""}">
        <div class="contacts-list-pane" id="contacts-list-pane">
          <div class="contacts-list-head">
            <span class="contacts-head-title">成员列表</span>
            <span class="contacts-online-summary" id="contacts-online-summary"></span>
          </div>
          <div class="contacts-list" id="contacts-list">
            <div class="contacts-empty">加载中...</div>
          </div>
        </div>
        <div class="contacts-detail-pane" id="contacts-detail-pane">
          <div class="contacts-empty">选择一位成员查看档案或开始私聊</div>
        </div>
      </div>
    `;
  }

  private async refreshContacts(selectFirstIfDesktop: boolean): Promise<void> {
    try {
      const res = await fetchContacts();
      if (this.disposed) return;
      this.contacts = res.contacts;

      // Sort: others first (online first, then recent DM), self at bottom
      const others = this.contacts
        .filter((c) => !c.isMe)
        .sort((a, b) => {
          if (a.online !== b.online) return a.online ? -1 : 1;
          return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
        });
      const me = this.contacts.filter((c) => c.isMe);
      this.contacts = [...others, ...me];

      this.renderContactList();

      if (selectFirstIfDesktop && !this.opts.compact && !this.selectedQq && others.length > 0) {
        this.selectContact(others[0].qq, "chat");
      } else if (this.selectedQq) {
        this.updateDetailHeaderStatus();
      }
    } catch (err: any) {
      if (!this.disposed) {
        this.opts.onToast?.(err.message || "加载通讯录失败");
      }
    }
  }

  private renderContactList(): void {
    const listEl = this.opts.container.querySelector<HTMLElement>("#contacts-list");
    const summaryEl = this.opts.container.querySelector<HTMLElement>("#contacts-online-summary");
    if (!listEl) return;

    const onlineCount = this.contacts.filter((c) => c.online).length;
    if (summaryEl) {
      summaryEl.textContent = `游戏中在线 ${onlineCount} / ${this.contacts.length}`;
    }

    if (this.contacts.length === 0) {
      listEl.innerHTML = `<div class="contacts-empty">暂无成员</div>`;
      return;
    }

    listEl.innerHTML = "";
    for (const c of this.contacts) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = `contact-row ${this.selectedQq === c.qq ? "active" : ""}`;
      const subText = c.lastMessage
        ? c.lastMessage
        : c.character
          ? `${c.character.name} · ${c.character.className}`
          : `ID ${c.qq}`;
      item.innerHTML = `
        <div class="contact-avatar-badge ${c.online ? "online" : ""}">
          <span>${escapeHtml((c.character?.name || c.nickname).slice(0, 1))}</span>
          <i class="contact-dot"></i>
        </div>
        <div class="contact-meta">
          <div class="contact-top">
            <span class="contact-name">${escapeHtml(c.nickname)}${c.isMe ? " (我)" : ""}</span>
            <span class="contact-time">${c.lastMessageAt ? formatShortTime(c.lastMessageAt) : ""}</span>
          </div>
          <div class="contact-bottom">
            <span class="contact-preview">${escapeHtml(subText)}</span>
            ${c.unreadCount > 0 ? `<span class="contact-unread">${c.unreadCount}</span>` : ""}
          </div>
        </div>
      `;
      item.onclick = () => {
        this.selectContact(c.qq, c.isMe ? "profile" : "chat");
      };
      listEl.appendChild(item);
    }

    this.syncCompactVisibility();
  }

  private syncCompactVisibility(): void {
    if (!this.opts.compact) return;
    const listPane = this.opts.container.querySelector<HTMLElement>("#contacts-list-pane");
    const detailPane = this.opts.container.querySelector<HTMLElement>("#contacts-detail-pane");
    if (!listPane || !detailPane) return;
    const hasSel = Boolean(this.selectedQq);
    listPane.style.display = hasSel ? "none" : "flex";
    detailPane.style.display = hasSel ? "flex" : "none";
  }

  private updateDetailHeaderStatus(): void {
    const c = this.contacts.find((x) => x.qq === this.selectedQq);
    const pill = this.opts.container.querySelector<HTMLElement>("#cd-online-pill");
    if (c && pill) {
      pill.className = `status-pill ${c.online ? "online" : ""}`;
      pill.innerHTML = `<span class="status-dot"></span>${c.online ? "游戏中在线" : "离线"}`;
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

    detailPane.innerHTML = `
      <div class="cd-header">
        <div style="display:flex; align-items:center; gap:8px;">
          ${this.opts.compact ? `<button id="cd-back" class="btn btn-ghost btn-sm">◂</button>` : ""}
          <div>
            <div class="cd-title">${escapeHtml(contact.nickname)}${contact.character ? ` · ${escapeHtml(contact.character.name)}` : ""}</div>
            <span id="cd-online-pill" class="status-pill ${contact.online ? "online" : ""}">
              <span class="status-dot"></span>${contact.online ? "游戏中在线" : "离线"}
            </span>
          </div>
        </div>
        <div class="cd-tabs">
          ${
            !contact.isMe
              ? `<button class="pill ${this.subTab === "chat" ? "active" : ""}" data-cd-tab="chat">私聊</button>`
              : ""
          }
          <button class="pill ${this.subTab === "profile" ? "active" : ""}" data-cd-tab="profile">档案</button>
        </div>
      </div>
      <div class="cd-body" id="cd-body"></div>
    `;

    detailPane.querySelector("#cd-back")?.addEventListener("click", () => {
      this.selectedQq = null;
      this.profileWidget?.dispose();
      this.profileWidget = null;
      this.syncCompactVisibility();
      this.renderContactList();
    });

    detailPane.querySelectorAll<HTMLButtonElement>("[data-cd-tab]").forEach((btn) => {
      btn.onclick = () => {
        const nextTab = btn.dataset.cdTab as "chat" | "profile";
        if (nextTab !== this.subTab && this.selectedQq) {
          this.selectContact(this.selectedQq, nextTab);
        }
      };
    });

    const bodyEl = detailPane.querySelector<HTMLElement>("#cd-body")!;
    if (this.subTab === "chat" && !contact.isMe) {
      this.mountChatBody(bodyEl, contact);
      await this.refreshMessages(qq, true);
    } else {
      bodyEl.innerHTML = `<div class="contacts-empty">加载档案中...</div>`;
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
        bodyEl.innerHTML = `<div class="contacts-empty">${escapeHtml(err.message || "加载失败")}</div>`;
      }
    }
  }

  private mountChatBody(bodyEl: HTMLElement, contact: ContactSummary): void {
    bodyEl.innerHTML = `
      <div class="dm-wrap">
        <div class="dm-messages" id="dm-messages">
          <div class="contacts-empty">加载中...</div>
        </div>
        <form id="dm-form" class="dm-form">
          <input id="dm-input" class="input" type="text" maxlength="1000" placeholder="发送私聊消息..." autocomplete="off" />
          <button type="submit" class="btn btn-primary btn-sm" style="width:auto; min-width:64px;">发送</button>
        </form>
      </div>
    `;

    const form = bodyEl.querySelector<HTMLFormElement>("#dm-form")!;
    const input = bodyEl.querySelector<HTMLInputElement>("#dm-input")!;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      try {
        const res = await sendDirectMessage(contact.qq, text);
        this.messages.push(res.message);
        this.renderMessagesOnly();
        this.refreshContacts(false);
      } catch (err: any) {
        this.opts.onToast?.(err.message || "发送失败");
      }
    };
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
      // Clear unread count locally
      const c = this.contacts.find((x) => x.qq === peerQq);
      if (c && c.unreadCount > 0) {
        c.unreadCount = 0;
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
      box.innerHTML = `<div class="contacts-empty">暂无消息</div>`;
      return;
    }
    box.innerHTML = this.messages
      .map((m) => {
        const mine = m.fromQq === this.opts.myQq;
        return `
          <div class="dm-row ${mine ? "mine" : ""}">
            <div class="dm-bubble">
              <div class="dm-text">${escapeHtml(m.content)}</div>
              <div class="dm-time">${formatShortTime(m.createdAt)}</div>
            </div>
          </div>
        `;
      })
      .join("");
    box.scrollTop = box.scrollHeight;
  }
}
