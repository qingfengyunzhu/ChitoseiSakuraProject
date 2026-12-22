import type { ActionName, ExpressionName } from "../types";
import { emoteFlatIcon, flatIcon } from "./flatIcons";

export interface EmoteWheelItem {
  kind: "expr" | "action";
  id: ExpressionName | ActionName;
  label: string;
  sticker: string;
}

const WHEEL_EXPRESSIONS: EmoteWheelItem[] = [
  { kind: "expr", id: "Smile", label: "微笑", sticker: "微笑" },
  { kind: "expr", id: "Surprised", label: "惊讶", sticker: "!" },
  { kind: "expr", id: "Thinking", label: "思索", sticker: "..." },
  { kind: "expr", id: "Angry", label: "生气", sticker: "×" },
  { kind: "expr", id: "Cry", label: "委屈", sticker: "…" },
];

const WHEEL_ACTIONS: EmoteWheelItem[] = [
  { kind: "action", id: "Act_Wave", label: "挥手", sticker: "挥手" },
  { kind: "action", id: "Act_Think", label: "思考", sticker: "?" },
  { kind: "action", id: "Act_Lie", label: "躺平", sticker: "休" },
  { kind: "action", id: "Act_Jump", label: "跳跃", sticker: "↑" },
];

export interface EmoteWheelOptions {
  container: HTMLElement;
  cooldownMs?: number;
  onTriggerExpression: (expr: ExpressionName, sticker: string) => void;
  onTriggerAction: (action: ActionName) => void;
}

/**
 * Right-center floating orb emote/action wheel:
 * - Shortcut C toggles open/close (or click orb)
 * - Shift switches between 表情 & 动作 when open
 * - Mouse wheel cycles highlighted selection (defaults to 1st item); Enter triggers selected item
 * - Number keys 1-5 or clicking an item trigger directly
 * - Clicking anywhere outside the wheel closes it immediately
 * - Plays once then auto-reverts to default with a visible circular cooldown ring
 */
export class FloatingEmoteWheel {
  private readonly opts: EmoteWheelOptions;
  private readonly cooldownMs: number;
  private expanded = false;
  private mode: "expr" | "action" = "expr";
  private selectedIndex = 0;
  private cooldownUntil = 0;
  private lastWheelAt = 0;
  private rafId = 0;
  private disposed = false;

  private orbBtn!: HTMLButtonElement;
  private cdCircle!: SVGCircleElement;
  private fanEl!: HTMLElement;
  private modeSwitchEl!: HTMLElement;

  constructor(opts: EmoteWheelOptions) {
    this.opts = opts;
    this.cooldownMs = opts.cooldownMs ?? 4500;
    this.mount();
    window.addEventListener("wheel", this.onGlobalWheel, { passive: false });
    window.addEventListener("mousedown", this.onGlobalMouseDown, true);
  }

  get opened(): boolean {
    return this.expanded;
  }

  private getCurrentItems(): EmoteWheelItem[] {
    return this.mode === "expr" ? WHEEL_EXPRESSIONS : WHEEL_ACTIONS;
  }

  toggle(): void {
    this.expanded = !this.expanded;
    if (this.expanded) {
      this.selectedIndex = 0;
      this.syncSelectedClass();
    }
    this.syncOpenState();
  }

  toggleMode(): void {
    this.mode = this.mode === "expr" ? "action" : "expr";
    this.selectedIndex = 0;
    this.syncModeTabs();
    this.renderFanItems();
  }

  /** Trigger item by 1-based shortcut number key (1..5) */
  triggerByNumber(num: number): boolean {
    if (!this.expanded) return false;
    const item = this.getCurrentItems()[num - 1];
    if (!item) return false;
    this.selectedIndex = num - 1;
    this.triggerItem(item);
    return true;
  }

  /** Trigger currently mouse-wheel highlighted item */
  triggerSelected(): boolean {
    if (!this.expanded) return false;
    const item = this.getCurrentItems()[this.selectedIndex];
    if (!item) return false;
    this.triggerItem(item);
    return true;
  }

  private onGlobalWheel = (e: WheelEvent) => {
    if (!this.expanded) return;
    if (Math.abs(e.deltaY) < 2) return;
    e.preventDefault();
    const now = Date.now();
    if (now - this.lastWheelAt < 70) return;
    this.lastWheelAt = now;

    const len = this.getCurrentItems().length;
    const step = e.deltaY > 0 ? 1 : -1;
    this.selectedIndex = (this.selectedIndex + step + len) % len;
    this.syncSelectedClass();
  };

  private onGlobalMouseDown = (e: MouseEvent) => {
    if (!this.expanded) return;
    const target = e.target as Node | null;
    if (target && this.opts.container.contains(target)) return;
    this.close();
  };

  private mount(): void {
    this.opts.container.innerHTML = `
      <div class="emote-wheel-wrap">
        <div class="emote-fan" id="ew-fan"></div>
        <div class="emote-mode-bar" id="ew-mode-bar">
          <button type="button" class="ew-tab active" data-ew-tab="expr">表情</button>
          <button type="button" class="ew-tab" data-ew-tab="action">动作</button>
          <span class="ew-shift-cap">Shift</span>
        </div>
        <button type="button" class="emote-orb" id="ew-orb" title="表情与动作 [C]">
          <svg class="ew-cd-svg" viewBox="0 0 48 48">
            <circle class="ew-cd-track" cx="24" cy="24" r="21" />
            <circle class="ew-cd-bar" id="ew-cd-bar" cx="24" cy="24" r="21" />
          </svg>
          <span class="ew-orb-ico">${flatIcon("smile", 20)}</span>
          <span class="ew-orb-key">C</span>
        </button>
      </div>
    `;

    this.orbBtn = this.opts.container.querySelector<HTMLButtonElement>("#ew-orb")!;
    this.cdCircle = this.opts.container.querySelector<SVGCircleElement>("#ew-cd-bar")!;
    this.fanEl = this.opts.container.querySelector<HTMLElement>("#ew-fan")!;
    this.modeSwitchEl = this.opts.container.querySelector<HTMLElement>("#ew-mode-bar")!;

    this.orbBtn.onclick = () => {
      this.toggle();
    };

    this.modeSwitchEl.querySelectorAll<HTMLButtonElement>("[data-ew-tab]").forEach((btn) => {
      btn.onclick = () => {
        this.mode = btn.dataset.ewTab as "expr" | "action";
        this.selectedIndex = 0;
        this.syncModeTabs();
        this.renderFanItems();
      };
    });

    this.renderFanItems();
    this.syncOpenState();
  }

  private syncModeTabs(): void {
    this.modeSwitchEl.querySelectorAll<HTMLButtonElement>("[data-ew-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.ewTab === this.mode);
    });
  }

  private syncOpenState(): void {
    this.fanEl.classList.toggle("open", this.expanded);
    this.modeSwitchEl.classList.toggle("open", this.expanded);
    this.orbBtn.classList.toggle("open", this.expanded);
  }

  private syncSelectedClass(): void {
    this.fanEl.querySelectorAll<HTMLButtonElement>(".ew-item").forEach((btn, idx) => {
      btn.classList.toggle("selected", idx === this.selectedIndex);
    });
  }

  private renderFanItems(): void {
    const items = this.getCurrentItems();
    const count = items.length;
    const radius = 88;
    // Order top-to-bottom (245° -> 115°) so 1..5 reads top-down and wheel-down moves down
    const startDeg = 245;
    const endDeg = 115;

    this.fanEl.innerHTML = "";
    items.forEach((item, idx) => {
      const t = count > 1 ? idx / (count - 1) : 0.5;
      const deg = startDeg + (endDeg - startDeg) * t;
      const rad = (deg * Math.PI) / 180;
      const dx = Math.cos(rad) * radius;
      const dy = Math.sin(rad) * radius;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ew-item ${idx === this.selectedIndex ? "selected" : ""}`;
      btn.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      btn.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      btn.innerHTML = `
        <span class="ew-item-key">${idx + 1}</span>
        <span class="ew-item-ico">${emoteFlatIcon(item.id, 16)}</span>
        <span class="ew-item-lbl">${item.label}</span>
      `;
      btn.onmouseenter = () => {
        this.selectedIndex = idx;
        this.syncSelectedClass();
      };
      btn.onclick = () => this.triggerItem(item);
      this.fanEl.appendChild(btn);
    });
  }

  private triggerItem(item: EmoteWheelItem): void {
    const now = Date.now();
    if (now < this.cooldownUntil) return;

    if (item.kind === "expr") {
      this.opts.onTriggerExpression(item.id as ExpressionName, item.sticker);
    } else {
      this.opts.onTriggerAction(item.id as ActionName);
    }

    this.cooldownUntil = now + this.cooldownMs;
    this.expanded = false;
    this.syncOpenState();
    this.startCooldownLoop();
  }

  private startCooldownLoop(): void {
    cancelAnimationFrame(this.rafId);
    const circumference = 2 * Math.PI * 21;
    this.cdCircle.style.strokeDasharray = `${circumference}`;

    const tick = () => {
      if (this.disposed) return;
      const remain = this.cooldownUntil - Date.now();
      if (remain <= 0) {
        this.orbBtn.classList.remove("cooling");
        this.cdCircle.style.strokeDashoffset = `${circumference}`;
        return;
      }
      this.orbBtn.classList.add("cooling");
      const progress = 1 - remain / this.cooldownMs;
      this.cdCircle.style.strokeDashoffset = `${circumference * progress}`;
      this.rafId = requestAnimationFrame(tick);
    };
    tick();
  }

  close(): void {
    if (!this.expanded) return;
    this.expanded = false;
    this.syncOpenState();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("wheel", this.onGlobalWheel);
    window.removeEventListener("mousedown", this.onGlobalMouseDown, true);
  }
}
