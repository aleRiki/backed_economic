import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

/**
 * Limita los intentos de adivinar la clave actual. Cuenta por persona y no por IP:
 * quien se hace con una sesión puede cambiar de IP, pero no de cuenta.
 */
@Injectable()
export class IntentosClaveGuard extends ThrottlerGuard {
  protected shouldSkip(context: ExecutionContext): Promise<boolean> {
    const peticion = context.switchToHttp().getRequest<Request>();
    const datos = (peticion.body ?? {}) as Record<string, unknown>;
    // Solo estos cambios comprueban la clave.
    return Promise.resolve(!datos.password && !datos.email);
  }

  protected getTracker(req: { user: { id: number } }): Promise<string> {
    return Promise.resolve(`usuario-${req.user.id}`);
  }
}
