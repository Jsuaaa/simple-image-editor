import { invoke } from "@tauri-apps/api/core";

import type {
  CroppedImage,
  ExportFormat,
  ExportInfo,
  LoadedImage,
  MaskedImage,
  ResizedImage,
  ShapeKind,
  ShapeParams,
  SupportedImageFormat,
  TransparentImage,
} from "./types";

// Tauri 2.x serializa `Vec<u8>` vía `serde_json`, lo que entrega un
// `Array<number>` al WebView (no un `Uint8Array`). El resto del frontend
// asume bytes binarios (Blob, ArrayBuffer), por lo que normalizamos aquí
// el campo `data` justo después del IPC. El paso es idempotente: si Tauri
// pasara a entregar `Uint8Array` directamente, esta función lo deja igual.
function asBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new TypeError("El backend devolvió `data` con un tipo inesperado");
}

interface RawLoadedImage {
  width: number;
  height: number;
  format: SupportedImageFormat;
  data: unknown;
}

interface RawPngImage {
  width: number;
  height: number;
  format: "png";
  data: unknown;
}

export async function loadImage(path: string): Promise<LoadedImage> {
  const raw = await invoke<RawLoadedImage>("load_image", { path });
  return {
    width: raw.width,
    height: raw.height,
    format: raw.format,
    data: asBytes(raw.data),
  };
}

export async function resizeImage(
  data: Uint8Array,
  width: number,
  height: number,
  keepAspect: boolean,
): Promise<ResizedImage> {
  const raw = await invoke<RawPngImage>("resize_image", { data, width, height, keepAspect });
  return {
    width: raw.width,
    height: raw.height,
    format: "png",
    data: asBytes(raw.data),
  };
}

export async function cropImage(
  data: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
): Promise<CroppedImage> {
  const raw = await invoke<RawPngImage>("crop_image", { data, x, y, width, height });
  return {
    width: raw.width,
    height: raw.height,
    format: "png",
    data: asBytes(raw.data),
  };
}

export async function removeBackground(data: Uint8Array): Promise<TransparentImage> {
  const raw = await invoke<RawPngImage>("remove_background", { data });
  return {
    width: raw.width,
    height: raw.height,
    format: "png",
    data: asBytes(raw.data),
  };
}

export async function applyShapeMask(
  data: Uint8Array,
  shape: ShapeKind,
  params: ShapeParams,
): Promise<MaskedImage> {
  const raw = await invoke<RawPngImage>("apply_shape_mask", { data, shape, params });
  return {
    width: raw.width,
    height: raw.height,
    format: "png",
    data: asBytes(raw.data),
  };
}

export async function exportImage(
  data: Uint8Array,
  format: ExportFormat,
  quality: number | undefined,
  path: string,
  force?: boolean,
): Promise<ExportInfo> {
  return invoke<ExportInfo>("export_image", { data, format, quality, path, force });
}
