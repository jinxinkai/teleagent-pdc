<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="flex h-9 max-w-[260px] items-center gap-2 rounded-button border border-hairline bg-paper px-2.5 text-left transition hover:bg-cloud"
      @click="toggle"
    >
      <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pebble text-[11px] font-bold text-ink">
        {{ current ? initialOf(current.name) : '—' }}
      </span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-[12.5px] font-semibold leading-4 text-ink">{{ current?.name || '选择账号' }}</span>
        <span class="block truncate text-[10.5px] leading-4 text-slate">
          {{ current ? current.auth.account_masked || '未登录' : '尚未添加账号' }}
        </span>
      </span>
      <span v-if="current" class="dot shrink-0" :class="dotClass(current)" />
      <ChevronDown class="h-3.5 w-3.5 shrink-0 text-mist" />
    </button>

    <Transition name="fade">
      <div
        v-if="open"
        class="absolute right-0 z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-card border border-hairline bg-paper shadow-panel"
      >
        <div class="flex items-center justify-between px-3.5 py-3">
          <p class="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate">账号切换</p>
          <span class="text-[11px] text-mist">{{ accounts.state.accounts.length }} 个</span>
        </div>
        <div class="scroll-thin max-h-[340px] overflow-y-auto border-t border-hairline/70">
          <div v-if="accounts.state.loading && !accounts.state.loaded" class="space-y-2 p-3">
            <div v-for="i in 3" :key="i" class="skeleton h-12 w-full" />
          </div>
          <div v-else-if="!accounts.state.accounts.length" class="px-4 py-6 text-center">
            <p class="text-[13px] text-slate">还没有账号</p>
            <RouterLink to="/" class="link mt-2 inline-block text-[12px]" @click="open = false">去添加第一个账号</RouterLink>
          </div>
          <RouterLink
            v-for="account in accounts.state.accounts"
            :key="account.id"
            :to="`/accounts/${account.id}`"
            class="flex items-center gap-3 px-3.5 py-3 transition hover:bg-cloud"
            @click="open = false"
          >
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-pebble text-[12px] font-bold text-ink">
              {{ initialOf(account.name) }}
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <span class="truncate text-[13px] font-semibold text-ink">{{ account.name }}</span>
                <span v-if="account.is_default" class="badge-blue px-1.5 py-0.5 text-[10px]">默认</span>
              </span>
              <span class="mt-0.5 block truncate text-[11px] text-slate">
                {{ account.auth.account_masked || '未登录' }} · {{ runtimeLabel(account.runtime) }}
              </span>
            </span>
            <Check v-if="account.is_default" class="h-4 w-4 shrink-0 text-signal" />
            <span v-else class="dot shrink-0" :class="dotClass(account)" />
          </RouterLink>
        </div>
        <div class="border-t border-hairline bg-cloud/60 p-1.5">
          <RouterLink
            to="/"
            class="flex items-center gap-2 rounded-button px-2.5 py-2 text-[12px] font-semibold text-slate transition hover:bg-paper hover:text-ink"
            @click="open = false"
          >
            <LayoutGrid class="h-3.5 w-3.5" /> 管理全部账号
          </RouterLink>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Check, ChevronDown, LayoutGrid } from 'lucide-vue-next';
import type { AccountSummary } from '@shared/types';
import { useAccounts } from '@/stores/accounts';
import { initialOf, runtimeLabel } from '@/lib/format';

const routes = useRoute();
const accounts = useAccounts();
const root = ref<HTMLElement | null>(null);
const open = ref(false);

const current = computed<AccountSummary | null>(() => {
  const id = String(routes.params.id || '');
  if (id) return accounts.state.accounts.find((item) => item.id === id) || null;
  return accounts.defaultAccount.value;
});

function dotClass(account: AccountSummary): string {
  if (account.runtime === 'error') return 'text-danger';
  if (account.keepalive.state === 'online') return 'text-success';
  if (account.runtime === 'running') return 'text-signal';
  return 'text-mist';
}

function toggle(): void {
  open.value = !open.value;
  if (open.value && !accounts.state.loaded) void accounts.load().catch(() => {});
}

function onDocumentClick(event: MouseEvent): void {
  if (open.value && root.value && !root.value.contains(event.target as Node)) open.value = false;
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  if (!accounts.state.loaded) void accounts.load().catch(() => {});
});
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));
watch(() => routes.fullPath, () => { open.value = false; });
</script>
