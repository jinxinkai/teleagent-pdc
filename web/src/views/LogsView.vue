<template>
  <AppShell>
    <div class="space-y-6">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-[12px] font-semibold uppercase tracking-[0.14em] text-signal">Observability</p>
          <h1 class="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">运行日志</h1>
        </div>
        <div class="flex items-center gap-2">
          <BaseToggle v-model="auto" label="自动刷新" />
          <BaseButton variant="secondary" :loading="loading" @click="load"><RefreshCw class="h-4 w-4" /> 刷新</BaseButton>
        </div>
      </header>

      <section class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="当前记录" :value="logs.length" hint="最多读取最近 500 条" tone="neutral" />
        <StatCard label="错误" :value="errorCount" hint="需要关注" tone="danger" />
        <StatCard label="警告" :value="warningCount" hint="可能异常" tone="warning" />
        <StatCard label="账号" :value="accounts.state.accounts.length" hint="按账号筛选" tone="blue" />
      </section>

      <section class="card p-4 sm:p-5">
        <div class="flex flex-wrap items-center gap-2">
          <BaseSelect v-model="account" class="w-full sm:w-52" :options="accountOptions" />
          <BaseSelect v-model="level" class="w-full sm:w-36" :options="levelOptions" />
          <div class="relative min-w-[200px] flex-1">
            <Search class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist" />
            <input v-model="search" class="input input-sm pl-9" placeholder="搜索来源 / 账号 / 内容（回车）" @keyup.enter="load" />
          </div>
          <BaseButton variant="primary" size="sm" :loading="loading" @click="load">筛选</BaseButton>
          <BaseButton v-if="hasFilters" variant="ghost" size="sm" @click="reset">重置</BaseButton>
        </div>
        <p class="mt-3 text-[11.5px] text-slate">
          最近刷新：{{ lastLoaded ? fmtDateTime(lastLoaded) : '—' }} · {{ auto ? '每 6 秒自动刷新' : '自动刷新已暂停' }}
        </p>
        <div class="mt-3">
          <LogList :entries="logs" max-height="600px" />
        </div>
      </section>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RefreshCw, Search } from 'lucide-vue-next';
import type { LogEntry } from '@shared/types';
import AppShell from '@/components/AppShell.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToggle from '@/components/BaseToggle.vue';
import LogList from '@/components/LogList.vue';
import StatCard from '@/components/StatCard.vue';
import { useAccounts } from '@/stores/accounts';
import { api, ApiError } from '@/api/client';
import { toast } from '@/composables/toast';
import { fmtDateTime } from '@/lib/format';

const accounts = useAccounts();
const logs = ref<LogEntry[]>([]);
const loading = ref(false);
const auto = ref(true);
const account = ref('');
const level = ref('all');
const search = ref('');
const lastLoaded = ref(0);
let timer: number | null = null;

const accountOptions = computed(() => [
  { value: '', label: '全部账号' },
  ...accounts.state.accounts.map((item) => ({ value: item.id, label: item.name })),
]);
const levelOptions = [
  { value: 'all', label: '全部级别' },
  { value: 'debug', label: 'DEBUG' },
  { value: 'info', label: 'INFO' },
  { value: 'warning', label: 'WARN' },
  { value: 'error', label: 'ERROR' },
];
const errorCount = computed(() => logs.value.filter((item) => item.level === 'error').length);
const warningCount = computed(() => logs.value.filter((item) => item.level === 'warning').length);
const hasFilters = computed(() => !!account.value || level.value !== 'all' || !!search.value.trim());

async function load(): Promise<void> {
  loading.value = true;
  try {
    logs.value = await api.logs({
      limit: 500,
      account: account.value || undefined,
      level: level.value,
      search: search.value.trim() || undefined,
    });
    lastLoaded.value = Date.now();
  } catch (error) {
    toast.error('日志加载失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    loading.value = false;
  }
}

function reset(): void {
  account.value = '';
  level.value = 'all';
  search.value = '';
  void load();
}

watch([account, level], () => void load());

onMounted(async () => {
  if (!accounts.state.loaded) await accounts.load().catch(() => {});
  await load();
  timer = window.setInterval(() => {
    if (auto.value) void load();
  }, 6000);
});

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
});
</script>
