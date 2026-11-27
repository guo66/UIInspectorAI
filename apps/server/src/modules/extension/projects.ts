import type { ProjectDto } from '@uiai/shared';
import { listProjects } from '../../repositories/projects.js';

/** 按页面 origin 匹配项目；插件单页与全量入口共用 */
export function findProjectByOrigin(url: string): ProjectDto | null {
  const origin = new URL(url).origin;
  return (
    listProjects().find((project) => {
      try {
        return new URL(project.baseUrl).origin === origin;
      } catch {
        return false;
      }
    }) ?? null
  );
}
