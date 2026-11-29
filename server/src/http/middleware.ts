import type { Middleware } from 'koa';
import { ZodError } from 'zod';
import { HttpError } from '../errors';
import { BusyError } from '../store/lock';
import { PlatformError } from '../platform/http';
import { env } from '../env';
import type { PanelAuth } from '../panel/auth';
import type { AppServices, AppState } from './context';

export function errorHandler(services: AppServices): Middleware<AppState> {
  return async (ctx, next) => {
    try {
      await next();
      if (ctx.status === 404 && !ctx.body) {
        ctx.status = 404;
        ctx.body = { ok: false, error: 'not_found' };
      }
    } catch (error) {
      const err = error as Error & { status?: number; expose?: boolean };
      if (err instanceof HttpError) {
        ctx.status = err.status;
        ctx.body = { ok: false, error: err.message, code: err.code };
      } else if (err instanceof ZodError) {
        ctx.status = 400;
        ctx.body = {
          ok: false,
          error: '参数校验失败',
          code: 'validation_failed',
          issues: err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        };
      } else if (err instanceof BusyError) {
        ctx.status = 409;
        ctx.body = { ok: false, error: err.message, code: err.code };
      } else if (err instanceof PlatformError) {
        ctx.status = err.authExpired ? 401 : 502;
        ctx.body = { ok: false, error: err.message, code: err.code ?? 'platform_error' };
      } else if (err.status && err.status >= 400 && err.status < 500) {
        ctx.status = err.status;
        ctx.body = { ok: false, error: err.message || '请求不合法' };
      } else {
        ctx.status = 500;
        ctx.body = { ok: false, error: '服务内部错误' };
        services.logger.error('HTTP', `${ctx.method} ${ctx.path} 失败：${err.message}`);
      }
      if (env.offline) ctx.set('X-TA-Offline', '1');
    }
  };
}

export function originGuard(): Middleware<AppState> {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  return async (ctx, next) => {
    if (!ctx.path.startsWith('/api') || safeMethods.has(ctx.method)) {
      await next();
      return;
    }
    const origin = String(ctx.headers.origin || '');
    const referer = String(ctx.headers.referer || '');
    let candidate = origin;
    if (!candidate && referer) {
      try {
        candidate = new URL(referer).origin;
      } catch {
        candidate = '';
      }
    }
    if (ctx.headers['sec-fetch-site'] === 'cross-site') {
      ctx.status = 403;
      ctx.body = { ok: false, error: '拒绝跨站请求', code: 'cross_origin' };
      return;
    }
    if (candidate) {
      let own = '';
      try {
        own = `${ctx.protocol}://${ctx.host}`;
      } catch {
        own = '';
      }
      if (candidate !== own && !env.trustedOrigins.includes(candidate)) {
        ctx.status = 403;
        ctx.body = { ok: false, error: 'Origin 不被信任', code: 'bad_origin' };
        return;
      }
    }
    await next();
  };
}

export function panelGate(services: AppServices): Middleware<AppState> {
  return async (ctx, next) => {
    if (!ctx.path.startsWith('/api')) {
      await next();
      return;
    }
    const publicApi =
      ctx.path === '/api/health' ||
      ctx.path === '/api/meta' ||
      ctx.path === '/api/panel/status' ||
      ctx.path === '/api/panel/login' ||
      ctx.path === '/api/panel/logout';
    if (publicApi) {
      await next();
      return;
    }
    const auth = services.panelAuth as PanelAuth;
    if (auth.verifyRequest(ctx)) {
      ctx.state.panel = {
        user: auth.user,
        via: auth.enabled ? (ctx.headers.authorization ? 'basic' : 'cookie') : 'open',
      };
      await next();
      return;
    }
    auth.reject(ctx);
  };
}

export function pageGate(services: AppServices): Middleware<AppState> {
  return async (ctx, next) => {
    if (ctx.path === '/login' || ctx.path.startsWith('/assets/') || ctx.path === '/favicon.svg') {
      await next();
      return;
    }
    if (!services.panelAuth.verifyRequest(ctx)) {
      services.panelAuth.reject(ctx);
      return;
    }
    ctx.state.panel = {
      user: services.panelAuth.user,
      via: services.panelAuth.enabled ? (ctx.headers.authorization ? 'basic' : 'cookie') : 'open',
    };
    await next();
  };
}
