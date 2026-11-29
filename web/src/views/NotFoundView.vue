<template>
  <AppShell>
    <div class="flex min-h-[60vh] items-center justify-center">
      <div class="w-full max-w-lg text-center">
        <p class="text-[80px] font-bold leading-none tracking-[-0.06em] text-hairline">404</p>
        <h1 class="mt-3 text-[26px] font-bold text-ink">页面不存在</h1>
        <p class="mt-2 text-[13px] leading-6 text-slate">你访问的地址可能已变更，或账号已被删除。</p>
        <div class="mt-6 flex justify-center gap-2">
          <BaseButton variant="primary" @click="router.replace('/')">返回总览</BaseButton>
          <BaseButton variant="secondary" @click="router.back()">上一页</BaseButton>
        </div>
      </div>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import AppShell from '@/components/AppShell.vue';
import BaseButton from '@/components/BaseButton.vue';

const router = useRouter();
</script>
