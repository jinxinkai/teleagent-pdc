<template>
  <div class="flex flex-col items-center justify-center px-6 py-12 text-center">
    <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-pebble text-slate">
      <slot name="icon">
        <Inbox class="h-5 w-5" />
      </slot>
    </div>
    <h3 class="mt-4 text-[15px] font-semibold text-ink">{{ title }}</h3>
    <p v-if="description" class="mt-1.5 max-w-md text-[13px] leading-6 text-slate">{{ description }}</p>
    <div v-if="$slots.action" class="mt-5">
      <slot name="action" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Inbox } from 'lucide-vue-next';

defineProps<{ title: string; description?: string }>();
</script>
