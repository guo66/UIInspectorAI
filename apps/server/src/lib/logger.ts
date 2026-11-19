import pino from 'pino';
import { config } from '../config.js';

const isTest = config.env === 'test';

export const logger = pino({
  level: isTest ? 'silent' : config.isDev ? 'debug' : 'info',
  transport: config.isDev && !isTest
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:HH:MM:ss.l',
          ignore: 'pid,hostname',
          singleLine: false,
        },
      }
    : undefined,
});

export type Logger = typeof logger;
