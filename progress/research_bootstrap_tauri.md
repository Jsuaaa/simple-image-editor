# Research — bootstrap_tauri

**Pregunta del leader:** Antes de implementar la feature 1 (`bootstrap_tauri`) necesitamos cerrar 8 decisiones: versión exacta de Tauri 2.x, dependencias mínimas de `Cargo.toml`, estructura de archivos del backend, JS vs TS para el frontend, `package.json` mínimo, comandos de verificación aislados de Node, riesgos del bootstrap manual y ajustes a `.gitignore`.

## Contexto
- Feature relacionada: #1 `bootstrap_tauri`
- Criterios de aceptación (resumen):
  - `src-tauri/Cargo.toml` con dependencias mínimas de Tauri 2.x
  - `src-tauri/src/main.rs` con un comando `greet`
  - `package.json` con scripts `tauri dev` y `tauri build`
  - `src/index.html` mínimo que renderiza "Hello, simple-image-editor"
  - `cargo check --manifest-path src-tauri/Cargo.toml` verde
  - `src-tauri/tests/` con al menos un test trivial
- Restricciones de `docs/architecture.md`:
  - Capas separadas (`commands/`, `core/`, `error.rs`); aquí solo creamos el esqueleto, pero el bootstrap ya debe respetar la convención (`commands/` y `core/` pueden quedar como `mod.rs` vacíos con un comando inicial expuesto en `main.rs` o en un submódulo).
  - Dependencias permitidas para esta feature: `tauri`, `serde`, `thiserror` (la tabla las atribuye explícitamente a `bootstrap_tauri`). No metemos `image` aquí.
- Restricciones de `docs/conventions.md`:
  - Rust 2021, MSRV documentado en `Cargo.toml`.
  - `AppError` con `thiserror` derivando `serde::Serialize`.
  - Frontend vanilla (sin frameworks). Node 18+. Prettier 100 cols.
- Restricciones de `docs/verification.md`:
  - Tests con `cargo test --manifest-path src-tauri/Cargo.toml`.
  - Si elegimos un framework de tests del frontend, debe poder correr en `npm test` (lo invoca `init.sh`).

---

## 1. Versión exacta de Tauri 2.x estable

**Decisión:** `tauri = "2.11"` (resuelve a la última patch de la línea 2.11, hoy `2.11.2`, publicada 2026-05-16).

- Último estable en crates.io a fecha de hoy (2026-05-17): **tauri 2.11.2**, **tauri-build 2.6.1**, **tauri-cli 2.11.1**.
- Compatibilidad de versiones internas: `tauri 2.x` y `tauri-build 2.x` son carriles compatibles dentro del mismo major. La doc oficial recomienda fijar la línea minor (`"2"` o `"2.11"`) y dejar que cargo resuelva el patch.
- **Edición Rust:** `edition = "2021"` (impuesto por `docs/conventions.md`).
- **`rust-version` recomendado:** `rust-version = "1.77"`. Razonamiento:
  - El propio crate `tauri` declara MSRV reciente (ver `Cargo.toml` upstream); `1.77` es ampliamente disponible en estables y permite usar features razonables sin sacar warnings de MSRV.
  - Si queremos ser más conservadores y fijar la mínima estricta que pide el ecosistema actual, `1.77` cubre `tauri 2.11`, `thiserror 2`, `serde 1`. No subir a 1.78+ por nada de Tauri en sí.
- **`@tauri-apps/cli` (npm):** `^2` (resuelve a `2.11.1`). Lo usamos como devDependency; **no** hace falta `cargo install tauri-cli` para el flujo `npm run tauri dev/build`.

## 2. Dependencias mínimas de `src-tauri/Cargo.toml`

**Decisión:**

```toml
[package]
name = "simple-image-editor"
version = "0.1.0"
edition = "2021"
rust-version = "1.77"

[lib]
name = "simple_image_editor_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
thiserror = "2"
```

Justificación punto por punto:

- **`tauri = "2"` con `features = []`** (sin features extra). Las features por defecto (`wry`, `tauri-runtime-wry`, `webkit2gtk`, `webview2-com`, `common-controls-v6`, `compression`, `dbus`, `dynamic-acl`, `x11`) ya cubren un bootstrap funcional desktop. No necesitamos:
  - `devtools`: solo si quisiéramos abrir devtools en builds release; en debug ya hay devtools.
  - `custom-protocol`: lo activa `tauri-build` automáticamente en builds release.
  - `tray-icon`, `image-png`, `protocol-asset`, `isolation`: ninguna feature actual lo requiere.
  - **No** añadimos `tauri-plugin-shell` ni ningún otro plugin: nuestro `greet` no abre URLs ni invoca procesos. Ningún criterio de la feature 1 lo pide.
- **`serde = "1"` con `features = ["derive"]`**: necesario para que `AppError` y el resultado de `greet` se serialicen al IPC. Convention `docs/conventions.md` ya enseña `#[derive(serde::Serialize)]` en `AppError`.
- **`serde_json = "1"`**: estrictamente, `tauri` ya re-exporta lo que necesita, pero declararlo explícito nos prepara para feature 3 (devolver structs anidadas) y deja el `Cargo.toml` autocontenido. Coste: ~0 (ya está en el árbol transitivo). Si queremos minimalismo absoluto, **puede omitirse en esta feature** y añadirse en `image_load`; recomendación final: dejarlo desde el bootstrap por homogeneidad con la doc.
- **`thiserror = "2"`**: pedido por `docs/conventions.md` para `AppError`. La 2.x mantiene API compatible y arregla nits de la 1.x.
- **`tauri-build = "2"` como `[build-dependencies]`**: obligatorio. Lee `tauri.conf.json`, genera el contexto, valida capabilities y embeds. Sin él, el `build.rs` no compila el árbol Tauri.
- **`[lib]` con `crate-type = ["staticlib", "cdylib", "rlib"]`**: patrón canónico Tauri 2.x para que el mismo crate funcione en desktop (binario `main.rs`) y mobile (FFI a través de `lib.rs`). Aunque por ahora solo apuntamos a desktop, dejar `lib.rs` evita refactor doloroso si en el futuro alguien añade target mobile, y es lo que genera `create-tauri-app` por defecto.

## 3. Estructura mínima de archivos del backend

```
src-tauri/
├── Cargo.toml
├── build.rs
├── tauri.conf.json
├── capabilities/
│   └── default.json
├── icons/
│   └── icon.png            # opcional, ver más abajo
├── src/
│   ├── main.rs             # entry desktop, delega en lib::run()
│   ├── lib.rs              # define run(), registra invoke_handler
│   ├── error.rs            # AppError con thiserror
│   ├── commands/
│   │   └── mod.rs          # `pub mod greet; pub use greet::*;`
│   │   └── greet.rs        # #[tauri::command] fn greet(...)
│   └── core/
│       └── mod.rs          # vacío todavía
└── tests/
    └── greet_test.rs       # test trivial que llama a la función greet
```

### `build.rs`

```rust
fn main() {
    tauri_build::build()
}
```

### `tauri.conf.json` (esquema 2.x)

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "simple-image-editor",
  "version": "0.1.0",
  "identifier": "com.harness.simple-image-editor",
  "build": {
    "frontendDist": "../src",
    "devUrl": "http://localhost:1420",
    "beforeDevCommand": "",
    "beforeBuildCommand": ""
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "simple-image-editor",
        "width": 1024,
        "height": 720,
        "resizable": true
      }
    ],
    "security": {
      "csp": null
    }
  },
  "bundle": {
    "active": true,
    "targets": "all",
    "icon": ["icons/icon.png"]
  }
}
```

Notas:
- `frontendDist: "../src"` apunta a la carpeta de fuentes estáticas: index.html en raíz, sin paso de build. Sirve para `tauri build`.
- `devUrl: "http://localhost:1420"` se usa solo si arrancamos un servidor estático (más abajo). Para tests Rust no se toca.
- Si NO usamos servidor de dev (vanilla con archivos planos), también vale **omitir `devUrl`** y usar `frontendDist` también en dev. Para mantener compatibilidad con `tauri dev`, recomendación: poner los dos campos y arrancar un `vite --port 1420` o equivalente; alternativa más simple, ver §4.

### `capabilities/default.json`

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "Permisos por defecto para la ventana principal",
  "windows": ["main"],
  "permissions": [
    "core:default"
  ]
}
```

- Los **comandos custom** (`greet`) NO necesitan permiso explícito; en Tauri 2.x los comandos definidos por el usuario están permitidos por defecto en todas las ventanas. Solo los plugins/core APIs requieren permisos. Esto está confirmado en la doc oficial de capabilities.
- `core:default` agrupa los permisos imprescindibles para que la ventana abra correctamente, eventos básicos del runtime, app info, path, etc. Equivale a desbloquear lo mínimo sin abrir superficie de ataque.

### `src/main.rs`

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    simple_image_editor_lib::run()
}
```

### `src/lib.rs`

```rust
//! Entry point compartido entre desktop y mobile.

mod commands;
mod core;
mod error;

use commands::greet::greet;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("error al arrancar la aplicación Tauri");
}
```

### `src/commands/greet.rs`

```rust
//! Comando de ejemplo. Sustituible en features posteriores.

use crate::error::AppError;

#[tauri::command]
pub fn greet(name: &str) -> Result<String, AppError> {
    if name.trim().is_empty() {
        return Err(AppError::Internal("nombre vacío".into()));
    }
    Ok(format!("Hello, {name}!"))
}
```

### `src/error.rs` (mínimo viable, extensible)

```rust
//! Tipo de error unificado para la app.

use thiserror::Error;

#[derive(Debug, Error, serde::Serialize)]
pub enum AppError {
    #[error("error interno: {0}")]
    Internal(String),
}
```

### `src-tauri/tests/greet_test.rs`

```rust
use simple_image_editor_lib::run;  // no se llama; solo verifica el linkado

#[test]
fn test_greet_smoke() {
    // Importamos via lib pública para garantizar que el crate compila como rlib.
    let _ = std::any::type_name_of_val(&run);
    assert!(true);
}
```

> Nota: para llamar a `greet` directamente desde un test sin pasar por Tauri, conviene re-exportarlo como `pub` en `lib.rs` (`pub use commands::greet::greet;`). Así el test puede hacer `assert_eq!(simple_image_editor_lib::greet("x").unwrap(), "Hello, x!");`. **Recomendación:** hacerlo así desde el bootstrap, evita la torpeza del `type_name_of_val`.

### `icons/`

- **¿Hace falta para `cargo check`?** **NO.** `cargo check --manifest-path src-tauri/Cargo.toml` no embebe iconos. `tauri-build` los genera/valida solo en `cargo build` cuando se compila el binario completo y se procesa `tauri.conf.json`.
- **¿Para `cargo test`?** Tampoco. Los tests no levantan el runtime Tauri.
- **¿Para `cargo build` / `tauri build`?** Sí. Si `bundle.icon` apunta a un archivo, ese archivo debe existir. Para no romper `tauri build`, dejamos un `icons/icon.png` placeholder de 32x32 (o el que genere `tauri icon`).
- Decisión práctica: incluir un PNG mínimo placeholder en `icons/icon.png`. Es un archivo binario en el repo; la regla `*.png` del `.gitignore` lo excluiría, pero ya hay una excepción explícita `!src-tauri/icons/**`, así que entra sin tocar nada.

## 4. JS vs TS para el frontend

**Recomendación: TypeScript con strict mode.**

### Opción A — TypeScript (recomendada)
- **Pros:**
  - `docs/conventions.md` ya prevé esta posibilidad y exige `strict: true` sin `any`.
  - `lib/api.ts` con firmas tipadas para cada comando IPC es exactamente el patrón pedido en `architecture.md`. Sin TS, las firmas viven en JSDoc, que ningún linter aplica de forma estricta.
  - Vitest funciona con TS sin transpilación manual; los tests de módulos puros en `src/lib/` se escriben directamente en TS.
  - La superficie de comandos crece (10 features con varios tipos de retorno: bytes, structs con width/height/format). Tener tipos compartidos en `src/lib/types.ts` reduce errores cuando el implementer toca el contrato IPC.
- **Contras:**
  - Necesita un paso de build (Vite/tsc) para que el navegador del webview cargue módulos.
  - `frontendDist` apuntará a `dist/` (salida de Vite) en lugar de `src/` directamente.
- **Coste de adopción:** añadir `vite`, `typescript`, `vitest`, `jsdom` como devDependencies.

### Opción B — JavaScript vanilla con JSDoc
- **Pros:** cero build step; `frontendDist: "../src"` funciona out-of-the-box.
- **Contras:** los tipos en JSDoc no se aplican estrictamente; `lib/api.js` puede divergir del backend sin alarma. `node:test` funciona pero la mock de comandos Tauri es más torpe que `vi.mock`.
- **Coste de adopción:** menor en bootstrap, mayor a medio plazo.

### Recomendación final

**TypeScript + Vite + Vitest.** Razonamiento:
1. La app tiene 10 features con un contrato IPC tipado denso (bytes, dimensiones, formatos, parámetros de shapes). TS atrapa errores en el frontend que con JSDoc se diluyen.
2. Vite cuesta ~30 líneas de config y resuelve `devUrl` con HMR.
3. Vitest está sugerido explícitamente en `docs/conventions.md` y `docs/verification.md`.
4. El frontend sigue siendo "vanilla" (sin React/Vue/Svelte); TS no es un framework, es un transpiler.

## 5. `package.json` mínimo

```json
{
  "name": "simple-image-editor",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "tauri": "tauri",
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview --port 1420",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2",
    "@tauri-apps/api": "^2",
    "typescript": "^5.6",
    "vite": "^5.4",
    "vitest": "^2.1",
    "jsdom": "^25.0"
  }
}
```

Notas:
- `npm run tauri dev` resuelve `tauri` desde `node_modules/.bin/tauri` (provisto por `@tauri-apps/cli`). Ese binario lee `src-tauri/tauri.conf.json` y arranca `beforeDevCommand` si está definido.
- Para que `tauri dev` arranque Vite automáticamente, completar en `tauri.conf.json`:
  ```json
  "build": {
    "frontendDist": "../dist",
    "devUrl": "http://localhost:1420",
    "beforeDevCommand": "npm run dev",
    "beforeBuildCommand": "npm run build"
  }
  ```
  (Es decir, la configuración de §3 cambia ligeramente porque TS exige build step. Sobreescribe la versión de §3 si se confirma TS.)
- `@tauri-apps/api` es opcional en el bootstrap (no se invocan comandos todavía), pero conviene tenerlo para que la próxima feature lo use sin un nuevo paso de instalación.
- `vitest run` corre todos los `*.test.ts` bajo `src/`; encaja con el patrón de `src/__tests__/` o convivientes que pide `docs/conventions.md`.

### Configuración adicional implícita
- `tsconfig.json` con `strict: true`, target ES2022, moduleResolution `bundler`.
- `vite.config.ts` con `server.port = 1420` para alinear con `devUrl`.
- `index.html` debe vivir en la **raíz del frontend** que Vite usa como root (`src/index.html` o, más estándar de Vite, `src/` como root con `index.html` dentro). La feature 1 pide explícitamente `src/index.html`.

## 6. Comando para `cargo check` y `cargo test` aislados

Los criterios de aceptación piden solo `cargo check --manifest-path src-tauri/Cargo.toml`. Eso **no requiere Node ni Vite** porque:
- `tauri-build` lee `tauri.conf.json` y genera código, pero el `frontendDist` se valida solo en bundling, no en `cargo check`.
- El comando `greet` y el resto del crate se chequean como Rust normal.

Comandos verificadores aislados del frontend:

```bash
# Chequeo del backend (sin compilar binario completo)
cargo check --manifest-path src-tauri/Cargo.toml

# Tests del backend
cargo test --manifest-path src-tauri/Cargo.toml

# Linting
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings

# Formato
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
```

**Gotcha:** la primera ejecución de `cargo check` ejecutará `build.rs`, que llama a `tauri_build::build()`. Este sí parsea `tauri.conf.json`. Si el archivo está malformado o falta un campo obligatorio (`identifier`, `productName`, `version`), `cargo check` fallará en el build script, no en el código fuente del implementer. Esto refuerza la necesidad de tener `tauri.conf.json` correcto **antes** de lanzar `cargo check` por primera vez.

`tauri_build::build()` **no** intenta leer `frontendDist` ni los iconos durante `check`, así que `cargo check` pasa aunque `dist/` no exista todavía.

## 7. Riesgos / gotchas conocidos del bootstrap manual

1. **Campos obligatorios de `tauri.conf.json` 2.x:** `identifier` (reverse DNS), `productName`, `version`, `build`, `app`. Omitir cualquiera hace fallar `tauri-build` en `build.rs`. El error suele ser críptico ("missing field `identifier`").
2. **`identifier` no puede tener guiones bajos**: usar `com.harness.simple-image-editor` o `com.harness.simpleimageeditor`. Tauri valida esto y rechaza identificadores con `_`.
3. **`capabilities/default.json`** debe declarar `"windows": ["main"]` (o `"*"`) y el `label` de la ventana en `tauri.conf.json` debe coincidir (`"label": "main"`). Si la ventana no tiene `label` declarado o no aparece en `windows` de la capability, la ventana puede abrir pero ningún permiso aplica y el IPC falla silenciosamente.
4. **Comandos custom + capabilities:** la doc confirma que los comandos del usuario están permitidos por defecto sin entry específico. **Pero** si en el futuro alguien activa `withGlobalTauri` o cambia la política, conviene tener `core:default` ya configurado.
5. **`frontendDist` apuntando a `src/`** funciona en dev y build si el frontend es estático puro; con TS+Vite, **debe** apuntar a `dist/` y `beforeBuildCommand` debe rellenar `dist/`. Mezclar las dos cosas (dejar `frontendDist: "../src"` con TS) hace que `tauri build` no encuentre el HTML compilado.
6. **`devUrl` sin servidor real:** si `devUrl` está definido pero Vite no arranca, `tauri dev` queda esperando indefinidamente. Solución: o se omite y se usa `frontendDist`, o se garantiza `beforeDevCommand` que arranca el server.
7. **Iconos ausentes en `tauri build`:** sin `icons/icon.png` (u otro path declarado en `bundle.icon`), `tauri build` falla. Para `cargo check`/`cargo test` no es problema; sí lo es para validar el flow completo.
8. **`crate-type` en `[lib]`:** olvidar `cdylib` rompe el flow mobile (no aplica hoy) y, en macOS, puede causar errores raros en linking. Mantener los tres tipos.
9. **MSRV en `Cargo.toml`:** `docs/conventions.md` lo pide explícitamente. Si se omite, cualquier developer con Rust antiguo verá un error confuso del crate `tauri` en vez de un mensaje claro de MSRV.
10. **Tests de integración y comando Tauri:** el test `greet_test.rs` debe llamar a `greet()` como función Rust normal (sin atributo). Si se importa via `simple_image_editor_lib::greet`, asegurarse de que el item es `pub`. El macro `#[tauri::command]` no impide reexports.

## 8. `.gitignore`

El `.gitignore` actual ya cubre:
- `src-tauri/target/`, `src-tauri/Cargo.lock`
- `node_modules/`, `dist/`, `build/`
- Imágenes binarias con excepción para `src-tauri/icons/**`
- `.DS_Store`, IDEs, logs del harness

**Falta** (recomendaciones):
- `src-tauri/gen/` — `tauri-build` 2.x genera código en esa ruta (schemas, capabilities resueltas). No debe ir al repo.
- `.env`, `.env.local` — por si el implementer mete claves accidentalmente.
- `*.tsbuildinfo` — caches de TypeScript incremental.

**Decisión sobre `src-tauri/Cargo.lock`:**

Hoy el `.gitignore` lo excluye. **Recomendación de cambiar este criterio**: los binarios típicamente trackean `Cargo.lock` para builds reproducibles. Tauri **es** un binario. Sugiero al leader que abra una micro-decisión: ¿mantenemos `Cargo.lock` ignorado (preferencia de bibliotecas) o lo trackeamos (preferencia de binarios)?
- Si se opta por trackear: quitar `src-tauri/Cargo.lock` de `.gitignore`.
- Si se opta por mantenerlo ignorado: dejar como está, pero documentar la decisión en `progress/impl_bootstrap_tauri.md`.

Mi voto: **trackear `Cargo.lock`**. Da builds deterministas en CI y `init.sh`. Pero no bloquea la feature; el implementer puede mantener el status quo.

Cambios concretos sugeridos al `.gitignore` (añadir al final):

```
# Tauri 2.x generated code
src-tauri/gen/

# Env locales
.env
.env.local

# TypeScript incremental
*.tsbuildinfo
```

---

## Recomendación final consolidada

**Adoptar Tauri 2.11 con TypeScript + Vite + Vitest.** Backend con `tauri`, `serde`, `serde_json`, `thiserror` y `tauri-build`; sin plugins. Estructura `lib.rs + main.rs` para alinearse con la convención oficial de Tauri 2.x y dejar la puerta abierta a mobile. Capabilities mínimas con `core:default` y la ventana `main`. Iconos diferidos a un placeholder en `src-tauri/icons/icon.png` solo necesario para `tauri build`. `.gitignore` ampliado con `src-tauri/gen/`, `.env*` y `*.tsbuildinfo`.

## Plan de adopción mínimo (para el implementer)

1. Crear `src-tauri/Cargo.toml` con el bloque del §2.
2. Crear `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json` con los contenidos del §3 (recordando que con TS, `frontendDist` será `"../dist"` y se añaden `beforeDevCommand`/`beforeBuildCommand`).
3. Crear `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/error.rs`, `src-tauri/src/commands/{mod.rs,greet.rs}`, `src-tauri/src/core/mod.rs`.
4. Crear `src-tauri/tests/greet_test.rs` que llame a `simple_image_editor_lib::greet("world")` y verifique el `Ok("Hello, world!".to_string())`.
5. Crear `src-tauri/icons/icon.png` (placeholder; el implementer puede generar uno con `tauri icon` o un PNG 512x512 sólido).
6. Crear `package.json`, `tsconfig.json`, `vite.config.ts`, `src/index.html`, `src/main.ts` (bootstrap mínimo que renderiza "Hello, simple-image-editor").
7. Ampliar `.gitignore` con las líneas del §8.
8. Ejecutar `cargo check --manifest-path src-tauri/Cargo.toml` y `cargo test --manifest-path src-tauri/Cargo.toml`.
9. Ejecutar `npm install && npm test` (Vitest sin tests todavía es OK; añadir un `src/__tests__/smoke.test.ts` trivial para satisfacer `init.sh`).
10. Ejecutar `./init.sh` y confirmar verde.
11. **No** instalar dependencias adicionales (`image`, plugins de Tauri); esas pertenecen a futuras features.

## Fuentes consultadas
- https://crates.io/crates/tauri (latest 2.11.2)
- https://crates.io/crates/tauri-build (latest 2.6.1)
- https://crates.io/crates/tauri-cli (latest 2.11.1)
- https://docs.rs/crate/tauri/2.11.2/features (lista de features y defaults)
- https://docs.rs/crate/serde/latest (serde 1.0.228)
- https://docs.rs/crate/serde_json/latest (serde_json 1.0.149)
- https://docs.rs/crate/thiserror/latest (thiserror 2.0.18)
- https://v2.tauri.app/start/project-structure/
- https://v2.tauri.app/reference/config/
- https://v2.tauri.app/security/capabilities/
- https://v2.tauri.app/develop/calling-rust/
- https://www.npmjs.com/package/@tauri-apps/cli (vía búsqueda)
- docs/architecture.md (capas backend/frontend, dependencias permitidas)
- docs/conventions.md (Rust 2021, AppError con thiserror, frontend TS opcional)
- docs/verification.md (cargo test, vitest sugerido)
- feature_list.json#1 (criterios de aceptación de bootstrap_tauri)
- .gitignore (revisado en raíz del repo)
