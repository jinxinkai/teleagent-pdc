import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AccountMeta, AccountSummary, AccountCreateInput } from '../../../shared/types';
import { accountPaths } from '../store/paths';
import { writeJson, ensureDirSync } from '../store/atomic';
import { defaultAccountState } from './state';
import { AccountRegistry } from './registry';
import { AccountRuntime, defaultConfigFromDefaults } from './runtime';
import type { SettingsService } from '../settings';
import type { Logger } from '../logger';
import type { Notifier } from '../platform/notify';
import { KeyedLock, type TaskQueue } from '../store/lock';
import type { MetricsService } from '../metrics';
import { HttpError } from '../errors';
import { createAccountSchema, patchAccountSchema } from '../validation';

export interface AccountManagerOptions {
  settings: SettingsService;
  log: Logger;
  notifier: Notifier;
  queue: TaskQueue;
  metrics: MetricsService;
}

function mask(account: string): string {
  if (!account) return '';
  if (/^\d{11}$/.test(account)) return `${account.slice(0, 3)}****${account.slice(7)}`;
  return account.length > 4 ? `${account.slice(0, 2)}***${account.slice(-1)}` : account;
}

export class AccountManager {
  private readonly registry: AccountRegistry;
  private readonly lifecycle = new KeyedLock();
  private readonly runtimes = new Map<string, AccountRuntime>();

  constructor(private readonly options: AccountManagerOptions) {
    this.registry = new AccountRegistry(options.log);
  }

  async init(): Promise<void> {
    await this.registry.init();
    const metas = this.registry.all();
    for (const meta of metas) {
      const runtime = new AccountRuntime({
        meta,
        settings: this.options.settings,
        log: this.options.log,
        notifier: this.options.notifier,
        queue: this.options.queue,
        metrics: this.options.metrics,
      });
      this.runtimes.set(meta.id, runtime);
      try {
        await runtime.init();
      } catch (error) {
        this.options.log.error('Account', `账号 ${meta.name} 初始化异常：${(error as Error).message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await this.registry.ensureDefault();
    const defaultId = this.registry.defaultId();
    await this.options.settings.setDefaultAccount(defaultId);
    this.options.log.info(
      'Account',
      metas.length ? `已加载 ${metas.length} 个账号（默认：${this.registry.defaultMeta()?.name || '无'}）` : '尚未添加账号',
    );
  }

  count(): number {
    return this.runtimes.size;
  }

  async list(): Promise<AccountSummary[]> {
    const defaultId = this.registry.defaultId();
    const out: AccountSummary[] = [];
    for (const meta of this.registry.all()) {
      const runtime = this.runtimes.get(meta.id);
      if (!runtime) continue;
      const summary = await runtime.status();
      summary.is_default = meta.id === defaultId;
      out.push(summary);
    }
    return out;
  }

  async summary(id: string): Promise<AccountSummary> {
    const runtime = this.get(id);
    const summary = await runtime.status();
    summary.is_default = id === this.registry.defaultId();
    return summary;
  }

  get(id: string): AccountRuntime {
    const runtime = this.runtimes.get(id);
    if (!runtime) throw new HttpError(404, '账号不存在', 'not_found');
    return runtime;
  }

  get metaId(): string | null {
    return this.registry.defaultId();
  }

  defaultId(): string | null {
    return this.registry.defaultId();
  }

  defaultRuntime(): AccountRuntime {
    const id = this.registry.defaultId();
    if (id) {
      const runtime = this.runtimes.get(id);
      if (runtime) return runtime;
    }
    const first = this.runtimes.values().next().value as AccountRuntime | undefined;
    if (!first) throw new HttpError(400, '尚未添加账号，请先添加账号', 'no_account');
    return first;
  }

  resolveRuntime(idOrUndefined: string | undefined | null): AccountRuntime {
    if (idOrUndefined) return this.get(idOrUndefined);
    return this.defaultRuntime();
  }

  async create(input: AccountCreateInput): Promise<{
    account: AccountSummary;
    login_ok: boolean;
    login_error?: string;
  }> {
    return this.lifecycle.run('accounts', async () => {
      const parsed = createAccountSchema.parse(input);
      const account = String(parsed.account).trim();
      const normalized = account.toLowerCase();
      for (const runtime of this.runtimes.values()) {
        if (runtime.rawConfig.auth.account.trim().toLowerCase() === normalized) {
          throw new HttpError(409, '该账号已存在', 'duplicate_account');
        }
      }
      const id = crypto.randomBytes(6).toString('hex');
      // 默认用登录用户名作为显示名，避免面板里出现一堆看不出是谁的掩码。
      const name = (parsed.name || account).trim().slice(0, 40);
      const meta: AccountMeta = {
        id,
        name,
        created_at: new Date().toISOString(),
        enabled: parsed.enabled !== false,
      };
      await this.registry.add(meta);

      let runtime!: AccountRuntime;
      try {
        ensureDirSync(accountPaths.dir(id));
        const config = defaultConfigFromDefaults(this.options.settings.defaults());
        config.auth.account = account;
        await writeJson(accountPaths.config(id), config);
        await writeJson(accountPaths.state(id), defaultAccountState());
        runtime = new AccountRuntime({
          meta,
          settings: this.options.settings,
          log: this.options.log,
          notifier: this.options.notifier,
          queue: this.options.queue,
          metrics: this.options.metrics,
        });
        this.runtimes.set(id, runtime);
        await runtime.init();
      } catch (error) {
        this.runtimes.delete(id);
        await this.registry.remove(id).catch(() => {});
        fs.rmSync(accountPaths.dir(id), { recursive: true, force: true });
        throw error;
      }

      let loginOk = false;
      let loginError: string | undefined;
      try {
        await runtime.login(account, parsed.password, parsed.remember !== false);
        loginOk = true;
      } catch (error) {
        loginError = (error as Error).message;
        this.options.log.warn('Account', `新账号 ${name} 创建成功，但登录失败：${loginError}`);
      }
      const summary = await this.summary(id);
      this.options.log.info('Account', `已添加账号 ${name}（${mask(account)}）${loginOk ? '，登录成功' : ''}`);
      return { account: summary, login_ok: loginOk, login_error: loginError };
    });
  }

  async patch(id: string, patch: unknown): Promise<AccountSummary> {
    return this.lifecycle.run('accounts', async () => {
      const parsed = patchAccountSchema.parse(patch);
      const current = this.registry.get(id);
      if (!current) throw new HttpError(404, '账号不存在', 'not_found');
      const updated = await this.registry.update(id, {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
      });
      this.get(id).setMeta(updated);
      if (parsed.default) {
        await this.registry.setDefault(id);
        await this.options.settings.setDefaultAccount(id);
      }
      return this.summary(id);
    });
  }

  async remove(id: string): Promise<{ ok: true }> {
    return this.lifecycle.run('accounts', async () => {
      const runtime = this.get(id);
      await runtime.dispose();
      this.runtimes.delete(id);
      await this.registry.remove(id);
      try {
        fs.rmSync(accountPaths.dir(id), { recursive: true, force: true });
      } catch (error) {
        this.options.log.warn('Account', `删除账号目录失败：${(error as Error).message}`);
      }
      await this.registry.ensureDefault();
      await this.options.settings.setDefaultAccount(this.registry.defaultId());
      this.options.log.info('Account', `已删除账号 ${id}`);
      return { ok: true };
    });
  }

  async setDefault(id: string): Promise<void> {
    await this.lifecycle.run('accounts', async () => {
      if (!this.runtimes.has(id)) throw new HttpError(404, '账号不存在', 'not_found');
      await this.registry.setDefault(id);
      await this.options.settings.setDefaultAccount(id);
    });
  }

  async disposeAll(): Promise<void> {
    await Promise.all([...this.runtimes.values()].map((runtime) => runtime.dispose().catch(() => {})));
    this.runtimes.clear();
  }
}
