// jsdom 25.x no expone `ImageData` como global; los tests que fabrican
// fixtures (`new ImageData(...)`) lo necesitan. Polyfill minimal sin
// pretender soporte completo de ColorSpace ni de getTransform; basta con
// la firma usada por `src/lib/preview.ts` y los tests.
if (typeof globalThis.ImageData === "undefined") {
  class ImageDataPolyfill {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    readonly colorSpace: PredefinedColorSpace = "srgb";

    constructor(
      dataOrWidth: Uint8ClampedArray | number,
      widthOrHeight: number,
      height?: number,
    ) {
      if (typeof dataOrWidth === "number") {
        this.width = dataOrWidth;
        this.height = widthOrHeight;
        this.data = new Uint8ClampedArray(this.width * this.height * 4);
      } else {
        this.data = dataOrWidth;
        this.width = widthOrHeight;
        this.height =
          height ?? Math.floor(dataOrWidth.length / 4 / widthOrHeight);
      }
    }
  }

  (globalThis as unknown as { ImageData: typeof ImageData }).ImageData =
    ImageDataPolyfill as unknown as typeof ImageData;
}

// jsdom 25.x no implementa `HTMLDialogElement.prototype.{show,showModal,close}`
// (issue jsdom#3294). Sin estos métodos, montar `<dialog>` y simular
// modales en los tests dispara TypeError. Polyfill mínimo: alternar
// `open` y emitir el evento `close` que escucha el componente.
if (typeof HTMLDialogElement !== "undefined") {
  if (typeof HTMLDialogElement.prototype.show !== "function") {
    HTMLDialogElement.prototype.show = function show(this: HTMLDialogElement) {
      this.open = true;
    };
  }
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    HTMLDialogElement.prototype.showModal = function showModal(
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    HTMLDialogElement.prototype.close = function close(
      this: HTMLDialogElement,
    ) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  }
}

import "@testing-library/jest-dom/vitest";
