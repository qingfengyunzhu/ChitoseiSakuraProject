import {
  changePassword,
  setSavedCredentials,
  updateMyProfile,
  verifyCurrentPassword,
} from "../api";
import { resolveAuthImageUrl, uploadImageToHost } from "../bbs/api";
import type { UserDossierProfile } from "../types";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolvePortraitSrc(raw: string): string {
  if (!raw) return "";
  if (raw.startsWith("/api/images/")) return resolveAuthImageUrl(raw);
  return raw;
}

export interface ProfileViewOptions {
  container: HTMLElement;
  profile: UserDossierProfile;
  compact?: boolean;
  onBack?: () => void;
  onStartChat?: (qq: string) => void;
  onProfileUpdated?: () => void | Promise<void>;
  onToast?: (msg: string) => void;
}

type PasswordViewMode = "profile" | "verify_old" | "set_new" | "success";

/**
 * Structured Character Dossier Table + Front-View Upper-Body Portrait +
 * Self-Service Profile Editor + Interactive Portrait Cropper + 2-Step Password Change.
 */
export class ProfileDossierView {
  private readonly opts: ProfileViewOptions;
  private profile: UserDossierProfile;
  private pwMode: PasswordViewMode = "profile";
  private editingProfile = false;
  private verifiedOldPassword = "";
  private redirectTimer: number | null = null;
  private activeCropDialog: HTMLDialogElement | null = null;

  constructor(opts: ProfileViewOptions) {
    this.opts = opts;
    this.profile = opts.profile;
    this.render();
  }

  dispose(): void {
    if (this.redirectTimer !== null) {
      window.clearTimeout(this.redirectTimer);
      this.redirectTimer = null;
    }
    this.closeCropDialog();
  }

  private closeCropDialog(): void {
    if (this.activeCropDialog) {
      if (this.activeCropDialog.open) this.activeCropDialog.close();
      this.activeCropDialog.remove();
      this.activeCropDialog = null;
    }
  }

  private render(): void {
    if (this.redirectTimer !== null) {
      window.clearTimeout(this.redirectTimer);
      this.redirectTimer = null;
    }
    if (this.pwMode !== "profile") {
      this.renderPasswordFlow();
      return;
    }

    const { compact } = this.opts;
    const profile = this.profile;
    const ch = profile.character;
    const rawPortrait =
      ch && ch.portraitUrl !== ""
        ? ch.portraitUrl || `/assets/portraits/${ch.charId}.webp`
        : "";
    const portraitSrc = resolvePortraitSrc(rawPortrait);
    const hasCustomPhoto = Boolean(rawPortrait && rawPortrait.startsWith("/api/images/"));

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

              <div id="prof-edit-msg" class="dossier-msg" style="margin:0 16px;"></div>

              ${
                ch
                  ? this.editingProfile
                    ? `
                <form id="prof-edit-form">
                  <table class="dossier-table dossier-table-edit">
                    <tbody>
                      <tr>
                        <th>角色姓名</th>
                        <td><input id="pe-name" class="dossier-cell-input" type="text" maxlength="32" value="${escapeHtml(ch.name)}" required /></td>
                        <th>群友别称</th>
                        <td><input id="pe-alias" class="dossier-cell-input" type="text" maxlength="48" value="${escapeHtml(ch.alias || "")}" /></td>
                      </tr>
                      <tr>
                        <th>学年班级</th>
                        <td><input id="pe-class" class="dossier-cell-input" type="text" maxlength="32" value="${escapeHtml(ch.className || ch.group || "")}" /></td>
                        <th>活动团体</th>
                        <td><input id="pe-club" class="dossier-cell-input" type="text" maxlength="48" value="${escapeHtml(ch.club || "")}" /></td>
                      </tr>
                      <tr>
                        <th>身高 (cm)</th>
                        <td><input id="pe-height" class="dossier-cell-input" type="number" min="100" max="220" value="${ch.heightCm || 160}" /></td>
                        <th>生日</th>
                        <td><input id="pe-bday" class="dossier-cell-input" type="text" maxlength="32" value="${escapeHtml(ch.birthday || "")}" /></td>
                      </tr>
                      <tr>
                        <th>发色</th>
                        <td><input id="pe-hair" class="dossier-cell-input" type="text" maxlength="32" value="${escapeHtml(ch.hairColor || "")}" /></td>
                        <th>瞳色</th>
                        <td><input id="pe-eye" class="dossier-cell-input" type="text" maxlength="32" value="${escapeHtml(ch.eyeColor || "")}" /></td>
                      </tr>
                      <tr>
                        <th>特征标签</th>
                        <td colspan="3">
                          <input id="pe-traits" class="dossier-cell-input" type="text" placeholder="多个标签请用逗号分隔" value="${escapeHtml((ch.traits || []).join("，"))}" />
                        </td>
                      </tr>
                      <tr>
                        <th>人物简介</th>
                        <td colspan="3">
                          <textarea id="pe-bio" class="dossier-cell-textarea" rows="5" maxlength="2000">${escapeHtml(ch.bio || "")}</textarea>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <div class="dossier-edit-footer">
                    <button id="prof-edit-exit" type="button" class="btn btn-ghost">退出</button>
                    <button id="prof-edit-save" type="submit" class="btn btn-primary" style="width:auto;">保存</button>
                  </div>
                </form>
              `
                    : `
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
              profile.isMe && !this.editingProfile
                ? `
              <div class="dossier-pw-trigger-bar">
                <button id="prof-open-pw" type="button" class="btn btn-ghost">修改密码</button>
                ${
                  ch
                    ? `<button id="prof-open-edit" type="button" class="btn btn-ghost">修改档案</button>`
                    : ""
                }
              </div>
            `
                : ""
            }
          </div>

          <!-- Right: Front-View Upper-Body Portrait Photo -->
          <div class="dossier-side">
            <div class="dossier-card portrait-card">
              <div class="dossier-sec-head" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <span>档案照片</span>
                ${
                  profile.isMe
                    ? `
                  <div style="display:flex; gap:6px; align-items:center;">
                    ${
                      hasCustomPhoto
                        ? `<button id="prof-photo-reset" type="button" class="btn btn-ghost btn-sm" style="font-size:11.5px; padding:3px 8px;">恢复默认</button>`
                        : ""
                    }
                    <label class="btn btn-ghost btn-sm" style="font-size:11.5px; padding:3px 9px; cursor:pointer;">
                      修改照片
                      <input id="prof-photo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden />
                    </label>
                  </div>
                `
                    : ""
                }
              </div>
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

    this.opts.container.querySelector("#prof-open-edit")?.addEventListener("click", () => {
      this.editingProfile = true;
      this.render();
    });

    this.opts.container.querySelector("#prof-edit-exit")?.addEventListener("click", () => {
      this.editingProfile = false;
      this.render();
    });

    const editForm = this.opts.container.querySelector<HTMLFormElement>("#prof-edit-form");
    if (editForm) {
      editForm.onsubmit = async (e) => {
        e.preventDefault();
        const saveBtn = this.opts.container.querySelector<HTMLButtonElement>("#prof-edit-save")!;
        const msgEl = this.opts.container.querySelector<HTMLElement>("#prof-edit-msg")!;
        msgEl.className = "dossier-msg";
        msgEl.textContent = "";

        const traitsRaw = (this.opts.container.querySelector<HTMLInputElement>("#pe-traits")!).value;
        const traits = traitsRaw
          .split(/[，,、]+/)
          .map((t) => t.trim())
          .filter(Boolean);

        const payload = {
          characterOverride: {
            name: (this.opts.container.querySelector<HTMLInputElement>("#pe-name")!).value.trim(),
            alias: (this.opts.container.querySelector<HTMLInputElement>("#pe-alias")!).value.trim(),
            className: (this.opts.container.querySelector<HTMLInputElement>("#pe-class")!).value.trim(),
            club: (this.opts.container.querySelector<HTMLInputElement>("#pe-club")!).value.trim(),
            heightCm: Number((this.opts.container.querySelector<HTMLInputElement>("#pe-height")!).value) || 160,
            birthday: (this.opts.container.querySelector<HTMLInputElement>("#pe-bday")!).value.trim(),
            hairColor: (this.opts.container.querySelector<HTMLInputElement>("#pe-hair")!).value.trim(),
            eyeColor: (this.opts.container.querySelector<HTMLInputElement>("#pe-eye")!).value.trim(),
            traits,
            bio: (this.opts.container.querySelector<HTMLTextAreaElement>("#pe-bio")!).value.trim(),
          },
        };

        saveBtn.disabled = true;
        saveBtn.textContent = "保存中...";
        try {
          const res = await updateMyProfile(payload);
          this.profile = {
            ...this.profile,
            nickname: res.user.nickname,
            character: res.character ?? this.profile.character,
          };
          this.editingProfile = false;
          this.opts.onToast?.("个人档案已保存");
          await this.opts.onProfileUpdated?.();
          this.render();
        } catch (err: any) {
          msgEl.className = "dossier-msg error";
          msgEl.textContent = err?.message || "保存档案失败";
          saveBtn.disabled = false;
          saveBtn.textContent = "保存";
        }
      };
    }

    const photoInput = this.opts.container.querySelector<HTMLInputElement>("#prof-photo-file");
    if (photoInput) {
      photoInput.onchange = () => {
        const file = photoInput.files?.[0];
        photoInput.value = "";
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || "");
          if (dataUrl) this.openPortraitCropper(dataUrl);
        };
        reader.readAsDataURL(file);
      };
    }

    this.opts.container.querySelector("#prof-photo-reset")?.addEventListener("click", async () => {
      try {
        const res = await updateMyProfile({ portraitUrl: "" });
        this.profile = {
          ...this.profile,
          character: res.character ?? this.profile.character,
        };
        this.opts.onToast?.("已恢复默认立绘照片");
        await this.opts.onProfileUpdated?.();
        this.render();
      } catch (err: any) {
        this.opts.onToast?.(err?.message || "恢复默认照片失败");
      }
    });
  }

  /** Interactive drag-to-pan + zoom portrait cropper (3:4 portrait framing) */
  private openPortraitCropper(srcDataUrl: string): void {
    this.closeCropDialog();
    const img = new Image();
    img.onload = () => {
      const dialog = document.createElement("dialog");
      dialog.className = "crop-dialog";
      dialog.innerHTML = `
        <div class="crop-panel">
          <div class="crop-head">
            <div class="crop-title">调整档案照片</div>
            <span class="crop-hint">拖拽移动图片，滑动缩放调整裁剪范围</span>
          </div>
          <div class="crop-stage-wrap">
            <canvas id="crop-canvas" width="300" height="400" class="crop-canvas"></canvas>
          </div>
          <div class="crop-controls">
            <label class="crop-zoom-label">
              <span>缩放</span>
              <input id="crop-zoom" type="range" min="100" max="300" value="100" />
            </label>
            <button id="crop-center" type="button" class="btn btn-ghost btn-sm">居中重置</button>
          </div>
          <div id="crop-err" class="dossier-msg"></div>
          <div class="crop-actions">
            <button id="crop-cancel" type="button" class="btn btn-ghost">取消</button>
            <button id="crop-confirm" type="button" class="btn btn-primary" style="width:auto;">确认</button>
          </div>
        </div>
      `;

      const canvas = dialog.querySelector<HTMLCanvasElement>("#crop-canvas")!;
      const ctx = canvas.getContext("2d")!;
      const zoomSlider = dialog.querySelector<HTMLInputElement>("#crop-zoom")!;
      const errEl = dialog.querySelector<HTMLElement>("#crop-err")!;

      const cw = canvas.width;
      const ch = canvas.height;
      const baseScale = Math.max(cw / img.width, ch / img.height);
      let zoom = 1;
      let offsetX = 0;
      let offsetY = 0;

      const clampOffsets = () => {
        const drawW = img.width * baseScale * zoom;
        const drawH = img.height * baseScale * zoom;
        const maxX = Math.max(0, (drawW - cw) * 0.5);
        const maxY = Math.max(0, (drawH - ch) * 0.5);
        offsetX = Math.max(-maxX, Math.min(maxX, offsetX));
        offsetY = Math.max(-maxY, Math.min(maxY, offsetY));
      };

      const draw = () => {
        clampOffsets();
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = "#181a1f";
        ctx.fillRect(0, 0, cw, ch);

        const drawW = img.width * baseScale * zoom;
        const drawH = img.height * baseScale * zoom;
        const x = (cw - drawW) * 0.5 + offsetX;
        const y = (ch - drawH) * 0.5 + offsetY;
        ctx.drawImage(img, x, y, drawW, drawH);

        // Subtle rule-of-thirds + square avatar preview guide (center-top)
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(10.5, 10.5, cw - 21, cw - 21);
        ctx.setLineDash([]);
      };
      draw();

      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      canvas.style.touchAction = "none";

      canvas.onpointerdown = (e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      };
      canvas.onpointermove = (e) => {
        if (!dragging) return;
        offsetX += e.clientX - lastX;
        offsetY += e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        draw();
      };
      const endDrag = () => {
        dragging = false;
      };
      canvas.onpointerup = endDrag;
      canvas.onpointercancel = endDrag;

      canvas.onwheel = (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        zoom = Math.max(1, Math.min(3, zoom + delta));
        zoomSlider.value = String(Math.round(zoom * 100));
        draw();
      };

      zoomSlider.oninput = () => {
        zoom = Number(zoomSlider.value) / 100;
        draw();
      };

      dialog.querySelector("#crop-center")!.addEventListener("click", () => {
        zoom = 1;
        offsetX = 0;
        offsetY = 0;
        zoomSlider.value = "100";
        draw();
      });

      dialog.querySelector("#crop-cancel")!.addEventListener("click", () => dialog.close());
      dialog.addEventListener("close", () => {
        dialog.remove();
        if (this.activeCropDialog === dialog) this.activeCropDialog = null;
      });

      const confirmBtn = dialog.querySelector<HTMLButtonElement>("#crop-confirm")!;
      confirmBtn.onclick = async () => {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "上传中...";
        errEl.className = "dossier-msg";
        errEl.textContent = "";
        try {
          // Export clean 600x800 cropped portrait without guide dashed lines
          const outCanvas = document.createElement("canvas");
          outCanvas.width = 600;
          outCanvas.height = 800;
          const octx = outCanvas.getContext("2d")!;
          const scaleFactor = outCanvas.width / cw;
          const drawW = img.width * baseScale * zoom * scaleFactor;
          const drawH = img.height * baseScale * zoom * scaleFactor;
          const x = (outCanvas.width - drawW) * 0.5 + offsetX * scaleFactor;
          const y = (outCanvas.height - drawH) * 0.5 + offsetY * scaleFactor;
          octx.fillStyle = "#ffffff";
          octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
          octx.drawImage(img, x, y, drawW, drawH);

          const webp = outCanvas.toDataURL("image/webp", 0.9);
          const dataUrl = webp.startsWith("data:image/webp")
            ? webp
            : outCanvas.toDataURL("image/jpeg", 0.9);

          const uploaded = await uploadImageToHost(dataUrl);
          const res = await updateMyProfile({ portraitUrl: uploaded.url });
          this.profile = {
            ...this.profile,
            character: res.character ?? this.profile.character,
          };
          dialog.close();
          this.opts.onToast?.("档案照片已更新");
          await this.opts.onProfileUpdated?.();
          this.render();
        } catch (err: any) {
          errEl.className = "dossier-msg error";
          errEl.textContent = err?.message || "上传照片失败";
          confirmBtn.disabled = false;
          confirmBtn.textContent = "确认";
        }
      };

      this.opts.container.appendChild(dialog);
      this.activeCropDialog = dialog;
      dialog.showModal();
    };
    img.src = srcDataUrl;
  }

  private renderPasswordFlow(): void {
    const { compact } = this.opts;
    const profile = this.profile;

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

    // Success state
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
