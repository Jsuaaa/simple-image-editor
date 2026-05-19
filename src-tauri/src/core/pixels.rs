//! Lógica pura para decodificar y normalizar imágenes en memoria.

use std::collections::VecDeque;
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, ImageReader, Rgb, RgbImage, Rgba, RgbaImage};

use crate::error::AppError;

/// Calidad por defecto cuando el frontend no especifica para JPG o WebP.
/// Valor consensuado en `progress/research_export_image.md` §4 (alto sin
/// inflar el tamaño desproporcionadamente).
pub const DEFAULT_QUALITY: u8 = 85;

/// Distancia Chebyshev en RGB para considerar un píxel como fondo. Calibrado
/// para fondos uniformes con ruido leve de JPG (calidad 80-90): valores
/// mayores tienden a engullir bordes del objeto, valores menores dejan halo.
pub const BG_TOLERANCE: u8 = 32;

/// 50 MiB en bytes binarios (52_428_800). Si en el futuro queremos 50 MB
/// decimales (50_000_000), cambiar aquí.
pub const MAX_IMAGE_BYTES: u64 = 50 * 1024 * 1024;

/// Resultado del proceso de decodificación: la imagen lista para re-encodear,
/// junto con el formato detectado en los bytes originales.
#[derive(Debug)]
pub struct DecodedImage {
    pub image: DynamicImage,
    pub original_format: ImageFormat,
}

pub fn ensure_size_within_limit(size: u64) -> Result<(), AppError> {
    if size > MAX_IMAGE_BYTES {
        return Err(AppError::ImageTooLarge(size, MAX_IMAGE_BYTES));
    }
    Ok(())
}

pub fn decode_with_format(bytes: &[u8]) -> Result<DecodedImage, AppError> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| AppError::Io(format!("error leyendo bytes: {e}")))?;

    let original_format = reader
        .format()
        .ok_or_else(|| AppError::UnsupportedFormat("formato desconocido".into()))?;

    let image = reader
        .decode()
        .map_err(|e| AppError::UnsupportedFormat(format!("decodificación falló: {e}")))?;

    // Defensa en profundidad: `image` ya rechaza estos casos en decode, pero el
    // resto del pipeline asume dimensiones > 0.
    if image.width() == 0 || image.height() == 0 {
        return Err(AppError::UnsupportedFormat("imagen vacía".into()));
    }

    Ok(DecodedImage {
        image,
        original_format,
    })
}

pub fn classify_format(format: ImageFormat) -> Result<&'static str, AppError> {
    match format {
        ImageFormat::Png => Ok("png"),
        ImageFormat::Jpeg => Ok("jpg"),
        ImageFormat::WebP => Ok("webp"),
        other => Err(AppError::UnsupportedFormat(format!(
            "formato no soportado: {other:?}"
        ))),
    }
}

pub fn encode_to_png(image: &DynamicImage) -> Result<Vec<u8>, AppError> {
    let mut buf = Vec::with_capacity(64 * 1024);
    image
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| AppError::Internal(format!("encode PNG falló: {e}")))?;
    Ok(buf)
}

/// Formato de salida ya validado por el comando de exportación.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Png,
    Jpeg,
    WebP,
}

/// Re-codifica `png_bytes` al formato pedido. `quality` se ignora para PNG.
/// Para JPG la imagen se aplana sobre fondo blanco si tiene alpha
/// (JPEG no soporta transparencia y sin composición explícita el encoder
/// puede dejar fondo negro).
pub fn encode_with_format(
    png_bytes: &[u8],
    format: ExportFormat,
    quality: Option<u8>,
) -> Result<Vec<u8>, AppError> {
    let decoded = decode_with_format(png_bytes)?;
    let img = decoded.image;

    match format {
        ExportFormat::Png => encode_to_png(&img),
        ExportFormat::Jpeg => {
            let q = quality.unwrap_or(DEFAULT_QUALITY);
            let opaque = flatten_alpha_on_white(&img);
            let mut buf = Vec::with_capacity(64 * 1024);
            let encoder = JpegEncoder::new_with_quality(&mut buf, q);
            opaque
                .write_with_encoder(encoder)
                .map_err(|e| AppError::Internal(format!("encode JPG falló: {e}")))?;
            Ok(buf)
        }
        ExportFormat::WebP => {
            let q = f32::from(quality.unwrap_or(DEFAULT_QUALITY));
            let rgba = img.to_rgba8();
            let (w, h) = (rgba.width(), rgba.height());
            let encoder = webp::Encoder::from_rgba(rgba.as_raw(), w, h);
            let mem = encoder.encode(q);
            Ok(mem.to_vec())
        }
    }
}

fn flatten_alpha_on_white(img: &DynamicImage) -> DynamicImage {
    if !img.color().has_alpha() {
        return img.clone();
    }
    let rgba = img.to_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    let mut rgb = RgbImage::new(w, h);
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = f32::from(p[3]) / 255.0;
        let r = (f32::from(p[0]) * a + 255.0 * (1.0 - a)).round() as u8;
        let g = (f32::from(p[1]) * a + 255.0 * (1.0 - a)).round() as u8;
        let b = (f32::from(p[2]) * a + 255.0 * (1.0 - a)).round() as u8;
        rgb.put_pixel(x, y, Rgb([r, g, b]));
    }
    DynamicImage::ImageRgb8(rgb)
}

/// Resultado del resize: la imagen redimensionada con sus dimensiones finales.
/// Cuando `keep_aspect == true`, `image::DynamicImage::resize` ajusta dentro del
/// bbox (width, height) preservando ratio, por lo que las dimensiones finales
/// pueden ser menores que las solicitadas.
#[derive(Debug)]
pub struct ResizedBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn resize_bytes(
    bytes: &[u8],
    width: u32,
    height: u32,
    keep_aspect: bool,
) -> Result<ResizedBytes, AppError> {
    if width == 0 || height == 0 {
        return Err(AppError::InvalidDimensions(width, height));
    }

    let decoded = decode_with_format(bytes)?;

    let resized = if keep_aspect {
        decoded.image.resize(width, height, FilterType::Lanczos3)
    } else {
        decoded
            .image
            .resize_exact(width, height, FilterType::Lanczos3)
    };

    let data = encode_to_png(&resized)?;

    Ok(ResizedBytes {
        width: resized.width(),
        height: resized.height(),
        data,
    })
}

/// Resultado del recorte: la región extraída con sus dimensiones finales y
/// bytes re-encodeados a PNG canónico.
#[derive(Debug)]
pub struct CroppedBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn crop_bytes(
    bytes: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<CroppedBytes, AppError> {
    if width == 0 || height == 0 {
        return Err(AppError::InvalidDimensions(width, height));
    }

    let decoded = decode_with_format(bytes)?;
    let img_w = decoded.image.width();
    let img_h = decoded.image.height();

    // `DynamicImage::crop_imm` trunca en silencio cuando la región excede la
    // imagen; validamos aquí para mantener el contrato (frontend espera
    // exactamente WxH o un error explícito). `checked_add` evita panic por
    // overflow de u32 si el frontend manda valores adversariales.
    let x_end = x.checked_add(width).ok_or(AppError::OutOfBounds {
        x,
        y,
        width,
        height,
        img_width: img_w,
        img_height: img_h,
    })?;
    let y_end = y.checked_add(height).ok_or(AppError::OutOfBounds {
        x,
        y,
        width,
        height,
        img_width: img_w,
        img_height: img_h,
    })?;
    if x_end > img_w || y_end > img_h {
        return Err(AppError::OutOfBounds {
            x,
            y,
            width,
            height,
            img_width: img_w,
            img_height: img_h,
        });
    }

    let cropped = decoded.image.crop_imm(x, y, width, height);
    let data = encode_to_png(&cropped)?;

    Ok(CroppedBytes {
        width: cropped.width(),
        height: cropped.height(),
        data,
    })
}

/// Resultado de `remove_background_bytes`: la imagen con canal alpha donde
/// antes había fondo, junto con sus dimensiones.
#[derive(Debug)]
pub struct TransparentBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn remove_background_bytes(bytes: &[u8]) -> Result<TransparentBytes, AppError> {
    let decoded = decode_with_format(bytes)?;
    let mut rgba = decoded.image.to_rgba8();

    let bg_color = sample_background_median(&rgba);
    flood_fill_from_borders(&mut rgba, bg_color, BG_TOLERANCE);

    let width = rgba.width();
    let height = rgba.height();
    let data = encode_to_png(&DynamicImage::ImageRgba8(rgba))?;

    Ok(TransparentBytes {
        width,
        height,
        data,
    })
}

fn sample_background_median(img: &RgbaImage) -> [u8; 3] {
    let w = img.width();
    let h = img.height();
    let mut rs: Vec<u8> = Vec::new();
    let mut gs: Vec<u8> = Vec::new();
    let mut bs: Vec<u8> = Vec::new();

    // Filas superior e inferior.
    for x in 0..w {
        let p = img.get_pixel(x, 0);
        rs.push(p[0]);
        gs.push(p[1]);
        bs.push(p[2]);
        if h > 1 {
            let p = img.get_pixel(x, h - 1);
            rs.push(p[0]);
            gs.push(p[1]);
            bs.push(p[2]);
        }
    }
    // Columnas izquierda y derecha sin volver a contar las esquinas.
    if h > 2 {
        for y in 1..h - 1 {
            let p = img.get_pixel(0, y);
            rs.push(p[0]);
            gs.push(p[1]);
            bs.push(p[2]);
            if w > 1 {
                let p = img.get_pixel(w - 1, y);
                rs.push(p[0]);
                gs.push(p[1]);
                bs.push(p[2]);
            }
        }
    }

    [median(&mut rs), median(&mut gs), median(&mut bs)]
}

fn median(values: &mut [u8]) -> u8 {
    values.sort_unstable();
    values[values.len() / 2]
}

struct FloodCtx<'a> {
    img: &'a RgbaImage,
    w: u32,
    bg: [u8; 3],
    tolerance: u8,
}

fn flood_fill_from_borders(img: &mut RgbaImage, bg: [u8; 3], tolerance: u8) {
    let w = img.width();
    let h = img.height();
    let total = (w as usize) * (h as usize);
    let mut visited: Vec<bool> = vec![false; total];
    let mut queue: VecDeque<(u32, u32)> = VecDeque::new();

    // Sembrar perímetro: enqueue de los píxeles del borde cuya distancia al
    // color de fondo está dentro de la tolerancia.
    {
        let ctx = FloodCtx {
            img,
            w,
            bg,
            tolerance,
        };
        for x in 0..w {
            try_seed(&ctx, x, 0, &mut visited, &mut queue);
            if h > 1 {
                try_seed(&ctx, x, h - 1, &mut visited, &mut queue);
            }
        }
        if h > 2 {
            for y in 1..h - 1 {
                try_seed(&ctx, 0, y, &mut visited, &mut queue);
                if w > 1 {
                    try_seed(&ctx, w - 1, y, &mut visited, &mut queue);
                }
            }
        }
    }

    while let Some((x, y)) = queue.pop_front() {
        // Setear alpha=0 al sacar de la cola, preservando RGB.
        img.get_pixel_mut(x, y)[3] = 0;

        // 4-vecindad.
        let ctx = FloodCtx {
            img,
            w,
            bg,
            tolerance,
        };
        if y > 0 {
            try_seed(&ctx, x, y - 1, &mut visited, &mut queue);
        }
        if y + 1 < h {
            try_seed(&ctx, x, y + 1, &mut visited, &mut queue);
        }
        if x > 0 {
            try_seed(&ctx, x - 1, y, &mut visited, &mut queue);
        }
        if x + 1 < w {
            try_seed(&ctx, x + 1, y, &mut visited, &mut queue);
        }
    }
}

fn try_seed(
    ctx: &FloodCtx,
    x: u32,
    y: u32,
    visited: &mut [bool],
    queue: &mut VecDeque<(u32, u32)>,
) {
    let index = (y as usize) * (ctx.w as usize) + (x as usize);
    if visited[index] {
        return;
    }
    let p = ctx.img.get_pixel(x, y);
    if pixel_matches_background(p, ctx.bg, ctx.tolerance) {
        visited[index] = true;
        queue.push_back((x, y));
    }
}

fn pixel_matches_background(pixel: &Rgba<u8>, bg: [u8; 3], tolerance: u8) -> bool {
    let dr = pixel[0].abs_diff(bg[0]);
    let dg = pixel[1].abs_diff(bg[1]);
    let db = pixel[2].abs_diff(bg[2]);
    dr <= tolerance && dg <= tolerance && db <= tolerance
}

#[cfg(test)]
mod tests {
    use image::{ImageBuffer, Rgba};

    use super::*;

    fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
        let mut bytes = Vec::new();
        DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .expect("encode PNG fixture");
        bytes
    }

    #[test]
    fn ensure_size_within_limit_acepta_50_mib_exactos() {
        ensure_size_within_limit(MAX_IMAGE_BYTES).expect("50 MiB justos deben pasar");
    }

    #[test]
    fn ensure_size_within_limit_rechaza_50_mib_mas_uno() {
        let err = ensure_size_within_limit(MAX_IMAGE_BYTES + 1)
            .expect_err("50 MiB + 1 byte debe rechazarse");
        match err {
            AppError::ImageTooLarge(actual, max) => {
                assert_eq!(actual, MAX_IMAGE_BYTES + 1);
                assert_eq!(max, MAX_IMAGE_BYTES);
            }
            other => panic!("error inesperado: {other:?}"),
        }
    }

    #[test]
    fn decode_with_format_detecta_png() {
        let bytes = red_png_bytes(8, 4);
        let decoded = decode_with_format(&bytes).expect("decode PNG válido");
        assert_eq!(decoded.image.width(), 8);
        assert_eq!(decoded.image.height(), 4);
        assert_eq!(decoded.original_format, ImageFormat::Png);
    }

    #[test]
    fn decode_with_format_rechaza_bytes_no_imagen() {
        let bytes = b"this is not an image at all".to_vec();
        let err = decode_with_format(&bytes).expect_err("debe rechazar bytes no-imagen");
        assert!(matches!(err, AppError::UnsupportedFormat(_)));
    }

    #[test]
    fn classify_format_mapea_jpeg_a_jpg() {
        assert_eq!(classify_format(ImageFormat::Jpeg).unwrap(), "jpg");
    }

    #[test]
    fn classify_format_rechaza_gif() {
        let err = classify_format(ImageFormat::Gif).expect_err("GIF no debería estar soportado");
        assert!(matches!(err, AppError::UnsupportedFormat(_)));
    }

    #[test]
    fn encode_to_png_produce_bytes_decodificables() {
        let img = DynamicImage::ImageRgba8(ImageBuffer::from_fn(4, 4, |_, _| {
            Rgba([0u8, 128, 255, 255])
        }));
        let bytes = encode_to_png(&img).expect("encode debe funcionar");
        let decoded = image::load_from_memory(&bytes).expect("re-decode del PNG canónico");
        assert_eq!(decoded.width(), 4);
        assert_eq!(decoded.height(), 4);
    }

    #[test]
    fn resize_bytes_reduce_exacto_sin_keep_aspect() {
        let bytes = red_png_bytes(200, 100);
        let out = resize_bytes(&bytes, 100, 100, false).expect("resize exacto");
        assert_eq!(out.width, 100);
        assert_eq!(out.height, 100);
        let decoded = image::load_from_memory(&out.data).expect("PNG decodificable");
        assert_eq!(decoded.width(), 100);
        assert_eq!(decoded.height(), 100);
    }

    #[test]
    fn resize_bytes_keep_aspect_respeta_bbox() {
        let bytes = red_png_bytes(200, 100);
        let out = resize_bytes(&bytes, 100, 100, true).expect("resize keep_aspect");
        assert_eq!(out.width, 100);
        assert_eq!(out.height, 50);
    }

    #[test]
    fn resize_bytes_rechaza_ancho_cero() {
        let bytes = red_png_bytes(8, 8);
        let err = resize_bytes(&bytes, 0, 10, false).expect_err("ancho 0 debe fallar");
        assert!(matches!(err, AppError::InvalidDimensions(0, 10)));
    }

    #[test]
    fn crop_bytes_devuelve_region_pedida() {
        let bytes = red_png_bytes(64, 32);
        let out = crop_bytes(&bytes, 4, 8, 20, 16).expect("crop válido");
        assert_eq!(out.width, 20);
        assert_eq!(out.height, 16);
        let decoded = image::load_from_memory(&out.data).expect("PNG decodificable");
        assert_eq!(decoded.width(), 20);
        assert_eq!(decoded.height(), 16);
    }

    #[allow(clippy::too_many_arguments)]
    fn png_with_centered_square(
        w: u32,
        h: u32,
        bg: [u8; 4],
        sq_x: u32,
        sq_y: u32,
        sq_w: u32,
        sq_h: u32,
        obj: [u8; 4],
    ) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |x, y| {
            if x >= sq_x && x < sq_x + sq_w && y >= sq_y && y < sq_y + sq_h {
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

    #[test]
    fn remove_background_bytes_happy_path() {
        let bytes =
            png_with_centered_square(20, 20, [255, 255, 255, 255], 8, 8, 4, 4, [255, 0, 0, 255]);
        let out = remove_background_bytes(&bytes).expect("remove_background válido");
        assert_eq!(out.width, 20);
        assert_eq!(out.height, 20);
        let decoded = image::load_from_memory(&out.data)
            .expect("PNG decodificable")
            .to_rgba8();
        // Esquina = fondo blanco → alpha=0.
        assert_eq!(decoded.get_pixel(0, 0)[3], 0);
        // Centro del cuadrado = objeto rojo → alpha=255.
        assert_eq!(decoded.get_pixel(10, 10)[3], 255);
        assert_eq!(decoded.get_pixel(10, 10)[0], 255);
    }

    #[test]
    fn remove_background_bytes_rechaza_bytes_no_imagen() {
        let err = remove_background_bytes(&[0u8; 8]).expect_err("bytes no-imagen deben fallar");
        assert!(matches!(err, AppError::UnsupportedFormat(_)));
    }

    fn rgba_png_with_alpha(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(color));
        let mut bytes = Vec::new();
        DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .expect("encode PNG fixture");
        bytes
    }

    #[test]
    fn encode_with_format_png_es_lossless_y_firma_correcta() {
        let bytes = red_png_bytes(8, 8);
        let out =
            encode_with_format(&bytes, ExportFormat::Png, None).expect("PNG encode debe pasar");
        assert_eq!(
            &out[..8],
            &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
        );
        let decoded = image::load_from_memory(&out).expect("PNG decodificable");
        assert_eq!(decoded.width(), 8);
        assert_eq!(decoded.height(), 8);
    }

    #[test]
    fn encode_with_format_jpeg_q80_firma_jpg() {
        let bytes = red_png_bytes(16, 16);
        let out = encode_with_format(&bytes, ExportFormat::Jpeg, Some(80))
            .expect("JPG encode debe pasar");
        assert_eq!(&out[..3], &[0xFF, 0xD8, 0xFF]);
        let decoded = image::load_from_memory(&out).expect("JPG decodificable");
        assert_eq!(decoded.width(), 16);
        assert_eq!(decoded.height(), 16);
    }

    #[test]
    fn encode_with_format_webp_q75_firma_riff_webp() {
        let bytes = red_png_bytes(16, 16);
        let out = encode_with_format(&bytes, ExportFormat::WebP, Some(75))
            .expect("WebP encode debe pasar");
        assert!(out.len() > 12, "WebP debe tener al menos 12 bytes");
        assert_eq!(&out[0..4], b"RIFF");
        assert_eq!(&out[8..12], b"WEBP");
    }

    #[test]
    fn encode_with_format_jpeg_compone_alpha_sobre_blanco() {
        let bytes = rgba_png_with_alpha(4, 4, [255, 0, 0, 0]);
        let out = encode_with_format(&bytes, ExportFormat::Jpeg, Some(95))
            .expect("JPG encode con alpha=0 debe pasar");
        let decoded = image::load_from_memory(&out)
            .expect("JPG decodificable")
            .to_rgb8();
        let p = decoded.get_pixel(0, 0);
        // alpha=0 → blanco puro (con pérdida JPG tolerable).
        assert!(p[0] >= 240, "R debe ser ~255 (blanco): {}", p[0]);
        assert!(p[1] >= 240, "G debe ser ~255 (blanco): {}", p[1]);
        assert!(p[2] >= 240, "B debe ser ~255 (blanco): {}", p[2]);
    }
}
