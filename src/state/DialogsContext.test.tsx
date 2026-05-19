import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import type { ResizeDialogResult } from "../lib/types";
import { DialogsProvider, useDialogs } from "./DialogsContext";

function Wrapper({ children }: { children: ReactNode }) {
  return <DialogsProvider>{children}</DialogsProvider>;
}

interface HarnessRef {
  triggerResize: () => Promise<ResizeDialogResult | null>;
  triggerSpinner: (label: string, resolveDelayed: () => void) => Promise<string>;
}

function Harness({ onReady }: { onReady: (ref: HarnessRef) => void }) {
  const dialogs = useDialogs();
  const readyRef = useRef(false);
  if (!readyRef.current) {
    readyRef.current = true;
    onReady({
      triggerResize: () => dialogs.openResize({ width: 100, height: 50 }),
      triggerSpinner: (label, resolveDelayed) =>
        dialogs.withSpinner(label, async () => {
          await new Promise<void>((res) => {
            // Permitimos al test inspeccionar el DOM antes de resolver.
            resolveDelayed = resolveDelayed;
            setTimeout(() => {
              resolveDelayed();
              res();
            }, 10);
          });
          return "done";
        }),
    });
  }
  return null;
}

describe("DialogsContext", () => {
  it("openResize resuelve con el resultado al confirmar", async () => {
    const user = userEvent.setup();
    let api: HarnessRef | null = null;
    render(
      <Wrapper>
        <Harness onReady={(r) => (api = r)} />
      </Wrapper>,
    );
    expect(api).not.toBeNull();

    let resultPromise: Promise<ResizeDialogResult | null> | null = null;
    act(() => {
      resultPromise = api!.triggerResize();
    });

    // Espera a que aparezca el diálogo
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /aceptar/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    const result = await resultPromise!;
    expect(result).not.toBeNull();
    expect(result!.width).toBe(100);
    expect(result!.height).toBe(50);
    expect(result!.keepAspect).toBe(true);
  });

  it("openResize resuelve null al cancelar", async () => {
    const user = userEvent.setup();
    let api: HarnessRef | null = null;
    render(
      <Wrapper>
        <Harness onReady={(r) => (api = r)} />
      </Wrapper>,
    );

    let resultPromise: Promise<ResizeDialogResult | null> | null = null;
    act(() => {
      resultPromise = api!.triggerResize();
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /cancelar/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    const result = await resultPromise!;
    expect(result).toBeNull();
  });

  it("withSpinner muestra el spinner mientras la promesa corre y lo oculta al terminar", async () => {
    let api: HarnessRef | null = null;
    render(
      <Wrapper>
        <Harness onReady={(r) => (api = r)} />
      </Wrapper>,
    );

    let donePromise: Promise<string> | null = null;
    act(() => {
      donePromise = api!.triggerSpinner("Procesando test…", () => undefined);
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Procesando test…");
    });

    const result = await donePromise!;
    expect(result).toBe("done");

    await waitFor(() => {
      expect(screen.queryByRole("status")).toBeNull();
    });
  });

  it("useDialogs fuera del provider lanza", () => {
    function Bad() {
      useDialogs();
      return null;
    }
    const prev = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Bad />)).toThrow(/DialogsProvider/i);
    } finally {
      console.error = prev;
    }
  });
});
