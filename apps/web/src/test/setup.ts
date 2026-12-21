import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

/**
 * jsdom no implementa EventSource. Se define un stub inerte para que el
 * EventsProvider del layout de usuario pueda montarse en los tests sin abrir
 * conexiones reales; cada test que necesite controlar eventos puede
 * reemplazarlo con `vi.stubGlobal('EventSource', ...)`.
 */
class EventSourceStub {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials: boolean;
  readyState = 0;
  onopen: ((this: EventSource, event: Event) => unknown) | null = null;
  onmessage: ((this: EventSource, event: MessageEvent) => unknown) | null = null;
  onerror: ((this: EventSource, event: Event) => unknown) | null = null;

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = init?.withCredentials === true;
  }

  addEventListener(): void {
    // Stub sin listeners.
  }

  removeEventListener(): void {
    // Stub sin listeners.
  }

  dispatchEvent(): boolean {
    return true;
  }

  close(): void {
    this.readyState = 2;
  }
}

Object.defineProperty(globalThis, 'EventSource', {
  value: EventSourceStub,
  writable: true,
  configurable: true,
});

afterEach(() => {
  cleanup();
});
