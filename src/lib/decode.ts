// Esta función usa `createImageBitmap` y `OffscreenCanvas`, APIs que jsdom
// no implementa; queda fuera de los tests unitarios y se valida en el smoke
// test manual sobre el WebView real de Tauri.
export async function decodePngToImageData(bytes: Uint8Array): Promise<ImageData> {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    const off = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = off.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context no disponible");
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}
