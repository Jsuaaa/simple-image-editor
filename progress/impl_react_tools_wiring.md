# Informe del implementer — Feature #11.5 `react_tools_wiring`

## Archivos modificados

- `src/state/ToolActions.ts` (nuevo): hook `useToolActions()` que encapsula
  las acciones one-shot (`openImage`, `resize`, `removeBackground`,
  `applyShape`, `exportImage`) usando `EditorContext` + `DialogsContext` +
  `lib/api`.
- `src/state/ToolActions.test.tsx` (nuevo): 10 tests RTL cubriendo guardas
  por `currentImage`, cancelación de diálogos, integración con
  `withSpinner` y flujo completo de exportación (export dialog → save
  dialog → API).
- `src/components/editor/Toolbar.tsx`: cableado de `onExport` + `canExport`,
  zoom +/- con clamp `[0.1, 8]` y factor `*1.25`, doble click en el
  readout para restablecer a 100%.
- `src/components/editor/Toolbar.test.tsx`: nuevos casos para `onExport`,
  estado disabled cuando `canExport=false`, zoom in y reset por doble
  click.
- `src/components/editor/ToolRail.test.tsx`: nuevo caso de click en
  `Tamaño` que verifica que el padre recibe `onSelect("resize")` sin
  asumir side-effects.
- `src/App.tsx`: refactor para usar `useToolActions()` y enrutar los
  clicks del `ToolRail` en `handleToolClick` (one-shots vs. modales).
- `progress/current.md`: bitácora actualizada con plan de sub-feature 5.

## Diseño

- **No se añadió `applyResult` a `EditorContext`.** `loadFromBytes` ya
  hace exactamente push al `HistoryStack` + actualización de
  `currentImage` + decode opcional a `ImageData`, así que se reutiliza
  directamente.
- `useToolActions()` devuelve un objeto memoizado para que los consumidores
  puedan pasarlo como dependencia de `useCallback`/`useEffect` sin
  re-render thrashing.
- Errores de cualquier `invoke` o del diálogo de guardado se capturan con
  `try/catch` y se reportan vía `console.error` + `window.alert`
  (placeholder hasta el sistema de toasts en sub-feature 9
  `react_polish_tests`). El spinner no queda atascado: `withSpinner`
  cierra en `finally`.
- `App.tsx::handleToolClick` decide por id: `resize`, `remove_bg`,
  `shape`, `export` disparan acciones one-shot sin mutar `activeTool`;
  `crop`, `move`, `text`, `brush`, `adjust` actualizan `activeTool` para
  que la sub-feature 7 (crop overlay) y posteriores los aprovechen.
- Zoom en `Toolbar`: factor `*1.25` con `clampZoom` en `[0.1, 8]`. El
  doble click sobre el readout vuelve a 1. Solo se actualiza el factor;
  el zoom visual real se decidirá en sub-feature 8.

### Firma de `useToolActions()`

```ts
export interface ToolActions {
  openImage: () => Promise<void>;
  resize: () => Promise<void>;
  removeBackground: () => Promise<void>;
  applyShape: () => Promise<void>;
  exportImage: () => Promise<void>;
}

export function useToolActions(): ToolActions;
```

### Tabla "Botón → acción → API → history"

| UI                     | Acción                       | API (`src/lib/api.ts`)            | History |
|------------------------|------------------------------|-----------------------------------|---------|
| Toolbar "Abrir"        | `actions.openImage`          | `loadImage` (Tauri) / `<input>`   | push    |
| Toolbar "Exportar"     | `actions.exportImage`        | `exportImage`                     | no push |
| Toolbar undo/redo      | `editor.undo/redo`           | —                                 | undo/redo |
| Toolbar zoom +/-       | `editor.setZoom`             | —                                 | —       |
| ToolRail "Recortar"    | `editor.setActiveTool('crop')` | (gestionado por sub-feature 7)  | —       |
| ToolRail "Tamaño"      | `actions.resize`             | `resizeImage`                     | push    |
| ToolRail "Fondo"       | `actions.removeBackground`   | `removeBackground`                | push    |
| ToolRail "Forma"       | `actions.applyShape`         | `applyShapeMask`                  | push    |
| ToolRail "Exportar"    | `actions.exportImage`        | `exportImage`                     | no push |
| ToolRail Move/Text/Brush/Adjust | `editor.setActiveTool(id)` | (placeholder visual)         | —       |

## Output del último `./init.sh` (últimas 30 líneas)

```
 ✓ src/components/editor/ToolRail.test.tsx (5 tests) 318ms
 ✓ src/components/dialogs/ShapeDialog.test.tsx (4 tests) 475ms
 ✓ src/__tests__/export.test.ts (9 tests) 3ms
 ✓ src/components/editor/Titlebar.test.tsx (3 tests) 127ms
 ✓ src/theme/tokens.test.ts (4 tests) 2ms
 ✓ src/components/dialogs/ExportDialog.test.tsx (5 tests) 141ms
 ✓ src/components/editor/Inspector.test.tsx (3 tests) 44ms
 ✓ src/__tests__/smoke.test.ts (1 test) 7ms
 ✓ src/components/editor/EmptyState.test.tsx (2 tests) 49ms
 ✓ src/components/dialogs/Spinner.test.tsx (3 tests) 38ms

 Test Files  35 passed (35)
      Tests  255 passed | 1 skipped (256)
   Start at  19:12:56
   Duration  3.74s

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual (pendiente de ejecutar por el leader/user)

`pnpm tauri:dev` →

1. Cargar imagen (Abrir o drop).
2. ToolRail → Tamaño → diálogo redimensionar → confirmar; verificar
   resultado en canvas y que Undo se habilita.
3. ToolRail → Fondo (spinner "Quitando fondo…", resultado con tablero).
4. ToolRail → Forma → círculo; verificar transparencia.
5. Toolbar/ToolRail → Exportar → JPG/PNG/WebP, confirmar archivo en disco.
6. Undo/Redo entre operaciones intermedias.

## Desviaciones

- No se añadió `applyResult` al `EditorContext` (decisión documentada
  arriba: `loadFromBytes` cubre el caso).
- Manejo de errores: `window.alert` temporal en lugar de toast. Se
  documenta como deuda para sub-feature 9.
- Zoom: solo se actualiza el factor numérico; el zoom visual real
  (transform CSS sobre el canvas) queda fuera de scope.

## Estado final en `feature_list.json`

Feature #11 `react_ui_revamp` sigue `in_progress` (sub-features 1-4 y 6
done; 5 implementada, pendiente review). El leader debe lanzar
`reviewer`/`tester` antes de marcar la sub-feature como cerrada.
