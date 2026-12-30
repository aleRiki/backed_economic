import { forwardRef, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { requireJwtSecret } from 'src/config/env';
import { CompartirGuard } from '../users/compartir.guard';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { RolesGuard } from './guard/roles.guard';

@Module({
  imports: [
    forwardRef(() => UsersModule),
    ConfigModule,
    // Solo limita las rutas que usan ThrottlerGuard: hoy, el login y el registro.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: requireJwtSecret(configService.get<string>('JWT_SECRET')),
        signOptions: { expiresIn: '1d' },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    // El orden importa: los otros dos necesitan el usuario que carga AuthGuard.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: CompartirGuard },
  ],
  exports: [JwtModule, AuthService],
})
export class AuthModule {}
