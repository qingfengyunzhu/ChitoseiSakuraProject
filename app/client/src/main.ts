import "./style.css";
import "./bbs/bbs.css";
import "./portal/portal.css";
import "./phone/phone.css";
import "./themes/sakuraCollegium.css";

import {
  fetchBandChartDetail,
  fetchCassetteTapeDetail,
  getSavedToken,
  logoutSession,
} from "./api";
import { fetchPhotoWall } from "./bbs/api";
import {
  CampusFloorplanSurface,
  CampusFullMapOverlay,
  CampusMinimap,
} from "./campus/campusMap";
import { CampusDecorEditor } from "./campus/decorEditor";
import { getRoomKey } from "./campus/decorManager";
import {
  CassetteEventPlayer,
  openBookGuestbookModal,
  openCassetteRecorderModal,
  openGomokuModal,
  openMuseumArchiveModal,
  openWeatherTerminalModal,
  type BookGuestbookController,
  type CassetteRecorderModalController,
  type GomokuModalController,
} from "./campus/decorModals";
import {
  openInstrumentModal,
  sharedInstrumentSynth,
  type InstrumentModalController,
} from "./campus/instrumentModal";
import type { CampusInteractSpot } from "./campus/interactables";
import {
  openBlackboardModal,
  openPhotoWallModal,
  openRadioModal,
} from "./campus/phase3Modals";
import { PhotoCameraOverlay } from "./campus/photoOverlay";
import { CampusRadioEngine } from "./campus/radio";
import { CampusWorld, type NearbyPeerInfo } from "./campus/world";
import { CampusSocket } from "./net/socket";
import { CharacterPhoneOverlay } from "./phone/phoneOverlay";
import type {
  BandLobbyState,
  CampusMeta,
  PairEmoteInvite,
  PairEmoteType,
  PlayerSnapshot,
  RoomMeta,
  TapePlaybackState,
  UserProfile,
} from "./types";
import { FloatingEmoteWheel } from "./ui/emoteWheel";
import { getJstTimeParts } from "./ui/jstClock";
import { bootLog, markBootReady, openBootDiagnosticsOverlay } from "./ui/bootDiagnostics";
import { renderMinimalLogin } from "./ui/loginView";
import { initThemeSystem } from "./ui/themeManager";

bootLog("main", "main.ts module evaluated");
const appEl = document.getElementById("app")!;

initThemeSystem();
bootLog("main", "theme system initialized");

// Request landscape orientation on touch/mobile devices (Android APK also locks sensorLandscape natively)
if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
  const tryLockLandscape = () => {
    const ori = (screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }).orientation;
    ori?.lock?.("landscape").catch(() => {});
  };
  tryLockLandscape();
  window.addEventListener("pointerdown", tryLockLandscape, { once: true, passive: true });
}

let currentUser: UserProfile | null = null;
let world: CampusWorld | null = null;
let socket: CampusSocket | null = null;
let radioEngine: CampusRadioEngine | null = null;
let minimap: CampusMinimap | null = null;
let fullMap: CampusFullMapOverlay | null = null;
let decorEditor: CampusDecorEditor | null = null;
let emoteWheel: FloatingEmoteWheel | null = null;
let jstClockTimer: number | null = null;
let globalKeyCleanup: (() => void) | null = null;

function cleanupWorld(): void {
  globalKeyCleanup?.();
  globalKeyCleanup = null;
  if (jstClockTimer !== null) {
    clearInterval(jstClockTimer);
    jstClockTimer = null;
  }
  minimap?.dispose();
  minimap = null;
  decorEditor?.forceCloseWithoutSave();
  decorEditor = null;
  fullMap?.close();
  fullMap = null;
  emoteWheel?.dispose();
  emoteWheel = null;
  socket?.close();
  socket = null;
  world?.dispose();
  world = null;
  radioEngine?.dispose();
  radioEngine = null;
}

const PAIR_EMOTE_LABELS: Record<PairEmoteType, string> = {
  highfive: "击掌",
  heart_pose: "比心合影",
  think_together: "一起思考",
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ============================================================================
// 1. Minimalist Client Login Screen (auto-fills remembered account, waits for confirm)
// ============================================================================
function showClientLogin(initialError = ""): void {
  bootLog("login", initialError ? `showClientLogin err=${initialError}` : "showClientLogin mounted");
  cleanupWorld();
  renderMinimalLogin({
    container: appEl,
    mode: "client",
    initialError,
    onSuccess: async (user) => {
      bootLog("login", `login success qq=${user.qq} boundChar=${user.boundCharId || "none"}`);
      currentUser = user;
      if (!currentUser.boundCharId) {
        showUnassignedNotice();
        return;
      }
      await enterCampusWorld();
    },
  });
  markBootReady();
}

function showUnassignedNotice(): void {
  cleanupWorld();
  appEl.innerHTML = `
    <div class="min-login-page">
      <div class="ml-block ml-block-a" aria-hidden="true"></div>
      <div class="ml-block ml-block-b" aria-hidden="true"></div>
      <div class="ml-frame">
        <div class="ml-panel" style="text-align:center;">
          <div style="font-size:15px; font-weight:700; margin-bottom:10px;">账号尚未分配角色</div>
          <div style="font-size:13px; color:var(--muted-foreground); margin-bottom:20px;">
            请联系管理员为账号 ${escapeHtml(currentUser?.qq || "")} 预分配角色后再进入校园。
          </div>
          <button id="unassigned-back" class="ml-submit" type="button">返回登录</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById("unassigned-back")!.onclick = () => showClientLogin();
}

// ============================================================================
// 2. First-Person 3D Campus World + Clean Flat Realistic HUD
// ============================================================================
async function enterCampusWorld(): Promise<void> {
  cleanupWorld();
  const token = getSavedToken();
  if (!token || !currentUser) {
    showClientLogin();
    return;
  }

  const initialJst = getJstTimeParts();

  appEl.innerHTML = `
    <div class="world-root">
      <canvas id="world-canvas" class="world-canvas"></canvas>
      <div id="nameplate-layer" class="nameplate-layer"></div>
      <div id="fp-crosshair" class="fp-crosshair"></div>

      <div id="toast-banner" class="toast-banner"><span id="toast-text"></span></div>
      <div id="pair-invite-banner" class="pair-invite-banner hidden"></div>
      <div id="interact-stack" class="interact-prompt-stack"></div>
      <div id="fullmap-root"></div>
      <div id="decor-root"></div>
      <div id="phone-root"></div>
      <div id="photo-root"></div>
      <div id="p3-modal-root"></div>

      <!-- Pure Black Transition Loading Screen -->
      <div id="loading-overlay" class="black-loading-screen">
        <div class="black-loading-inner">
          <div class="black-spinner"></div>
          <div id="loading-text" class="black-loading-text">加载中</div>
        </div>
      </div>

      <!-- Minimal Realistic Game HUD -->
      <div id="main-hud" class="hud">
        <!-- Top-Left: Exit (ESC) + Skeuomorphic Phone Icon (TAB) -->
        <div class="hud-tl-group">
          <button id="btn-exit-game" class="hud-tl-btn" type="button" title="退出 [ESC]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
            <span class="hud-key-cap">ESC</span>
          </button>

          <button id="btn-open-phone" class="hud-phone-icon-btn" type="button" title="手机 [TAB]">
            <span id="hud-phone-bbs-dot" class="hud-phone-red-dot" hidden></span>
            <span class="phone-skeuo">
              <span class="phone-skeuo-notch"></span>
              <span class="phone-skeuo-screen">
                <span class="phone-skeuo-dot"></span>
                <span class="phone-skeuo-dot"></span>
                <span class="phone-skeuo-dot"></span>
                <span class="phone-skeuo-dot"></span>
              </span>
              <span class="phone-skeuo-bar"></span>
            </span>
            <span class="hud-key-cap">TAB</span>
          </button>
        </div>

        <!-- Top-Center: Real-Time UTC+9 (JST) Clock -->
        <div class="hud-jst-clock" id="hud-jst-clock">${initialJst.hudText}</div>

        <!-- Top-Right: Live Minimap (click or press M for full 2D/3D map) -->
        <div class="hud-minimap-wrap" id="hud-minimap-wrap" title="地图 [M]">
          <canvas id="hud-minimap-canvas" class="hud-minimap-canvas"></canvas>
          <span class="hud-minimap-key">M</span>
        </div>

        <!-- Right-Center: Floating Orb Emote / Action Wheel -->
        <div id="hud-emote-wheel" class="hud-emote-wheel-anchor"></div>

        <!-- Bottom-Left: Minimal Chat Box + Auto-Hiding Short Channel -->
        <div class="hud-chat-wrap" id="hud-chat-wrap">
          <div id="chat-channel" class="hud-panel chat-channel">
            <div id="chat-log" class="chat-log"></div>
          </div>
          <form id="chat-form" class="hud-panel chat-input-bar">
            <input id="chat-input" class="input" type="text" maxlength="120" placeholder="按 T 输入消息..." />
            <button id="chat-expand-btn" class="chat-expand-btn" type="button" title="完整聊天频道 [Ctrl+T]">⌃</button>
          </form>
        </div>

        <!-- Full Chat Channel Panel (Ctrl+T) -->
        <div id="chat-full-panel" class="hud-panel chat-full-panel hidden">
          <div class="chat-full-head">
            <span class="chat-full-title">聊天频道</span>
            <button id="chat-full-close" class="chat-full-close" type="button" title="关闭 [Ctrl+T / ESC]">✕</button>
          </div>
          <div id="chat-full-log" class="chat-full-log"></div>
          <form id="chat-full-form" class="chat-full-form">
            <input id="chat-full-input" class="input" type="text" maxlength="120" placeholder="输入消息..." />
            <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">发送</button>
          </form>
        </div>

        <!-- Bottom-Right: Mobile Virtual Controls (Touch / Small Screens) -->
        <div class="mobile-controls" id="mobile-controls">
          <div class="mobile-dpad">
            <button type="button" class="m-pad-btn m-up" data-vkey="KeyW">▲</button>
            <button type="button" class="m-pad-btn m-left" data-vkey="KeyA">◀</button>
            <button type="button" class="m-pad-btn m-down" data-vkey="KeyS">▼</button>
            <button type="button" class="m-pad-btn m-right" data-vkey="KeyD">▶</button>
          </div>
          <button type="button" class="m-jump-btn" data-vkey="Space">跳</button>
        </div>
      </div>

      <!-- Clean Minimal Exit Confirm Dialog -->
      <div id="exit-modal" class="modal-backdrop hidden">
        <div class="exit-dialog">
          <div class="exit-dialog-title">要离开校园吗？</div>
          <div class="exit-dialog-actions">
            <button id="exit-cancel" class="btn btn-ghost" type="button">取消</button>
            <button id="exit-confirm" class="btn btn-primary" style="width:auto;" type="button">确定</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = document.getElementById("world-canvas") as HTMLCanvasElement;
  const nameplateLayer = document.getElementById("nameplate-layer")!;
  const mainHudEl = document.getElementById("main-hud")!;
  const crosshairEl = document.getElementById("fp-crosshair")!;
  const fullMapRoot = document.getElementById("fullmap-root")!;
  const decorRoot = document.getElementById("decor-root")!;
  const phoneRoot = document.getElementById("phone-root")!;
  const photoRoot = document.getElementById("photo-root")!;
  const p3ModalRoot = document.getElementById("p3-modal-root")!;
  const interactStackEl = document.getElementById("interact-stack")!;
  const pairBannerEl = document.getElementById("pair-invite-banner")!;
  const loadingOverlay = document.getElementById("loading-overlay")!;
  const loadingText = document.getElementById("loading-text")!;
  const toastEl = document.getElementById("toast-banner")!;
  const toastTextEl = document.getElementById("toast-text")!;
  const jstClockEl = document.getElementById("hud-jst-clock")!;
  const minimapWrap = document.getElementById("hud-minimap-wrap")!;
  const minimapCanvas = document.getElementById("hud-minimap-canvas") as HTMLCanvasElement;
  const emoteWheelRoot = document.getElementById("hud-emote-wheel")!;
  const chatChannelEl = document.getElementById("chat-channel")!;
  const chatLog = document.getElementById("chat-log")!;
  const chatForm = document.getElementById("chat-form") as HTMLFormElement;
  const chatInput = document.getElementById("chat-input") as HTMLInputElement;
  const chatExpandBtn = document.getElementById("chat-expand-btn")!;
  const chatFullPanel = document.getElementById("chat-full-panel")!;
  const chatFullLog = document.getElementById("chat-full-log")!;
  const chatFullForm = document.getElementById("chat-full-form") as HTMLFormElement;
  const chatFullInput = document.getElementById("chat-full-input") as HTMLInputElement;
  const chatFullClose = document.getElementById("chat-full-close")!;
  const exitModal = document.getElementById("exit-modal")!;

  // Sync JST clock every second
  jstClockTimer = window.setInterval(() => {
    jstClockEl.textContent = getJstTimeParts().hudText;
  }, 1000);

  let toastTimer: number | null = null;
  const showToast = (msg: string, ms = 2200) => {
    toastTextEl.textContent = msg;
    toastEl.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
  };

  let chatFullOpen = false;
  let chatHideTimer: number | null = null;
  let chatInputFocused = false;

  const scheduleChatChannelHide = (ms = 5000) => {
    if (chatHideTimer !== null) clearTimeout(chatHideTimer);
    chatHideTimer = window.setTimeout(() => {
      chatHideTimer = null;
      if (!chatInputFocused && !chatFullOpen) {
        chatChannelEl.classList.remove("visible");
      }
    }, ms);
  };

  const revealChatChannel = (autoHide = true) => {
    if (chatFullOpen) return;
    chatChannelEl.classList.add("visible");
    chatLog.scrollTop = chatLog.scrollHeight;
    if (autoHide) {
      scheduleChatChannelHide(5000);
    } else if (chatHideTimer !== null) {
      clearTimeout(chatHideTimer);
      chatHideTimer = null;
    }
  };

  const setChatFullOpen = (open: boolean) => {
    chatFullOpen = open;
    chatFullPanel.classList.toggle("hidden", !open);
    world?.setModalOpen(open);
    if (open) {
      world?.releasePointerLock();
      chatChannelEl.classList.remove("visible");
      if (chatHideTimer !== null) {
        clearTimeout(chatHideTimer);
        chatHideTimer = null;
      }
      chatFullLog.scrollTop = chatFullLog.scrollHeight;
      chatFullInput.focus();
    } else {
      chatFullInput.blur();
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
  };

  chatExpandBtn.onclick = () => setChatFullOpen(!chatFullOpen);
  chatFullClose.onclick = () => setChatFullOpen(false);

  chatInput.addEventListener("focus", () => {
    chatInputFocused = true;
    world?.releasePointerLock();
    if (chatLog.childElementCount > 0) {
      revealChatChannel(false);
    }
  });
  chatInput.addEventListener("blur", () => {
    chatInputFocused = false;
    if (chatChannelEl.classList.contains("visible")) {
      scheduleChatChannelHide(5000);
    }
  });

  const appendChat = (who: string, text: string, isSys = false) => {
    const buildLine = () => {
      const line = document.createElement("div");
      line.className = `chat-line ${isSys ? "sys" : ""}`;
      if (isSys) {
        line.textContent = text;
      } else {
        line.innerHTML = `<span class="who">${escapeHtml(who)}:</span>${escapeHtml(text)}`;
      }
      return line;
    };

    chatLog.appendChild(buildLine());
    chatLog.scrollTop = chatLog.scrollHeight;

    chatFullLog.appendChild(buildLine());
    chatFullLog.scrollTop = chatFullLog.scrollHeight;

    if (!chatFullOpen) {
      revealChatChannel(!chatInputFocused);
    }
  };

  let phoneOverlay: CharacterPhoneOverlay | null = null;
  let photoOverlay: PhotoCameraOverlay | null = null;
  let activeGuestbook: BookGuestbookController | null = null;
  let activeGomoku: GomokuModalController | null = null;
  let activeInstrument: InstrumentModalController | null = null;
  let activeCassetteDeck: CassetteRecorderModalController | null = null;
  let activeCassetteRecorderKey = "";
  let activeBandLobby: BandLobbyState | null = null;
  let lastBandStartAtHandled = 0;
  const roomTapeStates = new Map<string, TapePlaybackState>();
  const roomTapePlayers = new Map<string, CassetteEventPlayer>();

  const stopAllRoomTapePlayers = () => {
    for (const p of roomTapePlayers.values()) {
      p.stop();
    }
    roomTapePlayers.clear();
  };
  let inPhotoMode = false;
  let activeModal = false;
  let exitOpen = false;
  let nearbySpot: CampusInteractSpot | null = null;
  let nearbySeatSpot: CampusInteractSpot | null = null;
  let nearbyPeer: NearbyPeerInfo | null = null;
  let currentDecorRoom: RoomMeta | null = null;
  let activePairInvite: PairEmoteInvite | null = null;
  let justUnlockedPointerAt = 0;

  radioEngine = new CampusRadioEngine();
  radioEngine.setListeners({
    onTrackEnded: (index, trackId) => {
      socket?.sendRadioAction({ action: "ended", index, trackId });
    },
    onDurationDiscovered: (trackId, durationSec) => {
      socket?.sendRadioDuration(trackId, durationSec);
    },
  });

  const setExitModalOpen = (open: boolean) => {
    exitOpen = open;
    exitModal.classList.toggle("hidden", !open);
    world?.setModalOpen(open);
    if (open) world?.releasePointerLock();
  };

  document.getElementById("btn-exit-game")!.onclick = () => setExitModalOpen(true);
  document.getElementById("exit-cancel")!.onclick = () => setExitModalOpen(false);
  document.getElementById("exit-confirm")!.onclick = async () => {
    setExitModalOpen(false);
    stopAllRoomTapePlayers();
    activeCassetteDeck?.close();
    await logoutSession();
    showClientLogin();
  };

  const refreshPhotoWallFromServer = async () => {
    try {
      const res = await fetchPhotoWall();
      await world?.updatePhotoWall(res.photos);
      return res.photos;
    } catch {
      return world?.getPhotoWallEntries() || [];
    }
  };

  const openRadioConsole = () => {
    if (!radioEngine || activeModal) return;
    radioEngine.unlockAudio();
    activeModal = true;
    world?.setModalOpen(true);
    openRadioModal({
      rootEl: p3ModalRoot,
      radioEngine,
      isAdmin: currentUser?.role === "admin",
      onAction: (payload) => socket?.sendRadioAction(payload),
      onToast: (msg) => showToast(msg, 2400),
      onClose: () => {
        activeModal = false;
        world?.setModalOpen(false);
      },
    });
  };

  const triggerNearbySpot = () => {
    if (!world || activeModal || !nearbySpot) return;
    const spot = nearbySpot;

    if (spot.kind === "door" && spot.doorId) {
      const nextOpen = !world.isDoorOpen(spot.doorId);
      world.setDoorOpen(spot.doorId, nextOpen, true);
      socket?.sendDoorToggle(spot.doorId, nextOpen);
      return;
    }
    if (spot.kind === "radio") {
      openRadioConsole();
      return;
    }
    if (spot.kind === "weather_terminal") {
      activeModal = true;
      world.setModalOpen(true);
      openWeatherTerminalModal({
        rootEl: p3ModalRoot,
        onWeatherRefreshed: (st) => {
          world?.setWeather(st.weather, st.cloudCover);
        },
        onClose: () => {
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "blackboard" && spot.roomId) {
      const board = world.getBlackboard(spot.roomId);
      if (!board) return;
      activeModal = true;
      world.setModalOpen(true);
      openBlackboardModal({
        rootEl: p3ModalRoot,
        board,
        onSave: (roomId, text, strokes) => {
          socket?.sendBlackboardUpdate(roomId, text, strokes);
          showToast("黑板留言已保存", 1800);
        },
        onClose: () => {
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "photo_wall") {
      activeModal = true;
      world.setModalOpen(true);
      openPhotoWallModal({
        rootEl: p3ModalRoot,
        entries: world.getPhotoWallEntries(),
        onRefresh: refreshPhotoWallFromServer,
        onOpenBbs: () => phoneOverlay?.open("bbs"),
        onClose: () => {
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "pc_bbs") {
      phoneOverlay?.open("bbs");
      return;
    }
    if (spot.kind === "archive_shelf") {
      activeModal = true;
      world.setModalOpen(true);
      openMuseumArchiveModal({
        rootEl: p3ModalRoot,
        onToast: (msg, ms) => showToast(msg, ms || 2200),
        onClose: () => {
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "book_guestbook") {
      const roomKey = spot.roomKey || spot.roomId || "room";
      const bookKey = `${roomKey}:${spot.itemId || spot.id}`;
      activeModal = true;
      world.setModalOpen(true);
      activeGuestbook = openBookGuestbookModal({
        rootEl: p3ModalRoot,
        bookKey,
        roomKey,
        roomName: spot.roomId || roomKey,
        onToast: (msg, ms) => showToast(msg, ms || 2200),
        onClose: () => {
          activeGuestbook = null;
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "gomoku") {
      const roomKey = spot.roomKey || spot.roomId || "room";
      const boardKey = `${roomKey}:${spot.itemId || spot.id}`;
      activeModal = true;
      world.setModalOpen(true);
      activeGomoku = openGomokuModal({
        rootEl: p3ModalRoot,
        boardKey,
        roomName: spot.roomId || roomKey,
        myQq: currentUser?.qq || "",
        onJoinOnline: (bk) => socket?.sendGomokuJoin(bk),
        onSeatOnline: (bk, color) => socket?.sendGomokuSeat(bk, color),
        onMoveOnline: (bk, cell) => socket?.sendGomokuMove(bk, cell),
        onResetOnline: (bk) => socket?.sendGomokuReset(bk),
        onLeaveOnline: (bk) => socket?.sendGomokuLeave(bk),
        onClose: () => {
          activeGomoku = null;
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (spot.kind === "cassette_recorder") {
      const roomKey = spot.roomKey || spot.roomId || "room";
      const recorderKey = `${roomKey}:${spot.itemId || spot.id}`;
      activeModal = true;
      world.setModalOpen(true);
      activeCassetteRecorderKey = recorderKey;
      activeCassetteDeck = openCassetteRecorderModal({
        rootEl: p3ModalRoot,
        recorderKey,
        roomKey,
        roomName: spot.roomId || roomKey,
        myQq: currentUser?.qq || "",
        activeTapeState: roomTapeStates.get(recorderKey) || null,
        onTapeControl: (payload) => socket?.sendTapeControl(payload),
        onToast: (msg, ms) => showToast(msg, ms || 2200),
        onClose: () => {
          activeCassetteDeck = null;
          activeCassetteRecorderKey = "";
          activeModal = false;
          world?.setModalOpen(false);
        },
      });
      return;
    }
    if (
      spot.kind === "instrument_piano" ||
      spot.kind === "instrument_guitar" ||
      spot.kind === "instrument_drum" ||
      spot.kind === "instrument_bass" ||
      spot.kind === "instrument_trumpet" ||
      spot.kind === "instrument_violin"
    ) {
      const instKind =
        spot.kind === "instrument_piano"
          ? "piano"
          : spot.kind === "instrument_guitar"
            ? "guitar"
            : spot.kind === "instrument_drum"
              ? "drum"
              : spot.kind === "instrument_bass"
                ? "bass"
                : spot.kind === "instrument_trumpet"
                  ? "trumpet"
                  : "violin";
      const roomKey = spot.roomKey || spot.roomId || "room";
      const itemId = spot.itemId || spot.id;
      const icon =
        instKind === "piano"
          ? "♪"
          : instKind === "guitar" || instKind === "bass"
            ? "♫"
            : instKind === "violin"
              ? "𝄞"
              : "♩";

      activeModal = true;
      mainHudEl.style.display = "none";
      crosshairEl.style.display = "none";
      interactStackEl.style.display = "none";
      world.enterInstrumentPerformance(instKind, roomKey, itemId);
      socket?.sendInstrumentState(instKind, roomKey, itemId);

      activeInstrument = openInstrumentModal({
        rootEl: p3ModalRoot,
        instrument: instKind,
        roomName: spot.roomId || roomKey,
        roomKey,
        onPlayNote: (inst, noteId, freq) => {
          if (currentUser?.qq) {
            world?.pulsePlayerInstrument(currentUser.qq, icon);
          }
          socket?.sendInstrumentNote(inst, noteId, freq);
        },
        onToast: (msg, ms) => showToast(msg, ms || 2400),
        onClose: () => {
          activeInstrument = null;
          activeModal = false;
          world?.exitInstrumentPerformance();
          socket?.sendInstrumentState(null, roomKey, itemId);
          mainHudEl.style.display = "";
          crosshairEl.style.display = "";
          interactStackEl.style.display = "";
          renderInteractPrompts();
        },
      });
    }
  };

  const triggerDecorateCurrentRoom = () => {
    if (!world || !currentDecorRoom || activeModal || decorEditor?.opened) return;
    if (world.isPlayerSeated()) {
      world.standUp();
    }
    const rk = getRoomKey(currentDecorRoom);
    const lock = world.getDecorManager()?.getRoomLock(rk);
    if (lock && lock.qq !== currentUser?.qq) {
      showToast(`${lock.nickname} 正在装修「${currentDecorRoom.name}」，请等待完成`, 2400);
      return;
    }
    socket?.sendDecorLockRequest(rk);
  };

  const triggerNearbySeatSpot = () => {
    if (!world || activeModal) return;
    if (world.isPlayerSeated()) {
      world.standUp();
      return;
    }
    if (nearbySeatSpot) {
      world.sitAtSpot(nearbySeatSpot);
    }
  };

  const triggerPairInviteWithNearby = () => {
    if (!nearbyPeer) return;
    if (nearbyPeer.isNpc) {
      world?.playPairEmoteWithNpc(nearbyPeer.qq, "heart_pose");
      return;
    }
    socket?.sendPairInvite(nearbyPeer.qq, "highfive");
    showToast(`已向 ${nearbyPeer.nickname} 发起互动`);
  };

  const renderInteractPrompts = () => {
    interactStackEl.innerHTML = "";
    if (nearbySpot) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "interact-pill";
      btn.innerHTML = `<span class="interact-key">E</span><span>${escapeHtml(nearbySpot.label)}</span>`;
      btn.onclick = () => triggerNearbySpot();
      interactStackEl.appendChild(btn);
    } else if (nearbyPeer?.isNpc) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "interact-pill";
      btn.innerHTML = `<span class="interact-key">E</span><span>和「${escapeHtml(nearbyPeer.nickname)}」打招呼</span>`;
      btn.onclick = () => world?.interactWithNpc(nearbyPeer!.qq);
      interactStackEl.appendChild(btn);
    }
    if (nearbySeatSpot) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "interact-pill";
      btn.innerHTML = `<span class="interact-key">R</span><span>${escapeHtml(nearbySeatSpot.label)}</span>`;
      btn.onclick = () => triggerNearbySeatSpot();
      interactStackEl.appendChild(btn);
    }
    if (currentDecorRoom && !decorEditor?.opened) {
      const rk = getRoomKey(currentDecorRoom);
      const lock = world?.getDecorManager()?.getRoomLock(rk);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "interact-pill";
      if (lock && lock.qq !== currentUser?.qq) {
        btn.innerHTML = `<span class="interact-key">F</span><span>${escapeHtml(lock.nickname)} 正在装修中</span>`;
      } else {
        btn.innerHTML = `<span class="interact-key">F</span><span>装修「${escapeHtml(currentDecorRoom.name)}」</span>`;
      }
      btn.onclick = () => triggerDecorateCurrentRoom();
      interactStackEl.appendChild(btn);
    }
    if (nearbyPeer) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "interact-pill";
      btn.innerHTML = `<span class="interact-key">G</span><span>${escapeHtml(nearbyPeer.nickname)} · ${nearbyPeer.isNpc ? "合影互动" : "互动"}</span>`;
      btn.onclick = () => triggerPairInviteWithNearby();
      interactStackEl.appendChild(btn);
    }
  };

  const renderPairInviteBanner = () => {
    if (!activePairInvite) {
      pairBannerEl.classList.add("hidden");
      pairBannerEl.innerHTML = "";
      return;
    }
    const inv = activePairInvite;
    pairBannerEl.classList.remove("hidden");
    pairBannerEl.innerHTML = `
      <span style="font-size:13px; font-weight:600;">${escapeHtml(inv.fromNickname)} · ${PAIR_EMOTE_LABELS[inv.emote]}</span>
      <button id="pair-accept" class="btn btn-primary btn-sm" style="width:auto;">接受 [Y]</button>
      <button id="pair-decline" class="btn btn-ghost btn-sm">取消 [N]</button>
    `;
    document.getElementById("pair-accept")!.onclick = () => {
      socket?.sendPairRespond(inv.inviteId, true);
      activePairInvite = null;
      renderPairInviteBanner();
    };
    document.getElementById("pair-decline")!.onclick = () => {
      socket?.sendPairRespond(inv.inviteId, false);
      activePairInvite = null;
      renderPairInviteBanner();
    };
  };

  const openCameraMode = () => {
    if (!world || !photoOverlay || inPhotoMode) return;
    phoneOverlay?.close();
    decorEditor?.forceCloseWithoutSave();
    fullMap?.close();
    inPhotoMode = true;
    mainHudEl.style.display = "none";
    crosshairEl.style.display = "none";
    photoOverlay.open("rear");
  };

  // Floating Emote & Action Wheel (one-shot + auto-revert + cooldown + head sticker)
  emoteWheel = new FloatingEmoteWheel({
    container: emoteWheelRoot,
    cooldownMs: 4500,
    onTriggerExpression: (expr, sticker) => {
      world?.playTimedExpression(expr, sticker, 3400);
      socket?.sendEmote(expr, sticker);
    },
    onTriggerAction: (action) => {
      world?.playTimedAction(action, 2600);
    },
  });

  // Mobile Virtual D-Pad & Jump bindings
  document.querySelectorAll<HTMLButtonElement>("[data-vkey]").forEach((btn) => {
    const code = btn.dataset.vkey!;
    const press = (e: Event) => {
      e.preventDefault();
      btn.classList.add("pressed");
      world?.setVirtualKey(code, true);
    };
    const release = (e: Event) => {
      e.preventDefault();
      btn.classList.remove("pressed");
      world?.setVirtualKey(code, false);
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointerleave", release);
    btn.addEventListener("pointercancel", release);
  });

  document.getElementById("btn-open-phone")!.onclick = () => {
    decorEditor?.forceCloseWithoutSave();
    fullMap?.close();
    phoneOverlay?.toggle();
  };
  minimapWrap.onclick = () => {
    phoneOverlay?.close();
    fullMap?.toggle();
  };

  const onGlobalKey = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName.toLowerCase();
    const typing = activeTag === "input" || activeTag === "textarea" || activeTag === "select";

    // Ctrl+T toggles Full Chat Channel view (works even when chat input is focused)
    if (
      e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      (e.key === "t" || e.key === "T") &&
      !inPhotoMode &&
      !activeModal &&
      !exitOpen &&
      !phoneOverlay?.opened &&
      !fullMap?.opened
    ) {
      e.preventDefault();
      e.stopPropagation();
      setChatFullOpen(!chatFullOpen);
      return;
    }

    if (decorEditor?.opened) return;

    if (e.key === "Tab" && !inPhotoMode && !activeModal && !exitOpen) {
      e.preventDefault();
      if (chatFullOpen) setChatFullOpen(false);
      emoteWheel?.close();
      decorEditor?.forceCloseWithoutSave();
      fullMap?.close();
      phoneOverlay?.toggle();
      return;
    }

    if (e.key === "Escape") {
      if (exitOpen) {
        e.preventDefault();
        setExitModalOpen(false);
        return;
      }
      if (chatFullOpen) {
        e.preventDefault();
        setChatFullOpen(false);
        return;
      }
      if (document.activeElement === chatInput) {
        e.preventDefault();
        chatInput.blur();
        return;
      }
      if (fullMap?.opened) {
        e.preventDefault();
        fullMap.close();
        (document.activeElement as HTMLElement | null)?.blur?.();
        return;
      }
      if (phoneOverlay?.opened) {
        e.preventDefault();
        phoneOverlay.handleEscape();
        (document.activeElement as HTMLElement | null)?.blur?.();
        return;
      }
      if (emoteWheel?.opened) {
        e.preventDefault();
        emoteWheel.close();
        return;
      }
      if (!inPhotoMode && !activeModal && !typing) {
        // If pointer lock was just released by this ESC press, don't immediately pop exit dialog
        if (Date.now() - justUnlockedPointerAt > 250) {
          e.preventDefault();
          setExitModalOpen(true);
        }
      }
      return;
    }

    // Phone home shortcuts 1-7
    if (phoneOverlay?.opened) {
      if (!typing && ["1", "2", "3", "4", "5", "6", "7"].includes(e.key)) {
        if (phoneOverlay.handleNumberKey(Number(e.key))) {
          e.preventDefault();
        }
      }
      return;
    }

    if (chatFullOpen) return;

    if ((e.key === "m" || e.key === "M") && !typing && !inPhotoMode && !activeModal && !exitOpen) {
      e.preventDefault();
      emoteWheel?.close();
      fullMap?.toggle();
      return;
    }

    if (fullMap?.opened || inPhotoMode || activeModal || exitOpen) return;

    // Emote / Action wheel shortcuts: C toggles wheel, Shift switches expr/action, 1-5 or Enter trigger
    if (!typing && (e.key === "c" || e.key === "C") && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      emoteWheel?.toggle();
      return;
    }
    if (!typing && emoteWheel?.opened) {
      if (e.key === "Shift" && !e.repeat) {
        e.preventDefault();
        emoteWheel.toggleMode();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        emoteWheel.triggerSelected();
        return;
      }
      if (["1", "2", "3", "4", "5"].includes(e.key)) {
        if (emoteWheel.triggerByNumber(Number(e.key))) {
          e.preventDefault();
          return;
        }
      }
    }

    if ((e.key === "e" || e.key === "E") && !e.repeat && !typing && (nearbySpot || nearbyPeer?.isNpc)) {
      e.preventDefault();
      if (nearbySpot) triggerNearbySpot();
      else if (nearbyPeer?.isNpc) world?.interactWithNpc(nearbyPeer.qq);
      return;
    }
    if ((e.key === "r" || e.key === "R") && !e.repeat && !typing && (nearbySeatSpot || world?.isPlayerSeated())) {
      e.preventDefault();
      triggerNearbySeatSpot();
      return;
    }
    if ((e.key === "f" || e.key === "F") && !e.repeat && !typing && currentDecorRoom) {
      e.preventDefault();
      triggerDecorateCurrentRoom();
      return;
    }
    if ((e.key === "g" || e.key === "G") && !e.repeat && !typing && nearbyPeer) {
      e.preventDefault();
      triggerPairInviteWithNearby();
      return;
    }
    if (activePairInvite && !typing) {
      if (e.key === "y" || e.key === "Y") {
        socket?.sendPairRespond(activePairInvite.inviteId, true);
        activePairInvite = null;
        renderPairInviteBanner();
        return;
      }
      if (e.key === "n" || e.key === "N") {
        socket?.sendPairRespond(activePairInvite.inviteId, false);
        activePairInvite = null;
        renderPairInviteBanner();
        return;
      }
    }
    if (
      !typing &&
      ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.altKey && !e.metaKey || e.key === "Enter")
    ) {
      e.preventDefault();
      emoteWheel?.close();
      world?.releasePointerLock();
      chatInput.focus();
    }
  };
  window.addEventListener("keydown", onGlobalKey);
  globalKeyCleanup = () => {
    window.removeEventListener("keydown", onGlobalKey);
    if (chatHideTimer !== null) {
      clearTimeout(chatHideTimer);
      chatHideTimer = null;
    }
  };

  chatForm.onsubmit = (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) {
      chatInput.blur();
      return;
    }
    socket?.sendChat(text);
    chatInput.value = "";
    chatInput.blur();
    revealChatChannel(true);
  };

  chatFullForm.onsubmit = (e) => {
    e.preventDefault();
    const text = chatFullInput.value.trim();
    if (!text) return;
    socket?.sendChat(text);
    chatFullInput.value = "";
  };

  // Initialize First-Person 3D Campus World
  world = new CampusWorld(canvas, nameplateLayer, {
    onZoneChange: () => {
      // Minimal HUD: zone is visible directly on minimap
    },
    onLockedNotice: (reason) => {
      showToast(reason, 2000);
    },
    onLocalStateEmit: (pos, rotY, action, expr) => {
      socket?.sendState(pos, rotY, action, expr);
    },
    onNearbyInteractChange: (spot) => {
      nearbySpot = spot;
      renderInteractPrompts();
    },
    onNearbySeatChange: (spot) => {
      nearbySeatSpot = spot;
      renderInteractPrompts();
    },
    onNearbyPeerChange: (peer) => {
      nearbyPeer = peer;
      renderInteractPrompts();
    },
    onDecoratableRoomChange: (room) => {
      currentDecorRoom = room;
      renderInteractPrompts();
    },
    onPointerLockChange: (locked) => {
      if (!locked) {
        justUnlockedPointerAt = Date.now();
      }
    },
    onLoadProgress: (text) => {
      loadingText.textContent = text;
      bootLog("campus", text);
    },
    onReady: (meta: CampusMeta) => {
      // Build Minimap + Full Map (2D/3D)
      const surface = new CampusFloorplanSurface(meta);
      minimap = new CampusMinimap(minimapCanvas, surface, world!);
      fullMap = new CampusFullMapOverlay({
        rootEl: fullMapRoot,
        surface,
        world: world!,
        onTeleport: (pos, label) => {
          world?.teleportTo(pos);
          showToast(label, 1400);
        },
        onVisibilityChange: (open) => {
          mainHudEl.style.display = open ? "none" : "";
          crosshairEl.style.display = open ? "none" : "";
        },
      });

      // Smooth fade-out from black loading screen
      loadingOverlay.classList.add("fade-out");
      window.setTimeout(() => loadingOverlay.classList.add("hidden"), 380);
      refreshPhotoWallFromServer();
    },
  });

  try {
    bootLog("campus", "loading 3D campus GLB and lightmaps");
    await world.loadCampus();
    bootLog("campus", "3D campus ready");
  } catch (err: any) {
    const msg = err?.stack || err?.message || String(err);
    bootLog("campus", msg, "ERROR");
    loadingText.textContent = `加载失败：${err?.message || err}`;
    void openBootDiagnosticsOverlay("3D 校园加载失败", String(err?.message || err));
    return;
  }

  const dm = world.getDecorManager();
  if (dm) {
    decorEditor = new CampusDecorEditor(decorRoot, dm, {
      getCamera: () => world!.getCamera(),
      getCanvas: () => world!.getCanvas(),
      enterDecorView: (grid) => {
        phoneOverlay?.close();
        fullMap?.close();
        emoteWheel?.close();
        mainHudEl.style.display = "none";
        crosshairEl.style.display = "none";
        interactStackEl.style.display = "none";
        world!.enterDecorView(grid);
      },
      exitDecorView: () => {
        world!.exitDecorView();
        mainHudEl.style.display = "";
        crosshairEl.style.display = "";
        interactStackEl.style.display = "";
        renderInteractPrompts();
      },
      orbitDecorView: (dYaw, dZoom) => world!.orbitDecorView(dYaw, dZoom),
      onSave: (roomKey, floor, roomName, items) => {
        socket?.sendDecorSave(roomKey, floor, roomName, items);
      },
      onExitReleaseLock: (roomKey) => {
        socket?.sendDecorLockRelease(roomKey);
      },
      onToast: (msg, ms) => showToast(msg, ms || 2200),
    });
    world.addSceneHelper(decorEditor.helperGroup);
  }

  photoOverlay = new PhotoCameraOverlay({
    rootEl: photoRoot,
    canvasEl: canvas,
    world,
    onExit: () => {
      inPhotoMode = false;
      mainHudEl.style.display = "";
      crosshairEl.style.display = "";
    },
    onOpenAlbum: () => {
      phoneOverlay?.open("album");
    },
    onToast: (msg) => showToast(msg, 2200),
  });

  phoneOverlay = new CharacterPhoneOverlay({
    rootEl: phoneRoot,
    user: currentUser,
    getHudTelemetry: () => ({
      floor: world?.getLocalPose().floor ?? 1,
      onlineCount: world?.getOnlineCount() ?? 1,
    }),
    getPerfDiagnostics: () => world?.getPerfDiagnostics() ?? null,
    getCurrentRoom: () =>
      currentDecorRoom
        ? { roomKey: getRoomKey(currentDecorRoom), roomName: currentDecorRoom.name }
        : null,
    getBandLobby: () => {
      if (!currentDecorRoom || !activeBandLobby) return null;
      return activeBandLobby.roomKey === getRoomKey(currentDecorRoom) ? activeBandLobby : null;
    },
    onBandAction: (payload) => socket?.sendBandAction(payload),
    onChangeQuality: (quality) => {
      world?.setGraphicsQuality(quality);
    },
    onChangeTargetFps: (fps) => {
      world?.setTargetFps(fps);
    },
    onChangeFov: (fov) => {
      world?.setBaseFov(fov);
    },
    onChangeHeadBob: (enabled) => {
      world?.setHeadBobEnabled(enabled);
    },
    onChangeSfxMuted: (muted) => {
      world?.setSfxMuted(muted);
    },
    onChangeSfxVolume: (vol) => {
      world?.setSfxVolume(vol);
    },
    getRadioAudioState: () => ({
      volume: radioEngine?.getVolume() ?? 0.45,
      muted: radioEngine?.isMuted() ?? false,
    }),
    onChangeRadioMuted: (muted) => {
      radioEngine?.setMuted(muted);
    },
    onChangeRadioVolume: (vol) => {
      radioEngine?.setVolume(vol);
    },
    onOpenCamera: () => openCameraMode(),
    onOpenMap: () => {
      phoneOverlay?.close();
      fullMap?.open("2d");
    },
    onVisibilityChange: (open) => {
      world?.setPhoneOpen(open);
      crosshairEl.style.display = open ? "none" : "";
    },
    onBbsUnreadChange: (cnt) => {
      const dot = document.getElementById("hud-phone-bbs-dot");
      if (dot) dot.hidden = cnt <= 0;
    },
    onToast: (msg) => showToast(msg, 2400),
  });

  socket = new CampusSocket(token, {
    onStatusChange: (connected) => {
      if (!connected) showToast("连接断开，正在重连...");
    },
    onWelcome: (self, peers, extras) => {
      world?.initLocalAndPeers(self, peers);
      for (const bb of extras.blackboards || []) {
        world?.updateBlackboard(bb);
      }
      for (const doorId of extras.openDoors || []) {
        world?.setDoorOpen(doorId, true);
      }
      // Real-time Onagawa (38.5°N, 141.5°E) live weather & astronomical skybox govern weather automatically
      if (extras.radioTracks && extras.radioTracks.length > 0) {
        radioEngine?.setCustomTracks(extras.radioTracks);
      }
      if (extras.radio) {
        radioEngine?.applyServerState(extras.radio);
      }
      if (extras.decorations) {
        world?.getDecorManager()?.loadAllDecorations(extras.decorations);
      }
      if (extras.decorLocks) {
        world?.getDecorManager()?.setAllLocks(extras.decorLocks);
        renderInteractPrompts();
      }
      for (const st of extras.instrumentStates || []) {
        world?.applyPlayerInstrumentState(st.qq, st.instrument, st.roomKey, st.itemId);
      }
      if (extras.npcs) {
        world?.syncNpcs(extras.npcs);
      }
      if (extras.tapeStates) {
        roomTapeStates.clear();
        for (const ts of extras.tapeStates) {
          if (ts.playing) roomTapeStates.set(ts.recorderKey, ts);
        }
      }
      const bbsUnread = extras.bbsUnreadCount || 0;
      const hudDot = document.getElementById("hud-phone-bbs-dot");
      if (hudDot) hudDot.hidden = bbsUnread <= 0;
      phoneOverlay?.setBbsUnreadCount(bbsUnread);
    },
    onPlayerJoin: (player: PlayerSnapshot) => {
      world?.spawnAvatar(player, false);
    },
    onPlayerLeave: (qq: string) => {
      world?.removeAvatar(qq);
    },
    onPlayerState: (update) => {
      world?.applyRemoteState(update);
    },
    onPlayerEmote: (ev) => {
      world?.showPlayerEmote(ev.qq, ev.expr, ev.sticker, 3400);
    },
    onDirectMessage: (msg) => {
      phoneOverlay?.notifyIncomingDm(msg);
      if (msg.fromQq !== currentUser?.qq) {
        showToast(`${msg.fromNickname || "好友"}: ${msg.content.slice(0, 24)}`, 3200);
      }
    },
    onChat: (msg) => {
      world?.showPlayerBubble(msg.qq, msg.text, msg.durationMs);
      appendChat(msg.nickname, msg.text);
    },
    onBlackboardUpdate: (board) => {
      world?.updateBlackboard(board);
    },
    onDoorState: (doorId, open) => {
      world?.setDoorOpen(doorId, open);
    },
    onDecorLockResult: (roomKey, ok, lockedBy) => {
      if (!ok) {
        showToast(`${lockedBy || "其他同学"} 正在装修此房间，请稍候`, 2400);
        return;
      }
      decorEditor?.open(roomKey);
    },
    onDecorLockState: (roomKey, lock) => {
      world?.getDecorManager()?.setRoomLock(roomKey, lock);
      renderInteractPrompts();
    },
    onDecorSaveResult: (_roomKey, ok, error) => {
      if (ok) {
        decorEditor?.markSaved();
      } else if (error) {
        showToast(error, 2600);
      }
    },
    onDecorUpdate: (decoration) => {
      world?.getDecorManager()?.applyRoomDecoration(decoration);
    },
    onGuestbookUpdate: (_bookKey, entry) => {
      activeGuestbook?.pushLiveEntry(entry);
    },
    onGomokuState: (_boardKey, state) => {
      activeGomoku?.applyRemoteState(state);
    },
    onInstrumentState: (ev) => {
      world?.applyPlayerInstrumentState(ev.qq, ev.instrument, ev.roomKey, ev.itemId);
    },
    onInstrumentNote: (ev) => {
      const icon = ev.instrument === "piano" ? "♪" : ev.instrument === "guitar" ? "♫" : "♩";
      const dist = world?.pulsePlayerInstrument(ev.qq, icon) ?? 999;
      sharedInstrumentSynth.playRemoteNote(ev.instrument, ev.noteId, ev.freq, dist);
    },
    onNpcsUpdated: (npcs) => {
      world?.syncNpcs(npcs);
    },
    onBandError: (error) => {
      showToast(error, 2400);
    },
    onBandState: (lobby, roomKey) => {
      const myCurKey = currentDecorRoom ? getRoomKey(currentDecorRoom) : "";
      const myQq = currentUser?.qq || "";
      const mySlot = lobby?.slots.find((s) => s.playerQq === myQq) || null;
      if (myCurKey === roomKey || mySlot) {
        activeBandLobby = lobby;
        phoneOverlay?.notifyBandState(lobby);
      } else if (activeBandLobby?.roomKey === roomKey) {
        activeBandLobby = lobby;
        phoneOverlay?.notifyBandState(lobby);
      }

      // Synchronized band performance launch!
      if (
        lobby &&
        lobby.status === "playing" &&
        mySlot &&
        lobby.startAt > lastBandStartAtHandled
      ) {
        lastBandStartAtHandled = lobby.startAt;
        void (async () => {
          try {
            const { chart } = await fetchBandChartDetail(lobby.chartId);
            phoneOverlay?.close();
            decorEditor?.forceCloseWithoutSave();
            activeInstrument?.close();

            const instKind = mySlot.instrument;
            const icon = instKind === "piano" ? "♪" : instKind === "guitar" ? "♫" : "♩";
            const claimedIndices = lobby.slots
              .filter((s) => Boolean(s.playerQq))
              .map((s) => s.trackIndex);

            activeModal = true;
            mainHudEl.style.display = "none";
            crosshairEl.style.display = "none";
            interactStackEl.style.display = "none";
            world?.setModalOpen(true);
            socket?.sendInstrumentState(instKind, lobby.roomKey, `band_${mySlot.slotIndex}`);

            activeInstrument = openInstrumentModal({
              rootEl: p3ModalRoot,
              instrument: instKind,
              roomName: `${lobby.roomName} · 乐队合奏`,
              roomKey: lobby.roomKey,
              bandSession: {
                chart,
                trackIndex: mySlot.trackIndex,
                speed: lobby.speed || 1.0,
                startAt: lobby.startAt,
                backingAutoPlay: lobby.backingAutoPlay,
                claimedTrackIndices: claimedIndices,
                onFinish: () => {
                  socket?.sendBandAction({ action: "finish", roomKey: lobby.roomKey });
                },
              },
              onPlayNote: (inst, noteId, freq) => {
                if (currentUser?.qq) {
                  world?.pulsePlayerInstrument(currentUser.qq, icon);
                }
                socket?.sendInstrumentNote(inst, noteId, freq);
              },
              onToast: (msg, ms) => showToast(msg, ms || 2400),
              onClose: () => {
                activeInstrument = null;
                activeModal = false;
                world?.setModalOpen(false);
                socket?.sendInstrumentState(null, lobby.roomKey, `band_${mySlot.slotIndex}`);
                mainHudEl.style.display = "";
                crosshairEl.style.display = "";
                interactStackEl.style.display = "";
                renderInteractPrompts();
              },
            });
          } catch (err: any) {
            showToast(err?.message || "加载合奏曲谱失败", 2400);
          }
        })();
      }
    },
    onTapeState: (state) => {
      if (state.playing) {
        roomTapeStates.set(state.recorderKey, state);
      } else {
        roomTapeStates.delete(state.recorderKey);
      }
      if (activeCassetteDeck && activeCassetteRecorderKey === state.recorderKey) {
        activeCassetteDeck.updatePlaybackState(state.playing ? state : null);
      }

      const prevPlayer = roomTapePlayers.get(state.recorderKey);
      if (prevPlayer) {
        prevPlayer.stop();
        roomTapePlayers.delete(state.recorderKey);
      }
      if (!state.playing || !state.tapeId) return;

      // Play synced tape audio if player is in the same room (or opened this recorder)
      const myRoomKey = currentDecorRoom ? getRoomKey(currentDecorRoom) : "";
      const recorderRoomKey = state.recorderKey.split(":")[0] || "";
      if (
        (myRoomKey && myRoomKey === recorderRoomKey) ||
        activeCassetteRecorderKey === state.recorderKey
      ) {
        void (async () => {
          try {
            const { tape } = await fetchCassetteTapeDetail(state.tapeId);
            const latest = roomTapeStates.get(state.recorderKey);
            if (!latest || !latest.playing || latest.tapeId !== state.tapeId) return;
            const player = new CassetteEventPlayer();
            roomTapePlayers.set(state.recorderKey, player);
            const offsetMs = Math.max(0, Date.now() - state.startedAt);
            player.play({
              events: tape.events,
              durationMs: tape.durationMs,
              startOffsetMs: offsetMs,
              volumeScale: 0.72,
              onEnded: () => {
                roomTapePlayers.delete(state.recorderKey);
                const cur = roomTapeStates.get(state.recorderKey);
                if (cur && cur.tapeId === state.tapeId) {
                  roomTapeStates.delete(state.recorderKey);
                  if (activeCassetteDeck && activeCassetteRecorderKey === state.recorderKey) {
                    activeCassetteDeck.updatePlaybackState(null);
                  }
                }
              },
            });
          } catch {
            // ignore transient tape fetch failure
          }
        })();
      }
    },
    onBbsNotification: (ev) => {
      const hudDot = document.getElementById("hud-phone-bbs-dot");
      if (hudDot) hudDot.hidden = ev.unreadCount <= 0;
      phoneOverlay?.setBbsUnreadCount(ev.unreadCount);
      if (ev.notification) {
        const act = ev.notification.kind === "like" ? "赞了" : "回复了";
        showToast(`${ev.notification.actorName} ${act}你的帖子`, 2800);
      }
    },
    onRadioState: (radio) => {
      radioEngine?.applyServerState(radio);
    },
    onRadioTracksUpdated: (tracks) => {
      radioEngine?.setCustomTracks(tracks);
    },
    onRadioError: (error) => {
      showToast(error, 2400);
    },
    onEnvironmentState: (env) => {
      world?.setTimePreset(env.timePreset);
      world?.setWeather(env.weather);
    },
    onPairInvite: (invite) => {
      activePairInvite = invite;
      renderPairInviteBanner();
    },
    onPairTrigger: (ev) => {
      if (ev.fromQq === currentUser?.qq) {
        world?.playPairEmoteWith(ev.toQq, ev.emote);
      } else if (ev.toQq === currentUser?.qq) {
        world?.playPairEmoteWith(ev.fromQq, ev.emote);
      }
    },
    onPairDeclined: (byNickname) => {
      showToast(`${byNickname} 取消了互动`, 2000);
    },
    onKicked: (reason) => {
      stopAllRoomTapePlayers();
      activeCassetteDeck?.close();
      activeInstrument?.close();
      activeGuestbook?.close();
      activeGomoku?.close();
      showClientLogin(reason);
    },
  });
  socket.connect();
}

// Client ALWAYS starts at the minimalist login screen (auto-filling saved credentials, waiting for confirm)
showClientLogin();
