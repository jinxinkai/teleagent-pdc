<template>
  <div>
    <label v-if="label" :for="id" class="label">{{ label }}</label>
    <select :id="id" v-model="model" :disabled="disabled" class="select">
      <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <p v-if="hint" class="mt-1.5 hint">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';

defineProps<{
  label?: string;
  hint?: string;
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
}>();

const model = defineModel<string>({ default: '' });
const id = `select-${useId()}`;
</script>
