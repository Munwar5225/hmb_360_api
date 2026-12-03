import {
  type ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../src/core/filters/global-exception.filter';
import { CORRELATION_ID_HEADER } from '../../src/core/logger/correlation-id.utils';

function createMockContext(options?: { requestId?: string; headerRequestId?: string }) {
  const headers: Record<string, string> = {};
  if (options?.headerRequestId) {
    headers[CORRELATION_ID_HEADER] = options.headerRequestId;
  }

  const request = {
    id: options?.requestId,
    method: 'POST',
    url: '/api/v1/ntb_report/filter',
    originalUrl: '/api/v1/ntb_report/filter',
    headers,
  };

  const responseHeaders = new Map<string, string>();
  let statusCode = 200;
  let jsonBody: unknown;

  const response = {
    headersSent: false,
    setHeader: vi.fn((key: string, value: string) => {
      responseHeaders.set(key.toLowerCase(), value);
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return response;
    }),
    json: vi.fn((body: unknown) => {
      jsonBody = body;
      return response;
    }),
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    getStatus: () => statusCode,
    getBody: () => jsonBody as Record<string, unknown>,
    getHeader: (name: string) => responseHeaders.get(name.toLowerCase()),
  };
}

function createFilter() {
  const logger = {
    warn: vi.fn(),
    error: vi.fn(),
  } as unknown as PinoLogger;

  return {
    filter: new GlobalExceptionFilter(logger),
    logger,
  };
}

describe('GlobalExceptionFilter', () => {
  it('flattens ValidationPipe message arrays into a single string with correlation_id', () => {
    const { filter } = createFilter();
    const ctx = createMockContext({ requestId: 'req-validation-1' });

    filter.catch(
      new BadRequestException({
        statusCode: 400,
        message: ['as_of_date must match YYYY-MM-DD', 'stream must be valid'],
        error: 'Bad Request',
      }),
      ctx.host,
    );

    expect(ctx.getStatus()).toBe(400);
    expect(ctx.getHeader(CORRELATION_ID_HEADER)).toBe('req-validation-1');
    expect(ctx.getBody()).toMatchObject({
      status: 400,
      error: 'BAD_REQUEST',
      message: 'as_of_date must match YYYY-MM-DD; stream must be valid',
      correlation_id: 'req-validation-1',
    });
    expect(typeof ctx.getBody()['timestamp']).toBe('string');
  });

  it('maps standard HTTP exceptions to uppercase machine error codes', () => {
    const cases: Array<[Error, number, string]> = [
      [new UnauthorizedException('Missing bearer token'), 401, 'UNAUTHORIZED'],
      [new ForbiddenException('Outside user scope'), 403, 'FORBIDDEN'],
      [new NotFoundException('Entity not found'), 404, 'NOT_FOUND'],
      [new UnprocessableEntityException('Mismatched hierarchy chain'), 422, 'UNPROCESSABLE_ENTITY'],
      [new ThrottlerException(), 429, 'TOO_MANY_REQUESTS'],
      [new ServiceUnavailableException('Database unavailable'), 503, 'SERVICE_UNAVAILABLE'],
    ];

    for (const [exception, expectedStatus, expectedCode] of cases) {
      const { filter } = createFilter();
      const ctx = createMockContext({ requestId: `req-${expectedStatus}` });

      filter.catch(exception, ctx.host);

      expect(ctx.getStatus()).toBe(expectedStatus);
      expect(ctx.getBody()['error']).toBe(expectedCode);
      expect(ctx.getBody()['correlation_id']).toBe(`req-${expectedStatus}`);
    }
  });

  it('normalizes malformed JSON and oversized payload errors', () => {
    const { filter } = createFilter();

    const parseCtx = createMockContext({ requestId: 'req-json' });
    filter.catch({ type: 'entity.parse.failed', status: 400 }, parseCtx.host);
    expect(parseCtx.getStatus()).toBe(400);
    expect(parseCtx.getBody()['error']).toBe('BAD_REQUEST');

    const sizeCtx = createMockContext({ requestId: 'req-size' });
    filter.catch({ type: 'entity.too.large', status: 413 }, sizeCtx.host);
    expect(sizeCtx.getStatus()).toBe(413);
    expect(sizeCtx.getBody()['error']).toBe('PAYLOAD_TOO_LARGE');
  });

  it('sanitizes unexpected 500 errors and logs details internally', () => {
    const { filter, logger } = createFilter();
    const ctx = createMockContext({ headerRequestId: 'client-trace-42' });

    filter.catch(new Error('SQLITE_ERROR: sensitive internal path'), ctx.host);

    expect(ctx.getStatus()).toBe(500);
    expect(ctx.getBody()).toMatchObject({
      status: 500,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error.',
      correlation_id: 'client-trace-42',
    });
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('replaces unsafe inbound x-request-id values with a generated req-UUID', () => {
    const { filter } = createFilter();
    const ctx = createMockContext({ headerRequestId: 'bad header\r\nInjected: 1' });

    filter.catch(new NotFoundException('Missing'), ctx.host);

    const correlationId = ctx.getBody()['correlation_id'];
    expect(typeof correlationId).toBe('string');
    expect(correlationId).toMatch(/^req-[0-9a-f-]{36}$/);
    expect(ctx.getHeader(CORRELATION_ID_HEADER)).toBe(correlationId);
  });
});
