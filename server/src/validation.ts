import { z } from 'zod';

export const claimTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:MM');

export const restartPlanSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(['daily', 'weekly']).default('daily'),
  time: claimTimeSchema.default('04:30'),
  weekday: z.coerce.number().int().min(0).max(6).default(0),
});

export const notifySchema = z.object({
  enabled: z.boolean().default(false),
  wecomWebhook: z.string().trim().max(2048).default(''),
  dingtalkWebhook: z.string().trim().max(2048).default(''),
  dingtalkSecret: z.string().trim().max(256).default(''),
  dingtalkKeyword: z.string().trim().max(64).default(''),
  feishuWebhook: z.string().trim().max(2048).default(''),
  cooldownMin: z.coerce.number().int().min(1).max(1440).default(30),
});

export const networkSchema = z.object({
  timeoutSec: z.coerce.number().int().min(5).max(120).default(20),
  retries: z.coerce.number().int().min(0).max(5).default(2),
  retryDelayMs: z.coerce.number().int().min(200).max(15000).default(1000),
});

export const defaultsSchema = z.object({
  keepalive: z.object({
    enabled: z.boolean().default(true),
    refreshSec: z.coerce.number().int().min(60).max(86400).default(300),
    relay: z.boolean().default(true),
    relayPingSec: z.coerce.number().int().min(10).max(600).default(30),
  }),
  points: z.object({
    claim_time: claimTimeSchema.default('08:05'),
    catchup_on_start: z.boolean().default(true),
    poll_minutes: z.coerce.number().int().min(2).max(1440).default(10),
  }),
  auth: z.object({
    autoRelogin: z.boolean().default(true),
    reloginDays: z.coerce.number().int().min(1).max(365).default(7),
  }),
  power: z.object({
    restart_plan: restartPlanSchema,
  }),
});

export const appSettingsSchema = z.object({
  version: z.literal(1).default(1),
  panel: z.object({
    pass_hash: z.string().trim().default(''),
  }),
  notify: notifySchema,
  network: networkSchema.default({ timeoutSec: 20, retries: 2, retryDelayMs: 1000 }),
  defaults: defaultsSchema,
  api_base: z.string().trim().url().default('https://agent.teleai.com.cn/superCowork/sapi'),
  task_concurrency: z.coerce.number().int().min(1).max(8).default(2),
  default_account_id: z.string().nullable().default(null),
});

export const settingsPatchSchema = z.object({
  notify: notifySchema.partial().optional(),
  network: networkSchema.partial().optional(),
  defaults: defaultsSchema.deepPartial().optional(),
  default_account_id: z.string().nullable().optional(),
});

export const accountConfigSchema = z.object({
  auth: z.object({
    account: z.string().trim().max(128).default(''),
    passwordEnc: z.string().max(4096).default(''),
    autoRelogin: z.boolean().default(true),
    reloginDays: z.coerce.number().int().min(1).max(365).default(7),
    tokenFile: z.string().trim().max(1024).default(''),
  }),
  keepalive: z.object({
    enabled: z.boolean().default(true),
    mode: z.enum(['ticket', 'claim']).default('ticket'),
    refreshSec: z.coerce.number().int().min(60).max(86400).default(300),
    relay: z.boolean().default(true),
    relayPingSec: z.coerce.number().int().min(10).max(600).default(30),
  }),
  points: z.object({
    claim_time: claimTimeSchema.default('08:05'),
    catchup_on_start: z.boolean().default(true),
    poll_minutes: z.coerce.number().int().min(2).max(1440).default(10),
  }),
  power: z.object({
    restart_plan: restartPlanSchema,
  }),
  instance_id: z.string().trim().max(128).default(''),
});

export const accountConfigPatchSchema = z.object({
  auth: z
    .object({
      autoRelogin: z.boolean().optional(),
      reloginDays: z.coerce.number().int().min(1).max(365).optional(),
      tokenFile: z.string().trim().max(1024).optional(),
    })
    .optional(),
  keepalive: z
    .object({
      enabled: z.boolean().optional(),
      refreshSec: z.coerce.number().int().min(60).max(86400).optional(),
      relay: z.boolean().optional(),
      relayPingSec: z.coerce.number().int().min(10).max(600).optional(),
    })
    .optional(),
  points: z
    .object({
      claim_time: claimTimeSchema.optional(),
      catchup_on_start: z.boolean().optional(),
      poll_minutes: z.coerce.number().int().min(2).max(1440).optional(),
    })
    .optional(),
  power: z
    .object({
      restart_plan: restartPlanSchema.optional(),
    })
    .optional(),
  instance_id: z.string().trim().max(128).optional(),
});

export const loginSchema = z.object({
  account: z.string().trim().min(1, '账号不能为空').max(128),
  password: z.string().min(1, '密码不能为空').max(256),
  remember: z.boolean().optional().default(true),
});

export const createAccountSchema = loginSchema.extend({
  name: z.string().trim().max(40).optional(),
  account: z.string().trim().min(1, '账号不能为空').max(128),
  enabled: z.boolean().optional().default(true),
});

export const patchAccountSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  enabled: z.boolean().optional(),
  default: z.boolean().optional(),
});

export const tokenImportSchema = z.object({
  token: z.string().trim().min(20, 'Token 太短').max(8192),
});

export const desktopThumbnailSchema = z.object({
  image: z.string().min(256).max(900_000),
});

export const panelLoginSchema = z.object({
  user: z.string().max(128).optional().default(''),
  password: z.string().max(256).optional().default(''),
});

export type AppSettingsInput = z.input<typeof appSettingsSchema>;
export type AppSettingsParsed = z.output<typeof appSettingsSchema>;
export type SettingsPatch = z.input<typeof settingsPatchSchema>;
export type AccountConfigPatch = z.input<typeof accountConfigPatchSchema>;
