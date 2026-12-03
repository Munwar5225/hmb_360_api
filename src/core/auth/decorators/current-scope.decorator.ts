import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { RoleScope } from '../../../shared/domain/role-scope.vo';
import { UnauthorizedDomainException } from '../../../shared/errors/domain.exceptions';

export interface ScopedRequest extends Request {
  userScope?: RoleScope;
}

export const CurrentScope = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RoleScope => {
    const request = ctx.switchToHttp().getRequest<ScopedRequest>();
    if (!request.userScope) {
      throw new UnauthorizedDomainException('Authenticated user scope is unavailable.');
    }
    return request.userScope;
  },
);
