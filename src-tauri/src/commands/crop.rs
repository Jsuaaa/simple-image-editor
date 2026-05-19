//! Comando Tauri que recorta una región rectangular de una imagen en memoria.

use crate::core::pixels::crop_bytes;
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct CroppedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png": re-encodeamos a PNG canónico para mantener el pipeline
    /// uniforme con `load_image` y `resize_image`.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn crop_image(
    data: Vec<u8>,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<CroppedImage, AppError> {
    let cropped = crop_bytes(&data, x, y, width, height)?;
    Ok(CroppedImage {
        width: cropped.width,
        height: cropped.height,
        format: "png".to_string(),
        data: cropped.data,
    })
}
