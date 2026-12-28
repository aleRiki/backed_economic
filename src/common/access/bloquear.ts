import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';

/** Reserva la fila hasta el final de la transacción: las demás esperan. */
export const bloquear = (
  em: EntityManager,
  entidad: EntityTarget<ObjectLiteral>,
  id: number,
) =>
  em
    .createQueryBuilder(entidad, 'fila')
    .where('fila.id = :id', { id })
    .setLock('pessimistic_write')
    .getOne();
