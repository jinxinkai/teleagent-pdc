<template>
  <div>
    <div v-if="!entries.length" class="py-10">
      <EmptyState title="暂无日志" />
    </div>
    <div v-else class="scroll-thin overflow-auto" :style="{ maxHeight }">
      <ul class="divide-y divide-hairline/70">
        <li v-for="entry in entries" :key="entry.id" class="flex gap-3 px-1 py-2.5">
          <span class="mt-1 inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[10px] font-bold uppercase" :class="levelClass(entry.level)">
            {{ levelLabel(entry.level) }}
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span class="font-mono text-[11px] text-mist">{{ entry.timestamp }}</span>
              <span class="text-[12px] font-semibold text-ink">{{ entry.source }}</span>
              <span v-if="entry.account_name" class="text-[11px] text-slate">· {{ entry.account_name }}</span>
            </div>
            <p class="mt-1 break-words text-[12.5px] leading-5 text-slate">{{ entry.message }}</p>
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LogEntry, LogLevel } from '@shared/types';
import EmptyState from './EmptyState.vue';

withDefaults(defineProps<{ entries: LogEntry[]; maxHeight?: string }>(), { maxHeight: '420px' });

function levelClass(level: LogLevel): string {
  return {
    debug: 'bg-pebble text-slate',
    info: 'bg-info-soft text-cobalt',
    warning: 'bg-warning-soft text-warning',
    error: 'bg-danger-soft text-danger',
  }[level];
}

function levelLabel(level: LogLevel): string {
  return { debug: 'DBG', info: 'INF', warning: 'WRN', error: 'ERR' }[level];
}
</script>
