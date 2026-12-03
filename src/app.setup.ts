import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppConfigService } from './core/config/app-config.service';
import { CORRELATION_ID_HEADER } from './core/logger/correlation-id.utils';

export function configureApp(app: NestExpressApplication): AppConfigService {
  const config = app.get(AppConfigService);

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: config.isProduction ? undefined : false,
    }),
  );

  app.enableCors({
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Accept',
      'x-csrf-token',
      CORRELATION_ID_HEADER,
      'x-dev-role',
      'x-dev-person',
      'x-dev-segment',
    ],
    exposedHeaders: [CORRELATION_ID_HEADER],
  });

  app.useBodyParser('json', { limit: config.bodyLimit });
  app.useBodyParser('urlencoded', { limit: config.bodyLimit, extended: true });

  app.setGlobalPrefix(config.apiPrefix, {
    exclude: ['health/live', 'health/ready'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  app.enableShutdownHooks();

  if (config.swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('HMB 360 Reports API')
      .setDescription(
        'Enterprise Clean Architecture NestJS backend for HMB 360 NTB & EOP reporting (8 documented endpoints + health probes).',
      )
      .setVersion('1.0.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Any non-empty Bearer token issued by the external login server (accept_any_token mode).',
        },
        'bearer',
      )
      .addTag('Health', 'Liveness and SQLite readiness probes')
      .addTag('NTB Report', 'New-to-Bank summary and drill-down endpoints')
      .addTag('EOP Report', 'EOP deposit summary and drill-down endpoints')
      .addTag('EOP Child Reports', 'Movement, Flows, Week-on-Week, and Behind Base endpoints')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      jsonDocumentUrl: 'api/docs/openapi.json',
      customSiteTitle: 'HMB 360 Reports API Docs',
    });
  }

  return config;
}
