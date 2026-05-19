# Informe del implementer — Feature `react_inspector_state`

(Sub-feature 8 de 9 de `react_ui_revamp`, id 11.)

## Archivos modificados

- `src/state/EditorContext.tsx`
- `src/state/ToolActions.ts`
- `src/components/editor/CropOverlay.tsx`
- `src/components/editor/Inspector.tsx`
- `src/state/EditorContext.test.tsx` (tests añadidos)
- `src/components/editor/Inspector.test.tsx` (reescrito con Seeder + nuevos casos)
- `src/components/editor/CropOverlay.test.tsx` (wrapper `EditorProvider` para
  satisfacer el nuevo `useEditor()` dentro del overlay)

## Diseño

### Firma final del `EditorContext`

```ts
interface EditorContextValue {
  currentImage: EditorImage | null;
  activeTool: ToolId | null;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  historySize: number;
  history: {
    labels: string[];
    cursor: number;
    canUndo: boolean;
    canRedo: boolean;
    jumpTo: (index: number) => void;
  };
  cropRect: Rect | null;
  loadFromBytes: (
    bytes: Uint8Array,
    format: SupportedImageFormat,
    width: number,
    height: number,
    label?: string,
  ) => Promise<void>;
  loadFromPath: (path: string, label?: string) => Promise<void>;
  setActiveTool: (tool: ToolId | null) => void;
  setZoom: (zoom: number) => void;
  setCropRect: (rect: Rect | null) => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
}
```

### Decisiones clave

- **Etiquetas paralelas al `HistoryStack`**: mantenemos `historyLabels: string[]`
  y `historyCursor: number` en React state. Para que dos `loadFromBytes` async
  consecutivos se sincronicen entre re-renders, espejamos el cursor en un
  `historyCursorRef` (un setter funcional sobre `historyLabels` no resuelve el
  problema porque también necesitamos leer el cursor *antes* de truncar el
  futuro). Cuando el stack rebasa el límite y descarta el más viejo, hacemos
  el mismo `slice` sobre los labels.
- **`jumpToHistory(i)`**: avanza el cursor del stack repetidamente con
  `undo()/redo()`. Tras terminar, fija `currentImage` con el resultado y el
  cursor en `i`. Si `i` está fuera de rango, es no-op.
- **`label` opcional**: por defecto deriva del formato (`Cargar PNG/JPEG/WebP`).
  `ToolActions` ahora pasa labels explícitos:
  - `openImage` → `"Abrir imagen"`.
  - `resize` → `"Redimensionar W×H"`.
  - `removeBackground` → `"Quitar fondo"`.
  - `applyCrop` → `"Recortar W×H"`.
  - `applyShape` → `"Aplicar <shape>"`.
- **`cropRect` en el contexto**: `CropOverlay` publica su rect interno via
  `useEffect([rect, setCropRect])`, y limpia en `unmount` y `onCancel`. El
  Inspector lo lee para mostrar X/Y/Width/Height en la sección Crop.
- **Sección Crop oculta** completamente (no se renderiza la sección) si
  `activeTool !== "crop"`.
- **Inspector Image**: añadido campo `Resolution` (72 ppi). Formato corregido:
  `png → PNG`, `jpg → JPEG`, `webp → WebP` (antes mostraba `JPG`).
- **Lista History**: cada entrada es un `<button>` con
  `aria-label="Estado N: <label>"`, icono pequeño por tipo (Open/Resize/Crop/
  Wand/Shape derivado del prefijo del label), estilo activo
  `bg-accent-soft text-accent` para `index === cursor`, `text-muted opacity-50`
  para entradas en el futuro. Si está vacía, "Sin operaciones todavía".
- **Scroll vertical** activado en el aside: `overflow-y-auto overflow-x-hidden`.

### Restricciones respetadas

- `src/lib/history.ts` intacto. Toda la lógica de labels/cursor vive en el
  contexto React.
- No se instalaron dependencias.
- No se tocó `src-tauri/*` ni `src/__tests__/*`.
- No se marcó nada `done`.

## Tests añadidos

### `src/state/EditorContext.test.tsx`

- `loadFromBytes` con label personalizado lo agrega al historial.
- `loadFromBytes` sin label deriva uno desde el formato (`Cargar PNG`).
- `jumpTo` coloca el cursor en el índice indicado y restaura `currentImage`
  con la entrada correspondiente; tras hacer jump al primero, `canRedo` es
  `true`.
- `clear` vacía también `historyLabels` y resetea el cursor a `-1`.
- `setCropRect` actualiza/limpia `cropRect` en el contexto.

### `src/components/editor/Inspector.test.tsx` (reescrito)

- Las secciones Image y History están presentes; Crop **no** se renderiza por
  defecto.
- La sección Image muestra Width/Height/Format/Color Space/**Resolution**.
- "Sin operaciones todavía" cuando el historial está vacío.
- Formato `JPEG` cuando `currentImage.format === "jpg"`, `WebP` cuando
  `"webp"`. Se muestra `72` + `ppi`.
- Con dos entradas: ambos items en `history-list`, el último con
  `aria-current="step"` y clase `bg-accent-soft`; el anterior sin
  `aria-current`.
- Click en `history-item-0` mueve el cursor a 0; el item 1 pasa a
  `opacity-50` (futuro).
- Sección Crop oculta con `activeTool === "resize"`.
- Sección Crop visible con `activeTool === "crop"` y `cropRect` seteado;
  muestra los valores X/Y/Width/Height (5, 7, 30, 40).

### `src/components/editor/CropOverlay.test.tsx`

- Wrap general con `<EditorProvider>` para satisfacer el nuevo `useEditor()`
  dentro del overlay. Lógica de los 8 tests existentes preservada.

## Output del último `./init.sh`

```
 Test Files  36 passed (36)
      Tests  281 passed | 1 skipped (282)
[OK]    Tests del frontend pasan
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Desviaciones

- En la sección Image añadí un grid extra de una columna para `Resolution`
  (en lugar de meterlo en el primer grid 2×2) para conservar el patrón
  visual de pares de la sección. El test pasa porque inspecciona por texto.
- En lugar de mantener `historyCursor` como prop separado del `history`,
  lo expuse **dentro** del objeto `history` (`history.cursor`) como pide la
  guía. No se añadió alias en el top-level (los consumidores actuales
  no lo necesitan).
- Los labels en jsdom para el primer test "renderiza las secciones" siguen
  funcionando porque la sección Crop ya no se renderiza cuando
  `activeTool !== "crop"`.

## Estado final en `feature_list.json`

Feature 11 `react_ui_revamp` sigue en `in_progress` (esperando review de
sub-feature 8 y luego sub-feature 9 `react_polish_tests`).
