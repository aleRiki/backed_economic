import { ForbiddenException } from '@nestjs/common';

/** Los anteriores a guardar quién los creó (`null`) los gestiona cualquier miembro. */
export function soloCreador(
  recurso: { creadorId: number | null },
  userId: number,
) {
  if (recurso.creadorId && recurso.creadorId !== userId) {
    throw new ForbiddenException('Solo quien lo creó puede eliminarlo.');
  }
}

/** Los miembros pedidos más quien lo creó: nadie puede expulsarlo. */
export const conCreador = (
  recurso: { creadorId: number | null },
  userIds: number[],
) => (recurso.creadorId ? [...userIds, recurso.creadorId] : userIds);
