import type { NotifySettings } from '../../../shared/types';
import type { Logger } from '../logger';
import type { NotifierLike } from './keepalive';

export interface NotifyContext {
  accountId?: string;
  accountName?: string;
}

export class Notifier implements NotifierLike {
  private readonly lastSent = new Map<string, number>();

  constructor(
    private readonly getSettings: () => NotifySettings,
    private readonly log: Logger,
  ) {}

  private cfg(): NotifySettings {
    return this.getSettings();
  }

  async send(title: string, content: string, ctx?: NotifyContext): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
    const cfg = this.cfg();
    if (!cfg.enabled || !cfg.wecomWebhook) return { ok: false, skipped: true };
    let url: URL;
    try {
      url = new URL(cfg.wecomWebhook);
    } catch {
      return { ok: false, error: 'webhook 不是有效 URL' };
    }
    if (url.protocol !== 'https:') return { ok: false, error: 'webhook 必须是 https' };
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msgtype: 'text',
          text: {
            content: `【TeleAgent PDC】${title}\n${ctx?.accountName ? `账号：${ctx.accountName}\n` : ''}${content}`,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as { errcode?: number; errmsg?: string };
      if (json.errcode === 0) {
        this.log.info('Notify', `已推送：${title}`, ctx);
        return { ok: true };
      }
      this.log.warn('Notify', `推送失败 errcode=${json.errcode} ${json.errmsg || ''}`, ctx);
      return { ok: false, error: json.errmsg || `errcode=${json.errcode}` };
    } catch (error) {
      this.log.warn('Notify', `推送异常: ${(error as Error).message}`, ctx);
      return { ok: false, error: (error as Error).message };
    }
  }

  async event(
    key: string,
    title: string,
    content: string,
    cooldownMin?: number,
    ctx?: NotifyContext,
  ): Promise<{ ok: boolean; throttled?: boolean; skipped?: boolean; error?: string }> {
    const cfg = this.cfg();
    const effectiveKey = ctx?.accountId ? `${ctx.accountId}:${key}` : key;
    const cooldown = (cooldownMin ?? cfg.cooldownMin ?? 30) * 60_000;
    const now = Date.now();
    const last = this.lastSent.get(effectiveKey);
    if (last && now - last < cooldown) return { ok: false, throttled: true };
    this.lastSent.set(effectiveKey, now);
    return this.send(title, content, ctx);
  }

  reset(key?: string): void {
    if (key) this.lastSent.delete(key);
    else this.lastSent.clear();
  }
}
