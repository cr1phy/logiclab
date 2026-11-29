mod ffi;

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

/// Truth table of `expression` (core notation, e.g. `(A & B) | ~C`) over `variables`,
/// computed by the C++ core. See [`ffi::truth_table`] for the row order.
#[tauri::command(async)]
fn truth_table(expression: String, variables: Vec<String>) -> Result<Vec<bool>, String> {
    ffi::truth_table(&expression, &variables)
}

/// Menu items whose clicks are forwarded to the front-end as the `menu` event (payload = id).
/// Keep in sync with `AppCommand` in `src/hooks/useAppCommands.ts`.
const FRONTEND_COMMANDS: [&str; 20] = [
    "toggle-mode",
    "check-level",
    "level-hint",
    "levels-list",
    "undo",
    "redo",
    "duplicate",
    "select-all",
    "clear",
    "toggle-results",
    "toggle-theme",
    "toggle-hints",
    "zoom-in",
    "zoom-out",
    "zoom-reset",
    "zoom-fit",
    "settings",
    "shortcuts",
    "lang-ru",
    "lang-en",
];

/// Key bindings shown in the menu, by item id, in accelerator syntax ("CmdOrCtrl+Shift+L").
/// The front-end sends the user's key map; these are the defaults until it does.
fn default_shortcuts() -> HashMap<String, String> {
    [
        ("toggle-mode", "CmdOrCtrl+M"),
        ("check-level", "CmdOrCtrl+Enter"),
        ("level-hint", "CmdOrCtrl+Alt+H"),
        ("levels-list", "CmdOrCtrl+Alt+L"),
        ("undo", "CmdOrCtrl+Z"),
        ("redo", "CmdOrCtrl+Shift+Z"),
        ("duplicate", "CmdOrCtrl+D"),
        ("select-all", "CmdOrCtrl+A"),
        ("clear", "CmdOrCtrl+Shift+Backspace"),
        ("toggle-results", "CmdOrCtrl+B"),
        ("toggle-theme", "CmdOrCtrl+Shift+L"),
        ("toggle-hints", "CmdOrCtrl+Shift+H"),
        ("zoom-in", "CmdOrCtrl+Equal"),
        ("zoom-out", "CmdOrCtrl+Minus"),
        ("zoom-reset", "CmdOrCtrl+0"),
        ("zoom-fit", "CmdOrCtrl+1"),
        ("settings", "CmdOrCtrl+Comma"),
        ("shortcuts", "CmdOrCtrl+Slash"),
    ]
    .into_iter()
    .map(|(id, key)| (id.to_owned(), key.to_owned()))
    .collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Lang {
    Ru,
    En,
}

impl Lang {
    fn app_name(self) -> &'static str {
        match self {
            Self::Ru => "ЛогикЛаб",
            Self::En => "LogicLab",
        }
    }

    fn parse(code: &str) -> Option<Self> {
        match code {
            "ru" => Some(Self::Ru),
            "en" => Some(Self::En),
            _ => None,
        }
    }
}

/// Menu labels in both languages. Some are used on one platform only (Window: macOS; File/Quit: others).
#[allow(dead_code)]
struct Labels {
    about: &'static str,
    description: &'static str,
    circuit: &'static str,
    clear: &'static str,
    view: &'static str,
    results: &'static str,
    theme: &'static str,
    zoom_in: &'static str,
    zoom_out: &'static str,
    zoom_reset: &'static str,
    zoom_fit: &'static str,
    language: &'static str,
    window: &'static str,
    help: &'static str,
    shortcuts: &'static str,
    file: &'static str,
    quit: &'static str,
    settings: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    cut: &'static str,
    copy: &'static str,
    paste: &'static str,
    duplicate: &'static str,
    select_all: &'static str,
    hints: &'static str,
}

fn labels(lang: Lang) -> Labels {
    match lang {
        Lang::Ru => Labels {
            about: "О программе ЛогикЛаб",
            description: "Изучение алгебры логики",
            circuit: "Схема",
            clear: "Очистить схему",
            view: "Вид",
            results: "Панель результатов",
            theme: "Сменить тему",
            zoom_in: "Приблизить",
            zoom_out: "Отдалить",
            zoom_reset: "Масштаб 100%",
            zoom_fit: "Вся схема",
            language: "Язык",
            window: "Окно",
            help: "Справка",
            shortcuts: "Горячие клавиши",
            file: "Файл",
            quit: "Выход",
            settings: "Настройки…",
            edit: "Правка",
            undo: "Отменить",
            redo: "Повторить",
            cut: "Вырезать",
            copy: "Копировать",
            paste: "Вставить",
            duplicate: "Дублировать",
            select_all: "Выделить всё",
            hints: "Строка подсказок",
        },
        Lang::En => Labels {
            about: "About LogicLab",
            description: "Learn Boolean algebra",
            circuit: "Circuit",
            clear: "Clear Circuit",
            view: "View",
            results: "Results Panel",
            theme: "Switch Theme",
            zoom_in: "Zoom In",
            zoom_out: "Zoom Out",
            zoom_reset: "Actual Size",
            zoom_fit: "Whole Circuit",
            language: "Language",
            window: "Window",
            help: "Help",
            shortcuts: "Keyboard Shortcuts",
            file: "File",
            quit: "Quit",
            settings: "Settings…",
            edit: "Edit",
            undo: "Undo",
            redo: "Redo",
            cut: "Cut",
            copy: "Copy",
            paste: "Paste",
            duplicate: "Duplicate",
            select_all: "Select All",
            hints: "Hint Bar",
        },
    }
}

/// Menu item `id` with the user's key binding; an accelerator the menu cannot parse is left out.
fn item<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    label: &str,
    shortcuts: &HashMap<String, String>,
) -> tauri::Result<MenuItem<R>> {
    match shortcuts.get(id) {
        Some(key) => MenuItem::with_id(app, id, label, true, Some(key.as_str()))
            .or_else(|_| MenuItem::with_id(app, id, label, true, None::<&str>)),
        None => MenuItem::with_id(app, id, label, true, None::<&str>),
    }
}

/// Native menu bar in `lang` with the key bindings in `shortcuts`. «О программе» is the OS's own
/// short About window; settings and the key map (Help → Keyboard Shortcuts) are drawn by the front-end.
fn build_menu<R: Runtime>(
    app: &AppHandle<R>,
    lang: Lang,
    shortcuts: &HashMap<String, String>,
) -> tauri::Result<Menu<R>> {
    let l = labels(lang);
    let about = PredefinedMenuItem::about(
        app,
        Some(l.about),
        Some(AboutMetadata {
            name: Some(lang.app_name().into()),
            version: Some(app.package_info().version.to_string()),
            // macOS shows it in brackets after the version: "Version 0.5.0 (prototype)".
            short_version: Some("prototype".into()),
            authors: Some(vec!["Mikhail Technology".into()]),
            comments: Some(l.description.into()),
            copyright: Some("© 2026 Mikhail Technology".into()),
            icon: app.default_window_icon().cloned(),
            ..Default::default()
        }),
    )?;
    let it = |id: &str, label: &str| item(app, id, label, shortcuts);

    let settings = it("settings", l.settings)?;
    let circuit = Submenu::with_items(app, l.circuit, true, &[&it("clear", l.clear)?])?;
    let language = Submenu::with_items(
        app,
        l.language,
        true,
        &[
            &CheckMenuItem::with_id(
                app,
                "lang-ru",
                "Русский",
                true,
                lang == Lang::Ru,
                None::<&str>,
            )?,
            &CheckMenuItem::with_id(
                app,
                "lang-en",
                "English",
                true,
                lang == Lang::En,
                None::<&str>,
            )?,
        ],
    )?;
    let view_items = [
        it("toggle-results", l.results)?,
        it("toggle-theme", l.theme)?,
        it("toggle-hints", l.hints)?,
        it("zoom-in", l.zoom_in)?,
        it("zoom-out", l.zoom_out)?,
        it("zoom-reset", l.zoom_reset)?,
        it("zoom-fit", l.zoom_fit)?,
    ];
    let [
        results,
        theme,
        hints,
        zoom_in,
        zoom_out,
        zoom_reset,
        zoom_fit,
    ] = &view_items;
    let shortcuts_item = it("shortcuts", l.shortcuts)?;
    let (undo, redo, duplicate, select_all) = (
        it("undo", l.undo)?,
        it("redo", l.redo)?,
        it("duplicate", l.duplicate)?,
        it("select-all", l.select_all)?,
    );

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            lang.app_name(),
            true,
            &[
                &about,
                &PredefinedMenuItem::separator(app)?,
                &settings,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        // Cut/Copy/Paste are the system items: they edit text fields and send copy/paste events
        // that the front-end turns into copying gates when no text field is focused.
        let edit = Submenu::with_items(
            app,
            l.edit,
            true,
            &[
                &undo,
                &redo,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, Some(l.cut))?,
                &PredefinedMenuItem::copy(app, Some(l.copy))?,
                &PredefinedMenuItem::paste(app, Some(l.paste))?,
                &duplicate,
                &select_all,
            ],
        )?;
        let view = Submenu::with_items(
            app,
            l.view,
            true,
            &[
                &it(
                    "toggle-mode",
                    if lang == Lang::Ru {
                        "Режим уровней"
                    } else {
                        "Levels mode"
                    },
                )?,
                &it(
                    "check-level",
                    if lang == Lang::Ru {
                        "Проверить"
                    } else {
                        "Check solution"
                    },
                )?,
                &it(
                    "level-hint",
                    if lang == Lang::Ru {
                        "Подсказка"
                    } else {
                        "Hint"
                    },
                )?,
                &it(
                    "levels-list",
                    if lang == Lang::Ru {
                        "К списку"
                    } else {
                        "Level list"
                    },
                )?,
                results,
                theme,
                hints,
                &PredefinedMenuItem::separator(app)?,
                zoom_in,
                zoom_out,
                zoom_reset,
                zoom_fit,
                &PredefinedMenuItem::separator(app)?,
                &language,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::fullscreen(app, None)?,
            ],
        )?;
        let window = Submenu::with_items(
            app,
            l.window,
            true,
            &[
                &PredefinedMenuItem::minimize(app, None)?,
                &PredefinedMenuItem::maximize(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::close_window(app, None)?,
            ],
        )?;
        let help = Submenu::with_items(app, l.help, true, &[&shortcuts_item])?;
        Menu::with_items(app, &[&app_menu, &edit, &circuit, &view, &window, &help])
    }

    #[cfg(not(target_os = "macos"))]
    {
        // Predefined Quit is not supported everywhere, so it is a plain item handled in `run`.
        // Cut/Copy/Paste are left to the keyboard here: menu accelerators would take Ctrl+C/V from text fields.
        let quit = MenuItem::with_id(app, "quit", l.quit, true, Some("Ctrl+Q"))?;
        let file = Submenu::with_items(
            app,
            l.file,
            true,
            &[&settings, &PredefinedMenuItem::separator(app)?, &quit],
        )?;
        let edit = Submenu::with_items(
            app,
            l.edit,
            true,
            &[
                &undo,
                &redo,
                &PredefinedMenuItem::separator(app)?,
                &duplicate,
                &select_all,
            ],
        )?;
        let view = Submenu::with_items(
            app,
            l.view,
            true,
            &[
                &it(
                    "toggle-mode",
                    if lang == Lang::Ru {
                        "Режим уровней"
                    } else {
                        "Levels mode"
                    },
                )?,
                &it(
                    "check-level",
                    if lang == Lang::Ru {
                        "Проверить"
                    } else {
                        "Check solution"
                    },
                )?,
                &it(
                    "level-hint",
                    if lang == Lang::Ru {
                        "Подсказка"
                    } else {
                        "Hint"
                    },
                )?,
                &it(
                    "levels-list",
                    if lang == Lang::Ru {
                        "К списку"
                    } else {
                        "Level list"
                    },
                )?,
                results,
                theme,
                hints,
                &PredefinedMenuItem::separator(app)?,
                zoom_in,
                zoom_out,
                zoom_reset,
                zoom_fit,
                &PredefinedMenuItem::separator(app)?,
                &language,
            ],
        )?;
        let help = Submenu::with_items(
            app,
            l.help,
            true,
            &[
                &shortcuts_item,
                &PredefinedMenuItem::separator(app)?,
                &about,
            ],
        )?;
        Menu::with_items(app, &[&file, &edit, &circuit, &view, &help])
    }
}

/// Language and key bindings the native menu is currently built with.
struct MenuState(Mutex<(Lang, HashMap<String, String>)>);

/// Rebuilds the native menu in the front-end's language (`"ru"` or `"en"`) with its key bindings.
#[tauri::command]
fn update_menu<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, MenuState>,
    lang: String,
    shortcuts: HashMap<String, String>,
) -> Result<(), String> {
    let lang = Lang::parse(&lang).ok_or_else(|| format!("unknown language: {lang}"))?;
    let mut current = state.0.lock().map_err(|error| error.to_string())?;
    let menu = build_menu(&app, lang, &shortcuts).map_err(|error| error.to_string())?;
    app.set_menu(menu).map_err(|error| error.to_string())?;
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_title(lang.app_name())
            .map_err(|error| error.to_string())?;
    }
    *current = (lang, shortcuts);
    Ok(())
}

/// Minimal КНФ (`form` = "cnf") or ДНФ ("dnf") of `expression` with a law-by-law derivation, from the C++ core.
#[tauri::command(async)]
fn simplify(
    expression: String,
    variables: Vec<String>,
    form: ffi::NormalForm,
) -> Result<ffi::Simplification, String> {
    ffi::simplify(&expression, &variables, form)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // A development executable has no .app bundle for the Dock to localize.
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{NSLocale, NSProcessInfo, NSString};
        let russian = NSLocale::preferredLanguages()
            .firstObject()
            .is_some_and(|language| language.to_string().split('-').next() == Some("ru"));
        let name = if russian { Lang::Ru } else { Lang::En }.app_name();
        NSProcessInfo::processInfo().setProcessName(&NSString::from_str(name));
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(MenuState(Mutex::new((Lang::Ru, default_shortcuts()))))
        .setup(|app| {
            let (lang, shortcuts) = app
                .state::<MenuState>()
                .0
                .lock()
                .expect("menu state lock")
                .clone();
            let menu = build_menu(app.handle(), lang, &shortcuts)?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "quit" {
                app.exit(0);
            } else if FRONTEND_COMMANDS.contains(&id) {
                let _ = app.emit("menu", id);
            }
        })
        .invoke_handler(tauri::generate_handler![
            truth_table,
            simplify,
            update_menu,
            read_level_file,
            write_level_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

const LEVEL_LIMIT: usize = 1024 * 1024;

fn json_path(path: &std::path::Path) -> Result<(), String> {
    if path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("json"))
    {
        Ok(())
    } else {
        Err("Expected a .json file".into())
    }
}

#[tauri::command(async)]
fn read_level_file(path: std::path::PathBuf) -> Result<String, String> {
    use std::io::Read;
    json_path(&path)?;
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut contents = String::new();
    file.take(LEVEL_LIMIT as u64 + 1)
        .read_to_string(&mut contents)
        .map_err(|e| e.to_string())?;
    if contents.len() > LEVEL_LIMIT {
        return Err("File exceeds 1 MiB".into());
    }
    Ok(contents)
}

#[tauri::command(async)]
fn write_level_file(path: std::path::PathBuf, contents: String) -> Result<(), String> {
    json_path(&path)?;
    if contents.len() > LEVEL_LIMIT {
        return Err("File exceeds 1 MiB".into());
    }
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

#[cfg(test)]
mod level_files {
    use super::*;
    #[test]
    fn round_trip_and_limits() {
        let path = std::env::temp_dir().join(format!("logiclab-test-{}.JSON", std::process::id()));
        write_level_file(path.clone(), "{}".into()).unwrap();
        assert_eq!(read_level_file(path.clone()).unwrap(), "{}");
        assert!(write_level_file(path.with_extension("txt"), "{}".into()).is_err());
        assert!(read_level_file(path.with_extension("txt")).is_err());
        assert!(write_level_file(path.clone(), "x".repeat(LEVEL_LIMIT + 1)).is_err());
        assert_eq!(read_level_file(path.clone()).unwrap(), "{}");
        std::fs::write(&path, vec![0; LEVEL_LIMIT + 1]).unwrap();
        assert!(read_level_file(path.clone()).is_err());
        std::fs::remove_file(path).unwrap();
    }
}
