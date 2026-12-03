import type { Request } from 'express';
import type { AuthenticatedPrincipal } from '../ports/token-verifier.port';

export interface AuthenticatedRequest extends Request {
  authPrincipal?: AuthenticatedPrincipal;
}
