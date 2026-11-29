<template>
  <header class="sticky top-0 z-40 border-b border-hairline/80 bg-cloud/85 backdrop-blur-xl">
    <div class="page flex h-16 items-center gap-3">
      <RouterLink to="/" class="flex min-w-0 items-center gap-2.5">
        <span class="relative flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-white shadow-sm">
          <Cloud class="h-[18px] w-[18px]" />
          <span class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-cloud bg-signal" />
        </span>
        <span class="hidden min-w-0 sm:block">
          <span class="block truncate text-[15px] font-bold leading-5 tracking-[-0.01em] text-ink">TeleAgent PDC</span>
          <span class="block truncate text-[11px] leading-4 text-slate">多账号云电脑控制台</span>
        </span>
      </RouterLink>

      <nav class="ml-4 hidden items-center gap-1 md:flex">
        <RouterLink to="/" class="nav-link" :class="{ 'nav-link-active': route.name === 'overview' }">
          <LayoutDashboard class="h-4 w-4" /> 总览
        </RouterLink>
        <RouterLink to="/logs" class="nav-link" :class="{ 'nav-link-active': route.name === 'logs' }">
          <ScrollText class="h-4 w-4" /> 日志
        </RouterLink>
        <RouterLink to="/settings" class="nav-link" :class="{ 'nav-link-active': route.name === 'settings' }">
          <Settings class="h-4 w-4" /> 设置
        </RouterLink>
      </nav>

      <div class="ml-auto flex items-center gap-2">
        <span v-if="session.state.offline" class="badge-warning hidden sm:inline-flex">
          <span class="dot" /> 离线自检
        </span>
        <AccountSwitcher class="hidden sm:block" />
        <RouterLink
          to="/"
          class="btn-icon btn-secondary"
          title="添加账号"
          @click.prevent="router.push({ name: 'overview', query: { add: '1' } })"
        >
          <Plus class="h-4 w-4" />
        </RouterLink>

        <div ref="userRoot" class="relative">
          <button
            type="button"
            class="flex h-9 items-center gap-2 rounded-button border border-hairline bg-paper px-2.5 text-[13px] font-semibold text-ink transition hover:bg-cloud"
            @click="userOpen = !userOpen"
          >
            <span class="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-white">
              {{ (session.state.user || 'A').slice(0, 1).toUpperCase() }}
            </span>
            <span class="hidden lg:inline">{{ session.state.user || 'admin' }}</span>
            <ChevronDown class="h-3.5 w-3.5 text-mist" />
          </button>
          <Transition name="fade">
            <div v-if="userOpen" class="absolute right-0 mt-2 w-56 overflow-hidden rounded-card border border-hairline bg-paper p-1.5 shadow-panel">
              <div class="px-2.5 py-2">
                <p class="text-[13px] font-semibold text-ink">{{ session.state.user || 'admin' }}</p>
              </div>
              <div class="divider my-1" />
              <button
                type="button"
                class="flex w-full items-center gap-2 rounded-button px-2.5 py-2 text-left text-[13px] text-slate transition hover:bg-pebble hover:text-ink"
                @click="logout"
              >
                <LogOut class="h-4 w-4" /> 退出面板
              </button>
            </div>
          </Transition>
        </div>

        <button type="button" class="btn-icon btn-ghost md:hidden" aria-label="菜单" @click="mobileOpen = !mobileOpen">
          <Menu class="h-5 w-5" />
        </button>
      </div>
    </div>

    <Transition name="fade">
      <div v-if="mobileOpen" class="border-t border-hairline bg-paper px-4 py-3 md:hidden">
        <div class="grid gap-1">
          <RouterLink to="/" class="nav-link" :class="{ 'nav-link-active': route.name === 'overview' }" @click="mobileOpen = false">
            <LayoutDashboard class="h-4 w-4" /> 总览
          </RouterLink>
          <RouterLink to="/logs" class="nav-link" :class="{ 'nav-link-active': route.name === 'logs' }" @click="mobileOpen = false">
            <ScrollText class="h-4 w-4" /> 日志
          </RouterLink>
          <RouterLink to="/settings" class="nav-link" :class="{ 'nav-link-active': route.name === 'settings' }" @click="mobileOpen = false">
            <Settings class="h-4 w-4" /> 设置
          </RouterLink>
        </div>
        <div class="mt-3">
          <AccountSwitcher />
        </div>
      </div>
    </Transition>
  </header>

  <main class="page py-7 sm:py-9">
    <slot />
  </main>

  <footer class="border-t border-hairline/70 bg-cloud">
    <div class="page flex flex-wrap items-center justify-between gap-2 py-5 text-[12px] text-slate">
      <p>TeleAgent PDC · 多账号云电脑保活与积分控制台</p>
      <p class="flex items-center gap-3">
        <span>v{{ session.state.version || '3.0.0' }}</span>
        <span v-if="session.state.offline" class="text-warning">TA_OFFLINE</span>
        <span v-else class="inline-flex items-center gap-1.5"><span class="dot text-success" /> 服务在线</span>
      </p>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ChevronDown,
  Cloud,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ScrollText,
  Settings,
} from 'lucide-vue-next';
import AccountSwitcher from './AccountSwitcher.vue';
import { useSession } from '@/stores/session';

const route = useRoute();
const router = useRouter();
const session = useSession();
const userRoot = ref<HTMLElement | null>(null);
const userOpen = ref(false);
const mobileOpen = ref(false);

async function logout(): Promise<void> {
  userOpen.value = false;
  await session.logout();
  await router.replace('/login');
}

function onDocumentClick(event: MouseEvent): void {
  if (userOpen.value && userRoot.value && !userRoot.value.contains(event.target as Node)) {
    userOpen.value = false;
  }
}

onMounted(() => document.addEventListener('click', onDocumentClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));
watch(() => route.fullPath, () => {
  userOpen.value = false;
  mobileOpen.value = false;
});
</script>
