import { changePassword, setSavedCredentials, verifyCurrentPassword } from "../api";
import type { ActionName, ExpressionName, UserDossierProfile } from "../types";
import type { CharacterModelPreview } from "./modelPreview";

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

const ICON_KEY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4.5"/><path d="M11.4 11.6 20 3"/><path d="M17 6l3 3"/><path d="M14.5 8.5l2.5 2.5"/></svg>`;
const ICON_CUBE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 4 7.3v9.4l8 4.5 8-4.5V7.3z"/><path d="M4 7.3 12 12l8-4.7"/><path d="M12 12v9.2"/></svg>`;
const ICON_IMAGE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>`;
const ICON_CHECK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
const ICON_BACK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;

export interface ProfileViewOptions {
  container: HTMLElement;
  profile: UserDossierProfile;
  compact?: boolean;
  onBack?: () => void;
  onStartChat?: (qq: string) => void;
  onToast?: (msg: string) => void;
}

type PasswordStep = "verify_old" | "set_new" | "success";

/**
 * Editorial Archival Character Dossier + Upper-Body Portrait / Lazy 3D Preview Toggle
 * + Inline 2-Step Password Change Card (self only).
 * Container-query driven so it adapts smoothly across Web Portal, Contacts detail pane, and Phone.
 */
export class ProfileDossierView {
  private readonly opts: ProfileViewOptions;
  private previewMode: "portrait" | "3d" = "portrait";
  private modelPreview: CharacterModelPreview | null = null;
  private modelLoadToken = 0;

  private pwStep: PasswordStep = "verify_old";
  private verifiedOldPassword = "";
  private pwNotice: { type: "ok" | "err"; text: string } | null = null;
  private resetTimer: number | null = null;
  private disposed = false;

  constructor(opts: ProfileViewOptions) {
    this.opts = opts;
    this.render();
  }

  dispose(): void {
    this.disposed = true;
    this.disposeModelPreview();
    if (this.resetTimer !== null) {
      window.clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
  }

  private disposeModelPreview(): void {
    this.modelLoadToken += 1;
    if (this.modelPreview) {
      this.modelPreview.dispose();
      this.modelPreview = null;
    }
  }

  private render(): void {
    this.disposeModelPreview();
    if (this.resetTimer !== null) {
      window.clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }

    const { profile, compact } = this.opts;
    const ch = profile.character;
    const showPageHeader = profile.isMe && !compact && !this.opts.onBack && !this.opts.onStartChat;

    const statusBadgeHtml = `
      <span class="dossier-status-pill ${profile.online ? "online" : ""}">
        <span class="dossier-status-dot ${profile.online ? "anim-online-dot" : ""}"></span>
        <span>${profile.online ? "游戏中在线" : "离线"}</span>
      </span>
    `;

    const traitsHtml =
      ch && ch.traits && ch.traits.length > 0
        ? `<div class="dossier-traits">${ch.traits
            .map((t) => `<span class="dossier-tag">${escapeHtml(t)}</span>`)
            .join("")}</div>`
        : `<span class="dossier-placeholder">—</span>`;

    const bioHtml = ch?.bio
      ? ch.bio
          .split(/\n\n+/)
          .map((p) => `<p>${escapeHtml(p)}</p>`)
          .join("")
      : `<p class="dossier-placeholder">暂无人物简介</p>`;

    const notesHtml = ch?.notes
      ? `<span class="dossier-prewrap">${escapeHtml(ch.notes)}</span>`
      : `<span class="dossier-placeholder">—</span>`;

    const textOrDash = (val?: string | null) =>
      val && val.trim() ? escapeHtml(val.trim()) : `<span class="dossier-placeholder">—</span>`;

    const tablesHtml = ch
      ? `
        <!-- Narrow (< 540px container) 2-col stacked table -->
        <div class="dossier-table-narrow">
          <table class="dossier-archival-table">
            <tbody>
              <tr><th colspan="2" class="dossier-sec-row">一、基本资料</th></tr>
              <tr><th>角色姓名</th><td class="dossier-val-strong">${escapeHtml(ch.name)}</td></tr>
              <tr><th>称呼 / 别称</th><td>${textOrDash(ch.alias || profile.nickname)}</td></tr>
              <tr><th>身高 / 生日</th><td>${ch.heightCm ? `${ch.heightCm} cm` : "—"} <span class="dossier-sep">/</span> ${textOrDash(ch.birthday)}</td></tr>

              <tr><th colspan="2" class="dossier-sec-row">二、校园档案</th></tr>
              <tr><th>学年班级</th><td>${textOrDash(ch.className || ch.group)}</td></tr>
              <tr><th>活动社团</th><td>${textOrDash(ch.club)}</td></tr>
              <tr><th>账户昵称</th><td>${escapeHtml(profile.nickname)}</td></tr>
              <tr><th>校内状态</th><td>${statusBadgeHtml}</td></tr>

              <tr><th colspan="2" class="dossier-sec-row">三、角色特征</th></tr>
              <tr><th>发色 / 瞳色</th><td>${textOrDash(ch.hairColor)} <span class="dossier-sep">/</span> ${textOrDash(ch.eyeColor)}</td></tr>
              <tr><th>特征标签</th><td>${traitsHtml}</td></tr>

              <tr><th colspan="2" class="dossier-sec-row">四、简介设定</th></tr>
              <tr><th>人设简介</th><td><div class="dossier-bio">${bioHtml}</div></td></tr>
              <tr><th>补充备注</th><td>${notesHtml}</td></tr>
            </tbody>
          </table>
        </div>

        <!-- Wide (>= 540px container) 4-col archival table -->
        <div class="dossier-table-wide">
          <table class="dossier-archival-table">
            <tbody>
              <tr><th colspan="4" class="dossier-sec-row">一、基本资料</th></tr>
              <tr>
                <th>角色姓名</th>
                <td class="dossier-val-strong">${escapeHtml(ch.name)}</td>
                <th>称呼 / 别称</th>
                <td>${textOrDash(ch.alias || profile.nickname)}</td>
              </tr>
              <tr>
                <th>身高</th>
                <td>${ch.heightCm ? `${ch.heightCm} cm` : `<span class="dossier-placeholder">—</span>`}</td>
                <th>生日</th>
                <td>${textOrDash(ch.birthday)}</td>
              </tr>

              <tr><th colspan="4" class="dossier-sec-row">二、校园档案</th></tr>
              <tr>
                <th>学年班级</th>
                <td>${textOrDash(ch.className || ch.group)}</td>
                <th>活动社团</th>
                <td>${textOrDash(ch.club)}</td>
              </tr>
              <tr>
                <th>账户昵称</th>
                <td>${escapeHtml(profile.nickname)}</td>
                <th>校内状态</th>
                <td>${statusBadgeHtml}</td>
              </tr>

              <tr><th colspan="4" class="dossier-sec-row">三、角色特征</th></tr>
              <tr>
                <th>发色</th>
                <td>${textOrDash(ch.hairColor)}</td>
                <th>瞳色</th>
                <td>${textOrDash(ch.eyeColor)}</td>
              </tr>
              <tr>
                <th>特征标签</th>
                <td colspan="3">${traitsHtml}</td>
              </tr>

              <tr><th colspan="4" class="dossier-sec-row">四、简介设定</th></tr>
              <tr>
                <th>人设简介</th>
                <td colspan="3"><div class="dossier-bio">${bioHtml}</div></td>
              </tr>
              <tr>
                <th>补充备注</th>
                <td colspan="3">${notesHtml}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `
      : `
        <div class="dossier-unassigned">
          <p>尚未分配角色档案，请联系管理员预分配。</p>
          <p class="dossier-unassigned-sub">账户昵称：${escapeHtml(profile.nickname)} · 学号 ${escapeHtml(profile.qq)}</p>
        </div>
      `;

    this.opts.container.innerHTML = `
      <div class="dossier-shell anim-page ${compact ? "compact" : ""}">
        ${
          this.opts.onBack || this.opts.onStartChat
            ? `
          <div class="dossier-topbar">
            ${
              this.opts.onBack
                ? `<button id="dossier-back" type="button" class="dossier-back-btn">${ICON_BACK}<span>返回</span></button>`
                : `<div></div>`
            }
            <div class="dossier-topbar-right">
              ${statusBadgeHtml}
              ${
                this.opts.onStartChat && !profile.isMe
                  ? `<button id="dossier-dm" type="button" class="dossier-primary-btn">发私聊</button>`
                  : ""
              }
            </div>
          </div>
        `
            : showPageHeader
              ? `
          <div class="dossier-page-head">
            <div>
              <h1 class="dossier-page-title">个人档案</h1>
              <p class="dossier-page-sub">查看校内生徒个人档案表、切换立绘与专属 3D 模型预览并管理登录密码</p>
            </div>
            ${statusBadgeHtml}
          </div>
        `
              : ""
        }

        <div class="dossier-grid">
          <!-- Left: Archival Student Dossier Sheet -->
          <section class="dossier-sheet">
            <div class="dossier-sheet-banner">
              <div class="dossier-sheet-brand">
                <img
                  class="dossier-sheet-crest"
                  src="/assets/ui/school_crest_navy.png"
                  alt=""
                  aria-hidden="true"
                  draggable="false"
                />
                <div>
                  <h2 class="dossier-sheet-title">生徒个人档案表</h2>
                  <p class="dossier-sheet-en">STUDENT PERSONAL DOSSIER</p>
                </div>
              </div>
              <div class="dossier-sheet-id">
                <span class="dossier-sheet-id-label">学号 / 账号</span>
                <span class="dossier-sheet-id-val">${escapeHtml(profile.qq)}</span>
              </div>
            </div>

            ${tablesHtml}
          </section>

          <!-- Right: Portrait / 3D Preview Card + Inline Password Card -->
          <div class="dossier-side">
            <section class="dossier-card dossier-visual-card">
              <div class="dossier-card-bar">
                <span id="dossier-visual-title" class="dossier-card-bar-title">
                  ${this.previewMode === "3d" ? "3D 角色预览" : "档案立绘"}
                </span>
                ${
                  ch
                    ? `
                  <button id="dossier-toggle-3d" type="button" class="dossier-mode-toggle">
                    ${this.previewMode === "3d" ? `${ICON_IMAGE}<span>立绘</span>` : `${ICON_CUBE}<span>3D 预览</span>`}
                  </button>
                `
                    : ""
                }
              </div>
              <div id="dossier-visual-body" class="dossier-visual-body"></div>
            </section>

            ${
              profile.isMe
                ? `
              <section id="dossier-pw-card" class="dossier-card dossier-pw-card"></section>
            `
                : ""
            }
          </div>
        </div>
      </div>
    `;

    this.opts.container
      .querySelector("#dossier-back")
      ?.addEventListener("click", () => this.opts.onBack?.());
    this.opts.container
      .querySelector("#dossier-dm")
      ?.addEventListener("click", () => this.opts.onStartChat?.(profile.qq));

    this.opts.container.querySelector("#dossier-toggle-3d")?.addEventListener("click", () => {
      this.previewMode = this.previewMode === "portrait" ? "3d" : "portrait";
      this.renderVisualBody();
    });

    this.renderVisualBody();
    if (profile.isMe) {
      this.renderPasswordCard();
    }
  }

  private renderVisualBody(): void {
    this.disposeModelPreview();
    const bodyEl = this.opts.container.querySelector<HTMLElement>("#dossier-visual-body");
    const titleEl = this.opts.container.querySelector<HTMLElement>("#dossier-visual-title");
    const toggleBtn = this.opts.container.querySelector<HTMLButtonElement>("#dossier-toggle-3d");
    if (!bodyEl) return;

    const { profile } = this.opts;
    const ch = profile.character;

    if (titleEl) {
      titleEl.textContent = this.previewMode === "3d" && ch ? "3D 角色预览" : "档案立绘";
    }
    if (toggleBtn) {
      toggleBtn.innerHTML =
        this.previewMode === "3d"
          ? `${ICON_IMAGE}<span>立绘</span>`
          : `${ICON_CUBE}<span>3D 预览</span>`;
    }

    if (this.previewMode === "3d" && ch) {
      const token = ++this.modelLoadToken;
      bodyEl.innerHTML = `
        <div class="dossier-3d-stage">
          <div id="dossier-3d-host" class="dossier-3d-host">
            <div class="dossier-3d-loading">正在加载 3D 预览引擎…</div>
          </div>
          <div class="dossier-3d-controls">
            <div class="dossier-3d-row">
              <span class="dossier-3d-label">表情</span>
              <div class="dossier-3d-pills">
                <button type="button" class="dossier-3d-pill active" data-expr="Neutral">平静</button>
                <button type="button" class="dossier-3d-pill" data-expr="Smile">微笑</button>
                <button type="button" class="dossier-3d-pill" data-expr="Surprised">惊讶</button>
                <button type="button" class="dossier-3d-pill" data-expr="Thinking">思索</button>
              </div>
            </div>
            <div class="dossier-3d-row">
              <span class="dossier-3d-label">动作</span>
              <div class="dossier-3d-pills">
                <button type="button" class="dossier-3d-pill active" data-act="Act_Idle">待机</button>
                <button type="button" class="dossier-3d-pill" data-act="Act_Wave">挥手</button>
                <button type="button" class="dossier-3d-pill" data-act="Act_Think">思考</button>
              </div>
            </div>
            <div class="dossier-3d-hint">按住画面左右拖拽可旋转角色视角</div>
          </div>
        </div>
      `;

      const host = bodyEl.querySelector<HTMLElement>("#dossier-3d-host")!;
      import("./modelPreview")
        .then(({ CharacterModelPreview: PreviewClass }) => {
          if (this.disposed || token !== this.modelLoadToken || !host.isConnected) return;
          this.modelPreview = new PreviewClass(host, ch.charId, ch.defaultExpr || "Neutral");

          bodyEl.querySelectorAll<HTMLButtonElement>("[data-expr]").forEach((btn) => {
            btn.addEventListener("click", () => {
              bodyEl
                .querySelectorAll("[data-expr]")
                .forEach((b) => b.classList.toggle("active", b === btn));
              this.modelPreview?.setExpression(btn.dataset.expr as ExpressionName);
            });
          });
          bodyEl.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((btn) => {
            btn.addEventListener("click", () => {
              bodyEl
                .querySelectorAll("[data-act]")
                .forEach((b) => b.classList.toggle("active", b === btn));
              this.modelPreview?.setAction(btn.dataset.act as ActionName);
            });
          });
        })
        .catch(() => {
          if (this.disposed || token !== this.modelLoadToken || !host.isConnected) return;
          host.innerHTML = `<div class="dossier-3d-loading">3D 模型预览加载失败</div>`;
        });
      return;
    }

    const portraitSrc =
      ch && ch.portraitUrl !== ""
        ? ch.portraitUrl || `/assets/portraits/${ch.charId}.webp`
        : "";
    const displayName = ch?.name || profile.nickname;
    const avatarBg = getAvatarColor(profile.qq || displayName);

    bodyEl.innerHTML = `
      <div class="dossier-portrait-wrap">
        ${
          portraitSrc
            ? `<img id="dossier-portrait-img" class="dossier-portrait-img" src="${escapeHtml(portraitSrc)}" alt="${escapeHtml(displayName)}" />`
            : `<div class="dossier-portrait-fallback">
                <div class="dossier-portrait-initial" style="background:${avatarBg};">${escapeHtml(displayName.slice(0, 1))}</div>
                <div class="dossier-placeholder">暂无正面立绘</div>
              </div>`
        }
        ${
          ch
            ? `<div class="dossier-portrait-caption">
                <span class="dossier-portrait-name">${escapeHtml(ch.name)}</span>
                <span class="dossier-portrait-sub">${escapeHtml(ch.className || ch.group || "")}</span>
              </div>`
            : ""
        }
      </div>
    `;

    const portraitImg = bodyEl.querySelector<HTMLImageElement>("#dossier-portrait-img");
    if (portraitImg) {
      portraitImg.onerror = () => {
        const fallback = document.createElement("div");
        fallback.className = "dossier-portrait-fallback";
        fallback.innerHTML = `
          <div class="dossier-portrait-initial" style="background:${avatarBg};">${escapeHtml(displayName.slice(0, 1))}</div>
          <div class="dossier-placeholder">暂无正面立绘</div>
        `;
        portraitImg.replaceWith(fallback);
      };
    }
  }

  private renderPasswordCard(): void {
    const card = this.opts.container.querySelector<HTMLElement>("#dossier-pw-card");
    if (!card) return;

    const noticeHtml = this.pwNotice
      ? `
        <div role="${this.pwNotice.type === "err" ? "alert" : "status"}" class="dossier-pw-notice ${
          this.pwNotice.type === "ok" ? "is-ok" : "is-err"
        }">
          ${this.pwNotice.type === "ok" ? ICON_CHECK : ""}
          <span>${escapeHtml(this.pwNotice.text)}</span>
        </div>
      `
      : "";

    if (this.pwStep === "verify_old") {
      card.innerHTML = `
        <div class="dossier-card-bar">
          <div class="dossier-card-bar-icon-title">
            ${ICON_KEY}
            <h2 class="dossier-card-bar-title">修改登录密码</h2>
          </div>
          <span class="dossier-step-pill">步骤 1 / 2</span>
        </div>
        <form id="pw-verify-form" class="dossier-pw-body">
          <div class="dossier-pw-field">
            <label for="pw-old-input">当前密码</label>
            <input
              id="pw-old-input"
              class="dossier-pw-input"
              type="password"
              placeholder="输入当前登录密码以验证身份"
              autocomplete="current-password"
              required
            />
          </div>
          ${noticeHtml}
          <div class="dossier-pw-actions">
            <button id="pw-verify-btn" type="submit" class="dossier-slate-btn">验证并继续</button>
          </div>
        </form>
      `;

      const form = card.querySelector<HTMLFormElement>("#pw-verify-form")!;
      const oldInput = card.querySelector<HTMLInputElement>("#pw-old-input")!;
      const btn = card.querySelector<HTMLButtonElement>("#pw-verify-btn")!;

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const oldPw = oldInput.value;
        if (!oldPw) {
          this.pwNotice = { type: "err", text: "请输入当前登录密码" };
          this.renderPasswordCard();
          return;
        }
        btn.disabled = true;
        btn.textContent = "验证中…";
        try {
          await verifyCurrentPassword(oldPw);
          if (this.disposed) return;
          this.verifiedOldPassword = oldPw;
          this.pwNotice = null;
          this.pwStep = "set_new";
          this.renderPasswordCard();
        } catch (err: any) {
          if (this.disposed) return;
          this.pwNotice = { type: "err", text: err?.message || "当前密码不正确" };
          this.renderPasswordCard();
        }
      });
      return;
    }

    if (this.pwStep === "set_new") {
      card.innerHTML = `
        <div class="dossier-card-bar">
          <div class="dossier-card-bar-icon-title">
            ${ICON_KEY}
            <h2 class="dossier-card-bar-title">设置新密码</h2>
          </div>
          <span class="dossier-step-pill">步骤 2 / 2</span>
        </div>
        <form id="pw-update-form" class="dossier-pw-body">
          <div class="dossier-pw-verified-tag">
            ${ICON_CHECK}
            <span>当前密码已验证</span>
          </div>
          <div class="dossier-pw-grid">
            <div class="dossier-pw-field">
              <label for="pw-new-input">新密码</label>
              <input
                id="pw-new-input"
                class="dossier-pw-input"
                type="password"
                minlength="6"
                maxlength="64"
                placeholder="至少 6 位字符"
                autocomplete="new-password"
                required
              />
            </div>
            <div class="dossier-pw-field">
              <label for="pw-new2-input">确认新密码</label>
              <input
                id="pw-new2-input"
                class="dossier-pw-input"
                type="password"
                minlength="6"
                maxlength="64"
                placeholder="再次输入新密码"
                autocomplete="new-password"
                required
              />
            </div>
          </div>
          ${noticeHtml}
          <div class="dossier-pw-actions">
            <button id="pw-cancel-btn" type="button" class="dossier-ghost-btn">取消</button>
            <button id="pw-update-btn" type="submit" class="dossier-slate-btn">更新密码</button>
          </div>
        </form>
      `;

      const form = card.querySelector<HTMLFormElement>("#pw-update-form")!;
      const newInput = card.querySelector<HTMLInputElement>("#pw-new-input")!;
      const new2Input = card.querySelector<HTMLInputElement>("#pw-new2-input")!;
      const btn = card.querySelector<HTMLButtonElement>("#pw-update-btn")!;

      newInput.focus();
      card.querySelector("#pw-cancel-btn")!.addEventListener("click", () => {
        this.verifiedOldPassword = "";
        this.pwNotice = null;
        this.pwStep = "verify_old";
        this.renderPasswordCard();
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (newInput.value.length < 6) {
          this.pwNotice = { type: "err", text: "新密码长度不能少于 6 位" };
          this.renderPasswordCard();
          return;
        }
        if (newInput.value !== new2Input.value) {
          this.pwNotice = { type: "err", text: "两次输入的新密码不一致" };
          this.renderPasswordCard();
          return;
        }
        btn.disabled = true;
        btn.textContent = "更新中…";
        try {
          await changePassword(this.verifiedOldPassword, newInput.value);
          if (this.disposed) return;
          setSavedCredentials(this.opts.profile.qq, newInput.value);
          this.verifiedOldPassword = "";
          this.pwNotice = { type: "ok", text: "登录密码已成功更新并同步" };
          this.pwStep = "success";
          this.opts.onToast?.("更新密码成功");
          this.renderPasswordCard();
        } catch (err: any) {
          if (this.disposed) return;
          this.pwNotice = { type: "err", text: err?.message || "修改密码失败" };
          this.renderPasswordCard();
        }
      });
      return;
    }

    card.innerHTML = `
      <div class="dossier-card-bar">
        <div class="dossier-card-bar-icon-title">
          ${ICON_KEY}
          <h2 class="dossier-card-bar-title">修改登录密码</h2>
        </div>
      </div>
      <div class="dossier-pw-body">
        ${noticeHtml}
        <div class="dossier-pw-actions">
          <button id="pw-done-btn" type="button" class="dossier-ghost-btn">完成</button>
        </div>
      </div>
    `;

    card.querySelector("#pw-done-btn")?.addEventListener("click", () => {
      this.pwStep = "verify_old";
      this.pwNotice = null;
      this.renderPasswordCard();
    });

    this.resetTimer = window.setTimeout(() => {
      if (this.disposed) return;
      this.pwStep = "verify_old";
      this.renderPasswordCard();
    }, 3200);
  }
}
