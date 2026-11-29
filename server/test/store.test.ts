import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JsonStore, readJson, writeJson } from '../src/store/atomic';
import { BusyError, KeyedLock, SingleFlight, TaskQueue } from '../src/store/lock';

const temps: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-store-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('atomic JSON store', () => {
  it('creates parent directories and round-trips JSON', async () => {
    const file = path.join(tempDir(), 'nested', 'state.json');
    await writeJson(file, { hello: '世界', n: 1 });
    expect(await readJson(file, { hello: '', n: 0 })).toEqual({ hello: '世界', n: 1 });
  });

  it('serializes concurrent read-modify-write updates without losing values', async () => {
    const file = path.join(tempDir(), 'counter.json');
    const store = new JsonStore<{ n: number }>(file, () => ({ n: 0 }));
    await Promise.all(Array.from({ length: 40 }, () => store.update((current) => ({ n: current.n + 1 }))));
    expect((await store.read()).n).toBe(40);
  });

  it('backs up corrupt JSON and returns the fallback', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'broken.json');
    fs.writeFileSync(file, '{ not json');
    let corrupt = '';
    const value = await readJson(file, { ok: true }, (_file, _error, backup) => {
      corrupt = backup || '';
    });
    expect(value).toEqual({ ok: true });
    expect(corrupt).toContain('broken.json.corrupt-');
    expect(fs.existsSync(corrupt)).toBe(true);
  });
});

describe('concurrency primitives', () => {
  it('KeyedLock serializes work for the same key', async () => {
    const lock = new KeyedLock();
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3].map((n) =>
        lock.run('same', async () => {
          order.push(n);
          await new Promise((resolve) => setTimeout(resolve, 5));
        }),
      ),
    );
    expect(order).toEqual([1, 2, 3]);
  });

  it('SingleFlight rejects a duplicate in-flight task', async () => {
    const flight = new SingleFlight();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = flight.run('k', () => gate.then(() => 42));
    await expect(flight.run('k', async () => 0)).rejects.toBeInstanceOf(BusyError);
    release();
    await expect(first).resolves.toBe(42);
  });

  it('TaskQueue respects its concurrency limit', async () => {
    const queue = new TaskQueue(2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 9 }, () =>
        queue.run(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 8));
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
  });
});
