<template>
  <div>
    <label v-if="label" :for="id" class="label">
      {{ label }}
      <span v-if="required" class="text-danger">*</span>
    </label>
    <div class="relative">
      <div v-if="$slots.prefix" class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-mist">
        <slot name="prefix" />
      </div>
      <input
        :id="id"
        v-model="model"
        :type="type"
        :placeholder="placeholder"
        :autocomplete="autocomplete"
        :disabled="disabled"
        :required="required"
        :min="min"
        :max="max"
        :step="step"
        :class="['input', $slots.prefix ? 'pl-10' : '', error ? 'border-danger focus:border-danger focus:ring-danger/15' : '']"
      />
      <div v-if="$slots.suffix" class="absolute inset-y-0 right-3 flex items-center text-slate">
        <slot name="suffix" />
      </div>
    </div>
    <p v-if="error" class="mt-1.5 text-[12px] text-danger">{{ error }}</p>
    <p v-else-if="hint" class="mt-1.5 hint">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';

withDefaults(
  defineProps<{
    label?: string;
    hint?: string;
    error?: string;
    placeholder?: string;
    type?: string;
    autocomplete?: string;
    disabled?: boolean;
    required?: boolean;
    min?: string | number;
    max?: string | number;
    step?: string | number;
  }>(),
  { type: 'text', disabled: false, required: false },
);

const model = defineModel<string>({ default: '' });
const id = `field-${useId()}`;
</script>
