<template>
  <article class="card card-hover flex h-full flex-col p-5">
    <div class="flex items-start gap-3">
      <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[14px] font-bold text-white" :style="{ background: gradient }">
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
        <p class="mt-0.5 truncate text-[11.5px] text-slate">
          {{ account.auth.account_masked || '未登录' }}
          <span class="mx-1 text-mist">·</span>
          {{ account.auth.ok ? `登录剩余 ${fmtDays(account.auth.days_left)}` : '登录已失效' }}
        </p>
      </div>
      <button
        type="button"
        class="rounded p-1 text-mist transition hover:text-signal disabled:opacity-60"
        :title="account.is_default ? '当前默认账号' : '设为默认账号'"
        :disabled="account.is_default"
        @click="!account.is_default && emit('default', account)"
      >
        <Star class="h-4 w-4" :class="account.is_default ? 'fill-signal text-signal' : ''" />
      </button>
    </div>

    <button
      v-if="thumbnailSrc && !thumbnailFailed"
      type="button"
      class="group relative mt-4 block w-full overflow-hidden rounded-card border border-hairline bg-ink text-left"
      :title="`云电脑画面 · ${timeAgo(thumbnailAt)}，点击打开`"
      @click="emit('open', account)"
    >
      <img
        :src="thumbnailSrc"
        alt="云电脑画面"
        class="aspect-[8/5] w-full object-cover opacity-90 transition group-hover:opacity-100"
        loading="lazy"
        @error="thumbnailFailed = true"
      />
      <span class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/90">
        <MonitorPlay class="h-3 w-3" /> 实时画面
      </span>
      <span class="absolute bottom-1.5 right-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white/80">
        {{ timeAgo(thumbnailAt) }}
      </span>
    </button>

    <div class="mt-4 rounded-card border border-hairline bg-cloud/60 p-3.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-semibold uppercase tracking-wide text-slate">云主机</span>
        <span class="flex items-center gap-1.5">
          <StatusPill :tone="instanceTone(account.keepalive.instance_status)" :label="`实例${instanceLabel(account.keepalive.instance_status)}`" />
          <StatusPill :tone="ticket.tone" :label="`桌面${ticket.label}`" />
        </span>
      </div>
      <p class="mt-2 truncate font-mono text-[11px] text-slate">{{ account.keepalive.instance_id || '自动选择实例' }}</p>
      <div class="mt-3 grid grid-cols-3 divide-x divide-hairline text-center">
        <div>
          <p class="text-[10px] text-slate">保活</p>
          <p class="mt-0.5 text-[12px] font-semibold text-ink">{{ keepaliveLabel(account.keepalive.state) }}</p>
        </div>
        <div>
          <p class="text-[10px] text-slate">换票</p>
          <p class="mt-0.5 text-[12px] font-semibold text-ink">{{ account.keepalive.cycles }}</p>
        </div>
        <div>
          <p class="text-[10px] text-slate">自愈</p>
          <p class="mt-0.5 text-[12px] font-semibold text-ink">{{ account.keepalive.healed }}</p>
        </div>
      </div>
      <div class="mt-3 flex items-center justify-between border-t border-hairline pt-2 text-[10.5px] text-slate">
        <span>{{ account.keepalive.last_ticket_text ? `换票 ${account.keepalive.last_ticket_text}` : '尚未换票' }}</span>
        <span v-if="account.keepalive.service_status" class="inline-flex items-center gap-1">
          <span class="dot" :class="account.keepalive.service_status.ok ? 'text-success' : 'text-danger'" />
          服务{{ account.keepalive.service_status.ok ? '正常' : '异常' }}
        </span>
      </div>
      <p class="mt-1 text-[10.5px] text-slate">桌面 {{ ticket.detail }}</p>
    </div>

    <p class="mt-3 flex items-center justify-between text-[11.5px] text-slate">
      <span>积分 <span class="font-semibold text-ink">{{ account.points.balance == null ? '—' : fmtNumber(account.points.balance) }}</span></span>
      <span :class="claimedToday ? 'text-success' : 'text-mist'">{{ claimedToday ? '今日已领取' : '今日未领取' }}</span>
    </p>

    <p v-if="account.last_error" class="mt-2 line-clamp-2 rounded-button bg-danger-soft/70 px-2.5 py-2 text-[11px] leading-4 text-danger">
      {{ account.last_error }}
    </p>

    <div class="mt-auto flex items-center gap-1.5 pt-4">
      <button type="button" class="btn-primary btn-sm flex-1 justify-center" :disabled="!account.auth.ok" @click="emit('open', account)">
        <MonitorPlay class="h-4 w-4" /> 打开云电脑
      </button>
      <button
        type="button"
        class="btn-secondary btn-sm btn-icon"
        :title="account.keepalive.enabled ? '立即保活一轮' : '保活已暂停'"
        :disabled="!account.auth.ok || !account.keepalive.enabled"
        @click="emit('reconnect', account)"
      >
        <Zap class="h-4 w-4" />
      </button>
      <RouterLink :to="`/accounts/${account.id}`" class="btn-secondary btn-sm btn-icon" title="查看详情">
        <ChevronRight class="h-4 w-4" />
      </RouterLink>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronRight, MonitorPlay, Star, Zap } from 'lucide-vue-next';
import type { AccountSummary } from '@shared/types';
import StatusPill from './StatusPill.vue';
import {
  desktopTicket,
  fmtDays,
  fmtNumber,
  initialOf,
  instanceLabel,
  instanceTone,
  keepaliveLabel,
  timeAgo,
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
const ticket = computed(() => desktopTicket(props.account.keepalive));
const thumbnailAt = computed(() => props.account.desktop_thumbnail_at);
const thumbnailSrc = computed(() =>
  thumbnailAt.value
    ? `/api/accounts/${encodeURIComponent(props.account.id)}/desktop/thumbnail?v=${thumbnailAt.value}`
    : '',
);
const thumbnailFailed = ref(false);
watch(thumbnailAt, () => {
  thumbnailFailed.value = false;
});

const claimedToday = computed(() => {
  const today = new Date();
  const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return props.account.scheduler.last_claim_date === key;
});
</script>
