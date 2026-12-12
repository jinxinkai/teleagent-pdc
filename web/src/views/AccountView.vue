<template>
  <AppShell>
    <div v-if="loading && !account" class="space-y-5">
      <div class="skeleton h-5 w-32" />
      <div class="card p-6">
        <div class="flex items-center gap-4">
          <div class="skeleton h-14 w-14 rounded-2xl" />
          <div class="space-y-2">
            <div class="skeleton h-5 w-40" />
            <div class="skeleton h-3 w-56" />
          </div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div v-for="i in 4" :key="i" class="card-sm h-24 p-5"><div class="skeleton h-full w-full" /></div>
      </div>
    </div>

    <div v-else-if="account" class="space-y-6">
      <div>
        <RouterLink to="/" class="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate transition hover:text-ink">
          <ArrowLeft class="h-3.5 w-3.5" /> 返回总览
        </RouterLink>

        <div class="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div class="flex min-w-0 items-center gap-3.5">
            <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink text-[20px] font-bold text-white shadow-sm">
              {{ initialOf(account.name) }}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <h1 class="truncate text-[26px] font-bold tracking-[-0.03em] text-ink">{{ account.name }}</h1>
                <span v-if="account.is_default" class="badge-blue">默认</span>
                <span v-if="!account.enabled" class="badge-neutral">已停用</span>
              </div>
              <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate">
                <span>{{ account.auth.account_masked || '未登录' }}</span>
                <span class="text-mist">·</span>
                <span>创建于 {{ fmtDateTime(account.created_at) }}</span>
                <span class="text-mist">·</span>
                <span class="font-mono text-[11px]">{{ account.id }}</span>
              </p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <StatusPill :tone="runtimeTone(account.runtime)" :label="runtimeLabel(account.runtime)" />
            <BaseButton
              variant="secondary"
              size="sm"
              :disabled="account.is_default"
              :title="account.is_default ? '当前默认账号' : '设为默认账号'"
              @click="setDefault"
            >
              <Star class="h-4 w-4" :class="account.is_default ? 'fill-signal text-signal' : ''" />
              {{ account.is_default ? '默认账号' : '设为默认' }}
            </BaseButton>
            <BaseButton variant="secondary" size="sm" :loading="action === 'refresh'" @click="refreshAll">
              <RefreshCw class="h-4 w-4" /> 刷新
            </BaseButton>
            <BaseButton variant="primary" size="sm" :loading="action === 'desktop'" :disabled="!account.auth.ok" @click="openDesktop">
              <MonitorPlay class="h-4 w-4" /> 打开云电脑
            </BaseButton>
          </div>
        </div>
      </div>

      <div v-if="error" class="rounded-card border border-danger/20 bg-danger-soft px-4 py-3 text-[12.5px] leading-5 text-danger">
        {{ error }}
      </div>
      <div v-if="account.last_error" class="rounded-card border border-warning/25 bg-warning-soft/60 px-4 py-3">
        <p class="text-[12px] font-semibold text-ink">最近一次错误</p>
        <p class="mt-0.5 text-[12px] leading-5 text-slate">{{ account.last_error }}</p>
      </div>

      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="积分余额" :value="fmtNumber(account.points.balance)" :hint="account.points.plan || '暂无套餐'" tone="blue">
          <template #icon><Coins class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="登录剩余" :value="fmtDays(account.auth.days_left)" :hint="account.auth.expires_text ? `到期 ${account.auth.expires_text}` : '未登录'" tone="success">
          <template #icon><KeyRound class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="保活状态" :value="keepaliveLabel(account.keepalive.state)" :hint="`已换票 ${account.keepalive.cycles} 次`" :tone="keepaliveTone(account.keepalive.state)">
          <template #icon><Zap class="h-4 w-4" /></template>
        </StatCard>
        <StatCard label="实例状态" :value="instanceLabel(account.keepalive.instance_status)" :hint="account.keepalive.instance_id || '自动选择实例'" :tone="instanceTone(account.keepalive.instance_status)">
          <template #icon><Server class="h-4 w-4" /></template>
        </StatCard>
      </section>

      <div class="card overflow-hidden">
        <div class="scroll-thin flex overflow-x-auto border-b border-hairline px-2 sm:px-4">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="tab"
            :class="{ 'tab-active': activeTab === tab.key }"
            @click="switchTab(tab.key)"
          >
            <component :is="tab.icon" class="h-4 w-4" />
            {{ tab.label }}
          </button>
        </div>

        <div class="p-4 sm:p-5">
          <section v-if="activeTab === 'overview'" class="space-y-4">
            <div class="grid gap-4 lg:grid-cols-2">
              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><KeyRound class="h-4 w-4 text-signal" /> 登录与凭据</h2>
                  <StatusPill :tone="account.auth.ok ? 'success' : 'danger'" :label="account.auth.ok ? '已登录' : '未登录'" />
                </div>
                <dl class="mt-3 space-y-2 text-[12.5px]">
                  <div class="flex justify-between gap-3"><dt class="text-slate">账号</dt><dd class="font-medium text-ink">{{ account.auth.account_masked || '—' }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">来源</dt><dd class="font-medium text-ink">{{ authSourceText(account.auth.source) }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">过期时间</dt><dd class="font-medium text-ink">{{ account.auth.expires_text }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">自动续期</dt><dd class="font-medium text-ink">{{ account.auth.relogin_check_text }}</dd></div>
                </dl>
                <div class="mt-4 flex flex-wrap gap-2">
                  <BaseButton size="sm" variant="primary" :disabled="!account.auth.ok" @click="relogin" :loading="action === 'relogin'">立即续期</BaseButton>
                  <BaseButton size="sm" variant="secondary" @click="openLogin">账号登录</BaseButton>
                  <BaseButton size="sm" variant="secondary" @click="openToken">粘贴 Token</BaseButton>
                  <BaseButton size="sm" variant="ghost" :disabled="!account.auth.ok" @click="logout">退出登录</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Zap class="h-4 w-4 text-signal" /> 保活状态</h2>
                  <StatusPill :tone="keepaliveTone(account.keepalive.state)" :label="keepaliveLabel(account.keepalive.state)" />
                </div>
                <dl class="mt-3 space-y-2 text-[12.5px]">
                  <div class="flex justify-between gap-3"><dt class="text-slate">配置</dt><dd class="font-medium text-ink">{{ account.keepalive.enabled ? '已启用' : '已关闭' }} · 每 {{ account.keepalive.refresh_sec }} 秒</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">最近换票</dt><dd class="font-medium text-ink">{{ account.keepalive.last_ticket_text || '尚未换票' }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">心跳 / 自愈</dt><dd class="font-medium text-ink">{{ account.keepalive.heartbeats }} / {{ account.keepalive.healed }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">休眠判读</dt><dd class="font-medium text-ink">{{ hibernationLabel(account.keepalive.hibernation, account.keepalive.instance_status_reason) }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">云端会话</dt><dd class="flex items-center gap-1.5 font-medium text-ink"><StatusPill :tone="relayTone(account.keepalive.relay_state)" :label="relayLabel(account.keepalive.relay_state)" /><span v-if="account.keepalive.relay_bound_at" class="text-[11px] text-slate">{{ timeAgo(account.keepalive.relay_bound_at) }}</span></dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">下次执行</dt><dd class="font-medium text-ink">{{ account.keepalive.next_at ? timeAgo(account.keepalive.next_at) : '—' }}</dd></div>
                </dl>
                <div class="mt-4 flex flex-wrap gap-2">
                  <BaseButton size="sm" variant="primary" :loading="action === 'reconnect'" :disabled="!account.auth.ok || !account.keepalive.enabled" @click="reconnect">立即保活</BaseButton>
                  <BaseButton size="sm" variant="secondary" :loading="action === 'toggleKa'" @click="toggleKeepalive">{{ account.keepalive.enabled ? '暂停保活' : '恢复保活' }}</BaseButton>
                  <BaseButton size="sm" variant="ghost" @click="switchTab('keepalive')">详细设置</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Server class="h-4 w-4 text-signal" /> 实例与服务</h2>
                  <span class="flex items-center gap-1.5">
                    <StatusPill :tone="instanceTone(account.keepalive.instance_status)" :label="`实例${instanceLabel(account.keepalive.instance_status)}`" />
                    <StatusPill :tone="desktop.tone" :label="`桌面${desktop.label}`" />
                  </span>
                </div>
                <dl class="mt-3 space-y-2 text-[12.5px]">
                  <div class="flex justify-between gap-3"><dt class="text-slate">实例 ID</dt><dd class="truncate font-mono text-[11px] text-ink">{{ account.keepalive.instance_id || '自动选择' }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">桌面连接</dt><dd class="font-medium text-ink">{{ desktop.detail }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">服务状态</dt><dd class="font-medium text-ink">{{ serviceLabel }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">最近检查</dt><dd class="font-medium text-ink">{{ service ? timeAgo(service.at) : '—' }}</dd></div>
                </dl>
                <div class="mt-4 flex flex-wrap gap-2">
                  <BaseButton size="sm" variant="secondary" :loading="action === 'service'" :disabled="!account.auth.ok" @click="refreshService">刷新服务状态</BaseButton>
                  <BaseButton size="sm" variant="ghost" @click="switchTab('keepalive')">切换实例</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Power class="h-4 w-4 text-signal" /> 电源计划</h2>
                  <StatusPill :tone="account.power.restart_plan.enabled ? 'blue' : 'neutral'" :label="account.power.restart_plan_text" />
                </div>
                <dl class="mt-3 space-y-2 text-[12.5px]">
                  <div class="flex justify-between gap-3"><dt class="text-slate">计划</dt><dd class="font-medium text-ink">{{ account.power.restart_plan_text }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">平台可用</dt><dd class="font-medium text-ink">{{ account.power.plan_available ? '是' : '否' }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">下次领取</dt><dd class="font-medium text-ink">{{ account.scheduler.next_claim_text || '—' }}</dd></div>
                  <div class="flex justify-between gap-3"><dt class="text-slate">今日领取</dt><dd class="font-medium text-ink">{{ account.scheduler.last_claim_date || '未领取' }}</dd></div>
                </dl>
                <div class="mt-4 flex flex-wrap gap-2">
                  <BaseButton size="sm" variant="secondary" @click="switchTab('power')">编辑计划</BaseButton>
                  <BaseButton size="sm" variant="ghost" @click="switchTab('points')">积分设置</BaseButton>
                </div>
              </div>
            </div>

            <div class="card-sm overflow-hidden p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><MonitorPlay class="h-4 w-4 text-signal" /> 云电脑画面</h2>
                  <p class="mt-0.5 text-[11px] text-slate">由 desktop-session 保持桌面会话时周期抓取，仅作预览；交互请打开云电脑。</p>
                </div>
                <div class="flex items-center gap-2">
                  <span v-if="thumbnailAt" class="text-[11px] text-slate">更新于 {{ timeAgo(thumbnailAt) }}</span>
                  <BaseButton size="sm" variant="ghost" :disabled="!thumbnailAt" @click="refreshThumbnail">
                    <RefreshCw class="h-3.5 w-3.5" /> 刷新
                  </BaseButton>
                  <BaseButton size="sm" variant="secondary" :disabled="!account.auth.ok" :loading="action === 'desktop'" @click="openDesktop">
                    <MonitorPlay class="h-3.5 w-3.5" /> 打开
                  </BaseButton>
                </div>
              </div>
              <div class="relative mt-3 overflow-hidden rounded-card border border-hairline bg-ink">
                <img
                  v-if="thumbnailAt && !thumbnailFailed"
                  :src="thumbnailSrc"
                  alt="云电脑画面"
                  class="aspect-[8/5] w-full object-cover"
                  @error="thumbnailFailed = true"
                />
                <div v-else class="flex aspect-[8/5] w-full flex-col items-center justify-center gap-2 px-6 text-center text-white/55">
                  <MonitorPlay class="h-7 w-7" />
                  <p class="text-[12px] font-medium">暂无画面</p>
                  <p class="max-w-[340px] text-[10.5px] leading-4">desktop-session 保持桌面会话后会按间隔上传缩略图；未运行时可直接打开云电脑查看。</p>
                </div>
                <span v-if="thumbnailAt && !thumbnailFailed" class="absolute bottom-2 right-2 rounded bg-black/60 px-2 py-0.5 text-[10px] text-white/85">
                  {{ timeAgo(thumbnailAt) }}
                </span>
              </div>
            </div>

            <div class="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <h2 class="text-[14px] font-semibold text-ink">积分与保活趋势</h2>
                    <p class="mt-0.5 text-[11px] text-slate">最近 {{ metricsRange === '24h' ? '24 小时' : '7 天' }}采样</p>
                  </div>
                  <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
                    <button v-for="r in (['24h','7d'] as const)" :key="r" type="button" class="rounded-[6px] px-2 py-1 text-[11px] font-semibold" :class="metricsRange===r?'bg-paper text-ink shadow-sm':'text-slate'" @click="setMetricsRange(r)">{{ r === '24h' ? '24h' : '7d' }}</button>
                  </div>
                </div>
                <EChart :option="balanceChartOption" height="260px" class="mt-2" />
              </div>
              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">最近领取</h2>
                <div v-if="!recentClaims.length" class="py-8 text-center text-[12px] text-slate">暂无领取记录</div>
                <ul v-else class="mt-3 space-y-2.5">
                  <li v-for="claimItem in recentClaims" :key="claimItem.at" class="flex items-center justify-between gap-2">
                    <div>
                      <p class="text-[12px] font-medium text-ink">{{ claimItem.date }}</p>
                      <p class="text-[10.5px] text-slate">{{ claimItem.source || 'manual' }} · {{ claimItem.status }}</p>
                    </div>
                    <span class="text-[12px] font-semibold" :class="claimItem.status === 'claimed' ? 'text-success' : 'text-slate'">{{ claimItem.balance == null ? '—' : `余额 ${fmtNumber(Number(claimItem.balance))}` }}</span>
                  </li>
                </ul>
              </div>
            </div>
          </section>

          <section v-else-if="activeTab === 'points'" class="space-y-4">
            <div class="grid gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
              <div class="relative overflow-hidden rounded-panel bg-ink p-6 text-white">
                <div class="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full blob-cyan opacity-70" />
                <div class="pointer-events-none absolute -bottom-20 -left-10 h-48 w-48 rounded-full blob-magenta opacity-50" />
                <div class="relative">
                  <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/50">Points balance</p>
                  <p class="mt-3 text-[48px] font-bold leading-none tracking-[-0.04em]">{{ account.points.balance == null ? '—' : fmtNumber(account.points.balance) }}</p>
                  <p class="mt-2 text-[12px] text-white/55">{{ account.points.plan || '暂无套餐信息' }}</p>
                  <p class="mt-1 text-[11px] text-white/40">更新于 {{ account.points.updated_at ? fmtDateTime(account.points.updated_at) : '尚未刷新' }}</p>
                  <div class="mt-5 flex flex-wrap gap-2">
                    <BaseButton size="sm" variant="secondary" :loading="action === 'refreshPoints'" :disabled="!account.auth.ok" @click="refreshPoints"><RefreshCw class="h-3.5 w-3.5" /> 刷新积分</BaseButton>
                    <BaseButton size="sm" class="border-white/15 bg-white/10 text-white hover:bg-white/15" :loading="action === 'claim'" :disabled="!account.auth.ok" @click="claim"><Coins class="h-3.5 w-3.5" /> 立即领取</BaseButton>
                  </div>
                </div>
              </div>

              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">领取计划</h2>
                <div class="mt-4 grid gap-3 sm:grid-cols-2">
                  <BaseInput v-model="pointsForm.claim_time" label="领取时间" type="time" />
                  <BaseInput v-model="pointsForm.poll_minutes" label="轮询间隔（分钟）" type="number" min="2" max="1440" />
                </div>
                <div class="mt-4"><BaseToggle v-model="pointsForm.catchup_on_start" label="启动补跑" description="服务启动时若今天尚未领取，自动补跑一次" /></div>
                <div class="mt-4 flex justify-end"><BaseButton variant="primary" size="sm" :loading="saving === 'points'" @click="savePoints"><Save class="h-4 w-4" /> 保存计划</BaseButton></div>
              </div>
            </div>

            <div class="card-sm p-4">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-ink">余额趋势</h2>
                <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
                  <button v-for="r in (['24h','7d'] as const)" :key="r" type="button" class="rounded-[6px] px-2 py-1 text-[11px] font-semibold" :class="metricsRange===r?'bg-paper text-ink shadow-sm':'text-slate'" @click="setMetricsRange(r)">{{ r === '24h' ? '24h' : '7d' }}</button>
                </div>
              </div>
              <EChart :option="balanceChartOption" height="260px" class="mt-2" />
            </div>

            <div class="card-sm p-4">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-ink">领取记录</h2>
                <span class="badge-neutral">{{ metrics?.claims.length || 0 }} 条</span>
              </div>
              <div class="mt-3 overflow-x-auto">
                <table v-if="metrics?.claims.length" class="table">
                  <thead><tr><th>时间</th><th>日期</th><th>状态</th><th>来源</th><th class="text-right">余额</th></tr></thead>
                  <tbody>
                    <tr v-for="claimRecord in metrics.claims" :key="claimRecord.at">
                      <td class="whitespace-nowrap text-slate">{{ fmtDateTime(claimRecord.at) }}</td>
                      <td>{{ claimRecord.date }}</td>
                      <td><span :class="claimRecord.status === 'claimed' ? 'badge-success' : 'badge-neutral'">{{ claimRecord.status }}</span></td>
                      <td class="text-slate">{{ claimRecord.source || '—' }}</td>
                      <td class="text-right font-semibold">{{ claimRecord.balance == null ? '—' : fmtNumber(claimRecord.balance) }}</td>
                    </tr>
                  </tbody>
                </table>
                <div v-else class="py-8 text-center text-[12px] text-slate">暂无领取记录，点击「立即领取」试试。</div>
              </div>
            </div>

            <div class="card-sm p-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="text-[14px] font-semibold text-ink">接口诊断</h2>
                </div>
                <div class="flex flex-wrap gap-2">
                  <BaseButton size="sm" variant="secondary" :loading="action === 'daytask'" :disabled="!account.auth.ok" @click="loadDayTask">查询 dayTask</BaseButton>
                  <BaseButton size="sm" variant="secondary" :loading="action === 'probe'" :disabled="!account.auth.ok" @click="loadProbe">探测接口</BaseButton>
                  <BaseButton size="sm" variant="ghost" :loading="action === 'claimDaily'" :disabled="!account.auth.ok" @click="claimDaily">API 直领</BaseButton>
                </div>
              </div>
              <pre v-if="diagnosticText" class="scroll-thin mt-3 max-h-72 overflow-auto rounded-card bg-ink p-3 text-[11px] leading-5 text-white/75">{{ diagnosticText }}</pre>
              <p v-else class="mt-3 text-[12px] text-slate">点击上方按钮查看平台原始返回。</p>
            </div>
          </section>

          <section v-else-if="activeTab === 'keepalive'" class="space-y-4">
            <div class="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Zap class="h-4 w-4 text-signal" /> 保活控制</h2>
                  <StatusPill :tone="keepaliveTone(account.keepalive.state)" :label="keepaliveLabel(account.keepalive.state)" />
                </div>
                <div class="mt-4 grid grid-cols-3 gap-2">
                  <div class="rounded-card bg-cloud px-3 py-2.5"><p class="text-[10.5px] text-slate">换票次数</p><p class="mt-1 text-[18px] font-bold text-ink">{{ account.keepalive.cycles }}</p></div>
                  <div class="rounded-card bg-cloud px-3 py-2.5"><p class="text-[10.5px] text-slate">心跳次数</p><p class="mt-1 text-[18px] font-bold text-ink">{{ account.keepalive.heartbeats }}</p></div>
                  <div class="rounded-card bg-cloud px-3 py-2.5"><p class="text-[10.5px] text-slate">自愈次数</p><p class="mt-1 text-[18px] font-bold text-ink">{{ account.keepalive.healed }}</p></div>
                </div>
                <div class="mt-4 space-y-3">
                  <BaseToggle v-model="keepaliveForm.enabled" label="启用自动保活" description="掉线时自动调用 start 拉起，并持续换票" />
                  <BaseInput v-model="keepaliveForm.refreshSec" label="保活间隔（秒，最小 60）" type="number" min="60" max="86400" />
                  <BaseToggle v-model="keepaliveForm.relay" label="云端会话保活（新机制）" description="保持平台云中继 WebSocket 绑定；会占用网页端会话，需要同时使用网页版 TeleAgent 时请关闭" />
                  <BaseInput v-model="keepaliveForm.relayPingSec" label="中继心跳（秒）" type="number" min="10" max="600" hint="与平台 5 秒心跳兼容，默认 30 秒" />
                  <BaseInput v-model="configForm.keepalive.mode" label="保活模式" disabled hint="ticket：换票 + 心跳；claim：仅保留兼容配置" />
                </div>
                <div class="mt-4 flex flex-wrap justify-end gap-2">
                  <BaseButton size="sm" variant="secondary" :loading="action === 'reconnect'" :disabled="!account.auth.ok || !account.keepalive.enabled" @click="reconnect">立即保活</BaseButton>
                  <BaseButton size="sm" variant="primary" :loading="saving === 'keepalive'" @click="saveKeepalive">保存设置</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Server class="h-4 w-4 text-signal" /> 实例选择</h2>
                  <BaseButton size="sm" variant="ghost" :loading="action === 'instances'" :disabled="!account.auth.ok" @click="loadInstances">读取实例</BaseButton>
                </div>
                <div class="mt-4 space-y-3">
                  <BaseSelect v-model="selectedInstance" label="指定实例" :options="instanceOptions" placeholder="自动选择第一个实例" hint="留空则使用账号名下第一个实例" />
                  <BaseButton size="sm" variant="secondary" :loading="saving === 'instance'" @click="saveInstance">保存实例选择</BaseButton>
                </div>
                <div class="mt-4 rounded-card bg-cloud p-3 text-[12px]">
                  <div class="flex justify-between gap-2"><span class="text-slate">当前实例</span><span class="truncate font-mono text-[11px] text-ink">{{ account.keepalive.instance_id || '自动' }}</span></div>
                  <div class="mt-2 flex justify-between gap-2"><span class="text-slate">实例状态</span><StatusPill :tone="instanceTone(account.keepalive.instance_status)" :label="instanceLabel(account.keepalive.instance_status)" /></div>
                  <div class="mt-2 flex justify-between gap-2"><span class="text-slate">服务状态</span><span class="font-medium text-ink">{{ serviceLabel }}</span></div>
                </div>
                <p v-if="instancesError" class="mt-2 text-[11px] text-danger">{{ instancesError }}</p>
              </div>
            </div>

            <div class="card-sm p-4">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-ink">保活趋势</h2>
                <div class="flex rounded-button border border-hairline bg-cloud p-0.5">
                  <button v-for="r in (['24h','7d'] as const)" :key="r" type="button" class="rounded-[6px] px-2 py-1 text-[11px] font-semibold" :class="metricsRange===r?'bg-paper text-ink shadow-sm':'text-slate'" @click="setMetricsRange(r)">{{ r === '24h' ? '24h' : '7d' }}</button>
                </div>
              </div>
              <EChart :option="keepaliveChartOption" height="240px" class="mt-2" />
            </div>

            <div class="card-sm p-4">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-ink">平台服务状态</h2>
                <BaseButton size="sm" variant="secondary" :loading="action === 'service'" :disabled="!account.auth.ok" @click="refreshService">刷新</BaseButton>
              </div>
              <pre v-if="service" class="scroll-thin mt-3 max-h-64 overflow-auto rounded-card bg-ink p-3 text-[11px] leading-5 text-white/75">{{ pretty(service) }}</pre>
              <p v-else class="mt-3 text-[12px] text-slate">尚未查询。点击刷新读取 instance/service/status。</p>
            </div>
          </section>

          <section v-else-if="activeTab === 'power'" class="space-y-4">
            <div class="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
              <div class="card-sm p-4">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><Power class="h-4 w-4 text-signal" /> 定时重启计划</h2>
                  <StatusPill :tone="planForm.enabled ? 'blue' : 'neutral'" :label="account.power.restart_plan_text" />
                </div>
                <div class="mt-4 space-y-4">
                  <BaseToggle v-model="planForm.enabled" label="启用定时重启" description="到点调用平台 instance/restart；积分任务进行中会跳过本轮" />
                  <div class="grid gap-3 sm:grid-cols-2">
                    <BaseSelect v-model="planForm.mode" label="频率" :options="[{value:'daily',label:'每天'},{value:'weekly',label:'每周'}]" />
                    <BaseInput v-model="planForm.time" label="时间" type="time" />
                  </div>
                  <BaseSelect v-if="planForm.mode === 'weekly'" v-model="planForm.weekday" label="星期" :options="weekdayOptions" />
                  <div class="flex justify-end"><BaseButton variant="primary" size="sm" :loading="saving === 'plan'" @click="savePlan"><Save class="h-4 w-4" /> 保存计划</BaseButton></div>
                </div>
              </div>

              <div class="card-sm border-danger/20 p-4">
                <h2 class="flex items-center gap-2 text-[14px] font-semibold text-ink"><AlertTriangle class="h-4 w-4 text-danger" /> 平台电源操作</h2>
                <p class="mt-0.5 text-[11px] leading-5 text-slate">直接调用平台接口，可能中断实例内任务。请确认实例 ID 与账号正确。</p>
                <div class="mt-4 space-y-2">
                  <button type="button" class="flex w-full items-center justify-between gap-3 rounded-card border border-hairline bg-paper px-3.5 py-3 text-left transition hover:bg-cloud" :disabled="!account.auth.ok" @click="restartOpen = true">
                    <span><span class="block text-[13px] font-semibold text-ink">重启云电脑</span><span class="mt-0.5 block text-[11px] text-slate">instance/restart · 约 1 分钟恢复</span></span>
                    <RotateCcw class="h-4 w-4 text-slate" />
                  </button>
                  <button type="button" class="flex w-full items-center justify-between gap-3 rounded-card border border-danger/20 bg-danger-soft/40 px-3.5 py-3 text-left transition hover:bg-danger-soft" :disabled="!account.auth.ok" @click="rebuildOpen = true">
                    <span><span class="block text-[13px] font-semibold text-danger">重置云电脑（RESET）</span><span class="mt-0.5 block text-[11px] text-slate">instance/rebuild · 清除系统盘软件与数据</span></span>
                    <Trash2 class="h-4 w-4 text-danger" />
                  </button>
                  <button type="button" class="flex w-full items-center justify-between gap-3 rounded-card border border-hairline bg-paper px-3.5 py-3 text-left transition hover:bg-cloud" :disabled="!account.auth.ok" @click="cancelQueue">
                    <span><span class="block text-[13px] font-semibold text-ink">取消排队</span><span class="mt-0.5 block text-[11px] text-slate">instance/cancel · 取消启动/排队中的实例</span></span>
                    <XCircle class="h-4 w-4 text-slate" />
                  </button>
                </div>
                <div class="mt-4 rounded-card bg-cloud p-3 text-[11.5px] leading-5 text-slate">
                  <p>当前计划：<span class="font-semibold text-ink">{{ account.power.restart_plan_text }}</span></p>
                  <p>平台可用：<span class="font-semibold text-ink">{{ account.power.plan_available ? '是' : '否（请先登录）' }}</span></p>
                  <p>忙碌跳过：<span class="font-semibold text-ink">积分领取中会跳过本轮</span></p>
                </div>
              </div>
            </div>

            <div class="card-sm p-4">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[14px] font-semibold text-ink">服务状态</h2>
                <BaseButton size="sm" variant="secondary" :loading="action === 'service'" :disabled="!account.auth.ok" @click="refreshService">刷新</BaseButton>
              </div>
              <pre v-if="service" class="scroll-thin mt-3 max-h-64 overflow-auto rounded-card bg-ink p-3 text-[11px] leading-5 text-white/75">{{ pretty(service) }}</pre>
              <p v-else class="mt-3 text-[12px] text-slate">尚未查询平台服务状态。</p>
            </div>
          </section>

          <section v-else-if="activeTab === 'settings'" class="space-y-4">
            <div class="grid gap-4 lg:grid-cols-2">
              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">账号信息</h2>
                <div class="mt-4 space-y-3">
                  <BaseInput v-model="metaForm.name" label="显示名称" />
                  <BaseToggle v-model="metaForm.enabled" label="启用账号" description="停用后保活、领取与平台操作都会暂停" />
                  <BaseButton size="sm" variant="primary" :loading="saving === 'meta'" @click="saveMeta">保存账号信息</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">自动续期</h2>
                <div class="mt-4 space-y-3">
                  <BaseToggle v-model="authForm.autoRelogin" label="启用自动续期" description="登录剩余天数低于阈值时使用保存的密码重新登录" />
                  <BaseInput v-model="authForm.reloginDays" label="提前天数" type="number" min="1" max="365" />
                  <BaseInput v-model="authForm.tokenFile" label="外部 Token 文件（可选）" placeholder="例如 /data/account.jwt" hint="填写后优先监听该文件，文件更新会自动重载" />
                  <BaseButton size="sm" variant="primary" :loading="saving === 'auth'" @click="saveAuth">保存登录设置</BaseButton>
                </div>
              </div>

              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">保活与积分</h2>
                <div class="mt-4 grid gap-3 sm:grid-cols-2">
                  <BaseInput v-model="configForm.keepalive.refreshSec" label="保活间隔（秒）" type="number" min="60" max="86400" />
                  <BaseSelect v-model="configForm.keepalive.mode" label="保活模式" :options="[{value:'ticket',label:'ticket（推荐）'},{value:'claim',label:'claim'}]" />
                  <BaseInput v-model="configForm.points.claim_time" label="领取时间" type="time" />
                  <BaseInput v-model="configForm.points.poll_minutes" label="轮询间隔（分钟）" type="number" min="2" max="1440" />
                </div>
                <div class="mt-3"><BaseToggle v-model="configForm.points.catchup_on_start" label="启动补跑" /></div>
                <div class="mt-4"><BaseButton size="sm" variant="primary" :loading="saving === 'runtime'" @click="saveRuntimeConfig">保存运行时配置</BaseButton></div>
              </div>

              <div class="card-sm p-4">
                <h2 class="text-[14px] font-semibold text-ink">登录操作</h2>
                <p class="mt-0.5 text-[11px] leading-5 text-slate">记住密码时使用 AES-256-GCM 加密保存。</p>
                <div class="mt-4 grid grid-cols-2 gap-2">
                  <BaseButton size="sm" variant="primary" @click="openLogin">账号密码登录</BaseButton>
                  <BaseButton size="sm" variant="secondary" @click="openToken">粘贴 operationToken</BaseButton>
                  <BaseButton size="sm" variant="secondary" :loading="action === 'relogin'" :disabled="!account.auth.has_password" @click="relogin">使用保存密码续期</BaseButton>
                  <BaseButton size="sm" variant="ghost" :disabled="!account.auth.ok" @click="logout">退出登录</BaseButton>
                </div>
                <p class="mt-3 text-[11px] text-slate">
                  {{ account.auth.has_password ? '已保存密码，可在登录过期时自动续期。' : '未保存密码，只能手动登录或粘贴 Token。' }}
                </p>
              </div>
            </div>

            <div class="card-sm border-danger/20 p-4">
              <h2 class="flex items-center gap-2 text-[14px] font-semibold text-danger"><Trash2 class="h-4 w-4" /> 危险操作</h2>
              <p class="mt-0.5 text-[11px] leading-5 text-slate">删除账号会停止所有任务并移除 data/accounts/{{ account.id }} 目录，不可恢复。</p>
              <BaseButton class="mt-4" size="sm" variant="soft-danger" @click="deleteOpen = true">删除账号</BaseButton>
            </div>
          </section>

          <section v-else-if="activeTab === 'logs'" class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <BaseSelect v-model="logLevel" class="w-32" :options="[{value:'all',label:'全部级别'},{value:'debug',label:'DEBUG'},{value:'info',label:'INFO'},{value:'warning',label:'WARN'},{value:'error',label:'ERROR'}]" />
              <div class="relative min-w-[180px] flex-1">
                <Search class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist" />
                <input v-model="logSearch" class="input input-sm pl-9" placeholder="搜索来源 / 账号 / 内容" @keyup.enter="loadLogs" />
              </div>
              <BaseButton size="sm" variant="secondary" :loading="tabLoading === 'logs'" @click="loadLogs"><RefreshCw class="h-3.5 w-3.5" /> 刷新</BaseButton>
              <BaseToggle v-model="logAuto" label="自动刷新" class="shrink-0" />
            </div>
            <div class="card-sm p-3">
              <LogList :entries="logs" max-height="560px" />
            </div>
          </section>
        </div>
      </div>
    </div>

    <div v-else class="card">
      <EmptyState title="账号不存在" description="该账号可能已被删除，或链接中的 ID 不正确。">
        <template #icon><AlertTriangle class="h-5 w-5" /></template>
        <template #action><BaseButton variant="primary" @click="router.replace('/')">返回总览</BaseButton></template>
      </EmptyState>
    </div>

    <BaseModal v-model="loginOpen" title="账号密码登录" width="sm">
      <form id="account-login-form" class="space-y-4" @submit.prevent="submitLogin">
        <BaseInput v-model="loginForm.account" label="登录账号" placeholder="手机号或邮箱" autocomplete="username" required>
          <template #prefix><UserRound class="h-4 w-4" /></template>
        </BaseInput>
        <BaseInput v-model="loginForm.password" label="登录密码" type="password" autocomplete="current-password" required>
          <template #prefix><LockKeyhole class="h-4 w-4" /></template>
        </BaseInput>
        <BaseToggle v-model="loginForm.remember" label="记住密码" description="AES-256-GCM 加密保存在本机" />
        <p v-if="loginError" class="rounded-button border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] text-danger">{{ loginError }}</p>
      </form>
      <template #footer>
        <BaseButton variant="secondary" :disabled="action === 'login'" @click="loginOpen = false">取消</BaseButton>
        <BaseButton type="submit" form="account-login-form" variant="primary" :loading="action === 'login'">登录</BaseButton>
      </template>
    </BaseModal>

    <BaseModal v-model="tokenOpen" title="粘贴 operationToken" description="适合平台触发滑块验证时使用。Token 只保存在本机。" width="sm">
      <form id="account-token-form" class="space-y-4" @submit.prevent="submitToken">
        <div>
          <label class="label" for="operation-token">operationToken</label>
          <textarea id="operation-token" v-model="tokenForm.token" class="textarea font-mono text-[11.5px]" rows="7" placeholder="eyJhbGciOi…" />
        </div>
        <p v-if="tokenError" class="rounded-button border border-danger/20 bg-danger-soft px-3 py-2 text-[12px] text-danger">{{ tokenError }}</p>
      </form>
      <template #footer>
        <BaseButton variant="secondary" :disabled="action === 'token'" @click="tokenOpen = false">取消</BaseButton>
        <BaseButton type="submit" form="account-token-form" variant="primary" :loading="action === 'token'">导入 Token</BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="restartOpen"
      title="确认重启云电脑"
      message="将调用平台 instance/restart，实例内运行中的任务会中断，约 1 分钟恢复。"
      confirm-text="确认重启"
      :loading="action === 'restart'"
      @confirm="doRestart"
    />
    <ConfirmDialog
      v-model="rebuildOpen"
      title="确认重置云电脑"
      message="将调用平台 instance/rebuild，系统盘安装的软件与数据会被清除，历史任务/工作空间/设置保留。此操作不可撤销。"
      confirm-text="确认重置"
      require-text="RESET"
      danger
      :loading="action === 'rebuild'"
      @confirm="doRebuild"
    />
    <ConfirmDialog
      v-model="deleteOpen"
      title="删除账号"
      :message="`将停止 ${account?.name || ''} 的所有任务并删除其数据目录，操作不可恢复。`"
      confirm-text="删除账号"
      :require-text="account?.name"
      danger
      :loading="action === 'delete'"
      @confirm="doDelete"
    />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { EChartsOption } from 'echarts';
import type { AccountMetrics, AccountSummary, LogEntry, PublicSettings, ServiceStatusSnapshot } from '@shared/types';
import {
  AlertTriangle,
  ArrowLeft,
  Coins,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  MonitorPlay,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Server,
  SlidersHorizontal,
  Star,
  Trash2,
  UserRound,
  XCircle,
  Zap,
} from 'lucide-vue-next';
import AppShell from '@/components/AppShell.vue';
import BaseButton from '@/components/BaseButton.vue';
import BaseInput from '@/components/BaseInput.vue';
import BaseModal from '@/components/BaseModal.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToggle from '@/components/BaseToggle.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import EChart from '@/components/EChart.vue';
import EmptyState from '@/components/EmptyState.vue';
import LogList from '@/components/LogList.vue';
import StatCard from '@/components/StatCard.vue';
import StatusPill from '@/components/StatusPill.vue';
import { useAccounts } from '@/stores/accounts';
import { api, ApiError, type PublicAccountConfig } from '@/api/client';
import { toast } from '@/composables/toast';
import {
  desktopTicket,
  fmtDateTime,
  fmtDays,
  fmtNumber,
  hibernationLabel,
  initialOf,
  instanceLabel,
  instanceTone,
  keepaliveLabel,
  keepaliveTone,
  relayLabel,
  relayTone,
  runtimeLabel,
  runtimeTone,
  timeAgo,
} from '@/lib/format';

type TabKey = 'overview' | 'points' | 'keepalive' | 'power' | 'settings' | 'logs';
const tabs: Array<{ key: TabKey; label: string; icon: unknown }> = [
  { key: 'overview', label: '总览', icon: LayoutDashboard },
  { key: 'points', label: '积分', icon: Coins },
  { key: 'keepalive', label: '保活', icon: Zap },
  { key: 'power', label: '电源', icon: Power },
  { key: 'settings', label: '配置', icon: SlidersHorizontal },
  { key: 'logs', label: '日志', icon: ScrollText },
];

const route = useRoute();
const router = useRouter();
const accounts = useAccounts();
const id = computed(() => String(route.params.id || ''));
const activeTab = computed<TabKey>(() => {
  const value = String(route.params.tab || 'overview') as TabKey;
  return tabs.some((tab) => tab.key === value) ? value : 'overview';
});

const account = ref<AccountSummary | null>(null);
const config = ref<PublicAccountConfig | null>(null);
const settings = ref<PublicSettings | null>(null);
const metrics = ref<AccountMetrics | null>(null);
const logs = ref<LogEntry[]>([]);
const service = ref<ServiceStatusSnapshot | null>(null);
const instances = ref<Array<{ id: string; name?: string; status?: number }>>([]);
const instancesError = ref('');
const selectedInstance = ref('');
const loading = ref(true);
const error = ref('');
const tabLoading = ref('');
const action = ref('');
const saving = ref('');
const metricsRange = ref<'24h' | '7d'>('24h');
const logLevel = ref('all');
const logSearch = ref('');
const logAuto = ref(true);
const diagnosticText = ref('');
const loginOpen = ref(false);
const tokenOpen = ref(false);
const restartOpen = ref(false);
const rebuildOpen = ref(false);
const deleteOpen = ref(false);
const loginError = ref('');
const tokenError = ref('');

const metaForm = reactive({ name: '', enabled: true });
const authForm = reactive({ autoRelogin: true, reloginDays: '7', tokenFile: '' });
const pointsForm = reactive({ claim_time: '08:05', poll_minutes: '10', catchup_on_start: true });
const keepaliveForm = reactive({ enabled: true, refreshSec: '300', relay: true, relayPingSec: '30' });
const planForm = reactive({ enabled: false, mode: 'daily', time: '04:30', weekday: '0' });
const configForm = reactive({
  keepalive: { enabled: true, mode: 'ticket', refreshSec: '300', relay: true, relayPingSec: '30' },
  points: { claim_time: '08:05', poll_minutes: '10', catchup_on_start: true },
});
const loginForm = reactive({ account: '', password: '', remember: true });
const tokenForm = reactive({ token: '' });

const weekdayOptions = [
  { value: '0', label: '周日' },
  { value: '1', label: '周一' },
  { value: '2', label: '周二' },
  { value: '3', label: '周三' },
  { value: '4', label: '周四' },
  { value: '5', label: '周五' },
  { value: '6', label: '周六' },
];

let pollTimer: number | null = null;
let logTimer: number | null = null;
let formsHydrated = false;

const instanceOptions = computed(() =>
  instances.value.map((item) => ({
    value: item.id,
    label: `${item.name || item.id}${item.status != null ? ` · ${instanceLabel(item.status)}` : ''}`,
  })),
);
const desktop = computed(() => desktopTicket(account.value?.keepalive));
const thumbnailNonce = ref(0);
const thumbnailFailed = ref(false);
const thumbnailAt = computed(() => account.value?.desktop_thumbnail_at ?? null);
const thumbnailSrc = computed(() => {
  const acc = account.value;
  if (!acc || !thumbnailAt.value) return '';
  return `/api/accounts/${encodeURIComponent(acc.id)}/desktop/thumbnail?v=${thumbnailAt.value}-${thumbnailNonce.value}`;
});
watch(thumbnailAt, () => {
  thumbnailFailed.value = false;
});
function refreshThumbnail(): void {
  thumbnailNonce.value += 1;
}

const serviceLabel = computed(() => {
  if (!service.value) return '—';
  if (!service.value.ok) return service.value.error || '异常';
  return '正常';
});
const recentClaims = computed(() => (metrics.value?.claims || []).slice(0, 5));

const balanceChartOption = computed<EChartsOption>(() => {
  const points = metrics.value?.points || [];
  return {
    color: ['#006bff'],
    grid: { left: 12, right: 16, top: 20, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#ffffff',
      borderColor: '#d4e0ed',
      textStyle: { color: '#0b3558', fontSize: 12 },
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: points.map((p) => new Date(p.t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })),
      axisLine: { lineStyle: { color: '#d4e0ed' } },
      axisTick: { show: false },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f0f3f8' } },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    series: [
      {
        name: '积分余额',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2.4 },
        areaStyle: { opacity: 0.08 },
        data: points.map((p) => p.balance),
      },
    ],
  };
});

const keepaliveChartOption = computed<EChartsOption>(() => {
  const points = metrics.value?.keepalive || [];
  return {
    color: ['#006bff', '#e55cff'],
    grid: { left: 12, right: 16, top: 28, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#ffffff',
      borderColor: '#d4e0ed',
      textStyle: { color: '#0b3558', fontSize: 12 },
    },
    legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 8, itemHeight: 8, textStyle: { color: '#476788', fontSize: 11 } },
    xAxis: {
      type: 'category',
      data: points.map((p) => new Date(p.t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })),
      axisLine: { lineStyle: { color: '#d4e0ed' } },
      axisTick: { show: false },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f0f3f8' } },
      axisLabel: { color: '#a6bbd1', fontSize: 10 },
    },
    series: [
      { name: '换票', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, data: points.map((p) => p.cycles) },
      { name: '心跳', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, data: points.map((p) => p.heartbeats) },
    ],
  };
});

function authSourceText(source: string): string {
  return { 'jwt-file': 'JWT 文件', 'token-file': '外部 Token 文件', 'password-login': '账号密码', 'token-import': 'Token 导入', none: '未登录' }[source] || source;
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function hydrate(acc: AccountSummary): void {
  metaForm.name = acc.name;
  metaForm.enabled = acc.enabled;
  authForm.autoRelogin = acc.auth.auto_relogin;
  authForm.reloginDays = String(acc.auth.relogin_days || 7);
  authForm.tokenFile = acc.auth.token_file || '';
  pointsForm.claim_time = acc.scheduler.claim_time;
  pointsForm.poll_minutes = String(acc.scheduler.poll_minutes || 10);
  pointsForm.catchup_on_start = acc.scheduler.catchup_on_start;
  keepaliveForm.enabled = acc.keepalive.enabled;
  keepaliveForm.refreshSec = String(acc.keepalive.refresh_sec || 300);
  planForm.enabled = acc.power.restart_plan.enabled;
  planForm.mode = acc.power.restart_plan.mode;
  planForm.time = acc.power.restart_plan.time;
  planForm.weekday = String(acc.power.restart_plan.weekday || 0);
  formsHydrated = true;
}

function hydrateConfig(cfg: PublicAccountConfig): void {
  configForm.keepalive.enabled = cfg.keepalive.enabled;
  configForm.keepalive.mode = cfg.keepalive.mode;
  configForm.keepalive.refreshSec = String(cfg.keepalive.refreshSec);
  configForm.keepalive.relay = cfg.keepalive.relay;
  configForm.keepalive.relayPingSec = String(cfg.keepalive.relayPingSec);
  keepaliveForm.relay = cfg.keepalive.relay;
  keepaliveForm.relayPingSec = String(cfg.keepalive.relayPingSec);
  configForm.points.claim_time = cfg.points.claim_time;
  configForm.points.poll_minutes = String(cfg.points.poll_minutes);
  configForm.points.catchup_on_start = cfg.points.catchup_on_start;
  selectedInstance.value = cfg.instance_id || '';
}

async function loadAccount(initial = false): Promise<void> {
  if (!id.value) return;
  try {
    const res = await api.account(id.value);
    account.value = res.account;
    accounts.upsert(res.account);
    if (initial || !formsHydrated) hydrate(res.account);
    error.value = '';
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '加载账号失败';
    if (initial) account.value = null;
  }
}

async function loadConfig(): Promise<void> {
  try {
    const res = await api.config(id.value);
    config.value = res.config;
    settings.value = res.settings;
    hydrateConfig(res.config);
  } catch {
    /* 配置加载失败不阻断概览 */
  }
}

async function loadMetrics(): Promise<void> {
  try {
    const res = await api.metrics(id.value, metricsRange.value);
    metrics.value = res.metrics;
  } catch {
    metrics.value = null;
  }
}

async function loadLogs(): Promise<void> {
  tabLoading.value = 'logs';
  try {
    logs.value = await api.logs({ account: id.value, limit: 400, level: logLevel.value, search: logSearch.value });
  } catch (err) {
    toast.error('日志加载失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    tabLoading.value = '';
  }
}

async function refreshService(): Promise<void> {
  if (!account.value?.auth.ok) return;
  action.value = 'service';
  try {
    const res = await api.serviceStatus(id.value);
    service.value = res.service_status;
  } catch (err) {
    toast.error('服务状态查询失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function refreshAll(): Promise<void> {
  action.value = 'refresh';
  try {
    await Promise.all([loadAccount(true), loadConfig(), loadMetrics()]);
    if (activeTab.value === 'logs') await loadLogs();
    if (account.value?.auth.ok) service.value = (await api.serviceStatus(id.value).catch(() => null))?.service_status || service.value;
    toast.success('已刷新', '账号状态与配置已更新');
  } finally {
    action.value = '';
  }
}

async function setMetricsRange(range: '24h' | '7d'): Promise<void> {
  if (metricsRange.value === range) return;
  metricsRange.value = range;
  await loadMetrics();
}

function switchTab(tab: TabKey): void {
  void router.replace({ name: 'account', params: { id: id.value, tab } });
}

function openLogin(): void {
  loginForm.account = '';
  loginForm.password = '';
  loginForm.remember = true;
  loginError.value = '';
  loginOpen.value = true;
}

function openToken(): void {
  tokenForm.token = '';
  tokenError.value = '';
  tokenOpen.value = true;
}

async function submitLogin(): Promise<void> {
  loginError.value = '';
  if (!loginForm.account.trim() || !loginForm.password) {
    loginError.value = '账号和密码都要填';
    return;
  }
  action.value = 'login';
  try {
    const res = await api.login(id.value, loginForm.account.trim(), loginForm.password, loginForm.remember);
    account.value = res.account;
    accounts.upsert(res.account);
    loginOpen.value = false;
    await loadConfig();
    toast.success('登录成功', res.account.name);
  } catch (err) {
    loginError.value = err instanceof ApiError ? err.message : '登录失败';
  } finally {
    action.value = '';
  }
}

async function submitToken(): Promise<void> {
  tokenError.value = '';
  if (tokenForm.token.trim().length < 20) {
    tokenError.value = 'Token 太短，请粘贴完整 operationToken';
    return;
  }
  action.value = 'token';
  try {
    const res = await api.token(id.value, tokenForm.token.trim());
    account.value = res.account;
    accounts.upsert(res.account);
    tokenOpen.value = false;
    await loadConfig();
    toast.success('Token 已导入', res.account.auth.expires_text);
  } catch (err) {
    tokenError.value = err instanceof ApiError ? err.message : '导入失败';
  } finally {
    action.value = '';
  }
}

async function relogin(): Promise<void> {
  if (action.value) return;
  action.value = 'relogin';
  try {
    const res = await api.relogin(id.value);
    account.value = res.account;
    accounts.upsert(res.account);
    hydrate(res.account);
    toast.success('续期成功', res.auth.expires_text);
  } catch (err) {
    toast.error('续期失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function logout(): Promise<void> {
  if (action.value) return;
  action.value = 'logout';
  try {
    const res = await api.logout(id.value);
    account.value = res.account;
    accounts.upsert(res.account);
    hydrate(res.account);
    await loadConfig();
    toast.success('已退出登录', '本地凭据已清除');
  } catch (err) {
    toast.error('退出失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function setDefault(): Promise<void> {
  try {
    await api.setDefaultAccount(id.value);
    await loadAccount(true);
    await accounts.load(true);
    toast.success('默认账号已切换', account.value?.name);
  } catch (err) {
    toast.error('切换失败', err instanceof ApiError ? err.message : '请稍后重试');
  }
}

async function openDesktop(): Promise<void> {
  if (!account.value?.auth.ok || action.value) return;
  action.value = 'desktop';
  const tab = window.open('', '_blank');
  try {
    const res = await api.openDesktop(id.value);
    if (tab) tab.location.href = res.url;
    else window.location.href = res.url;
  } catch (err) {
    tab?.close();
    toast.error('打开云电脑失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function reconnect(): Promise<void> {
  if (action.value) return;
  action.value = 'reconnect';
  try {
    const res = await api.reconnect(id.value);
    if (res.ok) toast.success('保活已完成', `状态：${res.state}`);
    else toast.warning('保活未完成', res.error || res.state);
    await loadAccount(false);
  } catch (err) {
    toast.error('保活失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function toggleKeepalive(): Promise<void> {
  if (action.value) return;
  action.value = 'toggleKa';
  try {
    const res = await api.toggleKeepalive(id.value);
    account.value = res.account;
    accounts.upsert(res.account);
    keepaliveForm.enabled = res.enabled;
    configForm.keepalive.enabled = res.enabled;
    toast.success(res.enabled ? '保活已启用' : '保活已暂停', account.value.name);
  } catch (err) {
    toast.error('操作失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function saveMeta(): Promise<void> {
  if (!metaForm.name.trim()) {
    toast.error('保存失败', '账号名称不能为空');
    return;
  }
  saving.value = 'meta';
  try {
    const res = await api.patchAccount(id.value, { name: metaForm.name.trim(), enabled: metaForm.enabled });
    account.value = res.account;
    accounts.upsert(res.account);
    toast.success('账号信息已保存');
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function saveAuth(): Promise<void> {
  const days = Number(authForm.reloginDays);
  if (!Number.isFinite(days) || days < 1 || days > 365) {
    toast.error('保存失败', '提前天数应为 1-365');
    return;
  }
  saving.value = 'auth';
  try {
    const res = await api.patchConfig(id.value, {
      auth: { autoRelogin: authForm.autoRelogin, reloginDays: days, tokenFile: authForm.tokenFile.trim() },
    });
    config.value = res.config;
    account.value = res.account;
    accounts.upsert(res.account);
    hydrateConfig(res.config);
    toast.success('登录设置已保存');
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function savePoints(): Promise<void> {
  const poll = Number(pointsForm.poll_minutes);
  if (!Number.isFinite(poll) || poll < 2 || poll > 1440) {
    toast.error('保存失败', '轮询间隔应为 2-1440 分钟');
    return;
  }
  saving.value = 'points';
  try {
    const res = await api.patchConfig(id.value, {
      points: {
        claim_time: pointsForm.claim_time,
        poll_minutes: poll,
        catchup_on_start: pointsForm.catchup_on_start,
      },
    });
    config.value = res.config;
    account.value = res.account;
    accounts.upsert(res.account);
    hydrateConfig(res.config);
    toast.success('领取计划已保存', `每日 ${pointsForm.claim_time}`);
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function saveKeepalive(): Promise<void> {
  const refreshSec = Number(keepaliveForm.refreshSec);
  if (!Number.isFinite(refreshSec) || refreshSec < 60 || refreshSec > 86400) {
    toast.error('保存失败', '保活间隔应为 60-86400 秒');
    return;
  }
  const relayPingSec = Number(keepaliveForm.relayPingSec);
  if (!Number.isFinite(relayPingSec) || relayPingSec < 10 || relayPingSec > 600) {
    toast.error('保存失败', '中继心跳应为 10-600 秒');
    return;
  }
  saving.value = 'keepalive';
  try {
    const res = await api.patchConfig(id.value, {
      keepalive: { enabled: keepaliveForm.enabled, refreshSec, relay: keepaliveForm.relay, relayPingSec },
    });
    config.value = res.config;
    account.value = res.account;
    accounts.upsert(res.account);
    hydrateConfig(res.config);
    toast.success('保活设置已保存');
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function saveRuntimeConfig(): Promise<void> {
  const refreshSec = Number(configForm.keepalive.refreshSec);
  const poll = Number(configForm.points.poll_minutes);
  if (!Number.isFinite(refreshSec) || refreshSec < 60 || refreshSec > 86400) {
    toast.error('保存失败', '保活间隔应为 60-86400 秒');
    return;
  }
  if (!Number.isFinite(poll) || poll < 2 || poll > 1440) {
    toast.error('保存失败', '轮询间隔应为 2-1440 分钟');
    return;
  }
  saving.value = 'runtime';
  try {
    const res = await api.patchConfig(id.value, {
      keepalive: { enabled: configForm.keepalive.enabled, refreshSec },
      points: {
        claim_time: configForm.points.claim_time,
        poll_minutes: poll,
        catchup_on_start: configForm.points.catchup_on_start,
      },
    });
    config.value = res.config;
    account.value = res.account;
    accounts.upsert(res.account);
    hydrateConfig(res.config);
    toast.success('运行时配置已保存');
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function savePlan(): Promise<void> {
  saving.value = 'plan';
  try {
    const res = await api.patchConfig(id.value, {
      power: {
        restart_plan: {
          enabled: planForm.enabled,
          mode: planForm.mode === 'weekly' ? 'weekly' : 'daily',
          time: planForm.time,
          weekday: Number(planForm.weekday) || 0,
        },
      },
    });
    config.value = res.config;
    account.value = res.account;
    accounts.upsert(res.account);
    hydrateConfig(res.config);
    toast.success('电源计划已保存', res.account.power.restart_plan_text);
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function loadInstances(): Promise<void> {
  instancesError.value = '';
  action.value = 'instances';
  try {
    const res = await api.instances(id.value);
    instances.value = res.instances;
    if (!selectedInstance.value) {
      selectedInstance.value = config.value?.instance_id || res.instances[0]?.id || '';
    }
    toast.success('实例列表已加载', `${res.instances.length} 个实例`);
  } catch (err) {
    instancesError.value = err instanceof ApiError ? err.message : '读取实例失败';
    toast.error('读取实例失败', instancesError.value);
  } finally {
    action.value = '';
  }
}

async function saveInstance(): Promise<void> {
  saving.value = 'instance';
  try {
    await api.setInstance(id.value, selectedInstance.value);
    if (config.value) config.value.instance_id = selectedInstance.value;
    await loadAccount(false);
    toast.success('实例选择已保存', selectedInstance.value || '自动选择');
  } catch (err) {
    toast.error('保存失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    saving.value = '';
  }
}

async function refreshPoints(): Promise<void> {
  action.value = 'refreshPoints';
  try {
    const res = await api.refreshPoints(id.value);
    if (res.result.ok) toast.success('积分已刷新', `余额 ${fmtNumber(res.result.balance)}`);
    else toast.warning('刷新失败', res.result.error || '平台未返回余额');
    await loadAccount(false);
  } catch (err) {
    toast.error('刷新失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function claim(): Promise<void> {
  action.value = 'claim';
  try {
    const res = await api.claim(id.value);
    const status = res.result.status;
    if (status === 'claimed') toast.success('领取成功', `余额 ${fmtNumber(res.result.balance)}`);
    else if (status === 'already_claimed') toast.info('今日已领取', `余额 ${fmtNumber(res.result.balance)}`);
    else toast.warning('领取未完成', res.result.error || status || '平台未返回状态');
    await Promise.all([loadAccount(false), loadMetrics()]);
  } catch (err) {
    toast.error('领取失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function loadDayTask(): Promise<void> {
  action.value = 'daytask';
  try {
    const res = await api.dayTask(id.value);
    diagnosticText.value = pretty(res.data);
  } catch (err) {
    diagnosticText.value = err instanceof ApiError ? err.message : '查询失败';
  } finally {
    action.value = '';
  }
}

async function loadProbe(): Promise<void> {
  action.value = 'probe';
  try {
    const res = await api.probe(id.value);
    diagnosticText.value = pretty(res.results);
  } catch (err) {
    diagnosticText.value = err instanceof ApiError ? err.message : '探测失败';
  } finally {
    action.value = '';
  }
}

async function claimDaily(): Promise<void> {
  action.value = 'claimDaily';
  try {
    const res = await api.claimDaily(id.value);
    diagnosticText.value = pretty(res.result);
    toast.info('API 直领已返回', '请查看诊断输出');
    await Promise.all([loadAccount(false), loadMetrics()]);
  } catch (err) {
    diagnosticText.value = err instanceof ApiError ? err.message : '直领失败';
  } finally {
    action.value = '';
  }
}

async function doRestart(): Promise<void> {
  action.value = 'restart';
  try {
    const res = await api.powerRestart(id.value);
    restartOpen.value = false;
    account.value = res.account;
    accounts.upsert(res.account);
    toast.success('重启已下发', res.result.via);
  } catch (err) {
    toast.error('重启失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function doRebuild(): Promise<void> {
  action.value = 'rebuild';
  try {
    const res = await api.powerRebuild(id.value);
    rebuildOpen.value = false;
    account.value = res.account;
    accounts.upsert(res.account);
    toast.success('重置已下发', '约 2 分钟完成');
  } catch (err) {
    toast.error('重置失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function cancelQueue(): Promise<void> {
  if (action.value) return;
  action.value = 'cancel';
  try {
    const res = await api.powerCancel(id.value);
    account.value = res.account;
    accounts.upsert(res.account);
    toast.success('取消排队已下发', res.result.via);
  } catch (err) {
    toast.error('操作失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

async function doDelete(): Promise<void> {
  action.value = 'delete';
  try {
    await api.deleteAccount(id.value);
    accounts.remove(id.value);
    deleteOpen.value = false;
    toast.success('账号已删除', '数据目录已移除');
    await router.replace('/');
  } catch (err) {
    toast.error('删除失败', err instanceof ApiError ? err.message : '请稍后重试');
  } finally {
    action.value = '';
  }
}

watch(activeTab, (tab) => {
  if (tab === 'logs') void loadLogs();
  if (tab === 'points' || tab === 'overview') void loadMetrics();
  if ((tab === 'overview' || tab === 'keepalive' || tab === 'power') && account.value?.auth.ok) void refreshService();
});

watch(id, async () => {
  formsHydrated = false;
  account.value = null;
  config.value = null;
  metrics.value = null;
  logs.value = [];
  service.value = null;
  instances.value = [];
  loading.value = true;
  await Promise.all([loadAccount(true), loadConfig()]);
  await loadMetrics();
  loading.value = false;
});

onMounted(async () => {
  loading.value = true;
  await Promise.all([loadAccount(true), loadConfig()]);
  await loadMetrics();
  if (activeTab.value === 'logs') await loadLogs();
  if (account.value?.auth.ok) void refreshService();
  loading.value = false;
  pollTimer = window.setInterval(() => {
    void loadAccount(false).catch(() => {});
  }, 5000);
  logTimer = window.setInterval(() => {
    if (logAuto.value && activeTab.value === 'logs') void loadLogs();
  }, 8000);
});

onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer);
  if (logTimer) window.clearInterval(logTimer);
});
</script>
