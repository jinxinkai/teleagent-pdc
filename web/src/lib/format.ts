import { instanceStatusText } from '@shared/constants';
import type { HibernationState, KeepAliveState, KeepAliveStatus, RelayState, RuntimeState } from '@shared/types';

export type Tone = 'neutral' | 'blue' | 'success' | 'warning' | 'danger';

export function fmtDateTime(value: string | number | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function fmtTime(value: string | number | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function timeAgo(value: string | number | null | undefined): string {
  if (!value) return '从未';
  const t = typeof value === 'number' ? value : new Date(value).getTime();
  if (!Number.isFinite(t)) return '从未';
  const diff = Math.floor((Date.now() - t) / 1000);
  if (diff < 0) {
    const future = Math.abs(diff);
    if (future < 60) return '马上';
    if (future < 3600) return `${Math.floor(future / 60)} 分钟后`;
    if (future < 86400) return `${Math.floor(future / 3600)} 小时后`;
    return `${Math.floor(future / 86400)} 天后`;
  }
  if (diff < 10) return '刚刚';
  if (diff < 60) return `${diff} 秒前`;
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export function fmtNumber(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return value.toLocaleString('zh-CN');
}

export function fmtDays(value: string | number | null | undefined): string {
  if (value == null || value === '') return '未知';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (n <= 0) return '已过期';
  if (n >= 1) return `${n.toFixed(n >= 10 ? 0 : 1)} 天`;
  return `${Math.max(1, Math.round(n * 24))} 小时`;
}

export function instanceLabel(status: number | null | undefined): string {
  if (status == null) return '未知';
  return instanceStatusText(status) || `状态 ${status}`;
}

export function instanceTone(status: number | null | undefined): Tone {
  if (status == null) return 'neutral';
  if (status === 4 || status === 100) return 'success';
  if ([1, 2, 5, 6, 7].includes(status)) return 'warning';
  if ([3, 8, 9].includes(status)) return 'neutral';
  return 'danger';
}

export function keepaliveTone(state: KeepAliveState | string | null | undefined): Tone {
  if (state === 'online') return 'success';
  if (state === 'starting' || state === 'healing') return 'warning';
  if (state === 'error') return 'danger';
  return 'neutral';
}

export function keepaliveLabel(state: KeepAliveState | string | null | undefined): string {
  return (
    {
      off: '未运行',
      starting: '启动中',
      online: '保活中',
      healing: '自愈中',
      error: '异常',
    }[String(state)] || String(state || '未知')
  );
}

export function hibernationLabel(
  hibernation: HibernationState | string | null | undefined,
  reason?: number | null,
): string {
  if (!hibernation) return reason != null ? `运行中（reason ${reason}）` : '运行中';
  if (hibernation === 'recycled') return '资源已回收';
  if (hibernation === 'hibernated') return reason === 10 ? '已休眠（10）' : '已休眠';
  return String(hibernation);
}

export function relayLabel(state: RelayState | string | null | undefined): string {
  return (
    {
      off: '未连接',
      connecting: '连接中',
      bound: '已绑定',
      error: '异常',
    }[String(state)] || String(state || '未知')
  );
}

export function relayTone(state: RelayState | string | null | undefined): Tone {
  if (state === 'bound') return 'success';
  if (state === 'connecting') return 'warning';
  if (state === 'error') return 'danger';
  return 'neutral';
}

export function runtimeTone(state: RuntimeState | string | null | undefined): Tone {
  if (state === 'running') return 'success';
  if (state === 'initializing') return 'warning';
  if (state === 'error') return 'danger';
  return 'neutral';
}

export function runtimeLabel(state: RuntimeState | string | null | undefined): string {
  return (
    {
      running: '运行中',
      initializing: '初始化',
      stopped: '未运行',
      error: '异常',
    }[String(state)] || String(state || '未知')
  );
}

export function authTone(ok: boolean, daysLeft: string | number | null | undefined): Tone {
  if (!ok) return 'danger';
  const n = Number(daysLeft);
  if (!Number.isFinite(n)) return 'neutral';
  if (n <= 2) return 'danger';
  if (n <= 7) return 'warning';
  return 'success';
}

export function planText(mode: 'daily' | 'weekly', time: string, weekday: number): string {
  if (mode === 'weekly') {
    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `每${names[weekday] || '周日'} ${time}`;
  }
  return `每日 ${time}`;
}

export function truncate(value: string, max = 80): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function initialOf(name: string): string {
  return (name || '?').trim().slice(0, 1).toUpperCase();
}

/**
 * 桌面连接票状态。平台只在 connect 时下发票据，票据有效期即云电脑可打开的时间窗口；
 * 它不等同于实例电源状态，也不代表有人正连在桌面上。
 */
export function desktopTicket(
  keepalive: KeepAliveStatus | null | undefined,
): { tone: Tone; label: string; detail: string } {
  if (!keepalive?.last_ticket_at) {
    return { tone: 'neutral', label: '未连接', detail: '尚未取得连接票' };
  }
  const ttl = Number((keepalive.instance_info as Record<string, unknown> | null)?.connectTimeout);
  const ttlMs = (Number.isFinite(ttl) && ttl > 0 ? ttl : 600) * 1000;
  const leftMs = keepalive.last_ticket_at + ttlMs - Date.now();
  if (leftMs <= 0) {
    return { tone: 'warning', label: '已过期', detail: '连接票已过期，打开云电脑会重新取票' };
  }
  const minutes = Math.max(1, Math.floor(leftMs / 60000));
  return { tone: 'success', label: '可打开', detail: `连接票剩 ${minutes} 分钟` };
}
