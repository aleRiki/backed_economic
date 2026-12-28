import { ForbiddenException } from '@nestjs/common';
import type { Account } from 'src/accounts/entities/account.entity';

/** Los miembros usan lo compartido; borrarlo o moverlo es cosa del dueño. */
export function soloDuenio(account: Account, userId: number) {
  if (account.owner && account.owner.id !== userId) {
    throw new ForbiddenException(
      'Solo el dueño de la cuenta puede hacer este cambio.',
    );
  }
}
