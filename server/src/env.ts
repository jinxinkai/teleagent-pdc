import fs from 'node:fs';
import path from 'node:path';

function findRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return start;
}

export const ROOT = findRoot(__dirname);

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Number.parseInt(process.env[name] || '', 10);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  return raw === '1' || raw.toLowerCase() === 'true';
}

export const env = {
  root: ROOT,
  port: intEnv('PORT', 8590, 1, 65535),
  host: process.env.TA_HOST || '127.0.0.1',
  dataDir: process.env.TA_DATA_DIR ? path.resolve(process.env.TA_DATA_DIR) : path.join(ROOT, 'data'),
  webDist: process.env.TA_WEB_DIST ? path.resolve(process.env.TA_WEB_DIST) : path.join(ROOT, 'dist', 'web'),
  offline: boolEnv('TA_OFFLINE', false),
  trustProxy: boolEnv('TA_TRUST_PROXY', true),
  taskConcurrency: intEnv('TA_TASK_CONCURRENCY', 2, 1, 8),
  httpTimeoutMs: intEnv('TA_HTTP_TIMEOUT_MS', 20_000, 3_000, 120_000),
  httpRetries: intEnv('TA_HTTP_RETRIES', 2, 0, 5),
  httpRetryDelayMs: intEnv('TA_HTTP_RETRY_DELAY_MS', 1_000, 100, 15_000),
  trustedOrigins: (process.env.TA_TRUSTED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  build: process.env.TA_BUILD || 'dev',
  node: process.version,
} as const;

export function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}
