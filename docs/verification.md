# Verificación — Cómo demostrar que el trabajo funciona

> Regla de oro: **el agente no dice "funciona", lo demuestra**.
> Toda feature termina con evidencia ejecutable, no con afirmaciones.

## Niveles de verificación

### Nivel 1 — Tests unitarios Rust (obligatorio para backend)

Toda función pública en `src-tauri/src/` tiene al menos un test que:

1. Cubre el camino feliz.
2. Cubre al menos un camino de error si la función puede fallar.

Comando:
```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

### Nivel 2 — Tests de integración Rust (obligatorio para comandos Tauri)

Cada comando `#[tauri::command]` tiene un test en `src-tauri/tests/<feature>_test.rs`
que lo invoca como función Rust normal (los tests no necesitan levantar la
app Tauri completa) con inputs realistas y verifica el resultado.

Patrón:

```rust
use tempfile::TempDir;
use image::{DynamicImage, ImageFormat};
use std::io::Cursor;

#[test]
fn test_resize_reduces_dimensions() {
    let img = DynamicImage::new_rgba8(100, 100);
    let mut bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png).unwrap();

    let resized = resize_image(bytes, 50, 50, false).expect("resize falló");

    let decoded = image::load_from_memory(&resized).unwrap();
    assert_eq!(decoded.width(), 50);
    assert_eq!(decoded.height(), 50);
}
```

### Nivel 3 — Tests del frontend (obligatorio para features de UI)

Las features que añaden módulos a `src/lib/` o componentes a
`src/components/` tienen tests con el framework adoptado en
`bootstrap_tauri`. Los tests:

- No requieren Tauri runtime (los comandos se mockean en `lib/api`).
- Usan `OffscreenCanvas` o jsdom para verificar render de canvas.
- Verifican estado de stores/módulos, no detalles de implementación.

### Nivel 4 — Smoke test manual (obligatorio para features de UI nuevas)

Cada feature con cambios de UI deja en `progress/impl_<feature>.md` un
bloque "Smoke test manual" con:

1. Pasos exactos (con teclas/clicks).
2. Resultado esperado.
3. Captura de pantalla si la diferencia es visual (opcional pero
   recomendado; guardar fuera del repo, referenciar por URL/path).

Ejemplo:

```markdown
## Smoke test manual — feature crop_image

1. `pnpm tauri:dev`
2. Click en "Abrir", seleccionar `/tmp/sample.png` (512x512).
3. Click en "Recortar". El cursor cambia a crosshair.
4. Arrastrar desde (100, 100) hasta (400, 400). Aparece un rectángulo
   semitransparente.
5. Pulsar Enter. El preview muestra la región recortada (300x300).
6. Pulsar Cmd+Z. El preview vuelve a la imagen original.

Resultado esperado: la imagen recortada conserva los píxeles originales
sin reescalado.
```

## Anti-patrones (no hacer)

- ❌ "He añadido el comando, debería funcionar." → falta test ejecutable.
- ❌ Test que solo verifica que la función no panica. → tiene que
  comprobar el resultado concreto (dimensiones, contenido de píxeles,
  formato de salida, etc.).
- ❌ Mocks del filesystem en Rust. → usa `tempfile::TempDir` real.
- ❌ Imágenes PNG/JPG commiteadas como fixtures. → genera la imagen en
  memoria con el crate `image`.
- ❌ Marcar la feature como `done` sin pasar `./init.sh`.
- ❌ Tests que dependen del orden de ejecución (estado compartido entre
  tests).

## Patrones para tests con imágenes

### Generar fixtures en memoria (Rust)

```rust
fn red_png(w: u32, h: u32) -> Vec<u8> {
    use image::{ImageBuffer, Rgba, ImageFormat};
    use std::io::Cursor;

    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .unwrap();
    bytes
}
```

### Verificar píxeles concretos (Rust)

```rust
let decoded = image::load_from_memory(&result).unwrap().to_rgba8();
assert_eq!(decoded.get_pixel(0, 0), &Rgba([0, 0, 0, 0])); // esquina transparente
assert_eq!(decoded.get_pixel(50, 50), &Rgba([255, 0, 0, 255])); // centro rojo
```

### Mock de comando Tauri en frontend

```ts
// src/__tests__/preview.test.ts
import { vi } from "vitest";

vi.mock("../lib/api", () => ({
  loadImage: vi.fn().mockResolvedValue({
    width: 2,
    height: 2,
    format: "png",
    data: new Uint8Array([255, 0, 0, 255,  0, 255, 0, 255,  0, 0, 255, 255,  255, 255, 0, 255]),
  }),
}));
```

## Verificación final antes de cerrar

```bash
./init.sh           # debe terminar con [OK] Entorno listo
```

Si `./init.sh` está rojo, **no** marques nada como `done`. Anota el bloqueo
en `progress/current.md` y cambia la feature a `blocked` en
`feature_list.json` si no puedes resolverlo en la sesión.
