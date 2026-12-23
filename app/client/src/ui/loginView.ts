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
      <div class="mondrian-login-grid">
        <!-- Far-left slender column -->
        <div class="mg-cell mg-deco mg-white" style="grid-column:1/2;grid-row:1/3;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-yellow" style="grid-column:1/2;grid-row:3/5;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:1/2;grid-row:5/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-blue" style="grid-column:1/2;grid-row:7/8;" aria-hidden="true"></div>

        <!-- Upper-left above Brand -->
        <div class="mg-cell mg-deco mg-red" style="grid-column:2/3;grid-row:1/3;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:3/4;grid-row:1/3;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-black" style="grid-column:4/5;grid-row:1/2;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:4/5;grid-row:2/3;" aria-hidden="true"></div>

        <!-- LEFT PURE-WHITE BRAND CELL (Asymmetric higher) -->
        <div class="mg-cell mg-brand-cell" style="grid-column:2/5;grid-row:3/5;">
          <img class="ml-wordmark" src="/assets/ui/school_lockup_vermilion.png" alt="千岁樱学园高等学校" />
        </div>

        <!-- Lower-left varied composition -->
        <div class="mg-cell mg-deco mg-white" style="grid-column:2/3;grid-row:5/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-blue" style="grid-column:3/5;grid-row:5/6;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:3/4;grid-row:6/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-yellow" style="grid-column:4/5;grid-row:6/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:2/3;grid-row:7/8;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-red" style="grid-column:3/4;grid-row:7/8;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:4/5;grid-row:7/8;" aria-hidden="true"></div>

        <!-- Central interlocking narrow spine -->
        <div class="mg-cell mg-deco mg-white" style="grid-column:5/6;grid-row:1/3;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-yellow" style="grid-column:5/6;grid-row:3/4;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:5/6;grid-row:4/6;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-black" style="grid-column:5/6;grid-row:6/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:5/6;grid-row:7/8;" aria-hidden="true"></div>

        <!-- Upper-right above Login -->
        <div class="mg-cell mg-deco mg-grey" style="grid-column:6/7;grid-row:1/2;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:6/7;grid-row:2/4;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-blue" style="grid-column:7/8;grid-row:1/4;" aria-hidden="true"></div>

        <!-- RIGHT PURE-WHITE LOGIN CELL (Asymmetric lower) -->
        <div class="mg-cell mg-login-cell" style="grid-column:6/8;grid-row:4/7;">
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

            <button id="ml-submit" type="submit" class="ml-submit">登录</button>
          </form>

          ${
            opts.mode === "client"
              ? `<button id="ml-server-btn" type="button" class="ml-corner-link">服务器</button>`
              : ""
          }
        </div>

        <!-- Bottom-right below Login -->
        <div class="mg-cell mg-deco mg-red" style="grid-column:6/7;grid-row:7/8;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:7/8;grid-row:7/8;" aria-hidden="true"></div>

        <!-- Far-right slender edge -->
        <div class="mg-cell mg-deco mg-red" style="grid-column:8/9;grid-row:1/2;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-white" style="grid-column:8/9;grid-row:2/4;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-grey" style="grid-column:8/9;grid-row:4/5;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-yellow" style="grid-column:8/9;grid-row:5/7;" aria-hidden="true"></div>
        <div class="mg-cell mg-deco mg-black" style="grid-column:8/9;grid-row:7/8;" aria-hidden="true"></div>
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
      submitBtn.textContent = "登录";
    }
  };
}
