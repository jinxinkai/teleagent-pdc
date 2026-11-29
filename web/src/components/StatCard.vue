<template>
  <div class="card-sm p-5">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate">{{ label }}</p>
        <p v-if="loading" class="skeleton mt-3 h-8 w-24" />
        <p v-else class="mt-2 truncate text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink">
          {{ displayValue }}
        </p>
      </div>
      <div v-if="$slots.icon" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" :class="iconClass">
        <slot name="icon" />
      </div>
    </div>
    <p v-if="hint" class="mt-3 truncate text-[12px] text-slate">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Tone } from '@/lib/format';

const props = withDefaults(
  defineProps<{
    label: string;
    value: string | number | null | undefined;
    hint?: string;
    tone?: Tone;
    loading?: boolean;
  }>(),
  { tone: 'blue', loading: false },
);

const displayValue = computed(() => (props.value == null || props.value === '' ? '—' : props.value));

const iconClass = computed(
  () =>
    ({
      neutral: 'bg-pebble text-slate',
      blue: 'bg-info-soft text-cobalt',
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      danger: 'bg-danger-soft text-danger',
    })[props.tone],
);
</script>
