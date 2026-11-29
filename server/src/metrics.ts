import fs from 'node:fs';
import path from 'node:path';
import type { AccountMetrics, SystemMetrics, SystemSnapshot } from '../../shared/types';
import { METRICS_RETAIN_DAYS, METRICS_SAMPLE_MS } from '../../shared/constants';
import { appendJsonl } from './store/atomic';
import { accountPaths, dataPaths, localDay, systemMetricsFile } from './store/paths';
import type { SysMon } from './platform/sysmon';

export type Range = '24h' | '7d';

interface AccountPoint {
  t: number;
  balance: number | null;
  cycles: number | null;
  heartbeats: number | null;
  state: string | null;
  instance_status: number | null;
}

interface SystemPoint {
  t: number;
  cpu_pct: number | null;
  mem_pct: number | null;
  disk_pct: number | null;
}

function rangeMs(range: Range): number {
  return range === '7d' ? 7 * 86400_000 : 86400_000;
}

function daysBack(range: Range): number {
  return range === '7d' ? 7 : 2;
}

function readLines(file: string): string[] {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parsePoints<T>(files: string[], since: number): T[] {
  const out: T[] = [];
  for (const file of files) {
    for (const line of readLines(file)) {
      try {
        const point = JSON.parse(line) as T & { t?: number };
        if (typeof point.t === 'number' && point.t >= since) out.push(point);
      } catch {
        /* skip */
      }
    }
  }
  out.sort((a, b) => ((a as { t: number }).t - (b as { t: number }).t));
  return out;
}

function downsample<T extends { t: number }>(points: T[], bucketMs: number): T[] {
  if (points.length <= 2) return points;
  const buckets = new Map<number, T[]>();
  for (const point of points) {
    const key = Math.floor(point.t / bucketMs) * bucketMs;
    const list = buckets.get(key);
    if (list) list.push(point);
    else buckets.set(key, [point]);
  }
  const out: T[] = [];
  for (const [key, list] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    const merged: Record<string, unknown> = { ...list[list.length - 1], t: key };
    for (const field of Object.keys(merged)) {
      if (field === 't' || field === 'state' || field === 'instance_status') continue;
      const values = list
        .map((item) => (item as unknown as Record<string, unknown>)[field])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (values.length) merged[field] = Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
    }
    out.push(merged as T);
  }
  return out;
}

export class MetricsService {
  private readonly systemTimer: NodeJS.Timeout;

  constructor(private readonly sysmon: SysMon) {
    this.systemTimer = setInterval(() => {
      this.sampleSystem().catch(() => {});
    }, METRICS_SAMPLE_MS);
    this.systemTimer.unref();
    this.cleanup();
  }

  private accountFiles(accountId: string, range: Range): string[] {
    const files: string[] = [];
    const now = new Date();
    for (let i = 0; i < daysBack(range); i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      files.push(accountPaths.metrics(accountId, localDay(d)));
    }
    return files;
  }

  private systemFiles(range: Range): string[] {
    const files: string[] = [];
    const now = new Date();
    for (let i = 0; i < daysBack(range); i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      files.push(systemMetricsFile(localDay(d)));
    }
    return files;
  }

  async sampleAccount(
    accountId: string,
    point: Omit<AccountPoint, 't'>,
  ): Promise<void> {
    const entry: AccountPoint = { t: Date.now(), ...point };
    await appendJsonl(accountPaths.metrics(accountId, localDay()), entry);
  }

  async sampleSystem(snapshot?: SystemSnapshot): Promise<void> {
    const s = snapshot || this.sysmon.snapshot();
    const entry: SystemPoint = {
      t: Date.now(),
      cpu_pct: s.cpu_pct,
      mem_pct: s.mem_pct,
      disk_pct: s.disk_pct,
    };
    await appendJsonl(systemMetricsFile(localDay()), entry);
  }

  async appendClaim(accountId: string, entry: {
    at: string;
    date: string;
    status: string;
    balance: number | null;
    source: string | null;
  }): Promise<void> {
    await appendJsonl(accountPaths.claims(accountId), entry);
  }

  async accountMetrics(accountId: string, range: Range = '24h'): Promise<AccountMetrics> {
    const since = Date.now() - rangeMs(range);
    const bucket = range === '7d' ? 30 * 60_000 : 5 * 60_000;
    const points = downsample(parsePoints<AccountPoint>(this.accountFiles(accountId, range), since), bucket);
    const claims = this.readClaims(accountId, since);
    return {
      range,
      points: points.map((p) => ({ t: p.t, balance: p.balance })),
      keepalive: points.map((p) => ({
        t: p.t,
        cycles: p.cycles,
        heartbeats: p.heartbeats,
        state: p.state,
        instance_status: p.instance_status,
      })),
      claims,
    };
  }

  async systemMetrics(range: Range = '24h'): Promise<SystemMetrics> {
    const since = Date.now() - rangeMs(range);
    const bucket = range === '7d' ? 30 * 60_000 : 5 * 60_000;
    const points = downsample(parsePoints<SystemPoint>(this.systemFiles(range), since), bucket);
    return {
      range,
      system: points.map((p) => ({ t: p.t, cpu_pct: p.cpu_pct, mem_pct: p.mem_pct, disk_pct: p.disk_pct })),
    };
  }

  private readClaims(accountId: string, since: number): AccountMetrics['claims'] {
    const out: AccountMetrics['claims'] = [];
    for (const line of readLines(accountPaths.claims(accountId))) {
      try {
        const item = JSON.parse(line) as AccountMetrics['claims'][number];
        const t = Date.parse(item.at);
        if (Number.isFinite(t) && t >= since) out.push(item);
      } catch {
        /* skip */
      }
    }
    return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 400);
  }

  cleanup(): void {
    const cutoff = Date.now() - METRICS_RETAIN_DAYS * 86400_000;
    const cleanDir = (dir: string, pattern: RegExp) => {
      try {
        for (const name of fs.readdirSync(dir)) {
          const m = pattern.exec(name);
          if (!m) continue;
          const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
          if (t < cutoff) {
            try {
              fs.unlinkSync(path.join(dir, name));
            } catch {
              /* ignore */
            }
          }
        }
      } catch {
        /* ignore */
      }
    };
    cleanDir(dataPaths.systemMetricsDir, /^system-(\d{4})-(\d{2})-(\d{2})\.jsonl$/);
    try {
      for (const id of fs.readdirSync(dataPaths.accountsDir)) {
        cleanDir(path.join(dataPaths.accountsDir, id), /^metrics-(\d{4})-(\d{2})-(\d{2})\.jsonl$/);
      }
    } catch {
      /* ignore */
    }
  }

  dispose(): void {
    clearInterval(this.systemTimer);
  }
}
