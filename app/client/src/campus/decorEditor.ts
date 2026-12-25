import * as THREE from "three";

import { fetchArchivedGuestbooks, fetchRoomBookEntryCounts } from "../api";
import type { DecorAssetId, DecorItem, GuestbookArchiveSummary } from "../types";
import { decorFlatIcon } from "../ui/flatIcons";
import {
  DECOR_ASSET_BY_ID,
  DECOR_ASSET_CATALOG,
  DECOR_CELL_SIZE,
  buildDecorAssetMesh,
  buildPcTowerMesh,
  type DecorCategory,
} from "./decorAssets";
import {
  CampusDecorManager,
  enumerateDesktopSlots,
  getEffectiveSpan,
  validateFloorPlacement,
  type DesktopSlotCandidate,
  type RoomGridSpec,
} from "./decorManager";

export interface DecorEditorCallbacks {
  getCamera: () => THREE.PerspectiveCamera;
  getCanvas: () => HTMLCanvasElement;
  enterDecorView: (grid: RoomGridSpec) => void;
  exitDecorView: () => void;
  orbitDecorView: (dYaw: number, dZoom?: number) => void;
  onSave: (roomKey: string, floor: number, roomName: string, items: DecorItem[]) => void;
  onExitReleaseLock: (roomKey: string) => void;
  onToast: (msg: string, ms?: number) => void;
}

type EditorToolMode = "place" | "remove";

const CATEGORIES: Array<{ id: "all" | DecorCategory; label: string }> = [
  { id: "all", label: "全部" },
  { id: "desk_chair", label: "桌椅" },
  { id: "storage", label: "柜架" },
  { id: "teaching", label: "教学" },
  { id: "desktop", label: "桌面" },
  { id: "instrument", label: "乐器" },
];

/**
 * Interactive 45-degree Cutaway Grid Room Decoration Editor.
 * - Snaps floor/wall items to 0.5m room grid cells & desktop items to desk/table slots
 * - Enforces doorway clearance, wall-flush blackboard rules, and non-school-desk rules
 * - Live ghost preview (green valid / red invalid), Rotate [R], Delete mode, Save [S], Exit [ESC] with unsaved prompt
 */
export class CampusDecorEditor {
  readonly helperGroup = new THREE.Group();

  private readonly rootEl: HTMLElement;
  private readonly decorManager: CampusDecorManager;
  private readonly callbacks: DecorEditorCallbacks;

  private active = false;
  private grid: RoomGridSpec | null = null;
  private draftItems: DecorItem[] = [];
  private dirty = false;
  private confirmOpen = false;
  private roomBookCounts: Record<string, number> = {};
  private roomArchivedBooks: GuestbookArchiveSummary[] = [];
  private pendingBookSlot: { parentId: string; slotIndex: number } | null = null;
  private pendingDeleteBookTarget: { itemId: string; totalEntries: number; label: string } | null = null;

  private toolMode: EditorToolMode = "place";
  private selectedCategory: "all" | DecorCategory = "all";
  private selectedAssetId: DecorAssetId | null = null;
  private selectedRemoveItemId: string | null = null;
  private currentRot = 0;
  private lastPointerClient: { x: number; y: number } | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();

  private ghostGroup: THREE.Group | null = null;
  private ghostAssetId: DecorAssetId | null = null;
  private slotMarkersGroup = new THREE.Group();
  private gridLinesGroup = new THREE.Group();
  private removeHighlightGroup = new THREE.Group();

  private ghostValid = false;
  private ghostReason = "";
  private ghostGx = 0;
  private ghostGz = 0;
  private ghostRot = 0;
  private ghostSlot: DesktopSlotCandidate | null = null;

  private statusHintEl: HTMLElement | null = null;
  private dirtyBadgeEl: HTMLElement | null = null;
  private countBadgeEl: HTMLElement | null = null;
  private paletteGridEl: HTMLElement | null = null;
  private confirmBackdropEl: HTMLElement | null = null;

  constructor(
    rootEl: HTMLElement,
    decorManager: CampusDecorManager,
    callbacks: DecorEditorCallbacks,
  ) {
    this.rootEl = rootEl;
    this.decorManager = decorManager;
    this.callbacks = callbacks;
    this.helperGroup.name = "DecorEditorHelpers";
    this.helperGroup.visible = false;
    this.helperGroup.add(this.gridLinesGroup, this.slotMarkersGroup, this.removeHighlightGroup);
  }

  get opened(): boolean {
    return this.active;
  }

  get currentRoomKey(): string | null {
    return this.grid?.roomKey || null;
  }

  open(roomKey: string): boolean {
    const spec = this.decorManager.getRoomGridSpec(roomKey);
    if (!spec) return false;

    this.grid = spec;
    this.draftItems = this.decorManager.getSavedItems(roomKey);
    this.dirty = false;
    this.confirmOpen = false;
    this.roomBookCounts = {};
    this.roomArchivedBooks = [];
    this.pendingBookSlot = null;
    this.pendingDeleteBookTarget = null;
    this.toolMode = "place";
    this.selectedAssetId = null;
    this.selectedRemoveItemId = null;
    this.currentRot = 0;
    this.lastPointerClient = null;
    this.active = true;

    this.floorPlane.set(new THREE.Vector3(0, 1, 0), -spec.floorY);
    this.buildRoomGridVisuals(spec);
    this.rebuildGhostMesh();
    this.refreshSlotMarkers();
    this.clearGroupChildren(this.removeHighlightGroup);

    this.helperGroup.visible = true;
    this.decorManager.previewRoomItems(roomKey, this.draftItems);
    this.callbacks.enterDecorView(spec);
    this.renderUI();
    this.bindEvents();

    // Load room guestbook entry counts & restorable archived guestbooks in background
    void fetchRoomBookEntryCounts(roomKey)
      .then((res) => {
        if (this.active && this.grid?.roomKey === roomKey) {
          this.roomBookCounts = res.counts || {};
        }
      })
      .catch(() => {});
    void fetchArchivedGuestbooks({ roomKey, activeOnly: true })
      .then((res) => {
        if (this.active && this.grid?.roomKey === roomKey) {
          this.roomArchivedBooks = res.archives || [];
        }
      })
      .catch(() => {});

    return true;
  }

  markSaved(): void {
    this.dirty = false;
    this.updateTopStatus();
  }

  requestClose(): void {
    if (!this.active) return;
    if (this.dirty) {
      this.showUnsavedConfirm(true);
      return;
    }
    this.closeInternal(false);
  }

  saveCurrent(): void {
    if (!this.active || !this.grid) return;
    const itemsCopy = this.draftItems.map((it) => ({ ...it }));
    this.callbacks.onSave(
      this.grid.roomKey,
      this.grid.floor,
      this.grid.room.name,
      itemsCopy,
    );
    this.dirty = false;
    this.updateTopStatus();
    this.callbacks.onToast(`已保存「${this.grid.room.name}」装修方案`, 2000);
  }

  forceCloseWithoutSave(): void {
    if (!this.active) return;
    this.closeInternal(true);
  }

  private closeInternal(restoreSaved: boolean): void {
    if (!this.active) return;
    const rk = this.grid?.roomKey || "";
    this.active = false;
    this.confirmOpen = false;
    this.unbindEvents();
    this.helperGroup.visible = false;
    this.selectedRemoveItemId = null;
    this.clearGhost();
    this.clearGroupChildren(this.gridLinesGroup);
    this.clearGroupChildren(this.slotMarkersGroup);
    this.clearGroupChildren(this.removeHighlightGroup);
    this.rootEl.innerHTML = "";

    if (rk) {
      if (restoreSaved) {
        this.decorManager.restoreSavedRoom(rk);
      }
      this.callbacks.onExitReleaseLock(rk);
    }
    this.grid = null;
    this.callbacks.exitDecorView();
  }

  private clearGroupChildren(g: THREE.Group): void {
    while (g.children.length > 0) {
      const ch = g.children[0];
      g.remove(ch);
      ch.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) m.dispose();
        }
      });
    }
  }

  private clearGhost(): void {
    if (this.ghostGroup) {
      this.helperGroup.remove(this.ghostGroup);
      this.ghostGroup = null;
      this.ghostAssetId = null;
    }
  }

  private buildRoomGridVisuals(grid: RoomGridSpec): void {
    this.clearGroupChildren(this.gridLinesGroup);
    const y = grid.floorY + 0.018;
    const x0 = grid.originX;
    const z0 = grid.originZ;
    const x1 = x0 + grid.cols * DECOR_CELL_SIZE;
    const z1 = z0 + grid.rows * DECOR_CELL_SIZE;

    const verts: number[] = [];
    for (let c = 0; c <= grid.cols; c++) {
      const x = x0 + c * DECOR_CELL_SIZE;
      verts.push(x, y, z0, x, y, z1);
    }
    for (let r = 0; r <= grid.rows; r++) {
      const z = z0 + r * DECOR_CELL_SIZE;
      verts.push(x0, y, z, x1, y, z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x5c7ea3,
      transparent: true,
      opacity: 0.48,
    });
    this.gridLinesGroup.add(new THREE.LineSegments(geo, lineMat));

    // Red translucent no-build tiles for doorway clearance
    if (grid.blockedCells.size > 0) {
      const tileGeo = new THREE.PlaneGeometry(DECOR_CELL_SIZE * 0.92, DECOR_CELL_SIZE * 0.92);
      const tileMat = new THREE.MeshBasicMaterial({
        color: 0xd94b4b,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (const key of grid.blockedCells) {
        const [gxStr, gzStr] = key.split(",");
        const gx = Number(gxStr);
        const gz = Number(gzStr);
        const tile = new THREE.Mesh(tileGeo, tileMat);
        tile.rotation.x = -Math.PI / 2;
        tile.position.set(
          x0 + (gx + 0.5) * DECOR_CELL_SIZE,
          y + 0.004,
          z0 + (gz + 0.5) * DECOR_CELL_SIZE,
        );
        this.gridLinesGroup.add(tile);
      }
    }
  }

  private refreshSlotMarkers(): void {
    this.clearGroupChildren(this.slotMarkersGroup);
    if (!this.grid || this.toolMode !== "place" || !this.selectedAssetId) return;
    const spec = DECOR_ASSET_BY_ID.get(this.selectedAssetId);
    if (!spec || (spec.placement !== "any_desk" && spec.placement !== "table_only")) return;

    const slots = enumerateDesktopSlots(this.grid, this.draftItems, this.selectedAssetId);
    for (const s of slots) {
      const color = !s.compatible ? 0xd9534f : s.occupied ? 0x8a95a0 : 0x2ec4b6;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.17, 18),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: s.compatible && !s.occupied ? 0.88 : 0.32,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.worldX, s.worldY + 0.015, s.worldZ);
      this.slotMarkersGroup.add(ring);
    }
  }

  private rebuildGhostMesh(): void {
    this.clearGhost();
    if (this.toolMode !== "place" || !this.selectedAssetId) return;

    const g = buildDecorAssetMesh(this.selectedAssetId);
    if (this.selectedAssetId === "pc_set") {
      const tower = buildPcTowerMesh();
      tower.position.set(0.16, -0.75, -0.18);
      g.add(tower);
    }
    this.tintGroupAsGhost(g, true);
    g.visible = false;
    this.ghostGroup = g;
    this.ghostAssetId = this.selectedAssetId;
    this.helperGroup.add(g);
  }

  private tintGroupAsGhost(group: THREE.Group, valid: boolean): void {
    const col = valid ? 0x34d399 : 0xf87171;
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const ghostMat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      mesh.material = ghostMat;
    });
  }

  private setGhostTint(valid: boolean): void {
    if (!this.ghostGroup) return;
    const col = valid ? 0x34d399 : 0xf87171;
    this.ghostGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.color) {
        mat.color.setHex(col);
        mat.emissive.setHex(col);
      }
    });
  }

  private updateHoverFromPointer(clientX: number, clientY: number): void {
    if (!this.active || !this.grid) return;
    const canvas = this.callbacks.getCanvas();
    const rect = canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    if (this.toolMode !== "place" || !this.selectedAssetId) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      this.ghostValid = false;
      return;
    }

    if (this.ghostAssetId !== this.selectedAssetId) {
      this.rebuildGhostMesh();
    }
    if (!this.ghostGroup) return;

    const spec = DECOR_ASSET_BY_ID.get(this.selectedAssetId);
    if (!spec) return;

    this.raycaster.setFromCamera(this.pointerNdc, this.callbacks.getCamera());
    const hit = this.raycaster.ray.intersectPlane(this.floorPlane, this.hitPoint);
    if (!hit) {
      this.ghostGroup.visible = false;
      this.ghostValid = false;
      return;
    }

    // Desktop item placement -> snap to nearest desktop slot
    if (spec.placement === "any_desk" || spec.placement === "table_only") {
      // Intersect tabletop plane (~floorY + 0.74m) for accurate desktop pointer aiming
      const deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(this.grid.floorY + 0.74));
      const deskHit = new THREE.Vector3();
      this.raycaster.ray.intersectPlane(deskPlane, deskHit);
      const refPt = deskHit || this.hitPoint;

      const slots = enumerateDesktopSlots(this.grid, this.draftItems, this.selectedAssetId);
      let best: DesktopSlotCandidate | null = null;
      let bestDist = 1.65;
      for (const s of slots) {
        if (!s.compatible || s.occupied) continue;
        const d = Math.hypot(s.worldX - refPt.x, s.worldZ - refPt.z);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }

      if (best) {
        this.ghostSlot = best;
        this.ghostValid = true;
        this.ghostReason = "";
        this.ghostGroup.visible = true;
        this.ghostGroup.position.set(best.worldX, best.worldY, best.worldZ);
        this.ghostGroup.rotation.set(0, best.rotY + (this.currentRot * Math.PI) / 2, 0);
        this.setGhostTint(true);
      } else {
        this.ghostSlot = null;
        this.ghostValid = false;
        this.ghostReason =
          spec.placement === "table_only"
            ? "请先放置双人桌 / 四人桌 / 六人桌，再将此物品放到桌面青色圆点上"
            : "请先放置课桌或桌子，再将书本放到桌面青色圆点上";
        this.ghostGroup.visible = true;
        this.ghostGroup.position.set(refPt.x, this.grid.floorY + 0.75, refPt.z);
        this.ghostGroup.rotation.set(0, (this.currentRot * Math.PI) / 2, 0);
        this.setGhostTint(false);
      }
      this.updateStatusHint();
      return;
    }

    // Floor or wall item placement -> snap to 0.5m grid
    this.ghostSlot = null;
    let rot = this.currentRot;
    const { effW: rawW, effD: rawD } = getEffectiveSpan(spec, rot);
    let gx = Math.round((this.hitPoint.x - this.grid.originX) / DECOR_CELL_SIZE - rawW * 0.5);
    let gz = Math.round((this.hitPoint.z - this.grid.originZ) / DECOR_CELL_SIZE - rawD * 0.5);

    // Smart auto-snap to nearest wall for wall-mounted items (blackboard_podium)
    if (spec.placement === "wall") {
      const distN = Math.abs(this.hitPoint.z - this.grid.originZ);
      const distS = Math.abs(this.hitPoint.z - (this.grid.originZ + this.grid.rows * DECOR_CELL_SIZE));
      const distW = Math.abs(this.hitPoint.x - this.grid.originX);
      const distE = Math.abs(this.hitPoint.x - (this.grid.originX + this.grid.cols * DECOR_CELL_SIZE));
      const m = Math.min(distN, distS, distW, distE);
      if (m === distN) {
        rot = 0;
        const sp = getEffectiveSpan(spec, rot);
        gz = 0;
        gx = Math.max(0, Math.min(this.grid.cols - sp.effW, Math.round((this.hitPoint.x - this.grid.originX) / DECOR_CELL_SIZE - sp.effW * 0.5)));
      } else if (m === distW) {
        rot = 1;
        const sp = getEffectiveSpan(spec, rot);
        gx = 0;
        gz = Math.max(0, Math.min(this.grid.rows - sp.effD, Math.round((this.hitPoint.z - this.grid.originZ) / DECOR_CELL_SIZE - sp.effD * 0.5)));
      } else if (m === distS) {
        rot = 2;
        const sp = getEffectiveSpan(spec, rot);
        gz = this.grid.rows - sp.effD;
        gx = Math.max(0, Math.min(this.grid.cols - sp.effW, Math.round((this.hitPoint.x - this.grid.originX) / DECOR_CELL_SIZE - sp.effW * 0.5)));
      } else {
        rot = 3;
        const sp = getEffectiveSpan(spec, rot);
        gx = this.grid.cols - sp.effW;
        gz = Math.max(0, Math.min(this.grid.rows - sp.effD, Math.round((this.hitPoint.z - this.grid.originZ) / DECOR_CELL_SIZE - sp.effD * 0.5)));
      }
      this.currentRot = rot;
    }

    const { effW, effD } = getEffectiveSpan(spec, rot);
    const check = validateFloorPlacement(this.grid, this.draftItems, this.selectedAssetId, gx, gz, rot);
    this.ghostGx = gx;
    this.ghostGz = gz;
    this.ghostRot = rot;
    this.ghostValid = check.ok;
    this.ghostReason = check.reason || "";

    this.ghostGroup.visible = true;
    this.ghostGroup.position.set(
      this.grid.originX + (gx + effW * 0.5) * DECOR_CELL_SIZE,
      this.grid.floorY,
      this.grid.originZ + (gz + effD * 0.5) * DECOR_CELL_SIZE,
    );
    this.ghostGroup.rotation.set(0, (rot * Math.PI) / 2, 0);
    this.setGhostTint(check.ok);
    this.updateStatusHint();
  }

  private tryPlaceAtGhost(): void {
    if (!this.active || !this.grid || !this.selectedAssetId) return;
    if (!this.ghostValid) {
      if (this.ghostReason) this.callbacks.onToast(this.ghostReason, 1800);
      return;
    }

    const spec = DECOR_ASSET_BY_ID.get(this.selectedAssetId);
    if (!spec) return;

    // Discussion 05: When placing a book_set in a room with un-restored archived guestbooks,
    // offer to restore an archived book (preserving its original itemId & history) or use a blank book!
    if (this.selectedAssetId === "book_set" && this.ghostSlot) {
      const activeIds = new Set(this.draftItems.map((it) => it.id));
      const restorable = this.roomArchivedBooks.filter((a) => !activeIds.has(a.itemId));
      if (restorable.length > 0) {
        this.pendingBookSlot = {
          parentId: this.ghostSlot.parentId,
          slotIndex: this.ghostSlot.slotIndex,
        };
        this.renderArchivePromptOverlay(restorable);
        return;
      }
    }

    this.commitPlaceAtGhost();
  }

  private commitPlaceAtGhost(
    forcedId?: string,
    forcedSlot?: { parentId: string; slotIndex: number },
  ): void {
    if (!this.active || !this.grid || !this.selectedAssetId) return;
    const spec = DECOR_ASSET_BY_ID.get(this.selectedAssetId);
    if (!spec) return;

    const id = forcedId || `it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let nextItem: DecorItem;
    if (spec.placement === "any_desk" || spec.placement === "table_only") {
      const slot = forcedSlot || this.ghostSlot;
      if (!slot) return;
      nextItem = {
        id,
        assetId: this.selectedAssetId,
        gx: 0,
        gz: 0,
        rot: this.currentRot,
        parentId: slot.parentId,
        slotIndex: slot.slotIndex,
      };
    } else {
      nextItem = {
        id,
        assetId: this.selectedAssetId,
        gx: this.ghostGx,
        gz: this.ghostGz,
        rot: this.ghostRot,
      };
    }

    this.draftItems.push(nextItem);
    this.dirty = true;
    this.decorManager.previewRoomItems(this.grid.roomKey, this.draftItems);
    this.refreshSlotMarkers();
    this.updateTopStatus();
  }

  private renderArchivePromptOverlay(restorable: GuestbookArchiveSummary[]): void {
    this.rootEl.querySelector("#decor-book-restore-modal")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "decor-book-restore-modal";
    wrap.className = "modal-backdrop";
    wrap.style.zIndex = "90";
    wrap.innerHTML = `
      <div class="exit-dialog" style="width:min(440px, 94vw); text-align:left;">
        <div class="exit-dialog-title" style="margin-bottom:6px;">检测到本教室的归档留言本</div>
        <div style="font-size:12.5px; color:var(--muted-foreground); margin-bottom:12px; line-height:1.55;">
          请选择找回旧留言本（保留全部历史文字与涂鸦），或放置一本全新的空白留言本：
        </div>
        <div style="display:flex; flex-direction:column; gap:7px; max-height:210px; overflow-y:auto; margin-bottom:14px;">
          ${restorable
            .map(
              (a) => `
            <button type="button" class="radio-track-item" data-restore-item="${a.itemId}" style="width:100%; text-align:left; padding:9px 11px;">
              <div style="display:flex; flex-direction:column; gap:2px; min-width:0; flex:1;">
                <strong style="font-size:13px;">旧留言本（${a.entryCount} 条留言）</strong>
                <span style="font-size:11.5px; color:var(--muted-foreground); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${a.latestSnippet.replace(/</g, "&lt;")}</span>
              </div>
              <span style="font-size:12px; color:var(--primary); font-weight:600; flex-shrink:0;">找回</span>
            </button>
          `,
            )
            .join("")}
        </div>
        <div class="exit-dialog-actions" style="justify-content:flex-end;">
          <button id="decor-restore-cancel" class="btn btn-ghost" type="button">取消</button>
          <button id="decor-restore-blank" class="btn btn-primary" style="width:auto;" type="button">使用全新空白本</button>
        </div>
      </div>
    `;
    const slot = this.pendingBookSlot;
    wrap.querySelector("#decor-restore-cancel")?.addEventListener("click", () => {
      this.pendingBookSlot = null;
      wrap.remove();
    });
    wrap.querySelector("#decor-restore-blank")?.addEventListener("click", () => {
      this.pendingBookSlot = null;
      wrap.remove();
      if (slot) this.commitPlaceAtGhost(undefined, slot);
    });
    wrap.querySelectorAll<HTMLButtonElement>("[data-restore-item]").forEach((btn) => {
      btn.onclick = () => {
        const oldId = btn.dataset.restoreItem!;
        this.pendingBookSlot = null;
        wrap.remove();
        if (slot) {
          this.commitPlaceAtGhost(oldId, slot);
          this.callbacks.onToast("已找回旧留言本（保存装修后生效）", 2200);
        }
      };
    });
    this.rootEl.appendChild(wrap);
  }

  private findDecorItemId(obj: THREE.Object3D | null): string | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (typeof cur.userData?.decorItemId === "string") {
        return cur.userData.decorItemId;
      }
      cur = cur.parent;
    }
    return null;
  }

  private pickItemUnderPointer(clientX: number, clientY: number): string | null {
    if (!this.active || !this.grid) return null;
    const roomGroup = this.decorManager.getRoomGroup(this.grid.roomKey);
    if (!roomGroup) return null;

    const canvas = this.callbacks.getCanvas();
    const rect = canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.callbacks.getCamera());
    const hits = this.raycaster.intersectObjects(roomGroup.children, true);
    if (hits.length === 0) return null;

    // Collect distinct hit items along the ray with their nearest hit distance & hit point
    const orderedIds: Array<{ id: string; dist: number; point: THREE.Vector3 }> = [];
    const seen = new Set<string>();
    for (const h of hits) {
      const id = this.findDecorItemId(h.object);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      orderedIds.push({ id, dist: h.distance, point: h.point.clone() });
    }
    if (orderedIds.length === 0) return null;

    // Prefer desktop child items over their parent table when both are hit by the ray
    const desktopHit = orderedIds.find((entry) => {
      const it = this.draftItems.find((d) => d.id === entry.id);
      if (!it) return false;
      const spec = DECOR_ASSET_BY_ID.get(it.assetId);
      return spec?.placement === "any_desk" || spec?.placement === "table_only";
    });
    if (desktopHit) {
      // If the desktop item is already selected and a parent table is also under cursor, clicking again cycles to parent
      if (desktopHit.id === this.selectedRemoveItemId && orderedIds.length > 1) {
        const other = orderedIds.find((o) => o.id !== desktopHit.id);
        if (other) return other.id;
      }
      return desktopHit.id;
    }

    // Even if ray slipped through a gap on a desktop item onto the parent table,
    // check whether a desktop child sits directly at the clicked XZ point on that parent.
    const primary = orderedIds[0];
    const childrenOnParent = this.draftItems.filter((it) => it.parentId === primary.id);
    if (childrenOnParent.length > 0) {
      let closestChildId: string | null = null;
      let closestChildDist = 0.28;
      for (const ch of childrenOnParent) {
        const chMeshes = roomGroup.children.filter(
          (o) => o.userData?.decorItemId === ch.id,
        );
        for (const obj of chMeshes) {
          const box = new THREE.Box3().setFromObject(obj);
          if (box.isEmpty()) continue;
          const cx = (box.min.x + box.max.x) * 0.5;
          const cz = (box.min.z + box.max.z) * 0.5;
          const inside =
            primary.point.x >= box.min.x - 0.06 &&
            primary.point.x <= box.max.x + 0.06 &&
            primary.point.z >= box.min.z - 0.06 &&
            primary.point.z <= box.max.z + 0.06;
          const d = Math.hypot(primary.point.x - cx, primary.point.z - cz);
          if ((inside || d < closestChildDist) && d < closestChildDist) {
            closestChildDist = d;
            closestChildId = ch.id;
          }
        }
      }
      if (closestChildId && closestChildId !== this.selectedRemoveItemId) {
        return closestChildId;
      }
    }

    return primary.id;
  }

  private selectItemForRemoval(clientX: number, clientY: number): void {
    const picked = this.pickItemUnderPointer(clientX, clientY);
    if (!picked) {
      this.clearRemoveSelection();
      return;
    }
    this.selectedRemoveItemId = picked;
    this.refreshRemoveHighlight();
    this.renderUI();
  }

  private clearRemoveSelection(): void {
    if (this.selectedRemoveItemId === null) return;
    this.selectedRemoveItemId = null;
    this.clearGroupChildren(this.removeHighlightGroup);
    this.renderUI();
  }

  private deleteSelectedRemoveItem(skipBookConfirm = false): void {
    if (!this.active || !this.grid || !this.selectedRemoveItemId) return;
    const targetId = this.selectedRemoveItemId;
    const targetItem = this.draftItems.find((it) => it.id === targetId);
    if (!targetItem) {
      this.clearRemoveSelection();
      return;
    }

    // Discussion 05: Check if target (or any desktop child book_set on it) has guestbook entries
    if (!skipBookConfirm) {
      const affectedBooks = this.draftItems.filter(
        (it) =>
          it.assetId === "book_set" &&
          (it.id === targetId || it.parentId === targetId),
      );
      const totalEntries = affectedBooks.reduce(
        (sum, b) => sum + (this.roomBookCounts[b.id] || 0),
        0,
      );
      if (totalEntries > 0) {
        const spec = DECOR_ASSET_BY_ID.get(targetItem.assetId);
        this.pendingDeleteBookTarget = {
          itemId: targetId,
          totalEntries,
          label: spec?.name || "书本",
        };
        this.renderDeleteBookConfirmOverlay();
        return;
      }
    }

    const spec = DECOR_ASSET_BY_ID.get(targetItem.assetId);
    const removedRecorder = this.draftItems.some(
      (it) =>
        it.assetId === "cassette_recorder" &&
        (it.id === targetId || it.parentId === targetId),
    );
    const before = this.draftItems.length;
    // Remove only the selected item (and desktop children attached to it if the selected item itself is a parent desk/table)
    this.draftItems = this.draftItems.filter(
      (it) => it.id !== targetId && it.parentId !== targetId,
    );
    const removedCount = before - this.draftItems.length;
    this.selectedRemoveItemId = null;
    this.clearGroupChildren(this.removeHighlightGroup);

    if (removedCount > 0) {
      this.dirty = true;
      this.decorManager.previewRoomItems(this.grid.roomKey, this.draftItems);
      this.refreshSlotMarkers();
      this.updateTopStatus();
      const extra = removedCount > 1 ? `（含桌面 ${removedCount - 1} 件物品）` : "";
      const tapeHint = removedRecorder ? "；机内磁带保存后将自动归档至校史馆 1F" : "";
      this.callbacks.onToast(`已删除「${spec?.name || "物品"}」${extra}${tapeHint}`, removedRecorder ? 2800 : 1600);
    }
    this.renderUI();
  }

  private renderDeleteBookConfirmOverlay(): void {
    this.rootEl.querySelector("#decor-del-book-modal")?.remove();
    const info = this.pendingDeleteBookTarget;
    if (!info) return;
    const wrap = document.createElement("div");
    wrap.id = "decor-del-book-modal";
    wrap.className = "modal-backdrop";
    wrap.style.zIndex = "90";
    wrap.innerHTML = `
      <div class="exit-dialog" style="width:min(400px, 92vw);">
        <div class="exit-dialog-title">书本内已有 ${info.totalEntries} 条留言</div>
        <div style="font-size:12.5px; color:var(--muted-foreground); margin:6px 0 16px; line-height:1.6;">
          移除「${info.label}」并保存装修后，留言不会丢失——将自动归档至<strong>「校史馆 1F 档案书架」</strong>供所有人翻阅，且下次在本教室放书时可一键找回。
        </div>
        <div class="exit-dialog-actions">
          <button id="decor-del-book-cancel" class="btn btn-ghost" type="button">取消</button>
          <button id="decor-del-book-ok" class="btn btn-primary" style="width:auto;" type="button">确认移除并归档</button>
        </div>
      </div>
    `;
    wrap.querySelector("#decor-del-book-cancel")?.addEventListener("click", () => {
      this.pendingDeleteBookTarget = null;
      wrap.remove();
    });
    wrap.querySelector("#decor-del-book-ok")?.addEventListener("click", () => {
      this.pendingDeleteBookTarget = null;
      wrap.remove();
      this.deleteSelectedRemoveItem(true);
    });
    this.rootEl.appendChild(wrap);
  }

  private refreshRemoveHighlight(): void {
    this.clearGroupChildren(this.removeHighlightGroup);
    if (!this.active || !this.grid || !this.selectedRemoveItemId) return;
    const roomGroup = this.decorManager.getRoomGroup(this.grid.roomKey);
    if (!roomGroup) return;

    const unionBox = new THREE.Box3();
    let found = false;
    for (const child of roomGroup.children) {
      if (child.userData?.decorItemId === this.selectedRemoveItemId) {
        const b = new THREE.Box3().setFromObject(child);
        if (!b.isEmpty()) {
          unionBox.union(b);
          found = true;
        }
      }
    }
    if (!found || unionBox.isEmpty()) return;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    unionBox.getSize(size);
    unionBox.getCenter(center);

    const pad = 0.05;
    const boxGeo = new THREE.BoxGeometry(
      Math.max(0.18, size.x + pad * 2),
      Math.max(0.12, size.y + pad),
      Math.max(0.18, size.z + pad * 2),
    );
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();

    const wire = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0xff4d4f, depthTest: false }),
    );
    wire.renderOrder = 999;
    wire.position.copy(center);
    this.removeHighlightGroup.add(wire);

    // Translucent top highlight cap so selection is unmistakable from 90° top-down view
    const cap = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(0.18, size.x + pad * 2), Math.max(0.18, size.z + pad * 2)),
      new THREE.MeshBasicMaterial({
        color: 0xff4d4f,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(center.x, unionBox.max.y + 0.03, center.z);
    cap.renderOrder = 998;
    this.removeHighlightGroup.add(cap);
  }

  private rotateCurrentAsset(): void {
    this.currentRot = (this.currentRot + 1) % 4;
    if (this.ghostGroup && this.ghostGroup.visible) {
      const baseRotY = this.ghostSlot ? this.ghostSlot.rotY : 0;
      this.ghostGroup.rotation.y = baseRotY + (this.currentRot * Math.PI) / 2;
    }
    if (this.lastPointerClient && this.toolMode === "place" && this.selectedAssetId) {
      this.updateHoverFromPointer(this.lastPointerClient.x, this.lastPointerClient.y);
    }
  }

  private cancelSelection(): void {
    if (this.toolMode === "remove") {
      if (this.selectedRemoveItemId !== null) {
        this.clearRemoveSelection();
      } else {
        this.toolMode = "place";
        this.renderUI();
      }
      return;
    }
    if (this.selectedAssetId !== null || this.ghostGroup !== null) {
      this.selectedAssetId = null;
      this.ghostValid = false;
      this.ghostReason = "";
      this.ghostSlot = null;
      this.clearGhost();
      this.refreshSlotMarkers();
      this.renderUI();
    }
  }

  private onPointerMove = (e: MouseEvent) => {
    if (!this.active || this.confirmOpen) return;
    if (e.target !== this.callbacks.getCanvas()) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      return;
    }
    this.lastPointerClient = { x: e.clientX, y: e.clientY };
    this.updateHoverFromPointer(e.clientX, e.clientY);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.active || this.confirmOpen) return;

    // Right-click cancels currently selected item (in remove mode) or selected asset (in place mode)
    if (e.button === 2) {
      e.preventDefault();
      this.cancelSelection();
      return;
    }

    const canvas = this.callbacks.getCanvas();
    if (e.target !== canvas) return;

    if (e.button === 0) {
      if (this.toolMode === "remove") {
        this.selectItemForRemoval(e.clientX, e.clientY);
      } else if (this.selectedAssetId) {
        this.lastPointerClient = { x: e.clientX, y: e.clientY };
        this.updateHoverFromPointer(e.clientX, e.clientY);
        this.tryPlaceAtGhost();
      }
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    if (!this.active) return;
    e.preventDefault();
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.active || this.confirmOpen) return;
    if (e.target !== this.callbacks.getCanvas()) return;
    this.callbacks.orbitDecorView(0, e.deltaY * 0.012);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.active) return;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (this.confirmOpen) {
        this.showUnsavedConfirm(false);
      } else if (this.selectedRemoveItemId !== null) {
        this.clearRemoveSelection();
      } else if (this.toolMode === "remove") {
        this.setToolMode("place");
      } else if (this.selectedAssetId !== null) {
        this.cancelSelection();
      } else {
        this.requestClose();
      }
      return;
    }

    if (this.confirmOpen) return;

    if ((e.key === "s" || e.key === "S") && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      this.saveCurrent();
      return;
    }
    if ((e.key === "r" || e.key === "R") && !e.repeat) {
      e.preventDefault();
      this.rotateCurrentAsset();
      return;
    }
    if ((e.key === "q" || e.key === "Q") && !e.repeat) {
      e.preventDefault();
      this.callbacks.orbitDecorView(Math.PI / 2);
      return;
    }
    if ((e.key === "e" || e.key === "E") && !e.repeat) {
      e.preventDefault();
      this.callbacks.orbitDecorView(-Math.PI / 2);
      return;
    }
    if ((e.key === "x" || e.key === "X") && !e.repeat) {
      e.preventDefault();
      this.setToolMode(this.toolMode === "place" ? "remove" : "place");
      return;
    }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.repeat) {
      if (this.toolMode === "remove" && this.selectedRemoveItemId) {
        e.preventDefault();
        this.deleteSelectedRemoveItem();
      }
    }
  };

  private bindEvents(): void {
    window.addEventListener("mousemove", this.onPointerMove);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("wheel", this.onWheel, { passive: true });
    window.addEventListener("keydown", this.onKeyDown, true);
  }

  private unbindEvents(): void {
    window.removeEventListener("mousemove", this.onPointerMove);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown, true);
  }

  private setToolMode(mode: EditorToolMode): void {
    this.toolMode = mode;
    this.selectedRemoveItemId = null;
    this.clearGroupChildren(this.removeHighlightGroup);
    if (mode === "remove") {
      this.selectedAssetId = null;
      this.clearGhost();
    } else {
      this.rebuildGhostMesh();
    }
    this.refreshSlotMarkers();
    this.renderUI();
  }

  private selectAsset(id: DecorAssetId): void {
    this.selectedAssetId = id;
    this.selectedRemoveItemId = null;
    this.clearGroupChildren(this.removeHighlightGroup);
    this.toolMode = "place";
    this.rebuildGhostMesh();
    this.refreshSlotMarkers();
    this.renderUI();
  }

  private updateTopStatus(): void {
    if (this.dirtyBadgeEl) {
      this.dirtyBadgeEl.textContent = this.dirty ? "未保存" : "已保存";
      this.dirtyBadgeEl.className = `decor-status-pill ${this.dirty ? "dirty" : "clean"}`;
    }
    if (this.countBadgeEl) {
      this.countBadgeEl.textContent = `${this.draftItems.length} 件家具`;
    }
  }

  private updateStatusHint(): void {
    if (!this.statusHintEl) return;
    if (this.toolMode === "remove") {
      if (this.selectedRemoveItemId) {
        const it = this.draftItems.find((d) => d.id === this.selectedRemoveItemId);
        const spec = it ? DECOR_ASSET_BY_ID.get(it.assetId) : null;
        const childCount = this.draftItems.filter((d) => d.parentId === this.selectedRemoveItemId).length;
        const childNote = childCount > 0 ? `（含桌面 ${childCount} 件物品）` : "";
        this.statusHintEl.textContent = `已选中「${spec?.name || "物品"}」${childNote} — 按 Backspace 删除，右键/ESC 取消选择`;
        this.statusHintEl.className = "decor-hint-line warn";
      } else {
        this.statusHintEl.textContent = "删除模式：左键点击物品进行选中，再按 Backspace 删除（右键/ESC 退出）";
        this.statusHintEl.className = "decor-hint-line warn";
      }
      return;
    }
    if (!this.selectedAssetId) {
      this.statusHintEl.textContent = "请在下方点击选择要摆放的家具资产（右键可随时取消选择）";
      this.statusHintEl.className = "decor-hint-line";
      return;
    }
    const spec = DECOR_ASSET_BY_ID.get(this.selectedAssetId);
    if (!this.ghostValid && this.ghostReason) {
      this.statusHintEl.textContent = this.ghostReason;
      this.statusHintEl.className = "decor-hint-line warn";
    } else {
      this.statusHintEl.textContent = spec?.hint || "";
      this.statusHintEl.className = "decor-hint-line";
    }
  }

  private showUnsavedConfirm(show: boolean): void {
    this.confirmOpen = show;
    if (this.confirmBackdropEl) {
      this.confirmBackdropEl.classList.toggle("hidden", !show);
    }
  }

  private renderUI(): void {
    if (!this.active || !this.grid) {
      this.rootEl.innerHTML = "";
      return;
    }

    const filtered =
      this.selectedCategory === "all"
        ? DECOR_ASSET_CATALOG
        : DECOR_ASSET_CATALOG.filter((a) => a.category === this.selectedCategory);

    this.rootEl.innerHTML = `
      <div class="decor-overlay">
        <div class="decor-topbar">
          <div class="decor-top-left">
            <span class="decor-room-title">${this.grid.floor}F ${this.grid.room.name}</span>
            <span id="decor-count-badge" class="decor-status-pill">${this.draftItems.length} 件</span>
            <span id="decor-dirty-badge" class="decor-status-pill ${this.dirty ? "dirty" : "clean"}">${this.dirty ? "未保存" : "已保存"}</span>
          </div>
          <div class="decor-top-actions">
            <button id="decor-mode-place" class="decor-btn ${this.toolMode === "place" ? "active" : ""}" type="button">放置</button>
            <button id="decor-mode-remove" class="decor-btn ${this.toolMode === "remove" ? "active danger" : ""}" type="button">删除 [X]</button>
            ${
              this.toolMode === "remove" && this.selectedRemoveItemId
                ? `<button id="decor-btn-delete-selected" class="decor-btn active danger" type="button">删除选中</button>`
                : ""
            }
            <button id="decor-btn-rotate" class="decor-btn" type="button">旋转 [R]</button>
            <button id="decor-btn-clear" class="decor-btn" type="button">清空</button>
            <button id="decor-btn-save" class="decor-btn primary" type="button">保存 [S]</button>
            <button id="decor-btn-exit" class="decor-btn" type="button">退出 [ESC]</button>
          </div>
        </div>

        <div class="decor-bottom-dock">
          <div class="decor-dock-head">
            <div class="decor-cat-tabs">
              ${CATEGORIES.map(
                (c) =>
                  `<button class="decor-cat-tab ${this.selectedCategory === c.id ? "active" : ""}" data-cat="${c.id}" type="button">${c.label}</button>`,
              ).join("")}
            </div>
            <div id="decor-hint-line" class="decor-hint-line"></div>
          </div>
          <div id="decor-palette-grid" class="decor-palette-grid">
            ${filtered
              .map((a) => {
                const sizeTag =
                  a.placement === "any_desk" || a.placement === "table_only"
                    ? "桌面"
                    : a.placement === "wall"
                      ? `${a.spanX}×${a.spanZ} 靠墙`
                      : `${a.spanX}×${a.spanZ}`;
                const activeCls =
                  this.toolMode === "place" && this.selectedAssetId === a.id ? "selected" : "";
                return `
                  <button class="decor-asset-card ${activeCls}" data-asset="${a.id}" type="button">
                    <span class="decor-asset-icon">${decorFlatIcon(a.id, 24)}</span>
                    <span class="decor-asset-name">${a.name}</span>
                    <span class="decor-asset-size">${sizeTag}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>

        <div id="decor-unsaved-modal" class="modal-backdrop ${this.confirmOpen ? "" : "hidden"}">
          <div class="exit-dialog" style="width:min(360px,92vw);">
            <div class="exit-dialog-title">装修方案尚未保存，是否退出？</div>
            <div class="exit-dialog-actions" style="flex-wrap:wrap;justify-content:center;">
              <button id="decor-confirm-cancel" class="btn btn-ghost" type="button">继续装修</button>
              <button id="decor-confirm-discard" class="btn btn-ghost" type="button" style="color:#c94a4a;">不保存退出</button>
              <button id="decor-confirm-save-exit" class="btn btn-primary" style="width:auto;" type="button">保存并退出</button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.statusHintEl = document.getElementById("decor-hint-line");
    this.dirtyBadgeEl = document.getElementById("decor-dirty-badge");
    this.countBadgeEl = document.getElementById("decor-count-badge");
    this.paletteGridEl = document.getElementById("decor-palette-grid");
    this.confirmBackdropEl = document.getElementById("decor-unsaved-modal");
    this.updateStatusHint();

    document.getElementById("decor-mode-place")!.onclick = () => this.setToolMode("place");
    document.getElementById("decor-mode-remove")!.onclick = () => this.setToolMode("remove");
    const delSelectedBtn = document.getElementById("decor-btn-delete-selected");
    if (delSelectedBtn) {
      delSelectedBtn.onclick = () => this.deleteSelectedRemoveItem();
    }
    document.getElementById("decor-btn-rotate")!.onclick = () => {
      this.rotateCurrentAsset();
    };
    document.getElementById("decor-btn-clear")!.onclick = () => {
      if (!this.grid || this.draftItems.length === 0) return;
      this.draftItems = [];
      this.selectedRemoveItemId = null;
      this.clearGroupChildren(this.removeHighlightGroup);
      this.dirty = true;
      this.decorManager.previewRoomItems(this.grid.roomKey, this.draftItems);
      this.refreshSlotMarkers();
      this.updateTopStatus();
      this.renderUI();
    };
    document.getElementById("decor-btn-save")!.onclick = () => this.saveCurrent();
    document.getElementById("decor-btn-exit")!.onclick = () => this.requestClose();

    document.getElementById("decor-confirm-cancel")!.onclick = () => this.showUnsavedConfirm(false);
    document.getElementById("decor-confirm-discard")!.onclick = () => this.closeInternal(true);
    document.getElementById("decor-confirm-save-exit")!.onclick = () => {
      this.saveCurrent();
      this.closeInternal(false);
    };
    this.confirmBackdropEl!.onclick = (e) => {
      if (e.target === this.confirmBackdropEl) this.showUnsavedConfirm(false);
    };

    this.rootEl.querySelectorAll<HTMLButtonElement>(".decor-cat-tab").forEach((btn) => {
      btn.onclick = () => {
        this.selectedCategory = (btn.dataset.cat as "all" | DecorCategory) || "all";
        this.renderUI();
      };
    });

    this.paletteGridEl?.querySelectorAll<HTMLButtonElement>(".decor-asset-card").forEach((btn) => {
      btn.onclick = () => {
        const aid = btn.dataset.asset as DecorAssetId;
        if (aid) this.selectAsset(aid);
      };
    });

    // Mouse wheel over bottom asset dock scrolls the asset palette horizontally
    const dockEl = this.rootEl.querySelector<HTMLElement>(".decor-bottom-dock");
    if (dockEl && this.paletteGridEl) {
      const paletteEl = this.paletteGridEl;
      dockEl.addEventListener(
        "wheel",
        (e: WheelEvent) => {
          if (paletteEl.scrollWidth <= paletteEl.clientWidth) return;
          const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
          if (delta !== 0) {
            e.preventDefault();
            paletteEl.scrollLeft += delta * 1.15;
          }
        },
        { passive: false },
      );
    }
  }
}
