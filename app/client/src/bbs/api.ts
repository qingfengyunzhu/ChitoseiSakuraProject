import { getSavedToken, getServerBaseUrl } from "../api";
import type { BbsBoard, BbsNotification, BbsPost, BbsReply } from "./types";

async function bbsRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${getServerBaseUrl()}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

/**
 * Resolves a protected /api/images/... path so both same-origin browser tabs
 * and Tauri desktop WebViews load authenticated images cleanly.
 */
export function resolveAuthImageUrl(url: string): string {
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  const base = getServerBaseUrl();
  const token = getSavedToken();
  const sep = url.includes("?") ? "&" : "?";
  const tokenParam = token ? `${sep}token=${encodeURIComponent(token)}` : "";
  return `${base}${url}${tokenParam}`;
}

/**
 * Compresses an image File or DataURL on the client (max 1920px, WebP/JPEG quality 0.86)
 * before uploading to the private image host to save bandwidth & server disk.
 */
export async function compressImageToDataUrl(
  source: File | string,
  maxDim = 1920,
  quality = 0.86,
): Promise<string> {
  const srcUrl =
    typeof source === "string" ? source : await fileToDataUrl(source);
  const img = await loadHtmlImage(srcUrl);

  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, width, height);

  // Prefer WebP when supported, fallback to JPEG
  const webp = canvas.toDataURL("image/webp", quality);
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", quality);
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片文件失败"));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("解析图片失败"));
    img.src = src;
  });
}

export async function uploadImageToHost(source: File | string): Promise<{
  id: string;
  url: string;
  sizeBytes: number;
}> {
  const compressed = await compressImageToDataUrl(source);
  return bbsRequest("/api/uploads/image", {
    method: "POST",
    body: JSON.stringify({ dataUrl: compressed }),
  });
}

export async function fetchBbsPosts(params: {
  board?: string;
  featured?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<{ total: number; page: number; pageSize: number; posts: BbsPost[] }> {
  const sp = new URLSearchParams();
  if (params.board && params.board !== "all") sp.set("board", params.board);
  if (params.featured) sp.set("featured", "1");
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.pageSize) sp.set("pageSize", String(params.pageSize));
  const qs = sp.toString();
  return bbsRequest(`/api/bbs/posts${qs ? `?${qs}` : ""}`);
}

export async function fetchBbsPostDetail(postId: number): Promise<{
  post: BbsPost;
  replies: BbsReply[];
}> {
  return bbsRequest(`/api/bbs/posts/${postId}`);
}

export async function createBbsPost(payload: {
  board: BbsBoard;
  title: string;
  content: string;
  images: string[];
  isAnonymous: boolean;
}): Promise<{ ok: boolean; post: BbsPost }> {
  return bbsRequest("/api/bbs/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateBbsPost(
  postId: number,
  payload: {
    board: BbsBoard;
    title: string;
    content: string;
    images: string[];
  },
): Promise<{ ok: boolean; post: BbsPost }> {
  return bbsRequest(`/api/bbs/posts/${postId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function deleteBbsPost(postId: number): Promise<void> {
  await bbsRequest(`/api/bbs/posts/${postId}`, { method: "DELETE" });
}

export async function fetchBbsNotifications(): Promise<{
  unreadCount: number;
  notifications: BbsNotification[];
}> {
  return bbsRequest("/api/bbs/notifications");
}

export async function markBbsNotificationsRead(
  ids?: number[],
): Promise<{ ok: boolean; unreadCount: number }> {
  return bbsRequest("/api/bbs/notifications/read", {
    method: "POST",
    body: JSON.stringify(ids && ids.length > 0 ? { ids } : {}),
  });
}

export async function toggleLikeBbsPost(postId: number): Promise<{
  ok: boolean;
  liked: boolean;
  likeCount: number;
}> {
  return bbsRequest(`/api/bbs/posts/${postId}/like`, { method: "POST" });
}

export async function moderateBbsPost(
  postId: number,
  opts: { isPinned?: boolean; isFeatured?: boolean },
): Promise<{ isPinned: boolean; isFeatured: boolean }> {
  return bbsRequest(`/api/bbs/posts/${postId}/moderate`, {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

export async function createBbsReply(
  postId: number,
  payload: { content: string; isAnonymous: boolean; images?: string[] },
): Promise<{ ok: boolean; reply: BbsReply }> {
  return bbsRequest(`/api/bbs/posts/${postId}/replies`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteBbsReply(replyId: number): Promise<void> {
  await bbsRequest(`/api/bbs/replies/${replyId}`, { method: "DELETE" });
}

export interface PhotoWallEntry {
  postId: number;
  title: string;
  imageUrl: string;
  authorName: string;
  isFeatured: boolean;
  likeCount: number;
  createdAt: number;
}

export async function fetchPhotoWall(): Promise<{ photos: PhotoWallEntry[] }> {
  return bbsRequest("/api/campus/photo-wall");
}
