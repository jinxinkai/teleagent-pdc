import http from 'node:http';
import { env, readPackageVersion } from './env';
import { Logger } from './logger';
import { SettingsService } from './settings';
import { SysMon } from './platform/sysmon';
import { MetricsService } from './metrics';
import { Notifier } from './platform/notify';
import { TaskQueue } from './store/lock';
import { PanelAuth } from './panel/auth';
import { AccountManager } from './accounts/manager';
import { createApp } from './app';
import { ensureDirSync } from './store/atomic';
import { dataPaths } from './store/paths';

async function main(): Promise<void> {
  ensureDirSync(env.dataDir);
  ensureDirSync(dataPaths.logsDir);
  ensureDirSync(dataPaths.systemMetricsDir);
  ensureDirSync(dataPaths.accountsDir);

  const logger = new Logger(env.offline);
  const settings = new SettingsService(logger);
  await settings.init();

  const sysmon = new SysMon();
  const metrics = new MetricsService(sysmon);
  const notifier = new Notifier(() => settings.notify(), logger);
  const queue = new TaskQueue(settings.get().task_concurrency || env.taskConcurrency);
  const panelAuth = new PanelAuth(
    {
      configHash: settings.get().panel.pass_hash,
      legacyHash: settings.getLegacyPanelHash(),
      log: logger,
    },
    logger,
  );
  if (!panelAuth.enabled) {
    logger.warn('PanelAuth', '未设置面板密码：面板当前开放访问。请在 .env 设置 TA_PANEL_PASSWORD（或 TA_PANEL_PASSWORD_HASH）后重启');
  }

  const manager = new AccountManager({ settings, log: logger, notifier, queue, metrics });
  await manager.init();

  const services = {
    settings,
    logger,
    metrics,
    sysmon,
    notifier,
    queue,
    manager,
    panelAuth,
    version: readPackageVersion(),
    startedAt: Date.now(),
    offline: env.offline,
  };
  const app = createApp(services);
  const server = http.createServer(app.callback());
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.port, env.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  logger.info(
    'Server',
    `TeleAgent PDC v${services.version} 已启动：http://${env.host === '0.0.0.0' ? '127.0.0.1' : env.host}:${env.port}` +
      `（账号 ${manager.count()}，面板鉴权 ${panelAuth.enabled ? '开启' : '关闭'}${env.offline ? '，TA_OFFLINE=1' : ''}）`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Server', `收到 ${signal}，正在退出…`);
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await manager.disposeAll();
    sysmon.dispose();
    metrics.dispose();
    logger.dispose();
    clearTimeout(force);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('Process', `未处理的 Promise 拒绝：${reason instanceof Error ? reason.message : String(reason)}`);
  });
}

main().catch((error) => {
  console.error(`[fatal] ${(error as Error).stack || error}`);
  process.exit(1);
});
