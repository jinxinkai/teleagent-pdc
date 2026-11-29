<template>
  <article class="card card-hover flex h-full flex-col p-5">
    <div class="flex items-start gap-3">
      <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[15px] font-bold text-white" :style="{ background: gradient }">
        {{ initialOf(account.name) }}
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <RouterLink :to="`/accounts/${account.id}`" class="truncate text-[15px] font-semibold text-ink transition hover:text-signal">
            {{ account.name }}
          </RouterLink>
          <span v-if="account.is_default" class="badge-blue px-2 py-0.5 text-[10px]">默认</span>
          <span v-if="!account.enabled" class="badge-neutral px-2 py-0.5 text-[10px]">已停用</span>
        </div>
        <p class="mt-1 truncate text-[12px] text-slate">
          {{ account.auth.account_masked || '未登录' }}
          <span class="mx-1 text-mist">·</span>
          {{ account.auth.ok ? `登录剩余 ${fmtDays(account.auth.days_left)}` : '登录已失效' }}
        </p>
      </div>
      <StatusPill :tone="runtimeTone(account.runtime)" :label="runtimeLabel(account.runtime)" class="shrink-0" />
    </div>

    <div class="mt-5 grid grid-cols-2 gap-2">
      <div class="rounded-card bg-cloud px-3 py-2.5">
        <p class="text-[10.5px] font-semibold uppercase tracking-wide text-slate">积分余额</p>
        <p class="mt-1 text-[20px] font-bold leading-none text-ink">{{ account.points.balance == null ? '—' : fmtNumber(account.points.balance) }}</p>
        <p class="mt-1 truncate text-[10.5px] text-slate">{{ account.points.plan || '暂无套餐信息' }}</p>
      </div>
      <div class="rounded-card bg-cloud px-3 py-2.5">
        <p class="text-[10.5px] font-semibold uppercase tracking-wide text-slate">实例状态</p>
        <p class="mt-2">
          <StatusPill :tone="instanceTone(account.keepalive.instance_status)" :label="instanceLabel(account.keepalive.instance_status)" />
        </p>
        <p class="mt-1 truncate text-[10.5px] text-slate">{{ account.keepalive.instance_id || '自动选择实例' }}</p>
      </div>
    </div>

    <div class="mt-3 flex items-center justify-between gap-2 rounded-card border border-hairline/80 px-3 py-2.5">
      <div class="flex items-center gap-2">
        <StatusPill :tone="keepaliveTone(account.keepalive.state)" :label="keepaliveLabel(account.keepalive.state)" />
        <span class="text-[11px] text-slate">{{ account.keepalive.last_ticket_text ? `换票 ${account.keepalive.last_ticket_text}` : '尚未换票' }}</span>
      </div>
      <button
        type="button"
        class="rounded p-1 text-mist transition hover:text-signal"
        :title="account.is_default ? '当前默认账号' : '设为默认账号'"
        :disabled="account.is_default"
        @click="!account.is_default && emit('default', account)"
      >
        <Star class="h-4 w-4" :class="account.is_default ? 'fill-signal text-signal' : ''" />
      </button>
    </div>

    <p v-if="account.last_error" class="mt-3 line-clamp-2 rounded-button bg-danger-soft/70 px-2.5 py-2 text-[11px] leading-4 text-danger">
      {{ account.last_error }}
    </p>

    <div class="mt-auto flex items-center gap-1.5 pt-4">
      <RouterLink :to="`/accounts/${account.id}`" class="btn-secondary btn-sm flex-1 justify-center">
        查看详情
        <ChevronRight class="h-3.5 w-3.5" />
      </RouterLink>
      <button type="button" class="btn-secondary btn-sm btn-icon" title="打开云电脑" :disabled="!account.auth.ok" @click="emit('open', account)">
        <MonitorPlay class="h-4 w-4" />
      </button>
      <button type="button" class="btn-secondary btn-sm btn-icon" title="立即保活一轮" :disabled="!account.auth.ok" @click="emit('reconnect', account)">
        <Zap class="h-4 w-4" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronRight, MonitorPlay, Star, Zap } from 'lucide-vue-next';
import type { AccountSummary } from '@shared/types';
import StatusPill from './StatusPill.vue';
import {
  fmtDays,
  fmtNumber,
  initialOf,
  instanceLabel,
  instanceTone,
  keepaliveLabel,
  keepaliveTone,
  runtimeLabel,
  runtimeTone,
} from '@/lib/format';

const props = defineProps<{ account: AccountSummary; index?: number }>();
const emit = defineEmits<{ open: [account: AccountSummary]; reconnect: [account: AccountSummary]; default: [account: AccountSummary] }>();

const gradients = [
  'linear-gradient(135deg, #0b3558, #006bff)',
  'linear-gradient(135deg, #004eba, #0099ff)',
  'linear-gradient(135deg, #476788, #0b3558)',
  'linear-gradient(135deg, #006bff, #e55cff)',
  'linear-gradient(135deg, #14804a, #0099ff)',
];
const gradient = computed(() => gradients[(props.index || 0) % gradients.length]);
</script>
