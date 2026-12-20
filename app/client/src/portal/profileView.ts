import { changePassword, setSavedCredentials } from "../api";
import type { ActionName, ExpressionName, UserDossierProfile } from "../types";
import { CharacterModelPreview } from "./modelPreview";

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

/**
 * Structured Character Dossier Table + Interactive 3D YSM Model Preview + Password Change (self only).
 * Used in Web Portal "个人档案", Contacts peer dossier view, and In-Game Phone Contacts peer dossier.
 */
export class ProfileDossierView {
  private readonly opts: ProfileViewOptions;
  private preview: CharacterModelPreview | null = null;

  constructor(opts: ProfileViewOptions) {
    this.opts = opts;
    this.render();
  }

  dispose(): void {
    this.preview?.dispose();
    this.preview = null;
  }

  private render(): void {
    this.dispose();
    const { profile, compact } = this.opts;
    const ch = profile.character;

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
                <div>
                  <div class="dossier-name">${escapeHtml(ch ? ch.name : profile.nickname)}</div>
                  <div class="dossier-sub">${escapeHtml(profile.nickname)} · ID ${escapeHtml(profile.qq)}</div>
                </div>
                ${
                  !this.opts.onBack
                    ? `<span class="status-pill ${profile.online ? "online" : ""}"><span class="status-dot"></span>${profile.online ? "游戏中在线" : "离线"}</span>`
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
              <div class="dossier-card">
                <div class="dossier-sec-head">修改登录密码</div>
                <div id="prof-pw-msg" class="dossier-msg"></div>
                <form id="prof-pw-form" class="dossier-pw-form">
                  <div class="dossier-pw-row">
                    <input id="prof-old-pw" class="input" type="password" placeholder="当前密码" required />
                    <input id="prof-new-pw" class="input" type="password" minlength="6" placeholder="新密码（至少 6 位）" required />
                    <input id="prof-new-pw2" class="input" type="password" minlength="6" placeholder="确认新密码" required />
                    <button id="prof-pw-btn" type="submit" class="btn btn-primary" style="width:auto; white-space:nowrap;">更新密码</button>
                  </div>
                </form>
              </div>
            `
                : ""
            }
          </div>

          <!-- Right: Interactive 3D Character Model Preview -->
          <div class="dossier-side">
            <div class="dossier-card model-card">
              <div class="dossier-sec-head">角色模型预览</div>
              <div id="model-canvas-host" class="model-canvas-host">
                ${ch ? "" : `<div class="muted-text" style="padding:40px 12px; text-align:center;">未分配模型</div>`}
              </div>
              ${
                ch
                  ? `
                <div class="model-controls">
                  <div class="model-btn-row">
                    <button class="pill active" data-m-act="Act_Idle">待机</button>
                    <button class="pill" data-m-act="Act_Wave">挥手</button>
                    <button class="pill" data-m-act="Act_Think">思考</button>
                    <button class="pill" data-m-act="Act_Walk">行走</button>
                  </div>
                  <div class="model-btn-row">
                    <button class="pill active" data-m-exp="Neutral">平静</button>
                    <button class="pill" data-m-exp="Smile">微笑</button>
                    <button class="pill" data-m-exp="Surprised">惊讶</button>
                    <button class="pill" data-m-exp="Angry">生气</button>
                    <button class="pill" data-m-exp="Cry">委屈</button>
                  </div>
                </div>
              `
                  : ""
              }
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

    if (ch) {
      const host = this.opts.container.querySelector<HTMLElement>("#model-canvas-host")!;
      this.preview = new CharacterModelPreview(host, ch.charId, ch.defaultExpr || "Neutral");

      this.opts.container.querySelectorAll<HTMLButtonElement>("[data-m-act]").forEach((btn) => {
        btn.onclick = () => {
          this.opts.container
            .querySelectorAll("[data-m-act]")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.preview?.setAction(btn.dataset.mAct as ActionName);
        };
      });

      this.opts.container.querySelectorAll<HTMLButtonElement>("[data-m-exp]").forEach((btn) => {
        btn.onclick = () => {
          this.opts.container
            .querySelectorAll("[data-m-exp]")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.preview?.setExpression(btn.dataset.mExp as ExpressionName);
        };
      });
    }

    const pwForm = this.opts.container.querySelector<HTMLFormElement>("#prof-pw-form");
    if (pwForm) {
      const msgEl = this.opts.container.querySelector<HTMLElement>("#prof-pw-msg")!;
      const oldEl = this.opts.container.querySelector<HTMLInputElement>("#prof-old-pw")!;
      const newEl = this.opts.container.querySelector<HTMLInputElement>("#prof-new-pw")!;
      const new2El = this.opts.container.querySelector<HTMLInputElement>("#prof-new-pw2")!;
      const btn = this.opts.container.querySelector<HTMLButtonElement>("#prof-pw-btn")!;

      pwForm.onsubmit = async (e) => {
        e.preventDefault();
        msgEl.className = "dossier-msg";
        msgEl.textContent = "";
        if (newEl.value !== new2El.value) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = "两次输入的新密码不一致";
          return;
        }
        btn.disabled = true;
        try {
          await changePassword(oldEl.value, newEl.value);
          setSavedCredentials(profile.qq, newEl.value);
          pwForm.reset();
          msgEl.className = "dossier-msg ok";
          msgEl.textContent = "密码已更新";
          this.opts.onToast?.("密码已更新");
        } catch (err: any) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = err.message || "修改失败";
        } finally {
          btn.disabled = false;
        }
      };
    }
  }
}
