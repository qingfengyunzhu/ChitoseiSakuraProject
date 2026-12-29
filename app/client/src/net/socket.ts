import { buildWsUrl } from "../api";
import type {
  ActionName,
  BandLobbyState,
  BlackboardData,
  CampusNpcSnapshot,
  ChatMessage,
  DirectMessage,
  EnvironmentState,
  ExpressionName,
  GomokuRoomState,
  GuestbookEntry,
  InstrumentKind,
  PairEmoteInvite,
  PairEmoteType,
  PlayerInstrumentState,
  PlayerSnapshot,
  RadioActionPayload,
  RadioState,
  RadioTrackInfo,
  RoomDecorLock,
  RoomDecorationData,
  DecorItem,
  TapePlaybackState,
  TimePreset,
  WeatherType,
} from "../types";

export interface WelcomeExtras {
  blackboards: BlackboardData[];
  environment?: EnvironmentState;
  radio?: RadioState;
  radioTracks?: RadioTrackInfo[];
  openDoors: string[];
  decorations: RoomDecorationData[];
  decorLocks: Record<string, RoomDecorLock>;
  instrumentStates: PlayerInstrumentState[];
  npcs?: CampusNpcSnapshot[];
  tapeStates?: TapePlaybackState[];
  bbsUnreadCount?: number;
}

export interface PairTriggerEvent {
  fromQq: string;
  fromNickname: string;
  toQq: string;
  toNickname: string;
  emote: PairEmoteType;
}

export interface SocketHandlers {
  onWelcome: (
    self: PlayerSnapshot,
    peers: PlayerSnapshot[],
    extras: WelcomeExtras,
  ) => void;
  onPlayerJoin: (player: PlayerSnapshot) => void;
  onPlayerLeave: (qq: string) => void;
  onPlayerState: (update: {
    qq: string;
    pos: [number, number, number];
    rotY: number;
    action: ActionName;
    expr: ExpressionName;
  }) => void;
  onChat: (msg: ChatMessage) => void;
  onBlackboardUpdate: (board: BlackboardData) => void;
  onRadioState: (radio: RadioState) => void;
  onRadioTracksUpdated?: (tracks: RadioTrackInfo[]) => void;
  onRadioError?: (error: string) => void;
  onEnvironmentState: (env: EnvironmentState) => void;
  onPairInvite: (invite: PairEmoteInvite) => void;
  onPairTrigger: (ev: PairTriggerEvent) => void;
  onPairDeclined: (byNickname: string) => void;
  onDoorState?: (doorId: string, open: boolean, byNickname?: string) => void;
  onPlayerEmote?: (ev: { qq: string; expr: ExpressionName; sticker: string }) => void;
  onDirectMessage?: (msg: DirectMessage) => void;
  onDecorLockResult?: (roomKey: string, ok: boolean, lockedBy?: string) => void;
  onDecorLockState?: (roomKey: string, lock: RoomDecorLock | null) => void;
  onDecorSaveResult?: (roomKey: string, ok: boolean, error?: string) => void;
  onDecorUpdate?: (decoration: RoomDecorationData) => void;
  onGuestbookUpdate?: (bookKey: string, entry: GuestbookEntry) => void;
  onGomokuState?: (boardKey: string, state: GomokuRoomState) => void;
  onInstrumentState?: (ev: { qq: string; instrument: InstrumentKind | null; roomKey: string; itemId: string }) => void;
  onInstrumentNote?: (ev: { qq: string; nickname: string; instrument: InstrumentKind; noteId: string; freq: number }) => void;
  onNpcsUpdated?: (npcs: CampusNpcSnapshot[]) => void;
  onBandState?: (lobby: BandLobbyState | null, roomKey: string) => void;
  onBandError?: (error: string) => void;
  onTapeState?: (state: TapePlaybackState) => void;
  onBbsNotification?: (ev: {
    unreadCount: number;
    notification?: { kind: string; actorName: string; postTitle: string };
  }) => void;
  onKicked: (reason: string) => void;
  onStatusChange: (connected: boolean) => void;
}

export class CampusSocket {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private reconnectTimer: number | null = null;
  private token: string;
  private handlers: SocketHandlers;

  constructor(token: string, handlers: SocketHandlers) {
    this.token = token;
    this.handlers = handlers;
  }

  connect(): void {
    this.closedByUser = false;
    const url = buildWsUrl(this.token);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.handlers.onStatusChange(true);
    };

    ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.type === "welcome") {
        this.handlers.onWelcome(msg.self, msg.peers || [], {
          blackboards: msg.blackboards || [],
          environment: msg.environment,
          radio: msg.radio,
          radioTracks: msg.radioTracks || [],
          openDoors: msg.openDoors || [],
          decorations: msg.decorations || [],
          decorLocks: msg.decorLocks || {},
          instrumentStates: msg.instrumentStates || [],
          npcs: msg.npcs || [],
          tapeStates: msg.tapeStates || [],
          bbsUnreadCount: Number(msg.bbsUnreadCount) || 0,
        });
      } else if (msg.type === "player_join") {
        this.handlers.onPlayerJoin(msg.player);
      } else if (msg.type === "player_leave") {
        this.handlers.onPlayerLeave(msg.qq);
      } else if (msg.type === "player_state") {
        this.handlers.onPlayerState(msg);
      } else if (msg.type === "chat") {
        this.handlers.onChat(msg);
      } else if (msg.type === "blackboard_update") {
        this.handlers.onBlackboardUpdate(msg.blackboard);
      } else if (msg.type === "radio_state") {
        this.handlers.onRadioState(msg.radio);
      } else if (msg.type === "radio_tracks_updated") {
        this.handlers.onRadioTracksUpdated?.(msg.tracks || []);
      } else if (msg.type === "radio_error" && msg.error) {
        this.handlers.onRadioError?.(String(msg.error));
      } else if (msg.type === "environment_state") {
        this.handlers.onEnvironmentState(msg.environment);
      } else if (msg.type === "pair_invite") {
        this.handlers.onPairInvite(msg.invite);
      } else if (msg.type === "pair_trigger") {
        this.handlers.onPairTrigger(msg);
      } else if (msg.type === "pair_declined") {
        this.handlers.onPairDeclined(msg.byNickname || "对方");
      } else if (msg.type === "door_state") {
        this.handlers.onDoorState?.(msg.doorId, Boolean(msg.open), msg.byNickname);
      } else if (msg.type === "player_emote") {
        this.handlers.onPlayerEmote?.({
          qq: msg.qq,
          expr: msg.expr,
          sticker: msg.sticker || "",
        });
      } else if (msg.type === "dm" && msg.message) {
        this.handlers.onDirectMessage?.(msg.message);
      } else if (msg.type === "decor_lock_result") {
        this.handlers.onDecorLockResult?.(msg.roomKey, Boolean(msg.ok), msg.lockedBy);
      } else if (msg.type === "decor_lock_state") {
        this.handlers.onDecorLockState?.(msg.roomKey, msg.lock || null);
      } else if (msg.type === "decor_save_result") {
        this.handlers.onDecorSaveResult?.(msg.roomKey, Boolean(msg.ok), msg.error);
      } else if (msg.type === "decor_update" && msg.decoration) {
        this.handlers.onDecorUpdate?.(msg.decoration);
      } else if (msg.type === "guestbook_update" && msg.entry) {
        this.handlers.onGuestbookUpdate?.(msg.bookKey, msg.entry);
      } else if (msg.type === "gomoku_state" && msg.state) {
        this.handlers.onGomokuState?.(msg.boardKey, msg.state);
      } else if (msg.type === "instrument_state") {
        this.handlers.onInstrumentState?.({
          qq: msg.qq,
          instrument: msg.instrument || null,
          roomKey: msg.roomKey || "",
          itemId: msg.itemId || "",
        });
      } else if (msg.type === "instrument_note") {
        this.handlers.onInstrumentNote?.({
          qq: msg.qq,
          nickname: msg.nickname || "",
          instrument: msg.instrument,
          noteId: msg.noteId || "",
          freq: Number(msg.freq) || 0,
        });
      } else if (msg.type === "npcs_updated") {
        this.handlers.onNpcsUpdated?.(msg.npcs || []);
      } else if (msg.type === "band_state") {
        this.handlers.onBandState?.(msg.lobby || null, msg.roomKey || "");
      } else if (msg.type === "band_error" && msg.error) {
        this.handlers.onBandError?.(String(msg.error));
      } else if (msg.type === "tape_state" && msg.state) {
        this.handlers.onTapeState?.(msg.state);
      } else if (msg.type === "bbs_notification") {
        this.handlers.onBbsNotification?.({
          unreadCount: Number(msg.unreadCount) || 0,
          notification: msg.notification,
        });
      } else if (msg.type === "kicked") {
        this.closedByUser = true;
        this.handlers.onKicked(msg.reason || "连接被断开");
      }
    };

    ws.onclose = () => {
      this.handlers.onStatusChange(false);
      if (!this.closedByUser) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2500);
      }
    };
  }

  private sendRaw(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendState(
    pos: [number, number, number],
    rotY: number,
    action: ActionName,
    expr: ExpressionName,
  ): void {
    this.sendRaw({ type: "state", pos, rotY, action, expr });
  }

  sendChat(text: string): void {
    this.sendRaw({ type: "chat", text });
  }

  sendBlackboardUpdate(
    roomId: string,
    text: string,
    strokes: BlackboardData["strokes"],
  ): void {
    this.sendRaw({ type: "blackboard_update", roomId, text, strokes });
  }

  sendRadioControl(trackId: string, playing: boolean): void {
    this.sendRaw({ type: "radio_control", trackId, playing });
  }

  sendRadioAction(payload: RadioActionPayload): void {
    this.sendRaw({ type: "radio_action", ...payload });
  }

  sendRadioDuration(trackId: string, durationSec: number): void {
    this.sendRaw({ type: "radio_duration", trackId, durationSec });
  }

  sendEnvironmentUpdate(timePreset: TimePreset, weather: WeatherType): void {
    this.sendRaw({ type: "environment_update", timePreset, weather });
  }

  sendPairInvite(targetQq: string, emote: PairEmoteType): void {
    this.sendRaw({ type: "pair_invite", targetQq, emote });
  }

  sendPairRespond(inviteId: string, accept: boolean): void {
    this.sendRaw({ type: "pair_respond", inviteId, accept });
  }

  sendDoorToggle(doorId: string, open?: boolean): void {
    this.sendRaw({ type: "door_toggle", doorId, open });
  }

  sendEmote(expr: ExpressionName, sticker: string): void {
    this.sendRaw({ type: "emote", expr, sticker });
  }

  sendDecorLockRequest(roomKey: string): void {
    this.sendRaw({ type: "decor_lock_request", roomKey });
  }

  sendDecorLockRelease(roomKey: string): void {
    this.sendRaw({ type: "decor_lock_release", roomKey });
  }

  sendDecorSave(roomKey: string, floor: number, roomName: string, items: DecorItem[]): void {
    this.sendRaw({ type: "decor_save", roomKey, floor, roomName, items });
  }

  sendGomokuJoin(boardKey: string): void {
    this.sendRaw({ type: "gomoku_join", boardKey });
  }

  sendGomokuSeat(boardKey: string, color: 0 | 1 | 2): void {
    this.sendRaw({ type: "gomoku_seat", boardKey, color });
  }

  sendGomokuMove(boardKey: string, cell: number): void {
    this.sendRaw({ type: "gomoku_move", boardKey, cell });
  }

  sendGomokuReset(boardKey: string): void {
    this.sendRaw({ type: "gomoku_reset", boardKey });
  }

  sendGomokuLeave(boardKey: string): void {
    this.sendRaw({ type: "gomoku_leave", boardKey });
  }

  sendInstrumentState(
    instrument: InstrumentKind | null,
    roomKey = "",
    itemId = "",
  ): void {
    this.sendRaw({ type: "instrument_state", instrument, roomKey, itemId });
  }

  sendInstrumentNote(
    instrument: InstrumentKind,
    noteId: string,
    freq = 0,
  ): void {
    this.sendRaw({ type: "instrument_note", instrument, noteId, freq });
  }

  sendBandAction(payload: Record<string, unknown>): void {
    this.sendRaw({ type: "band_action", ...payload });
  }

  sendTapeControl(payload: {
    recorderKey: string;
    tapeId: string;
    playing: boolean;
  }): void {
    this.sendRaw({ type: "tape_control", ...payload });
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
