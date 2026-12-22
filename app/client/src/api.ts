import type {
  AdminUserRecord,
  CharacterCatalogItem,
  ClientResourcesInfo,
  ContactSummary,
  DirectMessage,
  DrawingStroke,
  GuestbookEntry,
  RadioTrackInfo,
  UserDossierProfile,
  UserProfile,
} from "./types";

const TOKEN_KEY = "chitosei_token_v1";
const SERVER_URL_KEY = "chitosei_server_url_v1";
const SAVED_CREDS_KEY = "chitosei_saved_creds_v1";

export function getSavedToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setSavedToken(token: string): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getSavedCredentials(): { qq: string; password: string } | null {
  try {
    const raw = localStorage.getItem(SAVED_CREDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.qq === "string" && typeof parsed?.password === "string") {
      return { qq: parsed.qq, password: parsed.password };
    }
    return null;
  } catch {
    return null;
  }
}

export function setSavedCredentials(qq: string, password: string): void {
  localStorage.setItem(SAVED_CREDS_KEY, JSON.stringify({ qq, password }));
}

export function clearSavedCredentials(): void {
  localStorage.removeItem(SAVED_CREDS_KEY);
}

const DEFAULT_REMOTE_SERVER_URL = String(
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_DEFAULT_SERVER_URL || "",
)
  .trim()
  .replace(/\/+$/, "");

/**
 * Empty string means same-origin (Vite dev proxy -> 127.0.0.1:3100, or web portal served by Node).
 * In Tauri desktop/mobile builds, uses VITE_DEFAULT_SERVER_URL if configured at build time
 * (e.g. https://campus.example.com), otherwise falls back to http://127.0.0.1:3100.
 */
export function getServerBaseUrl(): string {
  const saved = localStorage.getItem(SERVER_URL_KEY);
  if (saved !== null) return saved.replace(/\/+$/, "");
  if (window.location.protocol === "tauri:" || window.location.hostname === "tauri.localhost") {
    return DEFAULT_REMOTE_SERVER_URL || "http://127.0.0.1:3100";
  }
  return "";
}

export function setServerBaseUrl(url: string): void {
  localStorage.setItem(SERVER_URL_KEY, url.trim().replace(/\/+$/, ""));
}

export function buildWsUrl(token: string): string {
  const base = getServerBaseUrl();
  if (base) {
    const wsBase = base.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
    return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const url = `${getServerBaseUrl()}${path}`;
  const res = await fetch(url, { ...init, headers, credentials: "include" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export async function loginWithQq(qq: string, password: string): Promise<{
  token: string;
  user: UserProfile;
}> {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ qq, password }),
  });
}

export async function logoutSession(): Promise<void> {
  try {
    await apiRequest("/api/auth/logout", { method: "POST" });
  } catch {
    // ignore network errors on logout
  }
  setSavedToken("");
}

export async function fetchMe(): Promise<{
  user: UserProfile;
  character: CharacterCatalogItem | null;
  online: boolean;
}> {
  return apiRequest("/api/me");
}

export async function verifyCurrentPassword(password: string): Promise<void> {
  await apiRequest("/api/auth/verify-password", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  await apiRequest("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ oldPassword, newPassword }),
  });
}

export async function fetchCharacters(): Promise<{
  myBoundCharId: string | null;
  characters: CharacterCatalogItem[];
}> {
  return apiRequest("/api/characters");
}

export async function claimCharacter(charId: string): Promise<{
  ok: boolean;
  boundCharId: string;
}> {
  return apiRequest("/api/characters/claim", {
    method: "POST",
    body: JSON.stringify({ charId }),
  });
}

export async function fetchContacts(): Promise<{ contacts: ContactSummary[] }> {
  return apiRequest("/api/contacts");
}

export async function fetchUserProfile(qq: string): Promise<{ profile: UserDossierProfile }> {
  return apiRequest(`/api/users/${encodeURIComponent(qq)}/profile`);
}

export async function fetchDirectMessages(peerQq: string): Promise<{
  peer: { qq: string; nickname: string; boundCharId: string | null; online: boolean };
  messages: DirectMessage[];
}> {
  return apiRequest(`/api/dm/${encodeURIComponent(peerQq)}`);
}

export async function sendDirectMessage(
  peerQq: string,
  content: string,
): Promise<{ ok: boolean; message: DirectMessage }> {
  return apiRequest(`/api/dm/${encodeURIComponent(peerQq)}`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

export async function fetchClientResources(): Promise<ClientResourcesInfo> {
  return apiRequest("/api/resources");
}

// ==================== Admin Console APIs (role === 'admin') ====================
export async function fetchAdminUsers(): Promise<{
  users: AdminUserRecord[];
  characters: CharacterCatalogItem[];
}> {
  return apiRequest("/api/admin/users");
}

export async function createAdminUser(payload: {
  qq: string;
  nickname: string;
  password: string;
  role: "admin" | "member";
  boundCharId?: string | null;
}): Promise<{ ok: boolean; qq: string }> {
  return apiRequest("/api/admin/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUser(
  qq: string,
  payload: {
    nickname?: string;
    role?: "admin" | "member";
    boundCharId?: string | null;
    characterOverride?: {
      name?: string;
      alias?: string;
      className?: string;
      club?: string;
      heightCm?: number;
      birthday?: string;
      hairColor?: string;
      eyeColor?: string;
      traits?: string[];
      bio?: string;
    };
  },
): Promise<{ ok: boolean; qq: string }> {
  return apiRequest(`/api/admin/users/${encodeURIComponent(qq)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function resetAdminUserPassword(
  qq: string,
  newPassword: string,
): Promise<{ ok: boolean; qq: string }> {
  return apiRequest(`/api/admin/users/${encodeURIComponent(qq)}/password`, {
    method: "POST",
    body: JSON.stringify({ newPassword }),
  });
}

export async function deleteAdminUser(qq: string): Promise<{ ok: boolean; qq: string }> {
  return apiRequest(`/api/admin/users/${encodeURIComponent(qq)}`, {
    method: "DELETE",
  });
}

// ==================== Phase 3: Desktop Book Guestbook APIs ====================
export async function fetchGuestbookEntries(
  bookKey: string,
): Promise<{ bookKey: string; entries: GuestbookEntry[] }> {
  return apiRequest(`/api/guestbooks/${encodeURIComponent(bookKey)}`);
}

export async function saveGuestbookEntry(
  bookKey: string,
  payload: { roomKey: string; text: string; strokes: DrawingStroke[] },
): Promise<{ ok: boolean; entry: GuestbookEntry }> {
  return apiRequest(`/api/guestbooks/${encodeURIComponent(bookKey)}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ==================== Campus Radio (Cloudflare R2 Album APIs) ====================
export async function fetchRadioTracks(): Promise<{
  tracks: RadioTrackInfo[];
  r2PublicUrl: string;
  r2ManifestConfigured: boolean;
}> {
  return apiRequest("/api/radio/tracks");
}

export async function addAdminRadioTrack(payload: {
  id?: string;
  title: string;
  artist?: string;
  album?: string;
  audioUrl: string;
  durationSec?: number;
}): Promise<{ ok: boolean; track: RadioTrackInfo; tracks: RadioTrackInfo[] }> {
  return apiRequest("/api/admin/radio/tracks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminRadioTrack(
  trackId: string,
): Promise<{ ok: boolean; tracks: RadioTrackInfo[] }> {
  return apiRequest(`/api/admin/radio/tracks/${encodeURIComponent(trackId)}`, {
    method: "DELETE",
  });
}

export async function syncAdminRadioR2(
  manifestUrl = "",
): Promise<{ ok: boolean; count: number; tracks: RadioTrackInfo[] }> {
  return apiRequest("/api/admin/radio/sync-r2", {
    method: "POST",
    body: JSON.stringify({ manifestUrl }),
  });
}
