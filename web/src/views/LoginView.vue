<template>
  <div class="grid min-h-screen bg-cloud lg:grid-cols-[minmax(0,1.1fr)_minmax(420px,0.9fr)]">
    <section class="relative hidden overflow-hidden bg-ink px-10 py-12 text-white lg:flex lg:flex-col xl:px-16">
      <div class="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full blob-magenta opacity-70" />
      <div class="pointer-events-none absolute -bottom-24 right-0 h-96 w-96 rounded-full blob-cyan opacity-70" />
      <div class="pointer-events-none absolute inset-0 grain opacity-[0.18]" />

      <div class="relative flex items-center gap-3">
        <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
          <Cloud class="h-5 w-5" />
        </span>
        <div>
          <p class="text-[16px] font-bold tracking-[-0.01em]">TeleAgent PDC</p>
          <p class="text-[11px] text-white/55">多账号云电脑控制台</p>
        </div>
      </div>

      <div class="relative mt-20 max-w-xl">
        <p class="text-[12px] font-semibold uppercase tracking-[0.18em] text-white/50">Multi-account control plane</p>
        <h1 class="mt-4 text-balance text-[44px] font-bold leading-[1.12] tracking-[-0.035em] xl:text-[54px]">
          多账号云电脑，<br />一处掌控。
        </h1>
        <p class="mt-6 max-w-md text-[15px] leading-7 text-white/65">
          并行保活、每日积分、电源计划与实时日志。每个账号独立隔离，状态一致，操作可追溯。
        </p>

        <div class="mt-10 grid max-w-lg grid-cols-2 gap-3">
          <div v-for="feature in features" :key="feature.title" class="rounded-card border border-white/10 bg-white/[0.045] p-4 backdrop-blur-sm">
            <component :is="feature.icon" class="h-4 w-4 text-white/70" />
            <p class="mt-3 text-[13px] font-semibold">{{ feature.title }}</p>
            <p class="mt-1 text-[11.5px] leading-5 text-white/45">{{ feature.desc }}</p>
          </div>
        </div>
      </div>

      <div class="relative mt-auto flex items-center gap-2 pt-12 text-[11px] text-white/35">
        <ShieldCheck class="h-3.5 w-3.5" />
        凭据仅保存在本机数据目录，密码使用 AES-256-GCM 加密
      </div>
    </section>

    <section class="flex min-h-screen flex-col">
      <div class="flex items-center justify-between px-5 py-5 sm:px-8 lg:justify-end">
        <div class="flex items-center gap-2.5 lg:hidden">
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-white"><Cloud class="h-4 w-4" /></span>
          <span class="text-[14px] font-bold text-ink">TeleAgent PDC</span>
        </div>
        <div class="flex items-center gap-2">
          <span v-if="session.state.offline" class="badge-warning"><span class="dot" /> 离线自检</span>
          <span v-else class="badge-success"><span class="dot" /> 服务在线</span>
        </div>
      </div>

      <div class="flex flex-1 items-center justify-center px-5 pb-12 pt-4 sm:px-8">
        <div class="w-full max-w-[420px]">
          <div class="mb-8">
            <p class="text-[12px] font-semibold uppercase tracking-[0.14em] text-signal">Panel access</p>
            <h2 class="mt-3 text-[30px] font-bold tracking-[-0.03em] text-ink">登录控制台</h2>
          </div>

          <div v-if="!session.state.authEnabled" class="card-sm border-warning/25 bg-warning-soft/60 p-4">
            <div class="flex gap-3">
              <div class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
                <UnlockKeyhole class="h-4 w-4" />
              </div>
              <div>
                <p class="text-[13px] font-semibold text-ink">面板未启用密码</p>
                <p class="mt-1 text-[12px] leading-5 text-slate">
                  当前实例开放访问。建议在 <code class="kbd">.env</code> 设置
                  <code class="kbd">TA_PANEL_PASSWORD</code> 后重启服务。
                </p>
              </div>
            </div>
            <BaseButton class="mt-4" variant="secondary" block @click="enterDirect">直接进入控制台</BaseButton>
          </div>

          <form v-else class="card p-6 sm:p-7" @submit.prevent="submit">
            <div class="space-y-4">
              <BaseInput
                v-model="form.user"
                label="面板账号"
                placeholder="admin"
                autocomplete="username"
                :error="errorField === 'user' ? formError : ''"
              >
                <template #prefix><UserRound class="h-4 w-4" /></template>
              </BaseInput>

              <div>
                <label class="label" for="panel-password">面板密码</label>
                <div class="relative">
                  <LockKeyhole class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist" />
                  <input
                    id="panel-password"
                    v-model="form.password"
                    :type="showPassword ? 'text' : 'password'"
                    class="input pl-10 pr-11"
                    placeholder="输入面板密码"
                    autocomplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    class="absolute right-2 top-1/2 -translate-y-1/2 rounded-button p-1.5 text-mist transition hover:bg-pebble hover:text-ink"
                    :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                    @click="showPassword = !showPassword"
                  >
                    <EyeOff v-if="showPassword" class="h-4 w-4" />
                    <Eye v-else class="h-4 w-4" />
                  </button>
                </div>
              </div>

              <p v-if="formError" class="rounded-button border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] text-danger">
                {{ formError }}
              </p>

              <BaseButton type="submit" variant="primary" size="lg" block :loading="loading">
                进入控制台
                <ArrowRight class="h-4 w-4" />
              </BaseButton>
            </div>

            <p v-if="session.state.hint" class="mt-4 text-center text-[11.5px] text-slate">
              提示：用户名 <code class="kbd">{{ session.state.user }}</code>
            </p>
          </form>

          <div class="mt-6 grid grid-cols-3 gap-2 text-center">
            <div v-for="item in stats" :key="item.label" class="rounded-card border border-hairline bg-paper px-2 py-3">
              <p class="text-[15px] font-bold text-ink">{{ item.value }}</p>
              <p class="mt-0.5 text-[10.5px] text-slate">{{ item.label }}</p>
            </div>
          </div>

          <p class="mt-8 text-center text-[11px] leading-5 text-mist">
            TeleAgent PDC v{{ session.state.version || '3.0.0' }} · 凭据不会离开本机
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowRight,
  CalendarClock,
  Cloud,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  UnlockKeyhole,
  UserRound,
  Users,
  Zap,
} from 'lucide-vue-next';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import { useSession } from '@/stores/session';
import { ApiError } from '@/api/client';
import { toast } from '@/composables/toast';

const route = useRoute();
const router = useRouter();
const session = useSession();

const form = reactive({ user: 'admin', password: '' });
const loading = ref(false);
const showPassword = ref(false);
const formError = ref('');
const errorField = ref('');
const features = [
  { icon: Users, title: '多账号并行', desc: '账号级隔离，互不影响' },
  { icon: Zap, title: '自动保活', desc: '掉线自愈与换票' },
  { icon: CalendarClock, title: '积分计划', desc: '每日自动领取' },
  { icon: ShieldCheck, title: '安全存储', desc: '加密凭据与原子写' },
];
const stats = [
  { value: '24/7', label: '保活' },
  { value: 'AES', label: '加密' },
  { value: '多账号', label: '隔离' },
];

onMounted(() => {
  if (session.state.user) form.user = session.state.user;
  if (!session.state.ready) void session.refresh();
});

function redirectTarget(): string {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
  return redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/';
}

async function enterDirect(): Promise<void> {
  await router.replace(redirectTarget());
}

async function submit(): Promise<void> {
  formError.value = '';
  errorField.value = '';
  if (!form.user.trim()) {
    formError.value = '请输入面板账号';
    errorField.value = 'user';
    return;
  }
  if (!form.password) {
    formError.value = '请输入面板密码';
    return;
  }
  loading.value = true;
  try {
    await session.login(form.user.trim(), form.password);
    toast.success('登录成功', '欢迎回到 TeleAgent PDC');
    await router.replace(redirectTarget());
  } catch (error) {
    formError.value = error instanceof ApiError ? error.message : (error as Error).message || '登录失败';
  } finally {
    loading.value = false;
  }
}
</script>
