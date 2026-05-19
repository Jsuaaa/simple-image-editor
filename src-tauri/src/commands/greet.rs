//! Comando de ejemplo. Sustituible en features posteriores.

use crate::error::AppError;

#[tauri::command]
pub fn greet(name: &str) -> Result<String, AppError> {
    if name.trim().is_empty() {
        return Err(AppError::Internal("nombre vacío".into()));
    }
    Ok(format!("Hello, {name}!"))
}
