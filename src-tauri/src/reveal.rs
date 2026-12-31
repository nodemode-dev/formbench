use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use tauri::window::Color;
use tauri::{AppHandle, LogicalSize, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{MAIN, SPLASH};

pub const SPLASH_MIN: Duration = Duration::from_millis(2600);
const BAR_FINISH: Duration = Duration::from_millis(220);
const FALLBACK: Duration = Duration::from_secs(20);
const SPLASH_SIZE: (f64, f64) = (360.0, 200.0);
const FAILED_SIZE: (f64, f64) = (560.0, 300.0);

static LAUNCH: OnceLock<Instant> = OnceLock::new();
static REVEALED: AtomicBool = AtomicBool::new(false);

pub fn mark_launch() {
    let _ = LAUNCH.set(Instant::now());
}

pub fn left_to_wait(gone: Duration) -> Duration {
    SPLASH_MIN.saturating_sub(gone)
}

pub fn revealed() -> bool {
    REVEALED.load(Ordering::SeqCst)
}

pub fn open_splash(app: &AppHandle) -> tauri::Result<()> {
    let splash = WebviewWindowBuilder::new(app, SPLASH, WebviewUrl::App("index.html".into()))
        .title("FormBench")
        .inner_size(SPLASH_SIZE.0, SPLASH_SIZE.1)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .center()
        .visible(false)
        .build()?;
    round(&splash);
    splash.show()
}

pub fn ground(app: &AppHandle) -> Color {
    let light = app.get_webview_window(SPLASH).and_then(|w| w.theme().ok()) == Some(Theme::Light);
    if light {
        Color(246, 244, 241, 255)
    } else {
        Color(0, 0, 0, 255)
    }
}

pub fn conceal(window: &WebviewWindow) {
    if cfg!(target_os = "macos") {
        set_seen(window, false);
        let _ = window.show();
    }
    let handle = window.app_handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(FALLBACK);
        show_main(&handle);
    });
}

#[tauri::command(async)]
pub fn app_ready(app: AppHandle) {
    show_main(&app);
}

fn show_main(app: &AppHandle) {
    let Some(main) = app.get_webview_window(MAIN) else { return };
    if REVEALED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::sleep(left_to_wait(LAUNCH.get_or_init(Instant::now).elapsed()));
    if let Some(splash) = app.get_webview_window(SPLASH) {
        let _ = splash.eval("window.formbenchSplashDone && window.formbenchSplashDone()");
        std::thread::sleep(BAR_FINISH);
    }
    set_seen(&main, true);
    let _ = main.show();
    let _ = main.set_focus();
    if let Some(splash) = app.get_webview_window(SPLASH) {
        let _ = splash.close();
    }
}

pub fn failed(splash: &WebviewWindow) {
    let _ = splash.set_decorations(true);
    let _ = splash.set_resizable(true);
    let _ = splash.set_size(LogicalSize::new(FAILED_SIZE.0, FAILED_SIZE.1));
    let _ = splash.center();
    let _ = splash.show();
    let _ = splash.set_focus();
}

#[cfg(target_os = "macos")]
fn set_seen(window: &WebviewWindow, seen: bool) {
    let Ok(ns_window) = window.ns_window() else { return };
    let address = ns_window as usize;
    let _ = window.run_on_main_thread(move || unsafe {
        if let Some(window) = (address as *const objc2_app_kit::NSWindow).as_ref() {
            window.setAlphaValue(if seen { 1.0 } else { 0.0 });
            window.setIgnoresMouseEvents(!seen);
        }
    });
}

#[cfg(not(target_os = "macos"))]
fn set_seen(_window: &WebviewWindow, _seen: bool) {}

#[cfg(target_os = "macos")]
fn round(splash: &WebviewWindow) {
    const RADIUS: f64 = 16.0;
    let Ok(ns_window) = splash.ns_window() else { return };
    let address = ns_window as usize;
    let _ = splash.run_on_main_thread(move || unsafe {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        let Some(window) = (address as *const objc2_app_kit::NSWindow).as_ref() else { return };
        window.setOpaque(false);
        window.setBackgroundColor(Some(&objc2_app_kit::NSColor::clearColor()));
        let Some(content) = window.contentView() else { return };
        content.setWantsLayer(true);
        let layer: *mut AnyObject = msg_send![&*content, layer];
        if let Some(layer) = layer.as_ref() {
            let _: () = msg_send![layer, setCornerRadius: RADIUS];
            let _: () = msg_send![layer, setMasksToBounds: true];
        }
        window.invalidateShadow();
    });
}

#[cfg(not(target_os = "macos"))]
fn round(_splash: &WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::{left_to_wait, SPLASH_MIN};
    use std::time::Duration;

    #[test]
    fn the_splash_stays_for_its_time_and_never_longer_than_the_start() {
        assert_eq!(left_to_wait(Duration::ZERO), SPLASH_MIN);
        assert_eq!(left_to_wait(Duration::from_millis(2000)), Duration::from_millis(600));
        assert_eq!(left_to_wait(Duration::from_secs(9)), Duration::ZERO);
    }
}
