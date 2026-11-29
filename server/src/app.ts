import fs from 'node:fs';
import path from 'node:path';
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';
import compress from 'koa-compress';
import serve from 'koa-static';
import type { AppServices } from './http/context';
import { errorHandler, originGuard, pageGate, panelGate } from './http/middleware';
import { createPublicRoutes } from './routes/public';
import { createAccountRoutes } from './routes/accounts';
import { createCompatRoutes } from './routes/compat';
import { env } from './env';

export function createApp(services: AppServices): Koa {
  const app = new Koa();
  app.proxy = env.trustProxy;

  app.use(errorHandler(services));
  app.use(originGuard());
  app.use(bodyParser({ jsonLimit: '1mb', formLimit: '1mb', textLimit: '1mb' }));
  app.use(compress());

  const publicRoutes = createPublicRoutes(services);
  const accountRoutes = createAccountRoutes(services);
  const compatRoutes = createCompatRoutes(services);
  app.use(publicRoutes.routes()).use(publicRoutes.allowedMethods());
  app.use(panelGate(services));
  app.use(accountRoutes.routes()).use(accountRoutes.allowedMethods());
  app.use(compatRoutes.routes()).use(compatRoutes.allowedMethods());

  const webDist = env.webDist;
  const indexFile = path.join(webDist, 'index.html');
  const hasWeb = fs.existsSync(indexFile);
  const staticAssets = serve(webDist, { index: false, maxage: 60 * 60 * 1000, gzip: true });
  app.use(async (ctx, next) => {
    const isAsset =
      ctx.path.startsWith('/assets/') ||
      ctx.path === '/favicon.svg' ||
      /\.(?:js|css|map|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf|otf|json|txt)$/i.test(ctx.path);
    if (!hasWeb || ctx.path.startsWith('/api') || !isAsset) {
      await next();
      return;
    }
    await staticAssets(ctx, next);
  });

  app.use(pageGate(services));

  app.use(async (ctx, next) => {
    if (ctx.method !== 'GET' && ctx.method !== 'HEAD') {
      await next();
      return;
    }
    if (ctx.path.startsWith('/api')) {
      ctx.status = 404;
      ctx.body = { ok: false, error: '接口不存在', code: 'not_found' };
      return;
    }
    if (!hasWeb) {
      ctx.status = 503;
      ctx.type = 'html';
      ctx.body =
        '<!doctype html><meta charset="utf-8"><title>TeleAgent PDC</title>' +
        '<body style="font-family:system-ui;padding:48px;line-height:1.7">' +
        '<h1>前端尚未构建</h1><p>开发模式请访问 Vite（默认 <code>http://127.0.0.1:5173</code>），' +
        '或执行 <code>npm run build</code> 后重启服务。</p></body>';
      return;
    }
    ctx.set('Cache-Control', 'no-store');
    ctx.type = 'html';
    ctx.body = fs.createReadStream(indexFile);
    await next();
  });

  app.on('error', (error) => {
    services.logger.error('HTTP', `未捕获异常：${error.message}`);
  });

  return app;
}
