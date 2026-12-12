import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { KeyedLock } from './lock';

export type CorruptHandler = (file: string, error: Error, backup: string | null) => void;

function tmpName(file: string): string {
  return `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
}

export async function ensureDir(dir: string): Promise<void> {
  await fsp.mkdir(dir, { recursive: true });
}

export function ensureDirSync(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * 原子写：tmp -> fsync -> rename。权限默认 0600。
 */
export async function writeJson(file: string, value: unknown, mode = 0o600): Promise<void> {
  await ensureDir(path.dirname(file));
  const tmp = tmpName(file);
  const data = JSON.stringify(value, null, 2) + '\n';
  const handle = await fsp.open(tmp, 'w', mode);
  try {
    await handle.writeFile(data, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fsp.rename(tmp, file);
    try {
      await fsp.chmod(file, mode);
    } catch {
      /* Windows 上 chmod 可能无效，忽略 */
    }
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function writeTextAtomic(file: string, text: string, mode = 0o600): Promise<void> {
  await ensureDir(path.dirname(file));
  const tmp = tmpName(file);
  const handle = await fsp.open(tmp, 'w', mode);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fsp.rename(tmp, file);
    try {
      await fsp.chmod(file, mode);
    } catch {
      /* ignore */
    }
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function writeBinaryAtomic(file: string, data: Buffer, mode = 0o600): Promise<void> {
  await ensureDir(path.dirname(file));
  const tmp = tmpName(file);
  const handle = await fsp.open(tmp, 'w', mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fsp.rename(tmp, file);
    try {
      await fsp.chmod(file, mode);
    } catch {
      /* ignore */
    }
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function appendJsonl(file: string, value: unknown): Promise<void> {
  await ensureDir(path.dirname(file));
  await fsp.appendFile(file, JSON.stringify(value) + '\n', 'utf8');
}

export async function readJson<T>(file: string, fallback: T, onCorrupt?: CorruptHandler): Promise<T> {
  let text: string;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(fallback);
    throw error;
  }
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    let backup: string | null = null;
    try {
      backup = `${file}.corrupt-${Date.now()}`;
      await fsp.rename(file, backup);
    } catch {
      backup = null;
    }
    onCorrupt?.(file, error as Error, backup);
    return structuredClone(fallback);
  }
}

export async function readJsonlTail<T>(file: string, limit: number): Promise<T[]> {
  if (limit <= 0) return [];
  let text: string;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/).filter(Boolean);
  const slice = lines.slice(Math.max(0, lines.length - limit));
  const out: T[] = [];
  for (const line of slice) {
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      /* 跳过坏行 */
    }
  }
  return out;
}

/**
 * JSON 文档存储：update() 在锁内重新读取磁盘最新值，避免内存/磁盘分叉。
 */
export class JsonStore<T> {
  private readonly lock = new KeyedLock();

  constructor(
    readonly file: string,
    private readonly fallback: () => T,
    private readonly onCorrupt?: CorruptHandler,
  ) {}

  read(): Promise<T> {
    return readJson<T>(this.file, this.fallback(), this.onCorrupt);
  }

  write(value: T): Promise<void> {
    return this.lock.run(this.file, () => writeJson(this.file, value));
  }

  update(mutator: (current: T) => T | void | Promise<T | void>): Promise<T> {
    return this.lock.run(this.file, async () => {
      const current = await readJson<T>(this.file, this.fallback(), this.onCorrupt);
      const next = await mutator(current);
      const value = (next === undefined ? current : next) as T;
      await writeJson(this.file, value);
      return value;
    });
  }
}
