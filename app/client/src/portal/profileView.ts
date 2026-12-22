import { changePassword, setSavedCredentials, verifyCurrentPassword } from "../api";
import type { UserDossierProfile } from "../types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface ProfileViewOptions {
  container: HTMLElement;
  profile: UserDossierProfile;
  compact?: boolean;
  onBack?: () => void;
  onStartChat?: (qq: string) => void;
  onToast?: (msg: string) => void;
}

type PasswordViewMode = "profile" | "verify_old" | "set_new" | "success";

/**
 * Structured Character Dossier Table + Front-View Upper-Body Portrait + 2-Step Password Change (self only).
 * Used in Web Portal "个人档案", Contacts peer dossier view, and In-Game Phone Contacts peer dossier.
 */
export class ProfileDossierView {
  private readonly opts: ProfileViewOptions;
  private pwMode: PasswordViewMode = "profile";
  private verifiedOldPassword = "";
  private redirectTimer: number | null = null;

  constructor(opts: ProfileViewOptions) {
    this.opts = opts;
    this.render();
  }

  dispose(): void {
    if (this.redirectTimer !== null) {
      window.clearTimeout(this.redirectTimer);
      this.redirectTimer = null;
    }
  }

  private render(): void {
    this.dispose();
    if (this.pwMode !== "profile") {
      this.renderPasswordFlow();
      return;
    }

    const { profile, compact } = this.opts;
    const ch = profile.character;
    const portraitSrc =
      ch && ch.portraitUrl !== ""
        ? ch.portraitUrl || `/assets/portraits/${ch.charId}.webp`
        : "";

    const traitsHtml =
      ch && ch.traits && ch.traits.length > 0
        ? `<div class="dossier-traits">${ch.traits
            .map((t) => `<span class="dossier-tag">${escapeHtml(t)}</span>`)
            .join("")}</div>`
        : `<span class="muted-text">（未填写）</span>`;

    const bioHtml = ch?.bio
      ? ch.bio
          .split(/\n\n+/)
          .map((p) => `<p>${escapeHtml(p)}</p>`)
          .join("")
      : `<p class="muted-text">${escapeHtml(ch?.notes || "暂无人物简介")}</p>`;

    this.opts.container.innerHTML = `
      <div class="dossier-shell ${compact ? "compact" : ""}">
        ${
          this.opts.onBack || this.opts.onStartChat
            ? `
          <div class="dossier-topbar">
            ${this.opts.onBack ? `<button id="dossier-back" class="btn btn-ghost btn-sm">◂ 返回</button>` : `<div></div>`}
            <div style="display:flex; align-items:center; gap:10px;">
              <span class="status-pill ${profile.online ? "online" : ""}">
                <span class="status-dot"></span>${profile.online ? "游戏中在线" : "离线"}
              </span>
              ${
                this.opts.onStartChat && !profile.isMe
                  ? `<button id="dossier-dm" class="btn btn-primary btn-sm" style="width:auto;">发私聊</button>`
                  : ""
              }
            </div>
          </div>
        `
            : ""
        }

        <div class="dossier-grid">
          <!-- Left: Structured Dossier Table -->
          <div class="dossier-main">
            <div class="dossier-card">
              <div class="dossier-card-head">
                <div class="dossier-head-brand">
                  <img class="dossier-crest" src="/assets/ui/school_crest_red.png" alt="" />
                  <div>
                    <div class="dossier-name">${escapeHtml(ch ? ch.name : profile.nickname)}</div>
                    <div class="dossier-sub">${escapeHtml(profile.nickname)} · ID ${escapeHtml(profile.qq)}</div>
                  </div>
                </div>
                ${
                  !this.opts.onBack
                    ? `<span class="status-pill ${profile.online ? "online" : ""}"><span class="status-dot"></span>${profile.online ? "在线" : "离线"}</span>`
                    : ""
                }
              </div>

              ${
                ch
                  ? `
                <table class="dossier-table">
                  <tbody>
                    <tr>
                      <th>角色姓名</th>
                      <td>${escapeHtml(ch.name)}</td>
                      <th>群友别称</th>
                      <td>${escapeHtml(ch.alias || "—")}</td>
                    </tr>
                    <tr>
                      <th>学年班级</th>
                      <td>${escapeHtml(ch.className || ch.group)}</td>
                      <th>活动团体</th>
                      <td>${escapeHtml(ch.club || "（未明确）")}</td>
                    </tr>
                    <tr>
                      <th>身高</th>
                      <td>${ch.heightCm} cm</td>
                      <th>生日</th>
                      <td>${escapeHtml(ch.birthday || "（未明确）")}</td>
                    </tr>
                    <tr>
                      <th>发色</th>
                      <td>${escapeHtml(ch.hairColor || "（未明确）")}</td>
                      <th>瞳色</th>
                      <td>${escapeHtml(ch.eyeColor || "（未明确）")}</td>
                    </tr>
                    <tr>
                      <th>特征标签</th>
                      <td colspan="3">${traitsHtml}</td>
                    </tr>
                    <tr>
                      <th>人物简介</th>
                      <td colspan="3"><div class="dossier-bio">${bioHtml}</div></td>
                    </tr>
                  </tbody>
                </table>
              `
                  : `<div style="padding:20px; color:var(--muted-foreground); font-size:13px;">尚未分配角色档案，请联系管理员预分配。</div>`
              }
            </div>

            ${
              profile.isMe
                ? `
              <div class="dossier-pw-trigger-bar">
                <button id="prof-open-pw" type="button" class="btn btn-ghost">修改密码</button>
              </div>
            `
                : ""
            }
          </div>

          <!-- Right: Front-View Upper-Body Portrait Photo -->
          <div class="dossier-side">
            <div class="dossier-card portrait-card">
              <div class="dossier-sec-head">档案照片</div>
              <div class="dossier-portrait-wrap">
                ${
                  portraitSrc
                    ? `<img id="dossier-portrait-img" class="dossier-portrait-img" src="${escapeHtml(portraitSrc)}" alt="${escapeHtml(ch?.name || profile.nickname)}" />`
                    : `<div class="dossier-portrait-fallback">
                        <div class="dossier-portrait-initial">${escapeHtml((ch?.name || profile.nickname).slice(0, 1))}</div>
                        <div class="muted-text" style="font-size:12px;">暂无正面照片</div>
                      </div>`
                }
              </div>
            </div>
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

    const portraitImg = this.opts.container.querySelector<HTMLImageElement>("#dossier-portrait-img");
    if (portraitImg) {
      portraitImg.onerror = () => {
        const wrap = portraitImg.parentElement;
        if (wrap) {
          wrap.innerHTML = `<div class="dossier-portrait-fallback">
            <div class="dossier-portrait-initial">${escapeHtml((ch?.name || profile.nickname).slice(0, 1))}</div>
            <div class="muted-text" style="font-size:12px;">暂无正面照片</div>
          </div>`;
        }
      };
    }

    this.opts.container.querySelector("#prof-open-pw")?.addEventListener("click", () => {
      this.verifiedOldPassword = "";
      this.pwMode = "verify_old";
      this.render();
    });
  }

  private renderPasswordFlow(): void {
    const { profile, compact } = this.opts;

    if (this.pwMode === "verify_old") {
      this.opts.container.innerHTML = `
        <div class="dossier-shell ${compact ? "compact" : ""}">
          <div class="pw-flow-wrap">
            <div class="dossier-card">
              <div class="dossier-sec-head" style="display:flex; justify-content:space-between; align-items:center;">
                <span>修改登录密码</span>
                <button id="pw-cancel" type="button" class="btn btn-ghost btn-sm">返回档案</button>
              </div>
              <form id="pw-verify-form" class="pw-flow-body">
                <div id="pw-flow-msg" class="dossier-msg"></div>
                <label class="pw-field-label" for="pw-old-input">请输入当前密码</label>
                <input id="pw-old-input" class="input" type="password" placeholder="当前登录密码" required autocomplete="current-password" />
                <div class="pw-flow-actions">
                  <button id="pw-verify-btn" type="submit" class="btn btn-primary" style="width:auto;">下一步</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      `;

      const form = this.opts.container.querySelector<HTMLFormElement>("#pw-verify-form")!;
      const oldInput = this.opts.container.querySelector<HTMLInputElement>("#pw-old-input")!;
      const msgEl = this.opts.container.querySelector<HTMLElement>("#pw-flow-msg")!;
      const btn = this.opts.container.querySelector<HTMLButtonElement>("#pw-verify-btn")!;

      oldInput.focus();
      this.opts.container.querySelector("#pw-cancel")!.addEventListener("click", () => {
        this.pwMode = "profile";
        this.render();
      });

      form.onsubmit = async (e) => {
        e.preventDefault();
        msgEl.className = "dossier-msg";
        msgEl.textContent = "";
        btn.disabled = true;
        try {
          await verifyCurrentPassword(oldInput.value);
          this.verifiedOldPassword = oldInput.value;
          this.pwMode = "set_new";
          this.render();
        } catch (err: any) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = err.message || "当前密码不正确";
          btn.disabled = false;
        }
      };
      return;
    }

    if (this.pwMode === "set_new") {
      this.opts.container.innerHTML = `
        <div class="dossier-shell ${compact ? "compact" : ""}">
          <div class="pw-flow-wrap">
            <div class="dossier-card">
              <div class="dossier-sec-head" style="display:flex; justify-content:space-between; align-items:center;">
                <span>修改登录密码</span>
                <button id="pw-cancel" type="button" class="btn btn-ghost btn-sm">返回档案</button>
              </div>
              <form id="pw-update-form" class="pw-flow-body">
                <div id="pw-flow-msg" class="dossier-msg"></div>
                <label class="pw-field-label" for="pw-new-input">新密码</label>
                <input id="pw-new-input" class="input" type="password" minlength="6" maxlength="64" placeholder="请输入新密码（至少 6 位）" required autocomplete="new-password" />
                <label class="pw-field-label" for="pw-new2-input">确认新密码</label>
                <input id="pw-new2-input" class="input" type="password" minlength="6" maxlength="64" placeholder="请再次输入新密码" required autocomplete="new-password" />
                <div class="pw-flow-actions">
                  <button id="pw-update-btn" type="submit" class="btn btn-primary" style="width:auto;">更新密码</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      `;

      const form = this.opts.container.querySelector<HTMLFormElement>("#pw-update-form")!;
      const newInput = this.opts.container.querySelector<HTMLInputElement>("#pw-new-input")!;
      const new2Input = this.opts.container.querySelector<HTMLInputElement>("#pw-new2-input")!;
      const msgEl = this.opts.container.querySelector<HTMLElement>("#pw-flow-msg")!;
      const btn = this.opts.container.querySelector<HTMLButtonElement>("#pw-update-btn")!;

      newInput.focus();
      this.opts.container.querySelector("#pw-cancel")!.addEventListener("click", () => {
        this.verifiedOldPassword = "";
        this.pwMode = "profile";
        this.render();
      });

      form.onsubmit = async (e) => {
        e.preventDefault();
        msgEl.className = "dossier-msg";
        msgEl.textContent = "";
        if (newInput.value !== new2Input.value) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = "两次输入的新密码不一致";
          return;
        }
        btn.disabled = true;
        try {
          await changePassword(this.verifiedOldPassword, newInput.value);
          setSavedCredentials(profile.qq, newInput.value);
          this.verifiedOldPassword = "";
          this.pwMode = "success";
          this.opts.onToast?.("更新密码成功");
          this.render();
        } catch (err: any) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = err.message || "更新失败";
          btn.disabled = false;
        }
      };
      return;
    }

    // Success state: display "更新密码成功" and return cleanly to 个人档案
    this.opts.container.innerHTML = `
      <div class="dossier-shell ${compact ? "compact" : ""}">
        <div class="pw-flow-wrap">
          <div class="dossier-card">
            <div class="pw-flow-body" style="align-items:center; text-align:center; padding:32px 24px;">
              <div style="font-size:17px; font-weight:700; color:var(--primary);">更新密码成功</div>
              <div class="muted-text" style="font-size:12px;">正在返回个人档案页面...</div>
              <button id="pw-back-now" type="button" class="btn btn-primary btn-sm" style="width:auto; margin-top:6px;">立即返回个人档案</button>
            </div>
          </div>
        </div>
      </div>
    `;
    this.opts.container.querySelector("#pw-back-now")!.addEventListener("click", () => {
      this.pwMode = "profile";
      this.render();
    });
    this.redirectTimer = window.setTimeout(() => {
      this.pwMode = "profile";
      this.render();
    }, 1400);
  }
}
