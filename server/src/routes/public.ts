import Router from '@koa/router';
import type { AppServices, Ctx } from '../http/context';
import { panelLoginSchema } from '../validation';

export function createPublicRoutes(services: AppServices): Router {
  const router = new Router();

  router.get('/api/health', (ctx: Ctx) => {
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
      ok: true,
      status: 'healthy',
      version: services.version,
      uptime_sec: Math.round((Date.now() - services.startedAt) / 1000),
      accounts: services.manager.count(),
      offline: services.offline,
      now: new Date().toISOString(),
    };
  });

  router.get('/api/meta', (ctx: Ctx) => {
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
      ok: true,
      version: services.version,
      offline: services.offline,
      panel_auth: services.panelAuth.status(),
      started_at: new Date(services.startedAt).toISOString(),
    };
  });

  router.get('/api/panel/status', (ctx: Ctx) => {
    ctx.set('Cache-Control', 'no-store');
    ctx.body = {
      ok: true,
      authenticated: services.panelAuth.verifyRequest(ctx),
      auth_enabled: services.panelAuth.enabled,
      user: services.panelAuth.user,
      hint: services.panelAuth.showHint,
      offline: services.offline,
      version: services.version,
    };
  });

  router.post('/api/panel/login', (ctx: Ctx) => {
    const body = panelLoginSchema.parse(ctx.request.body || {});
    const result = services.panelAuth.verifyLogin(body.user, body.password);
    if (!result.ok) {
      services.logger.warn('PanelAuth', `面板登录失败：${result.error || '凭证不正确'}`);
      ctx.status = 401;
      ctx.body = { ok: false, error: result.error || '用户名或密码不对', code: 'unauthorized' };
      return;
    }
    ctx.set('Set-Cookie', services.panelAuth.issueCookie(ctx));
    services.logger.info('PanelAuth', '面板登录成功（会话 Cookie 已签发）');
    ctx.body = { ok: true, user: services.panelAuth.user };
  });

  router.post('/api/panel/logout', (ctx: Ctx) => {
    ctx.set('Set-Cookie', services.panelAuth.clearCookie(ctx));
    ctx.body = { ok: true };
  });

  return router;
}
