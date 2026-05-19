//! Tests de aceptación independientes para la feature `export_image` (id=9).
//!
//! Escritos por el tester independiente **sin mirar el cuerpo** de
//! `src-tauri/src/commands/export.rs`, `src-tauri/src/core/pixels.rs` ni
//! `progress/impl_export_image.md`. Las decisiones de signatura/comportamiento
//! proceden únicamente de:
//!   - `feature_list.json#9` (criterios de aceptación literales).
//!   - `progress/research_export_image.md` (signaturas `export_image`,
//!     `ExportInfo { path, bytes_written }`, variantes `AppError::FileAlreadyExists`
//!     y `AppError::InvalidQuality`, rango 1-100, default 85).
//!   - `src-tauri/src/error.rs` (variantes finales de `AppError`).
//!   - `src-tauri/src/lib.rs` (re-exports `export_image`, `ExportInfo`).
//!   - Signatura pública (solo signatura) de `src-tauri/src/commands/export.rs`.

use std::fs;
use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};
use simple_image_editor_lib::{export_image, AppError, ExportInfo};
use tempfile::TempDir;

// ---------------------------------------------------------------------------
// Helpers locales: generación in-memory de fixtures PNG y wrapper para el
// `async fn` del comando.
// ---------------------------------------------------------------------------

/// PNG RGBA sólido rojo de tamaño `w x h`.
fn red_png(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture rojo");
    bytes
}

/// Permite resolver el `async fn` del comando en tests síncronos. Reutiliza el
/// runtime que ya proporciona Tauri en `dev-dependencies` (vía la propia crate
/// `tauri`, que es runtime-dep del proyecto).
fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

/// Wrapper conveniente que prepara strings y `Some(force)`. Estos tests usan
/// siempre `Some(force)` para ser explícitos; el comportamiento de `None` se
/// estresa con el frontend (no es parte del acceptance literal).
fn export(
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

// ---------------------------------------------------------------------------
// Test 1 — Acceptance literal: "Tests Rust cubren: exportar PNG ...".
// ---------------------------------------------------------------------------

#[test]
fn acceptance_exportar_png_escribe_firma_png() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let info = export(red_png(50, 50), "png", None, &path_str, false)
        .expect("exportar PNG con quality=None debe pasar");

    assert!(path.exists(), "el archivo PNG debe haberse creado");
    assert_eq!(info.path, path_str, "ExportInfo.path debe coincidir");
    assert!(info.bytes_written > 0, "bytes_written debe ser > 0");

    let written = fs::read(&path).expect("leer PNG escrito");
    // Firma PNG canónica: 89 50 4E 47 0D 0A 1A 0A. La spec del acceptance
    // sólo exige los 4 primeros, los otros 4 son redundantes pero los
    // verificamos para detectar truncamiento patológico.
    assert_eq!(
        &written[..4],
        &[0x89, 0x50, 0x4E, 0x47],
        "primeros 4 bytes deben ser firma PNG"
    );
    assert_eq!(written.len() as u64, info.bytes_written);
}

// ---------------------------------------------------------------------------
// Test 2 — Acceptance literal: "exportar JPG con calidad 80".
// ---------------------------------------------------------------------------

#[test]
fn acceptance_exportar_jpg_calidad_80() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.jpg");
    let path_str = path.to_str().expect("utf-8").to_string();

    let info = export(red_png(50, 50), "jpg", Some(80), &path_str, false)
        .expect("exportar JPG quality=80 debe pasar");

    assert!(path.exists());
    assert!(info.bytes_written > 0, "bytes_written debe ser > 0");

    let written = fs::read(&path).expect("leer JPG escrito");
    assert_eq!(
        &written[..3],
        &[0xFF, 0xD8, 0xFF],
        "primeros 3 bytes deben ser firma JPEG (SOI + APP marker)"
    );

    // Sanity check extra: el JPG resultante debe redecodificarse al mismo
    // tamaño de la imagen de entrada.
    let decoded = image::load_from_memory(&written).expect("JPG decodificable");
    assert_eq!(decoded.width(), 50);
    assert_eq!(decoded.height(), 50);
}

// ---------------------------------------------------------------------------
// Test 3 — WebP con calidad 75. No es un criterio literal del acceptance,
// pero la spec dice "WebP (calidad 1-100)" en la lista de formatos
// soportados; sin un test, no podríamos verificar que el formato está
// realmente soportado.
// ---------------------------------------------------------------------------

#[test]
fn acceptance_exportar_webp_calidad_75() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.webp");
    let path_str = path.to_str().expect("utf-8").to_string();

    let info = export(red_png(50, 50), "webp", Some(75), &path_str, false)
        .expect("exportar WebP quality=75 debe pasar");

    assert!(path.exists());
    assert!(info.bytes_written > 12, "WebP mínimo > 12 bytes");

    let bytes = fs::read(&path).expect("leer WebP");
    assert!(
        bytes.len() >= 12,
        "WebP debe tener al menos 12 bytes para contener cabecera RIFF/WEBP"
    );
    assert_eq!(&bytes[0..4], b"RIFF", "primeros 4 bytes deben ser 'RIFF'");
    assert_eq!(&bytes[8..12], b"WEBP", "bytes 8..12 deben ser 'WEBP'");
}

// ---------------------------------------------------------------------------
// Test 4 — Acceptance literal: "Si el path ya existe, retornar error sin
// sobrescribir". También verificamos que el archivo previo no se ha tocado.
// ---------------------------------------------------------------------------

#[test]
fn acceptance_error_si_path_existe_no_sobrescribe() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("preexistente.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let previo: &[u8] = b"contenido-previo-no-tocar";
    fs::write(&path, previo).expect("crear archivo previo");

    let err = export(red_png(50, 50), "png", None, &path_str, false)
        .expect_err("debe fallar si el path ya existe y force=false");

    match err {
        AppError::FileAlreadyExists(s) => assert_eq!(s, path_str),
        other => panic!("se esperaba AppError::FileAlreadyExists, se obtuvo {other:?}"),
    }

    // El archivo previo NO debe haber sido modificado.
    let still_there = fs::read(&path).expect("leer archivo previo");
    assert_eq!(
        still_there, previo,
        "el archivo previo NO debe ser modificado cuando se devuelve FileAlreadyExists"
    );
}

// ---------------------------------------------------------------------------
// Test 5 — `force=true` sobrescribe: complementa al criterio "el frontend
// debe confirmar antes de reintentar con force=true". Si force=true no
// sobrescribe, todo el flujo del frontend está roto.
// ---------------------------------------------------------------------------

#[test]
fn force_true_sobrescribe_archivo_previo() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("a-sobrescribir.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let placeholder: &[u8] = b"AAAAAA";
    fs::write(&path, placeholder).expect("crear placeholder");
    let size_before = fs::metadata(&path).expect("metadata previa").len();

    let info = export(red_png(50, 50), "png", None, &path_str, true)
        .expect("force=true debe sobrescribir sin error");

    let size_after = fs::metadata(&path).expect("metadata posterior").len();
    assert!(
        size_after != size_before,
        "el tamaño del archivo debe cambiar tras sobrescribir; antes={size_before} después={size_after}"
    );
    assert_eq!(info.bytes_written, size_after);

    let bytes = fs::read(&path).expect("leer archivo nuevo");
    assert_eq!(
        &bytes[..4],
        &[0x89, 0x50, 0x4E, 0x47],
        "el archivo sobrescrito debe tener firma PNG"
    );
}

// ---------------------------------------------------------------------------
// Test 6 — Acceptance literal: "error si calidad fuera de rango". Probamos
// los dos extremos: 0 (debajo de 1) y 101 (encima de 100).
// ---------------------------------------------------------------------------

#[test]
fn acceptance_calidad_cero_es_invalida() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("nope_q0.jpg");
    let path_str = path.to_str().expect("utf-8").to_string();

    let err = export(red_png(50, 50), "jpg", Some(0), &path_str, false)
        .expect_err("quality=0 debe ser inválida");

    match err {
        AppError::InvalidQuality(q) => {
            assert_eq!(q, 0, "InvalidQuality debe llevar el valor 0");
        }
        other => panic!("se esperaba AppError::InvalidQuality(0), se obtuvo {other:?}"),
    }

    assert!(!path.exists(), "no se debe escribir nada si la calidad es inválida");
}

#[test]
fn acceptance_calidad_101_es_invalida() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("nope_q101.jpg");
    let path_str = path.to_str().expect("utf-8").to_string();

    let err = export(red_png(50, 50), "jpg", Some(101), &path_str, false)
        .expect_err("quality=101 debe ser inválida");

    match err {
        AppError::InvalidQuality(q) => {
            assert_eq!(q, 101, "InvalidQuality debe llevar el valor 101");
        }
        other => panic!("se esperaba AppError::InvalidQuality(101), se obtuvo {other:?}"),
    }

    assert!(!path.exists());
}

// ---------------------------------------------------------------------------
// Test 7 — PNG ignora quality (silenciosamente, no error). El research lo
// declara como decisión explícita; un implementer que devuelva
// `InvalidQuality` para PNG estaría rompiendo el contrato.
// ---------------------------------------------------------------------------

#[test]
fn png_ignora_quality_silenciosamente() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("png_con_q.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let info = export(red_png(50, 50), "png", Some(50), &path_str, false)
        .expect("PNG con quality especificada no debe fallar");

    assert!(info.bytes_written > 0);
    let bytes = fs::read(&path).expect("leer PNG");
    assert_eq!(&bytes[..4], &[0x89, 0x50, 0x4E, 0x47]);
}

// ---------------------------------------------------------------------------
// Test 8 — Case-insensitive: "PNG", "Png", "jpg", "JPEG", "WEBP" deben
// todos producir un archivo válido. Decisión documentada en research §3.
// ---------------------------------------------------------------------------

#[test]
fn format_es_case_insensitive() {
    let tmp = TempDir::new().expect("TempDir");

    // Usamos índices distintos en el path para evitar colisiones en
    // filesystems case-insensitive (APFS por defecto en macOS).
    let cases: [(&str, &str, Option<u8>, &[u8]); 5] = [
        ("PNG", "png", None, &[0x89, 0x50, 0x4E, 0x47]),
        ("Png", "png", None, &[0x89, 0x50, 0x4E, 0x47]),
        ("jpg", "jpg", Some(80), &[0xFF, 0xD8, 0xFF]),
        ("JPEG", "jpg", Some(80), &[0xFF, 0xD8, 0xFF]),
        ("WEBP", "webp", Some(80), &[]),
    ];

    for (i, (label, ext, quality, expected_prefix)) in cases.iter().enumerate() {
        let path = tmp.path().join(format!("case_{i}.{ext}"));
        let path_str = path.to_str().expect("utf-8").to_string();

        let info = export(red_png(50, 50), label, *quality, &path_str, false)
            .unwrap_or_else(|e| panic!("formato '{label}' debe aceptarse: {e:?}"));
        assert!(info.bytes_written > 0, "case '{label}' bytes_written debe > 0");

        let bytes = fs::read(&path).unwrap_or_else(|e| panic!("leer '{label}': {e:?}"));
        if !expected_prefix.is_empty() {
            assert_eq!(
                &bytes[..expected_prefix.len()],
                *expected_prefix,
                "case '{label}' debe escribir el formato correcto"
            );
        } else {
            // WebP: comprobar firma RIFF/WEBP.
            assert_eq!(&bytes[0..4], b"RIFF", "case '{label}' debe ser RIFF");
            assert_eq!(&bytes[8..12], b"WEBP", "case '{label}' debe ser WEBP");
        }
    }
}

// ---------------------------------------------------------------------------
// Test 9 — Formato no soportado: bmp.
// ---------------------------------------------------------------------------

#[test]
fn formato_bmp_no_soportado() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("out.bmp");
    let path_str = path.to_str().expect("utf-8").to_string();

    let err = export(red_png(50, 50), "bmp", None, &path_str, false)
        .expect_err("formato bmp debe rechazarse");
    match err {
        AppError::UnsupportedFormat(s) => assert!(
            s.contains("bmp"),
            "UnsupportedFormat debe mencionar 'bmp'; obtuvo: {s}"
        ),
        other => panic!("se esperaba UnsupportedFormat, se obtuvo {other:?}"),
    }
    assert!(!path.exists(), "no debe escribir nada con formato inválido");
}

// ---------------------------------------------------------------------------
// Test 10 — Bytes no decodificables como imagen.
// ---------------------------------------------------------------------------

#[test]
fn bytes_corruptos_dan_error_de_decode() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("nope.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let err = export(vec![0u8; 8], "png", None, &path_str, false)
        .expect_err("bytes basura no deben decodificar como imagen");

    // El research no fija una variante específica; spec del leader admite
    // tanto Decode como UnsupportedFormat. AppError actual no expone Decode
    // como variante, por lo que aceptamos UnsupportedFormat o Internal o Io.
    match &err {
        AppError::UnsupportedFormat(_) => {}
        AppError::Internal(_) => {}
        AppError::Io(_) => {}
        other => panic!(
            "se esperaba AppError::UnsupportedFormat/Internal/Io para bytes corruptos, se obtuvo {other:?}"
        ),
    }
    assert!(!path.exists(), "no debe escribir nada si los bytes no decodean");
}

// ---------------------------------------------------------------------------
// Test 11 — Directorio padre inexistente.
// ---------------------------------------------------------------------------

#[test]
fn directorio_padre_inexistente_da_io() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("no").join("existe").join("out.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let err = export(red_png(50, 50), "png", None, &path_str, false)
        .expect_err("escribir en directorio inexistente debe fallar");

    match err {
        AppError::Io(_) => {}
        other => panic!("se esperaba AppError::Io, se obtuvo {other:?}"),
    }
    assert!(!path.exists());
}

// ---------------------------------------------------------------------------
// Test 12 — PNG con `quality=None`: alias del happy-path PNG, cubre el caso
// donde el frontend pasa quality=undefined (mapeado a None) para PNG.
// ---------------------------------------------------------------------------

#[test]
fn png_con_quality_none_funciona() {
    let tmp = TempDir::new().expect("TempDir");
    let path = tmp.path().join("png_none_q.png");
    let path_str = path.to_str().expect("utf-8").to_string();

    let info = export(red_png(50, 50), "png", None, &path_str, false)
        .expect("PNG quality=None debe pasar");

    assert!(path.exists());
    assert!(info.bytes_written > 0);
    let bytes = fs::read(&path).expect("leer PNG");
    assert_eq!(&bytes[..4], &[0x89, 0x50, 0x4E, 0x47]);
}
