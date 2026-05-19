//! Tests de integración del comando `crop_image` (feature crop_image, id=6).
//!
//! Cubren: dimensiones devueltas, mitad superior, bordes alineados,
//! contenido de píxeles por cuadrantes, fuera de bounds en X e Y,
//! inicio fuera de imagen, 0x0, ancho 0, alto 0, bytes no-imagen y
//! overflow de u32.

use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

use simple_image_editor_lib::{crop_image, AppError};

fn png_bytes_solid(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(rgba));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("fixture PNG sólido");
    bytes
}

fn png_quadrants(w: u32, h: u32) -> Vec<u8> {
    // (0..w/2, 0..h/2) → rojo;   (w/2..w, 0..h/2) → verde;
    // (0..w/2, h/2..h) → azul;   (w/2..w, h/2..h) → amarillo.
    let img = ImageBuffer::from_fn(w, h, |x, y| match (x < w / 2, y < h / 2) {
        (true, true) => Rgba([255u8, 0, 0, 255]),
        (false, true) => Rgba([0u8, 255, 0, 255]),
        (true, false) => Rgba([0u8, 0, 255, 255]),
        (false, false) => Rgba([255u8, 255, 0, 255]),
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("fixture PNG cuadrantes");
    bytes
}

#[test]
fn test_crop_devuelve_dimensiones_correctas() {
    let bytes = png_bytes_solid(100, 100, [200, 100, 50, 255]);

    let result = crop_image(bytes, 10, 20, 30, 40).expect("crop válido");

    assert_eq!(result.width, 30);
    assert_eq!(result.height, 40);
    assert_eq!(result.format, "png");

    let decoded = image::load_from_memory(&result.data).expect("PNG decodificable");
    assert_eq!(decoded.width(), 30);
    assert_eq!(decoded.height(), 40);
}

#[test]
fn test_crop_mitad_superior_completo() {
    let bytes = png_bytes_solid(100, 100, [10, 20, 30, 255]);

    let result = crop_image(bytes, 0, 0, 100, 50).expect("crop de mitad superior");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 50);
}

#[test]
fn test_crop_border_aligned_esquina_inferior_derecha() {
    let bytes = png_bytes_solid(100, 100, [5, 10, 15, 255]);

    // x + w == img_w y y + h == img_h debe ser válido (no OutOfBounds).
    let result = crop_image(bytes, 50, 50, 50, 50).expect("crop alineado a borde");

    assert_eq!(result.width, 50);
    assert_eq!(result.height, 50);
}

#[test]
fn test_crop_preserva_pixeles_del_cuadrante_correcto() {
    let bytes = png_quadrants(100, 100);

    // Cuadrante superior derecho (verde).
    let result = crop_image(bytes, 50, 0, 50, 50).expect("crop cuadrante verde");

    let decoded = image::load_from_memory(&result.data)
        .expect("PNG decodificable")
        .to_rgba8();
    let pixel = decoded.get_pixel(25, 25);
    assert_eq!(
        pixel,
        &Rgba([0u8, 255, 0, 255]),
        "el cuadrante superior derecho debe ser verde"
    );
}

#[test]
fn test_crop_rechaza_fuera_de_bounds_eje_x() {
    let bytes = png_bytes_solid(100, 100, [255, 255, 255, 255]);

    let err = crop_image(bytes, 50, 0, 100, 50).expect_err("x_end=150 > 100 debe fallar");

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
        other => panic!("se esperaba OutOfBounds, se obtuvo {other:?}"),
    }
}

#[test]
fn test_crop_rechaza_fuera_de_bounds_eje_y() {
    let bytes = png_bytes_solid(100, 100, [0, 0, 0, 255]);

    let err = crop_image(bytes, 0, 50, 50, 100).expect_err("y_end=150 > 100 debe fallar");

    assert!(
        matches!(
            err,
            AppError::OutOfBounds {
                x: 0,
                y: 50,
                width: 50,
                height: 100,
                img_width: 100,
                img_height: 100,
            }
        ),
        "se esperaba OutOfBounds para eje Y"
    );
}

#[test]
fn test_crop_rechaza_inicio_fuera_de_imagen() {
    let bytes = png_bytes_solid(100, 100, [128, 128, 128, 255]);

    // x == img_w hace x_end > img_w cuando width > 0.
    let err = crop_image(bytes, 100, 0, 10, 10).expect_err("x=img_w debe fallar");

    assert!(matches!(err, AppError::OutOfBounds { .. }));
}

#[test]
fn test_crop_rechaza_0x0() {
    let bytes = png_bytes_solid(50, 50, [255, 255, 255, 255]);

    let err = crop_image(bytes, 0, 0, 0, 0).expect_err("0x0 debe fallar");

    assert!(matches!(err, AppError::InvalidDimensions(0, 0)));
}

#[test]
fn test_crop_rechaza_ancho_cero() {
    let bytes = png_bytes_solid(50, 50, [10, 10, 10, 255]);

    let err = crop_image(bytes, 0, 0, 0, 10).expect_err("ancho 0 debe fallar");

    assert!(matches!(err, AppError::InvalidDimensions(0, 10)));
}

#[test]
fn test_crop_rechaza_alto_cero() {
    let bytes = png_bytes_solid(50, 50, [10, 10, 10, 255]);

    let err = crop_image(bytes, 0, 0, 10, 0).expect_err("alto 0 debe fallar");

    assert!(matches!(err, AppError::InvalidDimensions(10, 0)));
}

#[test]
fn test_crop_rechaza_bytes_no_imagen() {
    let bytes = b"not an image at all".to_vec();

    let err = crop_image(bytes, 0, 0, 10, 10).expect_err("bytes no-imagen deben fallar");

    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
}

#[test]
fn test_crop_protege_contra_overflow_u32() {
    let bytes = png_bytes_solid(100, 100, [50, 50, 50, 255]);

    // x.checked_add(width) debería dar None y devolver OutOfBounds sin panic.
    let err = crop_image(bytes, u32::MAX - 1, 0, 10, 10)
        .expect_err("overflow de u32 debe convertirse en OutOfBounds");

    assert!(
        matches!(err, AppError::OutOfBounds { .. }),
        "se esperaba OutOfBounds tras overflow, se obtuvo {err:?}"
    );
}
