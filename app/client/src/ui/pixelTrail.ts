/**
 * PixelTrail — Dependency-free interactive paper grid ink trail
 * Normalized from `sakura-collegium/trail.js` for the Sakura Collegium Login screen.
 * Does not block pointer events or scrolling; call `destroy()` on unmount.
 */

export interface PixelTrailOptions {
  size?: number;
  duration?: number;
  colors?: string[];
  grid?: string;
  colorAt?: (x: number, y: number) => string;
  onInput?: (x: number, y: number, e: PointerEvent) => boolean | void;
}

interface TrailCell {
  x: number;
  y: number;
  start: number;
  life: number;
  color: string;
  pw?: number;
  ph?: number;
  alpha?: number;
}

const DEFAULT_COLORS = [
  "#48786499",
  "#53887cab",
  "#91b0a4b5",
  "#b69556af",
  "#c28a828e",
  "#68889a94",
  "#7fa18b97",
];

export class PixelTrail {
  private readonly host: HTMLElement;
  private readonly options: Required<Pick<PixelTrailOptions, "size" | "duration" | "colors" | "grid">> &
    Pick<PixelTrailOptions, "colorAt" | "onInput">;
  private readonly cells = new Map<string, TrailCell>();
  private readonly prevPosition: string;
  private readonly wasStatic: boolean;
  private readonly gridCtx: CanvasRenderingContext2D;
  private readonly inkCtx: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;

  private w = 0;
  private h = 0;
  private dpr = 1;
  private frame = 0;
  private last: { col: number; row: number; time: number } | null = null;

  constructor(host: HTMLElement, options: PixelTrailOptions = {}) {
    this.host = host;
    this.options = {
      size: 12,
      duration: 500,
      colors: DEFAULT_COLORS.slice(),
      grid: "rgba(42,91,72,.061)",
      colorAt: options.colorAt,
      onInput: options.onInput,
    };

    this.prevPosition = host.style.position;
    this.wasStatic = getComputedStyle(host).position === "static";
    if (this.wasStatic) {
      host.style.position = "relative";
    }

    const createLayer = (): CanvasRenderingContext2D => {
      const el = document.createElement("canvas");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;";
      host.appendChild(el);
      return el.getContext("2d")!;
    };

    this.gridCtx = createLayer();
    this.inkCtx = createLayer();

    host.addEventListener("pointermove", this.handleInput, { passive: true });
    host.addEventListener("pointerdown", this.handleInput, { passive: true });
    host.addEventListener("pointerup", this.handleEndTouch);
    host.addEventListener("pointercancel", this.stop);
    host.addEventListener("pointerleave", this.stop);
    window.addEventListener("blur", this.stop);
    window.addEventListener("resize", this.handleResize);

    this.observer = new ResizeObserver(this.handleResize);
    this.observer.observe(host);

    this.setOptions(options);
  }

  private readonly tick = (): void => {
    this.draw(performance.now());
  };

  private readonly handleResize = (): void => {
    this.layout(false);
  };

  readonly stop = (): void => {
    this.last = null;
  };

  private readonly handleEndTouch = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse") this.stop();
  };

  private readonly handleInput = (e: PointerEvent): void => {
    if (!e.isPrimary || (e.pointerType === "touch" && !e.buttons)) return;
    const box = this.inkCtx.canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = ((e.clientX - box.left) * this.w) / box.width;
    const y = ((e.clientY - box.top) * this.h) / box.height;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) {
      this.stop();
      return;
    }
    if (this.options.onInput?.(x, y, e) === false) return;
    this.moveTo(x, y);
  };

  setOptions(changes: PixelTrailOptions): void {
    Object.assign(this.options, changes);
    this.options.size = Math.max(2, Math.round(Number(this.options.size) || 12));
    this.options.duration = Math.max(16, Number(this.options.duration) || 500);
    if (!Array.isArray(this.options.colors) || !this.options.colors.length) {
      this.options.colors = DEFAULT_COLORS.slice();
    }
    this.layout(true);
  }

  layout(force = false): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!force && this.w === w && this.h === h && dpr === this.dpr) return;

    this.clear();
    this.w = w;
    this.h = h;
    this.dpr = dpr;

    for (const ctx of [this.gridCtx, this.inkCtx]) {
      ctx.canvas.width = Math.round(w * dpr);
      ctx.canvas.height = Math.round(h * dpr);
    }

    const { size, grid } = this.options;
    if (!grid) return;

    this.gridCtx.fillStyle = grid;
    this.gridCtx.beginPath();
    const line = Math.max(1, Math.round(dpr));
    for (let x = 0; x < w; x += size) {
      this.gridCtx.rect(Math.round(x * dpr), 0, line, this.gridCtx.canvas.height);
    }
    for (let y = 0; y < h; y += size) {
      this.gridCtx.rect(0, Math.round(y * dpr), this.gridCtx.canvas.width, line);
    }
    this.gridCtx.fill();
  }

  moveTo(x: number, y: number, now = performance.now()): void {
    const { size, duration, colors } = this.options;
    const col = Math.floor(x / size);
    const row = Math.floor(y / size);
    const prev = this.last;
    if (prev && col === prev.col && row === prev.row) return;

    const join = Boolean(prev && now - prev.time < Math.min(80, duration));
    const dx = join && prev ? col - prev.col : 0;
    const dy = join && prev ? row - prev.row : 0;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    const budget = join && prev ? Math.max(1, Math.round((now - prev.time) * 0.16)) : 1;
    const steps = Math.max(1, Math.min(distance, budget));

    for (let i = 1; i <= steps; i++) {
      const fraction = 1 - i / steps;
      const a = col - Math.round(dx * fraction);
      const b = row - Math.round(dy * fraction);
      if (a < 0 || b < 0 || a * size >= this.w || b * size >= this.h) continue;
      const t = join && prev ? now - fraction * (now - prev.time) : now;
      this.cells.set(`${a},${b}`, {
        x: a * size,
        y: b * size,
        start: t,
        life: duration * (0.64 + Math.random() * 0.36),
        color:
          this.options.colorAt?.((a + 0.5) * size, (b + 0.5) * size) ||
          colors[Math.floor(Math.random() * colors.length)],
      });
    }

    this.last = { col, row, time: now };
    if (!this.frame && this.cells.size) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private draw(now: number): void {
    this.frame = 0;
    const ctx = this.inkCtx;
    const d = this.dpr;
    const size = this.options.size;

    for (const [key, p] of this.cells) {
      const age = (now - p.start) / p.life;
      const x = Math.round(p.x * d);
      const y = Math.round(p.y * d);
      const w = Math.round((p.x + size) * d) - x;
      const h = Math.round((p.y + size) * d) - y;

      if (age >= 1) {
        ctx.clearRect(x, y, w, h);
        this.cells.delete(key);
        continue;
      }

      const k = Math.max(0, (age - 0.6) / 0.4);
      const shrink = 0.7 - 0.49 * k * k;
      const pw = Math.max(1, Math.round(w * shrink));
      const ph = Math.max(1, Math.round(h * shrink));
      const alpha = Math.round((1 - k * k) * 10) / 10;

      if (p.pw === pw && p.ph === ph && p.alpha === alpha) continue;
      p.alpha = alpha;
      p.pw = pw;
      p.ph = ph;

      ctx.clearRect(x, y, w, h);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(x + Math.floor((w - pw) / 2), y + Math.floor((h - ph) / 2), pw, ph);
    }

    if (this.cells.size) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  clear(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stop();
    this.cells.clear();
    this.inkCtx.clearRect(0, 0, this.inkCtx.canvas.width, this.inkCtx.canvas.height);
  }

  destroy(): void {
    this.clear();
    this.observer.disconnect();
    this.host.removeEventListener("pointermove", this.handleInput);
    this.host.removeEventListener("pointerdown", this.handleInput);
    this.host.removeEventListener("pointerup", this.handleEndTouch);
    this.host.removeEventListener("pointercancel", this.stop);
    this.host.removeEventListener("pointerleave", this.stop);
    window.removeEventListener("blur", this.stop);
    window.removeEventListener("resize", this.handleResize);
    this.gridCtx.canvas.remove();
    this.inkCtx.canvas.remove();
    if (this.wasStatic && this.host.style.position === "relative") {
      this.host.style.position = this.prevPosition;
    }
  }
}
