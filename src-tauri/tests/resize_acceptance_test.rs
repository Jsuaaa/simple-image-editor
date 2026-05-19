//! Tests de aceptación independientes para la feature `resize_image` (id=5).
//!
//! Escritos sin mirar `src-tauri/src/commands/resize.rs` ni
//! `progress/impl_resize_image.md`. Las decisiones de signatura y
//! comportamiento proceden únicamente de:
//!   - `feature_list.json#5` (criterios de aceptación).
//!   - `progress/research_resize_image.md` (signatura, esquema C de
//!     `keep_aspect`, variante `AppError::InvalidDimensions`).
//!   - `src-tauri/src/error.rs` (variantes de `AppError` finales).
//!   - `src-tauri/src/lib.rs` (re-exports `resize_image`, `ResizedImage`).

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};

use simple_image_editor_lib::{resize_image, AppError, ResizedImage};

// ---------------------------------------------------------------------------
// Helpers in-memory: no tocan disco; fixtures puras.
// ---------------------------------------------------------------------------

/// PNG RGBA8 sólido del color indicado.
fn solid_png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(rgba));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

/// PNG cuadrado con un círculo blanco centrado sobre fondo negro.
/// Útil para verificar que Lanczos3 preserva luminancia en el centro.
fn circle_png(diameter: u32) -> Vec<u8> {
    let radius = (diameter / 2) as i32;
    let cx = radius;
    let cy = radius;
    let r2 = (radius - 2) * (radius - 2); // margen de 2 px
    let img = ImageBuffer::from_fn(diameter, diameter, |x, y| {
        let dx = x as i32 - cx;
        let dy = y as i32 - cy;
        if dx * dx + dy * dy <= r2 {
            Rgba([255u8, 255, 255, 255])
        } else {
            Rgba([0u8, 0, 0, 255])
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode circle PNG fixture");
    bytes
}

/// JPEG sólido (RGB) del color indicado, calidad por defecto.
fn jpeg_buffer(w: u32, h: u32, rgb: [u8; 3]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb(rgb));
    let dynimg = DynamicImage::ImageRgb8(img);
    let mut bytes = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut bytes, 90);
    dynimg
        .write_with_encoder(encoder)
        .expect("encode JPG fixture");
    bytes
}

fn decode(result: &ResizedImage) -> DynamicImage {
    image::load_from_memory(&result.data).expect("resultado debe decodificarse como imagen válida")
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// Criterio: reducción a dimensiones exactas con keep_aspect=false.
#[test]
fn reduces_to_exact_dimensions_when_keep_aspect_false() {
    let bytes = solid_png(200, 100, [255, 0, 0, 255]);

    let result = resize_image(bytes, 100, 50, false).expect("reducción exacta debe funcionar");

    assert_eq!(result.width, 100, "ancho del struct debe ser 100");
    assert_eq!(result.height, 50, "alto del struct debe ser 50");
    assert_eq!(
        result.format, "png",
        "formato canónico de salida debe ser png"
    );

    let decoded = decode(&result);
    assert_eq!(
        decoded.width(),
        100,
        "PNG decodificado debe tener ancho 100"
    );
    assert_eq!(decoded.height(), 50, "PNG decodificado debe tener alto 50");
}

// Criterio: ampliación a dimensiones exactas con keep_aspect=false.
#[test]
fn enlarges_to_exact_dimensions_when_keep_aspect_false() {
    let bytes = solid_png(50, 50, [10, 200, 30, 255]);

    let result = resize_image(bytes, 200, 200, false).expect("ampliación exacta debe funcionar");

    assert_eq!(result.width, 200);
    assert_eq!(result.height, 200);
    let decoded = decode(&result);
    assert_eq!(decoded.width(), 200);
    assert_eq!(decoded.height(), 200);
}

// Criterio: keep_aspect=true con bbox cuadrado para imagen apaisada 2:1.
// El ancho es el eje limitante (200→100, factor 0.5) ⇒ alto debe quedar 50.
#[test]
fn keep_aspect_square_bbox_clamps_to_width_limit() {
    let bytes = solid_png(200, 100, [50, 100, 200, 255]);

    let result = resize_image(bytes, 100, 100, true).expect("keep_aspect debe funcionar");

    assert_eq!(result.width, 100, "ancho debe respetar el límite del bbox");
    assert_eq!(
        result.height, 50,
        "alto debe calcularse para preservar ratio 2:1"
    );
    let decoded = decode(&result);
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 50);
}

// Criterio: keep_aspect=true con bbox horizontal-bajo para imagen 2:1.
// El alto es el eje limitante (100→50, factor 0.5) ⇒ ancho debe quedar 100.
#[test]
fn keep_aspect_low_bbox_clamps_to_height_limit() {
    let bytes = solid_png(200, 100, [100, 100, 100, 255]);

    let result = resize_image(bytes, 200, 50, true).expect("keep_aspect debe funcionar");

    assert_eq!(
        result.width, 100,
        "ancho debe recalcularse para preservar ratio 2:1"
    );
    assert_eq!(result.height, 50, "alto debe respetar el límite del bbox");
    let decoded = decode(&result);
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 50);
}

// Criterio: keep_aspect=false rompe el ratio.
#[test]
fn no_keep_aspect_breaks_ratio_to_exact_dimensions() {
    let bytes = solid_png(200, 100, [0, 0, 0, 255]);

    let result =
        resize_image(bytes, 100, 100, false).expect("resize_exact debe permitir romper ratio");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 100);
    let decoded = decode(&result);
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 100);
}

// Criterio: rechaza width=0 con InvalidDimensions(0, 100).
#[test]
fn rejects_zero_width_with_invalid_dimensions_error() {
    let bytes = solid_png(100, 100, [10, 10, 10, 255]);

    let err = resize_image(bytes, 0, 100, false).expect_err("width=0 debe ser un error");

    assert!(
        matches!(err, AppError::InvalidDimensions(0, 100)),
        "se esperaba InvalidDimensions(0, 100), se obtuvo {:?}",
        err
    );
}

// Criterio: rechaza height=0 con InvalidDimensions(100, 0).
#[test]
fn rejects_zero_height_with_invalid_dimensions_error() {
    let bytes = solid_png(100, 100, [10, 10, 10, 255]);

    let err = resize_image(bytes, 100, 0, false).expect_err("height=0 debe ser un error");

    assert!(
        matches!(err, AppError::InvalidDimensions(100, 0)),
        "se esperaba InvalidDimensions(100, 0), se obtuvo {:?}",
        err
    );
}

// Bytes que no son una imagen decodificable: error claro (no panic).
#[test]
fn rejects_non_decodable_bytes_with_format_or_decode_error() {
    let bogus = vec![0u8; 8];

    let err = resize_image(bogus, 100, 100, false)
        .expect_err("bytes basura no deben decodificarse a imagen");

    // Según el research, decode_with_format devuelve UnsupportedFormat
    // cuando el detector no reconoce la cabecera. Aceptamos también
    // Internal por si el implementer ha optado por mapear errores de
    // decode a Internal. Lo que NO se acepta es un panic ni un error de
    // tipo dimensión.
    assert!(
        matches!(err, AppError::UnsupportedFormat(_) | AppError::Internal(_)),
        "se esperaba UnsupportedFormat o Internal, se obtuvo {:?}",
        err
    );
}

// Sanity check de Lanczos3: el centro de un círculo blanco no debe
// degradarse a negro tras reducir a la mitad. Verifica que el filtro
// realmente se ejecuta y preserva la luminancia central.
#[test]
fn lanczos3_preserves_central_luminance_when_shrinking_circle() {
    let bytes = circle_png(100);

    let result = resize_image(bytes, 50, 50, false).expect("reducción del círculo debe funcionar");

    assert_eq!(result.width, 50);
    assert_eq!(result.height, 50);
    let decoded = decode(&result).to_rgba8();
    let center = decoded.get_pixel(25, 25);
    assert!(
        center.0[0] >= 100,
        "centro del círculo debería ser claro (R={}), no oscuro",
        center.0[0]
    );
}

// Criterio: la salida es siempre PNG canónico, incluso si la entrada es JPEG.
// Verifica la firma de cabecera PNG: 0x89 0x50 0x4E 0x47 (.PNG).
#[test]
fn output_is_always_png_even_when_input_is_jpeg() {
    let bytes = jpeg_buffer(100, 100, [255, 0, 0]);

    let result = resize_image(bytes, 50, 50, false).expect("entrada JPEG debe resize-ar");

    assert_eq!(result.format, "png", "format del struct debe ser png");
    assert!(
        result.data.len() >= 4,
        "data debe tener al menos cabecera de 4 bytes"
    );
    assert_eq!(
        &result.data[0..4],
        &[0x89, 0x50, 0x4E, 0x47],
        "los primeros 4 bytes deben ser la firma PNG (.PNG)"
    );
}
