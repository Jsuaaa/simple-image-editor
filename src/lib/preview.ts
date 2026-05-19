export interface RenderedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const EMPTY_RECT: RenderedRect = { x: 0, y: 0, width: 0, height: 0 };

export function computeFitRect(
  canvasW: number,
  canvasH: number,
  imgW: number,
  imgH: number,
): RenderedRect {
  if (canvasW <= 0 || canvasH <= 0 || imgW <= 0 || imgH <= 0) {
    return { ...EMPTY_RECT };
  }
  const scale = Math.min(canvasW / imgW, canvasH / imgH, 1);
  const width = Math.round(imgW * scale);
  const height = Math.round(imgH * scale);
  const x = Math.round((canvasW - width) / 2);
  const y = Math.round((canvasH - height) / 2);
  return { x, y, width, height };
}

export function renderPreview(
  canvas: HTMLCanvasElement,
  imageData: ImageData,
): RenderedRect {
  const canvasW = canvas.width;
  const canvasH = canvas.height;
  const rect = computeFitRect(canvasW, canvasH, imageData.width, imageData.height);
  if (rect.width === 0 || rect.height === 0) return rect;

  const ctx = canvas.getContext("2d");
  if (!ctx) return rect;
  ctx.clearRect(0, 0, canvasW, canvasH);

  // putImageData no escala (MDN); por eso usamos un canvas desconectado
  // como buffer intermedio y luego drawImage para aplicar el escalado.
  const intermediate = document.createElement("canvas");
  intermediate.width = imageData.width;
  intermediate.height = imageData.height;
  const interCtx = intermediate.getContext("2d");
  if (!interCtx) return rect;
  interCtx.putImageData(imageData, 0, 0);
  ctx.drawImage(intermediate, rect.x, rect.y, rect.width, rect.height);
  return rect;
}
