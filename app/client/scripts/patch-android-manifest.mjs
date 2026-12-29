import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const androidMainDir = path.resolve(
  __dirname,
  "..",
  "src-tauri",
  "gen",
  "android",
  "app",
  "src",
  "main",
);
const manifestPath = path.join(androidMainDir, "AndroidManifest.xml");

// 1. Patch AndroidManifest.xml -> sensorLandscape & configChanges
if (!fs.existsSync(manifestPath)) {
  console.warn(`[patch-android-manifest] Not found: ${manifestPath} (skipping)`);
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, "utf-8");
const activityRegex = /<activity\b([^>]*android:name="[^"]*MainActivity"[^>]*)>/;
const match = xml.match(activityRegex);
if (match) {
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
} else {
  console.warn("[patch-android-manifest] MainActivity tag not found in AndroidManifest.xml");
}

// 2. Patch generated MainActivity.kt -> write Android boot-to-crash log & full-text crash dialog
//    (essential for diagnosing HarmonyOS / older Android WebView startup crashes!)
function findMainActivityKt(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivityKt(full);
      if (found) return found;
    } else if (entry.name === "MainActivity.kt") {
      return full;
    }
  }
  return null;
}

const mainActKt = findMainActivityKt(path.join(androidMainDir, "java"));
if (mainActKt) {
  const orig = fs.readFileSync(mainActKt, "utf-8");
  const pkgMatch = orig.match(/^package\s+([^\r\n]+)/m);
  const pkgLine = pkgMatch ? pkgMatch[0] : "package date.qingfengyunzhu.chitoseicampus";

  const patchedKt = `${pkgLine}

import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : TauriActivity() {
  private val bootLines = mutableListOf<String>()
  private var logFile: File? = null

  private fun appendBootLog(stage: String, msg: String) {
    val stamp = SimpleDateFormat("HH:mm:ss.SSS", Locale.US).format(Date())
    val line = "[$stamp] [$stage] $msg"
    bootLines.add(line)
    Log.i("ChitoseiBoot", line)
    try {
      logFile?.appendText(line + "\\n")
    } catch (_: Throwable) {}
  }

  private fun initLogFile() {
    try {
      val dir = getExternalFilesDir(null) ?: filesDir
      dir.mkdirs()
      val f = File(dir, "chitosei_android_boot.log")
      val webViewVer = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          WebView.getCurrentWebViewPackage()?.let { "\${it.packageName} \${it.versionName}" } ?: "unknown"
        } else {
          "api<26"
        }
      } catch (e: Throwable) {
        "probe-err:\${e.message}"
      }
      f.writeText(
        "=== Chitosei Android/HarmonyOS Boot Log ===\\n" +
          "Time: \${Date()}\\n" +
          "Device: \${Build.MANUFACTURER} \${Build.MODEL} (SDK \${Build.VERSION.SDK_INT}, ABI \${Build.SUPPORTED_ABIS.joinToString()})\\n" +
          "Display: \${Build.DISPLAY}\\n" +
          "WebView: \$webViewVer\\n" +
          "===========================================\\n"
      )
      logFile = f
    } catch (_: Throwable) {}
  }

  private fun showCrashReportDialog(fullReport: String) {
    try {
      val sv = ScrollView(this)
      val tv = TextView(this).apply {
        text = fullReport
        textSize = 11.5f
        setPadding(28, 24, 28, 24)
        setTextIsSelectable(true)
      }
      sv.addView(tv)
      AlertDialog.Builder(this)
        .setTitle("千岁樱学园 · 启动报错日志")
        .setView(sv)
        .setPositiveButton("复制日志") { _, _ ->
          try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("chitosei_crash_log", fullReport))
            Toast.makeText(this, "已复制完整日志", Toast.LENGTH_SHORT).show()
          } catch (_: Throwable) {}
        }
        .setNegativeButton("关闭", null)
        .setCancelable(true)
        .show()
    } catch (_: Throwable) {}
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    initLogFile()
    appendBootLog("onCreate", "MainActivity onCreate started")

    val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      val sw = StringWriter()
      throwable.printStackTrace(PrintWriter(sw))
      appendBootLog("UNCAUGHT", "Thread=\${thread.name} \${throwable.javaClass.name}: \${throwable.message}\\n\$sw")
      val fullText = try {
        logFile?.readText() ?: bootLines.joinToString("\\n")
      } catch (_: Throwable) {
        bootLines.joinToString("\\n")
      }
      try {
        if (Looper.myLooper() == Looper.getMainLooper()) {
          showCrashReportDialog(fullText)
        } else {
          Handler(Looper.getMainLooper()).post { showCrashReportDialog(fullText) }
        }
      } catch (_: Throwable) {}
      prevHandler?.uncaughtException(thread, throwable)
    }

    try {
      super.onCreate(savedInstanceState)
      appendBootLog("onCreate", "super.onCreate(TauriActivity) completed")
    } catch (t: Throwable) {
      val sw = StringWriter()
      t.printStackTrace(PrintWriter(sw))
      appendBootLog("FATAL", "\${t.javaClass.name}: \${t.message}\\n\$sw")
      val fullText = try { logFile?.readText() ?: bootLines.joinToString("\\n") } catch (_: Throwable) { bootLines.joinToString("\\n") }
      showCrashReportDialog(fullText)
      throw t
    }
  }
}
`;

  fs.writeFileSync(mainActKt, patchedKt, "utf-8");
  console.log(`[patch-android-manifest] Patched ${mainActKt} with boot/crash diagnostic logger.`);
}
