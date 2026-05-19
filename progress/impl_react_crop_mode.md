# Informe del implementer — Sub-feature 7 `react_crop_mode`

## Archivos modificados / creados

- **Nuevo** `src/components/editor/CropOverlay.tsx` — overlay React absoluto
  con 8 handles, dimming exterior (4 paneles), grid de tercios, toolbar
  contextual (ratio Libre/1:1/4:3/16:9 + Aplicar/Cancelar), interacción
  move/resize/draw y atajos Enter/Esc.
- **Nuevo** `src/components/editor/CropOverlay.test.tsx` — 8 tests RTL.
- **Modificado** `src/state/ToolActions.ts` — añade `applyCrop(rect)` que
  envuelve `cropImage` con `withSpinner` y refresca via `loadFromBytes`.
- **Modificado** `src/state/ToolActions.test.tsx` — 3 nuevos casos para
  `applyCrop` (sin imagen, rect nulo, happy path).
- **Modificado** `src/components/editor/Canvas.tsx` — expone `lastRect`
  (RenderedRect en canvas px) en estado React; cuando `activeTool === 'crop'`
  e imagen cargada, monta `<CropOverlay/>`. `onConfirm` llama
  `actions.applyCrop(rect)` y resetea `activeTool` a `null`; `onCancel`
  solo desactiva la herramienta.
- **Modificado** `src/components/editor/Canvas.test.tsx` — añade
  `DialogsProvider`, mocks de las APIs faltantes y 3 nuevos tests
  (overlay aparece con tool+imagen, no aparece sin imagen, no aparece
  sin tool).

No se tocaron `src/lib/*`, `src-tauri/*`, ni `src/__tests__/*`.

## Diseño

### Conversión de coordenadas

El overlay vive en CSS px (DOM absoluto). `rendered: RenderedRect` llega
en píxeles del propio canvas (resolución `canvas.width × canvas.height`).
La conversión a CSS px se hace con
`canvas.getBoundingClientRect()`:

```
sx = boundingRect.width  / canvas.width
sy = boundingRect.height / canvas.height
imageCss = { x: rendered.x * sx, y: rendered.y * sy,
             width: rendered.width * sx, height: rendered.height * sy }
```

El overlay se posiciona exactamente sobre la imagen pintada (no sobre
todo el canvas), usando `imageCss`.

Para el ratio CSS px → image px, dentro del overlay basta con dividir
por `imgWidth/imgHeight`:

```
rectCss.x = imageCss.x + rect.x * (imageCss.width / imgWidth)
rectCss.y = imageCss.y + rect.y * (imageCss.height / imgHeight)
```

### Diagrama de interacción (drag)

```
mouseDown en handle/rect/área libre
        │
        ▼
clientToImage(canvas, rendered, imgW, imgH, clientX, clientY)
        │ → punto en coords de imagen
        ▼
setDrag({ kind: "move" | "resize" | "draw", startRect, startPoint, handle? })
        │
        ▼  useEffect adjunta listeners globales (mousemove/mouseup)
        ▼
mouseMove → clientToImage → según kind:
    - move:   newRect = startRect + (point - startPoint), clamp interno
    - resize: resizeFromHandle(startRect, startPoint, point, handle)
              + applyRatio(...) si ratio activo
    - draw:   normalizeRect(startPoint, point) + applyRatio(... , "se")
        │
        ▼
setRectClamped(next)   ── clampRectToImage del módulo lib/selection
        │
        ▼
mouseUp → setDrag({ kind: "none" })  → useEffect limpia listeners
```

### Ratio locks

`applyRatio(rect, ratio, anchor)` reconstruye el rect manteniendo la
proporción, anclando uno de los 8 handles o el centro. Estrategia:
`targetWidth = max(rect.width, rect.height * ratio)`, luego se reposiciona
según el `anchor` para que el handle correspondiente quede fijo.

### Toolbar contextual

Flotante centrada arriba (`top: 8px`), con `onMouseDown` capturado
(stopPropagation) para que clicks no inicien un drag de selección.

## Tests añadidos

| Suite                                | Casos nuevos |
|--------------------------------------|--------------|
| `CropOverlay.test.tsx`               | 8            |
| `ToolActions.test.tsx`               | 3            |
| `Canvas.test.tsx`                    | 3            |
| **Total**                            | **14**       |

`CropOverlay.test.tsx` cubre:
- Init con rect completo → `onConfirm` recibe `{x:0,y:0,width:imgW,height:imgH}`.
- Render de 8 handles, 4 paneles de dimming, 4 líneas de tercios.
- Click "Cancelar" → `onCancel`.
- Tecla Esc/Enter → `onCancel`/`onConfirm`.
- Drag del handle SE → rect en coords de imagen recortado a la mitad.
- Ratio 1:1 fuerza `width === height`.
- Botón de ratio activo lleva `aria-pressed="true"`.
- Region con `aria-label="Selección de recorte"`.

`ToolActions.applyCrop`:
- Sin imagen → no llama API.
- Rect de área nula → no llama API.
- Happy path → `cropImage(samplePng, 0, 0, 10, 10)` y `loadFromBytes` con
  los bytes de salida.

`Canvas`:
- `activeTool='crop'` + imagen → `crop-overlay` montado.
- Sin imagen + `activeTool='crop'` → no overlay.
- Imagen sin `activeTool='crop'` → no overlay.

## Output del último `./init.sh`

```
 ✓ src/components/editor/Canvas.test.tsx (7 tests) 199ms
 ✓ src/__tests__/selection.test.ts (12 tests) 4ms
 ✓ src/state/DialogsContext.test.tsx (4 tests) 231ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 44ms
 ✓ src/state/ThemeContext.test.tsx (6 tests) 134ms
 ✓ src/components/editor/Toolbar.test.tsx (8 tests) 258ms
 ✓ src/__tests__/spinner.test.ts (7 tests) 22ms
 ✓ src/components/dialogs/ResizeDialog.test.tsx (6 tests) 286ms
 ✓ src/components/dialogs/ShapeDialog.test.tsx (4 tests) 453ms
 ✓ src/components/icons.test.tsx (4 tests) 87ms
 ✓ src/__tests__/export.test.ts (9 tests) 3ms
 ✓ src/components/editor/Titlebar.test.tsx (3 tests) 194ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 23ms
 ✓ src/components/editor/ToolRail.test.tsx (5 tests) 474ms
 ✓ src/components/dialogs/ExportDialog.test.tsx (5 tests) 224ms
 ✓ src/theme/tokens.test.ts (4 tests) 1ms
 ✓ src/components/editor/Inspector.test.tsx (3 tests) 52ms
 ✓ src/__tests__/smoke.test.ts (1 test) 4ms
 ✓ src/components/dialogs/Spinner.test.tsx (3 tests) 33ms
 ✓ src/components/editor/EmptyState.test.tsx (2 tests) 39ms

 Test Files  36 passed (36)
      Tests  269 passed | 1 skipped (270)
   Start at  19:21:30
   Duration  4.08s

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual

1. `pnpm tauri:dev`.
2. Abrir una imagen (drag&drop o botón "Abrir").
3. Click en ToolRail → "Recortar". El item queda `aria-pressed=true` y
   aparece el overlay con la selección cubriendo toda la imagen, dimming
   exterior, grid de tercios y 8 handles azules.
4. Arrastrar el handle SE hacia adentro: el rect se redimensiona y el
   dimming se ajusta.
5. Click en "1:1": el rect pasa a ser cuadrado.
6. Click en "Aplicar": la imagen se recorta y vuelve `activeTool` a null;
   el botón "Recortar" se desmarca.
7. Repetir con "Cancelar": el overlay desaparece sin modificar la imagen.
8. Probar Enter/Esc con el overlay enfocado: equivalentes a Aplicar/Cancelar.

## Desviaciones

- **Toolbar de zoom**: la sub-feature menciona como opcional ocultar el
  zoom y mostrar un hint cuando `activeTool === 'crop'`. No lo
  implementé: la toolbar contextual del overlay ya muestra los controles
  necesarios y el hint añade ruido sin valor funcional. El comportamiento
  del overlay es plenamente autosuficiente.
- **Dimming via 4 `<div>` con `bg-black/40`** en vez del `clip-path` del
  legacy (más legible en React, no requiere recalcular `polygon`).
- **Drag interactions vía listeners globales** (`window`) en lugar de
  pointer capture: garantiza que el drag funcione aunque el cursor salga
  de la zona del overlay, y es más fácil de testear con `fireEvent`.
- **Mock de `getBoundingClientRect`** en `CropOverlay.test.tsx` siguiendo
  la sugerencia del briefing para tests deterministas en jsdom.
- **`Canvas.test.tsx`** ahora envuelve con `DialogsProvider` (Canvas usa
  `useToolActions`, que requiere ambos contextos). Mocks de api añadidos
  para evitar imports rotos.

## Estado final en `feature_list.json`

`react_ui_revamp` (id 11) sigue en `in_progress`. Esta sub-feature
(`react_crop_mode`) queda en `in_progress` a la espera del reviewer.
