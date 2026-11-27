import { buildApp } from './app.js';
import { assertStartupSafety, config, ensureDirs } from './config.js';
import { closeDb, getDb } from './db/index.js';
import { getExtensionToken } from './lib/extensionAuth.js';
import { logger } from './lib/logger.js';
import { shutdownInspector } from './modules/inspector/runner.js';
import { failInterruptedInspections } from './repositories/inspections.js';

async function main(): Promise<void> {
  ensureDirs();
  assertStartupSafety(logger);

  // 提前建立连接，建表失败时启动即暴露
  getDb();

  const interrupted = failInterruptedInspections();
  if (interrupted > 0) logger.warn({ count: interrupted }, '上次进程遗留的巡检任务已标记失败');

  const app = await buildApp();
  await app.listen({ port: config.port, host: config.host });

  logger.info(
    {
      url: `http://${config.host}:${config.port}`,
      env: config.env,
      aiProvider: config.ai.provider,
      aiEnabled: config.ai.enabled,
      allowedHosts: config.allowedHosts,
    },
    'UI Inspector AI 服务已启动',
  );

  if (config.extension.enabled) {
    const token = getExtensionToken();
    logger.info(
      {
        tokenFile: `${config.dataDir}/extension-token`,
        token: config.env === 'production' ? '***' : token,
      },
      '浏览器插件通道已启用（把 token 填入扩展设置）',
    );
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, '正在关闭服务...');
    try {
      await app.close();
      await shutdownInspector();
      closeDb();
      logger.info({}, '服务已安全退出');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, '关闭过程出错');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // 兜底：避免未捕获异常导致进程静默退出
  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, '未处理的 Promise 拒绝');
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, '未捕获异常，进程退出');
    process.exit(1);
  });
}

main().catch((err) => {
  logger.error({ err }, '服务启动失败');
  process.exit(1);
});
