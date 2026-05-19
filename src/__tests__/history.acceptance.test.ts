import { describe, expect, it } from "vitest";

import { DEFAULT_HISTORY_LIMIT, HistoryStack } from "../lib/history";

describe("HistoryStack — acceptance feature #10 undo_redo", () => {
  describe("criterio: push inicial y current/canUndo/canRedo", () => {
    it("stack vacío reporta null/false en todos los accesores", () => {
      const h = new HistoryStack<string>();
      expect(h.current()).toBeNull();
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(false);
      expect(h.size()).toBe(0);
    });

    it("tras un único push, current es ese valor y no se puede undo ni redo", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      expect(h.current()).toBe("a");
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(false);
      expect(h.size()).toBe(1);
    });
  });

  describe("criterio: push múltiple + undo", () => {
    it("tres push deja cursor en el último, canUndo true, canRedo false, size 3", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      expect(h.current()).toBe("c");
      expect(h.canUndo()).toBe(true);
      expect(h.canRedo()).toBe(false);
      expect(h.size()).toBe(3);
    });

    it("primer undo retorna el snapshot anterior y habilita redo", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      const result = h.undo();
      expect(result).toBe("b");
      expect(h.current()).toBe("b");
      expect(h.canUndo()).toBe(true);
      expect(h.canRedo()).toBe(true);
    });

    it("segundo undo retorna el primer valor; canUndo se vuelve false en cursor=0", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      const result = h.undo();
      expect(result).toBe("a");
      expect(h.current()).toBe("a");
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(true);
    });
  });

  describe("criterio: undo más allá del inicio", () => {
    it("undo en cursor=0 devuelve null y no muta el estado", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.undo();
      expect(h.current()).toBe("a");
      expect(h.canUndo()).toBe(false);

      const result = h.undo();
      expect(result).toBeNull();
      expect(h.current()).toBe("a");
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(true);
      expect(h.size()).toBe(3);
    });

    it("llamar undo dos veces más allá del inicio sigue devolviendo null sin mutar", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.undo();
      expect(h.undo()).toBeNull();
      expect(h.undo()).toBeNull();
      expect(h.current()).toBe("a");
      expect(h.canRedo()).toBe(true);
      expect(h.size()).toBe(2);
    });

    it("undo en stack vacío devuelve null sin lanzar", () => {
      const h = new HistoryStack<string>();
      expect(h.undo()).toBeNull();
      expect(h.current()).toBeNull();
      expect(h.size()).toBe(0);
    });
  });

  describe("criterio: redo simple", () => {
    it("desde cursor en el primer elemento, redo avanza al siguiente snapshot", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.undo();
      expect(h.current()).toBe("a");

      const r1 = h.redo();
      expect(r1).toBe("b");
      expect(h.current()).toBe("b");
      expect(h.canUndo()).toBe(true);
      expect(h.canRedo()).toBe(true);

      const r2 = h.redo();
      expect(r2).toBe("c");
      expect(h.current()).toBe("c");
      expect(h.canRedo()).toBe(false);
    });
  });

  describe("criterio: redo más allá del final", () => {
    it("redo en el último elemento devuelve null y no muta", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      expect(h.current()).toBe("c");
      expect(h.canRedo()).toBe(false);

      const result = h.redo();
      expect(result).toBeNull();
      expect(h.current()).toBe("c");
      expect(h.canRedo()).toBe(false);
      expect(h.canUndo()).toBe(true);
      expect(h.size()).toBe(3);
    });

    it("varias llamadas a redo en el último elemento siempre devuelven null sin mutar", () => {
      const h = new HistoryStack<string>();
      h.push("x");
      expect(h.redo()).toBeNull();
      expect(h.redo()).toBeNull();
      expect(h.current()).toBe("x");
      expect(h.size()).toBe(1);
    });
  });

  describe("criterio: invalidación tras nueva op", () => {
    it("push después de undo descarta el redo posterior", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      expect(h.current()).toBe("b");

      h.push("d");
      expect(h.current()).toBe("d");
      expect(h.canRedo()).toBe(false);
      expect(h.size()).toBe(3);
    });

    it("la cola descartada queda inaccesible: redo tras invalidación devuelve null", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.undo();
      h.push("z");
      expect(h.current()).toBe("z");
      expect(h.canRedo()).toBe(false);
      expect(h.redo()).toBeNull();
      expect(h.size()).toBe(2);
    });

    it("tras invalidación el undo recorre solo la historia conservada", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.push("d");
      expect(h.undo()).toBe("b");
      expect(h.undo()).toBe("a");
      expect(h.undo()).toBeNull();
    });
  });

  describe("criterio: límite N=20", () => {
    it("DEFAULT_HISTORY_LIMIT es 20", () => {
      expect(DEFAULT_HISTORY_LIMIT).toBe(20);
    });

    it("tras 25 pushes con limit=20, size queda en 20 y current es el último valor", () => {
      const h = new HistoryStack<number>(20);
      for (let i = 1; i <= 25; i += 1) {
        h.push(i);
      }
      expect(h.size()).toBe(20);
      expect(h.current()).toBe(25);
      expect(h.canRedo()).toBe(false);
    });

    it("19 undos consecutivos llegan al valor 6 (los primeros 5 se descartaron)", () => {
      const h = new HistoryStack<number>(20);
      for (let i = 1; i <= 25; i += 1) {
        h.push(i);
      }
      let last: number | null = null;
      for (let i = 0; i < 19; i += 1) {
        last = h.undo();
      }
      expect(last).toBe(6);
      expect(h.current()).toBe(6);
      expect(h.canUndo()).toBe(false);
      expect(h.undo()).toBeNull();
    });

    it("con limit=3, push 1..4 descarta el más antiguo y cursor apunta al último", () => {
      const h = new HistoryStack<number>(3);
      h.push(1);
      h.push(2);
      h.push(3);
      h.push(4);
      expect(h.size()).toBe(3);
      expect(h.current()).toBe(4);
      expect(h.canRedo()).toBe(false);
    });

    it("con limit=3 tras shift, undo recorre solo los valores conservados", () => {
      const h = new HistoryStack<number>(3);
      h.push(1);
      h.push(2);
      h.push(3);
      h.push(4);
      expect(h.undo()).toBe(3);
      expect(h.undo()).toBe(2);
      expect(h.undo()).toBeNull();
      expect(h.current()).toBe(2);
    });
  });

  describe("clear()", () => {
    it("tras varios push y un undo, clear deja el stack en estado inicial", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.clear();
      expect(h.current()).toBeNull();
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(false);
      expect(h.size()).toBe(0);
    });

    it("se puede pushear de nuevo tras clear y los pushes anteriores no reaparecen", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.clear();
      h.push("x");
      expect(h.current()).toBe("x");
      expect(h.size()).toBe(1);
      expect(h.canUndo()).toBe(false);
      expect(h.canRedo()).toBe(false);
    });
  });

  describe("propiedades de invariantes", () => {
    it("push tras undo extremo (que devuelve null) sigue añadiendo al final", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      const undoResult = h.undo();
      expect(undoResult).toBeNull();
      h.push("b");
      expect(h.current()).toBe("b");
      expect(h.size()).toBe(2);
      expect(h.canUndo()).toBe(true);
      expect(h.undo()).toBe("a");
    });

    it("push + undo + redo restablece el estado simétricamente", () => {
      const h = new HistoryStack<string>();
      h.push("seed");
      h.push("x");
      const before = { current: h.current(), size: h.size(), canUndo: h.canUndo(), canRedo: h.canRedo() };
      h.undo();
      h.redo();
      expect({
        current: h.current(),
        size: h.size(),
        canUndo: h.canUndo(),
        canRedo: h.canRedo(),
      }).toEqual(before);
    });

    it("size() es siempre la longitud del stack interno (incluye slots accesibles por redo)", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      expect(h.size()).toBe(3);
      h.undo();
      expect(h.size()).toBe(3);
      h.undo();
      expect(h.size()).toBe(3);
      h.redo();
      expect(h.size()).toBe(3);
    });

    it("size() baja a cursor+1 tras invalidación por push", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.push("d");
      h.undo();
      h.undo();
      expect(h.current()).toBe("b");
      h.push("Z");
      expect(h.size()).toBe(3);
      expect(h.current()).toBe("Z");
    });

    it("intercalado push/undo/redo es coherente", () => {
      const h = new HistoryStack<string>();
      h.push("a");
      h.push("b");
      h.push("c");
      h.undo();
      h.undo();
      h.redo();
      expect(h.current()).toBe("b");
      expect(h.canUndo()).toBe(true);
      expect(h.canRedo()).toBe(true);
    });
  });
});
