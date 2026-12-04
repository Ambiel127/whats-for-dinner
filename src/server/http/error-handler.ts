import { AppError, RateLimitedError, type ErrorCode } from './errors.js';

/**
 * 唯一的错误 → 响应信封映射点。领域代码只管抛出 `AppError`，
 * 路由处理器不做 try/catch 改写错误。
 *
 * Fastify 自身的解析错误（如请求体不是合法 JSON）是普通 `Error`，
 * 只带一个数字 `statusCode`。它们是客户端错误，不是服务端 bug，
 * 因此在这里识别并映射成 4xx 信封，而不是落到 500。
 */

type MinimalRequest = {
  log: {
    info: (obj: unknown, msg?: string) => void;
    error: (obj: unknown, msg?: string) => void;
  };
  id: string;
  routeOptions?: { url?: string };
};

type MinimalReply = {
  header?: (name: string, value: string) => unknown;
  status: (code: number) => { send: (payload: unknown) => unknown };
};

function httpStatusFrom(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) return null;
  const status = (err as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' ? status : null;
}

/** 客户端错误的统一文案；绝不回显解析器的原始消息。 */
function clientErrorFor(status: number): { code: ErrorCode; message: string } {
  switch (status) {
    case 401:
      return { code: 'unauthorized', message: '登录已过期，请重新登录' };
    case 404:
      return { code: 'not_found', message: '找不到这条记录' };
    case 413:
      return { code: 'validation_failed', message: '提交的内容过大，请精简后重试' };
    case 429:
      return { code: 'rate_limited', message: '请求过于频繁，请稍后再试' };
    default:
      return { code: 'validation_failed', message: '请求内容格式不正确，请检查后重试' };
  }
}

export function toErrorEnvelope(err: unknown): {
  status: number;
  body: { error: { code: ErrorCode; message: string; details?: unknown } };
} {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details === undefined ? {} : { details: err.details }),
        },
      },
    };
  }

  const status = httpStatusFrom(err);
  if (status !== null && status >= 400 && status < 500) {
    return { status, body: { error: clientErrorFor(status) } };
  }

  // 其余一律视为 bug：完整记录，按通用消息回复。
  return {
    status: 500,
    body: { error: { code: 'internal', message: '服务器出错了，请稍后重试' } },
  };
}

export function errorHandler(
  err: unknown,
  req: MinimalRequest,
  reply: MinimalReply,
): unknown {
  const { status, body } = toErrorEnvelope(err);
  if (err instanceof RateLimitedError && err.retryAfterSeconds !== undefined) {
    reply.header?.('Retry-After', String(err.retryAfterSeconds));
  }
  // 4xx 是预期结果，不打 error 级别，避免淹没真实故障。
  const expected = err instanceof AppError || (status >= 400 && status < 500);
  if (expected) {
    req.log.info(
      { code: body.error.code, status, requestId: req.id, route: req.routeOptions?.url },
      'request failed',
    );
  } else {
    req.log.error({ err, requestId: req.id }, 'unhandled error');
  }
  return reply.status(status).send(body);
}
