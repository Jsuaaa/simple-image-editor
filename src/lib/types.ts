export type SupportedImageFormat = "png" | "jpg" | "webp";

export interface LoadedImage {
  width: number;
  height: number;
  format: SupportedImageFormat;
  data: Uint8Array;
}

export interface ResizedImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

export interface CroppedImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

export interface TransparentImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

export interface MaskedImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

export type ShapeKind = "circle" | "ellipse" | "triangle" | "rounded_rect";

export interface CircleShapeParams {
  cx?: number;
  cy?: number;
  radius?: number;
}

export interface EllipseShapeParams {
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
}

export interface TriangleShapeParams {
  vertices?: [[number, number], [number, number], [number, number]];
}

export interface RoundedRectShapeParams {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
}

export type ShapeParams =
  | CircleShapeParams
  | EllipseShapeParams
  | TriangleShapeParams
  | RoundedRectShapeParams;

export type ShapeChoice =
  | { shape: "circle"; params: CircleShapeParams }
  | { shape: "ellipse"; params: EllipseShapeParams }
  | { shape: "triangle"; params: TriangleShapeParams }
  | { shape: "rounded_rect"; params: RoundedRectShapeParams };

export type ExportFormat = "png" | "jpg" | "jpeg" | "webp";

export interface ExportInfo {
  path: string;
  bytesWritten: number;
}

export interface ResizeDialogResult {
  width: number;
  height: number;
  keepAspect: boolean;
}

export interface ExportResult {
  format: ExportFormat;
  quality?: number;
}
