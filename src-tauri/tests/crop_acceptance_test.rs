//! Tests de aceptación independientes para la feature `crop_image` (id=6).
//!
//! Escritos por el tester independiente sin mirar el cuerpo de
//! `src-tauri/src/commands/crop.rs` ni el informe `progress/impl_crop_image.md`.
//! Las decisiones de signatura y comportamiento proceden únicamente de:
//!   - `feature_list.json#6` (criterios de aceptación).
//!   - `progress/research_crop_image.md` (signatura, variante
//!     `AppError::OutOfBounds`, struct `CroppedImage`).
//!   - `src-tauri/src/error.rs` (variantes finales de `AppError`).
//!   - `src-tauri/src/lib.rs` (re-exports `crop_image`, `CroppedImage`).
//!   - Signatura pública de `crop.rs` (sin cuerpo).

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};

use simple_image_editor_lib::{crop_image, AppError, CroppedImage};

// ---------------------------------------------------------------------------
// Helpers in-memory: no tocan disco; fixtures puras.
// ---------------------------------------------------------------------------

/// PNG RGBA8 sólido rojo del tamaño indicado.
fn red_png(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

/// Buffer JPEG RGB sólido azul del tamaño indicado.
fn jpeg_buffer(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([0u8, 0, 255]));
    let mut bytes = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut bytes, 90);
    encoder
        .encode_image(&DynamicImage::ImageRgb8(img))
        .expect("encode JPEG fixture");
    bytes
}

/// PNG 4x4 con un color distinto en cada esquina:
///   (0,0) rojo, (3,0) verde, (0,3) azul, (3,3) amarillo.
/// El resto de pixeles son negros para que el patrón sea fácil de validar.
fn patterned_png_4x4() -> Vec<u8> {
    let img = ImageBuffer::from_fn(4, 4, |x, y| match (x, y) {
        (0, 0) => Rgba([255u8, 0, 0, 255]),   // rojo
        (3, 0) => Rgba([0u8, 255, 0, 255]),   // verde
        (0, 3) => Rgba([0u8, 0, 255, 255]),   // azul
        (3, 3) => Rgba([255u8, 255, 0, 255]), // amarillo
        _ => Rgba([0u8, 0, 0, 255]),          // negro
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn decode(data: &[u8]) -> DynamicImage {
    image::load_from_memory(data).expect("decoding image from memory")
}

// ---------------------------------------------------------------------------
// 1. Recorte válido — mitad superior.
// ---------------------------------------------------------------------------

#[test]
fn crop_mitad_superior_devuelve_100x50_png() {
    let bytes = red_png(100, 100);
    let result: CroppedImage =
        crop_image(bytes, 0, 0, 100, 50).expect("crop válido falla inesperadamente");

    assert_eq!(result.width, 100, "ancho reportado");
    assert_eq!(result.height, 50, "alto reportado");
    assert_eq!(
        result.format, "png",
        "formato devuelto debe ser PNG canónico"
    );

    let decoded = decode(&result.data);
    assert_eq!(decoded.width(), 100, "ancho real del PNG");
    assert_eq!(decoded.height(), 50, "alto real del PNG");
}

// ---------------------------------------------------------------------------
// 2. Recorte centrado 50x50.
// ---------------------------------------------------------------------------

#[test]
fn crop_centrado_devuelve_50x50() {
    let bytes = red_png(100, 100);
    let result = crop_image(bytes, 25, 25, 50, 50).expect("crop centrado falla inesperadamente");

    assert_eq!(result.width, 50);
    assert_eq!(result.height, 50);
    assert_eq!(result.format, "png");

    let decoded = decode(&result.data);
    assert_eq!(decoded.width(), 50);
    assert_eq!(decoded.height(), 50);
}

// ---------------------------------------------------------------------------
// 3. Recorte border-aligned: esquina inferior derecha (x+w == img_w y
//    y+h == img_h). NO debe disparar OutOfBounds.
// ---------------------------------------------------------------------------

#[test]
fn crop_border_aligned_esquina_inferior_derecha_es_valido() {
    let bytes = red_png(100, 100);
    let result = crop_image(bytes, 50, 50, 50, 50).expect("crop pegado al borde debe ser válido");

    assert_eq!(result.width, 50);
    assert_eq!(result.height, 50);
    assert_eq!(result.format, "png");

    let decoded = decode(&result.data);
    assert_eq!(decoded.width(), 50);
    assert_eq!(decoded.height(), 50);
}

// ---------------------------------------------------------------------------
// 4. Fuera de bounds eje X (x + w > img_w).
// ---------------------------------------------------------------------------

#[test]
fn crop_fuera_de_bounds_eje_x_devuelve_outofbounds() {
    let bytes = red_png(100, 100);
    let err =
        crop_image(bytes, 50, 0, 100, 50).expect_err("crop con x+w > img_w debe ser OutOfBounds");

    match err {
        AppError::OutOfBounds {
            x,
            y,
            width,
            height,
            img_width,
            img_height,
        } => {
            assert_eq!(x, 50);
            assert_eq!(y, 0);
            assert_eq!(width, 100);
            assert_eq!(height, 50);
            assert_eq!(img_width, 100);
            assert_eq!(img_height, 100);
        }
        other => panic!("esperaba OutOfBounds, recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 5. Fuera de bounds eje Y (y + h > img_h).
// ---------------------------------------------------------------------------

#[test]
fn crop_fuera_de_bounds_eje_y_devuelve_outofbounds() {
    let bytes = red_png(100, 100);
    let err =
        crop_image(bytes, 0, 50, 50, 100).expect_err("crop con y+h > img_h debe ser OutOfBounds");

    match err {
        AppError::OutOfBounds {
            x,
            y,
            width,
            height,
            img_width,
            img_height,
        } => {
            assert_eq!(x, 0);
            assert_eq!(y, 50);
            assert_eq!(width, 50);
            assert_eq!(height, 100);
            assert_eq!(img_width, 100);
            assert_eq!(img_height, 100);
        }
        other => panic!("esperaba OutOfBounds, recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 6. Recorte 0x0 → InvalidDimensions(0, 0).
// ---------------------------------------------------------------------------

#[test]
fn crop_0x0_devuelve_invalid_dimensions() {
    let bytes = red_png(100, 100);
    let err = crop_image(bytes, 0, 0, 0, 0).expect_err("crop 0x0 debe ser InvalidDimensions");

    match err {
        AppError::InvalidDimensions(w, h) => {
            assert_eq!(w, 0);
            assert_eq!(h, 0);
        }
        other => panic!("esperaba InvalidDimensions(0, 0), recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 7. Recorte 0xH (ancho cero, alto positivo) → InvalidDimensions(0, 10).
// ---------------------------------------------------------------------------

#[test]
fn crop_ancho_cero_devuelve_invalid_dimensions() {
    let bytes = red_png(100, 100);
    let err =
        crop_image(bytes, 0, 0, 0, 10).expect_err("crop con ancho 0 debe ser InvalidDimensions");

    match err {
        AppError::InvalidDimensions(w, h) => {
            assert_eq!(w, 0);
            assert_eq!(h, 10);
        }
        other => panic!("esperaba InvalidDimensions(0, 10), recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 8. Recorte Wx0 (ancho positivo, alto cero) → InvalidDimensions(10, 0).
// ---------------------------------------------------------------------------

#[test]
fn crop_alto_cero_devuelve_invalid_dimensions() {
    let bytes = red_png(100, 100);
    let err =
        crop_image(bytes, 0, 0, 10, 0).expect_err("crop con alto 0 debe ser InvalidDimensions");

    match err {
        AppError::InvalidDimensions(w, h) => {
            assert_eq!(w, 10);
            assert_eq!(h, 0);
        }
        other => panic!("esperaba InvalidDimensions(10, 0), recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 9. Bytes no decodificables → UnsupportedFormat (vía decode_with_format).
// ---------------------------------------------------------------------------

#[test]
fn crop_bytes_no_decodificables_devuelve_error_de_decode() {
    let bytes = vec![0u8; 8];
    let err = crop_image(bytes, 0, 0, 10, 10).expect_err("bytes no decodificables deben fallar");

    match err {
        AppError::UnsupportedFormat(_) | AppError::Internal(_) => {
            // Ambos son aceptables: el research no fija exactamente qué
            // variante devuelve `decode_with_format` para bytes 0x00 cortos.
        }
        other => panic!(
            "esperaba UnsupportedFormat o Internal para bytes no decodificables, recibido {other:?}"
        ),
    }
}

// ---------------------------------------------------------------------------
// 10. Protección contra overflow u32 (x = u32::MAX-1 + w = 10 → overflow).
// ---------------------------------------------------------------------------

#[test]
fn crop_protege_contra_overflow_u32() {
    let bytes = red_png(100, 100);
    let err = crop_image(bytes, u32::MAX - 1, 0, 10, 10)
        .expect_err("x cerca de u32::MAX con w > 1 debe ser OutOfBounds sin panic");

    match err {
        AppError::OutOfBounds {
            x,
            y,
            width,
            height,
            img_width,
            img_height,
        } => {
            assert_eq!(x, u32::MAX - 1);
            assert_eq!(y, 0);
            assert_eq!(width, 10);
            assert_eq!(height, 10);
            assert_eq!(img_width, 100);
            assert_eq!(img_height, 100);
        }
        other => panic!("esperaba OutOfBounds tras overflow, recibido {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// 11. Pixel preservation: el crop devuelve los píxeles correctos, no
//     cualquier imagen del tamaño solicitado.
// ---------------------------------------------------------------------------

#[test]
fn crop_preserva_pixeles_del_cuadrante_superior_izquierdo() {
    let bytes = patterned_png_4x4();
    let result =
        crop_image(bytes, 0, 0, 2, 2).expect("crop 2x2 sobre patrón 4x4 falla inesperadamente");

    assert_eq!(result.width, 2);
    assert_eq!(result.height, 2);

    let decoded = decode(&result.data).to_rgba8();

    // (0,0) era rojo en el fixture; tras crop 2x2 desde (0,0) sigue siendo (0,0).
    assert_eq!(
        decoded.get_pixel(0, 0),
        &Rgba([255, 0, 0, 255]),
        "pixel (0,0) tras crop superior-izquierdo debe seguir siendo rojo"
    );
    // (1,0), (0,1), (1,1) son negros en el fixture (no son esquinas).
    assert_eq!(
        decoded.get_pixel(1, 0),
        &Rgba([0, 0, 0, 255]),
        "pixel (1,0) debe ser negro (no es esquina)"
    );
    assert_eq!(
        decoded.get_pixel(0, 1),
        &Rgba([0, 0, 0, 255]),
        "pixel (0,1) debe ser negro"
    );
    assert_eq!(
        decoded.get_pixel(1, 1),
        &Rgba([0, 0, 0, 255]),
        "pixel (1,1) debe ser negro"
    );
}

// ---------------------------------------------------------------------------
// 12. Re-encode siempre a PNG aunque la entrada sea JPEG.
// ---------------------------------------------------------------------------

#[test]
fn crop_reencodea_jpeg_a_png() {
    let bytes = jpeg_buffer(100, 100);
    let result =
        crop_image(bytes, 10, 10, 20, 20).expect("crop de JPEG debe re-encodear sin error");

    assert_eq!(result.format, "png", "el formato declarado debe ser PNG");
    // Cabecera PNG: 89 50 4E 47 0D 0A 1A 0A. Validamos los 4 primeros bytes.
    assert!(
        result.data.len() >= 4,
        "el buffer devuelto debe tener al menos cabecera PNG"
    );
    assert_eq!(
        &result.data[..4],
        &[0x89, 0x50, 0x4E, 0x47],
        "los primeros 4 bytes deben ser la firma PNG"
    );
}
