import fs from 'node:fs';
import os from 'node:os';
import type { SystemSnapshot } from '../../../shared/types';

interface CpuSnapshot {
  idle: number;
  total: number;
}

function cpuSnapshot(): CpuSnapshot {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.idle + cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq;
  }
  return { idle, total };
}

function humanDur(ms: number): string {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}天${h}小时`;
  if (h > 0) return `${h}小时${m}分`;
  return `${m}分${s % 60}秒`;
}

export class SysMon {
  private last: CpuSnapshot = cpuSnapshot();
  private cached: SystemSnapshot;
  private readonly timer: NodeJS.Timeout;

  constructor() {
    this.cached = this.compute();
    this.timer = setInterval(() => {
      this.cached = this.compute();
    }, 5000);
    this.timer.unref();
  }

  private compute(): SystemSnapshot {
    const now = cpuSnapshot();
    const idleDelta = now.idle - this.last.idle;
    const totalDelta = now.total - this.last.total;
    this.last = now;
    const cpuPct = totalDelta > 0 ? Math.round((1 - idleDelta / totalDelta) * 100) : 0;
    const totalMem = os.totalmem() / 1024 ** 3;
    const freeMem = os.freemem() / 1024 ** 3;
    const usedMem = totalMem - freeMem;
    const disk = this.disk();
    return {
      scope: 'local',
      cpu_pct: Math.min(100, Math.max(0, cpuPct)),
      mem_total_gb: Number(totalMem.toFixed(1)),
      mem_used_gb: Number(usedMem.toFixed(1)),
      mem_pct: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
      disk_free_gb: disk.free,
      disk_total_gb: disk.total,
      disk_pct: disk.pct,
      disk_mount: disk.mount,
      uptime_text: humanDur(os.uptime() * 1000),
      platform: `${os.type()} ${os.release()}`,
      hostname: os.hostname(),
    };
  }

  private disk(): { free: number | null; total: number | null; pct: number | null; mount: string | null } {
    try {
      const target = process.platform === 'win32' ? process.cwd() : '/';
      const stats = fs.statfsSync(target);
      const total = Number(stats.blocks) * Number(stats.bsize);
      const free = Number(stats.bavail) * Number(stats.bsize);
      return {
        free: Number((free / 1024 ** 3).toFixed(1)),
        total: Number((total / 1024 ** 3).toFixed(1)),
        pct: total > 0 ? Math.round(((total - free) / total) * 100) : null,
        mount: target,
      };
    } catch {
      return { free: null, total: null, pct: null, mount: null };
    }
  }

  snapshot(): SystemSnapshot {
    return { ...this.cached };
  }

  dispose(): void {
    clearInterval(this.timer);
  }
}
