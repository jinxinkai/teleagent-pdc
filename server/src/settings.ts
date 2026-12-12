import fs from 'node:fs';
import type { AccountDefaults, NetworkSettings, NotifySettings, PublicSettings } from '../../shared/types';
import { API_BASE_DEFAULT, DEFAULT_ACCOUNT_DEFAULTS, DEFAULT_NETWORK_SETTINGS, DEFAULT_NOTIFY_COOLDOWN_MIN } from '../../shared/constants';
import { dataPaths } from './store/paths';
import { JsonStore, writeJson } from './store/atomic';
import { KeyedLock } from './store/lock';
import type { Logger } from './logger';
import { appSettingsSchema, type AppSettingsParsed, type SettingsPatch, settingsPatchSchema } from './validation';
import { setNetworkSettings } from './platform/http';

export interface AppSettings {
  version: 1;
  panel: { pass_hash: string };
  notify: NotifySettings;
  network: NetworkSettings;
  defaults: AccountDefaults;
  api_base: string;
  task_concurrency: number;
  default_account_id: string | null;
}

function cloneDefaults(): AccountDefaults {
  return structuredClone(DEFAULT_ACCOUNT_DEFAULTS);
}

export function defaultAppSettings(): AppSettings {
  return {
    version: 1,
    panel: { pass_hash: '' },
    notify: { enabled: false, wecomWebhook: '', dingtalkWebhook: '', dingtalkSecret: '', dingtalkKeyword: '', feishuWebhook: '', cooldownMin: DEFAULT_NOTIFY_COOLDOWN_MIN },
    network: { ...DEFAULT_NETWORK_SETTINGS },
    defaults: cloneDefaults(),
    api_base: process.env.TA_API_BASE || API_BASE_DEFAULT,
    task_concurrency: Number.parseInt(process.env.TA_TASK_CONCURRENCY || '2', 10) || 2,
    default_account_id: null,
  };
}

function mergeDeep<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const out = (Array.isArray(base) ? [...base] : { ...(base as object) }) as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    const current = out[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && current && typeof current === 'object' && !Array.isArray(current)) {
      out[key] = mergeDeep(current, value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as T;
}

export class SettingsService {
  private readonly store: JsonStore<AppSettings>;
  private readonly lock = new KeyedLock();
  private current: AppSettings;
  private legacyPanelHash = '';

  constructor(private readonly log: Logger) {
    this.store = new JsonStore<AppSettings>(dataPaths.appFile, defaultAppSettings, (file, error, backup) => {
      log.error('Settings', `配置文件损坏已备份（${backup || file}）：${error.message}`);
    });
    this.current = defaultAppSettings();
  }

  async init(): Promise<void> {
    const exists = fs.existsSync(dataPaths.appFile);
    const loaded = await this.store.read();
    const parsed = appSettingsSchema.safeParse(loaded);
    if (!parsed.success) {
      this.log.warn('Settings', `配置校验失败，使用默认值：${parsed.error.issues.map((i) => i.message).join('; ')}`);
      this.current = defaultAppSettings();
      await writeJson(dataPaths.appFile, this.current);
    } else {
      this.current = mergeDeep(defaultAppSettings(), parsed.data as AppSettings);
      if (!exists) await writeJson(dataPaths.appFile, this.current);
    }
    setNetworkSettings(this.current.network);
    this.legacyPanelHash = this.readLegacyPanelHash();
    if (this.legacyPanelHash) {
      this.log.warn('Settings', '检测到旧版 data/config.json（不迁移账号数据；仅面板密码哈希作为安全回退）');
    }
  }

  private readLegacyPanelHash(): string {
    try {
      const raw = JSON.parse(fs.readFileSync(dataPaths.legacyConfigFile, 'utf8')) as { panel?: { pass_hash?: string } };
      const hash = String(raw?.panel?.pass_hash || '').trim().toLowerCase();
      return /^[0-9a-f]{64}$/.test(hash) ? hash : '';
    } catch {
      return '';
    }
  }

  get(): Readonly<AppSettings> {
    return this.current;
  }

  getLegacyPanelHash(): string {
    return this.legacyPanelHash;
  }

  notify(): NotifySettings {
    return { ...this.current.notify };
  }

  defaults(): AccountDefaults {
    return structuredClone(this.current.defaults);
  }

  network(): NetworkSettings {
    return { ...this.current.network };
  }

  publicSettings(): PublicSettings {
    return {
      notify: {
        enabled: this.current.notify.enabled,
        has_webhook: !!this.current.notify.wecomWebhook,
        has_dingtalk: !!this.current.notify.dingtalkWebhook,
        has_dingtalk_secret: !!this.current.notify.dingtalkSecret,
        has_dingtalk_keyword: !!this.current.notify.dingtalkKeyword,
        has_feishu: !!this.current.notify.feishuWebhook,
        cooldownMin: this.current.notify.cooldownMin,
      },
      network: this.network(),
      defaults: this.defaults(),
      api_base: this.current.api_base,
      task_concurrency: this.current.task_concurrency,
    };
  }

  async update(patch: SettingsPatch): Promise<AppSettings> {
    return this.lock.run('settings', async () => {
      settingsPatchSchema.parse(patch);
      const next = mergeDeep(this.current, patch);
      const validated = appSettingsSchema.parse(next) as AppSettings;
      await writeJson(dataPaths.appFile, validated);
      this.current = validated;
      setNetworkSettings(this.current.network);
      this.log.info('Settings', '全局设置已保存');
      return this.current;
    });
  }

  async setDefaultAccount(id: string | null): Promise<void> {
    await this.lock.run('settings', async () => {
      const next = { ...this.current, default_account_id: id };
      const validated = appSettingsSchema.parse(next) as AppSettings;
      await writeJson(dataPaths.appFile, validated);
      this.current = validated;
    });
  }

  async setNotify(notify: NotifySettings): Promise<void> {
    await this.lock.run('settings', async () => {
      const next = appSettingsSchema.parse({ ...this.current, notify }) as AppSettings;
      await writeJson(dataPaths.appFile, next);
      this.current = next;
    });
  }

  async updateTaskConcurrency(value: number): Promise<void> {
    await this.lock.run('settings', async () => {
      const next = appSettingsSchema.parse({ ...this.current, task_concurrency: value }) as AppSettings;
      await writeJson(dataPaths.appFile, next);
      this.current = next;
    });
  }
}

export type { AppSettingsParsed };
