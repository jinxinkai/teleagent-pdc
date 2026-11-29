/**
 * 按 key 串行化异步任务。用于「读-改-写」同一文件时避免丢更新。
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate);
    this.tails.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === chained) this.tails.delete(key);
    }
  }

  isBusy(key: string): boolean {
    return this.tails.has(key);
  }
}

export class BusyError extends Error {
  readonly code = 'busy';
  constructor(message = '操作进行中，请稍后再试') {
    super(message);
    this.name = 'BusyError';
  }
}

/**
 * 单飞：同一 key 同时只允许一个在途任务。重复调用直接抛 BusyError。
 */
export class SingleFlight {
  private readonly inflight = new Map<string, Promise<unknown>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (this.inflight.has(key)) throw new BusyError();
    const task = (async () => fn())();
    this.inflight.set(key, task);
    try {
      return await task;
    } finally {
      this.inflight.delete(key);
    }
  }

  isBusy(key: string): boolean {
    return this.inflight.has(key);
  }
}

/**
 * 有并发上限的任务队列（多账号同时领取/重启时保护平台接口）。
 */
export class TaskQueue {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly concurrency: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.concurrency) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.waiting.push(() => {
        this.active++;
        resolve();
      });
    });
  }

  private release(): void {
    this.active--;
    const next = this.waiting.shift();
    if (next) next();
  }

  get size(): number {
    return this.active;
  }

  get pending(): number {
    return this.waiting.length;
  }
}
