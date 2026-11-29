import fs from 'node:fs';
import type { AccountConfig, AuthSource, AuthStatus } from '../../../shared/types';
import type { Logger } from '../logger';
import { writeTextAtomic } from '../store/atomic';
import { SingleFlight } from '../store/lock';
import type { Login } from './login';

export interface AuthDeps {
  accountId: string;
  accountName: string;
  log: Logger;
  login: Login;
  getConfig: () => AccountConfig;
  updateConfig: (mutator: (config: AccountConfig) => AccountConfig) => Promise<AccountConfig>;
}

function decodeExp(jwt: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] || '', 'base64url').toString('utf8')) as { exp?: number };
    const exp = Number(payload.exp);
    return Number.isFinite(exp) && exp > 0 ? exp : null;
  } catch {
    return null;
  }
}

export class Auth {
  private jwt: string | null = null;
  private jwtExp: number | null = null;
  private source: AuthSource = 'none';
  private error: string | null = null;
  private lastTokenMtime = 0;
  private timer: NodeJS.Timeout | null = null;
  private lastReloginCheck = 0;
  private readonly flight = new SingleFlight();
  private readonly listeners: Array<(jwt: string) => void> = [];

  constructor(private readonly deps: AuthDeps) {}

  get token(): string | null {
    return this.jwt;
  }

  onToken(fn: (jwt: string) => void): void {
    this.listeners.push(fn);
  }

  private log() {
    return this.deps.log;
  }

  jwtPath(): string {
    return this.deps.getConfig().auth.tokenFile || this.deps.login.jwtPath();
  }

  expiryText(): string {
    if (!this.jwtExp) return '未知';
    const d = new Date(this.jwtExp * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  daysLeft(): number | null {
    return this.jwtExp ? Math.max(0, (this.jwtExp * 1000 - Date.now()) / 86400000) : null;
  }

  maskAccount(account: string): string {
    if (!account) return '';
    if (/^\d{11}$/.test(account)) return `${account.slice(0, 3)}****${account.slice(7)}`;
    return account.length > 4 ? `${account.slice(0, 2)}***${account.slice(-1)}` : account;
  }

  status(): AuthStatus {
    const a = this.deps.getConfig().auth;
    const days = this.daysLeft();
    return {
      ok: !!this.jwt,
      expires_at: this.jwtExp ? new Date(this.jwtExp * 1000).toISOString() : null,
      expires_text: this.expiryText(),
      days_left: days == null ? null : days.toFixed(1),
      source: this.source,
      account_masked: this.maskAccount(a.account),
      has_password: !!a.passwordEnc,
      auto_relogin: !!a.autoRelogin,
      relogin_days: a.reloginDays || 7,
      relogin_check_text:
        a.autoRelogin && a.account && a.passwordEnc ? `剩 ${a.reloginDays || 7} 天时自动重登` : '未配置',
      error: this.error,
      token_file: this.deps.getConfig().auth.tokenFile || null,
    };
  }

  async init(): Promise<void> {
    const target = this.jwtPath();
    if (target && fs.existsSync(target)) {
      try {
        const raw = fs.readFileSync(target, 'utf8').trim();
        this.lastTokenMtime = fs.statSync(target).mtimeMs;
        this.acceptJwt(raw.split(/\r?\n/)[0]!.trim(), 'jwt-file');
      } catch (error) {
        this.error = `登录凭据加载失败：${(error as Error).message}`;
        this.log().warn('Auth', this.error, { accountId: this.deps.accountId, accountName: this.deps.accountName });
      }
    } else {
      this.error = '待登录：请输入账号密码，或粘贴 operationToken';
      this.log().warn('Auth', this.error, { accountId: this.deps.accountId, accountName: this.deps.accountName });
    }
    this.timer = setInterval(() => {
      this.pollTokenFile().catch(() => {});
      this.ensureFresh().catch(() => {});
    }, 60_000);
    this.timer.unref();
  }

  acceptJwt(jwt: string, source: AuthSource): void {
    this.jwt = jwt;
    this.jwtExp = decodeExp(jwt);
    this.source = source;
    this.error = null;
    this.log().info('Auth', `JWT 已加载（来源 ${source}，长度 ${jwt.length}，过期 ${this.expiryText()}）`, {
      accountId: this.deps.accountId,
      accountName: this.deps.accountName,
    });
    for (const fn of this.listeners) {
      try {
        fn(jwt);
      } catch (error) {
        this.log().error('Auth', `token 回调失败：${(error as Error).message}`, {
          accountId: this.deps.accountId,
          accountName: this.deps.accountName,
        });
      }
    }
  }

  async loginAndStore(account: string, password: string, options: { remember?: boolean } = {}): Promise<AuthStatus> {
    const remember = options.remember !== false;
    const result = await this.deps.login.loginByPassword(account, password);
    const jwtPath = this.jwtPath();
    await writeTextAtomic(jwtPath, result.operationToken + '\n');
    this.lastTokenMtime = fs.existsSync(jwtPath) ? fs.statSync(jwtPath).mtimeMs : Date.now();
    if (remember) {
      const passwordEnc = this.deps.login.encryptPassword(password);
      await this.deps.updateConfig((config) => ({
        ...config,
        auth: {
          ...config.auth,
          account: String(account).trim(),
          passwordEnc,
        },
      }));
    }
    this.acceptJwt(result.operationToken, 'password-login');
    this.log().info('Auth', `登录成功（${result.via}），凭据有效期至 ${this.expiryText()}`, {
      accountId: this.deps.accountId,
      accountName: this.deps.accountName,
    });
    return this.status();
  }

  async reloginSaved(): Promise<AuthStatus> {
    return this.flight.run('relogin', async () => {
      const a = this.deps.getConfig().auth;
      if (!a.account || !a.passwordEnc) throw new Error('未保存账号密码，请先登录');
      const password = this.deps.login.decryptPassword(a.passwordEnc);
      return this.loginAndStore(a.account, password, { remember: false });
    });
  }

  async importToken(token: string): Promise<AuthStatus> {
    const result = await this.deps.login.importToken(token);
    const clean = String(token).trim().replace(/^Bearer\s+/i, '');
    this.acceptJwt(clean, 'token-import');
    this.log().info('Auth', `operationToken 已导入（有效期至 ${this.expiryText()}）`, {
      accountId: this.deps.accountId,
      accountName: this.deps.accountName,
    });
    return { ...this.status(), expires_at: result.expiresAt ? new Date(result.expiresAt).toISOString() : this.status().expires_at };
  }

  async ensureFresh(): Promise<void> {
    const now = Date.now();
    if (now - this.lastReloginCheck < 12 * 3600_000) return;
    this.lastReloginCheck = now;
    const a = this.deps.getConfig().auth;
    if (!a.autoRelogin || !a.account || !a.passwordEnc) return;
    const days = this.daysLeft();
    if (days == null) return;
    if (days > Number(a.reloginDays || 7)) return;
    if (this.flight.isBusy('relogin')) return;
    try {
      await this.reloginSaved();
      this.log().info('Auth', '自动重登成功，登录态已刷新', {
        accountId: this.deps.accountId,
        accountName: this.deps.accountName,
      });
    } catch (error) {
      this.error = `自动重登失败：${(error as Error).message}`;
      this.log().error('Auth', this.error, { accountId: this.deps.accountId, accountName: this.deps.accountName });
    }
  }

  async clearLogin(): Promise<{ ok: true }> {
    const target = this.jwtPath();
    try {
      fs.unlinkSync(target);
    } catch {
      /* ignore */
    }
    await this.deps.updateConfig((config) => ({
      ...config,
      auth: { ...config.auth, account: '', passwordEnc: '', tokenFile: '' },
    }));
    this.lastTokenMtime = 0;
    this.jwt = null;
    this.jwtExp = null;
    this.source = 'none';
    this.error = '已清除登录凭据，请重新登录';
    this.log().info('Auth', '已清除登录凭据', { accountId: this.deps.accountId, accountName: this.deps.accountName });
    return { ok: true };
  }

  async reloadTokenFile(): Promise<void> {
    // 切换到另一个 token 文件时，旧文件的 mtime 不能阻止新文件被加载。
    this.lastTokenMtime = 0;
    await this.pollTokenFile();
  }

  async pollTokenFile(): Promise<void> {
    const target = this.jwtPath();
    if (!target || !fs.existsSync(target)) return;
    const mtime = fs.statSync(target).mtimeMs;
    if (mtime <= this.lastTokenMtime) return;
    try {
      const raw = fs.readFileSync(target, 'utf8').trim().split(/\r?\n/)[0]!.trim();
      this.lastTokenMtime = mtime;
      if (!raw) return;
      this.log().info('Auth', '检测到 JWT 文件更新，正在重新加载…', {
        accountId: this.deps.accountId,
        accountName: this.deps.accountName,
      });
      this.acceptJwt(raw, this.deps.getConfig().auth.tokenFile ? 'token-file' : 'jwt-file');
    } catch (error) {
      this.log().error('Auth', `JWT 文件重载失败：${(error as Error).message}`, {
        accountId: this.deps.accountId,
        accountName: this.deps.accountName,
      });
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
