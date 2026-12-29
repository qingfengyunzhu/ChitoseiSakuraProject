/**
 * TypeScript bridge for the early ES5 Boot-to-Crash Diagnostic Logger in `index.html`,
 * merged with optional Tauri native Rust boot/panic logs when running as Desktop/Android APK.
 */

interface ChitoseiBootBridge {
  log: (level: "INFO" | "WARN" | "ERROR", tag: string, msg: unknown) => void;
  buildReport: (extraNative?: string) => string;
  showOverlay: (title?: string, detail?: string, extraNative?: string) => void;
  downloadText: (text: string) => void;
  markReady: () => void;
}

declare global {
  interface Window {
    __CHITOSEI_BOOT__?: ChitoseiBootBridge;
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }
}

export function bootLog(
  tag: string,
  msg: unknown,
  level: "INFO" | "WARN" | "ERROR" = "INFO",
): void {
  window.__CHITOSEI_BOOT__?.log(level, tag, msg);
}

export function markBootReady(): void {
  window.__CHITOSEI_BOOT__?.markReady();
}

export async function fetchNativeBootLog(): Promise<string> {
  try {
    const invoke = window.__TAURI_INTERNALS__?.invoke;
    if (typeof invoke === "function") {
      const res = await invoke("get_native_boot_log");
      if (typeof res === "string" && res.trim()) return res;
    }
  } catch {
    // ignore on pure web browser
  }
  return "";
}

export async function openBootDiagnosticsOverlay(
  title = "启动与运行诊断日志",
  detail = "",
): Promise<void> {
  const nativeLog = await fetchNativeBootLog();
  if (window.__CHITOSEI_BOOT__) {
    window.__CHITOSEI_BOOT__.showOverlay(title, detail, nativeLog);
  }
}
