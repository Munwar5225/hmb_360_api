import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const CORRELATION_ID_HEADER = 'x-request-id';

const SAFE_CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

type RequestWithId = IncomingMessage & {
  id?: string | number | object;
};

export function resolveCorrelationId(request: RequestWithId): string {
  if (typeof request.id === 'string' && SAFE_CORRELATION_ID_PATTERN.test(request.id)) {
    return request.id;
  }

  const headerValue = request.headers[CORRELATION_ID_HEADER];
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (SAFE_CORRELATION_ID_PATTERN.test(trimmed)) {
      request.id = trimmed;
      return trimmed;
    }
  }

  const generated = `req-${randomUUID()}`;
  request.id = generated;
  return generated;
}
