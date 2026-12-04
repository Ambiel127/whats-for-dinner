import type { ApiErrorCode } from '../../shared/schemas.js';

export type ErrorCode = ApiErrorCode;

/**
 * 领域错误基类。`message` 是面向用户、已本地化（zh-CN）的文案，
 * 必须说明「用户接下来能做什么」，且绝不包含内部细节（路径、SQL、密钥）。
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, status: number, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = '请求内容不符合要求，请检查后重试', details?: unknown) {
    super('validation_failed', message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = '登录已过期，请重新登录') {
    super('unauthorized', message, 401);
  }
}

export class NotFoundError extends AppError {
  constructor(_entity: string, _id?: string) {
    // 实体 id 只进日志，不进用户可见文案。
    super('not_found', '找不到这条记录', 404);
  }
}

export class ConflictError extends AppError {
  constructor(message = '当前状态不允许这个操作') {
    super('conflict', message, 409);
  }
}

export class ProviderUnavailableError extends AppError {
  constructor(message = '识别服务暂时不可用，可以手动填写') {
    super('provider_unavailable', message, 502);
  }
}

export class RateLimitedError extends AppError {
  readonly retryAfterSeconds: number | undefined;
  constructor(message = '请求过于频繁，请稍后再试', retryAfterSeconds?: number) {
    super('rate_limited', message, 429);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class InternalError extends AppError {
  constructor(message = '服务器出错了，请稍后重试') {
    super('internal', message, 500);
  }
}
