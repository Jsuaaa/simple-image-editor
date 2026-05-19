import { describe, expect, it } from "vitest";

import { DEFAULT_HISTORY_LIMIT, HistoryStack } from "../lib/history";

describe("HistoryStack", () => {
  it("arranca vacío sin current ni capacidad de undo/redo", () => {
    const h = new HistoryStack<string>();
    expect(h.current()).toBeNull();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
    expect(h.size()).toBe(0);
  });

  it("expone DEFAULT_HISTORY_LIMIT igual a 20", () => {
    expect(DEFAULT_HISTORY_LIMIT).toBe(20);
  });

  it("push único deja current y sin undo/redo disponible", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    expect(h.current()).toBe("a");
    expect(h.size()).toBe(1);
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
  });

  it("push múltiple deja current en el último valor", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    h.push("c");
    expect(h.current()).toBe("c");
    expect(h.size()).toBe(3);
    expect(h.canUndo()).toBe(true);
    expect(h.canRedo()).toBe(false);
  });

  it("undo simple devuelve el valor anterior y actualiza current", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    expect(h.undo()).toBe("a");
    expect(h.current()).toBe("a");
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);
  });

  it("undo más allá del inicio devuelve null y NO muta el cursor", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    expect(h.undo()).toBeNull();
    expect(h.current()).toBe("a");
    expect(h.size()).toBe(1);
    expect(h.canUndo()).toBe(false);
  });

  it("undo en stack vacío devuelve null", () => {
    const h = new HistoryStack<string>();
    expect(h.undo()).toBeNull();
    expect(h.current()).toBeNull();
    expect(h.size()).toBe(0);
  });

  it("redo simple recupera el valor adelante", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    h.undo();
    expect(h.redo()).toBe("b");
    expect(h.current()).toBe("b");
    expect(h.canRedo()).toBe(false);
  });

  it("redo más allá del final devuelve null y NO muta el cursor", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    expect(h.redo()).toBeNull();
    expect(h.current()).toBe("b");
    expect(h.size()).toBe(2);
  });

  it("nueva op tras undo invalida el historial posterior", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    h.push("c");
    h.undo();
    expect(h.current()).toBe("b");
    h.push("d");
    expect(h.size()).toBe(3);
    expect(h.current()).toBe("d");
    expect(h.canRedo()).toBe(false);
    expect(h.canUndo()).toBe(true);
    h.undo();
    expect(h.current()).toBe("b");
    h.undo();
    expect(h.current()).toBe("a");
  });

  it("límite N=20 descarta el más antiguo tras 25 pushes lineales", () => {
    const h = new HistoryStack<number>(20);
    for (let i = 0; i < 25; i += 1) h.push(i);
    expect(h.size()).toBe(20);
    expect(h.current()).toBe(24);
    while (h.canUndo()) h.undo();
    expect(h.current()).toBe(5);
  });

  it("límite personalizado pequeño descarta los más antiguos", () => {
    const h = new HistoryStack<number>(3);
    h.push(0);
    h.push(1);
    h.push(2);
    h.push(3);
    h.push(4);
    expect(h.size()).toBe(3);
    expect(h.current()).toBe(4);
    while (h.canUndo()) h.undo();
    expect(h.current()).toBe(2);
  });

  it("clear() resetea el stack y el cursor", () => {
    const h = new HistoryStack<string>();
    h.push("a");
    h.push("b");
    h.clear();
    expect(h.size()).toBe(0);
    expect(h.current()).toBeNull();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
  });

  it("constructor rechaza límites inválidos", () => {
    expect(() => new HistoryStack<string>(0)).toThrow();
    expect(() => new HistoryStack<string>(-1)).toThrow();
    expect(() => new HistoryStack<string>(2.5)).toThrow();
    expect(() => new HistoryStack<string>(Number.NaN)).toThrow();
  });

  it("undo y redo intercalados preservan estado consistente", () => {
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

  it("constructor por defecto usa DEFAULT_HISTORY_LIMIT", () => {
    const h = new HistoryStack<number>();
    for (let i = 0; i < DEFAULT_HISTORY_LIMIT + 5; i += 1) h.push(i);
    expect(h.size()).toBe(DEFAULT_HISTORY_LIMIT);
    expect(h.current()).toBe(DEFAULT_HISTORY_LIMIT + 4);
  });
});
