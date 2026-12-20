/**
 * Prepares offline runtime assets before Vite dev/build:
 * 1. Copies Three.js local Draco decoders into public/draco/
 * 2. Copies official school UI assets from 素材/ into public/assets/ui/
 * 3. Syncs all 44 lightweight YSM character GLBs (~20MB total) from ysm_characters/output/glb/
 *    into public/assets/ysm_characters/ so dev, preview, and Tauri builds always serve YSM models.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = path.resolve(__dirname, "..");
const WORKSPACE_ROOT = path.resolve(CLIENT_ROOT, "..", "..");

// 1. Offline Draco decoders
const DRACO_SRC = path.join(
  CLIENT_ROOT,
  "node_modules",
  "three",
  "examples",
  "jsm",
  "libs",
  "draco",
  "gltf",
);
const DRACO_DEST = path.join(CLIENT_ROOT, "public", "draco");

if (fs.existsSync(DRACO_SRC)) {
  fs.mkdirSync(DRACO_DEST, { recursive: true });
  for (const name of fs.readdirSync(DRACO_SRC)) {
    const src = path.join(DRACO_SRC, name);
    const dest = path.join(DRACO_DEST, name);
    if (fs.statSync(src).isFile() && !fs.existsSync(dest)) {
      fs.copyFileSync(src, dest);
    }
  }
  console.log("[Assets] Draco decoder ready in public/draco/");
}

// 2. Reusable official school UI assets from 素材/
const UI_SRC_DIR = path.join(WORKSPACE_ROOT, "素材");
const UI_DEST_DIR = path.join(CLIENT_ROOT, "public", "assets", "ui");
const UI_FILE_MAP = [
  ["白校名.png", "school_name_white.png"],
  ["绀校名.png", "school_name_navy.png"],
  ["校徽.png", "school_crest_red.png"],
  ["校徽_改色.png", "school_crest_navy.png"],
  ["学生证正面.png", "student_card_front.png"],
  ["学生证背面.png", "student_card_back.png"],
];

if (fs.existsSync(UI_SRC_DIR)) {
  fs.mkdirSync(UI_DEST_DIR, { recursive: true });
  let uiCopied = 0;
  for (const [srcName, destName] of UI_FILE_MAP) {
    const src = path.join(UI_SRC_DIR, srcName);
    const dest = path.join(UI_DEST_DIR, destName);
    if (fs.existsSync(src)) {
      if (!fs.existsSync(dest) || fs.statSync(src).mtimeMs > fs.statSync(dest).mtimeMs) {
        fs.copyFileSync(src, dest);
        uiCopied += 1;
      }
    }
  }
  console.log(`[Assets] UI assets ready in public/assets/ui/ (${uiCopied} updated)`);
}

// 3. Remove legacy non-YSM character directory if present
const legacyCharDest = path.join(CLIENT_ROOT, "public", "assets", "characters");
if (fs.existsSync(legacyCharDest)) {
  fs.rmSync(legacyCharDest, { recursive: true, force: true });
}

// 4. Always sync all 44 YSM character GLBs (~470KB each, ~20MB total) into public/assets/ysm_characters/
const ysmSrc = path.join(WORKSPACE_ROOT, "ysm_characters", "output", "glb");
const ysmDest = path.join(CLIENT_ROOT, "public", "assets", "ysm_characters");
if (fs.existsSync(ysmSrc)) {
  fs.mkdirSync(ysmDest, { recursive: true });
  let copied = 0;
  let total = 0;
  for (const name of fs.readdirSync(ysmSrc)) {
    if (!name.endsWith(".glb")) continue;
    total += 1;
    const src = path.join(ysmSrc, name);
    const dest = path.join(ysmDest, name);
    const srcStat = fs.statSync(src);
    const needCopy =
      !fs.existsSync(dest) ||
      fs.statSync(dest).size !== srcStat.size ||
      srcStat.mtimeMs > fs.statSync(dest).mtimeMs;
    if (needCopy) {
      fs.copyFileSync(src, dest);
      copied += 1;
    }
  }
  console.log(
    `[Assets] YSM character GLBs ready in public/assets/ysm_characters/ (${total} total, ${copied} updated)`,
  );
}
