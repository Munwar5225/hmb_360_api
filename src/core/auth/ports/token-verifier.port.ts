import type { UserRoleScope } from '../../../shared/domain/role-scope.vo';

export const TOKEN_VERIFIER_PORT = Symbol('TOKEN_VERIFIER_PORT');

export interface AuthenticatedPrincipal {
  readonly scope: UserRoleScope;
  readonly token: string;
}

export interface TokenVerificationContext {
  readonly token: string;
  readonly devRoleHeader?: string;
  readonly devPersonHeader?: string;
  readonly devSegmentHeader?: string;
}

/**
 * Pluggable token verification port.
 *
 * Production cutover path:
 * 1. Implement `JwtVerifyStrategy implements TokenVerifierPort` (verifying RS256/HS256 signature + claims).
 * 2. Bind `TOKEN_VERIFIER_PORT` to `JwtVerifyStrategy` when `config.authMode === 'jwt'` in `AuthModule`.
 * Zero changes required in `BearerTokenGuard`, Controllers, Use Cases, or Domain Services.
 */
export interface TokenVerifierPort {
  verify(context: TokenVerificationContext): Promise<UserRoleScope> | UserRoleScope;
}
