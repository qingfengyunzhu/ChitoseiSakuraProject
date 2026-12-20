import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  resetAdminUserPassword,
  updateAdminUser,
} from "../api";
import type { AdminUserRecord, CharacterCatalogItem } from "../types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface AdminConsoleOptions {
  container: HTMLElement;
  onSelfUpdated?: () => void;
}

/**
 * Admin-Only Console View (网页端「控制台」):
 * - View & edit server users' profiles and character dossiers
 * - Add / delete accounts
 * - Modify any account's password
 */
export class AdminConsoleView {
  private readonly opts: AdminConsoleOptions;
  private users: AdminUserRecord[] = [];
  private characters: CharacterCatalogItem[] = [];
  private selectedQq: string | null = null;
  private creatingNew = false;
  private filterText = "";
  private statusMsg = "";
  private statusIsError = false;
  private disposed = false;

  constructor(opts: AdminConsoleOptions) {
    this.opts = opts;
    this.loadAndRender();
  }

  dispose(): void {
    this.disposed = true;
  }

  private setStatus(msg: string, isError = false): void {
    this.statusMsg = msg;
    this.statusIsError = isError;
  }

  private async loadAndRender(keepSelection = true): Promise<void> {
    this.opts.container.innerHTML = `<div class="admin-loading">正在加载控制台数据...</div>`;
    try {
      const data = await fetchAdminUsers();
      if (this.disposed) return;
      this.users = data.users;
      this.characters = data.characters;
      if (!keepSelection || !this.selectedQq || !this.users.some((u) => u.qq === this.selectedQq)) {
        this.selectedQq = this.users[0]?.qq || null;
      }
      this.render();
    } catch (err: any) {
      if (this.disposed) return;
      this.opts.container.innerHTML = `<div class="admin-loading" style="color:var(--destructive);">${escapeHtml(err.message || "无权限访问控制台")}</div>`;
    }
  }

  private render(): void {
    if (this.disposed) return;
    const kw = this.filterText.trim().toLowerCase();
    const filtered = this.users.filter((u) => {
      if (!kw) return true;
      return (
        u.qq.toLowerCase().includes(kw) ||
        u.nickname.toLowerCase().includes(kw) ||
        (u.character?.name || "").toLowerCase().includes(kw) ||
        (u.character?.alias || "").toLowerCase().includes(kw)
      );
    });

    const selected = this.users.find((u) => u.qq === this.selectedQq) || null;
    const ownerByCharId = new Map<string, AdminUserRecord>();
    for (const u of this.users) {
      if (u.boundCharId) ownerByCharId.set(u.boundCharId, u);
    }

    this.opts.container.innerHTML = `
      <div class="admin-shell">
        <aside class="admin-sidebar">
          <div class="admin-sidebar-head">
            <div class="admin-sidebar-title">账户列表 (${this.users.length})</div>
            <button id="admin-new-btn" class="btn btn-primary btn-sm" style="width:auto;">＋ 新增账户</button>
          </div>
          <div class="admin-search-wrap">
            <input id="admin-search" class="input" type="search" value="${escapeHtml(this.filterText)}" placeholder="搜索 QQ / 昵称 / 角色名..." />
          </div>
          <div class="admin-user-list">
            ${
              filtered.length === 0
                ? `<div class="muted-text" style="padding:18px; text-align:center; font-size:12px;">无匹配账户</div>`
                : filtered
                    .map((u) => {
                      const active = !this.creatingNew && u.qq === this.selectedQq;
                      return `
                        <button class="admin-user-row ${active ? "active" : ""}" data-admin-qq="${escapeHtml(u.qq)}">
                          <div class="admin-user-row-top">
                            <span class="admin-user-nick">${escapeHtml(u.nickname)}</span>
                            <span class="admin-role-tag ${u.role === "admin" ? "admin" : ""}">${u.role === "admin" ? "管理员" : "成员"}</span>
                          </div>
                          <div class="admin-user-row-sub">
                            <span>${escapeHtml(u.qq)}</span>
                            <span>${escapeHtml(u.character ? u.character.name : "未分配角色")}</span>
                          </div>
                        </button>
                      `;
                    })
                    .join("")
            }
          </div>
        </aside>

        <section class="admin-detail">
          ${
            this.statusMsg
              ? `<div class="dossier-msg ${this.statusIsError ? "error" : "ok"}" style="margin:0 0 12px;">${escapeHtml(this.statusMsg)}</div>`
              : ""
          }
          ${this.creatingNew ? this.renderCreateFormHtml(ownerByCharId) : this.renderSelectedUserHtml(selected, ownerByCharId)}
        </section>
      </div>
    `;

    this.bindEvents();
  }

  private renderCharOptionsHtml(
    currentCharId: string | null,
    ownerByCharId: Map<string, AdminUserRecord>,
    targetQq: string | null,
  ): string {
    const opts = [`<option value="">（不绑定角色）</option>`];
    for (const c of this.characters) {
      const owner = ownerByCharId.get(c.charId);
      const ownerNote =
        owner && owner.qq !== targetQq ? ` [当前: ${owner.nickname}]` : "";
      opts.push(
        `<option value="${escapeHtml(c.charId)}" ${c.charId === currentCharId ? "selected" : ""}>${escapeHtml(c.name)} (${escapeHtml(c.className || c.group)})${escapeHtml(ownerNote)}</option>`,
      );
    }
    return opts.join("");
  }

  private renderCreateFormHtml(ownerByCharId: Map<string, AdminUserRecord>): string {
    return `
      <div class="dossier-card">
        <div class="dossier-sec-head" style="display:flex; justify-content:space-between; align-items:center;">
          <span>新增服务端账户</span>
          <button id="admin-cancel-new" type="button" class="btn btn-ghost btn-sm">取消</button>
        </div>
        <form id="admin-create-form" class="admin-form-body">
          <div class="admin-field-grid">
            <div class="admin-field">
              <label>账号 / QQ 号 *</label>
              <input id="ac-qq" class="input" type="text" required maxlength="32" placeholder="如 10002" />
            </div>
            <div class="admin-field">
              <label>昵称 *</label>
              <input id="ac-nick" class="input" type="text" required maxlength="24" placeholder="显示昵称" />
            </div>
            <div class="admin-field">
              <label>初始密码 * (至少 6 位)</label>
              <input id="ac-pw" class="input" type="password" required minlength="6" maxlength="64" placeholder="登录密码" />
            </div>
            <div class="admin-field">
              <label>账户权限</label>
              <select id="ac-role" class="input">
                <option value="member" selected>普通成员</option>
                <option value="admin">管理员</option>
              </select>
            </div>
            <div class="admin-field" style="grid-column:1/-1;">
              <label>绑定角色（可选）</label>
              <select id="ac-char" class="input">
                ${this.renderCharOptionsHtml(null, ownerByCharId, null)}
              </select>
            </div>
          </div>
          <div class="admin-form-actions">
            <button id="ac-submit" type="submit" class="btn btn-primary" style="width:auto;">创建账户</button>
          </div>
        </form>
      </div>
    `;
  }

  private renderSelectedUserHtml(
    u: AdminUserRecord | null,
    ownerByCharId: Map<string, AdminUserRecord>,
  ): string {
    if (!u) {
      return `<div class="muted-text" style="padding:32px; text-align:center;">请从左侧选择一个账户，或点击「新增账户」。</div>`;
    }
    const ch = u.character;
    const portraitSrc =
      ch && ch.portraitUrl !== ""
        ? ch.portraitUrl || `/assets/portraits/${ch.charId}.webp`
        : "";

    return `
      <div class="admin-detail-stack">
        <!-- 1. Account & Personal Profile Editor -->
        <div class="dossier-card">
          <div class="dossier-card-head">
            <div style="display:flex; align-items:center; gap:12px;">
              ${
                portraitSrc
                  ? `<img class="admin-mini-portrait" src="${escapeHtml(portraitSrc)}" alt="" />`
                  : `<div class="admin-mini-portrait placeholder">${escapeHtml(u.nickname.slice(0, 1))}</div>`
              }
              <div>
                <div class="dossier-name">${escapeHtml(u.nickname)}</div>
                <div class="dossier-sub">账号 ${escapeHtml(u.qq)} · ${u.online ? "游戏中在线" : "离线"}${u.isMe ? " · 当前登录" : ""}</div>
              </div>
            </div>
            ${
              !u.isMe
                ? `<button id="admin-del-user" type="button" class="btn btn-ghost btn-sm" style="color:var(--destructive);">删除账户</button>`
                : ""
            }
          </div>

          <form id="admin-edit-form" class="admin-form-body">
            <div class="admin-section-label">基础账户信息</div>
            <div class="admin-field-grid">
              <div class="admin-field">
                <label>昵称</label>
                <input id="ae-nick" class="input" type="text" required maxlength="24" value="${escapeHtml(u.nickname)}" />
              </div>
              <div class="admin-field">
                <label>权限</label>
                <select id="ae-role" class="input" ${u.isMe ? "disabled" : ""}>
                  <option value="member" ${u.role === "member" ? "selected" : ""}>普通成员</option>
                  <option value="admin" ${u.role === "admin" ? "selected" : ""}>管理员</option>
                </select>
              </div>
              <div class="admin-field" style="grid-column:1/-1;">
                <label>绑定角色档案</label>
                <select id="ae-char" class="input">
                  ${this.renderCharOptionsHtml(u.boundCharId, ownerByCharId, u.qq)}
                </select>
              </div>
            </div>

            ${
              ch
                ? `
              <div class="admin-section-label" style="margin-top:14px;">个人角色档案详情</div>
              <div class="admin-field-grid">
                <div class="admin-field">
                  <label>角色姓名</label>
                  <input id="ae-ch-name" class="input" type="text" value="${escapeHtml(ch.name)}" />
                </div>
                <div class="admin-field">
                  <label>群友别称</label>
                  <input id="ae-ch-alias" class="input" type="text" value="${escapeHtml(ch.alias || "")}" />
                </div>
                <div class="admin-field">
                  <label>学年班级</label>
                  <input id="ae-ch-class" class="input" type="text" value="${escapeHtml(ch.className || ch.group || "")}" />
                </div>
                <div class="admin-field">
                  <label>活动团体</label>
                  <input id="ae-ch-club" class="input" type="text" value="${escapeHtml(ch.club || "")}" />
                </div>
                <div class="admin-field">
                  <label>身高 (cm)</label>
                  <input id="ae-ch-height" class="input" type="number" min="100" max="220" value="${ch.heightCm || 160}" />
                </div>
                <div class="admin-field">
                  <label>生日</label>
                  <input id="ae-ch-bday" class="input" type="text" value="${escapeHtml(ch.birthday || "")}" />
                </div>
                <div class="admin-field">
                  <label>发色</label>
                  <input id="ae-ch-hair" class="input" type="text" value="${escapeHtml(ch.hairColor || "")}" />
                </div>
                <div class="admin-field">
                  <label>瞳色</label>
                  <input id="ae-ch-eye" class="input" type="text" value="${escapeHtml(ch.eyeColor || "")}" />
                </div>
                <div class="admin-field" style="grid-column:1/-1;">
                  <label>特征标签（以中文或英文逗号分隔）</label>
                  <input id="ae-ch-traits" class="input" type="text" value="${escapeHtml((ch.traits || []).join("，"))}" />
                </div>
                <div class="admin-field" style="grid-column:1/-1;">
                  <label>人物简介</label>
                  <textarea id="ae-ch-bio" class="bbs-textarea" rows="4">${escapeHtml(ch.bio || "")}</textarea>
                </div>
              </div>
            `
                : ""
            }

            <div class="admin-form-actions">
              <button id="ae-save-btn" type="submit" class="btn btn-primary" style="width:auto;">保存档案修改</button>
            </div>
          </form>
        </div>

        <!-- 2. Reset / Modify User Password -->
        <div class="dossier-card">
          <div class="dossier-sec-head">修改该账户登录密码</div>
          <form id="admin-pw-form" class="admin-form-body">
            <div class="admin-field-grid">
              <div class="admin-field">
                <label>新密码（至少 6 位）</label>
                <input id="ap-pw" class="input" type="password" required minlength="6" maxlength="64" placeholder="输入新密码" autocomplete="new-password" />
              </div>
              <div class="admin-field">
                <label>确认新密码</label>
                <input id="ap-pw2" class="input" type="password" required minlength="6" maxlength="64" placeholder="再次输入新密码" autocomplete="new-password" />
              </div>
            </div>
            <div class="admin-form-actions">
              <button id="ap-save-btn" type="submit" class="btn btn-primary" style="width:auto;">修改密码</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    const searchEl = this.opts.container.querySelector<HTMLInputElement>("#admin-search");
    if (searchEl) {
      searchEl.oninput = () => {
        this.filterText = searchEl.value;
        this.render();
        const nextInput = this.opts.container.querySelector<HTMLInputElement>("#admin-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
        }
      };
    }

    this.opts.container.querySelector("#admin-new-btn")?.addEventListener("click", () => {
      this.creatingNew = true;
      this.setStatus("");
      this.render();
    });

    this.opts.container.querySelectorAll<HTMLButtonElement>("[data-admin-qq]").forEach((btn) => {
      btn.onclick = () => {
        this.creatingNew = false;
        this.selectedQq = btn.dataset.adminQq || null;
        this.setStatus("");
        this.render();
      };
    });

    // Create new account form
    const createForm = this.opts.container.querySelector<HTMLFormElement>("#admin-create-form");
    if (createForm) {
      this.opts.container.querySelector("#admin-cancel-new")?.addEventListener("click", () => {
        this.creatingNew = false;
        this.setStatus("");
        this.render();
      });
      createForm.onsubmit = async (e) => {
        e.preventDefault();
        const qq = (this.opts.container.querySelector<HTMLInputElement>("#ac-qq")!).value.trim();
        const nickname = (this.opts.container.querySelector<HTMLInputElement>("#ac-nick")!).value.trim();
        const password = (this.opts.container.querySelector<HTMLInputElement>("#ac-pw")!).value;
        const role = (this.opts.container.querySelector<HTMLSelectElement>("#ac-role")!).value as "admin" | "member";
        const boundCharId = (this.opts.container.querySelector<HTMLSelectElement>("#ac-char")!).value || null;
        const btn = this.opts.container.querySelector<HTMLButtonElement>("#ac-submit")!;
        btn.disabled = true;
        try {
          await createAdminUser({ qq, nickname, password, role, boundCharId });
          this.creatingNew = false;
          this.selectedQq = qq;
          this.setStatus(`已成功创建账户 ${nickname} (${qq})`);
          await this.loadAndRender(true);
        } catch (err: any) {
          this.setStatus(err.message || "创建账户失败", true);
          this.render();
        }
      };
    }

    // Edit selected account & character profile
    const editForm = this.opts.container.querySelector<HTMLFormElement>("#admin-edit-form");
    if (editForm && this.selectedQq) {
      const targetQq = this.selectedQq;
      const targetUser = this.users.find((u) => u.qq === targetQq);

      editForm.onsubmit = async (e) => {
        e.preventDefault();
        const nickname = (this.opts.container.querySelector<HTMLInputElement>("#ae-nick")!).value.trim();
        const role = (this.opts.container.querySelector<HTMLSelectElement>("#ae-role")!).value as "admin" | "member";
        const boundCharId = (this.opts.container.querySelector<HTMLSelectElement>("#ae-char")!).value || "";
        const btn = this.opts.container.querySelector<HTMLButtonElement>("#ae-save-btn")!;
        btn.disabled = true;

        const payload: Parameters<typeof updateAdminUser>[1] = {
          nickname,
          role: targetUser?.isMe ? "admin" : role,
          boundCharId,
        };

        const chNameEl = this.opts.container.querySelector<HTMLInputElement>("#ae-ch-name");
        if (chNameEl && boundCharId && boundCharId === targetUser?.boundCharId) {
          const traitsRaw = (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-traits")!).value;
          payload.characterOverride = {
            name: chNameEl.value.trim(),
            alias: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-alias")!).value.trim(),
            className: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-class")!).value.trim(),
            club: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-club")!).value.trim(),
            heightCm: Number((this.opts.container.querySelector<HTMLInputElement>("#ae-ch-height")!).value),
            birthday: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-bday")!).value.trim(),
            hairColor: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-hair")!).value.trim(),
            eyeColor: (this.opts.container.querySelector<HTMLInputElement>("#ae-ch-eye")!).value.trim(),
            traits: traitsRaw
              .split(/[,，、]+/)
              .map((s) => s.trim())
              .filter(Boolean),
            bio: (this.opts.container.querySelector<HTMLTextAreaElement>("#ae-ch-bio")!).value.trim(),
          };
        }

        try {
          await updateAdminUser(targetQq, payload);
          this.setStatus(`已保存 ${nickname} (${targetQq}) 的个人档案`);
          if (targetUser?.isMe) this.opts.onSelfUpdated?.();
          await this.loadAndRender(true);
        } catch (err: any) {
          this.setStatus(err.message || "保存失败", true);
          this.render();
        }
      };

      // Delete account
      const delBtn = this.opts.container.querySelector<HTMLButtonElement>("#admin-del-user");
      if (delBtn) {
        let armed = false;
        delBtn.onclick = async () => {
          if (!armed) {
            armed = true;
            delBtn.textContent = "确认删除？";
            return;
          }
          delBtn.disabled = true;
          try {
            await deleteAdminUser(targetQq);
            this.setStatus(`已删除账户 ${targetQq}`);
            this.selectedQq = null;
            await this.loadAndRender(false);
          } catch (err: any) {
            this.setStatus(err.message || "删除失败", true);
            this.render();
          }
        };
      }
    }

    // Admin reset/modify password form
    const pwForm = this.opts.container.querySelector<HTMLFormElement>("#admin-pw-form");
    if (pwForm && this.selectedQq) {
      const targetQq = this.selectedQq;
      pwForm.onsubmit = async (e) => {
        e.preventDefault();
        const p1 = (this.opts.container.querySelector<HTMLInputElement>("#ap-pw")!).value;
        const p2 = (this.opts.container.querySelector<HTMLInputElement>("#ap-pw2")!).value;
        if (p1 !== p2) {
          this.setStatus("两次输入的新密码不一致", true);
          this.render();
          return;
        }
        const btn = this.opts.container.querySelector<HTMLButtonElement>("#ap-save-btn")!;
        btn.disabled = true;
        try {
          await resetAdminUserPassword(targetQq, p1);
          this.setStatus(`已更新账户 ${targetQq} 的登录密码`);
          this.render();
        } catch (err: any) {
          this.setStatus(err.message || "修改密码失败", true);
          this.render();
        }
      };
    }
  }
}
