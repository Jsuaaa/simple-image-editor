//! Tests de aceptación independientes para la feature bootstrap_tauri (id=1).
//!
//! Verifican los criterios de aceptación declarados en feature_list.json sin
//! mirar la implementación interna de los comandos. Sólo se apoyan en la
//! interfaz pública reexportada en `lib.rs` y en el árbol de archivos del
//! workspace.

use std::fs;
use std::path::PathBuf;

use simple_image_editor_lib::greet;

/// Devuelve la raíz del workspace (carpeta que contiene `src-tauri/` y `src/`).
fn workspace_root() -> PathBuf {
    // CARGO_MANIFEST_DIR apunta a `src-tauri/`; el workspace está un nivel arriba.
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .parent()
        .expect("src-tauri debería tener un directorio padre")
        .to_path_buf()
}

#[test]
fn test_greet_returns_string_containing_provided_name() {
    let result = greet("Tester").expect("greet debería aceptar un nombre normal");
    assert!(
        result.contains("Tester"),
        "se esperaba que el resultado de greet contuviera el nombre pasado, pero fue: {result:?}"
    );
}

#[test]
fn test_greet_returns_string_containing_project_name() {
    let result =
        greet("simple-image-editor").expect("greet debería aceptar el nombre del proyecto");
    assert!(
        result.contains("simple-image-editor"),
        "el resultado de greet debería contener el argumento literal; fue: {result:?}"
    );
}

#[test]
fn test_required_project_files_exist() {
    let root = workspace_root();
    let required = [
        "src-tauri/Cargo.toml",
        "src-tauri/src/main.rs",
        "package.json",
        "src/index.html",
    ];

    for rel in required {
        let full = root.join(rel);
        assert!(
            full.exists(),
            "se esperaba que existiera el archivo requerido por la feature 1: {}",
            full.display()
        );
    }
}

#[test]
fn test_index_html_renders_hello_message() {
    let path = workspace_root().join("src/index.html");
    let contents = fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("no se pudo leer {}: {e}", path.display()));

    assert!(
        contents.contains("Hello, simple-image-editor"),
        "src/index.html debe contener literalmente 'Hello, simple-image-editor'; \
         contenido leído (recortado): {:.500}",
        contents
    );
}

#[test]
fn test_package_json_has_tauri_dev_and_build_scripts() {
    let path = workspace_root().join("package.json");
    let raw = fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("no se pudo leer {}: {e}", path.display()));

    let parsed: serde_json::Value =
        serde_json::from_str(&raw).expect("package.json debe ser JSON válido");

    let scripts = parsed
        .get("scripts")
        .expect("package.json debe tener una sección \"scripts\"");
    assert!(
        scripts.is_object(),
        "la sección \"scripts\" de package.json debe ser un objeto"
    );

    let scripts_obj = scripts
        .as_object()
        .expect("scripts ya validado como objeto");

    let runs_tauri_dev = scripts_obj.values().filter_map(|v| v.as_str()).any(|cmd| {
        cmd.split_whitespace()
            .collect::<Vec<_>>()
            .windows(2)
            .any(|w| w == ["tauri", "dev"])
    });
    assert!(
        runs_tauri_dev,
        "package.json debe tener un script que ejecute `tauri dev`; scripts = {scripts:#?}"
    );

    let runs_tauri_build = scripts_obj.values().filter_map(|v| v.as_str()).any(|cmd| {
        cmd.split_whitespace()
            .collect::<Vec<_>>()
            .windows(2)
            .any(|w| w == ["tauri", "build"])
    });
    assert!(
        runs_tauri_build,
        "package.json debe tener un script que ejecute `tauri build`; scripts = {scripts:#?}"
    );
}

#[test]
fn test_cargo_toml_declares_tauri_2x_dependency() {
    let path = workspace_root().join("src-tauri/Cargo.toml");
    let raw = fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("no se pudo leer {}: {e}", path.display()));

    // Comprobación textual deliberadamente laxa: la feature 1 exige
    // "dependencias mínimas de Tauri 2.x". Cubre tanto la forma `tauri = "2"`
    // como `tauri = { version = "2", ... }`.
    assert!(
        raw.contains("tauri"),
        "src-tauri/Cargo.toml debería declarar la dependencia `tauri`"
    );
    let mentions_v2 = raw.contains("\"2\"") || raw.contains("\"2.");
    assert!(
        mentions_v2,
        "src-tauri/Cargo.toml debería declarar Tauri en la familia 2.x; \
         contenido relevante: {raw}"
    );
}
