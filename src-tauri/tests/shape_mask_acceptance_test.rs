//! Tests de aceptación independientes del comando `apply_shape_mask`
//! (feature `shape_mask`, id=8).
//!
//! Escritos SIN leer el cuerpo de
//! `src-tauri/src/commands/shape_mask.rs` ni de `core::shapes`. Solo se
//! consultaron las firmas públicas reexportadas en
//! `src-tauri/src/lib.rs`:
//!   pub use commands::shape_mask::{apply_shape_mask, MaskedImage};
//!   pub use error::AppError;
//!
//! Y la signatura literal del acceptance:
//!   `#[tauri::command] apply_shape_mask(data, shape, params)` que devuelve
//!   `Result<MaskedImage, AppError>` con `MaskedImage { width, height,
//!   format: String, data: Vec<u8> }`.
//!
//! Cubren los criterios literales del `feature_list.json#8`:
//!   - "El píxel queda intacto si está dentro de la forma, alpha=0 si está
//!     fuera"
//!   - "4 esquinas transparentes para círculo inscrito"
//!   - "vértice superior visible para triángulo"

use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgb, Rgba};
use serde_json::json;

use simple_image_editor_lib::{apply_shape_mask, AppError, MaskedImage};

// ---------- helpers de fixtures ----------

fn solid_png(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(color));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG sólido");
    bytes
}

fn red_png(w: u32, h: u32) -> Vec<u8> {
    solid_png(w, h, [255, 0, 0, 255])
}

fn four_quadrants_png(w: u32, h: u32) -> Vec<u8> {
    // 4 cuadrantes: NW rojo, NE verde, SW azul, SE amarillo.
    let half_w = w / 2;
    let half_h = h / 2;
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        let left = x < half_w;
        let top = y < half_h;
        match (top, left) {
            (true, true) => Rgba([255u8, 0, 0, 255]),
            (true, false) => Rgba([0u8, 255, 0, 255]),
            (false, true) => Rgba([0u8, 0, 255, 255]),
            (false, false) => Rgba([255u8, 255, 0, 255]),
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG four quadrants");
    bytes
}

fn red_jpg(w: u32, h: u32) -> Vec<u8> {
    // JPG sin canal alpha (RGB8).
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([255u8, 0, 0]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgb8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Jpeg)
        .expect("encode JPG sólido");
    bytes
}

fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

fn pixel_at(out: &MaskedImage, x: u32, y: u32) -> Rgba<u8> {
    let img = image::load_from_memory(&out.data)
        .expect("output debería decodificarse como PNG")
        .to_rgba8();
    *img.get_pixel(x, y)
}

fn decode_rgba(out: &MaskedImage) -> image::RgbaImage {
    image::load_from_memory(&out.data)
        .expect("output debería decodificarse como PNG")
        .to_rgba8()
}

// ---------- Criterio literal 1: círculo inscrito ----------

#[test]
fn acc_test_circle_inscrito_4_esquinas_transparentes_y_centro_visible() {
    let bytes = red_png(100, 100);

    let result =
        block_on(apply_shape_mask(bytes, "circle".to_string(), json!({})));
    let out = result.expect("apply_shape_mask circle defaults debería tener éxito");

    // Spec: "4 esquinas transparentes para círculo inscrito".
    assert_eq!(pixel_at(&out, 0, 0)[3], 0, "esquina (0,0) debe ser transparente");
    assert_eq!(
        pixel_at(&out, 99, 0)[3],
        0,
        "esquina (99,0) debe ser transparente"
    );
    assert_eq!(
        pixel_at(&out, 0, 99)[3],
        0,
        "esquina (0,99) debe ser transparente"
    );
    assert_eq!(
        pixel_at(&out, 99, 99)[3],
        0,
        "esquina (99,99) debe ser transparente"
    );

    // Spec: "El píxel queda intacto si está dentro de la forma".
    let center = pixel_at(&out, 50, 50);
    assert_eq!(center[3], 255, "centro (50,50) debe ser opaco");
    assert_eq!([center[0], center[1], center[2]], [255, 0, 0], "centro debe seguir rojo");

    // Metadatos: el comando re-codifica a PNG siempre.
    assert_eq!(out.format, "png");
    assert_eq!(out.width, 100);
    assert_eq!(out.height, 100);
}

// ---------- Criterio literal 2: triángulo con vértice superior visible ----------

#[test]
fn acc_test_triangle_default_vertice_superior_visible_y_esquinas_fuera() {
    let bytes = red_png(100, 100);

    let result =
        block_on(apply_shape_mask(bytes, "triangle".to_string(), json!({})));
    let out = result.expect("apply_shape_mask triangle defaults debería tener éxito");

    // Spec literal: "vértice superior visible para triángulo".
    // El research fija el default a (w/2, 0), (0, h-1), (w-1, h-1) — vértice
    // superior en (50, 0).
    let apex = pixel_at(&out, 50, 0);
    assert_eq!(apex[3], 255, "vértice superior (50,0) debe ser opaco");
    assert_eq!(
        [apex[0], apex[1], apex[2]],
        [255, 0, 0],
        "vértice superior debe conservar el rojo"
    );

    // Las dos esquinas superiores quedan FUERA del triángulo isósceles.
    assert_eq!(
        pixel_at(&out, 0, 0)[3],
        0,
        "esquina superior izquierda (0,0) debe ser transparente"
    );
    assert_eq!(
        pixel_at(&out, 99, 0)[3],
        0,
        "esquina superior derecha (99,0) debe ser transparente"
    );

    // El centro de la base (50, 99) está dentro del triángulo (entre los dos
    // vértices inferiores).
    assert_eq!(
        pixel_at(&out, 50, 99)[3],
        255,
        "centro de la base (50,99) debe ser opaco"
    );

    assert_eq!(out.width, 100);
    assert_eq!(out.height, 100);
    assert_eq!(out.format, "png");
}

// ---------- Casos derivados ----------

#[test]
fn acc_test_circle_con_params_explicitos() {
    let bytes = red_png(200, 200);

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({ "cx": 50, "cy": 50, "radius": 30 }),
    ));
    let out = result.expect("circle con params explicitos debería tener éxito");

    // Centro del círculo: visible.
    assert_eq!(pixel_at(&out, 50, 50)[3], 255);

    // (50, 90) está fuera del círculo (dy=40 > r=30).
    assert_eq!(
        pixel_at(&out, 50, 90)[3],
        0,
        "(50,90) debe estar fuera (dy=40 > r=30)"
    );

    // (150, 150) — muy lejos del círculo.
    assert_eq!(
        pixel_at(&out, 150, 150)[3],
        0,
        "(150,150) debe estar fuera"
    );
}

#[test]
fn acc_test_ellipse_con_params_explicitos() {
    let bytes = red_png(200, 100);

    let result = block_on(apply_shape_mask(
        bytes,
        "ellipse".to_string(),
        json!({ "cx": 100, "cy": 50, "rx": 80, "ry": 40 }),
    ));
    let out = result.expect("ellipse con params explicitos debería tener éxito");

    // Centro: dentro.
    assert_eq!(pixel_at(&out, 100, 50)[3], 255, "(100,50) centro debe ser visible");

    // Borde X: (180,50) con dx=80, dy=0 → en el borde de rx → dentro.
    assert_eq!(pixel_at(&out, 180, 50)[3], 255, "(180,50) borde X debe ser visible");

    // (100,89) con dy=39 → (39/40)^2 = 0.95 < 1 → dentro. Probamos un punto
    // claramente fuera del eje Y para la condición "fuera".
    // Mejor: (100, 95) con dy=45 > ry=40 → fuera.
    assert_eq!(
        pixel_at(&out, 100, 95)[3],
        0,
        "(100,95) debe estar fuera (|dy|=45 > ry=40)"
    );

    // (190,50) con dx=90 > rx=80 → fuera.
    assert_eq!(
        pixel_at(&out, 190, 50)[3],
        0,
        "(190,50) debe estar fuera (|dx|=90 > rx=80)"
    );

    assert_eq!(out.width, 200);
    assert_eq!(out.height, 100);
    assert_eq!(out.format, "png");
}

#[test]
fn acc_test_triangle_con_vertices_explicitos_apuntando_abajo() {
    let bytes = red_png(100, 100);

    // Triángulo apuntando hacia abajo: base superior, vértice inferior en
    // (50, 99). Usamos coordenadas dentro del lienzo (max y = 99).
    let result = block_on(apply_shape_mask(
        bytes,
        "triangle".to_string(),
        json!({ "vertices": [[0, 0], [99, 0], [50, 99]] }),
    ));
    let out = result.expect("triangle con vertices explicitos debería tener éxito");

    // Vértice inferior visible.
    assert_eq!(pixel_at(&out, 50, 99)[3], 255, "(50,99) vértice inferior debe ser visible");

    // Borde superior central: dentro.
    assert_eq!(pixel_at(&out, 50, 0)[3], 255, "(50,0) borde superior debe ser visible");

    // Esquinas inferiores: fuera del triángulo invertido.
    assert_eq!(
        pixel_at(&out, 0, 99)[3],
        0,
        "(0,99) esquina inferior izquierda debe estar fuera"
    );
    assert_eq!(
        pixel_at(&out, 99, 99)[3],
        0,
        "(99,99) esquina inferior derecha debe estar fuera"
    );
}

#[test]
fn acc_test_rounded_rect_defaults_esquinas_fuera_centro_dentro() {
    let bytes = red_png(100, 100);

    let result = block_on(apply_shape_mask(
        bytes,
        "rounded_rect".to_string(),
        json!({}),
    ));
    let out = result.expect("rounded_rect defaults debería tener éxito");

    // Con defaults el radio es min(w,h)/10 = 10 → las 4 esquinas (0,0),
    // (99,0), (0,99), (99,99) caen FUERA del cuarto de círculo redondeado.
    assert_eq!(pixel_at(&out, 0, 0)[3], 0, "(0,0) esquina redondeada debe ser transparente");
    assert_eq!(
        pixel_at(&out, 99, 0)[3],
        0,
        "(99,0) esquina redondeada debe ser transparente"
    );
    assert_eq!(
        pixel_at(&out, 0, 99)[3],
        0,
        "(0,99) esquina redondeada debe ser transparente"
    );
    assert_eq!(
        pixel_at(&out, 99, 99)[3],
        0,
        "(99,99) esquina redondeada debe ser transparente"
    );

    // Centro: visible y opaco.
    assert_eq!(pixel_at(&out, 50, 50)[3], 255, "centro debe ser opaco");
}

#[test]
fn acc_test_shape_desconocida_devuelve_invalid_shape() {
    let bytes = red_png(20, 20);

    let result = block_on(apply_shape_mask(
        bytes,
        "hexagon".to_string(),
        json!({}),
    ));

    assert!(
        matches!(result, Err(AppError::InvalidShape(_))),
        "shape desconocido debe devolver AppError::InvalidShape; obtuve {:?}",
        result.map(|_| "Ok")
    );
}

#[test]
fn acc_test_params_invalidos_devuelven_invalid_params() {
    let bytes = red_png(20, 20);

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({ "radius": "not-a-number" }),
    ));

    assert!(
        matches!(result, Err(AppError::InvalidParams(_))),
        "params con tipo incorrecto debe devolver AppError::InvalidParams; \
         obtuve {:?}",
        result.map(|_| "Ok")
    );
}

#[test]
fn acc_test_bytes_no_decodificables_devuelven_error() {
    // 8 bytes que no son una imagen válida.
    let bytes = vec![0u8; 8];

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({}),
    ));

    // Spec no fija qué variante exacta usa el implementer: `UnsupportedFormat`
    // o un futuro `Decode`. Aceptamos cualquier variante coherente.
    match result {
        Err(AppError::UnsupportedFormat(_))
        | Err(AppError::Internal(_))
        | Err(AppError::Io(_)) => {}
        other => panic!(
            "bytes inválidos deberían devolver un error de decode; obtuve {:?}",
            other.map(|_| "Ok")
        ),
    }
}

#[test]
fn acc_test_output_es_png_aunque_entrada_sea_jpg() {
    // JPG sin canal alpha como entrada.
    let bytes = red_jpg(40, 40);

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({}),
    ));
    let out = result.expect("aplicar shape sobre JPG debería tener éxito");

    assert_eq!(out.format, "png", "metadato 'format' debe ser 'png'");
    assert!(
        out.data.len() >= 8,
        "el buffer del output debería contener al menos la firma PNG"
    );
    let png_signature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    assert_eq!(
        &out.data[..8],
        &png_signature,
        "los primeros 8 bytes del output deben ser la firma PNG"
    );
}

#[test]
fn acc_test_rgb_preservado_en_pixeles_dentro_de_la_forma() {
    // 50x50 con 4 cuadrantes de colores distintos. Aplicamos circle con
    // defaults (r=25 centrado en (25,25)). El centro de cada cuadrante debe
    // mantener su color original cuando esté dentro de la forma.
    let bytes = four_quadrants_png(50, 50);

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({}),
    ));
    let out = result.expect("circle sobre four-quadrants debería tener éxito");

    let img = decode_rgba(&out);

    // Píxel central (25,25): dentro y debería seguir su color original. Es
    // la frontera entre los 4 cuadrantes: por convención de
    // `ImageBuffer::from_fn` con `x < w/2` y `y < h/2`, (25,25) cae en el
    // cuadrante SE → amarillo.
    let center = *img.get_pixel(25, 25);
    assert_eq!(center[3], 255, "(25,25) debe estar dentro del círculo");
    assert_eq!(
        [center[0], center[1], center[2]],
        [255, 255, 0],
        "(25,25) debe seguir amarillo (cuadrante SE)"
    );

    // Un píxel claramente dentro de cada cuadrante (a 5px del centro).
    // NW (rojo): (20,20).
    let nw = *img.get_pixel(20, 20);
    assert_eq!(nw[3], 255, "(20,20) NW debería estar dentro del círculo");
    assert_eq!([nw[0], nw[1], nw[2]], [255, 0, 0], "(20,20) NW debe seguir rojo");

    // NE (verde): (30,20).
    let ne = *img.get_pixel(30, 20);
    assert_eq!(ne[3], 255, "(30,20) NE debería estar dentro del círculo");
    assert_eq!([ne[0], ne[1], ne[2]], [0, 255, 0], "(30,20) NE debe seguir verde");

    // SW (azul): (20,30).
    let sw = *img.get_pixel(20, 30);
    assert_eq!(sw[3], 255, "(20,30) SW debería estar dentro del círculo");
    assert_eq!([sw[0], sw[1], sw[2]], [0, 0, 255], "(20,30) SW debe seguir azul");
}

#[test]
fn acc_test_deny_unknown_fields_rechaza_params_extra() {
    // El research dice que cada struct de params tiene
    // `#[serde(deny_unknown_fields)]`. Pasar un campo desconocido debe ser
    // rechazado con `AppError::InvalidParams`.
    let bytes = red_png(20, 20);

    let result = block_on(apply_shape_mask(
        bytes,
        "circle".to_string(),
        json!({ "radius": 5, "bogus": 1 }),
    ));

    assert!(
        matches!(result, Err(AppError::InvalidParams(_))),
        "params con campo extra debe devolver AppError::InvalidParams; \
         obtuve {:?}",
        result.map(|_| "Ok")
    );
}
