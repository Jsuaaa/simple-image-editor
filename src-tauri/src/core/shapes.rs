//! Geometría y aplicación de máscaras con forma sobre buffers de imagen.

use image::{DynamicImage, RgbaImage};
use serde::Deserialize;

use crate::core::pixels::{decode_with_format, encode_to_png};
use crate::error::AppError;

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CircleParams {
    pub cx: Option<i32>,
    pub cy: Option<i32>,
    pub radius: Option<u32>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EllipseParams {
    pub cx: Option<i32>,
    pub cy: Option<i32>,
    pub rx: Option<u32>,
    pub ry: Option<u32>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TriangleParams {
    pub vertices: Option<[[i32; 2]; 3]>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RoundedRectParams {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub radius: Option<u32>,
}

#[derive(Debug)]
pub struct ResolvedCircle {
    pub cx: i32,
    pub cy: i32,
    pub radius: u32,
}

#[derive(Debug)]
pub struct ResolvedEllipse {
    pub cx: i32,
    pub cy: i32,
    pub rx: u32,
    pub ry: u32,
}

#[derive(Debug)]
pub struct ResolvedTriangle {
    pub v: [[i32; 2]; 3],
}

#[derive(Debug)]
pub struct ResolvedRoundedRect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    pub r: u32,
}

impl CircleParams {
    pub fn resolve(self, w: u32, h: u32) -> ResolvedCircle {
        let cx = self.cx.unwrap_or((w / 2) as i32);
        let cy = self.cy.unwrap_or((h / 2) as i32);
        let radius = self.radius.unwrap_or(w.min(h) / 2);
        ResolvedCircle { cx, cy, radius }
    }
}

impl EllipseParams {
    pub fn resolve(self, w: u32, h: u32) -> ResolvedEllipse {
        let cx = self.cx.unwrap_or((w / 2) as i32);
        let cy = self.cy.unwrap_or((h / 2) as i32);
        let rx = self.rx.unwrap_or(w / 2);
        let ry = self.ry.unwrap_or(h / 2);
        ResolvedEllipse { cx, cy, rx, ry }
    }
}

impl TriangleParams {
    pub fn resolve(self, w: u32, h: u32) -> ResolvedTriangle {
        let v = self.vertices.unwrap_or_else(|| {
            let half_w = (w / 2) as i32;
            let last_x = w.saturating_sub(1) as i32;
            let last_y = h.saturating_sub(1) as i32;
            [[half_w, 0], [0, last_y], [last_x, last_y]]
        });
        ResolvedTriangle { v }
    }
}

impl RoundedRectParams {
    pub fn resolve(self, w: u32, h: u32) -> ResolvedRoundedRect {
        let x = self.x.unwrap_or(0);
        let y = self.y.unwrap_or(0);
        let rect_w = self.width.unwrap_or(w);
        let rect_h = self.height.unwrap_or(h);
        let radius = self.radius.unwrap_or(w.min(h) / 10);
        ResolvedRoundedRect {
            x,
            y,
            w: rect_w,
            h: rect_h,
            r: radius,
        }
    }
}

pub fn in_circle(px: i32, py: i32, cx: i32, cy: i32, r: u32) -> bool {
    let dx = (px - cx) as i64;
    let dy = (py - cy) as i64;
    let r = r as i64;
    dx * dx + dy * dy <= r * r
}

pub fn in_ellipse(px: i32, py: i32, cx: i32, cy: i32, rx: u32, ry: u32) -> bool {
    if rx == 0 || ry == 0 {
        return false;
    }
    let dx = (px - cx) as f64 / rx as f64;
    let dy = (py - cy) as f64 / ry as f64;
    dx * dx + dy * dy <= 1.0
}

fn cross(p: [i32; 2], a: [i32; 2], b: [i32; 2]) -> i64 {
    (p[0] - b[0]) as i64 * (a[1] - b[1]) as i64 - (a[0] - b[0]) as i64 * (p[1] - b[1]) as i64
}

pub fn in_triangle(p: [i32; 2], v: [[i32; 2]; 3]) -> bool {
    let d1 = cross(p, v[0], v[1]);
    let d2 = cross(p, v[1], v[2]);
    let d3 = cross(p, v[2], v[0]);
    let has_neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    let has_pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
    !(has_neg && has_pos)
}

pub fn in_rounded_rect(px: i32, py: i32, x: i32, y: i32, w: u32, h: u32, radius: u32) -> bool {
    let x_end = x + w as i32;
    let y_end = y + h as i32;
    if px < x || px >= x_end || py < y || py >= y_end {
        return false;
    }

    let r = radius.min(w / 2).min(h / 2) as i32;
    if r == 0 {
        return true;
    }

    // El "centro virtual" del cuarto de círculo se ancla al píxel discreto más
    // interior de cada esquina. Las coordenadas son inclusivas en (x, y) y
    // exclusivas en (x_end, y_end); por eso el -1 al rebajar desde el límite.
    let cx = if px < x + r {
        x + r
    } else if px >= x_end - r {
        x_end - 1 - r
    } else {
        px
    };
    let cy = if py < y + r {
        y + r
    } else if py >= y_end - r {
        y_end - 1 - r
    } else {
        py
    };

    let dx = (px - cx) as i64;
    let dy = (py - cy) as i64;
    let r = r as i64;
    dx * dx + dy * dy <= r * r
}

#[derive(Debug)]
pub struct MaskedBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

fn apply_mask<F: Fn(i32, i32) -> bool>(rgba: &mut RgbaImage, is_inside: F) {
    let w = rgba.width();
    let h = rgba.height();
    for y in 0..h {
        for x in 0..w {
            if !is_inside(x as i32, y as i32) {
                rgba.get_pixel_mut(x, y)[3] = 0;
            }
        }
    }
}

pub fn apply_shape_mask_bytes(
    bytes: &[u8],
    shape: &str,
    params: serde_json::Value,
) -> Result<MaskedBytes, AppError> {
    let decoded = decode_with_format(bytes)?;
    let mut rgba = decoded.image.to_rgba8();
    let w = rgba.width();
    let h = rgba.height();

    match shape {
        "circle" => {
            let parsed: CircleParams = serde_json::from_value(params)
                .map_err(|e| AppError::InvalidParams(e.to_string()))?;
            let r = parsed.resolve(w, h);
            if r.radius == 0 {
                return Err(AppError::InvalidParams("radio debe ser > 0".into()));
            }
            apply_mask(&mut rgba, |x, y| in_circle(x, y, r.cx, r.cy, r.radius));
        }
        "ellipse" => {
            let parsed: EllipseParams = serde_json::from_value(params)
                .map_err(|e| AppError::InvalidParams(e.to_string()))?;
            let r = parsed.resolve(w, h);
            if r.rx == 0 || r.ry == 0 {
                return Err(AppError::InvalidParams("radios deben ser > 0".into()));
            }
            apply_mask(&mut rgba, |x, y| in_ellipse(x, y, r.cx, r.cy, r.rx, r.ry));
        }
        "triangle" => {
            let parsed: TriangleParams = serde_json::from_value(params)
                .map_err(|e| AppError::InvalidParams(e.to_string()))?;
            let r = parsed.resolve(w, h);
            apply_mask(&mut rgba, |x, y| in_triangle([x, y], r.v));
        }
        "rounded_rect" => {
            let parsed: RoundedRectParams = serde_json::from_value(params)
                .map_err(|e| AppError::InvalidParams(e.to_string()))?;
            let r = parsed.resolve(w, h);
            if r.w == 0 || r.h == 0 {
                return Err(AppError::InvalidParams("dimensiones deben ser > 0".into()));
            }
            apply_mask(&mut rgba, |x, y| {
                in_rounded_rect(x, y, r.x, r.y, r.w, r.h, r.r)
            });
        }
        other => return Err(AppError::InvalidShape(other.to_string())),
    }

    let data = encode_to_png(&DynamicImage::ImageRgba8(rgba))?;
    Ok(MaskedBytes {
        width: w,
        height: h,
        data,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_circle_centro_dentro() {
        assert!(in_circle(50, 50, 50, 50, 10));
    }

    #[test]
    fn in_circle_radio_cero_solo_centro() {
        assert!(in_circle(50, 50, 50, 50, 0));
        assert!(!in_circle(51, 50, 50, 50, 0));
    }

    #[test]
    fn in_circle_borde_inclusivo() {
        assert!(in_circle(60, 50, 50, 50, 10));
        assert!(!in_circle(61, 50, 50, 50, 10));
    }

    #[test]
    fn in_ellipse_ejes_principales() {
        assert!(in_ellipse(100, 50, 100, 50, 80, 40));
        assert!(in_ellipse(180, 50, 100, 50, 80, 40));
        assert!(!in_ellipse(181, 50, 100, 50, 80, 40));
        assert!(in_ellipse(100, 90, 100, 50, 80, 40));
        assert!(!in_ellipse(100, 91, 100, 50, 80, 40));
    }

    #[test]
    fn in_ellipse_radios_cero_es_fuera() {
        assert!(!in_ellipse(0, 0, 0, 0, 0, 5));
        assert!(!in_ellipse(0, 0, 0, 0, 5, 0));
    }

    #[test]
    fn in_triangle_dentro_y_fuera() {
        let v = [[0, 0], [10, 0], [5, 10]];
        assert!(in_triangle([5, 1], v));
        assert!(!in_triangle([0, 9], v));
    }

    #[test]
    fn in_triangle_en_borde() {
        let v = [[0, 0], [10, 0], [5, 10]];
        assert!(in_triangle([0, 0], v));
        assert!(in_triangle([5, 0], v));
    }

    #[test]
    fn in_triangle_degenerado_no_panica() {
        // 3 puntos colineales — los tres cross products son 0, la función
        // devuelve true para todos los puntos en la línea (sin panic).
        let v = [[0, 0], [5, 0], [10, 0]];
        assert!(in_triangle([3, 0], v));
    }

    #[test]
    fn in_rounded_rect_radius_cero_equivale_a_rect() {
        assert!(in_rounded_rect(0, 0, 0, 0, 10, 10, 0));
        assert!(in_rounded_rect(9, 9, 0, 0, 10, 10, 0));
        assert!(!in_rounded_rect(10, 0, 0, 0, 10, 10, 0));
    }

    #[test]
    fn in_rounded_rect_radius_clamp_no_panica() {
        // radius > min(w,h)/2 se clampea internamente: equivale a un círculo
        // inscrito en el rect.
        assert!(in_rounded_rect(5, 5, 0, 0, 10, 10, 9999));
        assert!(!in_rounded_rect(0, 0, 0, 0, 10, 10, 9999));
    }
}
