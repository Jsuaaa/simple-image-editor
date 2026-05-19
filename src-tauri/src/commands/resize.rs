//! Comando Tauri que redimensiona una imagen en memoria usando Lanczos3.

use crate::core::pixels::resize_bytes;
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct ResizedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png": re-encodeamos a PNG canónico para mantener el pipeline
    /// uniforme con `load_image`.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn resize_image(
    data: Vec<u8>,
    width: u32,
    height: u32,
    keep_aspect: bool,
) -> Result<ResizedImage, AppError> {
    let resized = resize_bytes(&data, width, height, keep_aspect)?;
    Ok(ResizedImage {
        width: resized.width,
        height: resized.height,
        format: "png".to_string(),
        data: resized.data,
    })
}
