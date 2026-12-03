import { Module, RequestMethod } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { AppConfigService } from '../config/app-config.service';
import { CORRELATION_ID_HEADER, resolveCorrelationId } from './correlation-id.utils';

@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
        pinoHttp: {
          level: config.logLevel,
          genReqId: (req: IncomingMessage, res: ServerResponse): string => {
            const id = resolveCorrelationId(req);
            if (!res.headersSent) {
              res.setHeader(CORRELATION_ID_HEADER, id);
            }
            return id;
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers["x-csrf-token"]',
              'req.headers.cookie',
            ],
            censor: '[REDACTED]',
          },
          customProps: (req: IncomingMessage) => ({
            correlation_id: resolveCorrelationId(req),
          }),
          customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) => {
            if (res.statusCode >= 500 || err) {
              return 'error';
            }
            if (res.statusCode >= 400) {
              return 'warn';
            }
            return 'info';
          },
          customSuccessMessage: (req: IncomingMessage, res: ServerResponse) =>
            `${req.method ?? 'UNKNOWN'} ${req.url ?? ''} ${res.statusCode}`,
          customErrorMessage: (req: IncomingMessage, res: ServerResponse, err: Error) =>
            `${req.method ?? 'UNKNOWN'} ${req.url ?? ''} ${res.statusCode} - ${err.message}`,
          transport:
            config.isDevelopment && config.logLevel !== 'silent'
              ? {
                  target: 'pino-pretty',
                  options: {
                    singleLine: true,
                    colorize: true,
                    translateTime: 'SYS:standard',
                  },
                }
              : undefined,
        },
      }),
    }),
  ],
  exports: [PinoLoggerModule],
})
export class CoreLoggerModule {}
