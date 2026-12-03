import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { ScopedRequest } from '../../../../src/core/auth/decorators/current-scope.decorator';
import { BearerTokenGuard } from '../../../../src/core/auth/guards/bearer-token.guard';
import { AcceptAnyTokenStrategy } from '../../../../src/core/auth/strategies/accept-any-token.strategy';
import {
  UnauthorizedDomainException,
  ValidationDomainException,
} from '../../../../src/shared/errors/domain.exceptions';

function createExecutionContext(
  headers: Record<string, string | string[] | undefined>,
  isPublic = false,
) {
  const request = { headers } as unknown as ScopedRequest;
  const reflector = {
    getAllAndOverride: vi.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;

  const context = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;

  return { request, reflector, context };
}

describe('BearerTokenGuard', () => {
  it('allows @Public() routes without Authorization header', async () => {
    const { reflector, context } = createExecutionContext({}, true);
    const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('rejects missing, non-Bearer, empty, multi-header, and CR/LF Authorization headers with 401', async () => {
    const invalidHeaderCases: Array<Record<string, string | string[] | undefined>> = [
      {},
      { authorization: '' },
      { authorization: '   ' },
      { authorization: 'Basic dXNlcjpwYXNz' },
      { authorization: 'Bearer' },
      { authorization: 'Bearer    ' },
      { authorization: ['Bearer tok1', 'Bearer tok2'] },
      { authorization: 'Bearer bad\r\ntoken' },
    ];

    for (const headers of invalidHeaderCases) {
      const { reflector, context } = createExecutionContext(headers, false);
      const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedDomainException,
      );
    }
  });

  it('accepts arbitrary external Bearer token alongside Flutter x-csrf-token and attaches GE_RETAIL scope', async () => {
    const { request, reflector, context } = createExecutionContext({
      authorization: 'Bearer external-jwt-or-opaque-token.v1',
      'x-csrf-token': 'ZXh0ZXJuYWwtand0MjAyNi0xMi0wMw==',
    });
    const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.userScope).toBeDefined();
    expect(request.userScope?.role).toBe('GE_RETAIL');
    expect(request.userScope?.isWholeBook).toBe(true);
  });

  it('accepts lowercase "bearer" scheme per RFC 6750', async () => {
    const { request, reflector, context } = createExecutionContext({
      authorization: 'bearer lowercase-scheme-token',
    });
    const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.userScope?.token).toBe('lowercase-scheme-token');
  });

  it('forwards x-dev-role, x-dev-person, and x-dev-segment headers into resolved RoleScope', async () => {
    const { request, reflector, context } = createExecutionContext({
      authorization: 'Bearer any-token',
      'x-dev-role': 'BRANCH',
      'x-dev-person': 'IBB - Clifton',
      'x-dev-segment': 'SME',
    });
    const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.userScope?.role).toBe('BRANCH');
    expect(request.userScope?.personName).toBe('IBB - Clifton');
    expect(request.userScope?.lockedPortfolio).toBe('SME');
  });

  it('propagates 400 ValidationDomainException on unrecognized x-dev-role', async () => {
    const { reflector, context } = createExecutionContext({
      authorization: 'Bearer any-token',
      'x-dev-role': 'NOT_A_ROLE',
    });
    const guard = new BearerTokenGuard(reflector, new AcceptAnyTokenStrategy(true));

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ValidationDomainException);
  });
});
