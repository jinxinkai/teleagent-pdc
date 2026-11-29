import fs from 'node:fs';
import path from 'node:path';
import type { LogEntry, LogLevel } from '../../shared/types';
import { LOG_RETAIN_DAYS } from '../../shared/constants';
import { dataPaths, localDay, localStamp, logFileForDay } from './store/paths';
import { ensureDirSync } from './store/atomic';

const RING_SIZE = 1000;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const SECRET_RE =
  /\b(operationToken|operToken|sso_token|console_token|access_token|refresh_token|password|passwordEnc|passwd|pwd)\b\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&]+)/gi;
const COOKIE_RE = /\b(?:Cookie|Set-Cookie)\s*:\s*[^\r\n]+/gi;
const CONNECT_URL_RE = /(connectURL=)[^&\s"']+/gi;

export function redact(input: string): string {
  return String(input)
    .replace(JWT_RE, '[jwt]')
    .replace(SECRET_RE, (_m, key: string) => `${key}=[redacted]`)
    .replace(COOKIE_RE, 'Cookie: [redacted]')
    .replace(CONNECT_URL_RE, '$1[redacted]');
}

export interface LogContext {
  accountId?: string | null;
  accountName?: string | null;
}

export interface TailOptions {
  limit?: number;
  accountId?: string | null;
  level?: LogLevel | 'all';
  search?: string;
}

export class Logger {
  private readonly ring: LogEntry[] = [];
  private seq = 0;
  private day: string;
  private file: string;
  private cleanupTimer: NodeJS.Timeout;

  constructor(private readonly verbose = false) {
    ensureDirSync(dataPaths.logsDir);
    this.day = localDay();
    this.file = logFileForDay(this.day);
    this.cleanup();
    this.cleanupTimer = setInterval(() => this.rollIfNeeded(), 3600_000);
    this.cleanupTimer.unref();
  }

  private rollIfNeeded(): void {
    const day = localDay();
    if (day !== this.day) {
      this.day = day;
      this.file = logFileForDay(day);
      this.cleanup();
    }
  }

  private cleanup(): void {
    try {
      const cutoff = Date.now() - LOG_RETAIN_DAYS * 86400_000;
      for (const name of fs.readdirSync(dataPaths.logsDir)) {
        const m = /^dashboard-(\d{4})-(\d{2})-(\d{2})\.jsonl$/.exec(name);
        if (!m) continue;
        const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
        if (t < cutoff) {
          try {
            fs.unlinkSync(path.join(dataPaths.logsDir, name));
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  private push(level: LogLevel, source: string, message: string, ctx?: LogContext): LogEntry {
    this.rollIfNeeded();
    const entry: LogEntry = {
      id: ++this.seq,
      timestamp: localStamp(),
      level,
      source,
      account_id: ctx?.accountId ?? null,
      account_name: ctx?.accountName ?? null,
      message: redact(message),
    };
    this.ring.push(entry);
    if (this.ring.length > RING_SIZE) this.ring.splice(0, this.ring.length - RING_SIZE);
    try {
      fs.appendFileSync(this.file, JSON.stringify(entry) + '\n');
    } catch {
      /* 日志失败不影响业务 */
    }
    if (this.verbose || level === 'error') {
      console.error(`[${entry.timestamp}] [${level}] [${source}] ${entry.message}`);
    }
    return entry;
  }

  debug(source: string, message: string, ctx?: LogContext): LogEntry {
    return this.push('debug', source, message, ctx);
  }

  info(source: string, message: string, ctx?: LogContext): LogEntry {
    return this.push('info', source, message, ctx);
  }

  warn(source: string, message: string, ctx?: LogContext): LogEntry {
    return this.push('warning', source, message, ctx);
  }

  error(source: string, message: string, ctx?: LogContext): LogEntry {
    return this.push('error', source, message, ctx);
  }

  tail(options: TailOptions = {}): LogEntry[] {
    const limit = Math.min(Math.max(options.limit ?? 200, 1), RING_SIZE);
    const search = (options.search || '').trim().toLowerCase();
    const filtered = this.ring.filter((e) => {
      if (options.accountId && e.account_id !== options.accountId) return false;
      if (options.level && options.level !== 'all' && e.level !== options.level) return false;
      if (search) {
        const hay = `${e.source} ${e.account_name || ''} ${e.message}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    return filtered.slice(-limit).reverse();
  }

  forAccount(accountId: string, accountName: string): ScopedLogger {
    return new ScopedLogger(this, { accountId, accountName });
  }

  dispose(): void {
    clearInterval(this.cleanupTimer);
  }
}

export class ScopedLogger {
  constructor(
    private readonly logger: Logger,
    private readonly ctx: LogContext,
  ) {}

  debug(source: string, message: string): LogEntry {
    return this.logger.debug(source, message, this.ctx);
  }

  info(source: string, message: string): LogEntry {
    return this.logger.info(source, message, this.ctx);
  }

  warn(source: string, message: string): LogEntry {
    return this.logger.warn(source, message, this.ctx);
  }

  error(source: string, message: string): LogEntry {
    return this.logger.error(source, message, this.ctx);
  }
}
