import type { UserProfile } from "../../types";

export interface ClubAppSummaryInfo {
  id: string;
  onlineCount: number;
  activeGame?: string;
  hostMode?: string;
}

export type ClubSummaryMap = Record<string, ClubAppSummaryInfo | undefined>;

export interface ClubAppMountContext {
  container: HTMLElement;
  currentUser: UserProfile;
  onBackToHub: () => void;
}

export interface DisposableView {
  dispose: () => void;
}

export interface ClubAppManifest {
  id: string;
  title: string;
  clubTag: string;
  summary: string;
  features: string[];
  iconSvg: string;
  /** Direct pathname aliases (e.g. /party, /chatroom) */
  pathAliases: string[];
  /** Legacy ?tab= aliases (e.g. ?tab=party) */
  tabAliases: string[];
  mount: (ctx: ClubAppMountContext) => Promise<DisposableView>;
}

const ICON_TEACUP = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9z"/><path d="M16 10h2.5a2.5 2.5 0 0 1 0 5H16"/><line x1="3" y1="21" x2="17" y2="21"/><line x1="8" y1="4" x2="8" y2="6.5"/><line x1="12" y1="3" x2="12" y2="6.5"/></svg>`;

export const CLUB_APPS: readonly ClubAppManifest[] = [
  {
    id: "party",
    title: "娜歌朵雷的茶话会",
    clubTag: "学生会",
    summary: "熟人公共实时聊天室，内置掷骰子真心话大冒险、两真一假与海龟汤。",
    features: ["公共聊天", "真心话大冒险", "两真一假", "海龟汤"],
    iconSvg: ICON_TEACUP,
    pathAliases: ["/party", "/chatroom", "/clubs/party"],
    tabAliases: ["party"],
    mount: async (ctx) => {
      const { PartyChatroomView } = await import("./party/partyView");
      return new PartyChatroomView({
        container: ctx.container,
        currentUser: ctx.currentUser,
        onBackToHub: ctx.onBackToHub,
      });
    },
  },
];

export function findClubAppById(id: string | null | undefined): ClubAppManifest | null {
  if (!id) return null;
  return CLUB_APPS.find((app) => app.id === id) || null;
}

/**
 * Resolves initial portal route into `{ isClubs, appId }` from pathname & search params.
 */
export function resolveClubRoute(
  pathname: string,
  sp: URLSearchParams,
): { isClubs: boolean; appId: string | null } {
  const normPath = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const tabParam = (sp.get("tab") || "").toLowerCase();
  const appParam = (sp.get("app") || "").toLowerCase();

  for (const app of CLUB_APPS) {
    if (
      app.pathAliases.includes(normPath) ||
      app.tabAliases.includes(tabParam) ||
      (tabParam === "clubs" && appParam === app.id)
    ) {
      return { isClubs: true, appId: app.id };
    }
  }

  if (normPath === "/clubs" || tabParam === "clubs") {
    return { isClubs: true, appId: findClubAppById(appParam)?.id || null };
  }

  return { isClubs: false, appId: null };
}
