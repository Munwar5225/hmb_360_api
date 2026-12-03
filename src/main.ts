import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });

  const logger = app.get(Logger);
  app.useLogger(logger);

  const config = configureApp(app);

  await app.listen(config.port, config.host);

  logger.log(
    `HMB 360 API listening on http://${config.host}:${config.port}/${config.apiPrefix} (docs: /api/docs, health: /health/live, /health/ready)`,
    'Bootstrap',
  );
}

void bootstrap();
