import { reactive } from 'vue';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: number;
  type: ToastType;
  title: string;
  message?: string;
}

const items = reactive<ToastItem[]>([]);
let seq = 0;

function remove(id: number): void {
  const index = items.findIndex((item) => item.id === id);
  if (index >= 0) items.splice(index, 1);
}

function push(type: ToastType, title: string, message?: string, timeout = 4200): number {
  const id = ++seq;
  items.push({ id, type, title, message });
  if (timeout > 0) window.setTimeout(() => remove(id), timeout);
  return id;
}

export const toast = {
  items,
  remove,
  success: (title: string, message?: string) => push('success', title, message),
  error: (title: string, message?: string) => push('error', title, message, 6500),
  info: (title: string, message?: string) => push('info', title, message),
  warning: (title: string, message?: string) => push('warning', title, message, 5200),
};
