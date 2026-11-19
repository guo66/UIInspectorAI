import type { FastifyPluginAsync } from 'fastify';
import { ok } from '../lib/http.js';
import { getOverviewStats } from '../repositories/stats.js';

export const statsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/stats/overview', async () => ok(getOverviewStats()));
};
