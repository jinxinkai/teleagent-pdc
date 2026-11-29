<template>
  <AppShell>
    <div class="space-y-6">
      <header>
        <p class="text-[12px] font-semibold uppercase tracking-[0.14em] text-signal">Configuration</p>
        <h1 class="mt-2 text-[30px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">全局设置</h1>
      </header>

      <div v-if="loading" class="grid gap-4 lg:grid-cols-2">
        <div v-for="i in 4" :key="i" class="card h-64 animate-pulse p-5"><div class="skeleton h-full w-full" /></div>
      </div>

      <template v-else>
        <div class="grid gap-4 lg:grid-cols-2">
          <section class="card p-5">
            <div class="flex items-center justify-between gap-1">
              <h2 class="flex items-center gap-2 text-[16px] font-semibold text-ink"><Bell class="h-4 w-4 text-signal" /> 通知</h2>
              <StatusPill :tone="form.notify.enabled ? 'success' : 'neutral'" :label="form.notify.enabled ? '已启用' : '已关闭'" />
            </div>
            <div class="mt-4 space-y-3">
              <BaseToggle v-model="form.notify.enabled" label="启用通知" description="关闭后所有事件都不会推送" />
              <BaseInput v-model="form.notify.webhook" label="企业微信 Webhook" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…" hint="已配置时留空保持不变" />
              <BaseInput v-model="form.notify.cooldownMin" label="冷却时间（分钟）" type="number" min="1" max="1440" />
              <div class="flex flex-wrap items-center justify-between gap-2">
                <button v-if="settings?.notify.has_webhook" type="button" class="text-[11.5px] font-semibold text-danger hover:underline" @click="clearWebhook">清除已保存的 Webhook</button>
                <div class="ml-auto flex gap-2">
                  <BaseButton size="sm" variant="secondary" :loading="testing" @click="testNotify">发送测试</BaseButton>
                  <BaseButton size="sm" variant="primary" :loading="saving === 'notify'" @click="saveNotify">保存通知</BaseButton>
                </div>
              </div>
              <p v-if="settings?.notify.has_webhook" class="text-[11px] text-slate">当前已保存 Webhook：<span class="font-mono">已配置（隐藏）</span></p>
            </div>
          </section>

          <section class="card p-5">
            <div class="flex items-center justify-between gap-1">
              <h2 class="flex items-center gap-2 text-[16px] font-semibold text-ink"><Gauge class="h-4 w-4 text-signal" /> 部署信息</h2>
              <StatusPill :tone="session.state.offline ? 'warning' : 'success'" :label="session.state.offline ? '离线' : '在线'" />
            </div>
            <dl class="mt-4 space-y-2.5 text-[12.5px]">
              <div class="flex justify-between gap-3"><dt class="text-slate">版本</dt><dd class="font-medium text-ink">v{{ session.state.version || '—' }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-slate">面板账号</dt><dd class="font-medium text-ink">{{ panel.user }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-slate">面板鉴权</dt><dd class="font-medium text-ink">{{ panel.authEnabled ? '已启用' : '未设置密码（开放访问）' }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-slate">任务并发</dt><dd class="font-medium text-ink">{{ settings?.task_concurrency ?? '—' }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-slate">API Base</dt><dd class="max-w-[60%] truncate text-right font-mono text-[11px] text-ink">{{ settings?.api_base || '—' }}</dd></div>
            </dl>
            <div class="mt-4 rounded-card bg-cloud p-3 text-[11.5px] leading-5 text-slate">
              面板密码通过环境变量 <code class="kbd">TA_PANEL_PASSWORD</code> 或
              <code class="kbd">TA_PANEL_PASSWORD_HASH</code> 设置，修改后需重启容器。
            </div>
            <div class="mt-4 flex justify-end">
              <BaseButton size="sm" variant="secondary" @click="logout">退出面板</BaseButton>
            </div>
          </section>
        </div>

        <section class="card p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="flex items-center gap-2 text-[16px] font-semibold text-ink"><SlidersHorizontal class="h-4 w-4 text-signal" /> 新账号默认参数</h2>
              <p class="mt-1 text-[12px] leading-5 text-slate">仅影响新建账号</p>
            </div>
            <BaseButton variant="primary" size="sm" :loading="saving === 'defaults'" @click="saveDefaults"><Save class="h-4 w-4" /> 保存默认值</BaseButton>
          </div>

          <div class="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div class="rounded-card border border-hairline p-4">
              <p class="text-[12px] font-semibold uppercase tracking-wide text-slate">保活</p>
              <div class="mt-3 space-y-3">
                <BaseToggle v-model="form.defaults.keepalive.enabled" label="默认启用" />
                <BaseInput v-model="form.defaults.keepalive.refreshSec" label="间隔（秒）" type="number" min="60" />
              </div>
            </div>
            <div class="rounded-card border border-hairline p-4">
              <p class="text-[12px] font-semibold uppercase tracking-wide text-slate">积分</p>
              <div class="mt-3 space-y-3">
                <BaseInput v-model="form.defaults.points.claim_time" label="领取时间" type="time" />
                <BaseInput v-model="form.defaults.points.poll_minutes" label="轮询（分钟）" type="number" min="2" />
                <BaseToggle v-model="form.defaults.points.catchup_on_start" label="启动补跑" />
              </div>
            </div>
            <div class="rounded-card border border-hairline p-4">
              <p class="text-[12px] font-semibold uppercase tracking-wide text-slate">登录</p>
              <div class="mt-3 space-y-3">
                <BaseToggle v-model="form.defaults.auth.autoRelogin" label="自动续期" />
                <BaseInput v-model="form.defaults.auth.reloginDays" label="提前天数" type="number" min="1" max="365" />
              </div>
            </div>
            <div class="rounded-card border border-hairline p-4">
              <p class="text-[12px] font-semibold uppercase tracking-wide text-slate">电源</p>
              <div class="mt-3 space-y-3">
                <BaseToggle v-model="form.defaults.power.restart_plan.enabled" label="默认启用计划" />
                <BaseSelect v-model="form.defaults.power.restart_plan.mode" label="频率" :options="[{value:'daily',label:'每天'},{value:'weekly',label:'每周'}]" />
                <BaseInput v-model="form.defaults.power.restart_plan.time" label="时间" type="time" />
              </div>
            </div>
          </div>
        </section>

        <section class="card p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="flex items-center gap-2 text-[16px] font-semibold text-ink"><Activity class="h-4 w-4 text-signal" /> 部署机指标</h2>
              <p class="mt-1 text-[12px] text-slate">{{ system?.hostname || '—' }} · {{ system?.platform || '—' }}</p>
            </div>
            <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
              <button v-for="r in (['24h','7d'] as const)" :key="r" type="button" class="rounded-[6px] px-2 py-1 text-[11px] font-semibold" :class="systemRange===r?'bg-paper text-ink shadow-sm':'text-slate'" @click="setSystemRange(r)">{{ r === '24h' ? '24h' : '7d' }}</button>
            </div>
          </div>
          <EChart :option="systemChartOption" height="260px" class="mt-3" />
        </section>
      </template>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { EChartsOption } from 'echarts';
import type { SystemMetrics, SystemSnapshot } from '@shared/types';
import { Activity, Bell, Gauge, Save, SlidersHorizontal } from 'lucide-vue-next';
import AppShell from '@/components/AppShell.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToggle from '@/components/BaseToggle.vue';
import EChart from '@/components/EChart.vue';
import StatusPill from '@/components/StatusPill.vue';
import { api, ApiError } from '@/api/client';
import { useSession } from '@/stores/session';
import { toast } from '@/composables/toast';

const router = useRouter();
const session = useSession();
const loading = ref(true);
const saving = ref('');
const testing = ref(false);
const panel = reactive({ user: '', authEnabled: false });
const settings = ref<Awaited<ReturnType<typeof api.settings>>['settings'] | null>(null);
const system = ref<SystemSnapshot | null>(null);
const systemMetrics = ref<SystemMetrics | null>(null);
const systemRange = ref<'24h' | '7d'>('24h');
const clearWebhookFlag = ref(false);

const form = reactive({
  notify: { enabled: false, webhook: '', cooldownMin: '30' },
  defaults: {
    keepalive: { enabled: true, refreshSec: '300' },
    points: { claim_time: '08:05', catchup_on_start: true, poll_minutes: '10' },
    auth: { autoRelogin: true, reloginDays: '7' },
    power: { restart_plan: { enabled: false, mode: 'daily', time: '04:30', weekday: '0' } },
  },
});

const systemChartOption = computed<EChartsOption>(() => {
  const points = systemMetrics.value?.system || [];
  return {
    color: ['#006bff', '#e55cff', '#0b3558'],
    grid: { left: 12, right: 16, top: 28, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', backgroundColor: '#ffffff', borderColor: '#d4e0ed', textStyle: { color: '#0b3558', fontSize: 12 } },
    legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 8, itemHeight: 8, textStyle: { color: '#476788', fontSize: 11 } },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: points.map((p) => new Date(p.t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })),
      axisLine: { lineStyle: { color: '#d4e0ed' } },
      axisTick: { show: false },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    yAxis: { type: 'value', max: 100, splitLine: { lineStyle: { color: '#f0f3f8' } }, axisLabel: { color: '#a6bbd1', fontSize: 10, formatter: '{value}%' } },
    series: [
      { name: 'CPU', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, areaStyle: { opacity: 0.07 }, data: points.map((p) => p.cpu_pct) },
      { name: '内存', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, areaStyle: { opacity: 0.05 }, data: points.map((p) => p.mem_pct) },
      { name: '磁盘', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 1.5, type: 'dashed' }, data: points.map((p) => p.disk_pct) },
    ],
  };
});

function hydrate(): void {
  if (!settings.value) return;
  form.notify.enabled = settings.value.notify.enabled;
  form.notify.cooldownMin = String(settings.value.notify.cooldownMin);
  form.notify.webhook = '';
  clearWebhookFlag.value = false;
  form.defaults.keepalive.enabled = settings.value.defaults.keepalive.enabled;
  form.defaults.keepalive.refreshSec = String(settings.value.defaults.keepalive.refreshSec);
  form.defaults.points.claim_time = settings.value.defaults.points.claim_time;
  form.defaults.points.poll_minutes = String(settings.value.defaults.points.poll_minutes);
  form.defaults.points.catchup_on_start = settings.value.defaults.points.catchup_on_start;
  form.defaults.auth.autoRelogin = settings.value.defaults.auth.autoRelogin;
  form.defaults.auth.reloginDays = String(settings.value.defaults.auth.reloginDays);
  form.defaults.power.restart_plan.enabled = settings.value.defaults.power.restart_plan.enabled;
  form.defaults.power.restart_plan.mode = settings.value.defaults.power.restart_plan.mode;
  form.defaults.power.restart_plan.time = settings.value.defaults.power.restart_plan.time;
  form.defaults.power.restart_plan.weekday = String(settings.value.defaults.power.restart_plan.weekday);
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const res = await api.settings();
    settings.value = res.settings;
    panel.user = res.panel.user;
    panel.authEnabled = res.panel.auth_enabled;
    hydrate();
    system.value = await api.system().catch(() => null);
    await loadSystemMetrics();
  } catch (error) {
    toast.error('设置加载失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    loading.value = false;
  }
}

async function loadSystemMetrics(): Promise<void> {
  try {
    systemMetrics.value = (await api.systemMetrics(systemRange.value)).metrics;
  } catch {
    systemMetrics.value = null;
  }
}

async function setSystemRange(range: '24h' | '7d'): Promise<void> {
  if (range === systemRange.value) return;
  systemRange.value = range;
  await loadSystemMetrics();
}

async function saveNotify(): Promise<void> {
  const cooldown = Number(form.notify.cooldownMin);
  if (!Number.isFinite(cooldown) || cooldown < 1 || cooldown > 1440) {
    toast.error('保存失败', '冷却时间应为 1-1440 分钟');
    return;
  }
  saving.value = 'notify';
  try {
    const notify: Record<string, unknown> = { enabled: form.notify.enabled, cooldownMin: cooldown };
    if (form.notify.webhook.trim()) notify.wecomWebhook = form.notify.webhook.trim();
    if (clearWebhookFlag.value) notify.wecomWebhook = '';
    const res = await api.patchSettings({ notify });
    settings.value = res.settings;
    hydrate();
    toast.success('通知设置已保存');
  } catch (error) {
    toast.error('保存失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

function clearWebhook(): void {
  clearWebhookFlag.value = true;
  form.notify.webhook = '';
  toast.info('已标记清除', '点击「保存通知」后生效');
}

async function testNotify(): Promise<void> {
  testing.value = true;
  try {
    await api.notifyTest();
    toast.success('测试通知已发送');
  } catch (error) {
    toast.error('测试失败', error instanceof ApiError ? error.message : '请检查 Webhook 配置');
  } finally {
    testing.value = false;
  }
}

async function saveDefaults(): Promise<void> {
  saving.value = 'defaults';
  try {
    const res = await api.patchSettings({
      defaults: {
        keepalive: { enabled: form.defaults.keepalive.enabled, refreshSec: Number(form.defaults.keepalive.refreshSec) },
        points: {
          claim_time: form.defaults.points.claim_time,
          catchup_on_start: form.defaults.points.catchup_on_start,
          poll_minutes: Number(form.defaults.points.poll_minutes),
        },
        auth: { autoRelogin: form.defaults.auth.autoRelogin, reloginDays: Number(form.defaults.auth.reloginDays) },
        power: {
          restart_plan: {
            enabled: form.defaults.power.restart_plan.enabled,
            mode: form.defaults.power.restart_plan.mode === 'weekly' ? 'weekly' : 'daily',
            time: form.defaults.power.restart_plan.time,
            weekday: Number(form.defaults.power.restart_plan.weekday) || 0,
          },
        },
      },
    });
    settings.value = res.settings;
    hydrate();
    toast.success('默认参数已保存', '之后新建的账号会使用这些值');
  } catch (error) {
    toast.error('保存失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function logout(): Promise<void> {
  await session.logout();
  await router.replace('/login');
}

onMounted(load);
</script>
