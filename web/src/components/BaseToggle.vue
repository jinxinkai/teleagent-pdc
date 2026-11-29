<template>
  <div class="flex items-start justify-between gap-4">
    <div class="min-w-0">
      <p v-if="label" class="text-[13px] font-semibold text-ink">{{ label }}</p>
      <p v-if="description" class="mt-1 hint">{{ description }}</p>
    </div>
    <button
      type="button"
      role="switch"
      :aria-checked="model"
      :disabled="disabled"
      class="relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/30 disabled:cursor-not-allowed disabled:opacity-50"
      :class="model ? 'border-signal bg-signal' : 'border-hairline bg-pebble'"
      @click="model = !model"
    >
      <span
        class="inline-block h-4 w-4 transform rounded-full bg-white shadow transition"
        :class="model ? 'translate-x-6' : 'translate-x-1'"
      />
    </button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ label?: string; description?: string; disabled?: boolean }>();
const model = defineModel<boolean>({ default: false });
</script>
