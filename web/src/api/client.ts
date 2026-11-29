import type {
  AccountCreateInput,
  AccountMetrics,
  AccountPatchInput,
  AccountSummary,
  ClaimResult,
  LogEntry,
  PublicSettings,
  RestartPlan,
  ServiceStatusSnapshot,
  SystemMetrics,
  SystemSnapshot,
} from '@shared/types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly issues?: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method || 'GET',
      headers,
      credentials: 'same-origin',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, '无法连接服务，请确认服务已启动');
  }
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const payload = (data || {}) as { error?: string; code?: string; issues?: Array<{ path: string; message: string }> };
    if (response.status === 401 && !path.includes('/api/panel/')) {
      window.dispatchEvent(new CustomEvent('ta:unauthorized'));
    }
    throw new ApiError(response.status, payload.error || `请求失败（HTTP ${response.status}）`, payload.code, payload.issues);
  }
  return data as T;
}

const enc = encodeURIComponent;

export interface PublicAccountConfig {
  auth: {
    autoRelogin: boolean;
    reloginDays: number;
    tokenFile: string;
    account_masked: string;
    has_password: boolean;
  };
  keepalive: { enabled: boolean; mode: 'ticket' | 'claim'; refreshSec: number };
  points: { claim_time: string; catchup_on_start: boolean; poll_minutes: number };
  power: { restart_plan: RestartPlan };
  instance_id: string;
}

export const api = {
  panelStatus: () =>
    request<{
      ok: true;
      authenticated: boolean;
      auth_enabled: boolean;
      user: string;
      hint: boolean;
      offline: boolean;
      version: string;
    }>('/api/panel/status'),
  panelLogin: (user: string, password: string) =>
    request<{ ok: true; user: string }>('/api/panel/login', { method: 'POST', body: { user, password } }),
  panelLogout: () => request<{ ok: true }>('/api/panel/logout', { method: 'POST' }),

  accounts: () =>
    request<{ ok: true; accounts: AccountSummary[]; default_account_id: string | null; total: number }>('/api/accounts'),
  account: (id: string) => request<{ ok: true; account: AccountSummary }>(`/api/accounts/${enc(id)}`),
  createAccount: (input: AccountCreateInput) =>
    request<{ ok: true; account: AccountSummary; login_ok: boolean; login_error?: string }>('/api/accounts', {
      method: 'POST',
      body: input,
    }),
  patchAccount: (id: string, patch: AccountPatchInput) =>
    request<{ ok: true; account: AccountSummary }>(`/api/accounts/${enc(id)}`, { method: 'PATCH', body: patch }),
  deleteAccount: (id: string) => request<{ ok: true }>(`/api/accounts/${enc(id)}`, { method: 'DELETE' }),
  setDefaultAccount: (id: string) =>
    request<{ ok: true; default_account_id: string }>(`/api/accounts/${enc(id)}/default`, { method: 'POST' }),

  login: (id: string, account: string, password: string, remember = true) =>
    request<{ ok: true; auth: AccountSummary['auth']; account: AccountSummary }>(`/api/accounts/${enc(id)}/login`, {
      method: 'POST',
      body: { account, password, remember },
    }),
  token: (id: string, token: string) =>
    request<{ ok: true; auth: AccountSummary['auth']; account: AccountSummary }>(`/api/accounts/${enc(id)}/token`, {
      method: 'POST',
      body: { token },
    }),
  relogin: (id: string) =>
    request<{ ok: true; auth: AccountSummary['auth']; account: AccountSummary }>(`/api/accounts/${enc(id)}/relogin`, {
      method: 'POST',
    }),
  logout: (id: string) =>
    request<{ ok: true; account: AccountSummary }>(`/api/accounts/${enc(id)}/logout`, { method: 'POST' }),

  config: (id: string) =>
    request<{ ok: true; config: PublicAccountConfig; settings: PublicSettings }>(`/api/accounts/${enc(id)}/config`),
  patchConfig: (id: string, patch: Record<string, unknown>) =>
    request<{ ok: true; config: PublicAccountConfig; account: AccountSummary }>(`/api/accounts/${enc(id)}/config`, {
      method: 'PATCH',
      body: patch,
    }),

  metrics: (id: string, range: '24h' | '7d') =>
    request<{ ok: true; metrics: AccountMetrics }>(`/api/accounts/${enc(id)}/metrics?range=${range}`),
  instances: (id: string) =>
    request<{ ok: true; instances: Array<{ id: string; name?: string; status?: number; [key: string]: unknown }> }>(
      `/api/accounts/${enc(id)}/instances`,
    ),
  setInstance: (id: string, instanceId: string) =>
    request<{ ok: true; instance_id: string }>(`/api/accounts/${enc(id)}/instance`, {
      method: 'POST',
      body: { instance_id: instanceId },
    }),

  points: (id: string) =>
    request<{ ok: true; points: AccountSummary['points'] }>(`/api/accounts/${enc(id)}/points`),
  refreshPoints: (id: string) =>
    request<{ ok: true; result: { ok: boolean } & AccountSummary['points'] }>(`/api/accounts/${enc(id)}/points/refresh`, {
      method: 'POST',
    }),
  claim: (id: string) =>
    request<{ ok: true; result: ClaimResult }>(`/api/accounts/${enc(id)}/points/claim`, { method: 'POST' }),
  dayTask: (id: string) =>
    request<{ ok: true; data: unknown }>(`/api/accounts/${enc(id)}/welfare/daytask`),
  probe: (id: string) =>
    request<{ ok: true; results: Array<{ path: string; ok: boolean; data?: string; err?: string }> }>(
      `/api/accounts/${enc(id)}/welfare/probe`,
    ),
  claimDaily: (id: string) =>
    request<{ ok: true; result: unknown }>(`/api/accounts/${enc(id)}/welfare/claim-daily`, { method: 'POST' }),

  toggleKeepalive: (id: string) =>
    request<{ ok: true; enabled: boolean; account: AccountSummary }>(`/api/accounts/${enc(id)}/keepalive/toggle`, {
      method: 'POST',
    }),
  reconnect: (id: string) =>
    request<{ ok: boolean; state: string; error?: string; account: AccountSummary }>(
      `/api/accounts/${enc(id)}/keepalive/reconnect`,
      { method: 'POST' },
    ),
  setInterval: (id: string, refreshSec: number) =>
    request<{ ok: true; account: AccountSummary }>(`/api/accounts/${enc(id)}/keepalive/interval`, {
      method: 'POST',
      body: { refreshSec },
    }),
  openDesktop: (id: string) =>
    request<{ ok: true; url: string }>(`/api/accounts/${enc(id)}/desktop/open`, { method: 'POST' }),
  serviceStatus: (id: string) =>
    request<{ ok: true; service_status: ServiceStatusSnapshot }>(`/api/accounts/${enc(id)}/service-status`),

  powerRestart: (id: string) =>
    request<{ ok: true; result: { via: string }; account: AccountSummary }>(`/api/accounts/${enc(id)}/power/restart`, {
      method: 'POST',
    }),
  powerRebuild: (id: string) =>
    request<{ ok: true; result: { via: string }; account: AccountSummary }>(
      `/api/accounts/${enc(id)}/power/rebuild?confirm=RESET`,
      { method: 'POST' },
    ),
  powerCancel: (id: string) =>
    request<{ ok: true; result: { via: string }; account: AccountSummary }>(`/api/accounts/${enc(id)}/power/cancel`, {
      method: 'POST',
    }),

  logs: (params: { limit?: number; account?: string; level?: string; search?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.limit) q.set('limit', String(params.limit));
    if (params.account) q.set('account', params.account);
    if (params.level && params.level !== 'all') q.set('level', params.level);
    if (params.search) q.set('search', params.search);
    return request<LogEntry[]>(`/api/logs?${q.toString()}`);
  },
  system: () => request<SystemSnapshot>('/api/system'),
  systemMetrics: (range: '24h' | '7d') =>
    request<{ ok: true; metrics: SystemMetrics }>(`/api/system/metrics?range=${range}`),
  settings: () =>
    request<{ ok: true; settings: PublicSettings; panel: { user: string; auth_enabled: boolean; hint: boolean } }>(
      '/api/settings',
    ),
  patchSettings: (patch: Record<string, unknown>) =>
    request<{ ok: true; settings: PublicSettings }>('/api/settings', { method: 'PATCH', body: patch }),
  notifyTest: () => request<{ ok: true }>('/api/notify/test', { method: 'POST' }),
};
