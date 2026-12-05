import { describe, expect, it } from 'vitest';
import { PanelAuth } from '../src/panel/auth';
import { Power } from '../src/platform/power';
import { dingtalkSignedUrl } from '../src/platform/notify';
import { hibernationState } from '../../shared/constants';
import type { Logger } from '../src/logger';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;

describe('PanelAuth', () => {
  it('verifies the configured username/password and signs cookies', () => {
    process.env.TA_PANEL_USER = 'admin';
    process.env.TA_PANEL_PASSWORD = 'secret-pass';
    delete process.env.TA_PANEL_PASSWORD_HASH;
    const auth = new PanelAuth({ log: logger }, logger);
    expect(auth.enabled).toBe(true);
    expect(auth.verifyLogin('admin', 'secret-pass').ok).toBe(true);
    expect(auth.verifyLogin('admin', 'wrong').ok).toBe(false);

    const ctx = { secure: false } as never;
    const cookie = auth.issueCookie(ctx);
    const pair = cookie.split(';')[0]!;
    const request = { headers: { cookie: pair }, path: '/api/accounts', method: 'GET', secure: false } as never;
    expect(auth.verifyRequest(request)).toBe(true);
  });

  it('rate limits repeated failures', () => {
    process.env.TA_PANEL_USER = 'admin';
    process.env.TA_PANEL_PASSWORD = 'another-pass';
    const auth = new PanelAuth({ log: logger }, logger);
    for (let i = 0; i < 8; i++) auth.verifyLogin('admin', `bad-${i}`);
    const result = auth.verifyLogin('admin', 'another-pass');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('尝试次数过多');
  });
});

describe('Power plan normalization', () => {
  it('keeps valid plans and clamps invalid values', () => {
    expect(Power.normalizePlan({ enabled: true, mode: 'weekly', time: '03:20', weekday: 2 })).toEqual({
      enabled: true,
      mode: 'weekly',
      time: '03:20',
      weekday: 2,
    });
    expect(Power.normalizePlan({ enabled: 1 as never, mode: 'other' as never, time: '99:99', weekday: 9 })).toEqual({
      enabled: true,
      mode: 'daily',
      time: '04:30',
      weekday: 0,
    });
  });
});

describe('Hibernation state', () => {
  it('distinguishes recycled resources from a plain hibernation', () => {
    expect(hibernationState(4, 0)).toBeNull();
    expect(hibernationState(100, null)).toBeNull();
    expect(hibernationState(3, 10)).toBe('hibernated');
    expect(hibernationState(3, null)).toBe('hibernated');
    expect(hibernationState(3, 12)).toBe('recycled');
    expect(hibernationState(null, null)).toBeNull();
  });
});

describe('Notify', () => {
  it('signs DingTalk webhooks with timestamp + newline + secret', () => {
    expect(dingtalkSignedUrl('https://oapi.dingtalk.com/robot/send?access_token=t', 'SECabc', 1700000000000)).toBe(
      'https://oapi.dingtalk.com/robot/send?access_token=t&timestamp=1700000000000&sign=jcUpW0QmtKduN03n4JqQ0PBosVjqnM8gU7fIIvsDmCM%3D',
    );
    expect(dingtalkSignedUrl('https://oapi.dingtalk.com/robot/send?access_token=t', '')).toBe(
      'https://oapi.dingtalk.com/robot/send?access_token=t',
    );
  });
});