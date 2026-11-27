import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** One JSON document on disk: loaded at startup, saved debounced and atomically (write temp file + rename). */
export class JsonStore<T extends object> {
  data: T;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private file: string,
    fallback: () => T,
  ) {
    mkdirSync(path.dirname(file), { recursive: true });
    let loaded: T | null = null;
    if (existsSync(file)) {
      try {
        loaded = JSON.parse(readFileSync(file, 'utf8')) as T;
      } catch (e) {
        // never overwrite a document we could not read: keep a copy and start fresh
        console.error(`Could not read ${file}:`, (e as Error).message);
        renameSync(file, `${file}.corrupt-${Date.now()}`);
      }
    }
    this.data = loaded ?? fallback();
  }

  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      try {
        this.flush();
      } catch (e) {
        console.error(`Save failed for ${this.file}:`, (e as Error).message);
      }
    }, 300);
    this.timer.unref?.(); // a pending save must not keep the process alive; shutdown flushes explicitly
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }
}
