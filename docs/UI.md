# UI 设计说明

参考 [Calendly Style Reference](https://styles.refero.design/style/9946887b-ffa9-4276-af81-ae6352795afb)：深海军蓝墨色、冷调云灰画布、白色产品卡片、单一信号蓝主操作、克制的 1px 分隔线、蓝调阴影。

## 1. 设计令牌

| Token | 值 | 用途 |
| --- | --- | --- |
| Ink Navy | `#0b3558` | 标题、正文、深色底、图标 |
| Signal Blue | `#006bff` | 主按钮、链接、选中态 |
| Slate Gray | `#476788` | 次要文字、说明 |
| Mist Gray | `#a6bbd1` | 占位符、弱化信息 |
| Cloud | `#f8f9fb` | 页面画布 |
| Paper | `#ffffff` | 卡片、弹窗 |
| Pebble | `#f0f3f8` | 输入底、hover、badge |
| Hairline | `#d4e0ed` | 边框、分隔线 |
| Cobalt | `#004eba` | 蓝字、hover 深色 |
| Coral Magenta | `#e55cff` | 装饰渐变（登录页、积分卡） |
| Sky Cyan | `#0099ff` | 装饰渐变、图表第二色 |

语义色（补充）：成功 `#14804a` / 警告 `#a15c00` / 危险 `#c0362c`。

字体：Manrope（`@fontsource/manrope` 400/500/600/700），中文回退 `PingFang SC` / `Microsoft YaHei` / `Noto Sans SC`。

圆角：面板 24px、卡片 16px、按钮/输入 8px、badge 全圆角。
阴影：`shadow-card` 轻、`shadow-panel` 弹窗/浮层。
布局：页面最大 1200px，水平 padding 16/24/32；区块间距 32-48px；卡片 padding 20-24px。

## 2. 页面结构

```
LoginView
  └─ 左侧深色品牌区（渐变 blob + 4 个能力卡）
  └─ 右侧登录卡（面板鉴权关闭时显示“开放访问”提示）

AppShell
  ├─ Topbar 64px：品牌 / 总览 / 设置 / 账号切换 / 添加 / 用户菜单
  ├─ <main class="page"> 内容
  └─ 页脚：版本、在线状态、TA_OFFLINE

OverviewView
  ├─ 离线提示
  ├─ 标题 + 刷新 / 添加
  ├─ 4 个 StatCard：云主机 / 保活中 / 需处理 / 今日积分
  ├─ 云主机卡片网格（AccountCard）+ 虚线添加卡
  └─ 右侧运行日志面板（全部 / 警告 / 错误，6 秒刷新）

AccountView
  ├─ 返回 / 账号头（头像、名称、默认、运行状态、刷新、打开云电脑）
  ├─ 4 个 StatCard：积分 / 登录剩余 / 保活 / 实例
  ├─ 6 tabs：总览 / 积分 / 保活 / 电源 / 配置 / 日志
  ├─ 总览：登录凭据、保活（含休眠判读 / 云端会话）、实例与服务（含桌面连接票）、电源计划、云电脑画面缩略图、趋势、最近领取
  ├─ 积分：深色余额卡、领取计划、余额趋势、领取记录、接口诊断
  ├─ 保活：控制开关、统计、云端中继（relay/relayPingSec）、实例选择、趋势、服务状态
  ├─ 电源：定时计划、平台重启/重置/取消、服务状态
  ├─ 配置：账号信息、自动续期、运行时配置、登录操作、危险删除
  └─ 日志：级别/搜索/自动刷新 + LogList

SettingsView：通知（企业微信 / 钉钉含加签·关键词 / 飞书）、部署信息、新账号默认参数
```

## 3. 组件

| 组件 | 说明 |
| --- | --- |
| `BaseButton` | primary / secondary / ghost / danger / soft-danger，支持 loading/block/icon |
| `BaseInput` | label、hint、error、prefix/suffix、password 可见切换（登录页） |
| `BaseSelect` / `BaseToggle` | 原生可访问控件，统一 focus ring |
| `BaseModal` | Teleport、遮罩、Esc 关闭、body 滚动锁、移动端底部弹出 |
| `ConfirmDialog` | 危险操作二次确认，可要求输入 `RESET` 或账号名 |
| `StatusPill` | neutral / blue / success / warning / danger + dot |
| `StatCard` | 12px 大写标签、26px 数值、可选图标槽 |
| `AccountCard` | 云电脑缩略图（有上传时显示）、实例状态与桌面连接票分开显示、实例 ID、保活/换票/自愈、默认星标、打开云电脑/保活/详情 |
| `AccountSwitcher` | 顶栏账号快速切换、默认标记、运行状态点 |
| `EChart` | ECharts core 按需注册，ResizeObserver 自适应 |
| `LogList` | 级别色块、时间、来源、账号、脱敏 message |
| `ToastHost` | 右上角操作反馈，4.2s 自动消失，错误 6.5s |

## 4. 交互约定

- 所有破坏性操作（删除账号、重置实例）必须二次确认；重置要求输入 `RESET`。
- 所有异步按钮显示 loading，避免重复提交；后端另有 SingleFlight 兜底。
- 账号详情每 5 秒轮询摘要；日志 tab 每 8 秒自动刷新；首页日志面板 6 秒刷新。
- 缩略图随摘要中的 `desktop_thumbnail_at` 变化自动换图；`desktop-session` 未运行或关闭上传时显示占位说明。
- 表单只在首次加载/保存后 hydrate，轮询不会覆盖用户正在编辑的输入。
- 离线模式显示黄色提示条，平台操作按钮仍可点但会返回明确错误，方便发现 UI 问题。
- 空状态给出下一步动作（添加账号、刷新、去登录）。
- 移动端：顶栏收敛为汉堡菜单；账号卡片单列；详情 tab 横向滚动；弹窗底部弹出。

## 5. 可访问性

- 所有输入有关联 `<label>`；图标按钮有 `title`/`aria-label`。
- 开关使用 `role="switch"` + `aria-checked`。
- 颜色对比：Ink Navy 在 Paper/Cloud 上满足正文对比；Signal Blue 仅用于主操作/链接。
- 焦点环统一 2px Signal Blue；弹窗 Esc 关闭；表单错误文字在输入下方。
- 不使用颜色作为唯一信息：状态同时有文字标签与圆点。

## 6. 响应式断点

Tailwind 默认：`sm 640`、`md 768`、`lg 1024`、`xl 1280`。
- 顶栏：`md` 以下隐藏主导航，显示汉堡。
- 总览：`md` 2 列、`xl` 3 列账号卡。
- 详情：`lg` 双列信息卡；移动端单列。
- 图表：容器宽度 100%，固定高度 240-260px。
