//! Tipo de error unificado para la app.

use thiserror::Error;

#[derive(Debug, Error, serde::Serialize)]
pub enum AppError {
    #[error("archivo no encontrado: {0}")]
    FileNotFound(String),

    #[error("formato no soportado: {0}")]
    UnsupportedFormat(String),

    #[error("imagen demasiado grande: {0} bytes (máx {1})")]
    ImageTooLarge(u64, u64),

    #[error("dimensiones inválidas: {0}x{1}")]
    InvalidDimensions(u32, u32),

    #[error(
        "región fuera de la imagen: ({x},{y}) {width}x{height} en imagen {img_width}x{img_height}"
    )]
    OutOfBounds {
        x: u32,
        y: u32,
        width: u32,
        height: u32,
        img_width: u32,
        img_height: u32,
    },

    #[error("error de IO: {0}")]
    Io(String),

    #[error("forma no soportada: {0}")]
    InvalidShape(String),

    #[error("parámetros inválidos: {0}")]
    InvalidParams(String),

    #[error("el archivo ya existe: {0}")]
    FileAlreadyExists(String),

    #[error("calidad fuera de rango (1-100): {0}")]
    InvalidQuality(u8),

    #[error("error interno: {0}")]
    Internal(String),
}
