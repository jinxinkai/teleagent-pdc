<template>
  <AppShell>
    <div class="space-y-8">
      <div v-if="session.state.offline" class="flex items-start gap-3 rounded-card border border-warning/25 bg-warning-soft/70 px-4 py-3">
        <FlaskConical class="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div>
          <p class="text-[13px] font-semibold text-ink">离线自检模式（TA_OFFLINE=1）</p>
          <p class="mt-0.5 text-[12px] leading-5 text-slate">平台接口已禁用，登录与保活仅做本地演示，不会访问 teleai 平台。</p>
        </div>
      </div>

      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-[12px] font-semibold uppercase tracking-[0.14em] text-signal">Workspace</p>
          <h1 class="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">云电脑总览</h1>
        </div>
        <div class="flex items-center gap-2">
          <BaseButton variant="secondary" :loading="refreshing" @click="refreshAll">
            <RefreshCw class="h-4 w-4" /> 刷新
          </BaseButton>
          <BaseButton variant="primary" @click="openAdd">
            <Plus class="h-4 w-4" /> 添加账号
          </BaseButton>
        </div>
      </header>

      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="账号总数" :value="accounts.state.accounts.length" :hint="`${runningCount} 个运行中`" tone="blue">
          <template #icon><Users class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="保活在线" :value="onlineCount" :hint="`${keepaliveEnabledCount} 个已启用保活`" tone="success">
          <template #icon><Zap class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="今日已领取" :value="claimedToday" :hint="`共 ${accounts.state.accounts.length} 个账号`" tone="warning">
          <template #icon><Coins class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="积分合计" :value="totalBalance" :hint="`${defaultAccount?.name || '暂无默认账号'}`" tone="neutral">
          <template #icon><Wallet class="h-4 w-4" /></template>
        </StatCard>
      </section>

      <section>
        <div class="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 class="text-[18px] font-semibold text-ink">账号列表</h2>
          </div>
          <span class="badge-neutral">{{ accounts.state.accounts.length }} 个账号</span>
        </div>

        <div v-if="accounts.state.loading && !accounts.state.loaded" class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div v-for="i in 3" :key="i" class="card h-[300px] animate-pulse p-5">
            <div class="flex gap-3">
              <div class="skeleton h-11 w-11 rounded-2xl" />
              <div class="flex-1 space-y-2">
                <div class="skeleton h-4 w-28" />
                <div class="skeleton h-3 w-40" />
              </div>
            </div>
            <div class="mt-5 grid grid-cols-2 gap-2">
              <div class="skeleton h-20" />
              <div class="skeleton h-20" />
            </div>
          </div>
        </div>

        <div v-else-if="!accounts.state.accounts.length" class="card">
          <EmptyState
            title="还没有账号"
            description="添加账号后即可开始并行保活与自动领取。"
          >
            <template #icon><Users class="h-5 w-5" /></template>
            <template #action>
              <BaseButton variant="primary" @click="openAdd"><Plus class="h-4 w-4" /> 添加账号</BaseButton>
            </template>
          </EmptyState>
        </div>

        <div v-else class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <AccountCard
            v-for="(account, index) in sortedAccounts"
            :key="account.id"
            :account="account"
            :index="index"
            @open="openDesktop"
            @reconnect="reconnect"
            @default="setDefault"
          />
          <button
            type="button"
            class="flex min-h-[260px] flex-col items-center justify-center rounded-panel border-2 border-dashed border-hairline bg-paper/40 p-6 text-center transition hover:border-signal/40 hover:bg-paper"
            @click="openAdd"
          >
            <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-info-soft text-signal"><Plus class="h-5 w-5" /></span>
            <span class="mt-4 text-[14px] font-semibold text-ink">添加账号</span>
            <span class="mt-1 max-w-[220px] text-[12px] leading-5 text-slate">账号之间独立运行</span>
          </button>
        </div>
      </section>

      <section class="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div class="card p-5">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-[16px] font-semibold text-ink">部署机状态</h2>
              <p class="mt-0.5 text-[11.5px] text-slate">{{ system?.hostname || '—' }} · {{ system?.platform || '—' }}</p>
            </div>
            <StatusPill tone="success" label="本地" />
          </div>
          <div class="mt-5 space-y-4">
            <div v-for="metric in systemMetricsList" :key="metric.label">
              <div class="flex items-baseline justify-between gap-2">
                <span class="text-[12px] font-medium text-slate">{{ metric.label }}</span>
                <span class="text-[12px] font-semibold text-ink">{{ metric.value }}%</span>
              </div>
              <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-pebble">
                <div class="h-full rounded-full transition-all duration-500" :class="metric.bar" :style="{ width: `${Math.min(100, Math.max(0, metric.value))}%` }" />
              </div>
            </div>
          </div>
          <div class="mt-5 grid grid-cols-2 gap-3 border-t border-hairline pt-4 text-[12px]">
            <div><p class="text-slate">内存</p><p class="mt-0.5 font-semibold text-ink">{{ system?.mem_used_gb ?? '—' }} / {{ system?.mem_total_gb ?? '—' }} GB</p></div>
            <div><p class="text-slate">磁盘</p><p class="mt-0.5 font-semibold text-ink">{{ system?.disk_pct ?? '—' }}% 已用</p></div>
            <div><p class="text-slate">运行时长</p><p class="mt-0.5 font-semibold text-ink">{{ system?.uptime_text || '—' }}</p></div>
            <div><p class="text-slate">任务并发</p><p class="mt-0.5 font-semibold text-ink">{{ settingsTaskConcurrency }}</p></div>
          </div>
        </div>

        <div class="card p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-[16px] font-semibold text-ink">系统负载趋势</h2>
              <p class="mt-0.5 text-[11.5px] text-slate">CPU / 内存 / 磁盘使用率</p>
            </div>
            <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
              <button
                v-for="option in (['24h', '7d'] as const)"
                :key="option"
                type="button"
                class="rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition"
                :class="systemRange === option ? 'bg-paper text-ink shadow-sm' : 'text-slate hover:text-ink'"
                @click="setSystemRange(option)"
              >
                {{ option === '24h' ? '24 小时' : '7 天' }}
              </button>
            </div>
          </div>
          <div v-if="systemLoading" class="skeleton mt-4 h-[240px] w-full" />
          <EChart v-else :option="systemChartOption" height="240px" class="mt-2" />
        </div>
      </section>
    </div>

    <BaseModal v-model="addOpen" title="添加账号" width="md">
      <form id="add-account-form" class="space-y-4" @submit.prevent="submitAdd">
        <BaseInput v-model="addForm.name" label="显示名称（可选）" placeholder="例如：主账号 / 测试号" />
        <BaseInput v-model="addForm.account" label="登录账号" placeholder="手机号或邮箱" autocomplete="username" required>
          <template #prefix><UserRound class="h-4 w-4" /></template>
        </BaseInput>
        <BaseInput v-model="addForm.password" label="登录密码" type="password" placeholder="仅用于换取 operationToken" autocomplete="current-password" required>
          <template #prefix><LockKeyhole class="h-4 w-4" /></template>
        </BaseInput>
        <BaseToggle v-model="addForm.remember" label="记住密码" description="使用 AES-256-GCM 加密保存，用于自动续期" />
        <p v-if="addError" class="rounded-button border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] leading-5 text-danger">
          {{ addError }}
        </p>
        <p class="hint">若平台需要滑块验证，请先在详情页使用「粘贴 operationToken」方式登录。</p>
      </form>
      <template #footer>
        <BaseButton variant="secondary" :disabled="addLoading" @click="addOpen = false">取消</BaseButton>
        <BaseButton type="submit" form="add-account-form" variant="primary" :loading="addLoading">
          <Plus class="h-4 w-4" /> 添加并登录
        </BaseButton>
      </template>
    </BaseModal>
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Coins,
  FlaskConical,
  LockKeyhole,
  Plus,
  RefreshCw,
  UserRound,
  Users,
  Wallet,
  Zap,
} from 'lucide-vue-next';
import type { AccountSummary, SystemMetrics, SystemSnapshot } from '@shared/types';
import type { EChartsOption } from 'echarts';
import AppShell from '@/components/AppShell.vue';
import AccountCard from '@/components/AccountCard.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import BaseModal from '@/components/BaseModal.vue';
import BaseToggle from '@/components/BaseToggle.vue';
import EChart from '@/components/EChart.vue';
import EmptyState from '@/components/EmptyState.vue';
import StatCard from '@/components/StatCard.vue';
import StatusPill from '@/components/StatusPill.vue';
import { useAccounts } from '@/stores/accounts';
import { useSession } from '@/stores/session';
import { api, ApiError } from '@/api/client';
import { toast } from '@/composables/toast';
import { fmtNumber } from '@/lib/format';

const route = useRoute();
const router = useRouter();
const session = useSession();
const accounts = useAccounts();

const refreshing = ref(false);
const system = ref<SystemSnapshot | null>(null);
const systemMetrics = ref<SystemMetrics | null>(null);
const systemRange = ref<'24h' | '7d'>('24h');
const systemLoading = ref(false);
const settingsTaskConcurrency = ref(2);
// 多账号操作互不阻塞：每个账号独立记录进行中的动作。
const actionIds = reactive(new Set<string>());

const addOpen = ref(false);
const addLoading = ref(false);
const addError = ref('');
const addForm = reactive({ name: '', account: '', password: '', remember: true });

let pollTimer: number | null = null;
let systemTimer: number | null = null;

const sortedAccounts = computed(() =>
  [...accounts.state.accounts].sort((a, b) => {
    if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  }),
);
const defaultAccount = computed<AccountSummary | null>(() => sortedAccounts.value[0] || null);
const runningCount = computed(() => accounts.state.accounts.filter((item) => item.runtime === 'running').length);
const onlineCount = computed(() => accounts.state.accounts.filter((item) => item.keepalive.state === 'online').length);
const keepaliveEnabledCount = computed(() => accounts.state.accounts.filter((item) => item.keepalive.enabled).length);
const totalBalance = computed(() => {
  const values = accounts.state.accounts.map((item) => item.points.balance).filter((v): v is number => typeof v === 'number');
  return values.length ? fmtNumber(values.reduce((a, b) => a + b, 0)) : '—';
});
const claimedToday = computed(() => {
  const today = new Date();
  const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return accounts.state.accounts.filter((item) => item.scheduler.last_claim_date === key).length;
});

const systemBars = computed(() => [
  { label: 'CPU', value: system.value?.cpu_pct ?? 0, bar: 'bg-signal' },
  { label: '内存', value: system.value?.mem_pct ?? 0, bar: 'bg-cyan' },
  { label: '磁盘', value: system.value?.disk_pct ?? 0, bar: 'bg-ink' },
]);
const systemMetricsList = computed(() => systemBars.value);

const systemChartOption = computed<EChartsOption>(() => {
  const points = systemMetrics.value?.system || [];
  return {
    color: ['#006bff', '#e55cff', '#0b3558'],
    grid: { left: 12, right: 12, top: 28, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#ffffff',
      borderColor: '#d4e0ed',
      textStyle: { color: '#0b3558', fontSize: 12 },
    },
    legend: {
      top: 0,
      right: 0,
      icon: 'roundRect',
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: '#476788', fontSize: 11 },
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: points.map((p) => new Date(p.t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })),
      axisLine: { lineStyle: { color: '#d4e0ed' } },
      axisTick: { show: false },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      max: 100,
      splitLine: { lineStyle: { color: '#f0f3f8' } },
      axisLabel: { color: '#a6bbd1', fontSize: 10, formatter: '{value}%' },
    },
    series: [
      { name: 'CPU', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, areaStyle: { opacity: 0.08 }, data: points.map((p) => p.cpu_pct) },
      { name: '内存', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, areaStyle: { opacity: 0.06 }, data: points.map((p) => p.mem_pct) },
      { name: '磁盘', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 1.5, type: 'dashed' }, data: points.map((p) => p.disk_pct) },
    ],
  };
});

async function refreshAll(): Promise<void> {
  refreshing.value = true;
  try {
    await Promise.all([accounts.load(true), loadSystem()]);
  } catch (error) {
    toast.error('刷新失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    refreshing.value = false;
  }
}

async function loadSystem(): Promise<void> {
  try {
    system.value = await api.system();
  } catch {
    /* 系统状态失败不影响账号 */
  }
}

async function loadSystemMetrics(): Promise<void> {
  systemLoading.value = true;
  try {
    const res = await api.systemMetrics(systemRange.value);
    systemMetrics.value = res.metrics;
  } catch {
    systemMetrics.value = null;
  } finally {
    systemLoading.value = false;
  }
}

async function setSystemRange(range: '24h' | '7d'): Promise<void> {
  if (systemRange.value === range) return;
  systemRange.value = range;
  await loadSystemMetrics();
}

function openAdd(): void {
  addError.value = '';
  addForm.name = '';
  addForm.account = '';
  addForm.password = '';
  addForm.remember = true;
  addOpen.value = true;
}

async function submitAdd(): Promise<void> {
  addError.value = '';
  if (!addForm.account.trim() || !addForm.password) {
    addError.value = '账号和密码都要填';
    return;
  }
  addLoading.value = true;
  try {
    const res = await api.createAccount({
      name: addForm.name.trim() || undefined,
      account: addForm.account.trim(),
      password: addForm.password,
      remember: addForm.remember,
    });
    await accounts.load(true);
    if (res.login_ok) {
      toast.success('账号已添加', `${res.account.name} 登录成功`);
      addOpen.value = false;
    } else {
      addError.value = `账号已创建，但登录失败：${res.login_error || '请到详情页重试登录'}`;
      toast.warning('账号已创建', '登录未成功，可在详情页重试或粘贴 Token');
    }
  } catch (error) {
    addError.value = error instanceof ApiError ? error.message : '添加账号失败';
  } finally {
    addLoading.value = false;
  }
}

async function openDesktop(account: AccountSummary): Promise<void> {
  if (actionIds.has(account.id)) return;
  actionIds.add(account.id);
  const tab = window.open('', '_blank');
  try {
    const res = await api.openDesktop(account.id);
    if (tab) tab.location.href = res.url;
    else window.location.href = res.url;
  } catch (error) {
    tab?.close();
    toast.error('打开云电脑失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    actionIds.delete(account.id);
  }
}

async function reconnect(account: AccountSummary): Promise<void> {
  if (actionIds.has(account.id)) return;
  actionIds.add(account.id);
  try {
    const res = await api.reconnect(account.id);
    if (res.ok) toast.success('已触发保活', `${account.name} 状态：${res.state}`);
    else toast.warning('保活未完成', res.error || res.state);
    await accounts.load(true);
  } catch (error) {
    toast.error('保活失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    actionIds.delete(account.id);
  }
}

async function setDefault(account: AccountSummary): Promise<void> {
  try {
    await api.setDefaultAccount(account.id);
    await accounts.load(true);
    toast.success('默认账号已切换', account.name);
  } catch (error) {
    toast.error('切换失败', error instanceof ApiError ? error.message : '请稍后重试');
  }
}

function openAddFromQuery(): void {
  if (route.query.add === '1') {
    openAdd();
    void router.replace({ name: 'overview' });
  }
}

watch(() => route.query.add, openAddFromQuery);

onMounted(async () => {
  await accounts.load().catch(() => {});
  await Promise.all([loadSystem(), loadSystemMetrics()]);
  try {
    const settings = await api.settings();
    settingsTaskConcurrency.value = settings.settings.task_concurrency;
  } catch {
    /* ignore */
  }
  openAddFromQuery();
  pollTimer = window.setInterval(() => {
    void accounts.load(true).catch(() => {});
  }, 5000);
  systemTimer = window.setInterval(() => {
    void loadSystem();
    void loadSystemMetrics();
  }, 30_000);
});

onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer);
  if (systemTimer) window.clearInterval(systemTimer);
});
</script>
