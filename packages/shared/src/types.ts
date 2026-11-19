import type { z } from 'zod';
import type {
  ConsoleEntrySchema,
  DiagnosisDtoSchema,
  DomSummarySchema,
  InspectionDtoSchema,
  InspectionProgressSchema,
  IssueDtoSchema,
  LoginConfigSchema,
  NetworkEntrySchema,
  OverviewStatsSchema,
  PageResultDtoSchema,
  ProjectDtoSchema,
  RouteSchema,
} from './schema.js';

export type RouteConfig = z.infer<typeof RouteSchema>;
export type LoginConfig = z.infer<typeof LoginConfigSchema>;
export type ConsoleEntry = z.infer<typeof ConsoleEntrySchema>;
export type NetworkEntry = z.infer<typeof NetworkEntrySchema>;
export type DomSummary = z.infer<typeof DomSummarySchema>;
export type ProjectDto = z.infer<typeof ProjectDtoSchema>;
export type InspectionDto = z.infer<typeof InspectionDtoSchema>;
export type InspectionProgress = z.infer<typeof InspectionProgressSchema>;
export type PageResultDto = z.infer<typeof PageResultDtoSchema>;
export type IssueDto = z.infer<typeof IssueDtoSchema>;
export type DiagnosisDto = z.infer<typeof DiagnosisDtoSchema>;
export type OverviewStats = z.infer<typeof OverviewStatsSchema>;
