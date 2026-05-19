//! Tests de aceptación independientes para la feature `remove_background`
//! (id=7).
//!
//! Escritos por el tester independiente **sin mirar el cuerpo** de
//! `src-tauri/src/commands/remove_bg.rs` ni `src-tauri/src/core/pixels.rs`
//! ni `progress/impl_remove_background.md`. Las decisiones de
//! signatura/comportamiento proceden únicamente de:
//!   - `feature_list.json#7` (criterios de aceptación).
//!   - `progress/research_remove_background.md` (signatura `remove_background`,
//!     struct `TransparentImage`, constante `BG_TOLERANCE = 32` y el algoritmo
//!     manual flood fill desde bordes).
//!   - `src-tauri/src/error.rs` (variantes finales de `AppError`).
//!   - `src-tauri/src/lib.rs` (re-exports `remove_background`,
//!     `TransparentImage`).
//!   - Signatura pública (solo signatura) de `src-tauri/src/commands/remove_bg.rs`.

use std::io::Cursor;
use std::time::Instant;

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};

use simple_image_editor_lib::{remove_background, AppError, TransparentImage};

// ---------------------------------------------------------------------------
// Helpers locales: in-memory, sin tocar disco.
// ---------------------------------------------------------------------------

/// PNG RGBA sólido del color indicado.
fn solid_png(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(color));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG sólido");
    bytes
}

/// PNG RGBA con un cuadrado de `fg_size` centrado sobre un fondo `bg`.
fn centered_square_png(w: u32, h: u32, bg: [u8; 4], fg_size: u32, fg: [u8; 4]) -> Vec<u8> {
    assert!(fg_size <= w && fg_size <= h);
    let ox = (w - fg_size) / 2;
    let oy = (h - fg_size) / 2;
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        if x >= ox && x < ox + fg_size && y >= oy && y < oy + fg_size {
            Rgba(fg)
        } else {
            Rgba(bg)
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG centered square");
    bytes
}

/// JPEG RGB con un cuadrado central sobre fondo `bg`. JPEG no tiene alpha.
fn centered_square_jpeg(w: u32, h: u32, bg: [u8; 3], fg_size: u32, fg: [u8; 3]) -> Vec<u8> {
    assert!(fg_size <= w && fg_size <= h);
    let ox = (w - fg_size) / 2;
    let oy = (h - fg_size) / 2;
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        if x >= ox && x < ox + fg_size && y >= oy && y < oy + fg_size {
            Rgb(fg)
        } else {
            Rgb(bg)
        }
    });
    let mut bytes = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut bytes, 95);
    encoder
        .encode_image(&DynamicImage::ImageRgb8(img))
        .expect("encode JPEG fixture");
    bytes
}

/// Ejecuta una future en el bloqueo del runtime async de Tauri. Patrón
/// idéntico al usado por `tauri::async_runtime` para tests síncronos.
fn run<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

/// Helper: decodifica el PNG resultado a RGBA8.
fn decode_rgba(out: &TransparentImage) -> image::RgbaImage {
    image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8()
}

// ---------------------------------------------------------------------------
// Tests de aceptación
// ---------------------------------------------------------------------------

/// Criterio literal del acceptance: fondo blanco uniforme + objeto rojo →
/// píxeles blancos pasan a alpha=0, el objeto preserva alpha=255 y rojo.
/// También verifica `width`, `height`, `format` de la struct retornada.
#[test]
fn acceptance_fondo_blanco_objeto_rojo_50x50() {
    let bytes = centered_square_png(50, 50, [255, 255, 255, 255], 10, [255, 0, 0, 255]);

    let out = run(remove_background(bytes)).expect("remove_background devuelve Ok");

    assert_eq!(out.format, "png", "format debe ser \"png\"");
    assert_eq!(out.width, 50, "width preserva tamaño original");
    assert_eq!(out.height, 50, "height preserva tamaño original");

    let pixels = decode_rgba(&out);
    assert_eq!(pixels.get_pixel(0, 0)[3], 0, "esquina (0,0) transparente");
    assert_eq!(
        pixels.get_pixel(49, 49)[3],
        0,
        "esquina (49,49) transparente"
    );

    // El cuadrado rojo ocupa (20..30, 20..30); (25,25) está en su centro.
    let center = pixels.get_pixel(25, 25);
    assert_eq!(center[3], 255, "centro del cuadrado rojo opaco");
    // RGB ≈ rojo. Permitimos diferencia mínima por re-encode PNG si lo hubiera.
    assert!(
        center[0] >= 250 && center[1] <= 5 && center[2] <= 5,
        "centro debe ser ~rojo, obtenido {:?}",
        center
    );
}

/// Fondo negro + objeto blanco: los píxeles negros pasan a alpha=0; los
/// blancos del centro siguen opacos. Verifica que el algoritmo no asume
/// blanco como fondo.
#[test]
fn acceptance_fondo_negro_objeto_blanco_50x50() {
    let bytes = centered_square_png(50, 50, [0, 0, 0, 255], 10, [255, 255, 255, 255]);

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    assert_eq!(pixels.get_pixel(0, 0)[3], 0);
    assert_eq!(pixels.get_pixel(49, 49)[3], 0);
    let center = pixels.get_pixel(25, 25);
    assert_eq!(center[3], 255, "blanco del centro opaco");
    assert!(
        center[0] >= 250 && center[1] >= 250 && center[2] >= 250,
        "centro debe ser blanco, obtenido {:?}",
        center
    );
}

/// Fondo verde + objeto azul: el algoritmo NO debe asumir blanco/negro.
#[test]
fn acceptance_fondo_verde_objeto_azul_30x30() {
    let bytes = centered_square_png(30, 30, [0, 255, 0, 255], 6, [0, 0, 255, 255]);

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    // 4 esquinas y centros de los bordes deben ser fondo (alpha=0).
    assert_eq!(pixels.get_pixel(0, 0)[3], 0);
    assert_eq!(pixels.get_pixel(29, 0)[3], 0);
    assert_eq!(pixels.get_pixel(0, 29)[3], 0);
    assert_eq!(pixels.get_pixel(29, 29)[3], 0);

    // El cuadrado azul ocupa (12..18, 12..18). (15,15) es su centro.
    let center = pixels.get_pixel(15, 15);
    assert_eq!(center[3], 255, "centro azul opaco");
    assert!(
        center[2] >= 250 && center[0] <= 5 && center[1] <= 5,
        "centro debe ser azul, obtenido {:?}",
        center
    );
}

/// Imagen completamente uniforme blanca: todos los píxeles deben quedar
/// con alpha=0 tras la operación.
#[test]
fn acceptance_imagen_uniforme_todo_transparente() {
    let bytes = solid_png(20, 20, [255, 255, 255, 255]);

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    for y in 0..20 {
        for x in 0..20 {
            assert_eq!(
                pixels.get_pixel(x, y)[3],
                0,
                "pixel ({x},{y}) debe quedar transparente en imagen uniforme"
            );
        }
    }
}

/// Imagen 20x20 con borde blanco y un cuadrado central que ya estaba con
/// alpha=0. El algoritmo debe seguir marcando el blanco como fondo (todo
/// queda alpha=0) sin pintar el interior transparente como "objeto opaco".
/// Es decir: un input con transparencia previa no engaña al algoritmo.
#[test]
fn acceptance_imagen_con_alpha_cero_previa_no_engana_al_algoritmo() {
    // Borde blanco opaco; interior transparente (alpha=0 con RGB blanco).
    let img = ImageBuffer::from_fn(20, 20, |x, y| {
        let on_border = x == 0 || y == 0 || x == 19 || y == 19;
        if on_border {
            Rgba([255u8, 255, 255, 255])
        } else {
            Rgba([255u8, 255, 255, 0])
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG");

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    // El interior (que ya era transparente) DEBE quedar transparente.
    assert_eq!(
        pixels.get_pixel(10, 10)[3],
        0,
        "interior sigue transparente"
    );
    // El borde blanco también queda transparente (es fondo).
    assert_eq!(pixels.get_pixel(0, 0)[3], 0, "borde blanco transparente");
    assert_eq!(pixels.get_pixel(19, 19)[3], 0);
}

/// Bytes no decodificables: la spec admite `Decode` o `UnsupportedFormat`.
/// La variante en este proyecto es `UnsupportedFormat` (no existe `Decode`).
#[test]
fn acceptance_bytes_no_decodificables_devuelve_error_de_formato() {
    let bytes = vec![0u8; 8];

    let err = run(remove_background(bytes)).expect_err("bytes no-imagen deben fallar");

    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, obtuvo {err:?}"
    );
}

/// Re-encode siempre a PNG: si la entrada es JPEG, el output debe empezar
/// con la firma PNG `[0x89, 0x50, 0x4E, 0x47, ...]`.
#[test]
fn acceptance_reencode_siempre_a_png_aunque_entrada_sea_jpeg() {
    let bytes = centered_square_jpeg(30, 30, [255, 255, 255], 10, [255, 0, 0]);

    let out = run(remove_background(bytes)).expect("Ok");

    assert_eq!(out.format, "png");
    assert!(out.data.len() >= 8, "salida con cabecera");
    assert_eq!(
        &out.data[..4],
        &[0x89, 0x50, 0x4E, 0x47],
        "firma PNG en los primeros 4 bytes, obtenidos {:?}",
        &out.data[..4]
    );
}

/// Tolerancia: con `BG_TOLERANCE = 32`, un objeto cuyo color difiere del
/// fondo en `BG_TOLERANCE + 1 = 33` en cada canal NO debe ser eliminado.
/// Fondo blanco puro (255,255,255), objeto (222,222,222) → distancia
/// Chebyshev = 33 > 32 → el objeto se preserva con alpha=255.
#[test]
fn acceptance_tolerancia_objeto_justo_por_encima_no_se_elimina() {
    // Objeto NO toca el borde: queda dentro de (20..30, 20..30).
    let bytes = centered_square_png(50, 50, [255, 255, 255, 255], 10, [222, 222, 222, 255]);

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    // Borde fondo blanco: alpha=0.
    assert_eq!(pixels.get_pixel(0, 0)[3], 0);
    // Centro del objeto (25,25) debe seguir opaco: |255-222| = 33 > 32.
    let center = pixels.get_pixel(25, 25);
    assert_eq!(
        center[3], 255,
        "objeto a distancia 33 (BG_TOLERANCE+1) NO debe marcarse como fondo"
    );
}

/// Tolerancia: objeto justo dentro del threshold (distancia Chebyshev = 32).
/// Fondo blanco puro y "objeto" (223,223,223). Para que el flood fill 4-vecino
/// desde los bordes lo elimine, el cuadrado debe estar **conectado al borde**.
/// Lo colocamos pegado a (0,0). Esperamos alpha=0 en el interior del cuadrado.
#[test]
fn acceptance_tolerancia_objeto_justo_en_threshold_se_elimina_si_conectado_al_borde() {
    // 50x50 fondo blanco; "objeto" de 20x20 anclado en (0,0).
    let img = ImageBuffer::from_fn(50, 50, |x, y| {
        if x < 20 && y < 20 {
            Rgba([223u8, 223, 223, 255])
        } else {
            Rgba([255u8, 255, 255, 255])
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG");

    let out = run(remove_background(bytes)).expect("Ok");

    let pixels = decode_rgba(&out);
    // (10,10) está dentro del "objeto" 20x20 y conectado al borde por píxeles
    // que también caen dentro de la tolerancia. Debe quedar alpha=0.
    assert_eq!(
        pixels.get_pixel(10, 10)[3],
        0,
        "objeto a distancia 32 (exactamente BG_TOLERANCE) sí se considera fondo"
    );
    // Cualquier píxel del fondo blanco también queda transparente.
    assert_eq!(pixels.get_pixel(40, 40)[3], 0);
}

/// Sanity performance: 200x200 con fondo blanco + cuadrado rojo central.
/// La operación debe completarse en < 2 segundos (hardware mid-range).
/// Si esto regresa por encima de 2 s significa que el algoritmo escaló mal.
#[test]
fn acceptance_performance_sanity_200x200_bajo_2_segundos() {
    let bytes = centered_square_png(200, 200, [255, 255, 255, 255], 40, [255, 0, 0, 255]);

    let start = Instant::now();
    let out = run(remove_background(bytes)).expect("Ok");
    let elapsed = start.elapsed();

    assert!(
        elapsed.as_millis() < 2000,
        "remove_background tardó {} ms (límite: 2000 ms)",
        elapsed.as_millis()
    );

    let pixels = decode_rgba(&out);
    assert_eq!(pixels.get_pixel(0, 0)[3], 0, "fondo transparente tras op");
    assert_eq!(pixels.get_pixel(100, 100)[3], 255, "centro opaco tras op");
}
