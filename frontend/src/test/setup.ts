import "@testing-library/jest-dom/vitest";
import { TextDecoder, TextEncoder } from "node:util";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

if (typeof globalThis.TextDecoder === "undefined") {
  (globalThis as unknown as { TextDecoder: typeof TextDecoder }).TextDecoder = TextDecoder;
}
if (typeof globalThis.TextEncoder === "undefined") {
  (globalThis as unknown as { TextEncoder: typeof TextEncoder }).TextEncoder = TextEncoder;
}

// jsdom's File does not implement Blob.arrayBuffer yet; provide it for tests so
// production code can rely on the standard method.
if (typeof File !== "undefined" && typeof File.prototype.arrayBuffer !== "function") {
  File.prototype.arrayBuffer = function arrayBuffer(): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error("read failed"));
      reader.readAsArrayBuffer(this);
    });
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

// Some Node/jsdom combinations leave window.localStorage unavailable; provide a
// spec-compatible in-memory Storage so app and tests behave like a browser.
let testStorage: Storage;
try {
  testStorage = window.localStorage;
} catch {
  testStorage = undefined as unknown as Storage;
}
if (!testStorage) {
  testStorage = createMemoryStorage();
  Object.defineProperty(window, "localStorage", { configurable: true, value: testStorage });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: testStorage });
}

afterEach(() => {
  cleanup();
  try {
    window.localStorage.clear();
  } catch {
    // ignore storage cleanup failures
  }
});
