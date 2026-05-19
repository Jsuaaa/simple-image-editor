//! Tests de aceptación independientes para la feature `image_load` (id=3).
//! Escritos sin mirar el código del implementer, derivados solo de:
//! - `feature_list.json#3` (acceptance criteria).
//! - `progress/research_image_load.md` (signatura pública + decisiones).
//! - `src-tauri/src/error.rs` (variantes de AppError disponibles).

use std::fs::{self, File, OpenOptions};
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::webp::WebPEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};
use tempfile::TempDir;

use simple_image_editor_lib::{load_image, AppError};

// ---------------------------------------------------------------------------
// Helpers para generar imágenes in-memory.
// ---------------------------------------------------------------------------

fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn red_jpg_bytes(w: u32, h: u32, quality: u8) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([255u8, 0, 0]));
    let dynimg = DynamicImage::ImageRgb8(img);
    let mut bytes = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut bytes, quality);
    dynimg
        .write_with_encoder(encoder)
        .expect("encode JPG fixture");
    bytes
}

fn red_webp_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let dynimg = DynamicImage::ImageRgba8(img);
    let mut bytes = Vec::new();
    let encoder = WebPEncoder::new_lossless(&mut bytes);
    dynimg
        .write_with_encoder(encoder)
        .expect("encode WebP fixture");
    bytes
}

fn write_fixture(dir: &TempDir, name: &str, bytes: &[u8]) -> String {
    let path = dir.path().join(name);
    fs::write(&path, bytes).expect("escribir fixture en TempDir");
    path.to_string_lossy().into_owned()
}

// ---------------------------------------------------------------------------
// Criterio 1: PNG válido.
// "El comando devuelve una struct { width, height, format, data }"
// "Formatos soportados: PNG, ..."
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_returns_png_metadata_for_png_input() {
    let dir = TempDir::new().expect("crear TempDir");
    let bytes = red_png_bytes(10, 10);
    let path = write_fixture(&dir, "fixture.png", &bytes);

    let result = load_image(path).expect("load_image debe aceptar un PNG válido");

    assert_eq!(result.width, 10, "ancho del PNG cargado");
    assert_eq!(result.height, 10, "alto del PNG cargado");
    assert_eq!(result.format, "png", "format detectado para PNG");

    // El payload debe decodificar de vuelta a una imagen válida 10x10.
    let decoded = image::load_from_memory(&result.data)
        .expect("data devuelta debe ser una imagen decodificable");
    assert_eq!(decoded.width(), 10);
    assert_eq!(decoded.height(), 10);
    let guessed =
        image::guess_format(&result.data).expect("debe ser posible detectar el formato canónico");
    assert_eq!(
        guessed,
        ImageFormat::Png,
        "el research decidió PNG canónico como salida"
    );
}

// ---------------------------------------------------------------------------
// Criterio 2: JPG válido.
// "Formatos soportados: ..., JPG, ..."
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_returns_jpg_metadata_for_jpg_input() {
    let dir = TempDir::new().expect("crear TempDir");
    let bytes = red_jpg_bytes(20, 15, 90);
    let path = write_fixture(&dir, "fixture.jpg", &bytes);

    let result = load_image(path).expect("load_image debe aceptar un JPG válido");

    assert_eq!(result.width, 20, "ancho del JPG cargado");
    assert_eq!(result.height, 15, "alto del JPG cargado");
    // El research decidió devolver "jpg" (no "jpeg") para Jpeg detectado.
    // Si el implementer eligió "jpeg", el test fallará y se documentará
    // como divergencia en progress/test_image_load.md.
    assert_eq!(
        result.format, "jpg",
        "format esperado por research para Jpeg; si difiere, es una discrepancia"
    );

    // Re-encode a PNG canónico (Opción 2 del research): el payload debe ser PNG.
    let guessed =
        image::guess_format(&result.data).expect("data devuelta debe tener formato detectable");
    assert_eq!(
        guessed,
        ImageFormat::Png,
        "el research exige re-encode a PNG canónico"
    );

    let decoded =
        image::load_from_memory(&result.data).expect("data devuelta debe ser decodificable");
    assert_eq!(decoded.width(), 20);
    assert_eq!(decoded.height(), 15);
}

// ---------------------------------------------------------------------------
// Criterio 3: WebP válido.
// "Formatos soportados: ..., WebP"
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_returns_webp_metadata_for_webp_input() {
    let dir = TempDir::new().expect("crear TempDir");
    let bytes = red_webp_bytes(8, 8);
    let path = write_fixture(&dir, "fixture.webp", &bytes);

    let result = load_image(path).expect("load_image debe aceptar un WebP válido");

    assert_eq!(result.width, 8, "ancho del WebP cargado");
    assert_eq!(result.height, 8, "alto del WebP cargado");
    assert_eq!(result.format, "webp", "format detectado para WebP");

    // Payload re-encodeado a PNG canónico.
    let guessed =
        image::guess_format(&result.data).expect("data devuelta debe tener formato detectable");
    assert_eq!(
        guessed,
        ImageFormat::Png,
        "el research exige re-encode a PNG canónico"
    );
}

// ---------------------------------------------------------------------------
// Criterio 4: Archivo inexistente.
// "src-tauri/tests/...: ... rechazar archivo inexistente"
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_returns_file_not_found_for_missing_path() {
    let dir = TempDir::new().expect("crear TempDir");
    let missing = dir.path().join("does-not-exist-xyz-12345.png");
    let missing_str = missing.to_string_lossy().into_owned();

    let err = load_image(missing_str.clone()).expect_err("debe fallar con archivo inexistente");

    assert!(
        matches!(err, AppError::FileNotFound(_)),
        "esperado AppError::FileNotFound, obtenido {:?}",
        err
    );
}

// ---------------------------------------------------------------------------
// Criterio 5: Formato no soportado (archivo basura).
// "src-tauri/tests/...: ... rechazar formato no soportado"
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_rejects_unsupported_or_corrupt_bytes() {
    let dir = TempDir::new().expect("crear TempDir");
    // Bytes basura que no coinciden con ningún magic byte conocido.
    let garbage: Vec<u8> = b"this is definitely not an image, just plain text".to_vec();
    // Extensión .png para descartar la heurística "es el path el que decide".
    let path = write_fixture(&dir, "fake.png", &garbage);

    let err = load_image(path).expect_err("debe fallar con basura disfrazada de PNG");

    assert!(
        matches!(
            err,
            AppError::UnsupportedFormat(_) | AppError::Internal(_) | AppError::Io(_)
        ),
        "esperado UnsupportedFormat/Internal/Io, obtenido {:?}",
        err
    );
}

// ---------------------------------------------------------------------------
// Criterio 6: Archivo > 50 MiB.
// "Rechazar archivos > 50 MB con error claro"
// Usa sparse file (set_len) para evitar escribir 50 MiB reales.
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_rejects_files_above_50_mib() {
    let dir = TempDir::new().expect("crear TempDir");
    let path = dir.path().join("huge.png");
    {
        let f = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&path)
            .expect("crear sparse file");
        // 50 MiB + 1 byte para superar estrictamente el límite.
        f.set_len((50 * 1024 * 1024) + 1)
            .expect("set_len en sparse file");
        // Drop explícito al cerrar el bloque.
        let _ = f;
    }
    // Confirmar que metadata reporta el tamaño deseado.
    let metadata_len = File::open(&path).unwrap().metadata().unwrap().len();
    assert_eq!(metadata_len, (50 * 1024 * 1024) + 1);

    let path_str = path.to_string_lossy().into_owned();
    let err = load_image(path_str).expect_err("debe rechazar archivos > 50 MiB");

    match err {
        AppError::ImageTooLarge(actual, max) => {
            assert_eq!(actual, (50 * 1024 * 1024) + 1, "tamaño reportado");
            assert_eq!(max, 50 * 1024 * 1024, "límite reportado");
        }
        other => panic!(
            "esperado AppError::ImageTooLarge(actual, max), obtenido {:?}",
            other
        ),
    }
}

// ---------------------------------------------------------------------------
// Criterio extra (research): re-encode a PNG canónico cuando la entrada no es PNG.
// Validamos la firma PNG ([0x89, 0x50, 0x4E, 0x47]) en los bytes devueltos.
// ---------------------------------------------------------------------------

#[test]
fn test_load_image_data_starts_with_png_signature_when_input_is_jpg() {
    let dir = TempDir::new().expect("crear TempDir");
    let bytes = red_jpg_bytes(12, 12, 85);
    let path = write_fixture(&dir, "canon-check.jpg", &bytes);

    let result = load_image(path).expect("load_image debe aceptar JPG");

    assert!(
        result.data.len() >= 8,
        "payload demasiado corto para incluir cabecera PNG"
    );
    let signature = &result.data[..4];
    assert_eq!(
        signature,
        &[0x89, 0x50, 0x4E, 0x47],
        "research: data debe estar re-encodeado como PNG canónico"
    );
}
