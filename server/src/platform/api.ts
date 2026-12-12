import type { PointsSnapshot } from '../../../shared/types';
import type { Logger } from '../logger';
import { env } from '../env';
import { PlatformError, requestRaw, requestJson } from './http';

export interface ApiOptions {
  accountId: string;
  accountName: string;
  apiBase: string;
  log: Logger;
  onAuthExpired?: () => void;
}

export class Api {
  private jwt: string | null = null;
  private snap: PointsSnapshot = { balance: null, plan: null, updated_at: null, error: null };

  constructor(private readonly options: ApiOptions) {}

  bindToken(jwt: string | null): void {
    this.jwt = jwt;
  }

  pointsSnapshot(): PointsSnapshot {
    return { ...this.snap };
  }

  private ctx() {
    return { accountId: this.options.accountId, accountName: this.options.accountName };
  }

  private async req<T = unknown>(pathname: string, options: { timeoutMs?: number; retries?: number } = {}): Promise<T> {
    if (env.offline) throw new PlatformError('TA_OFFLINE=1：平台接口已禁用');
    if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
    try {
      return await requestJson<T>({
        base: this.options.apiBase,
        path: pathname,
        method: 'GET',
        token: this.jwt,
        ...options,
      });
    } catch (error) {
      if (error instanceof PlatformError && error.authExpired) {
        this.options.log.warn('Points', '会话已失效（401），等待自动续期', this.ctx());
        this.options.onAuthExpired?.();
      }
      throw error;
    }
  }

  async refreshPoints(): Promise<{ ok: boolean } & PointsSnapshot> {
    try {
      const body = await this.req<{ data?: Record<string, unknown> }>('/user/portal/companyStore/userCenter');
      const data = body.data || {};
      // 平台返回的余额是字符串（如 "6100.00"），统一成数字，避免前端求和/绘图得到 NaN。
      const rawBalance = Number(data.current_points_balance);
      this.snap = {
        balance: Number.isFinite(rawBalance) ? rawBalance : null,
        plan: (data.plan_display_name as string | undefined) || null,
        updated_at: new Date().toISOString(),
        error: null,
      };
      this.options.log.info(
        'Points',
        `积分状态已刷新：余额 ${this.snap.balance}${this.snap.plan ? `（${this.snap.plan}）` : ''}`,
        this.ctx(),
      );
      return { ok: true, ...this.snap };
    } catch (error) {
      const message = (error as Error).message;
      this.snap = { ...this.snap, error: message, updated_at: new Date().toISOString() };
      this.options.log.warn('Points', `刷新失败: ${message}`, this.ctx());
      return { ok: false, ...this.snap, error: message };
    }
  }

  async dayTask(): Promise<Record<string, unknown>> {
    return this.req('/user/portal/companyStore/checkDayTask?theme=light');
  }

  async dayTaskRaw(): Promise<Record<string, unknown>> {
    try {
      return await this.req('/user/portal/companyStore/v3/checkDayTask?theme=light');
    } catch (error) {
      if (error instanceof PlatformError && [400, 404, 405].includes(error.status)) {
        return this.req('/user/portal/companyStore/v2/checkDayTask?theme=light');
      }
      throw error;
    }
  }

  async probeWelfareApis(): Promise<Array<{ path: string; ok: boolean; data?: string; err?: string }>> {
    const candidates = [
      '/user/portal/star-welfare',
      '/user/portal/starWelfare',
      '/user/portal/welfare/daily',
      '/user/portal/companyStore/dailyLogin',
      '/user/portal/companyStore/starWelfare',
      '/user/portal/welfare/status',
      '/user/portal/dailyLogin/status',
    ];
    const results: Array<{ path: string; ok: boolean; data?: string; err?: string }> = [];
    for (const path of candidates) {
      try {
        const r = await this.req(path, { timeoutMs: 8000 });
        const text = JSON.stringify(r).slice(0, 200);
        results.push({ path, ok: true, data: text });
        this.options.log.info('Welfare', `探测成功 ${path}: ${text.slice(0, 120)}`, this.ctx());
      } catch (error) {
        results.push({ path, ok: false, err: (error as Error).message });
      }
    }
    return results;
  }

  claimDailyLogin(): Promise<Record<string, unknown>> {
    // 领取是有副作用的 GET：超时后重放会把「已领取成功」变成业务错误/重复失败告警，故禁用重试。
    return this.req('/user/portal/companyStore/checkTask?type=daily_login', { retries: 0 });
  }

  async fetchRaw(pathname: string, timeoutMs?: number): Promise<{ status: number; json: unknown; text: string }> {
    if (env.offline) throw new PlatformError('TA_OFFLINE=1：平台接口已禁用');
    if (!this.jwt) throw new PlatformError('无会话凭据（请先登录）');
    const res = await requestRaw({
      base: this.options.apiBase,
      path: pathname,
      method: 'GET',
      token: this.jwt,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
    return { status: res.status, json: res.json, text: res.text };
  }
}
