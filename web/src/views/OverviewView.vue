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
          <p class="text-[12px] font-semibold uppercase tracking-[0.14em] text-signal">Cloud PC</p>
          <h1 class="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">云主机总览</h1>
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
        <StatCard label="云主机" :value="accounts.state.accounts.length" :hint="`${runningCount} 台在线`" tone="blue">
          <template #icon><MonitorPlay class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="保活中" :value="onlineCount" :hint="`${keepaliveEnabledCount} 个已启用`" tone="success">
          <template #icon><Zap class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="需处理" :value="attentionCount" :hint="attentionCount ? '掉线 / 登录失效' : '全部正常'" :tone="attentionCount ? 'danger' : 'neutral'">
          <template #icon><AlertTriangle class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="今日积分" :value="`${claimedToday}/${accounts.state.accounts.length}`" :hint="`合计 ${totalBalance}`" tone="warning">
          <template #icon><Coins class="h-4 w-4" /></template>
        </StatCard>
      </section>

      <section class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <div class="mb-4 flex items-center justify-between gap-3">
            <h2 class="text-[18px] font-semibold text-ink">云主机列表</h2>
            <span class="badge-neutral">{{ accounts.state.accounts.length }} 台</span>
          </div>

          <div v-if="accounts.state.loading && !accounts.state.loaded" class="grid gap-4 md:grid-cols-2">
            <div v-for="i in 2" :key="i" class="card h-[300px] animate-pulse p-5">
              <div class="flex gap-3">
                <div class="skeleton h-10 w-10 rounded-xl" />
                <div class="flex-1 space-y-2">
                  <div class="skeleton h-4 w-28" />
                  <div class="skeleton h-3 w-40" />
                </div>
              </div>
              <div class="skeleton mt-5 h-32 w-full" />
            </div>
          </div>

          <div v-else-if="!accounts.state.accounts.length" class="card">
            <EmptyState title="还没有账号" description="添加账号后即可托管云主机。">
              <template #icon><MonitorPlay class="h-5 w-5" /></template>
              <template #action>
                <BaseButton variant="primary" @click="openAdd"><Plus class="h-4 w-4" /> 添加账号</BaseButton>
              </template>
            </EmptyState>
          </div>

          <div v-else class="grid gap-4 md:grid-cols-2">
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
              class="flex min-h-[220px] flex-col items-center justify-center rounded-panel border-2 border-dashed border-hairline bg-paper/40 p-6 text-center transition hover:border-signal/40 hover:bg-paper"
              @click="openAdd"
            >
              <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-info-soft text-signal"><Plus class="h-5 w-5" /></span>
              <span class="mt-4 text-[14px] font-semibold text-ink">添加账号</span>
            </button>
          </div>
        </div>

        <aside class="card flex max-h-[720px] flex-col p-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-[15px] font-semibold text-ink">运行日志</h2>
            <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
              <button
                v-for="option in levelOptions"
                :key="option.value"
                type="button"
                class="rounded-[6px] px-2 py-1 text-[11px] font-semibold transition"
                :class="level === option.value ? 'bg-paper text-ink shadow-sm' : 'text-slate hover:text-ink'"
                @click="setLevel(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <p class="mt-1 text-[11px] text-slate">
            {{ logsUpdated ? `更新于 ${logsUpdated}` : '加载中…' }} · 每 6 秒刷新
          </p>
          <div class="mt-3 min-h-0 flex-1 overflow-hidden">
            <LogList :entries="logs" max-height="600px" />
          </div>
        </aside>
      </section>
    </div>

    <BaseModal v-model="addOpen" title="添加账号" width="md">
      <form id="add-account-form" class="space-y-4" @submit.prevent="submitAdd">
        <BaseInput v-model="addForm.account" label="登录账号" placeholder="手机号或邮箱" autocomplete="username" required>
          <template #prefix><UserRound class="h-4 w-4" /></template>
        </BaseInput>
        <BaseInput v-model="addForm.password" label="登录密码" type="password" placeholder="仅用于换取 operationToken" autocomplete="current-password" required>
          <template #prefix><LockKeyhole class="h-4 w-4" /></template>
        </BaseInput>
        <BaseInput v-model="addForm.name" label="显示名称（可选）" placeholder="留空则使用登录账号" />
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
import { AlertTriangle, Coins, FlaskConical, LockKeyhole, MonitorPlay, Plus, RefreshCw, UserRound, Zap } from 'lucide-vue-next';
import type { AccountSummary, LogEntry } from '@shared/types';
import { RUNNING_STATUSES } from '@shared/constants';
import AppShell from '@/components/AppShell.vue';
import AccountCard from '@/components/AccountCard.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import BaseModal from '@/components/BaseModal.vue';
import BaseToggle from '@/components/BaseToggle.vue';
import EmptyState from '@/components/EmptyState.vue';
import LogList from '@/components/LogList.vue';
import StatCard from '@/components/StatCard.vue';
import { useAccounts } from '@/stores/accounts';
import { useSession } from '@/stores/session';
import { api, ApiError } from '@/api/client';
import { toast } from '@/composables/toast';
import { fmtNumber } from '@/lib/format';

const levelOptions = [
  { value: 'all', label: '全部' },
  { value: 'warning', label: '警告' },
  { value: 'error', label: '错误' },
] as const;

const route = useRoute();
const router = useRouter();
const session = useSession();
const accounts = useAccounts();

const refreshing = ref(false);
// 多账号操作互不阻塞：每个账号独立记录进行中的动作。
const actionIds = reactive(new Set<string>());

const logs = ref<LogEntry[]>([]);
const level = ref<'all' | 'warning' | 'error'>('all');
const logsUpdated = ref('');
const addOpen = ref(false);
const addLoading = ref(false);
const addError = ref('');
const addForm = reactive({ name: '', account: '', password: '', remember: true });

let pollTimer: number | null = null;
let logsTimer: number | null = null;

const sortedAccounts = computed(() =>
  [...accounts.state.accounts].sort((a, b) => {
    if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN');
  }),
);
const isRunning = (status: number | null | undefined): boolean => status != null && RUNNING_STATUSES.has(status);
const runningCount = computed(() => accounts.state.accounts.filter((item) => isRunning(item.keepalive.instance_status)).length);
const onlineCount = computed(() => accounts.state.accounts.filter((item) => item.keepalive.state === 'online').length);
const keepaliveEnabledCount = computed(() => accounts.state.accounts.filter((item) => item.keepalive.enabled).length);
const attentionCount = computed(
  () =>
    accounts.state.accounts.filter(
      (item) => item.enabled && (!item.auth.ok || item.runtime === 'error' || !isRunning(item.keepalive.instance_status)),
    ).length,
);
const totalBalance = computed(() => {
  const values = accounts.state.accounts.map((item) => item.points.balance).filter((v): v is number => typeof v === 'number');
  return values.length ? fmtNumber(values.reduce((a, b) => a + b, 0)) : '—';
});
const claimedToday = computed(() => {
  const today = new Date();
  const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return accounts.state.accounts.filter((item) => item.scheduler.last_claim_date === key).length;
});

async function loadLogs(): Promise<void> {
  try {
    logs.value = await api.logs({ limit: 30, level: level.value });
    logsUpdated.value = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } catch {
    /* 日志失败不影响主流程 */
  }
}

async function setLevel(next: 'all' | 'warning' | 'error'): Promise<void> {
  if (level.value === next) return;
  level.value = next;
  await loadLogs();
}

async function refreshAll(): Promise<void> {
  refreshing.value = true;
  try {
    await Promise.all([accounts.load(true), loadLogs()]);
  } catch (error) {
    toast.error('刷新失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    refreshing.value = false;
  }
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
    if (res.ok) toast.success('保活已完成', `${account.name} 状态：${res.state}`);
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
  await Promise.all([accounts.load().catch(() => {}), loadLogs()]);
  openAddFromQuery();
  pollTimer = window.setInterval(() => {
    void accounts.load(true).catch(() => {});
  }, 5000);
  logsTimer = window.setInterval(() => {
    void loadLogs();
  }, 6000);
});

onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer);
  if (logsTimer) window.clearInterval(logsTimer);
});
</script>
