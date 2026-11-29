import type { AccountConfig, ClaimResult, SchedulerStatus } from '../../../shared/types';
import type { Logger } from '../logger';
import type { Api } from './api';
import type { NotifierLike } from './keepalive';
import { SingleFlight, TaskQueue } from '../store/lock';
import type { JsonStore } from '../store/atomic';
import type { AccountState } from '../accounts/state';

export interface SchedulerOptions {
  accountId: string;
  accountName: string;
  log: Logger;
  api: Api;
  notifier: NotifierLike;
  queue: TaskQueue;
  getConfig: () => AccountConfig;
  stateStore: JsonStore<AccountState>;
  onClaim: (entry: {
    at: string;
    date: string;
    status: string;
    balance: number | null;
    source: string | null;
  }) => Promise<void>;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class Scheduler {
  private readonly flight = new SingleFlight();
  private timer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private running = false;
  private nextAt: number | null = null;
  private lastResult: ClaimResult | null = null;
  private catchupScheduled = false;

  constructor(private readonly options: SchedulerOptions) {
    this.lastResult = null;
  }

  private ctx() {
    return { accountId: this.options.accountId, accountName: this.options.accountName };
  }

  async init(): Promise<void> {
    const state = await this.options.stateStore.read();
    this.lastResult = state.last_result || null;
  }

  async status(): Promise<SchedulerStatus> {
    const state = await this.options.stateStore.read();
    return {
      claim_time: this.options.getConfig().points.claim_time,
      poll_minutes: this.options.getConfig().points.poll_minutes || 10,
      next_claim_at: this.nextAt ? new Date(this.nextAt).toISOString() : null,
      next_claim_text: this.nextAt ? new Date(this.nextAt).toLocaleString('zh-CN') : null,
      last_result: this.lastResult,
      last_claim_date: state.last_claim_date,
      claiming: this.running,
      catchup_on_start: !!this.options.getConfig().points.catchup_on_start,
    };
  }

  start(): void {
    this.scheduleNext();
    this.restartPollTimer();

    const config = this.options.getConfig();
    if (this.catchupScheduled) return;
    void this.options.stateStore
      .read()
      .then((state) => {
        const last = state.last_claim_date || '';
        if (config.points.catchup_on_start && last < today()) {
          this.catchupScheduled = true;
          this.options.log.info('Scheduler', `启动补跑：今日（${today()}）尚未领取，3 秒后执行`, this.ctx());
          const timer = setTimeout(() => {
            this.triggerClaim('catchup').catch(() => {});
          }, 3000);
          timer.unref();
        } else {
          this.options.log.info('Scheduler', `今日已领取过（${last || '无记录'}），等待下一周期`, this.ctx());
        }
      })
      .catch((error) => {
        this.options.log.warn('Scheduler', `读取领取状态失败：${(error as Error).message}`, this.ctx());
      });
  }

  private restartPollTimer(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    const minutes = Math.max(2, Number(this.options.getConfig().points.poll_minutes) || 10);
    this.pollTimer = setInterval(() => {
      this.options.api.refreshPoints().catch(() => {});
    }, minutes * 60_000);
    this.pollTimer.unref();
  }

  applyConfig(prev: AccountConfig): void {
    const next = this.options.getConfig();
    if (prev.points.poll_minutes !== next.points.poll_minutes) this.restartPollTimer();
    if (prev.points.claim_time !== next.points.claim_time) this.reschedule();
  }


  reschedule(): void {
    clearTimeout(this.timer || undefined);
    this.scheduleNext();
    this.options.log.info('Scheduler', `计划已更新：每日 ${this.options.getConfig().points.claim_time} 领取`, this.ctx());
  }

  private scheduleNext(minGapMs = 0): void {
    const [h, m] = String(this.options.getConfig().points.claim_time || '08:05')
      .split(':')
      .map((x) => Number.parseInt(x, 10));
    const now = new Date();
    const next = new Date(now);
    next.setHours(Number.isFinite(h) ? h! : 8, Number.isFinite(m) ? m! : 5, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    else if (minGapMs > 0 && next.getTime() - Date.now() <= minGapMs) next.setDate(next.getDate() + 1);
    this.nextAt = next.getTime();
    const wait = this.nextAt - Date.now();
    clearTimeout(this.timer || undefined);
    this.timer = setTimeout(() => {
      this.triggerClaim('scheduled').catch(() => {});
    }, Math.max(0, wait));
    this.timer.unref();
    this.options.log.info('Scheduler', `下一次领取：${next.toLocaleString('zh-CN')}`, this.ctx());
  }

  isBusy(): boolean {
    return this.running;
  }

  async triggerClaim(source: string): Promise<ClaimResult> {
    if (this.running) return { ok: false, error: '领取任务执行中' };
    try {
      return await this.flight.run('claim', async () => {
        this.running = true;
        this.options.log.info('Claim', `开始领取（触发：${source}，通道：API）`, this.ctx());
        try {
          const result = await this.options.queue.run(() => this.claimViaApi());
          const entry: ClaimResult = { ...result, source, at: new Date().toISOString() };
          this.lastResult = entry;
          const day = today();
          await this.options.stateStore.update((state) => {
            const next = {
              ...state,
              last_result: entry,
              last_claim_date:
                result.status === 'claimed' || result.status === 'already_claimed' ? day : state.last_claim_date,
            };
            return next;
          });
          await this.options.onClaim({
            at: entry.at!,
            date: day,
            status: result.status || 'unknown',
            balance: result.balance ?? null,
            source,
          });
          this.options.log.info('Claim', `结果：${result.status}${result.balance ? `，余额 ${result.balance}` : ''}`, this.ctx());
          if (result.status === 'claimed') {
            void this.options.notifier.event(
              'claim',
              '积分已领取',
              `账号：${this.options.accountName}\n今日 +100 积分\n余额：${result.balance ?? '未知'}\n时间：${new Date().toLocaleString('zh-CN')}`,
              60,
              this.ctx(),
            );
          }
          setTimeout(() => {
            this.options.api.refreshPoints().catch(() => {});
          }, 3000).unref();
          return { ok: true, ...result };
        } catch (error) {
          const entry: ClaimResult = { ok: false, error: (error as Error).message, source, at: new Date().toISOString() };
          this.lastResult = entry;
          await this.options.stateStore.update((state) => ({ ...state, last_result: entry }));
          this.options.log.error('Claim', `异常: ${(error as Error).message}`, this.ctx());
          void this.options.notifier.event(
            'claim-fail',
            '积分领取异常',
            `账号：${this.options.accountName}\n原因：${(error as Error).message}`,
            60,
            this.ctx(),
          );
          return entry;
        } finally {
          this.running = false;
          if (source !== 'manual') this.scheduleNext(30_000);
        }
      });
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  }

  private async claimViaApi(): Promise<ClaimResult> {
    try {
      const dayTask = (await this.options.api.dayTaskRaw()) as { data?: { activity_data?: Array<Record<string, unknown>> } };
      const activity = (dayTask.data?.activity_data || []).find((item) =>
        String(item.jump_url || '').includes('checkTask'),
      );
      if (activity && activity.action_status === 'completed') {
        await this.options.api.refreshPoints().catch(() => {});
        return { status: 'already_claimed', balance: this.options.api.pointsSnapshot().balance };
      }
    } catch (error) {
      this.options.log.warn('Claim', `查任务状态失败（${(error as Error).message}），直接尝试领取`, this.ctx());
    }

    const result = (await this.options.api.claimDailyLogin()) as { code?: number | string; data?: unknown };
    if (result && (String(result.code) === '200' || String(result.code) === '0')) {
      await this.options.api.refreshPoints().catch(() => {});
      return { status: 'claimed', balance: this.options.api.pointsSnapshot().balance, detail: result.data ?? null };
    }

    const dayTask2 = (await this.options.api.dayTaskRaw().catch(() => null)) as
      | { data?: { activity_data?: Array<Record<string, unknown>> } }
      | null;
    const activity2 = (dayTask2?.data?.activity_data || []).find((item) =>
      String(item.jump_url || '').includes('checkTask'),
    );
    if (activity2 && activity2.action_status === 'completed') {
      return { status: 'already_claimed', balance: this.options.api.pointsSnapshot().balance };
    }
    throw new Error(`领取接口返回非成功（${JSON.stringify(result).slice(0, 160)}）`);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.timer = null;
    this.pollTimer = null;
    this.catchupScheduled = false;
  }
}
