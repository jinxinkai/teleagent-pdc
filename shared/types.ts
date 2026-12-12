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

export type HibernationState = 'hibernated' | 'recycled' | null;
export type RelayState = 'off' | 'connecting' | 'bound' | 'error';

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
  instance_status_reason: number | null;
  hibernation: HibernationState;
  instance_info: InstanceInfo | null;
  last_ticket_at: number | null;
  last_ticket_text: string | null;
  cycles: number;
  healed: number;
  heartbeats: number;
  relay_state: RelayState;
  relay_bound_at: number | null;
  relay_peer_online: boolean | null;
  relay_error: string | null;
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
    /** 保持 TeleAgent 云端中继会话（新保活机制，默认开启） */
    relay: boolean;
    /** 中继 WebSocket ping 间隔（秒） */
    relayPingSec: number;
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
  /** `desktop-session` 最近一次上传云电脑缩略图的时间；没有上传过为 null。 */
  desktop_thumbnail_at: number | null;
  last_error: string | null;
  updated_at: string;
}

export interface NotifySettings {
  enabled: boolean;
  wecomWebhook: string;
  dingtalkWebhook: string;
  /** 钉钉加签密钥（SEC 开头），留空表示机器人只用了关键词或 IP 白名单 */
  dingtalkSecret: string;
  /** 钉钉自定义关键词，会附加到消息正文里 */
  dingtalkKeyword: string;
  feishuWebhook: string;
  cooldownMin: number;
}

export interface AccountDefaults {
  keepalive: {
    enabled: boolean;
    refreshSec: number;
    relay: boolean;
    relayPingSec: number;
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

export interface NetworkSettings {
  timeoutSec: number;
  retries: number;
  retryDelayMs: number;
}

export interface PublicSettings {
  notify: {
    enabled: boolean;
    has_webhook: boolean;
    has_dingtalk: boolean;
    has_dingtalk_secret: boolean;
    has_dingtalk_keyword: boolean;
    has_feishu: boolean;
    cooldownMin: number;
  };
  network: NetworkSettings;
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
  accounts: AccountSummary[];
  default_account_id: string | null;
  notify: {
    enabled: boolean;
    has_webhook: boolean;
    has_dingtalk: boolean;
    has_feishu: boolean;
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
