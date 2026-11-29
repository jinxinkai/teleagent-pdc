<template>
  <div class="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6">
    <TransitionGroup name="toast">
      <div
        v-for="item in toast.items"
        :key="item.id"
        class="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card border bg-paper p-4 shadow-panel"
        :class="borderClass(item.type)"
      >
        <div class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full" :class="iconBg(item.type)">
          <CheckCircle2 v-if="item.type === 'success'" class="h-4 w-4" />
          <AlertTriangle v-else-if="item.type === 'warning'" class="h-4 w-4" />
          <XCircle v-else-if="item.type === 'error'" class="h-4 w-4" />
          <Info v-else class="h-4 w-4" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-[13px] font-semibold text-ink">{{ item.title }}</p>
          <p v-if="item.message" class="mt-1 break-words text-[12px] leading-5 text-slate">{{ item.message }}</p>
        </div>
        <button class="rounded p-1 text-mist transition hover:bg-pebble hover:text-ink" @click="toast.remove(item.id)">
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-vue-next';
import { toast, type ToastType } from '@/composables/toast';

function borderClass(type: ToastType): string {
  return {
    success: 'border-success/25',
    warning: 'border-warning/25',
    error: 'border-danger/25',
    info: 'border-hairline',
  }[type];
}

function iconBg(type: ToastType): string {
  return {
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    error: 'bg-danger-soft text-danger',
    info: 'bg-info-soft text-cobalt',
  }[type];
}
</script>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
</style>
