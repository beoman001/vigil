import type { TelemetryPoint } from '@/types/domain';

const STORAGE_KEY = 'vigil_offline_telemetry_queue_v1';
const MAX_QUEUE_SIZE = 1000;

export interface TelemetryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): TelemetryStorage | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

export class OfflineTelemetryQueue {
  private storage: TelemetryStorage | null;
  private memoryFallback: TelemetryPoint[] = [];

  constructor(storage?: TelemetryStorage | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
  }

  private readAll(): TelemetryPoint[] {
    if (!this.storage) return [...this.memoryFallback];
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as TelemetryPoint[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(items: TelemetryPoint[]): void {
    const trimmed = items.slice(-MAX_QUEUE_SIZE);
    if (!this.storage) {
      this.memoryFallback = trimmed;
      return;
    }
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      this.memoryFallback = trimmed;
    }
  }

  enqueue(item: TelemetryPoint): void {
    const current = this.readAll();
    if (current.some((existing) => existing.idempotency_key === item.idempotency_key)) {
      return;
    }
    current.push(item);
    this.writeAll(current);
  }

  size(): number {
    return this.readAll().length;
  }

  peekAll(): TelemetryPoint[] {
    return this.readAll();
  }

  clear(): void {
    this.memoryFallback = [];
    if (this.storage) {
      try {
        this.storage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
    }
  }

  async flush(
    sendBatch: (items: TelemetryPoint[]) => Promise<boolean>,
    batchSize = 50
  ): Promise<{ sentCount: number; remainingCount: number }> {
    const queue = this.readAll();
    if (queue.length === 0) {
      return { sentCount: 0, remainingCount: 0 };
    }

    let sentCount = 0;
    let offset = 0;

    while (offset < queue.length) {
      const chunk = queue.slice(offset, offset + batchSize);
      try {
        const ok = await sendBatch(chunk);
        if (!ok) {
          break;
        }
        sentCount += chunk.length;
        offset += chunk.length;
      } catch {
        break;
      }
    }

    const remaining = queue.slice(offset);
    this.writeAll(remaining);

    return {
      sentCount,
      remainingCount: remaining.length,
    };
  }
}
