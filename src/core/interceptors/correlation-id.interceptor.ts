import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { CORRELATION_ID_HEADER, resolveCorrelationId } from '../logger/correlation-id.utils';

@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const http = context.switchToHttp();
      const request = http.getRequest<Request>();
      const response = http.getResponse<Response>();
      const correlationId = resolveCorrelationId(request);

      if (!response.headersSent) {
        response.setHeader(CORRELATION_ID_HEADER, correlationId);
      }
    }

    return next.handle();
  }
}
