export const DEFAULT_HISTORY_LIMIT = 20;

export class HistoryStack<T> {
  private readonly limit: number;
  private stack: T[] = [];
  private cursor: number = -1;

  constructor(limit: number = DEFAULT_HISTORY_LIMIT) {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new Error(`limit debe ser entero > 0, recibido: ${limit}`);
    }
    this.limit = limit;
  }

  push(value: T): void {
    if (this.cursor < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.cursor + 1);
    }
    this.stack.push(value);
    if (this.stack.length > this.limit) {
      this.stack.shift();
    }
    this.cursor = this.stack.length - 1;
  }

  undo(): T | null {
    if (this.cursor <= 0) return null;
    this.cursor -= 1;
    return this.stack[this.cursor];
  }

  redo(): T | null {
    if (this.cursor >= this.stack.length - 1) return null;
    this.cursor += 1;
    return this.stack[this.cursor];
  }

  current(): T | null {
    if (this.cursor < 0 || this.cursor >= this.stack.length) return null;
    return this.stack[this.cursor];
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor < this.stack.length - 1;
  }

  size(): number {
    return this.stack.length;
  }

  clear(): void {
    this.stack = [];
    this.cursor = -1;
  }
}
