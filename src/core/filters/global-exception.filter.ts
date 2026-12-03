import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { type DomainErrorDetails, DomainException } from '../../shared/errors/domain.exceptions';
import { CORRELATION_ID_HEADER, resolveCorrelationId } from '../logger/correlation-id.utils';

export interface ApiErrorResponse {
  readonly status: number;
  readonly error: string;
  readonly message: string;
  readonly correlation_id: string;
  readonly timestamp: string;
}

const STATUS_ERROR_CODES: Readonly<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'METHOD_NOT_ALLOWED',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'UNPROCESSABLE_ENTITY',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

interface BodyParserLikeError {
  readonly type?: string;
  readonly status?: number;
  readonly statusCode?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function mapStatusToErrorCode(status: number): string {
  return STATUS_ERROR_CODES[status] ?? (status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'HTTP_ERROR');
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    @InjectPinoLogger(GlobalExceptionFilter.name)
    private readonly logger: PinoLogger,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const correlationId = resolveCorrelationId(request);
    const normalized = this.normalizeException(exception);

    if (normalized.status >= 500) {
      this.logger.error(
        {
          err: exception instanceof Error ? exception : undefined,
          correlation_id: correlationId,
          status: normalized.status,
          method: request.method,
          path: request.originalUrl || request.url,
        },
        normalized.internalLogMessage,
      );
    } else {
      this.logger.warn(
        {
          correlation_id: correlationId,
          status: normalized.status,
          error: normalized.error,
          method: request.method,
          path: request.originalUrl || request.url,
          ...(normalized.details ? { details: normalized.details } : {}),
        },
        normalized.message,
      );
    }

    const body: ApiErrorResponse = {
      status: normalized.status,
      error: normalized.error,
      message: normalized.message,
      correlation_id: correlationId,
      timestamp: new Date().toISOString(),
    };

    if (!response.headersSent) {
      response.setHeader(CORRELATION_ID_HEADER, correlationId);
    }
    response.status(normalized.status).json(body);
  }

  private normalizeException(exception: unknown): {
    status: number;
    error: string;
    message: string;
    internalLogMessage: string;
    details?: DomainErrorDetails;
  } {
    if (exception instanceof DomainException) {
      return {
        status: exception.statusCode,
        error: exception.errorCode,
        message: exception.message,
        internalLogMessage: exception.message,
        details: exception.details,
      };
    }

    if (exception instanceof ThrottlerException) {
      return {
        status: HttpStatus.TOO_MANY_REQUESTS,
        error: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again later.',
        internalLogMessage: 'Rate limit exceeded',
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawResponse = exception.getResponse();

      let message = exception.message;
      let errorCode = mapStatusToErrorCode(status);

      if (typeof rawResponse === 'string' && rawResponse.trim().length > 0) {
        message = rawResponse;
      } else if (isRecord(rawResponse)) {
        const customCode = rawResponse['errorCode'];
        if (typeof customCode === 'string' && customCode.trim().length > 0) {
          errorCode = customCode.trim().toUpperCase();
        }

        const rawMessage = rawResponse['message'];
        if (Array.isArray(rawMessage)) {
          const joined = rawMessage
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .join('; ');
          if (joined.length > 0) {
            message = joined;
          }
        } else if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
          message = rawMessage;
        }
      }

      if (status === Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
        return {
          status,
          error: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error.',
          internalLogMessage: message,
        };
      }

      return {
        status,
        error: errorCode,
        message,
        internalLogMessage: message,
      };
    }

    if (isRecord(exception)) {
      const bodyParserErr = exception as BodyParserLikeError;
      if (
        bodyParserErr.type === 'entity.too.large' ||
        bodyParserErr.status === 413 ||
        bodyParserErr.statusCode === 413
      ) {
        return {
          status: HttpStatus.PAYLOAD_TOO_LARGE,
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds allowed size limit.',
          internalLogMessage: 'Request payload too large',
        };
      }

      if (
        bodyParserErr.type === 'entity.parse.failed' ||
        (exception instanceof SyntaxError &&
          (bodyParserErr.status === 400 || bodyParserErr.statusCode === 400))
      ) {
        return {
          status: HttpStatus.BAD_REQUEST,
          error: 'BAD_REQUEST',
          message: 'Malformed JSON request body.',
          internalLogMessage: 'Malformed JSON request body',
        };
      }
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error.',
      internalLogMessage:
        exception instanceof Error ? exception.message : 'Unhandled non-Error throw',
    };
  }
}
