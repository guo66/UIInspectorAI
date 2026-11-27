import type {
  ApiExpectation,
  ApiResponseSample,
  ConsoleEntry,
  DomSummary,
  InteractionLog,
  NetworkEntry,
  OverlapCandidate,
  RawIssue,
  VisualConfig,
  VisualDiffSummary,
} from '@uiai/shared';

export type { OverlapCandidate };


/** 规则输入：只依赖采集产物，不依赖浏览器与数据库，便于单测 */
export interface RuleContext {
  url: string;
  routeName: string | null;
  viewport: { width: number; height: number };
  loadMs: number;
  domSummary: DomSummary;
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  overlaps: OverlapCandidate[];
  /** 视觉比对测量结果（采集阶段产出）；未比对时为 null/undefined */
  visualDiff?: VisualDiffSummary | null;
  /** 项目视觉配置；缺省按共享默认值判定 */
  visualConfig?: VisualConfig;
  /** XHR/fetch 响应样本（采集阶段产出）；缺省视为无接口样本 */
  apiResponses?: ApiResponseSample[];
  /** 项目配置的接口结构期望；缺省视为空数组（只做通用结构检查） */
  apiExpectations?: ApiExpectation[];
  /** 交互步骤执行记录（采集阶段产出）；缺省视为未执行交互 */
  interactions?: InteractionLog;
}

export interface Rule {
  id: string;
  name: string;
  /** 同步纯函数：异常由执行器隔离，单条规则抛错不影响其他规则 */
  detect(ctx: RuleContext): RawIssue[];
}

/** 判定阈值集中管理，便于后续调优与单测 */
export const THRESHOLDS = {
  /** 白屏：正文长度与可见块数量上限 */
  blankBodyTextLen: 50,
  blankVisibleBlocks: 3,
  /** 水平溢出容差（px） */
  overflowTolerance: 2,
  /** 水平溢出达到该值判为高危 */
  overflowHighPx: 200,
  /** 主内容区最小高度 / 最小视口宽度占比 */
  mainAreaMinHeight: 120,
  mainAreaMinWidthRatio: 0.3,
  /** 元素超出视口的容差 */
  outOfViewportTolerance: 1,
  /** 单类异常最大上报条数 */
  maxPerRule: 3,
} as const;
