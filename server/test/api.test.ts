import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type Koa from 'koa';

let app: Koa;
let tmp = '';
let manager: import('../src/accounts/manager').AccountManager;
let logger: import('../src/logger').Logger;
let metrics: import('../src/metrics').MetricsService;

const auth = { user: 'admin', pass: 'test-pass' };

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-api-'));
  process.env.TA_DATA_DIR = tmp;
  process.env.TA_WEB_DIST = path.join(tmp, 'no-web');
  process.env.TA_OFFLINE = '1';
  process.env.TA_PANEL_PASSWORD = auth.pass;
  process.env.TA_PANEL_USER = auth.user;
  delete process.env.TA_PANEL_PASSWORD_HASH;
  vi.resetModules();

  const { Logger } = await import('../src/logger');
  const { SettingsService } = await import('../src/settings');
  const { MetricsService } = await import('../src/metrics');
  const { Notifier } = await import('../src/platform/notify');
  const { TaskQueue } = await import('../src/store/lock');
  const { PanelAuth } = await import('../src/panel/auth');
  const { AccountManager } = await import('../src/accounts/manager');
  const { createApp } = await import('../src/app');

  logger = new Logger();
  const settings = new SettingsService(logger);
  await settings.init();
  metrics = new MetricsService();
  const notifier = new Notifier(() => settings.notify(), logger);
  const queue = new TaskQueue(2);
  const panelAuth = new PanelAuth(
    { configHash: settings.get().panel.pass_hash, legacyHash: settings.getLegacyPanelHash(), log: logger },
    logger,
  );
  manager = new AccountManager({ settings, log: logger, notifier, queue, metrics });
  await manager.init();
  app = createApp({
    settings,
    logger,
    metrics,
    notifier,
    queue,
    manager,
    panelAuth,
    version: 'test',
    startedAt: Date.now(),
    offline: true,
  });
});

afterAll(async () => {
  await manager?.disposeAll();
  metrics?.dispose();
  logger?.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function client() {
  return request(app.callback());
}

describe('panel protection', () => {
  it('exposes health without credentials', async () => {
    const res = await client().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.offline).toBe(true);
  });

  it('rejects account APIs without credentials', async () => {
    const res = await client().get('/api/accounts');
    expect(res.status).toBe(401);
  });

  it('accepts Basic auth', async () => {
    const res = await client().get('/api/accounts').auth(auth.user, auth.pass);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.accounts).toEqual([]);
  });

  it('logs in and issues a session cookie', async () => {
    const res = await client().post('/api/panel/login').send({ user: auth.user, password: auth.pass });
    expect(res.status).toBe(200);
    const cookie = String(res.headers['set-cookie'] || '');
    expect(cookie).toContain('ta_panel=');
    const me = await client().get('/api/accounts').set('Cookie', cookie.split(';')[0]!);
    expect(me.status).toBe(200);
  });
});

describe('multi-account isolation and compatibility API', () => {
  let idA = '';
  let idB = '';

  it('creates two accounts with independent IDs and tokens', async () => {
    const a = await client()
      .post('/api/accounts')
      .auth(auth.user, auth.pass)
      .send({ account: '13800000001', password: 'p-a', name: '账号 A' });
    expect(a.status).toBe(201);
    expect(a.body.login_ok).toBe(true);
    idA = a.body.account.id;
    expect(idA).toMatch(/^[a-z0-9]{12}$/);

    const b = await client()
      .post('/api/accounts')
      .auth(auth.user, auth.pass)
      .send({ account: 'user_b@example.com', password: 'p-b', name: '账号 B' });
    expect(b.status).toBe(201);
    idB = b.body.account.id;
    expect(idB).not.toBe(idA);
    expect(fs.existsSync(path.join(tmp, 'accounts', idA, 'jwt.txt'))).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'accounts', idB, 'jwt.txt'))).toBe(true);
  });

  it('lists both accounts with one default', async () => {
    const res = await client().get('/api/accounts').auth(auth.user, auth.pass);
    expect(res.body.accounts).toHaveLength(2);
    expect(res.body.accounts.filter((item: { is_default: boolean }) => item.is_default)).toHaveLength(1);
  });

  it('patches one account config without touching the other', async () => {
    const a = await client()
      .patch(`/api/accounts/${idA}/config`)
      .auth(auth.user, auth.pass)
      .send({ points: { claim_time: '09:30', poll_minutes: 5 } });
    expect(a.status).toBe(200);
    const b = await client().get(`/api/accounts/${idB}/config`).auth(auth.user, auth.pass);
    expect(b.body.config.points.claim_time).toBe('08:05');
    const aConfig = await client().get(`/api/accounts/${idA}/config`).auth(auth.user, auth.pass);
    expect(aConfig.body.config.points.claim_time).toBe('09:30');
  });

  it('stores and serves the desktop thumbnail with upload time', async () => {
    const jpeg = Buffer.alloc(400, 0);
    jpeg[0] = 0xff;
    jpeg[1] = 0xd8;
    jpeg[2] = 0xff;
    jpeg[3] = 0xd9;
    const upload = await client()
      .post(`/api/accounts/${idA}/desktop/thumbnail`)
      .auth(auth.user, auth.pass)
      .send({ image: jpeg.toString('base64') });
    expect(upload.status).toBe(201);
    expect(typeof upload.body.at).toBe('number');

    const image = await client().get(`/api/accounts/${idA}/desktop/thumbnail`).auth(auth.user, auth.pass);
    expect(image.status).toBe(200);
    expect(String(image.headers['content-type'])).toContain('image/jpeg');

    const summary = await client().get(`/api/accounts/${idA}`).auth(auth.user, auth.pass);
    expect(summary.body.account.desktop_thumbnail_at).toBeGreaterThan(0);

    const rejected = await client()
      .post(`/api/accounts/${idA}/desktop/thumbnail`)
      .auth(auth.user, auth.pass)
      .send({ image: Buffer.alloc(400, 1).toString('base64') });
    expect(rejected.status).toBe(400);
  });

  it('keeps the legacy /api/status shape and adds accounts', async () => {
    const res = await client().get('/api/status').auth(auth.user, auth.pass);
    expect(res.status).toBe(200);
    expect(res.body.auth.ok).toBe(true);
    expect(res.body.keepalive).toBeTruthy();
    expect(res.body.points).toBeTruthy();
    expect(res.body.scheduler).toBeTruthy();
    expect(res.body.accounts).toHaveLength(2);
    expect(res.body.account_id).toBeTruthy();
  });

  it('switches the default account and falls back after deletion', async () => {
    const set = await client().post(`/api/accounts/${idB}/default`).auth(auth.user, auth.pass);
    expect(set.status).toBe(200);
    let status = await client().get('/api/status').auth(auth.user, auth.pass);
    expect(status.body.default_account_id).toBe(idB);

    const del = await client().delete(`/api/accounts/${idB}`).auth(auth.user, auth.pass);
    expect(del.status).toBe(200);
    expect(fs.existsSync(path.join(tmp, 'accounts', idB))).toBe(false);
    status = await client().get('/api/status').auth(auth.user, auth.pass);
    expect(status.body.default_account_id).toBe(idA);
    expect(status.body.accounts).toHaveLength(1);
  });

  it('does not allow duplicate platform account values', async () => {
    const res = await client()
      .post('/api/accounts')
      .auth(auth.user, auth.pass)
      .send({ account: '13800000001', password: 'x' });
    expect(res.status).toBe(409);
  });

  it('serializes concurrent creates for the same platform account', async () => {
    const body = { account: 'race@example.com', password: 'p-race', name: '并发账号' };
    const results = await Promise.all([
      client().post('/api/accounts').auth(auth.user, auth.pass).send(body),
      client().post('/api/accounts').auth(auth.user, auth.pass).send(body),
    ]);
    expect(results.map((item) => item.status).sort()).toEqual([201, 409]);
    const created = results.find((item) => item.status === 201)!;
    const del = await client().delete(`/api/accounts/${created.body.account.id}`).auth(auth.user, auth.pass);
    expect(del.status).toBe(200);
  });

  it('keeps concurrent patches to different config sections', async () => {
    const [keepalive, points] = await Promise.all([
      client()
        .patch(`/api/accounts/${idA}/config`)
        .auth(auth.user, auth.pass)
        .send({ keepalive: { refreshSec: 420 } }),
      client()
        .patch(`/api/accounts/${idA}/config`)
        .auth(auth.user, auth.pass)
        .send({ points: { claim_time: '10:10' } }),
    ]);
    expect(keepalive.status).toBe(200);
    expect(points.status).toBe(200);
    const res = await client().get(`/api/accounts/${idA}/config`).auth(auth.user, auth.pass);
    expect(res.body.config.keepalive.refreshSec).toBe(420);
    expect(res.body.config.points.claim_time).toBe('10:10');
  });
});

describe('global settings consistency', () => {
  it('keeps concurrent partial settings updates', async () => {
    const [notify, defaults] = await Promise.all([
      client()
        .patch('/api/settings')
        .auth(auth.user, auth.pass)
        .send({ notify: { cooldownMin: 45 } }),
      client()
        .patch('/api/settings')
        .auth(auth.user, auth.pass)
        .send({ defaults: { keepalive: { refreshSec: 777 } } }),
    ]);
    expect(notify.status).toBe(200);
    expect(defaults.status).toBe(200);
    const res = await client().get('/api/settings').auth(auth.user, auth.pass);
    expect(res.body.settings.notify.cooldownMin).toBe(45);
    expect(res.body.settings.defaults.keepalive.refreshSec).toBe(777);
  });
});
