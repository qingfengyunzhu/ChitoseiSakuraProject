import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

import type { ActionName, ExpressionName, PlayerSnapshot } from "../types";
import { buildHeldGuitarMesh } from "./decorAssets";

const gltfCache = new Map<string, Promise<GLTF>>();

function loadCharacterGltf(loader: GLTFLoader, glbUrl: string): Promise<GLTF> {
  let promise = gltfCache.get(glbUrl);
  if (!promise) {
    promise = loader.loadAsync(glbUrl);
    gltfCache.set(glbUrl, promise);
  }
  return promise;
}

/**
 * Exact 16 facial expression bones baked in ysm_characters/animations.py.
 * Splitting animation tracks by this set lets body animations (Walk/Run/Sit/Wave...)
 * and YSM facial expression animations (Expr_Smile/Cry/Angry/Surprised/Thinking/Blink)
 * blend cleanly in parallel with zero bone conflicts.
 */
const YSM_EXPR_BONES = new Set([
  "Expr_HappyEyes",
  "Expr_Smile",
  "Expr_Blush",
  "Expr_Cry",
  "Expr_Tears",
  "Expr_Angry",
  "Expr_AngerMark",
  "Expr_Surprised",
  "Expr_Thinking",
  "Expr_BlinkEyes",
  "RightEyelid",
  "LeftEyelid",
  "RightEyebrow",
  "LeftEyebrow",
  "RightEyesBase",
  "LeftEyesBase",
]);

const BODY_CLIP_TO_ACTION: Record<string, ActionName> = {
  Idle: "Act_Idle",
  Walk: "Act_Walk",
  Run: "Act_Run",
  Jump: "Act_Jump",
  Sit: "Act_Sit",
  Lie: "Act_Lie",
  Wave: "Act_Wave",
  Think: "Act_Think",
  Act_Idle: "Act_Idle",
  Act_Walk: "Act_Walk",
  Act_Run: "Act_Run",
  Act_Jump: "Act_Jump",
  Act_Sit: "Act_Sit",
  Act_Lie: "Act_Lie",
  Act_Wave: "Act_Wave",
  Act_Think: "Act_Think",
};

const EXPR_CLIP_TO_EXPR: Record<string, ExpressionName> = {
  Expr_Neutral: "Neutral",
  Expr_Smile: "Smile",
  Expr_Cry: "Cry",
  Expr_Angry: "Angry",
  Expr_Surprised: "Surprised",
  Expr_Thinking: "Thinking",
  Expr_Blink: "Blink",
};

function trackBoneName(track: THREE.KeyframeTrack): string {
  const dot = track.name.indexOf(".");
  return dot >= 0 ? track.name.slice(0, dot) : track.name;
}

function filterClipByBones(
  clip: THREE.AnimationClip,
  newName: string,
  includeExprBones: boolean,
): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => {
    const isExpr = YSM_EXPR_BONES.has(trackBoneName(t));
    return includeExprBones ? isExpr : !isExpr;
  });
  return new THREE.AnimationClip(newName, clip.duration, tracks);
}

const SHADOW_ONLY_LAYER = 2;

let sharedContactShadowGeo: THREE.PlaneGeometry | null = null;
let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;

function getContactShadowResources(): {
  geo: THREE.PlaneGeometry;
  mat: THREE.MeshBasicMaterial;
} {
  if (!sharedContactShadowGeo || !sharedContactShadowMat) {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(
        size * 0.5,
        size * 0.5,
        size * 0.06,
        size * 0.5,
        size * 0.5,
        size * 0.5,
      );
      grad.addColorStop(0.0, "rgba(10, 14, 24, 0.52)");
      grad.addColorStop(0.45, "rgba(10, 14, 24, 0.28)");
      grad.addColorStop(0.78, "rgba(10, 14, 24, 0.08)");
      grad.addColorStop(1.0, "rgba(10, 14, 24, 0.0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    sharedContactShadowGeo = new THREE.PlaneGeometry(0.84, 0.84);
    sharedContactShadowGeo.rotateX(-Math.PI / 2);
    sharedContactShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }
  return { geo: sharedContactShadowGeo, mat: sharedContactShadowMat };
}

/**
 * Manages a single YSM-style 3D character avatar (local or remote):
 * - Crisp pixel-art texture filtering & depth-safe transparency
 * - Independent body animation & YSM facial expression animation layers
 * - Automatic natural blink overlay
 * - P3R-styled projected 2D nameplate & speech bubble
 */
export class CharacterAvatar {
  readonly qq: string;
  readonly root = new THREE.Group();
  readonly isLocal: boolean;

  nickname: string;
  charId: string;
  charName: string;

  targetPos = new THREE.Vector3();
  targetRotY = 0;

  private currentAction: ActionName = "Act_Idle";
  private currentExpr: ExpressionName = "Neutral";

  private mixer: THREE.AnimationMixer | null = null;
  private bodyActions = new Map<ActionName, THREE.AnimationAction>();
  private exprActions = new Map<ExpressionName, THREE.AnimationAction>();
  private activeBodyAnim: THREE.AnimationAction | null = null;
  private activeExprAnim: THREE.AnimationAction | null = null;
  private placeholder: THREE.Group;
  private modelRoot: THREE.Object3D | null = null;
  private contactShadow: THREE.Mesh;
  private firstPersonShadowOnly = false;

  // Natural auto-blink state
  private blinkTimer = 2.4 + Math.random() * 3.5;
  private blinkTimeLeft = 0;

  // 2D DOM nameplate + speech bubble + emote sticker
  private tagEl: HTMLDivElement;
  private nameEl: HTMLDivElement;
  private bubbleEl: HTMLDivElement;
  private stickerEl: HTMLDivElement;
  private bubbleExpiresAt = 0;
  private stickerExpiresAt = 0;
  private readonly onMaterialReady?: (mat: THREE.Material) => THREE.Material | void;
  private readonly tmpHeadPos = new THREE.Vector3();

  private disposed = false;
  private readonly onModelLoaded?: (root: THREE.Object3D) => void;
  private heldGuitarGroup: THREE.Group | null = null;
  private instrumentStrumKick = 0;
  private readonly tmpHeadPos = new THREE.Vector3();
  private lastTagVisible = false;
  private lastTagLeft = "";
  private lastTagTop = "";
  private lastTagTransform = "";

  constructor(
    snapshot: PlayerSnapshot,
    isLocal: boolean,
    loader: GLTFLoader,
    nameplateLayer: HTMLElement,
    onModelLoaded?: (root: THREE.Object3D) => void,
  ) {
    this.qq = snapshot.qq;
    this.isLocal = isLocal;
    this.onModelLoaded = onModelLoaded;
    this.nickname = snapshot.nickname;
    this.charId = snapshot.charId;
    this.charName = snapshot.charName;
    this.currentAction = snapshot.action || "Act_Idle";
    this.currentExpr = snapshot.expr || "Neutral";

    this.root.position.set(snapshot.pos[0], snapshot.pos[1], snapshot.pos[2]);
    this.root.rotation.y = snapshot.rotY || 0;
    this.targetPos.copy(this.root.position);
    this.targetRotY = snapshot.rotY || 0;

    // Lightweight YSM boxy placeholder in P3R blue/cyan while GLB loads
    this.placeholder = this.createPlaceholder();
    this.root.add(this.placeholder);

    // Soft grounded contact shadow decal beneath every character (stays on Layer 0)
    const contactRes = getContactShadowResources();
    this.contactShadow = new THREE.Mesh(contactRes.geo, contactRes.mat);
    this.contactShadow.position.y = 0.018;
    this.contactShadow.renderOrder = 1;
    this.contactShadow.castShadow = false;
    this.contactShadow.receiveShadow = false;
    this.root.add(this.contactShadow);

    // Crisp 2D projected P3R tag
    this.tagEl = document.createElement("div");
    this.tagEl.className = "avatar-tag";

    this.stickerEl = document.createElement("div");
    this.stickerEl.className = "avatar-sticker";
    this.stickerEl.style.display = "none";

    this.bubbleEl = document.createElement("div");
    this.bubbleEl.className = "avatar-bubble";
    this.bubbleEl.style.display = "none";

    this.nameEl = document.createElement("div");
    this.nameEl.className = `avatar-name ${isLocal ? "is-local" : ""}`;
    this.refreshNameLabel();

    this.tagEl.appendChild(this.stickerEl);
    this.tagEl.appendChild(this.bubbleEl);
    this.tagEl.appendChild(this.nameEl);
    nameplateLayer.appendChild(this.tagEl);

    if (snapshot.bubble && snapshot.bubble.expiresAt > Date.now()) {
      this.showBubble(snapshot.bubble.text, snapshot.bubble.expiresAt - Date.now());
    }

    const resolvedUrl = `/assets/ysm_characters/${encodeURIComponent(snapshot.charId)}.glb?v=ysm3`;
    this.loadModel(loader, resolvedUrl);
  }

  private createPlaceholder(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: this.isLocal ? 0x2df3ff : 0x1e78ff,
      roughness: 0.55,
      transparent: true,
      opacity: 0.78,
    });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.88, 0.24), mat);
    torso.position.y = 0.72;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), mat);
    head.position.y = 1.44;
    g.add(torso, head);
    return g;
  }

  private async loadModel(loader: GLTFLoader, glbUrl: string): Promise<void> {
    try {
      const gltf = await loadCharacterGltf(loader, glbUrl);
      if (this.disposed) return;

      const cloned = SkeletonUtils.clone(gltf.scene);
      // Exported YSM GLB models already face +Z (matching movement forward & selfie front camera)
      cloned.rotation.y = 0;

      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const replaced: THREE.Material[] = [];
          let anyReplaced = false;
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            if (!std) {
              replaced.push(m);
              continue;
            }
            std.side = THREE.DoubleSide;
            // Preserve crisp YSM pixel-art textures and prevent hair/skirt depth-sorting glitches
            std.alphaTest = 0.08;
            std.depthWrite = true;
            if (std.map) {
              std.map.magFilter = THREE.NearestFilter;
              std.map.minFilter = THREE.NearestMipmapLinearFilter;
              std.map.needsUpdate = true;
            }
            const nextMat = this.onMaterialReady?.(std);
            if (nextMat && nextMat !== std) {
              nextMat.needsUpdate = true;
              replaced.push(nextMat);
              anyReplaced = true;
            } else {
              std.needsUpdate = true;
              replaced.push(std);
            }
          }
          if (anyReplaced) {
            mesh.material = Array.isArray(mesh.material) ? replaced : replaced[0];
          }
        }
      });

      this.root.remove(this.placeholder);
      this.modelRoot = cloned;
      this.applyRenderLayer();
      this.root.add(cloned);
      this.onModelLoaded?.(cloned);

      this.mixer = new THREE.AnimationMixer(cloned);

      // Build separated body-only and expression-only animation layers
      let idleRawClip: THREE.AnimationClip | null = null;
      for (const clip of gltf.animations) {
        const mappedBody = BODY_CLIP_TO_ACTION[clip.name];
        if (mappedBody) {
          if (mappedBody === "Act_Idle") idleRawClip = clip;
          const bodyClip = filterClipByBones(clip, `Body_${mappedBody}`, false);
          const action = this.mixer.clipAction(bodyClip);
          if (mappedBody === "Act_Jump") {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = false;
          } else {
            action.setLoop(THREE.LoopRepeat, Infinity);
          }
          this.bodyActions.set(mappedBody, action);
          continue;
        }

        const mappedExpr = EXPR_CLIP_TO_EXPR[clip.name];
        if (mappedExpr) {
          const exprClip = filterClipByBones(clip, `Face_${mappedExpr}`, true);
          const action = this.mixer.clipAction(exprClip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          this.exprActions.set(mappedExpr, action);
        }
      }

      // Extract Neutral facial rest pose from Idle clip so switching back to Neutral tucks plates in cleanly
      if (idleRawClip && !this.exprActions.has("Neutral")) {
        const neutralClip = filterClipByBones(idleRawClip, "Face_Neutral", true);
        const neutralAct = this.mixer.clipAction(neutralClip);
        neutralAct.setLoop(THREE.LoopRepeat, Infinity);
        this.exprActions.set("Neutral", neutralAct);
      }

      // Apply current action & expression immediately
      const initAction = this.currentAction;
      const initExpr = this.currentExpr;
      this.currentAction = "" as ActionName;
      this.currentExpr = "" as ExpressionName;
      this.setAction(initAction, true);
      this.setExpression(initExpr, true);
    } catch (err) {
      console.warn(`[YSM Avatar] Failed to load ${glbUrl}:`, err);
    }
  }

  /**
   * Keeps the avatar invisible to the main first-person camera (Layer 0) while STILL
   * rendering its full animated 3D shadow in directional sun/moon & dynamic spotlight
   * shadow maps (Layer 2) + keeping a subtle grounded contact shadow under the feet!
   */
  setFirstPersonShadowOnly(shadowOnly: boolean): void {
    this.firstPersonShadowOnly = shadowOnly;
    this.root.visible = true;
    this.applyRenderLayer();
  }

  private applyRenderLayer(): void {
    const targetLayer = this.firstPersonShadowOnly ? SHADOW_ONLY_LAYER : 0;
    const setTreeLayer = (node: THREE.Object3D | null) => {
      if (!node) return;
      node.traverse((obj) => {
        obj.layers.set(targetLayer);
      });
    };
    setTreeLayer(this.placeholder);
    setTreeLayer(this.modelRoot);
    // Grounded foot contact shadow always stays visible on Layer 0
    this.contactShadow.layers.set(0);
  }

  refreshNameLabel(): void {
    this.nameEl.innerHTML = "";
    const nickSpan = document.createElement("span");
    nickSpan.className = "nick";
    nickSpan.textContent = this.nickname;
    const charSpan = document.createElement("span");
    charSpan.className = "char-sub";
    charSpan.textContent = this.charName;
    this.nameEl.appendChild(nickSpan);
    this.nameEl.appendChild(charSpan);
  }

  setAction(action: ActionName, immediate = false): void {
    if (this.currentAction === action && this.activeBodyAnim) return;
    this.currentAction = action;
    if (!this.mixer) return;

    const next = this.bodyActions.get(action) || this.bodyActions.get("Act_Idle");
    if (!next || next === this.activeBodyAnim) return;

    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();

    if (this.activeBodyAnim && !immediate) {
      this.activeBodyAnim.crossFadeTo(next, 0.16, false);
    } else if (this.activeBodyAnim) {
      this.activeBodyAnim.stop();
    }
    this.activeBodyAnim = next;
  }

  setExpression(expr: ExpressionName, immediate = false): void {
    if (this.currentExpr === expr && this.activeExprAnim) return;
    this.currentExpr = expr;
    this.playExprClip(expr, immediate);
  }

  private playExprClip(expr: ExpressionName, immediate = false): void {
    if (!this.mixer) return;
    const next = this.exprActions.get(expr) || this.exprActions.get("Neutral");
    if (!next || next === this.activeExprAnim) return;

    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();

    if (this.activeExprAnim && !immediate) {
      this.activeExprAnim.crossFadeTo(next, 0.08, false);
    } else if (this.activeExprAnim) {
      this.activeExprAnim.stop();
    }
    this.activeExprAnim = next;
  }

  showBubble(text: string, durationMs = 6500): void {
    this.bubbleEl.textContent = text;
    this.bubbleEl.style.display = "block";
    this.bubbleExpiresAt = Date.now() + durationMs;
  }

  showEmoteSticker(sticker: string, durationMs = 3400): void {
    if (!sticker) return;
    this.stickerEl.textContent = sticker;
    this.stickerEl.style.display = "flex";
    this.stickerEl.classList.remove("pop");
    void this.stickerEl.offsetWidth;
    this.stickerEl.classList.add("pop");
    this.stickerExpiresAt = Date.now() + durationMs;
  }

  setHeldGuitar(holding: boolean): void {
    if (holding) {
      if (!this.heldGuitarGroup) {
        const g = buildHeldGuitarMesh();
        g.position.set(0.02, 0.90, 0.24);
        this.root.add(g);
        this.onModelLoaded?.(g);
        this.heldGuitarGroup = g;
      }
      this.heldGuitarGroup.visible = true;
    } else if (this.heldGuitarGroup) {
      this.root.remove(this.heldGuitarGroup);
      this.heldGuitarGroup = null;
    }
  }

  pulseInstrumentMotion(): void {
    this.instrumentStrumKick = 1.0;
  }

  update(dt: number, camera: THREE.Camera, viewportW: number, viewportH: number): void {
    if (!this.isLocal) {
      const alpha = 1 - Math.exp(-12 * dt);
      this.root.position.lerp(this.targetPos, alpha);
      let diff = this.targetRotY - this.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.root.rotation.y += diff * alpha;
    }

    // Subtle natural blink overlay when eyes are normally open
    if (
      this.mixer &&
      this.exprActions.has("Blink") &&
      (this.currentExpr === "Neutral" || this.currentExpr === "Thinking")
    ) {
      if (this.blinkTimeLeft > 0) {
        this.blinkTimeLeft -= dt;
        if (this.blinkTimeLeft <= 0) {
          this.playExprClip(this.currentExpr, true);
        }
      } else {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkTimeLeft = 0.14;
          this.blinkTimer = 2.8 + Math.random() * 4.0;
          this.playExprClip("Blink", true);
        }
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }

    if (this.heldGuitarGroup) {
      if (this.instrumentStrumKick > 0) {
        this.instrumentStrumKick = Math.max(0, this.instrumentStrumKick - dt * 5.2);
      }
      const k = this.instrumentStrumKick;
      this.heldGuitarGroup.rotation.x = Math.sin(k * Math.PI) * 0.14;
      this.heldGuitarGroup.position.y = 0.90 + Math.sin(k * Math.PI) * 0.025;
    }

    if (this.bubbleExpiresAt > 0 && Date.now() > this.bubbleExpiresAt) {
      this.bubbleExpiresAt = 0;
      this.bubbleEl.style.display = "none";
    }
    if (this.stickerExpiresAt > 0 && Date.now() > this.stickerExpiresAt) {
      this.stickerExpiresAt = 0;
      this.stickerEl.style.display = "none";
      this.stickerEl.classList.remove("pop");
    }

    // Skip nameplate DOM updates completely when local avatar is hidden in first-person
    if (!this.root.visible) {
      if (this.lastTagVisible) {
        this.lastTagVisible = false;
        this.tagEl.style.display = "none";
      }
      return;
    }

    // Project head anchor to 2D screen space (YSM avatar height ~1.74m)
    const headPos = this.tmpHeadPos.set(
      this.root.position.x,
      this.root.position.y + 1.94,
      this.root.position.z,
    );
    const dist = camera.position.distanceTo(headPos);
    headPos.project(camera);

    const visible = headPos.z < 1 && dist < 48;
    if (!visible) {
      if (this.lastTagVisible) {
        this.lastTagVisible = false;
        this.tagEl.style.display = "none";
      }
      return;
    }

    const sx = (headPos.x * 0.5 + 0.5) * viewportW;
    const sy = (-headPos.y * 0.5 + 0.5) * viewportH;
    const leftStr = `${sx.toFixed(1)}px`;
    const topStr = `${sy.toFixed(1)}px`;
    const scale = Math.max(0.72, Math.min(1.0, 1.05 - dist * 0.012));
    const tfStr = `translate(-50%, -100%) scale(${scale.toFixed(3)})`;
    if (!this.lastTagVisible) {
      this.lastTagVisible = true;
      this.tagEl.style.display = "flex";
    }
    if (leftStr !== this.lastTagLeft) {
      this.lastTagLeft = leftStr;
      this.tagEl.style.left = leftStr;
    }
    if (topStr !== this.lastTagTop) {
      this.lastTagTop = topStr;
      this.tagEl.style.top = topStr;
    }
    if (tfStr !== this.lastTagTransform) {
      this.lastTagTransform = tfStr;
      this.tagEl.style.transform = tfStr;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    this.tagEl.remove();
  }
}
