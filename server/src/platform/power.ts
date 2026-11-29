import type { AccountConfig, PowerStatus, RestartPlan } from '../../../shared/types';
import { WEEKDAY_NAMES } from '../../../shared/constants';
import type { Logger } from '../logger';
import type { KeepAlive } from './keepalive';
import type { NotifierLike } from './keepalive';
import { TaskQueue } from '../store/lock';

export interface PowerOptions {
  accountId: string;
  accountName: string;
  log: Logger;
  notifier: NotifierLike;
  ka: KeepAlive;
  queue: TaskQueue;
  getConfig: () => AccountConfig;
  isEnabled: () => boolean;
  initialLastPlanDay: string;
  setLastPlanDay: (day: string) => Promise<void>;
}

export class Power {
  private plan: RestartPlan;
  private busyCheck: (() => boolean) | null = null;
  private lastPlanDay: string;
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly options: PowerOptions) {
    this.plan = Power.normalizePlan(options.getConfig().power.restart_plan);
    this.lastPlanDay = options.initialLastPlanDay || '';
    this.timer = setInterval(() => {
      this.planTick().catch((error) => {
        this.options.log.error('Power', `计划检查异常: ${(error as Error).message}`, this.ctx());
      });
    }, 30_000);
    this.timer.unref();
  }

  private ctx() {
    return { accountId: this.options.accountId, accountName: this.options.accountName };
  }

  static normalizePlan(plan: Partial<RestartPlan> | undefined): RestartPlan {
    const weekday = Number(plan?.weekday);
    return {
      enabled: !!plan?.enabled,
      mode: plan?.mode === 'weekly' ? 'weekly' : 'daily',
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(plan?.time)) ? String(plan?.time) : '04:30',
      weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 0,
    };
  }

  setBusyCheck(fn: () => boolean): void {
    this.busyCheck = fn;
  }

  applyPlan(plan: Partial<RestartPlan> | undefined): void {
    this.plan = Power.normalizePlan(plan);
    this.options.log.info('Power', `重启计划已更新：${this.planText()}`, this.ctx());
  }

  planText(): string {
    if (!this.plan.enabled) return '无';
    const weekday = WEEKDAY_NAMES[this.plan.weekday] || '周日';
    return this.plan.mode === 'weekly' ? `每周${weekday} ${this.plan.time}` : `每日 ${this.plan.time}`;
  }

  async planTick(): Promise<void> {
    const plan = this.plan;
    if (!plan.enabled) return;
    if (!this.options.isEnabled()) return;
    if (!this.options.ka.token) return;
    const now = new Date();
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (hm !== plan.time) return;
    if (plan.mode === 'weekly' && now.getDay() !== plan.weekday) return;
    const dayKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (this.lastPlanDay === dayKey) return;
    if (this.busyCheck?.()) {
      this.options.log.warn('Power', '定时重启：有任务进行中（如积分领取），本轮跳过', this.ctx());
      return;
    }
    this.lastPlanDay = dayKey;
    await this.options.setLastPlanDay(dayKey);
    this.options.log.warn('Power', `⏰ 定时重启触发：${this.planText()}`, this.ctx());
    try {
      await this.options.ka.platformRestart();
      void this.options.notifier.event(
        'restart-plan',
        '定时重启执行',
        `账号：${this.options.accountName}\n计划：${this.planText()}\n时间：${now.toLocaleString('zh-CN')}\n已调用 instance/restart，约 1 分钟恢复。`,
        60,
        this.ctx(),
      );
    } catch (error) {
      this.options.log.error('Power', `定时重启失败（平台接口）：${(error as Error).message}`, this.ctx());
      void this.options.notifier.event(
        'restart-plan-fail',
        '定时重启失败',
        `账号：${this.options.accountName}\n计划：${this.planText()}\n错误：${(error as Error).message}`,
        10,
        this.ctx(),
      );
    }
  }

  status(): PowerStatus {
    return {
      restart_plan: { ...this.plan },
      restart_plan_text: this.planText(),
      plan_available: !!this.options.ka.token,
    };
  }

  dispose(): void {
    clearInterval(this.timer);
  }
}
