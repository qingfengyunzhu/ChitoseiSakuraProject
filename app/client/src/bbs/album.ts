import type { LocalPhoto } from "./types";

const DB_NAME = "chitosei_campus_album_v1";
const STORE_NAME = "photos";

function openAlbumDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("无法打开本地相册数据库"));
  });
}

function makeThumbnail(dataUrl: string, maxW = 420): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / Math.max(1, img.width));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL("image/webp", 0.78);
      resolve(out.startsWith("data:image/webp") ? out : c.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function savePhotoToAlbum(
  dataUrl: string,
  width: number,
  height: number,
  filterName: string,
): Promise<LocalPhoto> {
  const thumbUrl = await makeThumbnail(dataUrl);
  const photo: LocalPhoto = {
    id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    dataUrl,
    thumbUrl,
    width,
    height,
    filterName,
    createdAt: Date.now(),
  };
  const db = await openAlbumDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(photo);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return photo;
}

export async function listAlbumPhotos(): Promise<LocalPhoto[]> {
  const db = await openAlbumDb();
  const rows = await new Promise<LocalPhoto[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result || []) as LocalPhoto[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteAlbumPhoto(id: string): Promise<void> {
  const db = await openAlbumDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function deleteAlbumPhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openAlbumDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function toggleAlbumPhotoFavorite(id: string): Promise<boolean> {
  const db = await openAlbumDb();
  const nextFav = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const item = getReq.result as LocalPhoto | undefined;
      if (!item) {
        resolve(false);
        return;
      }
      item.favorite = !item.favorite;
      store.put(item);
      tx.oncomplete = () => resolve(Boolean(item.favorite));
    };
    getReq.onerror = () => reject(getReq.error);
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return nextFav;
}

export function downloadLocalPhoto(photo: LocalPhoto): void {
  const a = document.createElement("a");
  const ts = new Date(photo.createdAt)
    .toISOString()
    .replace(/[:.]/g, "-")
    .slice(0, 19);
  a.href = photo.dataUrl;
  a.download = `chitosei_${ts}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
