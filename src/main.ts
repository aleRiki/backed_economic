import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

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

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  // La documentación enseña todas las rutas: en producción, solo si se pide.
  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER === 'true') {
    documentar(app);
  }

  const port = parseInt(process.env.PORT ?? '3001', 10);
  await app.listen(port);
  console.log(`🚀 Server running on http://localhost:${port}`);
}
void bootstrap();
