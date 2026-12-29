use std::process::Command;

use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Runtime};

const MAIN: &str = "main";

const WINDOW_COMMANDS: &[&str] = &[
    "prefs",
    "report-new",
    "test",
    "find",
    "go-home",
    "go-board",
    "go-rankings",
    "go-compare",
    "go-stage",
    "sidebar",
    "agent-dock",
    "theme-next",
    "theme-prev",
    "theme-mode",
    "theme-choose",
    "release-refresh",
    "maintain",
    "scoring",
];

const OUTSIDE: &[(&str, &str)] = &[("benchmarks", "https://formai.tools/benchmarks/"),("github", "https://github.com/nodemode-dev")];

fn item<R: Runtime>(app: &AppHandle<R>, id: &str, label: &str, keys: Option<&str>) -> tauri::Result<MenuItem<R>> {
    MenuItem::with_id(app, id, label, true, keys)
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let sep = || PredefinedMenuItem::separator(app);
    let about = AboutMetadata {
        name: Some("FormBench".into()),
        version: Some(app.package_info().version.to_string()),
        copyright: Some("Copyright 2026 NodeAgentc, Inc.".into()),
        license: Some("Apache-2.0".into()),
        website: Some("https://formai.tools".into()),
        website_label: Some("formai.tools".into()),
        ..Default::default()
    };
    let app_menu = Submenu::with_items(
        app,
        "FormBench",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("About FormBench"), Some(about))?,
            &sep()?,
            &item(app, "prefs", "Preferences...", Some("CmdOrCtrl+,"))?,
            &sep()?,
            &PredefinedMenuItem::services(app, None)?,
            &sep()?,
            &PredefinedMenuItem::hide(app, Some("Hide FormBench"))?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &sep()?,
            &PredefinedMenuItem::quit(app, Some("Quit FormBench"))?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item(app, "report-new", "New Report...", Some("CmdOrCtrl+N"))?,
            &item(app, "test", "Start a Test Session", None)?,
            &sep()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &sep()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
            &sep()?,
            &item(app, "find", "Find...", Some("CmdOrCtrl+F"))?,
        ],
    )?;
    let theme = Submenu::with_items(
        app,
        "Theme",
        true,
        &[
            &item(app, "theme-next", "Next Theme", Some("CmdOrCtrl+Alt+]"))?,
            &item(app, "theme-prev", "Previous Theme", Some("CmdOrCtrl+Alt+["))?,
            &item(app, "theme-mode", "Light or Dark", Some("CmdOrCtrl+Shift+L"))?,
            &sep()?,
            &item(app, "theme-choose", "Choose Theme...", None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item(app, "go-home", "Home", Some("CmdOrCtrl+1"))?,
            &item(app, "go-board", "Board", Some("CmdOrCtrl+2"))?,
            &item(app, "go-rankings", "Rankings", Some("CmdOrCtrl+3"))?,
            &item(app, "go-compare", "Compare", Some("CmdOrCtrl+4"))?,
            &item(app, "go-stage", "Stage", Some("CmdOrCtrl+5"))?,
            &sep()?,
            &item(app, "sidebar", "Toggle Sidebar", Some("CmdOrCtrl+Ctrl+S"))?,
            &item(app, "agent-dock", "Toggle Agent Dock", Some("CmdOrCtrl+J"))?,
            &theme,
            &sep()?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let data = Submenu::with_items(
        app,
        "Data",
        true,
        &[
            &item(app, "release-refresh", "Refresh Release", Some("CmdOrCtrl+Shift+R"))?,
            &item(app, "benchmarks", "Open Benchmarks on formai.tools", None)?,
            &sep()?,
            &item(app, "maintain", "Propose Change in Maintain", Some("CmdOrCtrl+Shift+M"))?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, Some("Zoom"))?, &sep()?, &PredefinedMenuItem::close_window(app, None)?],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &item(app, "scoring", "How Scoring Works", None)?,
            &item(app, "report-new-help", "Report a Problem...", None)?,
            &sep()?,
            &item(app, "github", "FormBench on GitHub", None)?,
        ],
    )?;
    #[cfg(target_os = "macos")]
    {
        window.set_as_windows_menu_for_nsapp()?;
        help.set_as_help_menu_for_nsapp()?;
    }
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &data, &window, &help])
}

fn open_outside(url: &str) {
    let mut command = if cfg!(target_os = "macos") {
        Command::new("open")
    } else if cfg!(windows) {
        let mut c = Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        Command::new("xdg-open")
    };
    let _ = command.arg(url).spawn();
}

pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    let id = event.id().as_ref();
    if let Some((_, url)) = OUTSIDE.iter().find(|(name, _)| *name == id) {
        open_outside(url);
        return;
    }
    let id = if id == "report-new-help" { "report-new" } else { id };
    let Some(known) = WINDOW_COMMANDS.iter().find(|name| **name == id) else { return };
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.eval(&format!("window.dispatchEvent(new CustomEvent('fb:menu', {{ detail: {known:?} }}));"));
    }
}
