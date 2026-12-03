import { Injectable } from '@nestjs/common';
import { RoleScope } from '../../../shared/domain/role-scope.vo';
import { UnauthorizedDomainException } from '../../../shared/errors/domain.exceptions';
import type { TokenVerificationContext, TokenVerifierPort } from '../ports/token-verifier.port';

/**
 * Local/dev auth strategy (`AUTH_MODE=accept_any_token`).
 *
 * Accepts any non-empty Bearer token issued by the external login server without
 * verifying signatures, defaults to `GE_RETAIL`, and (when `allowDevRoleHeaders`
 * is enabled) supports optional `x-dev-role`, `x-dev-person`, and `x-dev-segment`
 * headers for testing all 7 scoped banking roles.
 */
@Injectable()
export class AcceptAnyTokenStrategy implements TokenVerifierPort {
  constructor(private readonly allowDevRoleHeaders = true) {}

  verify(context: TokenVerificationContext): RoleScope {
    const token = context.token.trim();
    if (token.length === 0 || /[\r\n\0]/.test(token)) {
      throw new UnauthorizedDomainException('Missing or empty bearer token.');
    }

    if (!this.allowDevRoleHeaders) {
      return RoleScope.geRetail(token);
    }

    return RoleScope.fromRaw(
      context.devRoleHeader,
      context.devPersonHeader,
      token,
      context.devSegmentHeader,
    );
  }
}
