import { Injectable } from '@nestjs/common';
import { RoleScope } from '../../../shared/domain/role-scope.vo';
import { UnauthorizedDomainException } from '../../../shared/errors/domain.exceptions';
import type { TokenVerificationContext, TokenVerifierPort } from '../ports/token-verifier.port';

/**
 * Local/dev auth strategy (`AUTH_MODE=accept_any_token`).
 *
 * Accepts any non-empty Bearer token issued by the external login server without
 * verifying signatures, defaults to `GE_RETAIL`, and supports optional `x-dev-role`
 * and `x-dev-person` headers for testing scoped banking roles.
 */
@Injectable()
export class AcceptAnyTokenStrategy implements TokenVerifierPort {
  verify(context: TokenVerificationContext): RoleScope {
    const token = context.token.trim();
    if (token.length === 0) {
      throw new UnauthorizedDomainException('Missing or empty bearer token.');
    }

    return RoleScope.fromRaw(context.devRoleHeader, context.devPersonHeader, token);
  }
}
