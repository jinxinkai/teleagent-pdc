import Router from '@koa/router';
import type { AccountRuntime } from '../accounts/runtime';
import type { AccountSummary } from '../../../shared/types';
import type { AppServices, Ctx } from '../http/context';
import { parseRange, requireToken, resolveRuntime } from '../http/helpers';
import { HttpError } from '../errors';
import { loginSchema, tokenImportSchema } from '../validation';

function emptyStatus(services: AppServices) {
  return {
    time: new Date().toISOString(),
    auth: {
      ok: false,
      expires_at: null,
      expires_text: '未知',
      days_left: null,
      source: 'none',
      account_masked: '',
      has_password: false,
      auto_relogin: false,
      relogin_days: 7,
      relogin_check_text: '未配置',
      error: '尚未添加账号',
      token_file: null,
    },
    keepalive: {
      enabled: false,
      mode: 'ticket',
      state: 'off',
      refresh_sec: 300,
      instance_id: null,
      instance_status: null,
      instance_status_text: null,
      instance_info: null,
      last_ticket_at: null,
      last_ticket_text: null,
      cycles: 0,
      healed: 0,
      heartbeats: 0,
      service_status: null,
      last_error: null,
      started_at: null,
      next_at: null,
      next_in_sec: null,
    },
    points: { balance: null, plan: null, updated_at: null, error: null },
    power: {
      restart_plan: { enabled: false, mode: 'daily', time: '04:30', weekday: 0 },
      restart_plan_text: '无',
      plan_available: false,
    },
    system: services.sysmon.snapshot(),
    scheduler: {
      claim_time: '08:05',
      poll_minutes: 10,
      next_claim_at: null,
      next_claim_text: null,
      last_result: null,
      last_claim_date: null,
      claiming: false,
      catchup_on_start: true,
    },
    accounts: [] as AccountSummary[],
    default_account_id: null as string | null,
    account_id: null as string | null,
    offline: services.offline,
  };
}

async function fullStatus(services: AppServices, runtime: AccountRuntime, id: string) {
  const account = await runtime.status();
  return {
    time: new Date().toISOString(),
    auth: account.auth,
    keepalive: account.keepalive,
    points: account.points,
    power: account.power,
    system: services.sysmon.snapshot(),
    scheduler: account.scheduler,
    accounts: await services.manager.list(),
    default_account_id: services.manager.defaultId(),
    account_id: id,
    offline: services.offline,
  };
}

export function createCompatRoutes(services: AppServices): Router {
  const router = new Router();

  router.get('/api/status', async (ctx: Ctx) => {
    const requested = typeof ctx.query.account === 'string' && ctx.query.account.trim() ? ctx.query.account.trim() : null;
    const id = requested || services.manager.defaultId();
    if (!id) {
      ctx.body = emptyStatus(services);
      return;
    }
    let runtime: AccountRuntime;
    try {
      runtime = services.manager.get(id);
    } catch {
      ctx.body = emptyStatus(services);
      return;
    }
    ctx.body = await fullStatus(services, runtime, id);
  });

  router.get('/api/logs', (ctx: Ctx) => {
    const accountId = typeof ctx.query.account === 'string' && ctx.query.account.trim() ? ctx.query.account.trim() : null;
    const limit = Number.parseInt(String(ctx.query.limit || '200'), 10);
    ctx.body = services.logger.tail({
      limit: Number.isFinite(limit) ? limit : 200,
      accountId,
      level: (ctx.query.level as never) || 'all',
      search: typeof ctx.query.search === 'string' ? ctx.query.search : '',
    });
  });

  router.post('/api/auth/login', async (ctx: Ctx) => {
    const body = loginSchema.parse(ctx.request.body || {});
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = await runtime.login(body.account, body.password, body.remember !== false);
  });

  router.post('/api/auth/relogin', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = await runtime.relogin();
  });

  router.post('/api/auth/logout', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = await runtime.logout();
  });

  router.post('/api/token', async (ctx: Ctx) => {
    const body = tokenImportSchema.parse(ctx.request.body || {});
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = await runtime.importToken(body.token);
  });

  router.get('/api/config', (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = {
      ok: true,
      ...runtime.publicConfig(),
      notify: services.settings.publicSettings().notify,
      settings: services.settings.publicSettings(),
    };
  });

  router.post('/api/config', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    const body = (ctx.request.body || {}) as Record<string, unknown>;
    if (body.notify && typeof body.notify === 'object') {
      await services.settings.update({ notify: body.notify as never });
      services.notifier.reset();
    }
    await runtime.updateConfig(body);
    const config = runtime.publicConfig();
    ctx.body = {
      ok: true,
      points: config.points,
      keepalive: config.keepalive,
      power: config.power,
      auth: config.auth,
      config,
    };
  });

  router.post('/api/notify', async (ctx: Ctx) => {
    const body = (ctx.request.body || {}) as Record<string, unknown>;
    await services.settings.update({ notify: body as never });
    services.notifier.reset();
    ctx.body = { ok: true, notify: services.settings.publicSettings().notify };
  });

  router.post('/api/notify/test', async (ctx: Ctx) => {
    const result = await services.notifier.send(
      '测试通知',
      `来自 TeleAgent PDC\n时间：${new Date().toLocaleString('zh-CN')}`,
    );
    ctx.status = result.ok ? 200 : 400;
    ctx.body = result.ok ? { ok: true } : { ok: false, error: result.error || '未配置 webhook' };
  });

  router.get('/api/points', (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = runtime.apiClient.pointsSnapshot();
  });

  router.post('/api/points/refresh', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.apiClient.refreshPoints();
  });

  router.post('/api/points/claim', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.schedulerModule.triggerClaim('manual');
  });

  router.post('/api/keepalive/toggle', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    ctx.body = await runtime.keepalive.toggle();
  });

  router.post('/api/keepalive/reconnect', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.keepalive.reconnect();
  });

  router.post('/api/desktop/open', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = { ok: true, url: await runtime.keepalive.freshConnectUrl() };
  });

  router.get('/api/platform/service-status', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.keepalive.pollServiceStatus();
  });

  router.get('/api/welfare/probe', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = { ok: true, results: await runtime.apiClient.probeWelfareApis() };
  });

  router.get('/api/welfare/daytask', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.apiClient.dayTaskRaw();
  });

  router.post('/api/welfare/claim-daily', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.apiClient.claimDailyLogin();
  });

  router.post('/api/power/platform-restart', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.keepalive.platformRestart();
  });

  router.post('/api/power/platform-rebuild', async (ctx: Ctx) => {
    if (String(ctx.query.confirm || '') !== 'RESET') {
      throw new HttpError(400, '缺少确认参数（confirm=RESET）', 'confirm_required');
    }
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.keepalive.platformRebuild();
  });

  router.post('/api/power/platform-cancel', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    requireToken(runtime);
    ctx.body = await runtime.keepalive.platformCancel();
  });

  router.get('/api/system', (ctx: Ctx) => {
    ctx.body = services.sysmon.snapshot();
  });

  router.get('/api/system/metrics', async (ctx: Ctx) => {
    ctx.body = { ok: true, metrics: await services.metrics.systemMetrics(parseRange(ctx)) };
  });

  router.get('/api/settings', (ctx: Ctx) => {
    ctx.body = { ok: true, settings: services.settings.publicSettings(), panel: services.panelAuth.status() };
  });

  router.patch('/api/settings', async (ctx: Ctx) => {
    const body = (ctx.request.body || {}) as Record<string, unknown>;
    await services.settings.update(body as never);
    if (body.notify && typeof body.notify === 'object') services.notifier.reset();
    ctx.body = { ok: true, settings: services.settings.publicSettings() };
  });

  router.get('/api/diagnostics', async (ctx: Ctx) => {
    const runtime = resolveRuntime(services.manager, ctx);
    const account = await runtime.status();
    let dayTask: unknown = null;
    let dayTaskError: string | null = null;
    if (runtime.authModule?.token) {
      try {
        dayTask = await runtime.apiClient.dayTaskRaw();
      } catch (error) {
        dayTaskError = (error as Error).message;
      }
    }
    ctx.body = { ok: true, account, day_task: dayTask, day_task_error: dayTaskError, system: services.sysmon.snapshot() };
  });

  return router;
}
