<template>
  <span :class="toneClass">
    <span v-if="dot" class="dot" />
    <slot>{{ label }}</slot>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Tone } from '@/lib/format';

const props = withDefaults(
  defineProps<{ tone?: Tone; label?: string; dot?: boolean }>(),
  { tone: 'neutral', label: '', dot: true },
);

const toneClass = computed(
  () =>
    ({
      neutral: 'badge-neutral',
      blue: 'badge-blue',
      success: 'badge-success',
      warning: 'badge-warning',
      danger: 'badge-danger',
    })[props.tone],
);
</script>
