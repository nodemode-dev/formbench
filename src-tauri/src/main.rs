#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod menu;
mod reveal;

use std::fs::{self, File};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

const START_LIMIT: Duration = Duration::from_secs(90);
const STOP_LIMIT: Duration = Duration::from_secs(12);
const KEY_WAIT: Duration = Duration::from_secs(10);
const KEY_MARK: &str = "formbench-window-key: ";
const PORTS: std::ops::RangeInclusive<u16> = 47280..=47299;
const SPLASH: &str = "splash";
const MAIN: &str = "main";

struct Engine(Mutex<Option<Child>>);

fn free_port() -> Result<u16, String> {
    if let Some(port) = PORTS.into_iter().find(|port| TcpListener::bind(("127.0.0.1", *port)).is_ok()) {
        return Ok(port);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("no free loopback port: {e}"))?;
    listener.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

fn engine_program() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("FORMBENCH_ENGINE") {
        return Ok(PathBuf::from(path));
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("the app's folder could not be found")?;
    let name = if cfg!(windows) { "formbench-engine.exe" } else { "formbench-engine" };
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

/// The window key the engine prints once on its standard output, if the line is well formed.
fn window_key(line: &str) -> Option<String> {
    let key = line.trim_end().strip_prefix(KEY_MARK)?;
    (key.len() >= 32 && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')).then(|| key.to_string())
}

/// Copy the engine's standard output into its log, except the window key line, which goes to the window alone.
fn pass_output(child: &mut Child, mut log: File) -> Receiver<String> {
    let (send, keys) = mpsc::channel();
    if let Some(out) = child.stdout.take() {
        thread::spawn(move || {
            let mut sent = false;
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if !sent {
                    if let Some(key) = window_key(&line) {
                        sent = send.send(key).is_ok();
                        continue;
                    }
                }
                let _ = writeln!(log, "{line}");
            }
        });
    }
    keys
}

fn start_engine(app: &AppHandle, port: u16) -> Result<(Child, PathBuf, Receiver<String>), String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data).map_err(|e| format!("{}: {e}", data.display()))?;
    let log_path = data.join("engine.log");
    let log = File::create(&log_path).map_err(|e| format!("{}: {e}", log_path.display()))?;
    let err = log.try_clone().map_err(|e| e.to_string())?;
    let mut command = Command::new(engine_program()?);
    command
        .env("FB_ENV", "desktop")
        .env("FB_HOST", "127.0.0.1")
        .env("FB_PORT", port.to_string())
        .env("FB_BASE_PATH", "/")
        .env("FB_PUBLIC_URL", format!("http://127.0.0.1:{port}"))
        .env("FB_DATA_DIR", &data)
        .env("FB_REPO_DATA_DIR", resource(app, "data")?)
        .env("FB_STATIC_DIR", resource(app, "window")?)
        .env("FB_PARENT_PID", std::process::id().to_string())
        .env("FB_STRICT_IMPORTS", "1")
        .env("FB_WINDOW_KEY_STDOUT", "1")
        .env("FB_STDIN_WATCH", "1")
        .current_dir(&data)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(err);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|e| format!("the engine did not start: {e}"))?;
    let keys = pass_output(&mut child, log);
    Ok((child, log_path, keys))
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
    if let Some(window) = app.get_webview_window(SPLASH) {
        if failed {
            reveal::failed(&window);
        }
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

fn desktop_os() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    }
}

/// A link that asks for a window of its own opens in the person's browser, never inside FormBench.
fn goes_outside(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

/// The engine's page, with the window key set before any of its scripts run. Only that origin gets the key.
fn open_window(app: &AppHandle, port: u16, key: &str) -> Result<(), String> {
    let origin = format!("http://127.0.0.1:{port}");
    let url = Url::parse(&format!("{origin}/")).map_err(|e| e.to_string())?;
    let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(url))
        .title("FormBench")
        .visible(false)
        .background_color(reveal::ground(app))
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .center()
        .initialization_script(&format!("if (window.location.origin === {origin:?}) {{ window.__FORMBENCH_WINDOW_KEY = {key:?}; }}"))
        .initialization_script(&format!("window.__FORMBENCH_OS = {os:?}; try {{ document.documentElement.setAttribute('data-desktop', {os:?}); }} catch (e) {{}}", os = desktop_os()))
        .on_new_window(|url, _features| {
            if goes_outside(&url) {
                menu::open_outside(url.as_str());
            }
            NewWindowResponse::Deny
        })
        .build()
        .map_err(|e| e.to_string())?;
    reveal::conceal(&window);
    Ok(())
}

fn boot(app: AppHandle) {
    let result = free_port().and_then(|port| {
        let (mut child, log, keys) = start_engine(&app, port)?;
        let ready = wait_for(port, &mut child);
        let state = app.state::<Engine>();
        *state.0.lock().map_err(|_| "the engine's handle is poisoned".to_string())? = Some(child);
        ready.map_err(|e| format!("{e}. Its log is {}", log.display()))?;
        let key = keys.recv_timeout(KEY_WAIT).map_err(|_| format!("the engine did not hand over the window key. Its log is {}", log.display()))?;
        Ok((port, key))
    });
    match result {
        Ok((port, key)) => {
            if let Err(e) = open_window(&app, port, &key) {
                say(&app, &format!("The window could not open: {e}"), true);
            }
        }
        Err(e) => say(&app, &format!("FormBench could not start: {e}"), true),
    }
}

fn stop(app: &AppHandle) {
    if let Some(state) = app.try_state::<Engine>() {
        if let Ok(mut slot) = state.0.lock() {
            if let Some(mut child) = slot.take() {
                drop(child.stdin.take());
                let asked = Instant::now();
                while asked.elapsed() < STOP_LIMIT {
                    if !matches!(child.try_wait(), Ok(None)) {
                        return;
                    }
                    thread::sleep(Duration::from_millis(100));
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

fn focus(app: &AppHandle) {
    let first = if reveal::revealed() { MAIN } else { SPLASH };
    if let Some(window) = app.get_webview_window(first).or_else(|| app.get_webview_window(MAIN)) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn mcp_options(args: &[String]) -> Option<&[String]> {
    match args {
        [first, rest @ ..] if first == "mcp" || first == "--mcp" => Some(rest),
        [first, second, rest @ ..] if first == "run" && second == "mcp" => Some(rest),
        _ => None,
    }
}

fn serve_mcp(options: &[String]) -> ! {
    let code = match engine_program() {
        Ok(program) => match Command::new(program).args(["run", "mcp"]).args(options).stdin(Stdio::inherit()).stdout(Stdio::inherit()).stderr(Stdio::inherit()).status() {
            Ok(status) => status.code().unwrap_or(1),
            Err(e) => {
                eprintln!("formbench: the engine did not start: {e}");
                1
            }
        },
        Err(e) => {
            eprintln!("formbench: {e}");
            1
        }
    };
    std::process::exit(code)
}

fn main() {
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    if let Some(options) = mcp_options(&args) {
        serve_mcp(options);
    }
    reveal::mark_launch();
    let mut builder = tauri::Builder::default();
    if cfg!(target_os = "macos") {
        builder = builder.menu(menu::build).on_menu_event(menu::handle);
    }
    let app = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| focus(app)))
        .manage(Engine(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![reveal::app_ready])
        .setup(|app| {
            reveal::open_splash(app.handle())?;
            let handle = app.handle().clone();
            thread::spawn(move || boot(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("FormBench could not open its window");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop(handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{free_port, goes_outside, mcp_options, window_key, TcpListener, Url};

    #[test]
    fn the_window_keeps_its_address_while_the_port_is_free() {
        let first = free_port().unwrap();
        assert_eq!(free_port().unwrap(), first);
        let held = TcpListener::bind(("127.0.0.1", first)).unwrap();
        assert_ne!(free_port().unwrap(), first);
        drop(held);
        assert_eq!(free_port().unwrap(), first);
    }

    #[test]
    fn only_web_and_mail_links_go_to_the_browser() {
        for (link, out) in [("https://formai.tools/", true), ("http://127.0.0.1:8200/", true), ("mailto:a@example.com", true), ("file:///etc/passwd", false),
                            ("javascript:alert(1)", false), ("about:blank", false), ("data:text/html,x", false)] {
            assert_eq!(goes_outside(&Url::parse(link).unwrap()), out, "{link}");
        }
    }

    #[test]
    fn three_ways_start_the_mcp_server_and_nothing_else_does() {
        let given = |line: &str| -> Vec<String> { line.split_whitespace().map(String::from).collect() };
        for line in ["mcp", "--mcp", "run mcp"] {
            assert_eq!(mcp_options(&given(line)), Some(&[][..]), "{line}");
            assert_eq!(mcp_options(&given(&format!("{line} --check"))), Some(&["--check".to_string()][..]), "{line}");
        }
        for line in ["", "run", "run other", "other mcp", "--check"] {
            assert_eq!(mcp_options(&given(line)), None, "{line}");
        }
    }

    #[test]
    fn only_a_well_formed_key_line_is_taken() {
        let key = "A".repeat(43);
        assert_eq!(window_key(&format!("formbench-window-key: {key}\n")), Some(key.clone()));
        assert_eq!(window_key(&format!("formbench-window-key: {}", "A".repeat(31))), None);
        assert_eq!(window_key("formbench-window-key: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\"; alert(1); \""), None);
        assert_eq!(window_key(&format!("INFO formbench-window-key: {key}")), None);
    }
}
