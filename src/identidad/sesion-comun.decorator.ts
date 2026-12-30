import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** La sesión de la cuenta común; vacía si economic funciona solo. */
export const SesionComun = createParamDecorator(
  (_: unknown, contexto: ExecutionContext) =>
    contexto.switchToHttp().getRequest<Request & { sesionComun?: string }>()
      .sesionComun,
);
