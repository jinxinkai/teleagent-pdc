<template>
  <BaseModal
    :model-value="modelValue"
    :title="title"
    :description="description"
    width="sm"
    :close-on-backdrop="!loading"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p v-if="message" class="text-[13px] leading-6 text-slate">{{ message }}</p>
    <div v-if="requireText" class="mt-4">
      <BaseInput
        v-model="typed"
        :label="`请输入 ${requireText} 以确认`"
        placeholder="RESET"
        autocomplete="off"
      />
    </div>
    <slot />
    <template #footer>
      <BaseButton variant="secondary" :disabled="loading" @click="emit('update:modelValue', false)">取消</BaseButton>
      <BaseButton :variant="danger ? 'danger' : 'primary'" :loading="loading" :disabled="!canConfirm" @click="emit('confirm')">
        {{ confirmText }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import BaseModal from './BaseModal.vue';
import BaseButton from './BaseButton.vue';
import BaseInput from './BaseInput.vue';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    description?: string;
    message?: string;
    confirmText?: string;
    requireText?: string;
    danger?: boolean;
    loading?: boolean;
  }>(),
  { confirmText: '确认', danger: false, loading: false },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean]; confirm: [] }>();
const typed = ref('');

watch(
  () => props.modelValue,
  (open) => {
    if (open) typed.value = '';
  },
);

const canConfirm = computed(() => {
  if (!props.requireText) return true;
  return typed.value.trim().toUpperCase() === props.requireText.trim().toUpperCase();
});
</script>
