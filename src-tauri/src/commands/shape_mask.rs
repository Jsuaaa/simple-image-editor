//! Comando Tauri que aplica una máscara con forma geométrica a una imagen y
//! devuelve un PNG con `alpha=0` fuera de la forma.

use crate::core::shapes::apply_shape_mask_bytes;
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct MaskedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png": el resultado requiere canal alpha y se alinea con el
    /// contrato uniforme del resto de comandos que devuelven imagen.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub async fn apply_shape_mask(
    data: Vec<u8>,
    shape: String,
    params: serde_json::Value,
) -> Result<MaskedImage, AppError> {
    // La máscara es CPU-bound: para 16+ Mpx el loop pixel-a-pixel puede
    // tardar cientos de ms. `spawn_blocking` libera el runtime async para
    // que el spinner del frontend siga respondiendo.
    tauri::async_runtime::spawn_blocking(move || {
        let out = apply_shape_mask_bytes(&data, &shape, params)?;
        Ok::<MaskedImage, AppError>(MaskedImage {
            width: out.width,
            height: out.height,
            format: "png".to_string(),
            data: out.data,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}
