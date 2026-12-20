import {
  getSavedCredentials,
  getServerBaseUrl,
  loginWithQq,
  setSavedCredentials,
  setSavedToken,
  setServerBaseUrl,
} from "../api";
import type { UserProfile } from "../types";

export interface MinimalLoginOptions {
  container: HTMLElement;
  mode: "client" | "portal";
  initialError?: string;
  onSuccess: (user: UserProfile, token: string) => void | Promise<void>;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Minimalist flat geometric login screen shared by Web Portal & Game Client:
 * - School wordmark + architectural color blocks (no noisy animations or prose walls)
 * - Account & Password inputs + Confirm button
 * - Client remembers credentials & auto-fills on subsequent launches while staying on this screen
 */
export function renderMinimalLogin(opts: MinimalLoginOptions): void {
  const savedCreds = getSavedCredentials();
  const savedServer = getServerBaseUrl();

  opts.container.innerHTML = `
    <div class="min-login-page">
      <!-- Flat geometric color-block decorations -->
      <div class="ml-block ml-block-a" aria-hidden="true"></div>
      <div class="ml-block ml-block-b" aria-hidden="true"></div>
      <div class="ml-block ml-block-c" aria-hidden="true"></div>
      <div class="ml-block ml-block-d" aria-hidden="true"></div>

      <div class="ml-frame">
        <div class="ml-brand">
          <div class="ml-stripe"></div>
          <img class="ml-wordmark jb-wordmark-light" src="/assets/ui/school_name_navy.png" alt="千岁樱学园高等学校" />
          <img class="ml-wordmark jb-wordmark-dark" src="/assets/ui/school_name_white.png" alt="千岁樱学园高等学校" />
        </div>

        <div class="ml-panel">
          <div id="ml-error" class="error-box ${opts.initialError ? "show" : ""}">${escapeHtml(opts.initialError || "")}</div>

          <form id="ml-form" class="ml-form" autocomplete="on">
            <div class="ml-field">
              <label for="ml-qq">账号</label>
              <input
                id="ml-qq"
                class="ml-input"
                type="text"
                value="${escapeHtml(savedCreds?.qq || "")}"
                autocomplete="username"
                required
              />
            </div>

            <div class="ml-field">
              <label for="ml-pw">密码</label>
              <input
                id="ml-pw"
                class="ml-input"
                type="password"
                value="${escapeHtml(savedCreds?.password || "")}"
                autocomplete="current-password"
                required
              />
            </div>

            ${
              opts.mode === "client"
                ? `
              <div id="ml-server-row" class="ml-field" style="display:none;">
                <label for="ml-server">服务器</label>
                <input
                  id="ml-server"
                  class="ml-input"
                  type="text"
                  placeholder="留空默认本地"
                  value="${escapeHtml(savedServer)}"
                />
              </div>
            `
                : ""
            }

            <button id="ml-submit" type="submit" class="ml-submit">确定</button>
          </form>

          ${
            opts.mode === "client"
              ? `<button id="ml-server-btn" type="button" class="ml-corner-link">服务器</button>`
              : ""
          }
        </div>
      </div>
    </div>
  `;

  const form = opts.container.querySelector<HTMLFormElement>("#ml-form")!;
  const qqInput = opts.container.querySelector<HTMLInputElement>("#ml-qq")!;
  const pwInput = opts.container.querySelector<HTMLInputElement>("#ml-pw")!;
  const errEl = opts.container.querySelector<HTMLElement>("#ml-error")!;
  const submitBtn = opts.container.querySelector<HTMLButtonElement>("#ml-submit")!;
  const serverRow = opts.container.querySelector<HTMLElement>("#ml-server-row");
  const serverInput = opts.container.querySelector<HTMLInputElement>("#ml-server");
  const serverBtn = opts.container.querySelector<HTMLButtonElement>("#ml-server-btn");

  if (serverBtn && serverRow) {
    serverBtn.onclick = () => {
      serverRow.style.display = serverRow.style.display === "none" ? "flex" : "none";
    };
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    errEl.classList.remove("show");
    if (serverInput) {
      setServerBaseUrl(serverInput.value);
    }

    const qq = qqInput.value.trim();
    const password = pwInput.value;
    if (!qq || !password) return;

    submitBtn.disabled = true;
    submitBtn.textContent = "验证中...";

    try {
      const res = await loginWithQq(qq, password);
      setSavedToken(res.token);
      setSavedCredentials(qq, password);
      await opts.onSuccess(res.user, res.token);
    } catch (err: any) {
      errEl.textContent = err.message || "登录失败";
      errEl.classList.add("show");
      submitBtn.disabled = false;
      submitBtn.textContent = "确定";
    }
  };
}
