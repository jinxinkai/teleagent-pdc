import type { AccountMeta } from '../../../shared/types';
import { dataPaths } from '../store/paths';
import { JsonStore } from '../store/atomic';
import type { Logger } from '../logger';
import { HttpError } from '../errors';
import { KeyedLock } from '../store/lock';

interface RegistryData {
  version: 1;
  default_account_id: string | null;
  accounts: AccountMeta[];
}

function emptyRegistry(): RegistryData {
  return { version: 1, default_account_id: null, accounts: [] };
}

export class AccountRegistry {
  private readonly store: JsonStore<RegistryData>;
  private readonly lock = new KeyedLock();
  private data: RegistryData = emptyRegistry();

  constructor(private readonly log: Logger) {
    this.store = new JsonStore<RegistryData>(dataPaths.registryFile, emptyRegistry, (file, error, backup) => {
      log.error('Registry', `账号注册表损坏已备份（${backup || file}）：${error.message}`);
    });
  }

  async init(): Promise<void> {
    await this.lock.run('registry', async () => {
      const raw = await this.store.read();
      const accounts = Array.isArray(raw.accounts)
        ? raw.accounts.filter((a): a is AccountMeta => !!a && typeof a.id === 'string' && /^[a-z0-9]{12}$/.test(a.id))
        : [];
      const seen = new Set<string>();
      const unique = accounts.filter((a) => {
        if (seen.has(a.id)) return false;
        seen.add(a.id);
        return true;
      });
      let defaultId = raw.default_account_id;
      if (!defaultId || !unique.some((a) => a.id === defaultId)) defaultId = unique[0]?.id ?? null;
      this.data = { version: 1, default_account_id: defaultId, accounts: unique };
      if (
        unique.length !== accounts.length ||
        defaultId !== raw.default_account_id ||
        raw.version !== 1
      ) {
        await this.store.write(this.data);
      }
    });
  }

  all(): AccountMeta[] {
    return this.data.accounts.map((a) => ({ ...a }));
  }

  get(id: string): AccountMeta | null {
    const found = this.data.accounts.find((a) => a.id === id);
    return found ? { ...found } : null;
  }

  defaultId(): string | null {
    return this.data.default_account_id;
  }

  defaultMeta(): AccountMeta | null {
    const id = this.defaultId();
    return id ? this.get(id) : null;
  }

  async add(meta: AccountMeta): Promise<void> {
    await this.lock.run('registry', async () => {
      if (this.data.accounts.some((a) => a.id === meta.id)) throw new HttpError(409, '账号已存在', 'exists');
      this.data = {
        ...this.data,
        accounts: [...this.data.accounts, meta],
        default_account_id: this.data.default_account_id || meta.id,
      };
      await this.store.write(this.data);
    });
  }

  async update(id: string, patch: Partial<Pick<AccountMeta, 'name' | 'enabled'>>): Promise<AccountMeta> {
    return this.lock.run('registry', async () => {
      const index = this.data.accounts.findIndex((a) => a.id === id);
      if (index < 0) throw new HttpError(404, '账号不存在', 'not_found');
      const current = this.data.accounts[index]!;
      const next: AccountMeta = { ...current, ...patch };
      const accounts = [...this.data.accounts];
      accounts[index] = next;
      this.data = { ...this.data, accounts };
      await this.store.write(this.data);
      return { ...next };
    });
  }

  async remove(id: string): Promise<AccountMeta> {
    return this.lock.run('registry', async () => {
      const found = this.get(id);
      if (!found) throw new HttpError(404, '账号不存在', 'not_found');
      const accounts = this.data.accounts.filter((a) => a.id !== id);
      const defaultId = this.data.default_account_id === id ? accounts[0]?.id ?? null : this.data.default_account_id;
      this.data = { ...this.data, accounts, default_account_id: defaultId };
      await this.store.write(this.data);
      return found;
    });
  }

  async setDefault(id: string | null): Promise<void> {
    await this.lock.run('registry', async () => {
      if (id && !this.data.accounts.some((a) => a.id === id)) throw new HttpError(404, '账号不存在', 'not_found');
      this.data = { ...this.data, default_account_id: id ?? this.data.accounts[0]?.id ?? null };
      await this.store.write(this.data);
      this.log.info('Registry', `默认账号已切换为 ${this.data.default_account_id || '无'}`);
    });
  }

  async ensureDefault(): Promise<void> {
    await this.lock.run('registry', async () => {
      if (this.data.default_account_id && this.get(this.data.default_account_id)) return;
      this.data = { ...this.data, default_account_id: this.data.accounts[0]?.id ?? null };
      await this.store.write(this.data);
    });
  }
}
