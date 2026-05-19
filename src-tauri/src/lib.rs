//! Entry point compartido entre desktop y mobile.

mod commands;
mod core;
mod error;

pub use commands::crop::{crop_image, CroppedImage};
pub use commands::export::{export_image, ExportInfo};
pub use commands::greet::greet;
pub use commands::image_load::{load_image, LoadedImage};
pub use commands::remove_bg::{remove_background, TransparentImage};
pub use commands::resize::{resize_image, ResizedImage};
pub use commands::shape_mask::{apply_shape_mask, MaskedImage};
pub use error::AppError;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            load_image,
            resize_image,
            crop_image,
            remove_background,
            apply_shape_mask,
            export_image
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar la aplicación Tauri");
}
