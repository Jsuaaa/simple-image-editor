//! Tests de integración del comando `export_image` (feature export_image,
//! id=9).
//!
//! Cubren los 4 criterios literales del acceptance (PNG, JPG q=80, error si
//! path existe, error si calidad fuera de rango) más extras del research
//! (WebP, force=true, formato no soportado, PNG ignora quality, case
//! insensitive, bytes corruptos, directorio padre inexistente, alpha sobre
//! blanco al exportar a JPG).

use std::fs;
use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};
use simple_image_editor_lib::{export_image, AppError, ExportInfo};
use tempfile::TempDir;

fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn transparent_red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 0]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture transparente");
    bytes
}

fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

fn call(
    data: Vec<u8>,
    format: &str,
    quality: Option<u8>,
    path: &str,
    force: bool,
) -> Result<ExportInfo, AppError> {
    block_on(export_image(
        data,
        format.to_string(),
        quality,
        path.to_string(),
        Some(force),
    ))
}

#[test]
fn test_export_png_escribe_firma_png() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.png");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(8, 8);
    let info = call(bytes, "png", None, &path_str, false).expect("export PNG válido");

    assert_eq!(info.path, path_str);
    assert!(info.bytes_written > 0);

    let written = fs::read(&path).expect("leer archivo escrito");
    assert_eq!(
        &written[..8],
        &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
        "firma PNG"
    );
    assert_eq!(written.len() as u64, info.bytes_written);
}

#[test]
fn test_export_jpg_calidad_80() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.jpg");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(32, 16);
    let info = call(bytes, "jpg", Some(80), &path_str, false).expect("export JPG q=80");

    assert_eq!(info.path, path_str);
    let written = fs::read(&path).expect("leer JPG escrito");
    assert_eq!(&written[..3], &[0xFF, 0xD8, 0xFF], "firma JPEG");

    let decoded = image::load_from_memory(&written).expect("JPG decodificable");
    assert_eq!(decoded.width(), 32);
    assert_eq!(decoded.height(), 16);
}

#[test]
fn test_export_webp_calidad_75() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.webp");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(32, 32);
    let info = call(bytes, "webp", Some(75), &path_str, false).expect("export WebP q=75");

    assert!(info.bytes_written > 12, "WebP debe escribir más de 12 bytes");
    let written = fs::read(&path).expect("leer WebP escrito");
    assert_eq!(&written[0..4], b"RIFF");
    assert_eq!(&written[8..12], b"WEBP");
}

#[test]
fn test_export_error_si_path_existe() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("existing.png");
    let path_str = path.to_str().expect("path utf-8").to_string();
    fs::write(&path, b"placeholder").expect("crear archivo previo");

    let bytes = red_png_bytes(4, 4);
    let err =
        call(bytes, "png", None, &path_str, false).expect_err("debe fallar si el path existe");

    match err {
        AppError::FileAlreadyExists(s) => assert_eq!(s, path_str),
        other => panic!("se esperaba FileAlreadyExists, se obtuvo {other:?}"),
    }

    // Verificar que el archivo previo NO se sobrescribió.
    let still_there = fs::read(&path).expect("leer placeholder");
    assert_eq!(still_there, b"placeholder");
}

#[test]
fn test_export_force_true_sobrescribe() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("existing.png");
    let path_str = path.to_str().expect("path utf-8").to_string();
    fs::write(&path, b"placeholder").expect("crear archivo previo");

    let bytes = red_png_bytes(4, 4);
    let info = call(bytes, "png", None, &path_str, true).expect("force=true debe sobrescribir");

    assert!(info.bytes_written > b"placeholder".len() as u64);
    let written = fs::read(&path).expect("leer PNG nuevo");
    assert_eq!(
        &written[..8],
        &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
        "el placeholder debe haber sido sustituido por un PNG válido"
    );
}

#[test]
fn test_export_error_calidad_cero() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.jpg");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(4, 4);
    let err = call(bytes, "jpg", Some(0), &path_str, false)
        .expect_err("calidad 0 debe fallar");
    assert!(
        matches!(err, AppError::InvalidQuality(0)),
        "se esperaba InvalidQuality(0), se obtuvo {err:?}"
    );
    assert!(
        !path.exists(),
        "no debe haberse escrito el archivo cuando hay error de calidad"
    );
}

#[test]
fn test_export_error_calidad_mas_de_cien() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.webp");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(4, 4);
    let err = call(bytes, "webp", Some(101), &path_str, false)
        .expect_err("calidad 101 debe fallar");
    assert!(
        matches!(err, AppError::InvalidQuality(101)),
        "se esperaba InvalidQuality(101), se obtuvo {err:?}"
    );
    assert!(!path.exists());
}

#[test]
fn test_export_formato_no_soportado() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.bmp");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(4, 4);
    let err = call(bytes, "bmp", None, &path_str, false)
        .expect_err("formato bmp no soportado");
    match err {
        AppError::UnsupportedFormat(s) => assert_eq!(s, "bmp"),
        other => panic!("se esperaba UnsupportedFormat, se obtuvo {other:?}"),
    }
    assert!(!path.exists());
}

#[test]
fn test_export_png_ignora_quality_silenciosamente() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.png");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(8, 8);
    let info = call(bytes, "png", Some(50), &path_str, false)
        .expect("PNG con quality especificada no debe fallar");
    assert!(info.bytes_written > 0);
    let written = fs::read(&path).expect("leer PNG");
    assert_eq!(
        &written[..8],
        &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    );
}

#[test]
fn test_export_format_case_insensitive() {
    let tmp = TempDir::new().expect("TempDir");
    let bytes = red_png_bytes(4, 4);

    // Paths con índice numérico (no el label) para evitar choques en
    // filesystems case-insensitive como APFS en macOS.
    let cases = [
        ("PNG", "png", None::<u8>),
        ("Png", "png", None),
        ("JPEG", "jpg", Some(80)),
        ("Jpg", "jpg", Some(80)),
        ("WebP", "webp", Some(80)),
    ];
    for (i, (label, ext, quality)) in cases.iter().enumerate() {
        let path = tmp.path().join(format!("case_{i}.{ext}"));
        let path_str = path.to_str().expect("path utf-8").to_string();
        call(bytes.clone(), label, *quality, &path_str, false)
            .unwrap_or_else(|e| panic!("'{label}' debería ser válido: {e:?}"));
    }
}

#[test]
fn test_export_bytes_corruptos_dan_unsupported_format() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.png");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let err = call(vec![0u8; 8], "png", None, &path_str, false)
        .expect_err("bytes no-imagen deben fallar");
    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
    assert!(!path.exists(), "no debe escribirse nada si el decode falla");
}

#[test]
fn test_export_directorio_padre_inexistente_da_io() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("no").join("existe").join("out.png");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(4, 4);
    let err = call(bytes, "png", None, &path_str, false)
        .expect_err("directorio padre inexistente debe fallar");
    assert!(
        matches!(err, AppError::Io(_)),
        "se esperaba AppError::Io, se obtuvo {err:?}"
    );
}

#[test]
fn test_export_jpg_compone_alpha_sobre_blanco() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("alpha.jpg");
    let path_str = path.to_str().expect("path utf-8").to_string();

    // PNG completamente transparente con RGB rojo: al exportar a JPG el
    // resultado debe ser ~blanco en todas partes (composición sobre blanco).
    let bytes = transparent_red_png_bytes(8, 8);
    call(bytes, "jpg", Some(95), &path_str, false)
        .expect("export JPG con alpha=0 debe pasar");

    let written = fs::read(&path).expect("leer JPG");
    let decoded = image::load_from_memory(&written)
        .expect("JPG decodificable")
        .to_rgb8();
    let p = decoded.get_pixel(0, 0);
    assert!(p[0] >= 240, "R debería ser ~255: {}", p[0]);
    assert!(p[1] >= 240, "G debería ser ~255: {}", p[1]);
    assert!(p[2] >= 240, "B debería ser ~255: {}", p[2]);
}

#[test]
fn test_export_devuelve_bytes_written_coincidiendo_con_disco() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("size.webp");
    let path_str = path.to_str().expect("path utf-8").to_string();

    let bytes = red_png_bytes(16, 16);
    let info = call(bytes, "webp", Some(90), &path_str, false).expect("export WebP");
    let on_disk = fs::metadata(&path).expect("metadata").len();
    assert_eq!(info.bytes_written, on_disk);
}
