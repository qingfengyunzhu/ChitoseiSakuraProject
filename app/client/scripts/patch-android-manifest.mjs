import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.resolve(
  __dirname,
  "..",
  "src-tauri",
  "gen",
  "android",
  "app",
  "src",
  "main",
  "AndroidManifest.xml",
);

if (!fs.existsSync(manifestPath)) {
  console.warn(`[patch-android-manifest] Not found: ${manifestPath} (skipping)`);
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, "utf-8");

// Ensure MainActivity defaults to sensorLandscape and preserves WebView across rotation/resize
const activityRegex = /<activity\b([^>]*android:name="[^"]*MainActivity"[^>]*)>/;
const match = xml.match(activityRegex);
if (!match) {
  console.warn("[patch-android-manifest] MainActivity tag not found in AndroidManifest.xml");
  process.exit(0);
}

let attrs = match[1];
const desiredOrientation = 'android:screenOrientation="sensorLandscape"';
if (/android:screenOrientation="[^"]*"/.test(attrs)) {
  attrs = attrs.replace(/android:screenOrientation="[^"]*"/, desiredOrientation);
} else {
  attrs = `${attrs}\n            ${desiredOrientation}`;
}

const desiredConfig =
  'android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"';
if (/android:configChanges="[^"]*"/.test(attrs)) {
  attrs = attrs.replace(/android:configChanges="[^"]*"/, desiredConfig);
} else {
  attrs = `${attrs}\n            ${desiredConfig}`;
}

xml = xml.replace(activityRegex, `<activity${attrs}>`);
fs.writeFileSync(manifestPath, xml, "utf-8");
console.log("[patch-android-manifest] Patched MainActivity -> sensorLandscape successfully.");
