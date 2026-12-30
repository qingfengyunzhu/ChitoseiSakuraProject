import type { UserProfile } from "../../../types";

export interface PartyPlayerInfo {
  qq: string;
  nickname: string;
  campusNickname: string;
  partyNickname: string;
  role: "admin" | "member";
  charName: string;
  charAlias: string;
  avatarUrl: string;
  joinedAt: number;
  diceMaxCount: number;
  diceMinCount: number;
  tlScore: number;
  tlStreak: number;
}

export interface PartyDiceRound {
  title: string;
  note: string;
  rolls: Array<{
    qq: string;
    nickname: string;
    avatarUrl: string;
    val: number;
  }>;
}

export interface PartyDiceState {
  runId: string;
  createdAt: number;
  rounds: PartyDiceRound[];
  winnerQq: string;
  winnerNickname: string;
  loserQq: string;
  loserNickname: string;
}

export interface PartyTlState {
  roundId: string;
  variant: "2t1l" | "2l1t";
  stage: "setup" | "voting" | "revealed";
  presenterQq: string;
  presenterNickname: string;
  options: [string, string, string];
  mySecretIdx: number | null;
  votedQqs: string[];
  myVote: number | null;
  revealedIdx: number;
  revealedVotes: Record<string, number> | null;
  settlementLines: string[];
}

export interface PartySoupPendingQ {
  qId: string;
  text: string;
  proposerQq: string;
  proposerNickname: string;
  yesCount: number;
  requiredYes: number;
  guesserCount: number;
  myVote: "yes" | "no" | null;
  remainingMs: number;
}

export interface PartySoupHistoryItem {
  num: number;
  text: string;
  proposerQq: string;
  proposerNickname: string;
  ans: "yes" | "no" | "irrelevant";
}

export interface PartySoupState {
  soupId: string;
  stage: "setup" | "playing" | "ended";
  subStage: "idle" | "voting_q" | "awaiting_ans";
  presenterQq: string;
  presenterNickname: string;
  presenterOnline: boolean;
  maxQuestions: number;
  surface: string;
  truth: string;
  truthRevealed: boolean;
  requiredYes: number;
  guesserCount: number;
  pendingQ: PartySoupPendingQ | null;
  lastRejectMsg: string;
  history: PartySoupHistoryItem[];
}

export interface PartyRoomSnapshot {
  myDisplayNickname: string;
  myPartyNickname: string;
  myCampusNickname: string;
  hostMode: "rotate" | "volunteer";
  hostQq: string;
  players: PartyPlayerInfo[];
  dice: PartyDiceState;
  tl: PartyTlState;
  soup: PartySoupState;
}

export interface PublicChatMessage {
  id: number;
  authorQq: string;
  authorNickname: string;
  authorCharName: string;
  authorAvatarUrl: string;
  kind: "user" | "system";
  content: string;
  images: string[];
  createdAt: number;
}

export interface PartyChatroomViewOptions {
  container: HTMLElement;
  currentUser: UserProfile;
  onBackToHub?: () => void;
}

export type GameTabId = "dice" | "tl" | "soup";
export type RightTabId = "chat" | "roster";
export type MobilePaneId = "game" | "chat" | "roster";

export const DICE_FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

export const AVATAR_PALETTE = [
  "#345275",
  "#4c6480",
  "#61547a",
  "#3e7063",
  "#8b5a46",
  "#5a6b4e",
  "#7b4e65",
  "#2f5c6e",
];

export const TL_INSPIRATIONS = [
  "旅行奇遇：去过最特别的地方或旅途巧合",
  "饮食怪癖：绝不吃的常见食物或奇妙搭配",
  "童年猛料：小时候干过最离谱的一件事",
  "社死瞬间：认错人或发错消息的真实经历",
  "隐藏技能：冷门才艺、方言或身体小特长",
  "娱乐之最：单曲循环几百遍的歌或最肝游戏",
  "欧皇与非酋：中过最惊喜的奖或离谱巧合",
  "熬夜习惯：凌晨两点没睡时干过的奇葩事",
];

export const PRESET_SOUPS = [
  {
    surface:
      "一个男人走进酒吧向酒保要了一杯水，酒保却突然掏出猎枪对准他。男人愣了两秒，微笑着说了声“谢谢”便离开了。发生了什么？",
    truth:
      "男人一直在打嗝，想喝水压下去。酒保故意掏枪吓他一跳，把他的打嗝吓停治好了。",
  },
  {
    surface:
      "沙漠中央发现一具赤裸男尸，手里攥着半根火柴，周围没有任何脚印或交通工具。他是怎么死在这里的？",
    truth:
      "他与同伴乘热气球飞越沙漠时漏气下坠，扔光衣物仍需减重，抽签抽到半根火柴的人跳下牺牲。",
  },
  {
    surface:
      "男人睡前随手关灯睡觉，次日早起看电视新闻后突然崩溃痛哭。他的职业是什么？发生了什么？",
    truth:
      "他是灯塔看守员，睡前误关了灯塔主电源，导致夜航船只触礁失事。",
  },
  {
    surface:
      "住 20 楼的男人每天出门坐电梯到 1 楼，回家时晴天总坐到 12 楼爬楼梯，只有雨天才直达 20 楼。为什么？",
    truth:
      "他身材矮小最高只够得到 12 楼按键，雨天带了长柄雨伞可以用伞尖按 20 楼。",
  },
];

export const PARTY_ICONS = {
  back: `<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><polyline points="12,4 6,10 12,16"/></svg>`,
  dice: `<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="14" height="14"/><circle cx="7" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="7" cy="13" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="13" r="1.2" fill="currentColor" stroke="none"/></svg>`,
  mask: `<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 5h14v5c0 4-3 6.5-7 7.5C6 16.5 3 14 3 10V5z"/><line x1="6.5" y1="9" x2="8.5" y2="9"/><line x1="11.5" y1="9" x2="13.5" y2="9"/><path d="M7.2 13c1.5 1.2 4.1 1.2 5.6 0"/></svg>`,
  soup: `<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 10h14a7 7 0 0 1-14 0z"/><line x1="6" y1="17" x2="14" y2="17"/><line x1="7" y1="4.5" x2="7" y2="7"/><line x1="10" y1="3.5" x2="10" y2="7"/><line x1="13" y1="4.5" x2="13" y2="7"/></svg>`,
  chat: `<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="10.5"/><polyline points="6,14 6,17.5 10,14"/><line x1="5.5" y1="7.5" x2="14.5" y2="7.5"/><line x1="5.5" y1="10.5" x2="11.5" y2="10.5"/></svg>`,
  trophy: `<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5.5 3.5h9v4.5a4.5 4.5 0 0 1-9 0V3.5z"/><path d="M5.5 5H3v2a2.5 2.5 0 0 0 2.5 2.5"/><path d="M14.5 5H17v2a2.5 2.5 0 0 1-2.5 2.5"/><line x1="10" y1="12.5" x2="10" y2="16.5"/><line x1="6.5" y1="16.5" x2="13.5" y2="16.5"/></svg>`,
  crown: `<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><polygon points="2.5,15.5 4,6 8,10 10,4.5 12,10 16,6 17.5,15.5"/></svg>`,
  image: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>`,
  send: `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6a.9.9 0 0 0-1.26 1.05l2.1 5.85L13 12l-8.76 1.5-2.1 5.85a.9.9 0 0 0 1.26 1.05z"/></svg>`,
};

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
