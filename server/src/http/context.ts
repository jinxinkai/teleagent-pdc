import type { ParameterizedContext } from 'koa';
import type { SettingsService } from '../settings';
import type { Logger } from '../logger';
import type { MetricsService } from '../metrics';
import type { Notifier } from '../platform/notify';
import type { TaskQueue } from '../store/lock';
import type { AccountManager } from '../accounts/manager';
import type { PanelAuth } from '../panel/auth';

export interface AppServices {
  settings: SettingsService;
  logger: Logger;
  metrics: MetricsService;
  notifier: Notifier;
  queue: TaskQueue;
  manager: AccountManager;
  panelAuth: PanelAuth;
  version: string;
  startedAt: number;
  offline: boolean;
}

export interface PanelState {
  user: string;
  via: 'cookie' | 'basic' | 'open';
}

export interface AppState {
  panel: PanelState | null;
}

export type Ctx = ParameterizedContext<AppState>;
