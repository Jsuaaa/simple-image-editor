//! Tests de integración del comando `resize_image` (feature resize_image, id=5).
//!
//! Cubren reducción, ampliación, keep_aspect true/false, dimensiones inválidas
//! y un smoke de Lanczos3 sobre un círculo blanco.

use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

use simple_image_editor_lib::{resize_image, AppError};

fn png_bytes_solid(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(rgba));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("fixture PNG sólido");
    bytes
}

fn png_bytes_circle_on_black(side: u32, radius_sq: i32) -> Vec<u8> {
    let center = (side / 2) as i32;
    let img = ImageBuffer::from_fn(side, side, |x, y| {
        let dx = x as i32 - center;
        let dy = y as i32 - center;
        if dx * dx + dy * dy < radius_sq {
            Rgba([255u8, 255, 255, 255])
        } else {
            Rgba([0u8, 0, 0, 255])
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("fixture PNG círculo");
    bytes
}

#[test]
fn test_resize_reduce_dimensiones_exactas() {
    let bytes = png_bytes_solid(200, 100, [128, 64, 32, 255]);

    let result = resize_image(bytes, 100, 50, false).expect("resize debe funcionar");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 50);
    assert_eq!(result.format, "png");

    let decoded = image::load_from_memory(&result.data).expect("PNG canónico decodificable");
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 50);
}

#[test]
fn test_resize_amplia_dimensiones() {
    let bytes = png_bytes_solid(50, 50, [10, 20, 30, 255]);

    let result = resize_image(bytes, 200, 200, false).expect("ampliación debe funcionar");

    assert_eq!(result.width, 200);
    assert_eq!(result.height, 200);
    let decoded = image::load_from_memory(&result.data).expect("PNG decodificable");
    assert_eq!(decoded.width(), 200);
    assert_eq!(decoded.height(), 200);
}

#[test]
fn test_resize_keep_aspect_bbox_cuadrado_imagen_apaisada() {
    let bytes = png_bytes_solid(200, 100, [200, 100, 50, 255]);

    let result = resize_image(bytes, 100, 100, true).expect("keep_aspect debe funcionar");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 50);
    assert_eq!(result.format, "png");

    let decoded = image::load_from_memory(&result.data).expect("PNG decodificable");
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 50);
}

#[test]
fn test_resize_keep_aspect_bbox_vertical_imagen_apaisada() {
    let bytes = png_bytes_solid(200, 100, [10, 200, 10, 255]);

    let result = resize_image(bytes, 200, 50, true).expect("keep_aspect bbox vertical");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 50);
}

#[test]
fn test_resize_sin_keep_aspect_distorsiona() {
    let bytes = png_bytes_solid(200, 100, [50, 150, 250, 255]);

    let result = resize_image(bytes, 100, 100, false).expect("resize_exact debe funcionar");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 100);
}

#[test]
fn test_resize_rechaza_ancho_cero() {
    let bytes = png_bytes_solid(20, 20, [255, 255, 255, 255]);

    let err = resize_image(bytes, 0, 100, false).expect_err("ancho 0 debe fallar");

    match err {
        AppError::InvalidDimensions(w, h) => {
            assert_eq!(w, 0);
            assert_eq!(h, 100);
        }
        other => panic!("se esperaba InvalidDimensions, se obtuvo {other:?}"),
    }
}

#[test]
fn test_resize_rechaza_alto_cero() {
    let bytes = png_bytes_solid(20, 20, [255, 255, 255, 255]);

    let err = resize_image(bytes, 100, 0, false).expect_err("alto 0 debe fallar");

    match err {
        AppError::InvalidDimensions(w, h) => {
            assert_eq!(w, 100);
            assert_eq!(h, 0);
        }
        other => panic!("se esperaba InvalidDimensions, se obtuvo {other:?}"),
    }
}

#[test]
fn test_resize_rechaza_ambos_cero() {
    let bytes = png_bytes_solid(20, 20, [255, 255, 255, 255]);

    let err = resize_image(bytes, 0, 0, true).expect_err("0x0 debe fallar");

    assert!(matches!(err, AppError::InvalidDimensions(0, 0)));
}

#[test]
fn test_resize_lanczos3_preserva_centro_brillante() {
    // Círculo blanco sobre fondo negro, radio ~20px en una imagen 100x100.
    // Tras reducir a 50x50 con Lanczos3, el centro debe seguir siendo claro
    // (verifica que el filtro corre y no devuelve negro/transparente).
    let bytes = png_bytes_circle_on_black(100, 400);

    let result = resize_image(bytes, 50, 50, false).expect("resize del círculo");

    let decoded = image::load_from_memory(&result.data)
        .expect("PNG decodificable")
        .to_rgba8();
    let center = decoded.get_pixel(25, 25);
    assert!(
        center[0] > 200 && center[1] > 200 && center[2] > 200,
        "centro debe quedar claro tras Lanczos3, se obtuvo {center:?}"
    );
}

#[test]
fn test_resize_rechaza_bytes_no_imagen() {
    let bytes = b"definitely not an image".to_vec();

    let err = resize_image(bytes, 50, 50, false).expect_err("bytes no-imagen deben fallar");

    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
}
