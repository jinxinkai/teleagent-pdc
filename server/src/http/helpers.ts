import type { AccountRuntime } from '../accounts/runtime';
import type { Ctx } from './context';
import { HttpError } from '../errors';

export function queryAccount(ctx: Ctx): string | undefined {
  const value = ctx.query.account;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function resolveRuntime(
  manager: { resolveRuntime: (id?: string | null) => AccountRuntime },
  ctx: Ctx,
): AccountRuntime {
  return manager.resolveRuntime(queryAccount(ctx));
}

export function requireToken(runtime: AccountRuntime): void {
  if (!runtime.enabled) throw new HttpError(400, '账号已停用，请先在设置中启用', 'account_disabled');
  if (!runtime.authModule?.token) throw new HttpError(400, '未登录，无法调用平台接口', 'not_logged_in');
}

export async function statusOf(
  manager: { defaultId: () => string | null },
  runtime: AccountRuntime,
): Promise<import('../../../shared/types').AccountSummary> {
  const summary = await runtime.status();
  summary.is_default = runtime.id === manager.defaultId();
  return summary;
}

export function parseRange(ctx: Ctx): '24h' | '7d' {
  return ctx.query.range === '7d' ? '7d' : '24h';
}

export function bodyOf<T>(ctx: Ctx, fallback: T): T {
  const body = ctx.request.body;
  return (body && typeof body === 'object' ? body : fallback) as T;
}
