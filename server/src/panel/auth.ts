import crypto from 'node:crypto';
import type { Context } from 'koa';
import type { Logger } from '../logger';
import { COOKIE_NAME, COOKIE_TTL_MS, PANEL_FAIL_LIMIT, PANEL_FAIL_WINDOW_MS } from '../../../shared/constants';

export interface PanelAuthOptions {
  configHash?: string;
  legacyHash?: string;
  log: Logger;
}

export interface PanelVerifyResult {
  ok: boolean;
  error?: string;
}

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function hmacHex(key: Buffer, msg: string): string {
  return crypto.createHmac('sha256', key).update(msg).digest('hex');
}

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export class PanelAuth {
  readonly user: string;
  readonly enabled: boolean;
  readonly showHint: boolean;
  private readonly hash: string;
  private readonly cookieKey: Buffer;
  private failures: number[] = [];

  constructor(
    private readonly options: PanelAuthOptions,
    private readonly logger: Logger,
  ) {
    this.user = String(process.env.TA_PANEL_USER || 'admin').trim() || 'admin';
    let hash = String(process.env.TA_PANEL_PASSWORD_HASH || '').trim().toLowerCase();
    const pass = String(process.env.TA_PANEL_PASSWORD || '');
    if (!hash && pass) hash = sha256(`${this.user}:${pass}`);
    if (!hash && options.configHash) hash = String(options.configHash).trim().toLowerCase();
    if (!hash && options.legacyHash) {
      hash = String(options.legacyHash).trim().toLowerCase();
      logger.warn('PanelAuth', '未配置新面板密码，回退使用旧 data/config.json 的 panel.pass_hash（建议尽快在 .env 设置新密码）');
    }
    this.enabled = /^[0-9a-f]{64}$/.test(hash);
    this.hash = this.enabled ? hash : '';
    this.showHint = process.env.TA_PANEL_HINT === '1';
    this.cookieKey = crypto.createHash('sha256').update(`ta-panel-cookie-v2:${this.hash || 'none'}`).digest();
  }

  verifyLogin(user: unknown, password: unknown): PanelVerifyResult {
    if (!this.enabled) return { ok: true };
    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < PANEL_FAIL_WINDOW_MS);
    if (this.failures.length >= PANEL_FAIL_LIMIT) {
      const wait = Math.ceil((PANEL_FAIL_WINDOW_MS - (now - this.failures[0]!)) / 60000);
      return { ok: false, error: `尝试次数过多，约 ${Math.max(wait, 1)} 分钟后再试` };
    }
    const pair = `${String(user || '')}:${String(password || '')}`;
    if (pair.length <= 256 && safeEq(sha256(pair), this.hash)) {
      this.failures = [];
      return { ok: true };
    }
    this.failures.push(now);
    return { ok: false, error: '用户名或密码不对' };
  }

  issueCookie(ctx: Context): string {
    return this.buildCookie(ctx, Date.now() + COOKIE_TTL_MS, Math.floor(COOKIE_TTL_MS / 1000));
  }

  clearCookie(ctx: Context): string {
    return this.buildCookie(ctx, 0, 0);
  }

  private buildCookie(ctx: Context, exp: number, maxAge: number): string {
    const value = `${exp}.${hmacHex(this.cookieKey, String(exp))}`;
    const parts = [`${COOKIE_NAME}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`];
    if (ctx.secure) parts.push('Secure');
    return parts.join('; ');
  }

  private verifyCookie(ctx: Context): boolean {
    const raw = parseCookies(ctx.headers.cookie)[COOKIE_NAME];
    if (!raw) return false;
    const m = /^([0-9]+)\.([0-9a-f]{64})$/.exec(raw);
    if (!m) return false;
    const exp = m[1]!;
    if (Date.now() > Number(exp)) return false;
    return safeEq(m[2]!, hmacHex(this.cookieKey, exp));
  }

  private verifyBasic(ctx: Context): boolean {
    const header = String(ctx.headers.authorization || '');
    const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(header);
    if (!m) return false;
    let pair = '';
    try {
      pair = Buffer.from(m[1]!, 'base64').toString('utf8');
    } catch {
      return false;
    }
    if (!pair || pair.length > 256) return false;
    return safeEq(sha256(pair), this.hash);
  }

  verifyRequest(ctx: Context): boolean {
    if (!this.enabled) return true;
    return this.verifyBasic(ctx) || this.verifyCookie(ctx);
  }

  /**
   * 未认证时的响应：页面 302 到 /login，API 401。
   * 返回 false 表示已经写入响应，调用方应直接 return。
   */
  reject(ctx: Context): false {
    const path = ctx.path;
    const accept = String(ctx.headers.accept || '');
    const wantsHtml = /text\/html/.test(accept) || /application\/xhtml/.test(accept);
    const isApi = path.startsWith('/api/') || path === '/api';
    if (!isApi && (ctx.method === 'GET' || ctx.method === 'HEAD') && wantsHtml) {
      const q = this.showHint ? `?hint=1&user=${encodeURIComponent(this.user)}` : '';
      ctx.status = 302;
      ctx.set('Cache-Control', 'no-store');
      ctx.set('Location', `/login${q}`);
      return false;
    }
    ctx.status = 401;
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { ok: false, error: 'unauthorized' };
    return false;
  }

  status(): { user: string; auth_enabled: boolean; hint: boolean } {
    return { user: this.user, auth_enabled: this.enabled, hint: this.showHint };
  }
}
