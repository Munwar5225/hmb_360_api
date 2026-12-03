export type DomainErrorDetails = Readonly<Record<string, unknown>>;

export abstract class DomainException extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly details?: DomainErrorDetails;

  protected constructor(
    statusCode: number,
    errorCode: string,
    message: string,
    details?: DomainErrorDetails,
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationDomainException extends DomainException {
  constructor(message: string, details?: DomainErrorDetails) {
    super(400, 'BAD_REQUEST', message, details);
  }
}

export class UnauthorizedDomainException extends DomainException {
  constructor(message = 'Missing or invalid bearer token.', details?: DomainErrorDetails) {
    super(401, 'UNAUTHORIZED', message, details);
  }
}

export class ScopeForbiddenException extends DomainException {
  constructor(
    message = 'Requested resource is outside your authorized scope.',
    details?: DomainErrorDetails,
  ) {
    super(403, 'FORBIDDEN', message, details);
  }
}

export class ScopeForbiddenDomainException extends ScopeForbiddenException {}

export class EntityNotFoundDomainException extends DomainException {
  constructor(message = 'Requested resource was not found.', details?: DomainErrorDetails) {
    super(404, 'NOT_FOUND', message, details);
  }
}

export class HierarchyChainMismatchException extends DomainException {
  constructor(
    message = 'Invalid hierarchy chain for the requested portfolio.',
    details?: DomainErrorDetails,
  ) {
    super(422, 'UNPROCESSABLE_ENTITY', message, details);
  }
}
