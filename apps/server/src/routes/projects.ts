import type { FastifyPluginAsync } from 'fastify';
import { ProjectCreateSchema, ProjectUpdateSchema } from '@uiai/shared';
import { ok } from '../lib/http.js';
import { parseId, parseWith } from '../lib/validate.js';
import {
  createProject,
  deleteProject,
  getProjectOrThrow,
  listProjects,
  updateProject,
} from '../repositories/projects.js';

export const projectsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/projects', async () => ok(listProjects()));

  app.post('/projects', async (request, reply) => {
    const body = parseWith(ProjectCreateSchema, request.body);
    const project = createProject(body);
    return reply.code(201).send(ok(project));
  });

  app.get('/projects/:id', async (request) => {
    const { id } = request.params as { id: string };
    return ok(getProjectOrThrow(parseId(id)));
  });

  app.put('/projects/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseWith(ProjectUpdateSchema, request.body);
    return ok(updateProject(parseId(id), body));
  });

  app.delete('/projects/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteProject(parseId(id));
    return reply.code(204).send();
  });
};
