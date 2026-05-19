//! Comando Tauri que serializa los bytes PNG canónicos al formato pedido y
//! los escribe a disco. La política "no sobrescribir" se valida en backend
//! ANTES de escribir; el frontend confirma con el usuario y reintenta con
//! `force=true` si procede.

use std::fs;
use std::path::Path;

use crate::core::pixels::{encode_with_format, ExportFormat, DEFAULT_QUALITY};
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportInfo {
    pub path: String,
    pub bytes_written: u64,
}

#[tauri::command]
pub async fn export_image(
    data: Vec<u8>,
    format: String,
    quality: Option<u8>,
    path: String,
    force: Option<bool>,
) -> Result<ExportInfo, AppError> {
    // El encode de WebP/JPG sobre imágenes grandes es CPU-bound (cientos de
    // ms). `spawn_blocking` libera el runtime async para que la UI siga
    // respondiendo durante la exportación.
    tauri::async_runtime::spawn_blocking(move || {
        export_blocking(data, format, quality, path, force.unwrap_or(false))
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}

fn export_blocking(
    data: Vec<u8>,
    format: String,
    quality: Option<u8>,
    path: String,
    force: bool,
) -> Result<ExportInfo, AppError> {
    let normalized = normalize_format(&format)?;
    let resolved_quality = resolve_quality(normalized, quality)?;
    let encoded = encode_with_format(&data, normalized, resolved_quality)?;

    let path_ref = Path::new(&path);
    // Comprobación TOCTOU consciente: aceptable para un editor de escritorio
    // donde el path viene de un save dialog del SO. Sin crear directorios
    // padres: si no existen, dejamos que el SO devuelva el error de IO.
    if !force && path_ref.exists() {
        return Err(AppError::FileAlreadyExists(path));
    }

    fs::write(path_ref, &encoded).map_err(|e| AppError::Io(format!("{e}")))?;

    Ok(ExportInfo {
        path,
        bytes_written: encoded.len() as u64,
    })
}

fn normalize_format(s: &str) -> Result<ExportFormat, AppError> {
    match s.to_ascii_lowercase().as_str() {
        "png" => Ok(ExportFormat::Png),
        "jpg" | "jpeg" => Ok(ExportFormat::Jpeg),
        "webp" => Ok(ExportFormat::WebP),
        _ => Err(AppError::UnsupportedFormat(s.to_string())),
    }
}

fn resolve_quality(format: ExportFormat, quality: Option<u8>) -> Result<Option<u8>, AppError> {
    match format {
        ExportFormat::Png => Ok(None),
        ExportFormat::Jpeg | ExportFormat::WebP => match quality {
            None => Ok(Some(DEFAULT_QUALITY)),
            Some(q) if (1..=100).contains(&q) => Ok(Some(q)),
            Some(q) => Err(AppError::InvalidQuality(q)),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_format_acepta_alias_y_es_case_insensitive() {
        assert_eq!(normalize_format("png").unwrap(), ExportFormat::Png);
        assert_eq!(normalize_format("PNG").unwrap(), ExportFormat::Png);
        assert_eq!(normalize_format("Png").unwrap(), ExportFormat::Png);
        assert_eq!(normalize_format("jpg").unwrap(), ExportFormat::Jpeg);
        assert_eq!(normalize_format("jpeg").unwrap(), ExportFormat::Jpeg);
        assert_eq!(normalize_format("JPEG").unwrap(), ExportFormat::Jpeg);
        assert_eq!(normalize_format("webp").unwrap(), ExportFormat::WebP);
        assert_eq!(normalize_format("WebP").unwrap(), ExportFormat::WebP);
    }

    #[test]
    fn normalize_format_rechaza_formatos_no_soportados() {
        let err = normalize_format("bmp").expect_err("bmp no debería estar soportado");
        match err {
            AppError::UnsupportedFormat(s) => assert_eq!(s, "bmp"),
            other => panic!("se esperaba UnsupportedFormat, se obtuvo {other:?}"),
        }
    }

    #[test]
    fn resolve_quality_png_ignora_quality_silenciosamente() {
        assert_eq!(resolve_quality(ExportFormat::Png, None).unwrap(), None);
        assert_eq!(resolve_quality(ExportFormat::Png, Some(50)).unwrap(), None);
        assert_eq!(resolve_quality(ExportFormat::Png, Some(200)).unwrap(), None);
    }

    #[test]
    fn resolve_quality_jpg_default_85() {
        assert_eq!(
            resolve_quality(ExportFormat::Jpeg, None).unwrap(),
            Some(DEFAULT_QUALITY)
        );
    }

    #[test]
    fn resolve_quality_jpg_rechaza_cero() {
        let err = resolve_quality(ExportFormat::Jpeg, Some(0))
            .expect_err("calidad 0 debe rechazarse");
        assert!(matches!(err, AppError::InvalidQuality(0)));
    }

    #[test]
    fn resolve_quality_webp_rechaza_mayor_a_cien() {
        let err = resolve_quality(ExportFormat::WebP, Some(101))
            .expect_err("calidad 101 debe rechazarse");
        assert!(matches!(err, AppError::InvalidQuality(101)));
    }
}
