use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::Manager;

static NATIVE_LOG_BUF: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
static NATIVE_LOG_FILE: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn append_native_log(tag: &str, msg: &str) {
    let line = format!("[t={}] [native:{}] {}", now_secs(), tag, msg);
    if let Ok(mut buf) = NATIVE_LOG_BUF.get_or_init(|| Mutex::new(Vec::new())).lock() {
        buf.push(line.clone());
        if buf.len() > 200 {
            let drain = buf.len() - 200;
            buf.drain(0..drain);
        }
    }
    if let Some(lock) = NATIVE_LOG_FILE.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(path) = guard.as_ref() {
                if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
                    let _ = writeln!(f, "{}", line);
                }
            }
        }
    }
}

#[tauri::command]
fn get_native_boot_log() -> String {
    let mem = NATIVE_LOG_BUF
        .get_or_init(|| Mutex::new(Vec::new()))
        .lock()
        .map(|b| b.join("\n"))
        .unwrap_or_default();
    if let Some(lock) = NATIVE_LOG_FILE.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(path) = guard.as_ref() {
                if let Ok(file_text) = std::fs::read_to_string(path) {
                    return format!("LogFile: {}\n{}", path.display(), file_text);
                }
            }
        }
    }
    mem
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    append_native_log("boot", "tauri::run() entered");

    // Capture any Rust-side panic and flush immediately to native log file
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        append_native_log("PANIC", &format!("{}", info));
        prev_hook(info);
    }));

    let result = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_native_boot_log])
        .setup(|app| {
            append_native_log("setup", "tauri setup started");
            if let Ok(dir) = app.path().app_log_dir().or_else(|_| app.path().app_data_dir()) {
                let _ = std::fs::create_dir_all(&dir);
                let log_path = dir.join("chitosei_native_boot.log");
                let _ = std::fs::write(
                    &log_path,
                    format!(
                        "=== Chitosei Native Boot Log (os={}, arch={}) ===\n",
                        std::env::consts::OS,
                        std::env::consts::ARCH
                    ),
                );
                let _ = NATIVE_LOG_FILE.set(Mutex::new(Some(log_path.clone())));
                append_native_log("setup", &format!("log file ready: {}", log_path.display()));
            }

            // Explicitly sync runtime window & taskbar icon with the embedded app icon.
            // WebviewWindow::set_icon is desktop-only and does not exist on Android/iOS.
            #[cfg(desktop)]
            if let (Some(win), Some(icon)) = (
                app.get_webview_window("main"),
                app.default_window_icon().cloned(),
            ) {
                let _ = win.set_icon(icon);
            }
            #[cfg(not(desktop))]
            let _ = app;
            append_native_log("setup", "tauri setup finished");
            Ok(())
        })
        .run(tauri::generate_context!());

    if let Err(err) = result {
        append_native_log("FATAL", &format!("tauri run error: {}", err));
        panic!("error while running 千岁樱女高客户端: {}", err);
    }
}
