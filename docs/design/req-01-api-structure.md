# 接口响应结构异常设计（R11）

状态：已确认，待开发实施
适用需求：req#1；总体方案见 [req-01-inspection-enhancement.md](req-01-inspection-enhancement.md)
编写：架构师；最后更新：2026-11-23

## 1 目标与边界

在采集层补全 XHR/fetch 响应体信息，规则层校验四类确定性异常：

1. JSON 声明为 JSON 但无法解析；
2. 2xx 空响应体；
3. XHR/fetch 返回 HTML（典型为会话失效跳回登录页或网关错误页）；
4. 配置化的必需字段缺失或类型不符。

不校验业务语义（金额、状态枚举等），不做接口契约推断，不读取跨域响应体。命中即高危，并与白屏规则联动给出“接口结构异常导致页面不可用”的定位。

## 2 采集扩展

修改 `apps/server/src/modules/inspector/collector.ts`，仅对 `resourceType` 为 `xhr`/`fetch` 的响应读体：

| 项 | 规则 |
| --- | --- |
| 读取时机 | `response` 事件内异步读取，进入待结算队列；页面采集阶段用 `await settleApiBodies({timeoutMs:2000})` 统一结算 |
| 大小上限 | 256KB；超过则 `truncated=true`，只保留前 256KB，不参与 JSON 解析与字段断言 |
| 保留内容 | 内存中保留完整 body 供规则消费；落库只保留 ≤512 字符预览（经 `redact` 脱敏） |
| 排除 | `document`/`script`/`image`/`font`/`stylesheet` 等资源；`status=204/304`；`requestfailed`（由 R8 负责） |
| 跨域 | **无 origin 判据**：读体成功即 `unreadable=false`，只有读体抛错/超时置 `unreadable=true` 并跳过该条。跨域 `mode:'no-cors'` 的 opaque 响应读到**空 Buffer**、`content-type` 为**空字符串**，若被 `urlContains` 期望命中会误判 A2（并连带 A4）；未配置期望时因 content-type 为空不触发。触发条件与实际行为见 §9-5 |
| 协议 | 只处理 http/https |

`NetworkEntry` 追加可选字段（向后兼容，旧数据缺省）：

```ts
{
  contentType?: string;   // 响应 content-type 原始值（截断 120 字符）
  bodyLen?: number;       // 响应体字节数
  bodyPreview?: string;   // ≤512 字符，已脱敏
  bodyTruncated?: boolean;
}
```

规则上下文追加 `apiResponses: ApiResponseSample[]`：

```ts
interface ApiResponseSample {
  url: string;
  method: string;
  status: number;
  contentType: string;
  bodyText: string;       // 最大 256KB
  bodyBytes: number;
  truncated: boolean;
  unreadable: boolean;
  ts: number;             // 响应完成时间，用于与交互步骤对齐
}
```

## 3 判定矩阵

实现位置：`apps/server/src/modules/rules/apiStructure.ts`，输入 `apiResponses`、`api_expectations`、`domSummary`。

| 编号 | 条件 | 缺陷 | 严重度 |
| --- | --- | --- | --- |
| A1 | `status` 为 2xx 且 content-type 含 `json` 或 body 去空白后以 `{`/`[` 开头，且 `JSON.parse` 失败，且未截断 | 接口返回非法 JSON | high |
| A2 | `status` 为 2xx，`bodyBytes === 0`，content-type 含 `json` 或期望匹配该 URL | 接口空响应体 | high |
| A3 | content-type 含 `text/html`，或 body 去空白后以 `<!doctype`/`<html` 开头，且 `status` 为 2xx | 接口返回 HTML（疑似会话失效） | high |
| A4 | `status` 为 2xx 且命中某条期望，按 `requiredFields` 逐项取值后类型不符或缺失 | 接口结构不符合期望 | 期望配置的 `severity`，默认 high |

补充约束：

1. A1 只对声明或看起来是 JSON 的响应生效，避免把纯文本接口误判；`truncated=true` 时不判定 A1/A4。
2. A2 只对 2xx 生效；204 不参与；期望匹配优先于 content-type 判断。
3. A3 对 3xx/4xx 的 HTML 响应不报（重定向与错误页由 R8 覆盖），仅报 2xx 出现 HTML 的情况；跨域不可读不报。
4. A4 的路径解析：`a.b.c` 以 `.` 分割；数字段视为数组下标；空数组取值允许 `length`。类型映射：`string`/`number`/`boolean`/`object`（非 null 非数组）/`array`。数字段遇到非数组、对象缺失键均判不符。
5. 同一 URL + 同一判定编号在一次巡检中只报一条；同一 URL 命中多条时合并为一条缺陷，`evidence.violations` 列出全部编号（例如同时空响应体与字段不符只报一次）。
6. 单页上报条数 ≤3：R11 只在 2xx 上判定（非 2xx 归 R8），因此不存在“非 2xx 优先”的排序；取序为命中期望者优先，其余按接口首次出现顺序。

## 4 与既有规则的关系

| 既有规则 | 关系 |
| --- | --- |
| R8 网络异常 | R8 负责非 2xx/3xx 与连接失败；R11 负责 2xx 的响应内容问题，两者 URL 重叠时各报其职责范围，不互相抑制 |
| R7 Console 错误 | 页面因 JSON 解析失败抛出 `TypeError` 时，R7 与 R11 同时命中属预期：R7 记录前端报错，R11 定位接口结构根因 |
| R1 白屏 | 联动：若同页 `bodyTextLen < 50` 且 `visibleBlockCount <= 3`，R11 描述追加“页面主体为空，该接口结构异常可能导致页面不可用”，`evidence.blankLinked=true`，严重度保持 high |
| R9 视觉变化 | R11 不抑制 R9；R9 仅被布局类静态规则抑制 |

## 5 输出与证据

```json
{
  "ruleId": "R11_api_structure",
  "type": "api-structure",
  "severity": "high",
  "title": "接口响应结构异常：/api/orders",
  "description": "接口 /api/orders 返回 200 但 data 字段为 null，期望 data.items 为数组；页面主体为空，可能导致页面不可用",
  "evidence": {
    "kind": "api-structure",
    "url": "http://127.0.0.1:4000/api/orders",
    "method": "GET",
    "status": 200,
    "contentType": "application/json",
    "bodyBytes": 24,
    "bodyPreview": "{\"data\":null}",
    "violations": ["A4"],
    "expectation": "订单列表",
    "mismatches": [{ "path": "data.items", "expected": "array", "actual": "missing" }],
    "blankLinked": true
  }
}
```

`selector` 留空；`bbox` 不填（接口异常不绑定元素）。命中期望且页面无白屏时，描述只包含接口与字段差异。

## 6 配置与示例

```json
[
  {
    "name": "订单列表",
    "urlContains": "/api/orders",
    "method": "GET",
    "requiredFields": [
      { "path": "data.items", "type": "array" },
      { "path": "data.total", "type": "number" }
    ],
    "severity": "high"
  },
  { "name": "报表", "urlContains": "/api/report", "requiredFields": [{ "path": "total", "type": "number" }] }
]
```

`urlContains` 为 URL 子串匹配（大小写敏感、不做正则）；未配置期望的接口仍执行 A1~A3 通用检查。

## 7 失败路径

| 情况 | 处理 |
| --- | --- |
| 响应体读取超时或抛错 | `unreadable=true`，跳过该条，不报缺陷 |
| 跨域 `no-cors` opaque 且被 `urlContains` 期望命中 | 读体返回**空 Buffer**、`content-type` 为**空字符串** → `unreadable=false`、`bodyBytes=0`，误判 A2（并连带 A4 字段缺失）。属已知限制（§9-5），修复前该组合不得计入“跨域不误报”的通过范围 |
| 响应体超过 256KB | `truncated=true`，跳过 A1/A4，A2/A3 依据字节数与 content-type 判定 |
| 期望配置引用了不存在的 URL | 无命中即无缺陷；配置校验不做运行期可达性检查 |
| 页面跳转导致请求中断 | 该请求由 `requestfailed` 处理，不进入 R11 |
| 非 JSON 文本接口（如 CSV/纯文本） | 不命中 A1/A2（除非期望声明），可能命中 A3 仅当返回 HTML |

## 8 靶站与验收

靶站新增页面与接口（`seed/mock-site/server.mjs`）：

| 路径 | 行为 | 覆盖判定 |
| --- | --- | --- |
| `/api-broken` | 页面请求 `/api/orders-v2` 得到 `{"data":null}` 后读取 `data.items` 抛错，主内容区为空 | A4 + 白屏联动 |
| `/api-orders-v2` | 返回 `200 application/json` `{"data":null}` | A4 |
| `/api-invalid-json` | 返回 `200 application/json` 非法 JSON 文本 | A1 |
| `/api-empty` | 返回 `200 application/json` 空体 | A2 |
| `/api-session-expired` | 返回 `200 text/html` 登录页 HTML | A3 |
| `/api/healthy` | 返回结构正确的 JSON | 零误报对照 |

`/api-broken` 加入受保护页面集合，页面注册到演示项目。验收脚本 `scripts/smoke-api-structure.mjs` 断言：

0. 运行环境：后端地址由 `SMOKE_BASE` 注入（本轮 `http://127.0.0.1:18001`），靶站地址由 `MOCK_BASE` 注入（本轮 `http://127.0.0.1:18003`）；靶站以 `MOCK_PORT` 启动（默认 18003），端口占用即报错退出；脚本不写死端口。
1. 四类缺陷页各至少 1 条对应 `evidence.violations`，`severity='high'`；
2. `/api-broken` 同页同时存在白屏缺陷，R11 `blankLinked=true`；
3. 正常页（`/dashboard`、`/settings`）0 条 `api-structure`；
4. 连续 3 轮结果一致（命中数与 violations 集合相同）；
5. 关闭 AI 时结果不受影响。

单测：A1~A4 条件矩阵、截断/不可读跳过、路径解析（含数组下标、缺失键、null）、多违规合并、上报条数上限。

## 9 已知限制

1. 只覆盖 XHR/fetch；表单原生提交（navigation）与 WebSocket 不在范围。
2. 不校验响应头约定（除 content-type 判定 HTML/JSON）。
3. 不推断接口契约，字段期望需人工配置。
4. 单页网络记录上限 200 条（沿用现有上限），超出后不再读体，尾部接口可能漏检且当前**无专门标记**（设计早期写作 `network_truncated`，实现未落该字段）；排查时只能看 `network_log` 条数与 `bodyLen` 缺失情况。是否补标记由 T8 评估；如需实现（需改 collector）另建修复需求。
5. 跨域不可读的实际行为（2026-11-23 审查方实测，纠正早期写法）：Playwright 的 `response.body()` 对同源 200 空体与跨域 `mode:'no-cors'` 的 opaque 响应都返回**空 Buffer 而非 `null`**，opaque 响应的 `content-type` 为**空字符串**。因此"读体抛错/超时 → `unreadable`"只覆盖部分路径，**默认不存在的跨域判据**（未比较响应 origin 与页面 origin）。后果：当某条期望以 `urlContains` 命中一个跨域 opaque 接口时，会以 `bodyBytes=0`、`contentType=''` 命中 A2（并在 A4 同时报字段缺失），与验收第 5 条"跨域不可读响应不产生误报"不符；未配置期望时因 content-type 为空不触发。修法二选一：采集层读体前比较响应 origin 与页面 origin，跨域直接置 `unreadable`（贴合 §1/§2）；或规则层把 `bodyBytes===0 && contentType===''` 视为不可读跳过。该缺陷已登记为本轮已知限制：验收记录 `reports/tests/req-1-t4-api-structure/ACCEPTANCE.md` 二-5 与五之一限定其通过范围，`docs/acceptance.md` 交付时同步登记。代码修复不在本需求 T5~T8 范围内（T8 约束只改 `scripts/` 与 `docs/`，不动 `apps/server`、`packages/shared`），须由项目负责人授权后另建修复需求；最小锁定夹具随该修复任务交付（纯函数级，不改动现有实现）：sample `{status:200, url:'https://third-party.example/api/orders', method:'GET', bytes:0, ct:'', unreadable:false}` + expectation `{urlContains:'/api/orders'}` → 期望 `violations=[A2,A4]`、`mismatches` 全为 `missing`。
6. `evidence.expected` 仅在 A4 命中时置真；期望 URL 只命中 A3/A2 时不体现“命中期望”，排查时需对照 `api_expectations` 配置自查。
7. 修复方向取舍（2026-11-23 第二轮复核确认）：规则层守卫（`bodyBytes === 0 && contentType === ''` 视为不可读）优先于采集层 origin 比较——后者会对 CORS 可读的跨域空 JSON 体反向漏报。代价：**同源 200、无 content-type、且被期望命中的真空体**会从 A2 变为跳过（误报换漏报），修复需求须以用例锁定该取舍；仅"同源空体带 json content-type"仍按 A2 判定。
8. 若后续修复需求把 `expected` 改为"命中期望即置真"（原 P4），必须同批修改第 6 条并补单测，不得只改实现。
