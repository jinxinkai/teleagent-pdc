import fs from 'node:fs';
import Router from '@koa/router';
import type { DefaultContext } from 'koa';
import type { AppServices, AppState, Ctx } from '../http/context';
import { bodyOf, parseRange, requireToken, statusOf } from '../http/helpers';
import { desktopThumbnailSchema, loginSchema, tokenImportSchema } from '../validation';
import { HttpError } from '../errors';

const MAX_THUMBNAIL_BYTES = 512 * 1024;

function idOf(ctx: Ctx): string {
  return String((ctx as Ctx & { params?: Record<string, string> }).params?.id || '');
}

/** 只接受 base64 / data URL 形式的 JPEG，避免把任意文件写进账号目录。 */
function decodeThumbnail(input: string): Buffer {
  const comma = input.indexOf(',');
  const raw = (comma >= 0 ? input.slice(comma + 1) : input).replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/=]+$/.test(raw)) {
    throw new HttpError(400, '缩略图格式不正确', 'bad_thumbnail');
  }
  const data = Buffer.from(raw, 'base64');
  if (data.length < 256 || data.length > MAX_THUMBNAIL_BYTES) {
    throw new HttpError(400, '缩略图大小超出限制', 'bad_thumbnail');
  }
  if (data[0] !== 0xff || data[1] !== 0xd8) {
    throw new HttpError(400, '缩略图必须是 JPEG', 'bad_thumbnail');
  }
  return data;
}

export function createAccountRoutes(services: AppServices): Router<AppState, DefaultContext> {
  const router = new Router<AppState, DefaultContext>();

  router.get('/api/accounts', async (ctx: Ctx) => {
    const accounts = await services.manager.list();
    ctx.body = {
      ok: true,
      accounts,
      default_account_id: services.manager.defaultId(),
      total: accounts.length,
    };
  });

  router.post('/api/accounts', async (ctx: Ctx) => {
    const result = await services.manager.create(ctx.request.body as never);
    ctx.status = 201;
    ctx.body = { ok: true, ...result };
  });

  router.get('/api/accounts/:id', async (ctx: Ctx) => {
    const account = await services.manager.summary(idOf(ctx));
    ctx.body = { ok: true, account };
  });

  router.patch('/api/accounts/:id', async (ctx: Ctx) => {
    const account = await services.manager.patch(idOf(ctx), ctx.request.body || {});
    ctx.body = { ok: true, account };
  });

  router.delete('/api/accounts/:id', async (ctx: Ctx) => {
    await services.manager.remove(idOf(ctx));
    ctx.body = { ok: true };
  });

  router.post('/api/accounts/:id/default', async (ctx: Ctx) => {
    const id = idOf(ctx);
    await services.manager.setDefault(id);
    ctx.body = { ok: true, default_account_id: id };
  });

  router.post('/api/accounts/:id/login', async (ctx: Ctx) => {
    const body = loginSchema.parse(ctx.request.body || {});
    const runtime = services.manager.get(idOf(ctx));
    const auth = await runtime.login(body.account, body.password, body.remember !== false);
    ctx.body = { ok: true, auth, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/token', async (ctx: Ctx) => {
    const body = tokenImportSchema.parse(ctx.request.body || {});
    const runtime = services.manager.get(idOf(ctx));
    const auth = await runtime.importToken(body.token);
    ctx.body = { ok: true, auth, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/relogin', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const auth = await runtime.relogin();
    ctx.body = { ok: true, auth, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/logout', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    await runtime.logout();
    ctx.body = { ok: true, account: await statusOf(services.manager, runtime) };
  });

  router.get('/api/accounts/:id/config', (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    ctx.body = { ok: true, config: runtime.publicConfig(), settings: services.settings.publicSettings() };
  });

  router.patch('/api/accounts/:id/config', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    await runtime.updateConfig(ctx.request.body || {});
    ctx.body = { ok: true, config: runtime.publicConfig(), account: await statusOf(services.manager, runtime) };
  });

  router.get('/api/accounts/:id/instances', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    const instances = await runtime.listInstances();
    ctx.body = { ok: true, instances };
  });

  router.post('/api/accounts/:id/instance', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const body = bodyOf<{ instance_id?: unknown }>(ctx, {});
    const instanceId = String(body.instance_id || '').trim();
    if (instanceId.length > 128) throw new HttpError(400, '实例 ID 过长', 'bad_instance');
    await runtime.setInstanceId(instanceId);
    ctx.body = { ok: true, instance_id: instanceId };
  });

  router.get('/api/accounts/:id/metrics', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    ctx.body = { ok: true, metrics: await runtime.metrics(parseRange(ctx)) };
  });

  router.get('/api/accounts/:id/points', (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    ctx.body = { ok: true, points: runtime.apiClient.pointsSnapshot() };
  });

  router.post('/api/accounts/:id/points/refresh', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.apiClient.refreshPoints() };
  });

  router.post('/api/accounts/:id/points/claim', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.schedulerModule.triggerClaim('manual') };
  });

  router.get('/api/accounts/:id/welfare/daytask', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, data: await runtime.apiClient.dayTaskRaw() };
  });

  router.get('/api/accounts/:id/welfare/probe', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, results: await runtime.apiClient.probeWelfareApis() };
  });

  router.post('/api/accounts/:id/welfare/claim-daily', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.apiClient.claimDailyLogin() };
  });

  router.post('/api/accounts/:id/keepalive/toggle', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const result = await runtime.keepalive.toggle();
    ctx.body = { ok: true, ...result, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/keepalive/reconnect', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    const result = await runtime.keepalive.reconnect();
    ctx.body = { ...result, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/keepalive/interval', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const body = bodyOf<{ refreshSec?: unknown }>(ctx, {});
    await runtime.updateConfig({ keepalive: { refreshSec: Number(body.refreshSec) } });
    ctx.body = { ok: true, account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/desktop/open', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, url: await runtime.keepalive.freshConnectUrl() };
  });

  router.post('/api/accounts/:id/desktop/thumbnail', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const body = desktopThumbnailSchema.parse(ctx.request.body || {});
    const at = await runtime.saveDesktopThumbnail(decodeThumbnail(body.image));
    ctx.status = 201;
    ctx.body = { ok: true, at };
  });

  router.get('/api/accounts/:id/desktop/thumbnail', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    const file = runtime.desktopThumbnailPath();
    let size = 0;
    try {
      size = (await fs.promises.stat(file)).size;
    } catch {
      ctx.status = 404;
      ctx.body = { ok: false, error: '暂无云电脑缩略图', code: 'thumbnail_missing' };
      return;
    }
    ctx.set('Cache-Control', 'no-store');
    ctx.set('Content-Length', String(size));
    ctx.type = 'image/jpeg';
    ctx.body = fs.createReadStream(file);
  });

  router.get('/api/accounts/:id/service-status', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, service_status: await runtime.keepalive.pollServiceStatus() };
  });

  router.post('/api/accounts/:id/power/restart', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.keepalive.platformRestart(), account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/power/rebuild', async (ctx: Ctx) => {
    if (String(ctx.query.confirm || '') !== 'RESET') throw new HttpError(400, '缺少确认参数（confirm=RESET）', 'confirm_required');
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.keepalive.platformRebuild(), account: await statusOf(services.manager, runtime) };
  });

  router.post('/api/accounts/:id/power/cancel', async (ctx: Ctx) => {
    const runtime = services.manager.get(idOf(ctx));
    requireToken(runtime);
    ctx.body = { ok: true, result: await runtime.keepalive.platformCancel(), account: await statusOf(services.manager, runtime) };
  });

  return router;
}
