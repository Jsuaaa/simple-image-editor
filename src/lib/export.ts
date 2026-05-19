import type { ExportFormat } from "./types";

export function inferExportFormat(path: string): ExportFormat | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".webp")) return "webp";
  return null;
}

export function isAlreadyExistsError(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "FileAlreadyExists" in err) {
    return true;
  }
  return String(err).includes("ya existe");
}
