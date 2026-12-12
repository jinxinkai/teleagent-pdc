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
              <BaseInput v-model="form.notify.wecom" label="企业微信 Webhook" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…" hint="留空保持不变" />
              <BaseInput v-model="form.notify.dingtalk" label="钉钉 Webhook" placeholder="https://oapi.dingtalk.com/robot/send?access_token=…" hint="留空保持不变" />
              <BaseInput v-model="form.notify.dingtalkSecret" label="钉钉加签密钥" placeholder="SEC…" hint="留空保持不变；机器人安全设置选「加签」时填写" />
              <BaseInput v-model="form.notify.dingtalkKeyword" label="钉钉自定义关键词" placeholder="例如 TeleAgent" hint="留空保持不变；机器人安全设置选「自定义关键词」时填写" />
              <BaseInput v-model="form.notify.feishu" label="飞书 Webhook" placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/…" hint="留空保持不变" />
              <BaseInput v-model="form.notify.cooldownMin" label="冷却时间（分钟）" type="number" min="1" max="1440" />
              <p class="text-[11px] text-slate">
                已配置：企业微信 {{ settings?.notify.has_webhook ? '是' : '否' }} · 钉钉 {{ settings?.notify.has_dingtalk ? '是' : '否' }} · 加签 {{ settings?.notify.has_dingtalk_secret ? '是' : '否' }} · 关键词 {{ settings?.notify.has_dingtalk_keyword ? '是' : '否' }} · 飞书 {{ settings?.notify.has_feishu ? '是' : '否' }}
              </p>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <button v-if="settings?.notify.has_webhook || settings?.notify.has_dingtalk || settings?.notify.has_feishu" type="button" class="text-[11.5px] font-semibold text-danger hover:underline" @click="clearWebhook">清除全部 Webhook</button>
                <div class="ml-auto flex gap-2">
                  <BaseButton size="sm" variant="secondary" :loading="testing" @click="testNotify">发送测试</BaseButton>
                  <BaseButton size="sm" variant="primary" :loading="saving === 'notify'" @click="saveNotify">保存通知</BaseButton>
                </div>
              </div>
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
              <h2 class="flex items-center gap-2 text-[16px] font-semibold text-ink"><Globe class="h-4 w-4 text-signal" /> 网络与重试</h2>
              <p class="mt-1 text-[12px] leading-5 text-slate">作用于平台登录与接口查询，保存后立即生效，无需重启容器</p>
            </div>
            <BaseButton variant="primary" size="sm" :loading="saving === 'network'" @click="saveNetwork"><Save class="h-4 w-4" /> 保存网络设置</BaseButton>
          </div>

          <div class="mt-5 grid gap-4 md:grid-cols-3">
            <BaseInput
              v-model="form.network.timeoutSec"
              label="单次请求超时（秒）"
              type="number"
              min="5"
              max="120"
              hint="范围 5–120 秒；海外或高波动服务器建议 35–60"
            />
            <BaseInput
              v-model="form.network.retries"
              label="瞬态错误重试次数"
              type="number"
              min="0"
              max="5"
              hint="范围 0–5 次；仅针对超时/断连等网络错误重试"
            />
            <BaseInput
              v-model="form.network.retryDelayMs"
              label="重试基础延迟（毫秒）"
              type="number"
              min="200"
              max="15000"
              hint="范围 200–15000 ms，按次指数退避"
            />
          </div>
        </section>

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
                <BaseToggle v-model="form.defaults.keepalive.relay" label="云端会话保活" description="占用网页端会话，需要网页版 TeleAgent 时关闭" />
                <BaseInput v-model="form.defaults.keepalive.relayPingSec" label="中继心跳（秒）" type="number" min="10" max="600" />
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
      </template>
    </div>
  </AppShell>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Bell, Gauge, Globe, Save, SlidersHorizontal } from 'lucide-vue-next';
import AppShell from '@/components/AppShell.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToggle from '@/components/BaseToggle.vue';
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
const clearWebhookFlag = ref(false);

const form = reactive({
  notify: { enabled: false, wecom: '', dingtalk: '', dingtalkSecret: '', dingtalkKeyword: '', feishu: '', cooldownMin: '30' },
  network: { timeoutSec: '20', retries: '2', retryDelayMs: '1000' },
  defaults: {
    keepalive: { enabled: true, refreshSec: '300', relay: true, relayPingSec: '30' },
    points: { claim_time: '08:05', catchup_on_start: true, poll_minutes: '10' },
    auth: { autoRelogin: true, reloginDays: '7' },
    power: { restart_plan: { enabled: false, mode: 'daily', time: '04:30', weekday: '0' } },
  },
});

function hydrate(): void {
  if (!settings.value) return;
  form.notify.enabled = settings.value.notify.enabled;
  form.notify.cooldownMin = String(settings.value.notify.cooldownMin);
  form.notify.wecom = '';
  form.notify.dingtalk = '';
  form.notify.dingtalkSecret = '';
  form.notify.dingtalkKeyword = '';
  form.notify.feishu = '';
  clearWebhookFlag.value = false;
  form.network.timeoutSec = String(settings.value.network?.timeoutSec ?? 20);
  form.network.retries = String(settings.value.network?.retries ?? 2);
  form.network.retryDelayMs = String(settings.value.network?.retryDelayMs ?? 1000);
  form.defaults.keepalive.enabled = settings.value.defaults.keepalive.enabled;
  form.defaults.keepalive.refreshSec = String(settings.value.defaults.keepalive.refreshSec);
  form.defaults.keepalive.relay = settings.value.defaults.keepalive.relay;
  form.defaults.keepalive.relayPingSec = String(settings.value.defaults.keepalive.relayPingSec);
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
  } catch (error) {
    toast.error('设置加载失败', error instanceof ApiError ? error.message : '请稍后重试');
  } finally {
    loading.value = false;
  }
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
    const channels = [
      ['wecomWebhook', form.notify.wecom],
      ['dingtalkWebhook', form.notify.dingtalk],
      ['dingtalkSecret', form.notify.dingtalkSecret],
      ['dingtalkKeyword', form.notify.dingtalkKeyword],
      ['feishuWebhook', form.notify.feishu],
    ] as const;
    for (const [key, value] of channels) {
      if (clearWebhookFlag.value) notify[key] = '';
      else if (value.trim()) notify[key] = value.trim();
    }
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
  form.notify.wecom = '';
  form.notify.dingtalk = '';
  form.notify.dingtalkSecret = '';
  form.notify.dingtalkKeyword = '';
  form.notify.feishu = '';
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
        keepalive: {
          enabled: form.defaults.keepalive.enabled,
          refreshSec: Number(form.defaults.keepalive.refreshSec),
          relay: form.defaults.keepalive.relay,
          relayPingSec: Number(form.defaults.keepalive.relayPingSec),
        },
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

async function saveNetwork(): Promise<void> {
  const timeoutSec = Number(form.network.timeoutSec);
  const retries = Number(form.network.retries);
  const retryDelayMs = Number(form.network.retryDelayMs);
  if (!Number.isFinite(timeoutSec) || timeoutSec < 5 || timeoutSec > 120) {
    toast.error('保存失败', '单次请求超时应为 5-120 秒');
    return;
  }
  if (!Number.isFinite(retries) || retries < 0 || retries > 5) {
    toast.error('保存失败', '瞬态错误重试次数应为 0-5 次');
    return;
  }
  if (!Number.isFinite(retryDelayMs) || retryDelayMs < 200 || retryDelayMs > 15000) {
    toast.error('保存失败', '重试基础延迟应为 200-15000 毫秒');
    return;
  }
  saving.value = 'network';
  try {
    const res = await api.patchSettings({
      network: {
        timeoutSec: Math.round(timeoutSec),
        retries: Math.round(retries),
        retryDelayMs: Math.round(retryDelayMs),
      },
    });
    settings.value = res.settings;
    hydrate();
    toast.success('网络设置已保存', '已立即生效');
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
