import type { z } from 'zod';
import type {
  ConsoleEntrySchema,
  ApiResponseSampleSchema,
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
  VisualBaselineDtoSchema,
} from './schema.js';
import type {
  ApiExpectation,
  ApiExpectations,
  ApiExpectedField,
  InteractionConfig,
  InteractionStep,
  VisualConfig,
} from './enhancement.js';

export type RouteConfig = z.infer<typeof RouteSchema>;
export type LoginConfig = z.infer<typeof LoginConfigSchema>;
export type VisualBaselineDto = z.infer<typeof VisualBaselineDtoSchema>;
/** req#1 增强配置类型（与 enhancement.ts 中的定义同一份） */
export type {
  ApiExpectation,
  ApiExpectations,
  ApiExpectedField,
  InteractionConfig,
  InteractionStep,
  VisualConfig,
};
export type ConsoleEntry = z.infer<typeof ConsoleEntrySchema>;
export type NetworkEntry = z.infer<typeof NetworkEntrySchema>;
export type ApiResponseSample = z.infer<typeof ApiResponseSampleSchema>;
export type DomSummary = z.infer<typeof DomSummarySchema>;
export type ProjectDto = z.infer<typeof ProjectDtoSchema>;
export type InspectionDto = z.infer<typeof InspectionDtoSchema>;
export type InspectionProgress = z.infer<typeof InspectionProgressSchema>;
export type PageResultDto = z.infer<typeof PageResultDtoSchema>;
export type IssueDto = z.infer<typeof IssueDtoSchema>;
export type DiagnosisDto = z.infer<typeof DiagnosisDtoSchema>;
export type OverviewStats = z.infer<typeof OverviewStatsSchema>;
