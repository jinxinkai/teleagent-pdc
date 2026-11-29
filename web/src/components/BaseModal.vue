<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="modelValue"
        class="fixed inset-0 z-[90] flex items-end justify-center bg-ink/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
        @click.self="onBackdrop"
      >
        <div
          role="dialog"
          aria-modal="true"
          class="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-panel border border-hairline bg-paper shadow-panel sm:rounded-panel"
          :class="widthClass"
        >
          <header class="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
            <div class="min-w-0">
              <h2 class="text-[17px] font-semibold text-ink">{{ title }}</h2>
              <p v-if="description" class="mt-1 text-[13px] leading-5 text-slate">{{ description }}</p>
            </div>
            <button
              type="button"
              class="rounded-button p-2 text-mist transition hover:bg-pebble hover:text-ink"
              aria-label="关闭"
              @click="close"
            >
              <X class="h-4 w-4" />
            </button>
          </header>
          <div class="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="flex flex-wrap items-center justify-end gap-2 border-t border-hairline bg-cloud/60 px-5 py-4 sm:px-6">
            <slot name="footer" />
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { X } from 'lucide-vue-next';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    title: string;
    description?: string;
    width?: 'sm' | 'md' | 'lg';
    closeOnBackdrop?: boolean;
  }>(),
  { width: 'md', closeOnBackdrop: true },
);

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();

const widthClass = computed(
  () => ({ sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl' })[props.width],
);

function close(): void {
  emit('update:modelValue', false);
}

function onBackdrop(): void {
  if (props.closeOnBackdrop) close();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.modelValue) close();
}

watch(
  () => props.modelValue,
  (open) => {
    document.body.style.overflow = open ? 'hidden' : '';
  },
);

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});
</script>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}
.modal-enter-active > div,
.modal-leave-active > div {
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from > div,
.modal-leave-to > div {
  opacity: 0;
  transform: translateY(12px) scale(0.985);
}
</style>
