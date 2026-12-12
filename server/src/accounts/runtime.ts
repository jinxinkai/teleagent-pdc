import fs from 'node:fs';
import type {
  AccountConfig,
  AccountDefaults,
  AccountMeta,
  AccountSummary,
  AuthStatus,
  KeepAliveStatus,
  PowerStatus,
  PointsSnapshot,
  RuntimeState,
  SchedulerStatus,
} from '../../../shared/types';
import { DEFAULT_ACCOUNT_DEFAULTS } from '../../../shared/constants';
import { accountPaths } from '../store/paths';
import { JsonStore, ensureDirSync, writeBinaryAtomic, writeJson, writeTextAtomic } from '../store/atomic';
import { accountConfigPatchSchema, accountConfigSchema, type AccountConfigPatch } from '../validation';
import { AccountState, defaultAccountState } from './state';
import { Login } from '../platform/login';
import { Auth } from '../platform/auth';
import { Api } from '../platform/api';
import { KeepAlive } from '../platform/keepalive';
import { Power } from '../platform/power';
import { Scheduler } from '../platform/scheduler';
import { env } from '../env';
import type { Logger, ScopedLogger } from '../logger';
import type { Notifier } from '../platform/notify';
import { KeyedLock, type TaskQueue } from '../store/lock';
import type { MetricsService } from '../metrics';
import type { SettingsService } from '../settings';

export interface AccountRuntimeOptions {
  meta: AccountMeta;
  settings: SettingsService;
  log: Logger;
  notifier: Notifier;
  queue: TaskQueue;
  metrics: MetricsService;
}

export function defaultConfigFromDefaults(defaults: AccountDefaults = DEFAULT_ACCOUNT_DEFAULTS): AccountConfig {
  return {
    auth: {
      account: '',
      passwordEnc: '',
      autoRelogin: defaults.auth.autoRelogin,
      reloginDays: defaults.auth.reloginDays,
      tokenFile: '',
    },
    keepalive: {
      enabled: defaults.keepalive.enabled,
      mode: 'ticket',
      refreshSec: defaults.keepalive.refreshSec,
      relay: defaults.keepalive.relay,
      relayPingSec: defaults.keepalive.relayPingSec,
    },
    points: { ...defaults.points },
    power: { restart_plan: { ...defaults.power.restart_plan } },
    instance_id: '',
  };
}

type ConfigPatchInput = {
  auth?: Partial<AccountConfig['auth']>;
  keepalive?: Partial<AccountConfig['keepalive']>;
  points?: Partial<AccountConfig['points']>;
  power?: { restart_plan?: Partial<AccountConfig['power']['restart_plan']> };
  instance_id?: string;
};

function mergeConfig(current: AccountConfig, patch: ConfigPatchInput): AccountConfig {
  return {
    ...current,
    auth: { ...current.auth, ...(patch.auth || {}) },
    keepalive: { ...current.keepalive, ...(patch.keepalive || {}) },
    points: { ...current.points, ...(patch.points || {}) },
    power: {
      ...current.power,
      ...(patch.power || {}),
      restart_plan: patch.power?.restart_plan
        ? { ...current.power.restart_plan, ...patch.power.restart_plan }
        : current.power.restart_plan,
    },
    instance_id: patch.instance_id ?? current.instance_id,
  };
}

function mask(account: string): string {
  if (!account) return '';
  if (/^\d{11}$/.test(account)) return `${account.slice(0, 3)}****${account.slice(7)}`;
  return account.length > 4 ? `${account.slice(0, 2)}***${account.slice(-1)}` : account;
}

export class AccountRuntime {
  readonly id: string;
  private meta: AccountMeta;
  private log: ScopedLogger;
  private readonly configStore: JsonStore<AccountConfig>;
  private readonly stateStore: JsonStore<AccountState>;
  private readonly configLock = new KeyedLock();
  private config: AccountConfig;
  private runtime: RuntimeState = 'initializing';
  private lastError: string | null = null;
  private lastHandledToken: string | null = null;
  private tokenChain: Promise<void> = Promise.resolve();
  private disposed = false;
  private loginFlow!: Login;
  private auth!: Auth;
  private api!: Api;
  private ka!: KeepAlive;
  private scheduler!: Scheduler;
  private power!: Power;
  private metricsTimer: NodeJS.Timeout | null = null;
  private serviceTimer: NodeJS.Timeout | null = null;
  private thumbnailAt: number | null = null;

  constructor(private readonly options: AccountRuntimeOptions) {
    this.id = options.meta.id;
    this.meta = { ...options.meta };
    this.log = options.log.forAccount(this.id, this.meta.name);
    this.config = defaultConfigFromDefaults(options.settings.defaults());
    this.configStore = new JsonStore<AccountConfig>(accountPaths.config(this.id), () =>
      defaultConfigFromDefaults(options.settings.defaults()),
    );
    this.stateStore = new JsonStore<AccountState>(accountPaths.state(this.id), defaultAccountState);
  }

  get name(): string {
    return this.meta.name;
  }

  get enabled(): boolean {
    return this.meta.enabled;
  }

  get rawConfig(): AccountConfig {
    return structuredClone(this.config);
  }

  publicConfig(): Record<string, unknown> {
    return {
      auth: {
        autoRelogin: this.config.auth.autoRelogin,
        reloginDays: this.config.auth.reloginDays,
        tokenFile: this.config.auth.tokenFile,
        account_masked: mask(this.config.auth.account),
        has_password: !!this.config.auth.passwordEnc,
      },
      keepalive: { ...this.config.keepalive },
      points: { ...this.config.points },
      power: { restart_plan: { ...this.config.power.restart_plan } },
      instance_id: this.config.instance_id,
    };
  }

  async init(): Promise<void> {
    ensureDirSync(accountPaths.dir(this.id));
    this.thumbnailAt = await this.readThumbnailAt();
    try {
      const exists = fs.existsSync(accountPaths.config(this.id));
      const loaded = await this.configStore.read();
      const parsed = accountConfigSchema.safeParse(loaded);
      if (!parsed.success || !exists) {
        this.config = defaultConfigFromDefaults(this.options.settings.defaults());
        await writeJson(accountPaths.config(this.id), this.config);
      } else {
        this.config = mergeConfig(defaultConfigFromDefaults(this.options.settings.defaults()), parsed.data as ConfigPatchInput);
      }
      if (!fs.existsSync(accountPaths.state(this.id))) {
        await writeJson(accountPaths.state(this.id), defaultAccountState());
      }

      this.loginFlow = new Login({
        accountId: this.id,
        accountName: this.meta.name,
        log: this.options.log,
        tokenFile: this.config.auth.tokenFile,
      });
      this.auth = new Auth({
        accountId: this.id,
        accountName: this.meta.name,
        log: this.options.log,
        login: this.loginFlow,
        getConfig: () => this.config,
        updateConfig: (mutator) => this.mutateConfig(mutator),
      });
      this.api = new Api({
        accountId: this.id,
        accountName: this.meta.name,
        apiBase: this.options.settings.get().api_base,
        log: this.options.log,
        onAuthExpired: () => {
          void this.auth.reloginSaved().catch((error) => {
            this.log.warn('Auth', `会话失效后自动重登失败：${(error as Error).message}`);
          });
        },
      });
      this.ka = new KeepAlive({
        accountId: this.id,
        accountName: this.meta.name,
        auth: this.auth,
        log: this.options.log,
        notifier: this.options.notifier,
        queue: this.options.queue,
        getConfig: () => this.config,
        updateConfig: (mutator) => this.mutateConfig(mutator),
      });
      this.scheduler = new Scheduler({
        accountId: this.id,
        accountName: this.meta.name,
        log: this.options.log,
        api: this.api,
        notifier: this.options.notifier,
        queue: this.options.queue,
        getConfig: () => this.config,
        stateStore: this.stateStore,
        onClaim: (entry) => this.options.metrics.appendClaim(this.id, entry),
      });
      await this.scheduler.init();
      const initialState = await this.stateStore.read();
      this.power = new Power({
        accountId: this.id,
        accountName: this.meta.name,
        log: this.options.log,
        notifier: this.options.notifier,
        ka: this.ka,
        queue: this.options.queue,
        getConfig: () => this.config,
        isEnabled: () => this.meta.enabled,
        initialLastPlanDay: initialState.last_plan_day || '',
        setLastPlanDay: async (day) => {
          await this.stateStore.update((state) => ({ ...state, last_plan_day: day }));
        },
      });
      this.power.setBusyCheck(() => this.scheduler.isBusy());
      this.auth.onToken((jwt) => this.handleToken(jwt));
      this.startMetricsTimer();
      await this.auth.init();
      if (!this.auth.token) {
        this.runtime = 'stopped';
        this.lastError = this.auth.status().error;
      }
    } catch (error) {
      this.runtime = 'error';
      this.lastError = (error as Error).message;
      this.log.error('Account', `初始化失败：${this.lastError}`);
    }
  }

  private handleToken(jwt: string): void {
    this.tokenChain = this.tokenChain
      .then(() => this.applyToken(jwt))
      .catch((error) => {
        this.log.error('Auth', `应用登录态失败：${(error as Error).message}`);
      });
  }

  private async applyToken(jwt: string): Promise<void> {
    if (this.disposed) return;
    if (jwt === this.lastHandledToken && this.runtime === 'running') return;
    this.lastHandledToken = jwt;
    if (!this.meta.enabled) {
      this.runtime = 'stopped';
      return;
    }
    this.api.bindToken(jwt);
    this.ka.bindToken(jwt);
    if (env.offline) {
      this.runtime = 'running';
      this.lastError = null;
      this.log.warn('Account', 'TA_OFFLINE=1：跳过平台连接（仅本地自检）');
      return;
    }
    this.runtime = 'running';
    this.lastError = null;
    if (this.config.keepalive.enabled) this.ka.start(jwt);
    try {
      await this.api.refreshPoints();
    } catch (error) {
      this.log.warn('Points', `启动刷新积分失败：${(error as Error).message}`);
    }
    this.scheduler.start();
    void this.ka.pollServiceStatus().catch(() => {});
    this.startServiceTimer();
  }

  private startMetricsTimer(): void {
    if (this.metricsTimer) clearInterval(this.metricsTimer);
    this.metricsTimer = setInterval(() => {
      void this.sample();
    }, 60_000);
    this.metricsTimer.unref();
    void this.sample();
  }

  private startServiceTimer(): void {
    if (this.serviceTimer) clearInterval(this.serviceTimer);
    this.serviceTimer = setInterval(() => {
      void this.ka.pollServiceStatus().catch(() => {});
    }, 10 * 60_000);
    this.serviceTimer.unref();
  }

  private async sample(): Promise<void> {
    if (!this.auth?.token || !this.ka || !this.api) return;
    const ka = this.ka.status();
    await this.options.metrics
      .sampleAccount(this.id, {
        balance: this.api.pointsSnapshot().balance,
        cycles: ka.cycles,
        heartbeats: ka.heartbeats,
        state: ka.state,
        instance_status: ka.instance_status,
      })
      .catch(() => {});
  }

  async status(): Promise<AccountSummary> {
    if (!this.auth || !this.ka || !this.api || !this.power || !this.scheduler) {
      return this.fallbackStatus();
    }
    const scheduler = await this.scheduler.status();
    return {
      id: this.id,
      name: this.meta.name,
      enabled: this.meta.enabled,
      is_default: false,
      created_at: this.meta.created_at,
      runtime: this.runtime,
      auth: this.auth.status(),
      keepalive: this.ka.status(),
      points: this.api.pointsSnapshot(),
      power: this.power.status(),
      scheduler,
      desktop_thumbnail_at: this.thumbnailAt,
      last_error: this.lastError || this.auth.status().error || this.ka.status().last_error || this.api.pointsSnapshot().error || null,
      updated_at: new Date().toISOString(),
    };
  }

  private fallbackStatus(): AccountSummary {
    const auth: AuthStatus = {
      ok: false,
      expires_at: null,
      expires_text: '未知',
      days_left: null,
      source: 'none',
      account_masked: '',
      has_password: false,
      auto_relogin: false,
      relogin_days: 7,
      relogin_check_text: '未配置',
      error: this.lastError || '账号初始化失败',
      token_file: null,
    };
    const keepalive: KeepAliveStatus = {
      enabled: false,
      mode: 'ticket',
      state: 'off',
      refresh_sec: this.config.keepalive.refreshSec,
      instance_id: null,
      instance_status: null,
      instance_status_text: null,
      instance_status_reason: null,
      hibernation: null,
      instance_info: null,
      relay_state: 'off',
      relay_bound_at: null,
      relay_peer_online: null,
      relay_error: null,
      last_ticket_at: null,
      last_ticket_text: null,
      cycles: 0,
      healed: 0,
      heartbeats: 0,
      service_status: null,
      last_error: this.lastError,
      started_at: null,
      next_at: null,
      next_in_sec: null,
    };
    const points: PointsSnapshot = { balance: null, plan: null, updated_at: null, error: this.lastError };
    const power: PowerStatus = {
      restart_plan: { ...this.config.power.restart_plan },
      restart_plan_text: '无',
      plan_available: false,
    };
    const scheduler: SchedulerStatus = {
      claim_time: this.config.points.claim_time,
      poll_minutes: this.config.points.poll_minutes,
      next_claim_at: null,
      next_claim_text: null,
      last_result: null,
      last_claim_date: null,
      claiming: false,
      catchup_on_start: this.config.points.catchup_on_start,
    };
    return {
      id: this.id,
      name: this.meta.name,
      enabled: this.meta.enabled,
      is_default: false,
      created_at: this.meta.created_at,
      runtime: this.runtime,
      auth,
      keepalive,
      points,
      power,
      scheduler,
      desktop_thumbnail_at: this.thumbnailAt,
      last_error: this.lastError,
      updated_at: new Date().toISOString(),
    };
  }

  private async readThumbnailAt(): Promise<number | null> {
    try {
      const stat = await fs.promises.stat(accountPaths.thumbnail(this.id));
      return stat.mtimeMs;
    } catch {
      return null;
    }
  }

  async updateConfig(patch: AccountConfigPatch): Promise<AccountConfig> {
    return this.mutateConfig((current) =>
      mergeConfig(current, accountConfigPatchSchema.parse(patch) as ConfigPatchInput),
    );
  }

  private async mutateConfig(mutator: (current: AccountConfig) => AccountConfig): Promise<AccountConfig> {
    return this.configLock.run('config', async () => {
      const next = mutator(structuredClone(this.config));
      return this.writeConfig(next);
    });
  }

  private async replaceConfig(next: AccountConfig): Promise<AccountConfig> {
    return this.configLock.run('config', async () => this.writeConfig(next));
  }

  private async writeConfig(next: AccountConfig): Promise<AccountConfig> {
    const prev = this.config;
    const validated = accountConfigSchema.parse(next) as AccountConfig;
    await this.configStore.write(validated);
    this.config = validated;
    this.applyConfig(prev);
    return validated;
  }

  private applyConfig(prev: AccountConfig): void {
    const next = this.config;
    this.loginFlow?.setTokenFile(next.auth.tokenFile);
    this.ka?.applyConfig(next);
    this.power?.applyPlan(next.power.restart_plan);
    this.scheduler?.applyConfig(prev);
    if (this.meta.enabled && next.keepalive.enabled && this.auth?.token && this.ka && !this.ka.running) {
      this.ka.start(this.auth.token);
    }
    if (prev.auth.tokenFile !== next.auth.tokenFile) {
      void this.auth?.reloadTokenFile().catch(() => {});
    }
  }

  setMeta(meta: AccountMeta): void {
    const wasEnabled = this.meta.enabled;
    const renamed = this.meta.name !== meta.name;
    this.meta = { ...meta };
    if (renamed) this.log = this.options.log.forAccount(this.id, meta.name);
    if (wasEnabled !== meta.enabled) this.applyEnabled();
  }

  private applyEnabled(): void {
    if (!this.meta.enabled) {
      this.ka?.stop(true);
      this.scheduler?.dispose();
      if (this.serviceTimer) clearInterval(this.serviceTimer);
      this.serviceTimer = null;
      this.runtime = 'stopped';
      this.log.info('Account', '账号已停用');
      return;
    }
    this.log.info('Account', '账号已启用');
    if (this.auth?.token) this.handleToken(this.auth.token);
    else this.runtime = 'stopped';
  }

  async login(account: string, password: string, remember = true): Promise<AuthStatus> {
    if (env.offline) {
      const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 30 * 86400 })).toString('base64url');
      const token = `eyJhbGciOiJub25lIn0.${payload}.offline`;
      await this.replaceConfig({
        ...this.config,
        auth: { ...this.config.auth, account: String(account).trim() },
      });
      await writeTextAtomic(this.auth.jwtPath(), `${token}\n`).catch(() => {});
      this.auth.acceptJwt(token, 'password-login');
      this.lastError = null;
      this.log.warn('Account', 'TA_OFFLINE=1：已跳过真实登录，写入本地占位凭据');
      return this.auth.status();
    }
    const status = await this.auth.loginAndStore(account, password, { remember });
    this.lastError = null;
    return status;
  }

  async relogin(): Promise<AuthStatus> {
    return this.auth.reloginSaved();
  }

  async logout(): Promise<{ ok: true }> {
    const result = await this.auth.clearLogin();
    this.ka.stop(true);
    this.scheduler.dispose();
    if (this.serviceTimer) clearInterval(this.serviceTimer);
    this.serviceTimer = null;
    this.runtime = 'stopped';
    this.lastError = '已清除登录凭据';
    return result;
  }

  async importToken(token: string): Promise<AuthStatus> {
    const status = await this.auth.importToken(token);
    this.lastError = null;
    return status;
  }

  async listInstances() {
    return this.ka.listInstances();
  }

  async setInstanceId(instanceId: string): Promise<void> {
    await this.ka.setInstanceId(instanceId);
  }

  desktopThumbnailPath(): string {
    return accountPaths.thumbnail(this.id);
  }

  async saveDesktopThumbnail(image: Buffer): Promise<number> {
    await writeBinaryAtomic(this.desktopThumbnailPath(), image);
    this.thumbnailAt = Date.now();
    return this.thumbnailAt;
  }

  async metrics(range: '24h' | '7d') {
    return this.options.metrics.accountMetrics(this.id, range);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.metricsTimer) clearInterval(this.metricsTimer);
    if (this.serviceTimer) clearInterval(this.serviceTimer);
    this.metricsTimer = null;
    this.serviceTimer = null;
    this.ka?.dispose();
    this.scheduler?.dispose();
    this.power?.dispose();
    this.auth?.dispose();
  }

  // 暴露给路由的模块
  get keepalive(): KeepAlive {
    return this.ka;
  }

  get apiClient(): Api {
    return this.api;
  }

  get authModule(): Auth {
    return this.auth;
  }

  get schedulerModule(): Scheduler {
    return this.scheduler;
  }

  get powerModule(): Power {
    return this.power;
  }
}
