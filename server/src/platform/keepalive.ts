import type { AccountConfig, InstanceInfo, KeepAliveState, KeepAliveStatus, ServiceStatusSnapshot } from '../../../shared/types';
import { BUSY_STATUSES, MANAGER_BASE, MIN_HEARTBEAT_SEC, MIN_REFRESH_SEC, RUNNING_STATUSES, STATUS_TEXT, TRANSITIONAL_STATUSES, hibernationState, instanceStatusText } from '../../../shared/constants';
import { env } from '../env';
import type { Logger } from '../logger';
import type { Auth } from './auth';
import { PlatformError, humanAgo, requestRaw, sleep } from './http';
import { SingleFlight, TaskQueue } from '../store/lock';
import { CloudRelay } from './relay';

export interface NotifierLike {
  event: (
    key: string,
    title: string,
    content: string,
    cooldownMin?: number,
    ctx?: { accountId: string; accountName: string },
  ) => Promise<unknown>;
}

export interface KeepAliveOptions {
  accountId: string;
  accountName: string;
  auth: Auth;
  log: Logger;
  notifier: NotifierLike;
  queue: TaskQueue;
  getConfig: () => AccountConfig;
  updateConfig: (mutator: (config: AccountConfig) => AccountConfig) => Promise<AccountConfig>;
  managerBase?: string;
}

interface ActionResponse {
  data?: unknown;
  [key: string]: unknown;
}

export class KeepAlive {
  private readonly managerBase: string;
  private jwt: string | null = null;
  private instanceId: string | null = null;
  private instanceInfo: InstanceInfo | null = null;
  private instanceStatus: number | null = null;
  private statusReason: number | null = null;
  private enabled: boolean;
  private refreshSec: number;
  private ticketMode: boolean;
  private relayEnabled: boolean;
  private relayPingSec: number;
  private readonly relay: CloudRelay;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastQueueHeartbeat = 0;
  private state: KeepAliveState = 'off';
  private lastTicketAt: number | null = null;
  private lastError = '';
  private cycles = 0;
  private healCount = 0;
  private heartbeatCount = 0;
  private serviceStatusSnap: ServiceStatusSnapshot | null = null;
  private stopped = true;
  private loopPromise: Promise<void> | null = null;
  private runId = 0;
  private pendingStart = false;
  private startedAt: number | null = null;
  private nextAt: number | null = null;
  private restartingUntil = 0;
  private wake: (() => void) | null = null;
  private readonly roundFlight = new SingleFlight();
  private readonly actionFlight = new SingleFlight();

  constructor(private readonly options: KeepAliveOptions) {
    this.managerBase = options.managerBase || MANAGER_BASE;
    const c = options.getConfig();
    this.enabled = c.keepalive.enabled !== false;
    this.refreshSec = Math.max(MIN_REFRESH_SEC, Number(c.keepalive.refreshSec) || 300);
    this.ticketMode = (c.keepalive.mode || 'ticket') === 'ticket';
    this.relayEnabled = c.keepalive.relay !== false;
    this.relayPingSec = Math.max(10, Number(c.keepalive.relayPingSec) || 30);
    this.relay = new CloudRelay({
      accountId: options.accountId,
      accountName: options.accountName,
      log: options.log,
      pingSec: this.relayPingSec,
    });
  }

  private ctx() {
    return { accountId: this.options.accountId, accountName: this.options.accountName };
  }

  private log() {
    return this.options.log;
  }

  /** 只有保活与中继同时开启时才绑定云端会话；关闭后必须彻底断开，避免抢掉网页端会话。 */
  private relayAllowed(): boolean {
    return this.enabled && this.relayEnabled && !env.offline;
  }

  get running(): boolean {
    return !this.stopped;
  }

  get token(): string | null {
    return this.jwt;
  }

  get instance(): InstanceInfo | null {
    return this.instanceInfo;
  }

  status(): KeepAliveStatus {
    const now = Date.now();
    const relay = this.relay.status();
    return {
      enabled: this.enabled,
      mode: this.ticketMode ? 'ticket' : 'claim',
      state: this.state,
      refresh_sec: this.refreshSec,
      instance_id: this.instanceId,
      instance_status: this.instanceStatus,
      instance_status_text: instanceStatusText(this.instanceStatus),
      instance_status_reason: this.statusReason,
      hibernation: hibernationState(this.instanceStatus, this.statusReason),
      instance_info: this.instanceInfo,
      last_ticket_at: this.lastTicketAt,
      last_ticket_text: humanAgo(this.lastTicketAt),
      cycles: this.cycles,
      healed: this.healCount,
      heartbeats: this.heartbeatCount,
      relay_state: this.relayAllowed() ? relay.state : 'off',
      relay_bound_at: relay.bound_at,
      relay_peer_online: relay.peer_online,
      relay_error: relay.last_error,
      service_status: this.serviceStatusSnap,
      last_error: this.lastError || null,
      started_at: this.startedAt,
      next_at: this.nextAt,
      next_in_sec: this.nextAt ? Math.max(0, Math.round((this.nextAt - now) / 1000)) : null,
    };
  }

  applyConfig(config: AccountConfig): void {
    const wasEnabled = this.enabled;
    this.enabled = config.keepalive.enabled !== false;
    this.refreshSec = Math.max(MIN_REFRESH_SEC, Number(config.keepalive.refreshSec) || 300);
    this.ticketMode = (config.keepalive.mode || 'ticket') === 'ticket';
    this.relayEnabled = config.keepalive.relay !== false;
    this.relayPingSec = Math.max(10, Number(config.keepalive.relayPingSec) || 30);
    this.relay.setPingSec(this.relayPingSec);
    if (!this.relayAllowed()) {
      this.relay.stop();
    } else {
      this.relay.ensure(this.jwt, this.instanceId);
    }
    if (!this.enabled) {
      this.stop(true);
    } else if (!wasEnabled) {
      this.start(this.jwt);
    }
  }

  bindToken(jwt: string | null): void {
    this.jwt = jwt;
    if (!jwt || !this.relayAllowed()) {
      this.relay.stop();
      return;
    }
    this.relay.ensure(jwt, this.instanceId);
  }

  async toggle(): Promise<{ enabled: boolean }> {
    const next = !this.enabled;
    await this.options.updateConfig((config) => ({
      ...config,
      keepalive: { ...config.keepalive, enabled: next },
    }));
    this.enabled = next;
    if (next) this.start(this.jwt);
    else this.stop(true);
    return { enabled: next };
  }

  start(jwt?: string | null): void {
    if (env.offline) {
      this.state = 'off';
      this.lastError = '';
      this.log().warn('KeepAlive', 'TA_OFFLINE=1：保活循环未启动', this.ctx());
      return;
    }
    this.jwt = jwt ?? this.jwt ?? this.options.auth.token;
    if (!this.enabled) {
      this.log().info('KeepAlive', '保活未启用（配置）', this.ctx());
      return;
    }
    if (!this.jwt) {
      this.log().warn('KeepAlive', '无凭据，保活未启动', this.ctx());
      return;
    }
    if (this.loopPromise) {
      // 停止尚未完成时再次启动：等旧循环退出后由 finally 接力，避免出现两个循环。
      if (this.stopped) this.pendingStart = true;
      return;
    }
    this.stopped = false;
    this.pendingStart = false;
    this.state = 'starting';
    this.startedAt = Date.now();
    this.startHeartbeatTimer();
    if (this.relayAllowed()) this.relay.ensure(this.jwt, this.instanceId);
    else this.relay.stop();
    this.log().info('KeepAlive', `保活启动（模式 ${this.ticketMode ? 'ticket' : 'claim'}，间隔 ${this.refreshSec}s）`, this.ctx());
    const runId = ++this.runId;
    const task = this.loop(runId)
      .catch((error) => {
        this.state = 'error';
        this.lastError = (error as Error).message;
        this.log().error('KeepAlive', `循环异常: ${this.lastError}`, this.ctx());
      })
      .finally(() => {
        if (this.loopPromise === task) this.loopPromise = null;
        if (this.pendingStart) {
          this.pendingStart = false;
          this.start();
        }
      });
    this.loopPromise = task;
  }

  stop(keepDisabled = false): void {
    this.stopped = true;
    this.state = 'off';
    this.nextAt = null;
    this.wake?.();
    this.relay.stop();
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (!keepDisabled) this.lastTicketAt = null;
    this.log().info('KeepAlive', '保活已停止', this.ctx());
  }

  private startHeartbeatTimer(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      if (!this.enabled || !this.jwt || !this.instanceId) return;
      void this.sendHeartbeat().catch(() => {});
    }, MIN_HEARTBEAT_SEC * 1000);
    this.heartbeatTimer.unref();
  }

  private interruptibleSleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }

  private async loop(runId: number): Promise<void> {
    while (!this.stopped && runId === this.runId) {
      if (!this.enabled) {
        this.state = 'off';
        await this.interruptibleSleep(10_000);
        continue;
      }
      try {
        await this.roundFlight.run('round', () => this.ticketRound());
        if (this.cycles === 1 || this.cycles % 6 === 0) {
          this.log().info(
            'KeepAlive',
            `保活中（第 ${this.cycles} 轮换票，实例${STATUS_TEXT[this.instanceStatus ?? -1] || this.instanceStatus}）`,
            this.ctx(),
          );
        }
      } catch (error) {
        this.state = 'error';
        this.lastError = (error as Error).message;
        this.log().warn('KeepAlive', `本轮保活失败：${this.lastError.slice(0, 160)}`, this.ctx());
        if (/401|失效|过期|4001/.test(this.lastError)) {
          this.jwt = this.options.auth.token;
        }
      }
      this.nextAt = Date.now() + this.refreshSec * 1000;
      await this.interruptibleSleep(this.refreshSec * 1000);
    }
  }

  // ---------- 实例 API ----------
  private async managerRequest<T = ActionResponse>(
    method: 'GET' | 'POST',
    pathname: string,
    body?: unknown,
    options: { allowEmpty?: boolean } = {},
  ): Promise<T> {
    if (env.offline) throw new PlatformError('TA_OFFLINE=1：平台接口已禁用');
    if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
    const res = await requestRaw({
      base: this.managerBase,
      path: pathname,
      method,
      token: this.jwt,
      body,
      timeoutMs: 20_000,
    });
    let json: Record<string, unknown> | null = null;
    try {
      json = res.text ? (JSON.parse(res.text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    const code = json?.code;
    const err = json?.error as { code?: string | number; message?: string } | undefined;
    if (res.status === 401 || String(code) === '4001' || String(err?.code) === '4001') {
      throw new PlatformError('云端登录已失效，请重新登录', { status: res.status, authExpired: true });
    }
    if (res.status < 200 || res.status >= 300) {
      throw new PlatformError(err?.message || `HTTP ${res.status}`, { status: res.status, code: err?.code ?? null });
    }
    if (code !== undefined && !['0', '200'].includes(String(code))) {
      throw new PlatformError(err?.message || `实例服务返回 code=${code}`, { status: res.status, code: code as string });
    }
    if (err && err.code !== undefined && String(err.code) !== '0') {
      throw new PlatformError(err.message || `实例服务返回错误 code=${err.code}`, { status: res.status, code: err.code });
    }
    if (!json) {
      if (options.allowEmpty) return null as T;
      throw new PlatformError('实例服务响应格式异常', { status: res.status });
    }
    return (json as T) ?? (null as T);
  }

  async listInstances(): Promise<InstanceInfo[]> {
    const body = await this.managerRequest<{ data?: InstanceInfo[] }>('GET', '/instance/list');
    const list = Array.isArray(body.data) ? body.data : [];
    if (list.some((x) => !x || typeof x.id !== 'string' || !x.id.trim())) {
      throw new PlatformError('实例列表格式异常');
    }
    return list;
  }

  async resolveInstance(): Promise<InstanceInfo> {
    const list = await this.listInstances();
    if (!list.length) throw new PlatformError('账号名下没有实例');
    const configured = this.options.getConfig().instance_id;
    let instance = configured ? list.find((x) => x.id === configured) : list[0];
    if (!instance) {
      if (configured) this.log().warn('KeepAlive', `配置的实例 ${configured} 不存在，改用第一个实例`, this.ctx());
      instance = list[0];
    }
    this.instanceId = instance.id;
    this.instanceStatus = typeof instance.status === 'number' ? instance.status : null;
    this.statusReason = typeof instance.statusReason === 'number' ? instance.statusReason : null;
    this.instanceInfo = instance;
    if (this.jwt && this.relayAllowed()) this.relay.ensure(this.jwt, instance.id);
    return instance;
  }

  private async createInstance(): Promise<InstanceInfo | null> {
    const body = await this.managerRequest<{ data?: InstanceInfo }>('POST', '/instance/create', {}, { allowEmpty: true });
    const created = body?.data;
    if (created?.id) {
      this.instanceId = created.id;
      this.instanceStatus = typeof created.status === 'number' ? created.status : null;
      this.statusReason = typeof created.statusReason === 'number' ? created.statusReason : null;
      this.instanceInfo = created;
      if (this.jwt && this.relayAllowed()) this.relay.ensure(this.jwt, created.id);
      this.log().warn('KeepAlive', `已重新分配实例：${created.id}（status=${String(created.status)}）`, this.ctx());
      void this.options.notifier.event(
        'recreated',
        '云电脑资源已重新分配',
        `账号：${this.options.accountName}\n新实例：${created.id}\n时间：${new Date().toLocaleString('zh-CN')}`,
        10,
        this.ctx(),
      );
      return created;
    }
    this.log().warn('KeepAlive', 'instance/create 未返回实例标识', this.ctx());
    return null;
  }

  async connectTicket(): Promise<string> {
    if (!this.instanceId) await this.resolveInstance();
    const body = await this.managerRequest<{ data?: { connectURL?: string } }>('POST', '/instance/connect', {
      id: this.instanceId,
    });
    const url = body.data?.connectURL;
    if (!url) throw new PlatformError('connect 未返回 connectURL');
    try {
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('协议不正确');
    } catch {
      throw new PlatformError('connectURL 不是有效的网页地址');
    }
    return url;
  }

  async freshConnectUrl(): Promise<string> {
    if (!this.instanceId) await this.resolveInstance();
    return this.connectTicket();
  }

  async startInstance(): Promise<unknown> {
    if (!this.instanceId) await this.resolveInstance();
    const body = await this.managerRequest<{ data?: unknown }>('POST', '/instance/start', { id: this.instanceId }, { allowEmpty: true });
    this.log().info(
      'KeepAlive',
      `instance/start 已受理${body?.data && typeof body.data === 'object' && 'status' in body.data ? `（status=${String((body.data as { status?: unknown }).status)}）` : ''}`,
      this.ctx(),
    );
    return body?.data ?? null;
  }

  private async waitReady(maxMs = 90_000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      if (this.stopped) return false;
      try {
        const instance = await this.resolveInstance();
        if (instance.status != null && RUNNING_STATUSES.has(instance.status)) return true;
        if (instance.status === 5 && Date.now() - this.lastQueueHeartbeat >= 30_000 && this.instanceId) {
          this.lastQueueHeartbeat = Date.now();
          await this.managerRequest('POST', '/instance/heartbeat', { id: this.instanceId }, { allowEmpty: true }).catch(() => {});
        }
      } catch {
        /* 单次失败忽略 */
      }
      await sleep(6000);
    }
    return false;
  }

  private async ensureRunning(instance: InstanceInfo): Promise<void> {
    const status = instance.status;
    this.log().warn('KeepAlive', `实例状态 ${status}（${STATUS_TEXT[status ?? -1] || '非运行'}），调用 start 拉起…`, this.ctx());
    void this.options.notifier.event(
      'down',
      '云电脑掉线，正在自动拉起',
      `账号：${this.options.accountName}\n实例：${this.instanceId}\n状态：${STATUS_TEXT[status ?? -1] || status}\n时间：${new Date().toLocaleString('zh-CN')}`,
      undefined,
      this.ctx(),
    );
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      try {
        await this.startInstance();
      } catch (error) {
        this.log().warn('KeepAlive', `start 第 ${i + 1} 次失败：${(error as Error).message}`, this.ctx());
      }
      ok = await this.waitReady(90_000);
      if (!ok) await sleep(5000);
    }
    if (!ok) throw new PlatformError('实例拉起超时');
    this.healCount++;
    this.log().info('KeepAlive', '🎉 实例已回到运行中（自愈完成）', this.ctx());
    void this.options.notifier.event(
      'up',
      '云电脑已自动拉起',
      `账号：${this.options.accountName}\n实例：${this.instanceId}\n时间：${new Date().toLocaleString('zh-CN')}`,
      1,
      this.ctx(),
    );
  }

  private async ticketRound(): Promise<string | null> {
    let instance: InstanceInfo;
    try {
      instance = await this.resolveInstance();
    } catch (error) {
      if (/没有实例/.test((error as Error).message)) {
        this.log().warn('KeepAlive', '账号名下没有实例，尝试 create 重新分配', this.ctx());
        await this.createInstance();
        instance = await this.resolveInstance();
      } else {
        throw error;
      }
    }
    let status = instance.status;
    const hibernation = hibernationState(status, this.statusReason);
    if (hibernation === 'recycled') {
      this.state = 'healing';
      this.log().warn('KeepAlive', `实例资源已被回收（statusReason=${this.statusReason}），尝试 create`, this.ctx());
      void this.options.notifier.event(
        'recycled',
        '云电脑资源已被回收',
        `账号：${this.options.accountName}\n实例：${this.instanceId}\n时间：${new Date().toLocaleString('zh-CN')}\n正在尝试重新分配资源。`,
        10,
        this.ctx(),
      );
      await this.createInstance();
      instance = await this.resolveInstance();
      status = instance.status;
    }
    if (status != null && BUSY_STATUSES.has(status)) {
      this.state = 'healing';
      this.log().info('KeepAlive', `实例${STATUS_TEXT[status]}，等待平台完成`, this.ctx());
      return null;
    }
    if (status != null && TRANSITIONAL_STATUSES.has(status)) {
      this.state = 'starting';
      this.log().info('KeepAlive', `实例${STATUS_TEXT[status]}，等待就绪`, this.ctx());
      return null;
    }
    if (status == null || !RUNNING_STATUSES.has(status)) {
      this.state = 'healing';
      if (Date.now() < this.restartingUntil) {
        this.log().info('KeepAlive', `平台重启/重置进行中（实例${instanceStatusText(status) || status}），等待恢复`, this.ctx());
        return null;
      }
      if (hibernation === 'hibernated') {
        this.log().warn('KeepAlive', `检测到实例已休眠（statusReason=${this.statusReason}），立即拉起`, this.ctx());
        void this.options.notifier.event(
          'hibernated',
          '云电脑已休眠',
          `账号：${this.options.accountName}\n实例：${this.instanceId}\nstatusReason：${this.statusReason ?? '未知'}\n时间：${new Date().toLocaleString('zh-CN')}\n已自动拉起，请检查保活策略是否仍被平台回收。`,
          10,
          this.ctx(),
        );
      }
      await this.ensureRunning(instance);
      instance = await this.resolveInstance();
    }

    try {
      await this.sendHeartbeat();
    } catch {
      /* 心跳失败不阻断换票 */
    }

    let url: string | null = null;
    for (let i = 0; i < 3; i++) {
      try {
        url = await this.connectTicket();
        break;
      } catch (error) {
        this.log().warn('KeepAlive', `换票第 ${i + 1} 次失败：${(error as Error).message.slice(0, 120)}`, this.ctx());
        await sleep(4000);
      }
    }
    if (!url) throw new PlatformError('换票失败');
    this.lastTicketAt = Date.now();
    this.instanceStatus = typeof instance.status === 'number' ? instance.status : this.instanceStatus;
    this.state = 'online';
    this.cycles++;
    this.lastError = '';
    return url;
  }

  async reconnect(): Promise<{ ok: boolean; state: KeepAliveState; error?: string }> {
    // 暂停状态下的「立即保活」只跑一轮，不改变开关，也不重新绑定中继。
    if (!this.enabled) {
      try {
        await this.roundFlight.run('round', () => this.ticketRound());
        return { ok: !this.lastError, state: this.state, error: this.lastError || undefined };
      } catch (error) {
        this.lastError = (error as Error).message;
        this.state = 'error';
        return { ok: false, state: this.state, error: this.lastError };
      }
    }
    if (this.loopPromise) {
      // 已有循环在跑：唤醒休眠立即进入下一轮，或直接复用当前轮的结果。
      if (this.stopped) this.pendingStart = true;
      this.wake?.();
      return { ok: !this.lastError, state: this.state, error: this.lastError || undefined };
    }
    this.stopped = false;
    try {
      await this.roundFlight.run('round', () => this.ticketRound());
      const result = { ok: !this.lastError, state: this.state, error: this.lastError || undefined };
      if (!this.loopPromise) this.start(this.jwt);
      return result;
    } catch (error) {
      this.lastError = (error as Error).message;
      this.state = 'error';
      this.stopped = true;
      return { ok: false, state: this.state, error: this.lastError };
    }
  }

  async platformRestart(): Promise<{ ok: true; via: string; data: unknown }> {
    return this.options.queue.run(() =>
      this.actionFlight.run('restart', async () => {
        if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
        if (!this.instanceId) await this.resolveInstance();
        this.log().warn('KeepAlive', `调用平台重启接口（instance/restart，实例 ${this.instanceId}）…`, this.ctx());
        const body = await this.managerRequest<{ data?: unknown }>('POST', '/instance/restart', { id: this.instanceId }, { allowEmpty: true });
        this.restartingUntil = Date.now() + 180_000;
        this.state = 'healing';
        void this.options.notifier.event(
          'restart',
          '云电脑平台重启已下发',
          `账号：${this.options.accountName}\n接口：instance/restart\n实例：${this.instanceId}\n时间：${new Date().toLocaleString('zh-CN')}`,
          60,
          this.ctx(),
        );
        this.log().warn('KeepAlive', '平台重启已受理，服务将随系统自动启动', this.ctx());
        return { ok: true as const, via: 'instance/restart', data: body?.data ?? null };
      }),
    );
  }

  async platformRebuild(): Promise<{ ok: true; via: string; data: unknown }> {
    return this.options.queue.run(() =>
      this.actionFlight.run('rebuild', async () => {
        if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
        if (!this.instanceId) await this.resolveInstance();
        this.log().warn('KeepAlive', `调用重置接口（instance/rebuild，实例 ${this.instanceId}）…`, this.ctx());
        const body = await this.managerRequest<{ data?: unknown }>('POST', '/instance/rebuild', { id: this.instanceId }, { allowEmpty: true });
        this.restartingUntil = Date.now() + 300_000;
        this.state = 'healing';
        void this.options.notifier.event(
          'rebuild',
          '云电脑重置已下发',
          `账号：${this.options.accountName}\n接口：instance/rebuild\n实例：${this.instanceId}\n时间：${new Date().toLocaleString('zh-CN')}\n注意：系统盘安装的软件与数据将被清除。`,
          60,
          this.ctx(),
        );
        this.log().warn('KeepAlive', '重置已受理，约 2 分钟完成，历史任务/工作空间/设置保留', this.ctx());
        return { ok: true as const, via: 'instance/rebuild', data: body?.data ?? null };
      }),
    );
  }

  async platformCancel(): Promise<{ ok: true; via: string; data: unknown }> {
    return this.options.queue.run(() =>
      this.actionFlight.run('cancel', async () => {
        if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
        if (!this.instanceId) await this.resolveInstance();
        this.log().warn('KeepAlive', `取消排队（instance/cancel，实例 ${this.instanceId}）`, this.ctx());
        const body = await this.managerRequest<{ data?: unknown }>('POST', '/instance/cancel', { id: this.instanceId }, { allowEmpty: true });
        this.log().warn('KeepAlive', '取消已受理', this.ctx());
        return { ok: true as const, via: 'instance/cancel', data: body?.data ?? null };
      }),
    );
  }

  async sendHeartbeat(): Promise<{ ok: boolean; results: Record<string, string> }> {
    if (!this.jwt || !this.instanceId) return { ok: false, results: {} };
    const results: Record<string, string> = {};
    for (const endpoint of ['refresh', 'heartbeat']) {
      try {
        await this.managerRequest('POST', `/instance/${endpoint}`, { id: this.instanceId }, { allowEmpty: true });
        results[endpoint] = 'ok';
      } catch (error) {
        results[endpoint] = (error as Error).message.slice(0, 80);
      }
    }
    this.heartbeatCount++;
    return { ok: true, results };
  }

  async pollServiceStatus(): Promise<ServiceStatusSnapshot> {
    try {
      const body = await this.managerRequest<{ data?: unknown }>('GET', '/service/status');
      this.serviceStatusSnap = { ok: true, at: Date.now(), data: body?.data ?? body ?? null };
    } catch (error) {
      this.serviceStatusSnap = { ok: false, at: Date.now(), error: (error as Error).message.slice(0, 140) };
    }
    return this.serviceStatusSnap;
  }

  async setInstanceId(instanceId: string): Promise<void> {
    await this.options.updateConfig((config) => ({ ...config, instance_id: instanceId }));
    this.instanceId = instanceId || null;
    this.instanceStatus = null;
    this.instanceInfo = null;
    if (this.relayAllowed() && this.jwt && this.instanceId) this.relay.ensure(this.jwt, this.instanceId);
    else this.relay.stop();
    this.log().info('KeepAlive', instanceId ? `已切换实例：${instanceId}` : '已恢复自动选择实例', this.ctx());
  }

  dispose(): void {
    this.stop(true);
    this.runId++;
    this.pendingStart = false;
    this.loopPromise = null;
  }
}
