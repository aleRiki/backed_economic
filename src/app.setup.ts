import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import { corsOrigins, revisarStarboard, trustProxyHops } from './config/env';

function documentar(app: NestExpressApplication) {
  const config = new DocumentBuilder()
    .setTitle('Api Economic')
    .setDescription('The Economic API description')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);
}

/** Configuración HTTP común al arranque real y a los tests. */
export function configureApp(app: NestExpressApplication) {
  revisarStarboard(process.env.STARBOARD_URL, process.env.STARBOARD_CLAVE);
  app.set('trust proxy', trustProxyHops(process.env.TRUST_PROXY_HOPS));
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000',
    });
    next();
  });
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
  // Enseña todas las rutas: solo si se pide.
  if (process.env.SWAGGER === 'true') documentar(app);
}
