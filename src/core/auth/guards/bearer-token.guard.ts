import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UnauthorizedDomainException } from '../../../shared/errors/domain.exceptions';
import type { ScopedRequest } from '../decorators/current-scope.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { TOKEN_VERIFIER_PORT, type TokenVerifierPort } from '../ports/token-verifier.port';

function readHeader(
  headers: ScopedRequest['headers'],
  name: string,
): string | undefined {
  const raw = headers[name];
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && raw.length > 0) {
    return raw[0];
  }
  return undefined;
}

function extractBearerToken(authorizationHeader?: string | string[]): string {
  if (typeof authorizationHeader !== 'string' || authorizationHeader.trim().length === 0) {
    throw new UnauthorizedDomainException('Missing Authorization header. Expected Bearer token.');
  }
  const match = /^Bearer[ \t]+(\S.*)$/i.exec(authorizationHeader.trim());
  const token = match?.[1]?.trim();
  if (!token || /[\r\n\0]/.test(token)) {
    throw new UnauthorizedDomainException(
      'Malformed Authorization header. Expected "Bearer <token>".',
    );
  }
  return token;
}

@Injectable()
export class BearerTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER_PORT)
    private readonly tokenVerifier: TokenVerifierPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<ScopedRequest>();
    const token = extractBearerToken(request.headers['authorization']);
    const devRoleHeader = readHeader(request.headers, 'x-dev-role');
    const devPersonHeader = readHeader(request.headers, 'x-dev-person');
    const devSegmentHeader = readHeader(request.headers, 'x-dev-segment');

    // Note: x-csrf-token forwarded by Flutter ApiService is transparently allowed without validation.
    request.userScope = await this.tokenVerifier.verify({
      token,
      devRoleHeader,
      devPersonHeader,
      devSegmentHeader,
    });
    return true;
  }
}
