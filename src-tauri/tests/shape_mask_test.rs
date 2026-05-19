//! Tests de integración del comando `apply_shape_mask` (feature shape_mask,
//! id=8).
//!
//! Cubren los dos casos literales del acceptance (4 esquinas transparentes
//! para círculo inscrito y vértice superior visible para triángulo) más
//! params explícitos por forma, validación de inputs y firma PNG del output.

use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};
use serde_json::json;

use simple_image_editor_lib::{apply_shape_mask, AppError};

fn red_png(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn solid_png(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(color));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn red_jpg(w: u32, h: u32) -> Vec<u8> {
    use image::Rgb;
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([255u8, 0, 0]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgb8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Jpeg)
        .expect("encode JPG fixture");
    bytes
}

fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

#[test]
fn test_circle_inscrito_100x100_4_esquinas_transparentes() {
    let bytes = red_png(100, 100);

    let out = block_on(apply_shape_mask(bytes, "circle".to_string(), json!({})))
        .expect("apply_shape_mask circle defaults");

    assert_eq!(out.width, 100);
    assert_eq!(out.height, 100);
    assert_eq!(out.format, "png");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(
        decoded.get_pixel(0, 0)[3],
        0,
        "esquina sup-izq transparente"
    );
    assert_eq!(
        decoded.get_pixel(99, 0)[3],
        0,
        "esquina sup-der transparente"
    );
    assert_eq!(
        decoded.get_pixel(0, 99)[3],
        0,
        "esquina inf-izq transparente"
    );
    assert_eq!(
        decoded.get_pixel(99, 99)[3],
        0,
        "esquina inf-der transparente"
    );

    let center = decoded.get_pixel(50, 50);
    assert_eq!(center[3], 255, "centro opaco");
    assert_eq!([center[0], center[1], center[2]], [255, 0, 0]);
}

#[test]
fn test_circle_con_params_explicitos() {
    let bytes = red_png(200, 200);

    let out = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({"cx": 50, "cy": 50, "radius": 30}),
    ))
    .expect("apply_shape_mask circle explícito");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(decoded.get_pixel(50, 50)[3], 255, "centro opaco");
    assert_eq!(
        decoded.get_pixel(50, 80)[3],
        255,
        "borde del círculo inclusivo"
    );
    assert_eq!(decoded.get_pixel(50, 90)[3], 0, "fuera del radio");
    assert_eq!(decoded.get_pixel(150, 150)[3], 0, "lejos del centro");
}

#[test]
fn test_ellipse_con_params() {
    let bytes = red_png(200, 100);

    let out = block_on(apply_shape_mask(
        bytes,
        "ellipse".to_string(),
        json!({"cx": 100, "cy": 50, "rx": 80, "ry": 40}),
    ))
    .expect("apply_shape_mask ellipse");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(decoded.get_pixel(100, 50)[3], 255, "centro opaco");
    assert_eq!(decoded.get_pixel(20, 50)[3], 255, "en eje rx");
    assert_eq!(decoded.get_pixel(100, 10)[3], 255, "en eje ry");
    assert_eq!(decoded.get_pixel(0, 0)[3], 0, "esquina fuera");
}

#[test]
fn test_triangle_default_vertice_superior_visible() {
    let bytes = red_png(100, 100);

    let out = block_on(apply_shape_mask(bytes, "triangle".to_string(), json!({})))
        .expect("apply_shape_mask triangle defaults");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(
        decoded.get_pixel(50, 0)[3],
        255,
        "vértice superior centrado visible"
    );
    assert_eq!(decoded.get_pixel(0, 0)[3], 0, "esquina sup-izq vacía");
    assert_eq!(decoded.get_pixel(99, 0)[3], 0, "esquina sup-der vacía");
    assert_eq!(decoded.get_pixel(50, 99)[3], 255, "base opaca");
}

#[test]
fn test_triangle_con_vertices_explicitos() {
    let bytes = red_png(100, 100);

    let out = block_on(apply_shape_mask(
        bytes,
        "triangle".to_string(),
        json!({"vertices": [[0, 0], [99, 0], [50, 99]]}),
    ))
    .expect("apply_shape_mask triangle explícito");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(decoded.get_pixel(50, 99)[3], 255, "vértice inferior opaco");
    assert_eq!(decoded.get_pixel(50, 0)[3], 255, "borde superior opaco");
    assert_eq!(decoded.get_pixel(0, 99)[3], 0, "esquina inf-izq vacía");
    assert_eq!(decoded.get_pixel(99, 99)[3], 0, "esquina inf-der vacía");
}

#[test]
fn test_rounded_rect_defaults() {
    let bytes = red_png(100, 100);

    let out = block_on(apply_shape_mask(
        bytes,
        "rounded_rect".to_string(),
        json!({}),
    ))
    .expect("apply_shape_mask rounded_rect defaults");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    // Default radius = min(100,100)/10 = 10. La esquina (0,0) cae fuera del
    // cuarto de círculo centrado en (10,10).
    assert_eq!(decoded.get_pixel(0, 0)[3], 0, "esquina redondeada");
    assert_eq!(decoded.get_pixel(99, 99)[3], 0, "esquina redondeada");
    assert_eq!(decoded.get_pixel(50, 50)[3], 255, "cuerpo central opaco");
    assert_eq!(decoded.get_pixel(10, 10)[3], 255, "justo dentro del cuarto");
}

#[test]
fn test_rounded_rect_radius_cero_es_rect_normal() {
    let bytes = red_png(100, 100);

    let out = block_on(apply_shape_mask(
        bytes,
        "rounded_rect".to_string(),
        json!({"radius": 0}),
    ))
    .expect("apply_shape_mask rounded_rect radius 0");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    assert_eq!(decoded.get_pixel(0, 0)[3], 255);
    assert_eq!(decoded.get_pixel(99, 0)[3], 255);
    assert_eq!(decoded.get_pixel(0, 99)[3], 255);
    assert_eq!(decoded.get_pixel(99, 99)[3], 255);
    assert_eq!(decoded.get_pixel(50, 50)[3], 255);
}

#[test]
fn test_shape_desconocida_devuelve_invalid_shape() {
    let bytes = red_png(20, 20);
    let err = block_on(apply_shape_mask(bytes, "hexagon".to_string(), json!({})))
        .expect_err("shape desconocida debe fallar");

    match err {
        AppError::InvalidShape(s) => assert_eq!(s, "hexagon"),
        other => panic!("se esperaba InvalidShape, se obtuvo {other:?}"),
    }
}

#[test]
fn test_params_invalidos_devuelven_invalid_params() {
    let bytes = red_png(20, 20);
    let err = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({"radius": "not-a-number"}),
    ))
    .expect_err("params inválidos deben fallar");

    assert!(
        matches!(err, AppError::InvalidParams(_)),
        "se esperaba InvalidParams, se obtuvo {err:?}"
    );
}

#[test]
fn test_radio_cero_devuelve_invalid_params() {
    let bytes = red_png(20, 20);
    let err = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({"radius": 0}),
    ))
    .expect_err("radio 0 debe fallar");

    assert!(
        matches!(err, AppError::InvalidParams(_)),
        "se esperaba InvalidParams, se obtuvo {err:?}"
    );
}

#[test]
fn test_bytes_no_decodificables() {
    let bytes = vec![0u8; 8];
    let err = block_on(apply_shape_mask(bytes, "circle".to_string(), json!({})))
        .expect_err("bytes no-imagen deben fallar");

    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
}

#[test]
fn test_output_es_png_aunque_entrada_sea_jpg() {
    let bytes = red_jpg(50, 50);

    let out = block_on(apply_shape_mask(bytes, "circle".to_string(), json!({})))
        .expect("apply_shape_mask sobre JPG");

    assert_eq!(out.format, "png");
    assert_eq!(
        &out.data[..8],
        &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
        "firma PNG"
    );
}

#[test]
fn test_unknown_field_se_rechaza() {
    let bytes = red_png(20, 20);
    let err = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({"raduis": 30}),
    ))
    .expect_err("campo desconocido debe fallar");

    assert!(
        matches!(err, AppError::InvalidParams(_)),
        "se esperaba InvalidParams, se obtuvo {err:?}"
    );
}

#[test]
fn test_preserva_rgb_de_pixeles_fuera() {
    let bytes = solid_png(50, 50, [100, 150, 200, 255]);

    let out = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({"cx": 25, "cy": 25, "radius": 5}),
    ))
    .expect("apply_shape_mask preserva RGB");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();

    let outside = decoded.get_pixel(0, 0);
    assert_eq!(outside[3], 0, "fuera del círculo → alpha=0");
    assert_eq!(
        [outside[0], outside[1], outside[2]],
        [100, 150, 200],
        "RGB preservado"
    );
}
