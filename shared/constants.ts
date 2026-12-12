import type { RestartPlan } from './types';

export const APP_NAME = 'TeleAgent PDC';
export const APP_SUBTITLE = '云电脑保活 · 每日积分 · 电源管理';
export const DEFAULT_PORT = 8590;
export const DEFAULT_CLAIM_TIME = '08:05';
export const DEFAULT_REFRESH_SEC = 300;
export const MIN_REFRESH_SEC = 60;
export const DEFAULT_RELAY_PING_SEC = 30;
export const MIN_HEARTBEAT_SEC = 60;
export const DEFAULT_POLL_MINUTES = 10;
export const DEFAULT_RELOGIN_DAYS = 7;
export const DEFAULT_NOTIFY_COOLDOWN_MIN = 30;
export const DEFAULT_TASK_CONCURRENCY = 2;
export const LOG_RETAIN_DAYS = 14;
export const METRICS_RETAIN_DAYS = 14;
export const METRICS_SAMPLE_MS = 60_000;

export const API_BASE_DEFAULT = 'https://agent.teleai.com.cn/superCowork/sapi';
export const MANAGER_BASE = 'https://agent.teleai.com.cn/teleagent-manager/v1';
export const AUTH_ORIGIN = 'https://agent.teleai.com.cn';
export const AUTH_ENTRY = `${AUTH_ORIGIN}/superCowork/sapi/cowork/auth`;
export const MASTER_AUTH_ORIGIN = 'https://www.teleai.com.cn';
export const TELEAI_API = 'https://www.teleai.com.cn/teleai-api';
export const FALLBACK_CLIENT_ID = 'Z2veLLEHhZfq3hb5hWIwqJuPajIuasYi';
// 原项目实测可用的回跳地址；动态发现失败时必须回到这套参数，避免登录链路整体失效。
export const FALLBACK_REDIRECT_URI = `${AUTH_ENTRY}?source=4&state=${AUTH_ORIGIN}/teleagent`;

export const STATUS_TEXT: Record<number, string> = {
  0: '已关机',
  1: '启动中',
  2: '启动中',
  3: '已休眠',
  4: '运行中',
  5: '排队中',
  6: '重启中',
  7: '重置中',
  100: '运行中',
};

/** 实例 status=3 时的细分原因（TeleAgent 前端 db() 逻辑）。 */
export const STATUS_REASON_TEXT: Record<number, string> = {
  10: '已休眠',
  12: '资源已回收',
};

export function hibernationState(status: number | null | undefined, reason: number | null | undefined): 'hibernated' | 'recycled' | null {
  if (status !== 3) return null;
  if (reason === 12) return 'recycled';
  if (reason === 10) return 'hibernated';
  return 'hibernated';
}

export const RUNNING_STATUSES = new Set([4, 100]);
export const TRANSITIONAL_STATUSES = new Set([1, 2]);
export const DOWN_STATUSES = new Set([0, 3, 5]);
export const BUSY_STATUSES = new Set([6, 7]);

export function instanceStatusText(status: number | null | undefined): string | null {
  if (status == null) return null;
  if (status > 100) return '异常';
  return STATUS_TEXT[status] ?? null;
}

export function instanceStatusKind(
  status: number | null | undefined,
): 'running' | 'queued' | 'starting' | 'healing' | 'down' | 'failed' | 'unknown' {
  if (status == null) return 'unknown';
  if (RUNNING_STATUSES.has(status)) return 'running';
  if (status === 5) return 'queued';
  if (TRANSITIONAL_STATUSES.has(status)) return 'starting';
  if (BUSY_STATUSES.has(status)) return 'healing';
  if (DOWN_STATUSES.has(status)) return 'down';
  if (status > 100) return 'failed';
  return 'unknown';
}

export const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export const DEFAULT_RESTART_PLAN: RestartPlan = {
  enabled: false,
  mode: 'daily',
  time: '04:30',
  weekday: 0,
};

export const DEFAULT_ACCOUNT_DEFAULTS = {
  keepalive: {
    enabled: true,
    refreshSec: DEFAULT_REFRESH_SEC,
    relay: true,
    relayPingSec: DEFAULT_RELAY_PING_SEC,
  },
  points: { claim_time: DEFAULT_CLAIM_TIME, catchup_on_start: true, poll_minutes: DEFAULT_POLL_MINUTES },
  auth: { autoRelogin: true, reloginDays: DEFAULT_RELOGIN_DAYS },
  power: { restart_plan: { ...DEFAULT_RESTART_PLAN } },
};

export const DEFAULT_NETWORK_SETTINGS = {
  timeoutSec: 20,
  retries: 2,
  retryDelayMs: 1000,
};

export const COOKIE_NAME = 'ta_panel';
export const COOKIE_TTL_MS = 7 * 24 * 3600 * 1000;
export const PANEL_FAIL_WINDOW_MS = 10 * 60 * 1000;
export const PANEL_FAIL_LIMIT = 8;
