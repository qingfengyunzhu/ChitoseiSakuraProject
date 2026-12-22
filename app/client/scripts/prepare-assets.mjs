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

const DRACO_DECODER_FILES = new Set([
  "draco_decoder.js",
  "draco_decoder.wasm",
  "draco_wasm_wrapper.js",
]);

if (fs.existsSync(DRACO_SRC)) {
  fs.mkdirSync(DRACO_DEST, { recursive: true });
  // Remove unused encoder if previously copied
  const unusedEncoder = path.join(DRACO_DEST, "draco_encoder.js");
  if (fs.existsSync(unusedEncoder)) {
    fs.rmSync(unusedEncoder, { force: true });
  }
  for (const name of DRACO_DECODER_FILES) {
    const src = path.join(DRACO_SRC, name);
    const dest = path.join(DRACO_DEST, name);
    if (fs.existsSync(src) && fs.statSync(src).isFile() && !fs.existsSync(dest)) {
      fs.copyFileSync(src, dest);
    }
  }
  console.log("[Assets] Draco decoder ready in public/draco/");
}

// 2. Reusable official school UI assets & fonts from 素材/
const UI_SRC_ROOT = path.join(WORKSPACE_ROOT, "素材");
const SCHOOL_SRC_DIR = path.join(UI_SRC_ROOT, "校徽校名");
const FONT_SRC_DIR = path.join(UI_SRC_ROOT, "字体");
const UI_DEST_DIR = path.join(CLIENT_ROOT, "public", "assets", "ui");
const FONT_DEST_DIR = path.join(CLIENT_ROOT, "public", "assets", "fonts");

const UI_FILE_MAP = [
  [SCHOOL_SRC_DIR, "白校名.png", "school_name_white.png"],
  [SCHOOL_SRC_DIR, "宝蓝校名.png", "school_name_blue.png"],
  [SCHOOL_SRC_DIR, "宝蓝校徽.png", "school_crest_blue.png"],
  [SCHOOL_SRC_DIR, "朱红校徽.png", "school_crest_red.png"],
  [SCHOOL_SRC_DIR, "学校校名_朱红色.png", "school_lockup_vermilion.png"],
];

if (fs.existsSync(UI_SRC_ROOT)) {
  fs.mkdirSync(UI_DEST_DIR, { recursive: true });
  const keepUi = new Set(UI_FILE_MAP.map(([, , destName]) => destName));
  for (const existing of fs.readdirSync(UI_DEST_DIR)) {
    if (!keepUi.has(existing)) {
      fs.rmSync(path.join(UI_DEST_DIR, existing), { force: true });
    }
  }
  let uiCopied = 0;
  for (const [srcDir, srcName, destName] of UI_FILE_MAP) {
    const src = path.join(srcDir, srcName);
    const dest = path.join(UI_DEST_DIR, destName);
    if (fs.existsSync(src)) {
      const srcStat = fs.statSync(src);
      if (
        !fs.existsSync(dest) ||
        fs.statSync(dest).size !== srcStat.size ||
        srcStat.mtimeMs > fs.statSync(dest).mtimeMs
      ) {
        fs.copyFileSync(src, dest);
        uiCopied += 1;
      }
    }
  }
  console.log(`[Assets] UI assets ready in public/assets/ui/ (${uiCopied} updated)`);
}

const FONT_FILE_MAP = [
  ["方正品尚黑简体.OTF", "FZPinShangHei-Regular.otf"],
  ["方正品尚黑简体 Medium.OTF", "FZPinShangHei-Medium.otf"],
  ["方正品尚黑简体 DemiBold.OTF", "FZPinShangHei-DemiBold.otf"],
  ["方正品尚黑简体 Bold.OTF", "FZPinShangHei-Bold.otf"],
  ["FZFengYKSJ.TTF", "FZFengYKSJ.ttf"],
];

if (fs.existsSync(FONT_SRC_DIR)) {
  fs.mkdirSync(FONT_DEST_DIR, { recursive: true });
  // Remove superseded FZJunHei fonts so they do not bloat the dist bundle
  for (const name of fs.readdirSync(FONT_DEST_DIR)) {
    if (name.startsWith("FZJunHei-")) {
      fs.rmSync(path.join(FONT_DEST_DIR, name), { force: true });
    }
  }
  let fontCopied = 0;
  for (const [srcName, destName] of FONT_FILE_MAP) {
    const src = path.join(FONT_SRC_DIR, srcName);
    const dest = path.join(FONT_DEST_DIR, destName);
    if (fs.existsSync(src)) {
      const srcStat = fs.statSync(src);
      if (
        !fs.existsSync(dest) ||
        fs.statSync(dest).size !== srcStat.size ||
        srcStat.mtimeMs > fs.statSync(dest).mtimeMs
      ) {
        fs.copyFileSync(src, dest);
        fontCopied += 1;
      }
    }
  }
  console.log(`[Assets] Fonts ready in public/assets/fonts/ (${fontCopied} updated)`);
}

// 3. Remove legacy non-YSM character directory if present
const legacyCharDest = path.join(CLIENT_ROOT, "public", "assets", "characters");
if (fs.existsSync(legacyCharDest)) {
  fs.rmSync(legacyCharDest, { recursive: true, force: true });
}

// 4. Always sync all YSM character GLBs (~470KB each) into public/assets/ysm_characters/
const ysmSrc = path.join(WORKSPACE_ROOT, "模型制作", "ysm_characters", "output", "glb");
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
