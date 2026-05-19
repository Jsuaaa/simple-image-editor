//! Comando Tauri que detecta el fondo de una imagen y devuelve un PNG con
//! canal alpha en los píxeles del fondo.

use crate::core::pixels::remove_background_bytes;
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct TransparentImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png": el formato de salida requiere canal alpha y mantiene
    /// el contrato uniforme con `load_image`, `resize_image` y `crop_image`.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub async fn remove_background(data: Vec<u8>) -> Result<TransparentImage, AppError> {
    // El flood fill es CPU-bound y puede tardar varios segundos en imágenes
    // grandes; delegar a `spawn_blocking` libera el runtime async de Tauri
    // y permite que el spinner del frontend siga animándose.
    tauri::async_runtime::spawn_blocking(move || {
        let out = remove_background_bytes(&data)?;
        Ok::<TransparentImage, AppError>(TransparentImage {
            width: out.width,
            height: out.height,
            format: "png".to_string(),
            data: out.data,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}
