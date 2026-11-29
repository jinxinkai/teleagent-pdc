import path from 'node:path';
import { env } from '../env';

export const dataPaths = {
  root: env.dataDir,
  appFile: path.join(env.dataDir, 'app.json'),
  secretFile: path.join(env.dataDir, '.secret'),
  registryFile: path.join(env.dataDir, 'accounts.json'),
  logsDir: path.join(env.dataDir, 'logs'),
  systemMetricsDir: path.join(env.dataDir, 'metrics'),
  accountsDir: path.join(env.dataDir, 'accounts'),
  legacyConfigFile: path.join(env.dataDir, 'config.json'),
  legacyJwtFile: path.join(env.dataDir, 'jwt.txt'),
  legacyStateFile: path.join(env.dataDir, 'state.json'),
} as const;

export function isValidAccountId(id: string): boolean {
  return /^[a-z0-9]{12}$/.test(id);
}

export function accountDir(id: string): string {
  if (!isValidAccountId(id)) throw new Error('账号 ID 非法');
  return path.join(dataPaths.accountsDir, id);
}

export const accountPaths = {
  dir: accountDir,
  config: (id: string) => path.join(accountDir(id), 'config.json'),
  jwt: (id: string) => path.join(accountDir(id), 'jwt.txt'),
  state: (id: string) => path.join(accountDir(id), 'state.json'),
  claims: (id: string) => path.join(accountDir(id), 'claims.jsonl'),
  metricsPrefix: (id: string) => path.join(accountDir(id), 'metrics-'),
  metrics: (id: string, day: string) => path.join(accountDir(id), `metrics-${day}.jsonl`),
};

export function logFileForDay(day: string): string {
  return path.join(dataPaths.logsDir, `dashboard-${day}.jsonl`);
}

export function systemMetricsFile(day: string): string {
  return path.join(dataPaths.systemMetricsDir, `system-${day}.jsonl`);
}

export function localDay(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function localStamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${localDay(date)} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}
