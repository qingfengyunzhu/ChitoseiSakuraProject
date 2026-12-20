import { buildWsUrl } from "../api";
import type {
  ActionName,
  BlackboardData,
  ChatMessage,
  DirectMessage,
  EnvironmentState,
  ExpressionName,
  PairEmoteInvite,
  PairEmoteType,
  PlayerSnapshot,
  RadioState,
  TimePreset,
  WeatherType,
} from "../types";

export interface WelcomeExtras {
  blackboards: BlackboardData[];
  environment?: EnvironmentState;
  radio?: RadioState;
  openDoors: string[];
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
  onEnvironmentState: (env: EnvironmentState) => void;
  onPairInvite: (invite: PairEmoteInvite) => void;
  onPairTrigger: (ev: PairTriggerEvent) => void;
  onPairDeclined: (byNickname: string) => void;
  onDoorState?: (doorId: string, open: boolean, byNickname?: string) => void;
  onPlayerEmote?: (ev: { qq: string; expr: ExpressionName; sticker: string }) => void;
  onDirectMessage?: (msg: DirectMessage) => void;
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
          openDoors: msg.openDoors || [],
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
