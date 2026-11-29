import crypto from 'node:crypto';
import type { NotifySettings } from '../../../shared/types';
import type { Logger } from '../logger';
import type { NotifierLike } from './keepalive';

export interface NotifyContext {
  accountId?: string;
  accountName?: string;
}

/** 钉钉加签：timestamp + "\n" + secret 做 HmacSHA256 后 Base64，再拼到 URL 上。 */
export function dingtalkSignedUrl(url: string, secret: string, timestamp = Date.now()): string {
  if (!secret) return url;
  const sign = crypto.createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64');
  const target = new URL(url);
  target.searchParams.set('timestamp', String(timestamp));
  target.searchParams.set('sign', sign);
  return target.toString();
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
    if (!cfg.enabled) return { ok: false, skipped: true };
    const text = `【TeleAgent PDC】${title}\n${ctx?.accountName ? `账号：${ctx.accountName}\n` : ''}${content}`;
    // 钉钉机器人如果用「自定义关键词」鉴权，正文必须包含该关键词。
    const dingText = cfg.dingtalkKeyword ? `${text}\n${cfg.dingtalkKeyword}` : text;
    const channels: Array<{ name: string; url: string; sign?: boolean; body: unknown; check: (json: Record<string, unknown>) => boolean }> = [
      {
        name: '企业微信',
        url: cfg.wecomWebhook,
        body: { msgtype: 'text', text: { content: text } },
        check: (json) => Number(json.errcode) === 0,
      },
      {
        name: '钉钉',
        url: cfg.dingtalkWebhook,
        sign: true,
        body: { msgtype: 'text', text: { content: dingText } },
        check: (json) => Number(json.errcode) === 0,
      },
      {
        name: '飞书',
        url: cfg.feishuWebhook,
        body: { msg_type: 'text', content: { text } },
        check: (json) => Number(json.code ?? json.StatusCode) === 0,
      },
    ];
    const active = channels.filter((channel) => !!channel.url.trim());
    if (!active.length) return { ok: false, skipped: true };

    const errors: string[] = [];
    let sent = 0;
    for (const channel of active) {
      let url: URL;
      try {
        url = new URL(channel.sign ? dingtalkSignedUrl(channel.url, cfg.dingtalkSecret) : channel.url);
      } catch {
        errors.push(`${channel.name}：URL 无效`);
        continue;
      }
      if (url.protocol !== 'https:') {
        errors.push(`${channel.name}：必须是 https`);
        continue;
      }
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(channel.body),
          signal: AbortSignal.timeout(10_000),
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.ok && channel.check(json)) {
          sent++;
          this.log.info('Notify', `已推送到${channel.name}：${title}`, ctx);
        } else {
          const reason = String(json.errmsg || json.msg || `HTTP ${res.status}`);
          // 310000 多为加签密钥与 Webhook 不属于同一机器人，直接点出来省得排查。
          const hint = channel.name === '钉钉' && String(json.errcode) === '310000' ? '（请确认加签密钥与 Webhook 来自同一个机器人）' : '';
          errors.push(`${channel.name}：${reason}${hint}`);
          this.log.warn('Notify', `${channel.name}推送失败：${reason}`, ctx);
        }
      } catch (error) {
        errors.push(`${channel.name}：${(error as Error).message}`);
        this.log.warn('Notify', `${channel.name}推送异常：${(error as Error).message}`, ctx);
      }
    }
    return sent > 0 ? { ok: true } : { ok: false, error: errors.join('；') || '全部渠道推送失败' };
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
