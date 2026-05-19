import { describe, expect, it } from "vitest";

import { inferExportFormat, isAlreadyExistsError } from "../lib/export";

describe("inferExportFormat", () => {
  it("infiere png para .png", () => {
    expect(inferExportFormat("/tmp/out.png")).toBe("png");
  });

  it("infiere jpg para .jpg y .jpeg", () => {
    expect(inferExportFormat("/tmp/out.jpg")).toBe("jpg");
    expect(inferExportFormat("/tmp/out.jpeg")).toBe("jpg");
  });

  it("infiere webp para .webp", () => {
    expect(inferExportFormat("/tmp/out.webp")).toBe("webp");
  });

  it("es case-insensitive sobre la extensión", () => {
    expect(inferExportFormat("/tmp/OUT.PNG")).toBe("png");
    expect(inferExportFormat("/tmp/Out.JPEG")).toBe("jpg");
    expect(inferExportFormat("/tmp/out.WebP")).toBe("webp");
  });

  it("devuelve null para extensiones no soportadas", () => {
    expect(inferExportFormat("/tmp/out.bmp")).toBeNull();
    expect(inferExportFormat("/tmp/out.gif")).toBeNull();
    expect(inferExportFormat("/tmp/out")).toBeNull();
  });
});

describe("isAlreadyExistsError", () => {
  it("detecta el variant FileAlreadyExists serializado como objeto", () => {
    expect(isAlreadyExistsError({ FileAlreadyExists: "/tmp/out.png" })).toBe(true);
  });

  it("detecta el mensaje en español como string", () => {
    expect(isAlreadyExistsError("el archivo ya existe: /tmp/out.png")).toBe(true);
  });

  it("detecta Error con .toString() conteniendo 'ya existe'", () => {
    const err = new Error("el archivo ya existe: foo");
    expect(isAlreadyExistsError(err)).toBe(true);
  });

  it("descarta errores que no son 'ya existe'", () => {
    expect(isAlreadyExistsError("formato no soportado: bmp")).toBe(false);
    expect(isAlreadyExistsError({ Io: "permission denied" })).toBe(false);
    expect(isAlreadyExistsError(null)).toBe(false);
    expect(isAlreadyExistsError(undefined)).toBe(false);
  });
});
