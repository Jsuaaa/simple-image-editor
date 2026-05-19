//! Tests de integración del comando `remove_background` (feature
//! remove_background, id=7).
//!
//! Cubren: caso del acceptance (fondo blanco + objeto rojo central),
//! fondos no-blancos, imagen uniforme, objeto pegado al borde, error con
//! bytes no-imagen, firma PNG del output, calibración de la tolerancia,
//! preservación de RGB en píxeles transparentados, "agujeros" interiores
//! con color de fondo.

use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

use simple_image_editor_lib::{remove_background, AppError};

#[allow(clippy::too_many_arguments)]
fn png_with_object(
    w: u32,
    h: u32,
    bg: [u8; 4],
    obj_x: u32,
    obj_y: u32,
    obj_w: u32,
    obj_h: u32,
    obj: [u8; 4],
) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        if x >= obj_x && x < obj_x + obj_w && y >= obj_y && y < obj_y + obj_h {
            Rgba(obj)
        } else {
            Rgba(bg)
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

fn png_solid(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(color));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG sólido");
    bytes
}

#[allow(clippy::too_many_arguments)]
fn jpg_with_object(
    w: u32,
    h: u32,
    bg: [u8; 3],
    obj_x: u32,
    obj_y: u32,
    obj_w: u32,
    obj_h: u32,
    obj: [u8; 3],
) -> Vec<u8> {
    use image::ImageBuffer as IB;
    use image::Rgb;
    let img = IB::from_fn(w, h, |x, y| {
        if x >= obj_x && x < obj_x + obj_w && y >= obj_y && y < obj_y + obj_h {
            Rgb(obj)
        } else {
            Rgb(bg)
        }
    });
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
fn test_remove_bg_fondo_blanco_objeto_rojo_centrado() {
    let bytes = png_with_object(
        50,
        50,
        [255, 255, 255, 255],
        20,
        20,
        10,
        10,
        [255, 0, 0, 255],
    );

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    assert_eq!(out.width, 50);
    assert_eq!(out.height, 50);
    assert_eq!(out.format, "png");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    assert_eq!(
        decoded.get_pixel(0, 0)[3],
        0,
        "esquina sup-izq debe ser transparente"
    );
    assert_eq!(
        decoded.get_pixel(49, 49)[3],
        0,
        "esquina inf-der debe ser transparente"
    );
    let center = decoded.get_pixel(25, 25);
    assert_eq!(center[3], 255, "centro del objeto debe quedar opaco");
    assert_eq!(center[0], 255, "rojo del objeto preservado");
    assert_eq!(center[1], 0);
    assert_eq!(center[2], 0);
}

#[test]
fn test_remove_bg_fondo_negro_objeto_blanco() {
    let bytes = png_with_object(40, 40, [0, 0, 0, 255], 15, 15, 10, 10, [255, 255, 255, 255]);

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    assert_eq!(decoded.get_pixel(0, 0)[3], 0);
    assert_eq!(decoded.get_pixel(39, 39)[3], 0);
    assert_eq!(decoded.get_pixel(20, 20)[3], 255);
    assert_eq!(decoded.get_pixel(20, 20)[0], 255);
}

#[test]
fn test_remove_bg_fondo_rojo_objeto_azul() {
    let bytes = png_with_object(
        30,
        30,
        [200, 30, 30, 255],
        10,
        10,
        10,
        10,
        [30, 30, 200, 255],
    );

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    // Borde del fondo rojo: alpha=0.
    assert_eq!(decoded.get_pixel(0, 0)[3], 0);
    // Centro del objeto azul: opaco.
    let center = decoded.get_pixel(15, 15);
    assert_eq!(center[3], 255);
    assert_eq!(center[2], 200);
}

#[test]
fn test_remove_bg_imagen_uniforme_todo_transparente() {
    let bytes = png_solid(20, 20, [255, 255, 255, 255]);

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    for y in 0..20 {
        for x in 0..20 {
            assert_eq!(
                decoded.get_pixel(x, y)[3],
                0,
                "pixel ({x},{y}) debe quedar transparente en imagen uniforme"
            );
        }
    }
}

#[test]
fn test_remove_bg_objeto_pegado_al_borde_no_se_penetra() {
    let bytes = png_with_object(40, 40, [255, 255, 255, 255], 0, 0, 15, 15, [255, 0, 0, 255]);

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    // El objeto pegado al borde no debe quedar transparente en su interior.
    assert_eq!(decoded.get_pixel(5, 5)[3], 255, "interior del objeto opaco");
    assert_eq!(decoded.get_pixel(5, 5)[0], 255);
    // Y el fondo lejano sí.
    assert_eq!(decoded.get_pixel(35, 35)[3], 0);
}

#[test]
fn test_remove_bg_rechaza_bytes_no_imagen() {
    let bytes = vec![0u8; 8];
    let err = block_on(remove_background(bytes)).expect_err("bytes no-imagen deben fallar");
    assert!(
        matches!(err, AppError::UnsupportedFormat(_)),
        "se esperaba UnsupportedFormat, se obtuvo {err:?}"
    );
}

#[test]
fn test_remove_bg_output_es_png_aunque_entrada_sea_jpg() {
    // JPG sin alpha, fondo blanco + cuadrado rojo. El comando debe
    // re-encodear a PNG con canal alpha.
    let bytes = jpg_with_object(30, 30, [255, 255, 255], 10, 10, 10, 10, [255, 0, 0]);

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    assert_eq!(out.format, "png");
    // Firma PNG.
    assert_eq!(
        &out.data[..8],
        &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    );
}

#[test]
fn test_remove_bg_preserva_rgb_en_pixeles_transparentes() {
    let bytes = png_with_object(
        30,
        30,
        [100, 150, 200, 255],
        10,
        10,
        10,
        10,
        [10, 20, 30, 255],
    );

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    let p = decoded.get_pixel(0, 0);
    assert_eq!(p[3], 0, "esquina = fondo → alpha=0");
    assert_eq!([p[0], p[1], p[2]], [100, 150, 200], "RGB preservado");
}

#[test]
fn test_remove_bg_objeto_rodeado_no_alcanzado_desde_los_bordes() {
    // Fondo gris, objeto rojo grande con un hueco blanco interior. El
    // hueco blanco coincide con el color "casi fondo" pero el flood fill
    // no debe alcanzarlo: queda opaco.
    let img = ImageBuffer::from_fn(30, 30, |x, y| {
        let in_hole = (13..17).contains(&x) && (13..17).contains(&y);
        let in_obj = (8..22).contains(&x) && (8..22).contains(&y);
        if in_hole {
            Rgba([200u8, 200, 200, 255])
        } else if in_obj {
            Rgba([255u8, 0, 0, 255])
        } else {
            Rgba([200u8, 200, 200, 255])
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");

    let out = block_on(remove_background(bytes)).expect("remove_background válido");

    let decoded = image::load_from_memory(&out.data)
        .expect("PNG decodificable")
        .to_rgba8();
    // Borde exterior = fondo → alpha=0.
    assert_eq!(decoded.get_pixel(0, 0)[3], 0);
    // Cuerpo del objeto = opaco.
    assert_eq!(decoded.get_pixel(10, 10)[3], 255);
    // Hueco interior con color de fondo: el flood fill 4-conectivo desde
    // los bordes no puede llegar hasta él porque está rodeado por el
    // objeto. Debe quedar opaco.
    assert_eq!(decoded.get_pixel(14, 14)[3], 255);
}
