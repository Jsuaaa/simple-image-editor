# Arquitectura — Qué significa "hacer un buen trabajo"

> Este documento define el estándar de calidad. Los agentes revisores
> evalúan código contra este archivo. Si no está aquí, no es un requisito.

## Visión de alto nivel

`simple-image-editor` es una aplicación Tauri con dos mitades:

- **Backend (Rust)** en `src-tauri/`: opera sobre bytes de imagen.
  Sin estado global; cada comando es una función pura `(input) → output`.
- **Frontend (HTML/CSS/JS o TS)** en `src/`: presenta la UI, gestiona el
  estado de la sesión (imagen actual, historial undo/redo) e invoca
  comandos del backend.

La comunicación es **siempre por IPC Tauri** (`invoke()` en el frontend,
`#[tauri::command]` en el backend). Nada de WebSockets, fetch HTTP local
ni archivos compartidos en disco.

## Capas del backend Rust

```
src-tauri/src/
├── main.rs              # entry point, registra comandos
├── commands/            # un archivo por comando público
│   ├── mod.rs
│   ├── image_load.rs
│   ├── resize.rs
│   ├── crop.rs
│   ├── remove_bg.rs
│   ├── shape_mask.rs
│   └── export.rs
├── core/                # lógica pura, sin Tauri
│   ├── mod.rs
│   ├── pixels.rs        # helpers sobre buffers de imagen
│   └── shapes.rs        # geometría para máscaras
└── error.rs             # AppError unificado
```

### Reglas de capa

1. **`commands/`** son la frontera Tauri. Cada archivo expone
   *exactamente un* comando `#[tauri::command]`. El comando:
   - valida inputs,
   - convierte a estructuras del `core/`,
   - llama a la lógica pura,
   - serializa la salida.
2. **`core/`** no conoce Tauri. No usa `tauri::` ni macros del crate.
   Esto hace que sea testeable sin levantar la app.
3. **`error.rs`** define `AppError` (enum unificado). Los comandos
   devuelven `Result<T, AppError>`. Nada de `unwrap()`/`expect()` en
   código de producción.

### Dependencias permitidas (justificación por feature)

| Crate          | Para qué                       | Justificado en feature |
|----------------|--------------------------------|------------------------|
| `tauri`        | runtime de la app              | bootstrap_tauri        |
| `serde`        | serialización IPC              | bootstrap_tauri        |
| `image`        | decode/encode + resize         | image_load             |
| `thiserror`    | AppError ergonómico            | bootstrap_tauri        |

Para añadir un crate nuevo, primero un `researcher` lo evalúa y deja
constancia en `progress/research_<tema>.md`. El implementer luego ejecuta
`cargo add <crate>` citando el research.

## Capas del frontend

```
src/
├── index.html            # único entry point con <div id="root">
├── main.tsx              # bootstrap de React (StrictMode + App)
├── App.tsx               # raíz con ThemeProvider / EditorProvider / DialogsProvider
├── styles.css            # @tailwind + tokens CSS vars
├── theme/                # tokens.ts (paleta light/dark)
├── state/                # ThemeContext, EditorContext, DialogsContext, ToolActions
├── lib/                  # módulos puros (sin DOM ni IPC directo desde fuera)
│   ├── api.ts            # única vía de invoke()
│   ├── preview.ts
│   ├── history.ts
│   ├── selection.ts
│   ├── decode.ts
│   ├── export.ts
│   └── types.ts
└── components/
    ├── icons.tsx
    ├── editor/           # Titlebar, ToolRail, Toolbar, Canvas, CropOverlay, Inspector, …
    └── dialogs/          # Modal, ResizeDialog, ShapeDialog, ExportDialog, Spinner
```

### Reglas de capa

1. **`lib/`** son funciones puras o módulos sin DOM globalmente. Testeables
   en aislamiento (jsdom o equivalente). Los componentes tocan DOM via JSX.
2. **`state/`** contiene Context providers y hooks de orquestación. Los
   Context providers son los únicos que consumen `lib/api.ts` directamente,
   vía el hook `useToolActions`.
3. **`components/`** importan los hooks de `state/` para obtener datos y
   acciones; no llaman `invoke()` directamente.
4. Las llamadas a comandos backend pasan **siempre** por funciones tipadas
   en `lib/api.ts` (una función por comando). El resto del frontend no
   importa `@tauri-apps/api/core` directamente.

### Stack del frontend

**React 18 + TypeScript strict + Tailwind 3.4.** Decidido en feature
`react_ui_revamp` (id 11), después de 10 features vanilla. Tailwind con
`darkMode: 'class'` y tokens semánticos por CSS vars (light + dark).

## Flujo de datos típico

```
Usuario clica "Redimensionar"
   │
   ▼
components/dialogs/ResizeDialog → captura ancho/alto
   │
   ▼
state/ToolActions::useToolActions().resize()
   │
   ▼
lib/api.ts → invoke("resize_image", { data, width, height, keepAspect })
   │
   ▼ IPC Tauri
src-tauri/src/commands/resize.rs::resize_image
   │
   ▼
src-tauri/src/core/pixels.rs::resize (lógica pura)
   │
   ▼  Result<Vec<u8>, AppError>
   │
   ▼ IPC Tauri
lib/api.ts → recibe Uint8Array
   │
   ▼
state/EditorContext::loadFromBytes → actualiza estado y empuja al history
   │
   ▼
components/editor/Canvas + lib/preview.ts::renderPreview → pinta canvas
```

## Qué NO hacer

- ❌ No usar `unsafe` en Rust salvo para FFI documentado (no aplica en
  este proyecto sin justificación).
- ❌ No usar `println!`/`dbg!` para errores. Devolver `AppError` y dejar
  que el frontend muestre el mensaje al usuario.
- ❌ No mezclar IO con lógica de dominio dentro de `core/`. El IO
  (lectura/escritura de archivos) vive en `commands/`.
- ❌ No mantener estado global en el backend. Cada comando recibe los
  bytes que necesita y devuelve los bytes resultado. El frontend es el
  dueño del estado.
- ❌ No tocar el DOM desde `lib/`. Si una función "pura" necesita un
  `<canvas>` para test, recibe el canvas como parámetro.
- ❌ No introducir frameworks UI adicionales (Vue, Svelte, etc.) — el
  proyecto es React+Tailwind.
- ❌ No introducir librerías de estado (Redux/Zustand) — el estado cabe en
  Context + useReducer.
- ❌ No tocar el DOM imperativamente desde fuera de los componentes/hooks.

## Performance

- Imágenes hasta 50 MB deben procesarse en < 5 s en hardware mid-range.
- Operaciones largas (> 1 s) bloquean visualmente con un spinner; el
  backend no bloquea el event loop de Tauri (usar `async` o `spawn`).
- Para `remove_background`, > 5 s es aceptable; el spinner debe ser
  informativo.
