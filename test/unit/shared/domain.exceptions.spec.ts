import type { ArgumentsHost } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../src/core/filters/global-exception.filter';
import { CORRELATION_ID_HEADER } from '../../../src/core/logger/correlation-id.utils';
import {
  DomainException,
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
  ScopeForbiddenException,
  UnauthorizedDomainException,
  ValidationDomainException,
} from '../../../src/shared/errors/domain.exceptions';

function createMockHost(requestId: string) {
  const responseHeaders = new Map<string, string>();
  let statusCode = 200;
  let jsonBody: Record<string, unknown> = {};

  const request = {
    id: requestId,
    method: 'POST',
    url: '/api/v1/eop_report/filter',
    originalUrl: '/api/v1/eop_report/filter',
    headers: {},
  };

  const response = {
    headersSent: false,
    setHeader: vi.fn((key: string, value: string) => {
      responseHeaders.set(key.toLowerCase(), value);
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return response;
    }),
    json: vi.fn((body: Record<string, unknown>) => {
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
    getBody: () => jsonBody,
    getHeader: (key: string) => responseHeaders.get(key.toLowerCase()),
  };
}

describe('DomainException hierarchy & GlobalExceptionFilter mapping', () => {
  it('assigns exact HTTP statuses, machine error codes, prototype chain, and optional details', () => {
    const cases: Array<[DomainException, number, string]> = [
      [new ValidationDomainException('Bad date', { field: 'as_of_date' }), 400, 'BAD_REQUEST'],
      [new UnauthorizedDomainException('Missing token'), 401, 'UNAUTHORIZED'],
      [new ScopeForbiddenException('Out of scope'), 403, 'FORBIDDEN'],
      [new ScopeForbiddenDomainException('Locked portfolio'), 403, 'FORBIDDEN'],
      [new EntityNotFoundDomainException('RBH not found'), 404, 'NOT_FOUND'],
      [new HierarchyChainMismatchException('area_id invalid on SME'), 422, 'UNPROCESSABLE_ENTITY'],
    ];

    for (const [error, status, code] of cases) {
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(DomainException);
      expect(error.statusCode).toBe(status);
      expect(error.errorCode).toBe(code);
    }
  });

  it('serializes DomainException through GlobalExceptionFilter without leaking internal details', () => {
    const logger = { warn: vi.fn(), error: vi.fn() } as unknown as PinoLogger;
    const filter = new GlobalExceptionFilter(logger);
    const mock = createMockHost('req-domain-422');

    filter.catch(
      new HierarchyChainMismatchException('area_id is not valid for the SME chain.', {
        invalid_key: 'area_id',
        chain: 'SME',
      }),
      mock.host,
    );

    expect(mock.getStatus()).toBe(422);
    expect(mock.getHeader(CORRELATION_ID_HEADER)).toBe('req-domain-422');
    expect(mock.getBody()).toMatchObject({
      status: 422,
      error: 'UNPROCESSABLE_ENTITY',
      message: 'area_id is not valid for the SME chain.',
      correlation_id: 'req-domain-422',
    });
    expect(mock.getBody()['details']).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
