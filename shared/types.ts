export type LogLevel = 'debug' | 'info' | 'warning' | 'error';

export interface LogEntry {
  id: number;
  timestamp: string;
  level: LogLevel;
  source: string;
  account_id: string | null;
  account_name: string | null;
  message: string;
}

export type AuthSource = 'jwt-file' | 'token-file' | 'password-login' | 'token-import' | 'none';

export interface AuthStatus {
  ok: boolean;
  expires_at: string | null;
  expires_text: string;
  days_left: string | null;
  source: AuthSource;
  account_masked: string;
  has_password: boolean;
  auto_relogin: boolean;
  relogin_days: number;
  relogin_check_text: string;
  error: string | null;
  token_file: string | null;
}

export interface InstanceInfo {
  id: string;
  status?: number;
  statusReason?: number;
  [key: string]: unknown;
}

export type KeepAliveState = 'off' | 'starting' | 'online' | 'healing' | 'error';

export interface ServiceStatusSnapshot {
  ok: boolean;
  at: number;
  data?: unknown;
  error?: string;
}

export interface KeepAliveStatus {
  enabled: boolean;
  mode: 'ticket' | 'claim';
  state: KeepAliveState;
  refresh_sec: number;
  instance_id: string | null;
  instance_status: number | null;
  instance_status_text: string | null;
  instance_info: InstanceInfo | null;
  last_ticket_at: number | null;
  last_ticket_text: string | null;
  cycles: number;
  healed: number;
  heartbeats: number;
  service_status: ServiceStatusSnapshot | null;
  last_error: string | null;
  started_at: number | null;
  next_at: number | null;
  next_in_sec: number | null;
}

export interface PointsSnapshot {
  balance: number | null;
  plan: string | null;
  updated_at: string | null;
  error: string | null;
}

export type ClaimStatus = 'claimed' | 'already_claimed';

export interface ClaimResult {
  ok?: boolean;
  status?: ClaimStatus;
  balance?: number | null;
  source?: string;
  at?: string;
  detail?: unknown;
  error?: string;
}

export interface SchedulerStatus {
  claim_time: string;
  poll_minutes: number;
  next_claim_at: string | null;
  next_claim_text: string | null;
  last_result: ClaimResult | null;
  last_claim_date: string | null;
  claiming: boolean;
  catchup_on_start: boolean;
}

export interface RestartPlan {
  enabled: boolean;
  mode: 'daily' | 'weekly';
  time: string;
  weekday: number;
}

export interface PowerStatus {
  restart_plan: RestartPlan;
  restart_plan_text: string;
  plan_available: boolean;
}

export interface SystemSnapshot {
  scope: 'local';
  cpu_pct: number;
  mem_total_gb: number;
  mem_used_gb: number;
  mem_pct: number;
  disk_free_gb: number | null;
  disk_total_gb: number | null;
  disk_pct: number | null;
  disk_mount: string | null;
  uptime_text: string;
  platform: string;
  hostname: string;
}

export type RuntimeState = 'initializing' | 'running' | 'stopped' | 'error';

export interface AccountConfig {
  auth: {
    account: string;
    passwordEnc: string;
    autoRelogin: boolean;
    reloginDays: number;
    tokenFile: string;
  };
  keepalive: {
    enabled: boolean;
    mode: 'ticket' | 'claim';
    refreshSec: number;
  };
  points: {
    claim_time: string;
    catchup_on_start: boolean;
    poll_minutes: number;
  };
  power: {
    restart_plan: RestartPlan;
  };
  instance_id: string;
}

export interface AccountMeta {
  id: string;
  name: string;
  created_at: string;
  enabled: boolean;
}

export interface AccountSummary {
  id: string;
  name: string;
  enabled: boolean;
  is_default: boolean;
  created_at: string;
  runtime: RuntimeState;
  auth: AuthStatus;
  keepalive: KeepAliveStatus;
  points: PointsSnapshot;
  power: PowerStatus;
  scheduler: SchedulerStatus;
  last_error: string | null;
  updated_at: string;
}

export interface NotifySettings {
  enabled: boolean;
  wecomWebhook: string;
  cooldownMin: number;
}

export interface AccountDefaults {
  keepalive: {
    enabled: boolean;
    refreshSec: number;
  };
  points: {
    claim_time: string;
    catchup_on_start: boolean;
    poll_minutes: number;
  };
  auth: {
    autoRelogin: boolean;
    reloginDays: number;
  };
  power: {
    restart_plan: RestartPlan;
  };
}

export interface PublicSettings {
  notify: {
    enabled: boolean;
    has_webhook: boolean;
    cooldownMin: number;
  };
  defaults: AccountDefaults;
  api_base: string;
  task_concurrency: number;
}

export interface PanelInfo {
  user: string;
  auth_enabled: boolean;
  hint: boolean;
}

export interface GlobalStatus {
  time: string;
  version: string;
  build: string;
  offline: boolean;
  started_at: string;
  system: SystemSnapshot;
  accounts: AccountSummary[];
  default_account_id: string | null;
  notify: {
    enabled: boolean;
    has_webhook: boolean;
    cooldown_min: number;
  };
  defaults: AccountDefaults;
  panel: PanelInfo;
}

/** 兼容原单账号 /api/status 的顶层字段。 */
export interface LegacyStatus extends GlobalStatus {
  auth: AuthStatus;
  keepalive: KeepAliveStatus;
  points: PointsSnapshot;
  power: PowerStatus;
  scheduler: SchedulerStatus;
}

export interface MetaResponse {
  version: string;
  build: string;
  node: string;
  started_at: string;
  offline: boolean;
  data_dir: string;
  default_account_id: string | null;
  panel: PanelInfo;
  task_concurrency: number;
}

export interface MetricPoint {
  t: number;
  [key: string]: number | string | null;
}

export interface AccountMetrics {
  range: '24h' | '7d';
  points: Array<{ t: number; balance: number | null }>;
  keepalive: Array<{
    t: number;
    cycles: number | null;
    heartbeats: number | null;
    state: string | null;
    instance_status: number | null;
  }>;
  claims: Array<{
    at: string;
    date: string;
    status: string;
    balance: number | null;
    source: string | null;
  }>;
}

export interface SystemMetrics {
  range: '24h' | '7d';
  system: Array<{
    t: number;
    cpu_pct: number | null;
    mem_pct: number | null;
    disk_pct: number | null;
  }>;
}

export interface AccountLoginInput {
  account: string;
  password: string;
  remember?: boolean;
}

export interface AccountCreateInput extends AccountLoginInput {
  name?: string;
  enabled?: boolean;
}

export interface AccountPatchInput {
  name?: string;
  enabled?: boolean;
  default?: boolean;
}

export interface TokenImportInput {
  token: string;
}

export interface ApiOk<T = unknown> {
  ok: true;
  data: T;
}

export interface ApiErr {
  ok: false;
  error: string;
  code?: string;
}
