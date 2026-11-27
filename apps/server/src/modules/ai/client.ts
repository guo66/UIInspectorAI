import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  text: string;
  model: string;
  latencyMs: number;
}

export class AiCallError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiCallError';
  }
}

async function callOnce(messages: ChatMessage[]): Promise<ChatResult> {
  const startedAt = Date.now();
  const url = `${config.ai.baseUrl.replace(/\/$/, '')}/chat/completions`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.ai.timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.ai.model,
        messages,
        temperature: 0.2,
        max_tokens: 1800,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new AiCallError(`AI 接口返回 ${response.status}: ${body.slice(0, 300)}`, response.status);
    }

    const data = (await response.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new AiCallError('AI 返回内容为空');

    return { text, model: data.model ?? config.ai.model, latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * OpenAI 兼容 chat/completions 调用：超时 + 有限重试。
 * 不绑定具体供应商，DeepSeek / OpenAI / 自建网关都可通过 AI_BASE_URL 切换。
 */
export async function requestChat(messages: ChatMessage[]): Promise<ChatResult> {
  let lastError: unknown;
  const attempts = config.ai.maxRetries + 1;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await callOnce(messages);
    } catch (err) {
      lastError = err;
      logger.warn({ err, attempt, attempts }, 'AI 调用失败');
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new AiCallError(message);
}
