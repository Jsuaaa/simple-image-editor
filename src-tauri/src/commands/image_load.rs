//! Comando Tauri que carga una imagen desde disco y la normaliza a PNG canónico.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use crate::core::pixels::{
    classify_format, decode_with_format, encode_to_png, ensure_size_within_limit,
};
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct LoadedImage {
    pub width: u32,
    pub height: u32,
    /// Formato detectado del archivo original: "png" | "jpg" | "webp".
    pub format: String,
    /// Bytes re-encodeados a PNG canónico para que el resto del pipeline
    /// trabaje siempre sobre el mismo formato sin pérdidas.
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn load_image(path: String) -> Result<LoadedImage, AppError> {
    let p = Path::new(&path);

    let metadata = fs::metadata(p).map_err(|e| match e.kind() {
        ErrorKind::NotFound => AppError::FileNotFound(path.clone()),
        _ => AppError::Io(format!("{e}")),
    })?;

    ensure_size_within_limit(metadata.len())?;

    let bytes = fs::read(p).map_err(|e| match e.kind() {
        ErrorKind::NotFound => AppError::FileNotFound(path.clone()),
        _ => AppError::Io(format!("{e}")),
    })?;

    let decoded = decode_with_format(&bytes)?;
    let format = classify_format(decoded.original_format)?.to_string();
    let canonical = encode_to_png(&decoded.image)?;

    Ok(LoadedImage {
        width: decoded.image.width(),
        height: decoded.image.height(),
        format,
        data: canonical,
    })
}
