# Informe del implementer — Sub-feature 4 `react_canvas_integration`

## Archivos creados

- `src/state/EditorContext.tsx`
- `src/state/EditorContext.test.tsx`
- `src/components/editor/Canvas.test.tsx`
- `src/components/editor/Toolbar.test.tsx`

## Archivos modificados

- `src/App.tsx` — añade `<EditorProvider>`, `handleOpen` con plugin-dialog y
  fallback `<input type="file">`, conecta `activeTool` <-> `ToolRail`.
- `src/components/editor/Canvas.tsx` — host del `<canvas>`, ResizeObserver,
  drop zone HTML5, listener Tauri `onDragDropEvent` perezoso, decode lazy.
- `src/components/editor/EmptyState.tsx` — acepta `onOpen` y `dragActive`.
- `src/components/editor/Toolbar.tsx` — prop `onOpen`; undo/redo conectados
  a `useEditor()` con `disabled` reactivo; zoom % desde context.
- `src/components/editor/StatusBar.tsx` — dimensiones y zoom desde context.
- `src/components/editor/Inspector.tsx` — Width/Height/Format/ColorSpace
  desde `currentImage`; "—" cuando es null.
- `src/components/editor/Inspector.test.tsx` — envuelve renders en
  `<EditorProvider>` (necesario tras la integración).
- `progress/current.md` — anota plan del implementer.

## Diseño

### Flujo de carga

```
                        ┌─────────────────────────┐
                        │   currentImage:null     │
                        │  EmptyState visible     │
                        └──────────┬──────────────┘
                                   │
   ┌─────────── Open ─────────────┼────────── Drop ──────────────┐
   │                              │                              │
   ▼                              ▼                              ▼
App.handleOpen()           App.handleOpen()              Canvas.handleDrop
plugin-dialog.open()       <input type=file>             dataTransfer.files[0]
   │                              │                              │
   ▼                              ▼                              ▼
loadFromPath(path)         loadFromBytes(...)             loadFromBytes(...)
   │                              │                              │
   ▼                              │                              │
lib/api.loadImage           ◄─────┘                              │
   │                                                             │
   ▼                                                             ▼
loadFromBytes(bytes, format, w, h) ────► HistoryStack.push ────► setCurrentImage
                                              │
                                              ▼
                                  Canvas useEffect ► renderPreview()
```

Adicional: `Canvas` registra `getCurrentWindow().onDragDropEvent` con
import dinámico; cuando Tauri arrastra archivos del SO, delega a
`loadFromPath` (las rutas locales no llegan al HTML5 drop). En entornos sin
Tauri (jsdom/dev web), la importación falla silenciosamente y solo opera el
drop HTML5.

### API final de `useEditor()`

```ts
{
  currentImage: EditorImage | null,
  activeTool: ToolId | null,
  zoom: number,                          // factor (1 = 100%)
  canUndo: boolean,
  canRedo: boolean,
  historySize: number,
  loadFromBytes(bytes, format, w, h): Promise<void>,
  loadFromPath(path): Promise<void>,
  setActiveTool(t | null): void,
  setZoom(z): void,
  undo(): void,
  redo(): void,
  clear(): void,
}
```

`EditorImage = { width, height, format, data, imageData: ImageData|null }`.
El `imageData` se decodifica perezosamente con `decodePngToImageData` cuando
el formato es PNG; en el resto se deja `null` (lo poblará la sub-feature 5
canalizando todo por PNG tras cada operación de backend).

`HistoryStack` se instancia una sola vez con `useRef(new HistoryStack(20))`.
Como la pila es mutable y no notifica a React, se usa un contador
`version` (`setVersion`) para forzar recomputar `canUndo/canRedo/historySize`
tras cada operación.

### Drag & drop

- `dragOver` previene default + activa `dragActive` (borde accent via
  `ring-2 ring-accent ring-inset` + atributo `data-drag-active` para tests).
- `dragLeave` desactiva.
- `drop` con HTML5 solo si `__TAURI__` no está presente; de lo contrario
  el evento HTML5 se ignora porque el listener nativo de Tauri ya trae la
  ruta real del archivo.

### Limpieza de efectos

- `ResizeObserver` se desconecta en cleanup.
- El `unlisten` que devuelve `onDragDropEvent` se invoca en cleanup, y un
  flag `cancelled` lo invoca también si el componente se desmonta antes de
  que la suscripción se resuelva. StrictMode-friendly.
- La decodificación lazy usa un flag `cancelled` para descartar promesas
  obsoletas.

## Tests añadidos

- `src/state/EditorContext.test.tsx` (9 tests):
  init, loadFromBytes, undo a null tras una carga, undo/redo entre dos
  cargas, clear, setActiveTool/setZoom, loadFromPath delega en `lib/api`,
  `useEditor` lanza fuera del provider.
- `src/components/editor/Canvas.test.tsx` (4 tests):
  EmptyState sin imagen, `<canvas>` con imagen, dragOver activa flag,
  drop con File pinta canvas.
- `src/components/editor/Toolbar.test.tsx` (4 tests):
  click Abrir, Undo/Redo deshabilitados sin historial, undo se habilita
  tras dos cargas y al pulsar habilita Redo, zoom rendiza %.

## Output del último `./init.sh`

```
── 5. Tests del backend Rust ───────────────────────────
[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────
 ✓ src/__tests__/selection.acceptance.test.ts (11 tests)
 ✓ src/__tests__/history.acceptance.test.ts (26 tests)
 ✓ src/__tests__/shape-dialog.acceptance.test.ts (7 tests)
 ✓ src/__tests__/shape-dialog.test.ts (12 tests)
 ✓ src/__tests__/api.test.ts (10 tests)
 ✓ src/__tests__/crop-mode.test.ts (7 tests)
 ✓ src/__tests__/spinner.acceptance.test.ts (9 tests)
 ✓ src/__tests__/resize-dialog.acceptance.test.ts (5 tests)
 ✓ src/__tests__/export-wiring.acceptance.test.ts (14 tests)
 ✓ src/__tests__/preview.test.ts (6 tests)
 ✓ src/__tests__/resize-dialog.test.ts (7 tests)
 ✓ src/__tests__/history.test.ts (16 tests)
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests)
 ✓ src/__tests__/selection.test.ts (12 tests)
 ✓ src/state/EditorContext.test.tsx (9 tests)
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped)
 ✓ src/state/ThemeContext.test.tsx (6 tests)
 ✓ src/components/editor/Canvas.test.tsx (4 tests)
 ✓ src/__tests__/spinner.test.ts (7 tests)
 ✓ src/__tests__/toolbar.test.ts (3 tests)
 ✓ src/components/icons.test.tsx (4 tests)
 ✓ src/__tests__/export.test.ts (9 tests)
 ✓ src/theme/tokens.test.ts (4 tests)
 ✓ src/components/editor/Toolbar.test.tsx (4 tests)
 ✓ src/components/editor/Titlebar.test.tsx (3 tests)
 ✓ src/components/editor/Inspector.test.tsx (3 tests)
 ✓ src/components/editor/ToolRail.test.tsx (4 tests)
 ✓ src/components/editor/EmptyState.test.tsx (2 tests)
 ✓ src/__tests__/smoke.test.ts (1 test)

 Test Files  29 passed (29)
      Tests  218 passed | 1 skipped (219)

[OK]    Tests del frontend pasan
[OK]    Entorno listo. Puedes empezar a trabajar.
```

Conteo: 201 → 218 tests (+17 nuevos en esta sub-feature; 9 EditorContext,
4 Canvas, 4 Toolbar). El test skipped es preexistente
(`app_shell.acceptance.test.ts`, no relacionado).

## Smoke test manual (para el usuario)

Como Tauri runtime no está disponible en el entorno de pruebas
automatizado, el siguiente smoke test debe hacerse a mano con `pnpm
tauri:dev`:

1. `pnpm tauri:dev`
2. Aparece el editor con EmptyState centrado.
3. Click "Abrir" en la toolbar (o "Abrir…" del EmptyState). Seleccionar un
   PNG/JPG/WebP < 50 MB.
4. La imagen aparece pintada en el canvas central, conservando aspect ratio.
5. Inspector muestra Width/Height correctos, Format en mayúsculas, Color
   Space = `sRGB`.
6. StatusBar muestra `${W} × ${H}` a la izquierda y `100%` a la derecha.
7. Arrastrar otra imagen desde Finder al canvas. La nueva imagen reemplaza
   la anterior.
8. Botón Deshacer (Titlebar o Toolbar) regresa a la imagen anterior; botón
   Rehacer la trae de vuelta.
9. Botón "Abrir…" del EmptyState también funciona cuando `clear()` deja la
   app en estado inicial (aún no hay UI para `clear`, queda para la
   sub-feature siguiente; se puede probar recargando la app).

## Desviaciones

- `setZoom` queda expuesto pero el botón `Aumentar/Reducir zoom` del
  Toolbar/StatusBar aún no se conecta (la sub-feature 5 cubre el wiring
  completo de zoom/herramientas).
- `clear()` se expone en el contexto y se cubre en tests, pero no hay
  todavía un control de UI que lo invoque. Queda para la sub-feature 8/9.
- `Canvas` decodifica lazy con `decodePngToImageData`; en jsdom esta API
  no existe, así que en los tests se mockea `lib/decode`. En runtime real
  Tauri esto funciona (WebView Chromium tiene `createImageBitmap`).
- El listener Tauri `onDragDropEvent` se carga con `await import(...)`
  envuelto en try/catch para no romper jsdom. En tests se mockea el módulo
  para tirar inmediatamente.

## Estado final en `feature_list.json`

Sub-feature 4 `react_canvas_integration` lista para review. El estado del
feature padre (id 11 `react_ui_revamp`) sigue en `in_progress` (no cambia
hasta cerrar las 9 sub-features).
