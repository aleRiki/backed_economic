import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { corsOrigins, trustProxyHops } from './config/env';

/** Configuración HTTP común al arranque real y a los tests. */
export function configureApp(app: NestExpressApplication) {
  app.set('trust proxy', trustProxyHops(process.env.TRUST_PROXY_HOPS));
  app.enableCors({
    origin: corsOrigins(process.env.CORS_ORIGINS),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
