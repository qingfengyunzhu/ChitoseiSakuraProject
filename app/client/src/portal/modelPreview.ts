import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

import type { ActionName, ExpressionName } from "../types";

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

function trackBoneName(track: THREE.KeyframeTrack): string {
  const dot = track.name.indexOf(".");
  return dot >= 0 ? track.name.slice(0, dot) : track.name;
}

function filterClip(clip: THREE.AnimationClip, name: string, exprOnly: boolean): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => {
    const isExpr = YSM_EXPR_BONES.has(trackBoneName(t));
    return exprOnly ? isExpr : !isExpr;
  });
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

/**
 * Lightweight standalone Three.js YSM character 3D preview widget
 * for Web Portal & Phone Profile pages.
 */
export class CharacterModelPreview {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private bodyActions = new Map<ActionName, THREE.AnimationAction>();
  private exprActions = new Map<ExpressionName, THREE.AnimationAction>();
  private activeBody: THREE.AnimationAction | null = null;
  private activeExpr: THREE.AnimationAction | null = null;

  private yaw = 0.25;
  private isDragging = false;
  private lastX = 0;
  private autoSpin = true;
  private clock = new THREE.Clock();
  private rafId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;

  constructor(host: HTMLElement, charId: string, defaultExpr: ExpressionName = "Neutral") {
    this.host = host;
    const width = Math.max(220, host.clientWidth || 300);
    const height = Math.max(260, host.clientHeight || 340);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    host.innerHTML = "";
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    this.camera.position.set(0, 1.15, 3.2);
    this.camera.lookAt(0, 0.92, 0);

    const hemi = new THREE.HemisphereLight(0xf6faff, 0x9b9288, 1.25);
    const key = new THREE.DirectionalLight(0xfff7ec, 1.65);
    key.position.set(2.5, 4.0, 3.2);
    const rim = new THREE.DirectionalLight(0xaad4ff, 0.65);
    rim.position.set(-2.5, 2.2, -2.8);
    this.scene.add(hemi, key, rim);

    // Subtle flat floor disc
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 32),
      new THREE.MeshBasicMaterial({ color: 0xd9e1ea, transparent: true, opacity: 0.45 }),
    );
    disc.rotation.x = -Math.PI / 2;
    this.scene.add(disc);
    this.scene.add(this.root);

    this.bindEvents();
    this.load(charId, defaultExpr);
    this.animate();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.cursor = "grab";
    dom.style.display = "block";
    dom.style.width = "100%";
    dom.style.height = "100%";

    dom.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.disposed) return;
        const w = Math.max(180, this.host.clientWidth);
        const h = Math.max(200, this.host.clientHeight);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      });
      this.resizeObserver.observe(this.host);
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.isDragging = true;
    this.autoSpin = false;
    this.lastX = e.clientX;
    this.renderer.domElement.style.cursor = "grabbing";
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    this.yaw += dx * 0.012;
  };

  private onPointerUp = () => {
    this.isDragging = false;
    this.renderer.domElement.style.cursor = "grab";
  };

  private async load(charId: string, defaultExpr: ExpressionName): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const url = `/assets/ysm_characters/${encodeURIComponent(charId)}.glb?v=ysm2`;
      const gltf = await loader.loadAsync(url);
      if (this.disposed) return;

      const model = SkeletonUtils.clone(gltf.scene);
      model.rotation.y = Math.PI;
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.frustumCulled = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            if (!std) continue;
            std.side = THREE.DoubleSide;
            std.alphaTest = 0.08;
            std.depthWrite = true;
            if (std.map) {
              std.map.magFilter = THREE.NearestFilter;
              std.map.minFilter = THREE.NearestMipmapLinearFilter;
              std.map.needsUpdate = true;
            }
          }
        }
      });

      // Fit Mascot (Dustie) or tall characters nicely into frame
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      if (size.y > 0.05 && size.y < 0.7) {
        const s = 0.85 / size.y;
        model.scale.setScalar(s);
        this.camera.position.set(0, 0.75, 2.4);
        this.camera.lookAt(0, 0.45, 0);
      } else {
        const midY = Math.max(0.75, center.y);
        this.camera.position.set(0, midY + 0.12, Math.max(2.9, size.y * 1.85));
        this.camera.lookAt(0, midY, 0);
      }

      this.root.add(model);
      this.mixer = new THREE.AnimationMixer(model);

      let idleRaw: THREE.AnimationClip | null = null;
      const bodyMap: Record<string, ActionName> = {
        Idle: "Act_Idle",
        Act_Idle: "Act_Idle",
        Wave: "Act_Wave",
        Act_Wave: "Act_Wave",
        Think: "Act_Think",
        Act_Think: "Act_Think",
        Walk: "Act_Walk",
        Act_Walk: "Act_Walk",
      };
      const exprMap: Record<string, ExpressionName> = {
        Expr_Neutral: "Neutral",
        Expr_Smile: "Smile",
        Expr_Angry: "Angry",
        Expr_Cry: "Cry",
        Expr_Surprised: "Surprised",
        Expr_Thinking: "Thinking",
      };

      for (const clip of gltf.animations) {
        if (bodyMap[clip.name]) {
          const actName = bodyMap[clip.name];
          if (actName === "Act_Idle") idleRaw = clip;
          const act = this.mixer.clipAction(filterClip(clip, `B_${actName}`, false));
          act.setLoop(THREE.LoopRepeat, Infinity);
          this.bodyActions.set(actName, act);
        } else if (exprMap[clip.name]) {
          const exName = exprMap[clip.name];
          const act = this.mixer.clipAction(filterClip(clip, `E_${exName}`, true));
          act.setLoop(THREE.LoopRepeat, Infinity);
          this.exprActions.set(exName, act);
        }
      }

      if (idleRaw && !this.exprActions.has("Neutral")) {
        const nAct = this.mixer.clipAction(filterClip(idleRaw, "E_Neutral", true));
        nAct.setLoop(THREE.LoopRepeat, Infinity);
        this.exprActions.set("Neutral", nAct);
      }

      this.setAction("Act_Idle");
      this.setExpression(defaultExpr || "Neutral");
    } catch (err) {
      console.warn("[ModelPreview] Failed to load model:", err);
    }
  }

  setAction(action: ActionName): void {
    const next = this.bodyActions.get(action) || this.bodyActions.get("Act_Idle");
    if (!next || next === this.activeBody) return;
    next.reset().play();
    if (this.activeBody) this.activeBody.crossFadeTo(next, 0.16, false);
    this.activeBody = next;
  }

  setExpression(expr: ExpressionName): void {
    const next = this.exprActions.get(expr) || this.exprActions.get("Neutral");
    if (!next || next === this.activeExpr) return;
    next.reset().play();
    if (this.activeExpr) this.activeExpr.crossFadeTo(next, 0.1, false);
    this.activeExpr = next;
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (this.autoSpin) {
      this.yaw += dt * 0.35;
    }
    this.root.rotation.y = this.yaw;
    this.mixer?.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.mixer?.stopAllAction();
    this.renderer.dispose();
  }
}
