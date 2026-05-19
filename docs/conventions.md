# Convenciones de código

> Homogeneidad extrema. La IA predice mejor cuando el repositorio se parece
> a sí mismo en todas partes.

## Backend (Rust)

### Versión y toolchain

- **Edición Rust:** 2021.
- **Toolchain:** estable, MSRV documentado en `src-tauri/Cargo.toml`.
- **Formato:** `cargo fmt` (rustfmt defaults). Líneas máximo 100 caracteres.
- **Lints:** `cargo clippy -- -D warnings`. No suprimir warnings sin un
  comentario `// allow because: <razón>` justificando.

### Estructura de archivo

Cada archivo en `src-tauri/src/` empieza con:

```rust
//! Una línea describiendo el propósito del módulo.

use std::path::Path;          // imports stdlib primero

use image::DynamicImage;      // imports de crates externos

use crate::core::pixels;      // imports locales
use crate::error::AppError;
```

### Nombres

| Tipo                  | Convención        | Ejemplo                  |
|-----------------------|-------------------|--------------------------|
| Módulos / archivos    | `snake_case`      | `remove_bg.rs`           |
| Tipos / enums         | `PascalCase`      | `AppError`               |
| Funciones / variables | `snake_case`      | `apply_shape_mask`       |
| Constantes            | `UPPER_SNAKE`     | `MAX_IMAGE_BYTES`        |
| Comandos Tauri        | `snake_case`      | `#[tauri::command] fn resize_image(...)` |
| Privadas              | sin `pub`         | `fn _validate(...)`      |

### Manejo de errores

```rust
// src-tauri/src/error.rs
use thiserror::Error;

#[derive(Debug, Error, serde::Serialize)]
pub enum AppError {
    #[error("archivo no encontrado: {0}")]
    FileNotFound(String),

    #[error("formato no soportado: {0}")]
    UnsupportedFormat(String),

    #[error("imagen demasiado grande: {0} bytes (máx {1})")]
    ImageTooLarge(u64, u64),

    #[error("dimensiones inválidas: {0}x{1}")]
    InvalidDimensions(u32, u32),

    #[error("error interno: {0}")]
    Internal(String),
}
```

- Todas las funciones públicas devuelven `Result<T, AppError>`.
- Convertir errores externos con `map_err` o `From` explícito; nunca
  `unwrap()`/`expect()` salvo en tests.
- Los mensajes están en **español**, sin stack traces propagados al frontend.

### Comentarios

Por defecto **no** se escriben. Solo se permiten cuando explican un *por qué*
no obvio (invariante sutil, workaround documentado, restricción del
hardware). Los nombres deben hacer el resto.

```rust
// OK — explica un por qué no obvio:
// El crate `image` panica si width o height son 0; validamos antes para
// devolver un AppError limpio en lugar de un panic IPC.
if width == 0 || height == 0 { return Err(AppError::InvalidDimensions(width, height)); }

// MAL — repite lo que dice el código:
// Verifica que las dimensiones sean válidas
if width == 0 || height == 0 { return Err(...); }
```

## Frontend (React + TS)

### Versión

- Node 18+ (LTS).
- TypeScript con `strict: true` en `tsconfig.json`. Sin `any` salvo
  comentario `// any-ok: <razón>`.
- React 18, Tailwind 3.4 (`darkMode: 'class'`), Vitest + Testing Library.

### Archivos y nombres

- `.tsx` para componentes React; nombre del archivo y del componente en
  PascalCase (`Toolbar.tsx`, `Inspector.tsx`).
- `.ts` para hooks, módulos puros y tipos. Hooks en camelCase (`useFoo.ts`).
- Tests RTL **colocalizados** junto al componente (`Foo.test.tsx` junto a
  `Foo.tsx`) o en `src/__tests__/` cuando son de integración cross-componente.
- Iconos: importar nombrados desde `src/components/icons.tsx`. Tamaño vía
  prop `size`. Nunca duplicar SVG inline en otros archivos.

### Estado y context providers

- Cada Context expone un hook `useX()` que **lanza error** si se llama
  fuera del Provider (`ThemeContext`, `EditorContext`, `DialogsContext`).
- Los providers viven en `src/state/`. `useToolActions()` es el único hook
  que importa `lib/api.ts` directamente.
- No se admiten librerías de estado (Redux, Zustand): Context + `useState`
  + `useReducer` cubren el alcance.

### Tokens de color y Tailwind

- Usar **clases semánticas** del tema: `bg-surface`, `bg-surface-alt`,
  `bg-panel`, `text-text`, `text-muted`, `border-border`, `bg-accent`,
  `bg-accent-soft`, etc. Las CSS vars gestionan dark mode automáticamente.
- **Nunca** colores literales en clases (`bg-[#10b981]` ❌, `text-red-500`
  ❌). Si falta un token, añadirlo a `tailwind.config.ts` + `styles.css`.

### Estilo

- **Formato:** Prettier defaults, 100 columnas.
- **Imports:** stdlib/externos primero, locales después, ordenados.
- **Comillas:** dobles `"..."`. Comillas simples solo para escapar.
- **Punto y coma:** sí, siempre.
- **Strings interpoladas:** template literals `` `${x}` `` para interpolar.

### Nombres

| Tipo                          | Convención       | Ejemplo                |
|-------------------------------|------------------|------------------------|
| Archivos de componentes       | `PascalCase.tsx` | `ResizeDialog.tsx`     |
| Archivos de hooks y módulos   | `camelCase.ts`   | `useToolActions.ts`, `preview.ts` |
| Funciones / variables         | `camelCase`      | `renderPreview`        |
| Clases (si aplica)            | `PascalCase`     | `HistoryStack`         |
| Constantes                    | `UPPER_SNAKE`    | `MAX_HISTORY_SIZE`     |
| IDs / `data-testid`           | `kebab-case`     | `data-testid="theme-toggle"` |

### Llamadas a comandos Tauri

Solo desde `src/lib/api.{js,ts}`. El resto del código importa funciones
tipadas desde ahí:

```ts
// src/lib/api.ts
import { invoke } from "@tauri-apps/api/core";

export async function resizeImage(
  data: Uint8Array,
  width: number,
  height: number,
  keepAspect: boolean,
): Promise<Uint8Array> {
  return invoke("resize_image", { data, width, height, keepAspect });
}
```

## Tests

### Rust

- Tests unitarios al final del archivo con `#[cfg(test)] mod tests { ... }`.
- Tests de integración en `src-tauri/tests/<feature>_test.rs`.
- Cada test que toca filesystem usa `tempfile::TempDir`. Nada de rutas
  hardcodeadas en `/tmp`.
- Fixtures de imagen se generan in-memory con el crate `image`
  (`DynamicImage::new_rgba8`). **No** se guardan PNG/JPG en el repo.
- Nombres de test descriptivos: `test_resize_preserves_aspect_when_only_width_given`.

### Frontend

- Framework de test: a decidir en `bootstrap_tauri` (sugerencia: `vitest`
  o `node:test`).
- Tests en `src/__tests__/<modulo>.test.{js,ts}` o convivientes
  `src/lib/preview.test.ts`.
- Tests puros (sin DOM) preferidos. Para canvas, usar un canvas off-screen
  (`new OffscreenCanvas(...)` o `<canvas>` en jsdom).

## Layout de commits

Cada feature se cierra con un commit (o pocos) con mensaje:

```
feat(<feature-name>): <título corto>

Implementa los criterios de aceptación de feature_list.json #<id>.
Tests: <resumen>.

Refs: progress/impl_<feature>.md, progress/review_<feature>.md
```

Sin emojis. Sin `Co-Authored-By` salvo que el usuario lo pida.
