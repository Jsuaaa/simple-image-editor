//! Tests de integración del comando `load_image` (feature image_load, id=3).
//!
//! Cubren los caminos del acceptance: PNG válido, JPG válido, archivo inexistente,
//! formato no soportado, y el rechazo de archivos > 50 MiB.

use std::fs::{self, OpenOptions};
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::webp::WebPEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};
use tempfile::TempDir;

use simple_image_editor_lib::{load_image, AppError};

fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("fixture PNG");
    bytes
}

fn red_jpg_bytes(w: u32, h: u32, quality: u8) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([255u8, 0, 0]));
    let dynimg = DynamicImage::ImageRgb8(img);
    let mut bytes = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut bytes, quality);
    dynimg.write_with_encoder(encoder).expect("fixture JPG");
    bytes
}

fn red_webp_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let dynimg = DynamicImage::ImageRgba8(img);
    let mut bytes = Vec::new();
    let encoder = WebPEncoder::new_lossless(&mut bytes);
    dynimg.write_with_encoder(encoder).expect("fixture WebP");
    bytes
}

#[test]
fn test_load_png_valido_devuelve_dimensiones_y_formato() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("red.png");
    fs::write(&path, red_png_bytes(64, 32)).expect("escribir PNG fixture");

    let result = load_image(path.to_string_lossy().to_string())
        .expect("load_image debe aceptar un PNG válido");

    assert_eq!(result.width, 64);
    assert_eq!(result.height, 32);
    assert_eq!(result.format, "png");
    assert!(!result.data.is_empty(), "data no debería estar vacía");

    // Los bytes devueltos siempre se re-encodean a PNG canónico.
    let canonical =
        image::load_from_memory(&result.data).expect("data debería ser PNG decodificable");
    assert_eq!(canonical.width(), 64);
    assert_eq!(canonical.height(), 32);
}

#[test]
fn test_load_jpg_valido_devuelve_format_jpg() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("red.jpg");
    fs::write(&path, red_jpg_bytes(40, 20, 90)).expect("escribir JPG fixture");

    let result = load_image(path.to_string_lossy().to_string())
        .expect("load_image debe aceptar un JPG válido");

    assert_eq!(result.width, 40);
    assert_eq!(result.height, 20);
    assert_eq!(result.format, "jpg");

    let canonical = image::load_from_memory(&result.data)
        .expect("data debería ser PNG canónico tras re-encode");
    assert_eq!(canonical.width(), 40);
    assert_eq!(canonical.height(), 20);
}

#[test]
fn test_load_webp_valido_devuelve_format_webp() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("red.webp");
    fs::write(&path, red_webp_bytes(16, 16)).expect("escribir WebP fixture");

    let result = load_image(path.to_string_lossy().to_string())
        .expect("load_image debe aceptar un WebP válido");

    assert_eq!(result.width, 16);
    assert_eq!(result.height, 16);
    assert_eq!(result.format, "webp");
}

#[test]
fn test_load_archivo_inexistente_devuelve_file_not_found() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("no_existe.png");

    let err = load_image(path.to_string_lossy().to_string())
        .expect_err("archivo inexistente debe fallar");

    match err {
        AppError::FileNotFound(reported) => {
            assert_eq!(reported, path.to_string_lossy().to_string());
        }
        other => panic!("se esperaba FileNotFound, se obtuvo {other:?}"),
    }
}

#[test]
fn test_load_formato_no_soportado_devuelve_unsupported_format() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("fake.png");
    // Extensión `.png` engañosa: los magic bytes no corresponden a ningún
    // formato conocido por el crate `image`, así que la detección debe fallar.
    fs::write(&path, b"this is not an image at all").expect("escribir bytes no-imagen");

    let err =
        load_image(path.to_string_lossy().to_string()).expect_err("bytes no-imagen deben fallar");

    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
}

#[test]
fn test_load_rechaza_archivos_mayores_de_50_mib() {
    let dir = TempDir::new().expect("TempDir");
    let path = dir.path().join("huge.png");

    // Provocamos un archivo "sparse" de 50 MiB + 1 byte con `set_len`. En la
    // mayoría de filesystems no ocupa espacio real, pero `fs::metadata().len()`
    // reporta el tamaño lógico, que es lo que valida nuestro comando.
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&path)
        .expect("crear archivo sparse");
    let limit = 50u64 * 1024 * 1024;
    file.set_len(limit + 1).expect("set_len sparse");
    drop(file);

    let err = load_image(path.to_string_lossy().to_string())
        .expect_err("archivos > 50 MiB deben rechazarse antes de decodificar");

    match err {
        AppError::ImageTooLarge(actual, max) => {
            assert_eq!(actual, limit + 1);
            assert_eq!(max, limit);
        }
        other => panic!("se esperaba ImageTooLarge, se obtuvo {other:?}"),
    }
}
