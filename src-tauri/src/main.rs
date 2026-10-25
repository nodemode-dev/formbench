#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, File};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

const START_LIMIT: Duration = Duration::from_secs(90);

struct Engine(Mutex<Option<Child>>);

fn free_port() -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("no free loopback port: {e}"))?;
    listener.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

fn engine_program() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("FORMRANKER_ENGINE") {
        return Ok(PathBuf::from(path));
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("the app's folder could not be found")?;
    let name = if cfg!(windows) { "formranker-engine.exe" } else { "formranker-engine" };
    let path = dir.join(name);
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!("the engine is missing from this install ({})", path.display()))
    }
}

fn resource(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().resource_dir().map_err(|e| e.to_string())?;
    let path = dir.join(name);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!("{name} is missing from this install ({})", path.display()))
    }
}

fn start_engine(app: &AppHandle, port: u16) -> Result<(Child, PathBuf), String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data).map_err(|e| format!("{}: {e}", data.display()))?;
    let log_path = data.join("engine.log");
    let log = File::create(&log_path).map_err(|e| format!("{}: {e}", log_path.display()))?;
    let err = log.try_clone().map_err(|e| e.to_string())?;
    let mut command = Command::new(engine_program()?);
    command
        .env("FR_ENV", "desktop")
        .env("FR_HOST", "127.0.0.1")
        .env("FR_PORT", port.to_string())
        .env("FR_BASE_PATH", "/")
        .env("FR_PUBLIC_URL", format!("http://127.0.0.1:{port}"))
        .env("FR_DATA_DIR", &data)
        .env("FR_REPO_DATA_DIR", resource(app, "data")?)
        .env("FR_STATIC_DIR", resource(app, "window")?)
        .env("FR_PARENT_PID", std::process::id().to_string())
        .env("FR_STRICT_IMPORTS", "1")
        .current_dir(&data)
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(err);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let child = command.spawn().map_err(|e| format!("the engine did not start: {e}"))?;
    Ok((child, log_path))
}

fn wait_for(port: u16, child: &mut Child) -> Result<(), String> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let started = Instant::now();
    while started.elapsed() < START_LIMIT {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("the engine stopped while starting ({status})"));
        }
        if TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(150));
    }
    Err(format!("the engine did not answer within {} seconds", START_LIMIT.as_secs()))
}

fn say(app: &AppHandle, text: &str, failed: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let text = serde_json_escape(text);
        let state = if failed { "failed" } else { "starting" };
        let _ = window.eval(&format!("document.body.dataset.state='{state}';document.getElementById('status').textContent={text};"));
    }
}

fn serde_json_escape(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn boot(app: AppHandle) {
    let result = free_port().and_then(|port| {
        let (mut child, log) = start_engine(&app, port)?;
        let ready = wait_for(port, &mut child);
        let state = app.state::<Engine>();
        *state.0.lock().map_err(|_| "the engine's handle is poisoned".to_string())? = Some(child);
        ready.map_err(|e| format!("{e}. Its log is {}", log.display()))?;
        Ok(port)
    });
    match result {
        Ok(port) => {
            let url = format!("http://127.0.0.1:{port}/");
            match (Url::parse(&url), app.get_webview_window("main")) {
                (Ok(url), Some(window)) => {
                    if let Err(e) = window.navigate(url) {
                        say(&app, &format!("The window could not open: {e}"), true);
                    }
                }
                (Err(e), _) => say(&app, &format!("The window could not open: {e}"), true),
                (_, None) => {}
            }
        }
        Err(e) => say(&app, &format!("FormRanker could not start: {e}"), true),
    }
}

fn stop(app: &AppHandle) {
    if let Some(state) = app.try_state::<Engine>() {
        if let Ok(mut slot) = state.0.lock() {
            if let Some(mut child) = slot.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn focus(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn serve_mcp() -> ! {
    let code = match engine_program() {
        Ok(program) => match Command::new(program).arg("mcp").stdin(Stdio::inherit()).stdout(Stdio::inherit()).stderr(Stdio::inherit()).status() {
            Ok(status) => status.code().unwrap_or(1),
            Err(e) => {
                eprintln!("formranker: the engine did not start: {e}");
                1
            }
        },
        Err(e) => {
            eprintln!("formranker: {e}");
            1
        }
    };
    std::process::exit(code)
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        serve_mcp();
    }
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| focus(app)))
        .manage(Engine(Mutex::new(None)))
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("FormRanker")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                .center()
                .build()?;
            let handle = app.handle().clone();
            thread::spawn(move || boot(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("FormRanker could not open its window");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop(handle);
        }
    });
}
