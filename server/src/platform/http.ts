import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import type { NetworkSettings } from '../../../shared/types';
import { DEFAULT_NETWORK_SETTINGS } from '../../../shared/constants';

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/137.0.0.0';

let runtimeNetworkSettings: NetworkSettings = { ...DEFAULT_NETWORK_SETTINGS };

export function getNetworkSettings(): Readonly<NetworkSettings> {
  return runtimeNetworkSettings;
}

export function setNetworkSettings(next: Partial<NetworkSettings>): void {
  const timeoutSec = Number.isFinite(next.timeoutSec)
    ? Math.min(120, Math.max(5, Math.round(next.timeoutSec!)))
    : runtimeNetworkSettings.timeoutSec;
  const retries = Number.isFinite(next.retries)
    ? Math.min(5, Math.max(0, Math.round(next.retries!)))
    : runtimeNetworkSettings.retries;
  const retryDelayMs = Number.isFinite(next.retryDelayMs)
    ? Math.min(15_000, Math.max(200, Math.round(next.retryDelayMs!)))
    : runtimeNetworkSettings.retryDelayMs;
  runtimeNetworkSettings = { timeoutSec, retries, retryDelayMs };
}

export const httpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 24,
  maxFreeSockets: 8,
  timeout: 120_000,
});

export const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 24,
  maxFreeSockets: 8,
  timeout: 120_000,
});

const RETRYABLE_ERROR_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ECONNABORTED',
  'ERR_SOCKET_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

export class RequestTimeoutError extends Error {
  readonly code = 'ETIMEDOUT';

  constructor(timeoutMs: number, host?: string) {
    const sec = Math.max(1, Math.round(timeoutMs / 1000));
    super(host ? `请求超时（${sec}s）：${host}，部署机到该域名网络不通或过慢，可在「全局设置 → 网络与重试」中调大超时与重试` : `请求超时（${sec}s）`);
    this.name = 'RequestTimeoutError';
  }
}

export function getNetworkErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string' && direct) return direct;
  const cause = (error as { cause?: { code?: unknown } }).cause;
  if (cause && typeof cause.code === 'string' && cause.code) return cause.code;
  return undefined;
}

export function isRetryableNetworkError(error: unknown): boolean {
  if (error instanceof RequestTimeoutError) return true;
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true;
  const code = getNetworkErrorCode(error);
  if (code && RETRYABLE_ERROR_CODES.has(code)) return true;
  return false;
}

export function computeRetryDelayMs(attempt: number, baseDelayMs = runtimeNetworkSettings.retryDelayMs): number {
  return Math.min(15_000, baseDelayMs * Math.pow(2, Math.max(0, attempt - 1)));
}

export class PlatformError extends Error {
  readonly status: number;
  readonly code: string | number | null;
  readonly authExpired: boolean;

  constructor(message: string, options: { status?: number; code?: string | number | null; authExpired?: boolean } = {}) {
    super(message);
    this.name = 'PlatformError';
    this.status = options.status ?? 0;
    this.code = options.code ?? null;
    this.authExpired = options.authExpired ?? false;
  }
}

export interface RequestOptions {
  base: string;
  path: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  token?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
}

export interface RequestResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: unknown;
}

export function joinUrl(base: string, pathname: string): string {
  const baseUrl = new URL(base);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const suffix = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${baseUrl.origin}${basePath}${suffix}`;
}

function requestRawOnce(options: RequestOptions, timeoutMs: number): Promise<RequestResult> {
  const url = new URL(joinUrl(options.base, options.path));
  const method = options.method || 'GET';
  const data = options.body === undefined ? null : JSON.stringify(options.body);
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
    Origin: url.origin,
    Referer: `${url.origin}/teleagent`,
    'X-Client-Platform': 'web',
    ...(options.headers || {}),
  };
  if (data) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    headers['Content-Length'] = String(Buffer.byteLength(data));
  }
  if (options.token) headers.Cookie = `operationToken=${options.token}`;

  return new Promise((resolve, reject) => {
    const isHttp = url.protocol === 'http:';
    const transport = isHttp ? http : https;
    let settled = false;
    const finishResolve = (result: RequestResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      resolve(result);
    };
    const finishReject = (error: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      reject(error);
    };
    const req = transport.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttp ? 80 : 443),
        path: url.pathname + url.search,
        method,
        headers,
        agent: isHttp ? httpAgent : httpsAgent,
        timeout: timeoutMs,
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          text += chunk;
          if (text.length > 4_000_000) {
            req.destroy(new Error('响应过大'));
          }
        });
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          finishResolve({ status: res.statusCode || 0, headers: res.headers, text, json });
        });
        res.on('error', (error) => {
          const code = getNetworkErrorCode(error);
          finishReject(new PlatformError(code ? `网络错误 ${code}` : error.message, { code: code ?? null }));
        });
      },
    );
    const totalTimer = setTimeout(() => {
      req.destroy(new RequestTimeoutError(timeoutMs, url.host));
    }, timeoutMs);
    totalTimer.unref();
    req.on('timeout', () => req.destroy(new RequestTimeoutError(timeoutMs, url.host)));
    req.on('error', (error) => {
      if (error instanceof RequestTimeoutError) {
        finishReject(error);
        return;
      }
      const code = getNetworkErrorCode(error);
      const wrapped = new PlatformError(code ? `网络错误 ${code}` : error.message, { code: code ?? null });
      finishReject(wrapped);
    });
    if (data) req.write(data);
    req.end();
  });
}

export async function requestRaw(options: RequestOptions): Promise<RequestResult> {
  const method = options.method || 'GET';
  const network = getNetworkSettings();
  const timeoutMs = options.timeoutMs ?? network.timeoutSec * 1000;
  const defaultRetries = method === 'GET' ? network.retries : 0;
  const maxRetries = Math.max(0, options.retries ?? defaultRetries);
  const baseDelayMs = options.retryDelayMs ?? network.retryDelayMs;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestRawOnce(options, timeoutMs);
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries && isRetryableNetworkError(error)) {
        await sleep(computeRetryDelayMs(attempt + 1, baseDelayMs));
        continue;
      }
      if (error instanceof RequestTimeoutError) {
        throw new PlatformError(error.message, { code: error.code });
      }
      throw error;
    }
  }
  throw lastError instanceof PlatformError ? lastError : new PlatformError('网络请求失败');
}

export async function requestJson<T = unknown>(options: RequestOptions): Promise<T> {
  const res = await requestRaw(options);
  const body = res.json as Record<string, unknown> | null;
  const code = body && typeof body === 'object' ? (body.code as string | number | undefined) : undefined;
  const errObj = body && typeof body === 'object' ? (body.error as { code?: string | number; message?: string } | undefined) : undefined;

  if (res.status === 401 || String(code) === '4001' || String(errObj?.code) === '4001') {
    throw new PlatformError('云端登录已失效，请重新登录', { status: res.status, code: code ?? 4001, authExpired: true });
  }
  if (res.status < 200 || res.status >= 300) {
    throw new PlatformError(errObj?.message || `HTTP ${res.status}`, { status: res.status, code: code ?? errObj?.code ?? null });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new PlatformError('接口响应格式异常', { status: res.status });
  }
  if (code !== undefined && !['0', '200'].includes(String(code))) {
    throw new PlatformError(errObj?.message || `接口返回 code=${code}`, { status: res.status, code });
  }
  if (errObj && errObj.code !== undefined && String(errObj.code) !== '0') {
    throw new PlatformError(errObj.message || `接口返回错误 code=${errObj.code}`, { status: res.status, code: errObj.code });
  }
  return body as T;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function humanAgo(ts: number | null | undefined): string | null {
  if (!ts) return null;
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 5) return '刚刚';
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}
