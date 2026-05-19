import type { RenderedRect } from "./preview";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function toCanvasCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  rect: DOMRect,
): Point {
  if (rect.width === 0 || rect.height === 0) {
    return { x: 0, y: 0 };
  }
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

export function canvasToImage(
  point: Point,
  rendered: RenderedRect,
  imgW: number,
  imgH: number,
): Point {
  if (rendered.width === 0 || rendered.height === 0) {
    return { x: 0, y: 0 };
  }
  const fx = (point.x - rendered.x) / rendered.width;
  const fy = (point.y - rendered.y) / rendered.height;
  return {
    x: Math.round(fx * imgW),
    y: Math.round(fy * imgH),
  };
}

export function normalizeRect(start: Point, current: Point): Rect {
  const x = Math.min(start.x, current.x);
  const y = Math.min(start.y, current.y);
  const width = Math.abs(current.x - start.x);
  const height = Math.abs(current.y - start.y);
  return { x, y, width, height };
}

export function clampRectToImage(rect: Rect, imgW: number, imgH: number): Rect {
  const x = Math.max(0, Math.min(rect.x, imgW));
  const y = Math.max(0, Math.min(rect.y, imgH));
  const xEnd = Math.max(0, Math.min(rect.x + rect.width, imgW));
  const yEnd = Math.max(0, Math.min(rect.y + rect.height, imgH));
  return {
    x,
    y,
    width: Math.max(0, xEnd - x),
    height: Math.max(0, yEnd - y),
  };
}
